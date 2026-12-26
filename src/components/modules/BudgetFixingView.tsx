import { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  ExternalLink,
  FileDown,
  Loader2,
  Lock,
  RefreshCw,
  ShieldAlert,
  Unlock,
} from 'lucide-react';
import { authFetch } from '../../lib/firebase.ts';
import { formatCurrency, formatNumber } from '../../lib/erp-constants.ts';
import { exportToCsv } from '../../lib/export-utils.ts';
import { PoCostMappingPanel, type OrderBudgetApiResponse } from './PoCostMappingPanel.tsx';
import {
  EmptyState,
  KpiCard,
  PageHeader,
  StatusText,
  btnPrimary,
  btnSecondary,
  btnTeal,
  inputClass,
  selectClass,
} from '../ui/Primitives.tsx';

interface BudgetOverviewRow {
  orderId: number;
  orderNo: string;
  buyerId: number;
  buyerName: string;
  buyerPoNumber: string;
  styleNumber: string;
  orderQty: number;
  currency: string;
  orderStatus: string;
  costingId: number | null;
  hasFixedCost: boolean;
  costingStatus: string;
  costingVersionLabel: string;
  isLocked: boolean;
  approvedBy: string;
  approvedAt: string;
  fixedTotalInr: number;
  committedPoInr: number;
  billedFinanceInr: number;
  remainingInr: number;
  varianceInr: number;
  overBudgetCount: number;
  pendingApprovalPoCount: number;
  budgets: { fabric: number; trims: number; printing: number; mfg: number; other: number; total: number };
  committedPos: { fabric: number; trims: number; printing: number; mfg: number; other: number; total: number };
}

export function BudgetFixingView({
  canApprove,
  isAdmin,
  onOpenCosting,
  onOpenPurchasing,
}: {
  canApprove: boolean;
  isAdmin: boolean;
  onOpenCosting: (buyerId: number, orderId: number) => void;
  onOpenPurchasing: () => void;
}) {
  const [rows, setRows] = useState<BudgetOverviewRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [search, setSearch] = useState('');
  const [filterMode, setFilterMode] = useState<'ALL' | 'LOCKED' | 'UNLOCKED' | 'OVER' | 'MISSING'>('ALL');
  const [selectedOrderId, setSelectedOrderId] = useState<number | null>(null);
  const [detail, setDetail] = useState<OrderBudgetApiResponse | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [busyId, setBusyId] = useState<number | null>(null);

  async function loadOverview() {
    setLoading(true);
    setError('');
    try {
      const res = await authFetch('/api/budgets/overview');
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(json.error || 'Failed to load budget fixing overview.');
        return;
      }
      const list = (json.rows ?? []) as BudgetOverviewRow[];
      setRows(list);
      if (!selectedOrderId && list.length > 0) {
        setSelectedOrderId(list[0].orderId);
      }
    } finally {
      setLoading(false);
    }
  }

  async function loadOrderDetail(orderId: number) {
    setDetailLoading(true);
    try {
      const res = await authFetch(`/api/costing/order-budget/${orderId}`);
      if (res.ok) {
        setDetail(await res.json());
      } else {
        setDetail(null);
      }
    } finally {
      setDetailLoading(false);
    }
  }

  useEffect(() => {
    void loadOverview();
  }, []);

  useEffect(() => {
    if (selectedOrderId) {
      void loadOrderDetail(selectedOrderId);
    } else {
      setDetail(null);
    }
  }, [selectedOrderId]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((r) => {
      if (filterMode === 'LOCKED' && !r.isLocked) return false;
      if (filterMode === 'UNLOCKED' && (!r.costingId || r.isLocked)) return false;
      if (filterMode === 'OVER' && r.overBudgetCount === 0 && r.pendingApprovalPoCount === 0 && r.varianceInr <= 0) return false;
      if (filterMode === 'MISSING' && r.hasFixedCost) return false;
      if (q) {
        const hay = `${r.orderNo} ${r.buyerName} ${r.buyerPoNumber} ${r.styleNumber}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [rows, search, filterMode]);

  const selectedRow = useMemo(
    () => rows.find((r) => r.orderId === selectedOrderId) ?? null,
    [rows, selectedOrderId],
  );

  const kpis = useMemo(() => ({
    fixedTotal: rows.reduce((s, r) => s + r.fixedTotalInr, 0),
    committedTotal: rows.reduce((s, r) => s + r.committedPoInr, 0),
    remainingTotal: rows.reduce((s, r) => s + r.remainingInr, 0),
    lockedCount: rows.filter((r) => r.isLocked).length,
    pendingPoCount: rows.reduce((s, r) => s + r.pendingApprovalPoCount, 0),
    overOrders: rows.filter((r) => r.overBudgetCount > 0 || r.varianceInr > 0).length,
  }), [rows]);

  async function handleFixLock(row: BudgetOverviewRow) {
    if (!row.costingId) return;
    setBusyId(row.orderId);
    setError('');
    setNotice('');
    try {
      const res = await authFetch(`/api/costing/${row.costingId}/approve`, {
        method: 'POST',
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(json.error || 'Failed to fix and lock order budget.');
        return;
      }
      setNotice(`Budget fixed & locked for ${row.orderNo} (${row.costingVersionLabel}). Purchase Orders for this order are now capped against these limits.`);
      await loadOverview();
      await loadOrderDetail(row.orderId);
    } finally {
      setBusyId(null);
    }
  }

  async function handleUnlock(row: BudgetOverviewRow) {
    if (!row.costingId) return;
    setBusyId(row.orderId);
    setError('');
    setNotice('');
    try {
      const res = await authFetch(`/api/costing/${row.costingId}/unlock`, {
        method: 'POST',
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(json.error || 'Failed to unlock budget.');
        return;
      }
      setNotice(`Unlocked budget for ${row.orderNo}. You can revise its costing sheet and fix again.`);
      await loadOverview();
      await loadOrderDetail(row.orderId);
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="Budget Fixing"
        subtitle="Fix and lock order-wise budgets for fabric, trims, printing, embroidery, and processing. Every Purchase Order for an order is checked strictly against its fixed budget caps."
        actions={
          <>
            <button
              type="button"
              disabled={!filtered.length}
              onClick={() =>
                exportToCsv(
                  'ayngaran-budget-fixing.csv',
                  filtered.map((r) => ({
                    orderNo: r.orderNo,
                    buyer: r.buyerName,
                    buyerPo: r.buyerPoNumber,
                    style: r.styleNumber,
                    qty: r.orderQty,
                    costingRev: r.costingVersionLabel || 'None',
                    budgetLocked: r.isLocked ? 'Fixed / Locked' : r.hasFixedCost ? 'Draft' : 'Missing',
                    fixedBudgetInr: r.fixedTotalInr,
                    committedPoInr: r.committedPoInr,
                    remainingInr: r.remainingInr,
                    varianceInr: r.varianceInr,
                    pendingApprovalPos: r.pendingApprovalPoCount,
                  })),
                )
              }
              className={btnSecondary}
            >
              <FileDown className="w-3.5 h-3.5" /> Export CSV
            </button>
            <button type="button" onClick={() => void loadOverview()} className={btnSecondary}>
              <RefreshCw className="w-3.5 h-3.5" /> Refresh
            </button>
          </>
        }
      />

      {error && <div className="p-3 rounded-md bg-rose-50 border border-rose-200 text-xs text-rose-800">{error}</div>}
      {notice && <div className="p-3 rounded-md bg-emerald-50 border border-emerald-200 text-xs text-emerald-800">{notice}</div>}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <KpiCard
          label="Total Fixed Budgets"
          value={formatCurrency(kpis.fixedTotal, 'INR')}
          subtext={`${kpis.lockedCount} of ${rows.length} orders locked`}
          tone="navy"
        />
        <KpiCard
          label="Committed in POs"
          value={formatCurrency(kpis.committedTotal, 'INR')}
          subtext="Approved / open / issued POs"
        />
        <KpiCard
          label="Available Balance"
          value={formatCurrency(kpis.remainingTotal, 'INR')}
          subtext="Headroom before cap"
          tone="teal"
        />
        <KpiCard
          label="Over-Budget / Approvals"
          value={`${kpis.overOrders} / ${kpis.pendingPoCount}`}
          subtext="Over-cap orders / pending POs"
          tone={kpis.pendingPoCount > 0 || kpis.overOrders > 0 ? 'rose' : 'default'}
        />
      </div>

      {/* Filters */}
      <div className="bg-white border border-slate-200 rounded-lg p-3.5 flex flex-wrap items-center gap-3">
        <div className="flex-1 min-w-[220px]">
          <input
            className={inputClass}
            placeholder="Search order no, buyer, PO, or style..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <div className="w-52">
          <select
            className={selectClass}
            value={filterMode}
            onChange={(e) => setFilterMode(e.target.value as typeof filterMode)}
          >
            <option value="ALL">All Orders ({rows.length})</option>
            <option value="LOCKED">Fixed &amp; Locked ({rows.filter((r) => r.isLocked).length})</option>
            <option value="UNLOCKED">Draft Costing ({rows.filter((r) => r.costingId && !r.isLocked).length})</option>
            <option value="OVER">Over Budget / Pending PO</option>
            <option value="MISSING">Missing Costing ({rows.filter((r) => !r.hasFixedCost).length})</option>
          </select>
        </div>
      </div>

      {/* Order-Wise Budget Fixing Table */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-xs text-slate-500">
            <Loader2 className="w-4 h-4 animate-spin inline mr-2" />Loading order budgets...
          </div>
        ) : filtered.length === 0 ? (
          <EmptyState
            title="No matching orders for Budget Fixing"
            description="Create a buyer order and costing sheet, or clear the search filter."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-xs font-medium text-slate-500 border-b border-slate-200">
                <tr>
                  <th className="px-4 py-2.5 text-left">Buyer / Order</th>
                  <th className="px-4 py-2.5 text-left">Style / Qty</th>
                  <th className="px-4 py-2.5 text-left">Budget Status</th>
                  <th className="px-4 py-2.5 text-right">Fixed Budget</th>
                  <th className="px-4 py-2.5 text-right">PO Committed</th>
                  <th className="px-4 py-2.5 text-right">Remaining</th>
                  <th className="px-4 py-2.5 text-right">Variance</th>
                  <th className="px-4 py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((r) => {
                  const selected = r.orderId === selectedOrderId;
                  const isOver = r.overBudgetCount > 0 || r.varianceInr > 0;
                  return (
                    <tr
                      key={r.orderId}
                      onClick={() => setSelectedOrderId(r.orderId)}
                      className={`cursor-pointer transition-colors ${
                        selected ? 'bg-teal-50/70' : 'hover:bg-slate-50'
                      }`}
                    >
                      <td className="px-4 py-3 text-xs">
                        <div className="font-semibold text-[#0F223D]">{r.buyerName || '—'}</div>
                        <div className="font-mono text-[11px] text-slate-500">
                          {r.orderNo}{r.buyerPoNumber ? ` · PO ${r.buyerPoNumber}` : ''}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-xs">
                        <div className="font-medium text-slate-800">{r.styleNumber}</div>
                        <div className="font-mono text-[11px] text-slate-500">{formatNumber(r.orderQty)} pcs</div>
                      </td>
                      <td className="px-4 py-3 text-xs">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {r.isLocked ? (
                            <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold">
                              <Lock className="w-3 h-3" /> Fixed ({r.costingVersionLabel})
                            </span>
                          ) : r.hasFixedCost ? (
                            <StatusText status={r.costingStatus || 'Draft'} />
                          ) : (
                            <span className="text-slate-400">No Costing</span>
                          )}
                          {r.pendingApprovalPoCount > 0 && (
                            <span className="inline-flex items-center gap-1 text-amber-700 font-semibold">
                              <ShieldAlert className="w-3 h-3" /> {r.pendingApprovalPoCount} PO hold
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-xs font-semibold text-[#0F223D]">
                        {formatCurrency(r.fixedTotalInr, 'INR')}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-xs text-slate-700">
                        {formatCurrency(r.committedPoInr, 'INR')}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-xs text-[#0F766E] font-medium">
                        {formatCurrency(r.remainingInr, 'INR')}
                      </td>
                      <td className={`px-4 py-3 text-right font-mono text-xs font-semibold ${isOver ? 'text-rose-700' : 'text-emerald-700'}`}>
                        {r.hasFixedCost ? (
                          `${r.varianceInr > 0 ? '+' : ''}${formatCurrency(r.varianceInr, 'INR')}`
                        ) : (
                          '—'
                        )}
                      </td>
                      <td
                        className="px-4 py-3 text-right whitespace-nowrap"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="inline-flex items-center gap-1.5">
                          {r.costingId && !r.isLocked && canApprove && (
                            <button
                              type="button"
                              disabled={busyId === r.orderId}
                              onClick={() => void handleFixLock(r)}
                              className={`${btnTeal} !py-1 !px-2.5 !text-[11px]`}
                            >
                              {busyId === r.orderId ? <Loader2 className="w-3 h-3 animate-spin" /> : <><Lock className="w-3 h-3" /> Fix Budget</>}
                            </button>
                          )}
                          {r.costingId && r.isLocked && isAdmin && (
                            <button
                              type="button"
                              disabled={busyId === r.orderId}
                              onClick={() => void handleUnlock(r)}
                              className={`${btnSecondary} !py-1 !px-2.5 !text-[11px]`}
                              title="Unlock to revise budget"
                            >
                              <Unlock className="w-3 h-3" /> Unlock
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => onOpenCosting(r.buyerId, r.orderId)}
                            className={`${btnSecondary} !py-1 !px-2.5 !text-[11px]`}
                            title="Open Costing Sheet for this order"
                          >
                            <ExternalLink className="w-3 h-3" /> Costing
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Detailed Line-by-Line Budget Mapping for Selected Order */}
      {selectedRow && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-base font-semibold text-[#0F223D]">
                Order Budget Breakdown — {selectedRow.orderNo} ({selectedRow.styleNumber})
              </h2>
              <p className="text-xs text-slate-500">
                {selectedRow.buyerName} · {formatNumber(selectedRow.orderQty)} pcs
                {selectedRow.approvedBy ? ` · Fixed by ${selectedRow.approvedBy}` : ''}
              </p>
            </div>
            {!selectedRow.hasFixedCost && (
              <button
                type="button"
                onClick={() => onOpenCosting(selectedRow.buyerId, selectedRow.orderId)}
                className={btnPrimary}
              >
                Create Costing Sheet to Fix Budget
              </button>
            )}
          </div>

          {detailLoading ? (
            <div className="bg-white border border-slate-200 rounded-lg p-6 text-center text-xs text-slate-500">
              <Loader2 className="w-4 h-4 animate-spin inline mr-2" />Loading line-by-line budget mapping...
            </div>
          ) : detail && (detail.lineRollup ?? []).length > 0 ? (
            <>
              <PoCostMappingPanel
                title={`Fixed Budget vs PO Commitments — ${selectedRow.orderNo}`}
                versionLabel={detail.costingVersionLabel}
                orderQty={detail.orderQty}
                rows={detail.lineRollup ?? []}
                defaultExpanded
              />
              {(detail.pendingApprovalPos ?? []).length > 0 && (
                <div className="bg-amber-50 border border-amber-300 rounded-lg p-4 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs font-semibold text-amber-900">
                      <ShieldAlert className="w-4 h-4 text-amber-600" />
                      {(detail.pendingApprovalPos ?? []).length} Purchase Order(s) Exceed Fixed Budget — Admin Approval Required
                    </div>
                    <button
                      type="button"
                      onClick={onOpenPurchasing}
                      className={`${btnSecondary} !py-1 !px-2.5 !text-[11px]`}
                    >
                      Review in Purchasing
                    </button>
                  </div>
                  <div className="divide-y divide-amber-200 text-xs">
                    {(detail.pendingApprovalPos ?? []).map((p) => (
                      <div key={p.id} className="py-2 flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <span className="font-mono font-semibold text-amber-950">{p.poNumber}</span>
                          <span className="ml-2 text-amber-800">{p.costApprovalReason || 'Exceeds fixed costing line cap.'}</span>
                        </div>
                        <span className="font-mono font-semibold text-amber-950">
                          {formatCurrency(p.totalAmount, p.currency)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
              {detail.isLocked && (detail.pendingApprovalPos ?? []).length === 0 && (
                <div className="flex items-center gap-2 text-xs text-emerald-700 font-medium">
                  <CheckCircle2 className="w-4 h-4" />
                  All POs for {selectedRow.orderNo} are currently within fixed budget caps.
                </div>
              )}
            </>
          ) : (
            <div className="bg-white border border-slate-200 rounded-lg p-6 text-center text-xs text-slate-500">
              No saved costing lines found for <strong>{selectedRow.orderNo}</strong> yet. Open its costing sheet to define fabric, trims, printing, and manufacturing budgets.
            </div>
          )}
        </div>
      )}
    </div>
  );
}

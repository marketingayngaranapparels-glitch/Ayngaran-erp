import { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Download,
  FileDown,
  Loader2,
  Lock,
  RefreshCw,
  RotateCcw,
  XCircle,
} from 'lucide-react';
import { authFetch } from '../../lib/firebase.ts';
import { exportOrderPnlClosurePdf, exportToCsv } from '../../lib/export-utils.ts';
import {
  EmptyState,
  FormField,
  KpiCard,
  Modal,
  PageHeader,
  StatusText,
  btnDanger,
  btnPrimary,
  btnSecondary,
  btnTeal,
  inputClass,
  selectClass,
  textareaClass,
} from '../ui/Primitives.tsx';

interface ChecklistItem {
  key: string;
  label: string;
  passed: boolean;
}

interface OrderPnlRow {
  orderId: number;
  orderNo: string;
  buyerId?: number;
  buyerPoNumber: string;
  buyerName: string;
  styleNumber: string;
  status: string;
  currency: string;
  confirmedQty: number;
  shippedQty: number;
  producedQty: number;
  confirmedRevenueInr: number;
  shippedRevenueInr: number;
  budgetInr: number;
  poCommitmentInr: number;
  jobWorkCostInr: number;
  fabricLossKg: number;
  actualInvoicedCostInr: number;
  actualPaidCostInr: number;
  buyerReceivedInr: number;
  effectiveCostInr: number;
  costPerGarmentInr: number;
  profitInr: number;
  marginPct: number;
  budgetVarianceInr: number;
  costType: string;
  checklist: ChecklistItem[];
  readyToClose: boolean;
  latestClosure: {
    id: number;
    action: string;
    closedBy: string;
    remarks: string;
    createdAt?: string;
  } | null;
}

const fmtInr = (n: number) => `₹${Math.round(Number(n || 0)).toLocaleString('en-IN')}`;

export function OrderPnlView({
  canApprove,
  isAdmin,
  userRole,
  activeBuyerId = null,
}: {
  canApprove: boolean;
  isAdmin: boolean;
  userRole: string;
  activeBuyerId?: number | null;
}) {
  const [rows, setRows] = useState<OrderPnlRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [filterMode, setFilterMode] = useState<'all' | 'open' | 'ready' | 'closed'>('all');
  const [search, setSearch] = useState('');

  // Close modal
  const [selected, setSelected] = useState<OrderPnlRow | null>(null);
  const [remarks, setRemarks] = useState('');
  const [forceClose, setForceClose] = useState(false);
  const [busyAction, setBusyAction] = useState(false);

  // Reopen modal
  const [reopenTarget, setReopenTarget] = useState<OrderPnlRow | null>(null);
  const [reopenRemarks, setReopenRemarks] = useState('');

  const canCloseOrders = isAdmin || ['Managing Director', 'General Manager', 'Accounts Manager'].includes(userRole) || canApprove;
  const canReopen = userRole === 'Managing Director';

  async function loadAll() {
    setLoading(true);
    setError('');
    try {
      const res = await authFetch('/api/order-pnl');
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Failed to load order P&L.');
      setRows(await res.json());
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to load order P&L.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadAll();
  }, []);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((r) => {
      if (activeBuyerId && r.buyerId && r.buyerId !== activeBuyerId) return false;
      if (filterMode === 'open' && r.status === 'Closed') return false;
      if (filterMode === 'ready' && (r.status === 'Closed' || !r.readyToClose)) return false;
      if (filterMode === 'closed' && r.status !== 'Closed') return false;
      if (q) {
        const hay = `${r.orderNo} ${r.buyerPoNumber} ${r.buyerName} ${r.styleNumber}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [rows, activeBuyerId, filterMode, search]);

  const kpis = useMemo(() => {
    const totalRevenue = filtered.reduce((s, r) => s + (r.shippedRevenueInr > 0 ? r.shippedRevenueInr : r.confirmedRevenueInr), 0);
    const totalBudget = filtered.reduce((s, r) => s + Number(r.budgetInr || 0), 0);
    const totalEffectiveCost = filtered.reduce((s, r) => s + Number(r.effectiveCostInr || 0), 0);
    const netProfit = filtered.reduce((s, r) => s + Number(r.profitInr || 0), 0);
    const closedCount = rows.filter((r) => r.status === 'Closed').length;
    const readyCount = rows.filter((r) => r.status !== 'Closed' && r.readyToClose).length;
    return { totalRevenue, totalBudget, totalEffectiveCost, netProfit, closedCount, readyCount };
  }, [filtered, rows]);

  function openCloseModal(row: OrderPnlRow) {
    setSelected(row);
    setRemarks('');
    setForceClose(false);
    setError('');
  }

  async function handleCloseOrder() {
    if (!selected) return;
    setBusyAction(true);
    setError('');
    setNotice('');
    try {
      const res = await authFetch(`/api/orders/${selected.orderId}/close`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ remarks, force: forceClose }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Failed to close order.');
      setNotice(`Order ${selected.orderNo} closed successfully.`);
      setSelected(null);
      await loadAll();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Order closure failed.');
    } finally {
      setBusyAction(false);
    }
  }

  async function handleReopenOrder() {
    if (!reopenTarget) return;
    setBusyAction(true);
    setError('');
    setNotice('');
    try {
      const res = await authFetch(`/api/orders/${reopenTarget.orderId}/reopen`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ remarks: reopenRemarks || 'Reopened by Managing Director' }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Failed to reopen order.');
      setNotice(`Order ${reopenTarget.orderNo} reopened.`);
      setReopenTarget(null);
      setReopenRemarks('');
      await loadAll();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Reopen failed.');
    } finally {
      setBusyAction(false);
    }
  }

  function handleExportCsv() {
    exportToCsv(
      `Ayngaran_OrderPnL_${new Date().toISOString().slice(0, 10)}.csv`,
      filtered.map((r) => ({
        OrderNo: r.orderNo,
        BuyerPO: r.buyerPoNumber,
        Buyer: r.buyerName,
        Style: r.styleNumber,
        Status: r.status,
        ConfirmedQty: r.confirmedQty,
        ShippedQty: r.shippedQty,
        ConfirmedRevenueINR: r.confirmedRevenueInr,
        ShippedRevenueINR: r.shippedRevenueInr,
        BudgetINR: r.budgetInr,
        POCommitINR: r.poCommitmentInr,
        JobWorkINR: r.jobWorkCostInr,
        FabricLossKg: r.fabricLossKg,
        ActualInvoicedINR: r.actualInvoicedCostInr,
        ActualPaidINR: r.actualPaidCostInr,
        EffectiveCostINR: r.effectiveCostInr,
        CostBasis: r.costType,
        ProfitINR: r.profitInr,
        MarginPct: r.marginPct,
        BudgetVarianceINR: r.budgetVarianceInr,
        ReadinessPassed: `${r.checklist.filter((c) => c.passed).length}/6`,
      })),
    );
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="Order-Wise Profit & Loss & Closure"
        subtitle="Compare confirmed & shipped revenue against costing budgets, PO commitments, job work losses, and actual invoiced costs before closing orders."
        actions={
          <button type="button" onClick={handleExportCsv} disabled={!filtered.length} className={btnSecondary}>
            <Download className="w-3.5 h-3.5" /> Export CSV
          </button>
        }
      />

      {error && <div className="p-3 rounded-md bg-rose-50 border border-rose-200 text-xs text-rose-800">{error}</div>}
      {notice && <div className="p-3 rounded-md bg-emerald-50 border border-emerald-200 text-xs text-emerald-800">{notice}</div>}

      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3.5">
        <KpiCard label="Total Revenue" value={fmtInr(kpis.totalRevenue)} tone="navy" />
        <KpiCard label="Total Budget" value={fmtInr(kpis.totalBudget)} />
        <KpiCard label="Effective Cost" value={fmtInr(kpis.totalEffectiveCost)} tone="amber" />
        <KpiCard label="Net Profit" value={fmtInr(kpis.netProfit)} tone={kpis.netProfit >= 0 ? 'teal' : 'rose'} />
        <KpiCard label="Ready to Close" value={kpis.readyCount} tone="teal" />
        <KpiCard label="Closed Orders" value={kpis.closedCount} tone="navy" />
      </div>

      {/* Filters */}
      <div className="bg-white border border-slate-200 rounded-lg p-3.5 flex flex-wrap items-center gap-3">
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search order, PO, buyer, or style..."
          className={`${inputClass} max-w-xs`}
        />
        <select value={filterMode} onChange={(e) => setFilterMode(e.target.value as 'all' | 'open' | 'ready' | 'closed')} className={`${selectClass} w-auto min-w-[160px]`}>
          <option value="all">All Orders</option>
          <option value="open">Open Orders</option>
          <option value="ready">Ready to Close (6/6)</option>
          <option value="closed">Closed Orders</option>
        </select>
        <button type="button" onClick={() => void loadAll()} className={`${btnSecondary} ml-auto`}>
          <RefreshCw className="w-3.5 h-3.5" /> Refresh
        </button>
      </div>

      {/* Table */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        {loading ? (
          <div className="p-10 text-center text-sm text-slate-500">Calculating order-wise P&L...</div>
        ) : filtered.length === 0 ? (
          <div className="p-6">
            <EmptyState title="No orders match this filter" description="Adjust your search or status filter to inspect order profitability." />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left border-collapse">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="px-3 py-2.5 font-semibold whitespace-nowrap">Order / Buyer / Style</th>
                  <th className="px-3 py-2.5 font-semibold text-right whitespace-nowrap">Qty (Conf/Ship)</th>
                  <th className="px-3 py-2.5 font-semibold text-right whitespace-nowrap">Revenue (INR)</th>
                  <th className="px-3 py-2.5 font-semibold text-right whitespace-nowrap">Budget (INR)</th>
                  <th className="px-3 py-2.5 font-semibold text-right whitespace-nowrap">PO Commit</th>
                  <th className="px-3 py-2.5 font-semibold text-right whitespace-nowrap">Job Work / Loss</th>
                  <th className="px-3 py-2.5 font-semibold text-right whitespace-nowrap">Effective Cost</th>
                  <th className="px-3 py-2.5 font-semibold text-right whitespace-nowrap">Profit / Margin</th>
                  <th className="px-3 py-2.5 font-semibold text-center whitespace-nowrap">Checklist</th>
                  <th className="px-3 py-2.5 font-semibold text-right whitespace-nowrap">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((r) => {
                  const passed = r.checklist.filter((c) => c.passed).length;
                  const revenue = r.shippedRevenueInr > 0 ? r.shippedRevenueInr : r.confirmedRevenueInr;
                  return (
                    <tr key={r.orderId} className="hover:bg-slate-50/70">
                      <td className="px-3 py-2.5 min-w-[180px]">
                        <div className="font-semibold text-[#0F223D] flex items-center gap-1.5">
                          {r.status === 'Closed' && <Lock className="w-3 h-3 text-slate-500" />}
                          {r.orderNo}
                          {r.buyerPoNumber && <span className="text-[10px] font-normal text-slate-500">({r.buyerPoNumber})</span>}
                        </div>
                        <div className="text-[11px] text-slate-600">{r.buyerName} · {r.styleNumber}</div>
                        <div className="mt-0.5"><StatusText status={r.status} /></div>
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums whitespace-nowrap">
                        <div>{r.confirmedQty.toLocaleString('en-IN')}</div>
                        <div className="text-[11px] text-slate-500">Ship: {r.shippedQty.toLocaleString('en-IN')}</div>
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums whitespace-nowrap font-semibold text-[#0F223D]">
                        {fmtInr(revenue)}
                        {r.shippedRevenueInr > 0 && <div className="text-[10px] font-sans font-normal text-emerald-700">Shipped</div>}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums whitespace-nowrap">
                        {r.budgetInr > 0 ? fmtInr(r.budgetInr) : <span className="text-slate-400">No costing</span>}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums whitespace-nowrap">
                        {fmtInr(r.poCommitmentInr)}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums whitespace-nowrap">
                        <div>{fmtInr(r.jobWorkCostInr)}</div>
                        {r.fabricLossKg > 0 && <div className="text-[10px] text-amber-700">Loss {r.fabricLossKg.toFixed(1)} kg</div>}
                      </td>
                      <td className="px-3 py-2.5 text-right whitespace-nowrap">
                        <div className="font-mono font-semibold text-slate-900">{fmtInr(r.effectiveCostInr)}</div>
                        <div className={`text-[10px] font-medium ${r.costType === 'Actual Invoiced' ? 'text-emerald-700' : 'text-amber-700'}`}>
                          {r.costType}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums whitespace-nowrap">
                        <div className={`font-semibold ${r.profitInr >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
                          {fmtInr(r.profitInr)}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {r.marginPct.toFixed(1)}%
                          {r.budgetInr > 0 && (
                            <span className={r.budgetVarianceInr >= 0 ? ' text-emerald-700' : ' text-rose-700'}>
                              {' '}· Var {fmtInr(r.budgetVarianceInr)}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-center whitespace-nowrap">
                        <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                          r.readyToClose ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'
                        }`}>
                          {passed}/6
                        </span>
                      </td>
                      <td className="px-3 py-2.5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => void exportOrderPnlClosurePdf(r)}
                            title="Download P&L Summary PDF"
                            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold rounded-md border border-slate-200 text-[#0F223D] hover:bg-slate-100 cursor-pointer"
                          >
                            <FileDown className="w-3 h-3" /> PDF
                          </button>
                          {r.status !== 'Closed' && canCloseOrders && (
                            <button
                              type="button"
                              onClick={() => openCloseModal(r)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold rounded-md bg-[#0F766E] text-white hover:bg-[#0D9488] cursor-pointer"
                            >
                              <Lock className="w-3 h-3" /> Close
                            </button>
                          )}
                          {r.status === 'Closed' && canReopen && (
                            <button
                              type="button"
                              onClick={() => { setReopenTarget(r); setReopenRemarks(''); }}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold rounded-md border border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100 cursor-pointer"
                            >
                              <RotateCcw className="w-3 h-3" /> Reopen
                            </button>
                          )}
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

      {/* Checklist & Close Order Modal */}
      <Modal
        open={Boolean(selected)}
        title={selected ? `Order Closure Checklist — ${selected.orderNo}` : 'Order Closure'}
        onClose={() => setSelected(null)}
        maxWidth="max-w-lg"
      >
        {selected && (
          <div className="space-y-4">
            <div className="grid grid-cols-3 gap-2.5 p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs">
              <div>
                <div className="text-slate-500">Revenue</div>
                <div className="font-mono font-semibold text-[#0F223D]">
                  {fmtInr(selected.shippedRevenueInr > 0 ? selected.shippedRevenueInr : selected.confirmedRevenueInr)}
                </div>
              </div>
              <div>
                <div className="text-slate-500">Effective Cost</div>
                <div className="font-mono font-semibold text-slate-900">{fmtInr(selected.effectiveCostInr)}</div>
              </div>
              <div>
                <div className="text-slate-500">Net Profit</div>
                <div className={`font-mono font-semibold ${selected.profitInr >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
                  {fmtInr(selected.profitInr)} ({selected.marginPct.toFixed(1)}%)
                </div>
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="text-xs font-semibold text-slate-700">6-Point Closure Gate</div>
              {selected.checklist.map((item) => (
                <div key={item.key} className="flex items-center justify-between px-3 py-2 rounded-md border border-slate-200 text-xs">
                  <span className="text-slate-800">{item.label}</span>
                  {item.passed ? (
                    <span className="inline-flex items-center gap-1 font-semibold text-emerald-700">
                      <CheckCircle2 className="w-3.5 h-3.5" /> Passed
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 font-semibold text-amber-700">
                      <XCircle className="w-3.5 h-3.5" /> Pending
                    </span>
                  )}
                </div>
              ))}
            </div>

            {!selected.readyToClose && (
              <label className="flex items-start gap-2 p-3 rounded-md bg-amber-50 border border-amber-200 text-xs text-amber-900 cursor-pointer">
                <input
                  type="checkbox"
                  checked={forceClose}
                  onChange={(e) => setForceClose(e.target.checked)}
                  className="mt-0.5 rounded border-amber-400"
                />
                <span>
                  <strong>Manager Override:</strong> Close this order despite pending checklist items (requires written reason below).
                </span>
              </label>
            )}

            <FormField label={selected.readyToClose ? 'Closure Remarks (optional)' : 'Manager Override Reason (min 5 chars)'} required={!selected.readyToClose && forceClose}>
              <textarea
                rows={2}
                value={remarks}
                onChange={(e) => setRemarks(e.target.value)}
                placeholder="Document final reconciliation notes..."
                className={textareaClass}
              />
            </FormField>

            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setSelected(null)} className={btnSecondary}>Cancel</button>
              <button
                type="button"
                disabled={busyAction || (!selected.readyToClose && (!forceClose || remarks.trim().length < 5))}
                onClick={() => void handleCloseOrder()}
                className={selected.readyToClose ? btnTeal : btnPrimary}
              >
                {busyAction && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <Lock className="w-3.5 h-3.5" /> Confirm Close Order
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* Reopen Modal */}
      <Modal
        open={Boolean(reopenTarget)}
        title={reopenTarget ? `Reopen Order ${reopenTarget.orderNo}` : 'Reopen Order'}
        onClose={() => setReopenTarget(null)}
        maxWidth="max-w-md"
      >
        <div className="space-y-4">
          <p className="text-sm text-slate-600">
            Reopening sets the order back to <strong>Confirmed</strong> and records an audit entry in closure history.
          </p>
          <FormField label="Reason for Reopening">
            <textarea rows={2} value={reopenRemarks} onChange={(e) => setReopenRemarks(e.target.value)} className={textareaClass} />
          </FormField>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setReopenTarget(null)} className={btnSecondary}>Cancel</button>
            <button type="button" disabled={busyAction} onClick={() => void handleReopenOrder()} className={btnDanger}>
              {busyAction && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              Reopen Order
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}

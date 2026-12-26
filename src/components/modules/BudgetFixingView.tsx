import { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  FileDown,
  FileText,
  GitBranch,
  Loader2,
  Lock,
  RefreshCw,
  Save,
  ShieldAlert,
  Unlock,
  Upload,
} from 'lucide-react';
import { authFetch } from '../../lib/firebase.ts';
import { formatCurrency, formatNumber } from '../../lib/erp-constants.ts';
import { exportToCsv } from '../../lib/export-utils.ts';
import {
  computeCostingTemplate,
  createBlankCostingTemplate,
  legacySheetToTemplate,
  parseCostingTemplateJson,
  templateToLegacyItems,
  type CostingTemplateData,
} from '../../lib/costing-template.ts';
import { CostingTemplateSheet } from './CostingTemplateSheet.tsx';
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

interface CostingSheetRecord {
  id: number;
  buyerId: number | null;
  orderId: number | null;
  styleNumber: string;
  versionNo: number;
  currency: string;
  orderQty: number;
  profitMarginPct: number;
  fabricItemsJson: string;
  trimsItemsJson: string;
  printingItemsJson: string;
  manufacturingItemsJson: string;
  otherCostsJson: string;
  templateJson: string;
  techpackName?: string;
  techpackAttachmentId?: number | null;
  techpackDataUrl?: string;
  status: string;
  isLocked: boolean;
  approvedBy: string;
  approvedAt: string;
  notes: string;
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const str = String(reader.result || '');
      resolve(str.includes(',') ? str.split(',')[1] : str);
    };
    reader.onerror = () => reject(new Error('Failed to read file.'));
    reader.readAsDataURL(file);
  });
}

function buildTemplateFromSheet(
  sheet: CostingSheetRecord | null,
  order: BudgetOverviewRow,
): CostingTemplateData {
  if (!sheet) {
    const blank = createBlankCostingTemplate(order.orderQty || 500);
    return {
      ...blank,
      enabled: true,
      styleLabel: order.styleNumber || '',
      description: `${order.styleNumber || order.orderNo} — ${order.buyerName}`,
      qtyTop: order.orderQty || 500,
    };
  }
  const parsed = parseCostingTemplateJson(sheet.templateJson);
  if (parsed) return { ...parsed, enabled: true };
  try {
    const fab = JSON.parse(sheet.fabricItemsJson || '[]');
    const tr = JSON.parse(sheet.trimsItemsJson || '[]');
    const pr = JSON.parse(sheet.printingItemsJson || '[]');
    const mf = JSON.parse(sheet.manufacturingItemsJson || '[]');
    const ot = JSON.parse(sheet.otherCostsJson || '[]');
    return legacySheetToTemplate({
      styleNumber: sheet.styleNumber || order.styleNumber,
      description: sheet.styleNumber || order.orderNo,
      orderQty: sheet.orderQty || order.orderQty || 500,
      profitMarginPct: sheet.profitMarginPct || 10,
      fabricItems: Array.isArray(fab) ? fab : [],
      trimsItems: Array.isArray(tr) ? tr : [],
      printingItems: Array.isArray(pr) ? pr : [],
      manufacturingItems: Array.isArray(mf) ? mf : [],
      otherCosts: Array.isArray(ot) ? ot : [],
    });
  } catch {
    return createBlankCostingTemplate(order.orderQty || 500);
  }
}

export function BudgetFixingView({
  canCreate = false,
  canEdit = false,
  canApprove,
  isAdmin,
  onOpenPurchasing,
}: {
  canCreate?: boolean;
  canEdit?: boolean;
  canApprove: boolean;
  isAdmin: boolean;
  onOpenCosting?: (buyerId: number, orderId: number) => void;
  onOpenPurchasing: () => void;
}) {
  const [rows, setRows] = useState<BudgetOverviewRow[]>([]);
  const [sheets, setSheets] = useState<CostingSheetRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [search, setSearch] = useState('');
  const [filterMode, setFilterMode] = useState<'ALL' | 'LOCKED' | 'UNLOCKED' | 'OVER' | 'MISSING'>('ALL');
  const [selectedOrderId, setSelectedOrderId] = useState<number | null>(null);
  const [workspaceTab, setWorkspaceTab] = useState<'sheet' | 'mapping'>('sheet');

  // Embedded editable costing/budget sheet state
  const [templateData, setTemplateData] = useState<CostingTemplateData>(() => createBlankCostingTemplate(500));
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [busyAction, setBusyAction] = useState('');
  const [sourceFileLabel, setSourceFileLabel] = useState('');
  const [extractionWarnings, setExtractionWarnings] = useState<string[]>([]);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // PO variance detail
  const [detail, setDetail] = useState<OrderBudgetApiResponse | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);

  async function loadAll(keepSelectedId?: number | null) {
    setLoading(true);
    setError('');
    try {
      const [ovRes, cRes] = await Promise.all([
        authFetch('/api/budgets/overview'),
        authFetch('/api/costing'),
      ]);
      const ovJson = await ovRes.json().catch(() => ({}));
      if (!ovRes.ok) {
        setError(ovJson.error || 'Failed to load budget fixing overview.');
        return;
      }
      const list = (ovJson.rows ?? []) as BudgetOverviewRow[];
      setRows(list);
      if (cRes.ok) {
        const cJson = await cRes.json();
        setSheets(Array.isArray(cJson) ? cJson : []);
      }
      const targetId = keepSelectedId ?? selectedOrderId;
      if (!targetId && list.length > 0) {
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
      setDetail(res.ok ? await res.json() : null);
    } finally {
      setDetailLoading(false);
    }
  }

  useEffect(() => {
    void loadAll();
  }, []);

  const selectedRow = useMemo(
    () => rows.find((r) => r.orderId === selectedOrderId) ?? null,
    [rows, selectedOrderId],
  );

  const selectedSheet = useMemo(() => {
    if (!selectedRow) return null;
    if (selectedRow.costingId) {
      const exact = sheets.find((s) => s.id === selectedRow.costingId);
      if (exact) return exact;
    }
    const candidates = sheets
      .filter((s) => s.orderId === selectedRow.orderId)
      .sort((a, b) => (b.versionNo || 0) - (a.versionNo || 0) || b.id - a.id);
    return candidates[0] ?? null;
  }, [selectedRow, sheets]);

  useEffect(() => {
    if (selectedRow) {
      setTemplateData(buildTemplateFromSheet(selectedSheet, selectedRow));
      setDirty(false);
      setSourceFileLabel(selectedSheet?.techpackName || '');
      setExtractionWarnings([]);
      void loadOrderDetail(selectedRow.orderId);
    } else {
      setDetail(null);
    }
  }, [selectedRow?.orderId, selectedSheet?.id]);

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

  const kpis = useMemo(() => ({
    fixedTotal: rows.reduce((s, r) => s + r.fixedTotalInr, 0),
    committedTotal: rows.reduce((s, r) => s + r.committedPoInr, 0),
    remainingTotal: rows.reduce((s, r) => s + r.remainingInr, 0),
    lockedCount: rows.filter((r) => r.isLocked).length,
    pendingPoCount: rows.reduce((s, r) => s + r.pendingApprovalPoCount, 0),
    overOrders: rows.filter((r) => r.overBudgetCount > 0 || r.varianceInr > 0).length,
  }), [rows]);

  const isSheetLocked = Boolean(selectedSheet?.isLocked || selectedSheet?.status === 'Approved');
  const canModifySheet = Boolean(
    selectedRow &&
      (selectedSheet ? (canEdit && (!isSheetLocked || isAdmin)) : canCreate),
  );

  const liveCalc = useMemo(() => computeCostingTemplate(templateData), [templateData]);
  const liveOrderQty = Math.max(1, Number(templateData.qtyTop || selectedRow?.orderQty || 1));

  async function handleUploadAttachedSheet(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file || !selectedRow) return;
    setError('');
    setNotice('');
    setExtractionWarnings([]);
    const allowed = ['application/pdf', 'image/png', 'image/jpeg', 'image/webp'];
    if (!allowed.includes(file.type.toLowerCase())) {
      setError('Please upload a PDF, PNG, JPG, or WEBP costing sheet.');
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setError('File is too large. Please keep it under 10 MB.');
      return;
    }
    setUploading(true);
    try {
      const base64 = await fileToBase64(file);
      const res = await authFetch('/api/costing/extract-pdf', {
        method: 'POST',
        body: JSON.stringify({
          fileName: file.name,
          mimeType: file.type,
          fileDataBase64: base64,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(json.error || 'Could not extract costing lines from this attached sheet.');
        return;
      }
      const ext = json.extracted ?? {};
      const nextTpl = legacySheetToTemplate({
        styleNumber: ext.styleNumber || selectedRow.styleNumber,
        description: ext.description || `${selectedRow.styleNumber} — ${selectedRow.buyerName}`,
        orderQty: Number(ext.orderQty || selectedRow.orderQty || 500),
        profitMarginPct: Number(ext.profitMarginPct) > 0 ? Number(ext.profitMarginPct) : 10,
        fabricItems: Array.isArray(ext.fabricItems) ? ext.fabricItems : [],
        trimsItems: Array.isArray(ext.trimsItems) ? ext.trimsItems : [],
        printingItems: Array.isArray(ext.printingItems) ? ext.printingItems : [],
        manufacturingItems: Array.isArray(ext.manufacturingItems) ? ext.manufacturingItems : [],
        otherCosts: Array.isArray(ext.otherCosts) ? ext.otherCosts : [],
      });
      setTemplateData({ ...nextTpl, enabled: true });
      setDirty(true);
      setSourceFileLabel(file.name);
      setExtractionWarnings(Array.isArray(ext.warnings) ? ext.warnings : []);
      setWorkspaceTab('sheet');
      setNotice(
        `Loaded all fabric, trims, accessories, and process budgets from "${file.name}". Review the cells below and click "Save & Fix Budget" to lock these limits for ${selectedRow.orderNo}.`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to process attached sheet.');
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  }

  async function saveSheetAndOptionallyFix(lockAfterSave: boolean) {
    if (!selectedRow) return;
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const legacy = templateToLegacyItems(templateData);
      const payload = {
        buyerId: selectedRow.buyerId,
        orderId: selectedRow.orderId,
        styleNumber: templateData.styleLabel?.trim() || selectedRow.styleNumber,
        currency: 'INR',
        orderQty: liveOrderQty,
        profitMarginPct: Number(templateData.marginPct || 10),
        fabricItems: legacy.fabricItems,
        trimsItems: legacy.trimsItems,
        printingItems: legacy.printingItems,
        manufacturingItems: legacy.manufacturingItems,
        otherCosts: legacy.otherCosts,
        notes: [
          selectedSheet?.notes || '',
          sourceFileLabel && !(selectedSheet?.notes || '').includes(sourceFileLabel)
            ? `Budget Sheet Source: ${sourceFileLabel}`
            : '',
        ].filter(Boolean).join(' | '),
        templateJson: JSON.stringify({ ...templateData, enabled: true }),
      };

      const isUpdate = Boolean(selectedSheet && (!isSheetLocked || isAdmin));
      const res = await authFetch(
        isUpdate ? `/api/costing/${selectedSheet!.id}` : '/api/costing',
        {
          method: isUpdate ? 'PUT' : 'POST',
          body: JSON.stringify(payload),
        },
      );
      const saved = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(saved.error || 'Failed to save budget sheet.');
        return;
      }

      const sheetId = saved.id ?? selectedSheet?.id;
      if (lockAfterSave && sheetId && canApprove) {
        const lockRes = await authFetch(`/api/costing/${sheetId}/approve`, { method: 'POST' });
        const lockJson = await lockRes.json().catch(() => ({}));
        if (!lockRes.ok) {
          setError(lockJson.error || 'Sheet saved, but failed to lock budget.');
          setDirty(false);
          await loadAll(selectedRow.orderId);
          await loadOrderDetail(selectedRow.orderId);
          return;
        }
        setNotice(
          `Budget fixed & locked for ${selectedRow.orderNo} — all fabric, trims, accessories & process POs are now capped against this sheet.`,
        );
      } else {
        setNotice(
          `Saved budget costing sheet for ${selectedRow.orderNo}. Click "Save & Fix Budget" to lock PO caps.`,
        );
      }

      setDirty(false);
      await loadAll(selectedRow.orderId);
      await loadOrderDetail(selectedRow.orderId);
    } finally {
      setSaving(false);
    }
  }

  async function handleUnlock() {
    if (!selectedRow || !selectedSheet) return;
    setBusyAction('unlock');
    setError('');
    setNotice('');
    try {
      const res = await authFetch(`/api/costing/${selectedSheet.id}/unlock`, { method: 'POST' });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(json.error || 'Failed to unlock budget.');
        return;
      }
      setNotice(`Unlocked budget sheet for ${selectedRow.orderNo}. You can edit any line item and re-fix.`);
      await loadAll(selectedRow.orderId);
      await loadOrderDetail(selectedRow.orderId);
    } finally {
      setBusyAction('');
    }
  }

  async function handleNewRevision() {
    if (!selectedRow || !selectedSheet) return;
    setBusyAction('revise');
    setError('');
    setNotice('');
    try {
      const res = await authFetch(`/api/costing/${selectedSheet.id}/revise`, {
        method: 'POST',
        body: JSON.stringify({ revisionReason: 'Updated budget fixing revision' }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(json.error || 'Failed to create revision.');
        return;
      }
      setNotice(`Created unlocked Revision v${json.versionNo} for ${selectedRow.orderNo} (previous locked budget preserved).`);
      await loadAll(selectedRow.orderId);
      await loadOrderDetail(selectedRow.orderId);
    } finally {
      setBusyAction('');
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="Budget Fixing"
        subtitle="Fix all fabric, fabric process, trims, accessories, printing, embroidery, and CMT budgets directly along with the costing sheet for each buyer order. POs exceeding these fixed caps require Admin approval."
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
            <button type="button" onClick={() => void loadAll(selectedOrderId)} className={btnSecondary}>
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

      {/* Order Picker & Filter Bar */}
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

      {/* Compact Order List */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-xs text-slate-500">
            <Loader2 className="w-4 h-4 animate-spin inline mr-2" />Loading order budgets...
          </div>
        ) : filtered.length === 0 ? (
          <EmptyState
            title="No matching orders for Budget Fixing"
            description="Create a buyer order first, or clear the search filter."
          />
        ) : (
          <div className="overflow-x-auto max-h-[260px] overflow-y-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-xs font-medium text-slate-500 border-b border-slate-200 sticky top-0 z-10">
                <tr>
                  <th className="px-4 py-2 text-left">Buyer / Order</th>
                  <th className="px-4 py-2 text-left">Style / Qty</th>
                  <th className="px-4 py-2 text-left">Budget Status</th>
                  <th className="px-4 py-2 text-right">Fixed Budget</th>
                  <th className="px-4 py-2 text-right">PO Committed</th>
                  <th className="px-4 py-2 text-right">Remaining</th>
                  <th className="px-4 py-2 text-right">Variance</th>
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
                        selected ? 'bg-teal-50 font-medium' : 'hover:bg-slate-50'
                      }`}
                    >
                      <td className="px-4 py-2.5 text-xs">
                        <div className="font-semibold text-[#0F223D]">{r.buyerName || '—'}</div>
                        <div className="font-mono text-[11px] text-slate-500">
                          {r.orderNo}{r.buyerPoNumber ? ` · PO ${r.buyerPoNumber}` : ''}
                        </div>
                      </td>
                      <td className="px-4 py-2.5 text-xs">
                        <div className="text-slate-800">{r.styleNumber}</div>
                        <div className="font-mono text-[11px] text-slate-500">{formatNumber(r.orderQty)} pcs</div>
                      </td>
                      <td className="px-4 py-2.5 text-xs">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {r.isLocked ? (
                            <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold">
                              <Lock className="w-3 h-3" /> Fixed ({r.costingVersionLabel})
                            </span>
                          ) : r.hasFixedCost ? (
                            <StatusText status={r.costingStatus || 'Draft'} />
                          ) : (
                            <span className="text-slate-400">No Sheet Yet</span>
                          )}
                          {r.pendingApprovalPoCount > 0 && (
                            <span className="inline-flex items-center gap-1 text-amber-700 font-semibold">
                              <ShieldAlert className="w-3 h-3" /> {r.pendingApprovalPoCount} PO hold
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono text-xs font-semibold text-[#0F223D]">
                        {formatCurrency(r.fixedTotalInr, 'INR')}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono text-xs text-slate-700">
                        {formatCurrency(r.committedPoInr, 'INR')}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono text-xs text-[#0F766E] font-medium">
                        {formatCurrency(r.remainingInr, 'INR')}
                      </td>
                      <td className={`px-4 py-2.5 text-right font-mono text-xs font-semibold ${isOver ? 'text-rose-700' : 'text-emerald-700'}`}>
                        {r.hasFixedCost ? `${r.varianceInr > 0 ? '+' : ''}${formatCurrency(r.varianceInr, 'INR')}` : '—'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* UNIFIED BUDGET FIXING + FULL EDITABLE ATTACHED COSTING SHEET WORKSPACE */}
      {selectedRow && (
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          {/* Header & Actions */}
          <div className="px-4 py-3.5 bg-[#0F223D] text-white flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-display text-sm sm:text-base font-semibold">
                  {selectedRow.orderNo} · {selectedRow.styleNumber}
                </h2>
                <span className="text-[11px] font-mono bg-white/10 px-2 py-0.5 rounded">
                  {selectedRow.buyerName} · {formatNumber(liveOrderQty)} pcs
                </span>
                {isSheetLocked ? (
                  <span className="inline-flex items-center gap-1 text-[11px] bg-emerald-600 text-white px-2 py-0.5 rounded font-semibold">
                    <Lock className="w-3 h-3" /> Fixed &amp; Locked ({selectedSheet ? `v${selectedSheet.versionNo}` : ''})
                  </span>
                ) : selectedSheet ? (
                  <span className="text-[11px] bg-amber-500/90 text-slate-950 px-2 py-0.5 rounded font-semibold">
                    Draft Sheet v{selectedSheet.versionNo}
                  </span>
                ) : (
                  <span className="text-[11px] bg-slate-600 text-white px-2 py-0.5 rounded font-semibold">
                    New Budget Sheet
                  </span>
                )}
              </div>
              <div className="mt-1 text-[11px] text-slate-300 flex flex-wrap items-center gap-3">
                <span>Live Rate / pc: <strong className="text-white font-mono">₹{liveCalc.rateInr.toFixed(2)}</strong></span>
                <span>Est. Total Order Cost: <strong className="text-teal-300 font-mono">₹{Math.round(liveCalc.rateInr * liveOrderQty).toLocaleString('en-IN')}</strong></span>
                {sourceFileLabel && (
                  <span className="inline-flex items-center gap-1 text-teal-200">
                    <FileText className="w-3 h-3" /> Attached Sheet: {sourceFileLabel}
                  </span>
                )}
                {dirty && <span className="text-amber-300 font-semibold">● Unsaved changes</span>}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <input
                ref={fileInputRef}
                type="file"
                accept=".pdf,image/png,image/jpeg,image/webp"
                className="hidden"
                onChange={(e) => void handleUploadAttachedSheet(e)}
              />
              {canModifySheet && (
                <button
                  type="button"
                  disabled={uploading}
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-semibold bg-white/15 hover:bg-white/25 text-white border border-white/20 cursor-pointer"
                >
                  {uploading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
                  {uploading ? 'Reading Sheet...' : 'Upload Attached Sheet'}
                </button>
              )}
              {selectedSheet?.techpackAttachmentId && (
                <a
                  href={`/api/costing/attachments/${selectedSheet.techpackAttachmentId}`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded text-xs font-medium bg-white/10 hover:bg-white/20 text-white"
                >
                  <FileDown className="w-3.5 h-3.5" /> View PDF
                </a>
              )}
              {canModifySheet && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void saveSheetAndOptionallyFix(false)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-semibold bg-white text-[#0F223D] hover:bg-slate-100 cursor-pointer"
                >
                  {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                  Save Sheet
                </button>
              )}
              {canModifySheet && canApprove && !isSheetLocked && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void saveSheetAndOptionallyFix(true)}
                  className={`${btnTeal} !py-1.5 !px-3 !text-xs`}
                >
                  <Lock className="w-3.5 h-3.5" /> Save &amp; Fix Budget
                </button>
              )}
              {selectedSheet && isSheetLocked && canCreate && (
                <button
                  type="button"
                  disabled={busyAction === 'revise'}
                  onClick={() => void handleNewRevision()}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded text-xs font-semibold bg-amber-400 text-slate-950 hover:bg-amber-300 cursor-pointer"
                >
                  <GitBranch className="w-3.5 h-3.5" /> New Revision
                </button>
              )}
              {selectedSheet && isSheetLocked && isAdmin && (
                <button
                  type="button"
                  disabled={busyAction === 'unlock'}
                  onClick={() => void handleUnlock()}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded text-xs font-semibold bg-rose-500/90 hover:bg-rose-500 text-white cursor-pointer"
                >
                  <Unlock className="w-3.5 h-3.5" /> Unlock
                </button>
              )}
            </div>
          </div>

          {/* Workspace Tabs */}
          <div className="px-4 bg-slate-50 border-b border-slate-200 flex items-center gap-1">
            <button
              type="button"
              onClick={() => setWorkspaceTab('sheet')}
              className={`px-4 py-2.5 text-xs font-semibold border-b-2 transition-colors cursor-pointer ${
                workspaceTab === 'sheet'
                  ? 'border-[#0F766E] text-[#0F766E]'
                  : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              Editable Sheet — Fabric, Processes, Trims &amp; Accessories
            </button>
            <button
              type="button"
              onClick={() => setWorkspaceTab('mapping')}
              className={`px-4 py-2.5 text-xs font-semibold border-b-2 transition-colors cursor-pointer ${
                workspaceTab === 'mapping'
                  ? 'border-[#0F766E] text-[#0F766E]'
                  : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              PO Cap Check &amp; Variance ({detail?.lineRollup?.length ?? 0} lines)
              {(detail?.pendingApprovalPos?.length ?? 0) > 0 && (
                <span className="ml-1.5 px-1.5 py-0.5 rounded bg-rose-600 text-white text-[10px]">
                  {detail?.pendingApprovalPos?.length}
                </span>
              )}
            </button>
          </div>

          {/* Tab Body */}
          <div className="p-4 space-y-4">
            {extractionWarnings.length > 0 && (
              <div className="p-3 rounded-md bg-amber-50 border border-amber-200 text-xs text-amber-900">
                <div className="font-semibold mb-1">Please verify extracted items before fixing:</div>
                <ul className="list-disc pl-4 space-y-0.5">
                  {extractionWarnings.map((w, i) => <li key={i}>{w}</li>)}
                </ul>
              </div>
            )}

            {workspaceTab === 'sheet' ? (
              <div className="space-y-3">
                {isSheetLocked && !isAdmin && (
                  <div className="p-3 rounded-md bg-slate-50 border border-slate-200 text-xs text-slate-700 flex items-center gap-2">
                    <Lock className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                    This budget sheet is Fixed &amp; Locked. Click <strong>New Revision</strong> to create an updated budget version without overwriting history.
                  </div>
                )}
                <CostingTemplateSheet
                  data={templateData}
                  readonly={!canModifySheet}
                  onChange={
                    canModifySheet
                      ? (next) => {
                          setTemplateData(next);
                          setDirty(true);
                        }
                      : undefined
                  }
                />
              </div>
            ) : detailLoading ? (
              <div className="py-8 text-center text-xs text-slate-500">
                <Loader2 className="w-4 h-4 animate-spin inline mr-2" />Loading PO cap comparison...
              </div>
            ) : detail && (detail.lineRollup ?? []).length > 0 ? (
              <div className="space-y-3">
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
                    All POs for {selectedRow.orderNo} are currently within the fixed budget caps from this sheet.
                  </div>
                )}
              </div>
            ) : (
              <div className="py-8 text-center text-xs text-slate-500">
                No saved budget lines yet for <strong>{selectedRow.orderNo}</strong>. Switch to the <strong>Editable Sheet</strong> tab, enter or upload your attached sheet, and click <strong>Save &amp; Fix Budget</strong>.
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

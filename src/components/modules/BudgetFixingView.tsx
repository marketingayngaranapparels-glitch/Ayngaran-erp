import { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  ClipboardCopy,
  FileDown,
  FileText,
  GitBranch,
  Loader2,
  Lock,
  Plus,
  RefreshCw,
  Save,
  ShieldAlert,
  Trash2,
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
  btnSecondary,
  btnTeal,
  inputClass,
  selectClass,
} from '../ui/Primitives.tsx';

type BudgetBucketKey = 'fabric' | 'trims' | 'printing' | 'mfg' | 'other';
type BudgetGroup =
  | 'Fabric'
  | 'Fabric Process'
  | 'Trims'
  | 'Print & Emb'
  | 'CMT / Process'
  | 'Other';

const BUDGET_GROUPS: BudgetGroup[] = [
  'Fabric',
  'Fabric Process',
  'Trims',
  'Print & Emb',
  'CMT / Process',
  'Other',
];

function groupToBucket(group: BudgetGroup): BudgetBucketKey {
  switch (group) {
    case 'Fabric':
    case 'Fabric Process':
      return 'fabric';
    case 'Trims':
      return 'trims';
    case 'Print & Emb':
      return 'printing';
    case 'CMT / Process':
      return 'mfg';
    default:
      return 'other';
  }
}

interface BudgetSheetLine {
  key: string;
  bucket: BudgetBucketKey;
  group: BudgetGroup;
  label: string;
  unit: 'kg' | 'pc';
  costingRate: number;
  costingQty: number;
  costingAmountInr: number;
  fixedRate: number;
  fixedQty: number;
  fixedBudgetInr: number;
  remarks: string;
}

interface BudgetSheetMeta {
  id: number;
  orderId: number;
  sourceCostingId: number | null;
  sourceCostingRev: string;
  totalBudgetInr: number;
  status: string;
  isLocked: boolean;
  fixedBy: string;
  fixedAt: string;
  remarks: string;
  updatedBy: string;
  lines: BudgetSheetLine[];
}

interface SourceCostingMeta {
  id: number;
  versionNo: number;
  status: string;
  isLocked: boolean;
  styleNumber: string;
}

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
  hasBudgetSheet?: boolean;
  budgetSheetStatus?: string;
  budgetSheetLocked?: boolean;
  budgetSource?: 'budget_sheet' | 'costing' | 'none';
  budgetLineCount?: number;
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
  const [filterMode, setFilterMode] = useState<'ALL' | 'BS_LOCKED' | 'BS_DRAFT' | 'COSTING' | 'OVER' | 'MISSING'>('ALL');
  const [selectedOrderId, setSelectedOrderId] = useState<number | null>(null);
  const [workspaceTab, setWorkspaceTab] = useState<'budget' | 'mapping' | 'costing'>('budget');

  // SEPARATE Fixed Budget Sheet state
  const [bsLoading, setBsLoading] = useState(false);
  const [budgetSheetMeta, setBudgetSheetMeta] = useState<BudgetSheetMeta | null>(null);
  const [sourceCostingMeta, setSourceCostingMeta] = useState<SourceCostingMeta | null>(null);
  const [costingRefLines, setCostingRefLines] = useState<BudgetSheetLine[]>([]);
  const [budgetLines, setBudgetLines] = useState<BudgetSheetLine[]>([]);
  const [sheetRemarks, setSheetRemarks] = useState('');
  const [groupFilter, setGroupFilter] = useState<'ALL' | BudgetGroup>('ALL');
  const [bsDirty, setBsDirty] = useState(false);
  const [bsSaving, setBsSaving] = useState(false);
  const [bsBusy, setBsBusy] = useState('');

  // Embedded source Costing Sheet state (Reference / PDF Upload tab)
  const [templateData, setTemplateData] = useState<CostingTemplateData>(() => createBlankCostingTemplate(500));
  const [costingDirty, setCostingDirty] = useState(false);
  const [costingSaving, setCostingSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [costingBusy, setCostingBusy] = useState('');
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

  async function loadOrderBudgetAndSheet(orderId: number) {
    setDetailLoading(true);
    setBsLoading(true);
    try {
      const [dRes, bsRes] = await Promise.all([
        authFetch(`/api/costing/order-budget/${orderId}`),
        authFetch(`/api/budget-sheets/${orderId}`),
      ]);
      setDetail(dRes.ok ? await dRes.json() : null);

      if (bsRes.ok) {
        const bsJson = await bsRes.json();
        const existingSheet = (bsJson.budgetSheet ?? null) as BudgetSheetMeta | null;
        const refLines = (Array.isArray(bsJson.costingRefLines) ? bsJson.costingRefLines : []) as BudgetSheetLine[];
        setBudgetSheetMeta(existingSheet);
        setSourceCostingMeta((bsJson.sourceCosting ?? null) as SourceCostingMeta | null);
        setCostingRefLines(refLines);
        setSheetRemarks(existingSheet?.remarks ?? '');
        if (existingSheet && Array.isArray(existingSheet.lines) && existingSheet.lines.length > 0) {
          setBudgetLines(existingSheet.lines);
          setBsDirty(false);
        } else {
          // Pre-populate draft rows from the Costing Sheet so user can edit & fix immediately
          setBudgetLines(refLines.map((l) => ({ ...l })));
          setBsDirty(false);
        }
      } else {
        setBudgetSheetMeta(null);
        setSourceCostingMeta(null);
        setCostingRefLines([]);
        setBudgetLines([]);
        setSheetRemarks('');
        setBsDirty(false);
      }
    } finally {
      setDetailLoading(false);
      setBsLoading(false);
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
      setCostingDirty(false);
      setSourceFileLabel(selectedSheet?.techpackName || '');
      setExtractionWarnings([]);
      setGroupFilter('ALL');
      void loadOrderBudgetAndSheet(selectedRow.orderId);
    } else {
      setDetail(null);
      setBudgetSheetMeta(null);
      setBudgetLines([]);
    }
  }, [selectedRow?.orderId]);

  useEffect(() => {
    if (selectedRow && selectedSheet) {
      setTemplateData(buildTemplateFromSheet(selectedSheet, selectedRow));
      setCostingDirty(false);
    }
  }, [selectedSheet?.id]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((r) => {
      if (filterMode === 'BS_LOCKED' && !r.budgetSheetLocked) return false;
      if (filterMode === 'BS_DRAFT' && !(r.hasBudgetSheet && !r.budgetSheetLocked)) return false;
      if (filterMode === 'COSTING' && !(r.budgetSource === 'costing')) return false;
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
    lockedSheetCount: rows.filter((r) => r.budgetSheetLocked).length,
    pendingPoCount: rows.reduce((s, r) => s + r.pendingApprovalPoCount, 0),
    overOrders: rows.filter((r) => r.overBudgetCount > 0 || r.varianceInr > 0).length,
  }), [rows]);

  // Budget Sheet derived permissions & totals
  const isBudgetSheetLocked = Boolean(budgetSheetMeta?.isLocked || budgetSheetMeta?.status === 'Fixed');
  const canEditBudgetSheet = Boolean(selectedRow && (canEdit || canCreate) && (!isBudgetSheetLocked || isAdmin));

  const groupCounts = useMemo(() => {
    const counts: Record<string, number> = { ALL: budgetLines.length };
    for (const g of BUDGET_GROUPS) counts[g] = 0;
    for (const l of budgetLines) {
      counts[l.group] = (counts[l.group] ?? 0) + 1;
    }
    return counts;
  }, [budgetLines]);

  const groupTotals = useMemo(() => {
    const totals: Record<BudgetGroup, number> = {
      Fabric: 0,
      'Fabric Process': 0,
      Trims: 0,
      'Print & Emb': 0,
      'CMT / Process': 0,
      Other: 0,
    };
    let grandFixed = 0;
    let grandCostingRef = 0;
    for (const l of budgetLines) {
      totals[l.group] = Number(((totals[l.group] ?? 0) + l.fixedBudgetInr).toFixed(2));
      grandFixed += l.fixedBudgetInr;
      grandCostingRef += l.costingAmountInr;
    }
    return {
      byGroup: totals,
      grandFixed: Number(grandFixed.toFixed(2)),
      grandCostingRef: Number(grandCostingRef.toFixed(2)),
      diff: Number((grandFixed - grandCostingRef).toFixed(2)),
    };
  }, [budgetLines]);

  const visibleBudgetLines = useMemo(() => {
    if (groupFilter === 'ALL') return budgetLines.map((line, index) => ({ line, index }));
    return budgetLines
      .map((line, index) => ({ line, index }))
      .filter(({ line }) => line.group === groupFilter);
  }, [budgetLines, groupFilter]);

  const liveOrderQty = Math.max(1, Number(selectedRow?.orderQty || templateData.qtyTop || 1));

  // Source Costing Sheet derived permissions & live calc
  const isCostingLocked = Boolean(selectedSheet?.isLocked || selectedSheet?.status === 'Approved');
  const canModifyCosting = Boolean(
    selectedRow && (selectedSheet ? canEdit && (!isCostingLocked || isAdmin) : canCreate),
  );
  const liveCalc = useMemo(() => computeCostingTemplate(templateData), [templateData]);

  // --- Separate Fixed Budget Sheet handlers ---
  function updateBudgetLine(index: number, patch: Partial<BudgetSheetLine>) {
    setBudgetLines((prev) =>
      prev.map((row, idx) => {
        if (idx !== index) return row;
        const next: BudgetSheetLine = { ...row, ...patch };
        if (patch.group !== undefined) {
          next.bucket = groupToBucket(patch.group);
        }
        if (patch.fixedQty !== undefined || patch.fixedRate !== undefined) {
          const q = Math.max(0, Number(next.fixedQty) || 0);
          const r = Math.max(0, Number(next.fixedRate) || 0);
          next.fixedQty = q;
          next.fixedRate = r;
          next.fixedBudgetInr = q > 0 && r > 0 ? Number((q * r).toFixed(2)) : next.fixedBudgetInr;
        } else if (patch.fixedBudgetInr !== undefined) {
          const amt = Math.max(0, Number(patch.fixedBudgetInr) || 0);
          next.fixedBudgetInr = Number(amt.toFixed(2));
          if (next.fixedQty > 0) {
            next.fixedRate = Number((amt / next.fixedQty).toFixed(4));
          } else {
            next.fixedRate = 0;
          }
        }
        return next;
      }),
    );
    setBsDirty(true);
  }

  function addBudgetLine() {
    const group: BudgetGroup = groupFilter === 'ALL' ? 'Trims' : groupFilter;
    const key = `custom_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const newLine: BudgetSheetLine = {
      key,
      bucket: groupToBucket(group),
      group,
      label: '',
      unit: group === 'Fabric' || group === 'Fabric Process' ? 'kg' : 'pc',
      costingRate: 0,
      costingQty: 0,
      costingAmountInr: 0,
      fixedRate: 0,
      fixedQty: group === 'Fabric' || group === 'Fabric Process' ? 0 : liveOrderQty,
      fixedBudgetInr: 0,
      remarks: '',
    };
    setBudgetLines((prev) => [...prev, newLine]);
    setBsDirty(true);
  }

  function removeBudgetLine(index: number) {
    setBudgetLines((prev) => prev.filter((_, idx) => idx !== index));
    setBsDirty(true);
  }

  function loadAllFromCosting() {
    if (!costingRefLines.length) {
      setError('No saved Costing Sheet lines found for this order yet. Create or upload a costing sheet in the "Source Costing Sheet" tab, or click "+ Add Line" to enter budgets directly.');
      return;
    }
    setError('');
    setBudgetLines(costingRefLines.map((l) => ({ ...l })));
    setBsDirty(true);
    setNotice(
      `Loaded ${costingRefLines.length} line item(s) from the Costing Sheet (Rev ${sourceCostingMeta?.versionNo ?? '—'}) into your separate Fixed Budget Sheet. Edit any price/qty and click "Save & Fix Budget" to lock for POs.`,
    );
  }

  function cleanLinesForSubmit(): BudgetSheetLine[] {
    return budgetLines
      .map((l) => ({
        ...l,
        label: l.label.trim(),
        remarks: l.remarks.trim(),
      }))
      .filter((l) => l.label.length > 0);
  }

  async function saveDraftBudgetSheet() {
    if (!selectedRow) return;
    const cleaned = cleanLinesForSubmit();
    if (!cleaned.length) {
      setError('Please enter at least one fabric, trim, or process line item before saving.');
      return;
    }
    setBsSaving(true);
    setError('');
    setNotice('');
    try {
      const res = await authFetch(`/api/budget-sheets/${selectedRow.orderId}`, {
        method: 'PUT',
        body: JSON.stringify({
          sourceCostingId: sourceCostingMeta?.id ?? selectedSheet?.id ?? null,
          sourceCostingRev: sourceCostingMeta ? `Rev v${sourceCostingMeta.versionNo}` : '',
          remarks: sheetRemarks,
          lines: cleaned,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(json.error || 'Failed to save Fixed Budget Sheet draft.');
        return;
      }
      setNotice(
        `Saved separate Budget Sheet draft (${cleaned.length} lines · ${formatCurrency(json.totalBudgetInr ?? 0, 'INR')}) for ${selectedRow.orderNo}. Click "Save & Fix Budget" to lock these caps for POs.`,
      );
      setBsDirty(false);
      await loadAll(selectedRow.orderId);
      await loadOrderBudgetAndSheet(selectedRow.orderId);
    } finally {
      setBsSaving(false);
    }
  }

  async function fixAndLockBudgetSheet() {
    if (!selectedRow) return;
    const cleaned = cleanLinesForSubmit();
    if (!cleaned.length) {
      setError('Add or load at least one line item before fixing this budget.');
      return;
    }
    setBsBusy('fix');
    setError('');
    setNotice('');
    try {
      const res = await authFetch(`/api/budget-sheets/${selectedRow.orderId}/fix`, {
        method: 'POST',
        body: JSON.stringify({
          sourceCostingId: sourceCostingMeta?.id ?? selectedSheet?.id ?? null,
          sourceCostingRev: sourceCostingMeta ? `Rev v${sourceCostingMeta.versionNo}` : '',
          remarks: sheetRemarks,
          lines: cleaned,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(json.error || 'Failed to fix and lock budget sheet.');
        return;
      }
      setNotice(
        `Fixed Budget Sheet LOCKED for ${selectedRow.orderNo} (${cleaned.length} lines · ${formatCurrency(json.totalBudgetInr ?? 0, 'INR')}). All Purchase Orders now map to and enforce these exact fixed prices.`,
      );
      setBsDirty(false);
      await loadAll(selectedRow.orderId);
      await loadOrderBudgetAndSheet(selectedRow.orderId);
    } finally {
      setBsBusy('');
    }
  }

  async function unlockBudgetSheet() {
    if (!selectedRow) return;
    setBsBusy('unlock');
    setError('');
    setNotice('');
    try {
      const res = await authFetch(`/api/budget-sheets/${selectedRow.orderId}/unlock`, {
        method: 'POST',
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(json.error || 'Failed to unlock Fixed Budget Sheet.');
        return;
      }
      setNotice(`Unlocked Fixed Budget Sheet for ${selectedRow.orderNo}. You can revise prices/quantities and lock again.`);
      await loadAll(selectedRow.orderId);
      await loadOrderBudgetAndSheet(selectedRow.orderId);
    } finally {
      setBsBusy('');
    }
  }

  function exportBudgetSheetCsv() {
    if (!selectedRow || !budgetLines.length) return;
    exportToCsv(
      `fixed-budget-${selectedRow.orderNo}.csv`,
      budgetLines.map((l) => ({
        orderNo: selectedRow.orderNo,
        style: selectedRow.styleNumber,
        group: l.group,
        item: l.label,
        unit: l.unit,
        costingQty: l.costingQty,
        costingRateInr: l.costingRate,
        costingAmountInr: l.costingAmountInr,
        fixedQty: l.fixedQty,
        fixedRateInr: l.fixedRate,
        fixedBudgetInr: l.fixedBudgetInr,
        diffVsCostingInr: Number((l.fixedBudgetInr - l.costingAmountInr).toFixed(2)),
        remarks: l.remarks,
      })),
    );
  }

  // --- Source Costing Sheet (reference tab) handlers ---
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
      setCostingDirty(true);
      setSourceFileLabel(file.name);
      setExtractionWarnings(Array.isArray(ext.warnings) ? ext.warnings : []);
      setWorkspaceTab('costing');
      setNotice(
        `Extracted costing lines from "${file.name}". Save the Source Costing Sheet, then switch to "Fixed Budget Sheet" and click "Load All from Costing".`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to process attached sheet.');
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  }

  async function saveCostingSheet() {
    if (!selectedRow) return;
    setCostingSaving(true);
    setError('');
    setNotice('');
    try {
      const legacy = templateToLegacyItems(templateData);
      const qty = Math.max(1, Number(templateData.qtyTop || selectedRow.orderQty || 1));
      const payload = {
        buyerId: selectedRow.buyerId,
        orderId: selectedRow.orderId,
        styleNumber: templateData.styleLabel?.trim() || selectedRow.styleNumber,
        currency: 'INR',
        orderQty: qty,
        profitMarginPct: Number(templateData.marginPct || 10),
        fabricItems: legacy.fabricItems,
        trimsItems: legacy.trimsItems,
        printingItems: legacy.printingItems,
        manufacturingItems: legacy.manufacturingItems,
        otherCosts: legacy.otherCosts,
        notes: [
          selectedSheet?.notes || '',
          sourceFileLabel && !(selectedSheet?.notes || '').includes(sourceFileLabel)
            ? `Costing Sheet Source: ${sourceFileLabel}`
            : '',
        ].filter(Boolean).join(' | '),
        templateJson: JSON.stringify({ ...templateData, enabled: true }),
      };
      const isUpdate = Boolean(selectedSheet && (!isCostingLocked || isAdmin));
      const res = await authFetch(
        isUpdate ? `/api/costing/${selectedSheet!.id}` : '/api/costing',
        { method: isUpdate ? 'PUT' : 'POST', body: JSON.stringify(payload) },
      );
      const saved = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(saved.error || 'Failed to save source costing sheet.');
        return;
      }
      setCostingDirty(false);
      setNotice(`Saved source costing sheet for ${selectedRow.orderNo}. You can load its lines into the Fixed Budget Sheet anytime.`);
      await loadAll(selectedRow.orderId);
      await loadOrderBudgetAndSheet(selectedRow.orderId);
    } finally {
      setCostingSaving(false);
    }
  }

  async function handleNewCostingRevision() {
    if (!selectedRow || !selectedSheet) return;
    setCostingBusy('revise');
    setError('');
    setNotice('');
    try {
      const res = await authFetch(`/api/costing/${selectedSheet.id}/revise`, {
        method: 'POST',
        body: JSON.stringify({ revisionReason: 'Updated costing reference revision' }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(json.error || 'Failed to create costing revision.');
        return;
      }
      setNotice(`Created Revision v${json.versionNo} for ${selectedRow.orderNo}.`);
      await loadAll(selectedRow.orderId);
      await loadOrderBudgetAndSheet(selectedRow.orderId);
    } finally {
      setCostingBusy('');
    }
  }

  async function handleUnlockCosting() {
    if (!selectedRow || !selectedSheet) return;
    setCostingBusy('unlock');
    setError('');
    setNotice('');
    try {
      const res = await authFetch(`/api/costing/${selectedSheet.id}/unlock`, { method: 'POST' });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(json.error || 'Failed to unlock costing sheet.');
        return;
      }
      setNotice(`Unlocked source costing sheet for ${selectedRow.orderNo}.`);
      await loadAll(selectedRow.orderId);
      await loadOrderBudgetAndSheet(selectedRow.orderId);
    } finally {
      setCostingBusy('');
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="Budget Fixing"
        subtitle="Maintain a separate Fixed Budget Sheet for each buyer order covering all Fabric, Fabric Process, Trims, Accessories, Print & Emb, and CMT process rates. Locking it enforces exact line-by-line caps inside Purchase Orders."
        actions={
          <>
            <button
              type="button"
              disabled={!filtered.length}
              onClick={() =>
                exportToCsv(
                  'ayngaran-budget-fixing-overview.csv',
                  filtered.map((r) => ({
                    orderNo: r.orderNo,
                    buyer: r.buyerName,
                    buyerPo: r.buyerPoNumber,
                    style: r.styleNumber,
                    qty: r.orderQty,
                    source: r.budgetSource === 'budget_sheet' ? (r.budgetSheetLocked ? 'Fixed Budget Sheet (Locked)' : 'Fixed Budget Sheet (Draft)') : r.budgetSource === 'costing' ? `Costing (${r.costingVersionLabel})` : 'None',
                    lines: r.budgetLineCount ?? 0,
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
              <FileDown className="w-3.5 h-3.5" /> Export Overview CSV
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
          subtext={`${kpis.lockedSheetCount} of ${rows.length} fixed sheets locked`}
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
        <div className="w-60">
          <select
            className={selectClass}
            value={filterMode}
            onChange={(e) => setFilterMode(e.target.value as typeof filterMode)}
          >
            <option value="ALL">All Orders ({rows.length})</option>
            <option value="BS_LOCKED">Budget Sheet · Locked ({rows.filter((r) => r.budgetSheetLocked).length})</option>
            <option value="BS_DRAFT">Budget Sheet · Draft ({rows.filter((r) => r.hasBudgetSheet && !r.budgetSheetLocked).length})</option>
            <option value="COSTING">From Costing Only ({rows.filter((r) => r.budgetSource === 'costing').length})</option>
            <option value="OVER">Over Budget / Pending PO</option>
            <option value="MISSING">No Sheet Yet ({rows.filter((r) => !r.hasFixedCost).length})</option>
          </select>
        </div>
      </div>

      {/* Order Overview Table */}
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
          <div className="overflow-x-auto max-h-[250px] overflow-y-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-xs font-medium text-slate-500 border-b border-slate-200 sticky top-0 z-10">
                <tr>
                  <th className="px-4 py-2 text-left">Buyer / Order</th>
                  <th className="px-4 py-2 text-left">Style / Qty</th>
                  <th className="px-4 py-2 text-left">Active Budget Source</th>
                  <th className="px-4 py-2 text-right">Lines</th>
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
                          {r.budgetSheetLocked ? (
                            <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold">
                              <Lock className="w-3 h-3" /> Budget Sheet (Locked)
                            </span>
                          ) : r.hasBudgetSheet ? (
                            <span className="inline-flex items-center gap-1 text-amber-700 font-semibold">
                              Budget Sheet (Draft)
                            </span>
                          ) : r.hasFixedCost ? (
                            <span className="inline-flex items-center gap-1 text-slate-600">
                              From Costing <StatusText status={r.costingStatus || 'Draft'} />
                            </span>
                          ) : (
                            <span className="text-slate-400">No Sheet Yet</span>
                          )}
                          {r.pendingApprovalPoCount > 0 && (
                            <span className="inline-flex items-center gap-1 text-rose-700 font-semibold">
                              <ShieldAlert className="w-3 h-3" /> {r.pendingApprovalPoCount} PO hold
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono text-xs text-slate-600">
                        {r.budgetLineCount ?? 0}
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

      {/* DEDICATED FIXED BUDGET SHEET WORKSPACE */}
      {selectedRow && (
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          {/* Dark Navy Header */}
          <div className="px-4 py-3.5 bg-[#0F223D] text-white flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-display text-sm sm:text-base font-semibold">
                  {selectedRow.orderNo} · {selectedRow.styleNumber}
                </h2>
                <span className="text-[11px] font-mono bg-white/10 px-2 py-0.5 rounded">
                  {selectedRow.buyerName} · {formatNumber(liveOrderQty)} pcs
                </span>
                {isBudgetSheetLocked ? (
                  <span className="inline-flex items-center gap-1 text-[11px] bg-emerald-600 text-white px-2 py-0.5 rounded font-semibold">
                    <Lock className="w-3 h-3" /> Fixed Budget Sheet · Locked
                  </span>
                ) : budgetSheetMeta ? (
                  <span className="text-[11px] bg-amber-400 text-slate-950 px-2 py-0.5 rounded font-semibold">
                    Fixed Budget Sheet · Draft
                  </span>
                ) : (
                  <span className="text-[11px] bg-slate-600 text-white px-2 py-0.5 rounded font-semibold">
                    Not Saved Yet (Preview from Costing)
                  </span>
                )}
              </div>
              <div className="mt-1 text-[11px] text-slate-300 flex flex-wrap items-center gap-3">
                <span>
                  Fixed Budget Total:{' '}
                  <strong className="text-teal-300 font-mono">
                    {formatCurrency(groupTotals.grandFixed, 'INR')}
                  </strong>
                </span>
                <span>
                  Per pc:{' '}
                  <strong className="text-white font-mono">
                    ₹{(groupTotals.grandFixed / liveOrderQty).toFixed(2)}
                  </strong>
                </span>
                {groupTotals.grandCostingRef > 0 && (
                  <span>
                    Costing Ref:{' '}
                    <strong className="text-white font-mono">
                      {formatCurrency(groupTotals.grandCostingRef, 'INR')}
                    </strong>{' '}
                    <span className={groupTotals.diff > 0 ? 'text-rose-300 font-semibold' : 'text-emerald-300 font-semibold'}>
                      ({groupTotals.diff > 0 ? '+' : ''}{formatCurrency(groupTotals.diff, 'INR')})
                    </span>
                  </span>
                )}
                {budgetSheetMeta?.fixedBy && isBudgetSheetLocked && (
                  <span className="text-emerald-200">Fixed by {budgetSheetMeta.fixedBy}</span>
                )}
                {bsDirty && <span className="text-amber-300 font-semibold">● Unsaved budget changes</span>}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {workspaceTab === 'budget' && (
                <>
                  {canEditBudgetSheet && (
                    <button
                      type="button"
                      disabled={bsSaving || Boolean(bsBusy)}
                      onClick={() => void saveDraftBudgetSheet()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-semibold bg-white text-[#0F223D] hover:bg-slate-100 cursor-pointer disabled:opacity-50"
                    >
                      {bsSaving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                      Save Draft Sheet
                    </button>
                  )}
                  {canEditBudgetSheet && canApprove && !isBudgetSheetLocked && (
                    <button
                      type="button"
                      disabled={bsSaving || Boolean(bsBusy)}
                      onClick={() => void fixAndLockBudgetSheet()}
                      className={`${btnTeal} !py-1.5 !px-3 !text-xs`}
                    >
                      {bsBusy === 'fix' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Lock className="w-3.5 h-3.5" />}
                      Save &amp; Fix Budget
                    </button>
                  )}
                  {budgetSheetMeta && isBudgetSheetLocked && isAdmin && (
                    <button
                      type="button"
                      disabled={Boolean(bsBusy)}
                      onClick={() => void unlockBudgetSheet()}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded text-xs font-semibold bg-rose-500/90 hover:bg-rose-500 text-white cursor-pointer disabled:opacity-50"
                    >
                      {bsBusy === 'unlock' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Unlock className="w-3.5 h-3.5" />}
                      Unlock Sheet
                    </button>
                  )}
                </>
              )}

              {workspaceTab === 'costing' && (
                <>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".pdf,image/png,image/jpeg,image/webp"
                    className="hidden"
                    onChange={(e) => void handleUploadAttachedSheet(e)}
                  />
                  {canModifyCosting && (
                    <button
                      type="button"
                      disabled={uploading}
                      onClick={() => fileInputRef.current?.click()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-semibold bg-white/15 hover:bg-white/25 text-white border border-white/20 cursor-pointer"
                    >
                      {uploading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
                      {uploading ? 'Reading Sheet...' : 'Upload PDF / Image'}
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
                  {canModifyCosting && (
                    <button
                      type="button"
                      disabled={costingSaving}
                      onClick={() => void saveCostingSheet()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-semibold bg-white text-[#0F223D] hover:bg-slate-100 cursor-pointer"
                    >
                      {costingSaving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                      Save Costing Sheet
                    </button>
                  )}
                  {selectedSheet && isCostingLocked && canCreate && (
                    <button
                      type="button"
                      disabled={costingBusy === 'revise'}
                      onClick={() => void handleNewCostingRevision()}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded text-xs font-semibold bg-amber-400 text-slate-950 hover:bg-amber-300 cursor-pointer"
                    >
                      <GitBranch className="w-3.5 h-3.5" /> New Revision
                    </button>
                  )}
                  {selectedSheet && isCostingLocked && isAdmin && (
                    <button
                      type="button"
                      disabled={costingBusy === 'unlock'}
                      onClick={() => void handleUnlockCosting()}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded text-xs font-semibold bg-rose-500/90 hover:bg-rose-500 text-white cursor-pointer"
                    >
                      <Unlock className="w-3.5 h-3.5" /> Unlock
                    </button>
                  )}
                </>
              )}
            </div>
          </div>

          {/* Workspace Tabs */}
          <div className="px-4 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center gap-1">
            <button
              type="button"
              onClick={() => setWorkspaceTab('budget')}
              className={`px-4 py-2.5 text-xs font-semibold border-b-2 transition-colors cursor-pointer ${
                workspaceTab === 'budget'
                  ? 'border-[#0F766E] text-[#0F766E]'
                  : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              Fixed Budget Sheet ({budgetLines.length} lines)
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
              PO Cap Check &amp; Mapping ({detail?.lineRollup?.length ?? 0} lines)
              {(detail?.pendingApprovalPos?.length ?? 0) > 0 && (
                <span className="ml-1.5 px-1.5 py-0.5 rounded bg-rose-600 text-white text-[10px]">
                  {detail?.pendingApprovalPos?.length}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => setWorkspaceTab('costing')}
              className={`px-4 py-2.5 text-xs font-semibold border-b-2 transition-colors cursor-pointer ${
                workspaceTab === 'costing'
                  ? 'border-[#0F766E] text-[#0F766E]'
                  : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              Source Costing Sheet (Ref / PDF)
            </button>
          </div>

          {/* Tab Body */}
          <div className="p-4 space-y-4">
            {/* TAB 1: SEPARATE FIXED BUDGET SHEET */}
            {workspaceTab === 'budget' && (
              bsLoading ? (
                <div className="py-10 text-center text-xs text-slate-500">
                  <Loader2 className="w-4 h-4 animate-spin inline mr-2" />Loading Fixed Budget Sheet...
                </div>
              ) : (
                <div className="space-y-3">
                  {/* Status Banner */}
                  {isBudgetSheetLocked && !isAdmin ? (
                    <div className="p-3 rounded-md bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 flex items-center gap-2">
                      <Lock className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                      This separate Fixed Budget Sheet is <strong>Locked</strong> and actively enforced inside Purchase Orders. Contact Managing Director / Admin to unlock for revisions.
                    </div>
                  ) : !budgetSheetMeta && costingRefLines.length > 0 ? (
                    <div className="p-3 rounded-md bg-sky-50 border border-sky-200 text-xs text-sky-900 flex flex-wrap items-center justify-between gap-2">
                      <span>
                        Showing <strong>{costingRefLines.length} lines</strong> pre-loaded from Costing Sheet{' '}
                        {sourceCostingMeta ? `(Rev v${sourceCostingMeta.versionNo})` : ''}. Editing prices here will{' '}
                        <strong>NOT</strong> alter the Costing Sheet — click <strong>Save Draft Sheet</strong> or{' '}
                        <strong>Save &amp; Fix Budget</strong> to store and lock these caps for POs.
                      </span>
                    </div>
                  ) : null}

                  {/* Toolbar: Group filters + Action buttons */}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setGroupFilter('ALL')}
                        className={`px-2.5 py-1 rounded text-[11px] font-semibold border cursor-pointer transition-colors ${
                          groupFilter === 'ALL'
                            ? 'bg-[#0F223D] text-white border-[#0F223D]'
                            : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                        }`}
                      >
                        All ({groupCounts.ALL ?? 0})
                      </button>
                      {BUDGET_GROUPS.map((g) => (
                        <button
                          key={g}
                          type="button"
                          onClick={() => setGroupFilter(g)}
                          className={`px-2.5 py-1 rounded text-[11px] font-semibold border cursor-pointer transition-colors ${
                            groupFilter === g
                              ? 'bg-[#0F766E] text-white border-[#0F766E]'
                              : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                          }`}
                        >
                          {g} ({groupCounts[g] ?? 0})
                        </button>
                      ))}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {canEditBudgetSheet && (
                        <>
                          <button
                            type="button"
                            onClick={loadAllFromCosting}
                            className={`${btnSecondary} !py-1.5 !px-2.5 !text-xs`}
                            title="Reload every fabric, fabric process, trims, print/emb, CMT and other item from the Source Costing Sheet"
                          >
                            <ClipboardCopy className="w-3.5 h-3.5" /> Load All from Costing
                          </button>
                          <button
                            type="button"
                            onClick={addBudgetLine}
                            className={`${btnSecondary} !py-1.5 !px-2.5 !text-xs`}
                          >
                            <Plus className="w-3.5 h-3.5" /> Add Line
                          </button>
                        </>
                      )}
                      <button
                        type="button"
                        disabled={!budgetLines.length}
                        onClick={exportBudgetSheetCsv}
                        className={`${btnSecondary} !py-1.5 !px-2.5 !text-xs`}
                      >
                        <FileDown className="w-3.5 h-3.5" /> CSV
                      </button>
                    </div>
                  </div>

                  {/* Editable Table */}
                  {budgetLines.length === 0 ? (
                    <div className="border border-dashed border-slate-300 rounded-lg py-10 px-4 text-center space-y-3 bg-slate-50/50">
                      <FileText className="w-7 h-7 text-slate-400 mx-auto" />
                      <div className="text-sm font-semibold text-slate-700">No budget lines entered yet for {selectedRow.orderNo}</div>
                      <p className="text-xs text-slate-500 max-w-md mx-auto">
                        Load all fabric, fabric process, trims, accessories, printing, embroidery, and CMT items directly from the Costing Sheet, or add custom lines manually.
                      </p>
                      {canEditBudgetSheet && (
                        <div className="flex items-center justify-center gap-2">
                          <button type="button" onClick={loadAllFromCosting} className={btnTeal}>
                            <ClipboardCopy className="w-3.5 h-3.5" /> Load All from Costing
                          </button>
                          <button type="button" onClick={addBudgetLine} className={btnSecondary}>
                            <Plus className="w-3.5 h-3.5" /> Add Custom Line
                          </button>
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="border border-slate-200 rounded-lg overflow-x-auto">
                      <table className="w-full text-xs">
                        <thead className="bg-slate-50 text-[11px] font-semibold text-slate-600 border-b border-slate-200">
                          <tr>
                            <th className="px-2.5 py-2 text-left min-w-[138px]">Group</th>
                            <th className="px-2.5 py-2 text-left min-w-[200px]">Item / Process Name</th>
                            <th className="px-2 py-2 text-left w-[68px]">Unit</th>
                            <th className="px-2.5 py-2 text-right min-w-[140px]">Costing Ref (₹)</th>
                            <th className="px-2 py-2 text-right w-[92px]">Fixed Qty</th>
                            <th className="px-2 py-2 text-right w-[98px]">Fixed Rate (₹)</th>
                            <th className="px-2 py-2 text-right w-[122px]">Fixed Budget (₹)</th>
                            <th className="px-2.5 py-2 text-right w-[108px]">Diff vs Costing</th>
                            <th className="px-2.5 py-2 text-left min-w-[140px]">Remarks</th>
                            {canEditBudgetSheet && <th className="px-2 py-2 w-[38px]" />}
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {visibleBudgetLines.map(({ line, index }) => {
                            const hasCostRef = line.costingAmountInr > 0 || line.costingRate > 0;
                            const diff = hasCostRef ? Number((line.fixedBudgetInr - line.costingAmountInr).toFixed(2)) : 0;
                            return (
                              <tr key={line.key} className="hover:bg-slate-50/70">
                                <td className="px-2 py-1.5">
                                  <select
                                    disabled={!canEditBudgetSheet}
                                    className="w-full border border-slate-200 rounded px-1.5 py-1 text-xs bg-white disabled:bg-slate-50"
                                    value={line.group}
                                    onChange={(e) => updateBudgetLine(index, { group: e.target.value as BudgetGroup })}
                                  >
                                    {BUDGET_GROUPS.map((g) => (
                                      <option key={g} value={g}>{g}</option>
                                    ))}
                                  </select>
                                </td>
                                <td className="px-2 py-1.5">
                                  <input
                                    disabled={!canEditBudgetSheet}
                                    className="w-full border border-slate-200 rounded px-2 py-1 text-xs bg-white disabled:bg-slate-50"
                                    placeholder="e.g. 100% Cotton SJ 180 GSM, Dyeing, Woven Label..."
                                    value={line.label}
                                    onChange={(e) => updateBudgetLine(index, { label: e.target.value })}
                                  />
                                </td>
                                <td className="px-1.5 py-1.5">
                                  <select
                                    disabled={!canEditBudgetSheet}
                                    className="w-full border border-slate-200 rounded px-1 py-1 text-xs bg-white disabled:bg-slate-50"
                                    value={line.unit}
                                    onChange={(e) => updateBudgetLine(index, { unit: e.target.value === 'kg' ? 'kg' : 'pc' })}
                                  >
                                    <option value="pc">pc</option>
                                    <option value="kg">kg</option>
                                  </select>
                                </td>
                                <td className="px-2.5 py-1.5 text-right font-mono text-[11px] text-slate-500 whitespace-nowrap">
                                  {hasCostRef ? (
                                    <div>
                                      <div className="font-semibold text-slate-700">
                                        {formatCurrency(line.costingAmountInr, 'INR')}
                                      </div>
                                      <div className="text-[10px]">
                                        ₹{line.costingRate} × {line.costingQty} {line.unit}
                                      </div>
                                    </div>
                                  ) : (
                                    <span className="italic text-slate-400">Custom</span>
                                  )}
                                </td>
                                <td className="px-1.5 py-1.5">
                                  <input
                                    type="number"
                                    min={0}
                                    step="any"
                                    disabled={!canEditBudgetSheet}
                                    className="w-full border border-slate-200 rounded px-2 py-1 text-xs text-right font-mono bg-white disabled:bg-slate-50"
                                    value={line.fixedQty}
                                    onChange={(e) => updateBudgetLine(index, { fixedQty: Number(e.target.value) })}
                                  />
                                </td>
                                <td className="px-1.5 py-1.5">
                                  <input
                                    type="number"
                                    min={0}
                                    step="any"
                                    disabled={!canEditBudgetSheet}
                                    className="w-full border border-slate-200 rounded px-2 py-1 text-xs text-right font-mono bg-white disabled:bg-slate-50"
                                    value={line.fixedRate}
                                    onChange={(e) => updateBudgetLine(index, { fixedRate: Number(e.target.value) })}
                                  />
                                </td>
                                <td className="px-1.5 py-1.5">
                                  <input
                                    type="number"
                                    min={0}
                                    step="any"
                                    disabled={!canEditBudgetSheet}
                                    className="w-full border border-teal-300 rounded px-2 py-1 text-xs text-right font-mono font-semibold text-[#0F223D] bg-teal-50/40 disabled:bg-slate-50 disabled:border-slate-200"
                                    value={line.fixedBudgetInr}
                                    onChange={(e) => updateBudgetLine(index, { fixedBudgetInr: Number(e.target.value) })}
                                  />
                                </td>
                                <td
                                  className={`px-2.5 py-1.5 text-right font-mono text-[11px] font-semibold whitespace-nowrap ${
                                    !hasCostRef
                                      ? 'text-slate-400'
                                      : diff > 0.01
                                        ? 'text-rose-700'
                                        : 'text-emerald-700'
                                  }`}
                                >
                                  {hasCostRef ? `${diff > 0 ? '+' : ''}${formatCurrency(diff, 'INR')}` : '—'}
                                </td>
                                <td className="px-2 py-1.5">
                                  <input
                                    disabled={!canEditBudgetSheet}
                                    className="w-full border border-slate-200 rounded px-2 py-1 text-xs bg-white disabled:bg-slate-50"
                                    placeholder="Supplier / note"
                                    value={line.remarks}
                                    onChange={(e) => updateBudgetLine(index, { remarks: e.target.value })}
                                  />
                                </td>
                                {canEditBudgetSheet && (
                                  <td className="px-1.5 py-1.5 text-center">
                                    <button
                                      type="button"
                                      onClick={() => removeBudgetLine(index)}
                                      className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                                      title="Remove line"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  </td>
                                )}
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}

                  {/* Group Subtotals Footer */}
                  <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 space-y-3">
                    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 text-xs">
                      {BUDGET_GROUPS.map((g) => (
                        <div key={g} className="bg-white border border-slate-200 rounded px-2.5 py-1.5">
                          <div className="text-[10px] font-medium text-slate-500">{g}</div>
                          <div className="font-mono font-semibold text-[#0F223D]">
                            {formatCurrency(groupTotals.byGroup[g] ?? 0, 'INR')}
                          </div>
                        </div>
                      ))}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-200">
                      <div className="flex-1 min-w-[240px]">
                        <input
                          disabled={!canEditBudgetSheet}
                          className={inputClass}
                          placeholder="Budget sheet remarks / negotiation notes (optional)..."
                          value={sheetRemarks}
                          onChange={(e) => {
                            setSheetRemarks(e.target.value);
                            setBsDirty(true);
                          }}
                        />
                      </div>
                      <div className="flex flex-wrap items-center gap-4 text-xs">
                        <div>
                          <div className="text-[10px] text-slate-500">Costing Ref Total</div>
                          <div className="font-mono font-semibold text-slate-700">
                            {formatCurrency(groupTotals.grandCostingRef, 'INR')}
                          </div>
                        </div>
                        <div>
                          <div className="text-[10px] text-slate-500">Variance vs Costing</div>
                          <div className={`font-mono font-semibold ${groupTotals.diff > 0 ? 'text-rose-700' : 'text-emerald-700'}`}>
                            {groupTotals.grandCostingRef > 0
                              ? `${groupTotals.diff > 0 ? '+' : ''}${formatCurrency(groupTotals.diff, 'INR')}`
                              : '—'}
                          </div>
                        </div>
                        <div className="pl-3 border-l border-slate-300">
                          <div className="text-[10px] font-semibold text-[#0F766E]">Grand Total Fixed Budget</div>
                          <div className="font-mono text-base font-bold text-[#0F223D]">
                            {formatCurrency(groupTotals.grandFixed, 'INR')}
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              )
            )}

            {/* TAB 2: PO CAP CHECK & MAPPING */}
            {workspaceTab === 'mapping' && (
              detailLoading ? (
                <div className="py-8 text-center text-xs text-slate-500">
                  <Loader2 className="w-4 h-4 animate-spin inline mr-2" />Loading PO cap comparison...
                </div>
              ) : detail && (detail.lineRollup ?? []).length > 0 ? (
                <div className="space-y-3">
                  <div className="p-3 rounded-md bg-slate-50 border border-slate-200 text-xs text-slate-700 flex flex-wrap items-center justify-between gap-2">
                    <span>
                      Purchase Orders for <strong>{selectedRow.orderNo}</strong> are actively mapped against:{' '}
                      <strong className="text-[#0F223D]">{detail.costingVersionLabel || 'Fixed Budget'}</strong>.
                    </span>
                    <button
                      type="button"
                      onClick={onOpenPurchasing}
                      className={`${btnSecondary} !py-1 !px-2.5 !text-[11px]`}
                    >
                      Open Purchase Orders
                    </button>
                  </div>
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
                              <span className="ml-2 text-amber-800">{p.costApprovalReason || 'Exceeds fixed budget line cap.'}</span>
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
                      All POs for {selectedRow.orderNo} are currently within the fixed budget caps.
                    </div>
                  )}
                </div>
              ) : (
                <div className="py-8 text-center text-xs text-slate-500">
                  No saved budget lines yet for <strong>{selectedRow.orderNo}</strong>. Open the <strong>Fixed Budget Sheet</strong> tab, load from Costing or add lines, and click <strong>Save &amp; Fix Budget</strong>.
                </div>
              )
            )}

            {/* TAB 3: SOURCE COSTING SHEET (REF / PDF UPLOAD) */}
            {workspaceTab === 'costing' && (
              <div className="space-y-3">
                {extractionWarnings.length > 0 && (
                  <div className="p-3 rounded-md bg-amber-50 border border-amber-200 text-xs text-amber-900">
                    <div className="font-semibold mb-1">Please verify extracted items:</div>
                    <ul className="list-disc pl-4 space-y-0.5">
                      {extractionWarnings.map((w, i) => <li key={i}>{w}</li>)}
                    </ul>
                  </div>
                )}
                <div className="p-3 rounded-md bg-slate-50 border border-slate-200 text-xs text-slate-700 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    Source Costing Sheet ({selectedSheet ? `Rev v${selectedSheet.versionNo} · ${selectedSheet.status}` : 'Not saved yet'})
                    {sourceFileLabel && <span className="ml-2 text-[#0F766E] font-medium">· {sourceFileLabel}</span>}
                    {costingDirty && <span className="ml-2 text-amber-700 font-semibold">● Unsaved costing edits</span>}
                    <span className="ml-3 font-mono">Est. Rate/pc: ₹{liveCalc.rateInr.toFixed(2)}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setWorkspaceTab('budget');
                      loadAllFromCosting();
                    }}
                    className={`${btnSecondary} !py-1 !px-2.5 !text-[11px]`}
                  >
                    <ClipboardCopy className="w-3.5 h-3.5" /> Copy Lines to Fixed Budget Sheet
                  </button>
                </div>
                <CostingTemplateSheet
                  data={templateData}
                  readonly={!canModifyCosting}
                  onChange={
                    canModifyCosting
                      ? (next) => {
                          setTemplateData(next);
                          setCostingDirty(true);
                        }
                      : undefined
                  }
                />
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

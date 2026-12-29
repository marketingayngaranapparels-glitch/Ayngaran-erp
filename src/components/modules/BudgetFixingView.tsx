import { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  ClipboardCopy,
  Columns3,
  FileDown,
  FileText,
  GitBranch,
  Loader2,
  Lock,
  Plus,
  RefreshCw,
  Save,
  ShieldAlert,
  Table2,
  Trash2,
  Unlock,
  Upload,
} from 'lucide-react';
import { authFetch } from '../../lib/firebase.ts';
import { fetchAttachmentAsBlob } from '../../lib/costing-uploads.ts';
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
  topQty?: number;
  topRate?: number;
  bottomQty?: number;
  bottomRate?: number;
  costingTopRate?: number;
  costingBottomRate?: number;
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
  currency?: string;
  sellingPrice?: number;
  matchType?: 'order' | 'buyer_style' | 'none';
  costingRefTotalInr?: number;
}

interface BudgetOverviewRow {
  orderId: number;
  orderNo: string;
  buyerId: number;
  buyerName: string;
  buyerPoNumber: string;
  styleNumber: string;
  colour?: string;
  availableColours?: string[];
  orderQty: number;
  currency: string;
  orderUnitPrice?: number;
  orderStatus: string;
  costingId: number | null;
  hasFixedCost: boolean;
  hasBudgetSheet?: boolean;
  budgetSheetStatus?: string;
  budgetSheetLocked?: boolean;
  budgetSource?: 'budget_sheet' | 'costing' | 'none';
  budgetLineCount?: number;
  costingOutOfSync?: boolean;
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

function n(v: unknown): number {
  const num = Number(v);
  return Number.isFinite(num) ? Math.max(0, num) : 0;
}

export function BudgetFixingView({
  canCreate = false,
  canEdit = false,
  canApprove,
  isAdmin,
  activeBuyerId = null,
  onSelectActiveBuyer,
  onOpenPurchasing,
}: {
  canCreate?: boolean;
  canEdit?: boolean;
  canApprove: boolean;
  isAdmin: boolean;
  activeBuyerId?: number | null;
  onSelectActiveBuyer?: (buyerId: number | null) => void;
  onOpenCosting?: (buyerId: number, orderId: number) => void;
  onOpenPurchasing: () => void;
}) {
  const [rows, setRows] = useState<BudgetOverviewRow[]>([]);
  const [sheets, setSheets] = useState<CostingSheetRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [search, setSearch] = useState('');
  const [buyerFilter, setBuyerFilter] = useState('');
  const [poFilter, setPoFilter] = useState('');
  const [styleFilter, setStyleFilter] = useState('');
  const [filterMode, setFilterMode] = useState<'ALL' | 'BS_LOCKED' | 'BS_DRAFT' | 'COSTING' | 'OVER' | 'MISSING'>('ALL');
  const [selectedOrderId, setSelectedOrderId] = useState<number | null>(null);
  const [workspaceTab, setWorkspaceTab] = useState<'budget' | 'mapping' | 'costing'>('budget');
  const [sheetViewMode, setSheetViewMode] = useState<'columns' | 'table'>('columns');

  // SEPARATE Fixed Budget Sheet state
  const [bsLoading, setBsLoading] = useState(false);
  const [budgetSheetMeta, setBudgetSheetMeta] = useState<BudgetSheetMeta | null>(null);
  const [sourceCostingMeta, setSourceCostingMeta] = useState<SourceCostingMeta | null>(null);
  const [costingOutOfSync, setCostingOutOfSync] = useState(false);
  const [costingRefLines, setCostingRefLines] = useState<BudgetSheetLine[]>([]);
  const [budgetLines, setBudgetLines] = useState<BudgetSheetLine[]>([]);
  const [topWtKg, setTopWtKg] = useState<number>(0);
  const [bottomWtKg, setBottomWtKg] = useState<number>(0);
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
      const pool = activeBuyerId ? list.filter((r) => r.buyerId === activeBuyerId) : list;
      if (!targetId && pool.length > 0) {
        setSelectedOrderId(pool[0].orderId);
      } else if (activeBuyerId && targetId && !pool.some((r) => r.orderId === targetId)) {
        setSelectedOrderId(pool[0]?.orderId ?? null);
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
        const refMeta = bsJson.refMeta ?? { topWtKg: 0, bottomWtKg: 0 };
        setBudgetSheetMeta(existingSheet);
        setSourceCostingMeta((bsJson.sourceCosting ?? null) as SourceCostingMeta | null);
        setCostingOutOfSync(Boolean(bsJson.costingOutOfSync));
        setCostingRefLines(refLines);
        setSheetRemarks(existingSheet?.remarks ?? '');

        if (existingSheet && Array.isArray(existingSheet.lines) && existingSheet.lines.length > 0) {
          setBudgetLines(existingSheet.lines);
          const procWithWt = existingSheet.lines.find(
            (l) => l.group === 'Fabric Process' && ((l.topQty ?? 0) > 0 || (l.bottomQty ?? 0) > 0),
          );
          setTopWtKg(procWithWt?.topQty ?? n(refMeta.topWtKg));
          setBottomWtKg(procWithWt?.bottomQty ?? n(refMeta.bottomWtKg));
          setBsDirty(false);
        } else {
          // Pre-populate draft rows from the Costing Sheet (all Yarn/Processes/Trims/Labels/CMT/Print/Emb)
          setBudgetLines(refLines.map((l) => ({ ...l })));
          setTopWtKg(n(refMeta.topWtKg));
          setBottomWtKg(n(refMeta.bottomWtKg));
          setBsDirty(false);
        }
      } else {
        setBudgetSheetMeta(null);
        setSourceCostingMeta(null);
        setCostingOutOfSync(false);
        setCostingRefLines([]);
        setBudgetLines([]);
        setTopWtKg(0);
        setBottomWtKg(0);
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

  // Strictly scope overview rows and costing sheets when a single Buyer is locked
  const scopedRows = useMemo(
    () => (activeBuyerId ? rows.filter((r) => r.buyerId === activeBuyerId) : rows),
    [rows, activeBuyerId],
  );
  const scopedSheets = useMemo(
    () => (activeBuyerId ? sheets.filter((s) => s.buyerId === activeBuyerId) : sheets),
    [sheets, activeBuyerId],
  );

  // Sync buyerFilter and selectedOrderId whenever activeBuyerId changes
  useEffect(() => {
    if (activeBuyerId) {
      setBuyerFilter(String(activeBuyerId));
      setPoFilter('');
      setStyleFilter('');
      const match = rows.find((r) => r.buyerId === activeBuyerId);
      setSelectedOrderId(match ? match.orderId : null);
    } else {
      setBuyerFilter('');
      setPoFilter('');
      setStyleFilter('');
      if (!selectedOrderId && rows.length > 0) {
        setSelectedOrderId(rows[0].orderId);
      }
    }
  }, [activeBuyerId, rows.length]);

  const selectedRow = useMemo(
    () => scopedRows.find((r) => r.orderId === selectedOrderId) ?? null,
    [scopedRows, selectedOrderId],
  );

  const selectedSheet = useMemo(() => {
    if (!selectedRow) return null;
    if (selectedRow.costingId) {
      const exact = scopedSheets.find((s) => s.id === selectedRow.costingId);
      if (exact) return exact;
    }
    const orderMatches = scopedSheets
      .filter((s) => s.orderId === selectedRow.orderId)
      .sort((a, b) => Number(Boolean(b.isLocked || b.status === 'Approved')) - Number(Boolean(a.isLocked || a.status === 'Approved')) || (b.versionNo || 0) - (a.versionNo || 0) || b.id - a.id);
    if (orderMatches[0]) return orderMatches[0];
    const targetStyle = (selectedRow.styleNumber || '').trim().toLowerCase();
    if (!targetStyle) return null;
    const styleMatches = scopedSheets
      .filter(
        (s) =>
          !s.orderId &&
          s.buyerId === selectedRow.buyerId &&
          (s.styleNumber || '').trim().toLowerCase() === targetStyle,
      )
      .sort((a, b) => Number(Boolean(b.isLocked || b.status === 'Approved')) - Number(Boolean(a.isLocked || a.status === 'Approved')) || (b.versionNo || 0) - (a.versionNo || 0) || b.id - a.id);
    return styleMatches[0] ?? null;
  }, [selectedRow, scopedSheets]);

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
      setCostingOutOfSync(false);
      setBudgetLines([]);
    }
  }, [selectedRow?.orderId]);

  useEffect(() => {
    if (selectedRow && selectedSheet) {
      setTemplateData(buildTemplateFromSheet(selectedSheet, selectedRow));
      setCostingDirty(false);
    }
  }, [selectedSheet?.id]);

  // Cascading Buyer -> PO -> Style selector options
  const buyerOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const r of scopedRows) {
      const id = String(r.buyerId);
      if (!map.has(id)) map.set(id, r.buyerName || `Buyer #${id}`);
    }
    return Array.from(map.entries())
      .map(([id, name]) => ({ id, name }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [scopedRows]);

  const effectiveBuyerFilter = activeBuyerId ? String(activeBuyerId) : buyerFilter;

  const poOptions = useMemo(() => {
    return scopedRows.filter((r) => !effectiveBuyerFilter || String(r.buyerId) === effectiveBuyerFilter);
  }, [scopedRows, effectiveBuyerFilter]);

  const styleOptions = useMemo(() => {
    return scopedRows.filter((r) => {
      if (effectiveBuyerFilter && String(r.buyerId) !== effectiveBuyerFilter) return false;
      if (poFilter && String(r.orderId) !== poFilter) return false;
      return true;
    });
  }, [scopedRows, effectiveBuyerFilter, poFilter]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return scopedRows.filter((r) => {
      if (effectiveBuyerFilter && String(r.buyerId) !== effectiveBuyerFilter) return false;
      if (poFilter && String(r.orderId) !== poFilter) return false;
      if (styleFilter && String(r.orderId) !== styleFilter) return false;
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
  }, [scopedRows, search, effectiveBuyerFilter, poFilter, styleFilter, filterMode]);

  const kpis = useMemo(() => ({
    fixedTotal: scopedRows.reduce((s, r) => s + r.fixedTotalInr, 0),
    committedTotal: scopedRows.reduce((s, r) => s + r.committedPoInr, 0),
    remainingTotal: scopedRows.reduce((s, r) => s + r.remainingInr, 0),
    lockedSheetCount: scopedRows.filter((r) => r.budgetSheetLocked).length,
    pendingPoCount: scopedRows.reduce((s, r) => s + r.pendingApprovalPoCount, 0),
    overOrders: scopedRows.filter((r) => r.overBudgetCount > 0 || r.varianceInr > 0).length,
  }), [scopedRows]);

  // Budget Sheet derived permissions & totals
  const isBudgetSheetLocked = Boolean(budgetSheetMeta?.isLocked || budgetSheetMeta?.status === 'Fixed');
  const canEditBudgetSheet = Boolean(selectedRow && (canEdit || canCreate) && !isBudgetSheetLocked);
  const liveOrderQty = Math.max(1, Number(selectedRow?.orderQty || templateData.qtyTop || 1));

  const groupCounts = useMemo(() => {
    const counts: Record<string, number> = { ALL: budgetLines.length };
    for (const g of BUDGET_GROUPS) counts[g] = 0;
    for (const l of budgetLines) {
      counts[l.group] = (counts[l.group] ?? 0) + 1;
    }
    return counts;
  }, [budgetLines]);

  // Split lines into the 4 side-by-side columns matching the attached Excel sheet
  const columnBuckets = useMemo(() => {
    const fabricProcess: Array<{ line: BudgetSheetLine; index: number }> = [];
    const trims: Array<{ line: BudgetSheetLine; index: number }> = [];
    const cmt: Array<{ line: BudgetSheetLine; index: number }> = [];
    const printOther: Array<{ line: BudgetSheetLine; index: number }> = [];
    budgetLines.forEach((line, index) => {
      if (line.group === 'Fabric Process' || line.group === 'Fabric') {
        fabricProcess.push({ line, index });
      } else if (line.group === 'Trims') {
        trims.push({ line, index });
      } else if (line.group === 'CMT / Process') {
        cmt.push({ line, index });
      } else {
        printOther.push({ line, index });
      }
    });
    return { fabricProcess, trims, cmt, printOther };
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
    const refByGroup: Record<BudgetGroup, number> = {
      Fabric: 0,
      'Fabric Process': 0,
      Trims: 0,
      'Print & Emb': 0,
      'CMT / Process': 0,
      Other: 0,
    };
    let grandFixed = 0;
    let grandCostingRef = 0;
    let fabricTopRateSum = 0;
    let fabricBotRateSum = 0;
    let trimsPerPc = 0;
    let cmtTopSum = 0;
    let cmtBotSum = 0;

    for (const l of budgetLines) {
      totals[l.group] = Number(((totals[l.group] ?? 0) + l.fixedBudgetInr).toFixed(2));
      refByGroup[l.group] = Number(((refByGroup[l.group] ?? 0) + l.costingAmountInr).toFixed(2));
      grandFixed += l.fixedBudgetInr;
      grandCostingRef += l.costingAmountInr;
      if (l.group === 'Fabric Process' || l.group === 'Fabric') {
        fabricTopRateSum += l.topRate ?? l.fixedRate ?? 0;
        fabricBotRateSum += l.bottomRate ?? 0;
      } else if (l.group === 'Trims') {
        trimsPerPc += l.fixedRate ?? 0;
      } else if (l.group === 'CMT / Process') {
        cmtTopSum += l.topRate ?? l.fixedRate ?? 0;
        cmtBotSum += l.bottomRate ?? 0;
      }
    }
    return {
      byGroup: totals,
      refByGroup,
      grandFixed: Number(grandFixed.toFixed(2)),
      grandCostingRef: Number(grandCostingRef.toFixed(2)),
      diff: Number((grandFixed - grandCostingRef).toFixed(2)),
      fabricTopRateSum: Number(fabricTopRateSum.toFixed(2)),
      fabricBotRateSum: Number(fabricBotRateSum.toFixed(2)),
      trimsPerPc: Number(trimsPerPc.toFixed(2)),
      cmtTopSum: Number(cmtTopSum.toFixed(2)),
      cmtBotSum: Number(cmtBotSum.toFixed(2)),
      printOtherTotal: Number((totals['Print & Emb'] + totals.Other).toFixed(2)),
      printOtherRef: Number((refByGroup['Print & Emb'] + refByGroup.Other).toFixed(2)),
      fabCombined: Number((totals['Fabric Process'] + totals.Fabric).toFixed(2)),
      fabCombinedRef: Number((refByGroup['Fabric Process'] + refByGroup.Fabric).toFixed(2)),
    };
  }, [budgetLines]);

  const visibleBudgetLines = useMemo(() => {
    if (groupFilter === 'ALL') return budgetLines.map((line, index) => ({ line, index }));
    return budgetLines
      .map((line, index) => ({ line, index }))
      .filter(({ line }) => line.group === groupFilter);
  }, [budgetLines, groupFilter]);

  // Source Costing Sheet derived permissions & live calc
  const isCostingLocked = Boolean(selectedSheet?.isLocked || selectedSheet?.status === 'Approved');
  const canModifyCosting = Boolean(
    selectedRow && (selectedSheet ? canEdit && (!isCostingLocked || isAdmin) : canCreate),
  );
  const liveCalc = useMemo(() => computeCostingTemplate(templateData), [templateData]);

  // --- Separate Fixed Budget Sheet handlers ---
  function applyFabricWeights(nextTopWt: number, nextBotWt: number) {
    const tW = n(nextTopWt);
    const bW = n(nextBotWt);
    setTopWtKg(tW);
    setBottomWtKg(bW);
    setBudgetLines((prev) =>
      prev.map((row) => {
        if (row.group !== 'Fabric Process') return row;
        const tR = n(row.topRate ?? row.fixedRate);
        const bR = n(row.bottomRate ?? 0);
        return {
          ...row,
          topQty: tW,
          bottomQty: bW,
          topRate: tR,
          bottomRate: bR,
          fixedQty: Number((tW + bW).toFixed(3)),
          fixedRate: Number(Math.max(tR, bR).toFixed(4)),
          fixedBudgetInr: Number((tW * tR + bW * bR).toFixed(2)),
        };
      }),
    );
    setBsDirty(true);
  }

  function updateBudgetLine(index: number, patch: Partial<BudgetSheetLine>) {
    setBudgetLines((prev) =>
      prev.map((row, idx) => {
        if (idx !== index) return row;
        const next: BudgetSheetLine = { ...row, ...patch };
        if (patch.group !== undefined) {
          next.bucket = groupToBucket(patch.group);
        }

        const isTopBotEdit =
          patch.topRate !== undefined ||
          patch.bottomRate !== undefined ||
          patch.topQty !== undefined ||
          patch.bottomQty !== undefined;

        if (isTopBotEdit && next.group === 'Fabric Process') {
          const tQ = n(next.topQty ?? topWtKg);
          const bQ = n(next.bottomQty ?? bottomWtKg);
          const tR = n(next.topRate ?? 0);
          const bR = n(next.bottomRate ?? 0);
          next.topQty = tQ;
          next.bottomQty = bQ;
          next.topRate = tR;
          next.bottomRate = bR;
          next.fixedQty = Number((tQ + bQ).toFixed(3));
          next.fixedRate = Number(Math.max(tR, bR).toFixed(4));
          next.fixedBudgetInr = Number((tQ * tR + bQ * bR).toFixed(2));
          return next;
        }

        if (isTopBotEdit && next.group === 'CMT / Process') {
          const q = n(next.fixedQty > 0 ? next.fixedQty : liveOrderQty);
          const tR = n(next.topRate ?? 0);
          const bR = n(next.bottomRate ?? 0);
          next.topQty = q;
          next.bottomQty = q;
          next.topRate = tR;
          next.bottomRate = bR;
          next.fixedQty = q;
          next.fixedRate = Number((tR + bR).toFixed(4));
          next.fixedBudgetInr = Number((q * (tR + bR)).toFixed(2));
          return next;
        }

        if (patch.fixedQty !== undefined || patch.fixedRate !== undefined) {
          const q = n(next.fixedQty);
          const r = n(next.fixedRate);
          next.fixedQty = q;
          next.fixedRate = r;
          next.fixedBudgetInr = q > 0 && r > 0 ? Number((q * r).toFixed(2)) : next.fixedBudgetInr;
        } else if (patch.fixedBudgetInr !== undefined) {
          const amt = n(next.fixedBudgetInr);
          next.fixedBudgetInr = Number(amt.toFixed(2));
          next.fixedRate = next.fixedQty > 0 ? Number((amt / next.fixedQty).toFixed(4)) : 0;
        }
        return next;
      }),
    );
    setBsDirty(true);
  }

  function addLineForGroup(group: BudgetGroup) {
    const isFabProc = group === 'Fabric Process';
    const isCmt = group === 'CMT / Process';
    const key = `custom_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const newLine: BudgetSheetLine = {
      key,
      bucket: groupToBucket(group),
      group,
      label: '',
      unit: isFabProc || group === 'Fabric' ? 'kg' : 'pc',
      costingRate: 0,
      costingQty: isFabProc ? Number((topWtKg + bottomWtKg).toFixed(2)) : liveOrderQty,
      costingAmountInr: 0,
      fixedRate: 0,
      fixedQty: isFabProc ? Number((topWtKg + bottomWtKg).toFixed(2)) : liveOrderQty,
      fixedBudgetInr: 0,
      remarks: '',
      ...(isFabProc
        ? {
            topQty: topWtKg,
            topRate: 0,
            bottomQty: bottomWtKg,
            bottomRate: 0,
            costingTopRate: 0,
            costingBottomRate: 0,
          }
        : isCmt
          ? {
              topQty: liveOrderQty,
              topRate: 0,
              bottomQty: liveOrderQty,
              bottomRate: 0,
              costingTopRate: 0,
              costingBottomRate: 0,
            }
          : {}),
    };
    setBudgetLines((prev) => [...prev, newLine]);
    setBsDirty(true);
  }

  function removeBudgetLine(index: number) {
    setBudgetLines((prev) => prev.filter((_, idx) => idx !== index));
    setBsDirty(true);
  }

  function loadAllFromCosting() {
    if (isBudgetSheetLocked) {
      setError('This Budget Sheet is Frozen. Prices cannot be changed while frozen.');
      return;
    }
    if (!costingRefLines.length) {
      setError('No saved Costing Sheet lines found for this order yet. Add lines directly in each column below or upload a PDF in the "Source Costing Sheet" tab.');
      return;
    }
    setError('');
    setBudgetLines(costingRefLines.map((l) => ({ ...l })));
    const procWithWt = costingRefLines.find(
      (l) => l.group === 'Fabric Process' && ((l.topQty ?? 0) > 0 || (l.bottomQty ?? 0) > 0),
    );
    if (procWithWt) {
      setTopWtKg(procWithWt.topQty ?? 0);
      setBottomWtKg(procWithWt.bottomQty ?? 0);
    }
    setBsDirty(true);
    setNotice(
      `Loaded all ${costingRefLines.length} separate rows (Yarn, Knitt, H Set, Dyeing, Comp, Aop, Stend, Wash, O/Comp, CPL, all Trims/Labels, all CMT, Print & Emb) from Costing Sheet${sourceCostingMeta ? ` Rev v${sourceCostingMeta.versionNo}` : ''}. Edit any cost and click "Save & Fix Budget" to lock for Purchase Orders.`,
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
      setError('Please enter at least one yarn, fabric process, trim, label, or CMT line item before saving.');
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
        `Fixed Budget Sheet LOCKED for ${selectedRow.orderNo} (${cleaned.length} lines · ${formatCurrency(json.totalBudgetInr ?? 0, 'INR')}). Every Purchase Order now maps to and enforces these exact fixed rates.`,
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
        topQty: l.topQty ?? '',
        topRateInr: l.topRate ?? '',
        bottomQty: l.bottomQty ?? '',
        bottomRateInr: l.bottomRate ?? '',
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
      const syncMsg =
        saved.budgetSyncStatus === 'frozen_protected'
          ? ' Budget Sheet is already FROZEN, so its locked prices were NOT changed.'
          : saved.budgetSyncStatus === 'synced'
            ? ' Exact prices automatically synced to the Draft Budget Sheet for this same Buyer / PO / Style.'
            : ' Load its rows into the Draft Budget Sheet anytime before freezing.';
      setNotice(`Saved source costing sheet for ${selectedRow.orderNo}.${syncMsg}`);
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
        subtitle="Separate Fixed Budget Sheet organized in clear columns for Yarn & Fabric Processes (Knitting, Heat Setting, Dyeing, Compacting, Stenter, Wash), all Trims & Labels, CMT stages, and Print/Emb — enforced automatically inside Purchase Orders."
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
          subtext={`${kpis.lockedSheetCount} of ${scopedRows.length} fixed sheets locked`}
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

      {/* Buyer -> PO -> Style Cascading Selector & Filter Bar */}
      <div className="bg-white border border-slate-200 rounded-lg p-3.5 space-y-3">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">1. Buyer</label>
            <select
              className={`${selectClass} ${activeBuyerId ? 'bg-teal-50 border-[#0F766E] text-[#0F766E] font-semibold' : ''}`}
              disabled={Boolean(activeBuyerId)}
              value={effectiveBuyerFilter}
              onChange={(e) => {
                const nextBuyer = e.target.value;
                setBuyerFilter(nextBuyer);
                setPoFilter('');
                setStyleFilter('');
                onSelectActiveBuyer?.(nextBuyer ? Number(nextBuyer) : null);
                if (nextBuyer) {
                  const first = scopedRows.find((r) => String(r.buyerId) === nextBuyer);
                  if (first) setSelectedOrderId(first.orderId);
                }
              }}
            >
              {!activeBuyerId && <option value="">All Buyers ({buyerOptions.length})</option>}
              {buyerOptions.map((b) => (
                <option key={b.id} value={b.id}>{b.name}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">2. PO / Order</label>
            <select
              className={selectClass}
              value={poFilter}
              onChange={(e) => {
                const nextPo = e.target.value;
                setPoFilter(nextPo);
                setStyleFilter('');
                if (nextPo) {
                  setSelectedOrderId(Number(nextPo));
                }
              }}
            >
              <option value="">All POs ({poOptions.length})</option>
              {poOptions.map((r) => (
                <option key={r.orderId} value={String(r.orderId)}>
                  {r.orderNo}{r.buyerPoNumber ? ` · PO ${r.buyerPoNumber}` : ''}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">3. Style</label>
            <select
              className={selectClass}
              value={styleFilter}
              onChange={(e) => {
                const nextStyle = e.target.value;
                setStyleFilter(nextStyle);
                if (nextStyle) {
                  setSelectedOrderId(Number(nextStyle));
                }
              }}
            >
              <option value="">All Styles ({styleOptions.length})</option>
              {styleOptions.map((r) => (
                <option key={r.orderId} value={String(r.orderId)}>
                  {r.styleNumber || r.orderNo} · {formatNumber(r.orderQty)} pcs
                </option>
              ))}
            </select>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-3">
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
              <option value="ALL">All Orders ({scopedRows.length})</option>
              <option value="BS_LOCKED">Budget Sheet · Locked ({scopedRows.filter((r) => r.budgetSheetLocked).length})</option>
              <option value="BS_DRAFT">Budget Sheet · Draft ({scopedRows.filter((r) => r.hasBudgetSheet && !r.budgetSheetLocked).length})</option>
              <option value="COSTING">From Costing Only ({scopedRows.filter((r) => r.budgetSource === 'costing').length})</option>
              <option value="OVER">Over Budget / Pending PO</option>
              <option value="MISSING">No Sheet Yet ({scopedRows.filter((r) => !r.hasFixedCost).length})</option>
            </select>
          </div>
          {((!activeBuyerId && buyerFilter) || poFilter || styleFilter || search || filterMode !== 'ALL') && (
            <button
              type="button"
              onClick={() => {
                if (!activeBuyerId) setBuyerFilter('');
                setPoFilter('');
                setStyleFilter('');
                setSearch('');
                setFilterMode('ALL');
              }}
              className={`${btnSecondary} !py-1.5 !px-2.5 !text-xs`}
            >
              Clear Filters
            </button>
          )}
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
          <div className="overflow-x-auto max-h-[240px] overflow-y-auto">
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
                      <td className="px-4 py-2 text-xs">
                        <div className="font-semibold text-[#0F223D]">{r.buyerName || '—'}</div>
                        <div className="font-mono text-[11px] text-slate-500">
                          {r.orderNo}{r.buyerPoNumber ? ` · PO ${r.buyerPoNumber}` : ''}
                        </div>
                      </td>
                      <td className="px-4 py-2 text-xs">
                        <div className="text-slate-800">{r.styleNumber}</div>
                        <div className="font-mono text-[11px] text-slate-500">{formatNumber(r.orderQty)} pcs</div>
                      </td>
                      <td className="px-4 py-2 text-xs">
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
                          {r.costingOutOfSync && (
                            <span className="inline-flex items-center gap-1 text-amber-700 bg-amber-50 border border-amber-200 px-1.5 py-0.5 rounded text-[10px] font-semibold">
                              Costing updated
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-2 text-right font-mono text-xs text-slate-600">
                        {r.budgetLineCount ?? 0}
                      </td>
                      <td className="px-4 py-2 text-right font-mono text-xs font-semibold text-[#0F223D]">
                        {formatCurrency(r.fixedTotalInr, 'INR')}
                      </td>
                      <td className="px-4 py-2 text-right font-mono text-xs text-slate-700">
                        {formatCurrency(r.committedPoInr, 'INR')}
                      </td>
                      <td className="px-4 py-2 text-right font-mono text-xs text-[#0F766E] font-medium">
                        {formatCurrency(r.remainingInr, 'INR')}
                      </td>
                      <td className={`px-4 py-2 text-right font-mono text-xs font-semibold ${isOver ? 'text-rose-700' : 'text-emerald-700'}`}>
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

      {/* DEDICATED SEPARATE MULTI-COLUMN FIXED BUDGET SHEET WORKSPACE */}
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
                    Separate Sheet · Not Saved Yet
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
                  Direct Cost / pc:{' '}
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
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          const blob = await fetchAttachmentAsBlob(selectedSheet.techpackAttachmentId!);
                          const url = URL.createObjectURL(blob);
                          const a = document.createElement('a');
                          a.href = url;
                          a.download = selectedSheet.techpackName || `costing-sheet-${selectedSheet.id}.pdf`;
                          document.body.appendChild(a);
                          a.click();
                          a.remove();
                          window.setTimeout(() => URL.revokeObjectURL(url), 5000);
                        } catch (err) {
                          setError(err instanceof Error ? err.message : 'Unable to download attached sheet.');
                        }
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded text-xs font-medium bg-white/10 hover:bg-white/20 text-white cursor-pointer"
                    >
                      <FileDown className="w-3.5 h-3.5" /> View PDF
                    </button>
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
                  {/* Matched Costing Confirmation Strip */}
                  {sourceCostingMeta && (
                    <div className="px-3 py-2 rounded-md bg-slate-50 border border-slate-200 text-xs text-slate-700 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <CheckCircle2 className="w-3.5 h-3.5 text-[#0F766E] shrink-0" />
                        <span className="font-semibold text-[#0F223D]">{selectedRow.buyerName}</span>
                        <span className="text-slate-400">·</span>
                        <span className="font-mono text-slate-700">
                          {selectedRow.orderNo}{selectedRow.buyerPoNumber ? ` / PO ${selectedRow.buyerPoNumber}` : ''}
                        </span>
                        <span className="text-slate-400">·</span>
                        <span className="font-medium text-slate-800">{selectedRow.styleNumber}</span>
                        {(selectedRow.colour || (selectedRow.availableColours && selectedRow.availableColours.length > 0)) && (
                          <>
                            <span className="text-slate-400">·</span>
                            <span className="px-1.5 py-0.5 rounded bg-slate-200/80 text-[#0F223D] text-[10px] font-semibold">
                              Colour: {selectedRow.availableColours?.length ? selectedRow.availableColours.join(', ') : selectedRow.colour}
                            </span>
                          </>
                        )}
                        <span className="text-slate-400">·</span>
                        <span>
                          Costing <strong>Rev v{sourceCostingMeta.versionNo}</strong> ({sourceCostingMeta.status})
                          {(sourceCostingMeta.costingRefTotalInr ?? groupTotals.grandCostingRef) > 0 && (
                            <> · Costing Total <strong className="font-mono text-[#0F223D]">{formatCurrency(sourceCostingMeta.costingRefTotalInr ?? groupTotals.grandCostingRef, 'INR')}</strong></>
                          )}
                        </span>
                        {sourceCostingMeta.matchType === 'buyer_style' && (
                          <span className="px-1.5 py-0.5 rounded bg-sky-100 text-sky-800 text-[10px] font-semibold">
                            Matched same Buyer + Style
                          </span>
                        )}
                      </div>
                      <span className="text-[11px] text-slate-500">
                        Editing here does not change the Costing Sheet
                      </span>
                    </div>
                  )}

                  {/* Out-of-sync Costing Warning Banner */}
                  {costingOutOfSync && sourceCostingMeta && (
                    <div className="p-3 rounded-md bg-amber-50 border border-amber-300 text-xs text-amber-950 flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-start gap-2">
                        <ShieldAlert className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                        <span>
                          Costing Sheet <strong>Rev v{sourceCostingMeta.versionNo}</strong>{' '}
                          {(sourceCostingMeta.costingRefTotalInr ?? groupTotals.grandCostingRef) > 0 && (
                            <>({formatCurrency(sourceCostingMeta.costingRefTotalInr ?? groupTotals.grandCostingRef, 'INR')}) </>
                          )}
                          differs from this Budget Sheet.{' '}
                          {isBudgetSheetLocked ? (
                            <>Because this Budget Sheet is <strong>FROZEN</strong>, its locked prices were NOT overwritten.</>
                          ) : canEditBudgetSheet ? (
                            <>Click <strong>Sync Latest Costing Prices</strong> to reflect those exact prices before freezing.</>
                          ) : null}
                        </span>
                      </div>
                      {canEditBudgetSheet && (
                        <button
                          type="button"
                          onClick={loadAllFromCosting}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold cursor-pointer shrink-0"
                        >
                          <RefreshCw className="w-3.5 h-3.5" /> Sync Latest Costing Prices
                        </button>
                      )}
                    </div>
                  )}

                  {/* Status Banner */}
                  {isBudgetSheetLocked ? (
                    <div className="p-3 rounded-md bg-emerald-50 border border-emerald-300 text-xs text-emerald-950 flex flex-wrap items-center gap-2">
                      <Lock className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                      <span>
                        <strong>FROZEN — Prices Cannot Be Changed:</strong> This Fixed Budget Sheet is locked for{' '}
                        <strong>{selectedRow.buyerName}</strong>
                        {selectedRow.buyerPoNumber ? ` / PO ${selectedRow.buyerPoNumber}` : ''} / {selectedRow.styleNumber}{' '}
                        and strictly enforced on every Purchase Order. Cost Sheet edits will <strong>NOT</strong> overwrite these frozen prices.
                      </span>
                    </div>
                  ) : !budgetSheetMeta && costingRefLines.length > 0 ? (
                    <div className="p-3 rounded-md bg-sky-50 border border-sky-200 text-xs text-sky-900">
                      Every price entered in Costing Sheet {sourceCostingMeta ? `(Rev v${sourceCostingMeta.versionNo})` : ''} is automatically reflected in this Draft Budget Sheet for the same Buyer, PO &amp; Style. Click <strong>Save &amp; Fix Budget</strong> to freeze these prices permanently for Purchase Orders.
                    </div>
                  ) : null}

                  {/* Toolbar: View toggle + Actions */}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setSheetViewMode('columns')}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-semibold border cursor-pointer transition-colors ${
                          sheetViewMode === 'columns'
                            ? 'bg-[#0F223D] text-white border-[#0F223D]'
                            : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                        }`}
                      >
                        <Columns3 className="w-3.5 h-3.5" /> Separate Column Sheet
                      </button>
                      <button
                        type="button"
                        onClick={() => setSheetViewMode('table')}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-semibold border cursor-pointer transition-colors ${
                          sheetViewMode === 'table'
                            ? 'bg-[#0F223D] text-white border-[#0F223D]'
                            : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                        }`}
                      >
                        <Table2 className="w-3.5 h-3.5" /> Detailed Line Table
                      </button>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {canEditBudgetSheet && (
                        <button
                          type="button"
                          onClick={loadAllFromCosting}
                          className={`${btnSecondary} !py-1.5 !px-2.5 !text-xs`}
                        >
                          <ClipboardCopy className="w-3.5 h-3.5" /> Load All from Costing
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={!budgetLines.length}
                        onClick={exportBudgetSheetCsv}
                        className={`${btnSecondary} !py-1.5 !px-2.5 !text-xs`}
                      >
                        <FileDown className="w-3.5 h-3.5" /> Export CSV
                      </button>
                    </div>
                  </div>

                  {/* VIEW A: 4-COLUMN EXCEL-STYLE SEPARATE BUDGET SHEET */}
                  {sheetViewMode === 'columns' ? (
                    <div className="grid grid-cols-1 xl:grid-cols-2 gap-4 items-start">
                      {/* COLUMN 1: YARN & FABRIC PROCESSES (per kg, Top & Bottom) */}
                      <div className="border border-slate-300 rounded-lg overflow-hidden bg-white">
                        <div className="bg-[#0F223D] text-white px-3 py-2 flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <div className="text-xs font-bold tracking-wide uppercase">
                              1. Yarn &amp; Fabric Process Cost (₹ / kg)
                            </div>
                            <div className="text-[10px] text-slate-300">
                              Yarn, Knitting, Heat Setting, Dyeing, Comp, AOP, Stenter, Wash, O/Comp, CPL
                            </div>
                          </div>
                          {canEditBudgetSheet && (
                            <button
                              type="button"
                              onClick={() => addLineForGroup('Fabric Process')}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded bg-white/15 hover:bg-white/25 text-[11px] font-semibold cursor-pointer"
                            >
                              <Plus className="w-3 h-3" /> Add Process
                            </button>
                          )}
                        </div>

                        {/* Top / Bottom Fabric Weight Bar */}
                        <div className="px-3 py-2 bg-amber-50 border-b border-amber-200 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                          <div className="flex flex-wrap items-center gap-3">
                            <label className="inline-flex items-center gap-1.5 font-semibold text-amber-950">
                              Top Wt (kg):
                              <input
                                type="number"
                                min={0}
                                step="any"
                                disabled={!canEditBudgetSheet}
                                value={topWtKg}
                                onChange={(e) => applyFabricWeights(Number(e.target.value), bottomWtKg)}
                                className="w-16 border border-amber-300 rounded px-1.5 py-0.5 text-right font-mono bg-white disabled:bg-slate-50"
                              />
                            </label>
                            <label className="inline-flex items-center gap-1.5 font-semibold text-amber-950">
                              Bottom Wt (kg):
                              <input
                                type="number"
                                min={0}
                                step="any"
                                disabled={!canEditBudgetSheet}
                                value={bottomWtKg}
                                onChange={(e) => applyFabricWeights(topWtKg, Number(e.target.value))}
                                className="w-16 border border-amber-300 rounded px-1.5 py-0.5 text-right font-mono bg-white disabled:bg-slate-50"
                              />
                            </label>
                          </div>
                          <span className="font-mono font-bold text-[#0F223D]">
                            Total Wt: {(topWtKg + bottomWtKg).toFixed(1)} kg
                            <span className="ml-1.5 font-sans font-normal text-amber-800">(total order kg)</span>
                          </span>
                        </div>

                        <div className="overflow-x-auto">
                          <table className="w-full text-[11px]">
                            <thead className="bg-slate-100 text-slate-600 border-b border-slate-200">
                              <tr>
                                <th className="px-2 py-1.5 text-left">Process / Yarn</th>
                                <th className="px-1.5 py-1.5 text-right w-[68px]">Ref ₹/kg</th>
                                <th className="px-1.5 py-1.5 text-right w-[74px]">Top ₹/kg</th>
                                <th className="px-1.5 py-1.5 text-right w-[74px]">Bot ₹/kg</th>
                                <th className="px-2 py-1.5 text-right w-[94px]">Fixed ₹</th>
                                {canEditBudgetSheet && <th className="px-1 w-[26px]" />}
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                              {columnBuckets.fabricProcess.length === 0 ? (
                                <tr>
                                  <td colSpan={6} className="px-3 py-4 text-center text-slate-400">
                                    Click &ldquo;Add Process&rdquo; or &ldquo;Load All from Costing&rdquo;
                                  </td>
                                </tr>
                              ) : (
                                columnBuckets.fabricProcess.map(({ line, index }) => {
                                  const refRateTop = line.costingTopRate ?? line.costingRate ?? 0;
                                  const refRateBot = line.costingBottomRate ?? 0;
                                  const refText = refRateTop > 0 || refRateBot > 0
                                    ? `${refRateTop}${refRateBot > 0 ? `/${refRateBot}` : ''}`
                                    : '—';
                                  return (
                                    <tr key={line.key} className="hover:bg-teal-50/30">
                                      <td className="px-1.5 py-1">
                                        <input
                                          disabled={!canEditBudgetSheet}
                                          value={line.label}
                                          onChange={(e) => updateBudgetLine(index, { label: e.target.value })}
                                          placeholder="Process name"
                                          className="w-full border border-transparent hover:border-slate-200 focus:border-teal-400 rounded px-1.5 py-0.5 text-[11px] font-medium text-[#0F223D] bg-transparent focus:bg-white disabled:text-slate-700"
                                        />
                                      </td>
                                      <td className="px-1.5 py-1 text-right font-mono text-slate-400 whitespace-nowrap">
                                        {refText}
                                      </td>
                                      <td className="px-1 py-1">
                                        <input
                                          type="number"
                                          min={0}
                                          step="any"
                                          disabled={!canEditBudgetSheet}
                                          value={line.topRate ?? line.fixedRate ?? 0}
                                          onChange={(e) =>
                                            updateBudgetLine(index, {
                                              group: 'Fabric Process',
                                              topQty: line.topQty ?? topWtKg,
                                              bottomQty: line.bottomQty ?? bottomWtKg,
                                              topRate: Number(e.target.value),
                                            })
                                          }
                                          className="w-full border border-slate-200 rounded px-1.5 py-0.5 text-right font-mono bg-white disabled:bg-slate-50"
                                        />
                                      </td>
                                      <td className="px-1 py-1">
                                        <input
                                          type="number"
                                          min={0}
                                          step="any"
                                          disabled={!canEditBudgetSheet}
                                          value={line.bottomRate ?? 0}
                                          onChange={(e) =>
                                            updateBudgetLine(index, {
                                              group: 'Fabric Process',
                                              topQty: line.topQty ?? topWtKg,
                                              bottomQty: line.bottomQty ?? bottomWtKg,
                                              bottomRate: Number(e.target.value),
                                            })
                                          }
                                          className="w-full border border-slate-200 rounded px-1.5 py-0.5 text-right font-mono bg-white disabled:bg-slate-50"
                                        />
                                      </td>
                                      <td className="px-2 py-1 text-right font-mono font-semibold text-[#0F223D] bg-yellow-50/60 whitespace-nowrap">
                                        {formatCurrency(line.fixedBudgetInr, 'INR')}
                                      </td>
                                      {canEditBudgetSheet && (
                                        <td className="px-1 py-1 text-center">
                                          <button
                                            type="button"
                                            onClick={() => removeBudgetLine(index)}
                                            className="text-slate-300 hover:text-rose-600 cursor-pointer"
                                            title="Remove row"
                                          >
                                            <Trash2 className="w-3 h-3" />
                                          </button>
                                        </td>
                                      )}
                                    </tr>
                                  );
                                })
                              )}
                            </tbody>
                            <tfoot className="bg-yellow-100/80 border-t border-amber-300 font-bold text-[#0F223D]">
                              <tr>
                                <td colSpan={2} className="px-2 py-1.5 text-[11px]">
                                  TOTAL FABRIC PROCESS
                                </td>
                                <td className="px-1.5 py-1.5 text-right font-mono">₹{groupTotals.fabricTopRateSum}</td>
                                <td className="px-1.5 py-1.5 text-right font-mono">₹{groupTotals.fabricBotRateSum}</td>
                                <td className="px-2 py-1.5 text-right font-mono whitespace-nowrap">
                                  {formatCurrency(groupTotals.fabCombined, 'INR')}
                                </td>
                                {canEditBudgetSheet && <td />}
                              </tr>
                            </tfoot>
                          </table>
                        </div>
                      </div>

                      {/* COLUMN 2: TRIMS, LABELS & PACKING (per pc) */}
                      <div className="border border-slate-300 rounded-lg overflow-hidden bg-white">
                        <div className="bg-[#0F766E] text-white px-3 py-2 flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <div className="text-xs font-bold tracking-wide uppercase">
                              2. Trims, All Labels &amp; Packing (₹ / pc)
                            </div>
                            <div className="text-[10px] text-teal-100">
                              min size, Size, wcl, Pri tag, Tab, Poly, Carton, N Tape, s thread, back lab, Tissue, Elastic, Rope
                            </div>
                          </div>
                          {canEditBudgetSheet && (
                            <button
                              type="button"
                              onClick={() => addLineForGroup('Trims')}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded bg-white/15 hover:bg-white/25 text-[11px] font-semibold cursor-pointer"
                            >
                              <Plus className="w-3 h-3" /> Add Label/Trim
                            </button>
                          )}
                        </div>

                        <div className="overflow-x-auto">
                          <table className="w-full text-[11px]">
                            <thead className="bg-slate-100 text-slate-600 border-b border-slate-200">
                              <tr>
                                <th className="px-2 py-1.5 text-left">Label / Trim / Accessory</th>
                                <th className="px-1.5 py-1.5 text-right w-[60px]">Ref ₹</th>
                                <th className="px-1.5 py-1.5 text-right w-[68px]">Qty pcs</th>
                                <th className="px-1.5 py-1.5 text-right w-[74px]">Rate ₹/pc</th>
                                <th className="px-2 py-1.5 text-right w-[94px]">Fixed ₹</th>
                                {canEditBudgetSheet && <th className="px-1 w-[26px]" />}
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                              {columnBuckets.trims.length === 0 ? (
                                <tr>
                                  <td colSpan={6} className="px-3 py-4 text-center text-slate-400">
                                    Click &ldquo;Add Label/Trim&rdquo; or &ldquo;Load All from Costing&rdquo;
                                  </td>
                                </tr>
                              ) : (
                                columnBuckets.trims.map(({ line, index }) => (
                                  <tr key={line.key} className="hover:bg-teal-50/30">
                                    <td className="px-1.5 py-1">
                                      <input
                                        disabled={!canEditBudgetSheet}
                                        value={line.label}
                                        onChange={(e) => updateBudgetLine(index, { label: e.target.value })}
                                        placeholder="Label / trim name"
                                        className="w-full border border-transparent hover:border-slate-200 focus:border-teal-400 rounded px-1.5 py-0.5 text-[11px] font-medium text-[#0F223D] bg-transparent focus:bg-white disabled:text-slate-700"
                                      />
                                    </td>
                                    <td className="px-1.5 py-1 text-right font-mono text-slate-400 whitespace-nowrap">
                                      {line.costingRate > 0 ? line.costingRate : '—'}
                                    </td>
                                    <td className="px-1 py-1">
                                      <input
                                        type="number"
                                        min={0}
                                        step="any"
                                        disabled={!canEditBudgetSheet}
                                        value={line.fixedQty}
                                        onChange={(e) => updateBudgetLine(index, { fixedQty: Number(e.target.value) })}
                                        className="w-full border border-slate-200 rounded px-1.5 py-0.5 text-right font-mono bg-white disabled:bg-slate-50"
                                      />
                                    </td>
                                    <td className="px-1 py-1">
                                      <input
                                        type="number"
                                        min={0}
                                        step="any"
                                        disabled={!canEditBudgetSheet}
                                        value={line.fixedRate}
                                        onChange={(e) => updateBudgetLine(index, { fixedRate: Number(e.target.value) })}
                                        className="w-full border border-slate-200 rounded px-1.5 py-0.5 text-right font-mono bg-white disabled:bg-slate-50"
                                      />
                                    </td>
                                    <td className="px-2 py-1 text-right font-mono font-semibold text-[#0F223D] bg-yellow-50/60 whitespace-nowrap">
                                      {formatCurrency(line.fixedBudgetInr, 'INR')}
                                    </td>
                                    {canEditBudgetSheet && (
                                      <td className="px-1 py-1 text-center">
                                        <button
                                          type="button"
                                          onClick={() => removeBudgetLine(index)}
                                          className="text-slate-300 hover:text-rose-600 cursor-pointer"
                                          title="Remove row"
                                        >
                                          <Trash2 className="w-3 h-3" />
                                        </button>
                                      </td>
                                    )}
                                  </tr>
                                ))
                              )}
                            </tbody>
                            <tfoot className="bg-yellow-100/80 border-t border-amber-300 font-bold text-[#0F223D]">
                              <tr>
                                <td colSpan={3} className="px-2 py-1.5 text-[11px]">
                                  TOTAL TRIMS &amp; LABELS
                                </td>
                                <td className="px-1.5 py-1.5 text-right font-mono">₹{groupTotals.trimsPerPc}</td>
                                <td className="px-2 py-1.5 text-right font-mono whitespace-nowrap">
                                  {formatCurrency(groupTotals.byGroup.Trims, 'INR')}
                                </td>
                                {canEditBudgetSheet && <td />}
                              </tr>
                            </tfoot>
                          </table>
                        </div>
                      </div>

                      {/* COLUMN 3: CMT / PRODUCTION PROCESS (per pc, Top & Bottom) */}
                      <div className="border border-slate-300 rounded-lg overflow-hidden bg-white">
                        <div className="bg-slate-800 text-white px-3 py-2 flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <div className="text-xs font-bold tracking-wide uppercase">
                              3. CMT / Production Processes (₹ / pc)
                            </div>
                            <div className="text-[10px] text-slate-300">
                              Cutting, Stitching, PT, Singer, Checking, Iron, Packing, Fusing, Others ({formatNumber(liveOrderQty)} pcs)
                            </div>
                          </div>
                          {canEditBudgetSheet && (
                            <button
                              type="button"
                              onClick={() => addLineForGroup('CMT / Process')}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded bg-white/15 hover:bg-white/25 text-[11px] font-semibold cursor-pointer"
                            >
                              <Plus className="w-3 h-3" /> Add Stage
                            </button>
                          )}
                        </div>

                        <div className="overflow-x-auto">
                          <table className="w-full text-[11px]">
                            <thead className="bg-slate-100 text-slate-600 border-b border-slate-200">
                              <tr>
                                <th className="px-2 py-1.5 text-left">CMT Stage</th>
                                <th className="px-1.5 py-1.5 text-right w-[60px]">Ref ₹</th>
                                <th className="px-1.5 py-1.5 text-right w-[74px]">Top ₹/pc</th>
                                <th className="px-1.5 py-1.5 text-right w-[74px]">Bot ₹/pc</th>
                                <th className="px-2 py-1.5 text-right w-[94px]">Fixed ₹</th>
                                {canEditBudgetSheet && <th className="px-1 w-[26px]" />}
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                              {columnBuckets.cmt.length === 0 ? (
                                <tr>
                                  <td colSpan={6} className="px-3 py-4 text-center text-slate-400">
                                    Click &ldquo;Add Stage&rdquo; or &ldquo;Load All from Costing&rdquo;
                                  </td>
                                </tr>
                              ) : (
                                columnBuckets.cmt.map(({ line, index }) => (
                                  <tr key={line.key} className="hover:bg-teal-50/30">
                                    <td className="px-1.5 py-1">
                                      <input
                                        disabled={!canEditBudgetSheet}
                                        value={line.label}
                                        onChange={(e) => updateBudgetLine(index, { label: e.target.value })}
                                        placeholder="Stage name"
                                        className="w-full border border-transparent hover:border-slate-200 focus:border-teal-400 rounded px-1.5 py-0.5 text-[11px] font-medium text-[#0F223D] bg-transparent focus:bg-white disabled:text-slate-700"
                                      />
                                    </td>
                                    <td className="px-1.5 py-1 text-right font-mono text-slate-400 whitespace-nowrap">
                                      {line.costingRate > 0 ? line.costingRate : '—'}
                                    </td>
                                    <td className="px-1 py-1">
                                      <input
                                        type="number"
                                        min={0}
                                        step="any"
                                        disabled={!canEditBudgetSheet}
                                        value={line.topRate ?? line.fixedRate ?? 0}
                                        onChange={(e) =>
                                          updateBudgetLine(index, {
                                            group: 'CMT / Process',
                                            topQty: line.fixedQty || liveOrderQty,
                                            bottomQty: line.fixedQty || liveOrderQty,
                                            topRate: Number(e.target.value),
                                          })
                                        }
                                        className="w-full border border-slate-200 rounded px-1.5 py-0.5 text-right font-mono bg-white disabled:bg-slate-50"
                                      />
                                    </td>
                                    <td className="px-1 py-1">
                                      <input
                                        type="number"
                                        min={0}
                                        step="any"
                                        disabled={!canEditBudgetSheet}
                                        value={line.bottomRate ?? 0}
                                        onChange={(e) =>
                                          updateBudgetLine(index, {
                                            group: 'CMT / Process',
                                            topQty: line.fixedQty || liveOrderQty,
                                            bottomQty: line.fixedQty || liveOrderQty,
                                            bottomRate: Number(e.target.value),
                                          })
                                        }
                                        className="w-full border border-slate-200 rounded px-1.5 py-0.5 text-right font-mono bg-white disabled:bg-slate-50"
                                      />
                                    </td>
                                    <td className="px-2 py-1 text-right font-mono font-semibold text-[#0F223D] bg-yellow-50/60 whitespace-nowrap">
                                      {formatCurrency(line.fixedBudgetInr, 'INR')}
                                    </td>
                                    {canEditBudgetSheet && (
                                      <td className="px-1 py-1 text-center">
                                        <button
                                          type="button"
                                          onClick={() => removeBudgetLine(index)}
                                          className="text-slate-300 hover:text-rose-600 cursor-pointer"
                                          title="Remove row"
                                        >
                                          <Trash2 className="w-3 h-3" />
                                        </button>
                                      </td>
                                    )}
                                  </tr>
                                ))
                              )}
                            </tbody>
                            <tfoot className="bg-yellow-100/80 border-t border-amber-300 font-bold text-[#0F223D]">
                              <tr>
                                <td colSpan={2} className="px-2 py-1.5 text-[11px]">
                                  TOTAL CMT
                                </td>
                                <td className="px-1.5 py-1.5 text-right font-mono">₹{groupTotals.cmtTopSum}</td>
                                <td className="px-1.5 py-1.5 text-right font-mono">₹{groupTotals.cmtBotSum}</td>
                                <td className="px-2 py-1.5 text-right font-mono whitespace-nowrap">
                                  {formatCurrency(groupTotals.byGroup['CMT / Process'], 'INR')}
                                </td>
                                {canEditBudgetSheet && <td />}
                              </tr>
                            </tfoot>
                          </table>
                        </div>
                      </div>

                      {/* COLUMN 4: PRINT / EMB / OTHER + FIXED BUDGET SUMMARY */}
                      <div className="space-y-4">
                        <div className="border border-slate-300 rounded-lg overflow-hidden bg-white">
                          <div className="bg-sky-900 text-white px-3 py-2 flex flex-wrap items-center justify-between gap-2">
                            <div>
                              <div className="text-xs font-bold tracking-wide uppercase">
                                4. Print, Embroidery, Testing &amp; Other (₹ / pc)
                              </div>
                              <div className="text-[10px] text-sky-200">
                                Print, Emb, FOB, Testing &amp; custom direct costs
                              </div>
                            </div>
                            {canEditBudgetSheet && (
                              <div className="flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => addLineForGroup('Print & Emb')}
                                  className="inline-flex items-center gap-0.5 px-2 py-1 rounded bg-white/15 hover:bg-white/25 text-[10px] font-semibold cursor-pointer"
                                >
                                  <Plus className="w-3 h-3" /> Print/Emb
                                </button>
                                <button
                                  type="button"
                                  onClick={() => addLineForGroup('Other')}
                                  className="inline-flex items-center gap-0.5 px-2 py-1 rounded bg-white/15 hover:bg-white/25 text-[10px] font-semibold cursor-pointer"
                                >
                                  <Plus className="w-3 h-3" /> Other
                                </button>
                              </div>
                            )}
                          </div>

                          <div className="overflow-x-auto">
                            <table className="w-full text-[11px]">
                              <thead className="bg-slate-100 text-slate-600 border-b border-slate-200">
                                <tr>
                                  <th className="px-2 py-1.5 text-left">Item</th>
                                  <th className="px-1.5 py-1.5 text-right w-[60px]">Ref ₹</th>
                                  <th className="px-1.5 py-1.5 text-right w-[68px]">Qty pcs</th>
                                  <th className="px-1.5 py-1.5 text-right w-[74px]">Rate ₹/pc</th>
                                  <th className="px-2 py-1.5 text-right w-[94px]">Fixed ₹</th>
                                  {canEditBudgetSheet && <th className="px-1 w-[26px]" />}
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-100">
                                {columnBuckets.printOther.map(({ line, index }) => (
                                  <tr key={line.key} className="hover:bg-sky-50/40">
                                    <td className="px-1.5 py-1">
                                      <input
                                        disabled={!canEditBudgetSheet}
                                        value={line.label}
                                        onChange={(e) => updateBudgetLine(index, { label: e.target.value })}
                                        placeholder="Item name"
                                        className="w-full border border-transparent hover:border-slate-200 focus:border-teal-400 rounded px-1.5 py-0.5 text-[11px] font-medium text-[#0F223D] bg-transparent focus:bg-white disabled:text-slate-700"
                                      />
                                    </td>
                                    <td className="px-1.5 py-1 text-right font-mono text-slate-400 whitespace-nowrap">
                                      {line.costingRate > 0 ? line.costingRate : '—'}
                                    </td>
                                    <td className="px-1 py-1">
                                      <input
                                        type="number"
                                        min={0}
                                        step="any"
                                        disabled={!canEditBudgetSheet}
                                        value={line.fixedQty}
                                        onChange={(e) => updateBudgetLine(index, { fixedQty: Number(e.target.value) })}
                                        className="w-full border border-slate-200 rounded px-1.5 py-0.5 text-right font-mono bg-white disabled:bg-slate-50"
                                      />
                                    </td>
                                    <td className="px-1 py-1">
                                      <input
                                        type="number"
                                        min={0}
                                        step="any"
                                        disabled={!canEditBudgetSheet}
                                        value={line.fixedRate}
                                        onChange={(e) => updateBudgetLine(index, { fixedRate: Number(e.target.value) })}
                                        className="w-full border border-slate-200 rounded px-1.5 py-0.5 text-right font-mono bg-white disabled:bg-slate-50"
                                      />
                                    </td>
                                    <td className="px-2 py-1 text-right font-mono font-semibold text-[#0F223D] bg-yellow-50/60 whitespace-nowrap">
                                      {formatCurrency(line.fixedBudgetInr, 'INR')}
                                    </td>
                                    {canEditBudgetSheet && (
                                      <td className="px-1 py-1 text-center">
                                        <button
                                          type="button"
                                          onClick={() => removeBudgetLine(index)}
                                          className="text-slate-300 hover:text-rose-600 cursor-pointer"
                                          title="Remove row"
                                        >
                                          <Trash2 className="w-3 h-3" />
                                        </button>
                                      </td>
                                    )}
                                  </tr>
                                ))}
                              </tbody>
                              <tfoot className="bg-yellow-100/80 border-t border-amber-300 font-bold text-[#0F223D]">
                                <tr>
                                  <td colSpan={4} className="px-2 py-1.5 text-[11px]">
                                    TOTAL PRINT / EMB / OTHER
                                  </td>
                                  <td className="px-2 py-1.5 text-right font-mono whitespace-nowrap">
                                    {formatCurrency(groupTotals.printOtherTotal, 'INR')}
                                  </td>
                                  {canEditBudgetSheet && <td />}
                                </tr>
                              </tfoot>
                            </table>
                          </div>
                        </div>

                        {/* Live Summary Card */}
                        <div className="border border-slate-300 rounded-lg overflow-hidden bg-slate-50">
                          <div className="px-3 py-2 bg-slate-200/80 border-b border-slate-300 text-xs font-bold text-[#0F223D]">
                            Fixed Budget Summary — Enforced on Purchase Orders
                          </div>
                          <div className="overflow-x-auto">
                            <table className="w-full text-xs">
                              <thead className="text-[10px] text-slate-500 border-b border-slate-200">
                                <tr>
                                  <th className="px-3 py-1.5 text-left">Cost Section</th>
                                  <th className="px-2 py-1.5 text-right">Costing Ref</th>
                                  <th className="px-3 py-1.5 text-right">Fixed Budget</th>
                                  <th className="px-2 py-1.5 text-right">Diff</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-200/70 bg-white">
                                {[
                                  { label: '1. Yarn & Fabric Process', ref: groupTotals.fabCombinedRef, fix: groupTotals.fabCombined },
                                  { label: '2. Trims, Labels & Packing', ref: groupTotals.refByGroup.Trims, fix: groupTotals.byGroup.Trims },
                                  { label: '3. CMT / Production', ref: groupTotals.refByGroup['CMT / Process'], fix: groupTotals.byGroup['CMT / Process'] },
                                  { label: '4. Print, Emb & Other', ref: groupTotals.printOtherRef, fix: groupTotals.printOtherTotal },
                                ].map((s) => {
                                  const d = Number((s.fix - s.ref).toFixed(2));
                                  return (
                                    <tr key={s.label}>
                                      <td className="px-3 py-1.5 font-medium text-slate-700">{s.label}</td>
                                      <td className="px-2 py-1.5 text-right font-mono text-slate-500">{formatCurrency(s.ref, 'INR')}</td>
                                      <td className="px-3 py-1.5 text-right font-mono font-semibold text-[#0F223D]">{formatCurrency(s.fix, 'INR')}</td>
                                      <td className={`px-2 py-1.5 text-right font-mono text-[11px] font-semibold ${s.ref <= 0 ? 'text-slate-400' : d > 0 ? 'text-rose-700' : 'text-emerald-700'}`}>
                                        {s.ref > 0 ? `${d > 0 ? '+' : ''}${formatCurrency(d, 'INR')}` : '—'}
                                      </td>
                                    </tr>
                                  );
                                })}
                              </tbody>
                              <tfoot className="bg-[#0F223D] text-white font-bold">
                                <tr>
                                  <td className="px-3 py-2">GRAND TOTAL (₹{(groupTotals.grandFixed / liveOrderQty).toFixed(2)} / pc)</td>
                                  <td className="px-2 py-2 text-right font-mono text-slate-300">{formatCurrency(groupTotals.grandCostingRef, 'INR')}</td>
                                  <td className="px-3 py-2 text-right font-mono text-teal-300">{formatCurrency(groupTotals.grandFixed, 'INR')}</td>
                                  <td className={`px-2 py-2 text-right font-mono text-[11px] ${groupTotals.diff > 0 ? 'text-rose-300' : 'text-emerald-300'}`}>
                                    {groupTotals.grandCostingRef > 0 ? `${groupTotals.diff > 0 ? '+' : ''}${formatCurrency(groupTotals.diff, 'INR')}` : '—'}
                                  </td>
                                </tr>
                              </tfoot>
                            </table>
                          </div>
                        </div>
                      </div>
                    </div>
                  ) : (
                    /* VIEW B: DETAILED LINE-BY-LINE AUDIT TABLE */
                    <div className="space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setGroupFilter('ALL')}
                            className={`px-2.5 py-1 rounded text-[11px] font-semibold border cursor-pointer ${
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
                              className={`px-2.5 py-1 rounded text-[11px] font-semibold border cursor-pointer ${
                                groupFilter === g
                                  ? 'bg-[#0F766E] text-white border-[#0F766E]'
                                  : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                              }`}
                            >
                              {g} ({groupCounts[g] ?? 0})
                            </button>
                          ))}
                        </div>
                        {canEditBudgetSheet && (
                          <button
                            type="button"
                            onClick={() => addLineForGroup(groupFilter === 'ALL' ? 'Trims' : groupFilter)}
                            className={`${btnSecondary} !py-1 !px-2.5 !text-xs`}
                          >
                            <Plus className="w-3.5 h-3.5" /> Add Line
                          </button>
                        )}
                      </div>

                      <div className="border border-slate-200 rounded-lg overflow-x-auto">
                        <table className="w-full text-xs">
                          <thead className="bg-slate-50 text-[11px] font-semibold text-slate-600 border-b border-slate-200">
                            <tr>
                              <th className="px-2.5 py-2 text-left min-w-[130px]">Group</th>
                              <th className="px-2.5 py-2 text-left min-w-[180px]">Item / Process Name</th>
                              <th className="px-2 py-2 text-left w-[62px]">Unit</th>
                              <th className="px-2.5 py-2 text-right min-w-[120px]">Costing Ref (₹)</th>
                              <th className="px-2 py-2 text-right w-[86px]">Fixed Qty</th>
                              <th className="px-2 py-2 text-right w-[92px]">Fixed Rate (₹)</th>
                              <th className="px-2 py-2 text-right w-[114px]">Fixed Budget (₹)</th>
                              <th className="px-2.5 py-2 text-right w-[100px]">Diff</th>
                              <th className="px-2.5 py-2 text-left min-w-[140px]">Remarks</th>
                              {canEditBudgetSheet && <th className="px-2 py-2 w-[36px]" />}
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
                                    {hasCostRef ? formatCurrency(line.costingAmountInr, 'INR') : '—'}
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
                                  <td className={`px-2.5 py-1.5 text-right font-mono text-[11px] font-semibold whitespace-nowrap ${!hasCostRef ? 'text-slate-400' : diff > 0.01 ? 'text-rose-700' : 'text-emerald-700'}`}>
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
                    </div>
                  )}

                  {/* Sheet Remarks Bar */}
                  <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 flex flex-wrap items-center justify-between gap-3">
                    <div className="flex-1 min-w-[240px]">
                      <input
                        disabled={!canEditBudgetSheet}
                        className={inputClass}
                        placeholder="Budget fixing notes / supplier rate remarks (optional)..."
                        value={sheetRemarks}
                        onChange={(e) => {
                          setSheetRemarks(e.target.value);
                          setBsDirty(true);
                        }}
                      />
                    </div>
                    <div className="flex items-center gap-2 text-xs text-slate-600">
                      <FileText className="w-3.5 h-3.5 text-[#0F766E]" />
                      <span>Costing Sheet stays separate &amp; untouched. Locking this sheet enforces every line inside Purchase Orders.</span>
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
                  No saved budget lines yet for <strong>{selectedRow.orderNo}</strong>. Open the <strong>Fixed Budget Sheet</strong> tab, enter your rates, and click <strong>Save &amp; Fix Budget</strong>.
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
                    <ClipboardCopy className="w-3.5 h-3.5" /> Copy All Columns to Fixed Budget Sheet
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

import React, { useEffect, useRef, useState } from 'react';
import {
  Plus,
  FileDown,
  CheckCircle2,
  Trash2,
  Upload,
  Loader2,
  FileText,
  AlertTriangle,
  Lock,
  Unlock,
  Paperclip,
  Image as ImageIcon,
  Download,
  RefreshCw,
  X,
  Eye,
  ZoomIn,
  ZoomOut,
  RotateCcw,
  Columns2,
} from 'lucide-react';
import { authFetch } from '../../lib/firebase.ts';
import { formatCurrency, formatNumber, safeJsonParse } from '../../lib/erp-constants.ts';
import { exportCostingSheetPdf } from '../../lib/export-utils.ts';
import {
  btnPrimary,
  btnSecondary,
  btnTeal,
  ConfirmDeleteModal,
  DetailGrid,
  FormField,
  inputClass,
  Modal,
  PageHeader,
  RowActionButtons,
  selectClass,
  StatusText,
} from '../ui/Primitives.tsx';

interface FabricCostItem {
  fabricType: string;
  composition: string;
  gsm: number;
  width: string;
  consumption: number;
  wastagePct: number;
  rate: number;
}

interface QtyRateItem {
  name: string;
  qty: number;
  rate: number;
}

interface StageRateItem {
  stage: string;
  rate: number;
}

interface CostingSheet {
  id: number;
  orderId: number | null;
  styleNumber: string;
  versionNo: number;
  currency: string;
  orderQty: number;
  fabricItemsJson: string;
  trimsItemsJson: string;
  printingItemsJson: string;
  manufacturingItemsJson: string;
  otherCostsJson: string;
  fabricTotal: number;
  trimsTotal: number;
  printingTotal: number;
  manufacturingTotal: number;
  otherTotal: number;
  totalProductionCost: number;
  costPerGarment: number;
  profitMarginPct: number;
  sellingPrice: number;
  fobPrice: number;
  orderTotalValue: number;
  status: string;
  isLocked?: boolean;
  cadImageName?: string;
  cadImageDataUrl?: string;
  techpackName?: string;
  techpackDataUrl?: string;
  approvedBy: string;
  approvedAt: string;
  notes: string;
  budgetUsage?: {
    totalBudgetInr: number;
    committedPoInr: number;
    billedInr: number;
    remainingPoInr: number;
    remainingBillInr: number;
  };
}

interface OrderBudgetDetail {
  hasFixedCost: boolean;
  versionNo: number | null;
  currency: string;
  orderQty: number;
  approvedBy: string;
  approvedAt: string;
  budgets: { fabric: number; trims: number; printing: number; mfg: number; other: number; total: number };
  committedPos: { fabric: number; trims: number; printing: number; mfg: number; other: number; total: number };
  billedFinanceInr: number;
  remainingForPo: { fabric: number; trims: number; printing: number; mfg: number; other: number; total: number };
  remainingTotalBillInr: number;
}

interface ExtractionBanner {
  fileName: string;
  confidenceScore: number;
  warnings: string[];
  matchedOrderLabel?: string;
}

const DEFAULT_FABRICS: FabricCostItem[] = [
  { fabricType: 'Body Fabric', composition: '', gsm: 180, width: '180 cm', consumption: 0, wastagePct: 5, rate: 0 },
  { fabricType: 'Rib Fabric', composition: '', gsm: 220, width: '', consumption: 0, wastagePct: 5, rate: 0 },
  { fabricType: 'Contrast Fabric', composition: '', gsm: 180, width: '', consumption: 0, wastagePct: 5, rate: 0 },
  { fabricType: 'Trim Fabric', composition: '', gsm: 180, width: '', consumption: 0, wastagePct: 5, rate: 0 },
];
const DEFAULT_TRIMS: QtyRateItem[] = [
  { name: 'Main Label', qty: 1, rate: 0 },
  { name: 'Size & Care Label', qty: 1, rate: 0 },
  { name: 'Hangtag / Polybag / Carton', qty: 1, rate: 0 },
];
const DEFAULT_PRINTING: QtyRateItem[] = [
  { name: 'Screen Printing / Embroidery', qty: 1, rate: 0 },
];
const DEFAULT_MFG: StageRateItem[] = [
  { stage: 'Cutting Charges', rate: 0 },
  { stage: 'Sewing Charges', rate: 0 },
  { stage: 'Finishing & Ironing', rate: 0 },
  { stage: 'Packing Charges', rate: 0 },
];
const DEFAULT_OTHER: StageRateItem[] = [
  { stage: 'Testing & Inspection', rate: 0 },
  { stage: 'Transport & Overhead', rate: 0 },
  { stage: 'Commission', rate: 0 },
];

const CURRENCIES = ['INR', 'USD', 'EUR', 'GBP'] as const;

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(new Error('Failed to read selected file.'));
    reader.readAsDataURL(file);
  });
}

function calcFabricLine(f: FabricCostItem): number {
  return Number(f.consumption || 0) * (1 + Number(f.wastagePct || 0) / 100) * Number(f.rate || 0);
}

function isPdfDataUrl(url?: string): boolean {
  return Boolean(url && url.startsWith('data:application/pdf'));
}

function useBlobUrl(dataUrl?: string): string | null {
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!dataUrl || !isPdfDataUrl(dataUrl)) {
      setBlobUrl(null);
      return;
    }
    const commaIdx = dataUrl.indexOf(',');
    if (commaIdx === -1) {
      setBlobUrl(null);
      return;
    }
    try {
      const byteChars = atob(dataUrl.slice(commaIdx + 1));
      const byteNumbers = new Uint8Array(byteChars.length);
      for (let i = 0; i < byteChars.length; i += 1) {
        byteNumbers[i] = byteChars.charCodeAt(i);
      }
      const blob = new Blob([byteNumbers], { type: 'application/pdf' });
      const url = URL.createObjectURL(blob);
      setBlobUrl(url);
      return () => {
        URL.revokeObjectURL(url);
      };
    } catch {
      setBlobUrl(null);
    }
  }, [dataUrl]);
  return blobUrl;
}

interface AttachmentPreviewPayload {
  styleLabel: string;
  initialTab: 'cad' | 'techpack' | 'both';
  cadName?: string;
  cadDataUrl?: string;
  techpackName?: string;
  techpackDataUrl?: string;
}

function FilePreviewPane({
  label,
  fileName,
  dataUrl,
  zoom,
  compactHeight,
}: {
  label: string;
  fileName: string;
  dataUrl: string;
  zoom: number;
  compactHeight?: boolean;
}) {
  const isPdf = isPdfDataUrl(dataUrl);
  const blobUrl = useBlobUrl(dataUrl);
  const heightClass = compactHeight ? 'h-[66vh]' : 'h-[72vh]';

  if (isPdf) {
    return (
      <div className={`w-full ${heightClass} rounded-lg border border-slate-200 bg-slate-100 overflow-hidden flex flex-col`}>
        <div className="px-3 py-1.5 bg-white border-b border-slate-200 flex items-center justify-between gap-2 text-xs">
          <span className="font-semibold text-[#0F223D] truncate flex items-center gap-1.5">
            <FileText className="w-3.5 h-3.5 text-[#0F766E] shrink-0" />
            {label} — <span className="font-mono font-normal text-slate-600 truncate">{fileName}</span>
          </span>
          <a
            href={dataUrl}
            download={fileName}
            className="text-[#0F766E] hover:underline flex items-center gap-1 shrink-0 font-medium"
          >
            <Download className="w-3 h-3" /> Download
          </a>
        </div>
        {blobUrl ? (
          <iframe
            src={blobUrl}
            title={`${label} PDF Preview`}
            className="w-full flex-1 bg-white"
          />
        ) : (
          <div className="flex-1 flex flex-col items-center justify-center gap-2 text-slate-500 text-xs p-6 text-center">
            <FileText className="w-8 h-8 text-slate-300" />
            <p>Preparing PDF preview… if it does not display, use Download above.</p>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className={`w-full ${heightClass} rounded-lg border border-slate-200 bg-slate-100 overflow-hidden flex flex-col`}>
      <div className="px-3 py-1.5 bg-white border-b border-slate-200 flex items-center justify-between gap-2 text-xs">
        <span className="font-semibold text-[#0F223D] truncate flex items-center gap-1.5">
          <ImageIcon className="w-3.5 h-3.5 text-[#0F766E] shrink-0" />
          {label} — <span className="font-mono font-normal text-slate-600 truncate">{fileName}</span>
        </span>
        <a
          href={dataUrl}
          download={fileName}
          className="text-[#0F766E] hover:underline flex items-center gap-1 shrink-0 font-medium"
        >
          <Download className="w-3 h-3" /> Download
        </a>
      </div>
      <div className="flex-1 overflow-auto flex items-center justify-center p-4 bg-slate-50">
        <img
          src={dataUrl}
          alt={label}
          style={{ transform: `scale(${zoom / 100})`, transformOrigin: 'center center' }}
          className="max-w-full max-h-full object-contain transition-transform duration-150 bg-white rounded shadow-sm"
        />
      </div>
    </div>
  );
}

export function CostingView({
  canCreate,
  canEdit,
  canApprove,
  canDelete,
  isAdmin = false,
}: {
  canCreate: boolean;
  canEdit: boolean;
  canApprove: boolean;
  canDelete: boolean;
  isAdmin?: boolean;
}) {
  const [sheets, setSheets] = useState<CostingSheet[]>([]);
  const [orders, setOrders] = useState<Array<{ id: number; orderNo: string; styleNumber: string; orderQty: number; currency?: string; fabricComposition?: string; gsm?: number; colour?: string }>>([]);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [viewingSheet, setViewingSheet] = useState<CostingSheet | null>(null);
  const [viewBudget, setViewBudget] = useState<OrderBudgetDetail | null>(null);
  const [previewPayload, setPreviewPayload] = useState<AttachmentPreviewPayload | null>(null);
  const [previewTab, setPreviewTab] = useState<'cad' | 'techpack' | 'both'>('cad');
  const [previewZoom, setPreviewZoom] = useState(100);
  const [deleteTarget, setDeleteTarget] = useState<CostingSheet | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [fetchingOrder, setFetchingOrder] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [extractionBanner, setExtractionBanner] = useState<ExtractionBanner | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const cadInputRef = useRef<HTMLInputElement | null>(null);
  const techpackInputRef = useRef<HTMLInputElement | null>(null);

  const [styleNumber, setStyleNumber] = useState('');
  const [orderId, setOrderId] = useState('');
  const [orderQty, setOrderQty] = useState(1000);
  const [marginPct, setMarginPct] = useState(18);
  const [fobOverride, setFobOverride] = useState('');
  const [currency, setCurrency] = useState('INR');
  const [notes, setNotes] = useState('');

  // CAD Image & Techpack Attachments
  const [cadImageName, setCadImageName] = useState('');
  const [cadImageDataUrl, setCadImageDataUrl] = useState('');
  const [techpackName, setTechpackName] = useState('');
  const [techpackDataUrl, setTechpackDataUrl] = useState('');

  const [fabricRows, setFabricRows] = useState<FabricCostItem[]>(DEFAULT_FABRICS.map((x) => ({ ...x })));
  const [trimsRows, setTrimsRows] = useState<QtyRateItem[]>(DEFAULT_TRIMS.map((x) => ({ ...x })));
  const [printingRows, setPrintingRows] = useState<QtyRateItem[]>(DEFAULT_PRINTING.map((x) => ({ ...x })));
  const [mfgRows, setMfgRows] = useState<StageRateItem[]>(DEFAULT_MFG.map((x) => ({ ...x })));
  const [otherRows, setOtherRows] = useState<StageRateItem[]>(DEFAULT_OTHER.map((x) => ({ ...x })));

  async function load() {
    const [cRes, oRes] = await Promise.all([authFetch('/api/costing'), authFetch('/api/orders')]);
    if (cRes.ok) setSheets(await cRes.json());
    if (oRes.ok) setOrders(await oRes.json());
  }

  useEffect(() => {
    void load();
  }, []);

  function openAttachmentPreview(payload: AttachmentPreviewPayload) {
    const hasCad = Boolean(payload.cadDataUrl);
    const hasTech = Boolean(payload.techpackDataUrl);
    if (!hasCad && !hasTech) return;
    const resolvedTab: 'cad' | 'techpack' | 'both' =
      payload.initialTab === 'both' && hasCad && hasTech
        ? 'both'
        : payload.initialTab === 'techpack' && hasTech
          ? 'techpack'
          : hasCad
            ? 'cad'
            : 'techpack';
    setPreviewTab(resolvedTab);
    setPreviewZoom(100);
    setPreviewPayload(payload);
  }

  const fabricTotal = fabricRows.reduce((s, r) => s + calcFabricLine(r), 0);
  const trimsTotal = trimsRows.reduce((s, r) => s + Number(r.qty || 1) * Number(r.rate || 0), 0);
  const printingTotal = printingRows.reduce((s, r) => s + Number(r.qty || 1) * Number(r.rate || 0), 0);
  const mfgTotal = mfgRows.reduce((s, r) => s + Number(r.rate || 0), 0);
  const otherTotal = otherRows.reduce((s, r) => s + Number(r.rate || 0), 0);
  const totalProd = fabricTotal + trimsTotal + printingTotal + mfgTotal + otherTotal;
  const sellingPrice = totalProd * (1 + Number(marginPct || 0) / 100);
  const effectiveFob = Number(fobOverride) > 0 ? Number(fobOverride) : sellingPrice;
  const totalOrderValue = sellingPrice * Number(orderQty || 0);

  function getOrderLabel(id: number | null) {
    if (!id) return 'Standalone style';
    const found = orders.find((o) => o.id === id);
    return found ? `${found.orderNo} · ${found.styleNumber}` : `Order #${id}`;
  }

  useEffect(() => {
    if (!viewingSheet?.orderId) {
      setViewBudget(null);
      return;
    }
    let active = true;
    authFetch(`/api/costing/order-budget/${viewingSheet.orderId}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => {
        if (active && json) setViewBudget(json);
      })
      .catch(() => {
        if (active) setViewBudget(null);
      });
    return () => {
      active = false;
    };
  }, [viewingSheet]);

  async function autoFetchFromOrder(selectedOrderId: string) {
    if (!selectedOrderId) return;
    setFetchingOrder(true);
    setError('');
    try {
      const res = await authFetch(`/api/costing/order-budget/${selectedOrderId}`);
      if (!res.ok) return;
      const json = await res.json();
      const ord = json.order;
      if (ord) {
        setStyleNumber(ord.styleNumber || '');
        setOrderQty(Number(ord.orderQty || 1000));
        if (ord.currency && (CURRENCIES as readonly string[]).includes(ord.currency)) {
          setCurrency(ord.currency);
        }
        // Populate Body / Rib / Contrast / Trim Fabric while preserving any existing user rates
        setFabricRows((prev) => {
          const hasRates = prev.some((r) => r.rate > 0 || r.consumption > 0);
          if (hasRates) {
            return prev.map((r) =>
              r.fabricType.toLowerCase().includes('body') && !r.composition
                ? { ...r, composition: ord.fabricComposition || '', gsm: Number(ord.gsm || r.gsm || 180) }
                : r,
            );
          }
          return [
            {
              fabricType: `Body Fabric${ord.colour ? ` (${ord.colour})` : ''}`,
              composition: ord.fabricComposition || '',
              gsm: Number(ord.gsm || 180),
              width: '180 cm',
              consumption: 0,
              wastagePct: 5,
              rate: 0,
            },
            { fabricType: 'Rib Fabric', composition: '', gsm: 220, width: '', consumption: 0, wastagePct: 5, rate: 0 },
            { fabricType: 'Contrast Fabric', composition: '', gsm: Number(ord.gsm || 180), width: '', consumption: 0, wastagePct: 5, rate: 0 },
            { fabricType: 'Trim Fabric', composition: '', gsm: Number(ord.gsm || 180), width: '', consumption: 0, wastagePct: 5, rate: 0 },
          ];
        });
      }
      if (Array.isArray(json.trimsApprovals) && json.trimsApprovals.length > 0) {
        setTrimsRows(
          json.trimsApprovals.map((t: { itemName?: string; trimType?: string; qtyPerGarment?: number }) => ({
            name: t.itemName || t.trimType || 'Trim',
            qty: Number(t.qtyPerGarment || 1),
            rate: 0,
          })),
        );
      }
      setNotice('Auto-fetched Style, Order Qty, Fabric (Body/Rib/Contrast/Trim), and Trims from the linked order.');
    } finally {
      setFetchingOrder(false);
    }
  }

  async function handleCadFile(file: File) {
    setError('');
    const mime = file.type.toLowerCase();
    const isPdf = mime === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
    const isImage = ['image/png', 'image/jpeg', 'image/jpg', 'image/webp'].includes(mime);
    if (!isPdf && !isImage) {
      setError('CAD file must be PDF, PNG, JPG, or WEBP.');
      return;
    }
    if (file.size > 8 * 1024 * 1024) {
      setError('CAD file must be under 8 MB.');
      return;
    }
    const dataUrl = await fileToBase64(file);
    setCadImageName(file.name);
    setCadImageDataUrl(dataUrl);
  }

  async function handleTechpackFile(file: File) {
    setError('');
    if (!['application/pdf', 'image/png', 'image/jpeg', 'image/webp'].includes(file.type.toLowerCase())) {
      setError('Techpack must be a PDF, PNG, JPG, or WEBP file.');
      return;
    }
    if (file.size > 8 * 1024 * 1024) {
      setError('Techpack file must be under 8 MB.');
      return;
    }
    const dataUrl = await fileToBase64(file);
    setTechpackName(file.name);
    setTechpackDataUrl(dataUrl);
  }

  function resetFormToDefaults() {
    setStyleNumber('');
    setOrderId('');
    setOrderQty(1000);
    setMarginPct(18);
    setFobOverride('');
    setCurrency('INR');
    setNotes('');
    setCadImageName('');
    setCadImageDataUrl('');
    setTechpackName('');
    setTechpackDataUrl('');
    setFabricRows(DEFAULT_FABRICS.map((x) => ({ ...x })));
    setTrimsRows(DEFAULT_TRIMS.map((x) => ({ ...x })));
    setPrintingRows(DEFAULT_PRINTING.map((x) => ({ ...x })));
    setMfgRows(DEFAULT_MFG.map((x) => ({ ...x })));
    setOtherRows(DEFAULT_OTHER.map((x) => ({ ...x })));
  }

  function openNew() {
    setEditingId(null);
    setExtractionBanner(null);
    setError('');
    setNotice('');
    resetFormToDefaults();
    setModalOpen(true);
  }

  function openEdit(s: CostingSheet) {
    setEditingId(s.id);
    setExtractionBanner(null);
    setError('');
    setNotice('');
    setStyleNumber(s.styleNumber);
    setOrderId(s.orderId ? String(s.orderId) : '');
    setOrderQty(s.orderQty);
    setMarginPct(s.profitMarginPct);
    setFobOverride(s.fobPrice && s.fobPrice !== s.sellingPrice ? String(s.fobPrice) : '');
    setCurrency(s.currency || 'INR');
    setNotes(s.notes || '');
    setCadImageName(s.cadImageName || '');
    setCadImageDataUrl(s.cadImageDataUrl || '');
    setTechpackName(s.techpackName || '');
    setTechpackDataUrl(s.techpackDataUrl || '');
    const fab = safeJsonParse<FabricCostItem[]>(s.fabricItemsJson, []);
    const trims = safeJsonParse<QtyRateItem[]>(s.trimsItemsJson, []);
    const print = safeJsonParse<QtyRateItem[]>(s.printingItemsJson, []);
    const mfg = safeJsonParse<StageRateItem[]>(s.manufacturingItemsJson, []);
    const other = safeJsonParse<StageRateItem[]>(s.otherCostsJson, []);
    setFabricRows(
      fab.length
        ? fab.map((f) => ({
            fabricType: f.fabricType || '',
            composition: f.composition || '',
            gsm: Number(f.gsm || 0),
            width: f.width || '',
            consumption: Number(f.consumption || 0),
            wastagePct: Number(f.wastagePct || 0),
            rate: Number(f.rate || 0),
          }))
        : DEFAULT_FABRICS.map((x) => ({ ...x })),
    );
    setTrimsRows(
      trims.length
        ? trims.map((t) => ({ name: t.name || '', qty: Number(t.qty || 0), rate: Number(t.rate || 0) }))
        : [{ name: 'Main Label', qty: 1, rate: 0 }],
    );
    setPrintingRows(
      print.length
        ? print.map((p) => ({ name: p.name || '', qty: Number(p.qty || 0), rate: Number(p.rate || 0) }))
        : [{ name: 'Screen Printing / Embroidery', qty: 1, rate: 0 }],
    );
    setMfgRows(
      mfg.length
        ? mfg.map((m) => ({ stage: m.stage || '', rate: Number(m.rate || 0) }))
        : DEFAULT_MFG.map((x) => ({ ...x })),
    );
    setOtherRows(
      other.length
        ? other.map((o) => ({ stage: o.stage || '', rate: Number(o.rate || 0) }))
        : DEFAULT_OTHER.map((x) => ({ ...x })),
    );
    setModalOpen(true);
  }

  async function handlePdfUpload(file: File) {
    setError('');
    setNotice('');
    const allowed = ['application/pdf', 'image/png', 'image/jpeg', 'image/webp'];
    if (!allowed.includes(file.type.toLowerCase())) {
      setError('Please select a PDF, PNG, JPG, or WEBP costing sheet.');
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setError('File is too large. Please upload a costing sheet under 10 MB.');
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
        setError(json.error || 'Could not extract details from this costing sheet.');
        return;
      }

      const ext = json.extracted ?? {};
      const matchedId: number | null = json.matchedOrderId ?? null;
      const matchedOrder = matchedId ? orders.find((o) => o.id === matchedId) : undefined;

      // Keep editingId if user uploaded from inside an existing edit modal; otherwise open as new
      if (!modalOpen) {
        setEditingId(null);
      }

      setStyleNumber(ext.styleNumber || matchedOrder?.styleNumber || '');
      setOrderId(matchedId ? String(matchedId) : '');
      setOrderQty(Number(ext.orderQty || matchedOrder?.orderQty || 1000));
      const extCur = String(ext.currency || '').toUpperCase();
      setCurrency((CURRENCIES as readonly string[]).includes(extCur) ? extCur : 'INR');
      if (Number(ext.profitMarginPct) > 0) {
        setMarginPct(Number(ext.profitMarginPct));
      } else {
        setMarginPct(18);
      }
      setFobOverride(Number(ext.fobPrice) > 0 ? String(Number(ext.fobPrice)) : '');

      const noteParts = [
        ext.description ? `Style: ${ext.description}` : '',
        ext.buyerName ? `Buyer: ${ext.buyerName}` : '',
        ext.notes || '',
        `Source PDF: ${file.name}`,
      ].filter(Boolean);
      setNotes(noteParts.join(' | '));

      const extFab: FabricCostItem[] = Array.isArray(ext.fabricItems)
        ? ext.fabricItems.map((f: Partial<FabricCostItem>) => ({
            fabricType: f.fabricType || '',
            composition: f.composition || '',
            gsm: Number(f.gsm || 0),
            width: f.width || '',
            consumption: Number(f.consumption || 0),
            wastagePct: Number(f.wastagePct || 0),
            rate: Number(f.rate || 0),
          }))
        : [];
      setFabricRows(extFab.length ? extFab : DEFAULT_FABRICS.map((x) => ({ ...x })));

      const extTrims: QtyRateItem[] = Array.isArray(ext.trimsItems)
        ? ext.trimsItems.map((t: Partial<QtyRateItem>) => ({
            name: t.name || '',
            qty: Number(t.qty || 1),
            rate: Number(t.rate || 0),
          }))
        : [];
      setTrimsRows(extTrims.length ? extTrims : [{ name: 'Main Label', qty: 1, rate: 0 }]);

      const extPrint: QtyRateItem[] = Array.isArray(ext.printingItems)
        ? ext.printingItems.map((p: Partial<QtyRateItem>) => ({
            name: p.name || '',
            qty: Number(p.qty || 1),
            rate: Number(p.rate || 0),
          }))
        : [];
      setPrintingRows(extPrint.length ? extPrint : [{ name: 'Screen Printing / Embroidery', qty: 1, rate: 0 }]);

      const extMfg: StageRateItem[] = Array.isArray(ext.manufacturingItems)
        ? ext.manufacturingItems.map((m: Partial<StageRateItem>) => ({
            stage: m.stage || '',
            rate: Number(m.rate || 0),
          }))
        : [];
      setMfgRows(extMfg.length ? extMfg : DEFAULT_MFG.map((x) => ({ ...x })));

      const extOther: StageRateItem[] = Array.isArray(ext.otherCosts)
        ? ext.otherCosts.map((o: Partial<StageRateItem>) => ({
            stage: o.stage || '',
            rate: Number(o.rate || 0),
          }))
        : [];
      setOtherRows(extOther.length ? extOther : DEFAULT_OTHER.map((x) => ({ ...x })));

      setExtractionBanner({
        fileName: file.name,
        confidenceScore: Number(ext.confidenceScore || 0),
        warnings: Array.isArray(ext.warnings) ? ext.warnings : [],
        matchedOrderLabel: matchedOrder ? `${matchedOrder.orderNo} · ${matchedOrder.styleNumber}` : undefined,
      });
      setModalOpen(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to process costing sheet PDF.');
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setSaving(true);
    try {
      const url = editingId ? `/api/costing/${editingId}` : '/api/costing';
      const res = await authFetch(url, {
        method: editingId ? 'PUT' : 'POST',
        body: JSON.stringify({
          orderId: orderId ? Number(orderId) : null,
          styleNumber,
          currency,
          orderQty,
          profitMarginPct: marginPct,
          fobPrice: Number(fobOverride) > 0 ? Number(fobOverride) : undefined,
          fabricItems: fabricRows.filter((r) => r.fabricType.trim() !== '' || r.rate > 0),
          trimsItems: trimsRows.filter((r) => r.name.trim() !== '' || r.rate > 0),
          printingItems: printingRows.filter((r) => r.name.trim() !== '' || r.rate > 0),
          manufacturingItems: mfgRows.filter((r) => r.stage.trim() !== '' || r.rate > 0),
          otherCosts: otherRows.filter((r) => r.stage.trim() !== '' || r.rate > 0),
          cadImageName,
          cadImageDataUrl,
          techpackName,
          techpackDataUrl,
          notes,
        }),
      });
      if (!res.ok) {
        const json = await res.json().catch(() => ({}));
        setError(json.error || 'Failed to save costing sheet.');
        return;
      }
      setNotice(editingId ? `Updated costing sheet ${styleNumber}.` : `Saved costing sheet ${styleNumber}.`);
      setModalOpen(false);
      setEditingId(null);
      setExtractionBanner(null);
      await load();
    } finally {
      setSaving(false);
    }
  }

  async function approveSheet(id: number) {
    setError('');
    const res = await authFetch(`/api/costing/${id}/approve`, { method: 'POST' });
    if (!res.ok) {
      const json = await res.json().catch(() => ({}));
      setError(json.error || 'Failed to approve & lock costing sheet.');
      return;
    }
    const updated = await res.json().catch(() => null);
    setNotice('Costing sheet FIXED & LOCKED. Supplier POs and bills are now capped to this budget.');
    await load();
    if (viewingSheet && viewingSheet.id === id && updated) {
      setViewingSheet({ ...viewingSheet, ...updated });
    }
  }

  async function unlockSheet(id: number) {
    setError('');
    const res = await authFetch(`/api/costing/${id}/unlock`, { method: 'POST' });
    if (!res.ok) {
      const json = await res.json().catch(() => ({}));
      setError(json.error || 'Failed to unlock costing sheet.');
      return;
    }
    const updated = await res.json().catch(() => null);
    setNotice('Costing sheet unlocked for Admin revision.');
    await load();
    if (viewingSheet && viewingSheet.id === id && updated) {
      setViewingSheet({ ...viewingSheet, ...updated });
    }
  }

  async function confirmDelete() {
    if (!deleteTarget) return;
    setDeleting(true);
    setError('');
    try {
      const res = await authFetch(`/api/costing/${deleteTarget.id}`, { method: 'DELETE' });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(json.error || 'Failed to delete costing sheet.');
        setDeleteTarget(null);
        return;
      }
      setNotice(`Deleted costing sheet ${deleteTarget.styleNumber} Rev ${deleteTarget.versionNo}.`);
      setDeleteTarget(null);
      await load();
    } finally {
      setDeleting(false);
    }
  }

  function downloadCostingPdf(sheet: CostingSheet) {
    void exportCostingSheetPdf({
      styleNumber: sheet.styleNumber,
      versionNo: sheet.versionNo,
      orderNo: sheet.orderId ? getOrderLabel(sheet.orderId) : undefined,
      currency: sheet.currency,
      orderQty: sheet.orderQty,
      status: sheet.status,
      fabricItems: safeJsonParse<FabricCostItem[]>(sheet.fabricItemsJson, []),
      trimsItems: safeJsonParse<QtyRateItem[]>(sheet.trimsItemsJson, []),
      printingItems: safeJsonParse<QtyRateItem[]>(sheet.printingItemsJson, []),
      manufacturingItems: safeJsonParse<StageRateItem[]>(sheet.manufacturingItemsJson, []),
      otherCosts: safeJsonParse<StageRateItem[]>(sheet.otherCostsJson, []),
      fabricTotal: sheet.fabricTotal,
      trimsTotal: sheet.trimsTotal,
      printingTotal: sheet.printingTotal,
      manufacturingTotal: sheet.manufacturingTotal,
      otherTotal: sheet.otherTotal,
      costPerGarment: sheet.costPerGarment,
      profitMarginPct: sheet.profitMarginPct,
      sellingPrice: sheet.sellingPrice,
      fobPrice: sheet.fobPrice,
      orderTotalValue: sheet.orderTotalValue,
      approvedBy: sheet.approvedBy,
      approvedAt: sheet.approvedAt,
      notes: sheet.notes,
      cadImageDataUrl: sheet.cadImageDataUrl,
      cadImageName: sheet.cadImageName,
      techpackName: sheet.techpackName,
    });
  }

  return (
    <div className="space-y-5">
      <input
        ref={fileInputRef}
        type="file"
        accept="application/pdf,image/png,image/jpeg,image/webp"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void handlePdfUpload(f);
        }}
      />

      <PageHeader
        title="Garment Costing Sheets"
        subtitle="Upload a costing sheet PDF to auto-fetch all details, or build configurable style costing covering fabric, trims, printing, manufacturing, overheads, and approvals."
        actions={
          canCreate ? (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={uploading}
                onClick={() => fileInputRef.current?.click()}
                className={`${btnTeal} whitespace-nowrap shrink-0`}
              >
                {uploading ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" /> Reading PDF…
                  </>
                ) : (
                  <>
                    <Upload className="w-3.5 h-3.5" /> Upload Costing PDF
                  </>
                )}
              </button>
              <button type="button" onClick={openNew} className={`${btnPrimary} whitespace-nowrap shrink-0`}>
                <Plus className="w-3.5 h-3.5" /> New costing sheet
              </button>
            </div>
          ) : undefined
        }
      />

      {error && !modalOpen && (
        <div className="p-3 rounded-md bg-rose-50 border border-rose-200 text-xs text-rose-800 flex items-center justify-between gap-3">
          <span>{error}</span>
          <button type="button" onClick={() => setError('')} className="font-semibold underline cursor-pointer shrink-0">
            Dismiss
          </button>
        </div>
      )}

      {notice && (
        <div className="p-3 rounded-md bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 flex items-center justify-between gap-3">
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice('')} className="font-semibold underline cursor-pointer shrink-0">
            Dismiss
          </button>
        </div>
      )}

      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-xs font-medium text-slate-500 border-b border-slate-200">
              <tr>
                <th className="px-4 py-2.5 text-left">Style / Rev</th>
                <th className="px-4 py-2.5 text-right">Fabric</th>
                <th className="px-4 py-2.5 text-right">Trims</th>
                <th className="px-4 py-2.5 text-right">Print/Emb</th>
                <th className="px-4 py-2.5 text-right">Mfg + Other</th>
                <th className="px-4 py-2.5 text-right">Cost / pc</th>
                <th className="px-4 py-2.5 text-right">Selling / FOB</th>
                <th className="px-4 py-2.5 text-right">Order Total</th>
                <th className="px-4 py-2.5 text-left">Status</th>
                <th className="px-4 py-2.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {sheets.length === 0 && (
                <tr>
                  <td colSpan={10} className="px-6 py-12 text-center">
                    <div className="max-w-md mx-auto space-y-3">
                      <FileText className="w-8 h-8 text-slate-300 mx-auto" />
                      <div className="text-sm font-semibold text-[#0F223D]">No costing sheets yet</div>
                      <p className="text-xs text-slate-500">
                        Upload a costing sheet PDF or image to extract fabric, trims, printing, CM, and overhead rates automatically, or create one manually.
                      </p>
                      {canCreate && (
                        <div className="flex items-center justify-center gap-2 pt-1">
                          <button
                            type="button"
                            disabled={uploading}
                            onClick={() => fileInputRef.current?.click()}
                            className={btnTeal}
                          >
                            {uploading ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Upload className="w-3.5 h-3.5" />
                            )}
                            Upload Costing PDF
                          </button>
                          <button type="button" onClick={openNew} className={btnSecondary}>
                            <Plus className="w-3.5 h-3.5" /> Create manually
                          </button>
                        </div>
                      )}
                    </div>
                  </td>
                </tr>
              )}
              {sheets.map((s) => {
                const locked = Boolean(s.isLocked || s.status === 'Approved');
                const usedPct =
                  s.budgetUsage && s.budgetUsage.totalBudgetInr > 0
                    ? Math.min(100, Math.round((s.budgetUsage.committedPoInr / s.budgetUsage.totalBudgetInr) * 100))
                    : 0;
                return (
                <tr key={s.id} className="hover:bg-slate-50/70">
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-2.5">
                      {s.cadImageDataUrl ? (
                        <button
                          type="button"
                          onClick={() =>
                            openAttachmentPreview({
                              styleLabel: `${s.styleNumber} · Rev ${s.versionNo}`,
                              initialTab: 'cad',
                              cadName: s.cadImageName,
                              cadDataUrl: s.cadImageDataUrl,
                              techpackName: s.techpackName,
                              techpackDataUrl: s.techpackDataUrl,
                            })
                          }
                          title={`Click to view CAD${s.cadImageName ? `: ${s.cadImageName}` : ''}`}
                          className="shrink-0 rounded focus:outline-none focus:ring-2 focus:ring-[#0F766E] cursor-pointer hover:opacity-85 transition-opacity"
                        >
                          {isPdfDataUrl(s.cadImageDataUrl) ? (
                            <div className="w-9 h-9 rounded border border-slate-200 bg-[#0F223D] text-white flex flex-col items-center justify-center">
                              <FileText className="w-3.5 h-3.5" />
                              <span className="text-[7px] font-bold leading-none mt-0.5">PDF</span>
                            </div>
                          ) : (
                            <img
                              src={s.cadImageDataUrl}
                              alt={`CAD ${s.styleNumber}`}
                              className="w-9 h-9 rounded border border-slate-200 object-cover bg-white"
                            />
                          )}
                        </button>
                      ) : (
                        <div className="w-9 h-9 rounded border border-dashed border-slate-200 flex items-center justify-center text-slate-300 shrink-0">
                          <ImageIcon className="w-4 h-4" />
                        </div>
                      )}
                      <div>
                        <div className="font-mono text-xs font-semibold text-[#0F223D] flex items-center gap-1.5">
                          {s.styleNumber} · Rev {s.versionNo}
                          {s.techpackDataUrl && (
                            <button
                              type="button"
                              onClick={() =>
                                openAttachmentPreview({
                                  styleLabel: `${s.styleNumber} · Rev ${s.versionNo}`,
                                  initialTab: 'techpack',
                                  cadName: s.cadImageName,
                                  cadDataUrl: s.cadImageDataUrl,
                                  techpackName: s.techpackName,
                                  techpackDataUrl: s.techpackDataUrl,
                                })
                              }
                              title={`Click to view Techpack${s.techpackName ? `: ${s.techpackName}` : ''}`}
                              className="text-[#0F766E] hover:text-[#0d5f59] cursor-pointer"
                            >
                              <Paperclip className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-500">{formatNumber(s.orderQty)} pcs</div>
                      </div>
                    </div>
                  </td>
                  <td className="px-4 py-3 text-right font-mono text-xs tabular-nums">{formatCurrency(s.fabricTotal, s.currency)}</td>
                  <td className="px-4 py-3 text-right font-mono text-xs tabular-nums">{formatCurrency(s.trimsTotal, s.currency)}</td>
                  <td className="px-4 py-3 text-right font-mono text-xs tabular-nums">{formatCurrency(s.printingTotal, s.currency)}</td>
                  <td className="px-4 py-3 text-right font-mono text-xs tabular-nums">{formatCurrency(s.manufacturingTotal + s.otherTotal, s.currency)}</td>
                  <td className="px-4 py-3 text-right font-mono text-xs font-semibold tabular-nums">{formatCurrency(s.costPerGarment, s.currency)}</td>
                  <td className="px-4 py-3 text-right font-mono text-xs font-semibold text-[#0F766E] tabular-nums">
                    {formatCurrency(s.sellingPrice, s.currency)}
                    <div className="text-[11px] font-normal text-slate-500">
                      {s.profitMarginPct}% · FOB {formatCurrency(s.fobPrice || s.sellingPrice, s.currency)}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-right font-mono text-xs tabular-nums">
                    <div>{formatCurrency(s.orderTotalValue, s.currency)}</div>
                    {locked && s.budgetUsage && (
                      <div className="text-[10px] text-slate-500 mt-0.5">
                        PO Used: {usedPct}%
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-1">
                      {locked && <Lock className="w-3 h-3 text-[#0F766E] shrink-0" />}
                      <StatusText status={locked ? 'Approved' : s.status} />
                    </div>
                  </td>
                  <td className="px-4 py-3 text-right whitespace-nowrap">
                    <RowActionButtons
                      label={`costing ${s.styleNumber} Rev ${s.versionNo}`}
                      onView={() => setViewingSheet(s)}
                      onEdit={canEdit && (!locked || isAdmin) ? () => openEdit(s) : undefined}
                      onDelete={canDelete && (!locked || isAdmin) ? () => setDeleteTarget(s) : undefined}
                      extra={
                        <>
                          {canApprove && !locked && (
                            <button
                              type="button"
                              onClick={() => void approveSheet(s.id)}
                              title="Approve & Fix Cost (Lock supplier PO cap)"
                              aria-label={`Approve and lock ${s.styleNumber}`}
                              className="p-1.5 rounded-md border border-slate-200 text-emerald-700 hover:bg-emerald-50 hover:border-emerald-300 transition-colors cursor-pointer"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                          {isAdmin && locked && (
                            <button
                              type="button"
                              onClick={() => void unlockSheet(s.id)}
                              title="Unlock fixed costing (Admin only)"
                              aria-label={`Unlock ${s.styleNumber}`}
                              className="p-1.5 rounded-md border border-slate-200 text-amber-700 hover:bg-amber-50 hover:border-amber-300 transition-colors cursor-pointer"
                            >
                              <Unlock className="w-3.5 h-3.5" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => downloadCostingPdf(s)}
                            title="Download Costing PDF"
                            aria-label={`Download PDF for ${s.styleNumber}`}
                            className="p-1.5 rounded-md border border-slate-200 text-slate-600 hover:bg-slate-100 hover:border-slate-300 transition-colors cursor-pointer"
                          >
                            <FileDown className="w-3.5 h-3.5" />
                          </button>
                        </>
                      }
                    />
                  </td>
                </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Create / Edit / PDF Review Modal */}
      <Modal
        open={modalOpen}
        title={
          editingId
            ? `Edit Costing Sheet — ${styleNumber}`
            : extractionBanner
              ? 'Review Extracted Costing Sheet'
              : 'New Editable Costing Sheet'
        }
        onClose={() => {
          setModalOpen(false);
          setEditingId(null);
          setExtractionBanner(null);
        }}
        maxWidth="max-w-5xl"
      >
        <form onSubmit={handleSave} className="space-y-5">
          {error && (
            <div className="p-3 rounded-md bg-rose-50 border border-rose-200 text-xs text-rose-800">{error}</div>
          )}

          {/* Quick PDF Upload Bar inside modal */}
          {canCreate && (
            <div className="flex flex-wrap items-center justify-between gap-3 p-3 rounded-lg bg-slate-50 border border-slate-200">
              <div className="flex items-center gap-2.5 text-xs text-slate-700 min-w-0">
                <FileText className="w-4 h-4 text-[#0F766E] shrink-0" />
                <span className="truncate">
                  {extractionBanner
                    ? `Fetched from ${extractionBanner.fileName} (${Math.round(extractionBanner.confidenceScore)}% confidence)${
                        extractionBanner.matchedOrderLabel ? ` · Matched ${extractionBanner.matchedOrderLabel}` : ''
                      }`
                    : 'Have a costing sheet PDF or photo? Upload it to auto-fill every section below.'}
                </span>
              </div>
              <button
                type="button"
                disabled={uploading}
                onClick={() => fileInputRef.current?.click()}
                className={`${btnSecondary} py-1.5 text-xs whitespace-nowrap shrink-0`}
              >
                {uploading ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" /> Extracting…
                  </>
                ) : (
                  <>
                    <Upload className="w-3.5 h-3.5" /> {extractionBanner ? 'Upload another PDF' : 'Auto-fill from PDF'}
                  </>
                )}
              </button>
            </div>
          )}

          {extractionBanner && extractionBanner.warnings.length > 0 && (
            <div className="p-3 rounded-md bg-amber-50 border border-amber-200 text-xs text-amber-900 space-y-1">
              <div className="font-semibold flex items-center gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5" /> Please review these extracted items before saving
              </div>
              <ul className="list-disc pl-5 space-y-0.5">
                {extractionBanner.warnings.map((w, i) => (
                  <li key={i}>{w}</li>
                ))}
              </ul>
            </div>
          )}

          <div className="grid sm:grid-cols-5 gap-3">
            <FormField label="Linked Order (Auto-Fetch)">
              <div className="flex gap-1.5">
                <select
                  className={selectClass}
                  value={orderId}
                  onChange={(e) => {
                    const id = e.target.value;
                    setOrderId(id);
                    if (id) void autoFetchFromOrder(id);
                  }}
                >
                  <option value="">Standalone style</option>
                  {orders.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.orderNo} · {o.styleNumber}
                    </option>
                  ))}
                </select>
                {orderId && (
                  <button
                    type="button"
                    disabled={fetchingOrder}
                    onClick={() => void autoFetchFromOrder(orderId)}
                    title="Auto-fetch order fabric & trims"
                    className={`${btnSecondary} px-2 shrink-0`}
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${fetchingOrder ? 'animate-spin' : ''}`} />
                  </button>
                )}
              </div>
            </FormField>
            <FormField label="Style Number" required>
              <input className={inputClass} required value={styleNumber} onChange={(e) => setStyleNumber(e.target.value)} />
            </FormField>
            <FormField label="Order Qty (pcs)">
              <input type="number" className={inputClass} value={orderQty} onChange={(e) => setOrderQty(Number(e.target.value))} />
            </FormField>
            <FormField label="Currency / Margin %">
              <div className="flex gap-1.5">
                <select className={`${selectClass} w-20`} value={currency} onChange={(e) => setCurrency(e.target.value)}>
                  {CURRENCIES.map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
                <input
                  type="number"
                  step="0.5"
                  className={inputClass}
                  value={marginPct}
                  onChange={(e) => setMarginPct(Number(e.target.value))}
                />
              </div>
            </FormField>
            <FormField label="FOB Price / pc (optional)">
              <input
                type="number"
                step="0.01"
                placeholder={sellingPrice.toFixed(2)}
                className={inputClass}
                value={fobOverride}
                onChange={(e) => setFobOverride(e.target.value)}
              />
            </FormField>
          </div>

          {/* CAD Image & Techpack Attachments */}
          <div className="grid sm:grid-cols-2 gap-3 p-3.5 rounded-lg bg-slate-50 border border-slate-200">
            <input
              ref={cadInputRef}
              type="file"
              accept="application/pdf,image/png,image/jpeg,image/webp"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void handleCadFile(f);
                e.target.value = '';
              }}
            />
            <input
              ref={techpackInputRef}
              type="file"
              accept="application/pdf,image/png,image/jpeg,image/webp"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void handleTechpackFile(f);
                e.target.value = '';
              }}
            />
            <div className="flex items-center gap-3">
              {cadImageDataUrl ? (
                <button
                  type="button"
                  onClick={() =>
                    openAttachmentPreview({
                      styleLabel: styleNumber || 'Draft Costing',
                      initialTab: 'cad',
                      cadName: cadImageName,
                      cadDataUrl: cadImageDataUrl,
                      techpackName,
                      techpackDataUrl,
                    })
                  }
                  title="Click to open CAD View Mode"
                  className="shrink-0 rounded-md cursor-pointer hover:opacity-85 transition-opacity focus:outline-none focus:ring-2 focus:ring-[#0F766E]"
                >
                  {isPdfDataUrl(cadImageDataUrl) ? (
                    <div className="w-16 h-16 rounded-md border border-slate-300 bg-[#0F223D] text-white flex flex-col items-center justify-center">
                      <FileText className="w-6 h-6" />
                      <span className="text-[9px] font-bold mt-0.5 tracking-wide">PDF</span>
                    </div>
                  ) : (
                    <img
                      src={cadImageDataUrl}
                      alt="CAD sketch preview"
                      className="w-16 h-16 rounded-md border border-slate-300 object-contain bg-white"
                    />
                  )}
                </button>
              ) : (
                <div className="w-16 h-16 rounded-md border border-dashed border-slate-300 bg-white flex items-center justify-center text-slate-300 shrink-0">
                  <ImageIcon className="w-6 h-6" />
                </div>
              )}
              <div className="min-w-0 space-y-1.5">
                <div className="text-xs font-semibold text-[#0F223D]">CAD / Garment Sketch (PDF / Image)</div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => cadInputRef.current?.click()}
                    className={`${btnSecondary} py-1 px-2.5 text-xs`}
                  >
                    <Upload className="w-3 h-3" /> {cadImageDataUrl ? 'Replace CAD' : 'Attach CAD'}
                  </button>
                  {cadImageDataUrl && (
                    <button
                      type="button"
                      onClick={() =>
                        openAttachmentPreview({
                          styleLabel: styleNumber || 'Draft Costing',
                          initialTab: 'cad',
                          cadName: cadImageName,
                          cadDataUrl: cadImageDataUrl,
                          techpackName,
                          techpackDataUrl,
                        })
                      }
                      className={`${btnTeal} py-1 px-2.5 text-xs`}
                    >
                      <Eye className="w-3 h-3" /> View
                    </button>
                  )}
                  {cadImageDataUrl && (
                    <a
                      href={cadImageDataUrl}
                      download={cadImageName || 'cad-sketch.pdf'}
                      className={`${btnSecondary} py-1 px-2.5 text-xs`}
                    >
                      <Download className="w-3 h-3" /> Download
                    </a>
                  )}
                  {cadImageDataUrl && (
                    <button
                      type="button"
                      onClick={() => {
                        setCadImageName('');
                        setCadImageDataUrl('');
                      }}
                      className="text-xs text-rose-700 hover:underline flex items-center gap-0.5 cursor-pointer"
                    >
                      <X className="w-3 h-3" /> Remove
                    </button>
                  )}
                </div>
                {cadImageName && <div className="text-[11px] text-slate-500 truncate">{cadImageName}</div>}
              </div>
            </div>

            <div className="flex items-center gap-3">
              {techpackDataUrl ? (
                <button
                  type="button"
                  onClick={() =>
                    openAttachmentPreview({
                      styleLabel: styleNumber || 'Draft Costing',
                      initialTab: 'techpack',
                      cadName: cadImageName,
                      cadDataUrl: cadImageDataUrl,
                      techpackName,
                      techpackDataUrl,
                    })
                  }
                  title="Click to open Techpack View Mode"
                  className="shrink-0 rounded-md cursor-pointer hover:opacity-85 transition-opacity focus:outline-none focus:ring-2 focus:ring-[#0F766E]"
                >
                  {isPdfDataUrl(techpackDataUrl) ? (
                    <div className="w-16 h-16 rounded-md border border-slate-300 bg-[#0F766E] text-white flex flex-col items-center justify-center">
                      <FileText className="w-6 h-6" />
                      <span className="text-[9px] font-bold mt-0.5 tracking-wide">PDF</span>
                    </div>
                  ) : (
                    <img
                      src={techpackDataUrl}
                      alt="Techpack preview"
                      className="w-16 h-16 rounded-md border border-slate-300 object-contain bg-white"
                    />
                  )}
                </button>
              ) : (
                <div className="w-16 h-16 rounded-md border border-dashed border-slate-300 bg-white flex items-center justify-center text-[#0F766E] shrink-0">
                  <Paperclip className="w-6 h-6" />
                </div>
              )}
              <div className="min-w-0 space-y-1.5">
                <div className="text-xs font-semibold text-[#0F223D]">Techpack Attachment (PDF / Image)</div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => techpackInputRef.current?.click()}
                    className={`${btnSecondary} py-1 px-2.5 text-xs`}
                  >
                    <Paperclip className="w-3 h-3" /> {techpackDataUrl ? 'Replace Techpack' : 'Attach Techpack'}
                  </button>
                  {techpackDataUrl && (
                    <button
                      type="button"
                      onClick={() =>
                        openAttachmentPreview({
                          styleLabel: styleNumber || 'Draft Costing',
                          initialTab: 'techpack',
                          cadName: cadImageName,
                          cadDataUrl: cadImageDataUrl,
                          techpackName,
                          techpackDataUrl,
                        })
                      }
                      className={`${btnTeal} py-1 px-2.5 text-xs`}
                    >
                      <Eye className="w-3 h-3" /> View
                    </button>
                  )}
                  {techpackDataUrl && (
                    <a
                      href={techpackDataUrl}
                      download={techpackName || 'techpack.pdf'}
                      className={`${btnSecondary} py-1 px-2.5 text-xs`}
                    >
                      <Download className="w-3 h-3" /> Download
                    </a>
                  )}
                  {techpackDataUrl && (
                    <button
                      type="button"
                      onClick={() => {
                        setTechpackName('');
                        setTechpackDataUrl('');
                      }}
                      className="text-xs text-rose-700 hover:underline flex items-center gap-0.5 cursor-pointer"
                    >
                      <X className="w-3 h-3" /> Remove
                    </button>
                  )}
                </div>
                {techpackName && <div className="text-[11px] text-slate-500 truncate">{techpackName}</div>}
              </div>
            </div>
          </div>

          {/* A. Fabric (Body, Rib, Contrast, Trim Fabric) */}
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
              <span className="text-xs font-semibold text-[#0F223D]">
                A. Fabric Costing (Body · Rib · Contrast · Trim Fabric)
              </span>
              <div className="flex flex-wrap items-center gap-2 text-xs">
                {['Body Fabric', 'Rib Fabric', 'Contrast Fabric', 'Trim Fabric'].map((part) => (
                  <button
                    key={part}
                    type="button"
                    onClick={() =>
                      setFabricRows([
                        ...fabricRows,
                        { fabricType: part, composition: '', gsm: part === 'Rib Fabric' ? 220 : 180, width: '', consumption: 0, wastagePct: 5, rate: 0 },
                      ])
                    }
                    className="text-[#0F766E] font-medium hover:underline cursor-pointer"
                  >
                    + {part.replace(' Fabric', '')}
                  </button>
                ))}
              </div>
            </div>
            <div className="hidden sm:grid grid-cols-12 gap-1.5 px-0.5 mb-1 text-[11px] text-slate-500">
              <span className="col-span-3">Fabric Type</span>
              <span className="col-span-2">Composition</span>
              <span className="col-span-1">GSM</span>
              <span className="col-span-1">Width</span>
              <span className="col-span-1">Cons.</span>
              <span className="col-span-1">Waste %</span>
              <span className="col-span-1">Rate</span>
              <span className="col-span-1 text-right">Cost</span>
              <span className="col-span-1" />
            </div>
            <div className="space-y-2">
              {fabricRows.map((row, idx) => (
                <div key={idx} className="grid grid-cols-12 gap-1.5 items-center">
                  <input
                    className={`${inputClass} col-span-3`}
                    placeholder="Fabric type"
                    value={row.fabricType}
                    onChange={(e) => setFabricRows(fabricRows.map((r, i) => (i === idx ? { ...r, fabricType: e.target.value } : r)))}
                  />
                  <input
                    className={`${inputClass} col-span-2`}
                    placeholder="Composition"
                    value={row.composition}
                    onChange={(e) => setFabricRows(fabricRows.map((r, i) => (i === idx ? { ...r, composition: e.target.value } : r)))}
                  />
                  <input
                    className={`${inputClass} col-span-1`}
                    type="number"
                    placeholder="GSM"
                    value={row.gsm}
                    onChange={(e) => setFabricRows(fabricRows.map((r, i) => (i === idx ? { ...r, gsm: Number(e.target.value) } : r)))}
                  />
                  <input
                    className={`${inputClass} col-span-1`}
                    placeholder="Width"
                    value={row.width}
                    onChange={(e) => setFabricRows(fabricRows.map((r, i) => (i === idx ? { ...r, width: e.target.value } : r)))}
                  />
                  <input
                    className={`${inputClass} col-span-1`}
                    type="number"
                    step="0.001"
                    placeholder="Cons."
                    value={row.consumption}
                    onChange={(e) => setFabricRows(fabricRows.map((r, i) => (i === idx ? { ...r, consumption: Number(e.target.value) } : r)))}
                  />
                  <input
                    className={`${inputClass} col-span-1`}
                    type="number"
                    step="0.5"
                    placeholder="%"
                    value={row.wastagePct}
                    onChange={(e) => setFabricRows(fabricRows.map((r, i) => (i === idx ? { ...r, wastagePct: Number(e.target.value) } : r)))}
                  />
                  <input
                    className={`${inputClass} col-span-1`}
                    type="number"
                    step="0.01"
                    placeholder="Rate"
                    value={row.rate}
                    onChange={(e) => setFabricRows(fabricRows.map((r, i) => (i === idx ? { ...r, rate: Number(e.target.value) } : r)))}
                  />
                  <div className="col-span-1 text-right font-mono text-[11px] font-semibold text-slate-700 tabular-nums">
                    {calcFabricLine(row).toFixed(2)}
                  </div>
                  <button
                    type="button"
                    onClick={() => setFabricRows(fabricRows.filter((_, i) => i !== idx))}
                    aria-label="Remove fabric row"
                    className="col-span-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5 mx-auto" />
                  </button>
                </div>
              ))}
            </div>
          </div>

          {/* B & C: Trims + Printing */}
          <div className="grid md:grid-cols-2 gap-4">
            <div>
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-semibold text-[#0F223D]">B. Trims Costing</span>
                <button
                  type="button"
                  onClick={() => setTrimsRows([...trimsRows, { name: '', qty: 1, rate: 0 }])}
                  className="text-xs text-[#0F766E] font-medium cursor-pointer"
                >
                  + Add trim
                </button>
              </div>
              {trimsRows.map((row, idx) => (
                <div key={idx} className="grid grid-cols-12 gap-1.5 mb-1.5 items-center">
                  <input
                    className={`${inputClass} col-span-6`}
                    placeholder="Accessory"
                    value={row.name}
                    onChange={(e) => setTrimsRows(trimsRows.map((r, i) => (i === idx ? { ...r, name: e.target.value } : r)))}
                  />
                  <input
                    type="number"
                    step="0.01"
                    className={`${inputClass} col-span-2`}
                    placeholder="Qty"
                    value={row.qty}
                    onChange={(e) => setTrimsRows(trimsRows.map((r, i) => (i === idx ? { ...r, qty: Number(e.target.value) } : r)))}
                  />
                  <input
                    type="number"
                    step="0.01"
                    className={`${inputClass} col-span-3`}
                    placeholder="Rate"
                    value={row.rate}
                    onChange={(e) => setTrimsRows(trimsRows.map((r, i) => (i === idx ? { ...r, rate: Number(e.target.value) } : r)))}
                  />
                  <button
                    type="button"
                    onClick={() => setTrimsRows(trimsRows.filter((_, i) => i !== idx))}
                    aria-label="Remove trim row"
                    className="col-span-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5 mx-auto" />
                  </button>
                </div>
              ))}
            </div>
            <div>
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-semibold text-[#0F223D]">C. Printing & Embroidery</span>
                <button
                  type="button"
                  onClick={() => setPrintingRows([...printingRows, { name: '', qty: 1, rate: 0 }])}
                  className="text-xs text-[#0F766E] font-medium cursor-pointer"
                >
                  + Add process
                </button>
              </div>
              {printingRows.map((row, idx) => (
                <div key={idx} className="grid grid-cols-12 gap-1.5 mb-1.5 items-center">
                  <input
                    className={`${inputClass} col-span-6`}
                    placeholder="Process"
                    value={row.name}
                    onChange={(e) => setPrintingRows(printingRows.map((r, i) => (i === idx ? { ...r, name: e.target.value } : r)))}
                  />
                  <input
                    type="number"
                    step="0.01"
                    className={`${inputClass} col-span-2`}
                    placeholder="Qty"
                    value={row.qty}
                    onChange={(e) => setPrintingRows(printingRows.map((r, i) => (i === idx ? { ...r, qty: Number(e.target.value) } : r)))}
                  />
                  <input
                    type="number"
                    step="0.01"
                    className={`${inputClass} col-span-3`}
                    placeholder="Rate"
                    value={row.rate}
                    onChange={(e) => setPrintingRows(printingRows.map((r, i) => (i === idx ? { ...r, rate: Number(e.target.value) } : r)))}
                  />
                  <button
                    type="button"
                    onClick={() => setPrintingRows(printingRows.filter((_, i) => i !== idx))}
                    aria-label="Remove printing row"
                    className="col-span-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5 mx-auto" />
                  </button>
                </div>
              ))}
            </div>
          </div>

          {/* D & E: Manufacturing & Other */}
          <div className="grid md:grid-cols-2 gap-4">
            <div>
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-semibold text-[#0F223D]">D. Manufacturing (CM & Job Work)</span>
                <button
                  type="button"
                  onClick={() => setMfgRows([...mfgRows, { stage: '', rate: 0 }])}
                  className="text-xs text-[#0F766E] font-medium cursor-pointer"
                >
                  + Add stage
                </button>
              </div>
              {mfgRows.map((row, idx) => (
                <div key={idx} className="grid grid-cols-12 gap-1.5 mb-1.5 items-center">
                  <input
                    className={`${inputClass} col-span-8`}
                    placeholder="Stage"
                    value={row.stage}
                    onChange={(e) => setMfgRows(mfgRows.map((r, i) => (i === idx ? { ...r, stage: e.target.value } : r)))}
                  />
                  <input
                    type="number"
                    step="0.01"
                    className={`${inputClass} col-span-3`}
                    placeholder="Rate"
                    value={row.rate}
                    onChange={(e) => setMfgRows(mfgRows.map((r, i) => (i === idx ? { ...r, rate: Number(e.target.value) } : r)))}
                  />
                  <button
                    type="button"
                    onClick={() => setMfgRows(mfgRows.filter((_, i) => i !== idx))}
                    aria-label="Remove manufacturing row"
                    className="col-span-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5 mx-auto" />
                  </button>
                </div>
              ))}
            </div>
            <div>
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-semibold text-[#0F223D]">E. Testing, Overhead & Commission</span>
                <button
                  type="button"
                  onClick={() => setOtherRows([...otherRows, { stage: '', rate: 0 }])}
                  className="text-xs text-[#0F766E] font-medium cursor-pointer"
                >
                  + Add cost
                </button>
              </div>
              {otherRows.map((row, idx) => (
                <div key={idx} className="grid grid-cols-12 gap-1.5 mb-1.5 items-center">
                  <input
                    className={`${inputClass} col-span-8`}
                    placeholder="Cost head"
                    value={row.stage}
                    onChange={(e) => setOtherRows(otherRows.map((r, i) => (i === idx ? { ...r, stage: e.target.value } : r)))}
                  />
                  <input
                    type="number"
                    step="0.01"
                    className={`${inputClass} col-span-3`}
                    placeholder="Rate"
                    value={row.rate}
                    onChange={(e) => setOtherRows(otherRows.map((r, i) => (i === idx ? { ...r, rate: Number(e.target.value) } : r)))}
                  />
                  <button
                    type="button"
                    onClick={() => setOtherRows(otherRows.filter((_, i) => i !== idx))}
                    aria-label="Remove other cost row"
                    className="col-span-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5 mx-auto" />
                  </button>
                </div>
              ))}
            </div>
          </div>

          {/* Live Summary Strip */}
          <div className="p-4 rounded-lg bg-slate-50 border border-slate-200 grid grid-cols-2 sm:grid-cols-6 gap-3 text-xs">
            <div><span className="text-slate-500 block">Fabric</span><span className="font-mono font-semibold tabular-nums">{formatCurrency(fabricTotal, currency)}</span></div>
            <div><span className="text-slate-500 block">Trims + Print</span><span className="font-mono font-semibold tabular-nums">{formatCurrency(trimsTotal + printingTotal, currency)}</span></div>
            <div><span className="text-slate-500 block">Mfg + Other</span><span className="font-mono font-semibold tabular-nums">{formatCurrency(mfgTotal + otherTotal, currency)}</span></div>
            <div><span className="text-slate-500 block">Cost / pc</span><span className="font-mono font-semibold text-[#0F223D] tabular-nums">{formatCurrency(totalProd, currency)}</span></div>
            <div><span className="text-slate-500 block">Selling / FOB</span><span className="font-mono font-semibold text-[#0F766E] tabular-nums">{formatCurrency(effectiveFob, currency)}</span></div>
            <div><span className="text-slate-500 block">Order Total</span><span className="font-mono font-semibold text-[#0F223D] tabular-nums">{formatCurrency(totalOrderValue, currency)}</span></div>
          </div>

          <FormField label="Notes / Remarks">
            <input className={inputClass} value={notes} onChange={(e) => setNotes(e.target.value)} />
          </FormField>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                setModalOpen(false);
                setEditingId(null);
                setExtractionBanner(null);
              }}
              className={btnSecondary}
            >
              Cancel
            </button>
            <button type="submit" disabled={saving} className={btnTeal}>
              {saving ? 'Saving…' : editingId ? 'Save changes' : 'Save costing revision'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Full Detailed View Modal */}
      <Modal
        open={Boolean(viewingSheet)}
        title={viewingSheet ? `Costing Sheet — ${viewingSheet.styleNumber} (Rev ${viewingSheet.versionNo})` : 'Costing Sheet'}
        onClose={() => setViewingSheet(null)}
        maxWidth="max-w-4xl"
      >
        {viewingSheet && (() => {
          const fab = safeJsonParse<FabricCostItem[]>(viewingSheet.fabricItemsJson, []);
          const trims = safeJsonParse<QtyRateItem[]>(viewingSheet.trimsItemsJson, []);
          const print = safeJsonParse<QtyRateItem[]>(viewingSheet.printingItemsJson, []);
          const mfg = safeJsonParse<StageRateItem[]>(viewingSheet.manufacturingItemsJson, []);
          const other = safeJsonParse<StageRateItem[]>(viewingSheet.otherCostsJson, []);
          const cur = viewingSheet.currency || 'INR';

          return (
            <div className="space-y-5">
              {/* CAD Sketch + Techpack Attachment Banner */}
              {(viewingSheet.cadImageDataUrl || viewingSheet.techpackDataUrl) && (
                <div className="space-y-3 p-4 rounded-lg bg-slate-50 border border-slate-200">
                  {viewingSheet.cadImageDataUrl && viewingSheet.techpackDataUrl && (
                    <div className="flex items-center justify-end">
                      <button
                        type="button"
                        onClick={() =>
                          openAttachmentPreview({
                            styleLabel: `${viewingSheet.styleNumber} · Rev ${viewingSheet.versionNo}`,
                            initialTab: 'both',
                            cadName: viewingSheet.cadImageName,
                            cadDataUrl: viewingSheet.cadImageDataUrl,
                            techpackName: viewingSheet.techpackName,
                            techpackDataUrl: viewingSheet.techpackDataUrl,
                          })
                        }
                        className={`${btnSecondary} py-1 px-2.5 text-xs`}
                      >
                        <Columns2 className="w-3.5 h-3.5" /> View CAD &amp; Techpack Side by Side
                      </button>
                    </div>
                  )}
                  <div className="grid sm:grid-cols-2 gap-4">
                    {viewingSheet.cadImageDataUrl && (
                      <div className="space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <div className="text-xs font-semibold text-[#0F223D] flex items-center gap-1.5">
                            <ImageIcon className="w-3.5 h-3.5 text-[#0F766E]" /> CAD / Garment Sketch
                          </div>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() =>
                                openAttachmentPreview({
                                  styleLabel: `${viewingSheet.styleNumber} · Rev ${viewingSheet.versionNo}`,
                                  initialTab: 'cad',
                                  cadName: viewingSheet.cadImageName,
                                  cadDataUrl: viewingSheet.cadImageDataUrl,
                                  techpackName: viewingSheet.techpackName,
                                  techpackDataUrl: viewingSheet.techpackDataUrl,
                                })
                              }
                              className={`${btnTeal} py-1 px-2 text-[11px] shrink-0`}
                            >
                              <Eye className="w-3 h-3" /> View
                            </button>
                            <a
                              href={viewingSheet.cadImageDataUrl}
                              download={
                                viewingSheet.cadImageName ||
                                `${viewingSheet.styleNumber}_CAD.${isPdfDataUrl(viewingSheet.cadImageDataUrl) ? 'pdf' : 'png'}`
                              }
                              className={`${btnSecondary} py-1 px-2 text-[11px] shrink-0`}
                            >
                              <Download className="w-3 h-3" /> Download
                            </a>
                          </div>
                        </div>
                        {isPdfDataUrl(viewingSheet.cadImageDataUrl) ? (
                          <button
                            type="button"
                            onClick={() =>
                              openAttachmentPreview({
                                styleLabel: `${viewingSheet.styleNumber} · Rev ${viewingSheet.versionNo}`,
                                initialTab: 'cad',
                                cadName: viewingSheet.cadImageName,
                                cadDataUrl: viewingSheet.cadImageDataUrl,
                                techpackName: viewingSheet.techpackName,
                                techpackDataUrl: viewingSheet.techpackDataUrl,
                              })
                            }
                            className="w-full text-left p-4 rounded-md bg-white border border-slate-200 hover:border-[#0F766E] transition-colors flex items-center gap-3 cursor-pointer"
                          >
                            <div className="w-11 h-11 rounded bg-[#0F223D] text-white flex flex-col items-center justify-center shrink-0">
                              <FileText className="w-4 h-4" />
                              <span className="text-[8px] font-bold leading-none mt-0.5">PDF</span>
                            </div>
                            <div className="min-w-0">
                              <div className="text-xs font-mono text-[#0F223D] truncate">
                                {viewingSheet.cadImageName || `${viewingSheet.styleNumber}_CAD.pdf`}
                              </div>
                              <div className="text-[11px] text-[#0F766E]">Click to open full PDF view</div>
                            </div>
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() =>
                              openAttachmentPreview({
                                styleLabel: `${viewingSheet.styleNumber} · Rev ${viewingSheet.versionNo}`,
                                initialTab: 'cad',
                                cadName: viewingSheet.cadImageName,
                                cadDataUrl: viewingSheet.cadImageDataUrl,
                                techpackName: viewingSheet.techpackName,
                                techpackDataUrl: viewingSheet.techpackDataUrl,
                              })
                            }
                            className="w-full rounded-md border border-slate-200 hover:border-[#0F766E] transition-colors bg-white p-1 cursor-pointer"
                          >
                            <img
                              src={viewingSheet.cadImageDataUrl}
                              alt={`CAD for ${viewingSheet.styleNumber}`}
                              className="max-h-56 w-full object-contain"
                            />
                          </button>
                        )}
                      </div>
                    )}
                    {viewingSheet.techpackDataUrl && (
                      <div className="space-y-2 flex flex-col">
                        <div className="flex items-center justify-between gap-2">
                          <div className="text-xs font-semibold text-[#0F223D] flex items-center gap-1.5">
                            <Paperclip className="w-3.5 h-3.5 text-[#0F766E]" /> Attached Techpack
                          </div>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() =>
                                openAttachmentPreview({
                                  styleLabel: `${viewingSheet.styleNumber} · Rev ${viewingSheet.versionNo}`,
                                  initialTab: 'techpack',
                                  cadName: viewingSheet.cadImageName,
                                  cadDataUrl: viewingSheet.cadImageDataUrl,
                                  techpackName: viewingSheet.techpackName,
                                  techpackDataUrl: viewingSheet.techpackDataUrl,
                                })
                              }
                              className={`${btnTeal} py-1 px-2 text-[11px] shrink-0`}
                            >
                              <Eye className="w-3 h-3" /> View
                            </button>
                            <a
                              href={viewingSheet.techpackDataUrl}
                              download={viewingSheet.techpackName || `${viewingSheet.styleNumber}_Techpack.pdf`}
                              className={`${btnSecondary} py-1 px-2 text-[11px] shrink-0`}
                            >
                              <Download className="w-3 h-3" /> Download
                            </a>
                          </div>
                        </div>
                        {isPdfDataUrl(viewingSheet.techpackDataUrl) ? (
                          <button
                            type="button"
                            onClick={() =>
                              openAttachmentPreview({
                                styleLabel: `${viewingSheet.styleNumber} · Rev ${viewingSheet.versionNo}`,
                                initialTab: 'techpack',
                                cadName: viewingSheet.cadImageName,
                                cadDataUrl: viewingSheet.cadImageDataUrl,
                                techpackName: viewingSheet.techpackName,
                                techpackDataUrl: viewingSheet.techpackDataUrl,
                              })
                            }
                            className="w-full text-left p-4 rounded-md bg-white border border-slate-200 hover:border-[#0F766E] transition-colors flex items-center gap-3 cursor-pointer"
                          >
                            <div className="w-11 h-11 rounded bg-[#0F766E] text-white flex flex-col items-center justify-center shrink-0">
                              <FileText className="w-4 h-4" />
                              <span className="text-[8px] font-bold leading-none mt-0.5">PDF</span>
                            </div>
                            <div className="min-w-0">
                              <div className="text-xs font-mono text-[#0F223D] truncate">
                                {viewingSheet.techpackName || `${viewingSheet.styleNumber}_Techpack.pdf`}
                              </div>
                              <div className="text-[11px] text-[#0F766E]">Click to open full PDF view</div>
                            </div>
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() =>
                              openAttachmentPreview({
                                styleLabel: `${viewingSheet.styleNumber} · Rev ${viewingSheet.versionNo}`,
                                initialTab: 'techpack',
                                cadName: viewingSheet.cadImageName,
                                cadDataUrl: viewingSheet.cadImageDataUrl,
                                techpackName: viewingSheet.techpackName,
                                techpackDataUrl: viewingSheet.techpackDataUrl,
                              })
                            }
                            className="w-full rounded-md border border-slate-200 hover:border-[#0F766E] transition-colors bg-white p-1 cursor-pointer"
                          >
                            <img
                              src={viewingSheet.techpackDataUrl}
                              alt="Techpack preview"
                              className="max-h-56 w-full object-contain"
                            />
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* Live Yarn-to-Dispatch Fixed Cost Cap Tracker */}
              {viewBudget && viewBudget.hasFixedCost && (
                <div className="p-4 rounded-lg bg-[#0F223D] text-white space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-xs font-semibold flex items-center gap-1.5">
                      <Lock className="w-3.5 h-3.5 text-teal-300" />
                      Fixed Costing Cap Active (Rev {viewBudget.versionNo}) — Supplier POs &amp; Bills Blocked Above Budget
                    </div>
                    <span className="font-mono text-xs text-teal-300">
                      Fixed Total: {formatCurrency(viewBudget.budgets.total, 'INR')}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-6 gap-2 text-[11px]">
                    {[
                      { label: 'Fabric / Yarn', fix: viewBudget.budgets.fabric, used: viewBudget.committedPos.fabric },
                      { label: 'Trims & Pack', fix: viewBudget.budgets.trims, used: viewBudget.committedPos.trims },
                      { label: 'Print / Emb', fix: viewBudget.budgets.printing, used: viewBudget.committedPos.printing },
                      { label: 'CM / Job Work', fix: viewBudget.budgets.mfg, used: viewBudget.committedPos.mfg },
                      { label: 'Other', fix: viewBudget.budgets.other, used: viewBudget.committedPos.other },
                      { label: 'Bills Booked', fix: viewBudget.budgets.total, used: viewBudget.billedFinanceInr },
                    ].map((b) => (
                      <div key={b.label} className="p-2 rounded bg-white/10">
                        <div className="text-slate-300">{b.label}</div>
                        <div className="font-mono font-semibold mt-0.5">{formatCurrency(b.used, 'INR')}</div>
                        <div className="text-[10px] text-slate-400">of {formatCurrency(b.fix, 'INR')}</div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <DetailGrid
                items={[
                  { label: 'Style / Revision', value: `${viewingSheet.styleNumber} · Rev ${viewingSheet.versionNo}`, mono: true },
                  { label: 'Status', value: <span className="inline-flex items-center gap-1">{(viewingSheet.isLocked || viewingSheet.status === 'Approved') && <Lock className="w-3 h-3 text-[#0F766E]" />}<StatusText status={viewingSheet.status} /></span> },
                  { label: 'Linked Order', value: getOrderLabel(viewingSheet.orderId) },
                  { label: 'Order Qty', value: `${formatNumber(viewingSheet.orderQty)} pcs`, mono: true },
                  { label: 'Currency', value: cur, mono: true },
                  { label: 'Approved By', value: viewingSheet.approvedBy ? `${viewingSheet.approvedBy} (${viewingSheet.approvedAt})` : 'Pending' },
                  { label: 'Cost per Garment', value: formatCurrency(viewingSheet.costPerGarment, cur), mono: true },
                  { label: 'Profit Margin', value: `${viewingSheet.profitMarginPct}%`, mono: true },
                  { label: 'Selling Price / pc', value: formatCurrency(viewingSheet.sellingPrice, cur), mono: true },
                  { label: 'FOB Price / pc', value: formatCurrency(viewingSheet.fobPrice || viewingSheet.sellingPrice, cur), mono: true },
                  { label: 'Order Total Value', value: formatCurrency(viewingSheet.orderTotalValue, cur), mono: true },
                  { label: 'Notes / Source', value: viewingSheet.notes || '—', span: true },
                ]}
              />

              {/* Itemized Breakdown */}
              <div className="space-y-4">
                <div>
                  <div className="flex justify-between text-xs font-semibold text-[#0F223D] mb-1.5">
                    <span>A. Fabric Costing</span>
                    <span className="font-mono tabular-nums">{formatCurrency(viewingSheet.fabricTotal, cur)}</span>
                  </div>
                  <div className="border border-slate-200 rounded-md overflow-hidden">
                    <table className="w-full text-xs">
                      <thead className="bg-slate-50 text-slate-500 border-b border-slate-200">
                        <tr>
                          <th className="px-3 py-1.5 text-left">Fabric</th>
                          <th className="px-3 py-1.5 text-left">Composition / GSM / Width</th>
                          <th className="px-3 py-1.5 text-right">Cons.</th>
                          <th className="px-3 py-1.5 text-right">Waste %</th>
                          <th className="px-3 py-1.5 text-right">Rate</th>
                          <th className="px-3 py-1.5 text-right">Cost / pc</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {fab.length === 0 && (
                          <tr><td colSpan={6} className="px-3 py-2 text-slate-400">No fabric items recorded</td></tr>
                        )}
                        {fab.map((f, i) => (
                          <tr key={i}>
                            <td className="px-3 py-1.5 font-medium text-slate-900">{f.fabricType || '—'}</td>
                            <td className="px-3 py-1.5 text-slate-600">{[f.composition, f.gsm ? `${f.gsm} GSM` : '', f.width].filter(Boolean).join(' · ') || '—'}</td>
                            <td className="px-3 py-1.5 text-right font-mono tabular-nums">{f.consumption}</td>
                            <td className="px-3 py-1.5 text-right font-mono tabular-nums">{f.wastagePct}%</td>
                            <td className="px-3 py-1.5 text-right font-mono tabular-nums">{formatCurrency(f.rate, cur)}</td>
                            <td className="px-3 py-1.5 text-right font-mono font-semibold tabular-nums">{formatCurrency(calcFabricLine(f), cur)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                <div className="grid md:grid-cols-2 gap-4">
                  <div>
                    <div className="flex justify-between text-xs font-semibold text-[#0F223D] mb-1.5">
                      <span>B. Trims Costing</span>
                      <span className="font-mono tabular-nums">{formatCurrency(viewingSheet.trimsTotal, cur)}</span>
                    </div>
                    <div className="border border-slate-200 rounded-md overflow-hidden">
                      <table className="w-full text-xs">
                        <thead className="bg-slate-50 text-slate-500 border-b border-slate-200">
                          <tr>
                            <th className="px-3 py-1.5 text-left">Item</th>
                            <th className="px-3 py-1.5 text-right">Qty</th>
                            <th className="px-3 py-1.5 text-right">Rate</th>
                            <th className="px-3 py-1.5 text-right">Cost</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {trims.length === 0 && <tr><td colSpan={4} className="px-3 py-2 text-slate-400">None</td></tr>}
                          {trims.map((t, i) => (
                            <tr key={i}>
                              <td className="px-3 py-1.5 text-slate-900">{t.name}</td>
                              <td className="px-3 py-1.5 text-right font-mono tabular-nums">{t.qty}</td>
                              <td className="px-3 py-1.5 text-right font-mono tabular-nums">{formatCurrency(t.rate, cur)}</td>
                              <td className="px-3 py-1.5 text-right font-mono font-semibold tabular-nums">{formatCurrency(Number(t.qty || 0) * Number(t.rate || 0), cur)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                  <div>
                    <div className="flex justify-between text-xs font-semibold text-[#0F223D] mb-1.5">
                      <span>C. Printing & Embroidery</span>
                      <span className="font-mono tabular-nums">{formatCurrency(viewingSheet.printingTotal, cur)}</span>
                    </div>
                    <div className="border border-slate-200 rounded-md overflow-hidden">
                      <table className="w-full text-xs">
                        <thead className="bg-slate-50 text-slate-500 border-b border-slate-200">
                          <tr>
                            <th className="px-3 py-1.5 text-left">Process</th>
                            <th className="px-3 py-1.5 text-right">Qty</th>
                            <th className="px-3 py-1.5 text-right">Rate</th>
                            <th className="px-3 py-1.5 text-right">Cost</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {print.length === 0 && <tr><td colSpan={4} className="px-3 py-2 text-slate-400">None</td></tr>}
                          {print.map((p, i) => (
                            <tr key={i}>
                              <td className="px-3 py-1.5 text-slate-900">{p.name}</td>
                              <td className="px-3 py-1.5 text-right font-mono tabular-nums">{p.qty}</td>
                              <td className="px-3 py-1.5 text-right font-mono tabular-nums">{formatCurrency(p.rate, cur)}</td>
                              <td className="px-3 py-1.5 text-right font-mono font-semibold tabular-nums">{formatCurrency(Number(p.qty || 0) * Number(p.rate || 0), cur)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>

                <div className="grid md:grid-cols-2 gap-4">
                  <div>
                    <div className="flex justify-between text-xs font-semibold text-[#0F223D] mb-1.5">
                      <span>D. Manufacturing (CM & Job Work)</span>
                      <span className="font-mono tabular-nums">{formatCurrency(viewingSheet.manufacturingTotal, cur)}</span>
                    </div>
                    <div className="border border-slate-200 rounded-md overflow-hidden">
                      <table className="w-full text-xs">
                        <thead className="bg-slate-50 text-slate-500 border-b border-slate-200">
                          <tr>
                            <th className="px-3 py-1.5 text-left">Stage</th>
                            <th className="px-3 py-1.5 text-right">Rate / pc</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {mfg.length === 0 && <tr><td colSpan={2} className="px-3 py-2 text-slate-400">None</td></tr>}
                          {mfg.map((m, i) => (
                            <tr key={i}>
                              <td className="px-3 py-1.5 text-slate-900">{m.stage}</td>
                              <td className="px-3 py-1.5 text-right font-mono font-semibold tabular-nums">{formatCurrency(m.rate, cur)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                  <div>
                    <div className="flex justify-between text-xs font-semibold text-[#0F223D] mb-1.5">
                      <span>E. Testing, Overhead & Commission</span>
                      <span className="font-mono tabular-nums">{formatCurrency(viewingSheet.otherTotal, cur)}</span>
                    </div>
                    <div className="border border-slate-200 rounded-md overflow-hidden">
                      <table className="w-full text-xs">
                        <thead className="bg-slate-50 text-slate-500 border-b border-slate-200">
                          <tr>
                            <th className="px-3 py-1.5 text-left">Cost Head</th>
                            <th className="px-3 py-1.5 text-right">Rate / pc</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {other.length === 0 && <tr><td colSpan={2} className="px-3 py-2 text-slate-400">None</td></tr>}
                          {other.map((o, i) => (
                            <tr key={i}>
                              <td className="px-3 py-1.5 text-slate-900">{o.stage}</td>
                              <td className="px-3 py-1.5 text-right font-mono font-semibold tabular-nums">{formatCurrency(o.rate, cur)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap justify-end gap-2 pt-3 border-t border-slate-200">
                <button type="button" onClick={() => downloadCostingPdf(viewingSheet)} className={btnSecondary}>
                  <FileDown className="w-3.5 h-3.5" /> Download PDF
                </button>
                {canApprove && !viewingSheet.isLocked && viewingSheet.status !== 'Approved' && (
                  <button type="button" onClick={() => void approveSheet(viewingSheet.id)} className={btnTeal}>
                    <Lock className="w-3.5 h-3.5" /> Approve &amp; Fix Cost
                  </button>
                )}
                {isAdmin && (viewingSheet.isLocked || viewingSheet.status === 'Approved') && (
                  <button type="button" onClick={() => void unlockSheet(viewingSheet.id)} className={btnSecondary}>
                    <Unlock className="w-3.5 h-3.5" /> Unlock (Admin)
                  </button>
                )}
                {canEdit && (!viewingSheet.isLocked && viewingSheet.status !== 'Approved' || isAdmin) && (
                  <button
                    type="button"
                    onClick={() => {
                      const s = viewingSheet;
                      setViewingSheet(null);
                      openEdit(s);
                    }}
                    className={btnPrimary}
                  >
                    Edit costing
                  </button>
                )}
                <button type="button" onClick={() => setViewingSheet(null)} className={btnSecondary}>
                  Close
                </button>
              </div>
            </div>
          );
        })()}
      </Modal>

      {/* Full-Screen CAD & Techpack View Mode Modal */}
      <Modal
        open={Boolean(previewPayload)}
        title={`Document Viewer — ${previewPayload?.styleLabel ?? ''}`}
        onClose={() => setPreviewPayload(null)}
        maxWidth={previewTab === 'both' ? 'max-w-[96vw]' : 'max-w-6xl'}
      >
        {previewPayload && (() => {
          const hasCad = Boolean(previewPayload.cadDataUrl);
          const hasTech = Boolean(previewPayload.techpackDataUrl);
          const activeUrl =
            previewTab === 'cad' ? previewPayload.cadDataUrl : previewTab === 'techpack' ? previewPayload.techpackDataUrl : undefined;
          const showZoom =
            (previewTab === 'both' && ((hasCad && !isPdfDataUrl(previewPayload.cadDataUrl)) || (hasTech && !isPdfDataUrl(previewPayload.techpackDataUrl)))) ||
            Boolean(activeUrl && !isPdfDataUrl(activeUrl));

          return (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-200">
                <div className="flex flex-wrap items-center gap-1.5">
                  {hasCad && (
                    <button
                      type="button"
                      onClick={() => {
                        setPreviewTab('cad');
                        setPreviewZoom(100);
                      }}
                      className={`px-3 py-1.5 rounded text-xs font-medium flex items-center gap-1.5 cursor-pointer transition-colors ${
                        previewTab === 'cad' ? 'bg-[#0F223D] text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                      }`}
                    >
                      <ImageIcon className="w-3.5 h-3.5" /> CAD / Sketch
                    </button>
                  )}
                  {hasTech && (
                    <button
                      type="button"
                      onClick={() => {
                        setPreviewTab('techpack');
                        setPreviewZoom(100);
                      }}
                      className={`px-3 py-1.5 rounded text-xs font-medium flex items-center gap-1.5 cursor-pointer transition-colors ${
                        previewTab === 'techpack' ? 'bg-[#0F766E] text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                      }`}
                    >
                      <Paperclip className="w-3.5 h-3.5" /> Techpack
                    </button>
                  )}
                  {hasCad && hasTech && (
                    <button
                      type="button"
                      onClick={() => {
                        setPreviewTab('both');
                        setPreviewZoom(100);
                      }}
                      className={`px-3 py-1.5 rounded text-xs font-medium flex items-center gap-1.5 cursor-pointer transition-colors ${
                        previewTab === 'both' ? 'bg-[#0F223D] text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                      }`}
                    >
                      <Columns2 className="w-3.5 h-3.5" /> Side by Side
                    </button>
                  )}
                </div>
                {showZoom && (
                  <div className="flex items-center gap-1 bg-slate-100 rounded p-1">
                    <button
                      type="button"
                      onClick={() => setPreviewZoom((z) => Math.max(50, z - 25))}
                      className="p-1 rounded hover:bg-white text-slate-700 cursor-pointer"
                      aria-label="Zoom out"
                    >
                      <ZoomOut className="w-3.5 h-3.5" />
                    </button>
                    <span className="text-[11px] font-mono w-11 text-center text-slate-700">{previewZoom}%</span>
                    <button
                      type="button"
                      onClick={() => setPreviewZoom((z) => Math.min(300, z + 25))}
                      className="p-1 rounded hover:bg-white text-slate-700 cursor-pointer"
                      aria-label="Zoom in"
                    >
                      <ZoomIn className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setPreviewZoom(100)}
                      className="p-1 rounded hover:bg-white text-slate-700 cursor-pointer"
                      aria-label="Reset zoom"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
              </div>

              {previewTab === 'both' && hasCad && hasTech ? (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                  <FilePreviewPane
                    label="CAD / Garment Sketch"
                    fileName={previewPayload.cadName || `${previewPayload.styleLabel}_CAD.${isPdfDataUrl(previewPayload.cadDataUrl) ? 'pdf' : 'png'}`}
                    dataUrl={previewPayload.cadDataUrl!}
                    zoom={previewZoom}
                    compactHeight
                  />
                  <FilePreviewPane
                    label="Techpack"
                    fileName={previewPayload.techpackName || `${previewPayload.styleLabel}_Techpack.${isPdfDataUrl(previewPayload.techpackDataUrl) ? 'pdf' : 'png'}`}
                    dataUrl={previewPayload.techpackDataUrl!}
                    zoom={previewZoom}
                    compactHeight
                  />
                </div>
              ) : previewTab === 'cad' && hasCad ? (
                <FilePreviewPane
                  label="CAD / Garment Sketch"
                  fileName={previewPayload.cadName || `${previewPayload.styleLabel}_CAD.${isPdfDataUrl(previewPayload.cadDataUrl) ? 'pdf' : 'png'}`}
                  dataUrl={previewPayload.cadDataUrl!}
                  zoom={previewZoom}
                />
              ) : hasTech ? (
                <FilePreviewPane
                  label="Techpack"
                  fileName={previewPayload.techpackName || `${previewPayload.styleLabel}_Techpack.${isPdfDataUrl(previewPayload.techpackDataUrl) ? 'pdf' : 'png'}`}
                  dataUrl={previewPayload.techpackDataUrl!}
                  zoom={previewZoom}
                />
              ) : null}

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
                <button type="button" onClick={() => setPreviewPayload(null)} className={btnSecondary}>
                  Close Viewer
                </button>
              </div>
            </div>
          );
        })()}
      </Modal>

      <ConfirmDeleteModal
        open={Boolean(deleteTarget)}
        title="Delete Costing Sheet"
        entityLabel={
          <>
            costing sheet{' '}
            <span className="font-mono font-semibold text-[#0F223D]">
              {deleteTarget?.styleNumber} Rev {deleteTarget?.versionNo}
            </span>
          </>
        }
        buttonLabel="Delete costing"
        busy={deleting}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => void confirmDelete()}
      />
    </div>
  );
}

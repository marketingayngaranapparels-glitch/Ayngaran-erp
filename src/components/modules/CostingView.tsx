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
  approvedBy: string;
  approvedAt: string;
  notes: string;
}

interface ExtractionBanner {
  fileName: string;
  confidenceScore: number;
  warnings: string[];
  matchedOrderLabel?: string;
}

const DEFAULT_FABRICS: FabricCostItem[] = [
  { fabricType: '', composition: '', gsm: 180, width: '180 cm', consumption: 0, wastagePct: 0, rate: 0 },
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

export function CostingView({
  canCreate,
  canEdit,
  canApprove,
  canDelete,
}: {
  canCreate: boolean;
  canEdit: boolean;
  canApprove: boolean;
  canDelete: boolean;
}) {
  const [sheets, setSheets] = useState<CostingSheet[]>([]);
  const [orders, setOrders] = useState<Array<{ id: number; orderNo: string; styleNumber: string; orderQty: number }>>([]);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [viewingSheet, setViewingSheet] = useState<CostingSheet | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<CostingSheet | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [extractionBanner, setExtractionBanner] = useState<ExtractionBanner | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [styleNumber, setStyleNumber] = useState('');
  const [orderId, setOrderId] = useState('');
  const [orderQty, setOrderQty] = useState(1000);
  const [marginPct, setMarginPct] = useState(18);
  const [fobOverride, setFobOverride] = useState('');
  const [currency, setCurrency] = useState('INR');
  const [notes, setNotes] = useState('');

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

  function resetFormToDefaults() {
    setStyleNumber('');
    setOrderId('');
    setOrderQty(1000);
    setMarginPct(18);
    setFobOverride('');
    setCurrency('INR');
    setNotes('');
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
      setError(json.error || 'Failed to approve costing sheet.');
      return;
    }
    setNotice('Costing sheet approved.');
    await load();
    if (viewingSheet && viewingSheet.id === id) {
      const updated = await res.json().catch(() => null);
      if (updated) setViewingSheet(updated);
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
              {sheets.map((s) => (
                <tr key={s.id} className="hover:bg-slate-50/70">
                  <td className="px-4 py-3">
                    <div className="font-mono text-xs font-semibold text-[#0F223D]">
                      {s.styleNumber} · Rev {s.versionNo}
                    </div>
                    <div className="text-xs text-slate-500">{formatNumber(s.orderQty)} pcs</div>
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
                  <td className="px-4 py-3 text-right font-mono text-xs tabular-nums">{formatCurrency(s.orderTotalValue, s.currency)}</td>
                  <td className="px-4 py-3"><StatusText status={s.status} /></td>
                  <td className="px-4 py-3 text-right whitespace-nowrap">
                    <RowActionButtons
                      label={`costing ${s.styleNumber} Rev ${s.versionNo}`}
                      onView={() => setViewingSheet(s)}
                      onEdit={canEdit ? () => openEdit(s) : undefined}
                      onDelete={canDelete ? () => setDeleteTarget(s) : undefined}
                      extra={
                        <>
                          {canApprove && s.status !== 'Approved' && (
                            <button
                              type="button"
                              onClick={() => void approveSheet(s.id)}
                              title="Approve costing"
                              aria-label={`Approve ${s.styleNumber}`}
                              className="p-1.5 rounded-md border border-slate-200 text-emerald-700 hover:bg-emerald-50 hover:border-emerald-300 transition-colors cursor-pointer"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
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
              ))}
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
            <FormField label="Linked Order">
              <select
                className={selectClass}
                value={orderId}
                onChange={(e) => {
                  const id = e.target.value;
                  setOrderId(id);
                  const found = orders.find((o) => String(o.id) === id);
                  if (found) {
                    setStyleNumber(found.styleNumber);
                    setOrderQty(found.orderQty);
                  }
                }}
              >
                <option value="">Standalone style</option>
                {orders.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.orderNo} · {o.styleNumber}
                  </option>
                ))}
              </select>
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

          {/* A. Fabric */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-semibold text-[#0F223D]">A. Fabric Costing</span>
              <button
                type="button"
                onClick={() =>
                  setFabricRows([
                    ...fabricRows,
                    { fabricType: '', composition: '', gsm: 180, width: '', consumption: 0, wastagePct: 0, rate: 0 },
                  ])
                }
                className="text-xs text-[#0F766E] font-medium cursor-pointer"
              >
                + Add fabric
              </button>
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
              <DetailGrid
                items={[
                  { label: 'Style / Revision', value: `${viewingSheet.styleNumber} · Rev ${viewingSheet.versionNo}`, mono: true },
                  { label: 'Status', value: <StatusText status={viewingSheet.status} /> },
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
                {canApprove && viewingSheet.status !== 'Approved' && (
                  <button type="button" onClick={() => void approveSheet(viewingSheet.id)} className={btnTeal}>
                    <CheckCircle2 className="w-3.5 h-3.5" /> Approve
                  </button>
                )}
                {canEdit && (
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

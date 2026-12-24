import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  FileDown,
  FileText,
  Loader2,
  Pencil,
  Plus,
  Search,
  Trash2,
  UploadCloud,
  UserPlus,
} from 'lucide-react';
import { authFetch } from '../../lib/firebase.ts';
import {
  CURRENCIES,
  formatCurrency,
  formatNumber,
  ORDER_STATUSES,
} from '../../lib/erp-constants.ts';
import { exportOrderSheetPdf, exportToCsv } from '../../lib/export-utils.ts';
import {
  btnDanger,
  btnPrimary,
  btnSecondary,
  DetailGrid,
  FormField,
  inputClass,
  Modal,
  PageHeader,
  RowActionButtons,
  selectClass,
  StatusText,
  textareaClass,
} from '../ui/Primitives.tsx';

interface OrderItem {
  styleNumber: string;
  colour: string;
  size: string;
  qty: number;
  unitPrice: number;
}

interface OrderRow {
  id: number;
  orderNo: string;
  buyerId: number;
  buyerName: string;
  buyerPoNumber: string;
  styleNumber: string;
  description: string;
  category: string;
  fabricComposition: string;
  gsm: number;
  colour: string;
  sizeRatio: string;
  orderQty: number;
  unitPrice: number;
  currency: string;
  deliveryDate: string;
  shipmentDate: string;
  status: string;
  merchandiserName: string;
  notes: string;
  items: OrderItem[];
}

interface BuyerSummary {
  id: number;
  companyName: string;
  currency: string;
}

interface NewBuyerDraft {
  companyName: string;
  contactPerson: string;
  email: string;
  phone: string;
  country: string;
  billingAddress: string;
  paymentTerms: string;
  currency: string;
}

interface ExtractedOrderMeta {
  fileName: string;
  ocrDocId: number | null;
  confidenceScore: number;
  warnings: string[];
  matchedBuyerName?: string;
}

const EMPTY_BUYER_DRAFT: NewBuyerDraft = {
  companyName: '',
  contactPerson: '',
  email: '',
  phone: '',
  country: '',
  billingAddress: '',
  paymentTerms: 'Net 30 Days',
  currency: 'USD',
};

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Could not read the selected file.'));
    reader.readAsDataURL(file);
  });
}

export function OrdersView({
  canCreate,
  canEdit,
  canDelete,
}: {
  canCreate: boolean;
  canEdit: boolean;
  canDelete: boolean;
}) {
  const [orders, setOrders] = useState<OrderRow[]>([]);
  const [buyers, setBuyers] = useState<BuyerSummary[]>([]);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('All');

  const [modalOpen, setModalOpen] = useState(false);
  const [editingOrderId, setEditingOrderId] = useState<number | null>(null);
  const [editingOrderNo, setEditingOrderNo] = useState('');
  const [form, setForm] = useState<Partial<OrderRow>>({});
  const [items, setItems] = useState<OrderItem[]>([]);

  const [createNewBuyer, setCreateNewBuyer] = useState(false);
  const [buyerDraft, setBuyerDraft] = useState<NewBuyerDraft>(EMPTY_BUYER_DRAFT);
  const [extractMeta, setExtractMeta] = useState<ExtractedOrderMeta | null>(null);

  const [extracting, setExtracting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [viewingOrder, setViewingOrder] = useState<OrderRow | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<OrderRow | null>(null);
  const [deleteLinkedWarning, setDeleteLinkedWarning] = useState<string>('');
  const [deleting, setDeleting] = useState(false);

  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [modalError, setModalError] = useState('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  async function load() {
    const [oRes, bRes] = await Promise.all([authFetch('/api/orders'), authFetch('/api/buyers')]);
    if (oRes.ok) setOrders(await oRes.json());
    if (bRes.ok) setBuyers(await bRes.json());
  }

  useEffect(() => {
    void load();
  }, []);

  function resetModalState() {
    setEditingOrderId(null);
    setEditingOrderNo('');
    setCreateNewBuyer(false);
    setBuyerDraft(EMPTY_BUYER_DRAFT);
    setExtractMeta(null);
    setModalError('');
  }

  function openNew() {
    resetModalState();
    setForm({
      buyerId: buyers[0]?.id,
      currency: buyers[0]?.currency || 'USD',
      gsm: 180,
      category: 'T-Shirt',
      status: 'Confirmed',
      sizeRatio: 'S:1 M:2 L:2 XL:1',
      orderQty: 2000,
      unitPrice: 5.0,
    });
    setItems([{ styleNumber: '', colour: 'Navy Blue', size: 'M', qty: 1000, unitPrice: 5.0 }]);
    setModalOpen(true);
  }

  function openEdit(order: OrderRow) {
    resetModalState();
    setEditingOrderId(order.id);
    setEditingOrderNo(order.orderNo);
    setForm({
      buyerId: order.buyerId,
      buyerPoNumber: order.buyerPoNumber,
      styleNumber: order.styleNumber,
      description: order.description,
      category: order.category,
      fabricComposition: order.fabricComposition,
      gsm: order.gsm,
      colour: order.colour,
      sizeRatio: order.sizeRatio,
      orderQty: order.orderQty,
      unitPrice: order.unitPrice,
      currency: order.currency,
      deliveryDate: order.deliveryDate,
      shipmentDate: order.shipmentDate,
      status: order.status,
      merchandiserName: order.merchandiserName,
      notes: order.notes,
    });
    setItems(
      order.items.length > 0
        ? order.items.map((it) => ({ ...it }))
        : [
            {
              styleNumber: order.styleNumber,
              colour: order.colour,
              size: 'M',
              qty: order.orderQty,
              unitPrice: order.unitPrice,
            },
          ],
    );
    setModalOpen(true);
  }

  async function handlePdfUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    const allowed = ['application/pdf', 'image/png', 'image/jpeg', 'image/webp'];
    const mimeType = file.type || (file.name.toLowerCase().endsWith('.pdf') ? 'application/pdf' : '');
    if (!allowed.includes(mimeType)) {
      setError('Please upload a PDF, PNG, JPG, or WEBP buyer order sheet.');
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setError('File is too large. Please upload a PDF or image under 10 MB.');
      return;
    }

    setError('');
    setSuccessMsg('');
    setExtracting(true);
    try {
      const dataUrl = await readFileAsDataUrl(file);
      const res = await authFetch('/api/orders/extract-pdf', {
        method: 'POST',
        body: JSON.stringify({
          fileName: file.name,
          mimeType,
          fileDataBase64: dataUrl,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(json.error || `Could not extract details from the buyer order sheet (HTTP ${res.status}).`);
        return;
      }

      const ext = json.extracted ?? {};
      const matchedBuyerId: number | null = json.matchedBuyerId ?? null;
      const matchedBuyer = matchedBuyerId ? buyers.find((b) => b.id === matchedBuyerId) : undefined;
      const detectedCurrency =
        ext.currency && (CURRENCIES as readonly string[]).includes(String(ext.currency).toUpperCase())
          ? String(ext.currency).toUpperCase()
          : matchedBuyer?.currency || 'USD';

      const parsedItems: OrderItem[] = Array.isArray(ext.items)
        ? ext.items.map((it: Partial<OrderItem>) => ({
            styleNumber: it.styleNumber || ext.styleNumber || '',
            colour: it.colour || ext.colour || '',
            size: it.size || 'M',
            qty: Number(it.qty || 0),
            unitPrice: Number(it.unitPrice || ext.unitPrice || 0),
          }))
        : [];
      const sumItemQty = parsedItems.reduce((s, it) => s + Number(it.qty || 0), 0);

      resetModalState();
      setExtractMeta({
        fileName: file.name,
        ocrDocId: json.ocrDocId ?? null,
        confidenceScore: Number(ext.confidenceScore || 0),
        warnings: Array.isArray(ext.warnings) ? ext.warnings : [],
        matchedBuyerName: matchedBuyer?.companyName,
      });

      const hasNewBuyerName = Boolean(ext.buyerName?.trim()) && !matchedBuyerId;
      setCreateNewBuyer(hasNewBuyerName);
      setBuyerDraft({
        companyName: ext.buyerName || '',
        contactPerson: ext.buyerContact || '',
        email: ext.buyerEmail || '',
        phone: ext.buyerPhone || '',
        country: ext.buyerCountry || '',
        billingAddress: ext.buyerAddress || '',
        paymentTerms: ext.paymentTerms || 'Net 30 Days',
        currency: detectedCurrency,
      });

      setForm({
        buyerId: matchedBuyerId ?? buyers[0]?.id,
        buyerPoNumber: ext.buyerPoNumber || '',
        styleNumber: ext.styleNumber || '',
        description: ext.description || '',
        category: ext.category || 'T-Shirt',
        fabricComposition: ext.fabricComposition || '',
        gsm: Number(ext.gsm || 180),
        colour: ext.colour || '',
        sizeRatio: ext.sizeRatio || 'S:1 M:2 L:2 XL:1',
        orderQty: Number(ext.orderQty || sumItemQty || 0),
        unitPrice: Number(ext.unitPrice || 0),
        currency: detectedCurrency,
        deliveryDate: ext.deliveryDate || '',
        shipmentDate: ext.shipmentDate || ext.deliveryDate || '',
        status: 'Confirmed',
        merchandiserName: ext.merchandiserName || '',
        notes: ext.notes || '',
      });

      setItems(
        parsedItems.length > 0
          ? parsedItems
          : [
              {
                styleNumber: ext.styleNumber || '',
                colour: ext.colour || '',
                size: 'M',
                qty: Number(ext.orderQty || 0),
                unitPrice: Number(ext.unitPrice || 0),
              },
            ],
      );
      setModalOpen(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to upload buyer order sheet.');
    } finally {
      setExtracting(false);
    }
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setModalError('');
    setError('');
    setSuccessMsg('');
    setSaving(true);
    try {
      let resolvedBuyerId = Number(form.buyerId || 0);

      if (!editingOrderId && createNewBuyer) {
        if (!buyerDraft.companyName.trim()) {
          setModalError('Buyer company name is required to create a new buyer.');
          return;
        }
        const bRes = await authFetch('/api/buyers', {
          method: 'POST',
          body: JSON.stringify({
            companyName: buyerDraft.companyName.trim(),
            contactPerson: buyerDraft.contactPerson.trim(),
            email: buyerDraft.email.trim(),
            phone: buyerDraft.phone.trim(),
            country: buyerDraft.country.trim() || 'India',
            billingAddress: buyerDraft.billingAddress.trim(),
            shippingAddress: buyerDraft.billingAddress.trim(),
            paymentTerms: buyerDraft.paymentTerms.trim() || 'Net 30 Days',
            currency: buyerDraft.currency || form.currency || 'USD',
          }),
        });
        const bJson = await bRes.json();
        if (!bRes.ok) {
          setModalError(bJson.error || 'Could not create buyer from PDF details.');
          return;
        }
        resolvedBuyerId = Number(bJson.id);
      }

      if (!resolvedBuyerId) {
        setModalError('Please select a buyer or create a new buyer from the PDF details.');
        return;
      }

      const totalFromItems = items.reduce((s, it) => s + Number(it.qty || 0), 0);
      const payload = {
        ...form,
        buyerId: resolvedBuyerId,
        orderQty: Number(form.orderQty) || totalFromItems,
        items: items.filter((it) => Number(it.qty) > 0),
        ocrDocId: !editingOrderId ? extractMeta?.ocrDocId ?? undefined : undefined,
      };

      const res = await authFetch(
        editingOrderId ? `/api/orders/${editingOrderId}` : '/api/orders',
        {
          method: editingOrderId ? 'PUT' : 'POST',
          body: JSON.stringify(payload),
        },
      );
      const json = await res.json();
      if (!res.ok) {
        setModalError(json.error || `Failed to ${editingOrderId ? 'update' : 'create'} order.`);
        return;
      }

      setModalOpen(false);
      setSuccessMsg(
        editingOrderId
          ? `Order ${editingOrderNo} updated successfully.`
          : `Order ${json.orderNo || ''} created${extractMeta ? ' from PDF order sheet' : ''}.`,
      );
      await load();
    } catch (err) {
      setModalError(err instanceof Error ? err.message : 'Unable to save order.');
    } finally {
      setSaving(false);
    }
  }

  async function updateStatus(order: OrderRow, nextStatus: string) {
    setError('');
    const res = await authFetch(`/api/orders/${order.id}`, {
      method: 'PUT',
      body: JSON.stringify({ ...order, status: nextStatus }),
    });
    if (!res.ok) {
      const j = await res.json().catch(() => ({}));
      setError(j.error || 'Failed to update order status.');
      return;
    }
    await load();
  }

  async function confirmDelete(force = false) {
    if (!deleteTarget) return;
    setDeleting(true);
    setError('');
    setSuccessMsg('');
    try {
      const url = force
        ? `/api/orders/${deleteTarget.id}?force=true`
        : `/api/orders/${deleteTarget.id}`;
      const res = await authFetch(url, {
        method: 'DELETE',
      });
      const json = await res.json().catch(() => ({}));
      if (res.status === 409 && json.requiresForce && !force) {
        setDeleteLinkedWarning(
          json.error ||
            'This order has linked production, quality, or shipment records. Confirm below to delete them together.',
        );
        return;
      }
      if (!res.ok) {
        setError(json.error || 'Cannot delete this order.');
        setDeleteTarget(null);
        setDeleteLinkedWarning('');
        return;
      }
      const deletedNo = deleteTarget.orderNo;
      setDeleteTarget(null);
      setDeleteLinkedWarning('');
      setSuccessMsg(
        force
          ? `Order ${deletedNo} and its linked records were deleted.`
          : `Order ${deletedNo} deleted.`,
      );
      await load();
    } finally {
      setDeleting(false);
    }
  }

  const filtered = orders.filter((o) => {
    if (statusFilter !== 'All' && o.status !== statusFilter) return false;
    const q = search.toLowerCase();
    return (
      o.orderNo.toLowerCase().includes(q) ||
      o.styleNumber.toLowerCase().includes(q) ||
      o.buyerName.toLowerCase().includes(q) ||
      o.buyerPoNumber.toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-5">
      <input
        ref={fileInputRef}
        type="file"
        accept=".pdf,application/pdf,image/png,image/jpeg,image/webp"
        className="hidden"
        onChange={handlePdfUpload}
      />

      <PageHeader
        title="Order Management"
        subtitle="Upload buyer order sheet PDFs to auto-fill buyer and style details, manage orders, and export PDF confirmations."
        actions={
          <>
            {canCreate && (
              <button
                type="button"
                disabled={extracting}
                onClick={() => fileInputRef.current?.click()}
                className={`${btnSecondary} border-[#0F766E]/40 text-[#0F766E] hover:bg-teal-50 whitespace-nowrap shrink-0`}
              >
                {extracting ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" /> Reading PDF...
                  </>
                ) : (
                  <>
                    <UploadCloud className="w-3.5 h-3.5" /> Import Order Sheet PDF
                  </>
                )}
              </button>
            )}
            <button
              type="button"
              onClick={() =>
                exportToCsv(
                  'ayngaran-orders',
                  filtered.map(({ items: _i, ...rest }) => rest) as Array<Record<string, unknown>>,
                )
              }
              className={`${btnSecondary} whitespace-nowrap shrink-0`}
            >
              <FileDown className="w-3.5 h-3.5" /> CSV
            </button>
            {canCreate && (
              <button
                type="button"
                onClick={openNew}
                className={`${btnPrimary} whitespace-nowrap shrink-0`}
              >
                <Plus className="w-3.5 h-3.5" /> New order
              </button>
            )}
          </>
        }
      />

      {error && (
        <div className="flex items-start justify-between gap-3 p-3 rounded-md bg-rose-50 border border-rose-200 text-xs text-rose-800">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 text-rose-600" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={() => setError('')}
            className="text-rose-600 hover:underline font-medium shrink-0 cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {successMsg && (
        <div className="flex items-center justify-between gap-3 p-3 rounded-md bg-teal-50 border border-teal-200 text-xs text-teal-900">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0 text-[#0F766E]" />
            <span>{successMsg}</span>
          </div>
          <button
            type="button"
            onClick={() => setSuccessMsg('')}
            className="text-[#0F766E] hover:underline font-medium shrink-0 cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[220px] max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search order no, buyer PO, style, buyer..."
            className={`${inputClass} pl-9`}
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className={`${selectClass} w-44`}
        >
          <option value="All">All statuses</option>
          {ORDER_STATUSES.map((st) => (
            <option key={st}>{st}</option>
          ))}
        </select>
      </div>

      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-xs font-medium text-slate-500 border-b border-slate-200">
              <tr>
                <th className="px-4 py-2.5 text-left">Order / PO</th>
                <th className="px-4 py-2.5 text-left">Buyer &amp; Style</th>
                <th className="px-4 py-2.5 text-left">Fabric Spec</th>
                <th className="px-4 py-2.5 text-right">Qty</th>
                <th className="px-4 py-2.5 text-right">Value</th>
                <th className="px-4 py-2.5 text-left">Shipment</th>
                <th className="px-4 py-2.5 text-left">Status</th>
                <th className="px-4 py-2.5 text-right whitespace-nowrap">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-10 text-center text-sm text-slate-500">
                    No orders found. Upload a buyer order sheet PDF or create a new order to get started.
                  </td>
                </tr>
              ) : (
                filtered.map((o) => (
                  <tr key={o.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3 whitespace-nowrap">
                      <div className="font-mono text-xs font-semibold text-[#0F223D]">{o.orderNo}</div>
                      <div className="text-xs text-slate-500">PO: {o.buyerPoNumber || '—'}</div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-medium text-slate-900">{o.buyerName}</div>
                      <div className="text-xs text-slate-500">
                        {o.styleNumber}
                        {o.description ? ` · ${o.description}` : ''}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600">
                      <div>{o.fabricComposition || '—'}</div>
                      <div>
                        {o.gsm} GSM{o.colour ? ` · ${o.colour}` : ''}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-xs whitespace-nowrap">
                      {formatNumber(o.orderQty)} pcs
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-xs font-medium whitespace-nowrap">
                      {formatCurrency(o.orderQty * o.unitPrice, o.currency)}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-slate-600 whitespace-nowrap">
                      {o.shipmentDate || o.deliveryDate || '—'}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      {canEdit ? (
                        <select
                          value={o.status}
                          onChange={(e) => updateStatus(o, e.target.value)}
                          className="text-xs font-medium bg-slate-50 border border-slate-200 rounded px-2 py-1 text-slate-800"
                        >
                          {ORDER_STATUSES.map((st) => (
                            <option key={st}>{st}</option>
                          ))}
                        </select>
                      ) : (
                        <StatusText status={o.status} />
                      )}
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <RowActionButtons
                        label={o.orderNo}
                        onView={() => setViewingOrder(o)}
                        onEdit={canEdit ? () => openEdit(o) : undefined}
                        onDelete={canDelete ? () => setDeleteTarget(o) : undefined}
                        extra={
                          <button
                            type="button"
                            onClick={() => exportOrderSheetPdf(o)}
                            title="Download Order Sheet PDF"
                            aria-label={`Download PDF for ${o.orderNo}`}
                            className="p-1.5 rounded-md border border-slate-200 text-[#0F766E] hover:bg-teal-50 hover:border-teal-300 transition-colors cursor-pointer"
                          >
                            <FileDown className="w-3.5 h-3.5" />
                          </button>
                        }
                      />
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      <Modal
        open={modalOpen}
        title={
          editingOrderId
            ? `Edit Order · ${editingOrderNo}`
            : extractMeta
              ? 'Review Extracted Buyer Order Sheet'
              : 'Create Production Order'
        }
        onClose={() => setModalOpen(false)}
        maxWidth="max-w-3xl"
      >
        <form onSubmit={handleSave} className="space-y-4">
          {extractMeta && (
            <div className="rounded-md border border-teal-200 bg-teal-50/70 p-3 space-y-1.5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 font-medium text-[#0F223D]">
                  <FileText className="w-4 h-4 text-[#0F766E] shrink-0" />
                  <span>Fetched from {extractMeta.fileName}</span>
                </div>
                <span className="font-mono tabular-nums text-[#0F766E] font-medium">
                  Confidence {Math.round(extractMeta.confidenceScore)}%
                </span>
              </div>
              <p className="text-slate-600">
                {extractMeta.matchedBuyerName
                  ? `Matched existing buyer: ${extractMeta.matchedBuyerName}. Verify all fields before saving.`
                  : 'Please verify the extracted buyer and order details below before saving to the database.'}
              </p>
              {extractMeta.warnings.length > 0 && (
                <ul className="list-disc list-inside text-amber-800 space-y-0.5 pt-1">
                  {extractMeta.warnings.map((w, i) => (
                    <li key={i}>{w}</li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {modalError && (
            <div className="p-2.5 rounded-md bg-rose-50 border border-rose-200 text-xs text-rose-800">
              {modalError}
            </div>
          )}

          {!editingOrderId && (
            <div className="rounded-md border border-slate-200 bg-slate-50/60 p-3.5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[#0F223D]">Buyer Details</span>
                <button
                  type="button"
                  onClick={() => setCreateNewBuyer((v) => !v)}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-[#0F766E] hover:underline cursor-pointer"
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  {createNewBuyer ? 'Select existing buyer instead' : 'Create new buyer from details'}
                </button>
              </div>

              {createNewBuyer ? (
                <div className="grid sm:grid-cols-3 gap-3">
                  <FormField label="Buyer Company Name" required>
                    <input
                      className={inputClass}
                      required
                      value={buyerDraft.companyName}
                      onChange={(e) => setBuyerDraft({ ...buyerDraft, companyName: e.target.value })}
                    />
                  </FormField>
                  <FormField label="Contact Person">
                    <input
                      className={inputClass}
                      value={buyerDraft.contactPerson}
                      onChange={(e) =>
                        setBuyerDraft({ ...buyerDraft, contactPerson: e.target.value })
                      }
                    />
                  </FormField>
                  <FormField label="Country">
                    <input
                      className={inputClass}
                      value={buyerDraft.country}
                      onChange={(e) => setBuyerDraft({ ...buyerDraft, country: e.target.value })}
                    />
                  </FormField>
                  <FormField label="Email">
                    <input
                      type="email"
                      className={inputClass}
                      value={buyerDraft.email}
                      onChange={(e) => setBuyerDraft({ ...buyerDraft, email: e.target.value })}
                    />
                  </FormField>
                  <FormField label="Phone">
                    <input
                      className={inputClass}
                      value={buyerDraft.phone}
                      onChange={(e) => setBuyerDraft({ ...buyerDraft, phone: e.target.value })}
                    />
                  </FormField>
                  <FormField label="Payment Terms">
                    <input
                      className={inputClass}
                      value={buyerDraft.paymentTerms}
                      onChange={(e) =>
                        setBuyerDraft({ ...buyerDraft, paymentTerms: e.target.value })
                      }
                    />
                  </FormField>
                  <FormField label="Billing / Shipping Address" className="sm:col-span-3">
                    <input
                      className={inputClass}
                      value={buyerDraft.billingAddress}
                      onChange={(e) =>
                        setBuyerDraft({ ...buyerDraft, billingAddress: e.target.value })
                      }
                    />
                  </FormField>
                </div>
              ) : (
                <FormField label="Existing Buyer" required>
                  <select
                    className={selectClass}
                    required
                    value={form.buyerId ?? ''}
                    onChange={(e) => {
                      const nextId = Number(e.target.value);
                      const picked = buyers.find((b) => b.id === nextId);
                      setForm({
                        ...form,
                        buyerId: nextId,
                        currency: form.currency || picked?.currency || 'USD',
                      });
                    }}
                  >
                    <option value="">Select buyer</option>
                    {buyers.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.companyName}
                      </option>
                    ))}
                  </select>
                </FormField>
              )}
            </div>
          )}

          <div className="grid sm:grid-cols-3 gap-3.5">
            {editingOrderId && (
              <FormField label="Buyer" required>
                <select
                  className={selectClass}
                  required
                  value={form.buyerId ?? ''}
                  onChange={(e) => setForm({ ...form, buyerId: Number(e.target.value) })}
                >
                  <option value="">Select buyer</option>
                  {buyers.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.companyName}
                    </option>
                  ))}
                </select>
              </FormField>
            )}
            <FormField label="Buyer PO Number">
              <input
                className={inputClass}
                value={form.buyerPoNumber ?? ''}
                onChange={(e) => setForm({ ...form, buyerPoNumber: e.target.value })}
              />
            </FormField>
            <FormField label="Style Number" required>
              <input
                className={inputClass}
                required
                value={form.styleNumber ?? ''}
                onChange={(e) => setForm({ ...form, styleNumber: e.target.value })}
              />
            </FormField>
            <FormField label="Order Status">
              <select
                className={selectClass}
                value={form.status ?? 'Confirmed'}
                onChange={(e) => setForm({ ...form, status: e.target.value })}
              >
                {ORDER_STATUSES.map((st) => (
                  <option key={st}>{st}</option>
                ))}
              </select>
            </FormField>
            <FormField label="Product Description" className="sm:col-span-2">
              <input
                className={inputClass}
                value={form.description ?? ''}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
              />
            </FormField>
            <FormField label="Garment Category">
              <input
                className={inputClass}
                value={form.category ?? 'T-Shirt'}
                onChange={(e) => setForm({ ...form, category: e.target.value })}
              />
            </FormField>
            <FormField label="Fabric Composition">
              <input
                className={inputClass}
                value={form.fabricComposition ?? ''}
                onChange={(e) => setForm({ ...form, fabricComposition: e.target.value })}
              />
            </FormField>
            <FormField label="GSM">
              <input
                type="number"
                className={inputClass}
                value={form.gsm ?? 180}
                onChange={(e) => setForm({ ...form, gsm: Number(e.target.value) })}
              />
            </FormField>
            <FormField label="Colour(s)">
              <input
                className={inputClass}
                value={form.colour ?? ''}
                onChange={(e) => setForm({ ...form, colour: e.target.value })}
              />
            </FormField>
            <FormField label="Size Ratio">
              <input
                className={inputClass}
                value={form.sizeRatio ?? ''}
                onChange={(e) => setForm({ ...form, sizeRatio: e.target.value })}
              />
            </FormField>
            <FormField label="Order Qty (pcs)" required>
              <input
                type="number"
                required
                className={inputClass}
                value={form.orderQty ?? 0}
                onChange={(e) => setForm({ ...form, orderQty: Number(e.target.value) })}
              />
            </FormField>
            <FormField label="Unit Price">
              <div className="flex gap-1.5">
                <select
                  className={`${selectClass} w-24`}
                  value={form.currency ?? 'USD'}
                  onChange={(e) => {
                    const c = e.target.value;
                    setForm({ ...form, currency: c });
                    if (createNewBuyer) setBuyerDraft({ ...buyerDraft, currency: c });
                  }}
                >
                  {CURRENCIES.map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
                <input
                  type="number"
                  step="0.01"
                  className={inputClass}
                  value={form.unitPrice ?? 0}
                  onChange={(e) => setForm({ ...form, unitPrice: Number(e.target.value) })}
                />
              </div>
            </FormField>
            <FormField label="Delivery Date">
              <input
                type="date"
                className={inputClass}
                value={form.deliveryDate ?? ''}
                onChange={(e) => setForm({ ...form, deliveryDate: e.target.value })}
              />
            </FormField>
            <FormField label="Shipment Date">
              <input
                type="date"
                className={inputClass}
                value={form.shipmentDate ?? ''}
                onChange={(e) => setForm({ ...form, shipmentDate: e.target.value })}
              />
            </FormField>
            <FormField label="Assigned Merchandiser">
              <input
                className={inputClass}
                value={form.merchandiserName ?? ''}
                onChange={(e) => setForm({ ...form, merchandiserName: e.target.value })}
              />
            </FormField>
          </div>

          <div className="border-t border-slate-200 pt-4">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-semibold text-[#0F223D]">
                Multi-Colour &amp; Size Breakdown
              </span>
              <button
                type="button"
                onClick={() =>
                  setItems([
                    ...items,
                    {
                      styleNumber: form.styleNumber || '',
                      colour: form.colour || '',
                      size: 'L',
                      qty: 0,
                      unitPrice: form.unitPrice || 0,
                    },
                  ])
                }
                className="text-xs font-medium text-[#0F766E] hover:underline cursor-pointer"
              >
                + Add row
              </button>
            </div>
            <div className="space-y-2">
              {items.map((it, idx) => (
                <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                  <input
                    className={`${inputClass} col-span-4`}
                    placeholder="Colour"
                    value={it.colour}
                    onChange={(e) =>
                      setItems(items.map((x, i) => (i === idx ? { ...x, colour: e.target.value } : x)))
                    }
                  />
                  <input
                    className={`${inputClass} col-span-2`}
                    placeholder="Size"
                    value={it.size}
                    onChange={(e) =>
                      setItems(items.map((x, i) => (i === idx ? { ...x, size: e.target.value } : x)))
                    }
                  />
                  <input
                    type="number"
                    className={`${inputClass} col-span-3`}
                    placeholder="Qty"
                    value={it.qty}
                    onChange={(e) =>
                      setItems(
                        items.map((x, i) => (i === idx ? { ...x, qty: Number(e.target.value) } : x)),
                      )
                    }
                  />
                  <input
                    type="number"
                    step="0.01"
                    className={`${inputClass} col-span-2`}
                    placeholder="Price"
                    value={it.unitPrice}
                    onChange={(e) =>
                      setItems(
                        items.map((x, i) =>
                          i === idx ? { ...x, unitPrice: Number(e.target.value) } : x,
                        ),
                      )
                    }
                  />
                  <button
                    type="button"
                    onClick={() => setItems(items.filter((_, i) => i !== idx))}
                    title="Remove row"
                    className="col-span-1 p-1.5 text-slate-400 hover:text-rose-600 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>

          <FormField label="Production Notes">
            <textarea
              rows={2}
              className={textareaClass}
              value={form.notes ?? ''}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
            />
          </FormField>

          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setModalOpen(false)} className={btnSecondary}>
              Cancel
            </button>
            <button type="submit" disabled={saving} className={btnPrimary}>
              {saving ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" /> Saving...
                </>
              ) : editingOrderId ? (
                'Save changes'
              ) : (
                'Create order'
              )}
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(deleteTarget)}
        title="Delete Order"
        onClose={() => {
          setDeleteTarget(null);
          setDeleteLinkedWarning('');
        }}
        maxWidth="max-w-md"
      >
        <div className="space-y-4">
          <p className="text-sm text-slate-600">
            Are you sure you want to permanently delete order{' '}
            <span className="font-mono font-semibold text-[#0F223D]">
              {deleteTarget?.orderNo}
            </span>{' '}
            ({deleteTarget?.buyerName} · {deleteTarget?.styleNumber})?
          </p>
          {deleteLinkedWarning ? (
            <div className="flex items-start gap-2.5 p-3 rounded-md bg-amber-50 border border-amber-200 text-xs text-amber-900">
              <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600 mt-0.5" />
              <div className="space-y-1">
                <p className="font-medium">Linked records detected</p>
                <p>{deleteLinkedWarning}</p>
              </div>
            </div>
          ) : (
            <p className="text-xs text-slate-500">
              If this order is linked to production logs, quality inspections, or shipments, you will be asked to confirm removing those records too. Costing sheets, samples, POs, and finance entries will remain intact.
            </p>
          )}
          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              disabled={deleting}
              onClick={() => {
                setDeleteTarget(null);
                setDeleteLinkedWarning('');
              }}
              className={btnSecondary}
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={deleting}
              onClick={() => confirmDelete(Boolean(deleteLinkedWarning))}
              className={btnDanger}
            >
              {deleting ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" /> Deleting...
                </>
              ) : (
                <>
                  <Trash2 className="w-3.5 h-3.5" />
                  {deleteLinkedWarning ? 'Delete order & linked records' : 'Delete order'}
                </>
              )}
            </button>
          </div>
        </div>
      </Modal>

      <Modal
        open={Boolean(viewingOrder)}
        title={viewingOrder ? `Order Details — ${viewingOrder.orderNo}` : 'Order Details'}
        onClose={() => setViewingOrder(null)}
        maxWidth="max-w-2xl"
      >
        {viewingOrder && (
          <div className="space-y-5">
            <DetailGrid
              items={[
                { label: 'Internal Order No', value: viewingOrder.orderNo, mono: true },
                { label: 'Status', value: <StatusText status={viewingOrder.status} /> },
                { label: 'Buyer', value: viewingOrder.buyerName },
                { label: 'Buyer PO Number', value: viewingOrder.buyerPoNumber, mono: true },
                { label: 'Style Number', value: viewingOrder.styleNumber, mono: true },
                { label: 'Category', value: viewingOrder.category },
                { label: 'Product Description', value: viewingOrder.description, span: true },
                { label: 'Fabric Composition', value: viewingOrder.fabricComposition },
                { label: 'GSM', value: `${viewingOrder.gsm} GSM`, mono: true },
                { label: 'Colour(s)', value: viewingOrder.colour },
                { label: 'Size Ratio', value: viewingOrder.sizeRatio, mono: true },
                { label: 'Order Qty', value: `${formatNumber(viewingOrder.orderQty)} pcs`, mono: true },
                { label: 'Unit Price', value: formatCurrency(viewingOrder.unitPrice, viewingOrder.currency), mono: true },
                { label: 'Order Value', value: formatCurrency(viewingOrder.orderQty * viewingOrder.unitPrice, viewingOrder.currency), mono: true },
                { label: 'Delivery Date', value: viewingOrder.deliveryDate, mono: true },
                { label: 'Shipment Date', value: viewingOrder.shipmentDate, mono: true },
                { label: 'Merchandiser', value: viewingOrder.merchandiserName },
                { label: 'Notes', value: viewingOrder.notes, span: true },
              ]}
            />
            {viewingOrder.items.length > 0 && (
              <div>
                <div className="text-xs font-semibold text-[#0F223D] mb-2">Colour &amp; Size Breakdown</div>
                <div className="border border-slate-200 rounded-md overflow-hidden">
                  <table className="w-full text-xs">
                    <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
                      <tr>
                        <th className="px-3 py-1.5 text-left">Colour</th>
                        <th className="px-3 py-1.5 text-left">Size</th>
                        <th className="px-3 py-1.5 text-right">Qty</th>
                        <th className="px-3 py-1.5 text-right">Unit Price</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {viewingOrder.items.map((it, idx) => (
                        <tr key={idx}>
                          <td className="px-3 py-1.5">{it.colour || '—'}</td>
                          <td className="px-3 py-1.5 font-mono">{it.size}</td>
                          <td className="px-3 py-1.5 text-right font-mono">{formatNumber(it.qty)}</td>
                          <td className="px-3 py-1.5 text-right font-mono">{formatCurrency(it.unitPrice, viewingOrder.currency)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
            <div className="flex flex-wrap justify-end gap-2 pt-3 border-t border-slate-200">
              <button type="button" onClick={() => exportOrderSheetPdf(viewingOrder)} className={btnSecondary}>
                <FileDown className="w-3.5 h-3.5" /> Download PDF
              </button>
              {canEdit && (
                <button
                  type="button"
                  onClick={() => {
                    const o = viewingOrder;
                    setViewingOrder(null);
                    openEdit(o);
                  }}
                  className={btnPrimary}
                >
                  <Pencil className="w-3.5 h-3.5" /> Edit order
                </button>
              )}
              <button type="button" onClick={() => setViewingOrder(null)} className={btnSecondary}>
                Close
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}

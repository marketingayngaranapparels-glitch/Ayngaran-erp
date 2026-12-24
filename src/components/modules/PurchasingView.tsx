import React, { useEffect, useState } from 'react';
import {
  Plus,
  FileDown,
  Eye,
  Trash2,
  Copy,
  Pencil,
  Layers,
  Tag,
  Package,
  Palette,
} from 'lucide-react';
import { authFetch } from '../../lib/firebase.ts';
import {
  CURRENCIES,
  formatCurrency,
  formatNumber,
  PURCHASE_STATUSES,
  safeJsonParse,
} from '../../lib/erp-constants.ts';
import { PO_TEMPLATES, PO_UNITS, type PoLineItem, type PoTemplate } from '../../lib/po-templates.ts';
import { exportPurchaseOrderPdf } from '../../lib/export-utils.ts';
import {
  btnPrimary,
  btnSecondary,
  btnTeal,
  ConfirmDeleteModal,
  FormField,
  inputClass,
  Modal,
  PageHeader,
  selectClass,
  StatusText,
  textareaClass,
} from '../ui/Primitives.tsx';

interface PoRow {
  id: number;
  poNumber: string;
  prNumber: string;
  department: string;
  orderId: number | null;
  orderNo: string;
  styleNumber?: string;
  supplierId: number;
  supplierName: string;
  supplierAddress?: string;
  supplierCity?: string;
  supplierGst?: string;
  supplierContact?: string;
  supplierPhone?: string;
  supplierEmail?: string;
  supplierPaymentTerms?: string;
  category: string;
  itemsJson: string;
  subtotal: number;
  taxPct: number;
  taxAmount: number;
  totalAmount: number;
  currency: string;
  status: string;
  expectedDelivery: string;
  grnNumber: string;
  invoiceNumber: string;
  approvedBy?: string;
  notes: string;
  createdAt?: string;
}

interface InventoryOption {
  id: number;
  itemCode: string;
  itemName: string;
  category: string;
  composition: string;
  gsm: number;
  colour: string;
  unit: string;
  unitRate: number;
}

const GROUP_ICONS: Record<PoTemplate['group'], React.FC<{ className?: string }>> = {
  Fabric: Layers,
  Trims: Tag,
  Packing: Package,
  'Job Work': Palette,
};

function emptyRow(unit = 'kg'): PoLineItem {
  return { item: '', spec: '', colour: '', hsn: '', qty: 0, unit, rate: 0, amount: 0 };
}

export function PurchasingView({
  canCreate,
  canEdit,
  canDelete,
}: {
  canCreate: boolean;
  canEdit: boolean;
  canDelete: boolean;
}) {
  const [pos, setPos] = useState<PoRow[]>([]);
  const [suppliers, setSuppliers] = useState<Array<{ id: number; companyName: string; category: string }>>([]);
  const [orders, setOrders] = useState<Array<{ id: number; orderNo: string; styleNumber: string }>>([]);
  const [inventory, setInventory] = useState<InventoryOption[]>([]);

  const [tplGroup, setTplGroup] = useState<'All' | PoTemplate['group']>('All');
  const [modalOpen, setModalOpen] = useState(false);
  const [previewPo, setPreviewPo] = useState<PoRow | null>(null);
  const [editingPoId, setEditingPoId] = useState<number | null>(null);
  const [activeTemplateId, setActiveTemplateId] = useState<string>('');
  const [error, setError] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<PoRow | null>(null);
  const [deleting, setDeleting] = useState(false);

  const [form, setForm] = useState({
    department: 'Fabric',
    category: 'Raw Fabric',
    supplierId: '',
    orderId: '',
    currency: 'INR',
    taxPct: 5,
    expectedDelivery: '',
    status: 'Requisition',
    grnNumber: '',
    invoiceNumber: '',
    notes: '',
  });
  const [lineItems, setLineItems] = useState<PoLineItem[]>([emptyRow('kg')]);

  async function load() {
    const [pRes, sRes, oRes, iRes] = await Promise.all([
      authFetch('/api/purchasing'),
      authFetch('/api/suppliers'),
      authFetch('/api/orders'),
      authFetch('/api/inventory'),
    ]);
    if (pRes.ok) setPos(await pRes.json());
    if (sRes.ok) setSuppliers(await sRes.json());
    if (oRes.ok) setOrders(await oRes.json());
    if (iRes.ok) {
      const invJson = await iRes.json();
      setInventory(invJson.items ?? []);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  function applyTemplate(tpl: PoTemplate) {
    setActiveTemplateId(tpl.id);
    const matchingSupplier = suppliers.find(
      (s) =>
        s.category.toLowerCase() === tpl.department.toLowerCase() ||
        (tpl.group === 'Packing' && s.category === 'Packing'),
    );
    setForm((prev) => ({
      ...prev,
      department: tpl.department,
      category: tpl.category,
      taxPct: tpl.defaultTaxPct,
      notes: tpl.defaultTerms,
      supplierId: prev.supplierId || (matchingSupplier ? String(matchingSupplier.id) : ''),
    }));
    setLineItems(tpl.items.map((it) => ({ ...it })));
  }

  function openNewWithTemplate(tpl?: PoTemplate) {
    setEditingPoId(null);
    setError('');
    setForm({
      department: tpl?.department ?? 'Fabric',
      category: tpl?.category ?? 'Raw Fabric',
      supplierId: '',
      orderId: '',
      currency: 'INR',
      taxPct: tpl?.defaultTaxPct ?? 5,
      expectedDelivery: '',
      status: 'Requisition',
      grnNumber: '',
      invoiceNumber: '',
      notes: tpl?.defaultTerms ?? '',
    });
    if (tpl) {
      setActiveTemplateId(tpl.id);
      const matchingSupplier = suppliers.find(
        (s) =>
          s.category.toLowerCase() === tpl.department.toLowerCase() ||
          (tpl.group === 'Packing' && s.category === 'Packing'),
      );
      if (matchingSupplier) {
        setForm((prev) => ({ ...prev, supplierId: String(matchingSupplier.id) }));
      }
      setLineItems(tpl.items.map((it) => ({ ...it })));
    } else {
      setActiveTemplateId('');
      setLineItems([emptyRow('kg')]);
    }
    setModalOpen(true);
  }

  function openEditPo(po: PoRow, duplicate = false) {
    setEditingPoId(duplicate ? null : po.id);
    setActiveTemplateId('');
    setError('');
    setForm({
      department: po.department,
      category: po.category,
      supplierId: String(po.supplierId),
      orderId: po.orderId ? String(po.orderId) : '',
      currency: po.currency || 'INR',
      taxPct: po.taxPct,
      expectedDelivery: po.expectedDelivery || '',
      status: duplicate ? 'Requisition' : po.status,
      grnNumber: duplicate ? '' : po.grnNumber || '',
      invoiceNumber: duplicate ? '' : po.invoiceNumber || '',
      notes: po.notes || '',
    });
    const parsed = safeJsonParse<PoLineItem[]>(po.itemsJson, []);
    setLineItems(
      parsed.length > 0
        ? parsed.map((it) => ({
            item: it.item || '',
            spec: it.spec || '',
            colour: it.colour || '',
            hsn: it.hsn || '',
            qty: Number(it.qty || 0),
            unit: it.unit || 'pcs',
            rate: Number(it.rate || 0),
            amount: Number(it.amount || Number(it.qty || 0) * Number(it.rate || 0)),
          }))
        : [emptyRow(po.department === 'Fabric' ? 'kg' : 'pcs')],
    );
    setModalOpen(true);
  }

  function updateRow(idx: number, patch: Partial<PoLineItem>) {
    setLineItems((rows) =>
      rows.map((row, i) => {
        if (i !== idx) return row;
        const next = { ...row, ...patch };
        next.amount = Number((Number(next.qty || 0) * Number(next.rate || 0)).toFixed(2));
        return next;
      }),
    );
  }

  function addFromInventory(itemId: string) {
    const found = inventory.find((x) => String(x.id) === itemId);
    if (!found) return;
    const specParts = [found.composition, found.gsm > 0 ? `${found.gsm} GSM` : ''].filter(Boolean);
    setLineItems((prev) => [
      ...prev,
      {
        item: `${found.itemName} (${found.itemCode})`,
        spec: specParts.join(' · '),
        colour: found.colour || '',
        hsn: found.category === 'Raw Fabric' ? '6006' : '5807',
        qty: 0,
        unit: found.unit || 'kg',
        rate: found.unitRate || 0,
        amount: 0,
      },
    ]);
  }

  const subtotal = lineItems.reduce((s, r) => s + Number(r.qty || 0) * Number(r.rate || 0), 0);
  const taxAmount = (subtotal * Number(form.taxPct || 0)) / 100;
  const grandTotal = subtotal + taxAmount;

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    if (!form.supplierId) {
      setError('Please select a supplier.');
      return;
    }
    const validItems = lineItems.filter((it) => it.item.trim() !== '');
    if (!validItems.length) {
      setError('Please add at least one line item.');
      return;
    }
    const payload = {
      department: form.department,
      category: form.category,
      supplierId: Number(form.supplierId),
      orderId: form.orderId ? Number(form.orderId) : null,
      currency: form.currency,
      taxPct: Number(form.taxPct),
      expectedDelivery: form.expectedDelivery,
      status: form.status,
      grnNumber: form.grnNumber,
      invoiceNumber: form.invoiceNumber,
      notes: form.notes,
      items: validItems.map((it) => ({
        ...it,
        qty: Number(it.qty || 0),
        rate: Number(it.rate || 0),
        amount: Number((Number(it.qty || 0) * Number(it.rate || 0)).toFixed(2)),
      })),
    };
    const res = await authFetch(editingPoId ? `/api/purchasing/${editingPoId}` : '/api/purchasing', {
      method: editingPoId ? 'PUT' : 'POST',
      body: JSON.stringify(payload),
    });
    const json = await res.json();
    if (!res.ok) {
      setError(json.error || 'Failed to save purchase order.');
      return;
    }
    setModalOpen(false);
    await load();
  }

  async function advanceStatus(po: PoRow, nextStatus: string) {
    await authFetch(`/api/purchasing/${po.id}`, {
      method: 'PUT',
      body: JSON.stringify({ ...po, status: nextStatus }),
    });
    await load();
  }

  async function confirmDelete() {
    if (!deleteTarget) return;
    setDeleting(true);
    setError('');
    try {
      const res = await authFetch(`/api/purchasing/${deleteTarget.id}`, { method: 'DELETE' });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(json.error || 'Failed to delete purchase order.');
        setDeleteTarget(null);
        return;
      }
      setDeleteTarget(null);
      await load();
    } finally {
      setDeleting(false);
    }
  }

  function downloadPoPdf(po: PoRow) {
    exportPurchaseOrderPdf({
      ...po,
      items: safeJsonParse<PoLineItem[]>(po.itemsJson, []),
    });
  }

  const visibleTemplates =
    tplGroup === 'All' ? PO_TEMPLATES : PO_TEMPLATES.filter((t) => t.group === tplGroup);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Purchase Orders & Templates"
        subtitle="Create multi-line Purchase Orders for every fabric type, trim, accessory, packing material, and job-work process with print-ready PDF sheets."
        actions={
          canCreate ? (
            <button type="button" onClick={() => openNewWithTemplate()} className={btnPrimary}>
              <Plus className="w-3.5 h-3.5" /> Blank PO
            </button>
          ) : undefined
        }
      />

      {error && !modalOpen && (
        <div className="bg-red-50 border border-red-200 text-red-700 text-sm px-4 py-2.5 rounded-lg flex items-center justify-between gap-3">
          <span>{error}</span>
          <button
            type="button"
            onClick={() => setError('')}
            className="text-xs font-medium underline hover:text-red-900 cursor-pointer shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Ready-to-Use Fabric & Trims PO Templates */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-sm font-semibold text-[#0F223D]">
              Quick-Start PO Templates (Fabric & All Trims)
            </h2>
            <p className="text-xs text-slate-500">
              Select a template to pre-load garment specs, HSN codes, units, GST rate, and standard quality terms.
            </p>
          </div>
          <div className="flex items-center gap-1 p-1 bg-white border border-slate-200 rounded-md">
            {(['All', 'Fabric', 'Trims', 'Packing', 'Job Work'] as const).map((g) => (
              <button
                key={g}
                type="button"
                onClick={() => setTplGroup(g)}
                className={`px-3 py-1 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                  tplGroup === g
                    ? 'bg-[#0F223D] text-white'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {g}
              </button>
            ))}
          </div>
        </div>

        <div className="grid sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
          {visibleTemplates.map((tpl) => {
            const Icon = GROUP_ICONS[tpl.group];
            return (
              <button
                key={tpl.id}
                type="button"
                disabled={!canCreate}
                onClick={() => openNewWithTemplate(tpl)}
                className="text-left bg-white border border-slate-200 hover:border-[#0D9488] rounded-lg p-3.5 transition-colors cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed flex flex-col justify-between"
              >
                <div>
                  <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
                    <span className="inline-flex items-center gap-1.5 font-medium text-[#0F766E]">
                      <Icon className="w-3.5 h-3.5" />
                      {tpl.group}
                    </span>
                    <span className="font-mono text-[11px]">{tpl.items.length} items · {tpl.defaultTaxPct}% GST</span>
                  </div>
                  <div className="mt-2 font-display text-sm font-semibold text-[#0F223D]">
                    {tpl.name}
                  </div>
                  <div className="mt-1 text-xs text-slate-500 leading-snug">
                    {tpl.shortDesc}
                  </div>
                </div>
                <div className="mt-3 text-xs font-semibold text-[#0F223D]">
                  Use template →
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Purchase Orders Register */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
          <h2 className="font-display text-sm font-semibold text-[#0F223D]">
            Purchase Order Register
          </h2>
          <span className="text-xs text-slate-500">{pos.length} orders</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-xs font-medium text-slate-500 border-b border-slate-200">
              <tr>
                <th className="px-4 py-2.5 text-left">PO / PR</th>
                <th className="px-4 py-2.5 text-left">Supplier</th>
                <th className="px-4 py-2.5 text-left">Dept / Order</th>
                <th className="px-4 py-2.5 text-right">Subtotal</th>
                <th className="px-4 py-2.5 text-right">GST</th>
                <th className="px-4 py-2.5 text-right">Total</th>
                <th className="px-4 py-2.5 text-left">Status</th>
                <th className="px-4 py-2.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {pos.map((p) => (
                <tr key={p.id} className="hover:bg-slate-50/70">
                  <td className="px-4 py-3">
                    <div className="font-mono text-xs font-semibold text-[#0F223D]">{p.poNumber}</div>
                    <div className="font-mono text-xs text-slate-500">{p.prNumber}</div>
                  </td>
                  <td className="px-4 py-3">
                    <div className="font-medium text-slate-900">{p.supplierName}</div>
                    <div className="text-xs text-slate-500">
                      {safeJsonParse<PoLineItem[]>(p.itemsJson, []).length} line item(s)
                      {p.grnNumber ? ` · GRN ${p.grnNumber}` : ''}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-600">
                    <div>{p.department} · {p.category}</div>
                    <div className="font-mono text-slate-400">{p.orderNo}</div>
                  </td>
                  <td className="px-4 py-3 text-right font-mono text-xs tabular-nums">
                    {formatCurrency(p.subtotal, p.currency)}
                  </td>
                  <td className="px-4 py-3 text-right font-mono text-xs text-slate-500">
                    {p.taxPct}%
                  </td>
                  <td className="px-4 py-3 text-right font-mono text-xs font-semibold text-[#0F223D] tabular-nums">
                    {formatCurrency(p.totalAmount, p.currency)}
                  </td>
                  <td className="px-4 py-3">
                    {canEdit ? (
                      <select
                        value={p.status}
                        onChange={(e) => advanceStatus(p, e.target.value)}
                        className="text-xs font-medium bg-slate-50 border border-slate-200 rounded px-2 py-1"
                      >
                        {PURCHASE_STATUSES.map((s) => <option key={s}>{s}</option>)}
                      </select>
                    ) : (
                      <StatusText status={p.status} />
                    )}
                  </td>
                  <td className="px-4 py-3 text-right whitespace-nowrap">
                    <div className="inline-flex items-center justify-end gap-1.5">
                      <button
                        type="button"
                        onClick={() => setPreviewPo(p)}
                        className="p-1.5 rounded-md border border-slate-200 text-[#0F766E] hover:bg-teal-50 hover:border-teal-300 transition-colors cursor-pointer"
                        title="View & Print PO"
                        aria-label={`View ${p.poNumber}`}
                      >
                        <Eye className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => downloadPoPdf(p)}
                        className="p-1.5 rounded-md border border-slate-200 text-slate-600 hover:bg-slate-100 hover:border-slate-300 transition-colors cursor-pointer"
                        title="Download PDF"
                        aria-label={`Download PDF for ${p.poNumber}`}
                      >
                        <FileDown className="w-3.5 h-3.5" />
                      </button>
                      {canEdit && (
                        <button
                          type="button"
                          onClick={() => openEditPo(p, false)}
                          className="p-1.5 rounded-md border border-slate-200 text-[#0F223D] hover:bg-slate-100 hover:border-slate-300 transition-colors cursor-pointer"
                          title="Edit PO"
                          aria-label={`Edit ${p.poNumber}`}
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                      )}
                      {canCreate && (
                        <button
                          type="button"
                          onClick={() => openEditPo(p, true)}
                          className="p-1.5 rounded-md border border-slate-200 text-slate-500 hover:bg-slate-100 hover:border-slate-300 transition-colors cursor-pointer"
                          title="Duplicate PO"
                          aria-label={`Duplicate ${p.poNumber}`}
                        >
                          <Copy className="w-3.5 h-3.5" />
                        </button>
                      )}
                      {canDelete && (
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(p)}
                          className="p-1.5 rounded-md border border-slate-200 text-rose-600 hover:bg-rose-50 hover:border-rose-300 transition-colors cursor-pointer"
                          title="Delete PO"
                          aria-label={`Delete ${p.poNumber}`}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Multi-Line PO Builder Modal */}
      <Modal
        open={modalOpen}
        title={editingPoId ? 'Edit Purchase Order' : 'Create Purchase Order'}
        onClose={() => setModalOpen(false)}
        maxWidth="max-w-5xl"
      >
        <form onSubmit={handleSave} className="space-y-5">
          {error && (
            <div className="p-3 rounded-md bg-rose-50 border border-rose-200 text-xs text-rose-800">
              {error}
            </div>
          )}

          {/* Template Picker Bar */}
          {!editingPoId && (
            <div className="p-3 rounded-md bg-slate-50 border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <span className="text-xs font-medium text-slate-700">Load / switch template:</span>
              <select
                value={activeTemplateId}
                onChange={(e) => {
                  const found = PO_TEMPLATES.find((t) => t.id === e.target.value);
                  if (found) applyTemplate(found);
                }}
                className={`${selectClass} sm:w-80 h-8 text-xs`}
              >
                <option value="">Choose a Fabric or Trims template...</option>
                {(['Fabric', 'Trims', 'Packing', 'Job Work'] as const).map((group) => (
                  <optgroup key={group} label={group}>
                    {PO_TEMPLATES.filter((t) => t.group === group).map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name} ({t.defaultTaxPct}% GST)
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
            </div>
          )}

          {/* Header Fields */}
          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
            <FormField label="Supplier" required>
              <select className={selectClass} required value={form.supplierId} onChange={(e) => setForm({ ...form, supplierId: e.target.value })}>
                <option value="">Select supplier</option>
                {suppliers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.companyName} ({s.category})
                  </option>
                ))}
              </select>
            </FormField>
            <FormField label="Linked Order">
              <select className={selectClass} value={form.orderId} onChange={(e) => setForm({ ...form, orderId: e.target.value })}>
                <option value="">General Stock</option>
                {orders.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.orderNo} · {o.styleNumber}
                  </option>
                ))}
              </select>
            </FormField>
            <FormField label="Department">
              <select className={selectClass} value={form.department} onChange={(e) => setForm({ ...form, department: e.target.value })}>
                <option>Fabric</option>
                <option>Trims</option>
                <option>Packing</option>
                <option>Printing</option>
                <option>General</option>
              </select>
            </FormField>
            <FormField label="Category">
              <input className={inputClass} value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} />
            </FormField>
            <FormField label="Status">
              <select className={selectClass} value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>
                {PURCHASE_STATUSES.map((s) => <option key={s}>{s}</option>)}
              </select>
            </FormField>
            <FormField label="Expected Delivery">
              <input type="date" className={inputClass} value={form.expectedDelivery} onChange={(e) => setForm({ ...form, expectedDelivery: e.target.value })} />
            </FormField>
            <FormField label="Currency">
              <select className={selectClass} value={form.currency} onChange={(e) => setForm({ ...form, currency: e.target.value })}>
                {CURRENCIES.map((c) => <option key={c}>{c}</option>)}
              </select>
            </FormField>
            <FormField label="GST Tax %">
              <input type="number" step="0.5" min="0" className={inputClass} value={form.taxPct} onChange={(e) => setForm({ ...form, taxPct: Number(e.target.value) })} />
            </FormField>
          </div>

          {/* Line Items Builder */}
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[#0F223D]">
                PO Line Items ({lineItems.length})
              </span>
              <div className="flex flex-wrap items-center gap-2">
                {inventory.length > 0 && (
                  <select
                    defaultValue=""
                    onChange={(e) => {
                      addFromInventory(e.target.value);
                      e.target.value = '';
                    }}
                    className={`${selectClass} w-52 h-8 text-xs`}
                  >
                    <option value="">+ Pull from stock master</option>
                    {inventory.map((inv) => (
                      <option key={inv.id} value={inv.id}>
                        {inv.itemCode} — {inv.itemName}
                      </option>
                    ))}
                  </select>
                )}
                <button
                  type="button"
                  onClick={() => setLineItems((prev) => [...prev, emptyRow(form.department === 'Fabric' ? 'kg' : 'pcs')])}
                  className={btnSecondary}
                >
                  <Plus className="w-3.5 h-3.5" /> Add row
                </button>
              </div>
            </div>

            <div className="border border-slate-200 rounded-md overflow-x-auto">
              <table className="w-full text-xs min-w-[780px]">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 font-medium">
                  <tr>
                    <th className="px-2 py-2 text-left w-[24%]">Item Description</th>
                    <th className="px-2 py-2 text-left w-[18%]">Spec (GSM/Dia/Size)</th>
                    <th className="px-2 py-2 text-left w-[14%]">Colour / Shade</th>
                    <th className="px-2 py-2 text-left w-[8%]">HSN</th>
                    <th className="px-2 py-2 text-right w-[9%]">Qty</th>
                    <th className="px-2 py-2 text-left w-[9%]">Unit</th>
                    <th className="px-2 py-2 text-right w-[9%]">Rate</th>
                    <th className="px-2 py-2 text-right w-[9%]">Amount</th>
                    <th className="px-1 py-2 w-8"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {lineItems.map((row, idx) => (
                    <tr key={idx}>
                      <td className="p-1.5">
                        <input
                          className={`${inputClass} h-8 text-xs`}
                          placeholder="e.g. Single Jersey / Main Label"
                          value={row.item}
                          onChange={(e) => updateRow(idx, { item: e.target.value })}
                        />
                      </td>
                      <td className="p-1.5">
                        <input
                          className={`${inputClass} h-8 text-xs`}
                          placeholder="180 GSM / 60x20 mm"
                          value={row.spec}
                          onChange={(e) => updateRow(idx, { spec: e.target.value })}
                        />
                      </td>
                      <td className="p-1.5">
                        <input
                          className={`${inputClass} h-8 text-xs`}
                          placeholder="DTM / Navy"
                          value={row.colour}
                          onChange={(e) => updateRow(idx, { colour: e.target.value })}
                        />
                      </td>
                      <td className="p-1.5">
                        <input
                          className={`${inputClass} h-8 text-xs font-mono`}
                          placeholder="6006"
                          value={row.hsn}
                          onChange={(e) => updateRow(idx, { hsn: e.target.value })}
                        />
                      </td>
                      <td className="p-1.5">
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          className={`${inputClass} h-8 text-xs text-right font-mono`}
                          value={row.qty}
                          onChange={(e) => updateRow(idx, { qty: Number(e.target.value) })}
                        />
                      </td>
                      <td className="p-1.5">
                        <select
                          className={`${selectClass} h-8 text-xs px-1.5`}
                          value={row.unit}
                          onChange={(e) => updateRow(idx, { unit: e.target.value })}
                        >
                          {PO_UNITS.map((u) => <option key={u}>{u}</option>)}
                        </select>
                      </td>
                      <td className="p-1.5">
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          className={`${inputClass} h-8 text-xs text-right font-mono`}
                          value={row.rate}
                          onChange={(e) => updateRow(idx, { rate: Number(e.target.value) })}
                        />
                      </td>
                      <td className="p-2 text-right font-mono font-semibold text-[#0F223D] whitespace-nowrap">
                        {formatNumber(Number(row.qty || 0) * Number(row.rate || 0), 2)}
                      </td>
                      <td className="p-1 text-center">
                        <button
                          type="button"
                          onClick={() => setLineItems((prev) => prev.length > 1 ? prev.filter((_, i) => i !== idx) : prev)}
                          className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                          aria-label="Remove item"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Totals + Tracking */}
          <div className="grid md:grid-cols-12 gap-4 items-start">
            <div className="md:col-span-8 space-y-3">
              {editingPoId && (
                <div className="grid sm:grid-cols-2 gap-3">
                  <FormField label="GRN Number">
                    <input className={inputClass} value={form.grnNumber} onChange={(e) => setForm({ ...form, grnNumber: e.target.value })} />
                  </FormField>
                  <FormField label="Supplier Invoice Number">
                    <input className={inputClass} value={form.invoiceNumber} onChange={(e) => setForm({ ...form, invoiceNumber: e.target.value })} />
                  </FormField>
                </div>
              )}
              <FormField label="Terms & Quality Conditions (printed on PO PDF)">
                <textarea
                  rows={4}
                  className={`${textareaClass} text-xs leading-relaxed`}
                  value={form.notes}
                  onChange={(e) => setForm({ ...form, notes: e.target.value })}
                  placeholder="Tolerance, GSM/shrinkage test, shade band, packaging, delivery schedule..."
                />
              </FormField>
            </div>
            <div className="md:col-span-4 bg-slate-50 border border-slate-200 rounded-lg p-4 space-y-2 text-xs">
              <div className="flex justify-between">
                <span className="text-slate-600">Subtotal</span>
                <span className="font-mono font-medium">{formatCurrency(subtotal, form.currency)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-600">GST ({form.taxPct}%)</span>
                <span className="font-mono font-medium">{formatCurrency(taxAmount, form.currency)}</span>
              </div>
              <div className="pt-2 border-t border-slate-200 flex justify-between text-sm font-semibold text-[#0F223D]">
                <span>Grand Total</span>
                <span className="font-mono">{formatCurrency(grandTotal, form.currency)}</span>
              </div>
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
            <button type="button" onClick={() => setModalOpen(false)} className={btnSecondary}>
              Cancel
            </button>
            <button type="submit" className={btnTeal}>
              {editingPoId ? 'Update Purchase Order' : 'Save Purchase Order'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Print-Ready PO Preview Modal */}
      <Modal
        open={!!previewPo}
        title={`Purchase Order Preview — ${previewPo?.poNumber ?? ''}`}
        onClose={() => setPreviewPo(null)}
        maxWidth="max-w-4xl"
      >
        {previewPo && (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-200">
              <div className="text-xs text-slate-500">
                {previewPo.department} · {previewPo.category} · {previewPo.status}
              </div>
              <div className="flex gap-2">
                <button type="button" onClick={() => { openEditPo(previewPo, true); setPreviewPo(null); }} className={btnSecondary}>
                  <Copy className="w-3.5 h-3.5" /> Reuse as template
                </button>
                <button type="button" onClick={() => downloadPoPdf(previewPo)} className={btnPrimary}>
                  <FileDown className="w-3.5 h-3.5" /> Download PDF
                </button>
              </div>
            </div>

            <div className="border border-slate-300 rounded-lg overflow-hidden bg-white">
              <div className="bg-[#0F223D] text-white px-6 py-4 flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-center gap-3.5">
                  <img
                    src="/assets/aistudio/ayngaran_logo_1bf2023c.jpeg"
                    alt="Ayngaran Apparels logo"
                    className="w-11 h-11 rounded-full object-cover bg-white ring-1 ring-white/25 shrink-0"
                  />
                  <div>
                    <div className="font-display text-lg font-bold tracking-tight">AYNGARAN APPARELS</div>
                    <div className="text-xs text-slate-300">Tiruppur, Tamil Nadu, India · Garment Manufacturing ERP</div>
                  </div>
                </div>
                <div className="text-right">
                  <div className="text-xs font-semibold text-teal-300 uppercase">Purchase Order · {previewPo.department}</div>
                  <div className="font-mono text-base font-semibold">{previewPo.poNumber}</div>
                </div>
              </div>

              <div className="p-6 space-y-5 text-xs">
                <div className="grid sm:grid-cols-2 gap-6 pb-4 border-b border-slate-200">
                  <div>
                    <div className="font-semibold text-[#0F223D] mb-1">Vendor Details</div>
                    <div className="font-semibold text-slate-900 text-sm">{previewPo.supplierName}</div>
                    {(previewPo.supplierAddress || previewPo.supplierCity) && (
                      <div className="text-slate-600">{[previewPo.supplierAddress, previewPo.supplierCity].filter(Boolean).join(', ')}</div>
                    )}
                    {previewPo.supplierGst && <div className="font-mono text-slate-600 mt-0.5">GSTIN: {previewPo.supplierGst}</div>}
                    {previewPo.supplierContact && (
                      <div className="text-slate-600">{previewPo.supplierContact} {previewPo.supplierPhone ? `· ${previewPo.supplierPhone}` : ''}</div>
                    )}
                  </div>
                  <div className="sm:text-right space-y-0.5 text-slate-600">
                    <div><span className="text-slate-400">PR Number:</span> <span className="font-mono text-slate-900">{previewPo.prNumber || '—'}</span></div>
                    <div><span className="text-slate-400">Linked Order:</span> <span className="font-mono text-slate-900">{previewPo.orderNo}{previewPo.styleNumber ? ` · ${previewPo.styleNumber}` : ''}</span></div>
                    <div><span className="text-slate-400">Expected Delivery:</span> <span className="font-mono text-slate-900">{previewPo.expectedDelivery || 'TBD'}</span></div>
                    <div><span className="text-slate-400">Payment Terms:</span> <span className="text-slate-900">{previewPo.supplierPaymentTerms || 'As agreed'}</span></div>
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-xs border border-slate-200">
                    <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                      <tr>
                        <th className="px-3 py-2 text-left">#</th>
                        <th className="px-3 py-2 text-left">Item & Specification</th>
                        <th className="px-3 py-2 text-left">Colour</th>
                        <th className="px-3 py-2 text-center">HSN</th>
                        <th className="px-3 py-2 text-right">Qty</th>
                        <th className="px-3 py-2 text-right">Rate</th>
                        <th className="px-3 py-2 text-right">Amount</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {safeJsonParse<PoLineItem[]>(previewPo.itemsJson, []).map((it, i) => (
                        <tr key={i}>
                          <td className="px-3 py-2 font-mono">{i + 1}</td>
                          <td className="px-3 py-2">
                            <div className="font-medium text-slate-900">{it.item}</div>
                            {it.spec && <div className="text-slate-500">{it.spec}</div>}
                          </td>
                          <td className="px-3 py-2 text-slate-600">{it.colour || '—'}</td>
                          <td className="px-3 py-2 text-center font-mono">{it.hsn || '—'}</td>
                          <td className="px-3 py-2 text-right font-mono">{formatNumber(it.qty)} {it.unit || 'pcs'}</td>
                          <td className="px-3 py-2 text-right font-mono">{Number(it.rate || 0).toFixed(2)}</td>
                          <td className="px-3 py-2 text-right font-mono font-medium">
                            {formatCurrency(it.amount || Number(it.qty || 0) * Number(it.rate || 0), previewPo.currency)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="flex flex-col sm:flex-row justify-between gap-6 pt-2">
                  <div className="max-w-md">
                    <div className="font-semibold text-[#0F223D] mb-1">Terms & Quality Conditions</div>
                    <div className="text-slate-600 whitespace-pre-line leading-relaxed">
                      {previewPo.notes || 'Standard Ayngaran Apparels quality and delivery terms apply.'}
                    </div>
                  </div>
                  <div className="w-full sm:w-64 space-y-1.5 shrink-0">
                    <div className="flex justify-between text-slate-600">
                      <span>Subtotal</span>
                      <span className="font-mono">{formatCurrency(previewPo.subtotal, previewPo.currency)}</span>
                    </div>
                    <div className="flex justify-between text-slate-600">
                      <span>GST ({previewPo.taxPct}%)</span>
                      <span className="font-mono">{formatCurrency(previewPo.taxAmount, previewPo.currency)}</span>
                    </div>
                    <div className="pt-2 border-t border-slate-300 flex justify-between text-sm font-bold text-[#0F223D]">
                      <span>Grand Total</span>
                      <span className="font-mono">{formatCurrency(previewPo.totalAmount, previewPo.currency)}</span>
                    </div>
                  </div>
                </div>

                <div className="pt-8 grid grid-cols-3 gap-6 text-center text-slate-500">
                  <div className="border-t border-slate-300 pt-2">Prepared By</div>
                  <div className="border-t border-slate-300 pt-2">Purchase Manager</div>
                  <div className="border-t border-slate-300 pt-2">
                    {previewPo.approvedBy ? `Approved (${previewPo.approvedBy})` : 'Authorized Signatory'}
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}
      </Modal>

      <ConfirmDeleteModal
        open={Boolean(deleteTarget)}
        title="Delete Purchase Order"
        entityLabel={
          <>
            purchase order <span className="font-mono font-semibold text-[#0F223D]">{deleteTarget?.poNumber}</span>{' '}
            ({deleteTarget?.supplierName})
          </>
        }
        hint="Linked finance records will remain intact."
        buttonLabel="Delete PO"
        busy={deleting}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => void confirmDelete()}
      />
    </div>
  );
}

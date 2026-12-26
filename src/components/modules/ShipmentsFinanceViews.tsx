import React, { useEffect, useState } from 'react';
import { Plus, FileDown } from 'lucide-react';
import { authFetch } from '../../lib/firebase.ts';
import {
  CURRENCIES,
  FINANCE_ENTRY_TYPES,
  formatCurrency,
  formatNumber,
} from '../../lib/erp-constants.ts';
import { exportPackingListPdf, exportTableToPdf } from '../../lib/export-utils.ts';
import {
  btnPrimary,
  btnSecondary,
  ConfirmDeleteModal,
  DetailGrid,
  FormField,
  inputClass,
  KpiCard,
  Modal,
  PageHeader,
  RowActionButtons,
  selectClass,
  StatusText,
} from '../ui/Primitives.tsx';

interface ShipmentRow {
  id: number;
  orderId?: number;
  buyerId?: number;
  orderNo: string;
  styleNumber: string;
  buyerName: string;
  packingListNo: string;
  invoiceNo: string;
  colour: string;
  sizeBreakdown: string;
  packedQty: number;
  cartonCount: number;
  cartonDimensions: string;
  grossWeightKg: number;
  netWeightKg: number;
  shipmentDate: string;
  transportMode: string;
  carrierDetails: string;
  dispatchStatus: string;
}

export function ShipmentsView({
  canCreate,
  canEdit,
  canDelete,
}: {
  canCreate: boolean;
  canEdit: boolean;
  canDelete: boolean;
}) {
  const [rows, setRows] = useState<ShipmentRow[]>([]);
  const [orders, setOrders] = useState<Array<{ id: number; orderNo: string; buyerId: number; styleNumber: string }>>([]);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [viewingRow, setViewingRow] = useState<ShipmentRow | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ShipmentRow | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState('');

  const [form, setForm] = useState({
    orderId: '',
    buyerId: '',
    packingListNo: '',
    invoiceNo: '',
    colour: '',
    sizeBreakdown: '',
    packedQty: 1000,
    cartonCount: 20,
    cartonDimensions: '60 x 40 x 40 cm',
    grossWeightKg: 260,
    netWeightKg: 240,
    shipmentDate: '',
    transportMode: 'Sea Freight',
    carrierDetails: '',
    dispatchStatus: 'Packing',
  });

  async function load() {
    const [sRes, oRes] = await Promise.all([authFetch('/api/shipments'), authFetch('/api/orders')]);
    if (sRes.ok) setRows(await sRes.json());
    if (oRes.ok) setOrders(await oRes.json());
  }

  useEffect(() => {
    void load();
  }, []);

  function openNew() {
    setEditingId(null);
    setError('');
    setForm({
      orderId: '',
      buyerId: '',
      packingListNo: '',
      invoiceNo: '',
      colour: '',
      sizeBreakdown: '',
      packedQty: 1000,
      cartonCount: 20,
      cartonDimensions: '60 x 40 x 40 cm',
      grossWeightKg: 260,
      netWeightKg: 240,
      shipmentDate: '',
      transportMode: 'Sea Freight',
      carrierDetails: '',
      dispatchStatus: 'Packing',
    });
    setModalOpen(true);
  }

  function openEdit(r: ShipmentRow) {
    setEditingId(r.id);
    setError('');
    setForm({
      orderId: r.orderId ? String(r.orderId) : '',
      buyerId: r.buyerId ? String(r.buyerId) : '',
      packingListNo: r.packingListNo || '',
      invoiceNo: r.invoiceNo || '',
      colour: r.colour || '',
      sizeBreakdown: r.sizeBreakdown || '',
      packedQty: r.packedQty,
      cartonCount: r.cartonCount,
      cartonDimensions: r.cartonDimensions || '60 x 40 x 40 cm',
      grossWeightKg: r.grossWeightKg,
      netWeightKg: r.netWeightKg,
      shipmentDate: r.shipmentDate || '',
      transportMode: r.transportMode || 'Sea Freight',
      carrierDetails: r.carrierDetails || '',
      dispatchStatus: r.dispatchStatus,
    });
    setModalOpen(true);
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    const res = await authFetch(editingId ? `/api/shipments/${editingId}` : '/api/shipments', {
      method: editingId ? 'PUT' : 'POST',
      body: JSON.stringify({
        ...form,
        orderId: Number(form.orderId),
        buyerId: Number(form.buyerId),
      }),
    });
    if (!res.ok) {
      const json = await res.json().catch(() => ({}));
      setError(json.error || 'Failed to save shipment.');
      return;
    }
    setModalOpen(false);
    setEditingId(null);
    await load();
  }

  async function updateStatus(id: number, dispatchStatus: string) {
    await authFetch(`/api/shipments/${id}`, {
      method: 'PUT',
      body: JSON.stringify({ dispatchStatus }),
    });
    await load();
  }

  async function confirmDelete() {
    if (!deleteTarget) return;
    setDeleting(true);
    setError('');
    try {
      const res = await authFetch(`/api/shipments/${deleteTarget.id}`, { method: 'DELETE' });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(json.error || 'Failed to delete shipment.');
        return;
      }
      setDeleteTarget(null);
      await load();
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="Packing & Shipment Dispatch"
        subtitle="Generate packing lists, track carton weights/dimensions, transport carriers, export invoices, and dispatch status."
        actions={
          <>
            <button
              type="button"
              onClick={() =>
                exportTableToPdf(
                  'Packing Lists & Shipment Register',
                  `${rows.length} packing lists`,
                  ['Packing List', 'Order', 'Buyer', 'Qty', 'Cartons', 'Gross Kg', 'Mode', 'Status'],
                  rows.map((r) => [r.packingListNo, r.orderNo, r.buyerName, r.packedQty, r.cartonCount, r.grossWeightKg, r.transportMode, r.dispatchStatus]),
                  'ayngaran-shipments.pdf',
                )
              }
              className={btnSecondary}
            >
              <FileDown className="w-3.5 h-3.5" /> PDF
            </button>
            {canCreate && (
              <button type="button" onClick={openNew} className={btnPrimary}>
                <Plus className="w-3.5 h-3.5" /> New packing list
              </button>
            )}
          </>
        }
      />

      {error && (
        <div className="p-3 rounded-md bg-rose-50 border border-rose-200 text-xs text-rose-800">{error}</div>
      )}

      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-xs font-medium text-slate-500 border-b border-slate-200">
              <tr>
                <th className="px-4 py-2.5 text-left">PL / Invoice</th>
                <th className="px-4 py-2.5 text-left">Order & Buyer</th>
                <th className="px-4 py-2.5 text-right">Packed Qty</th>
                <th className="px-4 py-2.5 text-right">Cartons / Wt</th>
                <th className="px-4 py-2.5 text-left">Transport</th>
                <th className="px-4 py-2.5 text-left">Ship Date</th>
                <th className="px-4 py-2.5 text-left">Status</th>
                <th className="px-4 py-2.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((r) => (
                <tr key={r.id}>
                  <td className="px-4 py-3">
                    <div className="font-mono text-xs font-semibold text-[#0F223D]">{r.packingListNo}</div>
                    <div className="font-mono text-xs text-slate-500">{r.invoiceNo || '—'}</div>
                  </td>
                  <td className="px-4 py-3">
                    <div className="font-medium text-slate-900">{r.buyerName}</div>
                    <div className="text-xs text-slate-500 font-mono">{r.orderNo} · {r.styleNumber}</div>
                  </td>
                  <td className="px-4 py-3 text-right font-mono text-xs font-semibold">{formatNumber(r.packedQty)} pcs</td>
                  <td className="px-4 py-3 text-right font-mono text-xs text-slate-600">
                    <div>{r.cartonCount} ctns</div>
                    <div className="text-[11px]">{r.grossWeightKg} / {r.netWeightKg} kg</div>
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-700">
                    <div>{r.transportMode}</div>
                    <div className="text-slate-500">{r.carrierDetails}</div>
                  </td>
                  <td className="px-4 py-3 font-mono text-xs text-slate-600">{r.shipmentDate || '—'}</td>
                  <td className="px-4 py-3">
                    {canEdit ? (
                      <select
                        value={r.dispatchStatus}
                        onChange={(e) => updateStatus(r.id, e.target.value)}
                        className="text-xs font-medium bg-slate-50 border border-slate-200 rounded px-2 py-1"
                      >
                        <option>Packing</option><option>Ready</option><option>Dispatched</option><option>In Transit</option><option>Delivered</option>
                      </select>
                    ) : (
                      <StatusText status={r.dispatchStatus} />
                    )}
                  </td>
                  <td className="px-4 py-3 text-right whitespace-nowrap">
                    <RowActionButtons
                      label={r.packingListNo}
                      onView={() => setViewingRow(r)}
                      onEdit={canEdit ? () => openEdit(r) : undefined}
                      onDelete={canDelete ? () => setDeleteTarget(r) : undefined}
                      extra={
                        <button
                          type="button"
                          onClick={() => void exportPackingListPdf(r)}
                          className="p-1.5 rounded text-slate-500 hover:text-[#0F766E] hover:bg-slate-100 cursor-pointer"
                          title="Download Packing List PDF"
                        >
                          <FileDown className="w-3.5 h-3.5" />
                        </button>
                      }
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <Modal open={modalOpen} title={editingId ? `Edit Packing List — ${form.packingListNo}` : 'Create Packing List & Shipment'} onClose={() => { setModalOpen(false); setEditingId(null); }}>
        <form onSubmit={handleSave} className="grid sm:grid-cols-2 gap-3.5">
          <FormField label="Order" required>
            <select
              className={selectClass}
              required
              value={form.orderId}
              onChange={(e) => {
                const o = orders.find((x) => String(x.id) === e.target.value);
                setForm({ ...form, orderId: e.target.value, buyerId: o ? String(o.buyerId) : '' });
              }}
            >
              <option value="">Select order</option>
              {orders.map((o) => <option key={o.id} value={o.id}>{o.orderNo} · {o.styleNumber}</option>)}
            </select>
          </FormField>
          <FormField label="Invoice Number">
            <input className={inputClass} value={form.invoiceNo} onChange={(e) => setForm({ ...form, invoiceNo: e.target.value })} />
          </FormField>
          <FormField label="Packed Qty">
            <input type="number" className={inputClass} value={form.packedQty} onChange={(e) => setForm({ ...form, packedQty: Number(e.target.value) })} />
          </FormField>
          <FormField label="Carton Count">
            <input type="number" className={inputClass} value={form.cartonCount} onChange={(e) => setForm({ ...form, cartonCount: Number(e.target.value) })} />
          </FormField>
          <FormField label="Gross Weight (kg)">
            <input type="number" step="0.1" className={inputClass} value={form.grossWeightKg} onChange={(e) => setForm({ ...form, grossWeightKg: Number(e.target.value) })} />
          </FormField>
          <FormField label="Net Weight (kg)">
            <input type="number" step="0.1" className={inputClass} value={form.netWeightKg} onChange={(e) => setForm({ ...form, netWeightKg: Number(e.target.value) })} />
          </FormField>
          <FormField label="Transport Mode">
            <select className={selectClass} value={form.transportMode} onChange={(e) => setForm({ ...form, transportMode: e.target.value })}>
              <option>Sea Freight</option><option>Air Freight</option><option>Road Freight</option>
            </select>
          </FormField>
          <FormField label="Shipment Date">
            <input type="date" className={inputClass} value={form.shipmentDate} onChange={(e) => setForm({ ...form, shipmentDate: e.target.value })} />
          </FormField>
          <FormField label="Colour(s)">
            <input className={inputClass} placeholder="e.g. Navy / White" value={form.colour} onChange={(e) => setForm({ ...form, colour: e.target.value })} />
          </FormField>
          <FormField label="Size Breakdown">
            <input className={inputClass} placeholder="e.g. S:200 M:400 L:300 XL:100" value={form.sizeBreakdown} onChange={(e) => setForm({ ...form, sizeBreakdown: e.target.value })} />
          </FormField>
          <FormField label="Carton Dimensions">
            <input className={inputClass} placeholder="60 x 40 x 40 cm" value={form.cartonDimensions} onChange={(e) => setForm({ ...form, cartonDimensions: e.target.value })} />
          </FormField>
          <FormField label="Carrier Details">
            <input className={inputClass} value={form.carrierDetails} onChange={(e) => setForm({ ...form, carrierDetails: e.target.value })} />
          </FormField>
          <div className="sm:col-span-2 flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => { setModalOpen(false); setEditingId(null); }} className={btnSecondary}>Cancel</button>
            <button type="submit" className={btnPrimary}>{editingId ? 'Save changes' : 'Save packing list'}</button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(viewingRow)}
        title={viewingRow ? `Shipment Details — ${viewingRow.packingListNo}` : 'Shipment Details'}
        onClose={() => setViewingRow(null)}
        maxWidth="max-w-lg"
      >
        {viewingRow && (
          <div className="space-y-5">
            <DetailGrid
              items={[
                { label: 'Packing List No', value: viewingRow.packingListNo, mono: true },
                { label: 'Invoice No', value: viewingRow.invoiceNo, mono: true },
                { label: 'Buyer', value: viewingRow.buyerName },
                { label: 'Order / Style', value: `${viewingRow.orderNo} · ${viewingRow.styleNumber}`, mono: true },
                { label: 'Packed Qty', value: `${formatNumber(viewingRow.packedQty)} pcs`, mono: true },
                { label: 'Carton Count', value: viewingRow.cartonCount, mono: true },
                { label: 'Dimensions', value: viewingRow.cartonDimensions, mono: true },
                { label: 'Gross / Net Weight', value: `${viewingRow.grossWeightKg} / ${viewingRow.netWeightKg} kg`, mono: true },
                { label: 'Transport Mode', value: viewingRow.transportMode },
                { label: 'Shipment Date', value: viewingRow.shipmentDate, mono: true },
                { label: 'Status', value: <StatusText status={viewingRow.dispatchStatus} /> },
                { label: 'Carrier Details', value: viewingRow.carrierDetails, span: true },
              ]}
            />
            <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
              {canEdit && (
                <button
                  type="button"
                  onClick={() => {
                    const r = viewingRow;
                    setViewingRow(null);
                    openEdit(r);
                  }}
                  className={btnPrimary}
                >
                  Edit shipment
                </button>
              )}
              <button type="button" onClick={() => setViewingRow(null)} className={btnSecondary}>Close</button>
            </div>
          </div>
        )}
      </Modal>

      <ConfirmDeleteModal
        open={Boolean(deleteTarget)}
        title="Delete Shipment"
        entityLabel={
          <>
            packing list <span className="font-mono font-semibold text-[#0F223D]">{deleteTarget?.packingListNo}</span>
          </>
        }
        buttonLabel="Delete shipment"
        busy={deleting}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => void confirmDelete()}
      />
    </div>
  );
}

interface FinanceRow {
  id: number;
  entryDate: string;
  entryType: string;
  partyName: string;
  referenceNo: string;
  baseAmount: number;
  gstPct: number;
  gstAmount: number;
  totalAmount: number;
  currency: string;
  exchangeRate: number;
  paymentStatus: string;
  dueDate: string;
  notes: string;
}

interface TaxConfig {
  id: number;
  taxName: string;
  ratePct: number;
  hsnSac: string;
  description: string;
}

export function FinanceView({
  canCreate,
  canEdit,
  canDelete,
}: {
  canCreate: boolean;
  canEdit: boolean;
  canDelete: boolean;
}) {
  const [txns, setTxns] = useState<FinanceRow[]>([]);
  const [taxes, setTaxes] = useState<TaxConfig[]>([]);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [viewingTxn, setViewingTxn] = useState<FinanceRow | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<FinanceRow | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState('');

  const [form, setForm] = useState({
    entryType: 'Buyer Invoice',
    partyName: '',
    referenceNo: '',
    baseAmount: 0,
    gstPct: 5,
    currency: 'INR',
    dueDate: '',
    paymentStatus: 'Unpaid',
    notes: '',
  });

  async function load() {
    const res = await authFetch('/api/finance');
    if (res.ok) {
      const json = await res.json();
      setTxns(json.transactions ?? []);
      setTaxes(json.taxConfigs ?? []);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  function openNew() {
    setEditingId(null);
    setError('');
    setForm({
      entryType: 'Buyer Invoice',
      partyName: '',
      referenceNo: '',
      baseAmount: 0,
      gstPct: 5,
      currency: 'INR',
      dueDate: '',
      paymentStatus: 'Unpaid',
      notes: '',
    });
    setModalOpen(true);
  }

  function openEdit(t: FinanceRow) {
    setEditingId(t.id);
    setError('');
    setForm({
      entryType: t.entryType,
      partyName: t.partyName,
      referenceNo: t.referenceNo || '',
      baseAmount: t.baseAmount,
      gstPct: t.gstPct,
      currency: t.currency || 'INR',
      dueDate: t.dueDate || '',
      paymentStatus: t.paymentStatus,
      notes: t.notes || '',
    });
    setModalOpen(true);
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    const res = await authFetch(editingId ? `/api/finance/${editingId}` : '/api/finance', {
      method: editingId ? 'PUT' : 'POST',
      body: JSON.stringify(form),
    });
    if (!res.ok) {
      const json = await res.json().catch(() => ({}));
      setError(json.error || 'Failed to save finance entry.');
      return;
    }
    setModalOpen(false);
    setEditingId(null);
    await load();
  }

  async function updateStatus(id: number, paymentStatus: string) {
    await authFetch(`/api/finance/${id}`, {
      method: 'PUT',
      body: JSON.stringify({ paymentStatus }),
    });
    await load();
  }

  async function confirmDelete() {
    if (!deleteTarget) return;
    setDeleting(true);
    setError('');
    try {
      const res = await authFetch(`/api/finance/${deleteTarget.id}`, { method: 'DELETE' });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(json.error || 'Failed to delete finance entry.');
        return;
      }
      setDeleteTarget(null);
      await load();
    } finally {
      setDeleting(false);
    }
  }

  const receivables = txns
    .filter((t) => t.entryType === 'Buyer Invoice' && t.paymentStatus !== 'Paid')
    .reduce((s, t) => s + t.totalAmount * t.exchangeRate, 0);
  const payables = txns
    .filter((t) => t.entryType === 'Supplier Bill' && t.paymentStatus !== 'Paid')
    .reduce((s, t) => s + t.totalAmount * t.exchangeRate, 0);
  const receipts = txns
    .filter((t) => t.entryType === 'Buyer Receipt')
    .reduce((s, t) => s + t.totalAmount * t.exchangeRate, 0);
  const expenses = txns
    .filter((t) => ['Factory Expense', 'Petty Cash', 'Salary Expense', 'Job Work Expense'].includes(t.entryType))
    .reduce((s, t) => s + t.totalAmount * t.exchangeRate, 0);

  return (
    <div className="space-y-5">
      <PageHeader
        title="Accounts & Finance"
        subtitle="Manage buyer invoices, supplier bills, receivables, payables, multi-currency entries, expenses, and configurable GST rates."
        actions={
          canCreate ? (
            <button type="button" onClick={openNew} className={btnPrimary}>
              <Plus className="w-3.5 h-3.5" /> Record entry
            </button>
          ) : undefined
        }
      />

      {error && (
        <div className="p-3 rounded-md bg-rose-50 border border-rose-200 text-xs text-rose-800">{error}</div>
      )}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <KpiCard label="Open Buyer Receivables" value={formatCurrency(receivables)} tone="navy" />
        <KpiCard label="Open Supplier Payables" value={formatCurrency(payables)} tone="rose" />
        <KpiCard label="Receipts Collected" value={formatCurrency(receipts)} tone="teal" />
        <KpiCard label="Operating Expenses" value={formatCurrency(expenses)} />
      </div>

      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-xs font-medium text-slate-500 border-b border-slate-200">
              <tr>
                <th className="px-4 py-2.5 text-left">Date / Ref</th>
                <th className="px-4 py-2.5 text-left">Type</th>
                <th className="px-4 py-2.5 text-left">Party</th>
                <th className="px-4 py-2.5 text-right">Base</th>
                <th className="px-4 py-2.5 text-right">GST</th>
                <th className="px-4 py-2.5 text-right">Total</th>
                <th className="px-4 py-2.5 text-left">Due</th>
                <th className="px-4 py-2.5 text-left">Status</th>
                <th className="px-4 py-2.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {txns.map((t) => (
                <tr key={t.id} className="hover:bg-slate-50/70">
                  <td className="px-4 py-3">
                    <div className="font-mono text-xs font-semibold text-[#0F223D]">{t.referenceNo || '—'}</div>
                    <div className="font-mono text-xs text-slate-500">{t.entryDate}</div>
                  </td>
                  <td className="px-4 py-3 text-xs font-medium text-slate-700">{t.entryType}</td>
                  <td className="px-4 py-3 text-xs text-slate-900">{t.partyName}</td>
                  <td className="px-4 py-3 text-right font-mono text-xs">{formatCurrency(t.baseAmount, t.currency)}</td>
                  <td className="px-4 py-3 text-right font-mono text-xs text-slate-500">{t.gstPct}%</td>
                  <td className="px-4 py-3 text-right font-mono text-xs font-semibold text-[#0F223D]">{formatCurrency(t.totalAmount, t.currency)}</td>
                  <td className="px-4 py-3 font-mono text-xs text-slate-600">{t.dueDate || '—'}</td>
                  <td className="px-4 py-3">
                    {canEdit ? (
                      <select
                        value={t.paymentStatus}
                        onChange={(e) => updateStatus(t.id, e.target.value)}
                        className="text-xs font-medium bg-slate-50 border border-slate-200 rounded px-2 py-1"
                      >
                        <option>Unpaid</option><option>Partial</option><option>Paid</option><option>Overdue</option>
                      </select>
                    ) : (
                      <StatusText status={t.paymentStatus} />
                    )}
                  </td>
                  <td className="px-4 py-3 text-right whitespace-nowrap">
                    <RowActionButtons
                      label={t.referenceNo || t.entryType}
                      onView={() => setViewingTxn(t)}
                      onEdit={canEdit ? () => openEdit(t) : undefined}
                      onDelete={canDelete ? () => setDeleteTarget(t) : undefined}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Configurable GST Tax Slabs */}
      <div className="bg-white border border-slate-200 rounded-lg p-5">
        <h2 className="font-display text-sm font-semibold text-[#0F223D] mb-3">
          Configured GST / Tax Treatments
        </h2>
        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          {taxes.map((tx) => (
            <div key={tx.id} className="p-3 rounded-md border border-slate-200 bg-slate-50/50">
              <div className="font-semibold text-slate-900">{tx.taxName}</div>
              <div className="mt-1 font-mono text-[#0F766E] font-semibold">{tx.ratePct}% · HSN {tx.hsnSac}</div>
              <div className="mt-1 text-slate-500">{tx.description}</div>
            </div>
          ))}
        </div>
      </div>

      <Modal open={modalOpen} title={editingId ? 'Edit Finance Transaction' : 'Record Finance Transaction'} onClose={() => { setModalOpen(false); setEditingId(null); }}>
        <form onSubmit={handleSave} className="grid sm:grid-cols-2 gap-3.5">
          <FormField label="Entry Type">
            <select className={selectClass} value={form.entryType} onChange={(e) => setForm({ ...form, entryType: e.target.value })}>
              {FINANCE_ENTRY_TYPES.map((t) => <option key={t}>{t}</option>)}
            </select>
          </FormField>
          <FormField label="Party Name" required>
            <input className={inputClass} required value={form.partyName} onChange={(e) => setForm({ ...form, partyName: e.target.value })} />
          </FormField>
          <FormField label="Reference / Invoice No">
            <input className={inputClass} value={form.referenceNo} onChange={(e) => setForm({ ...form, referenceNo: e.target.value })} />
          </FormField>
          <FormField label="Currency">
            <select className={selectClass} value={form.currency} onChange={(e) => setForm({ ...form, currency: e.target.value })}>
              {CURRENCIES.map((c) => <option key={c}>{c}</option>)}
            </select>
          </FormField>
          <FormField label="Base Amount">
            <input type="number" step="0.01" className={inputClass} value={form.baseAmount} onChange={(e) => setForm({ ...form, baseAmount: Number(e.target.value) })} />
          </FormField>
          <FormField label="GST Rate %">
            <select className={selectClass} value={form.gstPct} onChange={(e) => setForm({ ...form, gstPct: Number(e.target.value) })}>
              {taxes.map((tx) => <option key={tx.id} value={tx.ratePct}>{tx.taxName}</option>)}
              <option value={0}>0% (Exempt / Export LUT)</option>
              <option value={5}>5%</option>
              <option value={12}>12%</option>
              <option value={18}>18%</option>
            </select>
          </FormField>
          <FormField label="Due Date">
            <input type="date" className={inputClass} value={form.dueDate} onChange={(e) => setForm({ ...form, dueDate: e.target.value })} />
          </FormField>
          <FormField label="Payment Status">
            <select className={selectClass} value={form.paymentStatus} onChange={(e) => setForm({ ...form, paymentStatus: e.target.value })}>
              <option>Unpaid</option><option>Partial</option><option>Paid</option><option>Overdue</option>
            </select>
          </FormField>
          <div className="sm:col-span-2 flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => { setModalOpen(false); setEditingId(null); }} className={btnSecondary}>Cancel</button>
            <button type="submit" className={btnPrimary}>{editingId ? 'Save changes' : 'Save entry'}</button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(viewingTxn)}
        title={viewingTxn ? `Transaction — ${viewingTxn.referenceNo || viewingTxn.entryType}` : 'Transaction'}
        onClose={() => setViewingTxn(null)}
        maxWidth="max-w-lg"
      >
        {viewingTxn && (
          <div className="space-y-5">
            <DetailGrid
              items={[
                { label: 'Reference / Invoice No', value: viewingTxn.referenceNo, mono: true },
                { label: 'Entry Date', value: viewingTxn.entryDate, mono: true },
                { label: 'Entry Type', value: viewingTxn.entryType },
                { label: 'Party Name', value: viewingTxn.partyName },
                { label: 'Base Amount', value: formatCurrency(viewingTxn.baseAmount, viewingTxn.currency), mono: true },
                { label: 'GST Amount', value: `${formatCurrency(viewingTxn.gstAmount, viewingTxn.currency)} (${viewingTxn.gstPct}%)`, mono: true },
                { label: 'Total Amount', value: formatCurrency(viewingTxn.totalAmount, viewingTxn.currency), mono: true },
                { label: 'Due Date', value: viewingTxn.dueDate, mono: true },
                { label: 'Payment Status', value: <StatusText status={viewingTxn.paymentStatus} /> },
                { label: 'Notes', value: viewingTxn.notes, span: true },
              ]}
            />
            <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
              {canEdit && (
                <button
                  type="button"
                  onClick={() => {
                    const t = viewingTxn;
                    setViewingTxn(null);
                    openEdit(t);
                  }}
                  className={btnPrimary}
                >
                  Edit entry
                </button>
              )}
              <button type="button" onClick={() => setViewingTxn(null)} className={btnSecondary}>Close</button>
            </div>
          </div>
        )}
      </Modal>

      <ConfirmDeleteModal
        open={Boolean(deleteTarget)}
        title="Delete Finance Entry"
        entityLabel={
          <>
            <span className="font-semibold text-[#0F223D]">{deleteTarget?.entryType}</span> entry{' '}
            <span className="font-mono font-semibold">{deleteTarget?.referenceNo || deleteTarget?.partyName}</span>
          </>
        }
        buttonLabel="Delete entry"
        busy={deleting}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => void confirmDelete()}
      />
    </div>
  );
}

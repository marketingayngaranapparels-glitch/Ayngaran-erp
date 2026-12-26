import { useEffect, useState } from 'react';
import { CheckCircle2, Loader2, PackageCheck, Plus, RefreshCw } from 'lucide-react';
import { authFetch } from '../../lib/firebase.ts';
import {
  ConfirmDeleteModal,
  EmptyState,
  FormField,
  KpiCard,
  Modal,
  PageHeader,
  RowActionButtons,
  StatusText,
  btnPrimary,
  btnSecondary,
  btnTeal,
  inputClass,
  selectClass,
  textareaClass,
} from '../ui/Primitives.tsx';

interface GrnRow {
  id: number;
  grnNumber: string;
  grnDate: string;
  poId: number | null;
  poNumber: string;
  orderId: number | null;
  orderNo: string;
  supplierId: number | null;
  supplierName: string;
  inventoryItemId: number | null;
  inventoryLabel: string;
  itemDescription: string;
  challanRef: string;
  invoiceRef: string;
  dyeLot: string;
  gsmChecked: number;
  widthChecked: string;
  shadeStatus: string;
  unit: string;
  receivedQty: number;
  acceptedQty: number;
  rejectedQty: number;
  warehouseLocation: string;
  inspectionStatus: string;
  inspectorName: string;
  postedToStock: boolean;
  remarks: string;
}

interface PoOption {
  id: number;
  poNumber: string;
  orderId: number | null;
  supplierId: number;
  supplierName: string;
  category: string;
}

interface InvOption {
  id: number;
  itemCode: string;
  itemName: string;
  unit: string;
  category: string;
}

interface OrderOption {
  id: number;
  orderNo: string;
  styleNumber: string;
}

export function GrnPanel({
  canCreate,
  canDelete,
  onPosted,
}: {
  canCreate: boolean;
  canDelete: boolean;
  onPosted?: () => void;
}) {
  const [rows, setRows] = useState<GrnRow[]>([]);
  const [pos, setPos] = useState<PoOption[]>([]);
  const [invItems, setInvItems] = useState<InvOption[]>([]);
  const [orders, setOrders] = useState<OrderOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [postingId, setPostingId] = useState<number | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<GrnRow | null>(null);
  const [deleting, setDeleting] = useState(false);

  const [form, setForm] = useState({
    grnNumber: '',
    grnDate: new Date().toISOString().slice(0, 10),
    poId: '',
    orderId: '',
    supplierId: '',
    inventoryItemId: '',
    itemDescription: '',
    challanRef: '',
    invoiceRef: '',
    dyeLot: '',
    gsmChecked: '',
    widthChecked: '',
    shadeStatus: 'Matched',
    unit: 'kg',
    receivedQty: '',
    rejectedQty: '0',
    warehouseLocation: 'Main Store',
    inspectionStatus: 'Approved',
    inspectorName: '',
    remarks: '',
  });

  async function loadAll() {
    setLoading(true);
    try {
      const [gRes, pRes, iRes, oRes] = await Promise.all([
        authFetch('/api/grn'),
        authFetch('/api/purchasing'),
        authFetch('/api/inventory'),
        authFetch('/api/orders'),
      ]);
      if (gRes.ok) setRows(await gRes.json());
      if (pRes.ok) {
        const pJson = await pRes.json();
        setPos(Array.isArray(pJson) ? pJson : pJson.purchaseOrders ?? []);
      }
      if (iRes.ok) {
        const iJson = await iRes.json();
        setInvItems(Array.isArray(iJson) ? iJson : iJson.items ?? []);
      }
      if (oRes.ok) setOrders(await oRes.json());
    } catch {
      setError('Failed to load GRN records.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadAll();
  }, []);

  function openNew() {
    setError('');
    setNotice('');
    setForm({
      grnNumber: '',
      grnDate: new Date().toISOString().slice(0, 10),
      poId: '',
      orderId: '',
      supplierId: '',
      inventoryItemId: '',
      itemDescription: '',
      challanRef: '',
      invoiceRef: '',
      dyeLot: '',
      gsmChecked: '',
      widthChecked: '',
      shadeStatus: 'Matched',
      unit: 'kg',
      receivedQty: '',
      rejectedQty: '0',
      warehouseLocation: 'Main Store',
      inspectionStatus: 'Approved',
      inspectorName: '',
      remarks: '',
    });
    setModalOpen(true);
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      const receivedQty = Number(form.receivedQty || 0);
      const rejectedQty = Number(form.rejectedQty || 0);
      const acceptedQty = Math.max(0, receivedQty - rejectedQty);
      const res = await authFetch('/api/grn', {
        method: 'POST',
        body: JSON.stringify({
          ...form,
          poId: form.poId ? Number(form.poId) : null,
          orderId: form.orderId ? Number(form.orderId) : null,
          supplierId: form.supplierId ? Number(form.supplierId) : null,
          inventoryItemId: form.inventoryItemId ? Number(form.inventoryItemId) : null,
          gsmChecked: form.gsmChecked ? Number(form.gsmChecked) : 0,
          receivedQty,
          acceptedQty,
          rejectedQty,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(json.error || 'Failed to save GRN.');
        return;
      }
      setModalOpen(false);
      setNotice(`GRN ${json.grnNumber} recorded. Click "Post to Stock" once inspection is confirmed.`);
      await loadAll();
    } finally {
      setSaving(false);
    }
  }

  async function handlePostStock(row: GrnRow) {
    setPostingId(row.id);
    setError('');
    setNotice('');
    try {
      const res = await authFetch(`/api/grn/${row.id}/post-stock`, { method: 'POST' });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(json.error || 'Failed to post GRN to stock.');
        return;
      }
      setNotice(`Posted ${row.acceptedQty} ${row.unit} from ${row.grnNumber} into central inventory ledger.`);
      await loadAll();
      onPosted?.();
    } finally {
      setPostingId(null);
    }
  }

  async function confirmDelete() {
    if (!deleteTarget) return;
    setDeleting(true);
    setError('');
    try {
      const res = await authFetch(`/api/grn/${deleteTarget.id}`, { method: 'DELETE' });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(json.error || 'Failed to delete GRN.');
        return;
      }
      setDeleteTarget(null);
      await loadAll();
    } finally {
      setDeleting(false);
    }
  }

  const totalReceived = rows.reduce((s, r) => s + Number(r.receivedQty || 0), 0);
  const postedCount = rows.filter((r) => r.postedToStock).length;
  const pendingPost = rows.filter((r) => !r.postedToStock && r.inspectionStatus !== 'Rejected').length;
  const totalRejected = rows.reduce((s, r) => s + Number(r.rejectedQty || 0), 0);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="font-display text-base font-semibold text-[#0F223D]">Goods Receipt Notes (GRN) &amp; Material Inspection</h2>
          <p className="text-xs text-slate-500">Record partial inwards against POs, verify GSM/width/dye-lot/shade, and post accepted qty straight into the central inventory ledger.</p>
        </div>
        <div className="flex items-center gap-2">
          <button type="button" onClick={() => void loadAll()} className={btnSecondary}>
            <RefreshCw className="w-3.5 h-3.5" /> Refresh
          </button>
          {canCreate && (
            <button type="button" onClick={openNew} className={btnPrimary}>
              <Plus className="w-3.5 h-3.5" /> New GRN
            </button>
          )}
        </div>
      </div>

      {error && <div className="p-3 rounded-md bg-rose-50 border border-rose-200 text-xs text-rose-800">{error}</div>}
      {notice && <div className="p-3 rounded-md bg-emerald-50 border border-emerald-200 text-xs text-emerald-800">{notice}</div>}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <KpiCard label="Total GRNs" value={rows.length} subtext="Material inwards" />
        <KpiCard label="Posted to Stock" value={postedCount} subtext="Synced with ledger" tone="teal" />
        <KpiCard label="Pending Posting" value={pendingPost} subtext="Awaiting stock inward" tone={pendingPost > 0 ? 'amber' : 'default'} />
        <KpiCard label="Received / Rejected" value={`${totalReceived.toFixed(1)}`} subtext={`${totalRejected.toFixed(1)} rejected units`} tone={totalRejected > 0 ? 'rose' : 'default'} />
      </div>

      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-xs text-slate-500"><Loader2 className="w-4 h-4 animate-spin inline mr-2" />Loading GRN receipts...</div>
        ) : rows.length === 0 ? (
          <EmptyState
            title="No GRN receipts recorded yet"
            description="Create a GRN when material arrives from a supplier to inspect GSM, shade, and lot before posting accepted qty to stock."
            action={canCreate ? <button type="button" onClick={openNew} className={btnPrimary}><Plus className="w-3.5 h-3.5" /> New GRN</button> : undefined}
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-xs font-medium text-slate-500 border-b border-slate-200">
                <tr>
                  <th className="px-4 py-2.5 text-left">GRN / Date</th>
                  <th className="px-4 py-2.5 text-left">PO / Order / Supplier</th>
                  <th className="px-4 py-2.5 text-left">Item &amp; Quality Check</th>
                  <th className="px-4 py-2.5 text-right">Rec / Acc / Rej</th>
                  <th className="px-4 py-2.5 text-left">Inspection</th>
                  <th className="px-4 py-2.5 text-left">Stock Ledger</th>
                  <th className="px-4 py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((r) => (
                  <tr key={r.id}>
                    <td className="px-4 py-3">
                      <div className="font-mono text-xs font-semibold text-[#0F223D]">{r.grnNumber}</div>
                      <div className="font-mono text-[11px] text-slate-500">{r.grnDate}</div>
                    </td>
                    <td className="px-4 py-3 text-xs">
                      <div className="font-medium text-slate-800">{r.supplierName || '—'}</div>
                      <div className="font-mono text-[11px] text-slate-500">{r.poNumber || 'No PO'} · {r.orderNo || 'General'}</div>
                    </td>
                    <td className="px-4 py-3 text-xs">
                      <div className="font-medium text-slate-800">{r.itemDescription}</div>
                      <div className="text-[11px] text-slate-500">
                        {r.dyeLot ? `Lot: ${r.dyeLot} · ` : ''}
                        {r.gsmChecked ? `GSM: ${r.gsmChecked} · ` : ''}
                        {r.widthChecked ? `W: ${r.widthChecked} · ` : ''}
                        Shade: {r.shadeStatus}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-xs whitespace-nowrap">
                      <span className="text-slate-700">{r.receivedQty}</span> / <span className="text-emerald-700 font-semibold">{r.acceptedQty}</span> / <span className={r.rejectedQty > 0 ? 'text-rose-700 font-semibold' : 'text-slate-400'}>{r.rejectedQty}</span> {r.unit}
                    </td>
                    <td className="px-4 py-3"><StatusText status={r.inspectionStatus} /></td>
                    <td className="px-4 py-3 text-xs">
                      {r.postedToStock ? (
                        <span className="inline-flex items-center gap-1 text-emerald-700 font-medium">
                          <CheckCircle2 className="w-3.5 h-3.5" /> Posted
                        </span>
                      ) : canCreate && r.inventoryItemId && r.inspectionStatus !== 'Rejected' ? (
                        <button
                          type="button"
                          disabled={postingId === r.id}
                          onClick={() => void handlePostStock(r)}
                          className={`${btnTeal} !py-1 !px-2.5 !text-[11px]`}
                        >
                          {postingId === r.id ? <Loader2 className="w-3 h-3 animate-spin" /> : 'Post to Stock'}
                        </button>
                      ) : (
                        <span className="text-slate-400 text-[11px]">{r.inventoryItemId ? 'Pending' : 'No stock item'}</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <RowActionButtons
                        label={r.grnNumber}
                        onDelete={canDelete && !r.postedToStock ? () => setDeleteTarget(r) : undefined}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <Modal open={modalOpen} title="Record Goods Receipt Note (GRN)" onClose={() => setModalOpen(false)}>
        <form onSubmit={handleSave} className="grid sm:grid-cols-2 gap-3.5">
          <FormField label="GRN Number (auto if blank)">
            <input className={inputClass} placeholder="GRN-2026-..." value={form.grnNumber} onChange={(e) => setForm({ ...form, grnNumber: e.target.value })} />
          </FormField>
          <FormField label="GRN Date" required>
            <input type="date" required className={inputClass} value={form.grnDate} onChange={(e) => setForm({ ...form, grnDate: e.target.value })} />
          </FormField>
          <FormField label="Purchase Order">
            <select
              className={selectClass}
              value={form.poId}
              onChange={(e) => {
                const po = pos.find((p) => String(p.id) === e.target.value);
                setForm({
                  ...form,
                  poId: e.target.value,
                  orderId: po?.orderId ? String(po.orderId) : form.orderId,
                  supplierId: po?.supplierId ? String(po.supplierId) : form.supplierId,
                });
              }}
            >
              <option value="">Select PO (optional)</option>
              {pos.map((p) => <option key={p.id} value={p.id}>{p.poNumber} · {p.supplierName}</option>)}
            </select>
          </FormField>
          <FormField label="Linked Order">
            <select className={selectClass} value={form.orderId} onChange={(e) => setForm({ ...form, orderId: e.target.value })}>
              <option value="">General Stock / Optional</option>
              {orders.map((o) => <option key={o.id} value={o.id}>{o.orderNo} · {o.styleNumber}</option>)}
            </select>
          </FormField>
          <FormField label="Inventory Item (for auto stock posting)" className="sm:col-span-2">
            <select
              className={selectClass}
              value={form.inventoryItemId}
              onChange={(e) => {
                const it = invItems.find((i) => String(i.id) === e.target.value);
                setForm({
                  ...form,
                  inventoryItemId: e.target.value,
                  itemDescription: it ? `${it.itemName} (${it.itemCode})` : form.itemDescription,
                  unit: it?.unit || form.unit,
                });
              }}
            >
              <option value="">Select stock item (optional)</option>
              {invItems.map((i) => <option key={i.id} value={i.id}>{i.itemCode} · {i.itemName} ({i.category})</option>)}
            </select>
          </FormField>
          <FormField label="Item Description" required className="sm:col-span-2">
            <input required className={inputClass} value={form.itemDescription} onChange={(e) => setForm({ ...form, itemDescription: e.target.value })} placeholder="e.g. 180 GSM Combed Cotton Single Jersey" />
          </FormField>
          <FormField label="Received Qty" required>
            <input type="number" step="0.01" min="0.01" required className={inputClass} value={form.receivedQty} onChange={(e) => setForm({ ...form, receivedQty: e.target.value })} />
          </FormField>
          <FormField label="Rejected Qty">
            <input type="number" step="0.01" min="0" className={inputClass} value={form.rejectedQty} onChange={(e) => setForm({ ...form, rejectedQty: e.target.value })} />
          </FormField>
          <FormField label="Unit">
            <input className={inputClass} value={form.unit} onChange={(e) => setForm({ ...form, unit: e.target.value })} />
          </FormField>
          <FormField label="Warehouse / Location">
            <input className={inputClass} value={form.warehouseLocation} onChange={(e) => setForm({ ...form, warehouseLocation: e.target.value })} />
          </FormField>
          <FormField label="Challan / DC Ref">
            <input className={inputClass} value={form.challanRef} onChange={(e) => setForm({ ...form, challanRef: e.target.value })} />
          </FormField>
          <FormField label="Supplier Invoice Ref">
            <input className={inputClass} value={form.invoiceRef} onChange={(e) => setForm({ ...form, invoiceRef: e.target.value })} />
          </FormField>
          <FormField label="Dye Lot / Batch">
            <input className={inputClass} value={form.dyeLot} onChange={(e) => setForm({ ...form, dyeLot: e.target.value })} />
          </FormField>
          <FormField label="GSM Checked">
            <input type="number" className={inputClass} value={form.gsmChecked} onChange={(e) => setForm({ ...form, gsmChecked: e.target.value })} />
          </FormField>
          <FormField label="Width Checked">
            <input className={inputClass} placeholder='e.g. 60"' value={form.widthChecked} onChange={(e) => setForm({ ...form, widthChecked: e.target.value })} />
          </FormField>
          <FormField label="Shade Verification">
            <select className={selectClass} value={form.shadeStatus} onChange={(e) => setForm({ ...form, shadeStatus: e.target.value })}>
              <option>Matched</option><option>Slight Variation</option><option>Mismatch / Hold</option><option>N/A</option>
            </select>
          </FormField>
          <FormField label="Inspection Status">
            <select className={selectClass} value={form.inspectionStatus} onChange={(e) => setForm({ ...form, inspectionStatus: e.target.value })}>
              <option>Pending</option><option>Approved</option><option>Conditional</option><option>Rejected</option>
            </select>
          </FormField>
          <FormField label="Inspector Name">
            <input className={inputClass} value={form.inspectorName} onChange={(e) => setForm({ ...form, inspectorName: e.target.value })} />
          </FormField>
          <FormField label="Remarks" className="sm:col-span-2">
            <textarea rows={2} className={textareaClass} value={form.remarks} onChange={(e) => setForm({ ...form, remarks: e.target.value })} />
          </FormField>
          <div className="sm:col-span-2 flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setModalOpen(false)} className={btnSecondary}>Cancel</button>
            <button type="submit" disabled={saving} className={btnPrimary}>
              {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : 'Save GRN'}
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDeleteModal
        open={Boolean(deleteTarget)}
        title="Delete GRN Receipt"
        entityLabel={deleteTarget?.grnNumber ?? ''}
        buttonLabel="Delete GRN"
        busy={deleting}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => void confirmDelete()}
      />
    </div>
  );
}

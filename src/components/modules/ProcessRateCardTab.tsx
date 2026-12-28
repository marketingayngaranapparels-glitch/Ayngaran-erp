import { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Loader2,
  Plus,
  RefreshCw,
} from 'lucide-react';
import { authFetch } from '../../lib/firebase.ts';
import { filterSuppliersByDepartment } from '../../lib/erp-constants.ts';
import {
  ConfirmDeleteModal,
  EmptyState,
  FormField,
  Modal,
  RowActionButtons,
  StatusText,
  btnPrimary,
  btnSecondary,
  btnTeal,
  inputClass,
  selectClass,
  textareaClass,
} from '../ui/Primitives.tsx';

interface ProcessRateRow {
  id: number;
  processName: string;
  supplierId: number | null;
  supplierName: string;
  unit: string;
  rate: number;
  currency: string;
  effectiveDate: string;
  approvalStatus: string;
  approvedBy: string;
  notes: string;
}

interface SupplierOption {
  id: number;
  companyName: string;
  category?: string;
  subCategories?: string[];
}

const PROCESS_SUGGESTIONS = [
  'Knitting',
  'Dyeing',
  'Heat Setting',
  'Brushing',
  'Stenter',
  'Compacting',
  'Washing',
  'CPL',
  'Printing',
  'Embroidery',
  'CMT',
];

export function ProcessRateCardTab({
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
  const [rows, setRows] = useState<ProcessRateRow[]>([]);
  const [suppliers, setSuppliers] = useState<SupplierOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [search, setSearch] = useState('');

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<ProcessRateRow | null>(null);
  const [saving, setSaving] = useState(false);
  const [approvingId, setApprovingId] = useState<number | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ProcessRateRow | null>(null);
  const [deleting, setDeleting] = useState(false);

  const [form, setForm] = useState({
    processName: 'Knitting',
    supplierId: '',
    unit: 'kg',
    rate: '',
    currency: 'INR',
    effectiveDate: new Date().toISOString().slice(0, 10),
    notes: '',
  });

  async function loadAll() {
    setLoading(true);
    setError('');
    try {
      const [rRes, sRes] = await Promise.all([
        authFetch('/api/process-rates'),
        authFetch('/api/suppliers'),
      ]);
      if (!rRes.ok) throw new Error((await rRes.json().catch(() => ({}))).error || 'Failed to load process rates.');
      setRows(await rRes.json());
      if (sRes.ok) setSuppliers(await sRes.json());
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to load rate card.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadAll();
  }, []);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter((r) => `${r.processName} ${r.supplierName} ${r.unit} ${r.approvalStatus}`.toLowerCase().includes(q));
  }, [rows, search]);

  function openNew() {
    setEditing(null);
    setForm({
      processName: 'Knitting',
      supplierId: '',
      unit: 'kg',
      rate: '',
      currency: 'INR',
      effectiveDate: new Date().toISOString().slice(0, 10),
      notes: '',
    });
    setModalOpen(true);
  }

  function openEdit(r: ProcessRateRow) {
    setEditing(r);
    setForm({
      processName: r.processName,
      supplierId: r.supplierId ? String(r.supplierId) : '',
      unit: r.unit,
      rate: String(r.rate),
      currency: r.currency || 'INR',
      effectiveDate: r.effectiveDate || new Date().toISOString().slice(0, 10),
      notes: r.notes || '',
    });
    setModalOpen(true);
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const res = await authFetch(editing ? `/api/process-rates/${editing.id}` : '/api/process-rates', {
        method: editing ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...form,
          supplierId: form.supplierId ? Number(form.supplierId) : null,
          rate: Number(form.rate || 0),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Failed to save process rate.');
      setModalOpen(false);
      setNotice(editing ? `Updated ${form.processName} rate.` : `Added ${form.processName} rate.`);
      await loadAll();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Save failed.');
    } finally {
      setSaving(false);
    }
  }

  async function handleApprove(r: ProcessRateRow) {
    setApprovingId(r.id);
    setError('');
    try {
      const res = await authFetch(`/api/process-rates/${r.id}/approve`, { method: 'POST' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Approval failed.');
      setNotice(`Approved rate for ${r.processName}.`);
      await loadAll();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Approval failed.');
    } finally {
      setApprovingId(null);
    }
  }

  async function handleDelete() {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const res = await authFetch(`/api/process-rates/${deleteTarget.id}`, { method: 'DELETE' });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Delete failed.');
      setDeleteTarget(null);
      setRows((prev) => prev.filter((x) => x.id !== deleteTarget.id));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Delete failed.');
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div className="space-y-4">
      {error && <div className="p-3 rounded-md bg-rose-50 border border-rose-200 text-xs text-rose-800">{error}</div>}
      {notice && <div className="p-3 rounded-md bg-emerald-50 border border-emerald-200 text-xs text-emerald-800">{notice}</div>}

      <div className="bg-white border border-slate-200 rounded-lg p-3.5 flex flex-wrap items-center gap-3">
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search process or supplier..."
          className={`${inputClass} max-w-xs`}
        />
        <button type="button" onClick={() => void loadAll()} className={btnSecondary}>
          <RefreshCw className="w-3.5 h-3.5" /> Refresh
        </button>
        {canCreate && (
          <button type="button" onClick={openNew} className={`${btnTeal} ml-auto`}>
            <Plus className="w-3.5 h-3.5" /> Add Standard Rate
          </button>
        )}
      </div>

      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        {loading ? (
          <div className="p-10 text-center text-sm text-slate-500">Loading process rate card...</div>
        ) : filtered.length === 0 ? (
          <div className="p-6">
            <EmptyState
              title="No master process rates recorded"
              description="Maintain approved standard rates for Knitting, Dyeing, Heat Setting, Brushing, Stenter, Compacting, and CPL."
              action={canCreate ? <button type="button" onClick={openNew} className={btnPrimary}><Plus className="w-3.5 h-3.5" /> Add Standard Rate</button> : undefined}
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left border-collapse">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="px-4 py-2.5 font-semibold">Process</th>
                  <th className="px-4 py-2.5 font-semibold">Supplier</th>
                  <th className="px-4 py-2.5 font-semibold text-right">Rate</th>
                  <th className="px-4 py-2.5 font-semibold">Unit</th>
                  <th className="px-4 py-2.5 font-semibold">Effective Date</th>
                  <th className="px-4 py-2.5 font-semibold">Approval</th>
                  <th className="px-4 py-2.5 font-semibold">Notes</th>
                  <th className="px-4 py-2.5 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((r) => (
                  <tr key={r.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-2.5 font-semibold text-[#0F223D]">{r.processName}</td>
                    <td className="px-4 py-2.5 text-slate-700">{r.supplierName || 'Standard / Any'}</td>
                    <td className="px-4 py-2.5 text-right font-mono font-semibold text-slate-900">
                      {r.currency} {Number(r.rate).toFixed(2)}
                    </td>
                    <td className="px-4 py-2.5 text-slate-600">{r.unit}</td>
                    <td className="px-4 py-2.5 font-mono text-slate-600">{r.effectiveDate || '—'}</td>
                    <td className="px-4 py-2.5">
                      <StatusText status={r.approvalStatus} />
                      {r.approvedBy && <div className="text-[10px] text-slate-400">{r.approvedBy}</div>}
                    </td>
                    <td className="px-4 py-2.5 text-slate-500 max-w-xs truncate">{r.notes || '—'}</td>
                    <td className="px-4 py-2.5 text-right">
                      <RowActionButtons
                        label={r.processName}
                        extra={
                          canApprove && r.approvalStatus !== 'Approved' ? (
                            <button
                              type="button"
                              disabled={approvingId === r.id}
                              onClick={() => void handleApprove(r)}
                              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold rounded-md bg-emerald-50 border border-emerald-200 text-emerald-700 hover:bg-emerald-100 cursor-pointer"
                            >
                              {approvingId === r.id ? <Loader2 className="w-3 h-3 animate-spin" /> : <CheckCircle2 className="w-3 h-3" />}
                              Approve
                            </button>
                          ) : undefined
                        }
                        onEdit={canEdit ? () => openEdit(r) : undefined}
                        onDelete={canDelete ? () => setDeleteTarget(r) : undefined}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <Modal open={modalOpen} title={editing ? 'Edit Process Rate' : 'Add Master Process Rate'} onClose={() => setModalOpen(false)} maxWidth="max-w-lg">
        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid sm:grid-cols-2 gap-3.5">
            <FormField label="Process Name" required>
              <input
                list="process-name-options"
                required
                value={form.processName}
                onChange={(e) => setForm((f) => ({ ...f, processName: e.target.value }))}
                className={inputClass}
              />
              <datalist id="process-name-options">
                {PROCESS_SUGGESTIONS.map((p) => <option key={p} value={p} />)}
              </datalist>
            </FormField>
            <FormField label="Supplier (optional)">
              <select value={form.supplierId} onChange={(e) => setForm((f) => ({ ...f, supplierId: e.target.value }))} className={selectClass}>
                <option value="">Standard / Any {form.processName} Supplier</option>
                {filterSuppliersByDepartment(suppliers, 'Job Work', form.processName, editing ? form.supplierId : null).map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.companyName}{s.category ? ` (${s.category})` : ''}
                  </option>
                ))}
              </select>
            </FormField>
            <FormField label="Rate" required>
              <input type="number" step="0.01" min="0" required value={form.rate} onChange={(e) => setForm((f) => ({ ...f, rate: e.target.value }))} className={inputClass} />
            </FormField>
            <FormField label="Unit" required>
              <select value={form.unit} onChange={(e) => setForm((f) => ({ ...f, unit: e.target.value }))} className={selectClass}>
                <option value="kg">kg</option>
                <option value="pc">pc</option>
                <option value="mtr">mtr</option>
                <option value="lot">lot</option>
              </select>
            </FormField>
            <FormField label="Currency">
              <select value={form.currency} onChange={(e) => setForm((f) => ({ ...f, currency: e.target.value }))} className={selectClass}>
                <option value="INR">INR</option>
                <option value="USD">USD</option>
                <option value="EUR">EUR</option>
              </select>
            </FormField>
            <FormField label="Effective Date">
              <input type="date" value={form.effectiveDate} onChange={(e) => setForm((f) => ({ ...f, effectiveDate: e.target.value }))} className={inputClass} />
            </FormField>
            <FormField label="Notes" className="sm:col-span-2">
              <textarea rows={2} value={form.notes} onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))} className={textareaClass} />
            </FormField>
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setModalOpen(false)} className={btnSecondary}>Cancel</button>
            <button type="submit" disabled={saving} className={btnPrimary}>
              {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              {editing ? 'Update Rate' : 'Save Rate'}
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDeleteModal
        open={Boolean(deleteTarget)}
        title="Delete Process Rate"
        entityLabel={deleteTarget ? <strong>{deleteTarget.processName}</strong> : 'this rate'}
        busy={deleting}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => void handleDelete()}
      />
    </div>
  );
}

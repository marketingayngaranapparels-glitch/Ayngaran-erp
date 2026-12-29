import { useEffect, useMemo, useState } from 'react';
import { Loader2, Plus, RefreshCw } from 'lucide-react';
import { authFetch } from '../../lib/firebase.ts';
import {
  ConfirmDeleteModal,
  EmptyState,
  FormField,
  Modal,
  PageHeader,
  RowActionButtons,
  StatusText,
  btnPrimary,
  btnSecondary,
  btnTeal,
  inputClass,
  textareaClass,
} from '../ui/Primitives.tsx';

const MASTER_TYPES = [
  'Company & Branches',
  'Departments',
  'Garment Categories',
  'Fabric Types',
  'Colours & Shades',
  'Size Sets',
  'Printing Types',
  'Embroidery Types',
  'Washing Processes',
  'Production Operations',
  'Units of Measure',
  'Warehouses & Locations',
  'Payment Terms',
  'Delivery Terms',
  'Exchange Rates',
  'Expense Categories',
  'Quality Defect Categories',
] as const;

interface MasterRow {
  id: number;
  masterType: string;
  code: string;
  name: string;
  description: string;
  extraValue: string;
  isActive: boolean;
}

export function MasterSettingsView({
  canCreate,
  canEdit,
  canDelete,
}: {
  canCreate: boolean;
  canEdit: boolean;
  canDelete: boolean;
}) {
  const [rows, setRows] = useState<MasterRow[]>([]);
  const [activeType, setActiveType] = useState<string>(MASTER_TYPES[0]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<MasterRow | null>(null);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({ code: '', name: '', description: '', extraValue: '', isActive: true });

  const [deleteTarget, setDeleteTarget] = useState<MasterRow | null>(null);
  const [deleting, setDeleting] = useState(false);

  async function loadAll() {
    setLoading(true);
    setError('');
    try {
      const res = await authFetch('/api/masters');
      if (res.ok) setRows(await res.json());
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load master records.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadAll();
  }, []);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((r) => {
      if (r.masterType !== activeType) return false;
      if (q && !`${r.code} ${r.name} ${r.description} ${r.extraValue}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [rows, activeType, search]);

  function openNew() {
    setEditing(null);
    setForm({ code: '', name: '', description: '', extraValue: '', isActive: true });
    setModalOpen(true);
  }

  function openEdit(r: MasterRow) {
    setEditing(r);
    setForm({ code: r.code, name: r.name, description: r.description, extraValue: r.extraValue, isActive: r.isActive });
    setModalOpen(true);
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      const res = await authFetch(editing ? `/api/masters/${editing.id}` : '/api/masters', {
        method: editing ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...form, masterType: activeType }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Failed to save master record.');
      setModalOpen(false);
      setNotice(editing ? `Updated ${editing.code}.` : `Added ${data.code} under ${activeType}.`);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Save failed.');
    } finally {
      setSaving(false);
    }
  }

  async function confirmDelete() {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const res = await authFetch(`/api/masters/${deleteTarget.id}`, { method: 'DELETE' });
      if (!res.ok) throw new Error('Delete failed.');
      setDeleteTarget(null);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Delete failed.');
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="Master Settings"
        subtitle="Centralised unique-code masters for company branches, departments, fabrics, colours, sizes, terms, warehouses, exchange rates, and defect categories."
        actions={
          canCreate ? (
            <button type="button" onClick={openNew} className={btnPrimary}>
              <Plus className="w-3.5 h-3.5" /> Add {activeType}
            </button>
          ) : undefined
        }
      />

      {error && <div className="p-3 rounded-md bg-rose-50 border border-rose-200 text-xs text-rose-800">{error}</div>}
      {notice && <div className="p-3 rounded-md bg-emerald-50 border border-emerald-200 text-xs text-emerald-800">{notice}</div>}

      <div className="grid lg:grid-cols-[240px_1fr] gap-4">
        {/* Category List */}
        <div className="bg-white border border-slate-200 rounded-lg p-2 space-y-0.5 max-h-[70vh] overflow-y-auto">
          {MASTER_TYPES.map((mt) => {
            const count = rows.filter((r) => r.masterType === mt).length;
            const active = activeType === mt;
            return (
              <button
                key={mt}
                type="button"
                onClick={() => setActiveType(mt)}
                className={`w-full flex items-center justify-between px-3 py-2 text-xs rounded-md transition-colors cursor-pointer ${
                  active ? 'bg-[#0F223D] text-white font-semibold' : 'text-slate-700 hover:bg-slate-100'
                }`}
              >
                <span className="truncate">{mt}</span>
                <span className={`font-mono text-[11px] ${active ? 'text-teal-300' : 'text-slate-400'}`}>{count}</span>
              </button>
            );
          })}
        </div>

        {/* Table Area */}
        <div className="space-y-3">
          <div className="bg-white border border-slate-200 rounded-lg p-3 flex flex-wrap items-center gap-3">
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder={`Search ${activeType}...`} className={`${inputClass} max-w-xs`} />
            <button type="button" onClick={() => void loadAll()} className={btnSecondary}>
              <RefreshCw className="w-3.5 h-3.5" /> Refresh
            </button>
          </div>

          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            {loading ? (
              <div className="p-8 text-center text-sm text-slate-500">Loading master records...</div>
            ) : filtered.length === 0 ? (
              <div className="p-6">
                <EmptyState
                  title={`No ${activeType} configured yet`}
                  description="Add unique master codes to prevent duplicates across orders, costing, production, and finance."
                  action={canCreate ? <button type="button" onClick={openNew} className={btnTeal}><Plus className="w-3.5 h-3.5" /> Add First Record</button> : undefined}
                />
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left border-collapse">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                    <tr>
                      <th className="px-4 py-2.5 font-semibold">Code</th>
                      <th className="px-4 py-2.5 font-semibold">Name</th>
                      <th className="px-4 py-2.5 font-semibold">Extra Value</th>
                      <th className="px-4 py-2.5 font-semibold">Description</th>
                      <th className="px-4 py-2.5 font-semibold">Status</th>
                      <th className="px-4 py-2.5 font-semibold text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filtered.map((r) => (
                      <tr key={r.id} className="hover:bg-slate-50/70">
                        <td className="px-4 py-2.5 font-mono font-semibold text-[#0F223D] whitespace-nowrap">{r.code}</td>
                        <td className="px-4 py-2.5 font-medium text-slate-900">{r.name}</td>
                        <td className="px-4 py-2.5 font-mono text-slate-600">{r.extraValue || '—'}</td>
                        <td className="px-4 py-2.5 text-slate-500 max-w-xs truncate">{r.description || '—'}</td>
                        <td className="px-4 py-2.5"><StatusText status={r.isActive ? 'Active' : 'Inactive'} /></td>
                        <td className="px-4 py-2.5 text-right">
                          <RowActionButtons
                            label={r.code}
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
        </div>
      </div>

      <Modal open={modalOpen} title={editing ? `Edit ${activeType}` : `Add ${activeType}`} onClose={() => setModalOpen(false)} maxWidth="max-w-md">
        <form onSubmit={handleSave} className="space-y-4">
          <FormField label="Unique Code" required>
            <input required disabled={Boolean(editing)} value={form.code} onChange={(e) => setForm((f) => ({ ...f, code: e.target.value.toUpperCase() }))} placeholder="e.g., FAB-SJ-180" className={`${inputClass} font-mono uppercase`} />
          </FormField>
          <FormField label="Name" required>
            <input required value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} className={inputClass} />
          </FormField>
          <FormField label="Extra Value (e.g., Exchange Rate / GSM / GST %)">
            <input value={form.extraValue} onChange={(e) => setForm((f) => ({ ...f, extraValue: e.target.value }))} className={inputClass} />
          </FormField>
          <FormField label="Description">
            <textarea rows={2} value={form.description} onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))} className={textareaClass} />
          </FormField>
          <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
            <input type="checkbox" checked={form.isActive} onChange={(e) => setForm((f) => ({ ...f, isActive: e.target.checked }))} />
            Active
          </label>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setModalOpen(false)} className={btnSecondary}>Cancel</button>
            <button type="submit" disabled={saving} className={btnPrimary}>
              {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />} Save
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDeleteModal
        open={Boolean(deleteTarget)}
        title="Delete Master Record"
        entityLabel={deleteTarget ? <strong>{deleteTarget.code} — {deleteTarget.name}</strong> : 'this record'}
        busy={deleting}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => void confirmDelete()}
      />
    </div>
  );
}

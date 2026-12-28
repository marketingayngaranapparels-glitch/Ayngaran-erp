import React, { useEffect, useState } from 'react';
import { Plus, CheckCircle2, AlertCircle } from 'lucide-react';
import { authFetch } from '../../lib/firebase.ts';
import { SAMPLE_TYPES } from '../../lib/erp-constants.ts';
import {
  btnPrimary,
  btnSecondary,
  ConfirmDeleteModal,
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

interface SampleRow {
  id: number;
  buyerId: number;
  buyerName: string;
  styleNumber: string;
  sampleType: string;
  fabricStatus: string;
  trimsStatus: string;
  printingStatus: string;
  sampleQty: number;
  submissionDate: string;
  dueDate: string;
  buyerComments: string;
  approvalStatus: string;
  revisionNo: number;
  finalApprovalDate: string;
}

export function SamplingView({
  canCreate,
  canEdit,
  canDelete,
  activeBuyerId = null,
}: {
  canCreate: boolean;
  canEdit: boolean;
  canDelete: boolean;
  activeBuyerId?: number | null;
}) {
  const [samples, setSamples] = useState<SampleRow[]>([]);
  const [buyers, setBuyers] = useState<Array<{ id: number; companyName: string }>>([]);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [viewingSample, setViewingSample] = useState<SampleRow | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<SampleRow | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState('');
  const [form, setForm] = useState<Record<string, string | number>>({
    sampleType: 'Proto',
    fabricStatus: 'Pending',
    trimsStatus: 'Pending',
    printingStatus: 'N/A',
    sampleQty: 2,
    approvalStatus: 'Pending',
  });

  async function load() {
    const [sRes, bRes] = await Promise.all([authFetch('/api/samples'), authFetch('/api/buyers')]);
    if (sRes.ok) setSamples(await sRes.json());
    if (bRes.ok) setBuyers(await bRes.json());
  }

  useEffect(() => {
    void load();
  }, []);

  function openNew() {
    setEditingId(null);
    setError('');
    setForm({
      buyerId: activeBuyerId ? String(activeBuyerId) : '',
      styleNumber: '',
      sampleType: 'Proto',
      fabricStatus: 'Pending',
      trimsStatus: 'Pending',
      printingStatus: 'N/A',
      sampleQty: 2,
      dueDate: '',
      approvalStatus: 'Pending',
      buyerComments: '',
      revisionNo: 1,
    });
    setModalOpen(true);
  }

  function openEdit(s: SampleRow) {
    setEditingId(s.id);
    setError('');
    setForm({
      buyerId: String(s.buyerId),
      styleNumber: s.styleNumber,
      sampleType: s.sampleType,
      fabricStatus: s.fabricStatus,
      trimsStatus: s.trimsStatus,
      printingStatus: s.printingStatus || 'N/A',
      sampleQty: s.sampleQty,
      dueDate: s.dueDate || '',
      submissionDate: s.submissionDate || '',
      approvalStatus: s.approvalStatus,
      buyerComments: s.buyerComments || '',
      revisionNo: s.revisionNo,
    });
    setModalOpen(true);
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    const res = await authFetch(editingId ? `/api/samples/${editingId}` : '/api/samples', {
      method: editingId ? 'PUT' : 'POST',
      body: JSON.stringify({ ...form, buyerId: Number(form.buyerId) }),
    });
    if (!res.ok) {
      const json = await res.json().catch(() => ({}));
      setError(json.error || 'Failed to save sample.');
      return;
    }
    setModalOpen(false);
    setEditingId(null);
    await load();
  }

  async function markApproved(s: SampleRow) {
    await authFetch(`/api/samples/${s.id}`, {
      method: 'PUT',
      body: JSON.stringify({ ...s, approvalStatus: 'Approved' }),
    });
    await load();
  }

  async function confirmDelete() {
    if (!deleteTarget) return;
    setDeleting(true);
    setError('');
    try {
      const res = await authFetch(`/api/samples/${deleteTarget.id}`, { method: 'DELETE' });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(json.error || 'Failed to delete sample.');
        return;
      }
      setDeleteTarget(null);
      await load();
    } finally {
      setDeleting(false);
    }
  }

  const today = new Date().toISOString().slice(0, 10);
  const visibleSamples = activeBuyerId ? samples.filter((s) => s.buyerId === activeBuyerId) : samples;
  const visibleBuyers = activeBuyerId ? buyers.filter((b) => b.id === activeBuyerId) : buyers;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Sampling & Development Tracker"
        subtitle="Manage development, proto, fit, size set, photo, PP, and shipment samples with buyer comments and overdue tracking."
        actions={
          canCreate ? (
            <button type="button" onClick={openNew} className={btnPrimary}>
              <Plus className="w-3.5 h-3.5" /> New sample request
            </button>
          ) : undefined
        }
      />

      {error && (
        <div className="p-3 rounded-md bg-rose-50 border border-rose-200 text-xs text-rose-800">{error}</div>
      )}

      <div className="relative h-36 rounded-lg overflow-hidden border border-slate-200 bg-slate-100">
        <img
          src="/src/assets/images/sample_garment_studio_1798079011171.jpg"
          alt="Garment sampling studio with cotton polo and crew-neck tee"
          referrerPolicy="no-referrer"
          className="w-full h-full object-cover object-center"
        />
        <div className="absolute inset-0 bg-gradient-to-r from-[#0F223D]/85 via-[#0F223D]/40 to-transparent flex items-center px-6">
          <div className="text-white">
            <div className="text-xs font-medium text-teal-300">Sample Room Status</div>
            <div className="mt-1 font-display text-lg font-semibold">
              {visibleSamples.filter((s) => !['Approved', 'Rejected'].includes(s.approvalStatus)).length} pending approvals
            </div>
          </div>
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-xs font-medium text-slate-500 border-b border-slate-200">
              <tr>
                <th className="px-4 py-2.5 text-left">Style / Buyer</th>
                <th className="px-4 py-2.5 text-left">Type / Rev</th>
                <th className="px-4 py-2.5 text-left">Readiness</th>
                <th className="px-4 py-2.5 text-left">Due Date</th>
                <th className="px-4 py-2.5 text-left">Buyer Comments</th>
                <th className="px-4 py-2.5 text-left">Status</th>
                <th className="px-4 py-2.5 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {visibleSamples.map((s) => {
                const isOverdue = s.dueDate && s.dueDate < today && !['Approved', 'Rejected'].includes(s.approvalStatus);
                return (
                  <tr key={s.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3">
                      <div className="font-mono text-xs font-semibold text-[#0F223D]">{s.styleNumber}</div>
                      <div className="text-xs text-slate-500">{s.buyerName}</div>
                    </td>
                    <td className="px-4 py-3 text-xs">
                      <div className="font-medium text-slate-900">{s.sampleType}</div>
                      <div className="text-slate-500">Rev {s.revisionNo} · {s.sampleQty} pcs</div>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600">
                      Fabric: {s.fabricStatus} · Trims: {s.trimsStatus}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs">
                      <div className={isOverdue ? 'text-rose-700 font-semibold flex items-center gap-1' : 'text-slate-600'}>
                        {isOverdue && <AlertCircle className="w-3.5 h-3.5" />}
                        {s.dueDate || '—'}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600 max-w-xs truncate">{s.buyerComments || '—'}</td>
                    <td className="px-4 py-3"><StatusText status={s.approvalStatus} /></td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <RowActionButtons
                        label={`sample ${s.styleNumber}`}
                        onView={() => setViewingSample(s)}
                        onEdit={canEdit ? () => openEdit(s) : undefined}
                        onDelete={canDelete ? () => setDeleteTarget(s) : undefined}
                        extra={
                          canEdit && s.approvalStatus !== 'Approved' ? (
                            <button
                              type="button"
                              onClick={() => markApproved(s)}
                              title="Approve sample"
                              aria-label={`Approve ${s.styleNumber}`}
                              className="p-1.5 rounded-md border border-slate-200 text-emerald-700 hover:bg-emerald-50 hover:border-emerald-300 transition-colors cursor-pointer"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                            </button>
                          ) : undefined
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

      <Modal
        open={modalOpen}
        title={editingId ? `Edit Sample — ${form.styleNumber ?? ''}` : 'New Sample Request'}
        onClose={() => { setModalOpen(false); setEditingId(null); }}
      >
        <form onSubmit={handleSave} className="grid sm:grid-cols-2 gap-3.5">
          <FormField label="Buyer" required>
            <select className={selectClass} required value={form.buyerId ?? ''} onChange={(e) => setForm({ ...form, buyerId: e.target.value })}>
              <option value="">Select buyer</option>
              {visibleBuyers.map((b) => <option key={b.id} value={b.id}>{b.companyName}</option>)}
            </select>
          </FormField>
          <FormField label="Style Number" required>
            <input className={inputClass} required value={form.styleNumber ?? ''} onChange={(e) => setForm({ ...form, styleNumber: e.target.value })} />
          </FormField>
          <FormField label="Sample Type">
            <select className={selectClass} value={form.sampleType ?? 'Proto'} onChange={(e) => setForm({ ...form, sampleType: e.target.value })}>
              {SAMPLE_TYPES.map((t) => <option key={t}>{t}</option>)}
            </select>
          </FormField>
          <FormField label="Sample Qty">
            <input type="number" className={inputClass} value={form.sampleQty ?? 2} onChange={(e) => setForm({ ...form, sampleQty: Number(e.target.value) })} />
          </FormField>
          <FormField label="Fabric Status">
            <select className={selectClass} value={form.fabricStatus ?? 'Pending'} onChange={(e) => setForm({ ...form, fabricStatus: e.target.value })}>
              <option>Pending</option><option>In Transit</option><option>Ready</option>
            </select>
          </FormField>
          <FormField label="Trims Status">
            <select className={selectClass} value={form.trimsStatus ?? 'Pending'} onChange={(e) => setForm({ ...form, trimsStatus: e.target.value })}>
              <option>Pending</option><option>In Transit</option><option>Ready</option>
            </select>
          </FormField>
          <FormField label="Due Date">
            <input type="date" className={inputClass} value={form.dueDate ?? ''} onChange={(e) => setForm({ ...form, dueDate: e.target.value })} />
          </FormField>
          <FormField label="Approval Status">
            <select className={selectClass} value={form.approvalStatus ?? 'Pending'} onChange={(e) => setForm({ ...form, approvalStatus: e.target.value })}>
              <option>Pending</option><option>In Progress</option><option>Submitted</option><option>Approved</option>
            </select>
          </FormField>
          <FormField label="Buyer Comments" className="sm:col-span-2">
            <textarea rows={2} className={textareaClass} value={form.buyerComments ?? ''} onChange={(e) => setForm({ ...form, buyerComments: e.target.value })} />
          </FormField>
          <div className="sm:col-span-2 flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => { setModalOpen(false); setEditingId(null); }} className={btnSecondary}>Cancel</button>
            <button type="submit" className={btnPrimary}>{editingId ? 'Save changes' : 'Save sample'}</button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(viewingSample)}
        title={viewingSample ? `Sample Details — ${viewingSample.styleNumber}` : 'Sample Details'}
        onClose={() => setViewingSample(null)}
        maxWidth="max-w-lg"
      >
        {viewingSample && (
          <div className="space-y-5">
            <DetailGrid
              items={[
                { label: 'Style Number', value: viewingSample.styleNumber, mono: true },
                { label: 'Buyer', value: viewingSample.buyerName },
                { label: 'Sample Type', value: viewingSample.sampleType },
                { label: 'Revision / Qty', value: `Rev ${viewingSample.revisionNo} · ${viewingSample.sampleQty} pcs`, mono: true },
                { label: 'Fabric Status', value: viewingSample.fabricStatus },
                { label: 'Trims Status', value: viewingSample.trimsStatus },
                { label: 'Printing Status', value: viewingSample.printingStatus },
                { label: 'Approval Status', value: <StatusText status={viewingSample.approvalStatus} /> },
                { label: 'Submission Date', value: viewingSample.submissionDate, mono: true },
                { label: 'Due Date', value: viewingSample.dueDate, mono: true },
                { label: 'Final Approval Date', value: viewingSample.finalApprovalDate, mono: true },
                { label: 'Buyer Comments', value: viewingSample.buyerComments, span: true },
              ]}
            />
            <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
              {canEdit && (
                <button
                  type="button"
                  onClick={() => {
                    const s = viewingSample;
                    setViewingSample(null);
                    openEdit(s);
                  }}
                  className={btnPrimary}
                >
                  Edit sample
                </button>
              )}
              <button type="button" onClick={() => setViewingSample(null)} className={btnSecondary}>Close</button>
            </div>
          </div>
        )}
      </Modal>

      <ConfirmDeleteModal
        open={Boolean(deleteTarget)}
        title="Delete Sample"
        entityLabel={
          <>
            sample <span className="font-mono font-semibold text-[#0F223D]">{deleteTarget?.styleNumber}</span>{' '}
            ({deleteTarget?.sampleType})
          </>
        }
        buttonLabel="Delete sample"
        busy={deleting}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => void confirmDelete()}
      />
    </div>
  );
}

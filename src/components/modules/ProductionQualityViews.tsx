import React, { useEffect, useState } from 'react';
import { Plus } from 'lucide-react';
import { authFetch } from '../../lib/firebase.ts';
import { formatNumber, PRODUCTION_STAGES } from '../../lib/erp-constants.ts';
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
  textareaClass,
} from '../ui/Primitives.tsx';

interface ProdLog {
  id: number;
  orderId?: number;
  buyerId?: number | null;
  buyerName?: string;
  buyerPoNumber?: string;
  logDate: string;
  orderNo: string;
  styleNumber: string;
  stage: string;
  lineNumber: string;
  supervisorName: string;
  operatorCount: number;
  markerNumber: string;
  markerEfficiency: number;
  bundleNumber: string;
  fabricLot?: string;
  fabricWastageKg: number;
  targetQty: number;
  actualQty: number;
  rejectedQty: number;
  reworkQty: number;
  goodQty: number;
  efficiencyPct: number;
  notes?: string;
}

export function ProductionView({
  canCreate,
  canEdit,
  canDelete,
  activeBuyerId,
}: {
  canCreate: boolean;
  canEdit: boolean;
  canDelete: boolean;
  activeBuyerId?: number | null;
}) {
  const [logs, setLogs] = useState<ProdLog[]>([]);
  const [orders, setOrders] = useState<Array<{ id: number; buyerId?: number; buyerPoNumber?: string; orderNo: string; styleNumber: string }>>([]);
  const [stageFilter, setStageFilter] = useState('All');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [viewingLog, setViewingLog] = useState<ProdLog | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ProdLog | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState('');

  const [form, setForm] = useState({
    orderId: '',
    stage: 'Sewing',
    logDate: new Date().toISOString().slice(0, 10),
    lineNumber: 'Line 01',
    supervisorName: '',
    operatorCount: 25,
    markerNumber: '',
    markerEfficiency: 88,
    bundleNumber: '',
    fabricLot: '',
    fabricWastageKg: 0,
    targetQty: 600,
    actualQty: 580,
    rejectedQty: 5,
    reworkQty: 10,
    notes: '',
  });

  async function load() {
    const [pRes, oRes] = await Promise.all([authFetch('/api/production'), authFetch('/api/orders')]);
    if (pRes.ok) setLogs(await pRes.json());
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
      stage: 'Sewing',
      logDate: new Date().toISOString().slice(0, 10),
      lineNumber: 'Line 01',
      supervisorName: '',
      operatorCount: 25,
      markerNumber: '',
      markerEfficiency: 88,
      bundleNumber: '',
      fabricLot: '',
      fabricWastageKg: 0,
      targetQty: 600,
      actualQty: 580,
      rejectedQty: 5,
      reworkQty: 10,
      notes: '',
    });
    setModalOpen(true);
  }

  function openEdit(l: ProdLog) {
    setEditingId(l.id);
    setError('');
    setForm({
      orderId: l.orderId ? String(l.orderId) : '',
      stage: l.stage,
      logDate: l.logDate,
      lineNumber: l.lineNumber || '',
      supervisorName: l.supervisorName || '',
      operatorCount: l.operatorCount,
      markerNumber: l.markerNumber || '',
      markerEfficiency: l.markerEfficiency,
      bundleNumber: l.bundleNumber || '',
      fabricLot: l.fabricLot || '',
      fabricWastageKg: l.fabricWastageKg,
      targetQty: l.targetQty,
      actualQty: l.actualQty,
      rejectedQty: l.rejectedQty,
      reworkQty: l.reworkQty,
      notes: l.notes || '',
    });
    setModalOpen(true);
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    const res = await authFetch(editingId ? `/api/production/${editingId}` : '/api/production', {
      method: editingId ? 'PUT' : 'POST',
      body: JSON.stringify({
        ...form,
        orderId: Number(form.orderId),
      }),
    });
    if (!res.ok) {
      const json = await res.json().catch(() => ({}));
      setError(json.error || 'Failed to save production entry.');
      return;
    }
    setModalOpen(false);
    setEditingId(null);
    await load();
  }

  async function confirmDelete() {
    if (!deleteTarget) return;
    setDeleting(true);
    setError('');
    try {
      const res = await authFetch(`/api/production/${deleteTarget.id}`, { method: 'DELETE' });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(json.error || 'Failed to delete production entry.');
        return;
      }
      setDeleteTarget(null);
      await load();
    } finally {
      setDeleting(false);
    }
  }

  const visibleOrders = activeBuyerId ? orders.filter((o) => Number(o.buyerId) === activeBuyerId) : orders;
  const visibleOrderIds = new Set(visibleOrders.map((o) => o.id));
  const scopedLogs = activeBuyerId
    ? logs.filter((l) => Number(l.buyerId) === activeBuyerId || (l.orderId ? visibleOrderIds.has(l.orderId) : false))
    : logs;
  const filtered = stageFilter === 'All' ? scopedLogs : scopedLogs.filter((l) => l.stage === stageFilter);

  return (
    <div className="space-y-5">
      <PageHeader
        title="Production Floor Management"
        subtitle="Mobile-ready daily output entry for cutting, printing, embroidery, sewing lines, finishing, ironing, folding, and packing."
        actions={
          canCreate ? (
            <button type="button" onClick={openNew} className={btnTeal}>
              <Plus className="w-3.5 h-3.5" /> Log daily production
            </button>
          ) : undefined
        }
      />

      {error && (
        <div className="p-3 rounded-md bg-rose-50 border border-rose-200 text-xs text-rose-800">{error}</div>
      )}

      <div className="flex flex-wrap gap-1.5">
        {['All', 'Cutting', 'Printing', 'Embroidery', 'Sewing', 'Finishing', 'Packing'].map((st) => (
          <button
            key={st}
            type="button"
            onClick={() => setStageFilter(st)}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
              stageFilter === st
                ? 'bg-[#0F223D] text-white'
                : 'bg-white border border-slate-200 text-slate-600 hover:text-slate-900'
            }`}
          >
            {st}
          </button>
        ))}
      </div>

      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-xs font-medium text-slate-500 border-b border-slate-200">
              <tr>
                <th className="px-4 py-2.5 text-left">Date / Order</th>
                <th className="px-4 py-2.5 text-left">Stage / Line</th>
                <th className="px-4 py-2.5 text-left">Supervisor</th>
                <th className="px-4 py-2.5 text-right">Target</th>
                <th className="px-4 py-2.5 text-right">Actual</th>
                <th className="px-4 py-2.5 text-right">Rej / Rework</th>
                <th className="px-4 py-2.5 text-right">Good Qty</th>
                <th className="px-4 py-2.5 text-right">Efficiency</th>
                <th className="px-4 py-2.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.map((l) => (
                <tr key={l.id} className="hover:bg-slate-50/70">
                  <td className="px-4 py-3">
                    <div className="font-mono text-xs font-semibold text-[#0F223D]">
                      {l.orderNo}{l.buyerPoNumber ? ` · ${l.buyerPoNumber}` : ''}
                    </div>
                    <div className="font-mono text-xs text-slate-500">{l.logDate}{l.buyerName ? ` · ${l.buyerName}` : ''}</div>
                  </td>
                  <td className="px-4 py-3 text-xs">
                    <div className="font-semibold text-slate-900">{l.stage}</div>
                    <div className="text-slate-500">
                      {l.lineNumber} {l.markerNumber ? `· Marker ${l.markerNumber}` : ''}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-700">
                    <div>{l.supervisorName || '—'}</div>
                    <div className="text-slate-400">{l.operatorCount} operators</div>
                  </td>
                  <td className="px-4 py-3 text-right font-mono text-xs">{formatNumber(l.targetQty)}</td>
                  <td className="px-4 py-3 text-right font-mono text-xs font-medium">{formatNumber(l.actualQty)}</td>
                  <td className="px-4 py-3 text-right font-mono text-xs text-rose-700">
                    {l.rejectedQty} / {l.reworkQty}
                  </td>
                  <td className="px-4 py-3 text-right font-mono text-xs font-semibold text-emerald-700">
                    {formatNumber(l.goodQty)}
                  </td>
                  <td className="px-4 py-3 text-right font-mono text-xs font-semibold text-[#0F766E]">
                    {l.efficiencyPct}%
                  </td>
                  <td className="px-4 py-3 text-right whitespace-nowrap">
                    <RowActionButtons
                      label={`${l.stage} log ${l.orderNo}`}
                      onView={() => setViewingLog(l)}
                      onEdit={canEdit ? () => openEdit(l) : undefined}
                      onDelete={canDelete ? () => setDeleteTarget(l) : undefined}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <Modal open={modalOpen} title={editingId ? 'Edit Production Entry' : 'Log Daily Production Entry'} onClose={() => { setModalOpen(false); setEditingId(null); }}>
        <form onSubmit={handleSave} className="grid sm:grid-cols-2 gap-3.5">
          <FormField label="Order" required>
            <select className={selectClass} required value={form.orderId} onChange={(e) => setForm({ ...form, orderId: e.target.value })}>
              <option value="">Select order</option>
              {visibleOrders.map((o) => <option key={o.id} value={o.id}>{o.orderNo}{o.buyerPoNumber ? ` · ${o.buyerPoNumber}` : ''} · {o.styleNumber}</option>)}
            </select>
          </FormField>
          <FormField label="Stage">
            <select className={selectClass} value={form.stage} onChange={(e) => setForm({ ...form, stage: e.target.value })}>
              {PRODUCTION_STAGES.map((st) => <option key={st}>{st}</option>)}
            </select>
          </FormField>
          <FormField label="Date">
            <input type="date" className={inputClass} value={form.logDate} onChange={(e) => setForm({ ...form, logDate: e.target.value })} />
          </FormField>
          <FormField label="Line / Table">
            <input className={inputClass} value={form.lineNumber} onChange={(e) => setForm({ ...form, lineNumber: e.target.value })} />
          </FormField>
          <FormField label="Supervisor">
            <input className={inputClass} value={form.supervisorName} onChange={(e) => setForm({ ...form, supervisorName: e.target.value })} />
          </FormField>
          <FormField label="Operator Count">
            <input type="number" className={inputClass} value={form.operatorCount} onChange={(e) => setForm({ ...form, operatorCount: Number(e.target.value) })} />
          </FormField>
          {form.stage === 'Cutting' && (
            <>
              <FormField label="Marker Number">
                <input className={inputClass} value={form.markerNumber} onChange={(e) => setForm({ ...form, markerNumber: e.target.value })} />
              </FormField>
              <FormField label="Fabric Wastage (kg)">
                <input type="number" step="0.1" className={inputClass} value={form.fabricWastageKg} onChange={(e) => setForm({ ...form, fabricWastageKg: Number(e.target.value) })} />
              </FormField>
            </>
          )}
          <FormField label="Daily Target Qty">
            <input type="number" className={inputClass} value={form.targetQty} onChange={(e) => setForm({ ...form, targetQty: Number(e.target.value) })} />
          </FormField>
          <FormField label="Actual Output Qty">
            <input type="number" className={inputClass} value={form.actualQty} onChange={(e) => setForm({ ...form, actualQty: Number(e.target.value) })} />
          </FormField>
          <FormField label="Rejected Qty">
            <input type="number" className={inputClass} value={form.rejectedQty} onChange={(e) => setForm({ ...form, rejectedQty: Number(e.target.value) })} />
          </FormField>
          <FormField label="Rework Qty">
            <input type="number" className={inputClass} value={form.reworkQty} onChange={(e) => setForm({ ...form, reworkQty: Number(e.target.value) })} />
          </FormField>
          <FormField label="Notes" className="sm:col-span-2">
            <input className={inputClass} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
          </FormField>
          <div className="sm:col-span-2 flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => { setModalOpen(false); setEditingId(null); }} className={btnSecondary}>Cancel</button>
            <button type="submit" className={btnPrimary}>{editingId ? 'Save changes' : 'Save output'}</button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(viewingLog)}
        title={viewingLog ? `Production Log — ${viewingLog.orderNo} (${viewingLog.stage})` : 'Production Log'}
        onClose={() => setViewingLog(null)}
        maxWidth="max-w-lg"
      >
        {viewingLog && (
          <div className="space-y-5">
            <DetailGrid
              items={[
                { label: 'Order / Style', value: `${viewingLog.orderNo} · ${viewingLog.styleNumber}`, mono: true },
                { label: 'Log Date', value: viewingLog.logDate, mono: true },
                { label: 'Stage', value: viewingLog.stage },
                { label: 'Line / Table', value: viewingLog.lineNumber },
                { label: 'Supervisor', value: viewingLog.supervisorName },
                { label: 'Operators', value: viewingLog.operatorCount, mono: true },
                { label: 'Target / Actual', value: `${formatNumber(viewingLog.targetQty)} / ${formatNumber(viewingLog.actualQty)} pcs`, mono: true },
                { label: 'Good Qty', value: `${formatNumber(viewingLog.goodQty)} pcs`, mono: true },
                { label: 'Rejected / Rework', value: `${viewingLog.rejectedQty} / ${viewingLog.reworkQty}`, mono: true },
                { label: 'Efficiency', value: `${viewingLog.efficiencyPct}%`, mono: true },
                { label: 'Marker / Wastage', value: `${viewingLog.markerNumber || '—'} · ${viewingLog.fabricWastageKg} kg` },
                { label: 'Notes', value: viewingLog.notes, span: true },
              ]}
            />
            <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
              {canEdit && (
                <button
                  type="button"
                  onClick={() => {
                    const l = viewingLog;
                    setViewingLog(null);
                    openEdit(l);
                  }}
                  className={btnPrimary}
                >
                  Edit log
                </button>
              )}
              <button type="button" onClick={() => setViewingLog(null)} className={btnSecondary}>Close</button>
            </div>
          </div>
        )}
      </Modal>

      <ConfirmDeleteModal
        open={Boolean(deleteTarget)}
        title="Delete Production Entry"
        entityLabel={
          <>
            <span className="font-semibold text-[#0F223D]">{deleteTarget?.stage}</span> log for{' '}
            <span className="font-mono font-semibold">{deleteTarget?.orderNo}</span> ({deleteTarget?.logDate})
          </>
        }
        buttonLabel="Delete log"
        busy={deleting}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => void confirmDelete()}
      />
    </div>
  );
}

interface QualityRow {
  id: number;
  orderId?: number;
  inspectionDate: string;
  orderNo: string;
  styleNumber: string;
  inspectionType: string;
  checkedQty: number;
  passedQty: number;
  rejectedQty: number;
  reworkQty: number;
  defectCategory: string;
  defectDetails: string;
  correctiveAction: string;
  responsibleDept: string;
  status: string;
  inspectorName: string;
}

export function QualityView({
  canCreate,
  canEdit,
  canDelete,
}: {
  canCreate: boolean;
  canEdit: boolean;
  canDelete: boolean;
}) {
  const [rows, setRows] = useState<QualityRow[]>([]);
  const [orders, setOrders] = useState<Array<{ id: number; orderNo: string; styleNumber: string }>>([]);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [viewingRow, setViewingRow] = useState<QualityRow | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<QualityRow | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState('');

  const [form, setForm] = useState({
    orderId: '',
    inspectionType: 'Inline',
    checkedQty: 200,
    passedQty: 192,
    rejectedQty: 3,
    reworkQty: 5,
    defectCategory: 'None',
    defectDetails: '',
    correctiveAction: '',
    responsibleDept: 'Sewing',
    status: 'Pass',
  });

  async function load() {
    const [qRes, oRes] = await Promise.all([authFetch('/api/quality'), authFetch('/api/orders')]);
    if (qRes.ok) setRows(await qRes.json());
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
      inspectionType: 'Inline',
      checkedQty: 200,
      passedQty: 192,
      rejectedQty: 3,
      reworkQty: 5,
      defectCategory: 'None',
      defectDetails: '',
      correctiveAction: '',
      responsibleDept: 'Sewing',
      status: 'Pass',
    });
    setModalOpen(true);
  }

  function openEdit(r: QualityRow) {
    setEditingId(r.id);
    setError('');
    setForm({
      orderId: r.orderId ? String(r.orderId) : '',
      inspectionType: r.inspectionType,
      checkedQty: r.checkedQty,
      passedQty: r.passedQty,
      rejectedQty: r.rejectedQty,
      reworkQty: r.reworkQty,
      defectCategory: r.defectCategory,
      defectDetails: r.defectDetails || '',
      correctiveAction: r.correctiveAction || '',
      responsibleDept: r.responsibleDept || 'Sewing',
      status: r.status,
    });
    setModalOpen(true);
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    const res = await authFetch(editingId ? `/api/quality/${editingId}` : '/api/quality', {
      method: editingId ? 'PUT' : 'POST',
      body: JSON.stringify({ ...form, orderId: Number(form.orderId) }),
    });
    if (!res.ok) {
      const json = await res.json().catch(() => ({}));
      setError(json.error || 'Failed to save inspection.');
      return;
    }
    setModalOpen(false);
    setEditingId(null);
    await load();
  }

  async function confirmDelete() {
    if (!deleteTarget) return;
    setDeleting(true);
    setError('');
    try {
      const res = await authFetch(`/api/quality/${deleteTarget.id}`, { method: 'DELETE' });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(json.error || 'Failed to delete inspection.');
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
        title="Finishing & Quality Assurance"
        subtitle="Track inline, endline, final inspections, needle policy & metal detection logs, defect categories, and corrective action plans (CAP)."
        actions={
          canCreate ? (
            <button type="button" onClick={openNew} className={btnPrimary}>
              <Plus className="w-3.5 h-3.5" /> Record inspection
            </button>
          ) : undefined
        }
      />

      {error && (
        <div className="p-3 rounded-md bg-rose-50 border border-rose-200 text-xs text-rose-800">{error}</div>
      )}

      {rows.length > 0 && (() => {
        const totChk = rows.reduce((s, r) => s + Number(r.checkedQty || 0), 0);
        const totPass = rows.reduce((s, r) => s + Number(r.passedQty || 0), 0);
        const totRej = rows.reduce((s, r) => s + Number(r.rejectedQty || 0), 0);
        const totRew = rows.reduce((s, r) => s + Number(r.reworkQty || 0), 0);
        const dhu = totChk > 0 ? ((totRej + totRew) / totChk) * 100 : 0;
        const fpy = totChk > 0 ? (totPass / totChk) * 100 : 0;
        return (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="bg-white border border-slate-200 rounded-lg p-3">
              <div className="text-[11px] text-slate-500">Total Checked</div>
              <div className="font-mono text-lg font-bold text-[#0F223D]">{formatNumber(totChk)}</div>
            </div>
            <div className="bg-white border border-slate-200 rounded-lg p-3">
              <div className="text-[11px] text-slate-500">First-Pass Yield (FPY)</div>
              <div className="font-mono text-lg font-bold text-[#0F766E]">{fpy.toFixed(1)}%</div>
            </div>
            <div className="bg-white border border-slate-200 rounded-lg p-3">
              <div className="text-[11px] text-slate-500">Live DHU %</div>
              <div className={`font-mono text-lg font-bold ${dhu > 4 ? 'text-rose-700' : 'text-emerald-700'}`}>{dhu.toFixed(2)}%</div>
            </div>
            <div className="bg-white border border-slate-200 rounded-lg p-3">
              <div className="text-[11px] text-slate-500">Rejected / Rework</div>
              <div className="font-mono text-lg font-bold text-rose-700">{formatNumber(totRej)} / {formatNumber(totRew)}</div>
            </div>
          </div>
        );
      })()}

      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-xs font-medium text-slate-500 border-b border-slate-200">
              <tr>
                <th className="px-4 py-2.5 text-left">Date / Order</th>
                <th className="px-4 py-2.5 text-left">Inspection Type</th>
                <th className="px-4 py-2.5 text-right">Checked</th>
                <th className="px-4 py-2.5 text-right">Passed</th>
                <th className="px-4 py-2.5 text-right">Rej / Rework</th>
                <th className="px-4 py-2.5 text-left">Defect & CAP</th>
                <th className="px-4 py-2.5 text-left">Status</th>
                <th className="px-4 py-2.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((r) => (
                <tr key={r.id} className="hover:bg-slate-50/70">
                  <td className="px-4 py-3">
                    <div className="font-mono text-xs font-semibold text-[#0F223D]">{r.orderNo}</div>
                    <div className="font-mono text-xs text-slate-500">{r.inspectionDate}</div>
                  </td>
                  <td className="px-4 py-3 text-xs">
                    <div className="font-medium text-slate-900">{r.inspectionType}</div>
                    <div className="text-slate-500">{r.responsibleDept}</div>
                  </td>
                  <td className="px-4 py-3 text-right font-mono text-xs">{r.checkedQty}</td>
                  <td className="px-4 py-3 text-right font-mono text-xs text-emerald-700 font-semibold">{r.passedQty}</td>
                  <td className="px-4 py-3 text-right font-mono text-xs text-rose-700">{r.rejectedQty} / {r.reworkQty}</td>
                  <td className="px-4 py-3 text-xs max-w-sm">
                    <div className="font-medium text-slate-900">{r.defectCategory}</div>
                    <div className="text-slate-500 truncate">{r.correctiveAction || r.defectDetails || '—'}</div>
                  </td>
                  <td className="px-4 py-3"><StatusText status={r.status} /></td>
                  <td className="px-4 py-3 text-right whitespace-nowrap">
                    <RowActionButtons
                      label={`${r.inspectionType} inspection ${r.orderNo}`}
                      onView={() => setViewingRow(r)}
                      onEdit={canEdit ? () => openEdit(r) : undefined}
                      onDelete={canDelete ? () => setDeleteTarget(r) : undefined}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <Modal open={modalOpen} title={editingId ? 'Edit Quality Inspection / CAP' : 'Record Quality Inspection / CAP'} onClose={() => { setModalOpen(false); setEditingId(null); }}>
        <form onSubmit={handleSave} className="grid sm:grid-cols-2 gap-3.5">
          <FormField label="Order" required>
            <select className={selectClass} required value={form.orderId} onChange={(e) => setForm({ ...form, orderId: e.target.value })}>
              <option value="">Select order</option>
              {orders.map((o) => <option key={o.id} value={o.id}>{o.orderNo} · {o.styleNumber}</option>)}
            </select>
          </FormField>
          <FormField label="Inspection Type">
            <select className={selectClass} value={form.inspectionType} onChange={(e) => setForm({ ...form, inspectionType: e.target.value })}>
              {['Inline', 'Endline', 'Final', 'Fabric', 'Needle Policy', 'Metal Detection', 'Buyer Audit'].map((t) => <option key={t}>{t}</option>)}
            </select>
          </FormField>
          <FormField label="Checked Qty">
            <input type="number" className={inputClass} value={form.checkedQty} onChange={(e) => setForm({ ...form, checkedQty: Number(e.target.value) })} />
          </FormField>
          <FormField label="Passed Qty">
            <input type="number" className={inputClass} value={form.passedQty} onChange={(e) => setForm({ ...form, passedQty: Number(e.target.value) })} />
          </FormField>
          <FormField label="Defect Category">
            <input className={inputClass} value={form.defectCategory} onChange={(e) => setForm({ ...form, defectCategory: e.target.value })} />
          </FormField>
          <FormField label="Status">
            <select className={selectClass} value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>
              <option>Pass</option><option>Conditional</option><option>Fail</option><option>Open CAP</option><option>Closed CAP</option>
            </select>
          </FormField>
          <FormField label="Defect Details" className="sm:col-span-2">
            <textarea rows={2} className={textareaClass} value={form.defectDetails} onChange={(e) => setForm({ ...form, defectDetails: e.target.value })} />
          </FormField>
          <FormField label="Corrective Action Plan" className="sm:col-span-2">
            <textarea rows={2} className={textareaClass} value={form.correctiveAction} onChange={(e) => setForm({ ...form, correctiveAction: e.target.value })} />
          </FormField>
          <div className="sm:col-span-2 flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => { setModalOpen(false); setEditingId(null); }} className={btnSecondary}>Cancel</button>
            <button type="submit" className={btnPrimary}>{editingId ? 'Save changes' : 'Save inspection'}</button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(viewingRow)}
        title={viewingRow ? `Quality Inspection — ${viewingRow.orderNo}` : 'Quality Inspection'}
        onClose={() => setViewingRow(null)}
        maxWidth="max-w-lg"
      >
        {viewingRow && (
          <div className="space-y-5">
            <DetailGrid
              items={[
                { label: 'Order / Style', value: `${viewingRow.orderNo} · ${viewingRow.styleNumber}`, mono: true },
                { label: 'Inspection Date', value: viewingRow.inspectionDate, mono: true },
                { label: 'Type', value: viewingRow.inspectionType },
                { label: 'Status', value: <StatusText status={viewingRow.status} /> },
                { label: 'Checked / Passed', value: `${viewingRow.checkedQty} / ${viewingRow.passedQty}`, mono: true },
                { label: 'Rejected / Rework', value: `${viewingRow.rejectedQty} / ${viewingRow.reworkQty}`, mono: true },
                { label: 'Responsible Dept', value: viewingRow.responsibleDept },
                { label: 'Inspector', value: viewingRow.inspectorName },
                { label: 'Defect Category', value: viewingRow.defectCategory, span: true },
                { label: 'Defect Details', value: viewingRow.defectDetails, span: true },
                { label: 'Corrective Action Plan', value: viewingRow.correctiveAction, span: true },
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
                  Edit inspection
                </button>
              )}
              <button type="button" onClick={() => setViewingRow(null)} className={btnSecondary}>Close</button>
            </div>
          </div>
        )}
      </Modal>

      <ConfirmDeleteModal
        open={Boolean(deleteTarget)}
        title="Delete Quality Inspection"
        entityLabel={
          <>
            <span className="font-semibold text-[#0F223D]">{deleteTarget?.inspectionType}</span> inspection for{' '}
            <span className="font-mono font-semibold">{deleteTarget?.orderNo}</span>
          </>
        }
        buttonLabel="Delete inspection"
        busy={deleting}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => void confirmDelete()}
      />
    </div>
  );
}

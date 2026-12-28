import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CalendarClock,
  CalendarPlus,
  Download,
  Loader2,
  Plus,
  RefreshCw,
} from 'lucide-react';
import { authFetch } from '../../lib/firebase.ts';
import { exportToCsv } from '../../lib/export-utils.ts';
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

interface OrderOption {
  id: number;
  buyerId?: number;
  orderNo: string;
  styleNumber: string;
  buyerPoNumber?: string;
  buyerName?: string;
  deliveryDate?: string;
  shipmentDate?: string;
}

interface TnaTask {
  id: number;
  orderId: number;
  buyerId?: number | null;
  orderNo: string;
  buyerName: string;
  styleNumber: string;
  milestone: string;
  department: string;
  responsibleName: string;
  plannedStart: string;
  plannedEnd: string;
  actualStart: string;
  actualEnd: string;
  status: string;
  dependency: string;
  sortOrder: number;
  remarks: string;
  isOverdue: boolean;
}

const DEPARTMENTS = ['Merchandising', 'Fabric', 'Purchasing', 'Quality', 'Production', 'Dispatch'];
const TNA_STATUSES = ['Pending', 'In Progress', 'Completed', 'Delayed'];

export function TnaView({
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
  const [tasks, setTasks] = useState<TnaTask[]>([]);
  const [orders, setOrders] = useState<OrderOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // Filters
  const [filterOrderId, setFilterOrderId] = useState('');
  const [filterDept, setFilterDept] = useState('');
  const [filterStatus, setFilterStatus] = useState('');
  const [overdueOnly, setOverdueOnly] = useState(false);

  // Generator
  const [genOrderId, setGenOrderId] = useState('');
  const [generating, setGenerating] = useState(false);
  const [confirmReplaceOrderId, setConfirmReplaceOrderId] = useState<number | null>(null);

  // Inline save busy tracking
  const [savingTaskId, setSavingTaskId] = useState<number | null>(null);

  // Add / Edit modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<TnaTask | null>(null);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    orderId: '',
    styleNumber: '',
    milestone: '',
    department: 'Merchandising',
    responsibleName: '',
    plannedStart: '',
    plannedEnd: '',
    actualStart: '',
    actualEnd: '',
    status: 'Pending',
    dependency: '',
    remarks: '',
  });

  // Delete modal
  const [deleteTarget, setDeleteTarget] = useState<TnaTask | null>(null);
  const [deleting, setDeleting] = useState(false);

  async function loadAll() {
    setLoading(true);
    setError('');
    try {
      const [tRes, oRes] = await Promise.all([
        authFetch('/api/tna'),
        authFetch('/api/orders'),
      ]);
      if (!tRes.ok) throw new Error((await tRes.json().catch(() => ({}))).error || 'Failed to load T&A tasks.');
      if (!oRes.ok) throw new Error((await oRes.json().catch(() => ({}))).error || 'Failed to load orders.');
      const tData: TnaTask[] = await tRes.json();
      const oData: OrderOption[] = await oRes.json();
      setTasks(tData);
      setOrders(oData);
      if (!genOrderId && oData.length > 0) {
        setGenOrderId(String(oData[0].id));
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to load T&A calendar.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadAll();
  }, []);

  const visibleOrders = useMemo(() => {
    if (!activeBuyerId) return orders;
    return orders.filter((o) => Number(o.buyerId) === activeBuyerId);
  }, [orders, activeBuyerId]);

  const visibleOrderIds = useMemo(() => new Set(visibleOrders.map((o) => o.id)), [visibleOrders]);

  useEffect(() => {
    if (activeBuyerId) {
      setFilterOrderId((cur) => (cur && visibleOrderIds.has(Number(cur)) ? cur : ''));
      setGenOrderId((cur) => {
        if (cur && visibleOrderIds.has(Number(cur))) return cur;
        return visibleOrders[0] ? String(visibleOrders[0].id) : '';
      });
    } else if (!genOrderId && orders.length > 0) {
      setGenOrderId(String(orders[0].id));
    }
  }, [activeBuyerId, visibleOrders, visibleOrderIds, orders, genOrderId]);

  const scopedTasks = useMemo(() => {
    if (!activeBuyerId) return tasks;
    return tasks.filter((t) => Number(t.buyerId) === activeBuyerId || visibleOrderIds.has(t.orderId));
  }, [tasks, activeBuyerId, visibleOrderIds]);

  const filtered = useMemo(() => {
    return scopedTasks.filter((t) => {
      if (filterOrderId && String(t.orderId) !== filterOrderId) return false;
      if (filterDept && t.department !== filterDept) return false;
      if (filterStatus && t.status !== filterStatus) return false;
      if (overdueOnly && !t.isOverdue) return false;
      return true;
    });
  }, [scopedTasks, filterOrderId, filterDept, filterStatus, overdueOnly]);

  const kpis = useMemo(() => {
    const scope = filterOrderId ? scopedTasks.filter((t) => String(t.orderId) === filterOrderId) : scopedTasks;
    const total = scope.length;
    const completed = scope.filter((t) => t.status === 'Completed').length;
    const inProgress = scope.filter((t) => t.status === 'In Progress').length;
    const overdue = scope.filter((t) => t.isOverdue).length;
    return { total, completed, inProgress, overdue };
  }, [scopedTasks, filterOrderId]);

  async function handleGenerate(orderIdNum: number, replace = false) {
    setGenerating(true);
    setError('');
    setNotice('');
    try {
      const res = await authFetch(`/api/tna/generate/${orderIdNum}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ replace }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 409 && !replace) {
        setConfirmReplaceOrderId(orderIdNum);
        return;
      }
      if (!res.ok) throw new Error(data.error || 'Failed to generate T&A calendar.');
      setConfirmReplaceOrderId(null);
      setFilterOrderId(String(orderIdNum));
      setNotice(`Generated ${data.count || 18}-milestone Time & Action calendar.`);
      await loadAll();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to generate T&A calendar.');
    } finally {
      setGenerating(false);
    }
  }

  async function inlinePatch(task: TnaTask, patch: Partial<TnaTask>) {
    if (!canEdit) return;
    setSavingTaskId(task.id);
    setError('');
    try {
      const res = await authFetch(`/api/tna/${task.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Failed to update task.');
      const today = new Date().toISOString().slice(0, 10);
      setTasks((prev) =>
        prev.map((row) => {
          if (row.id !== task.id) return row;
          const next = { ...row, ...patch };
          next.isOverdue = next.status !== 'Completed' && Boolean(next.plannedEnd) && next.plannedEnd < today;
          return next;
        }),
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Update failed.');
    } finally {
      setSavingTaskId(null);
    }
  }

  function openAddModal() {
    const preOrder = visibleOrders.find((o) => String(o.id) === (filterOrderId || genOrderId)) || visibleOrders[0];
    setEditing(null);
    setForm({
      orderId: preOrder ? String(preOrder.id) : '',
      styleNumber: preOrder?.styleNumber || '',
      milestone: '',
      department: 'Merchandising',
      responsibleName: '',
      plannedStart: new Date().toISOString().slice(0, 10),
      plannedEnd: new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10),
      actualStart: '',
      actualEnd: '',
      status: 'Pending',
      dependency: '',
      remarks: '',
    });
    setModalOpen(true);
  }

  function openEditModal(task: TnaTask) {
    setEditing(task);
    setForm({
      orderId: String(task.orderId),
      styleNumber: task.styleNumber || '',
      milestone: task.milestone || '',
      department: task.department || 'Merchandising',
      responsibleName: task.responsibleName || '',
      plannedStart: task.plannedStart || '',
      plannedEnd: task.plannedEnd || '',
      actualStart: task.actualStart || '',
      actualEnd: task.actualEnd || '',
      status: task.status || 'Pending',
      dependency: task.dependency || '',
      remarks: task.remarks || '',
    });
    setModalOpen(true);
  }

  async function handleSaveModal(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      const payload = {
        ...form,
        orderId: Number(form.orderId),
      };
      const res = await authFetch(editing ? `/api/tna/${editing.id}` : '/api/tna', {
        method: editing ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Failed to save milestone.');
      setModalOpen(false);
      setNotice(editing ? 'Milestone updated.' : 'Custom milestone added.');
      await loadAll();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Save failed.');
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteConfirm() {
    if (!deleteTarget) return;
    setDeleting(true);
    setError('');
    try {
      const res = await authFetch(`/api/tna/${deleteTarget.id}`, { method: 'DELETE' });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Delete failed.');
      setDeleteTarget(null);
      setTasks((prev) => prev.filter((t) => t.id !== deleteTarget.id));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Delete failed.');
    } finally {
      setDeleting(false);
    }
  }

  function handleExportCsv() {
    exportToCsv(
      `Ayngaran_TNA_${new Date().toISOString().slice(0, 10)}.csv`,
      filtered.map((t) => ({
        OrderNo: t.orderNo,
        Buyer: t.buyerName,
        Style: t.styleNumber,
        Milestone: t.milestone,
        Department: t.department,
        Responsible: t.responsibleName,
        PlannedStart: t.plannedStart,
        PlannedEnd: t.plannedEnd,
        ActualStart: t.actualStart,
        ActualEnd: t.actualEnd,
        Status: t.status,
        Overdue: t.isOverdue ? 'Yes' : 'No',
        Dependency: t.dependency,
        Remarks: t.remarks,
      })),
    );
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="Time & Action (T&A) Calendar"
        subtitle="Track order-wise garment milestones from order confirmation and lab dips through cutting, sewing, inspection, and shipment."
        actions={
          <>
            <button type="button" onClick={handleExportCsv} disabled={!filtered.length} className={btnSecondary}>
              <Download className="w-3.5 h-3.5" /> Export CSV
            </button>
            {canCreate && (
              <button type="button" onClick={openAddModal} className={btnPrimary}>
                <Plus className="w-3.5 h-3.5" /> Add Milestone
              </button>
            )}
          </>
        }
      />

      {error && (
        <div className="p-3 rounded-md bg-rose-50 border border-rose-200 text-xs text-rose-800">{error}</div>
      )}
      {notice && (
        <div className="p-3 rounded-md bg-emerald-50 border border-emerald-200 text-xs text-emerald-800">{notice}</div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <KpiCard label="Total Milestones" value={kpis.total} tone="navy" />
        <KpiCard label="Completed" value={kpis.completed} tone="teal" subtext={kpis.total ? `${Math.round((kpis.completed / kpis.total) * 100)}% done` : 'No tasks'} />
        <KpiCard label="In Progress" value={kpis.inProgress} tone="amber" />
        <KpiCard label="Overdue Alerts" value={kpis.overdue} tone={kpis.overdue > 0 ? 'rose' : 'default'} subtext={kpis.overdue > 0 ? 'Past planned end date' : 'All on schedule'} />
      </div>

      {/* Generator + Filter Bar */}
      <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-3">
        {canCreate && (
          <div className="flex flex-col sm:flex-row sm:items-end gap-3 pb-3 border-b border-slate-100">
            <FormField label="Select Order to Auto-Generate 18-Milestone T&A" className="flex-1 max-w-md">
              <select
                value={genOrderId}
                onChange={(e) => setGenOrderId(e.target.value)}
                className={selectClass}
              >
                <option value="">Choose an order...</option>
                {visibleOrders.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.orderNo} · {o.styleNumber}{o.buyerName ? ` (${o.buyerName})` : ''}
                  </option>
                ))}
              </select>
            </FormField>
            <button
              type="button"
              disabled={!genOrderId || generating}
              onClick={() => handleGenerate(Number(genOrderId), false)}
              className={btnTeal}
            >
              {generating ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CalendarPlus className="w-3.5 h-3.5" />}
              Generate 18-Milestone T&A
            </button>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-3">
          <select value={filterOrderId} onChange={(e) => setFilterOrderId(e.target.value)} className={`${selectClass} w-auto min-w-[200px]`}>
            <option value="">All Orders</option>
            {visibleOrders.map((o) => (
              <option key={o.id} value={o.id}>
                {o.orderNo} · {o.styleNumber}
              </option>
            ))}
          </select>
          <select value={filterDept} onChange={(e) => setFilterDept(e.target.value)} className={`${selectClass} w-auto min-w-[150px]`}>
            <option value="">All Departments</option>
            {DEPARTMENTS.map((d) => (
              <option key={d} value={d}>{d}</option>
            ))}
          </select>
          <select value={filterStatus} onChange={(e) => setFilterStatus(e.target.value)} className={`${selectClass} w-auto min-w-[140px]`}>
            <option value="">All Statuses</option>
            {TNA_STATUSES.map((s) => (
              <option key={s} value={s}>{s}</option>
            ))}
          </select>
          <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer select-none px-2">
            <input
              type="checkbox"
              checked={overdueOnly}
              onChange={(e) => setOverdueOnly(e.target.checked)}
              className="rounded border-slate-300 text-rose-600 focus:ring-rose-500"
            />
            Overdue only
          </label>
          <button type="button" onClick={() => void loadAll()} className={`${btnSecondary} ml-auto`}>
            <RefreshCw className="w-3.5 h-3.5" /> Refresh
          </button>
        </div>
      </div>

      {/* Table */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        {loading ? (
          <div className="p-10 text-center text-sm text-slate-500">Loading T&A calendar...</div>
        ) : filtered.length === 0 ? (
          <div className="p-6">
            <EmptyState
              title="No T&A milestones match your filter"
              description="Select an order above and click Generate 18-Milestone T&A to build its complete garment schedule."
              action={
                canCreate && genOrderId ? (
                  <button type="button" onClick={() => handleGenerate(Number(genOrderId), false)} className={btnTeal}>
                    <CalendarClock className="w-3.5 h-3.5" /> Generate 18-Milestone T&A
                  </button>
                ) : undefined
              }
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left border-collapse">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="px-3 py-2.5 font-semibold whitespace-nowrap">Order / Style</th>
                  <th className="px-3 py-2.5 font-semibold">Milestone</th>
                  <th className="px-3 py-2.5 font-semibold">Dept</th>
                  <th className="px-3 py-2.5 font-semibold">Responsible</th>
                  <th className="px-3 py-2.5 font-semibold whitespace-nowrap">Planned Start</th>
                  <th className="px-3 py-2.5 font-semibold whitespace-nowrap">Planned End</th>
                  <th className="px-3 py-2.5 font-semibold whitespace-nowrap">Actual Start</th>
                  <th className="px-3 py-2.5 font-semibold whitespace-nowrap">Actual End</th>
                  <th className="px-3 py-2.5 font-semibold">Status</th>
                  <th className="px-3 py-2.5 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((t) => (
                  <tr
                    key={t.id}
                    className={t.isOverdue ? 'bg-rose-50/60 hover:bg-rose-50' : 'hover:bg-slate-50/70'}
                  >
                    <td className="px-3 py-2 whitespace-nowrap">
                      <div className="font-semibold text-[#0F223D]">{t.orderNo || `ORD-${t.orderId}`}</div>
                      <div className="text-[11px] text-slate-500">{t.styleNumber}</div>
                    </td>
                    <td className="px-3 py-2 min-w-[190px]">
                      <div className="font-medium text-slate-900 flex items-center gap-1.5">
                        {t.isOverdue && (
                          <AlertTriangle className="w-3.5 h-3.5 text-rose-600 shrink-0" />
                        )}
                        <span>{t.milestone}</span>
                      </div>
                      {t.dependency && (
                        <div className="text-[11px] text-slate-400">After: {t.dependency}</div>
                      )}
                    </td>
                    <td className="px-3 py-2 whitespace-nowrap text-slate-700">{t.department}</td>
                    <td className="px-3 py-2 whitespace-nowrap text-slate-600">{t.responsibleName || '—'}</td>
                    <td className="px-3 py-2 font-mono tabular-nums whitespace-nowrap">{t.plannedStart || '—'}</td>
                    <td className={`px-3 py-2 font-mono tabular-nums whitespace-nowrap ${t.isOverdue ? 'text-rose-700 font-semibold' : ''}`}>
                      {t.plannedEnd || '—'}
                      {t.isOverdue && <span className="block text-[10px] font-sans uppercase">Overdue</span>}
                    </td>
                    <td className="px-3 py-2 whitespace-nowrap">
                      {canEdit ? (
                        <input
                          type="date"
                          value={t.actualStart || ''}
                          disabled={savingTaskId === t.id}
                          onChange={(e) => void inlinePatch(t, { actualStart: e.target.value })}
                          className="h-7 px-1.5 text-[11px] border border-slate-200 rounded bg-white"
                        />
                      ) : (
                        <span className="font-mono">{t.actualStart || '—'}</span>
                      )}
                    </td>
                    <td className="px-3 py-2 whitespace-nowrap">
                      {canEdit ? (
                        <input
                          type="date"
                          value={t.actualEnd || ''}
                          disabled={savingTaskId === t.id}
                          onChange={(e) => void inlinePatch(t, { actualEnd: e.target.value })}
                          className="h-7 px-1.5 text-[11px] border border-slate-200 rounded bg-white"
                        />
                      ) : (
                        <span className="font-mono">{t.actualEnd || '—'}</span>
                      )}
                    </td>
                    <td className="px-3 py-2 whitespace-nowrap">
                      {canEdit ? (
                        <select
                          value={t.status}
                          disabled={savingTaskId === t.id}
                          onChange={(e) => void inlinePatch(t, { status: e.target.value })}
                          className="h-7 px-1.5 text-[11px] font-medium border border-slate-200 rounded bg-white"
                        >
                          {TNA_STATUSES.map((s) => (
                            <option key={s} value={s}>{s}</option>
                          ))}
                        </select>
                      ) : (
                        <StatusText status={t.status} />
                      )}
                    </td>
                    <td className="px-3 py-2 text-right">
                      <RowActionButtons
                        label={t.milestone}
                        onEdit={canEdit ? () => openEditModal(t) : undefined}
                        onDelete={canDelete ? () => setDeleteTarget(t) : undefined}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Add / Edit Milestone Modal */}
      <Modal
        open={modalOpen}
        title={editing ? 'Edit T&A Milestone' : 'Add Custom T&A Milestone'}
        onClose={() => setModalOpen(false)}
      >
        <form onSubmit={handleSaveModal} className="space-y-4">
          <div className="grid sm:grid-cols-2 gap-3.5">
            <FormField label="Order" required>
              <select
                required
                value={form.orderId}
                disabled={Boolean(editing)}
                onChange={(e) => {
                  const ord = orders.find((o) => String(o.id) === e.target.value);
                  setForm((f) => ({ ...f, orderId: e.target.value, styleNumber: ord?.styleNumber || f.styleNumber }));
                }}
                className={selectClass}
              >
                <option value="">Select order...</option>
                {visibleOrders.map((o) => (
                  <option key={o.id} value={o.id}>{o.orderNo} · {o.styleNumber}</option>
                ))}
              </select>
            </FormField>
            <FormField label="Department" required>
              <select
                value={form.department}
                onChange={(e) => setForm((f) => ({ ...f, department: e.target.value }))}
                className={selectClass}
              >
                {DEPARTMENTS.map((d) => <option key={d} value={d}>{d}</option>)}
              </select>
            </FormField>
            <FormField label="Milestone Name" required className="sm:col-span-2">
              <input
                required
                value={form.milestone}
                onChange={(e) => setForm((f) => ({ ...f, milestone: e.target.value }))}
                placeholder="e.g., Pre-Production Sample Approval"
                className={inputClass}
              />
            </FormField>
            <FormField label="Responsible Person">
              <input
                value={form.responsibleName}
                onChange={(e) => setForm((f) => ({ ...f, responsibleName: e.target.value }))}
                className={inputClass}
              />
            </FormField>
            <FormField label="Status">
              <select
                value={form.status}
                onChange={(e) => setForm((f) => ({ ...f, status: e.target.value }))}
                className={selectClass}
              >
                {TNA_STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
            </FormField>
            <FormField label="Planned Start">
              <input type="date" value={form.plannedStart} onChange={(e) => setForm((f) => ({ ...f, plannedStart: e.target.value }))} className={inputClass} />
            </FormField>
            <FormField label="Planned End">
              <input type="date" value={form.plannedEnd} onChange={(e) => setForm((f) => ({ ...f, plannedEnd: e.target.value }))} className={inputClass} />
            </FormField>
            <FormField label="Actual Start">
              <input type="date" value={form.actualStart} onChange={(e) => setForm((f) => ({ ...f, actualStart: e.target.value }))} className={inputClass} />
            </FormField>
            <FormField label="Actual End">
              <input type="date" value={form.actualEnd} onChange={(e) => setForm((f) => ({ ...f, actualEnd: e.target.value }))} className={inputClass} />
            </FormField>
            <FormField label="Dependency (Previous Milestone)" className="sm:col-span-2">
              <input value={form.dependency} onChange={(e) => setForm((f) => ({ ...f, dependency: e.target.value }))} className={inputClass} />
            </FormField>
            <FormField label="Remarks" className="sm:col-span-2">
              <textarea rows={2} value={form.remarks} onChange={(e) => setForm((f) => ({ ...f, remarks: e.target.value }))} className={textareaClass} />
            </FormField>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setModalOpen(false)} className={btnSecondary}>Cancel</button>
            <button type="submit" disabled={saving} className={btnPrimary}>
              {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              {editing ? 'Save Changes' : 'Add Milestone'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Confirm Replace T&A Modal */}
      <Modal
        open={confirmReplaceOrderId !== null}
        title="Replace Existing T&A Calendar?"
        onClose={() => setConfirmReplaceOrderId(null)}
        maxWidth="max-w-md"
      >
        <div className="space-y-4">
          <p className="text-sm text-slate-600">
            This order already has a T&A schedule. Regenerating will replace its existing milestones with a fresh 18-milestone plan.
          </p>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setConfirmReplaceOrderId(null)} className={btnSecondary}>Cancel</button>
            <button
              type="button"
              disabled={generating}
              onClick={() => confirmReplaceOrderId && void handleGenerate(confirmReplaceOrderId, true)}
              className={btnTeal}
            >
              {generating && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              Replace & Regenerate
            </button>
          </div>
        </div>
      </Modal>

      {/* Confirm Delete */}
      <ConfirmDeleteModal
        open={Boolean(deleteTarget)}
        title="Delete T&A Milestone"
        entityLabel={deleteTarget ? <strong>{deleteTarget.milestone}</strong> : 'this milestone'}
        busy={deleting}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => void handleDeleteConfirm()}
      />
    </div>
  );
}

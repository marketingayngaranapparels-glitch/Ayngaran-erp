import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Download,
  FileDown,
  Loader2,
  Plus,
  RefreshCw,
} from 'lucide-react';
import { authFetch } from '../../lib/firebase.ts';
import { filterSuppliersByDepartment } from '../../lib/erp-constants.ts';
import { exportDeliveryChallanPdf, exportToCsv } from '../../lib/export-utils.ts';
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
}

interface SupplierOption {
  id: number;
  companyName: string;
  supplierCode?: string;
  category?: string;
  subCategories?: string[];
  isActive?: boolean;
}

interface JobWorkRow {
  id: number;
  challanNo: string;
  challanDate: string;
  orderId: number | null;
  buyerId?: number | null;
  orderNo: string;
  styleNumber: string;
  supplierId: number;
  supplierName: string;
  supplierGst: string;
  supplierCity: string;
  processName: string;
  lotNumber: string;
  materialDesc: string;
  outwardWeightKg: number;
  returnWeightKg: number;
  acceptedWeightKg: number;
  rejectedWeightKg: number;
  expectedLossPct: number;
  ratePerKg: number;
  amount: number;
  weightDiffKg: number;
  actualLossPct: number;
  balanceWeightKg: number;
  excessLossFlag: boolean;
  status: string;
  remarks: string;
}

const PROCESSES = ['Knitting', 'Dyeing', 'Heat Setting', 'Brushing', 'Stenter', 'Compacting', 'Washing', 'Printing', 'Embroidery', 'Other'];
const STATUSES = ['Outward', 'In Process', 'Partial Return', 'Returned', 'Completed'];

export function JobWorkView({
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
  const [rows, setRows] = useState<JobWorkRow[]>([]);
  const [orders, setOrders] = useState<OrderOption[]>([]);
  const [suppliers, setSuppliers] = useState<SupplierOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // Filters
  const [filterOrder, setFilterOrder] = useState('');
  const [filterSupplier, setFilterSupplier] = useState('');
  const [filterProcess, setFilterProcess] = useState('');
  const [filterStatus, setFilterStatus] = useState('');

  // Modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<JobWorkRow | null>(null);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    challanNo: '',
    challanDate: new Date().toISOString().slice(0, 10),
    orderId: '',
    styleNumber: '',
    supplierId: '',
    processName: 'Knitting',
    lotNumber: '',
    materialDesc: '',
    outwardWeightKg: '',
    returnWeightKg: '',
    acceptedWeightKg: '',
    rejectedWeightKg: '',
    expectedLossPct: '3',
    ratePerKg: '',
    status: 'Outward',
    remarks: '',
  });

  const [deleteTarget, setDeleteTarget] = useState<JobWorkRow | null>(null);
  const [deleting, setDeleting] = useState(false);

  async function loadAll() {
    setLoading(true);
    setError('');
    try {
      const [jwRes, oRes, sRes] = await Promise.all([
        authFetch('/api/job-work'),
        authFetch('/api/orders'),
        authFetch('/api/suppliers'),
      ]);
      if (!jwRes.ok) throw new Error((await jwRes.json().catch(() => ({}))).error || 'Failed to load job work challans.');
      setRows(await jwRes.json());
      if (oRes.ok) setOrders(await oRes.json());
      if (sRes.ok) setSuppliers(await sRes.json());
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to load job work challans.');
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
      setFilterOrder((cur) => (cur && visibleOrderIds.has(Number(cur)) ? cur : ''));
    }
  }, [activeBuyerId, visibleOrderIds]);

  const filtered = useMemo(() => {
    return rows.filter((r) => {
      if (activeBuyerId) {
        const matchesBuyer = Number(r.buyerId) === activeBuyerId || (r.orderId ? visibleOrderIds.has(r.orderId) : false);
        if (!matchesBuyer) return false;
      }
      if (filterOrder && String(r.orderId || '') !== filterOrder) return false;
      if (filterSupplier && String(r.supplierId) !== filterSupplier) return false;
      if (filterProcess && r.processName !== filterProcess) return false;
      if (filterStatus && r.status !== filterStatus) return false;
      return true;
    });
  }, [rows, activeBuyerId, visibleOrderIds, filterOrder, filterSupplier, filterProcess, filterStatus]);

  const kpis = useMemo(() => {
    const outwardKg = filtered.reduce((s, r) => s + Number(r.outwardWeightKg || 0), 0);
    const returnedKg = filtered.reduce((s, r) => s + Number(r.returnWeightKg || 0), 0);
    const lossKg = filtered.reduce((s, r) => s + (r.returnWeightKg > 0 ? Math.max(0, r.weightDiffKg) : 0), 0);
    const excessAlerts = filtered.filter((r) => r.excessLossFlag).length;
    const totalValue = filtered.reduce((s, r) => s + Number(r.amount || 0), 0);
    return {
      count: filtered.length,
      outwardKg,
      returnedKg,
      lossKg,
      excessAlerts,
      totalValue,
    };
  }, [filtered]);

  // Live preview inside modal
  const liveCalc = useMemo(() => {
    const outward = Number(form.outwardWeightKg || 0);
    const ret = Number(form.returnWeightKg || 0);
    const accepted = Number(form.acceptedWeightKg || 0);
    const rejected = Number(form.rejectedWeightKg || 0);
    const expected = Number(form.expectedLossPct || 0);
    const rate = Number(form.ratePerKg || 0);
    const weightDiffKg = ret > 0 ? Number((outward - ret).toFixed(2)) : 0;
    const actualLossPct = outward > 0 && ret > 0 ? Number((((outward - ret) / outward) * 100).toFixed(2)) : 0;
    const balanceWeightKg = Number((outward - accepted - rejected).toFixed(2));
    const billable = accepted > 0 ? accepted : ret;
    const amount = Number((billable * rate).toFixed(2));
    const excess = ret > 0 && actualLossPct > expected;
    return { weightDiffKg, actualLossPct, balanceWeightKg, amount, excess };
  }, [form]);

  function openCreate() {
    setEditing(null);
    setForm({
      challanNo: '',
      challanDate: new Date().toISOString().slice(0, 10),
      orderId: visibleOrders[0] && activeBuyerId ? String(visibleOrders[0].id) : '',
      styleNumber: visibleOrders[0] && activeBuyerId ? visibleOrders[0].styleNumber : '',
      supplierId: suppliers[0] ? String(suppliers[0].id) : '',
      processName: 'Knitting',
      lotNumber: '',
      materialDesc: '',
      outwardWeightKg: '',
      returnWeightKg: '',
      acceptedWeightKg: '',
      rejectedWeightKg: '',
      expectedLossPct: '3',
      ratePerKg: '',
      status: 'Outward',
      remarks: '',
    });
    setModalOpen(true);
  }

  function openEdit(row: JobWorkRow) {
    setEditing(row);
    setForm({
      challanNo: row.challanNo,
      challanDate: row.challanDate || new Date().toISOString().slice(0, 10),
      orderId: row.orderId ? String(row.orderId) : '',
      styleNumber: row.styleNumber || '',
      supplierId: String(row.supplierId),
      processName: row.processName || 'Knitting',
      lotNumber: row.lotNumber || '',
      materialDesc: row.materialDesc || '',
      outwardWeightKg: String(row.outwardWeightKg ?? ''),
      returnWeightKg: String(row.returnWeightKg ?? ''),
      acceptedWeightKg: String(row.acceptedWeightKg ?? ''),
      rejectedWeightKg: String(row.rejectedWeightKg ?? ''),
      expectedLossPct: String(row.expectedLossPct ?? 3),
      ratePerKg: String(row.ratePerKg ?? ''),
      status: row.status || 'Outward',
      remarks: row.remarks || '',
    });
    setModalOpen(true);
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const payload = {
        ...form,
        orderId: form.orderId ? Number(form.orderId) : null,
        supplierId: Number(form.supplierId),
        outwardWeightKg: Number(form.outwardWeightKg || 0),
        returnWeightKg: Number(form.returnWeightKg || 0),
        acceptedWeightKg: Number(form.acceptedWeightKg || 0),
        rejectedWeightKg: Number(form.rejectedWeightKg || 0),
        expectedLossPct: Number(form.expectedLossPct || 0),
        ratePerKg: Number(form.ratePerKg || 0),
      };
      const res = await authFetch(editing ? `/api/job-work/${editing.id}` : '/api/job-work', {
        method: editing ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Failed to save job work challan.');
      setModalOpen(false);
      setNotice(editing ? `Updated challan ${editing.challanNo}.` : `Created challan ${data.challanNo}.`);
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
      const res = await authFetch(`/api/job-work/${deleteTarget.id}`, { method: 'DELETE' });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Delete failed.');
      setDeleteTarget(null);
      setRows((prev) => prev.filter((r) => r.id !== deleteTarget.id));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Delete failed.');
    } finally {
      setDeleting(false);
    }
  }

  function handleExportCsv() {
    exportToCsv(
      `Ayngaran_JobWork_${new Date().toISOString().slice(0, 10)}.csv`,
      filtered.map((r) => ({
        ChallanNo: r.challanNo,
        Date: r.challanDate,
        OrderNo: r.orderNo,
        Style: r.styleNumber,
        Supplier: r.supplierName,
        Process: r.processName,
        LotNo: r.lotNumber,
        OutwardKg: r.outwardWeightKg,
        ReturnKg: r.returnWeightKg,
        AcceptedKg: r.acceptedWeightKg,
        RejectedKg: r.rejectedWeightKg,
        LossKg: r.weightDiffKg,
        ActualLossPct: r.actualLossPct,
        ExpectedLossPct: r.expectedLossPct,
        ExcessAlert: r.excessLossFlag ? 'YES' : 'NO',
        RatePerKg: r.ratePerKg,
        AmountINR: r.amount,
        Status: r.status,
      })),
    );
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="Job Work & Delivery Challans"
        subtitle="Issue outward delivery challans, reconcile returned fabric weights, flag excess process losses, and print GST-ready challan PDFs."
        actions={
          <>
            <button type="button" onClick={handleExportCsv} disabled={!filtered.length} className={btnSecondary}>
              <Download className="w-3.5 h-3.5" /> Export CSV
            </button>
            {canCreate && (
              <button type="button" onClick={openCreate} className={btnPrimary}>
                <Plus className="w-3.5 h-3.5" /> New Delivery Challan
              </button>
            )}
          </>
        }
      />

      {error && <div className="p-3 rounded-md bg-rose-50 border border-rose-200 text-xs text-rose-800">{error}</div>}
      {notice && <div className="p-3 rounded-md bg-emerald-50 border border-emerald-200 text-xs text-emerald-800">{notice}</div>}

      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3.5">
        <KpiCard label="Total Challans" value={kpis.count} tone="navy" />
        <KpiCard label="Outward Weight" value={`${kpis.outwardKg.toFixed(1)} kg`} />
        <KpiCard label="Returned Weight" value={`${kpis.returnedKg.toFixed(1)} kg`} tone="teal" />
        <KpiCard label="Total Loss" value={`${kpis.lossKg.toFixed(1)} kg`} tone="amber" />
        <KpiCard label="Excess Loss Alerts" value={kpis.excessAlerts} tone={kpis.excessAlerts > 0 ? 'rose' : 'default'} />
        <KpiCard label="Process Value" value={`₹${Math.round(kpis.totalValue).toLocaleString('en-IN')}`} tone="navy" />
      </div>

      {/* Filters */}
      <div className="bg-white border border-slate-200 rounded-lg p-3.5 flex flex-wrap items-center gap-3">
        <select value={filterOrder} onChange={(e) => setFilterOrder(e.target.value)} className={`${selectClass} w-auto min-w-[180px]`}>
          <option value="">All Orders</option>
          {visibleOrders.map((o) => <option key={o.id} value={o.id}>{o.orderNo} · {o.styleNumber}</option>)}
        </select>
        <select value={filterProcess} onChange={(e) => { setFilterProcess(e.target.value); setFilterSupplier(''); }} className={`${selectClass} w-auto min-w-[140px]`}>
          <option value="">All Processes</option>
          {PROCESSES.map((p) => <option key={p} value={p}>{p}</option>)}
        </select>
        <select value={filterSupplier} onChange={(e) => setFilterSupplier(e.target.value)} className={`${selectClass} w-auto min-w-[190px]`}>
          <option value="">All {filterProcess ? `${filterProcess} ` : 'Job Work '}Suppliers</option>
          {filterSuppliersByDepartment(suppliers, 'Job Work', filterProcess || undefined).map((s) => (
            <option key={s.id} value={s.id}>
              {s.companyName}{s.category ? ` (${s.category})` : ''}
            </option>
          ))}
        </select>
        <select value={filterStatus} onChange={(e) => setFilterStatus(e.target.value)} className={`${selectClass} w-auto min-w-[140px]`}>
          <option value="">All Statuses</option>
          {STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
        </select>
        <button type="button" onClick={() => void loadAll()} className={`${btnSecondary} ml-auto`}>
          <RefreshCw className="w-3.5 h-3.5" /> Refresh
        </button>
      </div>

      {/* Table */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        {loading ? (
          <div className="p-10 text-center text-sm text-slate-500">Loading job work challans...</div>
        ) : filtered.length === 0 ? (
          <div className="p-6">
            <EmptyState
              title="No job work challans yet"
              description="Issue outward delivery challans for knitting, dyeing, stenter, or compacting and track actual weight loss."
              action={
                canCreate ? (
                  <button type="button" onClick={openCreate} className={btnTeal}>
                    <Plus className="w-3.5 h-3.5" /> New Delivery Challan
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
                  <th className="px-3 py-2.5 font-semibold whitespace-nowrap">Challan / Date</th>
                  <th className="px-3 py-2.5 font-semibold whitespace-nowrap">Order / Style</th>
                  <th className="px-3 py-2.5 font-semibold">Supplier</th>
                  <th className="px-3 py-2.5 font-semibold">Process / Lot</th>
                  <th className="px-3 py-2.5 font-semibold text-right whitespace-nowrap">Outward kg</th>
                  <th className="px-3 py-2.5 font-semibold text-right whitespace-nowrap">Return kg</th>
                  <th className="px-3 py-2.5 font-semibold text-right whitespace-nowrap">Acc / Rej kg</th>
                  <th className="px-3 py-2.5 font-semibold text-right whitespace-nowrap">Loss kg / %</th>
                  <th className="px-3 py-2.5 font-semibold text-right whitespace-nowrap">Rate / Amount</th>
                  <th className="px-3 py-2.5 font-semibold">Status</th>
                  <th className="px-3 py-2.5 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((r) => (
                  <tr key={r.id} className={r.excessLossFlag ? 'bg-rose-50/50 hover:bg-rose-50' : 'hover:bg-slate-50/70'}>
                    <td className="px-3 py-2 whitespace-nowrap">
                      <div className="font-semibold text-[#0F223D]">{r.challanNo}</div>
                      <div className="text-[11px] font-mono text-slate-500">{r.challanDate}</div>
                    </td>
                    <td className="px-3 py-2 whitespace-nowrap">
                      <div className="text-slate-800 font-medium">{r.orderNo || 'General'}</div>
                      <div className="text-[11px] text-slate-500">{r.styleNumber || '—'}</div>
                    </td>
                    <td className="px-3 py-2 min-w-[140px]">
                      <div className="font-medium text-slate-900">{r.supplierName || `Supplier #${r.supplierId}`}</div>
                      {r.supplierCity && <div className="text-[11px] text-slate-500">{r.supplierCity}</div>}
                    </td>
                    <td className="px-3 py-2 whitespace-nowrap">
                      <div className="font-medium text-slate-800">{r.processName}</div>
                      <div className="text-[11px] text-slate-500">{r.lotNumber ? `Lot ${r.lotNumber}` : '—'}</div>
                    </td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums">{Number(r.outwardWeightKg).toFixed(2)}</td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums">{Number(r.returnWeightKg).toFixed(2)}</td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums whitespace-nowrap">
                      <span className="text-emerald-700">{Number(r.acceptedWeightKg).toFixed(1)}</span>
                      <span className="text-slate-400"> / </span>
                      <span className={r.rejectedWeightKg > 0 ? 'text-rose-700' : 'text-slate-500'}>{Number(r.rejectedWeightKg).toFixed(1)}</span>
                    </td>
                    <td className="px-3 py-2 text-right whitespace-nowrap">
                      {r.returnWeightKg > 0 ? (
                        <div className={`font-mono tabular-nums ${r.excessLossFlag ? 'text-rose-700 font-semibold' : 'text-slate-700'}`}>
                          {Number(r.weightDiffKg).toFixed(2)} kg ({Number(r.actualLossPct).toFixed(1)}%)
                          {r.excessLossFlag && (
                            <div className="flex items-center justify-end gap-1 text-[10px] font-sans text-rose-700">
                              <AlertTriangle className="w-3 h-3" /> Max {r.expectedLossPct}%
                            </div>
                          )}
                        </div>
                      ) : (
                        <span className="text-slate-400">Pending</span>
                      )}
                    </td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums whitespace-nowrap">
                      <div className="font-semibold text-slate-900">₹{Number(r.amount).toLocaleString('en-IN', { maximumFractionDigits: 0 })}</div>
                      <div className="text-[11px] text-slate-500">₹{Number(r.ratePerKg).toFixed(2)}/kg</div>
                    </td>
                    <td className="px-3 py-2 whitespace-nowrap"><StatusText status={r.status} /></td>
                    <td className="px-3 py-2 text-right">
                      <RowActionButtons
                        label={r.challanNo}
                        extra={
                          <button
                            type="button"
                            onClick={() => void exportDeliveryChallanPdf(r)}
                            title="Download Delivery Challan PDF"
                            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold rounded-md border border-slate-200 text-[#0F223D] hover:bg-slate-100 cursor-pointer"
                          >
                            <FileDown className="w-3 h-3" /> PDF
                          </button>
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

      {/* Create / Edit Modal */}
      <Modal
        open={modalOpen}
        title={editing ? `Edit Challan ${editing.challanNo}` : 'New Job Work Delivery Challan'}
        onClose={() => setModalOpen(false)}
        maxWidth="max-w-3xl"
      >
        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid sm:grid-cols-3 gap-3.5">
            <FormField label="Challan No (auto if blank)">
              <input value={form.challanNo} disabled={Boolean(editing)} onChange={(e) => setForm((f) => ({ ...f, challanNo: e.target.value }))} placeholder="Auto DC-YYYY-XXXX" className={inputClass} />
            </FormField>
            <FormField label="Challan Date" required>
              <input type="date" required value={form.challanDate} onChange={(e) => setForm((f) => ({ ...f, challanDate: e.target.value }))} className={inputClass} />
            </FormField>
            <FormField label="Status">
              <select value={form.status} onChange={(e) => setForm((f) => ({ ...f, status: e.target.value }))} className={selectClass}>
                {STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
            </FormField>

            <FormField label="Process" required>
              <select
                value={form.processName}
                onChange={(e) => {
                  const nextProc = e.target.value;
                  const nextMatches = filterSuppliersByDepartment(suppliers, 'Job Work', nextProc);
                  const keepId = nextMatches.some((s) => String(s.id) === form.supplierId)
                    ? form.supplierId
                    : nextMatches.length === 1
                      ? String(nextMatches[0].id)
                      : '';
                  setForm((f) => ({ ...f, processName: nextProc, supplierId: keepId }));
                }}
                className={selectClass}
              >
                {PROCESSES.map((p) => <option key={p} value={p}>{p}</option>)}
              </select>
            </FormField>
            <FormField
              label={`Supplier / Job Worker (${filterSuppliersByDepartment(suppliers, 'Job Work', form.processName, editing ? form.supplierId : null).length} ${form.processName})`}
              required
            >
              <select required value={form.supplierId} onChange={(e) => setForm((f) => ({ ...f, supplierId: e.target.value }))} className={selectClass}>
                {(() => {
                  const list = filterSuppliersByDepartment(
                    suppliers,
                    'Job Work',
                    form.processName,
                    editing ? form.supplierId : null,
                  );
                  if (list.length === 0) {
                    return <option value="">No {form.processName} / Job Work suppliers added yet</option>;
                  }
                  return (
                    <>
                      <option value="">Select {form.processName} job worker...</option>
                      {list.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.companyName}{s.category ? ` (${s.category})` : ''}
                        </option>
                      ))}
                    </>
                  );
                })()}
              </select>
            </FormField>
            <FormField label="Linked Order (optional)">
              <select
                value={form.orderId}
                onChange={(e) => {
                  const ord = orders.find((o) => String(o.id) === e.target.value);
                  setForm((f) => ({ ...f, orderId: e.target.value, styleNumber: ord?.styleNumber || f.styleNumber }));
                }}
                className={selectClass}
              >
                <option value="">General / Stock</option>
                {visibleOrders.map((o) => <option key={o.id} value={o.id}>{o.orderNo} · {o.styleNumber}</option>)}
              </select>
            </FormField>

            <FormField label="Style Number">
              <input value={form.styleNumber} onChange={(e) => setForm((f) => ({ ...f, styleNumber: e.target.value }))} className={inputClass} />
            </FormField>
            <FormField label="Lot Number">
              <input value={form.lotNumber} onChange={(e) => setForm((f) => ({ ...f, lotNumber: e.target.value }))} className={inputClass} />
            </FormField>
            <FormField label="Rate per kg (INR)">
              <input type="number" step="0.01" min="0" value={form.ratePerKg} onChange={(e) => setForm((f) => ({ ...f, ratePerKg: e.target.value }))} className={inputClass} />
            </FormField>

            <FormField label="Material Description" className="sm:col-span-3">
              <input value={form.materialDesc} onChange={(e) => setForm((f) => ({ ...f, materialDesc: e.target.value }))} placeholder="e.g., 100% Cotton 240 GSM Loopknit Grey Fabric" className={inputClass} />
            </FormField>

            <FormField label="Outward Weight (kg)" required>
              <input type="number" step="0.01" min="0" required value={form.outwardWeightKg} onChange={(e) => setForm((f) => ({ ...f, outwardWeightKg: e.target.value }))} className={inputClass} />
            </FormField>
            <FormField label="Returned Weight (kg)">
              <input type="number" step="0.01" min="0" value={form.returnWeightKg} onChange={(e) => setForm((f) => ({ ...f, returnWeightKg: e.target.value }))} className={inputClass} />
            </FormField>
            <FormField label="Expected Loss (%)">
              <input type="number" step="0.1" min="0" max="50" value={form.expectedLossPct} onChange={(e) => setForm((f) => ({ ...f, expectedLossPct: e.target.value }))} className={inputClass} />
            </FormField>
            <FormField label="Accepted Weight (kg)">
              <input type="number" step="0.01" min="0" value={form.acceptedWeightKg} onChange={(e) => setForm((f) => ({ ...f, acceptedWeightKg: e.target.value }))} className={inputClass} />
            </FormField>
            <FormField label="Rejected Weight (kg)">
              <input type="number" step="0.01" min="0" value={form.rejectedWeightKg} onChange={(e) => setForm((f) => ({ ...f, rejectedWeightKg: e.target.value }))} className={inputClass} />
            </FormField>
            <div className="hidden sm:block" />
          </div>

          {/* Live Weight Loss Preview */}
          <div className={`rounded-lg border p-3 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs ${liveCalc.excess ? 'bg-rose-50 border-rose-200' : 'bg-slate-50 border-slate-200'}`}>
            <div>
              <div className="text-slate-500">Weight Diff</div>
              <div className="font-mono font-semibold text-slate-900">{liveCalc.weightDiffKg.toFixed(2)} kg</div>
            </div>
            <div>
              <div className="text-slate-500">Actual Loss %</div>
              <div className={`font-mono font-semibold ${liveCalc.excess ? 'text-rose-700' : 'text-emerald-700'}`}>
                {liveCalc.actualLossPct.toFixed(2)}% {liveCalc.excess ? '(EXCESS)' : ''}
              </div>
            </div>
            <div>
              <div className="text-slate-500">Balance Weight</div>
              <div className="font-mono font-semibold text-slate-900">{liveCalc.balanceWeightKg.toFixed(2)} kg</div>
            </div>
            <div>
              <div className="text-slate-500">Est. Process Charge</div>
              <div className="font-mono font-semibold text-[#0F223D]">₹{liveCalc.amount.toLocaleString('en-IN', { maximumFractionDigits: 2 })}</div>
            </div>
          </div>

          <FormField label="Remarks">
            <textarea rows={2} value={form.remarks} onChange={(e) => setForm((f) => ({ ...f, remarks: e.target.value }))} className={textareaClass} />
          </FormField>

          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setModalOpen(false)} className={btnSecondary}>Cancel</button>
            <button type="submit" disabled={saving} className={btnPrimary}>
              {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              {editing ? 'Update Challan' : 'Save Challan'}
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDeleteModal
        open={Boolean(deleteTarget)}
        title="Delete Job Work Challan"
        entityLabel={deleteTarget ? <strong>{deleteTarget.challanNo}</strong> : 'this challan'}
        busy={deleting}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => void handleDeleteConfirm()}
      />
    </div>
  );
}

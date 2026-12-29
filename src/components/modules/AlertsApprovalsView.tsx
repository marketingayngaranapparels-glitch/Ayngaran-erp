import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  CheckCircle2,
  Loader2,
  Plus,
  RefreshCw,
  RotateCcw,
  Scissors,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { authFetch } from '../../lib/firebase.ts';
import {
  EmptyState,
  FormField,
  KpiCard,
  Modal,
  PageHeader,
  StatusText,
  btnPrimary,
  btnSecondary,
  btnTeal,
  inputClass,
  selectClass,
  textareaClass,
} from '../ui/Primitives.tsx';

interface AlertRow {
  alertKey: string;
  department: string;
  orderId: number | null;
  orderNo: string;
  priority: string;
  title: string;
  description: string;
  requiredAction: string;
  dueDate: string;
  status: string;
  source: 'live' | 'manual';
}

interface PendingCosting {
  id: number;
  styleNumber: string;
  versionNo: number;
  orderNo: string;
  currency: string;
  sellingPrice: number;
  status: string;
}

interface PendingPo {
  id: number;
  poNumber: string;
  department: string;
  category: string;
  orderNo: string;
  currency: string;
  totalAmount: number;
  status: string;
  costVarianceNote: string;
}

interface PendingSample {
  id: number;
  buyerId: number;
  buyerName: string;
  buyerCode: string;
  orderNo: string;
  buyerPoNumber: string;
  styleNumber: string;
  colour: string;
  sampleType: string;
  sampleQty: number;
  dueDate: string;
  revisionNo: number;
  requestNotes: string;
  mdRequestedBy: string;
  mdRequestedAt: string;
}

export function AlertsApprovalsView({
  canApprove,
  canCreate,
}: {
  canApprove: boolean;
  canCreate: boolean;
}) {
  const [alerts, setAlerts] = useState<AlertRow[]>([]);
  const [costings, setCostings] = useState<PendingCosting[]>([]);
  const [pos, setPos] = useState<PendingPo[]>([]);
  const [samplesPending, setSamplesPending] = useState<PendingSample[]>([]);
  const [sampleBuyerFilter, setSampleBuyerFilter] = useState('');
  const [sampleReview, setSampleReview] = useState<PendingSample | null>(null);
  const [sampleRemarks, setSampleRemarks] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const [newOpen, setNewOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    department: 'Management',
    priority: 'High',
    title: '',
    description: '',
    requiredAction: '',
    dueDate: new Date().toISOString().slice(0, 10),
  });

  async function loadAll() {
    setLoading(true);
    setError('');
    try {
      const res = await authFetch('/api/alerts/overview');
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Failed to load alerts.');
      const data = await res.json();
      setAlerts(data.alerts || []);
      setCostings(data.pendingApprovals?.costings || []);
      setPos(data.pendingApprovals?.purchaseOrders || []);
      setSamplesPending(data.pendingApprovals?.samples || []);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to load alerts.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadAll();
  }, []);

  async function updateAlertStatus(a: AlertRow, status: 'Acknowledged' | 'Resolved') {
    setBusyKey(a.alertKey);
    try {
      const res = await authFetch('/api/alerts/status', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          alertKey: a.alertKey,
          department: a.department,
          orderId: a.orderId,
          priority: a.priority,
          title: a.title,
          description: a.description,
          status,
        }),
      });
      if (!res.ok) throw new Error('Update failed.');
      setNotice(`Alert marked ${status}.`);
      await loadAll();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Update failed.');
    } finally {
      setBusyKey(null);
    }
  }

  async function approveCosting(id: number, label: string) {
    setBusyKey(`cost-${id}`);
    setError('');
    try {
      const res = await authFetch(`/api/costing/${id}/approve`, { method: 'POST' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Costing approval failed.');
      setNotice(`Approved & locked costing ${label}.`);
      await loadAll();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Approval failed.');
    } finally {
      setBusyKey(null);
    }
  }

  async function rejectLegacyOverCostPo(id: number, poNumber: string) {
    setBusyKey(`po-${id}`);
    setError('');
    try {
      const res = await authFetch(`/api/purchasing/${id}/cost-approval`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ decision: 'reject', reason: 'Rejected under strict frozen-budget PO rule — revise Budget Sheet or reduce PO rate/qty.' }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'PO rejection failed.');
      setNotice(`Rejected legacy over-budget PO ${poNumber}. Update the Budget Sheet or lower the PO rate/qty to re-issue.`);
      await loadAll();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'PO rejection failed.');
    } finally {
      setBusyKey(null);
    }
  }

  async function decideSample(sampleId: number, label: string, decision: 'approve' | 'revision' | 'reject', remarks = '') {
    if ((decision === 'revision' || decision === 'reject') && !remarks.trim()) {
      setError(`Please enter remarks before marking as ${decision === 'revision' ? 'Revision Required' : 'Rejected'}.`);
      return;
    }
    setBusyKey(`sample-${sampleId}`);
    setError('');
    try {
      const res = await authFetch(`/api/samples/${sampleId}/md-approval`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ decision, remarks: remarks.trim() }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Sample decision failed.');
      setNotice(
        decision === 'approve'
          ? `Approved buyer sample ${label} for sample room.`
          : decision === 'revision'
            ? `Requested revision for ${label}.`
            : `Rejected sample request ${label}.`,
      );
      setSampleReview(null);
      setSampleRemarks('');
      await loadAll();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Sample decision failed.');
    } finally {
      setBusyKey(null);
    }
  }

  async function createManualAlert(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await authFetch('/api/alerts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(form),
      });
      if (!res.ok) throw new Error('Failed to create alert.');
      setNewOpen(false);
      setForm({ department: 'Management', priority: 'High', title: '', description: '', requiredAction: '', dueDate: new Date().toISOString().slice(0, 10) });
      setNotice('Manual alert added.');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create alert.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="Alerts & MD Approval Centre"
        subtitle="Live operational exceptions across T&A, sampling, job work losses, stock shortages, and overdue bills alongside one-click MD approvals."
        actions={
          <>
            <button type="button" onClick={() => void loadAll()} className={btnSecondary}>
              <RefreshCw className="w-3.5 h-3.5" /> Refresh
            </button>
            {canCreate && (
              <button type="button" onClick={() => setNewOpen(true)} className={btnPrimary}>
                <Plus className="w-3.5 h-3.5" /> Add Alert
              </button>
            )}
          </>
        }
      />

      {error && <div className="p-3 rounded-md bg-rose-50 border border-rose-200 text-xs text-rose-800">{error}</div>}
      {notice && <div className="p-3 rounded-md bg-emerald-50 border border-emerald-200 text-xs text-emerald-800">{notice}</div>}

      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3.5">
        <KpiCard label="Open Alerts" value={alerts.length} tone={alerts.length ? 'rose' : 'teal'} />
        <KpiCard label="Critical Alerts" value={alerts.filter((a) => a.priority === 'Critical').length} tone="rose" />
        <KpiCard label="Pending Samples (MD)" value={samplesPending.length} tone={samplesPending.length ? 'amber' : 'teal'} />
        <KpiCard label="Pending Costings" value={costings.length} tone="amber" />
        <KpiCard label="Pending PO Approvals" value={pos.length} tone="navy" />
      </div>

      {/* Buyer-Wise Pending Sample Approvals (MD Gate) */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs font-semibold text-[#0F223D]">
          <div className="flex items-center gap-2">
            <Scissors className="w-4 h-4 text-[#0F766E]" />
            Pending Buyer Sample Approvals ({samplesPending.length})
          </div>
          {samplesPending.length > 0 && (
            <select
              value={sampleBuyerFilter}
              onChange={(e) => setSampleBuyerFilter(e.target.value)}
              className="h-7 px-2 rounded border border-slate-300 bg-white text-[11px] font-medium text-slate-700"
              aria-label="Filter pending samples by buyer"
            >
              <option value="">All Buyers</option>
              {[...new Map(samplesPending.map((s) => [s.buyerId, s.buyerName])).entries()].map(([id, name]) => (
                <option key={id} value={String(id)}>{name}</option>
              ))}
            </select>
          )}
        </div>
        {samplesPending.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-500">All buyer sample requests are reviewed by MD.</div>
        ) : (
          <div className="divide-y divide-slate-100">
            {samplesPending
              .filter((s) => !sampleBuyerFilter || String(s.buyerId) === sampleBuyerFilter)
              .map((s) => (
                <div key={s.id} className="px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs hover:bg-amber-50/40">
                  <div className="min-w-0">
                    <div className="font-semibold text-[#0F223D]">
                      {s.buyerName} · {s.styleNumber} ({s.sampleType} Rev {s.revisionNo}, {s.sampleQty} pcs)
                    </div>
                    <div className="text-slate-500">
                      {[s.orderNo, s.buyerPoNumber ? `PO ${s.buyerPoNumber}` : '', s.colour ? `Colour: ${s.colour}` : '', s.dueDate ? `Due ${s.dueDate}` : '']
                        .filter(Boolean)
                        .join(' · ') || 'No linked order'}
                    </div>
                    {s.requestNotes && <div className="text-[11px] text-slate-600 mt-0.5">{s.requestNotes}</div>}
                    {s.mdRequestedBy && (
                      <div className="text-[10px] text-slate-400 mt-0.5">
                        Requested by {s.mdRequestedBy} · {s.mdRequestedAt}
                      </div>
                    )}
                  </div>
                  {canApprove && (
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        disabled={busyKey === `sample-${s.id}`}
                        onClick={() => void decideSample(s.id, `${s.buyerName} ${s.styleNumber}`, 'approve')}
                        className={btnTeal}
                      >
                        {busyKey === `sample-${s.id}` ? <Loader2 className="w-3 h-3 animate-spin" /> : <CheckCircle2 className="w-3 h-3" />}
                        Approve
                      </button>
                      <button
                        type="button"
                        disabled={busyKey === `sample-${s.id}`}
                        onClick={() => {
                          setSampleReview(s);
                          setSampleRemarks('');
                        }}
                        className={btnSecondary}
                      >
                        <RotateCcw className="w-3 h-3" /> Revision / Reject
                      </button>
                    </div>
                  )}
                </div>
              ))}
          </div>
        )}
      </div>

      {/* MD Approval Centre */}
      <div className="grid lg:grid-cols-2 gap-4">
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-100 flex items-center gap-2 text-xs font-semibold text-[#0F223D]">
            <ShieldCheck className="w-4 h-4 text-[#0F766E]" />
            Pending Costing Approvals ({costings.length})
          </div>
          {costings.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-500">All costing sheets are approved and locked.</div>
          ) : (
            <div className="divide-y divide-slate-100">
              {costings.map((c) => (
                <div key={c.id} className="px-4 py-3 flex items-center justify-between gap-3 text-xs">
                  <div>
                    <div className="font-semibold text-[#0F223D]">{c.styleNumber} (Rev {c.versionNo})</div>
                    <div className="text-slate-500">{c.orderNo || 'Standalone'} · {c.currency} {Number(c.sellingPrice).toFixed(2)}/pc</div>
                  </div>
                  {canApprove && (
                    <button
                      type="button"
                      disabled={busyKey === `cost-${c.id}`}
                      onClick={() => void approveCosting(c.id, `${c.styleNumber} Rev ${c.versionNo}`)}
                      className={btnTeal}
                    >
                      {busyKey === `cost-${c.id}` ? <Loader2 className="w-3 h-3 animate-spin" /> : <CheckCircle2 className="w-3 h-3" />}
                      Approve
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-100 flex items-center gap-2 text-xs font-semibold text-[#0F223D]">
            <AlertTriangle className="w-4 h-4 text-amber-600" />
            Pending Purchase Orders ({pos.length})
          </div>
          {pos.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-500">No purchase orders awaiting approval.</div>
          ) : (
            <div className="divide-y divide-slate-100">
              {pos.map((p) => (
                <div key={p.id} className="px-4 py-3 flex items-center justify-between gap-3 text-xs">
                  <div>
                    <div className="font-semibold text-[#0F223D]">{p.poNumber} · {p.category}</div>
                    <div className="text-slate-500">{p.orderNo || 'General'} · {p.currency} {Number(p.totalAmount).toLocaleString('en-IN')} · <StatusText status={p.status} /></div>
                    {p.costVarianceNote && <div className="text-[11px] text-rose-700 mt-0.5">{p.costVarianceNote}</div>}
                  </div>
                  {canApprove && p.status === 'Pending Cost Approval' && (
                    <button
                      type="button"
                      disabled={busyKey === `po-${p.id}`}
                      onClick={() => void rejectLegacyOverCostPo(p.id, p.poNumber)}
                      className={btnPrimary}
                      title="Over-budget POs are blocked under strict frozen-budget control. Reject here and revise the Budget Sheet or lower the PO rate."
                    >
                      {busyKey === `po-${p.id}` ? <Loader2 className="w-3 h-3 animate-spin" /> : <AlertTriangle className="w-3 h-3" />}
                      Reject Over-Budget
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Live Operational Alerts */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-100 flex items-center gap-2 text-xs font-semibold text-[#0F223D]">
          <Bell className="w-4 h-4 text-rose-600" />
          Live Operational Alerts ({alerts.length})
        </div>
        {loading ? (
          <div className="p-8 text-center text-sm text-slate-500">Scanning ERP modules for alerts...</div>
        ) : alerts.length === 0 ? (
          <div className="p-6"><EmptyState title="All clear — no open alerts" description="No overdue milestones, excess losses, stock shortages, or overdue bills detected." /></div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left border-collapse">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="px-3 py-2.5 font-semibold">Priority</th>
                  <th className="px-3 py-2.5 font-semibold">Department / Order</th>
                  <th className="px-3 py-2.5 font-semibold">Alert &amp; Required Action</th>
                  <th className="px-3 py-2.5 font-semibold">Due Date</th>
                  <th className="px-3 py-2.5 font-semibold">Status</th>
                  <th className="px-3 py-2.5 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {alerts.map((a) => (
                  <tr key={a.alertKey} className={a.priority === 'Critical' ? 'bg-rose-50/50' : 'hover:bg-slate-50/70'}>
                    <td className={`px-3 py-2.5 font-semibold ${a.priority === 'Critical' ? 'text-rose-700' : a.priority === 'High' ? 'text-amber-700' : 'text-slate-600'}`}>
                      {a.priority}
                    </td>
                    <td className="px-3 py-2.5 whitespace-nowrap">
                      <div className="font-medium text-slate-900">{a.department}</div>
                      {a.orderNo && <div className="text-[11px] font-mono text-[#0F766E]">{a.orderNo}</div>}
                    </td>
                    <td className="px-3 py-2.5">
                      <div className="font-semibold text-[#0F223D]">{a.title}</div>
                      <div className="text-slate-600">{a.description}</div>
                      {a.requiredAction && <div className="text-[11px] text-slate-500 mt-0.5">Action: {a.requiredAction}</div>}
                    </td>
                    <td className="px-3 py-2.5 font-mono whitespace-nowrap">{a.dueDate || '—'}</td>
                    <td className="px-3 py-2.5"><StatusText status={a.status} /></td>
                    <td className="px-3 py-2.5 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        {a.status === 'Open' && (
                          <button
                            type="button"
                            disabled={busyKey === a.alertKey}
                            onClick={() => void updateAlertStatus(a, 'Acknowledged')}
                            className="px-2 py-1 text-[11px] font-medium rounded border border-slate-200 hover:bg-slate-100 cursor-pointer"
                          >
                            Acknowledge
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={busyKey === a.alertKey}
                          onClick={() => void updateAlertStatus(a, 'Resolved')}
                          className="px-2 py-1 text-[11px] font-semibold rounded bg-emerald-50 border border-emerald-200 text-emerald-700 hover:bg-emerald-100 cursor-pointer"
                        >
                          Resolve
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <Modal open={newOpen} title="Add Manual Alert" onClose={() => setNewOpen(false)} maxWidth="max-w-md">
        <form onSubmit={createManualAlert} className="space-y-4">
          <FormField label="Department">
            <input value={form.department} onChange={(e) => setForm((f) => ({ ...f, department: e.target.value }))} className={inputClass} />
          </FormField>
          <FormField label="Priority">
            <select value={form.priority} onChange={(e) => setForm((f) => ({ ...f, priority: e.target.value }))} className={selectClass}>
              <option>Critical</option>
              <option>High</option>
              <option>Medium</option>
              <option>Low</option>
            </select>
          </FormField>
          <FormField label="Title" required>
            <input required value={form.title} onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))} className={inputClass} />
          </FormField>
          <FormField label="Description">
            <textarea rows={2} value={form.description} onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))} className={textareaClass} />
          </FormField>
          <FormField label="Required Action">
            <input value={form.requiredAction} onChange={(e) => setForm((f) => ({ ...f, requiredAction: e.target.value }))} className={inputClass} />
          </FormField>
          <FormField label="Due Date">
            <input type="date" value={form.dueDate} onChange={(e) => setForm((f) => ({ ...f, dueDate: e.target.value }))} className={inputClass} />
          </FormField>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setNewOpen(false)} className={btnSecondary}>Cancel</button>
            <button type="submit" disabled={saving} className={btnPrimary}>
              {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />} Create Alert
            </button>
          </div>
        </form>
      </Modal>
      <Modal
        open={Boolean(sampleReview)}
        title={sampleReview ? `Sample Decision — ${sampleReview.buyerName} (${sampleReview.styleNumber})` : 'Sample Decision'}
        onClose={() => setSampleReview(null)}
        maxWidth="max-w-md"
      >
        {sampleReview && (
          <div className="space-y-4 text-xs">
            <div className="p-3 rounded-md bg-slate-50 border border-slate-200 text-slate-700">
              {sampleReview.sampleType} Rev {sampleReview.revisionNo} · {sampleReview.sampleQty} pcs
              {sampleReview.colour ? ` · ${sampleReview.colour}` : ''}
            </div>
            <FormField label="MD Remarks" required>
              <textarea
                rows={3}
                value={sampleRemarks}
                onChange={(e) => setSampleRemarks(e.target.value)}
                placeholder="Reason for revision request or rejection..."
                className={textareaClass}
              />
            </FormField>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setSampleReview(null)} className={btnSecondary}>Cancel</button>
              <button
                type="button"
                disabled={busyKey === `sample-${sampleReview.id}`}
                onClick={() => void decideSample(sampleReview.id, `${sampleReview.buyerName} ${sampleReview.styleNumber}`, 'reject', sampleRemarks)}
                className="inline-flex items-center justify-center gap-1.5 h-9 px-3.5 text-xs font-semibold text-white bg-rose-600 hover:bg-rose-700 rounded-md cursor-pointer disabled:opacity-50"
              >
                <XCircle className="w-3.5 h-3.5" /> Reject
              </button>
              <button
                type="button"
                disabled={busyKey === `sample-${sampleReview.id}`}
                onClick={() => void decideSample(sampleReview.id, `${sampleReview.buyerName} ${sampleReview.styleNumber}`, 'revision', sampleRemarks)}
                className={btnPrimary}
              >
                <RotateCcw className="w-3.5 h-3.5" /> Request Revision
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}

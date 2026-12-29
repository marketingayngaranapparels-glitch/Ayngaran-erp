import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  FileDown,
  Loader2,
  Plus,
  RotateCcw,
  Send,
  ShieldCheck,
  Upload,
  XCircle,
} from 'lucide-react';
import { authFetch } from '../../lib/firebase.ts';
import { SAMPLE_TYPES } from '../../lib/erp-constants.ts';
import {
  btnDanger,
  btnPrimary,
  btnSecondary,
  btnTeal,
  ConfirmDeleteModal,
  DetailGrid,
  EmptyState,
  FormField,
  inputClass,
  KpiCard,
  Modal,
  PageHeader,
  RowActionButtons,
  selectClass,
  StatusText,
  textareaClass,
} from '../ui/Primitives.tsx';

interface SampleRow {
  id: number;
  orderId: number | null;
  orderNo?: string;
  buyerPoNumber?: string;
  buyerId: number;
  buyerName: string;
  buyerCode?: string;
  merchandiserName?: string;
  styleNumber: string;
  colour: string;
  sampleType: string;
  fabricStatus: string;
  trimsStatus: string;
  printingStatus: string;
  sampleQty: number;
  submissionDate: string;
  dueDate: string;
  buyerComments: string;
  requestNotes: string;
  approvalStatus: string;
  mdApprovalStatus: string;
  mdRequestedBy: string;
  mdRequestedAt: string;
  mdApprovedBy: string;
  mdApprovedAt: string;
  mdRemarks: string;
  revisionNo: number;
  finalApprovalDate: string;
  attachmentName: string;
  attachmentDataUrl: string;
}

interface BuyerOption {
  id: number;
  buyerCode?: string;
  companyName: string;
  merchandiserName?: string;
}

interface OrderOption {
  id: number;
  buyerId: number;
  orderNo: string;
  buyerPoNumber?: string;
  styleNumber: string;
  colour?: string;
  items?: Array<{ colour?: string }>;
}

const MD_STATUS_FILTERS = [
  'ALL',
  'Pending MD Approval',
  'MD Approved',
  'Revision Required',
  'Rejected',
  'Draft',
] as const;

type MdStatusFilter = (typeof MD_STATUS_FILTERS)[number];

const MAX_REF_FILE_BYTES = 4 * 1024 * 1024;

function MdStatusBadge({ status }: { status: string }) {
  const s = status || 'Pending MD Approval';
  if (s === 'MD Approved') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 text-[11px] font-semibold whitespace-nowrap">
        <CheckCircle2 className="w-3 h-3" /> MD Approved
      </span>
    );
  }
  if (s === 'Pending MD Approval') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 text-[11px] font-semibold whitespace-nowrap">
        <Clock className="w-3 h-3" /> Pending MD Approval
      </span>
    );
  }
  if (s === 'Revision Required') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-sky-50 text-sky-800 border border-sky-200 text-[11px] font-semibold whitespace-nowrap">
        <RotateCcw className="w-3 h-3" /> Revision Required
      </span>
    );
  }
  if (s === 'Rejected') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-rose-50 text-rose-700 border border-rose-200 text-[11px] font-semibold whitespace-nowrap">
        <XCircle className="w-3 h-3" /> Rejected
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-100 text-slate-600 border border-slate-200 text-[11px] font-semibold whitespace-nowrap">
      Draft
    </span>
  );
}

function downloadDataUrl(dataUrl: string, fileName: string) {
  const a = document.createElement('a');
  a.href = dataUrl;
  a.download = fileName || 'sample-reference';
  document.body.appendChild(a);
  a.click();
  a.remove();
}

export function SamplingView({
  canCreate,
  canEdit,
  canApprove = false,
  canDelete,
  isAdmin = false,
  activeBuyerId = null,
}: {
  canCreate: boolean;
  canEdit: boolean;
  canApprove?: boolean;
  canDelete: boolean;
  isAdmin?: boolean;
  activeBuyerId?: number | null;
}) {
  const [samples, setSamples] = useState<SampleRow[]>([]);
  const [buyers, setBuyers] = useState<BuyerOption[]>([]);
  const [orders, setOrders] = useState<OrderOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<'approvals' | 'tracker'>('approvals');
  const [buyerFilter, setBuyerFilter] = useState<number | null>(activeBuyerId);
  const [statusFilter, setStatusFilter] = useState<MdStatusFilter>('ALL');
  const [search, setSearch] = useState('');

  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editingRow, setEditingRow] = useState<SampleRow | null>(null);
  const [saving, setSaving] = useState(false);
  const [viewingSample, setViewingSample] = useState<SampleRow | null>(null);
  const [reviewSample, setReviewSample] = useState<SampleRow | null>(null);
  const [reviewRemarks, setReviewRemarks] = useState('');
  const [reviewBusy, setReviewBusy] = useState(false);
  const [submitBusyId, setSubmitBusyId] = useState<number | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<SampleRow | null>(null);
  const [deleting, setDeleting] = useState(false);

  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);

  const [form, setForm] = useState({
    buyerId: '',
    orderId: '',
    styleNumber: '',
    colour: '',
    sampleType: 'Proto',
    fabricStatus: 'Pending',
    trimsStatus: 'Pending',
    printingStatus: 'N/A',
    sampleQty: 2,
    dueDate: '',
    submissionDate: '',
    approvalStatus: 'Pending MD Approval',
    buyerComments: '',
    requestNotes: '',
    revisionNo: 1,
    attachmentName: '',
    attachmentDataUrl: '',
  });

  useEffect(() => {
    setBuyerFilter(activeBuyerId);
  }, [activeBuyerId]);

  async function load() {
    setLoading(true);
    try {
      const [sRes, bRes, oRes] = await Promise.all([
        authFetch('/api/samples'),
        authFetch('/api/buyers'),
        authFetch('/api/orders'),
      ]);
      if (sRes.ok) setSamples(await sRes.json());
      if (bRes.ok) setBuyers(await bRes.json());
      if (oRes.ok) setOrders(await oRes.json());
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  const scopedSamples = useMemo(
    () => (activeBuyerId ? samples.filter((s) => s.buyerId === activeBuyerId) : samples),
    [samples, activeBuyerId],
  );

  const visibleBuyers = useMemo(
    () => (activeBuyerId ? buyers.filter((b) => b.id === activeBuyerId) : buyers),
    [buyers, activeBuyerId],
  );

  // Buyer-wise approval summary dashboard cards
  const buyerSummaries = useMemo(() => {
    return visibleBuyers
      .map((b) => {
        const list = scopedSamples.filter((s) => s.buyerId === b.id);
        return {
          buyer: b,
          total: list.length,
          pendingMd: list.filter((s) => s.mdApprovalStatus === 'Pending MD Approval').length,
          mdApproved: list.filter((s) => s.mdApprovalStatus === 'MD Approved').length,
          revOrReject: list.filter(
            (s) => s.mdApprovalStatus === 'Revision Required' || s.mdApprovalStatus === 'Rejected',
          ).length,
          draft: list.filter((s) => s.mdApprovalStatus === 'Draft').length,
          buyerApproved: list.filter(
            (s) => s.approvalStatus === 'Approved' || s.approvalStatus === 'Buyer Approved',
          ).length,
        };
      })
      .sort((a, b) => b.pendingMd - a.pendingMd || b.total - a.total || a.buyer.companyName.localeCompare(b.buyer.companyName));
  }, [visibleBuyers, scopedSamples]);

  const effectiveBuyerId = activeBuyerId ?? buyerFilter;

  const filteredSamples = useMemo(() => {
    const q = search.trim().toLowerCase();
    return scopedSamples.filter((s) => {
      if (effectiveBuyerId && s.buyerId !== effectiveBuyerId) return false;
      if (statusFilter !== 'ALL' && s.mdApprovalStatus !== statusFilter) return false;
      if (!q) return true;
      return [
        s.buyerName,
        s.styleNumber,
        s.orderNo,
        s.buyerPoNumber,
        s.colour,
        s.sampleType,
        s.mdRequestedBy,
        s.requestNotes,
      ]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q));
    });
  }, [scopedSamples, effectiveBuyerId, statusFilter, search]);

  const kpis = useMemo(() => {
    const base = effectiveBuyerId
      ? scopedSamples.filter((s) => s.buyerId === effectiveBuyerId)
      : scopedSamples;
    return {
      total: base.length,
      pendingMd: base.filter((s) => s.mdApprovalStatus === 'Pending MD Approval').length,
      mdApproved: base.filter((s) => s.mdApprovalStatus === 'MD Approved').length,
      revOrReject: base.filter(
        (s) => s.mdApprovalStatus === 'Revision Required' || s.mdApprovalStatus === 'Rejected',
      ).length,
      buyerApproved: base.filter(
        (s) => s.approvalStatus === 'Approved' || s.approvalStatus === 'Buyer Approved',
      ).length,
    };
  }, [scopedSamples, effectiveBuyerId]);

  const ordersForFormBuyer = useMemo(() => {
    const bId = Number(form.buyerId);
    if (!bId) return [];
    return orders.filter((o) => o.buyerId === bId);
  }, [orders, form.buyerId]);

  const coloursForSelectedOrder = useMemo(() => {
    const oId = Number(form.orderId);
    if (!oId) return [];
    const ord = orders.find((o) => o.id === oId);
    if (!ord) return [];
    const set = new Set<string>();
    if (ord.colour) set.add(ord.colour);
    if (Array.isArray(ord.items)) {
      for (const it of ord.items) {
        if (it.colour) set.add(it.colour);
      }
    }
    return [...set];
  }, [orders, form.orderId]);

  function openNew() {
    setEditingId(null);
    setEditingRow(null);
    setError('');
    setForm({
      buyerId: effectiveBuyerId ? String(effectiveBuyerId) : visibleBuyers.length === 1 ? String(visibleBuyers[0].id) : '',
      orderId: '',
      styleNumber: '',
      colour: '',
      sampleType: 'Proto',
      fabricStatus: 'Pending',
      trimsStatus: 'Pending',
      printingStatus: 'N/A',
      sampleQty: 2,
      dueDate: '',
      submissionDate: '',
      approvalStatus: 'Pending MD Approval',
      buyerComments: '',
      requestNotes: '',
      revisionNo: 1,
      attachmentName: '',
      attachmentDataUrl: '',
    });
    setModalOpen(true);
  }

  function openEdit(s: SampleRow) {
    setEditingId(s.id);
    setEditingRow(s);
    setError('');
    setForm({
      buyerId: String(s.buyerId),
      orderId: s.orderId ? String(s.orderId) : '',
      styleNumber: s.styleNumber,
      colour: s.colour || '',
      sampleType: s.sampleType,
      fabricStatus: s.fabricStatus,
      trimsStatus: s.trimsStatus,
      printingStatus: s.printingStatus || 'N/A',
      sampleQty: s.sampleQty,
      dueDate: s.dueDate || '',
      submissionDate: s.submissionDate || '',
      approvalStatus: s.approvalStatus,
      buyerComments: s.buyerComments || '',
      requestNotes: s.requestNotes || '',
      revisionNo: s.revisionNo,
      attachmentName: s.attachmentName || '',
      attachmentDataUrl: s.attachmentDataUrl || '',
    });
    setModalOpen(true);
  }

  function handleAttachmentPick(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > MAX_REF_FILE_BYTES) {
      setError('Reference file must be 4 MB or smaller.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setForm((prev) => ({
          ...prev,
          attachmentName: file.name,
          attachmentDataUrl: reader.result as string,
        }));
      }
    };
    reader.readAsDataURL(file);
  }

  async function saveSample(submitForMdApproval: boolean) {
    setError('');
    setNotice('');
    if (!form.buyerId) {
      setError('Please select a buyer.');
      return;
    }
    if (!form.styleNumber.trim()) {
      setError('Please enter a style number or select a linked order.');
      return;
    }
    setSaving(true);
    try {
      const payload = {
        ...form,
        buyerId: Number(form.buyerId),
        orderId: form.orderId ? Number(form.orderId) : null,
        sampleQty: Math.max(1, Number(form.sampleQty || 1)),
        submitForMdApproval,
      };
      const res = await authFetch(editingId ? `/api/samples/${editingId}` : '/api/samples', {
        method: editingId ? 'PUT' : 'POST',
        body: JSON.stringify(payload),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(json.error || 'Failed to save sample request.');
        return;
      }
      setModalOpen(false);
      setEditingId(null);
      setEditingRow(null);
      setNotice(
        editingId
          ? `Updated sample request ${json.styleNumber}.`
          : submitForMdApproval
            ? `Sample ${json.styleNumber} submitted to Managing Director for approval.`
            : `Sample ${json.styleNumber} saved as Draft.`,
      );
      await load();
    } finally {
      setSaving(false);
    }
  }

  async function submitForMd(s: SampleRow) {
    setSubmitBusyId(s.id);
    setError('');
    setNotice('');
    try {
      const res = await authFetch(`/api/samples/${s.id}/submit-md`, {
        method: 'POST',
        body: JSON.stringify({ requestNotes: s.requestNotes }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(json.error || 'Unable to submit for MD approval.');
        return;
      }
      setNotice(`${s.styleNumber} (${s.buyerName}) submitted for MD approval.`);
      if (viewingSample?.id === s.id) setViewingSample(null);
      await load();
    } finally {
      setSubmitBusyId(null);
    }
  }

  async function handleMdDecision(decision: 'approve' | 'revision' | 'reject') {
    if (!reviewSample) return;
    if ((decision === 'revision' || decision === 'reject') && !reviewRemarks.trim()) {
      setError(`Please enter MD remarks before marking as ${decision === 'revision' ? 'Revision Required' : 'Rejected'}.`);
      return;
    }
    setReviewBusy(true);
    setError('');
    setNotice('');
    try {
      const res = await authFetch(`/api/samples/${reviewSample.id}/md-approval`, {
        method: 'POST',
        body: JSON.stringify({ decision, remarks: reviewRemarks.trim() }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(json.error || 'Failed to record MD decision.');
        return;
      }
      setNotice(
        decision === 'approve'
          ? `MD Approved ${reviewSample.styleNumber} (${reviewSample.buyerName}). Sample room can proceed.`
          : decision === 'revision'
            ? `Revision requested for ${reviewSample.styleNumber} (${reviewSample.buyerName}).`
            : `Sample request ${reviewSample.styleNumber} (${reviewSample.buyerName}) rejected.`,
      );
      setReviewSample(null);
      setReviewRemarks('');
      await load();
    } finally {
      setReviewBusy(false);
    }
  }

  async function markBuyerApproved(s: SampleRow) {
    setError('');
    setNotice('');
    const res = await authFetch(`/api/samples/${s.id}`, {
      method: 'PUT',
      body: JSON.stringify({ ...s, approvalStatus: 'Buyer Approved' }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      setError(json.error || 'Unable to mark buyer approved.');
      return;
    }
    setNotice(`${s.styleNumber} marked Buyer Approved.`);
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
  const canActAsMd = isAdmin;
  const activeBuyerLabel = effectiveBuyerId
    ? buyers.find((b) => b.id === effectiveBuyerId)?.companyName || `Buyer #${effectiveBuyerId}`
    : '';
  const editingLockedPostMd = Boolean(editingRow && editingRow.mdApprovalStatus === 'MD Approved');

  return (
    <div className="space-y-5">
      <PageHeader
        title="Sampling & MD Approval Dashboard"
        subtitle={
          activeBuyerLabel
            ? `Buyer-wise sample requests, MD pre-approval gate, and sample room tracking for ${activeBuyerLabel}.`
            : 'Buyer-wise sample requests requiring Managing Director approval before sample making, submission, and buyer sign-off.'
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {canCreate && (
              <button type="button" onClick={openNew} className={btnPrimary}>
                <Plus className="w-3.5 h-3.5" /> New Sample Request
              </button>
            )}
          </div>
        }
      />

      {error && (
        <div className="p-3 rounded-md bg-rose-50 border border-rose-200 text-xs text-rose-800 flex items-center justify-between gap-2">
          <span>{error}</span>
          <button type="button" onClick={() => setError('')} className="underline cursor-pointer shrink-0">Dismiss</button>
        </div>
      )}
      {notice && (
        <div className="p-3 rounded-md bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 flex items-center justify-between gap-2">
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice('')} className="underline cursor-pointer shrink-0">Dismiss</button>
        </div>
      )}

      {/* KPI Summary */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <KpiCard label="Total Sample Requests" value={kpis.total} tone="navy" />
        <KpiCard label="Pending MD Approval" value={kpis.pendingMd} tone={kpis.pendingMd > 0 ? 'amber' : 'default'} />
        <KpiCard label="MD Approved" value={kpis.mdApproved} tone="teal" subtext="Ready / in sample room" />
        <KpiCard label="Revision / Rejected" value={kpis.revOrReject} tone={kpis.revOrReject > 0 ? 'rose' : 'default'} />
        <KpiCard label="Buyer Approved" value={kpis.buyerApproved} tone="teal" />
      </div>

      {/* Buyer-Wise Sample Approval Dashboard Cards */}
      {buyerSummaries.length > 0 && (
        <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-semibold text-[#0F223D]">
              <ShieldCheck className="w-4 h-4 text-[#0F766E]" />
              Buyer-Wise MD Sample Approval Overview
            </div>
            {!activeBuyerId && buyerFilter && (
              <button
                type="button"
                onClick={() => setBuyerFilter(null)}
                className="text-xs font-medium text-[#0F766E] hover:underline cursor-pointer"
              >
                Show all buyers
              </button>
            )}
          </div>
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
            {buyerSummaries.map((b) => {
              const selected = effectiveBuyerId === b.buyer.id;
              return (
                <button
                  key={b.buyer.id}
                  type="button"
                  disabled={Boolean(activeBuyerId)}
                  onClick={() => setBuyerFilter((cur) => (cur === b.buyer.id ? null : b.buyer.id))}
                  className={`text-left rounded-lg border p-3 transition-colors ${
                    activeBuyerId ? 'cursor-default' : 'cursor-pointer'
                  } ${
                    selected
                      ? 'border-[#0F766E] bg-teal-50/70 ring-1 ring-[#0F766E]/25'
                      : b.pendingMd > 0
                        ? 'border-amber-300 bg-amber-50/40 hover:border-amber-400'
                        : 'border-slate-200 bg-slate-50/40 hover:border-slate-300'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-[#0F223D] truncate">{b.buyer.companyName}</div>
                      <div className="text-[11px] text-slate-500 truncate">
                        {[b.buyer.buyerCode, b.buyer.merchandiserName].filter(Boolean).join(' · ') || 'No merchandiser'}
                      </div>
                    </div>
                    <span className="font-mono text-xs font-bold text-[#0F223D] shrink-0">{b.total}</span>
                  </div>
                  <div className="mt-2.5 grid grid-cols-3 gap-1.5 text-[10px]">
                    <div className={`rounded px-1.5 py-1 text-center border ${b.pendingMd > 0 ? 'bg-amber-100 border-amber-300 text-amber-900 font-bold' : 'bg-white border-slate-200 text-slate-500'}`}>
                      <div>Pending</div>
                      <div className="font-mono text-xs">{b.pendingMd}</div>
                    </div>
                    <div className={`rounded px-1.5 py-1 text-center border ${b.mdApproved > 0 ? 'bg-emerald-50 border-emerald-200 text-emerald-800 font-semibold' : 'bg-white border-slate-200 text-slate-500'}`}>
                      <div>MD OK</div>
                      <div className="font-mono text-xs">{b.mdApproved}</div>
                    </div>
                    <div className={`rounded px-1.5 py-1 text-center border ${b.revOrReject > 0 ? 'bg-rose-50 border-rose-200 text-rose-800 font-semibold' : 'bg-white border-slate-200 text-slate-500'}`}>
                      <div>Rev/Rej</div>
                      <div className="font-mono text-xs">{b.revOrReject}</div>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Tabs + Filters */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-md">
            <button
              type="button"
              onClick={() => setActiveTab('approvals')}
              className={`px-3 py-1.5 rounded text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
                activeTab === 'approvals' ? 'bg-[#0F223D] text-white' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              MD Approval Dashboard ({kpis.pendingMd} pending)
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('tracker')}
              className={`px-3 py-1.5 rounded text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
                activeTab === 'tracker' ? 'bg-[#0F223D] text-white' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <ClipboardCheck className="w-3.5 h-3.5" />
              Sample Room Tracker ({filteredSamples.length})
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {!activeBuyerId && visibleBuyers.length > 1 && (
              <select
                value={buyerFilter ? String(buyerFilter) : ''}
                onChange={(e) => setBuyerFilter(e.target.value ? Number(e.target.value) : null)}
                className="h-8 px-2 text-xs bg-white border border-slate-300 rounded-md"
                aria-label="Filter by buyer"
              >
                <option value="">All Buyers</option>
                {visibleBuyers.map((b) => (
                  <option key={b.id} value={String(b.id)}>
                    {b.companyName}
                  </option>
                ))}
              </select>
            )}
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search style, PO, colour..."
              className="h-8 px-2.5 text-xs bg-white border border-slate-300 rounded-md w-48"
            />
          </div>
        </div>

        {/* Status Filter Pills */}
        <div className="px-4 py-2 border-b border-slate-100 bg-slate-50/70 flex flex-wrap items-center gap-1.5 text-[11px]">
          {MD_STATUS_FILTERS.map((st) => {
            const count =
              st === 'ALL'
                ? (effectiveBuyerId ? scopedSamples.filter((s) => s.buyerId === effectiveBuyerId) : scopedSamples).length
                : (effectiveBuyerId ? scopedSamples.filter((s) => s.buyerId === effectiveBuyerId) : scopedSamples).filter(
                    (s) => s.mdApprovalStatus === st,
                  ).length;
            return (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`px-2.5 py-1 rounded border font-medium cursor-pointer ${
                  statusFilter === st
                    ? st === 'Pending MD Approval'
                      ? 'bg-amber-600 text-white border-amber-600'
                      : 'bg-[#0F766E] text-white border-[#0F766E]'
                    : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                }`}
              >
                {st === 'ALL' ? 'All' : st} ({count})
              </button>
            );
          })}
        </div>

        {loading ? (
          <div className="p-10 text-center text-xs text-slate-500">Loading sample requests &amp; MD approvals...</div>
        ) : filteredSamples.length === 0 ? (
          <div className="p-6">
            <EmptyState
              title="No sample requests found"
              description={
                activeBuyerLabel
                  ? `Create a sample request for ${activeBuyerLabel} and submit it for Managing Director approval before making the sample.`
                  : 'Create a buyer sample request and submit it for Managing Director approval before starting sample making.'
              }
              action={
                canCreate ? (
                  <button type="button" onClick={openNew} className={btnTeal}>
                    <Plus className="w-3.5 h-3.5" /> New Sample Request
                  </button>
                ) : undefined
              }
            />
          </div>
        ) : activeTab === 'approvals' ? (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left border-collapse">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="px-4 py-2.5 font-semibold">Buyer &amp; Linked Order</th>
                  <th className="px-4 py-2.5 font-semibold">Style / Colour</th>
                  <th className="px-4 py-2.5 font-semibold">Sample Type / Qty</th>
                  <th className="px-4 py-2.5 font-semibold">Request Details</th>
                  <th className="px-4 py-2.5 font-semibold">MD Approval</th>
                  <th className="px-4 py-2.5 font-semibold">MD Remarks</th>
                  <th className="px-4 py-2.5 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredSamples.map((s) => {
                  const isPendingMd = s.mdApprovalStatus === 'Pending MD Approval';
                  const canSubmitMd =
                    canEdit &&
                    ['Draft', 'Revision Required', 'Rejected'].includes(s.mdApprovalStatus);
                  return (
                    <tr
                      key={s.id}
                      className={isPendingMd ? 'bg-amber-50/40 hover:bg-amber-50/70' : 'hover:bg-slate-50/70'}
                    >
                      <td className="px-4 py-3">
                        <div className="font-semibold text-[#0F223D]">{s.buyerName}</div>
                        <div className="text-[11px] font-mono text-slate-500">
                          {[s.orderNo, s.buyerPoNumber ? `PO ${s.buyerPoNumber}` : ''].filter(Boolean).join(' · ') || 'No linked order'}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-mono font-semibold text-[#0F223D]">{s.styleNumber}</div>
                        <div className="text-[11px] text-slate-500">{s.colour || 'Colour not set'}</div>
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <div className="font-medium text-slate-900">{s.sampleType}</div>
                        <div className="text-[11px] text-slate-500 font-mono">Rev {s.revisionNo} · {s.sampleQty} pcs</div>
                        {s.dueDate && <div className="text-[11px] font-mono text-slate-500">Due {s.dueDate}</div>}
                      </td>
                      <td className="px-4 py-3 max-w-[230px]">
                        {s.requestNotes ? (
                          <div className="text-slate-700 line-clamp-2">{s.requestNotes}</div>
                        ) : (
                          <div className="text-slate-400">No request note</div>
                        )}
                        {s.mdRequestedBy && (
                          <div className="text-[10px] text-slate-500 mt-0.5">
                            By {s.mdRequestedBy} · {s.mdRequestedAt}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <MdStatusBadge status={s.mdApprovalStatus} />
                        {s.mdApprovedBy && (
                          <div className="text-[10px] text-slate-500 mt-1">
                            {s.mdApprovedBy} · {s.mdApprovedAt}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 max-w-[200px]">
                        {s.mdRemarks ? (
                          <div className="text-slate-700 line-clamp-2">{s.mdRemarks}</div>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          {(canActAsMd || canApprove) && isPendingMd && (
                            <button
                              type="button"
                              onClick={() => {
                                setReviewSample(s);
                                setReviewRemarks(s.mdRemarks || '');
                              }}
                              className="px-2.5 py-1 rounded-md bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <ShieldCheck className="w-3 h-3" /> MD Review
                            </button>
                          )}
                          {canSubmitMd && (
                            <button
                              type="button"
                              disabled={submitBusyId === s.id}
                              onClick={() => void submitForMd(s)}
                              className="px-2.5 py-1 rounded-md bg-[#0F766E] hover:bg-[#0D9488] text-white text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                            >
                              {submitBusyId === s.id ? (
                                <Loader2 className="w-3 h-3 animate-spin" />
                              ) : (
                                <Send className="w-3 h-3" />
                              )}
                              {s.mdApprovalStatus === 'Draft' ? 'Submit to MD' : 'Re-submit'}
                            </button>
                          )}
                          <RowActionButtons
                            label={`sample ${s.styleNumber}`}
                            onView={() => setViewingSample(s)}
                            onEdit={canEdit ? () => openEdit(s) : undefined}
                            onDelete={canDelete ? () => setDeleteTarget(s) : undefined}
                          />
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-xs font-medium text-slate-500 border-b border-slate-200">
                <tr>
                  <th className="px-4 py-2.5 text-left">Style / Buyer</th>
                  <th className="px-4 py-2.5 text-left">Type / Rev</th>
                  <th className="px-4 py-2.5 text-left">MD Gate</th>
                  <th className="px-4 py-2.5 text-left">Readiness</th>
                  <th className="px-4 py-2.5 text-left">Due Date</th>
                  <th className="px-4 py-2.5 text-left">Buyer Comments</th>
                  <th className="px-4 py-2.5 text-left">Sample Status</th>
                  <th className="px-4 py-2.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredSamples.map((s) => {
                  const isOverdue =
                    s.dueDate &&
                    s.dueDate < today &&
                    !['Approved', 'Buyer Approved', 'Rejected'].includes(s.approvalStatus);
                  const mdOk = s.mdApprovalStatus === 'MD Approved';
                  return (
                    <tr key={s.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3">
                        <div className="font-mono text-xs font-semibold text-[#0F223D]">{s.styleNumber}</div>
                        <div className="text-xs text-slate-500">
                          {s.buyerName}
                          {s.colour ? ` · ${s.colour}` : ''}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-xs whitespace-nowrap">
                        <div className="font-medium text-slate-900">{s.sampleType}</div>
                        <div className="text-slate-500">Rev {s.revisionNo} · {s.sampleQty} pcs</div>
                      </td>
                      <td className="px-4 py-3">
                        <MdStatusBadge status={s.mdApprovalStatus} />
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600 whitespace-nowrap">
                        Fabric: {s.fabricStatus} · Trims: {s.trimsStatus}
                      </td>
                      <td className="px-4 py-3 font-mono text-xs whitespace-nowrap">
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
                            canEdit && mdOk && !['Approved', 'Buyer Approved'].includes(s.approvalStatus) ? (
                              <button
                                type="button"
                                onClick={() => void markBuyerApproved(s)}
                                title="Mark Buyer Approved"
                                aria-label={`Buyer approve ${s.styleNumber}`}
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
        )}
      </div>

      {/* Create / Edit Sample Request Modal */}
      <Modal
        open={modalOpen}
        title={editingId ? `Edit Sample Request — ${form.styleNumber}` : 'New Buyer Sample Request (MD Approval)'}
        onClose={() => {
          setModalOpen(false);
          setEditingId(null);
          setEditingRow(null);
        }}
        maxWidth="max-w-2xl"
      >
        <div className="space-y-4">
          {!editingId && (
            <div className="p-3 rounded-md bg-teal-50 border border-teal-200 text-xs text-teal-900">
              Standard ERP Flow: Create the sample request for the buyer and <strong>Submit for MD Approval</strong>. Sample room production starts only after Managing Director approval.
            </div>
          )}
          <div className="grid sm:grid-cols-2 gap-3.5">
            <FormField label="Buyer" required>
              <select
                className={selectClass}
                required
                disabled={Boolean(activeBuyerId)}
                value={form.buyerId}
                onChange={(e) => setForm({ ...form, buyerId: e.target.value, orderId: '' })}
              >
                <option value="">Select buyer</option>
                {visibleBuyers.map((b) => (
                  <option key={b.id} value={String(b.id)}>
                    {b.companyName}
                  </option>
                ))}
              </select>
            </FormField>

            <FormField label="Link to Buyer Order / PO (optional)">
              <select
                className={selectClass}
                value={form.orderId}
                onChange={(e) => {
                  const val = e.target.value;
                  const ord = ordersForFormBuyer.find((o) => String(o.id) === val);
                  setForm({
                    ...form,
                    orderId: val,
                    styleNumber: ord ? ord.styleNumber : form.styleNumber,
                    colour: ord?.colour && !form.colour ? ord.colour : form.colour,
                  });
                }}
              >
                <option value="">No order link (Development sample)</option>
                {ordersForFormBuyer.map((o) => (
                  <option key={o.id} value={String(o.id)}>
                    {[o.orderNo, o.buyerPoNumber ? `PO ${o.buyerPoNumber}` : '', o.styleNumber].filter(Boolean).join(' · ')}
                  </option>
                ))}
              </select>
            </FormField>

            <FormField label="Style Number" required>
              <input
                className={inputClass}
                required
                value={form.styleNumber}
                onChange={(e) => setForm({ ...form, styleNumber: e.target.value })}
                placeholder="e.g., AA-POLO-204"
              />
            </FormField>

            <FormField label="Colour / Shade">
              <input
                list="sample-order-colours"
                className={inputClass}
                value={form.colour}
                onChange={(e) => setForm({ ...form, colour: e.target.value })}
                placeholder="e.g., Navy Melange"
              />
              {coloursForSelectedOrder.length > 0 && (
                <datalist id="sample-order-colours">
                  {coloursForSelectedOrder.map((c) => (
                    <option key={c} value={c} />
                  ))}
                </datalist>
              )}
            </FormField>

            <FormField label="Sample Type">
              <select
                className={selectClass}
                value={form.sampleType}
                onChange={(e) => setForm({ ...form, sampleType: e.target.value })}
              >
                {SAMPLE_TYPES.map((t) => (
                  <option key={t}>{t}</option>
                ))}
              </select>
            </FormField>

            <FormField label="Sample Qty (pcs)">
              <input
                type="number"
                min={1}
                className={inputClass}
                value={form.sampleQty}
                onChange={(e) => setForm({ ...form, sampleQty: Number(e.target.value) })}
              />
            </FormField>

            <FormField label="Fabric Status">
              <select
                className={selectClass}
                value={form.fabricStatus}
                onChange={(e) => setForm({ ...form, fabricStatus: e.target.value })}
              >
                <option>Pending</option>
                <option>In Transit</option>
                <option>Ready</option>
              </select>
            </FormField>

            <FormField label="Trims Status">
              <select
                className={selectClass}
                value={form.trimsStatus}
                onChange={(e) => setForm({ ...form, trimsStatus: e.target.value })}
              >
                <option>Pending</option>
                <option>In Transit</option>
                <option>Ready</option>
              </select>
            </FormField>

            <FormField label="Printing / Emb Status">
              <select
                className={selectClass}
                value={form.printingStatus}
                onChange={(e) => setForm({ ...form, printingStatus: e.target.value })}
              >
                <option>N/A</option>
                <option>Pending</option>
                <option>In Transit</option>
                <option>Ready</option>
              </select>
            </FormField>

            <FormField label="Due Date">
              <input
                type="date"
                className={inputClass}
                value={form.dueDate}
                onChange={(e) => setForm({ ...form, dueDate: e.target.value })}
              />
            </FormField>

            {editingId && (editingLockedPostMd || isAdmin) && (
              <>
                <FormField label="Sample Room / Buyer Status">
                  <select
                    className={selectClass}
                    value={form.approvalStatus}
                    onChange={(e) => setForm({ ...form, approvalStatus: e.target.value })}
                  >
                    <option>In Progress</option>
                    <option>Submitted</option>
                    <option>Buyer Approved</option>
                    <option>Approved</option>
                  </select>
                </FormField>
                <FormField label="Submission Date">
                  <input
                    type="date"
                    className={inputClass}
                    value={form.submissionDate}
                    onChange={(e) => setForm({ ...form, submissionDate: e.target.value })}
                  />
                </FormField>
              </>
            )}

            <FormField label="Request Note for MD Approval" className="sm:col-span-2">
              <textarea
                rows={2}
                className={textareaClass}
                value={form.requestNotes}
                onChange={(e) => setForm({ ...form, requestNotes: e.target.value })}
                placeholder="Purpose of sample, fabric GSM/spec, target FOB, buyer deadline..."
              />
            </FormField>

            {editingId && (
              <FormField label="Buyer Comments" className="sm:col-span-2">
                <textarea
                  rows={2}
                  className={textareaClass}
                  value={form.buyerComments}
                  onChange={(e) => setForm({ ...form, buyerComments: e.target.value })}
                />
              </FormField>
            )}

            <div className="sm:col-span-2 flex flex-wrap items-center justify-between gap-2 p-3 rounded-md border border-dashed border-slate-300 bg-slate-50/60">
              <input
                ref={fileRef}
                type="file"
                accept="image/png,image/jpeg,image/webp,.pdf"
                className="hidden"
                onChange={handleAttachmentPick}
              />
              <div className="text-xs text-slate-600">
                {form.attachmentName ? (
                  <span className="font-medium text-[#0F223D]">Attached: {form.attachmentName}</span>
                ) : (
                  <span>Optional reference sketch, garment photo, or techpack PDF (max 4 MB)</span>
                )}
              </div>
              <div className="flex items-center gap-2">
                {form.attachmentName && (
                  <button
                    type="button"
                    onClick={() => setForm((p) => ({ ...p, attachmentName: '', attachmentDataUrl: '' }))}
                    className="text-xs text-rose-600 hover:underline cursor-pointer"
                  >
                    Remove
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => fileRef.current?.click()}
                  className={btnSecondary}
                >
                  <Upload className="w-3.5 h-3.5" /> Attach File
                </button>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap justify-end gap-2 pt-2 border-t border-slate-200">
            <button
              type="button"
              onClick={() => {
                setModalOpen(false);
                setEditingId(null);
                setEditingRow(null);
              }}
              className={btnSecondary}
            >
              Cancel
            </button>
            {!editingId ? (
              <>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void saveSample(false)}
                  className={btnSecondary}
                >
                  Save Draft
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void saveSample(true)}
                  className={btnTeal}
                >
                  {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                  Submit for MD Approval
                </button>
              </>
            ) : (
              <button
                type="button"
                disabled={saving}
                onClick={() => void saveSample(true)}
                className={btnPrimary}
              >
                {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />} Save Changes
              </button>
            )}
          </div>
        </div>
      </Modal>

      {/* Sample Detail View Modal */}
      <Modal
        open={Boolean(viewingSample)}
        title={viewingSample ? `Sample Request — ${viewingSample.styleNumber} (${viewingSample.buyerName})` : 'Sample Details'}
        onClose={() => setViewingSample(null)}
        maxWidth="max-w-xl"
      >
        {viewingSample && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-md bg-slate-50 border border-slate-200">
              <MdStatusBadge status={viewingSample.mdApprovalStatus} />
              <StatusText status={viewingSample.approvalStatus} />
            </div>

            <DetailGrid
              items={[
                { label: 'Buyer', value: viewingSample.buyerName },
                { label: 'Linked Order / PO', value: [viewingSample.orderNo, viewingSample.buyerPoNumber ? `PO ${viewingSample.buyerPoNumber}` : ''].filter(Boolean).join(' · '), mono: true },
                { label: 'Style Number', value: viewingSample.styleNumber, mono: true },
                { label: 'Colour / Shade', value: viewingSample.colour },
                { label: 'Sample Type', value: viewingSample.sampleType },
                { label: 'Revision / Qty', value: `Rev ${viewingSample.revisionNo} · ${viewingSample.sampleQty} pcs`, mono: true },
                { label: 'Fabric Status', value: viewingSample.fabricStatus },
                { label: 'Trims / Print Status', value: `${viewingSample.trimsStatus} · Print: ${viewingSample.printingStatus}` },
                { label: 'Due Date', value: viewingSample.dueDate, mono: true },
                { label: 'Submission Date', value: viewingSample.submissionDate, mono: true },
                { label: 'Requested By', value: viewingSample.mdRequestedBy ? `${viewingSample.mdRequestedBy} (${viewingSample.mdRequestedAt})` : '' },
                { label: 'MD Decision By', value: viewingSample.mdApprovedBy ? `${viewingSample.mdApprovedBy} (${viewingSample.mdApprovedAt})` : '' },
                { label: 'Request Note for MD', value: viewingSample.requestNotes, span: true },
                { label: 'MD Remarks', value: viewingSample.mdRemarks, span: true },
                { label: 'Buyer Comments', value: viewingSample.buyerComments, span: true },
              ]}
            />

            {viewingSample.attachmentDataUrl && (
              <div className="p-3 rounded-md border border-slate-200 bg-slate-50 flex items-center justify-between gap-2 text-xs">
                <span className="font-medium text-[#0F223D] truncate">{viewingSample.attachmentName || 'Sample reference'}</span>
                <button
                  type="button"
                  onClick={() => downloadDataUrl(viewingSample.attachmentDataUrl, viewingSample.attachmentName)}
                  className={btnSecondary}
                >
                  <FileDown className="w-3.5 h-3.5" /> Download
                </button>
              </div>
            )}

            <div className="flex flex-wrap justify-end gap-2 pt-3 border-t border-slate-200">
              {canEdit && ['Draft', 'Revision Required', 'Rejected'].includes(viewingSample.mdApprovalStatus) && (
                <button
                  type="button"
                  disabled={submitBusyId === viewingSample.id}
                  onClick={() => void submitForMd(viewingSample)}
                  className={btnTeal}
                >
                  <Send className="w-3.5 h-3.5" /> Submit to MD
                </button>
              )}
              {(canActAsMd || canApprove) && viewingSample.mdApprovalStatus === 'Pending MD Approval' && (
                <button
                  type="button"
                  onClick={() => {
                    const s = viewingSample;
                    setViewingSample(null);
                    setReviewSample(s);
                    setReviewRemarks(s.mdRemarks || '');
                  }}
                  className={btnPrimary}
                >
                  <ShieldCheck className="w-3.5 h-3.5" /> MD Review
                </button>
              )}
              {canEdit && (
                <button
                  type="button"
                  onClick={() => {
                    const s = viewingSample;
                    setViewingSample(null);
                    openEdit(s);
                  }}
                  className={btnSecondary}
                >
                  Edit
                </button>
              )}
              <button type="button" onClick={() => setViewingSample(null)} className={btnSecondary}>Close</button>
            </div>
          </div>
        )}
      </Modal>

      {/* MD Approval Decision Modal */}
      <Modal
        open={Boolean(reviewSample)}
        title={reviewSample ? `MD Sample Approval — ${reviewSample.buyerName}` : 'MD Sample Approval'}
        onClose={() => setReviewSample(null)}
        maxWidth="max-w-xl"
      >
        {reviewSample && (
          <div className="space-y-4 text-xs">
            <div className="p-3 rounded-md bg-amber-50 border border-amber-200 text-amber-950 space-y-1">
              <div className="font-semibold text-sm text-[#0F223D]">
                {reviewSample.styleNumber} — {reviewSample.sampleType} (Rev {reviewSample.revisionNo}, {reviewSample.sampleQty} pcs)
              </div>
              <div>
                Buyer: <strong>{reviewSample.buyerName}</strong>
                {reviewSample.colour ? ` · Colour: ${reviewSample.colour}` : ''}
                {reviewSample.orderNo ? ` · Order: ${reviewSample.orderNo}` : ''}
                {reviewSample.buyerPoNumber ? ` · PO: ${reviewSample.buyerPoNumber}` : ''}
              </div>
              {reviewSample.mdRequestedBy && (
                <div className="text-[11px] text-amber-900">
                  Requested by {reviewSample.mdRequestedBy} on {reviewSample.mdRequestedAt}
                </div>
              )}
            </div>

            {reviewSample.requestNotes && (
              <div className="p-3 rounded-md bg-slate-50 border border-slate-200">
                <div className="font-semibold text-[#0F223D] mb-1">Merchandiser Request Note</div>
                <div className="text-slate-700 whitespace-pre-wrap">{reviewSample.requestNotes}</div>
              </div>
            )}

            {reviewSample.attachmentDataUrl && (
              <div className="p-3 rounded-md border border-slate-200 bg-white flex items-center justify-between gap-2">
                <span className="font-medium text-slate-700 truncate">{reviewSample.attachmentName || 'Reference file'}</span>
                <button
                  type="button"
                  onClick={() => downloadDataUrl(reviewSample.attachmentDataUrl, reviewSample.attachmentName)}
                  className={btnSecondary}
                >
                  <FileDown className="w-3.5 h-3.5" /> Download Attachment
                </button>
              </div>
            )}

            {!isAdmin && (
              <div className="p-3 rounded-md bg-rose-50 border border-rose-200 text-rose-800">
                Only the Managing Director (MD) login can record the final sample approval decision.
              </div>
            )}

            <FormField label="MD Remarks (required for Revision or Reject)">
              <textarea
                rows={3}
                className={textareaClass}
                value={reviewRemarks}
                onChange={(e) => setReviewRemarks(e.target.value)}
                placeholder="Instructions for sample room, fabric/fit notes, or reason for revision/rejection..."
              />
            </FormField>

            <div className="flex flex-wrap justify-end gap-2 pt-2 border-t border-slate-200">
              <button type="button" onClick={() => setReviewSample(null)} className={btnSecondary}>
                Cancel
              </button>
              <button
                type="button"
                disabled={reviewBusy || !isAdmin}
                onClick={() => void handleMdDecision('reject')}
                className={btnDanger}
              >
                <XCircle className="w-3.5 h-3.5" /> Reject
              </button>
              <button
                type="button"
                disabled={reviewBusy || !isAdmin}
                onClick={() => void handleMdDecision('revision')}
                className={btnPrimary}
              >
                <RotateCcw className="w-3.5 h-3.5" /> Request Revision
              </button>
              <button
                type="button"
                disabled={reviewBusy || !isAdmin}
                onClick={() => void handleMdDecision('approve')}
                className={btnTeal}
              >
                {reviewBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
                Approve for Sampling
              </button>
            </div>
          </div>
        )}
      </Modal>

      <ConfirmDeleteModal
        open={Boolean(deleteTarget)}
        title="Delete Sample Request"
        entityLabel={
          <>
            sample <span className="font-mono font-semibold text-[#0F223D]">{deleteTarget?.styleNumber}</span>{' '}
            ({deleteTarget?.buyerName} · {deleteTarget?.sampleType})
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

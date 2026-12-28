import { useEffect, useMemo, useState } from 'react';
import {
  ArrowRightCircle,
  CheckCircle2,
  Download,
  FileDown,
  GitBranch,
  Loader2,
  Plus,
  RefreshCw,
} from 'lucide-react';
import { authFetch } from '../../lib/firebase.ts';
import { CURRENCIES } from '../../lib/erp-constants.ts';
import { exportQuotationPdf, exportToCsv } from '../../lib/export-utils.ts';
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

interface BuyerOption {
  id: number;
  companyName: string;
  currency?: string;
}

interface Enquiry {
  id: number;
  enquiryNo: string;
  enquiryDate: string;
  buyerId: number;
  buyerName: string;
  styleRef: string;
  category: string;
  description: string;
  fabricSpec: string;
  gsm: number;
  colourSize: string;
  printEmbReq: string;
  sampleReq: string;
  qty: number;
  targetPrice: number;
  currency: string;
  targetDeliveryDate: string;
  followUpNotes: string;
  status: string;
  convertedOrderId: number | null;
  convertedOrderNo: string;
}

interface Quotation {
  id: number;
  quotationNo: string;
  enquiryId: number | null;
  enquiryNo: string;
  buyerId: number;
  buyerName: string;
  versionNo: number;
  styleNumber: string;
  description: string;
  qty: number;
  costPerPc: number;
  marginPct: number;
  unitPrice: number;
  currency: string;
  paymentTerms: string;
  deliveryTerms: string;
  validUntil: string;
  negotiationNotes: string;
  status: string;
  approvedBy: string;
  approvedAt: string;
  convertedOrderId: number | null;
  convertedOrderNo: string;
}

export function CommercialView({
  canCreate,
  canEdit,
  canApprove,
  canDelete,
  activeBuyerId,
}: {
  canCreate: boolean;
  canEdit: boolean;
  canApprove: boolean;
  canDelete: boolean;
  activeBuyerId?: number | null;
}) {
  const [tab, setTab] = useState<'enquiries' | 'quotations'>('enquiries');
  const [enquiries, setEnquiries] = useState<Enquiry[]>([]);
  const [quotations, setQuotations] = useState<Quotation[]>([]);
  const [buyers, setBuyers] = useState<BuyerOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // Enquiry modal
  const [enqModal, setEnqModal] = useState(false);
  const [editEnq, setEditEnq] = useState<Enquiry | null>(null);
  const [enqForm, setEnqForm] = useState({
    buyerId: '',
    enquiryDate: new Date().toISOString().slice(0, 10),
    styleRef: '',
    category: 'Knitwear',
    description: '',
    fabricSpec: '',
    gsm: '180',
    colourSize: '',
    printEmbReq: '',
    sampleReq: '',
    qty: '1000',
    targetPrice: '',
    currency: 'USD',
    targetDeliveryDate: '',
    followUpNotes: '',
    status: 'Open',
  });

  // Quotation modal
  const [qtnModal, setQtnModal] = useState(false);
  const [editQtn, setEditQtn] = useState<Quotation | null>(null);
  const [qtnForm, setQtnForm] = useState({
    buyerId: '',
    enquiryId: '',
    styleNumber: '',
    description: '',
    qty: '1000',
    costPerPc: '',
    marginPct: '15',
    unitPrice: '',
    currency: 'USD',
    paymentTerms: 'LC 60 Days',
    deliveryTerms: 'FOB Tiruppur / Tuticorin',
    validUntil: '',
    negotiationNotes: '',
    status: 'Draft',
  });

  // Convert to order modal
  const [convertTarget, setConvertTarget] = useState<Quotation | null>(null);
  const [buyerPoNumber, setBuyerPoNumber] = useState('');
  const [deliveryDate, setDeliveryDate] = useState('');

  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<{ kind: 'enq' | 'qtn'; id: number; label: string } | null>(null);
  const [deleting, setDeleting] = useState(false);

  async function loadAll() {
    setLoading(true);
    setError('');
    try {
      const [eRes, qRes, bRes] = await Promise.all([
        authFetch('/api/enquiries'),
        authFetch('/api/quotations'),
        authFetch('/api/buyers'),
      ]);
      if (eRes.ok) setEnquiries(await eRes.json());
      if (qRes.ok) setQuotations(await qRes.json());
      if (bRes.ok) setBuyers(await bRes.json());
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load commercial data.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadAll();
  }, []);

  const visibleBuyers = useMemo(
    () => (activeBuyerId ? buyers.filter((b) => b.id === activeBuyerId) : buyers),
    [buyers, activeBuyerId],
  );
  const visibleEnquiries = useMemo(
    () => (activeBuyerId ? enquiries.filter((e) => Number(e.buyerId) === activeBuyerId) : enquiries),
    [enquiries, activeBuyerId],
  );
  const visibleQuotations = useMemo(
    () => (activeBuyerId ? quotations.filter((q) => Number(q.buyerId) === activeBuyerId) : quotations),
    [quotations, activeBuyerId],
  );

  const kpis = useMemo(() => ({
    openEnq: visibleEnquiries.filter((e) => e.status === 'Open').length,
    totalEnq: visibleEnquiries.length,
    pendingQtn: visibleQuotations.filter((q) => ['Draft', 'Pending Approval', 'Negotiation'].includes(q.status)).length,
    wonOrders: visibleQuotations.filter((q) => Boolean(q.convertedOrderId)).length,
  }), [visibleEnquiries, visibleQuotations]);

  function openNewEnq() {
    const defaultBuyer = activeBuyerId ? visibleBuyers[0] : buyers[0];
    setEditEnq(null);
    setEnqForm({
      buyerId: defaultBuyer ? String(defaultBuyer.id) : activeBuyerId ? String(activeBuyerId) : '',
      enquiryDate: new Date().toISOString().slice(0, 10),
      styleRef: '',
      category: 'Knitwear',
      description: '',
      fabricSpec: '',
      gsm: '180',
      colourSize: '',
      printEmbReq: '',
      sampleReq: '',
      qty: '1000',
      targetPrice: '',
      currency: defaultBuyer?.currency || 'USD',
      targetDeliveryDate: '',
      followUpNotes: '',
      status: 'Open',
    });
    setEnqModal(true);
  }

  function openEditEnq(enq: Enquiry) {
    setEditEnq(enq);
    setEnqForm({
      buyerId: String(enq.buyerId),
      enquiryDate: enq.enquiryDate,
      styleRef: enq.styleRef,
      category: enq.category,
      description: enq.description,
      fabricSpec: enq.fabricSpec,
      gsm: String(enq.gsm || 0),
      colourSize: enq.colourSize,
      printEmbReq: enq.printEmbReq,
      sampleReq: enq.sampleReq,
      qty: String(enq.qty || 0),
      targetPrice: String(enq.targetPrice || ''),
      currency: enq.currency,
      targetDeliveryDate: enq.targetDeliveryDate,
      followUpNotes: enq.followUpNotes,
      status: enq.status,
    });
    setEnqModal(true);
  }

  function openNewQtnFromEnq(enq?: Enquiry) {
    const defaultBuyer = activeBuyerId ? visibleBuyers[0] : buyers[0];
    setEditQtn(null);
    setQtnForm({
      buyerId: enq ? String(enq.buyerId) : defaultBuyer ? String(defaultBuyer.id) : activeBuyerId ? String(activeBuyerId) : '',
      enquiryId: enq ? String(enq.id) : '',
      styleNumber: enq?.styleRef || '',
      description: enq?.description || '',
      qty: enq ? String(enq.qty) : '1000',
      costPerPc: '',
      marginPct: '15',
      unitPrice: enq?.targetPrice ? String(enq.targetPrice) : '',
      currency: enq?.currency || 'USD',
      paymentTerms: 'LC 60 Days',
      deliveryTerms: 'FOB Tiruppur / Tuticorin',
      validUntil: enq?.targetDeliveryDate || '',
      negotiationNotes: '',
      status: 'Draft',
    });
    setQtnModal(true);
  }

  async function saveEnquiry(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      const res = await authFetch(editEnq ? `/api/enquiries/${editEnq.id}` : '/api/enquiries', {
        method: editEnq ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...enqForm,
          buyerId: Number(enqForm.buyerId),
          gsm: Number(enqForm.gsm || 0),
          qty: Number(enqForm.qty || 0),
          targetPrice: Number(enqForm.targetPrice || 0),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Failed to save enquiry.');
      setEnqModal(false);
      setNotice(editEnq ? 'Enquiry updated.' : `Created enquiry ${data.enquiryNo}.`);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Save failed.');
    } finally {
      setSaving(false);
    }
  }

  async function saveQuotation(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      const res = await authFetch(editQtn ? `/api/quotations/${editQtn.id}` : '/api/quotations', {
        method: editQtn ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...qtnForm,
          buyerId: Number(qtnForm.buyerId),
          enquiryId: qtnForm.enquiryId ? Number(qtnForm.enquiryId) : null,
          qty: Number(qtnForm.qty || 0),
          costPerPc: Number(qtnForm.costPerPc || 0),
          marginPct: Number(qtnForm.marginPct || 0),
          unitPrice: Number(qtnForm.unitPrice || 0),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Failed to save quotation.');
      setQtnModal(false);
      setTab('quotations');
      setNotice(editQtn ? 'Quotation updated.' : `Created quotation ${data.quotationNo}.`);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Save failed.');
    } finally {
      setSaving(false);
    }
  }

  async function reviseQuotation(q: Quotation) {
    setError('');
    const res = await authFetch(`/api/quotations/${q.id}/revise`, { method: 'POST' });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) { setError(data.error || 'Revision failed.'); return; }
    setNotice(`Created revision ${data.quotationNo} keeping ${q.quotationNo} intact.`);
    await loadAll();
  }

  async function approveQuotation(q: Quotation) {
    setError('');
    const res = await authFetch(`/api/quotations/${q.id}/approve`, { method: 'POST' });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) { setError(data.error || 'Approval failed.'); return; }
    setNotice(`Approved quotation ${q.quotationNo}.`);
    await loadAll();
  }

  async function handleConvertToOrder() {
    if (!convertTarget) return;
    setSaving(true);
    setError('');
    try {
      const res = await authFetch(`/api/quotations/${convertTarget.id}/convert-order`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ buyerPoNumber, deliveryDate }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Conversion failed.');
      setConvertTarget(null);
      setNotice(`Confirmed Order ${data.orderNo} created from quotation ${convertTarget.quotationNo}.`);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to convert to order.');
    } finally {
      setSaving(false);
    }
  }

  async function confirmDelete() {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const url = deleteTarget.kind === 'enq' ? `/api/enquiries/${deleteTarget.id}` : `/api/quotations/${deleteTarget.id}`;
      const res = await authFetch(url, { method: 'DELETE' });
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
        title="Commercial — Enquiries & Quotations"
        subtitle="Manage buyer enquiries, multi-revision quotations, price approvals, quotation PDFs, and one-click conversion to confirmed orders."
        actions={
          <>
            <button
              type="button"
              onClick={() =>
                tab === 'enquiries'
                  ? exportToCsv('ayngaran-enquiries.csv', visibleEnquiries as unknown as Array<Record<string, unknown>>)
                  : exportToCsv('ayngaran-quotations.csv', visibleQuotations as unknown as Array<Record<string, unknown>>)
              }
              className={btnSecondary}
            >
              <Download className="w-3.5 h-3.5" /> CSV
            </button>
            {canCreate && (
              <>
                <button type="button" onClick={() => openNewQtnFromEnq()} className={btnTeal}>
                  <Plus className="w-3.5 h-3.5" /> New Quotation
                </button>
                <button type="button" onClick={openNewEnq} className={btnPrimary}>
                  <Plus className="w-3.5 h-3.5" /> New Enquiry
                </button>
              </>
            )}
          </>
        }
      />

      {error && <div className="p-3 rounded-md bg-rose-50 border border-rose-200 text-xs text-rose-800">{error}</div>}
      {notice && <div className="p-3 rounded-md bg-emerald-50 border border-emerald-200 text-xs text-emerald-800">{notice}</div>}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <KpiCard label="Total Enquiries" value={kpis.totalEnq} tone="navy" />
        <KpiCard label="Open Enquiries" value={kpis.openEnq} tone="amber" />
        <KpiCard label="Pending Quotations" value={kpis.pendingQtn} tone="default" />
        <KpiCard label="Converted Orders" value={kpis.wonOrders} tone="teal" />
      </div>

      <div className="flex items-center justify-between gap-3 border-b border-slate-200 pb-0.5">
        <div className="flex gap-1">
          <button
            type="button"
            onClick={() => setTab('enquiries')}
            className={`px-4 py-2 text-xs font-semibold border-b-2 cursor-pointer ${tab === 'enquiries' ? 'border-[#0F766E] text-[#0F223D]' : 'border-transparent text-slate-500'}`}
          >
            Buyer Enquiries ({visibleEnquiries.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('quotations')}
            className={`px-4 py-2 text-xs font-semibold border-b-2 cursor-pointer ${tab === 'quotations' ? 'border-[#0F766E] text-[#0F223D]' : 'border-transparent text-slate-500'}`}
          >
            Quotations ({visibleQuotations.length})
          </button>
        </div>
        <button type="button" onClick={() => void loadAll()} className="text-xs text-slate-500 hover:text-[#0F223D] inline-flex items-center gap-1 cursor-pointer pb-1.5">
          <RefreshCw className="w-3 h-3" /> Refresh
        </button>
      </div>

      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        {loading ? (
          <div className="p-10 text-center text-sm text-slate-500">Loading commercial pipeline...</div>
        ) : tab === 'enquiries' ? (
          visibleEnquiries.length === 0 ? (
            <div className="p-6"><EmptyState title="No buyer enquiries yet" description="Register a new buyer enquiry to begin quoting and order conversion." /></div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left border-collapse">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="px-3 py-2.5 font-semibold">Enquiry / Date</th>
                    <th className="px-3 py-2.5 font-semibold">Buyer / Style</th>
                    <th className="px-3 py-2.5 font-semibold">Fabric / GSM</th>
                    <th className="px-3 py-2.5 font-semibold text-right">Qty / Target</th>
                    <th className="px-3 py-2.5 font-semibold">Target Delivery</th>
                    <th className="px-3 py-2.5 font-semibold">Status</th>
                    <th className="px-3 py-2.5 font-semibold text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {visibleEnquiries.map((e) => (
                    <tr key={e.id} className="hover:bg-slate-50/70">
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        <div className="font-semibold text-[#0F223D]">{e.enquiryNo}</div>
                        <div className="text-[11px] font-mono text-slate-500">{e.enquiryDate}</div>
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="font-medium text-slate-900">{e.buyerName}</div>
                        <div className="text-[11px] text-slate-500">{e.styleRef} · {e.category}</div>
                      </td>
                      <td className="px-3 py-2.5 text-slate-700">{e.fabricSpec || '—'}{e.gsm ? ` (${e.gsm} GSM)` : ''}</td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums whitespace-nowrap">
                        <div>{e.qty.toLocaleString('en-IN')} pcs</div>
                        <div className="text-[11px] text-slate-500">{e.currency} {Number(e.targetPrice).toFixed(2)}</div>
                      </td>
                      <td className="px-3 py-2.5 font-mono text-slate-600">{e.targetDeliveryDate || '—'}</td>
                      <td className="px-3 py-2.5">
                        <StatusText status={e.status} />
                        {e.convertedOrderNo && <div className="text-[10px] font-mono text-[#0F766E]">{e.convertedOrderNo}</div>}
                      </td>
                      <td className="px-3 py-2.5 text-right">
                        <RowActionButtons
                          label={e.enquiryNo}
                          extra={
                            canCreate && !e.convertedOrderId ? (
                              <button
                                type="button"
                                onClick={() => openNewQtnFromEnq(e)}
                                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold rounded-md bg-teal-50 border border-teal-200 text-[#0F766E] hover:bg-teal-100 cursor-pointer"
                              >
                                Quote
                              </button>
                            ) : undefined
                          }
                          onEdit={canEdit ? () => openEditEnq(e) : undefined}
                          onDelete={canDelete ? () => setDeleteTarget({ kind: 'enq', id: e.id, label: e.enquiryNo }) : undefined}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        ) : visibleQuotations.length === 0 ? (
          <div className="p-6"><EmptyState title="No quotations yet" description="Create a quotation from an enquiry or directly for a buyer." /></div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left border-collapse">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="px-3 py-2.5 font-semibold">Quotation / Rev</th>
                  <th className="px-3 py-2.5 font-semibold">Buyer / Style</th>
                  <th className="px-3 py-2.5 font-semibold text-right">Qty</th>
                  <th className="px-3 py-2.5 font-semibold text-right">Cost / Margin</th>
                  <th className="px-3 py-2.5 font-semibold text-right">Quoted Price</th>
                  <th className="px-3 py-2.5 font-semibold">Terms / Valid</th>
                  <th className="px-3 py-2.5 font-semibold">Status</th>
                  <th className="px-3 py-2.5 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {visibleQuotations.map((q) => (
                  <tr key={q.id} className="hover:bg-slate-50/70">
                    <td className="px-3 py-2.5 whitespace-nowrap">
                      <div className="font-semibold text-[#0F223D]">{q.quotationNo}</div>
                      <div className="text-[11px] text-slate-500">Rev {q.versionNo}{q.enquiryNo ? ` · ${q.enquiryNo}` : ''}</div>
                    </td>
                    <td className="px-3 py-2.5">
                      <div className="font-medium text-slate-900">{q.buyerName}</div>
                      <div className="text-[11px] text-slate-500">{q.styleNumber}</div>
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums">{q.qty.toLocaleString('en-IN')}</td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                      <div>{q.currency} {Number(q.costPerPc).toFixed(2)}</div>
                      <div className="text-[11px] text-slate-500">+{Number(q.marginPct).toFixed(1)}%</div>
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono font-semibold text-[#0F223D]">
                      {q.currency} {Number(q.unitPrice).toFixed(2)}
                    </td>
                    <td className="px-3 py-2.5 text-[11px] text-slate-600">
                      <div>{q.deliveryTerms}</div>
                      <div className="font-mono text-slate-500">{q.validUntil || '—'}</div>
                    </td>
                    <td className="px-3 py-2.5">
                      <StatusText status={q.status} />
                      {q.convertedOrderNo && <div className="text-[10px] font-mono text-[#0F766E]">{q.convertedOrderNo}</div>}
                    </td>
                    <td className="px-3 py-2.5 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => void exportQuotationPdf(q)}
                          title="Download Quotation PDF"
                          className="p-1.5 rounded-md border border-slate-200 text-slate-700 hover:bg-slate-100 cursor-pointer"
                        >
                          <FileDown className="w-3.5 h-3.5" />
                        </button>
                        {canCreate && (
                          <button
                            type="button"
                            onClick={() => void reviseQuotation(q)}
                            title="Create Revision"
                            className="p-1.5 rounded-md border border-slate-200 text-[#0F766E] hover:bg-teal-50 cursor-pointer"
                          >
                            <GitBranch className="w-3.5 h-3.5" />
                          </button>
                        )}
                        {canApprove && q.status !== 'Approved' && q.status !== 'Accepted' && (
                          <button
                            type="button"
                            onClick={() => void approveQuotation(q)}
                            title="Approve Quotation"
                            className="p-1.5 rounded-md border border-emerald-200 text-emerald-700 hover:bg-emerald-50 cursor-pointer"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                        {canCreate && !q.convertedOrderId && (
                          <button
                            type="button"
                            onClick={() => { setConvertTarget(q); setBuyerPoNumber(''); setDeliveryDate(q.validUntil || ''); }}
                            title="Convert to Confirmed Order"
                            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold rounded-md bg-[#0F223D] text-white hover:bg-[#173054] cursor-pointer"
                          >
                            <ArrowRightCircle className="w-3 h-3" /> Order
                          </button>
                        )}
                        {canDelete && !q.convertedOrderId && (
                          <RowActionButtons label={q.quotationNo} onDelete={() => setDeleteTarget({ kind: 'qtn', id: q.id, label: q.quotationNo })} />
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Enquiry Modal */}
      <Modal open={enqModal} title={editEnq ? `Edit Enquiry ${editEnq.enquiryNo}` : 'New Buyer Enquiry'} onClose={() => setEnqModal(false)} maxWidth="max-w-2xl">
        <form onSubmit={saveEnquiry} className="space-y-4">
          <div className="grid sm:grid-cols-2 gap-3.5">
            <FormField label="Buyer" required>
              <select required value={enqForm.buyerId} onChange={(e) => setEnqForm((f) => ({ ...f, buyerId: e.target.value }))} className={selectClass}>
                <option value="">Select buyer...</option>
                {visibleBuyers.map((b) => <option key={b.id} value={b.id}>{b.companyName}</option>)}
              </select>
            </FormField>
            <FormField label="Enquiry Date" required>
              <input type="date" required value={enqForm.enquiryDate} onChange={(e) => setEnqForm((f) => ({ ...f, enquiryDate: e.target.value }))} className={inputClass} />
            </FormField>
            <FormField label="Style Reference" required>
              <input required value={enqForm.styleRef} onChange={(e) => setEnqForm((f) => ({ ...f, styleRef: e.target.value }))} className={inputClass} />
            </FormField>
            <FormField label="Category">
              <input value={enqForm.category} onChange={(e) => setEnqForm((f) => ({ ...f, category: e.target.value }))} className={inputClass} />
            </FormField>
            <FormField label="Fabric Spec">
              <input value={enqForm.fabricSpec} onChange={(e) => setEnqForm((f) => ({ ...f, fabricSpec: e.target.value }))} placeholder="100% Cotton Single Jersey" className={inputClass} />
            </FormField>
            <FormField label="GSM">
              <input type="number" value={enqForm.gsm} onChange={(e) => setEnqForm((f) => ({ ...f, gsm: e.target.value }))} className={inputClass} />
            </FormField>
            <FormField label="Quantity (pcs)" required>
              <input type="number" required min="1" value={enqForm.qty} onChange={(e) => setEnqForm((f) => ({ ...f, qty: e.target.value }))} className={inputClass} />
            </FormField>
            <FormField label="Target Price & Currency">
              <div className="flex gap-2">
                <input type="number" step="0.01" value={enqForm.targetPrice} onChange={(e) => setEnqForm((f) => ({ ...f, targetPrice: e.target.value }))} className={inputClass} />
                <select value={enqForm.currency} onChange={(e) => setEnqForm((f) => ({ ...f, currency: e.target.value }))} className={`${selectClass} w-24`}>
                  {CURRENCIES.map((c) => <option key={c}>{c}</option>)}
                </select>
              </div>
            </FormField>
            <FormField label="Colour / Size Details">
              <input value={enqForm.colourSize} onChange={(e) => setEnqForm((f) => ({ ...f, colourSize: e.target.value }))} className={inputClass} />
            </FormField>
            <FormField label="Target Delivery Date">
              <input type="date" value={enqForm.targetDeliveryDate} onChange={(e) => setEnqForm((f) => ({ ...f, targetDeliveryDate: e.target.value }))} className={inputClass} />
            </FormField>
            <FormField label="Print / Embroidery Requirements">
              <input value={enqForm.printEmbReq} onChange={(e) => setEnqForm((f) => ({ ...f, printEmbReq: e.target.value }))} className={inputClass} />
            </FormField>
            <FormField label="Sample Requirements">
              <input value={enqForm.sampleReq} onChange={(e) => setEnqForm((f) => ({ ...f, sampleReq: e.target.value }))} className={inputClass} />
            </FormField>
            <FormField label="Follow-up Notes" className="sm:col-span-2">
              <textarea rows={2} value={enqForm.followUpNotes} onChange={(e) => setEnqForm((f) => ({ ...f, followUpNotes: e.target.value }))} className={textareaClass} />
            </FormField>
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setEnqModal(false)} className={btnSecondary}>Cancel</button>
            <button type="submit" disabled={saving} className={btnPrimary}>
              {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />} Save Enquiry
            </button>
          </div>
        </form>
      </Modal>

      {/* Quotation Modal */}
      <Modal open={qtnModal} title={editQtn ? `Edit Quotation ${editQtn.quotationNo}` : 'New Buyer Quotation'} onClose={() => setQtnModal(false)} maxWidth="max-w-2xl">
        <form onSubmit={saveQuotation} className="space-y-4">
          <div className="grid sm:grid-cols-2 gap-3.5">
            <FormField label="Buyer" required>
              <select required value={qtnForm.buyerId} onChange={(e) => setQtnForm((f) => ({ ...f, buyerId: e.target.value }))} className={selectClass}>
                <option value="">Select buyer...</option>
                {visibleBuyers.map((b) => <option key={b.id} value={b.id}>{b.companyName}</option>)}
              </select>
            </FormField>
            <FormField label="Style Number" required>
              <input required value={qtnForm.styleNumber} onChange={(e) => setQtnForm((f) => ({ ...f, styleNumber: e.target.value }))} className={inputClass} />
            </FormField>
            <FormField label="Quantity (pcs)" required>
              <input type="number" required value={qtnForm.qty} onChange={(e) => setQtnForm((f) => ({ ...f, qty: e.target.value }))} className={inputClass} />
            </FormField>
            <FormField label="Currency">
              <select value={qtnForm.currency} onChange={(e) => setQtnForm((f) => ({ ...f, currency: e.target.value }))} className={selectClass}>
                {CURRENCIES.map((c) => <option key={c}>{c}</option>)}
              </select>
            </FormField>
            <FormField label="Cost / pc">
              <input type="number" step="0.01" value={qtnForm.costPerPc} onChange={(e) => setQtnForm((f) => ({ ...f, costPerPc: e.target.value }))} className={inputClass} />
            </FormField>
            <FormField label="Margin (%)">
              <input type="number" step="0.1" value={qtnForm.marginPct} onChange={(e) => setQtnForm((f) => ({ ...f, marginPct: e.target.value }))} className={inputClass} />
            </FormField>
            <FormField label="Final Quoted Unit Price (auto if blank)">
              <input type="number" step="0.01" value={qtnForm.unitPrice} onChange={(e) => setQtnForm((f) => ({ ...f, unitPrice: e.target.value }))} className={inputClass} />
            </FormField>
            <FormField label="Valid Until">
              <input type="date" value={qtnForm.validUntil} onChange={(e) => setQtnForm((f) => ({ ...f, validUntil: e.target.value }))} className={inputClass} />
            </FormField>
            <FormField label="Payment Terms">
              <input value={qtnForm.paymentTerms} onChange={(e) => setQtnForm((f) => ({ ...f, paymentTerms: e.target.value }))} className={inputClass} />
            </FormField>
            <FormField label="Delivery / Incoterms">
              <input value={qtnForm.deliveryTerms} onChange={(e) => setQtnForm((f) => ({ ...f, deliveryTerms: e.target.value }))} className={inputClass} />
            </FormField>
            <FormField label="Negotiation Notes" className="sm:col-span-2">
              <textarea rows={2} value={qtnForm.negotiationNotes} onChange={(e) => setQtnForm((f) => ({ ...f, negotiationNotes: e.target.value }))} className={textareaClass} />
            </FormField>
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setQtnModal(false)} className={btnSecondary}>Cancel</button>
            <button type="submit" disabled={saving} className={btnTeal}>
              {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />} Save Quotation
            </button>
          </div>
        </form>
      </Modal>

      {/* Convert to Order Modal */}
      <Modal open={Boolean(convertTarget)} title="Convert Quotation to Confirmed Order" onClose={() => setConvertTarget(null)} maxWidth="max-w-md">
        {convertTarget && (
          <div className="space-y-4">
            <p className="text-xs text-slate-600">
              Creates a confirmed internal order from <strong>{convertTarget.quotationNo}</strong> for <strong>{convertTarget.buyerName}</strong> ({convertTarget.qty.toLocaleString('en-IN')} pcs @ {convertTarget.currency} {convertTarget.unitPrice}).
            </p>
            <FormField label="Buyer PO Number">
              <input value={buyerPoNumber} onChange={(e) => setBuyerPoNumber(e.target.value)} placeholder={convertTarget.quotationNo} className={inputClass} />
            </FormField>
            <FormField label="Confirmed Delivery Date">
              <input type="date" value={deliveryDate} onChange={(e) => setDeliveryDate(e.target.value)} className={inputClass} />
            </FormField>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setConvertTarget(null)} className={btnSecondary}>Cancel</button>
              <button type="button" disabled={saving} onClick={() => void handleConvertToOrder()} className={btnPrimary}>
                {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />} Confirm Order
              </button>
            </div>
          </div>
        )}
      </Modal>

      <ConfirmDeleteModal
        open={Boolean(deleteTarget)}
        title="Delete Record"
        entityLabel={deleteTarget ? <strong>{deleteTarget.label}</strong> : 'this record'}
        busy={deleting}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => void confirmDelete()}
      />
    </div>
  );
}

import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileText,
  Loader2,
  Pencil,
  Plus,
  Search,
  Trash2,
  UploadCloud,
  X,
} from 'lucide-react';
import { authFetch } from '../../lib/firebase.ts';
import {
  CURRENCIES,
  FABRIC_PROCESSES,
  JOB_WORK_PROCESSES,
  SUPPLIER_DEPARTMENTS,
  TRIM_TYPES,
} from '../../lib/erp-constants.ts';
import { exportTableToPdf, exportToCsv } from '../../lib/export-utils.ts';
import {
  btnPrimary,
  btnSecondary,
  ConfirmDeleteModal,
  DetailGrid,
  EmptyState,
  FormField,
  inputClass,
  Modal,
  PageHeader,
  RowActionButtons,
  selectClass,
  StatusText,
  textareaClass,
} from '../ui/Primitives.tsx';

interface Buyer {
  id: number;
  buyerCode: string;
  companyName: string;
  contactPerson: string;
  email: string;
  phone: string;
  billingAddress: string;
  shippingAddress: string;
  country: string;
  paymentTerms: string;
  currency: string;
  requirements: string;
  merchandiserName?: string;
  isActive: boolean;
}

interface SupplierLatestDoc {
  id: number;
  fileName: string;
  mimeType: string;
  status: string;
  createdAt: string;
}

interface Supplier {
  id: number;
  supplierCode: string;
  companyName: string;
  category: string;
  subCategories?: string[];
  contactPerson: string;
  email: string;
  phone: string;
  address: string;
  city: string;
  gstNumber: string;
  panNumber?: string;
  bankName?: string;
  bankAccountNo?: string;
  bankIfsc?: string;
  bankRestricted?: boolean;
  paymentTerms: string;
  currency: string;
  rating: number;
  isActive: boolean;
  latestDoc?: SupplierLatestDoc | null;
  linkedBuyers?: Array<{ id: number; buyerCode: string; companyName: string }>;
  linkedOrdersCount?: number;
  totalPosCount?: number;
  openPosCount?: number;
  totalPoValueInr?: number;
  jobWorkCount?: number;
  jobWorkValueInr?: number;
}

interface SupplierDetailsPayload {
  supplierId: number;
  linkedBuyers: Array<{
    id: number;
    buyerCode: string;
    companyName: string;
    merchandiserName: string;
    poCount: number;
    jobWorkCount: number;
    totalInr: number;
  }>;
  linkedOrders: Array<{
    id: number;
    orderNo: string;
    buyerPoNumber: string;
    styleNumber: string;
    buyerId: number;
    buyerCode: string;
    buyerName: string;
    orderQty: number;
    deliveryDate: string;
    status: string;
  }>;
  purchaseOrders: Array<{
    id: number;
    poNumber: string;
    orderId: number | null;
    orderNo: string;
    buyerPoNumber: string;
    buyerId: number | null;
    buyerCode: string;
    buyerName: string;
    styleNumber: string;
    category: string;
    expectedDelivery: string;
    currency: string;
    totalAmount: number;
    totalInr: number;
    status: string;
  }>;
  jobWorkChallans: Array<{
    id: number;
    challanNo: string;
    challanDate: string;
    orderId: number | null;
    orderNo: string;
    buyerId: number | null;
    buyerCode: string;
    buyerName: string;
    styleNumber: string;
    processName: string;
    outwardWeightKg: number;
    returnWeightKg: number;
    ratePerKg: number;
    amount: number;
    status: string;
  }>;
  summary: {
    buyersCount: number;
    ordersCount: number;
    poCount: number;
    openPoCount: number;
    jobWorkCount: number;
    totalPoValueInr: number;
    totalJobWorkInr: number;
    grandTotalInr: number;
  };
}

interface ExtractedSupplierRow {
  companyName: string;
  category: string;
  subCategories: string[];
  contactPerson: string;
  email: string;
  phone: string;
  gstNumber: string;
  panNumber: string;
  bankName: string;
  bankAccountNo: string;
  bankIfsc: string;
  city: string;
  address: string;
  paymentTerms: string;
  currency: string;
  rating: number;
  isActive: boolean;
  detectedStatus: string;
  notes: string;
  matchedSupplier: { id: number; supplierCode: string; companyName: string; isActive: boolean } | null;
  selected: boolean;
  mode: 'create' | 'update';
}

interface SupplierExtractMeta {
  fileName: string;
  ocrDocId: number | null;
  confidenceScore: number;
  warnings: string[];
  matchedSupplier: { id: number; supplierCode: string; companyName: string; isActive: boolean } | null;
  detectedStatus: string;
}

interface BuyerExtractMeta {
  fileName: string;
  ocrDocId: number | null;
  confidenceScore: number;
  warnings: string[];
  duplicateBuyer: { id: number; buyerCode: string; companyName: string } | null;
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Could not read the selected file.'));
    reader.readAsDataURL(file);
  });
}

export function BuyersView({
  canCreate,
  canEdit,
  canDelete,
  activeBuyerId = null,
  onSelectBuyerWorkspace,
  onBuyersChanged,
}: {
  canCreate: boolean;
  canEdit: boolean;
  canDelete: boolean;
  activeBuyerId?: number | null;
  onSelectBuyerWorkspace?: (buyerId: number | null) => void;
  onBuyersChanged?: () => void;
}) {
  const [rows, setRows] = useState<Buyer[]>([]);
  const [search, setSearch] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Buyer | null>(null);
  const [form, setForm] = useState<Partial<Buyer>>({});
  const [extractMeta, setExtractMeta] = useState<BuyerExtractMeta | null>(null);
  const [extracting, setExtracting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [modalError, setModalError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [viewingBuyer, setViewingBuyer] = useState<Buyer | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Buyer | null>(null);
  const [deleteLinkedWarning, setDeleteLinkedWarning] = useState('');
  const [deleting, setDeleting] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  async function load() {
    const res = await authFetch('/api/buyers');
    if (res.ok) setRows(await res.json());
  }

  useEffect(() => {
    void load();
  }, []);

  function openNew() {
    setEditing(null);
    setExtractMeta(null);
    setModalError('');
    setForm({ country: 'United Kingdom', currency: 'USD', paymentTerms: 'LC 60 Days', isActive: true });
    setModalOpen(true);
  }

  function openEdit(b: Buyer) {
    setEditing(b);
    setExtractMeta(null);
    setModalError('');
    setForm(b);
    setModalOpen(true);
  }

  async function handleDocumentUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    const allowed = ['application/pdf', 'image/png', 'image/jpeg', 'image/webp'];
    const mimeType = file.type || (file.name.toLowerCase().endsWith('.pdf') ? 'application/pdf' : '');
    if (!allowed.includes(mimeType)) {
      const msg = 'Please upload a PDF, PNG, JPG, or WEBP file containing buyer details.';
      if (modalOpen) setModalError(msg);
      else setError(msg);
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      const msg = 'File is too large. Please upload a PDF or image under 10 MB.';
      if (modalOpen) setModalError(msg);
      else setError(msg);
      return;
    }

    setError('');
    setModalError('');
    setSuccessMsg('');
    setExtracting(true);
    try {
      const dataUrl = await readFileAsDataUrl(file);
      const res = await authFetch('/api/buyers/extract-document', {
        method: 'POST',
        body: JSON.stringify({
          fileName: file.name,
          mimeType,
          fileDataBase64: dataUrl,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        const msg = json.error || `Could not extract buyer details from this file (HTTP ${res.status}).`;
        if (modalOpen) setModalError(msg);
        else setError(msg);
        return;
      }

      const ext = json.extracted ?? {};
      const detectedCurrency =
        ext.currency && (CURRENCIES as readonly string[]).includes(String(ext.currency).toUpperCase())
          ? String(ext.currency).toUpperCase()
          : form.currency || 'USD';

      setEditing(null);
      setExtractMeta({
        fileName: file.name,
        ocrDocId: json.ocrDocId ?? null,
        confidenceScore: Number(ext.confidenceScore || 0),
        warnings: Array.isArray(ext.warnings) ? ext.warnings : [],
        duplicateBuyer: json.duplicateBuyer ?? null,
      });
      setForm({
        buyerCode: '',
        companyName: ext.companyName || '',
        contactPerson: ext.contactPerson || '',
        email: ext.email || '',
        phone: ext.phone || '',
        country: ext.country || 'India',
        billingAddress: ext.billingAddress || '',
        shippingAddress: ext.shippingAddress || ext.billingAddress || '',
        paymentTerms: ext.paymentTerms || 'Net 30 Days',
        currency: detectedCurrency,
        requirements: ext.requirements || '',
        isActive: true,
      });
      setModalOpen(true);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to upload buyer document.';
      if (modalOpen) setModalError(msg);
      else setError(msg);
    } finally {
      setExtracting(false);
    }
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setModalError('');
    setError('');
    setSuccessMsg('');
    setSaving(true);
    try {
      const url = editing ? `/api/buyers/${editing.id}` : '/api/buyers';
      const payload = editing
        ? form
        : { ...form, ocrDocId: extractMeta?.ocrDocId ?? undefined };
      const res = await authFetch(url, {
        method: editing ? 'PUT' : 'POST',
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok) {
        setModalError(json.error || 'Failed to save buyer.');
        return;
      }
      setModalOpen(false);
      setExtractMeta(null);
      setSuccessMsg(
        editing
          ? `Buyer ${json.companyName || ''} updated.`
          : `Buyer ${json.companyName || ''} added${extractMeta ? ' from uploaded document' : ''}.`,
      );
      await load();
      onBuyersChanged?.();
    } finally {
      setSaving(false);
    }
  }

  async function confirmDelete(force = false) {
    if (!deleteTarget) return;
    setDeleting(true);
    setError('');
    setSuccessMsg('');
    try {
      const url = force
        ? `/api/buyers/${deleteTarget.id}?force=true`
        : `/api/buyers/${deleteTarget.id}`;
      const res = await authFetch(url, { method: 'DELETE' });
      const json = await res.json().catch(() => ({}));
      if (res.status === 409 && json.requiresForce && !force) {
        setDeleteLinkedWarning(
          json.error || 'This buyer has linked orders, samples, or shipments. Confirm below to remove them together.',
        );
        return;
      }
      if (!res.ok) {
        setError(json.error || 'Unable to delete buyer.');
        setDeleteTarget(null);
        setDeleteLinkedWarning('');
        return;
      }
      const deletedName = deleteTarget.companyName;
      setDeleteTarget(null);
      setDeleteLinkedWarning('');
      setSuccessMsg(
        force
          ? `Buyer ${deletedName} and its linked records were deleted.`
          : `Buyer ${deletedName} deleted.`,
      );
      await load();
      onBuyersChanged?.();
    } finally {
      setDeleting(false);
    }
  }

  const scopedRows = activeBuyerId ? rows.filter((b) => b.id === activeBuyerId) : rows;
  const filtered = scopedRows.filter(
    (b) =>
      b.companyName.toLowerCase().includes(search.toLowerCase()) ||
      b.contactPerson.toLowerCase().includes(search.toLowerCase()) ||
      b.country.toLowerCase().includes(search.toLowerCase()) ||
      b.buyerCode.toLowerCase().includes(search.toLowerCase()) ||
      (b.merchandiserName || '').toLowerCase().includes(search.toLowerCase()),
  );

  return (
    <div className="space-y-5">
      <input
        ref={fileInputRef}
        type="file"
        accept=".pdf,application/pdf,image/png,image/jpeg,image/webp"
        className="hidden"
        onChange={handleDocumentUpload}
      />

      <PageHeader
        title="Buyer Directory"
        subtitle="Manage export and domestic buyers, or upload a buyer PDF, visiting card, or profile to fetch details automatically."
        actions={
          <>
            {canCreate && (
              <button
                type="button"
                disabled={extracting}
                onClick={() => fileInputRef.current?.click()}
                className={`${btnSecondary} border-[#0F766E]/40 text-[#0F766E] hover:bg-teal-50 whitespace-nowrap shrink-0`}
              >
                {extracting ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" /> Reading file...
                  </>
                ) : (
                  <>
                    <UploadCloud className="w-3.5 h-3.5" /> Upload Buyer Details
                  </>
                )}
              </button>
            )}
            <button
              type="button"
              onClick={() => exportToCsv('ayngaran-buyers', filtered as unknown as Array<Record<string, unknown>>)}
              className={btnSecondary}
            >
              <Download className="w-3.5 h-3.5" /> CSV
            </button>
            <button
              type="button"
              onClick={() =>
                exportTableToPdf(
                  'Buyer Master Directory',
                  `${filtered.length} registered buyers`,
                  ['Code', 'Company', 'Merchandiser', 'Contact', 'Country', 'Currency', 'Terms'],
                  filtered.map((b) => [b.buyerCode, b.companyName, b.merchandiserName || '—', b.contactPerson, b.country, b.currency, b.paymentTerms]),
                  'ayngaran-buyers.pdf',
                )
              }
              className={btnSecondary}
            >
              <Download className="w-3.5 h-3.5" /> PDF
            </button>
            {canCreate && (
              <button type="button" onClick={openNew} className={btnPrimary}>
                <Plus className="w-3.5 h-3.5" /> Add buyer
              </button>
            )}
          </>
        }
      />

      {error && (
        <div className="flex items-start justify-between gap-3 p-3 rounded-md bg-rose-50 border border-rose-200 text-xs text-rose-800">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 text-rose-600" />
            <span>{error}</span>
          </div>
          <button type="button" onClick={() => setError('')} className="text-rose-600 hover:underline font-medium shrink-0 cursor-pointer">
            Dismiss
          </button>
        </div>
      )}

      {successMsg && (
        <div className="flex items-center justify-between gap-3 p-3 rounded-md bg-teal-50 border border-teal-200 text-xs text-teal-900">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0 text-[#0F766E]" />
            <span>{successMsg}</span>
          </div>
          <button type="button" onClick={() => setSuccessMsg('')} className="text-[#0F766E] hover:underline font-medium shrink-0 cursor-pointer">
            Dismiss
          </button>
        </div>
      )}

      <div className="flex items-center gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search buyers by company, contact, code or country..."
            className={`${inputClass} pl-9`}
          />
        </div>
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          title="No buyers found"
          description="Add your first export or domestic buyer to start managing orders, costing sheets, and sampling."
          action={canCreate ? <button type="button" onClick={openNew} className={btnPrimary}>Add buyer</button> : undefined}
        />
      ) : (
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-xs font-medium text-slate-500 border-b border-slate-200">
                <tr>
                  <th className="px-4 py-2.5 text-left">Code</th>
                  <th className="px-4 py-2.5 text-left">Company</th>
                  <th className="px-4 py-2.5 text-left">Merchandiser</th>
                  <th className="px-4 py-2.5 text-left">Contact</th>
                  <th className="px-4 py-2.5 text-left">Country</th>
                  <th className="px-4 py-2.5 text-left">Payment Terms</th>
                  <th className="px-4 py-2.5 text-left">Currency</th>
                  <th className="px-4 py-2.5 text-left">Status</th>
                  <th className="px-4 py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((b) => (
                  <tr key={b.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3 font-mono text-xs text-slate-600">{b.buyerCode}</td>
                    <td className="px-4 py-3">
                      <button
                        type="button"
                        onClick={() => onSelectBuyerWorkspace?.(b.id)}
                        className="font-semibold text-[#0F223D] hover:text-[#0F766E] hover:underline text-left cursor-pointer"
                        title={`Open only ${b.companyName}'s POs, Orders, Costing & Budget Fixing`}
                      >
                        {b.companyName}
                      </button>
                      {b.requirements && (
                        <div className="text-xs text-slate-500 truncate max-w-xs">{b.requirements}</div>
                      )}
                    </td>
                    <td className="px-4 py-3 text-xs">
                      {b.merchandiserName ? (
                        <span className="font-medium text-[#0F766E]">{b.merchandiserName}</span>
                      ) : (
                        <span className="text-slate-400">Unassigned</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-xs">
                      <div className="text-slate-900 font-medium">{b.contactPerson || '—'}</div>
                      <div className="text-slate-500">{b.email} · {b.phone}</div>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-700">{b.country}</td>
                    <td className="px-4 py-3 text-xs text-slate-700">{b.paymentTerms}</td>
                    <td className="px-4 py-3 font-mono text-xs">{b.currency}</td>
                    <td className="px-4 py-3"><StatusText status={b.isActive ? 'Active' : 'Inactive'} /></td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-2">
                        {onSelectBuyerWorkspace && (
                          <button
                            type="button"
                            onClick={() => onSelectBuyerWorkspace(b.id)}
                            className="px-2.5 py-1 rounded text-[11px] font-semibold bg-teal-50 text-[#0F766E] border border-teal-200 hover:bg-[#0F766E] hover:text-white transition-colors cursor-pointer"
                          >
                            Open Orders →
                          </button>
                        )}
                        <RowActionButtons
                          label={`buyer ${b.companyName}`}
                          onView={() => setViewingBuyer(b)}
                          onEdit={canEdit ? () => openEdit(b) : undefined}
                          onDelete={canDelete ? () => { setDeleteLinkedWarning(''); setDeleteTarget(b); } : undefined}
                        />
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <Modal
        open={modalOpen}
        title={
          editing
            ? 'Edit Buyer'
            : extractMeta
              ? 'Review Extracted Buyer Details'
              : 'Add Buyer'
        }
        onClose={() => {
          setModalOpen(false);
          setExtractMeta(null);
          setModalError('');
        }}
      >
        <div className="space-y-4">
          {!editing && canCreate && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-dashed border-[#0F766E]/50 bg-teal-50/40 px-3.5 py-2.5">
              <div className="text-xs text-slate-600">
                Upload a <span className="font-medium text-[#0F223D]">visiting card, buyer PDF, letterhead, or PO</span> to auto-fill all fields below.
              </div>
              <button
                type="button"
                disabled={extracting}
                onClick={() => fileInputRef.current?.click()}
                className={`${btnSecondary} h-8 px-3 border-[#0F766E]/40 text-[#0F766E] hover:bg-teal-50`}
              >
                {extracting ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" /> Fetching...
                  </>
                ) : (
                  <>
                    <UploadCloud className="w-3.5 h-3.5" /> Upload file
                  </>
                )}
              </button>
            </div>
          )}

          {extractMeta && (
            <div className="rounded-md border border-teal-200 bg-teal-50/70 p-3 space-y-1.5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 font-medium text-[#0F223D]">
                  <FileText className="w-4 h-4 text-[#0F766E] shrink-0" />
                  <span>Fetched from {extractMeta.fileName}</span>
                </div>
                <span className="font-mono tabular-nums text-[#0F766E] font-medium">
                  Confidence {Math.round(extractMeta.confidenceScore)}%
                </span>
              </div>
              <p className="text-slate-600">
                Please verify the extracted details below before saving to the Buyer Directory.
              </p>
              {extractMeta.duplicateBuyer && (
                <div className="flex flex-wrap items-center justify-between gap-2 mt-1.5 p-2 rounded bg-amber-50 border border-amber-200 text-amber-900">
                  <span>
                    Possible match found: <strong className="font-semibold">{extractMeta.duplicateBuyer.companyName}</strong> ({extractMeta.duplicateBuyer.buyerCode}).
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      const existing = rows.find((r) => r.id === extractMeta.duplicateBuyer?.id);
                      if (existing) openEdit(existing);
                    }}
                    className="font-semibold text-[#0F766E] hover:underline cursor-pointer"
                  >
                    Edit existing
                  </button>
                </div>
              )}
              {extractMeta.warnings.length > 0 && (
                <ul className="list-disc list-inside text-amber-800 space-y-0.5 pt-1">
                  {extractMeta.warnings.map((w, i) => (
                    <li key={i}>{w}</li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {modalError && (
            <div className="p-2.5 rounded-md bg-rose-50 border border-rose-200 text-xs text-rose-800">
              {modalError}
            </div>
          )}

          <form onSubmit={handleSave} className="grid sm:grid-cols-2 gap-4">
            <FormField label="Buyer Code">
              <input className={inputClass} value={form.buyerCode ?? ''} onChange={(e) => setForm({ ...form, buyerCode: e.target.value })} placeholder="Auto-generated if blank" disabled={!!editing} />
            </FormField>
            <FormField label="Company Name" required>
              <input className={inputClass} required value={form.companyName ?? ''} onChange={(e) => setForm({ ...form, companyName: e.target.value })} />
            </FormField>
            <FormField label="Contact Person">
              <input className={inputClass} value={form.contactPerson ?? ''} onChange={(e) => setForm({ ...form, contactPerson: e.target.value })} />
            </FormField>
            <FormField label="Email">
              <input type="email" className={inputClass} value={form.email ?? ''} onChange={(e) => setForm({ ...form, email: e.target.value })} />
            </FormField>
            <FormField label="Phone">
              <input className={inputClass} value={form.phone ?? ''} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
            </FormField>
            <FormField label="Country">
              <input className={inputClass} value={form.country ?? ''} onChange={(e) => setForm({ ...form, country: e.target.value })} />
            </FormField>
            <FormField label="Payment Terms">
              <input className={inputClass} value={form.paymentTerms ?? ''} onChange={(e) => setForm({ ...form, paymentTerms: e.target.value })} />
            </FormField>
            <FormField label="Currency">
              <select className={selectClass} value={form.currency ?? 'USD'} onChange={(e) => setForm({ ...form, currency: e.target.value })}>
                {CURRENCIES.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </FormField>
            <FormField label="Assigned Merchandiser" className="sm:col-span-2">
              <input
                className={inputClass}
                value={form.merchandiserName ?? ''}
                onChange={(e) => setForm({ ...form, merchandiserName: e.target.value })}
                placeholder="e.g. Sampath Kumar, Krishna, Pradeep"
              />
            </FormField>
            <FormField label="Billing Address" className="sm:col-span-2">
              <input className={inputClass} value={form.billingAddress ?? ''} onChange={(e) => setForm({ ...form, billingAddress: e.target.value })} />
            </FormField>
            <FormField label="Shipping Address" className="sm:col-span-2">
              <input className={inputClass} value={form.shippingAddress ?? ''} onChange={(e) => setForm({ ...form, shippingAddress: e.target.value })} />
            </FormField>
            <FormField label="Buyer-Specific Compliance / Requirements" className="sm:col-span-2">
              <textarea rows={2} className={textareaClass} value={form.requirements ?? ''} onChange={(e) => setForm({ ...form, requirements: e.target.value })} />
            </FormField>
            <div className="sm:col-span-2 flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setModalOpen(false)} className={btnSecondary}>Cancel</button>
              <button type="submit" disabled={saving} className={btnPrimary}>
                {saving ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" /> Saving...
                  </>
                ) : (
                  'Save buyer'
                )}
              </button>
            </div>
          </form>
        </div>
      </Modal>

      <Modal
        open={Boolean(viewingBuyer)}
        title={viewingBuyer ? `Buyer Details — ${viewingBuyer.companyName}` : 'Buyer Details'}
        onClose={() => setViewingBuyer(null)}
        maxWidth="max-w-xl"
      >
        {viewingBuyer && (
          <div className="space-y-5">
            <DetailGrid
              items={[
                { label: 'Buyer Code', value: viewingBuyer.buyerCode, mono: true },
                { label: 'Status', value: <StatusText status={viewingBuyer.isActive ? 'Active' : 'Inactive'} /> },
                { label: 'Company Name', value: viewingBuyer.companyName },
                { label: 'Contact Person', value: viewingBuyer.contactPerson },
                { label: 'Email', value: viewingBuyer.email },
                { label: 'Phone', value: viewingBuyer.phone, mono: true },
                { label: 'Country', value: viewingBuyer.country },
                { label: 'Currency', value: viewingBuyer.currency, mono: true },
                { label: 'Payment Terms', value: viewingBuyer.paymentTerms },
                { label: 'Assigned Merchandiser', value: viewingBuyer.merchandiserName || 'Unassigned' },
                { label: 'Billing Address', value: viewingBuyer.billingAddress, span: true },
                { label: 'Shipping Address', value: viewingBuyer.shippingAddress, span: true },
                { label: 'Compliance / Requirements', value: viewingBuyer.requirements, span: true },
              ]}
            />
            <div className="flex flex-wrap justify-end gap-2 pt-3 border-t border-slate-200">
              {onSelectBuyerWorkspace && (
                <button
                  type="button"
                  onClick={() => {
                    const bId = viewingBuyer.id;
                    setViewingBuyer(null);
                    onSelectBuyerWorkspace(bId);
                  }}
                  className={`${btnSecondary} border-[#0F766E]/40 text-[#0F766E] hover:bg-teal-50 mr-auto`}
                >
                  Open Buyer Workspace →
                </button>
              )}
              {canEdit && (
                <button
                  type="button"
                  onClick={() => {
                    const b = viewingBuyer;
                    setViewingBuyer(null);
                    openEdit(b);
                  }}
                  className={btnPrimary}
                >
                  <Pencil className="w-3.5 h-3.5" /> Edit buyer
                </button>
              )}
              {canDelete && (
                <button
                  type="button"
                  onClick={() => {
                    const b = viewingBuyer;
                    setViewingBuyer(null);
                    setDeleteLinkedWarning('');
                    setDeleteTarget(b);
                  }}
                  className={`${btnSecondary} text-rose-600 border-rose-200 hover:bg-rose-50`}
                >
                  <Trash2 className="w-3.5 h-3.5" /> Delete
                </button>
              )}
              <button type="button" onClick={() => setViewingBuyer(null)} className={btnSecondary}>
                Close
              </button>
            </div>
          </div>
        )}
      </Modal>

      <ConfirmDeleteModal
        open={Boolean(deleteTarget)}
        title="Delete Buyer"
        entityLabel={
          <>
            buyer <span className="font-semibold text-[#0F223D]">{deleteTarget?.companyName}</span>{' '}
            (<span className="font-mono">{deleteTarget?.buyerCode}</span>)
          </>
        }
        hint="If this buyer has linked orders, samples, or shipments, you will be asked to confirm removing those records too."
        linkedWarning={deleteLinkedWarning}
        buttonLabel="Delete buyer"
        forceButtonLabel="Delete buyer & linked records"
        busy={deleting}
        onClose={() => {
          setDeleteTarget(null);
          setDeleteLinkedWarning('');
        }}
        onConfirm={(force) => void confirmDelete(force)}
      />
    </div>
  );
}

export function SuppliersView({
  canCreate,
  canEdit,
  canDelete,
  activeBuyerId = null,
  onSelectActiveBuyer,
  onNavigate,
}: {
  canCreate: boolean;
  canEdit: boolean;
  canDelete: boolean;
  activeBuyerId?: number | null;
  onSelectActiveBuyer?: (buyerId: number | null, jumpToModule?: string) => void;
  onNavigate?: (moduleKey: string) => void;
}) {
  const [rows, setRows] = useState<Supplier[]>([]);
  const [buyersList, setBuyersList] = useState<Array<{ id: number; buyerCode: string; companyName: string }>>([]);
  const [buyerFilter, setBuyerFilter] = useState<string>(activeBuyerId ? String(activeBuyerId) : 'All');
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [deptTab, setDeptTab] = useState<'All' | 'Fabric' | 'Trims' | 'Job Work' | 'Other'>('All');
  const [otherDeptFilter, setOtherDeptFilter] = useState('All');
  const [specFilter, setSpecFilter] = useState('All');
  const [statusFilter, setStatusFilter] = useState<'All' | 'Active' | 'Inactive'>('All');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Supplier | null>(null);
  const [form, setForm] = useState<Partial<Supplier>>({ subCategories: [] });
  const [customSpecInput, setCustomSpecInput] = useState('');
  const [extracting, setExtracting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [updatingStatusId, setUpdatingStatusId] = useState<number | null>(null);
  const [extractMeta, setExtractMeta] = useState<SupplierExtractMeta | null>(null);
  const [sheetModalOpen, setSheetModalOpen] = useState(false);
  const [sheetMeta, setSheetMeta] = useState<{ fileName: string; ocrDocId: number | null; confidenceScore: number; warnings: string[] } | null>(null);
  const [sheetRows, setSheetRows] = useState<ExtractedSupplierRow[]>([]);
  const [sheetError, setSheetError] = useState('');
  const [sheetSaving, setSheetSaving] = useState(false);
  const [docPreview, setDocPreview] = useState<{ supplierName: string; fileName: string; mimeType: string; url: string } | null>(null);
  const [docLoadingId, setDocLoadingId] = useState<number | null>(null);
  const [error, setError] = useState('');
  const [modalError, setModalError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [viewingSupplier, setViewingSupplier] = useState<Supplier | null>(null);
  const [supplierDetails, setSupplierDetails] = useState<SupplierDetailsPayload | null>(null);
  const [detailsLoading, setDetailsLoading] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Supplier | null>(null);
  const [deleteLinkedWarning, setDeleteLinkedWarning] = useState('');
  const [deleting, setDeleting] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    return () => {
      if (docPreview?.url) URL.revokeObjectURL(docPreview.url);
    };
  }, [docPreview]);

  useEffect(() => {
    setBuyerFilter(activeBuyerId ? String(activeBuyerId) : 'All');
  }, [activeBuyerId]);

  async function load() {
    setLoading(true);
    try {
      const [res, bRes] = await Promise.all([authFetch('/api/suppliers'), authFetch('/api/buyers')]);
      if (res.ok) {
        const data = (await res.json()) as Supplier[];
        setRows(
          data.map((s) => ({
            ...s,
            subCategories: Array.isArray(s.subCategories) ? s.subCategories : [],
            latestDoc: s.latestDoc ?? null,
            linkedBuyers: Array.isArray(s.linkedBuyers) ? s.linkedBuyers : [],
          })),
        );
      } else {
        setError('Unable to load suppliers. Please refresh.');
      }
      if (bRes.ok) {
        const bData = (await bRes.json()) as Array<{ id: number; buyerCode: string; companyName: string }>;
        if (Array.isArray(bData)) setBuyersList(bData);
      }
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  useEffect(() => {
    if (!viewingSupplier) {
      setSupplierDetails(null);
      return;
    }
    let cancelled = false;
    setDetailsLoading(true);
    authFetch(`/api/suppliers/${viewingSupplier.id}/details`)
      .then((r) => (r.ok ? r.json() : null))
      .then((json: SupplierDetailsPayload | null) => {
        if (!cancelled) setSupplierDetails(json);
      })
      .catch(() => {
        if (!cancelled) setSupplierDetails(null);
      })
      .finally(() => {
        if (!cancelled) setDetailsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [viewingSupplier?.id]);

  function openNew(defaultDept?: string) {
    const cat =
      defaultDept ||
      (deptTab === 'Trims'
        ? 'Trims'
        : deptTab === 'Job Work'
          ? 'Job Work'
          : deptTab === 'Other'
            ? 'Packing'
            : 'Fabric');
    setEditing(null);
    setExtractMeta(null);
    setModalError('');
    setCustomSpecInput('');
    setForm({
      category: cat,
      subCategories: [],
      city: 'Tiruppur',
      currency: 'INR',
      paymentTerms: 'Net 30 Days',
      rating: 4.5,
      isActive: true,
    });
    setModalOpen(true);
  }

  function openEdit(s: Supplier) {
    setEditing(s);
    setExtractMeta(null);
    setModalError('');
    setCustomSpecInput('');
    setForm({
      ...s,
      subCategories: Array.isArray(s.subCategories) ? [...s.subCategories] : [],
    });
    setModalOpen(true);
  }

  function closeDocPreview() {
    if (docPreview?.url) URL.revokeObjectURL(docPreview.url);
    setDocPreview(null);
  }

  async function openSupplierDoc(s: Supplier) {
    if (!s.latestDoc) return;
    setError('');
    setDocLoadingId(s.id);
    try {
      const res = await authFetch(`/api/suppliers/${s.id}/document`);
      if (!res.ok) {
        const json = await res.json().catch(() => ({}));
        setError(json.error || 'Could not load attached supplier document.');
        return;
      }
      const blob = await res.blob();
      if (docPreview?.url) URL.revokeObjectURL(docPreview.url);
      const url = URL.createObjectURL(blob);
      setDocPreview({
        supplierName: s.companyName,
        fileName: s.latestDoc.fileName || 'supplier-sheet.pdf',
        mimeType: blob.type || s.latestDoc.mimeType || 'application/pdf',
        url,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to open supplier PDF.');
    } finally {
      setDocLoadingId(null);
    }
  }

  async function handleSupplierDocumentUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    const allowed = ['application/pdf', 'image/png', 'image/jpeg', 'image/webp'];
    const mimeType = file.type || (file.name.toLowerCase().endsWith('.pdf') ? 'application/pdf' : '');
    if (!allowed.includes(mimeType)) {
      const msg = 'Please upload a PDF, PNG, JPG, or WEBP file containing supplier details.';
      if (modalOpen) setModalError(msg);
      else setError(msg);
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      const msg = 'File is too large. Please upload a PDF or image under 10 MB.';
      if (modalOpen) setModalError(msg);
      else setError(msg);
      return;
    }

    setError('');
    setModalError('');
    setSuccessMsg('');
    setExtracting(true);
    try {
      const dataUrl = await readFileAsDataUrl(file);
      const res = await authFetch('/api/suppliers/extract-document', {
        method: 'POST',
        body: JSON.stringify({
          fileName: file.name,
          mimeType,
          fileDataBase64: dataUrl,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        const msg = json.error || `Could not extract supplier details (HTTP ${res.status}).`;
        if (modalOpen) setModalError(msg);
        else setError(msg);
        return;
      }

      const extractedList: ExtractedSupplierRow[] = (Array.isArray(json.suppliers) ? json.suppliers : []).map(
        (item: Record<string, unknown>) => {
          const matched = (item.matchedSupplier as ExtractedSupplierRow['matchedSupplier']) ?? null;
          return {
            companyName: String(item.companyName ?? ''),
            category: String(item.category ?? 'Fabric'),
            subCategories: Array.isArray(item.subCategories) ? item.subCategories.map(String) : [],
            contactPerson: String(item.contactPerson ?? ''),
            email: String(item.email ?? ''),
            phone: String(item.phone ?? ''),
            gstNumber: String(item.gstNumber ?? ''),
            panNumber: String(item.panNumber ?? ''),
            bankName: String(item.bankName ?? ''),
            bankAccountNo: String(item.bankAccountNo ?? ''),
            bankIfsc: String(item.bankIfsc ?? ''),
            city: String(item.city ?? 'Tiruppur') || 'Tiruppur',
            address: String(item.address ?? ''),
            paymentTerms: String(item.paymentTerms ?? 'Net 30 Days') || 'Net 30 Days',
            currency: (CURRENCIES as readonly string[]).includes(String(item.currency ?? '').toUpperCase())
              ? String(item.currency).toUpperCase()
              : 'INR',
            rating: Number(item.rating ?? 4.5) || 4.5,
            isActive: item.isActive !== false,
            detectedStatus: String(item.detectedStatus ?? ''),
            notes: String(item.notes ?? ''),
            matchedSupplier: matched,
            selected: true,
            mode: matched && canEdit ? 'update' : 'create',
          };
        },
      );

      if (extractedList.length === 0) {
        const msg = 'No supplier details were detected in this file. Please try a clearer PDF or image.';
        if (modalOpen) setModalError(msg);
        else setError(msg);
        return;
      }

      // If multiple suppliers are found on the attached sheet, show the batch review/update modal
      if (extractedList.length > 1 && !editing) {
        setModalOpen(false);
        setSheetError('');
        setSheetMeta({
          fileName: String(json.fileName || file.name),
          ocrDocId: json.ocrDocId ?? null,
          confidenceScore: Number(json.confidenceScore || 0),
          warnings: Array.isArray(json.warnings) ? json.warnings : [],
        });
        setSheetRows(extractedList);
        setSheetModalOpen(true);
        return;
      }

      // Single supplier (or user uploaded while editing a specific supplier): pre-fill the modal form
      const first = extractedList[0];
      setExtractMeta({
        fileName: String(json.fileName || file.name),
        ocrDocId: json.ocrDocId ?? null,
        confidenceScore: Number(json.confidenceScore || 0),
        warnings: Array.isArray(json.warnings) ? json.warnings : [],
        matchedSupplier: editing ? null : first.matchedSupplier,
        detectedStatus: first.detectedStatus,
      });

      if (editing) {
        setForm({
          ...editing,
          companyName: first.companyName || editing.companyName,
          category: first.category || editing.category,
          subCategories: first.subCategories.length > 0 ? first.subCategories : editing.subCategories ?? [],
          contactPerson: first.contactPerson || editing.contactPerson,
          email: first.email || editing.email,
          phone: first.phone || editing.phone,
          gstNumber: first.gstNumber || editing.gstNumber,
          panNumber: editing.bankRestricted ? editing.panNumber : (first.panNumber || editing.panNumber),
          bankName: editing.bankRestricted ? editing.bankName : (first.bankName || editing.bankName),
          bankAccountNo: editing.bankRestricted ? editing.bankAccountNo : (first.bankAccountNo || editing.bankAccountNo),
          bankIfsc: editing.bankRestricted ? editing.bankIfsc : (first.bankIfsc || editing.bankIfsc),
          city: first.city || editing.city,
          address: first.address || editing.address,
          paymentTerms: first.paymentTerms || editing.paymentTerms,
          currency: first.currency || editing.currency,
          rating: first.rating || editing.rating,
          isActive: first.detectedStatus ? first.isActive : editing.isActive,
        });
      } else {
        setForm({
          companyName: first.companyName,
          category: first.category,
          subCategories: first.subCategories,
          contactPerson: first.contactPerson,
          email: first.email,
          phone: first.phone,
          gstNumber: first.gstNumber,
          panNumber: first.panNumber,
          bankName: first.bankName,
          bankAccountNo: first.bankAccountNo,
          bankIfsc: first.bankIfsc,
          city: first.city,
          address: first.address,
          paymentTerms: first.paymentTerms,
          currency: first.currency,
          rating: first.rating,
          isActive: first.isActive,
        });
      }
      setModalOpen(true);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to upload supplier document.';
      if (modalOpen) setModalError(msg);
      else setError(msg);
    } finally {
      setExtracting(false);
    }
  }

  function applyMatchAsEdit(matchedId: number) {
    const existing = rows.find((r) => r.id === matchedId);
    if (!existing) return;
    setEditing(existing);
    setExtractMeta((prev) => (prev ? { ...prev, matchedSupplier: null } : null));
    setForm({
      ...existing,
      companyName: form.companyName || existing.companyName,
      category: form.category || existing.category,
      subCategories: (form.subCategories ?? []).length > 0 ? form.subCategories : existing.subCategories ?? [],
      contactPerson: form.contactPerson || existing.contactPerson,
      email: form.email || existing.email,
      phone: form.phone || existing.phone,
      gstNumber: form.gstNumber || existing.gstNumber,
      panNumber: existing.bankRestricted ? existing.panNumber : (form.panNumber || existing.panNumber),
      bankName: existing.bankRestricted ? existing.bankName : (form.bankName || existing.bankName),
      bankAccountNo: existing.bankRestricted ? existing.bankAccountNo : (form.bankAccountNo || existing.bankAccountNo),
      bankIfsc: existing.bankRestricted ? existing.bankIfsc : (form.bankIfsc || existing.bankIfsc),
      city: form.city || existing.city,
      address: form.address || existing.address,
      paymentTerms: form.paymentTerms || existing.paymentTerms,
      currency: form.currency || existing.currency,
      rating: form.rating || existing.rating,
      isActive: form.isActive ?? existing.isActive,
    });
  }

  function toggleSpec(item: string) {
    const current = Array.isArray(form.subCategories) ? form.subCategories : [];
    const exists = current.some((x) => x.toLowerCase() === item.toLowerCase());
    const next = exists
      ? current.filter((x) => x.toLowerCase() !== item.toLowerCase())
      : [...current, item];
    setForm({ ...form, subCategories: next });
  }

  function addCustomSpec() {
    const val = customSpecInput.trim();
    if (!val) return;
    const current = Array.isArray(form.subCategories) ? form.subCategories : [];
    if (!current.some((x) => x.toLowerCase() === val.toLowerCase())) {
      setForm({ ...form, subCategories: [...current, val] });
    }
    setCustomSpecInput('');
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setModalError('');
    setError('');
    setSuccessMsg('');
    setSaving(true);
    try {
      const pendingCustom = customSpecInput.trim();
      const baseSpecs = Array.isArray(form.subCategories) ? [...form.subCategories] : [];
      if (pendingCustom && !baseSpecs.some((x) => x.toLowerCase() === pendingCustom.toLowerCase())) {
        baseSpecs.push(pendingCustom);
      }
      const res = await authFetch(editing ? `/api/suppliers/${editing.id}` : '/api/suppliers', {
        method: editing ? 'PUT' : 'POST',
        body: JSON.stringify({
          ...form,
          subCategories: baseSpecs,
          ocrDocId: extractMeta?.ocrDocId ?? undefined,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setModalError(json.error || 'Failed to save supplier.');
        return;
      }
      setModalOpen(false);
      setExtractMeta(null);
      setCustomSpecInput('');
      setSuccessMsg(
        editing
          ? `Supplier ${json.companyName || form.companyName} updated${extractMeta ? ' from uploaded PDF' : ''}.`
          : `Supplier ${json.companyName || form.companyName} added${extractMeta ? ' from uploaded PDF' : ''}.`,
      );
      await load();
    } finally {
      setSaving(false);
    }
  }

  async function handleQuickStatusChange(s: Supplier, nextActive: boolean) {
    if (s.isActive === nextActive) return;
    setError('');
    setSuccessMsg('');
    setUpdatingStatusId(s.id);
    try {
      const res = await authFetch(`/api/suppliers/${s.id}`, {
        method: 'PUT',
        body: JSON.stringify({ isActive: nextActive }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(json.error || 'Failed to update supplier status.');
        return;
      }
      setRows((prev) => prev.map((r) => (r.id === s.id ? { ...r, isActive: nextActive } : r)));
      if (viewingSupplier?.id === s.id) {
        setViewingSupplier({ ...viewingSupplier, isActive: nextActive });
      }
      setSuccessMsg(`Supplier ${s.companyName} status updated to ${nextActive ? 'Active' : 'Inactive'}.`);
    } finally {
      setUpdatingStatusId(null);
    }
  }

  async function handleBulkImportSave() {
    const selected = sheetRows.filter((r) => r.selected && r.companyName.trim());
    if (selected.length === 0) {
      setSheetError('Please select at least one supplier row to import.');
      return;
    }
    setSheetError('');
    setSheetSaving(true);
    try {
      const res = await authFetch('/api/suppliers/bulk-import', {
        method: 'POST',
        body: JSON.stringify({
          ocrDocId: sheetMeta?.ocrDocId ?? undefined,
          suppliers: selected.map((r) => ({
            updateSupplierId: r.mode === 'update' && r.matchedSupplier ? r.matchedSupplier.id : undefined,
            companyName: r.companyName,
            category: r.category,
            subCategories: r.subCategories,
            contactPerson: r.contactPerson,
            email: r.email,
            phone: r.phone,
            gstNumber: r.gstNumber,
            panNumber: r.panNumber,
            bankName: r.bankName,
            bankAccountNo: r.bankAccountNo,
            bankIfsc: r.bankIfsc,
            city: r.city,
            address: r.address,
            paymentTerms: r.paymentTerms,
            currency: r.currency,
            rating: r.rating,
            isActive: r.isActive,
          })),
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setSheetError(json.error || 'Failed to import suppliers from sheet.');
        return;
      }
      setSheetModalOpen(false);
      setSheetMeta(null);
      setSheetRows([]);
      const parts: string[] = [];
      if (json.createdCount > 0) parts.push(`${json.createdCount} added`);
      if (json.updatedCount > 0) parts.push(`${json.updatedCount} updated`);
      setSuccessMsg(`Supplier sheet processed (${parts.join(', ') || 'saved'}). Attached PDF saved to supplier records.`);
      await load();
    } finally {
      setSheetSaving(false);
    }
  }

  async function confirmDelete(force = false) {
    if (!deleteTarget) return;
    setDeleting(true);
    setError('');
    setSuccessMsg('');
    try {
      const url = force
        ? `/api/suppliers/${deleteTarget.id}?force=true`
        : `/api/suppliers/${deleteTarget.id}`;
      const res = await authFetch(url, { method: 'DELETE' });
      const json = await res.json().catch(() => ({}));
      if (res.status === 409 && json.requiresForce && !force) {
        setDeleteLinkedWarning(
          json.error || 'This supplier is linked to purchase orders. Confirm below to remove them together.',
        );
        return;
      }
      if (!res.ok) {
        setError(json.error || 'Unable to delete supplier.');
        setDeleteTarget(null);
        setDeleteLinkedWarning('');
        return;
      }
      const deletedName = deleteTarget.companyName;
      setDeleteTarget(null);
      setDeleteLinkedWarning('');
      setSuccessMsg(
        force
          ? `Supplier ${deletedName} and its linked purchase orders were deleted.`
          : `Supplier ${deletedName} deleted.`,
      );
      await load();
    } finally {
      setDeleting(false);
    }
  }

  const fabricCount = rows.filter((s) => s.category === 'Fabric').length;
  const trimsCount = rows.filter((s) => s.category === 'Trims').length;
  const jobWorkCount = rows.filter((s) => s.category === 'Job Work').length;
  const otherCount = rows.filter(
    (s) => s.category !== 'Fabric' && s.category !== 'Trims' && s.category !== 'Job Work',
  ).length;

  // Include any custom processes or trim items added on existing suppliers in filter chips
  const allFabricSpecs = Array.from(
    new Set([
      ...FABRIC_PROCESSES,
      ...rows
        .filter((s) => s.category === 'Fabric')
        .flatMap((s) => s.subCategories ?? []),
    ]),
  );
  const allTrimSpecs = Array.from(
    new Set([
      ...TRIM_TYPES,
      ...rows
        .filter((s) => s.category === 'Trims')
        .flatMap((s) => s.subCategories ?? []),
    ]),
  );
  const allJobWorkSpecs = Array.from(
    new Set([
      ...JOB_WORK_PROCESSES,
      ...rows
        .filter((s) => s.category === 'Job Work')
        .flatMap((s) => s.subCategories ?? []),
    ]),
  );

  const formSpecs = Array.isArray(form.subCategories) ? form.subCategories : [];
  const formBuiltInList: readonly string[] =
    form.category === 'Fabric'
      ? FABRIC_PROCESSES
      : form.category === 'Trims'
        ? TRIM_TYPES
        : form.category === 'Job Work'
          ? JOB_WORK_PROCESSES
          : [];
  const formCustomExtras = formSpecs.filter(
    (sp) => !formBuiltInList.some((b) => b.toLowerCase() === sp.toLowerCase()),
  );

  const filtered = rows.filter((s) => {
    if (deptTab === 'Fabric' && s.category !== 'Fabric') return false;
    if (deptTab === 'Trims' && s.category !== 'Trims') return false;
    if (deptTab === 'Job Work' && s.category !== 'Job Work') return false;
    if (deptTab === 'Other') {
      if (s.category === 'Fabric' || s.category === 'Trims' || s.category === 'Job Work') return false;
      if (otherDeptFilter !== 'All' && s.category !== otherDeptFilter) return false;
    }
    if ((deptTab === 'Fabric' || deptTab === 'Trims' || deptTab === 'Job Work') && specFilter !== 'All') {
      const specs = s.subCategories ?? [];
      if (!specs.some((x) => x.toLowerCase() === specFilter.toLowerCase())) return false;
    }
    if (statusFilter === 'Active' && !s.isActive) return false;
    if (statusFilter === 'Inactive' && s.isActive) return false;
    if (buyerFilter !== 'All') {
      const targetId = Number(buyerFilter);
      if (!(s.linkedBuyers ?? []).some((b) => b.id === targetId)) return false;
    }
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      s.companyName.toLowerCase().includes(q) ||
      s.supplierCode.toLowerCase().includes(q) ||
      s.gstNumber.toLowerCase().includes(q) ||
      s.category.toLowerCase().includes(q) ||
      (s.linkedBuyers ?? []).some(
        (b) => b.companyName.toLowerCase().includes(q) || b.buyerCode.toLowerCase().includes(q),
      ) ||
      (s.subCategories ?? []).some((x) => x.toLowerCase().includes(q))
    );
  });

  const activeSpecChips =
    deptTab === 'Fabric'
      ? allFabricSpecs
      : deptTab === 'Trims'
        ? allTrimSpecs
        : deptTab === 'Job Work'
          ? allJobWorkSpecs
          : [];

  return (
    <div className="space-y-5">
      <input
        ref={fileInputRef}
        type="file"
        accept=".pdf,application/pdf,image/png,image/jpeg,image/webp"
        className="hidden"
        onChange={handleSupplierDocumentUpload}
      />

      <PageHeader
        title="Supplier & Job-Work Directory"
        subtitle="Manage Fabric & Trims suppliers, upload a supplier PDF sheet to auto-fetch details, and update active/inactive status."
        actions={
          <>
            {(canCreate || canEdit) && (
              <button
                type="button"
                disabled={extracting}
                onClick={() => fileInputRef.current?.click()}
                className={`${btnSecondary} border-[#0F766E]/40 text-[#0F766E] hover:bg-teal-50 whitespace-nowrap shrink-0`}
              >
                {extracting ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" /> Reading PDF...
                  </>
                ) : (
                  <>
                    <UploadCloud className="w-3.5 h-3.5" /> Upload Supplier PDF
                  </>
                )}
              </button>
            )}
            <button
              type="button"
              onClick={() =>
                exportToCsv(
                  'ayngaran-suppliers',
                  filtered.map((s) => ({
                    ...s,
                    status: s.isActive ? 'Active' : 'Inactive',
                    subCategories: (s.subCategories ?? []).join('; '),
                    latestDoc: s.latestDoc?.fileName ?? '',
                  })) as unknown as Array<Record<string, unknown>>,
                )
              }
              className={`${btnSecondary} whitespace-nowrap shrink-0`}
            >
              <Download className="w-3.5 h-3.5" /> CSV
            </button>
            {canCreate && (
              <button type="button" onClick={() => openNew()} className={`${btnPrimary} whitespace-nowrap shrink-0`}>
                <Plus className="w-3.5 h-3.5" /> Add supplier
              </button>
            )}
          </>
        }
      />

      {error && (
        <div className="flex items-start justify-between gap-3 p-3 rounded-md bg-rose-50 border border-rose-200 text-xs text-rose-800">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 text-rose-600" />
            <span>{error}</span>
          </div>
          <button type="button" onClick={() => setError('')} className="text-rose-600 hover:underline font-medium shrink-0 cursor-pointer">
            Dismiss
          </button>
        </div>
      )}

      {successMsg && (
        <div className="flex items-center justify-between gap-3 p-3 rounded-md bg-teal-50 border border-teal-200 text-xs text-teal-900">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0 text-[#0F766E]" />
            <span>{successMsg}</span>
          </div>
          <button type="button" onClick={() => setSuccessMsg('')} className="text-[#0F766E] hover:underline font-medium shrink-0 cursor-pointer">
            Dismiss
          </button>
        </div>
      )}

      {/* Department Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-0.5">
        <div className="flex flex-wrap gap-1">
          {[
            { key: 'All' as const, label: 'All Departments', count: rows.length },
            { key: 'Fabric' as const, label: 'Fabric', count: fabricCount },
            { key: 'Trims' as const, label: 'Trims', count: trimsCount },
            { key: 'Job Work' as const, label: 'Job Work', count: jobWorkCount },
            { key: 'Other' as const, label: 'Packing & Other', count: otherCount },
          ].map((tab) => {
            const active = deptTab === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => {
                  setDeptTab(tab.key);
                  setSpecFilter('All');
                  setOtherDeptFilter('All');
                }}
                className={`px-3.5 py-2 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'border-[#0F766E] text-[#0F223D]'
                    : 'border-transparent text-slate-500 hover:text-[#0F223D]'
                }`}
              >
                {tab.label}
                <span className={`ml-1.5 font-mono tabular-nums ${active ? 'text-[#0F766E]' : 'text-slate-400'}`}>
                  ({tab.count})
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Department Quick Filter Chips */}
      {activeSpecChips.length > 0 && (
        <div className="bg-slate-50/70 border border-slate-200 rounded-lg p-3 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold text-[#0F223D]">
              {deptTab === 'Fabric'
                ? `Fabric Processes (${activeSpecChips.length})`
                : deptTab === 'Trims'
                  ? `Trims Items (${activeSpecChips.length})`
                  : `Job Work Processes (${activeSpecChips.length})`}
            </span>
            {specFilter !== 'All' && (
              <button
                type="button"
                onClick={() => setSpecFilter('All')}
                className="text-xs font-medium text-[#0F766E] hover:underline cursor-pointer"
              >
                Clear filter
              </button>
            )}
          </div>
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => setSpecFilter('All')}
              className={`px-2.5 py-1 rounded text-xs font-medium border transition-colors cursor-pointer ${
                specFilter === 'All'
                  ? 'bg-[#0F223D] text-white border-[#0F223D]'
                  : 'bg-white text-slate-700 border-slate-200 hover:border-slate-300'
              }`}
            >
              All
            </button>
            {activeSpecChips.map((chip) => {
              const count = rows.filter(
                (s) =>
                  s.category === deptTab &&
                  (s.subCategories ?? []).some((x) => x.toLowerCase() === chip.toLowerCase()),
              ).length;
              const isSelected = specFilter === chip;
              return (
                <button
                  key={chip}
                  type="button"
                  onClick={() => setSpecFilter(isSelected ? 'All' : chip)}
                  className={`px-2.5 py-1 rounded text-xs font-medium border transition-colors cursor-pointer ${
                    isSelected
                      ? 'bg-[#0F766E] text-white border-[#0F766E]'
                      : 'bg-white text-slate-700 border-slate-200 hover:border-[#0F766E]/50'
                  }`}
                >
                  {chip}
                  {count > 0 && (
                    <span className={`ml-1 font-mono ${isSelected ? 'text-teal-100' : 'text-slate-400'}`}>
                      {count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Search & Other Dept Filter */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[220px] max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search supplier, code, GST, process, or trim item..."
            className={`${inputClass} pl-9`}
          />
        </div>
        {deptTab === 'Other' && (
          <select value={otherDeptFilter} onChange={(e) => setOtherDeptFilter(e.target.value)} className={`${selectClass} w-52`}>
            <option value="All">All packing &amp; other categories</option>
            {SUPPLIER_DEPARTMENTS.filter((d) => d !== 'Fabric' && d !== 'Trims' && d !== 'Job Work').map((d) => (
              <option key={d} value={d}>{d}</option>
            ))}
          </select>
        )}
        <select
          value={buyerFilter}
          onChange={(e) => setBuyerFilter(e.target.value)}
          className={`${selectClass} w-52`}
          aria-label="Filter suppliers by linked buyer"
        >
          <option value="All">All Suppliers (Any Buyer)</option>
          {buyersList.map((b) => (
            <option key={b.id} value={String(b.id)}>
              Mapped to: {b.companyName} ({b.buyerCode})
            </option>
          ))}
        </select>
        {buyerFilter !== 'All' && (
          <button
            type="button"
            onClick={() => setBuyerFilter('All')}
            className="text-xs font-medium text-[#0F766E] hover:underline cursor-pointer whitespace-nowrap"
          >
            Show all vendors
          </button>
        )}
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as 'All' | 'Active' | 'Inactive')}
          className={`${selectClass} w-40`}
          aria-label="Filter by supplier status"
        >
          <option value="All">All status</option>
          <option value="Active">Active</option>
          <option value="Inactive">Inactive</option>
        </select>
      </div>

      {/* Suppliers Table */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        {loading ? (
          <div className="py-12 flex items-center justify-center gap-2 text-xs text-slate-500">
            <Loader2 className="w-4 h-4 animate-spin text-[#0F766E]" />
            Loading suppliers &amp; buyer mappings...
          </div>
        ) : filtered.length === 0 ? (
          <EmptyState
            title={
              deptTab === 'All'
                ? 'No suppliers added yet'
                : `No ${deptTab} suppliers found`
            }
            description={
              deptTab === 'Fabric'
                ? 'Add yarn, knitting, heat setting, compacting, dyeing, yarn dyeing, stenter, or custom fabric process vendors.'
                : deptTab === 'Trims'
                  ? 'Add suppliers for labels, hangtags, threads, buttons, zippers, polybags, cartons, and other trims.'
                  : 'Try clearing the search filter or add a new supplier.'
            }
            action={
              canCreate ? (
                <button type="button" onClick={() => openNew()} className={btnPrimary}>
                  <Plus className="w-3.5 h-3.5" /> Add {deptTab === 'All' ? 'supplier' : `${deptTab} supplier`}
                </button>
              ) : undefined
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-xs font-medium text-slate-500 border-b border-slate-200">
                <tr>
                  <th className="px-4 py-2.5 text-left">Code</th>
                  <th className="px-4 py-2.5 text-left">Supplier</th>
                  <th className="px-4 py-2.5 text-left">Department &amp; Processes / Items</th>
                  <th className="px-4 py-2.5 text-left">Mapped Buyers / POs</th>
                  <th className="px-4 py-2.5 text-left">Contact</th>
                  <th className="px-4 py-2.5 text-left">GST Number</th>
                  <th className="px-4 py-2.5 text-left">Terms</th>
                  <th className="px-4 py-2.5 text-left">Status</th>
                  <th className="px-4 py-2.5 text-left">Sheet</th>
                  <th className="px-4 py-2.5 text-right">Rating</th>
                  <th className="px-4 py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((s) => {
                  const specs = s.subCategories ?? [];
                  return (
                    <tr key={s.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3 font-mono text-xs text-slate-600 whitespace-nowrap">{s.supplierCode}</td>
                      <td className="px-4 py-3">
                        <div className="font-semibold text-[#0F223D]">{s.companyName}</div>
                        <div className="text-xs text-slate-500">{s.city}</div>
                      </td>
                      <td className="px-4 py-3 text-xs">
                        <div className="font-semibold text-slate-800">{s.category}</div>
                        {specs.length > 0 ? (
                          <div className="flex flex-wrap gap-1 mt-1 max-w-xs">
                            {specs.slice(0, 3).map((sp) => (
                              <span
                                key={sp}
                                className="px-1.5 py-0.5 rounded bg-slate-100 border border-slate-200 text-[11px] text-slate-700"
                              >
                                {sp}
                              </span>
                            ))}
                            {specs.length > 3 && (
                              <span className="px-1.5 py-0.5 text-[11px] text-[#0F766E] font-medium">
                                +{specs.length - 3} more
                              </span>
                            )}
                          </div>
                        ) : (
                          <div className="text-[11px] text-slate-400 mt-0.5">No items selected</div>
                        )}
                      </td>
                      <td className="px-4 py-3 text-xs">
                        {(s.linkedBuyers ?? []).length > 0 ? (
                          <div className="space-y-1">
                            <div className="flex flex-wrap gap-1">
                              {(s.linkedBuyers ?? []).map((b) => (
                                <button
                                  key={b.id}
                                  type="button"
                                  onClick={() => onSelectActiveBuyer?.(b.id, 'onhand')}
                                  className="px-1.5 py-0.5 rounded bg-teal-50 border border-teal-200 text-[11px] font-semibold text-[#0F766E] hover:bg-[#0F766E] hover:text-white transition-colors cursor-pointer"
                                  title={`Open ${b.companyName} details`}
                                >
                                  {b.buyerCode}
                                </button>
                              ))}
                            </div>
                            <div className="text-[11px] text-slate-500 font-mono">
                              {s.totalPosCount ?? 0} PO{(s.totalPosCount ?? 0) === 1 ? '' : 's'}
                              {(s.jobWorkCount ?? 0) > 0 ? ` · ${s.jobWorkCount} JW` : ''}
                              {(s.totalPoValueInr ?? 0) > 0 ? ` · ₹${(s.totalPoValueInr ?? 0).toLocaleString('en-IN')}` : ''}
                            </div>
                          </div>
                        ) : (
                          <span className="text-[11px] text-slate-400">No POs linked yet</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-xs">
                        <div className="text-slate-900 font-medium">{s.contactPerson || '—'}</div>
                        <div className="text-slate-500 font-mono">{s.phone || '—'}</div>
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-slate-600">{s.gstNumber || '—'}</td>
                      <td className="px-4 py-3 text-xs text-slate-700">{s.paymentTerms}</td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        {canEdit ? (
                          <select
                            aria-label={`Status for ${s.companyName}`}
                            disabled={updatingStatusId === s.id}
                            value={s.isActive ? 'Active' : 'Inactive'}
                            onChange={(e) => void handleQuickStatusChange(s, e.target.value === 'Active')}
                            className={`text-xs font-semibold rounded border px-2 py-1 cursor-pointer bg-white ${
                              s.isActive
                                ? 'border-emerald-200 text-emerald-700'
                                : 'border-rose-200 text-rose-700'
                            }`}
                          >
                            <option value="Active">Active</option>
                            <option value="Inactive">Inactive</option>
                          </select>
                        ) : (
                          <StatusText status={s.isActive ? 'Active' : 'Inactive'} />
                        )}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        {s.latestDoc ? (
                          <button
                            type="button"
                            disabled={docLoadingId === s.id}
                            onClick={() => void openSupplierDoc(s)}
                            title={s.latestDoc.fileName}
                            className="inline-flex items-center gap-1 text-xs font-medium text-[#0F766E] hover:underline cursor-pointer"
                          >
                            {docLoadingId === s.id ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <FileText className="w-3.5 h-3.5" />
                            )}
                            <span>PDF</span>
                          </button>
                        ) : (
                          <span className="text-xs text-slate-400">—</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-xs font-semibold text-[#0F766E] whitespace-nowrap">
                        {s.rating.toFixed(1)} / 5
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <RowActionButtons
                          label={`supplier ${s.companyName}`}
                          onView={() => setViewingSupplier(s)}
                          onEdit={canEdit ? () => openEdit(s) : undefined}
                          onDelete={canDelete ? () => { setDeleteLinkedWarning(''); setDeleteTarget(s); } : undefined}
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

      {/* Add / Edit Supplier Modal */}
      <Modal
        open={modalOpen}
        title={
          editing
            ? extractMeta
              ? `Review PDF Update — ${editing.companyName}`
              : `Edit Supplier — ${editing.companyName}`
            : extractMeta
              ? 'Review Extracted Supplier Details'
              : 'Add Supplier'
        }
        onClose={() => {
          setModalOpen(false);
          setExtractMeta(null);
          setModalError('');
        }}
        maxWidth="max-w-2xl"
      >
        <form onSubmit={handleSave} className="space-y-4">
          {(canCreate || canEdit) && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-dashed border-[#0F766E]/50 bg-teal-50/40 px-3.5 py-2.5">
              <div className="text-xs text-slate-600">
                Upload a <span className="font-medium text-[#0F223D]">supplier PDF, GST certificate, profile sheet, or visiting card</span> to auto-fetch details.
              </div>
              <button
                type="button"
                disabled={extracting}
                onClick={() => fileInputRef.current?.click()}
                className={`${btnSecondary} h-8 px-3 border-[#0F766E]/40 text-[#0F766E] hover:bg-teal-50`}
              >
                {extracting ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" /> Fetching...
                  </>
                ) : (
                  <>
                    <UploadCloud className="w-3.5 h-3.5" /> Upload PDF
                  </>
                )}
              </button>
            </div>
          )}

          {extractMeta && (
            <div className="rounded-md border border-teal-200 bg-teal-50/70 p-3 space-y-1.5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 font-medium text-[#0F223D]">
                  <FileText className="w-4 h-4 text-[#0F766E] shrink-0" />
                  <span>Fetched from {extractMeta.fileName}</span>
                </div>
                <span className="font-mono tabular-nums text-[#0F766E] font-medium">
                  Confidence {Math.round(extractMeta.confidenceScore)}%
                </span>
              </div>
              <p className="text-slate-600">
                Verify the fetched details and status below before saving. The attached PDF will be linked to this supplier record.
              </p>
              {extractMeta.detectedStatus && (
                <div className="text-[#0F223D]">
                  Detected status from sheet: <strong className="font-semibold">{extractMeta.detectedStatus}</strong>
                </div>
              )}
              {extractMeta.matchedSupplier && canEdit && (
                <div className="flex flex-wrap items-center justify-between gap-2 mt-1.5 p-2 rounded bg-amber-50 border border-amber-200 text-amber-900">
                  <span>
                    Existing supplier match: <strong className="font-semibold">{extractMeta.matchedSupplier.companyName}</strong> ({extractMeta.matchedSupplier.supplierCode}).
                  </span>
                  <button
                    type="button"
                    onClick={() => applyMatchAsEdit(extractMeta.matchedSupplier!.id)}
                    className="font-semibold text-[#0F766E] hover:underline cursor-pointer"
                  >
                    Update existing
                  </button>
                </div>
              )}
              {extractMeta.warnings.length > 0 && (
                <ul className="list-disc list-inside text-amber-800 space-y-0.5 pt-1">
                  {extractMeta.warnings.map((w, i) => (
                    <li key={i}>{w}</li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {modalError && (
            <div className="p-2.5 rounded-md bg-rose-50 border border-rose-200 text-xs text-rose-800">{modalError}</div>
          )}
          <div className="grid sm:grid-cols-2 gap-4">
            <FormField label="Company Name" required>
              <input className={inputClass} required value={form.companyName ?? ''} onChange={(e) => setForm({ ...form, companyName: e.target.value })} />
            </FormField>
            <FormField label="Department / Category" required>
              <select
                className={selectClass}
                value={form.category ?? 'Fabric'}
                onChange={(e) => {
                  const nextCat = e.target.value;
                  setForm({ ...form, category: nextCat, subCategories: [] });
                }}
              >
                {SUPPLIER_DEPARTMENTS.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </FormField>
          </div>

          {/* Department Specializations Picker */}
          <div className="rounded-lg border border-slate-200 bg-slate-50/60 p-3.5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[#0F223D]">
                {form.category === 'Fabric'
                  ? 'Fabric Processes (Core + Extra + Custom)'
                  : form.category === 'Trims'
                    ? 'Trims Items Supplied (Labels, Tags, Packing + Custom)'
                    : form.category === 'Job Work'
                      ? 'Job Work Processes Handled (Knitting, Dyeing, Stenter, CMT + Custom)'
                      : `${form.category || 'Department'} Specializations / Services`}
              </span>
              <span className="font-mono text-xs text-[#0F766E] font-medium">
                {formSpecs.length} selected
              </span>
            </div>

            {formBuiltInList.length > 0 && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-56 overflow-y-auto pr-1">
                {formBuiltInList.map((item) => {
                  const checked = formSpecs.some((x) => x.toLowerCase() === item.toLowerCase());
                  return (
                    <label
                      key={item}
                      className={`flex items-center gap-2 px-2.5 py-1.5 rounded border text-xs cursor-pointer transition-colors ${
                        checked
                          ? 'bg-teal-50 border-[#0F766E]/50 text-[#0F223D] font-medium'
                          : 'bg-white border-slate-200 text-slate-700 hover:border-slate-300'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleSpec(item)}
                        className="rounded border-slate-300 text-[#0F766E] focus:ring-[#0F766E]"
                      />
                      <span className="truncate">{item}</span>
                    </label>
                  );
                })}
              </div>
            )}

            {/* Selected custom items */}
            {formCustomExtras.length > 0 && (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {formCustomExtras.map((extra) => (
                  <span
                    key={extra}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#0F223D] text-white text-xs"
                  >
                    {extra}
                    <button
                      type="button"
                      onClick={() => toggleSpec(extra)}
                      aria-label={`Remove ${extra}`}
                      className="text-slate-300 hover:text-white cursor-pointer"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                ))}
              </div>
            )}

            {/* Inline Custom Add */}
            <div className="flex items-center gap-2 pt-1">
              <input
                type="text"
                className={inputClass}
                value={customSpecInput}
                onChange={(e) => setCustomSpecInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    addCustomSpec();
                  }
                }}
                placeholder={
                  form.category === 'Fabric'
                    ? 'Add custom fabric process (e.g., Peach Finish, Raising)...'
                    : form.category === 'Trims'
                      ? 'Add custom trim item (e.g., Metal Plate, Satin Ribbon)...'
                      : 'Add specialization / process...'
                }
              />
              <button
                type="button"
                onClick={addCustomSpec}
                className={`${btnSecondary} whitespace-nowrap shrink-0`}
              >
                <Plus className="w-3.5 h-3.5" /> Add
              </button>
            </div>
          </div>

          <div className="grid sm:grid-cols-2 gap-4">
            <FormField label="Contact Person">
              <input className={inputClass} value={form.contactPerson ?? ''} onChange={(e) => setForm({ ...form, contactPerson: e.target.value })} />
            </FormField>
            <FormField label="Phone">
              <input className={inputClass} value={form.phone ?? ''} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
            </FormField>
            <FormField label="Email">
              <input type="email" className={inputClass} value={form.email ?? ''} onChange={(e) => setForm({ ...form, email: e.target.value })} />
            </FormField>
            <FormField label="GST Number">
              <input className={inputClass} value={form.gstNumber ?? ''} onChange={(e) => setForm({ ...form, gstNumber: e.target.value })} placeholder="33AA..." />
            </FormField>
            <FormField label="City">
              <input className={inputClass} value={form.city ?? 'Tiruppur'} onChange={(e) => setForm({ ...form, city: e.target.value })} />
            </FormField>
            <FormField label="Payment Terms">
              <input className={inputClass} value={form.paymentTerms ?? 'Net 30 Days'} onChange={(e) => setForm({ ...form, paymentTerms: e.target.value })} />
            </FormField>
            <FormField label="Address" className="sm:col-span-2">
              <input className={inputClass} value={form.address ?? ''} onChange={(e) => setForm({ ...form, address: e.target.value })} />
            </FormField>
            <FormField label="Rating (1–5)">
              <input type="number" step="0.1" min="1" max="5" className={inputClass} value={form.rating ?? 4.5} onChange={(e) => setForm({ ...form, rating: Number(e.target.value) })} />
            </FormField>
            <FormField label="Currency">
              <select className={selectClass} value={form.currency ?? 'INR'} onChange={(e) => setForm({ ...form, currency: e.target.value })}>
                {CURRENCIES.map((c) => <option key={c}>{c}</option>)}
              </select>
            </FormField>
            <FormField label="Supplier Status">
              <select
                className={selectClass}
                value={form.isActive === false ? 'Inactive' : 'Active'}
                onChange={(e) => setForm({ ...form, isActive: e.target.value === 'Active' })}
              >
                <option value="Active">Active</option>
                <option value="Inactive">Inactive</option>
              </select>
            </FormField>
          </div>

          {/* PAN & Bank Details (Restricted Access) */}
          <div className="rounded-lg border border-slate-200 bg-slate-50/60 p-3.5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[#0F223D]">PAN &amp; Bank Account Details</span>
              {editing?.bankRestricted ? (
                <span className="text-[11px] font-medium text-amber-700">Restricted to MD / GM / Accounts / Purchase Manager</span>
              ) : (
                <span className="text-[11px] text-slate-500">Auto-extracted from uploaded supplier PDF when present</span>
              )}
            </div>
            <div className="grid sm:grid-cols-2 gap-3.5">
              <FormField label="PAN Number">
                <input
                  className={`${inputClass} font-mono uppercase`}
                  disabled={Boolean(editing?.bankRestricted)}
                  value={form.panNumber ?? ''}
                  onChange={(e) => setForm({ ...form, panNumber: e.target.value.toUpperCase() })}
                  placeholder="ABCDE1234F"
                />
              </FormField>
              <FormField label="Bank Name">
                <input
                  className={inputClass}
                  disabled={Boolean(editing?.bankRestricted)}
                  value={form.bankName ?? ''}
                  onChange={(e) => setForm({ ...form, bankName: e.target.value })}
                  placeholder="e.g., HDFC Bank"
                />
              </FormField>
              <FormField label="Bank Account Number">
                <input
                  className={`${inputClass} font-mono`}
                  disabled={Boolean(editing?.bankRestricted)}
                  value={form.bankAccountNo ?? ''}
                  onChange={(e) => setForm({ ...form, bankAccountNo: e.target.value })}
                  placeholder="Account number"
                />
              </FormField>
              <FormField label="IFSC Code">
                <input
                  className={`${inputClass} font-mono uppercase`}
                  disabled={Boolean(editing?.bankRestricted)}
                  value={form.bankIfsc ?? ''}
                  onChange={(e) => setForm({ ...form, bankIfsc: e.target.value.toUpperCase() })}
                  placeholder="HDFC0001234"
                />
              </FormField>
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
            <button
              type="button"
              onClick={() => {
                setModalOpen(false);
                setExtractMeta(null);
                setModalError('');
              }}
              className={btnSecondary}
            >
              Cancel
            </button>
            <button type="submit" disabled={saving} className={btnPrimary}>
              {saving ? 'Saving...' : editing ? 'Save & update supplier' : 'Save supplier'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Multi-Supplier PDF Sheet Review & Import Modal */}
      <Modal
        open={sheetModalOpen}
        title="Review & Update Suppliers from PDF Sheet"
        onClose={() => {
          setSheetModalOpen(false);
          setSheetError('');
        }}
        maxWidth="max-w-5xl"
      >
        <div className="space-y-4">
          {sheetMeta && (
            <div className="rounded-md border border-teal-200 bg-teal-50/70 p-3 space-y-1.5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 font-medium text-[#0F223D]">
                  <FileText className="w-4 h-4 text-[#0F766E] shrink-0" />
                  <span>
                    {sheetMeta.fileName} — {sheetRows.length} suppliers detected
                  </span>
                </div>
                <span className="font-mono tabular-nums text-[#0F766E] font-medium">
                  Confidence {Math.round(sheetMeta.confidenceScore)}%
                </span>
              </div>
              <p className="text-slate-600">
                Select rows to add or update existing suppliers, adjust status if needed, and click Save &amp; Update Selected.
              </p>
              {sheetMeta.warnings.length > 0 && (
                <ul className="list-disc list-inside text-amber-800 space-y-0.5 pt-1">
                  {sheetMeta.warnings.map((w, i) => (
                    <li key={i}>{w}</li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {sheetError && (
            <div className="p-2.5 rounded-md bg-rose-50 border border-rose-200 text-xs text-rose-800">{sheetError}</div>
          )}

          <div className="border border-slate-200 rounded-lg overflow-x-auto max-h-[55vh] overflow-y-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 text-slate-500 border-b border-slate-200 sticky top-0">
                <tr>
                  <th className="px-3 py-2 text-left">
                    <input
                      type="checkbox"
                      aria-label="Select all suppliers"
                      checked={sheetRows.length > 0 && sheetRows.every((r) => r.selected)}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        setSheetRows((prev) => prev.map((r) => ({ ...r, selected: checked })));
                      }}
                    />
                  </th>
                  <th className="px-3 py-2 text-left">Action</th>
                  <th className="px-3 py-2 text-left">Company Name</th>
                  <th className="px-3 py-2 text-left">Department</th>
                  <th className="px-3 py-2 text-left">GST Number</th>
                  <th className="px-3 py-2 text-left">Contact / Phone</th>
                  <th className="px-3 py-2 text-left">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {sheetRows.map((row, idx) => (
                  <tr key={idx} className={row.selected ? 'bg-white' : 'bg-slate-50/70 opacity-60'}>
                    <td className="px-3 py-2 align-top">
                      <input
                        type="checkbox"
                        checked={row.selected}
                        onChange={(e) =>
                          setSheetRows((prev) =>
                            prev.map((r, i) => (i === idx ? { ...r, selected: e.target.checked } : r)),
                          )
                        }
                      />
                    </td>
                    <td className="px-3 py-2 align-top whitespace-nowrap">
                      {row.matchedSupplier && canEdit ? (
                        <select
                          className="border border-slate-200 rounded px-1.5 py-1 text-xs bg-white text-slate-800"
                          value={row.mode}
                          onChange={(e) =>
                            setSheetRows((prev) =>
                              prev.map((r, i) =>
                                i === idx ? { ...r, mode: e.target.value as 'create' | 'update' } : r,
                              ),
                            )
                          }
                        >
                          <option value="update">Update {row.matchedSupplier.supplierCode}</option>
                          <option value="create">Add as new</option>
                        </select>
                      ) : (
                        <span className="font-semibold text-[#0F766E]">New</span>
                      )}
                    </td>
                    <td className="px-3 py-2 align-top min-w-[180px]">
                      <input
                        className="w-full border border-slate-200 rounded px-2 py-1 text-xs font-medium text-[#0F223D]"
                        value={row.companyName}
                        onChange={(e) =>
                          setSheetRows((prev) =>
                            prev.map((r, i) => (i === idx ? { ...r, companyName: e.target.value } : r)),
                          )
                        }
                      />
                      {row.city && <div className="text-[11px] text-slate-500 mt-0.5">{row.city}</div>}
                    </td>
                    <td className="px-3 py-2 align-top">
                      <select
                        className="border border-slate-200 rounded px-1.5 py-1 text-xs bg-white"
                        value={row.category}
                        onChange={(e) =>
                          setSheetRows((prev) =>
                            prev.map((r, i) => (i === idx ? { ...r, category: e.target.value } : r)),
                          )
                        }
                      >
                        {SUPPLIER_DEPARTMENTS.map((d) => (
                          <option key={d} value={d}>{d}</option>
                        ))}
                      </select>
                    </td>
                    <td className="px-3 py-2 align-top">
                      <input
                        className="w-36 border border-slate-200 rounded px-2 py-1 text-xs font-mono"
                        value={row.gstNumber}
                        onChange={(e) =>
                          setSheetRows((prev) =>
                            prev.map((r, i) => (i === idx ? { ...r, gstNumber: e.target.value.toUpperCase() } : r)),
                          )
                        }
                      />
                    </td>
                    <td className="px-3 py-2 align-top min-w-[150px]">
                      <div className="text-slate-800">{row.contactPerson || '—'}</div>
                      <div className="font-mono text-[11px] text-slate-500">{row.phone || row.email || '—'}</div>
                    </td>
                    <td className="px-3 py-2 align-top">
                      <select
                        className={`border rounded px-1.5 py-1 text-xs font-semibold bg-white ${
                          row.isActive ? 'border-emerald-200 text-emerald-700' : 'border-rose-200 text-rose-700'
                        }`}
                        value={row.isActive ? 'Active' : 'Inactive'}
                        onChange={(e) =>
                          setSheetRows((prev) =>
                            prev.map((r, i) => (i === idx ? { ...r, isActive: e.target.value === 'Active' } : r)),
                          )
                        }
                      >
                        <option value="Active">Active</option>
                        <option value="Inactive">Inactive</option>
                      </select>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200">
            <span className="text-xs text-slate-600">
              {sheetRows.filter((r) => r.selected).length} selected (
              {sheetRows.filter((r) => r.selected && r.mode === 'create').length} new,{' '}
              {sheetRows.filter((r) => r.selected && r.mode === 'update' && r.matchedSupplier).length} update existing)
            </span>
            <div className="flex gap-2">
              <button type="button" onClick={() => setSheetModalOpen(false)} className={btnSecondary}>
                Cancel
              </button>
              <button
                type="button"
                disabled={sheetSaving || sheetRows.filter((r) => r.selected).length === 0}
                onClick={() => void handleBulkImportSave()}
                className={btnPrimary}
              >
                {sheetSaving
                  ? 'Saving...'
                  : `Save & Update Selected (${sheetRows.filter((r) => r.selected).length})`}
              </button>
            </div>
          </div>
        </div>
      </Modal>

      {/* View Supplier Modal */}
      <Modal
        open={Boolean(viewingSupplier)}
        title={viewingSupplier ? `Supplier Details & Mapping — ${viewingSupplier.companyName}` : 'Supplier Details'}
        onClose={() => setViewingSupplier(null)}
        maxWidth="max-w-3xl"
      >
        {viewingSupplier && (
          <div className="space-y-5">
            <DetailGrid
              items={[
                { label: 'Supplier Code', value: viewingSupplier.supplierCode, mono: true },
                { label: 'Status', value: <StatusText status={viewingSupplier.isActive ? 'Active' : 'Inactive'} /> },
                { label: 'Company Name', value: viewingSupplier.companyName },
                { label: 'Department', value: viewingSupplier.category },
                { label: 'Contact Person', value: viewingSupplier.contactPerson },
                { label: 'Phone', value: viewingSupplier.phone, mono: true },
                { label: 'Email', value: viewingSupplier.email },
                { label: 'GST Number', value: viewingSupplier.gstNumber, mono: true },
                { label: 'City', value: viewingSupplier.city },
                { label: 'Currency', value: viewingSupplier.currency, mono: true },
                { label: 'Payment Terms', value: viewingSupplier.paymentTerms },
                { label: 'Rating', value: `${viewingSupplier.rating.toFixed(1)} / 5`, mono: true },
                { label: 'Address', value: viewingSupplier.address, span: true },
              ]}
            />
            <div className="border-t border-slate-200 pt-4 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="text-xs font-semibold text-[#0F223D]">PAN &amp; Bank Details</div>
                {viewingSupplier.bankRestricted && (
                  <span className="text-[11px] font-medium text-amber-700">Restricted access (masked)</span>
                )}
              </div>
              <DetailGrid
                items={[
                  { label: 'PAN Number', value: viewingSupplier.panNumber || (viewingSupplier.bankRestricted ? 'Restricted' : ''), mono: true },
                  { label: 'Bank Name', value: viewingSupplier.bankName || (viewingSupplier.bankRestricted ? 'Restricted' : '') },
                  { label: 'Account Number', value: viewingSupplier.bankAccountNo || (viewingSupplier.bankRestricted ? 'Restricted' : ''), mono: true },
                  { label: 'IFSC Code', value: viewingSupplier.bankIfsc || (viewingSupplier.bankRestricted ? 'Restricted' : ''), mono: true },
                ]}
              />
            </div>
            {/* Cross-Module Buyer / Order / PO / Job Work Mapping */}
            <div className="border-t border-slate-200 pt-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-semibold text-[#0F223D]">
                  Mapped Buyers, Orders, Purchase Orders &amp; Job Work
                </div>
                {onNavigate && (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setViewingSupplier(null);
                        onNavigate('purchasing');
                      }}
                      className="text-xs font-semibold text-[#0F766E] hover:underline cursor-pointer"
                    >
                      Open Purchasing →
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setViewingSupplier(null);
                        onNavigate('jobwork');
                      }}
                      className="text-xs font-semibold text-[#0F766E] hover:underline cursor-pointer"
                    >
                      Open Job Work →
                    </button>
                  </div>
                )}
              </div>

              {detailsLoading ? (
                <div className="py-4 flex items-center gap-2 text-xs text-slate-500">
                  <Loader2 className="w-4 h-4 animate-spin text-[#0F766E]" /> Loading linked buyers, POs &amp; challans...
                </div>
              ) : supplierDetails ? (
                <div className="space-y-3">
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    <div className="bg-slate-50 border border-slate-200 rounded p-2.5">
                      <div className="text-[11px] text-slate-500">Linked Buyers</div>
                      <div className="font-mono text-base font-semibold text-[#0F223D]">{supplierDetails.summary.buyersCount}</div>
                    </div>
                    <div className="bg-slate-50 border border-slate-200 rounded p-2.5">
                      <div className="text-[11px] text-slate-500">Orders / Styles</div>
                      <div className="font-mono text-base font-semibold text-[#0F223D]">{supplierDetails.summary.ordersCount}</div>
                    </div>
                    <div className="bg-slate-50 border border-slate-200 rounded p-2.5">
                      <div className="text-[11px] text-slate-500">POs (Open)</div>
                      <div className="font-mono text-base font-semibold text-[#0F766E]">
                        {supplierDetails.summary.poCount} ({supplierDetails.summary.openPoCount})
                      </div>
                    </div>
                    <div className="bg-slate-50 border border-slate-200 rounded p-2.5">
                      <div className="text-[11px] text-slate-500">Total Mapped Value</div>
                      <div className="font-mono text-sm font-semibold text-[#0F223D]">
                        ₹{supplierDetails.summary.grandTotalInr.toLocaleString('en-IN')}
                      </div>
                    </div>
                  </div>

                  {supplierDetails.linkedBuyers.length > 0 && (
                    <div>
                      <div className="text-[11px] font-medium text-slate-500 mb-1.5">Linked Buyers (click to open workspace)</div>
                      <div className="flex flex-wrap gap-1.5">
                        {supplierDetails.linkedBuyers.map((b) => (
                          <button
                            key={b.id}
                            type="button"
                            onClick={() => {
                              setViewingSupplier(null);
                              onSelectActiveBuyer?.(b.id, 'onhand');
                            }}
                            className="px-2.5 py-1 rounded bg-teal-50 border border-teal-200 text-xs text-[#0F223D] hover:bg-[#0F766E] hover:text-white transition-colors cursor-pointer"
                          >
                            <span className="font-mono font-semibold">{b.buyerCode}</span> · {b.companyName} ({b.poCount} PO / {b.jobWorkCount} JW)
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {supplierDetails.purchaseOrders.length > 0 && (
                    <div className="border border-slate-200 rounded-md overflow-hidden">
                      <div className="px-3 py-1.5 bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-[#0F223D]">
                        Linked Purchase Orders ({supplierDetails.purchaseOrders.length})
                      </div>
                      <div className="overflow-x-auto max-h-48">
                        <table className="w-full text-xs">
                          <thead className="bg-slate-50 text-slate-500 border-b border-slate-200">
                            <tr>
                              <th className="px-2.5 py-1.5 text-left">PO No</th>
                              <th className="px-2.5 py-1.5 text-left">Buyer / Order</th>
                              <th className="px-2.5 py-1.5 text-left">Category</th>
                              <th className="px-2.5 py-1.5 text-right">Amount</th>
                              <th className="px-2.5 py-1.5 text-left">Status</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {supplierDetails.purchaseOrders.map((p) => (
                              <tr key={p.id}>
                                <td className="px-2.5 py-1.5 font-mono font-semibold text-[#0F223D]">{p.poNumber}</td>
                                <td className="px-2.5 py-1.5">
                                  <div>{p.buyerName || '—'}</div>
                                  <div className="font-mono text-[11px] text-[#0F766E]">
                                    {p.orderNo ? `${p.orderNo} · ${p.styleNumber}` : 'General'}
                                  </div>
                                </td>
                                <td className="px-2.5 py-1.5">{p.category}</td>
                                <td className="px-2.5 py-1.5 text-right font-mono">
                                  {p.currency} {Number(p.totalAmount || 0).toLocaleString('en-IN')}
                                </td>
                                <td className="px-2.5 py-1.5"><StatusText status={p.status} /></td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}

                  {supplierDetails.jobWorkChallans.length > 0 && (
                    <div className="border border-slate-200 rounded-md overflow-hidden">
                      <div className="px-3 py-1.5 bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-[#0F223D]">
                        Linked Job Work Challans ({supplierDetails.jobWorkChallans.length})
                      </div>
                      <div className="overflow-x-auto max-h-48">
                        <table className="w-full text-xs">
                          <thead className="bg-slate-50 text-slate-500 border-b border-slate-200">
                            <tr>
                              <th className="px-2.5 py-1.5 text-left">Challan No</th>
                              <th className="px-2.5 py-1.5 text-left">Buyer / Order</th>
                              <th className="px-2.5 py-1.5 text-left">Process</th>
                              <th className="px-2.5 py-1.5 text-right">Amount</th>
                              <th className="px-2.5 py-1.5 text-left">Status</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {supplierDetails.jobWorkChallans.map((j) => (
                              <tr key={j.id}>
                                <td className="px-2.5 py-1.5 font-mono font-semibold text-[#0F223D]">{j.challanNo}</td>
                                <td className="px-2.5 py-1.5">
                                  <div>{j.buyerName || '—'}</div>
                                  <div className="font-mono text-[11px] text-[#0F766E]">
                                    {j.orderNo ? `${j.orderNo} · ${j.styleNumber}` : j.styleNumber || 'General'}
                                  </div>
                                </td>
                                <td className="px-2.5 py-1.5">{j.processName}</td>
                                <td className="px-2.5 py-1.5 text-right font-mono">
                                  ₹{Number(j.amount || 0).toLocaleString('en-IN')}
                                </td>
                                <td className="px-2.5 py-1.5"><StatusText status={j.status} /></td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}

                  {supplierDetails.purchaseOrders.length === 0 && supplierDetails.jobWorkChallans.length === 0 && (
                    <p className="text-xs text-slate-500 bg-slate-50 border border-slate-200 rounded p-3">
                      No Purchase Orders or Job Work Challans are issued to this supplier yet. When you create a PO or Job Work Challan linked to a Buyer Order, it will automatically map here.
                    </p>
                  )}
                </div>
              ) : null}
            </div>
            {viewingSupplier.latestDoc && (
              <div className="border-t border-slate-200 pt-4 flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs">
                  <div className="font-semibold text-[#0F223D]">Attached Supplier Sheet</div>
                  <div className="text-slate-500 mt-0.5">{viewingSupplier.latestDoc.fileName}</div>
                </div>
                <button
                  type="button"
                  disabled={docLoadingId === viewingSupplier.id}
                  onClick={() => void openSupplierDoc(viewingSupplier)}
                  className={btnSecondary}
                >
                  {docLoadingId === viewingSupplier.id ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <FileText className="w-3.5 h-3.5 text-[#0F766E]" />
                  )}
                  View PDF
                </button>
              </div>
            )}
            <div className="border-t border-slate-200 pt-4">
              <div className="text-xs font-semibold text-[#0F223D] mb-2">
                {viewingSupplier.category === 'Fabric'
                  ? 'Fabric Processes Handled'
                  : viewingSupplier.category === 'Trims'
                    ? 'Trims Items Supplied'
                    : 'Specializations / Services'}
              </div>
              {(viewingSupplier.subCategories ?? []).length > 0 ? (
                <div className="flex flex-wrap gap-1.5">
                  {(viewingSupplier.subCategories ?? []).map((sp) => (
                    <span
                      key={sp}
                      className="px-2 py-1 rounded bg-slate-100 border border-slate-200 text-xs font-medium text-[#0F223D]"
                    >
                      {sp}
                    </span>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-slate-500">No processes or items listed yet. Click Edit to assign them.</p>
              )}
            </div>
            <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
              {canEdit && (
                <button
                  type="button"
                  onClick={() => {
                    const s = viewingSupplier;
                    setViewingSupplier(null);
                    openEdit(s);
                  }}
                  className={btnPrimary}
                >
                  <Pencil className="w-3.5 h-3.5" /> Edit supplier
                </button>
              )}
              <button type="button" onClick={() => setViewingSupplier(null)} className={btnSecondary}>
                Close
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* Supplier Document Preview Modal */}
      <Modal
        open={Boolean(docPreview)}
        title={docPreview ? `Attached Sheet — ${docPreview.supplierName}` : 'Attached Sheet'}
        onClose={closeDocPreview}
        maxWidth="max-w-4xl"
      >
        {docPreview && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
              <span className="font-medium text-[#0F223D] truncate">{docPreview.fileName}</span>
              <a
                href={docPreview.url}
                download={docPreview.fileName}
                className={`${btnSecondary} h-8 px-3`}
              >
                <Download className="w-3.5 h-3.5" /> Download
              </a>
            </div>
            <div className="border border-slate-200 rounded-md overflow-hidden bg-slate-50 h-[70vh] flex items-center justify-center">
              {docPreview.mimeType.startsWith('image/') ? (
                <img
                  src={docPreview.url}
                  alt={docPreview.fileName}
                  className="max-w-full max-h-full object-contain"
                />
              ) : (
                <iframe
                  src={docPreview.url}
                  title={docPreview.fileName}
                  className="w-full h-full border-0"
                />
              )}
            </div>
          </div>
        )}
      </Modal>

      <ConfirmDeleteModal
        open={Boolean(deleteTarget)}
        title="Delete Supplier"
        entityLabel={
          <>
            supplier <span className="font-semibold text-[#0F223D]">{deleteTarget?.companyName}</span>{' '}
            (<span className="font-mono">{deleteTarget?.supplierCode}</span>)
          </>
        }
        hint="If this supplier has linked purchase orders, you will be asked to confirm removing them as well. Existing stock lots will remain intact."
        linkedWarning={deleteLinkedWarning}
        buttonLabel="Delete supplier"
        forceButtonLabel="Delete supplier & linked POs"
        busy={deleting}
        onClose={() => {
          setDeleteTarget(null);
          setDeleteLinkedWarning('');
        }}
        onConfirm={(force) => void confirmDelete(force)}
      />
    </div>
  );
}

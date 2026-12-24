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
  isActive: boolean;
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
  paymentTerms: string;
  currency: string;
  rating: number;
  isActive: boolean;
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

export function BuyersView({ canCreate, canEdit, canDelete }: { canCreate: boolean; canEdit: boolean; canDelete: boolean }) {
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
    } finally {
      setDeleting(false);
    }
  }

  const filtered = rows.filter(
    (b) =>
      b.companyName.toLowerCase().includes(search.toLowerCase()) ||
      b.contactPerson.toLowerCase().includes(search.toLowerCase()) ||
      b.country.toLowerCase().includes(search.toLowerCase()) ||
      b.buyerCode.toLowerCase().includes(search.toLowerCase()),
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
                  ['Code', 'Company', 'Contact', 'Country', 'Currency', 'Terms'],
                  filtered.map((b) => [b.buyerCode, b.companyName, b.contactPerson, b.country, b.currency, b.paymentTerms]),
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
                      <div className="font-semibold text-[#0F223D]">{b.companyName}</div>
                      {b.requirements && (
                        <div className="text-xs text-slate-500 truncate max-w-xs">{b.requirements}</div>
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
                      <RowActionButtons
                        label={`buyer ${b.companyName}`}
                        onView={() => setViewingBuyer(b)}
                        onEdit={canEdit ? () => openEdit(b) : undefined}
                        onDelete={canDelete ? () => { setDeleteLinkedWarning(''); setDeleteTarget(b); } : undefined}
                      />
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
                { label: 'Billing Address', value: viewingBuyer.billingAddress, span: true },
                { label: 'Shipping Address', value: viewingBuyer.shippingAddress, span: true },
                { label: 'Compliance / Requirements', value: viewingBuyer.requirements, span: true },
              ]}
            />
            <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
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

export function SuppliersView({ canCreate, canEdit, canDelete }: { canCreate: boolean; canEdit: boolean; canDelete: boolean }) {
  const [rows, setRows] = useState<Supplier[]>([]);
  const [search, setSearch] = useState('');
  const [deptTab, setDeptTab] = useState<'All' | 'Fabric' | 'Trims' | 'Other'>('All');
  const [otherDeptFilter, setOtherDeptFilter] = useState('All');
  const [specFilter, setSpecFilter] = useState('All');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Supplier | null>(null);
  const [form, setForm] = useState<Partial<Supplier>>({ subCategories: [] });
  const [customSpecInput, setCustomSpecInput] = useState('');
  const [error, setError] = useState('');
  const [modalError, setModalError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [viewingSupplier, setViewingSupplier] = useState<Supplier | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Supplier | null>(null);
  const [deleteLinkedWarning, setDeleteLinkedWarning] = useState('');
  const [deleting, setDeleting] = useState(false);

  async function load() {
    const res = await authFetch('/api/suppliers');
    if (res.ok) {
      const data = (await res.json()) as Supplier[];
      setRows(
        data.map((s) => ({
          ...s,
          subCategories: Array.isArray(s.subCategories) ? s.subCategories : [],
        })),
      );
    }
  }

  useEffect(() => {
    void load();
  }, []);

  function openNew(defaultDept?: string) {
    const cat = defaultDept || (deptTab === 'Trims' ? 'Trims' : deptTab === 'Other' ? 'Job Work' : 'Fabric');
    setEditing(null);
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
    setModalError('');
    setCustomSpecInput('');
    setForm({
      ...s,
      subCategories: Array.isArray(s.subCategories) ? [...s.subCategories] : [],
    });
    setModalOpen(true);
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
    const pendingCustom = customSpecInput.trim();
    const baseSpecs = Array.isArray(form.subCategories) ? [...form.subCategories] : [];
    if (pendingCustom && !baseSpecs.some((x) => x.toLowerCase() === pendingCustom.toLowerCase())) {
      baseSpecs.push(pendingCustom);
    }
    const res = await authFetch(editing ? `/api/suppliers/${editing.id}` : '/api/suppliers', {
      method: editing ? 'PUT' : 'POST',
      body: JSON.stringify({ ...form, subCategories: baseSpecs }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      setModalError(json.error || 'Failed to save supplier.');
      return;
    }
    setModalOpen(false);
    setCustomSpecInput('');
    setSuccessMsg(editing ? `Supplier ${json.companyName || form.companyName} updated.` : `Supplier ${json.companyName || form.companyName} added.`);
    await load();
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
  const otherCount = rows.filter((s) => s.category !== 'Fabric' && s.category !== 'Trims').length;

  // Include any custom fabric processes or trim items added on existing suppliers in filter chips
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

  const formSpecs = Array.isArray(form.subCategories) ? form.subCategories : [];
  const formBuiltInList: readonly string[] =
    form.category === 'Fabric'
      ? FABRIC_PROCESSES
      : form.category === 'Trims'
        ? TRIM_TYPES
        : [];
  const formCustomExtras = formSpecs.filter(
    (sp) => !formBuiltInList.some((b) => b.toLowerCase() === sp.toLowerCase()),
  );

  const filtered = rows.filter((s) => {
    if (deptTab === 'Fabric' && s.category !== 'Fabric') return false;
    if (deptTab === 'Trims' && s.category !== 'Trims') return false;
    if (deptTab === 'Other') {
      if (s.category === 'Fabric' || s.category === 'Trims') return false;
      if (otherDeptFilter !== 'All' && s.category !== otherDeptFilter) return false;
    }
    if ((deptTab === 'Fabric' || deptTab === 'Trims') && specFilter !== 'All') {
      const specs = s.subCategories ?? [];
      if (!specs.some((x) => x.toLowerCase() === specFilter.toLowerCase())) return false;
    }
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      s.companyName.toLowerCase().includes(q) ||
      s.supplierCode.toLowerCase().includes(q) ||
      s.gstNumber.toLowerCase().includes(q) ||
      s.category.toLowerCase().includes(q) ||
      (s.subCategories ?? []).some((x) => x.toLowerCase().includes(q))
    );
  });

  const activeSpecChips =
    deptTab === 'Fabric' ? allFabricSpecs : deptTab === 'Trims' ? allTrimSpecs : [];

  return (
    <div className="space-y-5">
      <PageHeader
        title="Supplier & Job-Work Directory"
        subtitle="Separate Fabric (Yarn Purchase, Knitting, Heat Setting, Compacting, Dyeing, Stenter & 5 extra processes) and Trims (20 unique items) with custom process support."
        actions={
          <>
            <button
              type="button"
              onClick={() =>
                exportToCsv(
                  'ayngaran-suppliers',
                  filtered.map((s) => ({
                    ...s,
                    subCategories: (s.subCategories ?? []).join('; '),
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
            { key: 'Fabric' as const, label: 'Fabric Department', count: fabricCount },
            { key: 'Trims' as const, label: 'Trims Department', count: trimsCount },
            { key: 'Other' as const, label: 'Job Work & Other', count: otherCount },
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
                : `Trims Items (${activeSpecChips.length})`}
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
          <select value={otherDeptFilter} onChange={(e) => setOtherDeptFilter(e.target.value)} className={`${selectClass} w-48`}>
            <option value="All">All other departments</option>
            {SUPPLIER_DEPARTMENTS.filter((d) => d !== 'Fabric' && d !== 'Trims').map((d) => (
              <option key={d} value={d}>{d}</option>
            ))}
          </select>
        )}
      </div>

      {/* Suppliers Table */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        {filtered.length === 0 ? (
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
                  <th className="px-4 py-2.5 text-left">Contact</th>
                  <th className="px-4 py-2.5 text-left">GST Number</th>
                  <th className="px-4 py-2.5 text-left">Terms</th>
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
                        <div className="text-slate-900 font-medium">{s.contactPerson || '—'}</div>
                        <div className="text-slate-500 font-mono">{s.phone || '—'}</div>
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-slate-600">{s.gstNumber || '—'}</td>
                      <td className="px-4 py-3 text-xs text-slate-700">{s.paymentTerms}</td>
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
        title={editing ? `Edit Supplier — ${editing.companyName}` : 'Add Supplier'}
        onClose={() => setModalOpen(false)}
        maxWidth="max-w-2xl"
      >
        <form onSubmit={handleSave} className="space-y-4">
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
                  ? 'Fabric Processes (7 Core + 5 Extra + Custom)'
                  : form.category === 'Trims'
                    ? 'Trims Items Supplied (20 Unique Items + Custom)'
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
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
            <button type="button" onClick={() => setModalOpen(false)} className={btnSecondary}>Cancel</button>
            <button type="submit" className={btnPrimary}>{editing ? 'Save changes' : 'Save supplier'}</button>
          </div>
        </form>
      </Modal>

      {/* View Supplier Modal */}
      <Modal
        open={Boolean(viewingSupplier)}
        title={viewingSupplier ? `Supplier Details — ${viewingSupplier.companyName}` : 'Supplier Details'}
        onClose={() => setViewingSupplier(null)}
        maxWidth="max-w-xl"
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

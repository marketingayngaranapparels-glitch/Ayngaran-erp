import React, { useEffect, useState } from 'react';
import { UploadCloud, Loader2, CheckCircle2, AlertTriangle, FileText, Eye, Trash2 } from 'lucide-react';
import { authFetch } from '../../lib/firebase.ts';
import { formatCurrency, OCR_DOC_TYPES, safeJsonParse } from '../../lib/erp-constants.ts';
import {
  btnPrimary,
  btnSecondary,
  btnTeal,
  ConfirmDeleteModal,
  FormField,
  inputClass,
  PageHeader,
  selectClass,
  StatusText,
} from '../ui/Primitives.tsx';

interface OcrLineItem {
  itemCode: string;
  description: string;
  qty: number;
  unit: string;
  unitPrice: number;
  amount: number;
}

interface OcrDoc {
  id: number;
  fileName: string;
  mimeType: string;
  docType: string;
  extractedJson: string;
  supplierName: string;
  invoiceNumber: string;
  invoiceDate: string;
  totalAmount: number;
  currency: string;
  confidenceScore: number;
  status: string;
  postedModule: string;
  postedRefId: string;
  uploadedBy: string;
  createdAt: string;
}

export function OcrView({
  canCreate,
  canApprove,
  canDelete,
}: {
  canCreate: boolean;
  canApprove: boolean;
  canDelete: boolean;
}) {
  const [docs, setDocs] = useState<OcrDoc[]>([]);
  const [selected, setSelected] = useState<OcrDoc | null>(null);
  const [docType, setDocType] = useState<string>('Supplier Invoice');
  const [uploading, setUploading] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<OcrDoc | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const [editForm, setEditForm] = useState({
    supplierName: '',
    invoiceNumber: '',
    invoiceDate: '',
    currency: 'INR',
    taxAmount: 0,
    totalAmount: 0,
    correctionNote: '',
    items: [] as OcrLineItem[],
    warnings: [] as string[],
  });

  async function load() {
    const res = await authFetch('/api/ocr');
    if (res.ok) {
      const list = (await res.json()) as OcrDoc[];
      setDocs(list);
      if (selected) {
        const updated = list.find((d) => d.id === selected.id);
        if (updated) selectDoc(updated);
      }
    }
  }

  useEffect(() => {
    void load();
  }, []);

  function selectDoc(doc: OcrDoc) {
    setSelected(doc);
    setError('');
    setSuccess('');
    const parsed = safeJsonParse<Record<string, unknown>>(doc.extractedJson, {});
    setEditForm({
      supplierName: String(parsed.supplierName ?? doc.supplierName ?? ''),
      invoiceNumber: String(parsed.invoiceNumber ?? doc.invoiceNumber ?? ''),
      invoiceDate: String(parsed.invoiceDate ?? doc.invoiceDate ?? ''),
      currency: String(parsed.currency ?? doc.currency ?? 'INR'),
      taxAmount: Number(parsed.taxAmount ?? 0),
      totalAmount: Number(parsed.totalAmount ?? doc.totalAmount ?? 0),
      correctionNote: '',
      items: Array.isArray(parsed.items) ? (parsed.items as OcrLineItem[]) : [],
      warnings: Array.isArray(parsed.warnings) ? (parsed.warnings as string[]) : [],
    });
  }

  async function handleFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    setSuccess('');
    setUploading(true);
    try {
      const reader = new FileReader();
      const dataUrl: string = await new Promise((resolve, reject) => {
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(new Error('Failed to read uploaded file.'));
        reader.readAsDataURL(file);
      });

      const res = await authFetch('/api/ocr/extract', {
        method: 'POST',
        body: JSON.stringify({
          fileName: file.name,
          mimeType: file.type || 'application/octet-stream',
          docType,
          fileDataBase64: dataUrl,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Document OCR extraction failed.');
      await load();
      selectDoc(json.document);
      setSuccess(
        json.duplicateFound
          ? 'Document extracted. Warning: duplicate invoice detected — review carefully before posting.'
          : 'Document extracted successfully. Please verify every field before posting to ERP.',
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to process document.');
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  }

  async function handleVerifyOrPost(targetModule: 'verify-only' | 'accounts') {
    if (!selected) return;
    setError('');
    setSuccess('');
    const res = await authFetch(`/api/ocr/${selected.id}/post`, {
      method: 'POST',
      body: JSON.stringify({
        ...editForm,
        targetModule,
      }),
    });
    const json = await res.json();
    if (!res.ok) {
      setError(json.error || 'Failed to save verification.');
      return;
    }
    setSuccess(
      targetModule === 'accounts'
        ? `Verified and posted to Accounts (${json.postedRefId}).`
        : 'Document marked as verified.',
    );
    await load();
  }

  async function confirmDeleteDoc() {
    if (!deleteTarget) return;
    setDeleting(true);
    setError('');
    setSuccess('');
    try {
      const res = await authFetch(`/api/ocr/${deleteTarget.id}`, { method: 'DELETE' });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(json.error || 'Failed to delete document.');
        return;
      }
      if (selected?.id === deleteTarget.id) setSelected(null);
      const removedName = deleteTarget.fileName;
      setDeleteTarget(null);
      setSuccess(`Deleted document "${removedName}".`);
      await load();
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="AI OCR Document Verification"
        subtitle="Upload supplier invoices, POs, fabric bills, delivery challans, or packing lists for automated extraction. Unverified documents are never auto-posted."
      />

      {canCreate && (
        <div className="bg-white border border-slate-200 rounded-lg p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-3">
            <select value={docType} onChange={(e) => setDocType(e.target.value)} className={`${selectClass} w-52`}>
              {OCR_DOC_TYPES.map((t) => <option key={t}>{t}</option>)}
            </select>
            <span className="text-xs text-slate-500">Supports PDF, JPG, PNG</span>
          </div>
          <label className={uploading ? `${btnTeal} opacity-60 pointer-events-none` : btnTeal}>
            {uploading ? <Loader2 className="w-4 h-4 animate-spin" /> : <UploadCloud className="w-4 h-4" />}
            <span>{uploading ? 'Extracting fields...' : 'Upload & extract document'}</span>
            <input
              type="file"
              accept=".pdf,image/png,image/jpeg,image/webp"
              onChange={handleFileUpload}
              className="hidden"
            />
          </label>
        </div>
      )}

      {error && <div className="p-3 rounded-md bg-rose-50 border border-rose-200 text-xs text-rose-800">{error}</div>}
      {success && <div className="p-3 rounded-md bg-emerald-50 border border-emerald-200 text-xs text-emerald-800">{success}</div>}

      <div className="grid lg:grid-cols-12 gap-5">
        {/* Document Queue */}
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 text-xs font-semibold text-[#0F223D]">
            Uploaded Documents ({docs.length})
          </div>
          <div className="divide-y divide-slate-100 max-h-[540px] overflow-y-auto">
            {docs.length === 0 && (
              <div className="p-8 text-center text-xs text-slate-500">
                No documents uploaded yet. Upload a supplier invoice or fabric bill above to run Gemini OCR.
              </div>
            )}
            {docs.map((d) => (
              <div
                key={d.id}
                className={`w-full text-left px-4 py-3 hover:bg-slate-50 transition-colors ${
                  selected?.id === d.id ? 'bg-teal-50/70' : ''
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => selectDoc(d)}
                    className="font-medium text-xs text-[#0F223D] truncate flex items-center gap-1.5 cursor-pointer text-left flex-1 min-w-0"
                  >
                    <FileText className="w-3.5 h-3.5 shrink-0 text-slate-400" />
                    <span className="truncate">{d.fileName}</span>
                  </button>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <StatusText status={d.status} />
                    <button
                      type="button"
                      onClick={() => selectDoc(d)}
                      title={`View ${d.fileName}`}
                      aria-label={`View ${d.fileName}`}
                      className="p-1 rounded border border-slate-200 text-[#0F766E] hover:bg-teal-50 cursor-pointer"
                    >
                      <Eye className="w-3 h-3" />
                    </button>
                    {canDelete && (
                      <button
                        type="button"
                        onClick={() => setDeleteTarget(d)}
                        title={`Delete ${d.fileName}`}
                        aria-label={`Delete ${d.fileName}`}
                        className="p-1 rounded border border-slate-200 text-rose-600 hover:bg-rose-50 cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                </div>
                <div className="mt-1 flex items-center justify-between text-[11px] text-slate-500">
                  <span>{d.supplierName || d.docType} · {d.invoiceNumber || 'No Inv #'}</span>
                  <span className="font-mono">{d.confidenceScore}% conf</span>
                </div>
                <div className="mt-0.5 text-[11px] font-mono text-slate-700">
                  {formatCurrency(d.totalAmount, d.currency)}
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Review & Verify Pane */}
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-lg p-5">
          {!selected ? (
            <div className="py-16 text-center text-xs text-slate-500">
              Select a document from the queue to inspect extracted fields, make corrections, and approve posting.
            </div>
          ) : (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-200">
                <div>
                  <h2 className="font-display text-sm font-semibold text-[#0F223D]">{selected.fileName}</h2>
                  <div className="text-xs text-slate-500">
                    {selected.docType} · Confidence {selected.confidenceScore}% · Uploaded by {selected.uploadedBy}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <StatusText status={selected.status} />
                  {canDelete && (
                    <button
                      type="button"
                      onClick={() => setDeleteTarget(selected)}
                      title={`Delete ${selected.fileName}`}
                      aria-label={`Delete ${selected.fileName}`}
                      className="p-1.5 rounded-md border border-slate-200 text-rose-600 hover:bg-rose-50 hover:border-rose-300 transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>

              {editForm.warnings.length > 0 && (
                <div className="p-3 rounded-md bg-amber-50 border border-amber-200 text-xs text-amber-800 space-y-1">
                  {editForm.warnings.map((w, idx) => (
                    <div key={idx} className="flex items-start gap-1.5">
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                      <span>{w}</span>
                    </div>
                  ))}
                </div>
              )}

              <div className="grid sm:grid-cols-2 gap-3.5">
                <FormField label="Supplier Name">
                  <input className={inputClass} value={editForm.supplierName} onChange={(e) => setEditForm({ ...editForm, supplierName: e.target.value })} disabled={selected.status === 'Posted'} />
                </FormField>
                <FormField label="Invoice Number">
                  <input className={inputClass} value={editForm.invoiceNumber} onChange={(e) => setEditForm({ ...editForm, invoiceNumber: e.target.value })} disabled={selected.status === 'Posted'} />
                </FormField>
                <FormField label="Invoice Date">
                  <input type="date" className={inputClass} value={editForm.invoiceDate} onChange={(e) => setEditForm({ ...editForm, invoiceDate: e.target.value })} disabled={selected.status === 'Posted'} />
                </FormField>
                <FormField label="Currency">
                  <input className={inputClass} value={editForm.currency} onChange={(e) => setEditForm({ ...editForm, currency: e.target.value })} disabled={selected.status === 'Posted'} />
                </FormField>
                <FormField label="Tax Amount">
                  <input type="number" step="0.01" className={inputClass} value={editForm.taxAmount} onChange={(e) => setEditForm({ ...editForm, taxAmount: Number(e.target.value) })} disabled={selected.status === 'Posted'} />
                </FormField>
                <FormField label="Total Amount">
                  <input type="number" step="0.01" className={inputClass} value={editForm.totalAmount} onChange={(e) => setEditForm({ ...editForm, totalAmount: Number(e.target.value) })} disabled={selected.status === 'Posted'} />
                </FormField>
              </div>

              {editForm.items.length > 0 && (
                <div>
                  <div className="text-xs font-semibold text-[#0F223D] mb-2">Extracted Line Items</div>
                  <div className="border border-slate-200 rounded-md overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
                        <tr>
                          <th className="px-3 py-1.5 text-left">Description</th>
                          <th className="px-3 py-1.5 text-right">Qty</th>
                          <th className="px-3 py-1.5 text-right">Rate</th>
                          <th className="px-3 py-1.5 text-right">Amount</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {editForm.items.map((it, i) => (
                          <tr key={i}>
                            <td className="px-3 py-1.5">{it.description} {it.itemCode ? `(${it.itemCode})` : ''}</td>
                            <td className="px-3 py-1.5 text-right font-mono">{it.qty} {it.unit}</td>
                            <td className="px-3 py-1.5 text-right font-mono">{it.unitPrice}</td>
                            <td className="px-3 py-1.5 text-right font-mono font-medium">{it.amount}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {selected.status !== 'Posted' && canApprove && (
                <>
                  <FormField label="Audit / Correction Note">
                    <input className={inputClass} value={editForm.correctionNote} onChange={(e) => setEditForm({ ...editForm, correctionNote: e.target.value })} placeholder="Document any manual verification changes..." />
                  </FormField>
                  <div className="flex flex-wrap justify-end gap-2 pt-2">
                    <button type="button" onClick={() => handleVerifyOrPost('verify-only')} className={btnSecondary}>
                      <CheckCircle2 className="w-3.5 h-3.5" /> Save as verified
                    </button>
                    <button type="button" onClick={() => handleVerifyOrPost('accounts')} className={btnPrimary}>
                      Verify & post supplier bill to Accounts
                    </button>
                  </div>
                </>
              )}

              {selected.status === 'Posted' && (
                <div className="p-3 rounded-md bg-emerald-50 border border-emerald-200 text-xs text-emerald-800">
                  Posted to {selected.postedModule} · Reference: <span className="font-mono font-semibold">{selected.postedRefId}</span>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      <ConfirmDeleteModal
        open={Boolean(deleteTarget)}
        title="Delete OCR Document"
        entityLabel={
          <>
            document <span className="font-semibold text-[#0F223D]">{deleteTarget?.fileName}</span>
          </>
        }
        hint="Any records already posted to Orders, Buyers, or Accounts will remain intact."
        buttonLabel="Delete document"
        busy={deleting}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => void confirmDeleteDoc()}
      />
    </div>
  );
}

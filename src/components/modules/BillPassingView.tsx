import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  BookOpen,
  CheckCircle2,
  Download,
  Eye,
  FileBarChart2,
  FileCheck2,
  FileSpreadsheet,
  FileText,
  IndianRupee,
  Link2,
  Loader2,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Settings,
  ShieldAlert,
  Sparkles,
  Trash2,
  UploadCloud,
  Wallet,
  XCircle,
} from 'lucide-react';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { authFetch } from '../../lib/firebase.ts';
import { exportToCsv } from '../../lib/export-utils.ts';
import {
  btnPrimary,
  btnSecondary,
  btnTeal,
  FormField,
  inputClass,
  KpiCard,
  PageHeader,
  selectClass,
  StatusText,
  textareaClass,
} from '../ui/Primitives.tsx';

type TabKey = 'dashboard' | 'upload' | 'detail' | 'exceptions' | 'masters' | 'journals' | 'reports';

const BILL_STATUS_OPTIONS = [
  'Uploaded',
  'Extracted',
  'Purchase Verified',
  'PO Matched',
  'GRN Verified',
  'Budget Checked',
  'Accounts Verified',
  'Pending MD Approval',
  'Approved',
  'Bill Passed',
  'Returned',
  'Rejected',
  'Partially Paid',
  'Paid',
  'Duplicate Blocked',
];

const ACCOUNT_TYPES = [
  'Direct Expense',
  'Indirect Expense',
  'Inventory',
  'Fixed Asset',
  'Operating Expense',
];

const BUDGET_CATEGORIES = [
  'Fabric',
  'Yarn',
  'Knitting',
  'Dyeing',
  'Printing',
  'Embroidery',
  'Accessories',
  'Labels',
  'Packing Materials',
  'Cartons',
  'Transport',
  'Job Work',
  'Maintenance',
  'Machinery',
  'Administration',
  'Other Expenses',
];

const REPORT_DEFS = [
  { key: 'supplier-purchase', label: '1. Supplier-wise Purchase Report' },
  { key: 'po-billing', label: '2. PO vs Invoice Billing Report' },
  { key: 'budget-vs-actual', label: '3. Budget vs Actual Report' },
  { key: 'dept-purchase', label: '4. Department-wise Purchase Report' },
  { key: 'monthly-purchase', label: '5. Monthly Purchase Report' },
  { key: 'pending-bills', label: '6. Pending Bill Passing Report' },
  { key: 'supplier-outstanding', label: '7. Supplier Outstanding Report' },
  { key: 'gst-purchase', label: '8. GST Purchase Register' },
  { key: 'purchase-ledger', label: '9. Purchase Ledger Report' },
  { key: 'direct-indirect', label: '10. Direct vs Indirect Expense Report' },
  { key: 'pnl-classification', label: '11. P&L Expense Classification Report' },
  { key: 'mismatch', label: '12. PO / GRN / Invoice Mismatch Report' },
  { key: 'payment-due', label: '13. Payment Due Schedule Report' },
  { key: 'supplier-history', label: '14. Supplier Bill History Report' },
];

function fmtInr(v: number | undefined | null): string {
  const n = Number(v ?? 0);
  return `₹${(Number.isFinite(n) ? n : 0).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function fmtDateTime(v: string | Date | undefined | null): string {
  if (!v) return '—';
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return String(v);
  return d.toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });
}

interface BillListItem {
  id: number;
  billNumber: string;
  fileName: string;
  supplierId: number | null;
  supplierName: string;
  supplierGstin: string;
  invoiceNumber: string;
  invoiceDate: string;
  dueDate: string;
  taxableAmount: number;
  cgstAmount: number;
  sgstAmount: number;
  igstAmount: number;
  totalInvoiceAmount: number;
  netPayableAmount: number;
  paidAmount: number;
  outstandingAmount: number;
  status: string;
  extractionStatus: string;
  confidenceScore: number;
  poMatchStatus: string;
  grnMatchStatus: string;
  budgetStatus: string;
  budgetCategory: string;
  department: string;
  accountClassification: string;
  isPostedToAccounts: boolean;
  duplicateOfBillId: number | null;
  openExceptionsCount: number;
  linkedPoNumbers: string[];
  createdByUsername: string;
}

interface RefData {
  suppliers: Array<{
    id: number;
    supplierCode: string;
    companyName: string;
    category: string;
    gstNumber: string;
    paymentTerms: string;
    city: string;
  }>;
  purchaseOrders: Array<{
    id: number;
    poNumber: string;
    supplierId: number;
    orderId: number | null;
    department: string;
    category: string;
    totalAmount: number;
    status: string;
  }>;
  orders: Array<{ id: number; orderNo: string; styleNumber: string; buyerId: number }>;
  ledgerMappings: Array<Record<string, any>>;
  approvalRules: Array<Record<string, any>>;
}

interface BillDetailPayload {
  bill: Record<string, any>;
  order: Record<string, any> | null;
  lines: Array<Record<string, any>>;
  poLinks: Array<Record<string, any>>;
  grns: Array<Record<string, any>>;
  exceptions: Array<Record<string, any>>;
  approvals: Array<Record<string, any>>;
  payments: Array<Record<string, any>>;
  journals: Array<Record<string, any>>;
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const res = String(reader.result || '');
      const idx = res.indexOf(',');
      resolve(idx >= 0 ? res.slice(idx + 1) : res);
    };
    reader.onerror = () => reject(new Error('Failed to read selected file.'));
    reader.readAsDataURL(file);
  });
}

export function BillPassingView({
  canCreate,
  canEdit,
  canApprove,
  userRole,
  currentUsername,
}: {
  canCreate: boolean;
  canEdit: boolean;
  canApprove: boolean;
  userRole: string;
  currentUsername: string;
}) {
  const isMd = userRole === 'Managing Director';
  const [tab, setTab] = useState<TabKey>('dashboard');
  const [notice, setNotice] = useState<{ tone: 'ok' | 'err'; text: string } | null>(null);
  const [loading, setLoading] = useState(false);

  // Dashboard state
  const [kpis, setKpis] = useState<Record<string, number>>({});
  const [bills, setBills] = useState<BillListItem[]>([]);
  const [refData, setRefData] = useState<RefData>({
    suppliers: [],
    purchaseOrders: [],
    orders: [],
    ledgerMappings: [],
    approvalRules: [],
  });
  const [filters, setFilters] = useState({
    search: '',
    supplier: '',
    status: '',
    department: '',
    poNumber: '',
    dateFrom: '',
    dateTo: '',
  });

  // Upload state
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [uploadOrderId, setUploadOrderId] = useState('');
  const [uploadPoIds, setUploadPoIds] = useState<number[]>([]);
  const [skipAiExtract, setSkipAiExtract] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [manualMode, setManualMode] = useState(false);
  const [manualForm, setManualForm] = useState({
    supplierId: '',
    supplierName: '',
    supplierGstin: '',
    invoiceNumber: '',
    invoiceDate: new Date().toISOString().slice(0, 10),
    paymentTerms: 'Net 30',
    budgetCategory: 'Fabric',
    orderId: '',
    isServiceBill: false,
    cgstAmount: '0',
    sgstAmount: '0',
    igstAmount: '0',
    freightAmount: '0',
    roundOff: '0',
    remarks: '',
    lines: [{ itemCode: '', description: '', hsnSac: '6006', qty: '100', uom: 'kg', rate: '300', discount: '0' }],
  });

  // Detail state
  const [selectedBillId, setSelectedBillId] = useState<number | null>(null);
  const [detail, setDetail] = useState<BillDetailPayload | null>(null);
  const [editDraft, setEditDraft] = useState<Record<string, any> | null>(null);
  const [editLines, setEditLines] = useState<Array<Record<string, any>>>([]);
  const [showDocViewer, setShowDocViewer] = useState(true);
  const [fileBlobUrl, setFileBlobUrl] = useState<string | null>(null);
  const [workflowComment, setWorkflowComment] = useState('');
  const [saving, setSaving] = useState(false);
  const [matchPoIds, setMatchPoIds] = useState<number[]>([]);
  const [exComments, setExComments] = useState<Record<number, string>>({});
  const [payForm, setPayForm] = useState({
    paymentType: 'Payment' as 'Payment' | 'Advance Adjustment' | 'Credit Note' | 'Debit Note',
    paymentDate: new Date().toISOString().slice(0, 10),
    amount: '',
    paymentMode: 'NEFT / RTGS',
    referenceNo: '',
    bankAccount: 'HDFC Current Account - Main',
    notes: '',
  });

  // Exceptions queue state
  const [exceptionsQueue, setExceptionsQueue] = useState<Array<Record<string, any>>>([]);
  const [exStatusFilter, setExStatusFilter] = useState('Open');

  // Masters state
  const [mappingEditId, setMappingEditId] = useState<number | null>(null);
  const [mappingDraft, setMappingDraft] = useState<Record<string, any>>({
    categoryKey: '',
    budgetHead: '',
    itemPattern: '',
    purchaseLedger: '',
    inventoryLedger: '',
    expenseLedger: '',
    inputGstLedger: 'Input GST Receivable',
    payableLedger: 'Sundry Creditors - Suppliers',
    accountType: 'Direct Expense',
    pnlGroup: 'Direct Manufacturing Cost',
    costCentre: 'Production',
    department: 'General',
    requiresGrn: true,
    defaultHsnSac: '',
    defaultGstPct: 5,
  });

  // Journals state
  const [journals, setJournals] = useState<Array<Record<string, any>>>([]);

  // Reports state
  const [activeReportKey, setActiveReportKey] = useState('supplier-purchase');
  const [reportData, setReportData] = useState<{ title: string; generatedAt: string; rows: Array<Record<string, unknown>> } | null>(null);

  const flash = useCallback((tone: 'ok' | 'err', text: string) => {
    setNotice({ tone, text });
    if (tone === 'ok') {
      setTimeout(() => setNotice((prev) => (prev?.text === text ? null : prev)), 5000);
    }
  }, []);

  const loadRefData = useCallback(async () => {
    try {
      const res = await authFetch('/api/bill-passing/reference-data');
      if (res.ok) {
        setRefData(await res.json());
      }
    } catch {
      // handled silently
    }
  }, []);

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      Object.entries(filters).forEach(([k, v]) => {
        if (v.trim()) qs.set(k, v.trim());
      });
      const res = await authFetch(`/api/bill-passing/dashboard?${qs.toString()}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to load dashboard.');
      setKpis(data.kpis || {});
      setBills(data.bills || []);
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Failed to load bill passing dashboard.');
    } finally {
      setLoading(false);
    }
  }, [filters, flash]);

  const loadExceptions = useCallback(async () => {
    try {
      const res = await authFetch(`/api/bill-passing/exceptions?status=${encodeURIComponent(exStatusFilter)}`);
      const data = await res.json();
      if (res.ok) setExceptionsQueue(data.exceptions || []);
    } catch {
      // silent
    }
  }, [exStatusFilter]);

  const loadJournals = useCallback(async () => {
    try {
      const res = await authFetch('/api/bill-passing/journals');
      const data = await res.json();
      if (res.ok) setJournals(data.journals || []);
    } catch {
      // silent
    }
  }, []);

  const loadReport = useCallback(async (key: string) => {
    setLoading(true);
    try {
      const res = await authFetch(`/api/bill-passing/reports/${encodeURIComponent(key)}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to load report.');
      setReportData({ title: data.title, generatedAt: data.generatedAt, rows: data.rows || [] });
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Failed to load report.');
    } finally {
      setLoading(false);
    }
  }, [flash]);

  const hydrateDetail = useCallback((payload: BillDetailPayload) => {
    setDetail(payload);
    setEditDraft({ ...payload.bill });
    setEditLines(payload.lines.map((l) => ({ ...l })));
    setMatchPoIds(payload.poLinks.map((p) => Number(p.poId)));
    setPayForm((prev) => ({
      ...prev,
      amount: payload.bill.outstandingAmount > 0 ? String(payload.bill.outstandingAmount) : '',
    }));
  }, []);

  const openBillDetail = useCallback(
    async (billId: number) => {
      setSelectedBillId(billId);
      setTab('detail');
      setLoading(true);
      try {
        const res = await authFetch(`/api/bill-passing/bills/${billId}`);
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Failed to load bill details.');
        hydrateDetail(data);
      } catch (err) {
        flash('err', err instanceof Error ? err.message : 'Failed to load bill details.');
      } finally {
        setLoading(false);
      }
    },
    [hydrateDetail, flash],
  );

  // Safely fetch binary PDF/image preview via authFetch -> Object URL
  useEffect(() => {
    let activeUrl: string | null = null;
    if (tab === 'detail' && selectedBillId && detail?.bill?.hasFile) {
      (async () => {
        try {
          const res = await authFetch(`/api/bill-passing/bills/${selectedBillId}/file`);
          if (!res.ok) return;
          const blob = await res.blob();
          activeUrl = URL.createObjectURL(blob);
          setFileBlobUrl(activeUrl);
        } catch {
          setFileBlobUrl(null);
        }
      })();
    } else {
      setFileBlobUrl(null);
    }
    return () => {
      if (activeUrl) URL.revokeObjectURL(activeUrl);
    };
  }, [tab, selectedBillId, detail?.bill?.hasFile]);

  useEffect(() => {
    void loadRefData();
    void loadDashboard();
  }, [loadRefData, loadDashboard]);

  useEffect(() => {
    if (tab === 'exceptions') void loadExceptions();
    if (tab === 'journals') void loadJournals();
    if (tab === 'reports') void loadReport(activeReportKey);
  }, [tab, loadExceptions, loadJournals, loadReport, activeReportKey]);

  const unclearSet = useMemo(() => {
    const arr = Array.isArray(detail?.bill?.unclearFields) ? detail?.bill?.unclearFields : [];
    return new Set<string>(arr.map(String));
  }, [detail?.bill?.unclearFields]);

  const handleUploadBill = async () => {
    if (!selectedFile) {
      flash('err', 'Please select a PDF, JPG, or PNG supplier invoice.');
      return;
    }
    if (selectedFile.size > 10 * 1024 * 1024) {
      flash('err', 'File size exceeds 10 MB limit.');
      return;
    }
    setUploading(true);
    try {
      const base64Data = await fileToBase64(selectedFile);
      const res = await authFetch('/api/bill-passing/bills/upload', {
        method: 'POST',
        body: JSON.stringify({
          fileName: selectedFile.name,
          mimeType: selectedFile.type || 'application/pdf',
          base64Data,
          orderId: uploadOrderId ? Number(uploadOrderId) : null,
          poIds: uploadPoIds.length > 0 ? uploadPoIds : undefined,
          skipAi: skipAiExtract,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Upload failed.');
      setSelectedFile(null);
      setUploadPoIds([]);
      setSelectedBillId(data.bill.id);
      hydrateDetail(data);
      setTab('detail');
      void loadDashboard();
      if (data.extractionError) {
        flash('err', `Uploaded ${data.bill.billNumber}, but AI extraction failed: ${data.extractionError}`);
      } else {
        flash('ok', `Uploaded & extracted ${data.bill.billNumber}. Review all highlighted fields before approving.`);
      }
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Failed to upload invoice.');
    } finally {
      setUploading(false);
    }
  };

  const handleCreateManualBill = async () => {
    setUploading(true);
    try {
      const lines = manualForm.lines
        .filter((l) => l.description.trim())
        .map((l) => ({
          itemCode: l.itemCode,
          description: l.description,
          hsnSac: l.hsnSac,
          qty: Number(l.qty) || 0,
          uom: l.uom,
          rate: Number(l.rate) || 0,
          discount: Number(l.discount) || 0,
        }));
      const res = await authFetch('/api/bill-passing/bills', {
        method: 'POST',
        body: JSON.stringify({
          supplierId: manualForm.supplierId ? Number(manualForm.supplierId) : null,
          supplierName: manualForm.supplierName,
          supplierGstin: manualForm.supplierGstin,
          invoiceNumber: manualForm.invoiceNumber,
          invoiceDate: manualForm.invoiceDate,
          paymentTerms: manualForm.paymentTerms,
          budgetCategory: manualForm.budgetCategory,
          orderId: manualForm.orderId ? Number(manualForm.orderId) : null,
          isServiceBill: manualForm.isServiceBill,
          poIds: uploadPoIds.length > 0 ? uploadPoIds : undefined,
          cgstAmount: Number(manualForm.cgstAmount) || 0,
          sgstAmount: Number(manualForm.sgstAmount) || 0,
          igstAmount: Number(manualForm.igstAmount) || 0,
          freightAmount: Number(manualForm.freightAmount) || 0,
          roundOff: Number(manualForm.roundOff) || 0,
          remarks: manualForm.remarks,
          lines,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to create bill.');
      setSelectedBillId(data.bill.id);
      hydrateDetail(data);
      setTab('detail');
      void loadDashboard();
      flash('ok', `Created supplier bill ${data.bill.billNumber} and ran 3-way match.`);
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Failed to create supplier bill.');
    } finally {
      setUploading(false);
    }
  };

  const handleSaveBillChanges = async (preserveManualLedger = false) => {
    if (!editDraft || !selectedBillId) return;
    setSaving(true);
    try {
      const res = await authFetch(`/api/bill-passing/bills/${selectedBillId}`, {
        method: 'PUT',
        body: JSON.stringify({
          ...editDraft,
          expectedVersion: detail?.bill?.version,
          lines: editLines,
          preserveManualLedger,
          clearUnclearFields: true,
          auditComment: workflowComment.trim() || 'Saved verified invoice details & re-ran 3-way match.',
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to save changes.');
      hydrateDetail(data);
      void loadDashboard();
      flash('ok', 'Bill updated and 3-way verification refreshed.');
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Failed to update bill.');
    } finally {
      setSaving(false);
    }
  };

  const handleReExtract = async () => {
    if (!selectedBillId) return;
    setSaving(true);
    try {
      const res = await authFetch(`/api/bill-passing/bills/${selectedBillId}/re-extract`, { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Re-extraction failed.');
      hydrateDetail(data);
      flash('ok', 'Re-extracted invoice data from uploaded document.');
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Re-extraction failed.');
    } finally {
      setSaving(false);
    }
  };

  const handleApplyPoMatch = async () => {
    if (!selectedBillId) return;
    setSaving(true);
    try {
      const res = await authFetch(`/api/bill-passing/bills/${selectedBillId}/match`, {
        method: 'POST',
        body: JSON.stringify({
          poIds: matchPoIds,
          orderId: editDraft?.orderId ? Number(editDraft.orderId) : null,
          isServiceBill: Boolean(editDraft?.isServiceBill),
          requiresGrn: Boolean(editDraft?.requiresGrn),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'PO matching failed.');
      hydrateDetail(data);
      void loadDashboard();
      flash('ok', 'PO / GRN / Budget 3-way match recalculated.');
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'PO matching failed.');
    } finally {
      setSaving(false);
    }
  };

  const handleWorkflowAction = async (action: string) => {
    if (!selectedBillId) return;
    setSaving(true);
    try {
      const res = await authFetch(`/api/bill-passing/bills/${selectedBillId}/workflow`, {
        method: 'POST',
        body: JSON.stringify({ action, comments: workflowComment.trim() }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Workflow action failed.');
      setWorkflowComment('');
      hydrateDetail(data);
      void loadDashboard();
      flash(
        'ok',
        action === 'pass_bill'
          ? `Bill passed & posted balanced journal ${data.posted?.journal?.voucherNo ?? ''}!`
          : `Status updated to ${data.bill.status}.`,
      );
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Workflow action failed.');
    } finally {
      setSaving(false);
    }
  };

  const handleResolveException = async (exId: number, status: 'Resolved' | 'Approved Override') => {
    if (!selectedBillId) return;
    const comments = (exComments[exId] || '').trim();
    if (!comments) {
      flash('err', 'Please enter resolution / override comments before submitting.');
      return;
    }
    setSaving(true);
    try {
      const res = await authFetch(`/api/bill-passing/bills/${selectedBillId}/exceptions/${exId}/resolve`, {
        method: 'POST',
        body: JSON.stringify({ status, comments }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to resolve exception.');
      hydrateDetail(data);
      void loadDashboard();
      flash('ok', `Exception marked as ${status}.`);
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Failed to resolve exception.');
    } finally {
      setSaving(false);
    }
  };

  const handleRecordPayment = async () => {
    if (!selectedBillId) return;
    setSaving(true);
    try {
      const res = await authFetch(`/api/bill-passing/bills/${selectedBillId}/payments`, {
        method: 'POST',
        body: JSON.stringify({
          ...payForm,
          amount: Number(payForm.amount),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to record payment.');
      hydrateDetail(data);
      setPayForm((p) => ({ ...p, referenceNo: '', notes: '' }));
      void loadDashboard();
      flash('ok', `${payForm.paymentType} recorded. Outstanding: ${fmtInr(data.bill.outstandingAmount)}.`);
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Failed to record payment.');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveLedgerMapping = async () => {
    setSaving(true);
    try {
      const url = mappingEditId
        ? `/api/bill-passing/ledger-mappings/${mappingEditId}`
        : '/api/bill-passing/ledger-mappings';
      const res = await authFetch(url, {
        method: mappingEditId ? 'PUT' : 'POST',
        body: JSON.stringify(mappingDraft),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to save ledger mapping.');
      setMappingEditId(null);
      setMappingDraft({
        categoryKey: '',
        budgetHead: '',
        itemPattern: '',
        purchaseLedger: '',
        inventoryLedger: '',
        expenseLedger: '',
        inputGstLedger: 'Input GST Receivable',
        payableLedger: 'Sundry Creditors - Suppliers',
        accountType: 'Direct Expense',
        pnlGroup: 'Direct Manufacturing Cost',
        costCentre: 'Production',
        department: 'General',
        requiresGrn: true,
        defaultHsnSac: '',
        defaultGstPct: 5,
      });
      void loadRefData();
      flash('ok', 'Ledger mapping saved.');
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Failed to save ledger mapping.');
    } finally {
      setSaving(false);
    }
  };

  const handleUpdateApprovalRule = async (rule: Record<string, any>) => {
    setSaving(true);
    try {
      const res = await authFetch(`/api/bill-passing/approval-rules/${rule.id}`, {
        method: 'PUT',
        body: JSON.stringify(rule),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to update approval rule.');
      void loadRefData();
      flash('ok', `Updated rule: ${rule.stepName}`);
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Failed to update approval rule.');
    } finally {
      setSaving(false);
    }
  };

  const handleExportReportPdf = () => {
    if (!reportData || !reportData.rows.length) return;
    const doc = new jsPDF({ orientation: 'landscape' });
    doc.setFontSize(14);
    doc.text(`Ayngaran Apparels — ${reportData.title}`, 14, 15);
    doc.setFontSize(9);
    doc.text(`Generated: ${fmtDateTime(reportData.generatedAt)}`, 14, 21);
    const headers = Object.keys(reportData.rows[0]);
    const body = reportData.rows.map((r) => headers.map((h) => String(r[h] ?? '')));
    autoTable(doc, {
      startY: 26,
      head: [headers],
      body,
      styles: { fontSize: 7.5 },
      headStyles: { fillColor: [15, 34, 61] },
    });
    doc.save(`ayngaran_${activeReportKey}.pdf`);
  };

  const unclearHighlight = (fieldKey: string) =>
    unclearSet.has(fieldKey)
      ? 'border-amber-500 bg-amber-50 ring-1 ring-amber-400'
      : '';

  const navTabs: Array<{ key: TabKey; label: string; icon: React.FC<{ className?: string }> }> = [
    { key: 'dashboard', label: 'Dashboard', icon: Wallet },
    { key: 'upload', label: 'Upload Bill', icon: UploadCloud },
    ...(selectedBillId ? [{ key: 'detail' as TabKey, label: `Bill ${detail?.bill?.billNumber ?? ''}`, icon: FileCheck2 }] : []),
    { key: 'exceptions', label: `Exceptions${kpis.openExceptionsCount ? ` (${kpis.openExceptionsCount})` : ''}`, icon: AlertTriangle },
    { key: 'journals', label: 'Journals (DR/CR)', icon: BookOpen },
    { key: 'masters', label: 'Ledger & Rules', icon: Settings },
    { key: 'reports', label: 'Reports (14)', icon: FileBarChart2 },
  ];

  const isLocked = Boolean(detail?.bill?.isPostedToAccounts);

  return (
    <div className="space-y-5">
      <PageHeader
        title="Smart Purchase Bill Automation & Bill Passing Portal"
        subtitle="Integrated AI OCR extraction, PO/GRN 3-way matching, budget verification, ledger & P&L classification, balanced journal posting, and supplier AP payments."
        actions={
          <>
            <button type="button" onClick={() => void loadDashboard()} className={btnSecondary}>
              <RefreshCw className="w-3.5 h-3.5" /> Refresh
            </button>
            {canCreate && (
              <button type="button" onClick={() => setTab('upload')} className={btnTeal}>
                <UploadCloud className="w-3.5 h-3.5" /> Upload Supplier Bill
              </button>
            )}
          </>
        }
      />

      {notice && (
        <div
          className={`flex items-center justify-between gap-3 px-4 py-2.5 rounded-lg border text-sm ${
            notice.tone === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
        >
          <span className="flex items-center gap-2">
            {notice.tone === 'ok' ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <XCircle className="w-4 h-4 shrink-0" />}
            {notice.text}
          </span>
          <button type="button" onClick={() => setNotice(null)} className="text-xs underline cursor-pointer">
            Dismiss
          </button>
        </div>
      )}

      {/* Navigation Tabs */}
      <div className="flex flex-wrap gap-1 border-b border-slate-200">
        {navTabs.map((t) => {
          const Icon = t.icon;
          const active = tab === t.key;
          return (
            <button
              key={t.key}
              type="button"
              onClick={() => setTab(t.key)}
              className={`inline-flex items-center gap-2 px-3.5 py-2.5 text-xs font-semibold border-b-2 transition-colors cursor-pointer whitespace-nowrap ${
                active
                  ? 'border-[#0F766E] text-[#0F766E] bg-teal-50/40'
                  : 'border-transparent text-slate-600 hover:text-[#0F223D] hover:bg-slate-50'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {t.label}
            </button>
          );
        })}
      </div>

      {/* ================= TAB: DASHBOARD ================= */}
      {tab === 'dashboard' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
            <KpiCard label="Total Bills Uploaded" value={kpis.totalBillsUploaded ?? 0} tone="navy" />
            <KpiCard label="Pending Verification" value={kpis.pendingVerification ?? 0} tone="amber" />
            <KpiCard label="Pending Approval" value={kpis.pendingApproval ?? 0} tone="amber" />
            <KpiCard label="Bills Passed / Posted" value={kpis.billPassedCount ?? 0} tone="teal" />
            <KpiCard label="Duplicate Alerts" value={kpis.duplicateAlerts ?? 0} tone={kpis.duplicateAlerts ? 'rose' : 'default'} />
            <KpiCard label="PO Mismatches / Missing" value={kpis.poMismatches ?? 0} tone={kpis.poMismatches ? 'rose' : 'default'} />
            <KpiCard label="GRN Mismatches / Missing" value={kpis.grnMismatches ?? 0} tone={kpis.grnMismatches ? 'rose' : 'default'} />
            <KpiCard label="Budget Overruns" value={kpis.budgetOverruns ?? 0} tone={kpis.budgetOverruns ? 'rose' : 'default'} />
            <KpiCard label="Approved Payable Value" value={fmtInr(kpis.approvedPayableValue)} tone="navy" />
            <KpiCard label="Outstanding Payable" value={fmtInr(kpis.outstandingPayable)} tone="rose" />
          </div>

          {/* Filters */}
          <div className="bg-white border border-slate-200 rounded-lg p-3.5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5">
            <div className="relative lg:col-span-2">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" />
              <input
                type="text"
                placeholder="Search bill #, invoice #, supplier, GSTIN, PO..."
                value={filters.search}
                onChange={(e) => setFilters((f) => ({ ...f, search: e.target.value }))}
                className={`${inputClass} pl-8`}
              />
            </div>
            <select
              value={filters.status}
              onChange={(e) => setFilters((f) => ({ ...f, status: e.target.value }))}
              className={selectClass}
            >
              <option value="">All Statuses</option>
              {BILL_STATUS_OPTIONS.map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
            <input
              type="text"
              placeholder="PO Number"
              value={filters.poNumber}
              onChange={(e) => setFilters((f) => ({ ...f, poNumber: e.target.value }))}
              className={inputClass}
            />
            <input
              type="date"
              value={filters.dateFrom}
              onChange={(e) => setFilters((f) => ({ ...f, dateFrom: e.target.value }))}
              className={inputClass}
            />
            <div className="flex gap-1.5">
              <input
                type="date"
                value={filters.dateTo}
                onChange={(e) => setFilters((f) => ({ ...f, dateTo: e.target.value }))}
                className={inputClass}
              />
              <button
                type="button"
                onClick={() =>
                  setFilters({ search: '', supplier: '', status: '', department: '', poNumber: '', dateFrom: '', dateTo: '' })
                }
                className={btnSecondary}
                title="Clear filters"
              >
                Clear
              </button>
            </div>
          </div>

          {/* Queue Table */}
          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                  <tr>
                    <th className="text-left px-3 py-2.5">Bill #</th>
                    <th className="text-left px-3 py-2.5">Supplier</th>
                    <th className="text-left px-3 py-2.5">Invoice # / Date</th>
                    <th className="text-left px-3 py-2.5">Linked PO(s)</th>
                    <th className="text-right px-3 py-2.5">Payable</th>
                    <th className="text-right px-3 py-2.5">Outstanding</th>
                    <th className="text-left px-3 py-2.5">PO Match</th>
                    <th className="text-left px-3 py-2.5">GRN</th>
                    <th className="text-left px-3 py-2.5">Budget</th>
                    <th className="text-left px-3 py-2.5">Status</th>
                    <th className="text-right px-3 py-2.5">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {loading && !bills.length ? (
                    <tr>
                      <td colSpan={11} className="py-10 text-center text-slate-400">
                        <Loader2 className="w-5 h-5 animate-spin inline mr-2" /> Loading supplier bills...
                      </td>
                    </tr>
                  ) : !bills.length ? (
                    <tr>
                      <td colSpan={11} className="py-12 text-center text-slate-500">
                        No supplier bills found. Click <strong>Upload Supplier Bill</strong> to process your first invoice.
                      </td>
                    </tr>
                  ) : (
                    bills.map((b) => (
                      <tr key={b.id} className="hover:bg-slate-50/80 transition-colors">
                        <td className="px-3 py-2.5 font-mono font-semibold text-[#0F223D] whitespace-nowrap">
                          {b.billNumber}
                          {b.openExceptionsCount > 0 && (
                            <span className="ml-1.5 text-[10px] font-bold text-rose-700" title="Open exceptions">
                              ({b.openExceptionsCount}!)
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-2.5">
                          <div className="font-medium text-slate-800 truncate max-w-[180px]">{b.supplierName || '—'}</div>
                          <div className="text-[11px] text-slate-400 font-mono">{b.budgetCategory}</div>
                        </td>
                        <td className="px-3 py-2.5 whitespace-nowrap">
                          <div className="font-mono text-slate-800">{b.invoiceNumber || 'Missing'}</div>
                          <div className="text-[11px] text-slate-400">{b.invoiceDate || '—'}</div>
                        </td>
                        <td className="px-3 py-2.5 font-mono text-[11px] text-slate-600">
                          {b.linkedPoNumbers?.length ? b.linkedPoNumbers.join(', ') : '—'}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums font-semibold text-slate-900">
                          {fmtInr(b.netPayableAmount)}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums text-rose-700">
                          {b.isPostedToAccounts ? fmtInr(b.outstandingAmount) : '—'}
                        </td>
                        <td className="px-3 py-2.5"><StatusText status={b.poMatchStatus} /></td>
                        <td className="px-3 py-2.5"><StatusText status={b.grnMatchStatus} /></td>
                        <td className="px-3 py-2.5"><StatusText status={b.budgetStatus} /></td>
                        <td className="px-3 py-2.5"><StatusText status={b.status} /></td>
                        <td className="px-3 py-2.5 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => void openBillDetail(b.id)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-slate-300 bg-white hover:border-[#0F766E] hover:text-[#0F766E] text-xs font-medium cursor-pointer"
                          >
                            <Eye className="w-3 h-3" /> Open
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ================= TAB: UPLOAD BILL ================= */}
      {tab === 'upload' && (
        <div className="space-y-4">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setManualMode(false)}
              className={!manualMode ? btnPrimary : btnSecondary}
            >
              <Sparkles className="w-3.5 h-3.5" /> AI Document Upload (PDF / JPG / PNG)
            </button>
            <button
              type="button"
              onClick={() => setManualMode(true)}
              className={manualMode ? btnPrimary : btnSecondary}
            >
              <Plus className="w-3.5 h-3.5" /> Direct Invoice Entry
            </button>
          </div>

          {!manualMode ? (
            <div className="bg-white border border-slate-200 rounded-lg p-6 max-w-3xl space-y-5">
              <div
                onClick={() => fileInputRef.current?.click()}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  const f = e.dataTransfer.files?.[0];
                  if (f) setSelectedFile(f);
                }}
                className="border-2 border-dashed border-slate-300 hover:border-[#0F766E] bg-slate-50/70 rounded-lg p-8 text-center cursor-pointer transition-colors"
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="application/pdf,image/jpeg,image/jpg,image/png,image/webp"
                  className="hidden"
                  onChange={(e) => setSelectedFile(e.target.files?.[0] ?? null)}
                />
                <UploadCloud className="w-10 h-10 text-[#0F766E] mx-auto mb-3" />
                {selectedFile ? (
                  <div>
                    <div className="text-sm font-semibold text-[#0F223D]">{selectedFile.name}</div>
                    <div className="text-xs text-slate-500 mt-1">
                      {(selectedFile.size / 1024).toFixed(1)} KB · {selectedFile.type || 'document'}
                    </div>
                  </div>
                ) : (
                  <div>
                    <div className="text-sm font-semibold text-[#0F223D]">
                      Drop supplier invoice here or click to browse
                    </div>
                    <div className="text-xs text-slate-500 mt-1">
                      Supports PDF (including multi-page), scanned invoices, JPG, PNG · Max 10 MB
                    </div>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <FormField label="Optional Order Link (for Budget Verification)">
                  <select
                    value={uploadOrderId}
                    onChange={(e) => setUploadOrderId(e.target.value)}
                    className={selectClass}
                  >
                    <option value="">Auto-detect from PO</option>
                    {refData.orders.map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.orderNo} — {o.styleNumber}
                      </option>
                    ))}
                  </select>
                </FormField>
                <FormField label="AI Extraction Mode">
                  <label className="flex items-center gap-2 text-xs text-slate-700 h-9 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={skipAiExtract}
                      onChange={(e) => setSkipAiExtract(e.target.checked)}
                    />
                    Skip AI extraction (attach file only for manual confirmation)
                  </label>
                </FormField>
              </div>

              <div className="space-y-1.5">
                <div className="text-xs font-medium text-slate-600">
                  Optional PO Pre-Selection (supports linking 1 invoice to multiple POs)
                </div>
                <div className="max-h-40 overflow-y-auto border border-slate-200 rounded-md p-2 grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                  {refData.purchaseOrders.slice(0, 40).map((po) => (
                    <label key={po.id} className="flex items-center gap-2 text-xs px-2 py-1 rounded hover:bg-slate-50 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={uploadPoIds.includes(po.id)}
                        onChange={(e) =>
                          setUploadPoIds((prev) =>
                            e.target.checked ? [...prev, po.id] : prev.filter((id) => id !== po.id),
                          )
                        }
                      />
                      <span className="font-mono font-semibold">{po.poNumber}</span>
                      <span className="text-slate-500 truncate">{po.department} · {fmtInr(po.totalAmount)}</span>
                    </label>
                  ))}
                </div>
              </div>

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={handleUploadBill}
                  disabled={!selectedFile || uploading}
                  className={btnTeal}
                >
                  {uploading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
                  {uploading ? 'Uploading & Extracting...' : 'Upload, Extract & Auto-Match'}
                </button>
              </div>
            </div>
          ) : (
            <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <FormField label="Supplier">
                  <select
                    value={manualForm.supplierId}
                    onChange={(e) => {
                      const s = refData.suppliers.find((x) => String(x.id) === e.target.value);
                      setManualForm((f) => ({
                        ...f,
                        supplierId: e.target.value,
                        supplierName: s?.companyName ?? f.supplierName,
                        supplierGstin: s?.gstNumber ?? f.supplierGstin,
                        paymentTerms: s?.paymentTerms ?? f.paymentTerms,
                      }));
                    }}
                    className={selectClass}
                  >
                    <option value="">Select supplier...</option>
                    {refData.suppliers.map((s) => (
                      <option key={s.id} value={s.id}>{s.companyName}</option>
                    ))}
                  </select>
                </FormField>
                <FormField label="Invoice Number" required>
                  <input
                    value={manualForm.invoiceNumber}
                    onChange={(e) => setManualForm((f) => ({ ...f, invoiceNumber: e.target.value }))}
                    className={inputClass}
                    placeholder="INV-2026-001"
                  />
                </FormField>
                <FormField label="Invoice Date" required>
                  <input
                    type="date"
                    value={manualForm.invoiceDate}
                    onChange={(e) => setManualForm((f) => ({ ...f, invoiceDate: e.target.value }))}
                    className={inputClass}
                  />
                </FormField>
                <FormField label="Supplier GSTIN">
                  <input
                    value={manualForm.supplierGstin}
                    onChange={(e) => setManualForm((f) => ({ ...f, supplierGstin: e.target.value }))}
                    className={inputClass}
                  />
                </FormField>
                <FormField label="Budget Category">
                  <select
                    value={manualForm.budgetCategory}
                    onChange={(e) => setManualForm((f) => ({ ...f, budgetCategory: e.target.value }))}
                    className={selectClass}
                  >
                    {BUDGET_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
                  </select>
                </FormField>
                <FormField label="Order Link">
                  <select
                    value={manualForm.orderId}
                    onChange={(e) => setManualForm((f) => ({ ...f, orderId: e.target.value }))}
                    className={selectClass}
                  >
                    <option value="">Auto-detect from PO</option>
                    {refData.orders.map((o) => <option key={o.id} value={o.id}>{o.orderNo} — {o.styleNumber}</option>)}
                  </select>
                </FormField>
              </div>
              <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={manualForm.isServiceBill}
                  onChange={(e) => setManualForm((f) => ({ ...f, isServiceBill: e.target.checked }))}
                />
                Service / Job Work Bill (skip physical GRN requirement)
              </label>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <div className="text-xs font-semibold text-[#0F223D]">Line Items</div>
                  <button
                    type="button"
                    onClick={() =>
                      setManualForm((f) => ({
                        ...f,
                        lines: [...f.lines, { itemCode: '', description: '', hsnSac: '', qty: '1', uom: 'pcs', rate: '0', discount: '0' }],
                      }))
                    }
                    className={btnSecondary}
                  >
                    <Plus className="w-3 h-3" /> Add Line
                  </button>
                </div>
                {manualForm.lines.map((ln, idx) => (
                  <div key={idx} className="grid grid-cols-2 sm:grid-cols-7 gap-2 items-center">
                    <input placeholder="Item Code" value={ln.itemCode} onChange={(e) => setManualForm((f) => ({ ...f, lines: f.lines.map((x, i) => i === idx ? { ...x, itemCode: e.target.value } : x) }))} className={inputClass} />
                    <input placeholder="Description" value={ln.description} onChange={(e) => setManualForm((f) => ({ ...f, lines: f.lines.map((x, i) => i === idx ? { ...x, description: e.target.value } : x) }))} className={`${inputClass} sm:col-span-2`} />
                    <input placeholder="HSN/SAC" value={ln.hsnSac} onChange={(e) => setManualForm((f) => ({ ...f, lines: f.lines.map((x, i) => i === idx ? { ...x, hsnSac: e.target.value } : x) }))} className={inputClass} />
                    <input type="number" placeholder="Qty" value={ln.qty} onChange={(e) => setManualForm((f) => ({ ...f, lines: f.lines.map((x, i) => i === idx ? { ...x, qty: e.target.value } : x) }))} className={inputClass} />
                    <input type="number" placeholder="Rate" value={ln.rate} onChange={(e) => setManualForm((f) => ({ ...f, lines: f.lines.map((x, i) => i === idx ? { ...x, rate: e.target.value } : x) }))} className={inputClass} />
                    <button type="button" onClick={() => setManualForm((f) => ({ ...f, lines: f.lines.filter((_, i) => i !== idx) }))} className="p-2 text-rose-600 hover:bg-rose-50 rounded cursor-pointer"><Trash2 className="w-3.5 h-3.5" /></button>
                  </div>
                ))}
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                <FormField label="CGST (₹)"><input type="number" value={manualForm.cgstAmount} onChange={(e) => setManualForm((f) => ({ ...f, cgstAmount: e.target.value }))} className={inputClass} /></FormField>
                <FormField label="SGST (₹)"><input type="number" value={manualForm.sgstAmount} onChange={(e) => setManualForm((f) => ({ ...f, sgstAmount: e.target.value }))} className={inputClass} /></FormField>
                <FormField label="IGST (₹)"><input type="number" value={manualForm.igstAmount} onChange={(e) => setManualForm((f) => ({ ...f, igstAmount: e.target.value }))} className={inputClass} /></FormField>
                <FormField label="Freight (₹)"><input type="number" value={manualForm.freightAmount} onChange={(e) => setManualForm((f) => ({ ...f, freightAmount: e.target.value }))} className={inputClass} /></FormField>
                <FormField label="Round-off (₹)"><input type="number" step="0.01" value={manualForm.roundOff} onChange={(e) => setManualForm((f) => ({ ...f, roundOff: e.target.value }))} className={inputClass} /></FormField>
              </div>

              <div className="flex justify-end">
                <button type="button" onClick={handleCreateManualBill} disabled={uploading} className={btnTeal}>
                  {uploading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                  Create Bill &amp; Run 3-Way Match
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ================= TAB: INVOICE DETAILS (SECTIONS A–J) ================= */}
      {tab === 'detail' && detail && editDraft && (
        <div className="space-y-4">
          {/* Top Action Bar */}
          <div className="bg-white border border-slate-200 rounded-lg px-4 py-3 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <button type="button" onClick={() => setTab('dashboard')} className={btnSecondary}>
                <ArrowLeft className="w-3.5 h-3.5" /> Queue
              </button>
              <div>
                <div className="flex items-center gap-2">
                  <span className="font-mono font-bold text-[#0F223D]">{detail.bill.billNumber}</span>
                  <StatusText status={detail.bill.status} />
                  {detail.bill.confidenceScore > 0 && (
                    <span className="text-[11px] font-mono text-slate-500">
                      AI {detail.bill.confidenceScore}%
                    </span>
                  )}
                </div>
                <div className="text-xs text-slate-500">
                  Uploaded by <strong>{detail.bill.createdByUsername}</strong> · Version {detail.bill.version}
                  {isLocked && ' · Locked (Posted to Accounts)'}
                </div>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {detail.bill.hasFile && (
                <button type="button" onClick={() => setShowDocViewer((v) => !v)} className={btnSecondary}>
                  <FileText className="w-3.5 h-3.5" /> {showDocViewer ? 'Hide Doc' : 'View Doc'}
                </button>
              )}
              {!isLocked && canEdit && detail.bill.hasFile && (
                <button type="button" onClick={handleReExtract} disabled={saving} className={btnSecondary}>
                  <RotateCcw className="w-3.5 h-3.5" /> Re-Extract AI
                </button>
              )}
              {!isLocked && canEdit && (
                <button type="button" onClick={() => handleSaveBillChanges(true)} disabled={saving} className={btnPrimary}>
                  {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                  Save &amp; Re-Verify
                </button>
              )}
            </div>
          </div>

          {detail.bill.duplicateOfBillId && (
            <div className="bg-rose-50 border border-rose-300 text-rose-900 rounded-lg p-3 text-xs flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 shrink-0" />
              <span><strong>DUPLICATE ALERT:</strong> {detail.bill.duplicateReason}</span>
            </div>
          )}

          {Array.isArray(detail.bill.unclearFields) && detail.bill.unclearFields.length > 0 && (
            <div className="bg-amber-50 border border-amber-300 text-amber-900 rounded-lg p-3 text-xs flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <div>
                <strong>Manual Confirmation Required:</strong> Highlighted fields could not be read reliably by AI OCR:{' '}
                <span className="font-mono">{detail.bill.unclearFields.join(', ')}</span>. Please verify and click Save &amp; Re-Verify.
              </div>
            </div>
          )}

          <div className={`grid gap-4 ${showDocViewer && detail.bill.hasFile ? 'lg:grid-cols-12' : 'grid-cols-1'}`}>
            {/* Left Side: Original Invoice Viewer */}
            {showDocViewer && detail.bill.hasFile && (
              <div className="lg:col-span-5 bg-white border border-slate-200 rounded-lg overflow-hidden flex flex-col lg:sticky lg:top-16 lg:max-h-[82vh]">
                <div className="px-3.5 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between text-xs font-semibold text-[#0F223D]">
                  <span className="truncate">{detail.bill.fileName}</span>
                  {fileBlobUrl && (
                    <a
                      href={fileBlobUrl}
                      download={detail.bill.fileName}
                      className="inline-flex items-center gap-1 text-[#0F766E] hover:underline shrink-0"
                    >
                      <Download className="w-3.5 h-3.5" /> Download
                    </a>
                  )}
                </div>
                <div className="flex-1 bg-slate-100 min-h-[420px] flex items-center justify-center overflow-auto">
                  {!fileBlobUrl ? (
                    <Loader2 className="w-5 h-5 animate-spin text-slate-400" />
                  ) : detail.bill.mimeType === 'application/pdf' ? (
                    <iframe
                      src={fileBlobUrl}
                      title="Uploaded Supplier Invoice"
                      className="w-full h-full min-h-[600px] border-0"
                    />
                  ) : (
                    <img src={fileBlobUrl} alt="Supplier Invoice" className="max-w-full h-auto object-contain" />
                  )}
                </div>
              </div>
            )}

            {/* Right Side: All 10 Structured Sections A–J */}
            <div className={`${showDocViewer && detail.bill.hasFile ? 'lg:col-span-7' : ''} space-y-4`}>
              {/* Section A: Supplier Details */}
              <section className="bg-white border border-slate-200 rounded-lg p-4 space-y-3">
                <h3 className="text-xs font-bold uppercase tracking-wide text-[#0F223D]">A. Supplier Details</h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  <FormField label="Matched Supplier">
                    <select
                      disabled={isLocked}
                      value={editDraft.supplierId ? String(editDraft.supplierId) : ''}
                      onChange={(e) => {
                        const s = refData.suppliers.find((x) => String(x.id) === e.target.value);
                        setEditDraft((d: any) => ({
                          ...d,
                          supplierId: e.target.value ? Number(e.target.value) : null,
                          supplierName: s?.companyName || d.supplierName,
                          supplierCode: s?.supplierCode || d.supplierCode,
                          supplierGstin: s?.gstNumber || d.supplierGstin,
                          paymentTerms: s?.paymentTerms || d.paymentTerms,
                        }));
                      }}
                      className={selectClass}
                    >
                      <option value="">— Unmatched —</option>
                      {refData.suppliers.map((s) => (
                        <option key={s.id} value={s.id}>{s.companyName} ({s.supplierCode})</option>
                      ))}
                    </select>
                  </FormField>
                  <FormField label="Supplier Name (Extracted)">
                    <input
                      disabled={isLocked}
                      value={editDraft.supplierName || ''}
                      onChange={(e) => setEditDraft((d: any) => ({ ...d, supplierName: e.target.value }))}
                      className={`${inputClass} ${unclearHighlight('supplierName')}`}
                    />
                  </FormField>
                  <FormField label="Supplier Code">
                    <input
                      disabled={isLocked}
                      value={editDraft.supplierCode || ''}
                      onChange={(e) => setEditDraft((d: any) => ({ ...d, supplierCode: e.target.value }))}
                      className={`${inputClass} ${unclearHighlight('supplierCode')}`}
                    />
                  </FormField>
                  <FormField label="GSTIN">
                    <input
                      disabled={isLocked}
                      value={editDraft.supplierGstin || ''}
                      onChange={(e) => setEditDraft((d: any) => ({ ...d, supplierGstin: e.target.value }))}
                      className={`${inputClass} font-mono ${unclearHighlight('supplierGstin')}`}
                    />
                  </FormField>
                  <FormField label="Payment Terms">
                    <input
                      disabled={isLocked}
                      value={editDraft.paymentTerms || ''}
                      onChange={(e) => setEditDraft((d: any) => ({ ...d, paymentTerms: e.target.value }))}
                      className={inputClass}
                    />
                  </FormField>
                  <FormField label="Address">
                    <input
                      disabled={isLocked}
                      value={editDraft.supplierAddress || ''}
                      onChange={(e) => setEditDraft((d: any) => ({ ...d, supplierAddress: e.target.value }))}
                      className={inputClass}
                    />
                  </FormField>
                </div>
              </section>

              {/* Section B: Invoice Details & Line Items */}
              <section className="bg-white border border-slate-200 rounded-lg p-4 space-y-3">
                <h3 className="text-xs font-bold uppercase tracking-wide text-[#0F223D]">B. Invoice Details &amp; Totals</h3>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <FormField label="Invoice Number" required>
                    <input
                      disabled={isLocked}
                      value={editDraft.invoiceNumber || ''}
                      onChange={(e) => setEditDraft((d: any) => ({ ...d, invoiceNumber: e.target.value }))}
                      className={`${inputClass} font-mono ${unclearHighlight('invoiceNumber')}`}
                    />
                  </FormField>
                  <FormField label="Invoice Date">
                    <input
                      disabled={isLocked}
                      type="date"
                      value={editDraft.invoiceDate || ''}
                      onChange={(e) => setEditDraft((d: any) => ({ ...d, invoiceDate: e.target.value }))}
                      className={`${inputClass} ${unclearHighlight('invoiceDate')}`}
                    />
                  </FormField>
                  <FormField label="Due Date">
                    <input
                      disabled={isLocked}
                      type="date"
                      value={editDraft.dueDate || ''}
                      onChange={(e) => setEditDraft((d: any) => ({ ...d, dueDate: e.target.value }))}
                      className={inputClass}
                    />
                  </FormField>
                  <FormField label="Taxable Amount">
                    <input
                      disabled={isLocked}
                      type="number"
                      value={editDraft.taxableAmount ?? 0}
                      onChange={(e) => setEditDraft((d: any) => ({ ...d, taxableAmount: Number(e.target.value) }))}
                      className={`${inputClass} font-mono ${unclearHighlight('taxableAmount')}`}
                    />
                  </FormField>
                  <FormField label="Discount">
                    <input
                      disabled={isLocked}
                      type="number"
                      value={editDraft.discountAmount ?? 0}
                      onChange={(e) => setEditDraft((d: any) => ({ ...d, discountAmount: Number(e.target.value) }))}
                      className={`${inputClass} font-mono`}
                    />
                  </FormField>
                  <FormField label="Freight">
                    <input
                      disabled={isLocked}
                      type="number"
                      value={editDraft.freightAmount ?? 0}
                      onChange={(e) => setEditDraft((d: any) => ({ ...d, freightAmount: Number(e.target.value) }))}
                      className={`${inputClass} font-mono`}
                    />
                  </FormField>
                  <FormField label="Other Charges">
                    <input
                      disabled={isLocked}
                      type="number"
                      value={editDraft.otherCharges ?? 0}
                      onChange={(e) => setEditDraft((d: any) => ({ ...d, otherCharges: Number(e.target.value) }))}
                      className={`${inputClass} font-mono`}
                    />
                  </FormField>
                  <FormField label="Round-off">
                    <input
                      disabled={isLocked}
                      type="number"
                      step="0.01"
                      value={editDraft.roundOff ?? 0}
                      onChange={(e) => setEditDraft((d: any) => ({ ...d, roundOff: Number(e.target.value) }))}
                      className={`${inputClass} font-mono`}
                    />
                  </FormField>
                  <FormField label="Total Invoice Amt">
                    <input
                      disabled={isLocked}
                      type="number"
                      value={editDraft.totalInvoiceAmount ?? 0}
                      onChange={(e) => setEditDraft((d: any) => ({ ...d, totalInvoiceAmount: Number(e.target.value) }))}
                      className={`${inputClass} font-mono font-semibold ${unclearHighlight('totalInvoiceAmount')}`}
                    />
                  </FormField>
                  <FormField label="Net Payable Amt">
                    <input
                      disabled={isLocked}
                      type="number"
                      value={editDraft.netPayableAmount ?? 0}
                      onChange={(e) => setEditDraft((d: any) => ({ ...d, netPayableAmount: Number(e.target.value) }))}
                      className={`${inputClass} font-mono font-bold text-[#0F766E] ${unclearHighlight('netPayableAmount')}`}
                    />
                  </FormField>
                </div>

                {/* Line Items Table */}
                <div className="overflow-x-auto border border-slate-200 rounded-md">
                  <table className="w-full text-[11px]">
                    <thead className="bg-slate-50 text-slate-600 font-semibold border-b border-slate-200">
                      <tr>
                        <th className="text-left px-2 py-2">Item / Desc</th>
                        <th className="text-left px-2 py-2">HSN</th>
                        <th className="text-right px-2 py-2">Qty</th>
                        <th className="text-right px-2 py-2">Rate</th>
                        <th className="text-right px-2 py-2">PO Qty / Prev</th>
                        <th className="text-right px-2 py-2">PO Rate</th>
                        <th className="text-right px-2 py-2">GRN Acc</th>
                        <th className="text-right px-2 py-2">Variance</th>
                        <th className="text-left px-2 py-2">Flag</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {editLines.map((ln, idx) => (
                        <tr key={idx} className={ln.mismatchFlag && ln.mismatchFlag !== 'None' ? 'bg-rose-50/50' : ''}>
                          <td className="px-2 py-1.5">
                            <div className="font-medium text-slate-800">{ln.description}</div>
                            <div className="text-[10px] text-slate-400 font-mono">{ln.itemCode} {ln.linkedPoNumber && `· ${ln.linkedPoNumber}`}</div>
                          </td>
                          <td className="px-2 py-1.5 font-mono">{ln.hsnSac || '—'}</td>
                          <td className="px-2 py-1.5 text-right font-mono">{ln.qty} {ln.uom}</td>
                          <td className="px-2 py-1.5 text-right font-mono">{fmtInr(ln.rate)}</td>
                          <td className="px-2 py-1.5 text-right font-mono text-slate-500">
                            {ln.poQty > 0 ? `${ln.poQty} / ${ln.prevBilledQty}` : '—'}
                          </td>
                          <td className="px-2 py-1.5 text-right font-mono text-slate-500">
                            {ln.poRate > 0 ? fmtInr(ln.poRate) : '—'}
                          </td>
                          <td className="px-2 py-1.5 text-right font-mono text-emerald-700">
                            {ln.grnAcceptedQty > 0 ? ln.grnAcceptedQty : '—'}
                          </td>
                          <td className="px-2 py-1.5 text-right font-mono text-rose-700">
                            {ln.varianceAmount ? fmtInr(ln.varianceAmount) : '—'}
                          </td>
                          <td className="px-2 py-1.5 font-semibold text-rose-700">
                            {ln.mismatchFlag !== 'None' ? ln.mismatchFlag : <span className="text-emerald-700">OK</span>}
                          </td>
                        </tr>
                      ))}
                      {!editLines.length && (
                        <tr><td colSpan={9} className="px-3 py-4 text-center text-slate-400">No line items extracted.</td></tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </section>

              {/* Section C & D: PO Matching + GRN Verification / 3-Way Match */}
              <section className="bg-white border border-slate-200 rounded-lg p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-xs font-bold uppercase tracking-wide text-[#0F223D]">
                    C. Purchase Order Matching &amp; D. GRN 3-Way Verification
                  </h3>
                  <div className="flex items-center gap-3 text-xs">
                    <span>PO: <StatusText status={detail.bill.poMatchStatus} /></span>
                    <span>GRN: <StatusText status={detail.bill.grnMatchStatus} /></span>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-4 text-xs">
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input
                      disabled={isLocked}
                      type="checkbox"
                      checked={Boolean(editDraft.isServiceBill)}
                      onChange={(e) =>
                        setEditDraft((d: any) => ({
                          ...d,
                          isServiceBill: e.target.checked,
                          requiresGrn: e.target.checked ? false : d.requiresGrn,
                        }))
                      }
                    />
                    Service / Job Work Bill
                  </label>
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input
                      disabled={isLocked}
                      type="checkbox"
                      checked={Boolean(editDraft.requiresGrn)}
                      onChange={(e) => setEditDraft((d: any) => ({ ...d, requiresGrn: e.target.checked }))}
                    />
                    GRN Required for 3-Way Match
                  </label>
                  <select
                    disabled={isLocked}
                    value={editDraft.orderId ? String(editDraft.orderId) : ''}
                    onChange={(e) => setEditDraft((d: any) => ({ ...d, orderId: e.target.value ? Number(e.target.value) : null }))}
                    className={`${selectClass} w-auto`}
                  >
                    <option value="">No Order Linked</option>
                    {refData.orders.map((o) => <option key={o.id} value={o.id}>{o.orderNo} — {o.styleNumber}</option>)}
                  </select>
                </div>

                <div className="space-y-1.5">
                  <div className="text-[11px] font-medium text-slate-600">
                    Link Approved PO(s) (multiple POs per invoice supported; approved PO values are never altered):
                  </div>
                  <div className="max-h-36 overflow-y-auto border border-slate-200 rounded p-2 grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                    {refData.purchaseOrders.map((po) => (
                      <label key={po.id} className="flex items-center gap-2 text-xs px-1.5 py-1 hover:bg-slate-50 rounded cursor-pointer">
                        <input
                          disabled={isLocked}
                          type="checkbox"
                          checked={matchPoIds.includes(po.id)}
                          onChange={(e) =>
                            setMatchPoIds((prev) =>
                              e.target.checked ? [...prev, po.id] : prev.filter((x) => x !== po.id),
                            )
                          }
                        />
                        <span className="font-mono font-semibold">{po.poNumber}</span>
                        <span className="text-slate-500 truncate">{po.department} · {fmtInr(po.totalAmount)}</span>
                      </label>
                    ))}
                  </div>
                  {!isLocked && canEdit && (
                    <button type="button" onClick={handleApplyPoMatch} disabled={saving} className={btnSecondary}>
                      <Link2 className="w-3.5 h-3.5" /> Apply PO Links &amp; Re-run 3-Way Match
                    </button>
                  )}
                </div>

                {detail.poLinks.length > 0 && (
                  <div className="overflow-x-auto border border-slate-200 rounded">
                    <table className="w-full text-[11px]">
                      <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                        <tr>
                          <th className="text-left px-2 py-1.5">PO #</th>
                          <th className="text-right px-2 py-1.5">PO Value</th>
                          <th className="text-right px-2 py-1.5">Prev Billed</th>
                          <th className="text-right px-2 py-1.5">This Bill</th>
                          <th className="text-right px-2 py-1.5">Balance</th>
                          <th className="text-left px-2 py-1.5">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {detail.poLinks.map((l) => (
                          <tr key={l.id}>
                            <td className="px-2 py-1.5 font-mono font-semibold">{l.poNumber}</td>
                            <td className="px-2 py-1.5 text-right font-mono">{fmtInr(l.poTotalAmount)}</td>
                            <td className="px-2 py-1.5 text-right font-mono">{fmtInr(l.prevBilledAmount)}</td>
                            <td className="px-2 py-1.5 text-right font-mono font-semibold">{fmtInr(l.allocatedAmount)}</td>
                            <td className="px-2 py-1.5 text-right font-mono">{fmtInr(l.balanceAmount)}</td>
                            <td className="px-2 py-1.5"><StatusText status={l.matchStatus} /></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                {detail.grns.length > 0 && (
                  <div className="overflow-x-auto border border-slate-200 rounded">
                    <table className="w-full text-[11px]">
                      <thead className="bg-teal-50/60 border-b border-slate-200 text-slate-700 font-semibold">
                        <tr>
                          <th className="text-left px-2 py-1.5">GRN #</th>
                          <th className="text-left px-2 py-1.5">Date</th>
                          <th className="text-left px-2 py-1.5">Item</th>
                          <th className="text-right px-2 py-1.5">Received</th>
                          <th className="text-right px-2 py-1.5">Accepted</th>
                          <th className="text-right px-2 py-1.5">Rejected</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {detail.grns.map((g) => (
                          <tr key={g.id}>
                            <td className="px-2 py-1.5 font-mono font-semibold">{g.grnNumber}</td>
                            <td className="px-2 py-1.5">{g.grnDate}</td>
                            <td className="px-2 py-1.5">{g.itemDescription}</td>
                            <td className="px-2 py-1.5 text-right font-mono">{g.receivedQty} {g.unit}</td>
                            <td className="px-2 py-1.5 text-right font-mono text-emerald-700 font-semibold">{g.acceptedQty}</td>
                            <td className="px-2 py-1.5 text-right font-mono text-rose-700">{g.rejectedQty}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>

              {/* Section E: Budget Verification */}
              <section className="bg-white border border-slate-200 rounded-lg p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-bold uppercase tracking-wide text-[#0F223D]">E. Budget Verification (No Double Counting)</h3>
                  <StatusText status={detail.bill.budgetStatus} />
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 text-xs">
                  <div className="p-2.5 bg-slate-50 rounded border border-slate-200">
                    <div className="text-[11px] text-slate-500">Approved</div>
                    <div className="font-mono font-semibold mt-0.5">{fmtInr(detail.bill.approvedBudgetSnapshot)}</div>
                  </div>
                  <div className="p-2.5 bg-slate-50 rounded border border-slate-200">
                    <div className="text-[11px] text-slate-500">Committed PO</div>
                    <div className="font-mono font-semibold mt-0.5">{fmtInr(detail.bill.committedBudgetSnapshot)}</div>
                  </div>
                  <div className="p-2.5 bg-slate-50 rounded border border-slate-200">
                    <div className="text-[11px] text-slate-500">Actual Billed</div>
                    <div className="font-mono font-semibold mt-0.5">{fmtInr(detail.bill.actualPurchasedSnapshot)}</div>
                  </div>
                  <div className="p-2.5 bg-teal-50/70 rounded border border-teal-200">
                    <div className="text-[11px] text-[#0F766E]">This Invoice</div>
                    <div className="font-mono font-bold text-[#0F766E] mt-0.5">{fmtInr(detail.bill.totalInvoiceAmount)}</div>
                  </div>
                  <div className="p-2.5 bg-slate-50 rounded border border-slate-200">
                    <div className="text-[11px] text-slate-500">Available</div>
                    <div className="font-mono font-semibold mt-0.5">{fmtInr(detail.bill.availableBudgetSnapshot)}</div>
                  </div>
                  <div className={`p-2.5 rounded border ${detail.bill.budgetOverrunAmount > 0 ? 'bg-rose-50 border-rose-200 text-rose-700' : 'bg-emerald-50 border-emerald-200 text-emerald-700'}`}>
                    <div className="text-[11px]">{detail.bill.budgetOverrunAmount > 0 ? 'Overrun' : 'Remaining'}</div>
                    <div className="font-mono font-bold mt-0.5">
                      {detail.bill.budgetOverrunAmount > 0
                        ? fmtInr(detail.bill.budgetOverrunAmount)
                        : fmtInr(Math.max(0, detail.bill.availableBudgetSnapshot - detail.bill.totalInvoiceAmount))}
                    </div>
                  </div>
                </div>
              </section>

              {/* Section F & G: Ledger, P&L Mapping & GST Verification */}
              <section className="bg-white border border-slate-200 rounded-lg p-4 space-y-3">
                <h3 className="text-xs font-bold uppercase tracking-wide text-[#0F223D]">
                  F. Ledger &amp; P&amp;L Mapping &nbsp;·&nbsp; G. GST Verification
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <FormField label="Budget Head">
                    <select
                      disabled={isLocked}
                      value={editDraft.budgetCategory || 'Other Expenses'}
                      onChange={(e) => setEditDraft((d: any) => ({ ...d, budgetCategory: e.target.value }))}
                      className={selectClass}
                    >
                      {BUDGET_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
                    </select>
                  </FormField>
                  <FormField label="Account Classification">
                    <select
                      disabled={isLocked}
                      value={editDraft.accountClassification || 'Direct Expense'}
                      onChange={(e) => setEditDraft((d: any) => ({ ...d, accountClassification: e.target.value }))}
                      className={selectClass}
                    >
                      {ACCOUNT_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
                    </select>
                  </FormField>
                  <FormField label="P&L / BS Group">
                    <input
                      disabled={isLocked}
                      value={editDraft.pnlGroup || ''}
                      onChange={(e) => setEditDraft((d: any) => ({ ...d, pnlGroup: e.target.value }))}
                      className={inputClass}
                    />
                  </FormField>
                  <FormField label="Purchase Ledger">
                    <input
                      disabled={isLocked}
                      value={editDraft.purchaseLedger || ''}
                      onChange={(e) => setEditDraft((d: any) => ({ ...d, purchaseLedger: e.target.value }))}
                      className={inputClass}
                    />
                  </FormField>
                  <FormField label="Expense / Asset Ledger">
                    <input
                      disabled={isLocked}
                      value={editDraft.expenseLedger || ''}
                      onChange={(e) => setEditDraft((d: any) => ({ ...d, expenseLedger: e.target.value }))}
                      className={inputClass}
                    />
                  </FormField>
                  <FormField label="Payable Ledger">
                    <input
                      disabled={isLocked}
                      value={editDraft.payableLedger || ''}
                      onChange={(e) => setEditDraft((d: any) => ({ ...d, payableLedger: e.target.value }))}
                      className={inputClass}
                    />
                  </FormField>
                  <FormField label="CGST (₹)">
                    <input
                      disabled={isLocked}
                      type="number"
                      value={editDraft.cgstAmount ?? 0}
                      onChange={(e) => setEditDraft((d: any) => ({ ...d, cgstAmount: Number(e.target.value) }))}
                      className={`${inputClass} font-mono`}
                    />
                  </FormField>
                  <FormField label="SGST (₹)">
                    <input
                      disabled={isLocked}
                      type="number"
                      value={editDraft.sgstAmount ?? 0}
                      onChange={(e) => setEditDraft((d: any) => ({ ...d, sgstAmount: Number(e.target.value) }))}
                      className={`${inputClass} font-mono`}
                    />
                  </FormField>
                  <FormField label="IGST (₹)">
                    <input
                      disabled={isLocked}
                      type="number"
                      value={editDraft.igstAmount ?? 0}
                      onChange={(e) => setEditDraft((d: any) => ({ ...d, igstAmount: Number(e.target.value) }))}
                      className={`${inputClass} font-mono`}
                    />
                  </FormField>
                </div>
              </section>

              {/* Section I: Exceptions Queue */}
              <section className="bg-white border border-slate-200 rounded-lg p-4 space-y-3">
                <h3 className="text-xs font-bold uppercase tracking-wide text-[#0F223D]">
                  I. Exceptions &amp; Mismatch Checks ({detail.exceptions.filter((e) => e.status === 'Open').length} Open)
                </h3>
                {!detail.exceptions.length ? (
                  <div className="text-xs text-emerald-700 flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4" /> All 12 automated verification checks passed with no exceptions.
                  </div>
                ) : (
                  <div className="space-y-2">
                    {detail.exceptions.map((ex) => (
                      <div
                        key={ex.id}
                        className={`border rounded-md p-3 text-xs space-y-2 ${
                          ex.status === 'Open' ? 'border-rose-200 bg-rose-50/40' : 'border-slate-200 bg-slate-50'
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2 font-semibold text-slate-900">
                            <span className="font-mono text-rose-700">{ex.exceptionType}</span>
                            <span className="text-[11px] text-slate-500">· {ex.severity} · {ex.responsibleDepartment}</span>
                          </div>
                          <StatusText status={ex.status} />
                        </div>
                        <div className="text-slate-700">{ex.reason}</div>
                        {ex.differenceAmount > 0 && (
                          <div className="font-mono text-rose-700 font-semibold">Diff: {fmtInr(ex.differenceAmount)}</div>
                        )}
                        {ex.status === 'Open' && canApprove && (
                          <div className="flex flex-wrap items-center gap-2 pt-1">
                            <input
                              placeholder="Resolution / override comments (required)"
                              value={exComments[ex.id] || ''}
                              onChange={(e) => setExComments((c) => ({ ...c, [ex.id]: e.target.value }))}
                              className={`${inputClass} flex-1 min-w-[200px]`}
                            />
                            <button type="button" onClick={() => handleResolveException(ex.id, 'Resolved')} className={btnSecondary}>
                              Resolve
                            </button>
                            <button type="button" onClick={() => handleResolveException(ex.id, 'Approved Override')} className={btnPrimary}>
                              Override
                            </button>
                          </div>
                        )}
                        {ex.status !== 'Open' && (
                          <div className="text-[11px] text-slate-500">
                            {ex.resolvedBy} · {ex.resolutionComments}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </section>

              {/* Section H: Approval Workflow & Audit Trail */}
              <section className="bg-white border border-slate-200 rounded-lg p-4 space-y-3">
                <h3 className="text-xs font-bold uppercase tracking-wide text-[#0F223D]">H. Approval Workflow &amp; Audit Trail</h3>
                {!isLocked && (
                  <>
                    <textarea
                      rows={2}
                      placeholder="Add verification, approval, return, or rejection comments..."
                      value={workflowComment}
                      onChange={(e) => setWorkflowComment(e.target.value)}
                      className={textareaClass}
                    />
                    <div className="flex flex-wrap gap-2">
                      {canEdit && (
                        <>
                          <button type="button" onClick={() => handleWorkflowAction('verify_purchase')} disabled={saving} className={btnSecondary}>Verify Purchase</button>
                          <button type="button" onClick={() => handleWorkflowAction('verify_grn')} disabled={saving} className={btnSecondary}>Verify GRN</button>
                          <button type="button" onClick={() => handleWorkflowAction('verify_accounts')} disabled={saving} className={btnSecondary}>Verify Accounts</button>
                          <button type="button" onClick={() => handleWorkflowAction('submit_md')} disabled={saving} className={btnSecondary}>Submit MD Approval</button>
                        </>
                      )}
                      {canApprove && (
                        <>
                          <button type="button" onClick={() => handleWorkflowAction('approve')} disabled={saving} className={btnPrimary}>Approve</button>
                          <button type="button" onClick={() => handleWorkflowAction('pass_bill')} disabled={saving} className={btnTeal}>
                            <FileCheck2 className="w-3.5 h-3.5" /> Pass Bill &amp; Post Journal
                          </button>
                          <button type="button" onClick={() => handleWorkflowAction('return')} disabled={saving} className={btnSecondary}>Return</button>
                          <button
                            type="button"
                            onClick={() => handleWorkflowAction('reject')}
                            disabled={saving}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-rose-300 bg-rose-50 text-rose-700 hover:bg-rose-100 text-xs font-semibold cursor-pointer"
                          >
                            Reject
                          </button>
                        </>
                      )}
                    </div>
                  </>
                )}
                {detail.bill.createdByUsername === currentUsername && !isMd && !isLocked && (
                  <div className="text-[11px] text-amber-700">
                    Segregation of Duties: You uploaded this bill, so another authorized approver must approve or pass it.
                  </div>
                )}
                <div className="max-h-56 overflow-y-auto border border-slate-200 rounded">
                  <table className="w-full text-[11px]">
                    <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                      <tr>
                        <th className="text-left px-2 py-1.5">Date / Time</th>
                        <th className="text-left px-2 py-1.5">Step / Action</th>
                        <th className="text-left px-2 py-1.5">User &amp; Role</th>
                        <th className="text-left px-2 py-1.5">Comments</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {detail.approvals.map((a) => (
                        <tr key={a.id}>
                          <td className="px-2 py-1.5 whitespace-nowrap text-slate-500">{fmtDateTime(a.createdAt)}</td>
                          <td className="px-2 py-1.5 font-semibold text-[#0F223D]">{a.stepName} · {a.action}</td>
                          <td className="px-2 py-1.5">{a.actorUsername} <span className="text-slate-400">({a.actorRole})</span></td>
                          <td className="px-2 py-1.5 text-slate-700">{a.comments}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>

              {/* Section J: Payment & Accounts Payable + Posted Journal */}
              <section className="bg-white border border-slate-200 rounded-lg p-4 space-y-3">
                <h3 className="text-xs font-bold uppercase tracking-wide text-[#0F223D]">J. Payment, Adjustments &amp; Accounts Payable</h3>
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 text-xs">
                  <div className="p-2.5 bg-slate-50 rounded border border-slate-200">
                    <div className="text-[11px] text-slate-500">Net Payable</div>
                    <div className="font-mono font-bold mt-0.5">{fmtInr(detail.bill.netPayableAmount)}</div>
                  </div>
                  <div className="p-2.5 bg-emerald-50 rounded border border-emerald-200">
                    <div className="text-[11px] text-emerald-700">Paid</div>
                    <div className="font-mono font-bold text-emerald-700 mt-0.5">{fmtInr(detail.bill.paidAmount)}</div>
                  </div>
                  <div className="p-2.5 bg-slate-50 rounded border border-slate-200">
                    <div className="text-[11px] text-slate-500">Advance Adj.</div>
                    <div className="font-mono font-semibold mt-0.5">{fmtInr(detail.bill.advanceAdjusted)}</div>
                  </div>
                  <div className="p-2.5 bg-slate-50 rounded border border-slate-200">
                    <div className="text-[11px] text-slate-500">CN / DN</div>
                    <div className="font-mono font-semibold mt-0.5">{fmtInr((detail.bill.creditNoteAmount || 0) + (detail.bill.debitNoteAmount || 0))}</div>
                  </div>
                  <div className="p-2.5 bg-rose-50 rounded border border-rose-200">
                    <div className="text-[11px] text-rose-700">Outstanding</div>
                    <div className="font-mono font-bold text-rose-700 mt-0.5">{fmtInr(detail.bill.outstandingAmount)}</div>
                  </div>
                </div>

                {detail.bill.isPostedToAccounts && detail.bill.outstandingAmount > 0.01 && canApprove && (
                  <div className="border border-slate-200 bg-slate-50/70 rounded-md p-3 space-y-2.5">
                    <div className="text-xs font-semibold text-[#0F223D]">Record Payment / Adjustment</div>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                      <select
                        value={payForm.paymentType}
                        onChange={(e) => setPayForm((p) => ({ ...p, paymentType: e.target.value as any }))}
                        className={selectClass}
                      >
                        <option value="Payment">Payment</option>
                        <option value="Advance Adjustment">Advance Adjustment</option>
                        <option value="Credit Note">Credit Note</option>
                        <option value="Debit Note">Debit Note (Deduction)</option>
                      </select>
                      <input type="date" value={payForm.paymentDate} onChange={(e) => setPayForm((p) => ({ ...p, paymentDate: e.target.value }))} className={inputClass} />
                      <input type="number" placeholder="Amount (₹)" value={payForm.amount} onChange={(e) => setPayForm((p) => ({ ...p, amount: e.target.value }))} className={inputClass} />
                      <input placeholder="UTR / Ref No." value={payForm.referenceNo} onChange={(e) => setPayForm((p) => ({ ...p, referenceNo: e.target.value }))} className={inputClass} />
                      <select value={payForm.paymentMode} onChange={(e) => setPayForm((p) => ({ ...p, paymentMode: e.target.value }))} className={selectClass}>
                        <option value="NEFT / RTGS">NEFT / RTGS</option>
                        <option value="IMPS">IMPS</option>
                        <option value="Cheque">Cheque</option>
                        <option value="Cash">Cash</option>
                        <option value="Adjustment">Adjustment</option>
                      </select>
                      <input placeholder="Bank / Cash Ledger" value={payForm.bankAccount} onChange={(e) => setPayForm((p) => ({ ...p, bankAccount: e.target.value }))} className={inputClass} />
                      <input placeholder="Notes" value={payForm.notes} onChange={(e) => setPayForm((p) => ({ ...p, notes: e.target.value }))} className={inputClass} />
                      <button type="button" onClick={handleRecordPayment} disabled={saving} className={btnTeal}>
                        <IndianRupee className="w-3.5 h-3.5" /> Record
                      </button>
                    </div>
                  </div>
                )}

                {detail.payments.length > 0 && (
                  <div className="overflow-x-auto border border-slate-200 rounded">
                    <table className="w-full text-[11px]">
                      <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                        <tr>
                          <th className="text-left px-2 py-1.5">Date</th>
                          <th className="text-left px-2 py-1.5">Type</th>
                          <th className="text-left px-2 py-1.5">Mode / Ref</th>
                          <th className="text-right px-2 py-1.5">Amount</th>
                          <th className="text-left px-2 py-1.5">By</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {detail.payments.map((p) => (
                          <tr key={p.id}>
                            <td className="px-2 py-1.5">{p.paymentDate}</td>
                            <td className="px-2 py-1.5 font-semibold">{p.paymentType}</td>
                            <td className="px-2 py-1.5">{p.paymentMode} {p.referenceNo && `· ${p.referenceNo}`}</td>
                            <td className="px-2 py-1.5 text-right font-mono font-semibold text-emerald-700">{fmtInr(p.amount)}</td>
                            <td className="px-2 py-1.5 text-slate-500">{p.recordedByUsername}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                {detail.journals.length > 0 && (
                  <div className="space-y-2 pt-1">
                    <div className="text-xs font-semibold text-[#0F223D]">Posted Accounting Journal Entries (Balanced DR/CR)</div>
                    {detail.journals.map((j) => (
                      <div key={j.id} className="border border-slate-200 rounded overflow-hidden">
                        <div className="bg-slate-50 px-3 py-1.5 text-[11px] flex justify-between font-semibold">
                          <span className="font-mono">{j.voucherNo} · {j.entryDate}</span>
                          <span className="font-mono text-emerald-700">DR {fmtInr(j.totalDebit)} = CR {fmtInr(j.totalCredit)}</span>
                        </div>
                        <table className="w-full text-[11px]">
                          <tbody className="divide-y divide-slate-100">
                            {(j.lines || []).map((jl: Record<string, any>) => (
                              <tr key={jl.id}>
                                <td className="px-2 py-1 font-medium">{jl.ledgerName}</td>
                                <td className="px-2 py-1 text-slate-500">{jl.accountType}</td>
                                <td className="px-2 py-1 text-right font-mono">{jl.debitAmount > 0 ? fmtInr(jl.debitAmount) : ''}</td>
                                <td className="px-2 py-1 text-right font-mono">{jl.creditAmount > 0 ? fmtInr(jl.creditAmount) : ''}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </div>
          </div>
        </div>
      )}

      {/* ================= TAB: EXCEPTIONS QUEUE ================= */}
      {tab === 'exceptions' && (
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <select value={exStatusFilter} onChange={(e) => setExStatusFilter(e.target.value)} className={`${selectClass} w-44`}>
              <option value="Open">Open Exceptions</option>
              <option value="Resolved">Resolved</option>
              <option value="Approved Override">Approved Overrides</option>
              <option value="All">All</option>
            </select>
          </div>
          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 font-semibold text-slate-600">
                  <tr>
                    <th className="text-left px-3 py-2.5">Bill #</th>
                    <th className="text-left px-3 py-2.5">Supplier</th>
                    <th className="text-left px-3 py-2.5">Exception Type</th>
                    <th className="text-left px-3 py-2.5">Reason</th>
                    <th className="text-right px-3 py-2.5">Diff Amt</th>
                    <th className="text-left px-3 py-2.5">Dept</th>
                    <th className="text-left px-3 py-2.5">Status</th>
                    <th className="text-right px-3 py-2.5">Open</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {!exceptionsQueue.length ? (
                    <tr><td colSpan={8} className="py-10 text-center text-slate-400">No exceptions in this view.</td></tr>
                  ) : (
                    exceptionsQueue.map((ex) => (
                      <tr key={ex.id} className="hover:bg-slate-50">
                        <td className="px-3 py-2.5 font-mono font-semibold">{ex.billNumber}</td>
                        <td className="px-3 py-2.5">{ex.supplierName}</td>
                        <td className="px-3 py-2.5 font-mono text-rose-700 font-semibold">{ex.exceptionType}</td>
                        <td className="px-3 py-2.5 max-w-[320px]">{ex.reason}</td>
                        <td className="px-3 py-2.5 text-right font-mono">{ex.differenceAmount > 0 ? fmtInr(ex.differenceAmount) : '—'}</td>
                        <td className="px-3 py-2.5">{ex.responsibleDepartment}</td>
                        <td className="px-3 py-2.5"><StatusText status={ex.status} /></td>
                        <td className="px-3 py-2.5 text-right">
                          <button type="button" onClick={() => void openBillDetail(ex.billId)} className={btnSecondary}>View</button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ================= TAB: JOURNALS ================= */}
      {tab === 'journals' && (
        <div className="space-y-3">
          {!journals.length ? (
            <div className="bg-white border border-slate-200 rounded-lg p-10 text-center text-sm text-slate-500">
              No journal entries posted yet. Pass a verified supplier bill to generate balanced DR/CR entries.
            </div>
          ) : (
            journals.map((j) => (
              <div key={j.id} className="bg-white border border-slate-200 rounded-lg overflow-hidden">
                <div className="bg-slate-50 px-4 py-2.5 border-b border-slate-200 flex flex-wrap justify-between gap-2 text-xs">
                  <div>
                    <span className="font-mono font-bold text-[#0F223D]">{j.voucherNo}</span>
                    <span className="ml-2 text-slate-500">{j.entryDate} · {j.description}</span>
                  </div>
                  <div className="font-mono font-semibold text-emerald-700">
                    DR {fmtInr(j.totalDebit)} = CR {fmtInr(j.totalCredit)}
                  </div>
                </div>
                <table className="w-full text-xs">
                  <thead className="text-[11px] text-slate-500 border-b border-slate-100">
                    <tr>
                      <th className="text-left px-4 py-1.5">Ledger</th>
                      <th className="text-left px-3 py-1.5">Type</th>
                      <th className="text-left px-3 py-1.5">P&amp;L Group</th>
                      <th className="text-right px-3 py-1.5">Debit</th>
                      <th className="text-right px-4 py-1.5">Credit</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {(j.lines || []).map((l: Record<string, any>) => (
                      <tr key={l.id}>
                        <td className="px-4 py-1.5 font-medium">{l.ledgerName}</td>
                        <td className="px-3 py-1.5 text-slate-500">{l.accountType}</td>
                        <td className="px-3 py-1.5 text-slate-500">{l.pnlGroup}</td>
                        <td className="px-3 py-1.5 text-right font-mono">{l.debitAmount > 0 ? fmtInr(l.debitAmount) : '—'}</td>
                        <td className="px-4 py-1.5 text-right font-mono">{l.creditAmount > 0 ? fmtInr(l.creditAmount) : '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ))
          )}
        </div>
      )}

      {/* ================= TAB: MASTERS (LEDGER MAPPING & APPROVAL RULES) ================= */}
      {tab === 'masters' && (
        <div className="space-y-6">
          <section className="bg-white border border-slate-200 rounded-lg p-4 space-y-4">
            <h3 className="text-sm font-semibold text-[#0F223D]">Configurable Ledger Mapping Master</h3>
            {canApprove && (
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5 bg-slate-50 border border-slate-200 rounded p-3">
                <input placeholder="Budget Head (e.g. Fabric)" value={mappingDraft.budgetHead} onChange={(e) => setMappingDraft((d) => ({ ...d, budgetHead: e.target.value, categoryKey: d.categoryKey || e.target.value }))} className={inputClass} />
                <input placeholder="Purchase Ledger" value={mappingDraft.purchaseLedger} onChange={(e) => setMappingDraft((d) => ({ ...d, purchaseLedger: e.target.value }))} className={inputClass} />
                <input placeholder="Expense / Asset Ledger" value={mappingDraft.expenseLedger} onChange={(e) => setMappingDraft((d) => ({ ...d, expenseLedger: e.target.value }))} className={inputClass} />
                <select value={mappingDraft.accountType} onChange={(e) => setMappingDraft((d) => ({ ...d, accountType: e.target.value }))} className={selectClass}>
                  {ACCOUNT_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
                </select>
                <input placeholder="Inventory Ledger (optional)" value={mappingDraft.inventoryLedger} onChange={(e) => setMappingDraft((d) => ({ ...d, inventoryLedger: e.target.value }))} className={inputClass} />
                <input placeholder="P&L Group" value={mappingDraft.pnlGroup} onChange={(e) => setMappingDraft((d) => ({ ...d, pnlGroup: e.target.value }))} className={inputClass} />
                <label className="flex items-center gap-2 text-xs cursor-pointer">
                  <input type="checkbox" checked={Boolean(mappingDraft.requiresGrn)} onChange={(e) => setMappingDraft((d) => ({ ...d, requiresGrn: e.target.checked }))} />
                  Requires GRN
                </label>
                <button type="button" onClick={handleSaveLedgerMapping} disabled={saving} className={btnTeal}>
                  <Save className="w-3.5 h-3.5" /> {mappingEditId ? 'Update Mapping' : 'Add Mapping'}
                </button>
              </div>
            )}
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 font-semibold text-slate-600">
                  <tr>
                    <th className="text-left px-3 py-2">Budget Head</th>
                    <th className="text-left px-3 py-2">Purchase / Expense Ledger</th>
                    <th className="text-left px-3 py-2">Classification</th>
                    <th className="text-left px-3 py-2">P&amp;L Group</th>
                    <th className="text-left px-3 py-2">GRN Req</th>
                    <th className="text-right px-3 py-2">Edit</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {refData.ledgerMappings.map((m) => (
                    <tr key={m.id}>
                      <td className="px-3 py-2 font-semibold">{m.budgetHead}</td>
                      <td className="px-3 py-2">
                        <div>{m.purchaseLedger}</div>
                        <div className="text-[11px] text-slate-400">{m.expenseLedger}</div>
                      </td>
                      <td className="px-3 py-2 font-medium text-[#0F766E]">{m.accountType}</td>
                      <td className="px-3 py-2 text-slate-600">{m.pnlGroup}</td>
                      <td className="px-3 py-2">{m.requiresGrn ? 'Yes' : 'No (Service)'}</td>
                      <td className="px-3 py-2 text-right">
                        {canApprove && (
                          <button
                            type="button"
                            onClick={() => {
                              setMappingEditId(m.id);
                              setMappingDraft({ ...m });
                            }}
                            className="text-[#0F766E] hover:underline font-medium cursor-pointer"
                          >
                            Edit
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="bg-white border border-slate-200 rounded-lg p-4 space-y-3">
            <h3 className="text-sm font-semibold text-[#0F223D]">Bill Approval Workflow &amp; Limits (MD Editable)</h3>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 font-semibold text-slate-600">
                  <tr>
                    <th className="text-left px-3 py-2">Step</th>
                    <th className="text-left px-3 py-2">Role</th>
                    <th className="text-right px-3 py-2">Min Amount</th>
                    <th className="text-right px-3 py-2">Max Amount</th>
                    <th className="text-left px-3 py-2">Self-Approval</th>
                    <th className="text-right px-3 py-2">Save</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {refData.approvalRules.map((r) => (
                    <tr key={r.id}>
                      <td className="px-3 py-2 font-semibold">{r.stepOrder}. {r.stepName}</td>
                      <td className="px-3 py-2">{r.requiredRole}</td>
                      <td className="px-3 py-2 text-right font-mono">{fmtInr(r.minAmount)}</td>
                      <td className="px-3 py-2 text-right font-mono">{fmtInr(r.maxAmount)}</td>
                      <td className="px-3 py-2">{r.allowSelfApproval ? 'Allowed' : 'Blocked'}</td>
                      <td className="px-3 py-2 text-right">
                        {isMd && (
                          <button
                            type="button"
                            onClick={() => handleUpdateApprovalRule({ ...r, allowSelfApproval: !r.allowSelfApproval })}
                            className="text-[#0F766E] hover:underline font-medium cursor-pointer"
                          >
                            Toggle Self-Approve
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {/* ================= TAB: REPORTS (14 EXPORTS) ================= */}
      {tab === 'reports' && (
        <div className="space-y-4">
          <div className="bg-white border border-slate-200 rounded-lg p-3.5 flex flex-wrap items-center justify-between gap-3">
            <select
              value={activeReportKey}
              onChange={(e) => setActiveReportKey(e.target.value)}
              className={`${selectClass} max-w-md`}
            >
              {REPORT_DEFS.map((r) => <option key={r.key} value={r.key}>{r.label}</option>)}
            </select>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={!reportData?.rows?.length}
                onClick={() => reportData && exportToCsv(`ayngaran_${activeReportKey}.csv`, reportData.rows)}
                className={btnSecondary}
              >
                <FileSpreadsheet className="w-3.5 h-3.5" /> Export Excel / CSV
              </button>
              <button
                type="button"
                disabled={!reportData?.rows?.length}
                onClick={handleExportReportPdf}
                className={btnPrimary}
              >
                <Download className="w-3.5 h-3.5" /> Export PDF
              </button>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            {reportData && (
              <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 text-xs font-semibold text-[#0F223D] flex justify-between">
                <span>{reportData.title}</span>
                <span className="text-slate-500 font-normal">{reportData.rows.length} rows</span>
              </div>
            )}
            <div className="overflow-x-auto">
              {loading ? (
                <div className="py-10 text-center text-slate-400 text-xs"><Loader2 className="w-4 h-4 animate-spin inline mr-2" /> Generating report...</div>
              ) : !reportData?.rows?.length ? (
                <div className="py-10 text-center text-slate-500 text-xs">No data available for this report yet.</div>
              ) : (
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 font-semibold text-slate-600">
                    <tr>
                      {Object.keys(reportData.rows[0]).map((h) => (
                        <th key={h} className="text-left px-3 py-2 whitespace-nowrap">{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {reportData.rows.map((row, idx) => (
                      <tr key={idx} className="hover:bg-slate-50">
                        {Object.keys(reportData.rows[0]).map((h) => (
                          <td key={h} className="px-3 py-2 whitespace-nowrap font-mono text-[11px]">
                            {String(row[h] ?? '')}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

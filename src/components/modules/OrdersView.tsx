import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Calculator,
  CheckCircle2,
  FileDown,
  FileText,
  Loader2,
  Pencil,
  Plus,
  Search,
  Trash2,
  UploadCloud,
  UserPlus,
} from 'lucide-react';
import { authFetch } from '../../lib/firebase.ts';
import {
  CURRENCIES,
  filterSuppliersByDepartment,
  formatCurrency,
  formatNumber,
  ORDER_STATUSES,
  TRIM_TYPES,
  TRIM_UNITS,
} from '../../lib/erp-constants.ts';
import { exportOrderSheetPdf, exportToCsv } from '../../lib/export-utils.ts';
import {
  btnDanger,
  btnPrimary,
  btnSecondary,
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

interface OrderItem {
  styleNumber: string;
  colour: string;
  size: string;
  qty: number;
  unitPrice: number;
}

interface OrderRow {
  id: number;
  orderNo: string;
  buyerId: number;
  buyerName: string;
  buyerPoNumber: string;
  styleNumber: string;
  description: string;
  category: string;
  fabricComposition: string;
  gsm: number;
  colour: string;
  sizeRatio: string;
  orderQty: number;
  unitPrice: number;
  currency: string;
  deliveryDate: string;
  shipmentDate: string;
  status: string;
  merchandiserName: string;
  notes: string;
  items: OrderItem[];
  trimsCount?: number;
  trimsApprovedCount?: number;
  trimsSummary?: string[];
}

interface OrderTrimRow {
  id: number;
  orderId: number | null;
  styleNumber: string;
  itemName: string;
  trimType: string;
  colourSpec: string;
  unit: string;
  qtyPerGarment: number;
  totalRequiredQty: number;
  supplierId: number | null;
  supplierName?: string;
  submissionDate: string;
  approvalDate: string;
  status: string;
  comments: string;
}

interface SupplierSummary {
  id: number;
  companyName: string;
  category: string;
  subCategories?: string[];
}

interface BuyerSummary {
  id: number;
  companyName: string;
  currency: string;
}

interface NewBuyerDraft {
  companyName: string;
  contactPerson: string;
  email: string;
  phone: string;
  country: string;
  billingAddress: string;
  paymentTerms: string;
  currency: string;
}

interface ExtractedOrderMeta {
  fileName: string;
  ocrDocId: number | null;
  confidenceScore: number;
  warnings: string[];
  matchedBuyerName?: string;
}

const EMPTY_BUYER_DRAFT: NewBuyerDraft = {
  companyName: '',
  contactPerson: '',
  email: '',
  phone: '',
  country: '',
  billingAddress: '',
  paymentTerms: 'Net 30 Days',
  currency: 'USD',
};

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Could not read the selected file.'));
    reader.readAsDataURL(file);
  });
}

export function OrdersView({
  canCreate,
  canEdit,
  canDelete,
  isBuyer = false,
  activeBuyerId = null,
  onSelectActiveBuyer,
  onOpenCosting,
}: {
  canCreate: boolean;
  canEdit: boolean;
  canDelete: boolean;
  isBuyer?: boolean;
  activeBuyerId?: number | null;
  onSelectActiveBuyer?: (buyerId: number | null) => void;
  onOpenCosting?: (buyerId: number, orderId: number) => void;
}) {
  const [orders, setOrders] = useState<OrderRow[]>([]);
  const [buyers, setBuyers] = useState<BuyerSummary[]>([]);
  const [suppliers, setSuppliers] = useState<SupplierSummary[]>([]);
  const [search, setSearch] = useState('');
  const [buyerFilter, setBuyerFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('All');

  const [modalOpen, setModalOpen] = useState(false);
  const [editingOrderId, setEditingOrderId] = useState<number | null>(null);
  const [editingOrderNo, setEditingOrderNo] = useState('');
  const [form, setForm] = useState<Partial<OrderRow>>({});
  const [items, setItems] = useState<OrderItem[]>([]);

  // Quick trims checklist inside Create/Edit Order modal
  const [selectedOrderTrims, setSelectedOrderTrims] = useState<string[]>([]);
  const [customChecklistTrim, setCustomChecklistTrim] = useState('');
  const [trimsChecklistOpen, setTrimsChecklistOpen] = useState(true);

  const [createNewBuyer, setCreateNewBuyer] = useState(false);
  const [buyerDraft, setBuyerDraft] = useState<NewBuyerDraft>(EMPTY_BUYER_DRAFT);
  const [extractMeta, setExtractMeta] = useState<ExtractedOrderMeta | null>(null);

  const [extracting, setExtracting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [viewingOrder, setViewingOrder] = useState<OrderRow | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<OrderRow | null>(null);
  const [deleteLinkedWarning, setDeleteLinkedWarning] = useState<string>('');
  const [deleting, setDeleting] = useState(false);

  // Order-wise trims inside Order Details View modal
  const [orderTrims, setOrderTrims] = useState<OrderTrimRow[]>([]);
  const [orderTrimsLoading, setOrderTrimsLoading] = useState(false);
  const [orderTrimsRestricted, setOrderTrimsRestricted] = useState(false);
  const [orderTrimModalOpen, setOrderTrimModalOpen] = useState(false);
  const [editingOrderTrimId, setEditingOrderTrimId] = useState<number | null>(null);
  const [orderTrimCustomType, setOrderTrimCustomType] = useState(false);
  const [orderTrimForm, setOrderTrimForm] = useState({
    trimType: TRIM_TYPES[0] as string,
    itemName: '',
    styleNumber: '',
    colourSpec: '',
    unit: 'pcs',
    qtyPerGarment: 1,
    totalRequiredQty: 0,
    supplierId: '',
    status: 'Pending',
    comments: '',
  });
  const [orderTrimSaving, setOrderTrimSaving] = useState(false);
  const [orderTrimError, setOrderTrimError] = useState('');
  const [viewingOrderTrim, setViewingOrderTrim] = useState<OrderTrimRow | null>(null);
  const [deletingOrderTrim, setDeletingOrderTrim] = useState<OrderTrimRow | null>(null);
  const [deletingOrderTrimBusy, setDeletingOrderTrimBusy] = useState(false);

  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [modalError, setModalError] = useState('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  async function load() {
    const [oRes, bRes, sRes] = await Promise.all([
      authFetch('/api/orders'),
      authFetch('/api/buyers'),
      authFetch('/api/suppliers'),
    ]);
    if (oRes.ok) setOrders(await oRes.json());
    if (bRes.ok) setBuyers(await bRes.json());
    if (sRes.ok) setSuppliers(await sRes.json());
  }

  async function loadOrderTrims(orderId: number) {
    setOrderTrimsLoading(true);
    setOrderTrimsRestricted(false);
    try {
      const res = await authFetch(`/api/trims-approvals?orderId=${orderId}`);
      if (res.status === 403) {
        setOrderTrims([]);
        setOrderTrimsRestricted(true);
        return;
      }
      if (res.ok) {
        setOrderTrims(await res.json());
      }
    } finally {
      setOrderTrimsLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  useEffect(() => {
    if (viewingOrder) {
      void loadOrderTrims(viewingOrder.id);
    } else {
      setOrderTrims([]);
      setOrderTrimsRestricted(false);
    }
  }, [viewingOrder?.id]);

  function resetModalState() {
    setEditingOrderId(null);
    setEditingOrderNo('');
    setCreateNewBuyer(false);
    setBuyerDraft(EMPTY_BUYER_DRAFT);
    setExtractMeta(null);
    setSelectedOrderTrims([]);
    setCustomChecklistTrim('');
    setModalError('');
  }

  useEffect(() => {
    if (activeBuyerId) {
      setBuyerFilter(String(activeBuyerId));
    } else {
      setBuyerFilter('ALL');
    }
  }, [activeBuyerId]);

  function openNew() {
    resetModalState();
    const lockedBuyer = activeBuyerId ? buyers.find((b) => b.id === activeBuyerId) : undefined;
    const defaultBuyer = lockedBuyer ?? buyers[0];
    setForm({
      buyerId: defaultBuyer?.id,
      currency: defaultBuyer?.currency || 'USD',
      gsm: 180,
      category: 'T-Shirt',
      status: 'Confirmed',
      sizeRatio: 'S:1 M:2 L:2 XL:1',
      orderQty: 2000,
      unitPrice: 5.0,
    });
    setItems([{ styleNumber: '', colour: 'Navy Blue', size: 'M', qty: 1000, unitPrice: 5.0 }]);
    setModalOpen(true);
  }

  function openEdit(order: OrderRow) {
    resetModalState();
    setEditingOrderId(order.id);
    setEditingOrderNo(order.orderNo);
    setForm({
      buyerId: order.buyerId,
      buyerPoNumber: order.buyerPoNumber,
      styleNumber: order.styleNumber,
      description: order.description,
      category: order.category,
      fabricComposition: order.fabricComposition,
      gsm: order.gsm,
      colour: order.colour,
      sizeRatio: order.sizeRatio,
      orderQty: order.orderQty,
      unitPrice: order.unitPrice,
      currency: order.currency,
      deliveryDate: order.deliveryDate,
      shipmentDate: order.shipmentDate,
      status: order.status,
      merchandiserName: order.merchandiserName,
      notes: order.notes,
    });
    setItems(
      order.items.length > 0
        ? order.items.map((it) => ({ ...it }))
        : [
            {
              styleNumber: order.styleNumber,
              colour: order.colour,
              size: 'M',
              qty: order.orderQty,
              unitPrice: order.unitPrice,
            },
          ],
    );
    setSelectedOrderTrims(Array.isArray(order.trimsSummary) ? [...order.trimsSummary] : []);
    setModalOpen(true);
  }

  async function handlePdfUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    const allowed = ['application/pdf', 'image/png', 'image/jpeg', 'image/webp'];
    const mimeType = file.type || (file.name.toLowerCase().endsWith('.pdf') ? 'application/pdf' : '');
    if (!allowed.includes(mimeType)) {
      setError('Please upload a PDF, PNG, JPG, or WEBP buyer order sheet.');
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setError('File is too large. Please upload a PDF or image under 10 MB.');
      return;
    }

    setError('');
    setSuccessMsg('');
    setExtracting(true);
    try {
      const dataUrl = await readFileAsDataUrl(file);
      const res = await authFetch('/api/orders/extract-pdf', {
        method: 'POST',
        body: JSON.stringify({
          fileName: file.name,
          mimeType,
          fileDataBase64: dataUrl,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(json.error || `Could not extract details from the buyer order sheet (HTTP ${res.status}).`);
        return;
      }

      const ext = json.extracted ?? {};
      const matchedBuyerId: number | null = json.matchedBuyerId ?? null;
      const matchedBuyer = matchedBuyerId ? buyers.find((b) => b.id === matchedBuyerId) : undefined;
      const detectedCurrency =
        ext.currency && (CURRENCIES as readonly string[]).includes(String(ext.currency).toUpperCase())
          ? String(ext.currency).toUpperCase()
          : matchedBuyer?.currency || 'USD';

      const parsedItems: OrderItem[] = Array.isArray(ext.items)
        ? ext.items.map((it: Partial<OrderItem>) => ({
            styleNumber: it.styleNumber || ext.styleNumber || '',
            colour: it.colour || ext.colour || '',
            size: it.size || 'M',
            qty: Number(it.qty || 0),
            unitPrice: Number(it.unitPrice || ext.unitPrice || 0),
          }))
        : [];
      const sumItemQty = parsedItems.reduce((s, it) => s + Number(it.qty || 0), 0);

      resetModalState();
      setExtractMeta({
        fileName: file.name,
        ocrDocId: json.ocrDocId ?? null,
        confidenceScore: Number(ext.confidenceScore || 0),
        warnings: Array.isArray(ext.warnings) ? ext.warnings : [],
        matchedBuyerName: matchedBuyer?.companyName,
      });

      const hasNewBuyerName = Boolean(ext.buyerName?.trim()) && !matchedBuyerId;
      setCreateNewBuyer(hasNewBuyerName);
      setBuyerDraft({
        companyName: ext.buyerName || '',
        contactPerson: ext.buyerContact || '',
        email: ext.buyerEmail || '',
        phone: ext.buyerPhone || '',
        country: ext.buyerCountry || '',
        billingAddress: ext.buyerAddress || '',
        paymentTerms: ext.paymentTerms || 'Net 30 Days',
        currency: detectedCurrency,
      });

      setForm({
        buyerId: matchedBuyerId ?? buyers[0]?.id,
        buyerPoNumber: ext.buyerPoNumber || '',
        styleNumber: ext.styleNumber || '',
        description: ext.description || '',
        category: ext.category || 'T-Shirt',
        fabricComposition: ext.fabricComposition || '',
        gsm: Number(ext.gsm || 180),
        colour: ext.colour || '',
        sizeRatio: ext.sizeRatio || 'S:1 M:2 L:2 XL:1',
        orderQty: Number(ext.orderQty || sumItemQty || 0),
        unitPrice: Number(ext.unitPrice || 0),
        currency: detectedCurrency,
        deliveryDate: ext.deliveryDate || '',
        shipmentDate: ext.shipmentDate || ext.deliveryDate || '',
        status: 'Confirmed',
        merchandiserName: ext.merchandiserName || '',
        notes: ext.notes || '',
      });

      setItems(
        parsedItems.length > 0
          ? parsedItems
          : [
              {
                styleNumber: ext.styleNumber || '',
                colour: ext.colour || '',
                size: 'M',
                qty: Number(ext.orderQty || 0),
                unitPrice: Number(ext.unitPrice || 0),
              },
            ],
      );
      setModalOpen(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to upload buyer order sheet.');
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
      let resolvedBuyerId = Number(form.buyerId || 0);

      if (!editingOrderId && createNewBuyer) {
        if (!buyerDraft.companyName.trim()) {
          setModalError('Buyer company name is required to create a new buyer.');
          return;
        }
        const bRes = await authFetch('/api/buyers', {
          method: 'POST',
          body: JSON.stringify({
            companyName: buyerDraft.companyName.trim(),
            contactPerson: buyerDraft.contactPerson.trim(),
            email: buyerDraft.email.trim(),
            phone: buyerDraft.phone.trim(),
            country: buyerDraft.country.trim() || 'India',
            billingAddress: buyerDraft.billingAddress.trim(),
            shippingAddress: buyerDraft.billingAddress.trim(),
            paymentTerms: buyerDraft.paymentTerms.trim() || 'Net 30 Days',
            currency: buyerDraft.currency || form.currency || 'USD',
          }),
        });
        const bJson = await bRes.json();
        if (!bRes.ok) {
          setModalError(bJson.error || 'Could not create buyer from PDF details.');
          return;
        }
        resolvedBuyerId = Number(bJson.id);
      }

      if (!resolvedBuyerId) {
        setModalError('Please select a buyer or create a new buyer from the PDF details.');
        return;
      }

      const totalFromItems = items.reduce((s, it) => s + Number(it.qty || 0), 0);
      const payload = {
        ...form,
        buyerId: resolvedBuyerId,
        orderQty: Number(form.orderQty) || totalFromItems,
        items: items.filter((it) => Number(it.qty) > 0),
        ocrDocId: !editingOrderId ? extractMeta?.ocrDocId ?? undefined : undefined,
      };

      const res = await authFetch(
        editingOrderId ? `/api/orders/${editingOrderId}` : '/api/orders',
        {
          method: editingOrderId ? 'PUT' : 'POST',
          body: JSON.stringify(payload),
        },
      );
      const json = await res.json();
      if (!res.ok) {
        setModalError(json.error || `Failed to ${editingOrderId ? 'update' : 'create'} order.`);
        return;
      }

      const savedOrderId = editingOrderId ?? Number(json.id);
      const pendingTrim = customChecklistTrim.trim();
      const trimsToSave = [...selectedOrderTrims];
      if (pendingTrim && !trimsToSave.some((t) => t.toLowerCase() === pendingTrim.toLowerCase())) {
        trimsToSave.push(pendingTrim);
      }
      if (savedOrderId && trimsToSave.length > 0) {
        await authFetch('/api/trims-approvals/bulk', {
          method: 'POST',
          body: JSON.stringify({
            orderId: savedOrderId,
            items: trimsToSave.map((trimType) => ({
              trimType,
              itemName: `${trimType} (${form.styleNumber || json.styleNumber || ''})`.trim(),
              unit: trimType === 'Sewing Thread' ? 'cones' : trimType === 'Master Carton & Packing Tape' ? 'cartons' : 'pcs',
              qtyPerGarment: 1,
            })),
          }),
        }).catch(() => undefined);
      }

      setModalOpen(false);
      setSuccessMsg(
        editingOrderId
          ? `Order ${editingOrderNo} updated successfully.`
          : `Order ${json.orderNo || ''} created${extractMeta ? ' from PDF order sheet' : ''}${trimsToSave.length > 0 ? ` with ${trimsToSave.length} trims linked` : ''}.`,
      );
      await load();
    } catch (err) {
      setModalError(err instanceof Error ? err.message : 'Unable to save order.');
    } finally {
      setSaving(false);
    }
  }

  function openAddOrderTrim(order: OrderRow) {
    setEditingOrderTrimId(null);
    setOrderTrimCustomType(false);
    setOrderTrimError('');
    setOrderTrimForm({
      trimType: TRIM_TYPES[0],
      itemName: '',
      styleNumber: order.styleNumber || '',
      colourSpec: order.colour || '',
      unit: 'pcs',
      qtyPerGarment: 1,
      totalRequiredQty: order.orderQty || 0,
      supplierId: '',
      status: 'Pending',
      comments: '',
    });
    setOrderTrimModalOpen(true);
  }

  function openEditOrderTrim(tr: OrderTrimRow) {
    setEditingOrderTrimId(tr.id);
    setOrderTrimCustomType(!(TRIM_TYPES as readonly string[]).includes(tr.trimType));
    setOrderTrimError('');
    setOrderTrimForm({
      trimType: tr.trimType,
      itemName: tr.itemName,
      styleNumber: tr.styleNumber || viewingOrder?.styleNumber || '',
      colourSpec: tr.colourSpec || '',
      unit: tr.unit || 'pcs',
      qtyPerGarment: Number(tr.qtyPerGarment ?? 1),
      totalRequiredQty: Number(tr.totalRequiredQty ?? 0),
      supplierId: tr.supplierId ? String(tr.supplierId) : '',
      status: tr.status || 'Pending',
      comments: tr.comments || '',
    });
    setOrderTrimModalOpen(true);
  }

  async function handleSaveOrderTrim(e: React.FormEvent) {
    e.preventDefault();
    if (!viewingOrder) return;
    setOrderTrimSaving(true);
    setOrderTrimError('');
    try {
      const autoTotal =
        orderTrimForm.totalRequiredQty > 0
          ? Number(orderTrimForm.totalRequiredQty)
          : Number((viewingOrder.orderQty * Number(orderTrimForm.qtyPerGarment || 0)).toFixed(2));
      const res = await authFetch(
        editingOrderTrimId ? `/api/trims-approvals/${editingOrderTrimId}` : '/api/trims-approvals',
        {
          method: editingOrderTrimId ? 'PUT' : 'POST',
          body: JSON.stringify({
            ...orderTrimForm,
            orderId: viewingOrder.id,
            itemName: orderTrimForm.itemName.trim() || `${orderTrimForm.trimType} (${orderTrimForm.styleNumber || viewingOrder.styleNumber})`,
            supplierId: orderTrimForm.supplierId ? Number(orderTrimForm.supplierId) : null,
            qtyPerGarment: Number(orderTrimForm.qtyPerGarment || 0),
            totalRequiredQty: autoTotal,
          }),
        },
      );
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setOrderTrimError(json.error || 'Failed to save trim.');
        return;
      }
      setOrderTrimModalOpen(false);
      await Promise.all([loadOrderTrims(viewingOrder.id), load()]);
    } finally {
      setOrderTrimSaving(false);
    }
  }

  async function confirmDeleteOrderTrim() {
    if (!deletingOrderTrim || !viewingOrder) return;
    setDeletingOrderTrimBusy(true);
    try {
      const res = await authFetch(`/api/trims-approvals/${deletingOrderTrim.id}`, { method: 'DELETE' });
      if (res.ok) {
        setDeletingOrderTrim(null);
        await Promise.all([loadOrderTrims(viewingOrder.id), load()]);
      }
    } finally {
      setDeletingOrderTrimBusy(false);
    }
  }

  function toggleChecklistTrim(trimType: string) {
    setSelectedOrderTrims((prev) =>
      prev.some((t) => t.toLowerCase() === trimType.toLowerCase())
        ? prev.filter((t) => t.toLowerCase() !== trimType.toLowerCase())
        : [...prev, trimType],
    );
  }

  function addCustomChecklistTrim() {
    const val = customChecklistTrim.trim();
    if (!val) return;
    if (!selectedOrderTrims.some((t) => t.toLowerCase() === val.toLowerCase())) {
      setSelectedOrderTrims((prev) => [...prev, val]);
    }
    setCustomChecklistTrim('');
  }

  async function updateStatus(order: OrderRow, nextStatus: string) {
    setError('');
    const res = await authFetch(`/api/orders/${order.id}`, {
      method: 'PUT',
      body: JSON.stringify({ ...order, status: nextStatus }),
    });
    if (!res.ok) {
      const j = await res.json().catch(() => ({}));
      setError(j.error || 'Failed to update order status.');
      return;
    }
    await load();
  }

  async function confirmDelete(force = false) {
    if (!deleteTarget) return;
    setDeleting(true);
    setError('');
    setSuccessMsg('');
    try {
      const url = force
        ? `/api/orders/${deleteTarget.id}?force=true`
        : `/api/orders/${deleteTarget.id}`;
      const res = await authFetch(url, {
        method: 'DELETE',
      });
      const json = await res.json().catch(() => ({}));
      if (res.status === 409 && json.requiresForce && !force) {
        setDeleteLinkedWarning(
          json.error ||
            'This order has linked production, quality, or shipment records. Confirm below to delete them together.',
        );
        return;
      }
      if (!res.ok) {
        setError(json.error || 'Cannot delete this order.');
        setDeleteTarget(null);
        setDeleteLinkedWarning('');
        return;
      }
      const deletedNo = deleteTarget.orderNo;
      setDeleteTarget(null);
      setDeleteLinkedWarning('');
      setSuccessMsg(
        force
          ? `Order ${deletedNo} and its linked records were deleted.`
          : `Order ${deletedNo} deleted.`,
      );
      await load();
    } finally {
      setDeleting(false);
    }
  }

  const scopedBuyers = activeBuyerId ? buyers.filter((b) => b.id === activeBuyerId) : buyers;
  const scopedOrders = activeBuyerId ? orders.filter((o) => o.buyerId === activeBuyerId) : orders;

  const filtered = scopedOrders.filter((o) => {
    if (!activeBuyerId && buyerFilter !== 'ALL' && String(o.buyerId) !== buyerFilter) return false;
    if (statusFilter !== 'All' && o.status !== statusFilter) return false;
    const q = search.toLowerCase();
    return (
      o.orderNo.toLowerCase().includes(q) ||
      o.styleNumber.toLowerCase().includes(q) ||
      o.buyerName.toLowerCase().includes(q) ||
      o.buyerPoNumber.toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-5">
      <input
        ref={fileInputRef}
        type="file"
        accept=".pdf,application/pdf,image/png,image/jpeg,image/webp"
        className="hidden"
        onChange={handlePdfUpload}
      />

      <PageHeader
        title="Order Management"
        subtitle="Upload buyer order sheet PDFs to auto-fill buyer and style details, manage orders, and export PDF confirmations."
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
                    <Loader2 className="w-3.5 h-3.5 animate-spin" /> Reading PDF...
                  </>
                ) : (
                  <>
                    <UploadCloud className="w-3.5 h-3.5" /> Import Order Sheet PDF
                  </>
                )}
              </button>
            )}
            <button
              type="button"
              onClick={() =>
                exportToCsv(
                  'ayngaran-orders',
                  filtered.map(({ items: _i, ...rest }) => rest) as Array<Record<string, unknown>>,
                )
              }
              className={`${btnSecondary} whitespace-nowrap shrink-0`}
            >
              <FileDown className="w-3.5 h-3.5" /> CSV
            </button>
            {canCreate && (
              <button
                type="button"
                onClick={openNew}
                className={`${btnPrimary} whitespace-nowrap shrink-0`}
              >
                <Plus className="w-3.5 h-3.5" /> New order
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
          <button
            type="button"
            onClick={() => setError('')}
            className="text-rose-600 hover:underline font-medium shrink-0 cursor-pointer"
          >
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
          <button
            type="button"
            onClick={() => setSuccessMsg('')}
            className="text-[#0F766E] hover:underline font-medium shrink-0 cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      <div className="bg-white border border-slate-200 rounded-lg p-3 space-y-2.5">
        {!isBuyer && !activeBuyerId && buyers.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                setBuyerFilter('ALL');
                onSelectActiveBuyer?.(null);
              }}
              className={`px-2.5 py-1 rounded-md text-xs font-medium border transition-colors cursor-pointer ${
                buyerFilter === 'ALL'
                  ? 'bg-[#0F223D] text-white border-[#0F223D]'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
              }`}
            >
              All Buyers ({orders.length})
            </button>
            {buyers.map((b) => {
              const count = orders.filter((o) => o.buyerId === b.id).length;
              return (
                <button
                  key={b.id}
                  type="button"
                  onClick={() => {
                    setBuyerFilter(String(b.id));
                    onSelectActiveBuyer?.(b.id);
                  }}
                  className={`px-2.5 py-1 rounded-md text-xs font-medium border transition-colors cursor-pointer ${
                    buyerFilter === String(b.id)
                      ? 'bg-[#0F766E] text-white border-[#0F766E]'
                      : 'bg-white text-slate-700 border-slate-200 hover:bg-teal-50'
                  }`}
                >
                  {b.companyName} ({count})
                </button>
              );
            })}
          </div>
        )}
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative flex-1 min-w-[220px] max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search order no, buyer PO, style, buyer..."
              className={`${inputClass} pl-9`}
            />
          </div>
          {!isBuyer && !activeBuyerId && (
            <select
              value={buyerFilter}
              onChange={(e) => {
                const v = e.target.value;
                setBuyerFilter(v);
                onSelectActiveBuyer?.(v === 'ALL' ? null : Number(v));
              }}
              className={`${selectClass} w-52`}
              aria-label="Filter orders by buyer"
            >
              <option value="ALL">All buyers</option>
              {scopedBuyers.map((b) => (
                <option key={b.id} value={String(b.id)}>
                  {b.companyName}
                </option>
              ))}
            </select>
          )}
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className={`${selectClass} w-44`}
          >
            <option value="All">All statuses</option>
            {ORDER_STATUSES.map((st) => (
              <option key={st}>{st}</option>
            ))}
          </select>
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-xs font-medium text-slate-500 border-b border-slate-200">
              <tr>
                <th className="px-4 py-2.5 text-left">Order / PO</th>
                <th className="px-4 py-2.5 text-left">Buyer &amp; Style</th>
                <th className="px-4 py-2.5 text-left">Fabric Spec</th>
                <th className="px-4 py-2.5 text-left">Trims</th>
                <th className="px-4 py-2.5 text-right">Qty</th>
                <th className="px-4 py-2.5 text-right">Value</th>
                <th className="px-4 py-2.5 text-left">Shipment</th>
                <th className="px-4 py-2.5 text-left">Status</th>
                <th className="px-4 py-2.5 text-right whitespace-nowrap">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-4 py-10 text-center text-sm text-slate-500">
                    No orders found. Upload a buyer order sheet PDF or create a new order to get started.
                  </td>
                </tr>
              ) : (
                filtered.map((o) => (
                  <tr key={o.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3 whitespace-nowrap">
                      <div className="font-mono text-xs font-semibold text-[#0F223D]">{o.orderNo}</div>
                      <div className="text-xs text-slate-500">PO: {o.buyerPoNumber || '—'}</div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-medium text-slate-900">{o.buyerName}</div>
                      <div className="text-xs text-slate-500">
                        {o.styleNumber}
                        {o.description ? ` · ${o.description}` : ''}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600">
                      <div>{o.fabricComposition || '—'}</div>
                      <div>
                        {o.gsm} GSM{o.colour ? ` · ${o.colour}` : ''}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-xs whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => setViewingOrder(o)}
                        className="text-left hover:underline cursor-pointer"
                        title="View and manage trims for this order"
                      >
                        <div className="font-mono font-semibold text-[#0F766E]">
                          {o.trimsCount ?? 0} {(o.trimsCount ?? 0) === 1 ? 'trim' : 'trims'}
                        </div>
                        {(o.trimsCount ?? 0) > 0 && (
                          <div className="text-[11px] text-slate-500">
                            {o.trimsApprovedCount ?? 0}/{o.trimsCount ?? 0} approved
                          </div>
                        )}
                      </button>
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-xs whitespace-nowrap">
                      {formatNumber(o.orderQty)} pcs
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-xs font-medium whitespace-nowrap">
                      {formatCurrency(o.orderQty * o.unitPrice, o.currency)}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-slate-600 whitespace-nowrap">
                      {o.shipmentDate || o.deliveryDate || '—'}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      {canEdit ? (
                        <select
                          value={o.status}
                          onChange={(e) => updateStatus(o, e.target.value)}
                          className="text-xs font-medium bg-slate-50 border border-slate-200 rounded px-2 py-1 text-slate-800"
                        >
                          {ORDER_STATUSES.map((st) => (
                            <option key={st}>{st}</option>
                          ))}
                        </select>
                      ) : (
                        <StatusText status={o.status} />
                      )}
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <RowActionButtons
                        label={o.orderNo}
                        onView={() => setViewingOrder(o)}
                        onEdit={canEdit ? () => openEdit(o) : undefined}
                        onDelete={canDelete ? () => setDeleteTarget(o) : undefined}
                        extra={
                          <>
                            {onOpenCosting && (
                              <button
                                type="button"
                                onClick={() => onOpenCosting(o.buyerId, o.id)}
                                title={`Open costing for ${o.buyerName} · ${o.orderNo}`}
                                aria-label={`Open costing for ${o.orderNo}`}
                                className="p-1.5 rounded-md border border-teal-200 bg-teal-50/70 text-[#0F766E] hover:bg-teal-100 hover:border-teal-300 transition-colors cursor-pointer"
                              >
                                <Calculator className="w-3.5 h-3.5" />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => exportOrderSheetPdf(o)}
                              title="Download Order Sheet PDF"
                              aria-label={`Download PDF for ${o.orderNo}`}
                              className="p-1.5 rounded-md border border-slate-200 text-[#0F766E] hover:bg-teal-50 hover:border-teal-300 transition-colors cursor-pointer"
                            >
                              <FileDown className="w-3.5 h-3.5" />
                            </button>
                          </>
                        }
                      />
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      <Modal
        open={modalOpen}
        title={
          editingOrderId
            ? `Edit Order · ${editingOrderNo}`
            : extractMeta
              ? 'Review Extracted Buyer Order Sheet'
              : 'Create Production Order'
        }
        onClose={() => setModalOpen(false)}
        maxWidth="max-w-3xl"
      >
        <form onSubmit={handleSave} className="space-y-4">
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
                {extractMeta.matchedBuyerName
                  ? `Matched existing buyer: ${extractMeta.matchedBuyerName}. Verify all fields before saving.`
                  : 'Please verify the extracted buyer and order details below before saving to the database.'}
              </p>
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

          {!editingOrderId && (
            <div className="rounded-md border border-slate-200 bg-slate-50/60 p-3.5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[#0F223D]">Buyer Details</span>
                <button
                  type="button"
                  onClick={() => setCreateNewBuyer((v) => !v)}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-[#0F766E] hover:underline cursor-pointer"
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  {createNewBuyer ? 'Select existing buyer instead' : 'Create new buyer from details'}
                </button>
              </div>

              {createNewBuyer ? (
                <div className="grid sm:grid-cols-3 gap-3">
                  <FormField label="Buyer Company Name" required>
                    <input
                      className={inputClass}
                      required
                      value={buyerDraft.companyName}
                      onChange={(e) => setBuyerDraft({ ...buyerDraft, companyName: e.target.value })}
                    />
                  </FormField>
                  <FormField label="Contact Person">
                    <input
                      className={inputClass}
                      value={buyerDraft.contactPerson}
                      onChange={(e) =>
                        setBuyerDraft({ ...buyerDraft, contactPerson: e.target.value })
                      }
                    />
                  </FormField>
                  <FormField label="Country">
                    <input
                      className={inputClass}
                      value={buyerDraft.country}
                      onChange={(e) => setBuyerDraft({ ...buyerDraft, country: e.target.value })}
                    />
                  </FormField>
                  <FormField label="Email">
                    <input
                      type="email"
                      className={inputClass}
                      value={buyerDraft.email}
                      onChange={(e) => setBuyerDraft({ ...buyerDraft, email: e.target.value })}
                    />
                  </FormField>
                  <FormField label="Phone">
                    <input
                      className={inputClass}
                      value={buyerDraft.phone}
                      onChange={(e) => setBuyerDraft({ ...buyerDraft, phone: e.target.value })}
                    />
                  </FormField>
                  <FormField label="Payment Terms">
                    <input
                      className={inputClass}
                      value={buyerDraft.paymentTerms}
                      onChange={(e) =>
                        setBuyerDraft({ ...buyerDraft, paymentTerms: e.target.value })
                      }
                    />
                  </FormField>
                  <FormField label="Billing / Shipping Address" className="sm:col-span-3">
                    <input
                      className={inputClass}
                      value={buyerDraft.billingAddress}
                      onChange={(e) =>
                        setBuyerDraft({ ...buyerDraft, billingAddress: e.target.value })
                      }
                    />
                  </FormField>
                </div>
              ) : (
                <FormField label="Existing Buyer" required>
                  <select
                    className={selectClass}
                    required
                    value={form.buyerId ?? ''}
                    onChange={(e) => {
                      const nextId = Number(e.target.value);
                      const picked = buyers.find((b) => b.id === nextId);
                      setForm({
                        ...form,
                        buyerId: nextId,
                        currency: form.currency || picked?.currency || 'USD',
                      });
                    }}
                  >
                    <option value="">Select buyer</option>
                    {scopedBuyers.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.companyName}
                      </option>
                    ))}
                  </select>
                </FormField>
              )}
            </div>
          )}

          <div className="grid sm:grid-cols-3 gap-3.5">
            {editingOrderId && (
              <FormField label="Buyer" required>
                <select
                  className={selectClass}
                  required
                  value={form.buyerId ?? ''}
                  onChange={(e) => setForm({ ...form, buyerId: Number(e.target.value) })}
                >
                  <option value="">Select buyer</option>
                  {scopedBuyers.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.companyName}
                    </option>
                  ))}
                </select>
              </FormField>
            )}
            <FormField label="Buyer PO Number">
              <input
                className={inputClass}
                value={form.buyerPoNumber ?? ''}
                onChange={(e) => setForm({ ...form, buyerPoNumber: e.target.value })}
              />
            </FormField>
            <FormField label="Style Number" required>
              <input
                className={inputClass}
                required
                value={form.styleNumber ?? ''}
                onChange={(e) => setForm({ ...form, styleNumber: e.target.value })}
              />
            </FormField>
            <FormField label="Order Status">
              <select
                className={selectClass}
                value={form.status ?? 'Confirmed'}
                onChange={(e) => setForm({ ...form, status: e.target.value })}
              >
                {ORDER_STATUSES.map((st) => (
                  <option key={st}>{st}</option>
                ))}
              </select>
            </FormField>
            <FormField label="Product Description" className="sm:col-span-2">
              <input
                className={inputClass}
                value={form.description ?? ''}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
              />
            </FormField>
            <FormField label="Garment Category">
              <input
                className={inputClass}
                value={form.category ?? 'T-Shirt'}
                onChange={(e) => setForm({ ...form, category: e.target.value })}
              />
            </FormField>
            <FormField label="Fabric Composition">
              <input
                className={inputClass}
                value={form.fabricComposition ?? ''}
                onChange={(e) => setForm({ ...form, fabricComposition: e.target.value })}
              />
            </FormField>
            <FormField label="GSM">
              <input
                type="number"
                className={inputClass}
                value={form.gsm ?? 180}
                onChange={(e) => setForm({ ...form, gsm: Number(e.target.value) })}
              />
            </FormField>
            <FormField label="Colour(s)">
              <input
                className={inputClass}
                value={form.colour ?? ''}
                onChange={(e) => setForm({ ...form, colour: e.target.value })}
              />
            </FormField>
            <FormField label="Size Ratio">
              <input
                className={inputClass}
                value={form.sizeRatio ?? ''}
                onChange={(e) => setForm({ ...form, sizeRatio: e.target.value })}
              />
            </FormField>
            <FormField label="Order Qty (pcs)" required>
              <input
                type="number"
                required
                className={inputClass}
                value={form.orderQty ?? 0}
                onChange={(e) => setForm({ ...form, orderQty: Number(e.target.value) })}
              />
            </FormField>
            <FormField label="Unit Price">
              <div className="flex gap-1.5">
                <select
                  className={`${selectClass} w-24`}
                  value={form.currency ?? 'USD'}
                  onChange={(e) => {
                    const c = e.target.value;
                    setForm({ ...form, currency: c });
                    if (createNewBuyer) setBuyerDraft({ ...buyerDraft, currency: c });
                  }}
                >
                  {CURRENCIES.map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
                <input
                  type="number"
                  step="0.01"
                  className={inputClass}
                  value={form.unitPrice ?? 0}
                  onChange={(e) => setForm({ ...form, unitPrice: Number(e.target.value) })}
                />
              </div>
            </FormField>
            <FormField label="Delivery Date">
              <input
                type="date"
                className={inputClass}
                value={form.deliveryDate ?? ''}
                onChange={(e) => setForm({ ...form, deliveryDate: e.target.value })}
              />
            </FormField>
            <FormField label="Shipment Date">
              <input
                type="date"
                className={inputClass}
                value={form.shipmentDate ?? ''}
                onChange={(e) => setForm({ ...form, shipmentDate: e.target.value })}
              />
            </FormField>
            <FormField label="Assigned Merchandiser">
              <input
                className={inputClass}
                value={form.merchandiserName ?? ''}
                onChange={(e) => setForm({ ...form, merchandiserName: e.target.value })}
              />
            </FormField>
          </div>

          <div className="border-t border-slate-200 pt-4">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-semibold text-[#0F223D]">
                Multi-Colour &amp; Size Breakdown
              </span>
              <button
                type="button"
                onClick={() =>
                  setItems([
                    ...items,
                    {
                      styleNumber: form.styleNumber || '',
                      colour: form.colour || '',
                      size: 'L',
                      qty: 0,
                      unitPrice: form.unitPrice || 0,
                    },
                  ])
                }
                className="text-xs font-medium text-[#0F766E] hover:underline cursor-pointer"
              >
                + Add row
              </button>
            </div>
            <div className="space-y-2">
              {items.map((it, idx) => (
                <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                  <input
                    className={`${inputClass} col-span-4`}
                    placeholder="Colour"
                    value={it.colour}
                    onChange={(e) =>
                      setItems(items.map((x, i) => (i === idx ? { ...x, colour: e.target.value } : x)))
                    }
                  />
                  <input
                    className={`${inputClass} col-span-2`}
                    placeholder="Size"
                    value={it.size}
                    onChange={(e) =>
                      setItems(items.map((x, i) => (i === idx ? { ...x, size: e.target.value } : x)))
                    }
                  />
                  <input
                    type="number"
                    className={`${inputClass} col-span-3`}
                    placeholder="Qty"
                    value={it.qty}
                    onChange={(e) =>
                      setItems(
                        items.map((x, i) => (i === idx ? { ...x, qty: Number(e.target.value) } : x)),
                      )
                    }
                  />
                  <input
                    type="number"
                    step="0.01"
                    className={`${inputClass} col-span-2`}
                    placeholder="Price"
                    value={it.unitPrice}
                    onChange={(e) =>
                      setItems(
                        items.map((x, i) =>
                          i === idx ? { ...x, unitPrice: Number(e.target.value) } : x,
                        ),
                      )
                    }
                  />
                  <button
                    type="button"
                    onClick={() => setItems(items.filter((_, i) => i !== idx))}
                    title="Remove row"
                    className="col-span-1 p-1.5 text-slate-400 hover:text-rose-600 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>

          {/* Trims Involved Checklist */}
          <div className="border-t border-slate-200 pt-4 space-y-2.5">
            <button
              type="button"
              onClick={() => setTrimsChecklistOpen((v) => !v)}
              className="w-full flex items-center justify-between text-left cursor-pointer"
            >
              <span className="text-xs font-semibold text-[#0F223D]">
                Trims Involved in This Order / Style ({selectedOrderTrims.length} selected)
              </span>
              <span className="text-xs font-medium text-[#0F766E]">
                {trimsChecklistOpen ? 'Hide list' : 'Show 20 standard trims'}
              </span>
            </button>
            {trimsChecklistOpen && (
              <div className="rounded-lg border border-slate-200 bg-slate-50/60 p-3 space-y-2.5">
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-1.5 max-h-48 overflow-y-auto pr-1">
                  {Array.from(new Set([...TRIM_TYPES, ...selectedOrderTrims])).map((trim) => {
                    const checked = selectedOrderTrims.some((t) => t.toLowerCase() === trim.toLowerCase());
                    return (
                      <label
                        key={trim}
                        className={`flex items-center gap-2 px-2 py-1.5 rounded border text-xs cursor-pointer ${
                          checked
                            ? 'bg-teal-50 border-[#0F766E]/50 text-[#0F223D] font-medium'
                            : 'bg-white border-slate-200 text-slate-700 hover:border-slate-300'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleChecklistTrim(trim)}
                          className="rounded border-slate-300 text-[#0F766E]"
                        />
                        <span className="truncate">{trim}</span>
                      </label>
                    );
                  })}
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    className={inputClass}
                    value={customChecklistTrim}
                    onChange={(e) => setCustomChecklistTrim(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        addCustomChecklistTrim();
                      }
                    }}
                    placeholder="Add custom trim item (e.g. Metal Rivet, Velvet Tape)..."
                  />
                  <button type="button" onClick={addCustomChecklistTrim} className={`${btnSecondary} whitespace-nowrap shrink-0`}>
                    <Plus className="w-3.5 h-3.5" /> Add
                  </button>
                </div>
                <p className="text-[11px] text-slate-500">
                  Checked trims are automatically linked to this order &amp; style. Set colour specs, suppliers, and qty/pc inside Order Details.
                </p>
              </div>
            )}
          </div>

          <FormField label="Production Notes">
            <textarea
              rows={2}
              className={textareaClass}
              value={form.notes ?? ''}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
            />
          </FormField>

          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setModalOpen(false)} className={btnSecondary}>
              Cancel
            </button>
            <button type="submit" disabled={saving} className={btnPrimary}>
              {saving ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" /> Saving...
                </>
              ) : editingOrderId ? (
                'Save changes'
              ) : (
                'Create order'
              )}
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(deleteTarget)}
        title="Delete Order"
        onClose={() => {
          setDeleteTarget(null);
          setDeleteLinkedWarning('');
        }}
        maxWidth="max-w-md"
      >
        <div className="space-y-4">
          <p className="text-sm text-slate-600">
            Are you sure you want to permanently delete order{' '}
            <span className="font-mono font-semibold text-[#0F223D]">
              {deleteTarget?.orderNo}
            </span>{' '}
            ({deleteTarget?.buyerName} · {deleteTarget?.styleNumber})?
          </p>
          {deleteLinkedWarning ? (
            <div className="flex items-start gap-2.5 p-3 rounded-md bg-amber-50 border border-amber-200 text-xs text-amber-900">
              <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600 mt-0.5" />
              <div className="space-y-1">
                <p className="font-medium">Linked records detected</p>
                <p>{deleteLinkedWarning}</p>
              </div>
            </div>
          ) : (
            <p className="text-xs text-slate-500">
              If this order is linked to production logs, quality inspections, or shipments, you will be asked to confirm removing those records too. Costing sheets, samples, POs, and finance entries will remain intact.
            </p>
          )}
          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              disabled={deleting}
              onClick={() => {
                setDeleteTarget(null);
                setDeleteLinkedWarning('');
              }}
              className={btnSecondary}
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={deleting}
              onClick={() => confirmDelete(Boolean(deleteLinkedWarning))}
              className={btnDanger}
            >
              {deleting ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" /> Deleting...
                </>
              ) : (
                <>
                  <Trash2 className="w-3.5 h-3.5" />
                  {deleteLinkedWarning ? 'Delete order & linked records' : 'Delete order'}
                </>
              )}
            </button>
          </div>
        </div>
      </Modal>

      <Modal
        open={Boolean(viewingOrder)}
        title={viewingOrder ? `Order Details — ${viewingOrder.orderNo}` : 'Order Details'}
        onClose={() => setViewingOrder(null)}
        maxWidth="max-w-4xl"
      >
        {viewingOrder && (
          <div className="space-y-5">
            <DetailGrid
              items={[
                { label: 'Internal Order No', value: viewingOrder.orderNo, mono: true },
                { label: 'Status', value: <StatusText status={viewingOrder.status} /> },
                { label: 'Buyer', value: viewingOrder.buyerName },
                { label: 'Buyer PO Number', value: viewingOrder.buyerPoNumber, mono: true },
                { label: 'Style Number', value: viewingOrder.styleNumber, mono: true },
                { label: 'Category', value: viewingOrder.category },
                { label: 'Product Description', value: viewingOrder.description, span: true },
                { label: 'Fabric Composition', value: viewingOrder.fabricComposition },
                { label: 'GSM', value: `${viewingOrder.gsm} GSM`, mono: true },
                { label: 'Colour(s)', value: viewingOrder.colour },
                { label: 'Size Ratio', value: viewingOrder.sizeRatio, mono: true },
                { label: 'Order Qty', value: `${formatNumber(viewingOrder.orderQty)} pcs`, mono: true },
                { label: 'Unit Price', value: formatCurrency(viewingOrder.unitPrice, viewingOrder.currency), mono: true },
                { label: 'Order Value', value: formatCurrency(viewingOrder.orderQty * viewingOrder.unitPrice, viewingOrder.currency), mono: true },
                { label: 'Delivery Date', value: viewingOrder.deliveryDate, mono: true },
                { label: 'Shipment Date', value: viewingOrder.shipmentDate, mono: true },
                { label: 'Merchandiser', value: viewingOrder.merchandiserName },
                { label: 'Notes', value: viewingOrder.notes, span: true },
              ]}
            />
            {viewingOrder.items.length > 0 && (
              <div>
                <div className="text-xs font-semibold text-[#0F223D] mb-2">Colour &amp; Size Breakdown</div>
                <div className="border border-slate-200 rounded-md overflow-hidden">
                  <table className="w-full text-xs">
                    <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
                      <tr>
                        <th className="px-3 py-1.5 text-left">Colour</th>
                        <th className="px-3 py-1.5 text-left">Size</th>
                        <th className="px-3 py-1.5 text-right">Qty</th>
                        <th className="px-3 py-1.5 text-right">Unit Price</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {viewingOrder.items.map((it, idx) => (
                        <tr key={idx}>
                          <td className="px-3 py-1.5">{it.colour || '—'}</td>
                          <td className="px-3 py-1.5 font-mono">{it.size}</td>
                          <td className="px-3 py-1.5 text-right font-mono">{formatNumber(it.qty)}</td>
                          <td className="px-3 py-1.5 text-right font-mono">{formatCurrency(it.unitPrice, viewingOrder.currency)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* Order-Wise & Style-Wise Trims Involved */}
            <div className="border-t border-slate-200 pt-4 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="text-xs font-semibold text-[#0F223D]">
                    Order-Wise &amp; Style-Wise Trims Involved
                  </div>
                  <div className="text-[11px] text-slate-500">
                    Style {viewingOrder.styleNumber} · {formatNumber(viewingOrder.orderQty)} pcs total order qty
                  </div>
                </div>
                {!orderTrimsRestricted && (canEdit || canCreate) && (
                  <button
                    type="button"
                    onClick={() => openAddOrderTrim(viewingOrder)}
                    className={`${btnSecondary} border-[#0F766E]/40 text-[#0F766E] hover:bg-teal-50`}
                  >
                    <Plus className="w-3.5 h-3.5" /> Add trim to order
                  </button>
                )}
              </div>

              {orderTrimsRestricted ? (
                (viewingOrder.trimsSummary ?? []).length > 0 ? (
                  <div className="flex flex-wrap gap-1.5">
                    {(viewingOrder.trimsSummary ?? []).map((t) => (
                      <span key={t} className="px-2 py-1 rounded bg-slate-100 border border-slate-200 text-xs text-[#0F223D]">
                        {t}
                      </span>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-slate-500">No trims listed for this order yet.</p>
                )
              ) : orderTrimsLoading ? (
                <div className="py-4 text-xs text-slate-500 flex items-center gap-2">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" /> Loading order trims...
                </div>
              ) : orderTrims.length === 0 ? (
                <div className="p-4 rounded-md border border-dashed border-slate-300 bg-slate-50/50 text-xs text-slate-500 text-center">
                  No trims assigned to this order yet. Click &ldquo;Add trim to order&rdquo; to list every label, thread, button, zipper, polybag, and carton required.
                </div>
              ) : (
                <div className="border border-slate-200 rounded-md overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
                      <tr>
                        <th className="px-3 py-2 text-left">Trim Type / Item</th>
                        <th className="px-3 py-2 text-left">Style</th>
                        <th className="px-3 py-2 text-left">Colour / Spec</th>
                        <th className="px-3 py-2 text-left">Supplier</th>
                        <th className="px-3 py-2 text-right">Qty/pc · Total</th>
                        <th className="px-3 py-2 text-left">Status</th>
                        <th className="px-3 py-2 text-right whitespace-nowrap">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {orderTrims.map((tr) => (
                        <tr key={tr.id} className="hover:bg-slate-50/60">
                          <td className="px-3 py-2">
                            <div className="font-semibold text-[#0F223D]">{tr.trimType}</div>
                            <div className="text-slate-500">{tr.itemName}</div>
                          </td>
                          <td className="px-3 py-2 font-mono text-slate-600">{tr.styleNumber || viewingOrder.styleNumber}</td>
                          <td className="px-3 py-2 text-slate-600">{tr.colourSpec || '—'}</td>
                          <td className="px-3 py-2 text-slate-700">{tr.supplierName || '—'}</td>
                          <td className="px-3 py-2 text-right font-mono tabular-nums whitespace-nowrap">
                            <div className="font-semibold text-[#0F223D]">
                              {formatNumber(tr.totalRequiredQty, tr.unit === 'kg' ? 1 : 0)} {tr.unit || 'pcs'}
                            </div>
                            <div className="text-slate-400">{tr.qtyPerGarment}/pc</div>
                          </td>
                          <td className="px-3 py-2"><StatusText status={tr.status} /></td>
                          <td className="px-3 py-2 text-right whitespace-nowrap">
                            <RowActionButtons
                              label={tr.itemName}
                              onView={() => setViewingOrderTrim(tr)}
                              onEdit={canEdit ? () => openEditOrderTrim(tr) : undefined}
                              onDelete={canDelete ? () => setDeletingOrderTrim(tr) : undefined}
                            />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <div className="flex flex-wrap justify-end gap-2 pt-3 border-t border-slate-200">
              {onOpenCosting && (
                <button
                  type="button"
                  onClick={() => {
                    const o = viewingOrder;
                    setViewingOrder(null);
                    onOpenCosting(o.buyerId, o.id);
                  }}
                  className={`${btnSecondary} border-teal-300 text-[#0F766E] hover:bg-teal-50`}
                >
                  <Calculator className="w-3.5 h-3.5" /> Open Order Costing
                </button>
              )}
              <button type="button" onClick={() => exportOrderSheetPdf(viewingOrder)} className={btnSecondary}>
                <FileDown className="w-3.5 h-3.5" /> Download PDF
              </button>
              {canEdit && (
                <button
                  type="button"
                  onClick={() => {
                    const o = viewingOrder;
                    setViewingOrder(null);
                    openEdit(o);
                  }}
                  className={btnPrimary}
                >
                  <Pencil className="w-3.5 h-3.5" /> Edit order
                </button>
              )}
              <button type="button" onClick={() => setViewingOrder(null)} className={btnSecondary}>
                Close
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* Add / Edit Trim Inside Order Details */}
      <Modal
        open={orderTrimModalOpen}
        title={editingOrderTrimId ? 'Edit Order Trim' : `Add Trim to ${viewingOrder?.orderNo ?? 'Order'}`}
        onClose={() => setOrderTrimModalOpen(false)}
        maxWidth="max-w-lg"
      >
        <form onSubmit={handleSaveOrderTrim} className="space-y-3.5">
          {orderTrimError && (
            <div className="p-2.5 rounded-md bg-rose-50 border border-rose-200 text-xs text-rose-800">{orderTrimError}</div>
          )}
          <div className="grid sm:grid-cols-2 gap-3">
            <FormField label="Trim Type" required>
              {!orderTrimCustomType ? (
                <select
                  className={selectClass}
                  value={(TRIM_TYPES as readonly string[]).includes(orderTrimForm.trimType) ? orderTrimForm.trimType : ''}
                  onChange={(e) => {
                    if (e.target.value === '__CUSTOM__') {
                      setOrderTrimCustomType(true);
                      setOrderTrimForm({ ...orderTrimForm, trimType: '' });
                    } else {
                      setOrderTrimForm({
                        ...orderTrimForm,
                        trimType: e.target.value,
                        itemName: orderTrimForm.itemName || `${e.target.value} (${orderTrimForm.styleNumber || viewingOrder?.styleNumber || ''})`.trim(),
                      });
                    }
                  }}
                >
                  {TRIM_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
                  <option value="__CUSTOM__">+ Custom trim item...</option>
                </select>
              ) : (
                <div className="flex gap-1.5">
                  <input
                    className={inputClass}
                    required
                    value={orderTrimForm.trimType}
                    onChange={(e) => setOrderTrimForm({ ...orderTrimForm, trimType: e.target.value })}
                    placeholder="Custom trim type"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      setOrderTrimCustomType(false);
                      setOrderTrimForm({ ...orderTrimForm, trimType: TRIM_TYPES[0] });
                    }}
                    className={`${btnSecondary} px-2 shrink-0`}
                  >
                    List
                  </button>
                </div>
              )}
            </FormField>
            <FormField label="Style Number">
              <input
                className={inputClass}
                value={orderTrimForm.styleNumber}
                onChange={(e) => setOrderTrimForm({ ...orderTrimForm, styleNumber: e.target.value })}
              />
            </FormField>
          </div>
          <FormField label="Item Name / Description" required>
            <input
              className={inputClass}
              required
              value={orderTrimForm.itemName}
              onChange={(e) => setOrderTrimForm({ ...orderTrimForm, itemName: e.target.value })}
              placeholder="e.g. Satin Care Label with Wash Symbols"
            />
          </FormField>
          <div className="grid sm:grid-cols-2 gap-3">
            <FormField label="Colour / Size / Spec">
              <input
                className={inputClass}
                value={orderTrimForm.colourSpec}
                onChange={(e) => setOrderTrimForm({ ...orderTrimForm, colourSpec: e.target.value })}
                placeholder="e.g. Black on White, 30x60mm"
              />
            </FormField>
            <FormField label="Trims Supplier">
              <select
                className={selectClass}
                value={orderTrimForm.supplierId}
                onChange={(e) => setOrderTrimForm({ ...orderTrimForm, supplierId: e.target.value })}
              >
                {(() => {
                  const trimSuppliers = filterSuppliersByDepartment(suppliers, 'Trims', undefined, orderTrimForm.supplierId || null);
                  if (trimSuppliers.length === 0) {
                    return <option value="">No Trims suppliers added yet</option>;
                  }
                  return (
                    <>
                      <option value="">Select Trims supplier...</option>
                      {trimSuppliers.map((s) => <option key={s.id} value={String(s.id)}>{s.companyName}</option>)}
                    </>
                  );
                })()}
              </select>
            </FormField>
          </div>
          <div className="grid sm:grid-cols-3 gap-3">
            <FormField label="Qty / Garment">
              <input
                type="number"
                step="0.01"
                min="0"
                className={inputClass}
                value={orderTrimForm.qtyPerGarment}
                onChange={(e) => {
                  const q = Number(e.target.value);
                  setOrderTrimForm({
                    ...orderTrimForm,
                    qtyPerGarment: q,
                    totalRequiredQty: viewingOrder ? Number((viewingOrder.orderQty * q).toFixed(2)) : orderTrimForm.totalRequiredQty,
                  });
                }}
              />
            </FormField>
            <FormField label="Unit">
              <select
                className={selectClass}
                value={orderTrimForm.unit}
                onChange={(e) => setOrderTrimForm({ ...orderTrimForm, unit: e.target.value })}
              >
                {TRIM_UNITS.map((u) => <option key={u} value={u}>{u}</option>)}
              </select>
            </FormField>
            <FormField label="Total Required Qty">
              <input
                type="number"
                step="0.1"
                min="0"
                className={inputClass}
                value={orderTrimForm.totalRequiredQty}
                onChange={(e) => setOrderTrimForm({ ...orderTrimForm, totalRequiredQty: Number(e.target.value) })}
              />
            </FormField>
          </div>
          <div className="grid sm:grid-cols-2 gap-3">
            <FormField label="Approval Status">
              <select
                className={selectClass}
                value={orderTrimForm.status}
                onChange={(e) => setOrderTrimForm({ ...orderTrimForm, status: e.target.value })}
              >
                <option>Pending</option>
                <option>Submitted</option>
                <option>Approved</option>
                <option>Rejected</option>
              </select>
            </FormField>
            <FormField label="Placement / Comments">
              <input
                className={inputClass}
                value={orderTrimForm.comments}
                onChange={(e) => setOrderTrimForm({ ...orderTrimForm, comments: e.target.value })}
              />
            </FormField>
          </div>
          <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
            <button type="button" onClick={() => setOrderTrimModalOpen(false)} className={btnSecondary}>Cancel</button>
            <button type="submit" disabled={orderTrimSaving} className={btnPrimary}>
              {orderTrimSaving ? 'Saving...' : editingOrderTrimId ? 'Save changes' : 'Add trim'}
            </button>
          </div>
        </form>
      </Modal>

      {/* View Single Order Trim Details */}
      <Modal
        open={Boolean(viewingOrderTrim)}
        title={viewingOrderTrim ? `Trim Details — ${viewingOrderTrim.trimType}` : 'Trim Details'}
        onClose={() => setViewingOrderTrim(null)}
        maxWidth="max-w-md"
      >
        {viewingOrderTrim && (
          <div className="space-y-4">
            <DetailGrid
              items={[
                { label: 'Order No', value: viewingOrder?.orderNo ?? '', mono: true },
                { label: 'Style Number', value: viewingOrderTrim.styleNumber, mono: true },
                { label: 'Trim Type', value: viewingOrderTrim.trimType },
                { label: 'Status', value: <StatusText status={viewingOrderTrim.status} /> },
                { label: 'Item Name', value: viewingOrderTrim.itemName, span: true },
                { label: 'Colour / Spec', value: viewingOrderTrim.colourSpec },
                { label: 'Supplier', value: viewingOrderTrim.supplierName },
                { label: 'Qty / Garment', value: `${viewingOrderTrim.qtyPerGarment} ${viewingOrderTrim.unit}`, mono: true },
                { label: 'Total Required Qty', value: `${formatNumber(viewingOrderTrim.totalRequiredQty, viewingOrderTrim.unit === 'kg' ? 1 : 0)} ${viewingOrderTrim.unit}`, mono: true },
                { label: 'Submitted Date', value: viewingOrderTrim.submissionDate, mono: true },
                { label: 'Approval Date', value: viewingOrderTrim.approvalDate, mono: true },
                { label: 'Placement / Comments', value: viewingOrderTrim.comments, span: true },
              ]}
            />
            <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
              {canEdit && (
                <button
                  type="button"
                  onClick={() => {
                    const t = viewingOrderTrim;
                    setViewingOrderTrim(null);
                    openEditOrderTrim(t);
                  }}
                  className={btnPrimary}
                >
                  <Pencil className="w-3.5 h-3.5" /> Edit trim
                </button>
              )}
              <button type="button" onClick={() => setViewingOrderTrim(null)} className={btnSecondary}>Close</button>
            </div>
          </div>
        )}
      </Modal>

      <ConfirmDeleteModal
        open={Boolean(deletingOrderTrim)}
        title="Remove Trim from Order"
        entityLabel={
          <>
            trim <span className="font-semibold text-[#0F223D]">{deletingOrderTrim?.itemName}</span>
          </>
        }
        buttonLabel="Remove trim"
        busy={deletingOrderTrimBusy}
        onClose={() => setDeletingOrderTrim(null)}
        onConfirm={() => void confirmDeleteOrderTrim()}
      />
    </div>
  );
}

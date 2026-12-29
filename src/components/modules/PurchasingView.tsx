import React, { useEffect, useState } from 'react';
import {
  Plus,
  FileDown,
  Eye,
  Trash2,
  Copy,
  Pencil,
  Layers,
  Tag,
  Package,
  Palette,
  ShieldAlert,
  CheckCircle2,
  XCircle,
  Lock,
  Sparkles,
  Printer,
  FileText,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import { authFetch } from '../../lib/firebase.ts';
import {
  CURRENCIES,
  filterSuppliersByDepartment,
  formatCurrency,
  formatNumber,
  PO_DEPARTMENTS,
  PURCHASE_STATUSES,
  safeJsonParse,
} from '../../lib/erp-constants.ts';
import {
  evaluatePoAgainstCosting,
  normalizeCostBucket,
  suggestCostingLineKey,
  type PoCostViolation,
} from '../../lib/costing-po-mapping.ts';
import {
  ACCESSORY_ITEM_PRESETS,
  AYNGARAN_COMPANY_PROFILE,
  computeAccessoryPoTotals,
  DEFAULT_PO_DECLARATION,
  getDefaultDocumentTitle,
  PO_DOCUMENT_TITLES,
  PO_TEMPLATES,
  PO_UNITS,
  type PoDocumentMeta,
  type PoGstMode,
  type PoLineItem,
  type PoTemplate,
} from '../../lib/po-templates.ts';
import { exportPurchaseOrderPdf } from '../../lib/export-utils.ts';
import { AccessoryPoDocument, printAccessoryPoDocument, type PrintablePoData } from './AccessoryPoDocument.tsx';
import { PoCostMappingPanel, type OrderBudgetApiResponse } from './PoCostMappingPanel.tsx';
import { GrnPanel } from './GrnPanel.tsx';
import {
  btnDanger,
  btnPrimary,
  btnSecondary,
  btnTeal,
  ConfirmDeleteModal,
  FormField,
  inputClass,
  Modal,
  PageHeader,
  selectClass,
  StatusText,
  textareaClass,
} from '../ui/Primitives.tsx';

interface PoRow {
  id: number;
  poNumber: string;
  prNumber: string;
  department: string;
  orderId: number | null;
  orderNo: string;
  buyerId?: number | null;
  buyerName?: string;
  buyerCode?: string;
  buyerPoNumber?: string;
  styleNumber?: string;
  orderColour?: string;
  availableColours?: string[];
  supplierId: number;
  supplierName: string;
  supplierAddress?: string;
  supplierCity?: string;
  supplierGst?: string;
  supplierContact?: string;
  supplierPhone?: string;
  supplierEmail?: string;
  supplierPaymentTerms?: string;
  category: string;
  itemsJson: string;
  subtotal: number;
  taxPct: number;
  taxAmount: number;
  totalAmount: number;
  currency: string;
  status: string;
  expectedDelivery: string;
  grnNumber: string;
  invoiceNumber: string;
  approvedBy?: string;
  costApprovalStatus?: string;
  costApprovalReason?: string;
  costApprovedBy?: string;
  costApprovedAt?: string;
  costVarianceJson?: string;
  poMetaJson?: string;
  hasSavedCosting?: boolean;
  costingVersionNo?: number | null;
  costingSheetStatus?: string;
  notes: string;
  createdAt?: string;
}

interface InventoryOption {
  id: number;
  itemCode: string;
  itemName: string;
  category: string;
  composition: string;
  gsm: number;
  colour: string;
  unit: string;
  unitRate: number;
}

const GROUP_ICONS: Record<PoTemplate['group'], React.FC<{ className?: string }>> = {
  Fabric: Layers,
  Trims: Tag,
  Packing: Package,
  'Job Work': Palette,
};

function emptyRow(unit = 'NOS', gstPct = 5): PoLineItem {
  return { orderStyle: '', item: '', spec: '', colour: '', size: '', hsn: '', qty: 0, unit, rate: 0, gstPct, amount: 0 };
}

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

interface SupplierOption {
  id: number;
  companyName: string;
  category: string;
  subCategories?: string[];
  isActive?: boolean;
  address?: string;
  city?: string;
  gstNumber?: string;
  phone?: string;
}

export function PurchasingView({
  canCreate,
  canEdit,
  canDelete,
  isAdmin = false,
  activeBuyerId = null,
  currentUserName = '',
}: {
  canCreate: boolean;
  canEdit: boolean;
  canApprove?: boolean;
  canDelete: boolean;
  isAdmin?: boolean;
  activeBuyerId?: number | null;
  currentUserName?: string;
}) {
  const [pos, setPos] = useState<PoRow[]>([]);
  const [suppliers, setSuppliers] = useState<SupplierOption[]>([]);
  const [orders, setOrders] = useState<Array<{ id: number; buyerId?: number; buyerName?: string; buyerPoNumber?: string; orderNo: string; styleNumber: string; colour?: string }>>([]);
  const [inventory, setInventory] = useState<InventoryOption[]>([]);

  const [tplGroup, setTplGroup] = useState<'All' | PoTemplate['group']>('All');
  const [registerFilter, setRegisterFilter] = useState<'ALL' | 'PENDING_COST' | 'WITHIN_COST' | 'APPROVED_OVER'>('ALL');
  const [viewTab, setViewTab] = useState<'po' | 'grn'>('po');
  const [modalOpen, setModalOpen] = useState(false);
  const [previewPo, setPreviewPo] = useState<PoRow | null>(null);
  const [draftPreviewData, setDraftPreviewData] = useState<PrintablePoData | null>(null);
  const [showDocOptions, setShowDocOptions] = useState(false);
  const [editingPoId, setEditingPoId] = useState<number | null>(null);
  const [activeTemplateId, setActiveTemplateId] = useState<string>('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<PoRow | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Live order-specific costing budget & calculating mapping
  const [orderBudget, setOrderBudget] = useState<OrderBudgetApiResponse | null>(null);
  const [budgetLoading, setBudgetLoading] = useState(false);

  // Admin Manager approval review modal
  const [reviewPo, setReviewPo] = useState<PoRow | null>(null);
  const [reviewReason, setReviewReason] = useState('');
  const [reviewBusy, setReviewBusy] = useState(false);

  const [form, setForm] = useState({
    poNumber: '',
    poDate: todayIso(),
    documentTitle: 'ACCESSORY PURCHASE ORDER',
    department: 'Trims',
    category: 'All Accessories',
    supplierId: '',
    orderId: '',
    currency: 'INR',
    taxPct: 5,
    expectedDelivery: todayIso(),
    status: 'Requisition',
    grnNumber: '',
    invoiceNumber: '',
    notes: DEFAULT_PO_DECLARATION,
    deliveryToName: AYNGARAN_COMPANY_PROFILE.deliveryToName as string,
    deliveryToAddress: AYNGARAN_COMPANY_PROFILE.deliveryToAddress as string,
    gstMode: 'AUTO' as PoGstMode,
    autoRoundOff: false,
    manualRoundOff: 0,
    preparedByName: currentUserName,
    verifiedByName: '',
    authorisedByName: '',
  });
  const [lineItems, setLineItems] = useState<PoLineItem[]>([emptyRow('NOS', 5)]);

  async function load() {
    const [pRes, sRes, oRes, iRes] = await Promise.all([
      authFetch('/api/purchasing'),
      authFetch('/api/suppliers'),
      authFetch('/api/orders'),
      authFetch('/api/inventory'),
    ]);
    if (pRes.ok) setPos(await pRes.json());
    if (sRes.ok) setSuppliers(await sRes.json());
    if (oRes.ok) setOrders(await oRes.json());
    if (iRes.ok) {
      const invJson = await iRes.json();
      setInventory(invJson.items ?? []);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  // Load saved costing caps strictly for the selected order
  useEffect(() => {
    if (!modalOpen || !form.orderId) {
      setOrderBudget(null);
      return;
    }
    let cancelled = false;
    setBudgetLoading(true);
    const qs = editingPoId ? `?excludePoId=${editingPoId}` : '';
    authFetch(`/api/costing/order-budget/${form.orderId}${qs}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((json: OrderBudgetApiResponse | null) => {
        if (cancelled) return;
        setOrderBudget(json);
        if (json?.hasFixedCost && json.lineCaps && json.lineCaps.length > 0) {
          const defaultBucket = normalizeCostBucket(form.department, form.category);
          setLineItems((prev) =>
            prev.map((row) => {
              if (row.costingLineKey && json.lineCaps?.some((c) => c.key === row.costingLineKey)) return row;
              const autoKey = suggestCostingLineKey(row.item, json.lineCaps ?? [], defaultBucket);
              const cap = json.lineCaps?.find((c) => c.key === autoKey);
              return cap ? { ...row, costingLineKey: cap.key, costingLineLabel: cap.label } : row;
            }),
          );
        }
      })
      .catch(() => {
        if (!cancelled) setOrderBudget(null);
      })
      .finally(() => {
        if (!cancelled) setBudgetLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [modalOpen, form.orderId, editingPoId]);

  function getOrderStyleLabel(orderIdStr: string): string {
    if (!orderIdStr) return '';
    const ord = orders.find((o) => String(o.id) === orderIdStr);
    if (!ord) return '';
    return [ord.buyerPoNumber || ord.orderNo, ord.styleNumber].filter(Boolean).join(' - ');
  }

  function applyTemplate(tpl: PoTemplate) {
    setActiveTemplateId(tpl.id);
    const deptSuppliers = filterSuppliersByDepartment(suppliers, tpl.department);
    const matchingSupplier = deptSuppliers[0] ?? null;
    const defaultOrderStyle = getOrderStyleLabel(form.orderId);
    const docTitle = tpl.documentTitle || getDefaultDocumentTitle(tpl.department, tpl.category);
    setForm((prev) => {
      const keepPrev = deptSuppliers.some((s) => String(s.id) === prev.supplierId);
      return {
        ...prev,
        documentTitle: docTitle,
        department: tpl.department,
        category: tpl.category,
        taxPct: tpl.defaultTaxPct,
        notes: tpl.defaultTerms,
        supplierId: keepPrev ? prev.supplierId : matchingSupplier ? String(matchingSupplier.id) : '',
      };
    });
    setLineItems(
      tpl.items.map((it) => ({
        ...it,
        orderStyle: it.orderStyle || defaultOrderStyle,
        size: it.size || '',
        gstPct: it.gstPct ?? tpl.defaultTaxPct,
      })),
    );
  }

  function openNewWithTemplate(tpl?: PoTemplate) {
    setEditingPoId(null);
    setError('');
    setOrderBudget(null);
    setShowDocOptions(false);
    const defaultDept = tpl?.department ?? 'Trims';
    const defaultCat = tpl?.category ?? 'All Accessories';
    const docTitle = tpl?.documentTitle || getDefaultDocumentTitle(defaultDept, defaultCat);
    const matchingSupplier = filterSuppliersByDepartment(suppliers, defaultDept)[0] ?? null;
    const defaultOrder = activeBuyerId ? orders.find((o) => o.buyerId === activeBuyerId) : undefined;
    const defaultOrderStyle = defaultOrder
      ? [defaultOrder.buyerPoNumber || defaultOrder.orderNo, defaultOrder.styleNumber].filter(Boolean).join(' - ')
      : '';
    setForm({
      poNumber: '',
      poDate: todayIso(),
      documentTitle: docTitle,
      department: defaultDept,
      category: defaultCat,
      supplierId: matchingSupplier ? String(matchingSupplier.id) : '',
      orderId: defaultOrder ? String(defaultOrder.id) : '',
      currency: 'INR',
      taxPct: tpl?.defaultTaxPct ?? 5,
      expectedDelivery: todayIso(),
      status: 'Requisition',
      grnNumber: '',
      invoiceNumber: '',
      notes: tpl?.defaultTerms ?? DEFAULT_PO_DECLARATION,
      deliveryToName: AYNGARAN_COMPANY_PROFILE.deliveryToName,
      deliveryToAddress: AYNGARAN_COMPANY_PROFILE.deliveryToAddress,
      gstMode: 'AUTO',
      autoRoundOff: false,
      manualRoundOff: 0,
      preparedByName: currentUserName,
      verifiedByName: '',
      authorisedByName: '',
    });
    if (tpl) {
      setActiveTemplateId(tpl.id);
      setLineItems(
        tpl.items.map((it) => ({
          ...it,
          orderStyle: it.orderStyle || defaultOrderStyle,
          size: it.size || '',
          gstPct: it.gstPct ?? tpl.defaultTaxPct,
        })),
      );
    } else {
      setActiveTemplateId('');
      setLineItems([emptyRow(defaultDept === 'Fabric' ? 'kg' : 'NOS', 5)]);
    }
    setModalOpen(true);
  }

  function openBlankAccessoryTemplatePreview() {
    const masterTpl = PO_TEMPLATES.find((t) => t.id === 'acc-all-master');
    setDraftPreviewData({
      poNumber: '',
      department: 'Trims',
      category: 'All Accessories',
      supplierName: '',
      supplierAddress: '',
      supplierCity: '',
      supplierGst: '',
      taxPct: 5,
      currency: 'INR',
      expectedDelivery: '',
      createdAt: '',
      items: (masterTpl?.items ?? []).slice(0, 12).map((it) => ({
        ...it,
        orderStyle: '',
        colour: '',
        size: it.size || '',
        qty: 0,
        rate: 0,
        gstPct: it.gstPct ?? 5,
        amount: 0,
      })),
      meta: {
        poDate: '',
        documentTitle: 'ACCESSORY PURCHASE ORDER',
        deliveryToName: AYNGARAN_COMPANY_PROFILE.deliveryToName,
        deliveryToAddress: AYNGARAN_COMPANY_PROFILE.deliveryToAddress,
        gstMode: 'AUTO',
        preparedByName: currentUserName,
        declarationText: DEFAULT_PO_DECLARATION,
        qtyHeaderLabel: 'Qty in NOS',
      },
    });
  }

  function openEditPo(po: PoRow, duplicate = false) {
    setEditingPoId(duplicate ? null : po.id);
    setActiveTemplateId('');
    setError('');
    setOrderBudget(null);
    setShowDocOptions(false);
    const meta = safeJsonParse<PoDocumentMeta>(po.poMetaJson, {});
    const fallbackOrderStyle = [po.buyerPoNumber || (po.orderNo !== 'General' ? po.orderNo : ''), po.styleNumber]
      .filter(Boolean)
      .join(' - ');
    setForm({
      poNumber: duplicate ? '' : po.poNumber || '',
      poDate: duplicate ? todayIso() : meta.poDate || (po.createdAt ? String(po.createdAt).slice(0, 10) : todayIso()),
      documentTitle: meta.documentTitle || getDefaultDocumentTitle(po.department, po.category),
      department: po.department,
      category: po.category,
      supplierId: String(po.supplierId),
      orderId: po.orderId ? String(po.orderId) : '',
      currency: po.currency || 'INR',
      taxPct: po.taxPct,
      expectedDelivery: po.expectedDelivery || '',
      status: duplicate ? 'Requisition' : po.status,
      grnNumber: duplicate ? '' : po.grnNumber || '',
      invoiceNumber: duplicate ? '' : po.invoiceNumber || '',
      notes: po.notes || DEFAULT_PO_DECLARATION,
      deliveryToName: meta.deliveryToName || AYNGARAN_COMPANY_PROFILE.deliveryToName,
      deliveryToAddress: meta.deliveryToAddress || AYNGARAN_COMPANY_PROFILE.deliveryToAddress,
      gstMode: meta.gstMode || 'AUTO',
      autoRoundOff: Boolean(meta.autoRoundOff),
      manualRoundOff: Number(meta.roundOff || 0),
      preparedByName: meta.preparedByName || currentUserName,
      verifiedByName: meta.verifiedByName || '',
      authorisedByName: meta.authorisedByName || '',
    });
    const parsed = safeJsonParse<PoLineItem[]>(po.itemsJson, []);
    setLineItems(
      parsed.length > 0
        ? parsed.map((it) => ({
            orderStyle: it.orderStyle || fallbackOrderStyle,
            item: it.item || '',
            spec: it.spec || '',
            colour: it.colour || '',
            size: it.size || '',
            hsn: it.hsn || '',
            qty: Number(it.qty || 0),
            unit: it.unit || 'NOS',
            rate: Number(it.rate || 0),
            gstPct: it.gstPct !== undefined && it.gstPct !== null ? Number(it.gstPct) : po.taxPct,
            amount: Number(it.amount || Number(it.qty || 0) * Number(it.rate || 0)),
            costingLineKey: it.costingLineKey || '',
            costingLineLabel: it.costingLineLabel || '',
          }))
        : [emptyRow(po.department === 'Fabric' ? 'kg' : 'NOS', po.taxPct)],
    );
    setModalOpen(true);
  }

  function updateRow(idx: number, patch: Partial<PoLineItem>) {
    setLineItems((rows) =>
      rows.map((row, i) => {
        if (i !== idx) return row;
        const next = { ...row, ...patch };
        next.amount = Number((Number(next.qty || 0) * Number(next.rate || 0)).toFixed(2));
        if (
          patch.item !== undefined &&
          !patch.costingLineKey &&
          !row.costingLineKey &&
          orderBudget?.hasFixedCost &&
          orderBudget.lineCaps?.length
        ) {
          const defaultBucket = normalizeCostBucket(form.department, form.category);
          const autoKey = suggestCostingLineKey(next.item, orderBudget.lineCaps, defaultBucket);
          const cap = orderBudget.lineCaps.find((c) => c.key === autoKey);
          if (cap) {
            next.costingLineKey = cap.key;
            next.costingLineLabel = cap.label;
          }
        }
        return next;
      }),
    );
  }

  function loadLinesFromOrderCosting(bucketFilter?: 'fabric' | 'trims' | 'printing' | 'mfg' | 'other') {
    if (!orderBudget?.hasFixedCost || !orderBudget.lineCaps?.length) return;
    const pool = bucketFilter
      ? orderBudget.lineCaps.filter((c) => c.bucket === bucketFilter)
      : orderBudget.lineCaps.filter((c) => c.bucket === normalizeCostBucket(form.department, form.category));
    const chosen = pool.length > 0 ? pool : orderBudget.lineCaps;
    setLineItems(
      chosen.map((c) => ({
        item: c.label,
        spec: c.rateNote,
        colour: orderBudget.colour || orderBudget.availableColours?.[0] || '',
        hsn: c.bucket === 'fabric' ? '6006' : c.bucket === 'trims' ? '5807' : '9988',
        qty: c.fixedQty,
        unit: c.unit === 'kg' ? 'kg' : 'pcs',
        rate: c.fixedRate,
        amount: Number((c.fixedQty * c.fixedRate).toFixed(2)),
        costingLineKey: c.key,
        costingLineLabel: c.label,
      })),
    );
  }

  function addFromInventory(itemId: string) {
    const found = inventory.find((x) => String(x.id) === itemId);
    if (!found) return;
    const specParts = [found.composition, found.gsm > 0 ? `${found.gsm} GSM` : ''].filter(Boolean);
    setLineItems((prev) => [
      ...prev,
      {
        orderStyle: getOrderStyleLabel(form.orderId),
        item: `${found.itemName} (${found.itemCode})`,
        spec: specParts.join(' · '),
        colour: found.colour || '',
        size: '',
        hsn: found.category === 'Raw Fabric' ? '6006' : '5807',
        qty: 0,
        unit: found.unit || 'NOS',
        rate: found.unitRate || 0,
        gstPct: form.taxPct,
        amount: 0,
      },
    ]);
  }

  function addAccessoryPreset(itemName: string) {
    const preset = ACCESSORY_ITEM_PRESETS.find((a) => a.item === itemName);
    if (!preset) return;
    setLineItems((prev) => [
      ...prev,
      {
        orderStyle: getOrderStyleLabel(form.orderId),
        item: preset.item,
        spec: '',
        colour: '',
        size: preset.defaultSize,
        hsn: preset.hsn,
        qty: 0,
        unit: preset.unit,
        rate: 0,
        gstPct: preset.gstPct,
        amount: 0,
      },
    ]);
  }

  const selectedSupplier = suppliers.find((s) => String(s.id) === form.supplierId);
  const liveTotals = computeAccessoryPoTotals({
    items: lineItems,
    defaultTaxPct: form.taxPct,
    supplierGst: selectedSupplier?.gstNumber ?? '',
    gstMode: form.gstMode,
    autoRoundOff: form.autoRoundOff,
    manualRoundOff: form.manualRoundOff,
    currency: form.currency,
  });
  const subtotal = liveTotals.subtotal;
  const taxAmount = liveTotals.taxTotal;
  const grandTotal = liveTotals.netAmount;

  function buildCurrentDraftPrintable(): PrintablePoData {
    const ord = orders.find((o) => String(o.id) === form.orderId);
    return {
      poNumber: form.poNumber.trim() || 'DRAFT',
      department: form.department,
      category: form.category,
      orderNo: ord?.orderNo || '',
      buyerPoNumber: ord?.buyerPoNumber || '',
      styleNumber: ord?.styleNumber || '',
      orderColour: ord?.colour || '',
      supplierName: selectedSupplier?.companyName || '',
      supplierAddress: selectedSupplier?.address || '',
      supplierCity: selectedSupplier?.city || '',
      supplierGst: selectedSupplier?.gstNumber || '',
      supplierPhone: selectedSupplier?.phone || '',
      taxPct: form.taxPct,
      currency: form.currency,
      expectedDelivery: form.expectedDelivery,
      createdAt: form.poDate,
      items: lineItems.filter((it) => it.item.trim() !== '' || (it.orderStyle || '').trim() !== '' || Number(it.qty) > 0),
      meta: {
        poDate: form.poDate,
        documentTitle: form.documentTitle,
        deliveryToName: form.deliveryToName,
        deliveryToAddress: form.deliveryToAddress,
        gstMode: form.gstMode,
        autoRoundOff: form.autoRoundOff,
        roundOff: liveTotals.roundOff,
        preparedByName: form.preparedByName,
        verifiedByName: form.verifiedByName,
        authorisedByName: form.authorisedByName,
        declarationText: form.notes,
      },
    };
  }

  function toPrintableFromRow(po: PoRow): PrintablePoData {
    const meta = safeJsonParse<PoDocumentMeta>(po.poMetaJson, {});
    return {
      poNumber: po.poNumber,
      department: po.department,
      category: po.category,
      orderNo: po.orderNo,
      buyerPoNumber: po.buyerPoNumber,
      styleNumber: po.styleNumber,
      orderColour: po.orderColour,
      supplierName: po.supplierName,
      supplierAddress: po.supplierAddress,
      supplierCity: po.supplierCity,
      supplierGst: po.supplierGst,
      supplierPhone: po.supplierPhone,
      taxPct: po.taxPct,
      currency: po.currency,
      expectedDelivery: po.expectedDelivery,
      approvedBy: po.approvedBy,
      createdAt: po.createdAt,
      items: safeJsonParse<PoLineItem[]>(po.itemsJson, []),
      meta: {
        ...meta,
        declarationText: meta.declarationText || po.notes || DEFAULT_PO_DECLARATION,
      },
    };
  }

  const liveEvaluation =
    form.orderId && orderBudget?.hasFixedCost && orderBudget.lineCaps
      ? evaluatePoAgainstCosting({
          hasCosting: true,
          costingVersionLabel: orderBudget.costingVersionLabel,
          lineCaps: orderBudget.lineCaps,
          budgets: orderBudget.budgets,
          committedByBucket: orderBudget.committedPos,
          committedByLine: orderBudget.committedByLine ?? {},
          poDepartment: form.department,
          poCategory: form.category,
          poCurrency: form.currency,
          poItems: lineItems.filter((it) => it.item.trim() !== '' || Number(it.qty) * Number(it.rate) > 0),
        })
      : null;

  const isOverCost = Boolean(liveEvaluation && !liveEvaluation.withinLimit);
  const isOrderBudgetUnfrozen = Boolean(
    form.orderId && !budgetLoading && (!orderBudget?.hasFixedCost || !orderBudget?.isLocked),
  );
  const isPoBlocked = isOrderBudgetUnfrozen || isOverCost;

  async function savePo() {
    setError('');
    setNotice('');
    if (!form.supplierId) {
      setError('Please select a supplier.');
      return;
    }
    const validItems = lineItems.filter((it) => it.item.trim() !== '');
    if (!validItems.length) {
      setError('Please add at least one line item.');
      return;
    }
    if (isOrderBudgetUnfrozen) {
      setError('Budget is not fixed & frozen for this Order / Buyer PO. Open Budget Fixing, sync from Cost Sheet, and click Save & Fix Budget first.');
      return;
    }
    if (isOverCost) {
      setError(
        liveEvaluation?.violations[0]?.message ||
          'PO exceeds the Fixed & Frozen Budget. Only values at or below the fixed budget are allowed.',
      );
      return;
    }
    const payload = {
      poNumber: form.poNumber.trim() || undefined,
      department: form.department,
      category: form.category,
      supplierId: Number(form.supplierId),
      orderId: form.orderId ? Number(form.orderId) : null,
      currency: form.currency,
      taxPct: Number(form.taxPct),
      expectedDelivery: form.expectedDelivery,
      status: form.status === 'Pending Cost Approval' ? 'Requisition' : form.status,
      grnNumber: form.grnNumber,
      invoiceNumber: form.invoiceNumber,
      notes: form.notes,
      poMeta: {
        poDate: form.poDate,
        documentTitle: form.documentTitle,
        deliveryToName: form.deliveryToName,
        deliveryToAddress: form.deliveryToAddress,
        gstMode: form.gstMode,
        autoRoundOff: form.autoRoundOff,
        roundOff: liveTotals.roundOff,
        preparedByName: form.preparedByName,
        verifiedByName: form.verifiedByName,
        authorisedByName: form.authorisedByName,
        declarationText: form.notes,
      },
      items: validItems.map((it) => ({
        ...it,
        orderStyle: String(it.orderStyle || '').trim(),
        size: String(it.size || '').trim(),
        qty: Number(it.qty || 0),
        rate: Number(it.rate || 0),
        gstPct:
          it.gstPct !== undefined && it.gstPct !== null && String(it.gstPct) !== ''
            ? Number(it.gstPct)
            : Number(form.taxPct),
        amount: Number((Number(it.qty || 0) * Number(it.rate || 0)).toFixed(2)),
      })),
    };
    const res = await authFetch(editingPoId ? `/api/purchasing/${editingPoId}` : '/api/purchasing', {
      method: editingPoId ? 'PUT' : 'POST',
      body: JSON.stringify(payload),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      setError(json.error || 'Failed to save purchase order.');
      return;
    }
    setModalOpen(false);
    setNotice(`PO ${json.poNumber || ''} saved within Fixed & Frozen Budget.`);
    await load();
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    await savePo();
  }

  async function advanceStatus(po: PoRow, nextStatus: string) {
    setError('');
    setNotice('');
    const res = await authFetch(`/api/purchasing/${po.id}`, {
      method: 'PUT',
      body: JSON.stringify({ ...po, status: nextStatus }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      setError(json.error || 'Unable to change PO status.');
      return;
    }
    await load();
  }

  async function handleAdminCostReject() {
    if (!reviewPo) return;
    setReviewBusy(true);
    setError('');
    setNotice('');
    try {
      const res = await authFetch(`/api/purchasing/${reviewPo.id}/cost-approval`, {
        method: 'POST',
        body: JSON.stringify({ decision: 'reject', reason: reviewReason.trim() }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(json.error || 'Failed to reject legacy over-budget PO.');
        return;
      }
      setNotice(
        `Legacy over-budget PO ${reviewPo.poNumber} rejected. Lower the PO rate/qty or update & re-freeze the Budget Sheet before issuing.`,
      );
      setReviewPo(null);
      setReviewReason('');
      await load();
    } finally {
      setReviewBusy(false);
    }
  }

  async function confirmDelete() {
    if (!deleteTarget) return;
    setDeleting(true);
    setError('');
    try {
      const res = await authFetch(`/api/purchasing/${deleteTarget.id}`, { method: 'DELETE' });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(json.error || 'Failed to delete purchase order.');
        setDeleteTarget(null);
        return;
      }
      setDeleteTarget(null);
      await load();
    } finally {
      setDeleting(false);
    }
  }

  function downloadPoPdf(po: PoRow) {
    const meta = safeJsonParse<PoDocumentMeta>(po.poMetaJson, {});
    void exportPurchaseOrderPdf({
      ...po,
      poMeta: {
        ...meta,
        declarationText: meta.declarationText || po.notes || DEFAULT_PO_DECLARATION,
      },
      items: safeJsonParse<PoLineItem[]>(po.itemsJson, []),
    });
  }

  function downloadPrintablePdf(p: PrintablePoData) {
    void exportPurchaseOrderPdf({
      poNumber: p.poNumber || 'ACCESSORY_PO_TEMPLATE',
      department: p.department || 'Trims',
      category: p.category || 'All Accessories',
      orderNo: p.orderNo || 'General',
      buyerPoNumber: p.buyerPoNumber,
      styleNumber: p.styleNumber,
      supplierName: p.supplierName,
      supplierAddress: p.supplierAddress,
      supplierCity: p.supplierCity,
      supplierGst: p.supplierGst,
      supplierPhone: p.supplierPhone,
      subtotal: 0,
      taxPct: p.taxPct,
      taxAmount: 0,
      totalAmount: 0,
      currency: p.currency || 'INR',
      status: 'Template',
      expectedDelivery: p.expectedDelivery || '',
      approvedBy: p.approvedBy,
      notes: p.meta?.declarationText || DEFAULT_PO_DECLARATION,
      createdAt: p.createdAt,
      poMeta: p.meta,
      items: p.items,
    });
  }

  const scopedOrders = activeBuyerId
    ? orders.filter((o) => o.buyerId === activeBuyerId)
    : orders;
  const scopedOrderIds = new Set(scopedOrders.map((o) => o.id));
  const scopedPos = activeBuyerId
    ? pos.filter((p) => p.orderId !== null && scopedOrderIds.has(p.orderId))
    : pos;

  const visibleTemplates =
    tplGroup === 'All' ? PO_TEMPLATES : PO_TEMPLATES.filter((t) => t.group === tplGroup);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Purchase Orders & GRN Inward"
        subtitle="Create multi-line Purchase Orders linked to fixed order costing, record Goods Receipt Notes (GRN), inspect material, and post accepted stock."
        actions={
          viewTab === 'po' ? (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => openBlankAccessoryTemplatePreview()}
                className={btnSecondary}
                title="View, print, or download blank official Accessory PO template before entering details"
              >
                <FileText className="w-3.5 h-3.5" /> Blank Template
              </button>
              {canCreate && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      const masterTpl = PO_TEMPLATES.find((t) => t.id === 'acc-all-master');
                      openNewWithTemplate(masterTpl);
                    }}
                    className={btnTeal}
                  >
                    <Plus className="w-3.5 h-3.5" /> All Accessories PO
                  </button>
                  <button type="button" onClick={() => openNewWithTemplate()} className={btnPrimary}>
                    <Plus className="w-3.5 h-3.5" /> Blank PO
                  </button>
                </>
              )}
            </div>
          ) : undefined
        }
      />

      <div className="flex items-center gap-2 border-b border-slate-200">
        <button
          type="button"
          onClick={() => setViewTab('po')}
          className={`px-4 py-2 text-xs font-semibold border-b-2 transition-colors cursor-pointer ${
            viewTab === 'po'
              ? 'border-[#0F766E] text-[#0F766E]'
              : 'border-transparent text-slate-500 hover:text-slate-800'
          }`}
        >
          Purchase Orders ({pos.length})
        </button>
        <button
          type="button"
          onClick={() => setViewTab('grn')}
          className={`px-4 py-2 text-xs font-semibold border-b-2 transition-colors cursor-pointer ${
            viewTab === 'grn'
              ? 'border-[#0F766E] text-[#0F766E]'
              : 'border-transparent text-slate-500 hover:text-slate-800'
          }`}
        >
          GRN &amp; Material Inward
        </button>
      </div>

      {viewTab === 'grn' ? (
        <GrnPanel
          canCreate={canCreate}
          canDelete={canDelete}
          onPosted={() => void load()}
        />
      ) : (
        <>

      {error && !modalOpen && (
        <div className="bg-red-50 border border-red-200 text-red-700 text-sm px-4 py-2.5 rounded-lg flex items-center justify-between gap-3">
          <span>{error}</span>
          <button
            type="button"
            onClick={() => setError('')}
            className="text-xs font-medium underline hover:text-red-900 cursor-pointer shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {notice && (
        <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm px-4 py-2.5 rounded-lg flex items-center justify-between gap-3">
          <span>{notice}</span>
          <button
            type="button"
            onClick={() => setNotice('')}
            className="text-xs font-medium underline cursor-pointer shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {(() => {
        const pendingCostCount = pos.filter(
          (p) => p.status === 'Pending Cost Approval' || p.costApprovalStatus === 'Pending Approval',
        ).length;
        if (pendingCostCount === 0) return null;
        return (
          <div className="bg-amber-50 border border-amber-300 rounded-lg px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs text-amber-900">
            <div className="flex items-center gap-2 font-medium">
              <ShieldAlert className="w-4 h-4 text-amber-600 shrink-0" />
              <span>
                <strong>{pendingCostCount}</strong> legacy Purchase Order(s) exceed frozen budget. Over-budget approvals are disabled — reject or edit to fit within the frozen Budget Sheet.
              </span>
            </div>
            <button
              type="button"
              onClick={() => setRegisterFilter('PENDING_COST')}
              className="px-2.5 py-1 rounded bg-amber-600 hover:bg-amber-700 text-white font-semibold cursor-pointer"
            >
              View Legacy Over-Budget
            </button>
          </div>
        );
      })()}

      {/* Ready-to-Use Fabric & Trims PO Templates */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-sm font-semibold text-[#0F223D]">
              Quick-Start PO Templates (Fabric & All Trims)
            </h2>
            <p className="text-xs text-slate-500">
              Select a template to pre-load garment specs, HSN codes, units, GST rate, and standard quality terms.
            </p>
          </div>
          <div className="flex items-center gap-1 p-1 bg-white border border-slate-200 rounded-md">
            {(['All', 'Fabric', 'Trims', 'Packing', 'Job Work'] as const).map((g) => (
              <button
                key={g}
                type="button"
                onClick={() => setTplGroup(g)}
                className={`px-3 py-1 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                  tplGroup === g
                    ? 'bg-[#0F223D] text-white'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {g}
              </button>
            ))}
          </div>
        </div>

        <div className="grid sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
          {visibleTemplates.map((tpl) => {
            const Icon = GROUP_ICONS[tpl.group];
            return (
              <button
                key={tpl.id}
                type="button"
                disabled={!canCreate}
                onClick={() => openNewWithTemplate(tpl)}
                className="text-left bg-white border border-slate-200 hover:border-[#0D9488] rounded-lg p-3.5 transition-colors cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed flex flex-col justify-between"
              >
                <div>
                  <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
                    <span className="inline-flex items-center gap-1.5 font-medium text-[#0F766E]">
                      <Icon className="w-3.5 h-3.5" />
                      {tpl.group}
                    </span>
                    <span className="font-mono text-[11px]">{tpl.items.length} items · {tpl.defaultTaxPct}% GST</span>
                  </div>
                  <div className="mt-2 font-display text-sm font-semibold text-[#0F223D]">
                    {tpl.name}
                  </div>
                  <div className="mt-1 text-xs text-slate-500 leading-snug">
                    {tpl.shortDesc}
                  </div>
                </div>
                <div className="mt-3 text-xs font-semibold text-[#0F223D]">
                  Use template →
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Purchase Orders Register */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-display text-sm font-semibold text-[#0F223D]">
            Purchase Order Register
          </h2>
          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
            {(
              [
                ['ALL', `All (${scopedPos.length})`],
                [
                  'PENDING_COST',
                  `Pending Cost Approval (${scopedPos.filter((p) => p.status === 'Pending Cost Approval' || p.costApprovalStatus === 'Pending Approval').length})`,
                ],
                [
                  'WITHIN_COST',
                  `Within Cost (${scopedPos.filter((p) => p.costApprovalStatus === 'Within Cost').length})`,
                ],
                [
                  'APPROVED_OVER',
                  `Legacy Override (${scopedPos.filter((p) => p.costApprovalStatus === 'Approved').length})`,
                ],
              ] as const
            ).map(([k, lbl]) => (
              <button
                key={k}
                type="button"
                onClick={() => setRegisterFilter(k)}
                className={`px-2.5 py-1 rounded border font-medium cursor-pointer ${
                  registerFilter === k
                    ? k === 'PENDING_COST'
                      ? 'bg-amber-600 text-white border-amber-600'
                      : 'bg-[#0F223D] text-white border-[#0F223D]'
                    : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-xs font-medium text-slate-500 border-b border-slate-200">
              <tr>
                <th className="px-4 py-2.5 text-left">PO / PR</th>
                <th className="px-4 py-2.5 text-left">Supplier</th>
                <th className="px-4 py-2.5 text-left">Dept / Order</th>
                <th className="px-4 py-2.5 text-left">Cost Check</th>
                <th className="px-4 py-2.5 text-right">Subtotal</th>
                <th className="px-4 py-2.5 text-right">Total</th>
                <th className="px-4 py-2.5 text-left">Status</th>
                <th className="px-4 py-2.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {scopedPos
                .filter((p) => {
                  if (registerFilter === 'PENDING_COST') {
                    return p.status === 'Pending Cost Approval' || p.costApprovalStatus === 'Pending Approval';
                  }
                  if (registerFilter === 'WITHIN_COST') return p.costApprovalStatus === 'Within Cost';
                  if (registerFilter === 'APPROVED_OVER') return p.costApprovalStatus === 'Approved';
                  return true;
                })
                .map((p) => {
                  const isPendingCost =
                    p.status === 'Pending Cost Approval' || p.costApprovalStatus === 'Pending Approval';
                  const isRejectedCost = p.status === 'Cost Rejected' || p.costApprovalStatus === 'Rejected';
                  return (
                    <tr key={p.id} className={`hover:bg-slate-50/70 ${isPendingCost ? 'bg-amber-50/40' : ''}`}>
                      <td className="px-4 py-3">
                        <div className="font-mono text-xs font-semibold text-[#0F223D]">{p.poNumber}</div>
                        <div className="font-mono text-xs text-slate-500">{p.prNumber}</div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-medium text-slate-900">{p.supplierName}</div>
                        <div className="text-xs text-slate-500">
                          {safeJsonParse<PoLineItem[]>(p.itemsJson, []).length} line item(s)
                          {p.grnNumber ? ` · GRN ${p.grnNumber}` : ''}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600">
                        <div>{p.department} · {p.category}</div>
                        <div className="font-mono text-slate-700">
                          {p.orderNo}
                          {p.buyerPoNumber ? ` · PO ${p.buyerPoNumber}` : ''}
                          {p.hasSavedCosting && p.costingVersionNo ? ` · Cost Rev ${p.costingVersionNo}` : ''}
                        </div>
                        {(p.buyerName || p.orderColour) && (
                          <div className="text-[11px] text-slate-500">
                            {[p.buyerName, p.styleNumber, p.orderColour ? `Colour: ${p.orderColour}` : ''].filter(Boolean).join(' · ')}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 text-[11px] whitespace-nowrap">
                        {isPendingCost ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-100 text-amber-800 border border-amber-200 font-semibold">
                            <ShieldAlert className="w-3 h-3" /> Needs Admin Approval
                          </span>
                        ) : isRejectedCost ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-rose-100 text-rose-800 border border-rose-200 font-semibold">
                            <XCircle className="w-3 h-3" /> Rejected Over-Cost
                          </span>
                        ) : p.costApprovalStatus === 'Approved' ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-sky-100 text-sky-800 border border-sky-200 font-semibold">
                            <CheckCircle2 className="w-3 h-3" /> Legacy Override
                          </span>
                        ) : p.costApprovalStatus === 'Within Cost' ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 font-semibold">
                            <Lock className="w-3 h-3" /> Within Costing
                          </span>
                        ) : (
                          <span className="text-slate-400">No costing link</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-xs tabular-nums">
                        {formatCurrency(p.subtotal, p.currency)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-xs font-semibold text-[#0F223D] tabular-nums">
                        {formatCurrency(p.totalAmount, p.currency)}
                      </td>
                      <td className="px-4 py-3">
                        {canEdit && (isAdmin || (!isPendingCost && !isRejectedCost)) ? (
                          <select
                            value={p.status}
                            onChange={(e) => advanceStatus(p, e.target.value)}
                            className="text-xs font-medium bg-slate-50 border border-slate-200 rounded px-2 py-1"
                          >
                            {PURCHASE_STATUSES.map((s) => (
                              <option key={s}>{s}</option>
                            ))}
                          </select>
                        ) : (
                          <StatusText status={p.status} />
                        )}
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          {isAdmin && isPendingCost && (
                            <button
                              type="button"
                              onClick={() => {
                                setReviewPo(p);
                                setReviewReason(p.costApprovalReason || '');
                              }}
                              className="px-2 py-1 rounded-md bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-semibold cursor-pointer inline-flex items-center gap-1"
                              title="Admin Manager: Approve or Reject over-cost PO"
                            >
                              <ShieldAlert className="w-3 h-3" /> Review
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setPreviewPo(p)}
                            className="p-1.5 rounded-md border border-slate-200 text-[#0F766E] hover:bg-teal-50 hover:border-teal-300 transition-colors cursor-pointer"
                            title="View & Print PO"
                            aria-label={`View ${p.poNumber}`}
                          >
                            <Eye className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => downloadPoPdf(p)}
                            className="p-1.5 rounded-md border border-slate-200 text-slate-600 hover:bg-slate-100 hover:border-slate-300 transition-colors cursor-pointer"
                            title="Download PDF"
                            aria-label={`Download PDF for ${p.poNumber}`}
                          >
                            <FileDown className="w-3.5 h-3.5" />
                          </button>
                          {canEdit && (
                            <button
                              type="button"
                              onClick={() => openEditPo(p, false)}
                              className="p-1.5 rounded-md border border-slate-200 text-[#0F223D] hover:bg-slate-100 hover:border-slate-300 transition-colors cursor-pointer"
                              title="Edit PO"
                              aria-label={`Edit ${p.poNumber}`}
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                          )}
                          {canCreate && (
                            <button
                              type="button"
                              onClick={() => openEditPo(p, true)}
                              className="p-1.5 rounded-md border border-slate-200 text-slate-500 hover:bg-slate-100 hover:border-slate-300 transition-colors cursor-pointer"
                              title="Duplicate PO"
                              aria-label={`Duplicate ${p.poNumber}`}
                            >
                              <Copy className="w-3.5 h-3.5" />
                            </button>
                          )}
                          {canDelete && (
                            <button
                              type="button"
                              onClick={() => setDeleteTarget(p)}
                              className="p-1.5 rounded-md border border-slate-200 text-rose-600 hover:bg-rose-50 hover:border-rose-300 transition-colors cursor-pointer"
                              title="Delete PO"
                              aria-label={`Delete ${p.poNumber}`}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Multi-Line PO Builder Modal */}
      <Modal
        open={modalOpen}
        title={editingPoId ? 'Edit Purchase Order' : 'Create Purchase Order'}
        onClose={() => setModalOpen(false)}
        maxWidth="max-w-5xl"
      >
        <form onSubmit={handleSave} className="space-y-5">
          {error && (
            <div className="p-3 rounded-md bg-rose-50 border border-rose-200 text-xs text-rose-800">
              {error}
            </div>
          )}

          {/* Template Picker Bar */}
          {!editingPoId && (
            <div className="p-3 rounded-md bg-slate-50 border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <span className="text-xs font-medium text-slate-700">Load / switch template:</span>
              <select
                value={activeTemplateId}
                onChange={(e) => {
                  const found = PO_TEMPLATES.find((t) => t.id === e.target.value);
                  if (found) applyTemplate(found);
                }}
                className={`${selectClass} sm:w-80 h-8 text-xs`}
              >
                <option value="">Choose a Fabric or Trims template...</option>
                {(['Fabric', 'Trims', 'Packing', 'Job Work'] as const).map((group) => (
                  <optgroup key={group} label={group}>
                    {PO_TEMPLATES.filter((t) => t.group === group).map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name} ({t.defaultTaxPct}% GST)
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
            </div>
          )}

          {/* Header Fields */}
          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
            <FormField label="PO Number (optional manual)">
              <input
                className={`${inputClass} font-mono`}
                placeholder="e.g. 2047 (auto if blank)"
                value={form.poNumber}
                onChange={(e) => setForm({ ...form, poNumber: e.target.value })}
              />
            </FormField>
            <FormField label="PO Date">
              <input
                type="date"
                className={inputClass}
                value={form.poDate}
                onChange={(e) => setForm({ ...form, poDate: e.target.value })}
              />
            </FormField>
            <FormField label="Delivery Date">
              <input
                type="date"
                className={inputClass}
                value={form.expectedDelivery}
                onChange={(e) => setForm({ ...form, expectedDelivery: e.target.value })}
              />
            </FormField>
            <FormField label="Final PO Heading">
              <select
                className={selectClass}
                value={form.documentTitle}
                onChange={(e) => setForm({ ...form, documentTitle: e.target.value })}
              >
                {PO_DOCUMENT_TITLES.map((t) => (
                  <option key={t} value={t}>{t}</option>
                ))}
              </select>
            </FormField>
            <FormField label="Department / Category" required>
              <select
                className={selectClass}
                value={form.department}
                onChange={(e) => {
                  const nextDept = e.target.value;
                  const nextMatches = filterSuppliersByDepartment(suppliers, nextDept);
                  const keepId = nextMatches.some((s) => String(s.id) === form.supplierId)
                    ? form.supplierId
                    : nextMatches.length === 1
                      ? String(nextMatches[0].id)
                      : '';
                  setForm({
                    ...form,
                    department: nextDept,
                    supplierId: keepId,
                    documentTitle: getDefaultDocumentTitle(nextDept, form.category),
                  });
                }}
              >
                {PO_DEPARTMENTS.map((d) => (
                  <option key={d} value={d}>{d}</option>
                ))}
              </select>
            </FormField>
            <FormField
              label={`Supplier (${filterSuppliersByDepartment(suppliers, form.department, undefined, editingPoId ? form.supplierId : null).length} ${form.department})`}
              required
            >
              <select
                className={selectClass}
                required
                value={form.supplierId}
                onChange={(e) => setForm({ ...form, supplierId: e.target.value })}
              >
                {(() => {
                  const deptSuppliers = filterSuppliersByDepartment(
                    suppliers,
                    form.department,
                    undefined,
                    editingPoId ? form.supplierId : null,
                  );
                  if (deptSuppliers.length === 0) {
                    return <option value="">No {form.department} suppliers added yet</option>;
                  }
                  return (
                    <>
                      <option value="">Select {form.department} supplier...</option>
                      {deptSuppliers.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.companyName}{s.category !== form.department ? ` (${s.category})` : ''}
                        </option>
                      ))}
                    </>
                  );
                })()}
              </select>
            </FormField>
            <FormField label="Linked Order (Buyer · PO · Style · Colour)">
              <select
                className={selectClass}
                value={form.orderId}
                onChange={(e) => {
                  const nextOrderId = e.target.value;
                  setForm({ ...form, orderId: nextOrderId });
                  const nextLabel = getOrderStyleLabel(nextOrderId);
                  if (nextLabel) {
                    setLineItems((rows) =>
                      rows.map((r) => (r.orderStyle?.trim() ? r : { ...r, orderStyle: nextLabel })),
                    );
                  }
                }}
              >
                {!activeBuyerId && <option value="">General / Multi-Order</option>}
                {scopedOrders.map((o) => (
                  <option key={o.id} value={o.id}>
                    {[o.orderNo, o.buyerName, o.buyerPoNumber ? `PO ${o.buyerPoNumber}` : '', o.styleNumber, o.colour].filter(Boolean).join(' · ')}
                  </option>
                ))}
              </select>
            </FormField>
            <FormField label="Sub-Category / Type">
              <input className={inputClass} value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} />
            </FormField>
            <FormField label="Status">
              <select className={selectClass} value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>
                {PURCHASE_STATUSES.map((s) => <option key={s}>{s}</option>)}
              </select>
            </FormField>
            <FormField label="Default GST %">
              <input
                type="number"
                step="0.5"
                min="0"
                className={inputClass}
                value={form.taxPct}
                onChange={(e) => setForm({ ...form, taxPct: Number(e.target.value) })}
              />
            </FormField>
            <FormField label="GST Format">
              <select
                className={selectClass}
                value={form.gstMode}
                onChange={(e) => setForm({ ...form, gstMode: e.target.value as PoGstMode })}
              >
                <option value="AUTO">Auto (TN: CGST+SGST / Else: IGST)</option>
                <option value="CGST_SGST">CGST + SGST</option>
                <option value="IGST">IGST</option>
              </select>
            </FormField>
            <FormField label="Currency">
              <select className={selectClass} value={form.currency} onChange={(e) => setForm({ ...form, currency: e.target.value })}>
                {CURRENCIES.map((c) => <option key={c}>{c}</option>)}
              </select>
            </FormField>
          </div>

          {/* Collapsible Delivery To & Signatories Options */}
          <div className="border border-slate-200 rounded-md bg-slate-50/70">
            <button
              type="button"
              onClick={() => setShowDocOptions((v) => !v)}
              className="w-full px-3.5 py-2 flex items-center justify-between text-xs font-semibold text-[#0F223D] cursor-pointer"
            >
              <span>Delivery To Address &amp; Signatories (Prepared By / Verified By / Authorised)</span>
              {showDocOptions ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
            </button>
            {showDocOptions && (
              <div className="px-3.5 pb-3.5 pt-2 border-t border-slate-200 grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
                <FormField label="Delivery To Name">
                  <input
                    className={inputClass}
                    value={form.deliveryToName}
                    onChange={(e) => setForm({ ...form, deliveryToName: e.target.value })}
                  />
                </FormField>
                <FormField label="Delivery To Address">
                  <textarea
                    rows={2}
                    className={`${textareaClass} text-xs`}
                    value={form.deliveryToAddress}
                    onChange={(e) => setForm({ ...form, deliveryToAddress: e.target.value })}
                  />
                </FormField>
                <div className="space-y-2">
                  <label className="flex items-center gap-2 text-xs text-slate-700 pt-1">
                    <input
                      type="checkbox"
                      checked={form.autoRoundOff}
                      onChange={(e) => setForm({ ...form, autoRoundOff: e.target.checked })}
                    />
                    Auto round off Net Amount to nearest rupee
                  </label>
                  {!form.autoRoundOff && (
                    <FormField label="Manual Round Off">
                      <input
                        type="number"
                        step="0.01"
                        className={inputClass}
                        value={form.manualRoundOff}
                        onChange={(e) => setForm({ ...form, manualRoundOff: Number(e.target.value) })}
                      />
                    </FormField>
                  )}
                </div>
                <FormField label="Prepared By (Printed Name)">
                  <input
                    className={inputClass}
                    placeholder="e.g. PONMANI"
                    value={form.preparedByName}
                    onChange={(e) => setForm({ ...form, preparedByName: e.target.value })}
                  />
                </FormField>
                <FormField label="Verified By (Optional)">
                  <input
                    className={inputClass}
                    value={form.verifiedByName}
                    onChange={(e) => setForm({ ...form, verifiedByName: e.target.value })}
                  />
                </FormField>
                <FormField label="Authorised Signatory (Optional)">
                  <input
                    className={inputClass}
                    value={form.authorisedByName}
                    onChange={(e) => setForm({ ...form, authorisedByName: e.target.value })}
                  />
                </FormField>
              </div>
            )}
          </div>

          {/* Live Order-Specific Fixed & Frozen Budget Mapping Panel */}
          {form.orderId && (
            budgetLoading ? (
              <div className="p-3 rounded-md bg-slate-50 border border-slate-200 text-xs text-slate-500">
                Loading Fixed &amp; Frozen Budget Sheet &amp; colour mapping for this order…
              </div>
            ) : orderBudget?.hasFixedCost ? (
              <div className="space-y-2">
                <div className="px-3 py-2 rounded-md bg-slate-50 border border-slate-200 text-xs text-slate-700 flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span className="font-semibold text-[#0F223D]">{orderBudget.buyerName || 'Buyer'}</span>
                  {orderBudget.buyerPoNumber && (
                    <>
                      <span className="text-slate-400">·</span>
                      <span className="font-mono">Buyer PO: {orderBudget.buyerPoNumber}</span>
                    </>
                  )}
                  <span className="text-slate-400">·</span>
                  <span className="font-medium">{orderBudget.styleNumber}</span>
                  {(orderBudget.availableColours?.length || orderBudget.colour) && (
                    <>
                      <span className="text-slate-400">·</span>
                      <span className="px-1.5 py-0.5 rounded bg-slate-200/80 text-[#0F223D] text-[10px] font-semibold">
                        Colours: {orderBudget.availableColours?.length ? orderBudget.availableColours.join(', ') : orderBudget.colour}
                      </span>
                    </>
                  )}
                  <span className="ml-auto inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-semibold border bg-white text-[#0F223D] border-slate-300">
                    {orderBudget.isLocked ? (
                      <>
                        <Lock className="w-3 h-3 text-emerald-700" />
                        <span className="text-emerald-800">Frozen Budget — PO ≤ Fixed Value Only</span>
                      </>
                    ) : (
                      <>
                        <ShieldAlert className="w-3 h-3 text-rose-600" />
                        <span className="text-rose-700">Not Frozen Yet — Lock Budget First</span>
                      </>
                    )}
                  </span>
                </div>
                <PoCostMappingPanel
                  title="Same-Order Fixed Budget Sheet Mapping (Buyer · PO · Style · Colour)"
                  versionLabel={orderBudget.costingVersionLabel}
                  orderQty={orderBudget.orderQty}
                  rows={liveEvaluation?.costingLineRollup ?? orderBudget.lineRollup ?? []}
                  evaluation={liveEvaluation}
                  defaultExpanded={true}
                  compact={true}
                />
              </div>
            ) : (
              <div className="p-3 rounded-md bg-rose-50 border border-rose-300 text-xs text-rose-900 flex items-center gap-2">
                <ShieldAlert className="w-4 h-4 text-rose-600 shrink-0" />
                <span>
                  No Fixed &amp; Frozen Budget Sheet exists for this order yet. Go to <strong>Budget Fixing</strong>, sync from the Cost Sheet, and click <strong>Save &amp; Fix Budget</strong> before creating a PO.
                </span>
              </div>
            )
          )}

          {/* Line Items Builder */}
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[#0F223D]">
                PO Line Items ({lineItems.length})
              </span>
              <div className="flex flex-wrap items-center gap-2">
                {orderBudget?.hasFixedCost && orderBudget.lineCaps && orderBudget.lineCaps.length > 0 && (
                  <button
                    type="button"
                    onClick={() => loadLinesFromOrderCosting()}
                    className={`${btnSecondary} h-8 px-2.5 text-xs border-[#0F766E]/40 text-[#0F766E] hover:bg-teal-50`}
                    title="Auto-fill PO lines from this order's saved costing"
                  >
                    <Sparkles className="w-3 h-3" /> Load Costing Lines
                  </button>
                )}
                <select
                  defaultValue=""
                  onChange={(e) => {
                    addAccessoryPreset(e.target.value);
                    e.target.value = '';
                  }}
                  className={`${selectClass} w-48 h-8 text-xs`}
                >
                  <option value="">+ Add accessory item</option>
                  {ACCESSORY_ITEM_PRESETS.map((acc) => (
                    <option key={acc.item} value={acc.item}>
                      {acc.item} ({acc.gstPct}% GST)
                    </option>
                  ))}
                </select>
                {inventory.length > 0 && (
                  <select
                    defaultValue=""
                    onChange={(e) => {
                      addFromInventory(e.target.value);
                      e.target.value = '';
                    }}
                    className={`${selectClass} w-48 h-8 text-xs`}
                  >
                    <option value="">+ Pull from stock master</option>
                    {inventory.map((inv) => (
                      <option key={inv.id} value={inv.id}>
                        {inv.itemCode} — {inv.itemName}
                      </option>
                    ))}
                  </select>
                )}
                <button
                  type="button"
                  onClick={() =>
                    setLineItems((prev) => [
                      ...prev,
                      {
                        ...emptyRow(form.department === 'Fabric' ? 'kg' : 'NOS', form.taxPct),
                        orderStyle: getOrderStyleLabel(form.orderId),
                      },
                    ])
                  }
                  className={btnSecondary}
                >
                  <Plus className="w-3.5 h-3.5" /> Add row
                </button>
              </div>
            </div>

            <div className="border border-slate-200 rounded-md overflow-x-auto">
              <table className="w-full text-xs min-w-[1060px]">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                  <tr>
                    <th className="px-2 py-2 text-center w-[4%]">SNo</th>
                    <th className="px-2 py-2 text-left w-[17%]">Order / Style</th>
                    <th className="px-2 py-2 text-left w-[16%]">Item Description</th>
                    {orderBudget?.hasFixedCost && (
                      <th className="px-2 py-2 text-left w-[14%]">Map to Costing Line</th>
                    )}
                    <th className="px-2 py-2 text-left w-[9%]">Color</th>
                    <th className="px-2 py-2 text-left w-[10%]">Size</th>
                    <th className="px-2 py-2 text-right w-[7%]">Qty</th>
                    <th className="px-2 py-2 text-left w-[6%]">Unit</th>
                    <th className="px-2 py-2 text-right w-[7%]">Rate</th>
                    <th className="px-2 py-2 text-right w-[6%]">GST %</th>
                    <th className="px-2 py-2 text-right w-[8%]">Amount</th>
                    <th className="px-1 py-2 w-8"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {lineItems.map((row, idx) => {
                    const lineEval = liveEvaluation?.lineResults.find((lr) => lr.rowIndex === idx);
                    const rowOver = Boolean(lineEval && (lineEval.rateExceeded || lineEval.budgetExceeded));
                    return (
                      <tr key={idx} className={rowOver ? 'bg-rose-50/70' : ''}>
                        <td className="px-1.5 py-2 text-center font-mono text-slate-500 align-top">
                          {idx + 1}
                        </td>
                        <td className="p-1.5 align-top">
                          <textarea
                            rows={2}
                            className={`${textareaClass} text-[11px] leading-tight py-1 min-h-[40px]`}
                            placeholder="e.g. 11545817/11620363&#10;E-COM - 761LU"
                            value={row.orderStyle || ''}
                            onChange={(e) => updateRow(idx, { orderStyle: e.target.value })}
                          />
                        </td>
                        <td className="p-1.5 align-top">
                          <input
                            className={`${inputClass} h-8 text-xs`}
                            placeholder="e.g. CARTON BOX-"
                            value={row.item}
                            onChange={(e) => updateRow(idx, { item: e.target.value })}
                          />
                          {row.spec && (
                            <input
                              className={`${inputClass} h-6 mt-1 text-[10px] text-slate-600`}
                              placeholder="Extra spec (optional)"
                              value={row.spec}
                              onChange={(e) => updateRow(idx, { spec: e.target.value })}
                            />
                          )}
                        </td>
                        {orderBudget?.hasFixedCost && (
                          <td className="p-1.5 align-top">
                            <select
                              className={`${selectClass} h-8 text-[11px] px-1.5 ${
                                rowOver ? 'border-rose-400 bg-rose-50 text-rose-900' : ''
                              }`}
                              value={row.costingLineKey || ''}
                              onChange={(e) => {
                                const cap = orderBudget.lineCaps?.find((c) => c.key === e.target.value);
                                updateRow(idx, {
                                  costingLineKey: cap?.key ?? '',
                                  costingLineLabel: cap?.label ?? '',
                                });
                              }}
                            >
                              <option value="">Auto / Bucket cap</option>
                              {(orderBudget.lineCaps ?? []).map((c) => (
                                <option key={c.key} value={c.key}>
                                  {c.group}: {c.label} (₹{c.fixedRate}/{c.unit})
                                </option>
                              ))}
                            </select>
                            {lineEval && lineEval.fixedRate > 0 && (
                              <div className={`text-[10px] mt-0.5 font-mono ${rowOver ? 'text-rose-700 font-semibold' : 'text-emerald-700'}`}>
                                Fix: ₹{lineEval.fixedRate}/{lineEval.unit} · {rowOver ? 'OVER' : 'OK'}
                              </div>
                            )}
                          </td>
                        )}
                        <td className="p-1.5 align-top">
                          <input
                            list="po-order-colours"
                            className={`${inputClass} h-8 text-xs`}
                            placeholder={orderBudget?.colour || 'Color'}
                            value={row.colour}
                            onChange={(e) => updateRow(idx, { colour: e.target.value })}
                          />
                        </td>
                        <td className="p-1.5 align-top">
                          <input
                            className={`${inputClass} h-8 text-xs`}
                            placeholder="58 x 40 x 38"
                            value={row.size || ''}
                            onChange={(e) => updateRow(idx, { size: e.target.value })}
                          />
                        </td>
                        <td className="p-1.5 align-top">
                          <input
                            type="number"
                            step="0.01"
                            min="0"
                            className={`${inputClass} h-8 text-xs text-right font-mono`}
                            value={row.qty}
                            onChange={(e) => updateRow(idx, { qty: Number(e.target.value) })}
                          />
                        </td>
                        <td className="p-1.5 align-top">
                          <select
                            className={`${selectClass} h-8 text-xs px-1`}
                            value={row.unit}
                            onChange={(e) => updateRow(idx, { unit: e.target.value })}
                          >
                            {PO_UNITS.map((u) => <option key={u}>{u}</option>)}
                          </select>
                        </td>
                        <td className="p-1.5 align-top">
                          <input
                            type="number"
                            step="0.01"
                            min="0"
                            className={`${inputClass} h-8 text-xs text-right font-mono ${
                              lineEval?.rateExceeded ? 'border-rose-500 text-rose-800 font-semibold' : ''
                            }`}
                            value={row.rate}
                            onChange={(e) => updateRow(idx, { rate: Number(e.target.value) })}
                          />
                        </td>
                        <td className="p-1.5 align-top">
                          <input
                            type="number"
                            step="0.5"
                            min="0"
                            max="28"
                            className={`${inputClass} h-8 text-xs text-right font-mono`}
                            value={row.gstPct ?? form.taxPct}
                            onChange={(e) => updateRow(idx, { gstPct: Number(e.target.value) })}
                          />
                        </td>
                        <td className={`p-2 text-right font-mono font-semibold whitespace-nowrap align-top ${rowOver ? 'text-rose-700' : 'text-[#0F223D]'}`}>
                          {formatNumber(Number(row.qty || 0) * Number(row.rate || 0), 2)}
                        </td>
                        <td className="p-1 text-center align-top">
                          <button
                            type="button"
                            onClick={() => setLineItems((prev) => prev.length > 1 ? prev.filter((_, i) => i !== idx) : prev)}
                            className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                            aria-label="Remove item"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {orderBudget?.availableColours && orderBudget.availableColours.length > 0 && (
                <datalist id="po-order-colours">
                  {orderBudget.availableColours.map((col) => (
                    <option key={col} value={col} />
                  ))}
                </datalist>
              )}
            </div>
          </div>

          {/* Totals + Declaration */}
          <div className="grid md:grid-cols-12 gap-4 items-start">
            <div className="md:col-span-7 space-y-3">
              {editingPoId && (
                <div className="grid sm:grid-cols-2 gap-3">
                  <FormField label="GRN Number">
                    <input className={inputClass} value={form.grnNumber} onChange={(e) => setForm({ ...form, grnNumber: e.target.value })} />
                  </FormField>
                  <FormField label="Supplier Invoice Number">
                    <input className={inputClass} value={form.invoiceNumber} onChange={(e) => setForm({ ...form, invoiceNumber: e.target.value })} />
                  </FormField>
                </div>
              )}
              <FormField label="Declaration (printed at bottom-left of Final PO)">
                <textarea
                  rows={4}
                  className={`${textareaClass} text-xs leading-relaxed`}
                  value={form.notes}
                  onChange={(e) => setForm({ ...form, notes: e.target.value })}
                  placeholder={DEFAULT_PO_DECLARATION}
                />
              </FormField>
              {liveTotals.netAmount > 0 && (
                <div className="p-2.5 rounded-md bg-slate-50 border border-slate-200 text-[11px] text-slate-800">
                  <span className="font-semibold text-[#0F223D]">Amount in Words: </span>
                  <span className="font-medium">{liveTotals.amountInWords}</span>
                </div>
              )}
            </div>
            <div className="md:col-span-5 bg-slate-50 border border-slate-200 rounded-lg p-4 space-y-1.5 text-xs">
              <div className="flex justify-between text-slate-600">
                <span>Total Qty</span>
                <span className="font-mono font-semibold text-slate-800">
                  {Number.isInteger(liveTotals.totalQty) ? liveTotals.totalQty : liveTotals.totalQty.toFixed(2)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-600">Subtotal</span>
                <span className="font-mono font-medium">{formatCurrency(subtotal, form.currency)}</span>
              </div>
              {liveTotals.isInterState ? (
                <div className="flex justify-between">
                  <span className="text-slate-600">IGST Amount</span>
                  <span className="font-mono font-medium">{formatCurrency(liveTotals.igstAmount, form.currency)}</span>
                </div>
              ) : (
                <>
                  <div className="flex justify-between">
                    <span className="text-slate-600">CGST Amount</span>
                    <span className="font-mono font-medium">{formatCurrency(liveTotals.cgstAmount, form.currency)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-600">SGST Amount</span>
                    <span className="font-mono font-medium">{formatCurrency(liveTotals.sgstAmount, form.currency)}</span>
                  </div>
                </>
              )}
              {Math.abs(liveTotals.roundOff) >= 0.005 && (
                <div className="flex justify-between">
                  <span className="text-slate-600">Round Off</span>
                  <span className="font-mono font-medium">{liveTotals.roundOff.toFixed(2)}</span>
                </div>
              )}
              <div className="pt-2 border-t border-slate-300 flex justify-between text-sm font-bold text-[#0F223D]">
                <span>Net Amount</span>
                <span className="font-mono">{formatCurrency(grandTotal, form.currency)}</span>
              </div>
            </div>
          </div>

          {/* Strict Fixed & Frozen Budget Restriction Gate */}
          {isOrderBudgetUnfrozen && (
            <div className="p-3.5 rounded-lg bg-rose-50 border border-rose-300 space-y-1 text-xs text-rose-950">
              <div className="font-semibold flex items-center gap-1.5 text-rose-900">
                <ShieldAlert className="w-4 h-4 text-rose-600 shrink-0" />
                Blocked: Budget Sheet Must Be Fixed &amp; Frozen First
              </div>
              <p className="text-[11px] text-rose-900">
                Purchase Orders can only be created or updated after the order&apos;s Budget Sheet is synced from Cost Sheet and locked with <strong>Save &amp; Fix Budget</strong>.
              </p>
            </div>
          )}

          {!isOrderBudgetUnfrozen && isOverCost && (
            <div className="p-3.5 rounded-lg bg-rose-50 border border-rose-300 space-y-1.5 text-xs text-rose-950">
              <div className="font-semibold flex items-center gap-1.5 text-rose-900">
                <Lock className="w-4 h-4 text-rose-600 shrink-0" />
                Blocked: Above Fixed &amp; Frozen Budget Value
              </div>
              <p className="text-[11px] text-rose-900">
                You can make Purchase Orders <strong>at or below</strong> the fixed &amp; frozen budget value only. Above-budget values are strictly restricted.
                To allow a higher rate or amount, ask Managing Director / Admin to unlock and update the <strong>Fixed Budget Sheet</strong> first.
              </p>
              {liveEvaluation?.violations?.[0]?.message && (
                <div className="text-[11px] font-mono font-semibold text-rose-800 bg-white/80 border border-rose-200 rounded px-2.5 py-1.5">
                  {liveEvaluation.violations[0].message}
                </div>
              )}
            </div>
          )}

          {form.orderId && !budgetLoading && orderBudget?.isLocked && !isOverCost && (
            <div className="px-3 py-2 rounded-md bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
              <span>
                Within Fixed &amp; Frozen Budget ({orderBudget.costingVersionLabel}) — OK to {editingPoId ? 'update' : 'create'} this Purchase Order.
              </span>
            </div>
          )}

          <div className="flex flex-wrap justify-between items-center gap-2 pt-2 border-t border-slate-200">
            <button
              type="button"
              onClick={() => setDraftPreviewData(buildCurrentDraftPrintable())}
              className={btnSecondary}
            >
              <Eye className="w-3.5 h-3.5" /> Preview Final PO Format
            </button>
            <div className="flex flex-wrap justify-end gap-2">
              <button type="button" onClick={() => setModalOpen(false)} className={btnSecondary}>
                Cancel
              </button>
              <button
                type="submit"
                disabled={isPoBlocked}
                className={
                  isPoBlocked
                    ? 'inline-flex items-center justify-center gap-1.5 h-9 px-4 text-xs font-semibold text-white bg-slate-400 rounded-md cursor-not-allowed'
                    : btnTeal
                }
              >
                {isPoBlocked ? (
                  <>
                    <Lock className="w-3.5 h-3.5" /> Blocked (Above / Un-Frozen Budget)
                  </>
                ) : editingPoId ? (
                  'Update Purchase Order'
                ) : (
                  'Save Purchase Order'
                )}
              </button>
            </div>
          </div>
        </form>
      </Modal>

      {/* Official Print-Ready Final PO Preview Modal (Matches PO No. 2047 Format) */}
      <Modal
        open={Boolean(previewPo || draftPreviewData)}
        title={
          previewPo
            ? `Final PO Preview — ${previewPo.poNumber}`
            : draftPreviewData?.poNumber
              ? `Final PO Draft Preview — ${draftPreviewData.poNumber}`
              : 'Blank Accessory Purchase Order Template'
        }
        onClose={() => {
          setPreviewPo(null);
          setDraftPreviewData(null);
        }}
        maxWidth="max-w-5xl"
      >
        {(() => {
          const activePrintable = previewPo ? toPrintableFromRow(previewPo) : draftPreviewData;
          if (!activePrintable) return null;
          return (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-200">
                <div className="text-xs text-slate-600">
                  {previewPo
                    ? `${previewPo.department} · ${previewPo.category} · ${previewPo.status}`
                    : 'Official Ayngaran Apparels A4 print format — ready to print or download PDF'}
                </div>
                <div className="flex flex-wrap gap-2">
                  {previewPo && canCreate && (
                    <button
                      type="button"
                      onClick={() => {
                        openEditPo(previewPo, true);
                        setPreviewPo(null);
                      }}
                      className={btnSecondary}
                    >
                      <Copy className="w-3.5 h-3.5" /> Reuse as template
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => printAccessoryPoDocument(activePrintable)}
                    className={btnSecondary}
                  >
                    <Printer className="w-3.5 h-3.5" /> Print (A4)
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      previewPo ? downloadPoPdf(previewPo) : downloadPrintablePdf(activePrintable)
                    }
                    className={btnPrimary}
                  >
                    <FileDown className="w-3.5 h-3.5" /> Download Final PO PDF
                  </button>
                </div>
              </div>

              <div className="bg-slate-100 p-3 sm:p-5 rounded-lg border border-slate-200 overflow-x-auto">
                <div className="bg-white shadow-sm p-4 sm:p-6 mx-auto max-w-[820px]">
                  <AccessoryPoDocument po={activePrintable} />
                </div>
              </div>
            </div>
          );
        })()}
      </Modal>

      {/* Admin Manager Over-Cost Approval Review Modal */}
      <Modal
        open={Boolean(reviewPo)}
        title={`Admin Manager Approval — ${reviewPo?.poNumber ?? ''}`}
        onClose={() => setReviewPo(null)}
        maxWidth="max-w-2xl"
      >
        {reviewPo && (() => {
          const violations = safeJsonParse<PoCostViolation[]>(reviewPo.costVarianceJson, []);
          return (
            <div className="space-y-4 text-xs">
              <div className="p-3 rounded-md bg-amber-50 border border-amber-200 text-amber-950 space-y-1">
                <div className="font-semibold">
                  Order {reviewPo.orderNo} · Supplier: {reviewPo.supplierName} · Total:{' '}
                  {formatCurrency(reviewPo.totalAmount, reviewPo.currency)}
                </div>
                {reviewPo.costApprovalReason && (
                  <div>
                    <span className="font-medium">Requester Reason:</span> {reviewPo.costApprovalReason}
                  </div>
                )}
              </div>

              {violations.length > 0 && (
                <div className="border border-rose-200 rounded-md overflow-hidden">
                  <div className="bg-rose-50 px-3 py-2 font-semibold text-rose-900 border-b border-rose-200">
                    Fixed Costing Variances Exceeded ({violations.length})
                  </div>
                  <ul className="divide-y divide-rose-100 p-3 space-y-1.5 text-rose-900 bg-white">
                    {violations.map((v, idx) => (
                      <li key={idx} className="pt-1.5 first:pt-0">{v.message}</li>
                    ))}
                  </ul>
                </div>
              )}

              <div className="p-3 rounded-md bg-rose-50 border border-rose-200 text-rose-900">
                Strict frozen-budget rule is active: Purchase Orders above the frozen Budget Sheet cannot be approved. Reject this legacy PO and either lower the PO rate/qty or update &amp; re-freeze the order&apos;s Budget Sheet.
              </div>

              <FormField label="Rejection Note (optional)">
                <textarea
                  rows={2}
                  className={`${textareaClass} text-xs`}
                  value={reviewReason}
                  onChange={(e) => setReviewReason(e.target.value)}
                  placeholder="Reason for rejecting this legacy over-budget PO..."
                />
              </FormField>

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
                <button type="button" onClick={() => setReviewPo(null)} className={btnSecondary}>
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={reviewBusy}
                  onClick={() => void handleAdminCostReject()}
                  className={btnDanger}
                >
                  <XCircle className="w-3.5 h-3.5" /> Reject Legacy Over-Budget PO
                </button>
              </div>
            </div>
          );
        })()}
      </Modal>

      <ConfirmDeleteModal
        open={Boolean(deleteTarget)}
        title="Delete Purchase Order"
        entityLabel={
          <>
            purchase order <span className="font-mono font-semibold text-[#0F223D]">{deleteTarget?.poNumber}</span>{' '}
            ({deleteTarget?.supplierName})
          </>
        }
        hint="Linked finance records will remain intact."
        buttonLabel="Delete PO"
        busy={deleting}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => void confirmDelete()}
      />
        </>
      )}
    </div>
  );
}

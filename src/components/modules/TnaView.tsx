import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BellRing,
  CalendarClock,
  CalendarPlus,
  Download,
  Factory,
  Layers,
  Loader2,
  Mail,
  MessageSquare,
  Plus,
  RefreshCw,
  ShoppingBag,
  Sparkles,
  Users,
} from 'lucide-react';
import { TaskCommsComposerModal, type CommsEmployee, type ComposerTarget } from './TaskCommsView.tsx';
import { TnaDelayAlertsModal } from './TnaDelayAlertsModal.tsx';
import { authFetch } from '../../lib/firebase.ts';
import { formatNumber, PRODUCTION_STAGES } from '../../lib/erp-constants.ts';
import { exportToCsv } from '../../lib/export-utils.ts';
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
  buyerPoNumber?: string;
  buyerName?: string;
  orderQty?: number;
  deliveryDate?: string;
  shipmentDate?: string;
}

interface SupplierOption {
  id: number;
  supplierCode?: string;
  companyName: string;
  category?: string;
}

interface PoOption {
  id: number;
  poNumber: string;
  orderId?: number | null;
  supplierId?: number;
  department?: string;
  status?: string;
  expectedDelivery?: string;
}

interface TnaTask {
  id: number;
  orderId: number;
  buyerId?: number | null;
  buyerCode?: string;
  buyerPoNumber?: string;
  orderNo: string;
  orderQty?: number;
  deliveryDate?: string;
  shipmentDate?: string;
  buyerName: string;
  styleNumber: string;
  milestone: string;
  department: string;
  responsibleName: string;
  supplierId?: number | null;
  supplierName?: string;
  supplierCategory?: string;
  poId?: number | null;
  poNumber?: string;
  poStatus?: string;
  poDepartment?: string;
  poExpectedDelivery?: string;
  poTotalAmount?: number;
  poCurrency?: string;
  syncSource?: string;
  lastSyncedAt?: string;
  plannedStart: string;
  plannedEnd: string;
  actualStart: string;
  actualEnd: string;
  status: string;
  dependency: string;
  sortOrder: number;
  remarks: string;
  managerPhone?: string;
  managerEmail?: string;
  isOverdue: boolean;
}

interface OrderSummary {
  orderId: number;
  orderNo: string;
  buyerId: number;
  buyerCode: string;
  buyerName: string;
  buyerPoNumber: string;
  styleNumber: string;
  orderQty: number;
  deliveryDate: string;
  orderStatus: string;
  merchandiserName: string;
  tnaTotal: number;
  tnaCompleted: number;
  tnaInProgress: number;
  tnaOverdue: number;
  tnaProgressPct: number;
  nextMilestone: string;
  linkedPosCount: number;
  linkedPosValue: number;
  linkedPosNumbers: Array<{ id: number; poNumber: string; status: string; department: string; expectedDelivery: string }>;
  linkedChallansCount: number;
  linkedSuppliers: Array<{ id: number; name: string; category: string }>;
  stages: { cutting: number; printEmb: number; sewing: number; finishing: number; packing: number };
  todayOutputQty: number;
  latestLogDate: string;
}

interface SupplierSummary {
  supplierId: number;
  supplierCode: string;
  supplierName: string;
  category: string;
  ordersCount: number;
  orders: Array<{ id: number; orderNo: string; buyerPoNumber: string; styleNumber: string }>;
  posCount: number;
  openPosCount: number;
  posValue: number;
  challansCount: number;
  openChallansCount: number;
  milestonesTotal: number;
  milestonesCompleted: number;
  milestonesInProgress: number;
  milestonesOverdue: number;
  nextDueDate: string;
}

interface DailyProdRow {
  id: number;
  logDate: string;
  orderId: number;
  orderNo: string;
  buyerId: number | null;
  buyerCode: string;
  buyerName: string;
  buyerPoNumber: string;
  styleNumber: string;
  orderQty: number;
  stage: string;
  lineNumber: string;
  supervisorName: string;
  operatorCount: number;
  targetQty: number;
  actualQty: number;
  rejectedQty: number;
  reworkQty: number;
  goodQty: number;
  efficiencyPct: number;
  cumulativeStageGood: number;
  stageProgressPct: number;
  notes: string;
}

interface TodayProdSummary {
  date: string;
  targetQty: number;
  actualQty: number;
  goodQty: number;
  rejectedQty: number;
  reworkQty: number;
  avgEfficiencyPct: number;
  entries: number;
}

const DEPARTMENTS = ['Merchandising', 'Fabric', 'Purchasing', 'Quality', 'Production', 'Dispatch'];
const TNA_STATUSES = ['Pending', 'In Progress', 'Completed', 'Delayed'];

function syncBadgeClass(src?: string): string {
  switch ((src || '').toLowerCase()) {
    case 'po':
      return 'bg-sky-50 text-sky-700 border-sky-200';
    case 'grn':
      return 'bg-emerald-50 text-emerald-700 border-emerald-200';
    case 'jobwork':
      return 'bg-violet-50 text-violet-700 border-violet-200';
    case 'production':
      return 'bg-teal-50 text-teal-700 border-teal-200';
    case 'quality':
      return 'bg-amber-50 text-amber-700 border-amber-200';
    case 'shipment':
      return 'bg-indigo-50 text-indigo-700 border-indigo-200';
    case 'sample':
    case 'trims':
    case 'costing':
      return 'bg-slate-100 text-slate-700 border-slate-200';
    default:
      return 'bg-slate-50 text-slate-500 border-slate-200';
  }
}

export function TnaView({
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
  const [activeTab, setActiveTab] = useState<'milestones' | 'orders' | 'suppliers' | 'production'>('milestones');
  const [tasks, setTasks] = useState<TnaTask[]>([]);
  const [orders, setOrders] = useState<OrderOption[]>([]);
  const [suppliers, setSuppliers] = useState<SupplierOption[]>([]);
  const [pos, setPos] = useState<PoOption[]>([]);
  const [orderSummaries, setOrderSummaries] = useState<OrderSummary[]>([]);
  const [supplierSummaries, setSupplierSummaries] = useState<SupplierSummary[]>([]);
  const [dailyProduction, setDailyProduction] = useState<DailyProdRow[]>([]);
  const [todaySummary, setTodaySummary] = useState<TodayProdSummary>({
    date: new Date().toISOString().slice(0, 10),
    targetQty: 0,
    actualQty: 0,
    goodQty: 0,
    rejectedQty: 0,
    reworkQty: 0,
    avgEfficiencyPct: 0,
    entries: 0,
  });

  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [commsEmployees, setCommsEmployees] = useState<CommsEmployee[]>([]);
  const [commsTarget, setCommsTarget] = useState<ComposerTarget | null>(null);
  const [delayModalOpen, setDelayModalOpen] = useState(false);
  const [delayModalTab, setDelayModalTab] = useState<'delayed' | 'setup' | 'history'>('delayed');
  const [alertingTaskId, setAlertingTaskId] = useState<number | null>(null);

  async function handleQuickDelayAlert(task: TnaTask) {
    if (!canEdit) return;
    setAlertingTaskId(task.id);
    setError('');
    setNotice('');
    try {
      const res = await authFetch(`/api/tna/delay-alerts/send/${task.id}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ force: true }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Failed to send T&A delay alert.');
      if (data.missingContact) {
        setError(`No manager WhatsApp or Email configured for "${task.milestone}". Opening Manager Setup...`);
        setDelayModalTab('setup');
        setDelayModalOpen(true);
      } else if (data.sentCount > 0 && data.failedCount === 0) {
        setNotice(`Delay alert sent (${data.sentCount}) for "${task.milestone}".`);
      } else {
        const firstErr = data.details?.find((d: { error?: string }) => d.error)?.error;
        setError(firstErr || `Sent ${data.sentCount}, failed ${data.failedCount} for "${task.milestone}". Open Delay Alerts → History for details.`);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to send delay alert.');
    } finally {
      setAlertingTaskId(null);
    }
  }

  async function openTnaComms(task: TnaTask, channel: 'WhatsApp' | 'Email') {
    let empList = commsEmployees;
    if (empList.length === 0) {
      const resp = await authFetch('/api/comms/tasks');
      if (resp.ok) {
        const data = await resp.json();
        empList = (data.employees ?? []) as CommsEmployee[];
        setCommsEmployees(empList);
      }
    }
    const matched = empList.find(
      (e) => task.responsibleName && e.fullName.toLowerCase() === task.responsibleName.toLowerCase(),
    );
    setCommsTarget({
      sourceType: 'tna',
      sourceId: task.id,
      taskCode: task.orderNo || `TNA-${task.id}`,
      taskTitle: task.milestone,
      department: task.department || 'Merchandising',
      description: `${task.buyerName || ''} ${task.styleNumber ? `· Style ${task.styleNumber}` : ''} ${task.poNumber ? `· PO ${task.poNumber}` : ''}`.trim(),
      priority: task.status === 'Delayed' ? 'Urgent' : 'Medium',
      assignedDate: task.plannedStart || new Date().toISOString().slice(0, 10),
      dueDate: task.plannedEnd || '',
      status: task.status,
      recipientEmployeeId: matched?.id ?? null,
      recipientName: matched?.fullName || task.responsibleName || '',
      recipientPhone: matched?.phone || '',
      recipientEmail: matched?.email || '',
      defaultChannel: channel,
      defaultEventType: 'MANUAL_FOLLOWUP',
    });
  }

  // Filters
  const [filterOrderId, setFilterOrderId] = useState('');
  const [filterSupplierId, setFilterSupplierId] = useState('');
  const [filterDept, setFilterDept] = useState('');
  const [filterStatus, setFilterStatus] = useState('');
  const [overdueOnly, setOverdueOnly] = useState(false);
  const [prodDateFilter, setProdDateFilter] = useState('');
  const [prodStageFilter, setProdStageFilter] = useState('');

  // Generator
  const [genOrderId, setGenOrderId] = useState('');
  const [generating, setGenerating] = useState(false);
  const [confirmReplaceOrderId, setConfirmReplaceOrderId] = useState<number | null>(null);

  // Inline save busy tracking
  const [savingTaskId, setSavingTaskId] = useState<number | null>(null);

  // Add / Edit Milestone modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<TnaTask | null>(null);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    orderId: '',
    styleNumber: '',
    milestone: '',
    department: 'Merchandising',
    responsibleName: '',
    supplierId: '',
    poId: '',
    plannedStart: '',
    plannedEnd: '',
    actualStart: '',
    actualEnd: '',
    status: 'Pending',
    dependency: '',
    remarks: '',
    managerPhone: '',
    managerEmail: '',
  });

  // Quick Daily Production modal
  const [prodModalOpen, setProdModalOpen] = useState(false);
  const [savingProd, setSavingProd] = useState(false);
  const [prodForm, setProdForm] = useState({
    orderId: '',
    stage: 'Sewing',
    logDate: new Date().toISOString().slice(0, 10),
    lineNumber: 'Line 01',
    supervisorName: '',
    operatorCount: 25,
    targetQty: 500,
    actualQty: 480,
    rejectedQty: 4,
    reworkQty: 6,
    notes: '',
  });

  // Delete modal
  const [deleteTarget, setDeleteTarget] = useState<TnaTask | null>(null);
  const [deleting, setDeleting] = useState(false);

  async function loadAll(dateOverride?: string) {
    setLoading(true);
    setError('');
    try {
      const qs = new URLSearchParams();
      if (activeBuyerId) qs.set('buyerId', String(activeBuyerId));
      const d = dateOverride !== undefined ? dateOverride : prodDateFilter;
      if (d) qs.set('date', d);
      const ovUrl = `/api/tna/overview${qs.toString() ? `?${qs.toString()}` : ''}`;

      const [tRes, oRes, sRes, poRes, ovRes] = await Promise.all([
        authFetch('/api/tna'),
        authFetch('/api/orders'),
        authFetch('/api/suppliers'),
        authFetch('/api/purchasing'),
        authFetch(ovUrl),
      ]);
      if (!tRes.ok) throw new Error((await tRes.json().catch(() => ({}))).error || 'Failed to load T&A tasks.');
      if (!oRes.ok) throw new Error((await oRes.json().catch(() => ({}))).error || 'Failed to load orders.');
      const tData: TnaTask[] = await tRes.json();
      const oData: OrderOption[] = await oRes.json();
      setTasks(tData);
      setOrders(oData);
      if (sRes.ok) {
        const sData = await sRes.json();
        setSuppliers(Array.isArray(sData) ? sData : []);
      }
      if (poRes.ok) {
        const pData = await poRes.json();
        setPos(Array.isArray(pData) ? pData : []);
      }
      if (ovRes.ok) {
        const ovData = await ovRes.json();
        setOrderSummaries(Array.isArray(ovData.orderSummaries) ? ovData.orderSummaries : []);
        setSupplierSummaries(Array.isArray(ovData.supplierSummaries) ? ovData.supplierSummaries : []);
        setDailyProduction(Array.isArray(ovData.dailyProduction) ? ovData.dailyProduction : []);
        if (ovData.todaySummary) setTodaySummary(ovData.todaySummary);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to load T&A calendar.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadAll();
  }, [activeBuyerId]);

  const visibleOrders = useMemo(() => {
    if (!activeBuyerId) return orders;
    return orders.filter((o) => Number(o.buyerId) === activeBuyerId);
  }, [orders, activeBuyerId]);

  const visibleOrderIds = useMemo(() => new Set(visibleOrders.map((o) => o.id)), [visibleOrders]);

  useEffect(() => {
    if (activeBuyerId) {
      setFilterOrderId((cur) => (cur && visibleOrderIds.has(Number(cur)) ? cur : ''));
      setGenOrderId((cur) => {
        if (cur && visibleOrderIds.has(Number(cur))) return cur;
        return visibleOrders[0] ? String(visibleOrders[0].id) : '';
      });
    } else if (!genOrderId && orders.length > 0) {
      setGenOrderId(String(orders[0].id));
    }
  }, [activeBuyerId, visibleOrders, visibleOrderIds, orders, genOrderId]);

  const scopedTasks = useMemo(() => {
    if (!activeBuyerId) return tasks;
    return tasks.filter((t) => Number(t.buyerId) === activeBuyerId || visibleOrderIds.has(t.orderId));
  }, [tasks, activeBuyerId, visibleOrderIds]);

  const filtered = useMemo(() => {
    return scopedTasks.filter((t) => {
      if (filterOrderId && String(t.orderId) !== filterOrderId) return false;
      if (filterSupplierId && String(t.supplierId || '') !== filterSupplierId) return false;
      if (filterDept && t.department !== filterDept) return false;
      if (filterStatus && t.status !== filterStatus) return false;
      if (overdueOnly && !t.isOverdue) return false;
      return true;
    });
  }, [scopedTasks, filterOrderId, filterSupplierId, filterDept, filterStatus, overdueOnly]);

  const filteredOrderSummaries = useMemo(() => {
    return orderSummaries.filter((o) => {
      if (filterOrderId && String(o.orderId) !== filterOrderId) return false;
      if (filterSupplierId && !o.linkedSuppliers.some((s) => String(s.id) === filterSupplierId)) return false;
      if (overdueOnly && o.tnaOverdue === 0) return false;
      return true;
    });
  }, [orderSummaries, filterOrderId, filterSupplierId, overdueOnly]);

  const filteredSupplierSummaries = useMemo(() => {
    return supplierSummaries.filter((s) => {
      if (filterSupplierId && String(s.supplierId) !== filterSupplierId) return false;
      if (filterOrderId && !s.orders.some((o) => String(o.id) === filterOrderId)) return false;
      if (overdueOnly && s.milestonesOverdue === 0) return false;
      return true;
    });
  }, [supplierSummaries, filterOrderId, filterSupplierId, overdueOnly]);

  const filteredDailyProd = useMemo(() => {
    return dailyProduction.filter((p) => {
      if (filterOrderId && String(p.orderId) !== filterOrderId) return false;
      if (prodStageFilter && p.stage !== prodStageFilter) return false;
      return true;
    });
  }, [dailyProduction, filterOrderId, prodStageFilter]);

  const ordersMissingTna = useMemo(
    () => orderSummaries.filter((o) => o.tnaTotal === 0).length,
    [orderSummaries],
  );

  const kpis = useMemo(() => {
    const scope = filterOrderId ? scopedTasks.filter((t) => String(t.orderId) === filterOrderId) : scopedTasks;
    const total = scope.length;
    const completed = scope.filter((t) => t.status === 'Completed').length;
    const inProgress = scope.filter((t) => t.status === 'In Progress').length;
    const overdue = scope.filter((t) => t.isOverdue).length;
    const linkedPos = orderSummaries.reduce((s, o) => s + o.linkedPosCount, 0);
    const linkedChallans = orderSummaries.reduce((s, o) => s + o.linkedChallansCount, 0);
    const todayGood = orderSummaries.reduce((s, o) => s + o.todayOutputQty, 0);
    return { total, completed, inProgress, overdue, linkedPos, linkedChallans, todayGood };
  }, [scopedTasks, filterOrderId, orderSummaries]);

  async function handleSync(orderId?: number, createMissing = false) {
    setSyncing(true);
    setError('');
    setNotice('');
    try {
      const res = await authFetch('/api/tna/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          orderId: orderId || undefined,
          buyerId: !orderId && activeBuyerId ? activeBuyerId : undefined,
          createMissing,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Sync failed.');
      setNotice(
        `Synced ${data.ordersSynced ?? 0} order(s) with POs, Suppliers, Job Work & Production — ${data.created ?? 0} milestones created, ${data.updated ?? 0} updated.`,
      );
      await loadAll();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to sync T&A calendar.');
    } finally {
      setSyncing(false);
    }
  }

  async function handleGenerate(orderIdNum: number, replace = false) {
    setGenerating(true);
    setError('');
    setNotice('');
    try {
      const res = await authFetch(`/api/tna/generate/${orderIdNum}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ replace }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 409 && !replace) {
        setConfirmReplaceOrderId(orderIdNum);
        return;
      }
      if (!res.ok) throw new Error(data.error || 'Failed to generate T&A calendar.');
      setConfirmReplaceOrderId(null);
      setFilterOrderId(String(orderIdNum));
      setNotice(`Generated & synced ${data.count || 18}-milestone Time & Action calendar.`);
      await loadAll();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to generate T&A calendar.');
    } finally {
      setGenerating(false);
    }
  }

  async function inlinePatch(task: TnaTask, patch: Partial<TnaTask>) {
    if (!canEdit) return;
    setSavingTaskId(task.id);
    setError('');
    try {
      const res = await authFetch(`/api/tna/${task.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Failed to update task.');
      const today = new Date().toISOString().slice(0, 10);
      setTasks((prev) =>
        prev.map((row) => {
          if (row.id !== task.id) return row;
          const next = { ...row, ...patch };
          if (patch.supplierId !== undefined) {
            const sup = suppliers.find((s) => s.id === Number(patch.supplierId));
            next.supplierName = sup?.companyName ?? '';
            next.supplierCategory = sup?.category ?? '';
          }
          next.isOverdue = next.status !== 'Completed' && Boolean(next.plannedEnd) && next.plannedEnd < today;
          return next;
        }),
      );
      if (patch.supplierId !== undefined || patch.status !== undefined) {
        void loadAll();
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Update failed.');
    } finally {
      setSavingTaskId(null);
    }
  }

  function openAddModal() {
    const preOrder = visibleOrders.find((o) => String(o.id) === (filterOrderId || genOrderId)) || visibleOrders[0];
    setEditing(null);
    setForm({
      orderId: preOrder ? String(preOrder.id) : '',
      styleNumber: preOrder?.styleNumber || '',
      milestone: '',
      department: 'Merchandising',
      responsibleName: '',
      supplierId: filterSupplierId || '',
      poId: '',
      plannedStart: new Date().toISOString().slice(0, 10),
      plannedEnd: new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10),
      actualStart: '',
      actualEnd: '',
      status: 'Pending',
      dependency: '',
      remarks: '',
      managerPhone: '',
      managerEmail: '',
    });
    setModalOpen(true);
  }

  function openEditModal(task: TnaTask) {
    setEditing(task);
    setForm({
      orderId: String(task.orderId),
      styleNumber: task.styleNumber || '',
      milestone: task.milestone || '',
      department: task.department || 'Merchandising',
      responsibleName: task.responsibleName || '',
      supplierId: task.supplierId ? String(task.supplierId) : '',
      poId: task.poId ? String(task.poId) : '',
      plannedStart: task.plannedStart || '',
      plannedEnd: task.plannedEnd || '',
      actualStart: task.actualStart || '',
      actualEnd: task.actualEnd || '',
      status: task.status || 'Pending',
      dependency: task.dependency || '',
      remarks: task.remarks || '',
      managerPhone: task.managerPhone || '',
      managerEmail: task.managerEmail || '',
    });
    setModalOpen(true);
  }

  function openLogProductionModal(orderId?: number) {
    const targetOrderId = orderId
      ? String(orderId)
      : filterOrderId || (visibleOrders[0] ? String(visibleOrders[0].id) : '');
    setProdForm({
      orderId: targetOrderId,
      stage: 'Sewing',
      logDate: new Date().toISOString().slice(0, 10),
      lineNumber: 'Line 01',
      supervisorName: '',
      operatorCount: 25,
      targetQty: 500,
      actualQty: 480,
      rejectedQty: 4,
      reworkQty: 6,
      notes: '',
    });
    setProdModalOpen(true);
  }

  async function handleSaveProduction(e: React.FormEvent) {
    e.preventDefault();
    setSavingProd(true);
    setError('');
    setNotice('');
    try {
      const res = await authFetch('/api/production', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...prodForm,
          orderId: Number(prodForm.orderId),
          operatorCount: Number(prodForm.operatorCount || 0),
          targetQty: Number(prodForm.targetQty || 0),
          actualQty: Number(prodForm.actualQty || 0),
          rejectedQty: Number(prodForm.rejectedQty || 0),
          reworkQty: Number(prodForm.reworkQty || 0),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Failed to log production.');
      setProdModalOpen(false);
      setActiveTab('production');
      setNotice(`Daily production logged (${prodForm.stage}: ${prodForm.actualQty} pcs) and T&A calendar auto-synced.`);
      await loadAll();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to save production entry.');
    } finally {
      setSavingProd(false);
    }
  }

  async function handleSaveModal(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      const payload = {
        ...form,
        orderId: Number(form.orderId),
        supplierId: form.supplierId ? Number(form.supplierId) : null,
        poId: form.poId ? Number(form.poId) : null,
      };
      const res = await authFetch(editing ? `/api/tna/${editing.id}` : '/api/tna', {
        method: editing ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Failed to save milestone.');
      setModalOpen(false);
      setNotice(editing ? 'Milestone updated.' : 'Custom milestone added.');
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
      const res = await authFetch(`/api/tna/${deleteTarget.id}`, { method: 'DELETE' });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Delete failed.');
      setDeleteTarget(null);
      setTasks((prev) => prev.filter((t) => t.id !== deleteTarget.id));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Delete failed.');
    } finally {
      setDeleting(false);
    }
  }

  function handleExportCsv() {
    const todayStr = new Date().toISOString().slice(0, 10);
    if (activeTab === 'orders') {
      exportToCsv(
        `Ayngaran_TNA_OrderWise_${todayStr}.csv`,
        filteredOrderSummaries.map((o) => ({
          OrderNo: o.orderNo,
          Buyer: o.buyerName,
          BuyerPO: o.buyerPoNumber,
          Style: o.styleNumber,
          OrderQty: o.orderQty,
          DeliveryDate: o.deliveryDate,
          TnaDone: o.tnaCompleted,
          TnaTotal: o.tnaTotal,
          TnaOverdue: o.tnaOverdue,
          ProgressPct: o.tnaProgressPct,
          LinkedPOs: o.linkedPosNumbers.map((p) => p.poNumber).join('; '),
          Suppliers: o.linkedSuppliers.map((s) => s.name).join('; '),
          CutGood: o.stages.cutting,
          PrintEmbGood: o.stages.printEmb,
          SewGood: o.stages.sewing,
          FinishGood: o.stages.finishing,
          PackGood: o.stages.packing,
          TodayOutput: o.todayOutputQty,
        })),
      );
      return;
    }
    if (activeTab === 'suppliers') {
      exportToCsv(
        `Ayngaran_TNA_SupplierWise_${todayStr}.csv`,
        filteredSupplierSummaries.map((s) => ({
          SupplierCode: s.supplierCode,
          Supplier: s.supplierName,
          Category: s.category,
          OrdersCount: s.ordersCount,
          POs: s.posCount,
          OpenPOs: s.openPosCount,
          PoValueINR: s.posValue,
          JobWorkChallans: s.challansCount,
          MilestonesTotal: s.milestonesTotal,
          MilestonesDone: s.milestonesCompleted,
          MilestonesInProgress: s.milestonesInProgress,
          MilestonesOverdue: s.milestonesOverdue,
          NextDueDate: s.nextDueDate,
        })),
      );
      return;
    }
    if (activeTab === 'production') {
      exportToCsv(
        `Ayngaran_TNA_DailyProduction_${todayStr}.csv`,
        filteredDailyProd.map((p) => ({
          Date: p.logDate,
          Buyer: p.buyerName,
          OrderNo: p.orderNo,
          BuyerPO: p.buyerPoNumber,
          Style: p.styleNumber,
          Stage: p.stage,
          Line: p.lineNumber,
          Supervisor: p.supervisorName,
          Target: p.targetQty,
          Actual: p.actualQty,
          Rejected: p.rejectedQty,
          Rework: p.reworkQty,
          GoodQty: p.goodQty,
          EfficiencyPct: p.efficiencyPct,
          CumulativeStageGood: p.cumulativeStageGood,
          OrderProgressPct: p.stageProgressPct,
        })),
      );
      return;
    }
    exportToCsv(
      `Ayngaran_TNA_${todayStr}.csv`,
      filtered.map((t) => ({
        OrderNo: t.orderNo,
        Buyer: t.buyerName,
        BuyerPO: t.buyerPoNumber || '',
        Style: t.styleNumber,
        Milestone: t.milestone,
        Supplier: t.supplierName || '',
        LinkedPO: t.poNumber || '',
        PoStatus: t.poStatus || '',
        SyncSource: t.syncSource || '',
        Department: t.department,
        Responsible: t.responsibleName,
        PlannedStart: t.plannedStart,
        PlannedEnd: t.plannedEnd,
        ActualStart: t.actualStart,
        ActualEnd: t.actualEnd,
        Status: t.status,
        Overdue: t.isOverdue ? 'Yes' : 'No',
        Dependency: t.dependency,
        Remarks: t.remarks,
      })),
    );
  }

  const orderPosForModal = useMemo(() => {
    if (!form.orderId) return pos;
    return pos.filter((p) => !p.orderId || String(p.orderId) === form.orderId);
  }, [pos, form.orderId]);

  const stageBar = (done: number, total: number, label: string) => {
    const pct = total > 0 ? Math.min(100, Math.round((done / total) * 100)) : 0;
    return (
      <div className="min-w-[54px]" title={`${label}: ${formatNumber(done)} / ${formatNumber(total)} pcs (${pct}%)`}>
        <div className="flex items-center justify-between text-[10px] leading-tight">
          <span className="text-slate-500">{label}</span>
          <span className="font-mono font-semibold text-slate-700">{pct}%</span>
        </div>
        <div className="h-1.5 w-full bg-slate-100 rounded-full overflow-hidden mt-0.5">
          <div
            className={`h-full rounded-full ${pct >= 100 ? 'bg-emerald-600' : pct > 0 ? 'bg-[#0F766E]' : 'bg-transparent'}`}
            style={{ width: `${pct}%` }}
          />
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Time & Action (T&A) Calendar"
        subtitle="Live-synced across Purchase Orders, Suppliers, Job Work Challans, GRNs, Quality, Shipments, and Daily Production Status."
        actions={
          <>
            <button
              type="button"
              onClick={() => {
                setDelayModalTab(kpis.overdue > 0 ? 'delayed' : 'setup');
                setDelayModalOpen(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-md border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100 cursor-pointer"
            >
              <BellRing className="w-3.5 h-3.5" />
              Delay Alerts{kpis.overdue > 0 ? ` (${kpis.overdue})` : ''}
            </button>
            {canEdit && (
              <button
                type="button"
                disabled={syncing}
                onClick={() => void handleSync(filterOrderId ? Number(filterOrderId) : undefined, false)}
                className={btnTeal}
              >
                {syncing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                Sync PO & Prod
              </button>
            )}
            <button type="button" onClick={handleExportCsv} className={btnSecondary}>
              <Download className="w-3.5 h-3.5" /> Export CSV
            </button>
            {canCreate && (
              <button type="button" onClick={openAddModal} className={btnPrimary}>
                <Plus className="w-3.5 h-3.5" /> Add Milestone
              </button>
            )}
          </>
        }
      />

      {error && (
        <div className="p-3 rounded-md bg-rose-50 border border-rose-200 text-xs text-rose-800">{error}</div>
      )}
      {notice && (
        <div className="p-3 rounded-md bg-emerald-50 border border-emerald-200 text-xs text-emerald-800">{notice}</div>
      )}
      {kpis.overdue > 0 && (
        <div className="p-3 rounded-md bg-rose-50 border border-rose-200 text-xs text-rose-900 flex flex-wrap items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5">
            <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
            <span>
              <strong>{kpis.overdue}</strong> T&amp;A milestone(s) are overdue or delayed. Send WhatsApp &amp; Email delay alerts to the concerned task managers (T&amp;A only).
            </span>
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setDelayModalTab('setup');
                setDelayModalOpen(true);
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-rose-300 bg-white text-rose-800 font-semibold hover:bg-rose-100 cursor-pointer"
            >
              Manager Setup
            </button>
            <button
              type="button"
              onClick={() => {
                setDelayModalTab('delayed');
                setDelayModalOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-rose-600 text-white font-semibold hover:bg-rose-700 cursor-pointer"
            >
              <BellRing className="w-3.5 h-3.5" />
              Send Delay Alerts
            </button>
          </div>
        </div>
      )}
      {ordersMissingTna > 0 && canEdit && (
        <div className="p-3 rounded-md bg-amber-50 border border-amber-200 text-xs text-amber-900 flex flex-wrap items-center justify-between gap-2">
          <span>
            <strong>{ordersMissingTna}</strong> order(s) don&apos;t have a T&A schedule yet. Auto-generate &amp; sync them with POs, Suppliers, and Production now.
          </span>
          <button
            type="button"
            disabled={syncing}
            onClick={() => void handleSync(undefined, true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-amber-600 text-white font-semibold hover:bg-amber-700 cursor-pointer disabled:opacity-60"
          >
            {syncing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CalendarPlus className="w-3.5 h-3.5" />}
            Generate &amp; Sync All Missing
          </button>
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
        <KpiCard label="Total Milestones" value={kpis.total} tone="navy" />
        <KpiCard
          label="Completed"
          value={kpis.completed}
          tone="teal"
          subtext={kpis.total ? `${Math.round((kpis.completed / kpis.total) * 100)}% done` : 'No tasks'}
        />
        <KpiCard label="In Progress" value={kpis.inProgress} tone="amber" />
        <KpiCard
          label="Overdue Alerts"
          value={kpis.overdue}
          tone={kpis.overdue > 0 ? 'rose' : 'default'}
          subtext={kpis.overdue > 0 ? 'Past planned date' : 'On schedule'}
        />
        <KpiCard
          label="POs / Challans"
          value={`${kpis.linkedPos} / ${kpis.linkedChallans}`}
          tone="navy"
          subtext="Synced to orders"
        />
        <KpiCard
          label="Today's Output"
          value={`${formatNumber(kpis.todayGood)} pcs`}
          tone="teal"
          subtext={`${todaySummary.avgEfficiencyPct}% eff. (${todaySummary.entries} logs)`}
        />
      </div>

      {/* View Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200">
        <div className="flex flex-wrap gap-1">
          {[
            { id: 'milestones' as const, label: `Milestones (${filtered.length})`, icon: CalendarClock },
            { id: 'orders' as const, label: `Order-wise & PO (${filteredOrderSummaries.length})`, icon: ShoppingBag },
            { id: 'suppliers' as const, label: `Supplier-wise (${filteredSupplierSummaries.length})`, icon: Users },
            { id: 'production' as const, label: `Daily Production (${filteredDailyProd.length})`, icon: Factory },
          ].map((t) => {
            const Icon = t.icon;
            const active = activeTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setActiveTab(t.id)}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-semibold border-b-2 transition-colors cursor-pointer ${
                  active
                    ? 'border-[#0F766E] text-[#0F223D] bg-teal-50/40'
                    : 'border-transparent text-slate-500 hover:text-slate-800'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {t.label}
              </button>
            );
          })}
        </div>
        <button type="button" onClick={() => void loadAll()} className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-[#0F223D] pb-2 cursor-pointer">
          <RefreshCw className="w-3.5 h-3.5" /> Refresh
        </button>
      </div>

      {/* Generator + Filter Bar */}
      <div className="bg-white border border-slate-200 rounded-lg p-3.5 space-y-3">
        {canCreate && activeTab === 'milestones' && (
          <div className="flex flex-col sm:flex-row sm:items-end gap-3 pb-3 border-b border-slate-100">
            <FormField label="Select Order to Auto-Generate & Sync 18-Milestone T&A" className="flex-1 max-w-md">
              <select
                value={genOrderId}
                onChange={(e) => setGenOrderId(e.target.value)}
                className={selectClass}
              >
                <option value="">Choose an order...</option>
                {visibleOrders.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.orderNo}{o.buyerPoNumber ? ` · PO ${o.buyerPoNumber}` : ''} · {o.styleNumber}{o.buyerName ? ` (${o.buyerName})` : ''}
                  </option>
                ))}
              </select>
            </FormField>
            <button
              type="button"
              disabled={!genOrderId || generating}
              onClick={() => handleGenerate(Number(genOrderId), false)}
              className={btnTeal}
            >
              {generating ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CalendarPlus className="w-3.5 h-3.5" />}
              Generate &amp; Sync T&A
            </button>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2.5">
          <select value={filterOrderId} onChange={(e) => setFilterOrderId(e.target.value)} className={`${selectClass} w-auto min-w-[200px]`}>
            <option value="">All Orders / Buyer POs</option>
            {visibleOrders.map((o) => (
              <option key={o.id} value={o.id}>
                {o.orderNo}{o.buyerPoNumber ? ` · ${o.buyerPoNumber}` : ''} · {o.styleNumber}
              </option>
            ))}
          </select>

          {activeTab !== 'production' && (
            <select value={filterSupplierId} onChange={(e) => setFilterSupplierId(e.target.value)} className={`${selectClass} w-auto min-w-[180px]`}>
              <option value="">All Suppliers</option>
              {suppliers.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.companyName}{s.category ? ` (${s.category})` : ''}
                </option>
              ))}
            </select>
          )}

          {activeTab === 'milestones' && (
            <>
              <select value={filterDept} onChange={(e) => setFilterDept(e.target.value)} className={`${selectClass} w-auto min-w-[140px]`}>
                <option value="">All Departments</option>
                {DEPARTMENTS.map((d) => (
                  <option key={d} value={d}>{d}</option>
                ))}
              </select>
              <select value={filterStatus} onChange={(e) => setFilterStatus(e.target.value)} className={`${selectClass} w-auto min-w-[130px]`}>
                <option value="">All Statuses</option>
                {TNA_STATUSES.map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
            </>
          )}

          {activeTab === 'production' && (
            <>
              <input
                type="date"
                value={prodDateFilter}
                onChange={(e) => {
                  const v = e.target.value;
                  setProdDateFilter(v);
                  void loadAll(v);
                }}
                className={`${inputClass} w-auto`}
              />
              <button
                type="button"
                onClick={() => {
                  const today = new Date().toISOString().slice(0, 10);
                  setProdDateFilter(today);
                  void loadAll(today);
                }}
                className={btnSecondary}
              >
                Today
              </button>
              {prodDateFilter && (
                <button
                  type="button"
                  onClick={() => {
                    setProdDateFilter('');
                    void loadAll('');
                  }}
                  className={btnSecondary}
                >
                  All Dates
                </button>
              )}
              <select value={prodStageFilter} onChange={(e) => setProdStageFilter(e.target.value)} className={`${selectClass} w-auto min-w-[130px]`}>
                <option value="">All Stages</option>
                {PRODUCTION_STAGES.map((st) => (
                  <option key={st} value={st}>{st}</option>
                ))}
              </select>
              {canCreate && (
                <button type="button" onClick={() => openLogProductionModal()} className={`${btnPrimary} ml-auto`}>
                  <Plus className="w-3.5 h-3.5" /> Log Daily Production
                </button>
              )}
            </>
          )}

          {activeTab !== 'production' && (
            <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer select-none px-2">
              <input
                type="checkbox"
                checked={overdueOnly}
                onChange={(e) => setOverdueOnly(e.target.checked)}
                className="rounded border-slate-300 text-rose-600 focus:ring-rose-500"
              />
              Overdue only
            </label>
          )}
        </div>
      </div>

      {/* Main Content */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        {loading ? (
          <div className="p-10 text-center text-sm text-slate-500 inline-flex items-center justify-center gap-2 w-full">
            <Loader2 className="w-4 h-4 animate-spin text-[#0F766E]" /> Loading T&amp;A calendar &amp; live sync data...
          </div>
        ) : activeTab === 'milestones' ? (
          filtered.length === 0 ? (
            <div className="p-6">
              <EmptyState
                title="No T&A milestones match your filter"
                description="Select an order above and click Generate & Sync T&A, or use Sync PO & Prod to link live records."
                action={
                  canCreate && genOrderId ? (
                    <button type="button" onClick={() => handleGenerate(Number(genOrderId), false)} className={btnTeal}>
                      <CalendarClock className="w-3.5 h-3.5" /> Generate &amp; Sync T&amp;A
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
                    <th className="px-3 py-2.5 font-semibold whitespace-nowrap">Order / Buyer PO</th>
                    <th className="px-3 py-2.5 font-semibold">Milestone &amp; Live Sync</th>
                    <th className="px-3 py-2.5 font-semibold whitespace-nowrap">Supplier</th>
                    <th className="px-3 py-2.5 font-semibold whitespace-nowrap">Linked PO</th>
                    <th className="px-3 py-2.5 font-semibold">Dept</th>
                    <th className="px-3 py-2.5 font-semibold whitespace-nowrap">Planned End</th>
                    <th className="px-3 py-2.5 font-semibold whitespace-nowrap">Actual Start</th>
                    <th className="px-3 py-2.5 font-semibold whitespace-nowrap">Actual End</th>
                    <th className="px-3 py-2.5 font-semibold">Status</th>
                    <th className="px-3 py-2.5 font-semibold text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filtered.map((t) => (
                    <tr
                      key={t.id}
                      className={t.isOverdue ? 'bg-rose-50/60 hover:bg-rose-50' : 'hover:bg-slate-50/70'}
                    >
                      <td className="px-3 py-2 whitespace-nowrap">
                        <div className="font-semibold text-[#0F223D]">{t.orderNo || `ORD-${t.orderId}`}</div>
                        <div className="text-[11px] text-slate-600">
                          {t.buyerPoNumber ? <span className="font-mono text-[#0F766E]">{t.buyerPoNumber}</span> : null}
                          {t.buyerPoNumber ? ' · ' : ''}
                          {t.styleNumber}
                        </div>
                        {t.buyerName && <div className="text-[10px] text-slate-400 truncate max-w-[160px]">{t.buyerName}</div>}
                      </td>
                      <td className="px-3 py-2 min-w-[210px]">
                        <div className="font-medium text-slate-900 flex items-center gap-1.5 flex-wrap">
                          {t.isOverdue && <AlertTriangle className="w-3.5 h-3.5 text-rose-600 shrink-0" />}
                          <span>{t.milestone}</span>
                          {t.syncSource && (
                            <span className={`px-1.5 py-0.5 text-[10px] font-semibold border rounded ${syncBadgeClass(t.syncSource)}`}>
                              {t.syncSource}
                            </span>
                          )}
                        </div>
                        {t.remarks && <div className="text-[11px] text-slate-600 mt-0.5">{t.remarks}</div>}
                        {!t.remarks && t.dependency && (
                          <div className="text-[10px] text-slate-400">After: {t.dependency}</div>
                        )}
                      </td>
                      <td className="px-3 py-2 whitespace-nowrap min-w-[155px]">
                        {canEdit ? (
                          <select
                            value={t.supplierId ? String(t.supplierId) : ''}
                            disabled={savingTaskId === t.id}
                            onChange={(e) => void inlinePatch(t, { supplierId: e.target.value ? Number(e.target.value) : null })}
                            className="h-7 px-1.5 text-[11px] border border-slate-200 rounded bg-white max-w-[165px]"
                          >
                            <option value="">Assign vendor...</option>
                            {suppliers.map((s) => (
                              <option key={s.id} value={s.id}>{s.companyName}</option>
                            ))}
                          </select>
                        ) : (
                          <span>{t.supplierName || '—'}</span>
                        )}
                      </td>
                      <td className="px-3 py-2 whitespace-nowrap">
                        {t.poNumber ? (
                          <div>
                            <div className="font-mono font-semibold text-[#0F223D]">{t.poNumber}</div>
                            <div className="text-[10px] text-slate-500">
                              {t.poStatus}{t.poExpectedDelivery ? ` · ${t.poExpectedDelivery}` : ''}
                            </div>
                          </div>
                        ) : (
                          <span className="text-slate-300">—</span>
                        )}
                      </td>
                      <td className="px-3 py-2 whitespace-nowrap text-slate-700">{t.department}</td>
                      <td className={`px-3 py-2 font-mono tabular-nums whitespace-nowrap ${t.isOverdue ? 'text-rose-700 font-semibold' : ''}`}>
                        {t.plannedEnd || '—'}
                        {t.isOverdue && <span className="block text-[10px] font-sans uppercase">Overdue</span>}
                      </td>
                      <td className="px-3 py-2 whitespace-nowrap">
                        {canEdit ? (
                          <input
                            type="date"
                            value={t.actualStart || ''}
                            disabled={savingTaskId === t.id}
                            onChange={(e) => void inlinePatch(t, { actualStart: e.target.value })}
                            className="h-7 px-1.5 text-[11px] border border-slate-200 rounded bg-white"
                          />
                        ) : (
                          <span className="font-mono">{t.actualStart || '—'}</span>
                        )}
                      </td>
                      <td className="px-3 py-2 whitespace-nowrap">
                        {canEdit ? (
                          <input
                            type="date"
                            value={t.actualEnd || ''}
                            disabled={savingTaskId === t.id}
                            onChange={(e) => void inlinePatch(t, { actualEnd: e.target.value })}
                            className="h-7 px-1.5 text-[11px] border border-slate-200 rounded bg-white"
                          />
                        ) : (
                          <span className="font-mono">{t.actualEnd || '—'}</span>
                        )}
                      </td>
                      <td className="px-3 py-2 whitespace-nowrap">
                        {canEdit ? (
                          <select
                            value={t.status}
                            disabled={savingTaskId === t.id}
                            onChange={(e) => void inlinePatch(t, { status: e.target.value })}
                            className="h-7 px-1.5 text-[11px] font-medium border border-slate-200 rounded bg-white"
                          >
                            {TNA_STATUSES.map((s) => (
                              <option key={s} value={s}>{s}</option>
                            ))}
                          </select>
                        ) : (
                          <StatusText status={t.status} />
                        )}
                      </td>
                      <td className="px-3 py-2 text-right">
                        <div className="inline-flex items-center gap-1">
                          {(t.isOverdue || t.status === 'Delayed') && canEdit && (
                            <button
                              type="button"
                              disabled={alertingTaskId === t.id}
                              onClick={() => void handleQuickDelayAlert(t)}
                              className="rounded border border-rose-200 bg-rose-50 p-1 text-rose-700 hover:bg-rose-100 disabled:opacity-50 cursor-pointer"
                              title="Send T&A Delay Alert (WhatsApp + Email) to concerned manager"
                            >
                              {alertingTaskId === t.id ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : (
                                <BellRing className="h-3.5 w-3.5" />
                              )}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => void openTnaComms(t, 'WhatsApp')}
                            className="rounded border border-emerald-200 bg-emerald-50 p-1 text-emerald-700 hover:bg-emerald-100"
                            title="Send WhatsApp task reminder"
                          >
                            <MessageSquare className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void openTnaComms(t, 'Email')}
                            className="rounded border border-sky-200 bg-sky-50 p-1 text-sky-700 hover:bg-sky-100"
                            title="Send Email task reminder"
                          >
                            <Mail className="h-3.5 w-3.5" />
                          </button>
                          <RowActionButtons
                            label={t.milestone}
                            onEdit={canEdit ? () => openEditModal(t) : undefined}
                            onDelete={canDelete ? () => setDeleteTarget(t) : undefined}
                          />
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        ) : activeTab === 'orders' ? (
          filteredOrderSummaries.length === 0 ? (
            <div className="p-6">
              <EmptyState title="No orders found" description="Try clearing your filter or switching Buyer Focus." />
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left border-collapse">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="px-3 py-2.5 font-semibold whitespace-nowrap">Order / Buyer PO / Style</th>
                    <th className="px-3 py-2.5 font-semibold whitespace-nowrap">Qty / Delivery</th>
                    <th className="px-3 py-2.5 font-semibold min-w-[160px]">T&amp;A Progress</th>
                    <th className="px-3 py-2.5 font-semibold min-w-[170px]">Linked POs &amp; Suppliers</th>
                    <th className="px-3 py-2.5 font-semibold min-w-[300px]">Stage Production Status</th>
                    <th className="px-3 py-2.5 font-semibold text-right whitespace-nowrap">Today</th>
                    <th className="px-3 py-2.5 font-semibold text-right whitespace-nowrap">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredOrderSummaries.map((o) => (
                    <tr key={o.orderId} className={o.tnaOverdue > 0 ? 'bg-rose-50/40 hover:bg-rose-50/70' : 'hover:bg-slate-50/70'}>
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        <div className="font-semibold text-[#0F223D]">{o.orderNo}</div>
                        <div className="text-[11px] text-slate-700">
                          {o.buyerPoNumber ? <span className="font-mono font-semibold text-[#0F766E]">{o.buyerPoNumber} · </span> : null}
                          {o.styleNumber}
                        </div>
                        <div className="text-[10px] text-slate-500">{o.buyerCode ? `${o.buyerCode} · ` : ''}{o.buyerName}</div>
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        <div className="font-mono font-semibold text-slate-900">{formatNumber(o.orderQty)} pcs</div>
                        <div className="text-[11px] font-mono text-slate-500">{o.deliveryDate || 'TBD'}</div>
                      </td>
                      <td className="px-3 py-2.5">
                        {o.tnaTotal > 0 ? (
                          <div className="space-y-1">
                            <div className="flex items-center justify-between text-[11px]">
                              <span className="font-semibold text-slate-800">{o.tnaCompleted}/{o.tnaTotal} done ({o.tnaProgressPct}%)</span>
                              {o.tnaOverdue > 0 && <span className="text-rose-700 font-semibold">{o.tnaOverdue} late</span>}
                            </div>
                            <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
                              <div className="h-full bg-[#0F766E] rounded-full" style={{ width: `${o.tnaProgressPct}%` }} />
                            </div>
                            <div className="text-[10px] text-slate-500 truncate max-w-[200px]" title={o.nextMilestone}>
                              Next: {o.nextMilestone}
                            </div>
                          </div>
                        ) : (
                          <span className="text-[11px] text-amber-700 font-medium">No T&amp;A schedule</span>
                        )}
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="space-y-1">
                          {o.linkedPosNumbers.length > 0 ? (
                            <div className="flex flex-wrap gap-1">
                              {o.linkedPosNumbers.slice(0, 3).map((p) => (
                                <span key={p.id} className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-mono bg-sky-50 border border-sky-200 text-sky-800 rounded">
                                  {p.poNumber} · {p.status}
                                </span>
                              ))}
                              {o.linkedPosNumbers.length > 3 && (
                                <span className="text-[10px] text-slate-500">+{o.linkedPosNumbers.length - 3} more</span>
                              )}
                            </div>
                          ) : (
                            <span className="text-[11px] text-slate-400">No POs linked yet</span>
                          )}
                          {o.linkedSuppliers.length > 0 && (
                            <div className="text-[10px] text-slate-600 truncate max-w-[220px]">
                              Vendors: {o.linkedSuppliers.map((s) => s.name).join(', ')}
                            </div>
                          )}
                          {o.linkedChallansCount > 0 && (
                            <div className="text-[10px] text-violet-700">{o.linkedChallansCount} Job Work challan(s)</div>
                          )}
                        </div>
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="grid grid-cols-5 gap-2">
                          {stageBar(o.stages.cutting, o.orderQty, 'Cut')}
                          {stageBar(o.stages.printEmb, o.orderQty, 'Print')}
                          {stageBar(o.stages.sewing, o.orderQty, 'Sew')}
                          {stageBar(o.stages.finishing, o.orderQty, 'Fin')}
                          {stageBar(o.stages.packing, o.orderQty, 'Pack')}
                        </div>
                        {o.latestLogDate && (
                          <div className="text-[10px] text-slate-400 mt-1">Last floor log: {o.latestLogDate}</div>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-right whitespace-nowrap">
                        <div className={`font-mono font-semibold ${o.todayOutputQty > 0 ? 'text-emerald-700' : 'text-slate-400'}`}>
                          {formatNumber(o.todayOutputQty)} pcs
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              setFilterOrderId(String(o.orderId));
                              setActiveTab('milestones');
                            }}
                            className="px-2 py-1 text-[11px] font-semibold rounded border border-slate-200 text-[#0F223D] hover:bg-slate-100 cursor-pointer"
                          >
                            View T&amp;A
                          </button>
                          {canEdit && (
                            <button
                              type="button"
                              disabled={syncing}
                              onClick={() => void handleSync(o.orderId, o.tnaTotal === 0)}
                              className="px-2 py-1 text-[11px] font-semibold rounded border border-teal-200 bg-teal-50 text-[#0F766E] hover:bg-teal-100 cursor-pointer"
                            >
                              {o.tnaTotal === 0 ? 'Gen & Sync' : 'Sync'}
                            </button>
                          )}
                          {canCreate && (
                            <button
                              type="button"
                              onClick={() => openLogProductionModal(o.orderId)}
                              className="px-2 py-1 text-[11px] font-semibold rounded bg-[#0F223D] text-white hover:bg-[#183359] cursor-pointer"
                            >
                              Log Prod
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        ) : activeTab === 'suppliers' ? (
          filteredSupplierSummaries.length === 0 ? (
            <div className="p-6">
              <EmptyState
                title="No suppliers linked to T&A yet"
                description="Assign suppliers on T&A milestones, or create Purchase Orders / Job Work Challans and click Sync PO & Prod."
              />
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left border-collapse">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="px-3 py-2.5 font-semibold whitespace-nowrap">Supplier / Category</th>
                    <th className="px-3 py-2.5 font-semibold">Orders / Buyer POs</th>
                    <th className="px-3 py-2.5 font-semibold text-right whitespace-nowrap">POs (Open)</th>
                    <th className="px-3 py-2.5 font-semibold text-right whitespace-nowrap">PO Value</th>
                    <th className="px-3 py-2.5 font-semibold text-right whitespace-nowrap">Job Work (Open)</th>
                    <th className="px-3 py-2.5 font-semibold text-right whitespace-nowrap">T&amp;A Done / Total</th>
                    <th className="px-3 py-2.5 font-semibold text-right whitespace-nowrap">Overdue</th>
                    <th className="px-3 py-2.5 font-semibold whitespace-nowrap">Next Due</th>
                    <th className="px-3 py-2.5 font-semibold text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredSupplierSummaries.map((s) => (
                    <tr key={s.supplierId} className={s.milestonesOverdue > 0 ? 'bg-rose-50/40 hover:bg-rose-50' : 'hover:bg-slate-50/70'}>
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        <div className="font-semibold text-[#0F223D]">{s.supplierName}</div>
                        <div className="text-[11px] text-slate-500">{s.supplierCode} · {s.category}</div>
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="flex flex-wrap gap-1 max-w-[260px]">
                          {s.orders.map((ord) => (
                            <span key={ord.id} className="px-1.5 py-0.5 text-[10px] font-mono bg-slate-100 text-slate-700 rounded border border-slate-200">
                              {ord.buyerPoNumber || ord.orderNo} ({ord.styleNumber})
                            </span>
                          ))}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono">
                        {s.posCount} <span className="text-slate-500">({s.openPosCount})</span>
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono whitespace-nowrap">
                        ₹{Math.round(s.posValue).toLocaleString('en-IN')}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono">
                        {s.challansCount} <span className="text-slate-500">({s.openChallansCount})</span>
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono">
                        <span className="text-emerald-700 font-semibold">{s.milestonesCompleted}</span> / {s.milestonesTotal}
                      </td>
                      <td className={`px-3 py-2.5 text-right font-mono font-semibold ${s.milestonesOverdue > 0 ? 'text-rose-700' : 'text-slate-400'}`}>
                        {s.milestonesOverdue}
                      </td>
                      <td className="px-3 py-2.5 font-mono text-slate-600 whitespace-nowrap">{s.nextDueDate || '—'}</td>
                      <td className="px-3 py-2.5 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => {
                            setFilterSupplierId(String(s.supplierId));
                            setActiveTab('milestones');
                          }}
                          className="px-2.5 py-1 text-[11px] font-semibold rounded border border-slate-200 text-[#0F223D] hover:bg-slate-100 cursor-pointer"
                        >
                          View T&amp;A
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        ) : (
          /* Daily Production Status Tab */
          <div className="space-y-0">
            <div className="px-4 py-3 bg-slate-50/70 border-b border-slate-200 grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs">
              <div>
                <div className="text-slate-500">Date Summary</div>
                <div className="font-mono font-semibold text-[#0F223D]">{todaySummary.date} ({todaySummary.entries} logs)</div>
              </div>
              <div>
                <div className="text-slate-500">Target / Actual</div>
                <div className="font-mono font-semibold text-slate-900">{formatNumber(todaySummary.targetQty)} / {formatNumber(todaySummary.actualQty)} pcs</div>
              </div>
              <div>
                <div className="text-slate-500">Good Output</div>
                <div className="font-mono font-semibold text-emerald-700">{formatNumber(todaySummary.goodQty)} pcs</div>
              </div>
              <div>
                <div className="text-slate-500">Rej / Rework</div>
                <div className="font-mono font-semibold text-rose-700">{todaySummary.rejectedQty} / {todaySummary.reworkQty}</div>
              </div>
              <div>
                <div className="text-slate-500">Avg Efficiency</div>
                <div className="font-mono font-semibold text-[#0F766E]">{todaySummary.avgEfficiencyPct}%</div>
              </div>
            </div>

            {filteredDailyProd.length === 0 ? (
              <div className="p-6">
                <EmptyState
                  title="No daily production logs found"
                  description="Log daily Cutting, Printing, Sewing, Finishing, or Packing output to auto-update your T&A milestones."
                  action={
                    canCreate ? (
                      <button type="button" onClick={() => openLogProductionModal()} className={btnTeal}>
                        <Layers className="w-3.5 h-3.5" /> Log Daily Production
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
                      <th className="px-3 py-2.5 font-semibold whitespace-nowrap">Date</th>
                      <th className="px-3 py-2.5 font-semibold whitespace-nowrap">Order / Buyer PO / Style</th>
                      <th className="px-3 py-2.5 font-semibold whitespace-nowrap">Stage / Line</th>
                      <th className="px-3 py-2.5 font-semibold">Supervisor</th>
                      <th className="px-3 py-2.5 font-semibold text-right">Target / Actual</th>
                      <th className="px-3 py-2.5 font-semibold text-right">Rej / Rework</th>
                      <th className="px-3 py-2.5 font-semibold text-right">Good Qty</th>
                      <th className="px-3 py-2.5 font-semibold text-right">Eff %</th>
                      <th className="px-3 py-2.5 font-semibold min-w-[150px]">Cumulative Stage %</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredDailyProd.map((p) => (
                      <tr key={p.id} className="hover:bg-slate-50/70">
                        <td className="px-3 py-2.5 font-mono whitespace-nowrap text-slate-700">{p.logDate}</td>
                        <td className="px-3 py-2.5 whitespace-nowrap">
                          <div className="font-semibold text-[#0F223D]">{p.orderNo}</div>
                          <div className="text-[11px] text-slate-600">
                            {p.buyerPoNumber ? <span className="font-mono text-[#0F766E]">{p.buyerPoNumber} · </span> : null}
                            {p.styleNumber}
                          </div>
                          {p.buyerName && <div className="text-[10px] text-slate-400">{p.buyerName}</div>}
                        </td>
                        <td className="px-3 py-2.5 whitespace-nowrap">
                          <div className="font-semibold text-slate-900">{p.stage}</div>
                          <div className="text-[11px] text-slate-500">{p.lineNumber || '—'} · {p.operatorCount} op</div>
                        </td>
                        <td className="px-3 py-2.5 text-slate-700">{p.supervisorName || '—'}</td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums whitespace-nowrap">
                          {formatNumber(p.targetQty)} / <span className="font-semibold">{formatNumber(p.actualQty)}</span>
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono text-rose-700 whitespace-nowrap">
                          {p.rejectedQty} / {p.reworkQty}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono font-semibold text-emerald-700 whitespace-nowrap">
                          {formatNumber(p.goodQty)}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono font-semibold text-[#0F766E]">
                          {p.efficiencyPct}%
                        </td>
                        <td className="px-3 py-2.5">
                          <div className="flex items-center justify-between text-[10px] mb-0.5">
                            <span className="font-mono text-slate-600">{formatNumber(p.cumulativeStageGood)}/{formatNumber(p.orderQty)}</span>
                            <span className="font-mono font-semibold text-slate-800">{p.stageProgressPct}%</span>
                          </div>
                          <div className="h-1.5 bg-slate-100 rounded-full overflow-hidden">
                            <div
                              className={`h-full rounded-full ${p.stageProgressPct >= 100 ? 'bg-emerald-600' : 'bg-[#0F766E]'}`}
                              style={{ width: `${p.stageProgressPct}%` }}
                            />
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Add / Edit Milestone Modal */}
      <Modal
        open={modalOpen}
        title={editing ? 'Edit T&A Milestone' : 'Add Custom T&A Milestone'}
        onClose={() => setModalOpen(false)}
      >
        <form onSubmit={handleSaveModal} className="space-y-4">
          <div className="grid sm:grid-cols-2 gap-3.5">
            <FormField label="Order" required>
              <select
                required
                value={form.orderId}
                disabled={Boolean(editing)}
                onChange={(e) => {
                  const ord = orders.find((o) => String(o.id) === e.target.value);
                  setForm((f) => ({ ...f, orderId: e.target.value, styleNumber: ord?.styleNumber || f.styleNumber }));
                }}
                className={selectClass}
              >
                <option value="">Select order...</option>
                {visibleOrders.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.orderNo}{o.buyerPoNumber ? ` · ${o.buyerPoNumber}` : ''} · {o.styleNumber}
                  </option>
                ))}
              </select>
            </FormField>
            <FormField label="Department" required>
              <select
                value={form.department}
                onChange={(e) => setForm((f) => ({ ...f, department: e.target.value }))}
                className={selectClass}
              >
                {DEPARTMENTS.map((d) => <option key={d} value={d}>{d}</option>)}
              </select>
            </FormField>
            <FormField label="Milestone Name" required className="sm:col-span-2">
              <input
                required
                value={form.milestone}
                onChange={(e) => setForm((f) => ({ ...f, milestone: e.target.value }))}
                placeholder="e.g., Pre-Production Sample Approval"
                className={inputClass}
              />
            </FormField>
            <FormField label="Assigned Supplier">
              <select
                value={form.supplierId}
                onChange={(e) => setForm((f) => ({ ...f, supplierId: e.target.value }))}
                className={selectClass}
              >
                <option value="">No supplier assigned</option>
                {suppliers.map((s) => (
                  <option key={s.id} value={s.id}>{s.companyName}{s.category ? ` (${s.category})` : ''}</option>
                ))}
              </select>
            </FormField>
            <FormField label="Linked Purchase Order">
              <select
                value={form.poId}
                onChange={(e) => {
                  const chosen = pos.find((p) => String(p.id) === e.target.value);
                  setForm((f) => ({
                    ...f,
                    poId: e.target.value,
                    supplierId: f.supplierId || (chosen?.supplierId ? String(chosen.supplierId) : ''),
                  }));
                }}
                className={selectClass}
              >
                <option value="">No PO linked</option>
                {orderPosForModal.map((p) => (
                  <option key={p.id} value={p.id}>{p.poNumber}{p.status ? ` (${p.status})` : ''}</option>
                ))}
              </select>
            </FormField>
            <FormField label="Responsible Person">
              <input
                value={form.responsibleName}
                onChange={(e) => setForm((f) => ({ ...f, responsibleName: e.target.value }))}
                className={inputClass}
              />
            </FormField>
            <FormField label="Status">
              <select
                value={form.status}
                onChange={(e) => setForm((f) => ({ ...f, status: e.target.value }))}
                className={selectClass}
              >
                {TNA_STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
            </FormField>
            <FormField label="Planned Start">
              <input type="date" value={form.plannedStart} onChange={(e) => setForm((f) => ({ ...f, plannedStart: e.target.value }))} className={inputClass} />
            </FormField>
            <FormField label="Planned End">
              <input type="date" value={form.plannedEnd} onChange={(e) => setForm((f) => ({ ...f, plannedEnd: e.target.value }))} className={inputClass} />
            </FormField>
            <FormField label="Actual Start">
              <input type="date" value={form.actualStart} onChange={(e) => setForm((f) => ({ ...f, actualStart: e.target.value }))} className={inputClass} />
            </FormField>
            <FormField label="Actual End">
              <input type="date" value={form.actualEnd} onChange={(e) => setForm((f) => ({ ...f, actualEnd: e.target.value }))} className={inputClass} />
            </FormField>
            <FormField label="Manager WhatsApp (Optional override)">
              <input
                value={form.managerPhone}
                onChange={(e) => setForm((f) => ({ ...f, managerPhone: e.target.value }))}
                placeholder="+9198XXXXXXXX"
                className={inputClass}
              />
            </FormField>
            <FormField label="Manager Email (Optional override)">
              <input
                type="email"
                value={form.managerEmail}
                onChange={(e) => setForm((f) => ({ ...f, managerEmail: e.target.value }))}
                placeholder="manager@company.com"
                className={inputClass}
              />
            </FormField>
            <FormField label="Dependency (Previous Milestone)" className="sm:col-span-2">
              <input value={form.dependency} onChange={(e) => setForm((f) => ({ ...f, dependency: e.target.value }))} className={inputClass} />
            </FormField>
            <FormField label="Remarks" className="sm:col-span-2">
              <textarea rows={2} value={form.remarks} onChange={(e) => setForm((f) => ({ ...f, remarks: e.target.value }))} className={textareaClass} />
            </FormField>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setModalOpen(false)} className={btnSecondary}>Cancel</button>
            <button type="submit" disabled={saving} className={btnPrimary}>
              {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              {editing ? 'Save Changes' : 'Add Milestone'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Quick Log Daily Production Modal */}
      <Modal
        open={prodModalOpen}
        title="Log Daily Production Status (Auto-Syncs T&A)"
        onClose={() => setProdModalOpen(false)}
      >
        <form onSubmit={handleSaveProduction} className="grid sm:grid-cols-2 gap-3.5">
          <FormField label="Order / Buyer PO" required>
            <select
              required
              className={selectClass}
              value={prodForm.orderId}
              onChange={(e) => setProdForm((f) => ({ ...f, orderId: e.target.value }))}
            >
              <option value="">Select order...</option>
              {visibleOrders.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.orderNo}{o.buyerPoNumber ? ` · ${o.buyerPoNumber}` : ''} · {o.styleNumber}
                </option>
              ))}
            </select>
          </FormField>
          <FormField label="Stage" required>
            <select
              className={selectClass}
              value={prodForm.stage}
              onChange={(e) => setProdForm((f) => ({ ...f, stage: e.target.value }))}
            >
              {PRODUCTION_STAGES.map((st) => <option key={st} value={st}>{st}</option>)}
            </select>
          </FormField>
          <FormField label="Production Date" required>
            <input type="date" required className={inputClass} value={prodForm.logDate} onChange={(e) => setProdForm((f) => ({ ...f, logDate: e.target.value }))} />
          </FormField>
          <FormField label="Line / Table">
            <input className={inputClass} value={prodForm.lineNumber} onChange={(e) => setProdForm((f) => ({ ...f, lineNumber: e.target.value }))} />
          </FormField>
          <FormField label="Supervisor">
            <input className={inputClass} value={prodForm.supervisorName} onChange={(e) => setProdForm((f) => ({ ...f, supervisorName: e.target.value }))} />
          </FormField>
          <FormField label="Operators">
            <input type="number" className={inputClass} value={prodForm.operatorCount} onChange={(e) => setProdForm((f) => ({ ...f, operatorCount: Number(e.target.value) }))} />
          </FormField>
          <FormField label="Target Qty" required>
            <input type="number" min="0" required className={inputClass} value={prodForm.targetQty} onChange={(e) => setProdForm((f) => ({ ...f, targetQty: Number(e.target.value) }))} />
          </FormField>
          <FormField label="Actual Output Qty" required>
            <input type="number" min="0" required className={inputClass} value={prodForm.actualQty} onChange={(e) => setProdForm((f) => ({ ...f, actualQty: Number(e.target.value) }))} />
          </FormField>
          <FormField label="Rejected Qty">
            <input type="number" min="0" className={inputClass} value={prodForm.rejectedQty} onChange={(e) => setProdForm((f) => ({ ...f, rejectedQty: Number(e.target.value) }))} />
          </FormField>
          <FormField label="Rework Qty">
            <input type="number" min="0" className={inputClass} value={prodForm.reworkQty} onChange={(e) => setProdForm((f) => ({ ...f, reworkQty: Number(e.target.value) }))} />
          </FormField>
          <FormField label="Notes" className="sm:col-span-2">
            <input className={inputClass} value={prodForm.notes} onChange={(e) => setProdForm((f) => ({ ...f, notes: e.target.value }))} placeholder="Hourly pace, downtime, or fabric remarks..." />
          </FormField>
          <div className="sm:col-span-2 flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setProdModalOpen(false)} className={btnSecondary}>Cancel</button>
            <button type="submit" disabled={savingProd} className={btnTeal}>
              {savingProd && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              Save &amp; Sync T&amp;A
            </button>
          </div>
        </form>
      </Modal>

      {/* Confirm Replace T&A Modal */}
      <Modal
        open={confirmReplaceOrderId !== null}
        title="Replace Existing T&A Calendar?"
        onClose={() => setConfirmReplaceOrderId(null)}
        maxWidth="max-w-md"
      >
        <div className="space-y-4">
          <p className="text-sm text-slate-600">
            This order already has a T&amp;A schedule. Regenerating will replace its existing milestones and re-sync live POs, Suppliers, Job Work, and Production.
          </p>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setConfirmReplaceOrderId(null)} className={btnSecondary}>Cancel</button>
            <button
              type="button"
              disabled={generating}
              onClick={() => confirmReplaceOrderId && void handleGenerate(confirmReplaceOrderId, true)}
              className={btnTeal}
            >
              {generating && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              Replace &amp; Sync
            </button>
          </div>
        </div>
      </Modal>

      {/* Confirm Delete */}
      <ConfirmDeleteModal
        open={Boolean(deleteTarget)}
        title="Delete T&A Milestone"
        entityLabel={deleteTarget ? <strong>{deleteTarget.milestone}</strong> : 'this milestone'}
        busy={deleting}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => void handleDeleteConfirm()}
      />

      {commsTarget && (
        <TaskCommsComposerModal
          target={commsTarget}
          employees={commsEmployees}
          onClose={() => setCommsTarget(null)}
          onSent={(res) => {
            if (res.ok) setNotice(res.message);
            else setError(res.message);
          }}
        />
      )}

      <TnaDelayAlertsModal
        open={delayModalOpen}
        initialTab={delayModalTab}
        canEdit={canEdit}
        onClose={() => setDelayModalOpen(false)}
      />
    </div>
  );
}

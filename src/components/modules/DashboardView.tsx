import { useEffect, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Sparkles, RefreshCw, AlertTriangle, Loader2, FileText, Download, Activity, CalendarClock } from 'lucide-react';
import { authFetch } from '../../lib/firebase.ts';
import { formatCurrency, formatNumber, PRODUCTION_STAGES } from '../../lib/erp-constants.ts';
import {
  btnSecondary,
  btnTeal,
  inputClass,
  KpiCard,
  Modal,
  PageHeader,
  selectClass,
  StatusText,
} from '../ui/Primitives.tsx';

const COMPANY_PROFILE_PDF = '/assets/aistudio/AYNGARAN_APPARELS_-_PROFILE._574b9bd1.pdf';

interface DashboardData {
  kpis: {
    activeBuyers: number;
    totalSuppliers: number;
    runningOrders: number;
    totalOrderValueInr: number;
    fabricStockKg: number;
    trimsStockPcs: number;
    pendingPurchaseOrders: number;
    pendingSampleApprovals: number;
    cuttingProgressPct: number;
    sewingProgressPct: number;
    finishingProgressPct: number;
    packedQty: number;
    shipmentPendingQty: number;
    outstandingSupplierPaymentsInr: number;
    buyerReceivablesInr: number;
    monthlySalesInr: number;
    monthlyPurchaseInr: number;
    productionEfficiencyPct: number;
    tnaTotal?: number;
    tnaCompleted?: number;
    tnaOverdue?: number;
    tnaCompletionPct?: number;
  };
  lowStockAlerts: Array<{
    id: number;
    itemCode: string;
    itemName: string;
    balanceQty: number;
    minStockLevel: number;
    unit: string;
  }>;
  openQualityCaps: Array<{
    id: number;
    inspectionType: string;
    defectCategory: string;
    responsibleDept: string;
    status: string;
  }>;
  stageProgress: Array<{
    stage: string;
    goodQty: number;
    targetQty: number;
    completionPct: number;
  }>;
  orderProfitability: Array<{
    orderId: number;
    buyerId?: number;
    buyerCode?: string;
    buyerPoNumber?: string;
    orderNo: string;
    styleNumber: string;
    buyerName: string;
    status: string;
    orderQty: number;
    deliveryDate?: string;
    revenueInr: number;
    costInr: number;
    profitInr: number;
    marginPct: number;
    tnaTotal?: number;
    tnaCompleted?: number;
    tnaOverdue?: number;
    tnaProgressPct?: number;
    nextMilestone?: string;
    poCount?: number;
    poNumbers?: string[];
    supplierNames?: string[];
    todayOutputQty?: number;
  }>;
  buyers: Array<{
    id: number;
    buyerCode?: string;
    companyName: string;
    ordersCount?: number;
    poCount?: number;
    tnaTotal?: number;
    tnaCompleted?: number;
    tnaOverdue?: number;
    tnaProgressPct?: number;
  }>;
  orders: Array<{ id: number; buyerId?: number; buyerPoNumber?: string; orderNo: string; styleNumber: string }>;
}

export function DashboardView({
  onNavigate,
  isBuyer = false,
  activeBuyerId = null,
  onSelectActiveBuyer,
}: {
  onNavigate: (moduleKey: string) => void;
  isBuyer?: boolean;
  activeBuyerId?: number | null;
  onSelectActiveBuyer?: (buyerId: number | null, jumpToModule?: string) => void;
}) {
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [buyerId, setBuyerId] = useState(activeBuyerId ? String(activeBuyerId) : '');
  const [orderId, setOrderId] = useState('');
  const [department, setDepartment] = useState('All');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');

  const [aiQuestion, setAiQuestion] = useState('');
  const [aiInsight, setAiInsight] = useState('');
  const [aiLoading, setAiLoading] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);

  async function loadDashboard() {
    setLoading(true);
    setError('');
    try {
      const qs = new URLSearchParams();
      if (buyerId) qs.set('buyerId', buyerId);
      if (orderId) qs.set('orderId', orderId);
      if (department && department !== 'All') qs.set('department', department);
      if (fromDate) qs.set('fromDate', fromDate);
      if (toDate) qs.set('toDate', toDate);

      const res = await authFetch(`/api/dashboard?${qs.toString()}`);
      if (!res.ok) throw new Error('Failed to load dashboard data.');
      setData(await res.json());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load dashboard.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    const next = activeBuyerId ? String(activeBuyerId) : '';
    setBuyerId(next);
    setOrderId('');
  }, [activeBuyerId]);

  useEffect(() => {
    void loadDashboard();
  }, [buyerId, orderId, department, fromDate, toDate]);

  async function runAiBrief() {
    setAiLoading(true);
    setAiInsight('');
    try {
      const res = await authFetch('/api/ai/insight', {
        method: 'POST',
        body: JSON.stringify({ question: aiQuestion }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'AI briefing failed.');
      setAiInsight(json.insight);
    } catch (err) {
      setAiInsight(err instanceof Error ? err.message : 'Unable to generate executive brief.');
    } finally {
      setAiLoading(false);
    }
  }

  const k = data?.kpis;
  const effectiveBuyerId = activeBuyerId ? String(activeBuyerId) : buyerId;
  const scopedBuyers = activeBuyerId
    ? (data?.buyers ?? []).filter((b) => b.id === activeBuyerId)
    : (data?.buyers ?? []);
  const activeBuyerObj = activeBuyerId
    ? (data?.buyers ?? []).find((b) => b.id === activeBuyerId) ?? null
    : null;
  const visibleOrders = (data?.orders ?? []).filter(
    (o) => !effectiveBuyerId || !o.buyerId || String(o.buyerId) === effectiveBuyerId,
  );

  function resolveBuyerIdForRow(row: DashboardData['orderProfitability'][number]): number | null {
    const ord = (data?.orders ?? []).find((o) => o.id === row.orderId);
    if (ord?.buyerId) return ord.buyerId;
    const byName = (data?.buyers ?? []).find(
      (b) => b.companyName.trim().toLowerCase() === (row.buyerName || '').trim().toLowerCase(),
    );
    return byName?.id ?? null;
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title={
          isBuyer
            ? 'My Order Dashboard'
            : activeBuyerObj
              ? `${activeBuyerObj.companyName} — Dashboard`
              : 'Executive Operations Dashboard'
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {!isBuyer && (
              <button type="button" onClick={() => onNavigate('tna')} className={btnSecondary}>
                <CalendarClock className="w-3.5 h-3.5 text-[#0F766E]" />
                T&amp;A Status
                {k && (k.tnaOverdue ?? 0) > 0 ? (
                  <span className="ml-0.5 px-1.5 py-0.5 rounded bg-rose-100 text-rose-700 font-mono text-[10px] font-bold">
                    {k.tnaOverdue} late
                  </span>
                ) : k && (k.tnaTotal ?? 0) > 0 ? (
                  <span className="ml-0.5 px-1.5 py-0.5 rounded bg-teal-50 text-[#0F766E] font-mono text-[10px] font-bold">
                    {k.tnaCompletionPct ?? 0}%
                  </span>
                ) : null}
              </button>
            )}
            <button type="button" onClick={() => onNavigate('onhand')} className={btnTeal}>
              <Activity className="w-3.5 h-3.5" />
              {isBuyer
                ? 'My Order Status'
                : activeBuyerObj
                  ? `All Details: ${activeBuyerObj.companyName}`
                  : 'All Buyer Status'}
            </button>
            <button type="button" onClick={() => setProfileOpen(true)} className={btnSecondary}>
              <FileText className="w-3.5 h-3.5" />
              Company Profile
            </button>
            <button type="button" onClick={loadDashboard} className={btnSecondary}>
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
          </div>
        }
      />

      {/* Buyer Quick-Select Strip — click one buyer to check ALL their details */}
      {!isBuyer && !activeBuyerId && (data?.buyers ?? []).length > 0 && (
        <div className="bg-white border border-slate-200 rounded-lg p-3.5 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-[11px] font-semibold text-slate-500 uppercase tracking-wide">
              All Buyers — Click a Buyer to Open Full Mapping (T&amp;A, POs, Orders, Styles, Costing &amp; Budget)
            </div>
            <button
              type="button"
              onClick={() => onNavigate('tna')}
              className="text-[11px] font-semibold text-[#0F766E] hover:underline inline-flex items-center gap-1 cursor-pointer"
            >
              <CalendarClock className="w-3.5 h-3.5" /> Open Full T&amp;A Calendar →
            </button>
          </div>
          <div className="flex flex-wrap gap-2">
            {(data?.buyers ?? []).map((b) => (
              <div
                key={b.id}
                className="inline-flex items-center rounded-md border border-teal-200 bg-teal-50/70 overflow-hidden"
              >
                <button
                  type="button"
                  onClick={() => onSelectActiveBuyer?.(b.id, 'onhand')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#0F766E] hover:bg-[#0F766E] hover:text-white transition-colors cursor-pointer"
                >
                  <span>{b.companyName}</span>
                  <span className="text-[10px] opacity-80 font-mono">
                    {b.ordersCount ?? 0} ord · {b.poCount ?? 0} PO
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => onSelectActiveBuyer?.(b.id, 'tna')}
                  className={`px-2 py-1.5 text-[10px] font-mono font-bold border-l border-teal-200 transition-colors cursor-pointer ${
                    (b.tnaOverdue ?? 0) > 0
                      ? 'bg-rose-50 text-rose-700 hover:bg-rose-600 hover:text-white'
                      : 'bg-white text-slate-600 hover:bg-[#0F223D] hover:text-white'
                  }`}
                  title={`Open T&A Calendar for ${b.companyName}`}
                >
                  T&amp;A {(b.tnaOverdue ?? 0) > 0 ? `${b.tnaOverdue}!` : `${b.tnaProgressPct ?? 0}%`}
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Focused Buyer Direct Links Panel */}
      {!isBuyer && activeBuyerId && (
        <div className="bg-teal-50 border border-teal-200 rounded-lg p-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs text-teal-950">
            Showing dashboard details for{' '}
            <strong className="text-[#0F223D]">{activeBuyerObj?.companyName || `Buyer #${activeBuyerId}`}</strong> only.
            Open any section below to check full details:
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                ['onhand', 'Full Order Status'],
                ['tna', 'T&A Calendar'],
                ['orders', 'PO / Orders'],
                ['costing', 'Costing'],
                ['budget', 'Budget Fixing'],
                ['purchasing', 'Purchase Orders'],
                ['production', 'Production'],
                ['suppliers', 'Suppliers'],
                ['jobwork', 'Job Work'],
                ['buyers', 'Buyer Profile'],
              ] as const
            ).map(([mod, label]) => (
              <button
                key={mod}
                type="button"
                onClick={() => onNavigate(mod)}
                className="px-2.5 py-1.5 rounded text-xs font-semibold bg-white text-[#0F766E] border border-teal-300 hover:bg-[#0F766E] hover:text-white transition-colors cursor-pointer"
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Filter Bar */}
      <div className="bg-white border border-slate-200 rounded-lg p-3.5 grid grid-cols-2 md:grid-cols-5 gap-3">
        <div>
          <label className="block text-[11px] font-medium text-slate-500 mb-1">Buyer</label>
          <select
            value={isBuyer ? String(data?.buyers[0]?.id ?? '') : effectiveBuyerId}
            disabled={isBuyer || Boolean(activeBuyerId)}
            onChange={(e) => {
              const v = e.target.value;
              setBuyerId(v);
              setOrderId('');
              onSelectActiveBuyer?.(v ? Number(v) : null);
            }}
            className={`${selectClass} ${isBuyer || activeBuyerId ? 'bg-teal-50 border-[#0F766E] text-[#0F766E] font-semibold cursor-not-allowed' : ''}`}
          >
            {!isBuyer && !activeBuyerId && <option value="">All buyers</option>}
            {scopedBuyers.map((b) => (
              <option key={b.id} value={b.id}>
                {b.companyName}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-[11px] font-medium text-slate-500 mb-1">Order</label>
          <select
            value={orderId}
            disabled={!isBuyer && !buyerId}
            onChange={(e) => setOrderId(e.target.value)}
            className={`${selectClass} ${!isBuyer && !buyerId ? 'bg-slate-50 text-slate-400 cursor-not-allowed' : ''}`}
          >
            {!isBuyer && !buyerId ? (
              <option value="">Select a buyer first</option>
            ) : visibleOrders.length === 0 ? (
              <option value="">No orders entered</option>
            ) : (
              <>
                <option value="">
                  {visibleOrders.length === 1
                    ? `${visibleOrders[0].orderNo} · ${visibleOrders[0].styleNumber}`
                    : `All buyer orders (${visibleOrders.length})`}
                </option>
                {visibleOrders.length > 1 &&
                  visibleOrders.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.orderNo} · {o.styleNumber}
                    </option>
                  ))}
              </>
            )}
          </select>
        </div>
        <div>
          <label className="block text-[11px] font-medium text-slate-500 mb-1">Department</label>
          <select
            value={department}
            onChange={(e) => setDepartment(e.target.value)}
            className={selectClass}
          >
            <option value="All">All stages</option>
            {PRODUCTION_STAGES.map((st) => (
              <option key={st} value={st}>
                {st}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-[11px] font-medium text-slate-500 mb-1">From date</label>
          <input
            type="date"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
            className={inputClass}
          />
        </div>
        <div>
          <label className="block text-[11px] font-medium text-slate-500 mb-1">To date</label>
          <input
            type="date"
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
            className={inputClass}
          />
        </div>
      </div>

      {error && (
        <div className="p-3 rounded-md bg-rose-50 border border-rose-200 text-xs text-rose-800">
          {error}
        </div>
      )}

      {/* Primary KPIs Row 1 */}
      {isBuyer ? (
        <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-6 gap-3">
          <KpiCard label="Running orders" value={k ? k.runningOrders : '—'} tone="teal" />
          <KpiCard
            label="Total order value"
            value={k ? formatCurrency(k.totalOrderValueInr, 'INR') : '—'}
            subtext="Converted to INR"
            tone="navy"
          />
          <KpiCard
            label="Pending samples"
            value={k ? k.pendingSampleApprovals : '—'}
            tone={k && k.pendingSampleApprovals > 0 ? 'amber' : 'default'}
          />
          <KpiCard label="Cutting progress" value={k ? `${k.cuttingProgressPct}%` : '—'} />
          <KpiCard label="Sewing progress" value={k ? `${k.sewingProgressPct}%` : '—'} />
          <KpiCard label="Finishing progress" value={k ? `${k.finishingProgressPct}%` : '—'} />
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-6 gap-3">
            <KpiCard label="Active buyers" value={k ? k.activeBuyers : '—'} tone="navy" />
            <KpiCard label="Suppliers" value={k ? k.totalSuppliers : '—'} />
            <KpiCard label="Running orders" value={k ? k.runningOrders : '—'} tone="teal" />
            <KpiCard
              label="Total order value"
              value={k ? formatCurrency(k.totalOrderValueInr, 'INR') : '—'}
              subtext="Converted to INR"
            />
            <KpiCard
              label="Fabric stock"
              value={k ? `${formatNumber(k.fabricStockKg, 1)} kg` : '—'}
            />
            <KpiCard
              label="Trims & accessories"
              value={k ? `${formatNumber(k.trimsStockPcs)} pcs` : '—'}
            />
          </div>

          {/* Operations KPIs Row 2 */}
          <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-6 gap-3">
            <KpiCard
              label="Pending POs"
              value={k ? k.pendingPurchaseOrders : '—'}
              tone={k && k.pendingPurchaseOrders > 0 ? 'amber' : 'default'}
            />
            <KpiCard
              label="Pending samples"
              value={k ? k.pendingSampleApprovals : '—'}
              tone={k && k.pendingSampleApprovals > 0 ? 'amber' : 'default'}
            />
            <KpiCard
              label="Cutting progress"
              value={k ? `${k.cuttingProgressPct}%` : '—'}
            />
            <KpiCard
              label="Sewing progress"
              value={k ? `${k.sewingProgressPct}%` : '—'}
            />
            <KpiCard
              label="Finishing progress"
              value={k ? `${k.finishingProgressPct}%` : '—'}
            />
            <KpiCard
              label="Production efficiency"
              value={k ? `${k.productionEfficiencyPct}%` : '—'}
              tone="teal"
            />
          </div>
        </>
      )}

      {/* Financial & Dispatch KPIs Row 3 */}
      {isBuyer ? (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <KpiCard label="Packed qty" value={k ? `${formatNumber(k.packedQty)} pcs` : '—'} />
          <KpiCard
            label="Shipment pending"
            value={k ? `${formatNumber(k.shipmentPendingQty)} pcs` : '—'}
          />
          <KpiCard
            label="Balance due"
            value={k ? formatCurrency(k.buyerReceivablesInr, 'INR') : '—'}
            tone="navy"
          />
          <KpiCard
            label="Production efficiency"
            value={k ? `${k.productionEfficiencyPct}%` : '—'}
            tone="teal"
          />
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-6 gap-3">
          <KpiCard label="Packed qty" value={k ? `${formatNumber(k.packedQty)} pcs` : '—'} />
          <KpiCard
            label="Shipment pending"
            value={k ? `${formatNumber(k.shipmentPendingQty)} pcs` : '—'}
          />
          <KpiCard
            label="Buyer receivables"
            value={k ? formatCurrency(k.buyerReceivablesInr, 'INR') : '—'}
            tone="navy"
          />
          <KpiCard
            label="Supplier payables"
            value={k ? formatCurrency(k.outstandingSupplierPaymentsInr, 'INR') : '—'}
            tone={k && k.outstandingSupplierPaymentsInr > 0 ? 'rose' : 'default'}
          />
          <KpiCard
            label="Monthly sales"
            value={k ? formatCurrency(k.monthlySalesInr, 'INR') : '—'}
            tone="teal"
          />
          <KpiCard
            label="Monthly purchase"
            value={k ? formatCurrency(k.monthlyPurchaseInr, 'INR') : '—'}
          />
        </div>
      )}

      {/* Charts Section */}
      <div className={isBuyer ? 'grid gap-5' : 'grid lg:grid-cols-2 gap-5'}>
        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-display text-sm font-semibold text-[#0F223D]">
              Production Stage Output (Good Qty)
            </h2>
            {!isBuyer && (
              <button
                type="button"
                onClick={() => onNavigate('production')}
                className="text-xs font-medium text-[#0F766E] hover:underline cursor-pointer"
              >
                Open floor tracker
              </button>
            )}
          </div>
          <div className="h-[250px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data?.stageProgress ?? []}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                <XAxis dataKey="stage" tick={{ fontSize: 12, fill: '#475569' }} />
                <YAxis tick={{ fontSize: 12, fill: '#64748B' }} />
                <Tooltip
                  formatter={(value: unknown) => [`${formatNumber(Number(value))} pcs`, 'Good Output']}
                />
                <Bar dataKey="goodQty" fill="#0F223D" radius={[4, 4, 0, 0]} maxBarSize={48} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        {!isBuyer && (
          <div className="bg-white border border-slate-200 rounded-lg p-5">
            <div className="flex items-center justify-between mb-4">
              <h2 className="font-display text-sm font-semibold text-[#0F223D]">
                Order-wise Revenue vs Cost (INR)
              </h2>
              <button
                type="button"
                onClick={() => onNavigate('costing')}
                className="text-xs font-medium text-[#0F766E] hover:underline cursor-pointer"
              >
                Open costing
              </button>
            </div>
            <div className="h-[250px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data?.orderProfitability ?? []}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                  <XAxis dataKey="orderNo" tick={{ fontSize: 11, fill: '#475569' }} />
                  <YAxis tick={{ fontSize: 11, fill: '#64748B' }} tickFormatter={(v) => `₹${Math.round(v / 100000)}L`} />
                  <Tooltip formatter={(value: unknown) => formatCurrency(Number(value), 'INR')} />
                  <Bar dataKey="revenueInr" name="Revenue" fill="#0F766E" radius={[4, 4, 0, 0]} maxBarSize={32} />
                  <Bar dataKey="costInr" name="Est. Cost" fill="#94A3B8" radius={[4, 4, 0, 0]} maxBarSize={32} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        )}
      </div>

      {/* All Buyers — Live T&A, PO, Style & Production Mapping */}
      {!isBuyer && (
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-sm font-semibold text-[#0F223D] flex items-center gap-2">
                <CalendarClock className="w-4 h-4 text-[#0F766E]" />
                T&amp;A Status &amp; Buyer → PO → Style Mapping
              </h2>
              <p className="text-[11px] text-slate-500">
                Click any Buyer, PO, Style, or action button to jump directly to its linked module.
              </p>
            </div>
            <div className="flex items-center gap-3 text-xs">
              <span className="font-mono text-slate-600">
                T&amp;A Done: <strong className="text-[#0F766E]">{k?.tnaCompleted ?? 0}/{k?.tnaTotal ?? 0}</strong> ({k?.tnaCompletionPct ?? 0}%)
              </span>
              {(k?.tnaOverdue ?? 0) > 0 && (
                <span className="font-mono font-semibold text-rose-700">
                  {k?.tnaOverdue} Overdue
                </span>
              )}
              <button
                type="button"
                onClick={() => onNavigate('tna')}
                className="text-xs font-semibold text-[#0F766E] hover:underline cursor-pointer"
              >
                Open T&amp;A Calendar →
              </button>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 text-slate-500 border-b border-slate-200">
                <tr>
                  <th className="px-4 py-2.5 text-left font-semibold">Buyer</th>
                  <th className="px-4 py-2.5 text-left font-semibold">Order / Buyer PO #</th>
                  <th className="px-4 py-2.5 text-left font-semibold">Style / Delivery</th>
                  <th className="px-4 py-2.5 text-left font-semibold min-w-[175px]">T&amp;A Progress</th>
                  <th className="px-4 py-2.5 text-left font-semibold">Linked POs / Vendors</th>
                  <th className="px-4 py-2.5 text-right font-semibold">Today Prod</th>
                  <th className="px-4 py-2.5 text-right font-semibold">Direct Links</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(data?.orderProfitability ?? []).length === 0 && (
                  <tr>
                    <td colSpan={7} className="px-4 py-6 text-center text-slate-500">
                      No orders found for the selected filter.
                    </td>
                  </tr>
                )}
                {(data?.orderProfitability ?? []).map((row) => {
                  const bId = resolveBuyerIdForRow(row);
                  const openForBuyer = (mod: string) => {
                    if (bId && onSelectActiveBuyer) onSelectActiveBuyer(bId, mod);
                    else onNavigate(mod);
                  };
                  return (
                    <tr key={`map-${row.orderId}`} className={(row.tnaOverdue ?? 0) > 0 ? 'bg-rose-50/40 hover:bg-rose-50' : 'hover:bg-slate-50/70'}>
                      <td className="px-4 py-2.5 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => openForBuyer('onhand')}
                          className="font-semibold text-[#0F223D] hover:text-[#0F766E] hover:underline text-left cursor-pointer"
                        >
                          {row.buyerName}
                        </button>
                        {row.buyerCode && <div className="text-[10px] font-mono text-slate-400">{row.buyerCode}</div>}
                      </td>
                      <td className="px-4 py-2.5 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => openForBuyer('orders')}
                          className="font-mono font-semibold text-[#0F223D] hover:text-[#0F766E] hover:underline cursor-pointer"
                        >
                          {row.orderNo}
                        </button>
                        {row.buyerPoNumber && (
                          <div className="text-[11px] font-mono text-[#0F766E]">PO: {row.buyerPoNumber}</div>
                        )}
                      </td>
                      <td className="px-4 py-2.5 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => openForBuyer('costing')}
                          className="font-semibold text-slate-800 hover:text-[#0F766E] hover:underline cursor-pointer"
                        >
                          {row.styleNumber}
                        </button>
                        <div className="text-[10px] font-mono text-slate-500">
                          {formatNumber(row.orderQty)} pcs · {row.deliveryDate || 'TBD'}
                        </div>
                      </td>
                      <td className="px-4 py-2.5">
                        {(row.tnaTotal ?? 0) > 0 ? (
                          <div className="space-y-1">
                            <div className="flex items-center justify-between text-[11px]">
                              <span className="font-semibold text-slate-800">
                                {row.tnaCompleted}/{row.tnaTotal} ({row.tnaProgressPct}%)
                              </span>
                              {(row.tnaOverdue ?? 0) > 0 && (
                                <span className="text-rose-700 font-semibold">{row.tnaOverdue} late</span>
                              )}
                            </div>
                            <div className="h-1.5 bg-slate-100 rounded-full overflow-hidden">
                              <div className="h-full bg-[#0F766E] rounded-full" style={{ width: `${row.tnaProgressPct ?? 0}%` }} />
                            </div>
                            {row.nextMilestone && (
                              <div className="text-[10px] text-slate-500 truncate max-w-[190px]" title={row.nextMilestone}>
                                {row.nextMilestone}
                              </div>
                            )}
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => openForBuyer('tna')}
                            className="text-[11px] font-medium text-amber-700 hover:underline cursor-pointer"
                          >
                            Setup T&amp;A →
                          </button>
                        )}
                      </td>
                      <td className="px-4 py-2.5">
                        {(row.poCount ?? 0) > 0 ? (
                          <div className="text-[11px] font-mono text-sky-800">
                            {row.poCount} PO{(row.poCount ?? 0) > 1 ? 's' : ''}: {(row.poNumbers ?? []).join(', ')}
                          </div>
                        ) : (
                          <span className="text-[11px] text-slate-400">No POs yet</span>
                        )}
                        {(row.supplierNames ?? []).length > 0 && (
                          <div className="text-[10px] text-slate-500 truncate max-w-[180px]">
                            {(row.supplierNames ?? []).join(', ')}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono whitespace-nowrap">
                        <span className={(row.todayOutputQty ?? 0) > 0 ? 'font-semibold text-emerald-700' : 'text-slate-400'}>
                          {formatNumber(row.todayOutputQty ?? 0)} pcs
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          {(
                            [
                              ['tna', 'T&A'],
                              ['orders', 'Order'],
                              ['costing', 'Cost'],
                              ['budget', 'Budget'],
                              ['purchasing', 'PO'],
                              ['production', 'Prod'],
                            ] as const
                          ).map(([mod, label]) => (
                            <button
                              key={mod}
                              type="button"
                              onClick={() => openForBuyer(mod)}
                              className="px-1.5 py-0.5 text-[10px] font-semibold rounded border border-slate-200 bg-white text-[#0F223D] hover:bg-[#0F766E] hover:text-white hover:border-[#0F766E] transition-colors cursor-pointer"
                            >
                              {label}
                            </button>
                          ))}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Order Summary / Profitability Table */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
          <h2 className="font-display text-sm font-semibold text-[#0F223D]">
            {isBuyer ? 'My Entered Orders' : 'Order-wise Profitability'}
          </h2>
          <span className="text-xs text-slate-500">
            {data?.orderProfitability.length ?? 0} orders
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-xs font-medium text-slate-500 border-b border-slate-200">
              <tr>
                <th className="px-4 py-2.5 text-left">Order</th>
                <th className="px-4 py-2.5 text-left">Buyer</th>
                <th className="px-4 py-2.5 text-left">Status</th>
                <th className="px-4 py-2.5 text-right">Qty</th>
                <th className="px-4 py-2.5 text-right">{isBuyer ? 'Order Value (INR)' : 'Revenue (INR)'}</th>
                {!isBuyer && (
                  <>
                    <th className="px-4 py-2.5 text-right">Cost (INR)</th>
                    <th className="px-4 py-2.5 text-right">Profit (INR)</th>
                    <th className="px-4 py-2.5 text-right">Margin</th>
                  </>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {(data?.orderProfitability ?? []).length === 0 && (
                <tr>
                  <td colSpan={isBuyer ? 5 : 8} className="px-4 py-6 text-center text-xs text-slate-500">
                    No entered orders found for the selected filter.
                  </td>
                </tr>
              )}
              {(data?.orderProfitability ?? []).map((row) => (
                <tr key={row.orderId} className="hover:bg-slate-50/70">
                  <td className="px-4 py-2.5">
                    <div className="font-mono text-xs font-medium text-[#0F223D]">{row.orderNo}</div>
                    <div className="text-xs text-slate-500">{row.styleNumber}</div>
                  </td>
                  <td className="px-4 py-2.5 text-slate-700">
                    {(() => {
                      const bId = resolveBuyerIdForRow(row);
                      if (!bId || isBuyer) return row.buyerName;
                      return (
                        <button
                          type="button"
                          onClick={() => onSelectActiveBuyer?.(bId, 'onhand')}
                          className="font-semibold text-[#0F223D] hover:text-[#0F766E] hover:underline text-left cursor-pointer"
                          title={`Open all details for ${row.buyerName}`}
                        >
                          {row.buyerName}
                        </button>
                      );
                    })()}
                  </td>
                  <td className="px-4 py-2.5"><StatusText status={row.status} /></td>
                  <td className="px-4 py-2.5 text-right font-mono tabular-nums text-xs">
                    {formatNumber(row.orderQty)}
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono tabular-nums text-xs">
                    {formatCurrency(row.revenueInr)}
                  </td>
                  {!isBuyer && (
                    <>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums text-xs text-slate-600">
                        {formatCurrency(row.costInr)}
                      </td>
                      <td className={`px-4 py-2.5 text-right font-mono tabular-nums text-xs font-semibold ${row.profitInr >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
                        {formatCurrency(row.profitInr)}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums text-xs">
                        {row.marginPct}%
                      </td>
                    </>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Bottom Split: Alerts + AI Executive Brief (hidden for Buyer logins) */}
      {!isBuyer && (
        <div className="grid lg:grid-cols-12 gap-5">
          <div className="lg:col-span-5 bg-white border border-slate-200 rounded-lg p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-sm font-semibold text-[#0F223D] flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-600" />
                Minimum Stock & Quality Alerts
              </h2>
            </div>

            <div className="divide-y divide-slate-100">
              {(data?.lowStockAlerts ?? []).length === 0 && (data?.openQualityCaps ?? []).length === 0 && (
                <p className="text-xs text-slate-500 py-3">No active stock or quality alerts.</p>
              )}
              {(data?.lowStockAlerts ?? []).map((item) => (
                <div key={item.id} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                  <div className="min-w-0">
                    <div className="font-medium text-slate-900 truncate">{item.itemName}</div>
                    <div className="text-slate-500 font-mono">
                      {item.itemCode} · Min {item.minStockLevel} {item.unit}
                    </div>
                  </div>
                  <span className="font-mono font-semibold text-rose-700 whitespace-nowrap">
                    {item.balanceQty} {item.unit}
                  </span>
                </div>
              ))}
              {(data?.openQualityCaps ?? []).map((cap) => (
                <div key={cap.id} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                  <div className="min-w-0">
                    <div className="font-medium text-slate-900">
                      {cap.inspectionType}: {cap.defectCategory}
                    </div>
                    <div className="text-slate-500">{cap.responsibleDept} Department</div>
                  </div>
                  <StatusText status={cap.status} />
                </div>
              ))}
            </div>
          </div>

          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-lg p-5">
            <div className="flex items-center justify-between mb-3">
              <h2 className="font-display text-sm font-semibold text-[#0F223D] flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-[#0F766E]" />
                Management Operations Brief
              </h2>
            </div>
            <p className="text-xs text-slate-500 mb-3">
              Generate an intelligent summary grounded in your live PostgreSQL orders, stock alerts,
              pending samples, receivables, and quality checks.
            </p>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                value={aiQuestion}
                onChange={(e) => setAiQuestion(e.target.value)}
                placeholder="Optional question (e.g. Which order needs urgent fabric replenishment?)"
                className={inputClass}
              />
              <button type="button" onClick={runAiBrief} disabled={aiLoading} className={btnTeal}>
                {aiLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                Generate brief
              </button>
            </div>
            {aiInsight && (
              <div className="mt-4 p-4 rounded-md bg-slate-50 border border-slate-200 text-xs text-slate-700 leading-relaxed whitespace-pre-wrap">
                {aiInsight}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Inline Company Profile PDF Modal */}
      <Modal
        open={profileOpen}
        title="Ayngaran Apparels — Company Profile (Since 2005)"
        onClose={() => setProfileOpen(false)}
        maxWidth="max-w-5xl"
      >
        <div className="space-y-3">
          <div className="w-full h-[70vh] border border-slate-200 rounded-md overflow-hidden bg-slate-100">
            <iframe
              src={COMPANY_PROFILE_PDF}
              title="Ayngaran Apparels Company Profile PDF"
              className="w-full h-full"
            />
          </div>
          <div className="flex justify-end gap-2">
            <a
              href={COMPANY_PROFILE_PDF}
              download="Ayngaran_Apparels_Company_Profile.pdf"
              className={btnTeal}
            >
              <Download className="w-3.5 h-3.5" /> Download PDF
            </a>
            <button type="button" onClick={() => setProfileOpen(false)} className={btnSecondary}>
              Close
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}

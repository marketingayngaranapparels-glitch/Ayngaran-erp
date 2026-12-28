import { useEffect, useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Download,
  ExternalLink,
  Eye,
  LayoutList,
  RefreshCw,
  Search,
  Table2,
} from 'lucide-react';
import { authFetch } from '../../lib/firebase.ts';
import {
  formatCurrency,
  formatNumber,
  ORDER_STATUSES,
  type ModuleKey,
} from '../../lib/erp-constants.ts';
import { exportToCsv } from '../../lib/export-utils.ts';
import {
  btnPrimary,
  btnSecondary,
  EmptyState,
  inputClass,
  KpiCard,
  Modal,
  PageHeader,
  selectClass,
  StatusText,
} from '../ui/Primitives.tsx';

interface LinkedOrderStatus {
  orderId: number;
  orderNo: string;
  buyerPoNumber: string;
  styleNumber: string;
  category: string;
  colour: string;
  orderQty: number;
  unitPrice: number;
  currency: string;
  valueInr: number;
  deliveryDate: string;
  shipmentDate: string;
  status: string;
  isOnHand: boolean;
  isOverdue: boolean;
  merchandiserName: string;
  costing: { total: number; approved: number; draft: number; avgMarginPct: number; status: string };
  sampling: { total: number; approved: number; pending: number; rejected: number };
  trims: { total: number; approved: number; pending: number; rejected: number };
  fabric: { issuedQty: number; receivedQty: number; txnCount: number };
  purchasing: { totalPos: number; openPos: number; receivedPos: number; totalPoValueInr: number };
  production: {
    cuttingQty: number;
    sewingQty: number;
    finishingQty: number;
    packingQty: number;
    overallPct: number;
  };
  quality: { totalChecks: number; passedChecks: number; failedChecks: number; openCaps: number };
  shipments: {
    totalShipments: number;
    packedQty: number;
    shippedQty: number;
    pendingQty: number;
    latestStatus: string;
  };
  finance: { invoicedInr: number; receivedInr: number; balanceDueInr: number };
}

interface BuyerOnHandSummary {
  buyerId: number;
  buyerCode: string;
  companyName: string;
  contactPerson: string;
  country: string;
  currency: string;
  paymentTerms: string;
  isActive: boolean;
  totalOrders: number;
  onHandOrders: number;
  shippedOrders: number;
  cancelledOrders: number;
  onHandQty: number;
  totalOrderQty: number;
  onHandValueInr: number;
  totalValueInr: number;
  nearestDeliveryDate: string;
  overdueOrders: number;
  stageCounts: Record<string, number>;
  costing: { total: number; approved: number; draft: number; avgMarginPct: number };
  sampling: { total: number; approved: number; pending: number; rejected: number };
  trims: { total: number; approved: number; pending: number; rejected: number };
  fabric: { issuedQty: number; receivedQty: number; txnCount: number };
  purchasing: { totalPos: number; openPos: number; receivedPos: number; totalPoValueInr: number };
  production: {
    cuttingQty: number;
    sewingQty: number;
    finishingQty: number;
    packingQty: number;
    overallPct: number;
  };
  quality: { totalChecks: number; passedChecks: number; failedChecks: number; openCaps: number };
  shipments: { totalShipments: number; packedQty: number; shippedQty: number; pendingQty: number };
  finance: { invoicedInr: number; receivedInr: number; balanceDueInr: number };
  orders: LinkedOrderStatus[];
}

interface OnHandResponse {
  totals: {
    totalBuyers: number;
    activeBuyersWithOnHand: number;
    totalOnHandOrders: number;
    totalOnHandQty: number;
    totalOnHandValueInr: number;
    overdueOrders: number;
    totalPackedQty: number;
    totalShippedQty: number;
    totalReceivablesInr: number;
    pendingSamples: number;
    pendingTrims: number;
    openQualityCaps: number;
  };
  merchandisers: string[];
  buyers: BuyerOnHandSummary[];
}

function ratioLabel(approved: number, total: number): string {
  if (total === 0) return '—';
  return `${approved}/${total}`;
}

function ratioTone(approved: number, total: number, rejected = 0): string {
  if (total === 0) return 'text-slate-400';
  if (rejected > 0) return 'text-rose-700 font-semibold';
  if (approved === total) return 'text-emerald-700 font-semibold';
  return 'text-amber-700 font-semibold';
}

function daysUntil(dateStr: string): number | null {
  if (!dateStr) return null;
  const target = new Date(`${dateStr}T00:00:00`);
  if (Number.isNaN(target.getTime())) return null;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return Math.round((target.getTime() - today.getTime()) / (24 * 60 * 60 * 1000));
}

export function OnHandBuyerStatusView({
  onNavigate,
  isBuyer = false,
  activeBuyerId = null,
  onSelectActiveBuyer,
}: {
  onNavigate: (moduleKey: ModuleKey) => void;
  isBuyer?: boolean;
  activeBuyerId?: number | null;
  onSelectActiveBuyer?: (buyerId: number | null) => void;
}) {
  const [data, setData] = useState<OnHandResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [viewMode, setViewMode] = useState<'buyer' | 'matrix'>('buyer');
  const [search, setSearch] = useState('');
  const [buyerFilter, setBuyerFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('ON_HAND');
  const [merchFilter, setMerchFilter] = useState('');
  const [dueFilter, setDueFilter] = useState('ALL');
  const [showEmptyBuyers, setShowEmptyBuyers] = useState(true);

  const [expandedBuyers, setExpandedBuyers] = useState<Set<number>>(new Set());
  const [detailOrder, setDetailOrder] = useState<{ buyer: BuyerOnHandSummary; order: LinkedOrderStatus } | null>(null);

  async function load() {
    setLoading(true);
    setError('');
    try {
      const res = await authFetch('/api/onhand-buyer-status');
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'Failed to load on-hand buyer status.');
      setData(json);
      // Expand buyers with on-hand orders by default on initial load
      setExpandedBuyers((prev) => {
        if (prev.size > 0) return prev;
        const next = new Set<number>();
        for (const b of (json.buyers ?? []) as BuyerOnHandSummary[]) {
          if (b.onHandOrders > 0 && next.size < 5) next.add(b.buyerId);
        }
        return next;
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load on-hand buyer status.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  function toggleBuyer(buyerId: number) {
    setExpandedBuyers((prev) => {
      const next = new Set(prev);
      if (next.has(buyerId)) next.delete(buyerId);
      else next.add(buyerId);
      return next;
    });
  }

  function matchesOrderFilters(buyer: BuyerOnHandSummary, o: LinkedOrderStatus): boolean {
    if (statusFilter === 'ON_HAND' && !o.isOnHand) return false;
    if (statusFilter !== 'ON_HAND' && statusFilter !== 'ALL' && o.status !== statusFilter) return false;
    if (merchFilter && o.merchandiserName !== merchFilter) return false;
    if (dueFilter !== 'ALL') {
      const d = daysUntil(o.deliveryDate || o.shipmentDate);
      if (dueFilter === 'OVERDUE' && !o.isOverdue) return false;
      if (dueFilter === '7D' && (d === null || d < 0 || d > 7)) return false;
      if (dueFilter === '30D' && (d === null || d < 0 || d > 30)) return false;
    }
    const q = search.trim().toLowerCase();
    if (q) {
      const hay = `${buyer.companyName} ${buyer.buyerCode} ${o.orderNo} ${o.buyerPoNumber} ${o.styleNumber} ${o.merchandiserName} ${o.colour}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  }

  useEffect(() => {
    if (activeBuyerId) {
      setBuyerFilter(String(activeBuyerId));
      setExpandedBuyers(new Set([activeBuyerId]));
    } else {
      setBuyerFilter('');
    }
  }, [activeBuyerId]);

  const scopedBuyersList = useMemo(() => {
    const list = data?.buyers ?? [];
    return activeBuyerId ? list.filter((b) => b.buyerId === activeBuyerId) : list;
  }, [data, activeBuyerId]);

  const effectiveBuyerFilter = activeBuyerId ? String(activeBuyerId) : buyerFilter;

  const filteredBuyers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return scopedBuyersList
      .filter((b) => (!effectiveBuyerFilter || String(b.buyerId) === effectiveBuyerFilter))
      .map((b) => {
        const matchingOrders = b.orders.filter((o) => matchesOrderFilters(b, o));
        return { buyer: b, matchingOrders };
      })
      .filter(({ buyer, matchingOrders }) => {
        if (matchingOrders.length > 0) return true;
        if (!showEmptyBuyers) return false;
        if (statusFilter !== 'ON_HAND' && statusFilter !== 'ALL') return false;
        if (merchFilter || dueFilter !== 'ALL') return false;
        if (!q) return true;
        return `${buyer.companyName} ${buyer.buyerCode} ${buyer.country}`.toLowerCase().includes(q);
      });
  }, [scopedBuyersList, effectiveBuyerFilter, statusFilter, merchFilter, dueFilter, search, showEmptyBuyers]);

  const flatRows = useMemo(() => {
    const rows: Array<{ buyer: BuyerOnHandSummary; order: LinkedOrderStatus }> = [];
    for (const { buyer, matchingOrders } of filteredBuyers) {
      for (const order of matchingOrders) {
        rows.push({ buyer, order });
      }
    }
    return rows;
  }, [filteredBuyers]);

  function handleExportCsv() {
    const rows = flatRows.map(({ buyer, order }) => ({
      Buyer_Code: buyer.buyerCode,
      Buyer_Name: buyer.companyName,
      Country: buyer.country,
      Order_No: order.orderNo,
      Buyer_PO: order.buyerPoNumber,
      Style: order.styleNumber,
      Category: order.category,
      Colour: order.colour,
      Merchandiser: order.merchandiserName || '—',
      Order_Qty: order.orderQty,
      Unit_Price: order.unitPrice,
      Currency: order.currency,
      Value_INR: order.valueInr,
      Delivery_Date: order.deliveryDate || order.shipmentDate || '—',
      Overdue: order.isOverdue ? 'Yes' : 'No',
      Order_Status: order.status,
      Costing_Approved: `${order.costing.approved}/${order.costing.total}`,
      Margin_Pct: order.costing.avgMarginPct,
      Samples_Approved: `${order.sampling.approved}/${order.sampling.total}`,
      Trims_Approved: `${order.trims.approved}/${order.trims.total}`,
      Fabric_Issued_Qty: order.fabric.issuedQty,
      POs_Open_Total: `${order.purchasing.openPos}/${order.purchasing.totalPos}`,
      Cutting_Good: order.production.cuttingQty,
      Sewing_Good: order.production.sewingQty,
      Finishing_Good: order.production.finishingQty,
      Production_Pct: `${order.production.overallPct}%`,
      Quality_Pass_Total: `${order.quality.passedChecks}/${order.quality.totalChecks}`,
      Open_CAP: order.quality.openCaps,
      Packed_Qty: order.shipments.packedQty,
      Shipped_Qty: order.shipments.shippedQty,
      Pending_Ship_Qty: order.shipments.pendingQty,
      Shipment_Status: order.shipments.latestStatus,
      Invoiced_INR: order.finance.invoicedInr,
      Received_INR: order.finance.receivedInr,
      Balance_Due_INR: order.finance.balanceDueInr,
    }));
    exportToCsv(`Ayngaran_All_Buyer_OnHand_Status_${new Date().toISOString().slice(0, 10)}.csv`, rows);
  }

  const t = useMemo(() => {
    if (!data) return null;
    if (!activeBuyerId) return data.totals;
    const list = scopedBuyersList;
    return {
      totalBuyers: list.length,
      activeBuyersWithOnHand: list.filter((b) => b.onHandOrders > 0).length,
      totalOnHandOrders: list.reduce((s, b) => s + b.onHandOrders, 0),
      totalOnHandQty: list.reduce((s, b) => s + b.onHandQty, 0),
      totalOnHandValueInr: list.reduce((s, b) => s + b.onHandValueInr, 0),
      overdueOrders: list.reduce((s, b) => s + b.overdueOrders, 0),
      totalPackedQty: list.reduce((s, b) => s + b.shipments.packedQty, 0),
      totalShippedQty: list.reduce((s, b) => s + b.shipments.shippedQty, 0),
      totalReceivablesInr: list.reduce((s, b) => s + b.finance.balanceDueInr, 0),
      pendingSamples: list.reduce((s, b) => s + b.sampling.pending, 0),
      pendingTrims: list.reduce((s, b) => s + b.trims.pending, 0),
      openQualityCaps: list.reduce((s, b) => s + b.quality.openCaps, 0),
    };
  }, [data, activeBuyerId, scopedBuyersList]);

  const focusedBuyerObj = activeBuyerId ? scopedBuyersList[0] ?? null : null;

  return (
    <div className="space-y-5">
      <PageHeader
        title={focusedBuyerObj ? `${focusedBuyerObj.companyName} — All Details` : 'All On-Hand Buyer Status'}
        subtitle={
          focusedBuyerObj
            ? 'Showing only this buyer across Orders, Costing, Sampling, Trims, Fabric, Purchasing, Production, Quality, Shipments & Finance.'
            : "Unified live tracker linking every buyer's orders in hand across Costing, Sampling, Trims, Fabric, Purchasing, Production, Quality, Shipments & Finance."
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={handleExportCsv} disabled={flatRows.length === 0} className={btnSecondary}>
              <Download className="w-3.5 h-3.5" /> Export CSV
            </button>
            <button type="button" onClick={() => void load()} className={btnSecondary}>
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
            </button>
          </div>
        }
      />

      {error && (
        <div className="p-3 rounded-md bg-rose-50 border border-rose-200 text-xs text-rose-800">{error}</div>
      )}

      {/* Portfolio KPI Summary */}
      <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-6 gap-3">
        <KpiCard
          label="Buyers w/ On-Hand"
          value={t ? `${t.activeBuyersWithOnHand} / ${t.totalBuyers}` : '—'}
          tone="navy"
        />
        <KpiCard label="On-Hand Orders" value={t ? t.totalOnHandOrders : '—'} tone="teal" />
        <KpiCard
          label="On-Hand Qty"
          value={t ? `${formatNumber(t.totalOnHandQty)} pcs` : '—'}
        />
        <KpiCard
          label="On-Hand Value"
          value={t ? formatCurrency(t.totalOnHandValueInr, 'INR') : '—'}
          subtext="Converted to INR"
        />
        <KpiCard
          label="Overdue Deliveries"
          value={t ? t.overdueOrders : '—'}
          tone={t && t.overdueOrders > 0 ? 'rose' : 'default'}
        />
        <KpiCard
          label="Pending Receivables"
          value={t ? formatCurrency(t.totalReceivablesInr, 'INR') : '—'}
          tone={t && t.totalReceivablesInr > 0 ? 'amber' : 'default'}
        />
      </div>

      {/* Filters & View Switcher */}
      <div className="bg-white border border-slate-200 rounded-lg p-3.5 space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search buyer, order, PO, style..."
              className={`${inputClass} pl-8`}
            />
          </div>
          <select
            value={isBuyer ? String(data?.buyers[0]?.buyerId ?? '') : effectiveBuyerFilter}
            disabled={isBuyer || Boolean(activeBuyerId)}
            onChange={(e) => {
              const v = e.target.value;
              setBuyerFilter(v);
              onSelectActiveBuyer?.(v ? Number(v) : null);
            }}
            className={`${selectClass} ${isBuyer || activeBuyerId ? 'bg-teal-50 border-[#0F766E] text-[#0F766E] font-semibold cursor-not-allowed' : ''}`}
          >
            {!isBuyer && !activeBuyerId && <option value="">All buyers</option>}
            {scopedBuyersList.map((b) => (
              <option key={b.buyerId} value={b.buyerId}>
                {b.companyName} ({b.onHandOrders} on-hand)
              </option>
            ))}
          </select>
          <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className={selectClass}>
            <option value="ON_HAND">On-Hand Orders Only</option>
            <option value="ALL">All Orders (incl. Shipped)</option>
            {ORDER_STATUSES.map((s) => (
              <option key={s} value={s}>{s}</option>
            ))}
          </select>
          <select value={merchFilter} onChange={(e) => setMerchFilter(e.target.value)} className={selectClass}>
            <option value="">All merchandisers</option>
            {(data?.merchandisers ?? []).map((m) => (
              <option key={m} value={m}>{m}</option>
            ))}
          </select>
          <select value={dueFilter} onChange={(e) => setDueFilter(e.target.value)} className={selectClass}>
            <option value="ALL">All delivery dates</option>
            <option value="OVERDUE">Overdue only</option>
            <option value="7D">Due in 7 days</option>
            <option value="30D">Due in 30 days</option>
          </select>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
          <div className="flex items-center gap-4 text-xs text-slate-600">
            {!isBuyer && (
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={showEmptyBuyers}
                  onChange={(e) => setShowEmptyBuyers(e.target.checked)}
                  className="accent-[#0F766E] w-3.5 h-3.5"
                />
                Show buyers with 0 matching orders
              </label>
            )}
            <span className="hidden sm:inline text-slate-400">
              Pending: <strong className="text-slate-700">{t?.pendingSamples ?? 0}</strong> samples ·{' '}
              <strong className="text-slate-700">{t?.pendingTrims ?? 0}</strong> trims ·{' '}
              <strong className="text-slate-700">{t?.openQualityCaps ?? 0}</strong> QC CAP
            </span>
          </div>

          <div className="flex items-center gap-1 p-1 bg-slate-50 border border-slate-200 rounded-md text-xs">
            <button
              type="button"
              onClick={() => setViewMode('buyer')}
              className={`px-2.5 py-1 rounded flex items-center gap-1.5 font-medium cursor-pointer transition-colors ${
                viewMode === 'buyer' ? 'bg-[#0F223D] text-white' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <LayoutList className="w-3.5 h-3.5" /> By Buyer
            </button>
            <button
              type="button"
              onClick={() => setViewMode('matrix')}
              className={`px-2.5 py-1 rounded flex items-center gap-1.5 font-medium cursor-pointer transition-colors ${
                viewMode === 'matrix' ? 'bg-[#0F223D] text-white' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Table2 className="w-3.5 h-3.5" /> Order Matrix
            </button>
          </div>
        </div>
      </div>

      {/* Empty State */}
      {!loading && filteredBuyers.length === 0 && (
        <div className="bg-white border border-slate-200 rounded-lg">
          <EmptyState
            title="No buyers or on-hand orders yet"
            description="Add a buyer and create orders to see live linked progress across Costing, Sampling, Trims, Fabric, Purchasing, Production, Quality, Shipments, and Finance."
            action={
              <div className="flex gap-2">
                <button type="button" onClick={() => onNavigate('buyers')} className={btnSecondary}>
                  Go to Buyers
                </button>
                <button type="button" onClick={() => onNavigate('orders')} className={btnPrimary}>
                  Create Order
                </button>
              </div>
            }
          />
        </div>
      )}

      {/* BY BUYER EXPANDABLE VIEW */}
      {viewMode === 'buyer' && filteredBuyers.length > 0 && (
        <div className="space-y-3">
          {filteredBuyers.map(({ buyer, matchingOrders }) => {
            const expanded = expandedBuyers.has(buyer.buyerId);
            return (
              <div key={buyer.buyerId} className="bg-white border border-slate-200 rounded-lg overflow-hidden">
                <button
                  type="button"
                  onClick={() => toggleBuyer(buyer.buyerId)}
                  className="w-full px-5 py-4 text-left hover:bg-slate-50/70 transition-colors cursor-pointer"
                >
                  <div className="flex flex-wrap items-center justify-between gap-4">
                    <div className="flex items-center gap-3 min-w-0">
                      {expanded ? (
                        <ChevronDown className="w-4 h-4 text-[#0F766E] shrink-0" />
                      ) : (
                        <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
                      )}
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-display text-sm font-semibold text-[#0F223D]">
                            {buyer.companyName}
                          </span>
                          <span className="font-mono text-[11px] text-slate-500">{buyer.buyerCode}</span>
                          <span className="text-[11px] text-slate-400">· {buyer.country}</span>
                          {!isBuyer && !activeBuyerId && onSelectActiveBuyer && (
                            <span
                              role="button"
                              tabIndex={0}
                              onClick={(e) => {
                                e.stopPropagation();
                                onSelectActiveBuyer(buyer.buyerId);
                              }}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter' || e.key === ' ') {
                                  e.preventDefault();
                                  e.stopPropagation();
                                  onSelectActiveBuyer(buyer.buyerId);
                                }
                              }}
                              className="px-2 py-0.5 rounded bg-teal-50 text-[#0F766E] border border-teal-200 hover:bg-[#0F766E] hover:text-white text-[10px] font-semibold transition-colors cursor-pointer"
                            >
                              Focus Only This Buyer →
                            </span>
                          )}
                          {buyer.overdueOrders > 0 && (
                            <span className="text-[11px] font-semibold text-rose-700">
                              · {buyer.overdueOrders} Overdue
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-slate-500 mt-0.5">
                          On-hand: <strong className="text-slate-800">{buyer.onHandOrders} orders</strong> ·{' '}
                          <strong className="text-slate-800">{formatNumber(buyer.onHandQty)} pcs</strong> ·{' '}
                          <strong className="text-slate-800">{formatCurrency(buyer.onHandValueInr, 'INR')}</strong>
                          {buyer.nearestDeliveryDate && (
                            <>
                              {' '}· Next delivery: <span className="font-mono text-slate-700">{buyer.nearestDeliveryDate}</span>
                            </>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Cross-module live department strip */}
                    <div className="grid grid-cols-4 sm:grid-cols-8 gap-3 text-center text-[11px] shrink-0">
                      <div>
                        <div className="text-slate-400">Costing</div>
                        <div className={`font-mono ${ratioTone(buyer.costing.approved, buyer.costing.total)}`}>
                          {ratioLabel(buyer.costing.approved, buyer.costing.total)}
                        </div>
                      </div>
                      <div>
                        <div className="text-slate-400">Samples</div>
                        <div className={`font-mono ${ratioTone(buyer.sampling.approved, buyer.sampling.total, buyer.sampling.rejected)}`}>
                          {ratioLabel(buyer.sampling.approved, buyer.sampling.total)}
                        </div>
                      </div>
                      <div>
                        <div className="text-slate-400">Trims</div>
                        <div className={`font-mono ${ratioTone(buyer.trims.approved, buyer.trims.total, buyer.trims.rejected)}`}>
                          {ratioLabel(buyer.trims.approved, buyer.trims.total)}
                        </div>
                      </div>
                      <div>
                        <div className="text-slate-400">POs</div>
                        <div className="font-mono font-semibold text-slate-700">
                          {buyer.purchasing.totalPos === 0 ? '—' : `${buyer.purchasing.openPos} open`}
                        </div>
                      </div>
                      <div>
                        <div className="text-slate-400">Prod</div>
                        <div className="font-mono font-semibold text-[#0F766E]">
                          {buyer.totalOrders === 0 ? '—' : `${buyer.production.overallPct}%`}
                        </div>
                      </div>
                      <div>
                        <div className="text-slate-400">QC</div>
                        <div className={`font-mono ${buyer.quality.openCaps > 0 ? 'text-rose-700 font-semibold' : buyer.quality.totalChecks > 0 ? 'text-emerald-700 font-semibold' : 'text-slate-400'}`}>
                          {buyer.quality.totalChecks === 0 ? '—' : buyer.quality.openCaps > 0 ? `${buyer.quality.openCaps} CAP` : 'Pass'}
                        </div>
                      </div>
                      <div>
                        <div className="text-slate-400">Shipped</div>
                        <div className="font-mono font-semibold text-slate-700">
                          {buyer.totalOrderQty === 0 ? '—' : formatNumber(buyer.shipments.shippedQty)}
                        </div>
                      </div>
                      <div>
                        <div className="text-slate-400">Due</div>
                        <div className={`font-mono font-semibold ${buyer.finance.balanceDueInr > 0 ? 'text-amber-700' : 'text-slate-400'}`}>
                          {buyer.finance.balanceDueInr > 0 ? `₹${Math.round(buyer.finance.balanceDueInr / 1000)}k` : '—'}
                        </div>
                      </div>
                    </div>
                  </div>
                </button>

                {expanded && (
                  <div className="border-t border-slate-200 bg-slate-50/40">
                    {matchingOrders.length === 0 ? (
                      <div className="px-5 py-4 text-xs text-slate-500 flex items-center justify-between">
                        <span>No orders match the current filter for {buyer.companyName}.</span>
                        <button
                          type="button"
                          onClick={() => onNavigate('orders')}
                          className="text-[#0F766E] font-medium hover:underline cursor-pointer"
                        >
                          Create Order →
                        </button>
                      </div>
                    ) : (
                      <div className="overflow-x-auto">
                        <table className="w-full text-xs">
                          <thead className="bg-slate-50 text-[11px] font-medium text-slate-500 border-b border-slate-200">
                            <tr>
                              <th className="px-4 py-2 text-left">Order / PO / Style</th>
                              <th className="px-3 py-2 text-left">Status</th>
                              <th className="px-3 py-2 text-right">Qty</th>
                              <th className="px-3 py-2 text-left">Delivery</th>
                              <th className="px-3 py-2 text-center">Cost</th>
                              <th className="px-3 py-2 text-center">Samp</th>
                              <th className="px-3 py-2 text-center">Trims</th>
                              <th className="px-3 py-2 text-right">Fabric</th>
                              <th className="px-3 py-2 text-center">POs</th>
                              <th className="px-3 py-2 text-left">Floor (C/S/F)</th>
                              <th className="px-3 py-2 text-center">QC</th>
                              <th className="px-3 py-2 text-right">Shipped</th>
                              <th className="px-3 py-2 text-right">Due</th>
                              <th className="px-3 py-2 text-right">Detail</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 bg-white">
                            {matchingOrders.map((o) => (
                              <tr key={o.orderId} className="hover:bg-slate-50/80">
                                <td className="px-4 py-2.5">
                                  <div className="font-mono font-semibold text-[#0F223D]">{o.orderNo}</div>
                                  <div className="text-[11px] text-slate-500">
                                    {o.styleNumber}
                                    {o.buyerPoNumber ? ` · PO ${o.buyerPoNumber}` : ''}
                                    {o.merchandiserName ? ` · ${o.merchandiserName}` : ''}
                                  </div>
                                </td>
                                <td className="px-3 py-2.5"><StatusText status={o.status} /></td>
                                <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                                  <div>{formatNumber(o.orderQty)}</div>
                                  <div className="text-[10px] text-slate-400">{formatCurrency(o.valueInr, 'INR')}</div>
                                </td>
                                <td className="px-3 py-2.5 font-mono whitespace-nowrap">
                                  <div className={o.isOverdue ? 'text-rose-700 font-semibold' : 'text-slate-700'}>
                                    {o.deliveryDate || o.shipmentDate || '—'}
                                  </div>
                                  {o.isOverdue && <div className="text-[10px] text-rose-600">Overdue</div>}
                                </td>
                                <td className={`px-3 py-2.5 text-center font-mono ${ratioTone(o.costing.approved, o.costing.total)}`}>
                                  {ratioLabel(o.costing.approved, o.costing.total)}
                                </td>
                                <td className={`px-3 py-2.5 text-center font-mono ${ratioTone(o.sampling.approved, o.sampling.total, o.sampling.rejected)}`}>
                                  {ratioLabel(o.sampling.approved, o.sampling.total)}
                                </td>
                                <td className={`px-3 py-2.5 text-center font-mono ${ratioTone(o.trims.approved, o.trims.total, o.trims.rejected)}`}>
                                  {ratioLabel(o.trims.approved, o.trims.total)}
                                </td>
                                <td className="px-3 py-2.5 text-right font-mono text-slate-600 whitespace-nowrap">
                                  {o.fabric.issuedQty > 0 ? `${o.fabric.issuedQty}` : '—'}
                                </td>
                                <td className="px-3 py-2.5 text-center font-mono text-slate-700">
                                  {o.purchasing.totalPos === 0 ? '—' : `${o.purchasing.openPos}/${o.purchasing.totalPos}`}
                                </td>
                                <td className="px-3 py-2.5 whitespace-nowrap">
                                  <div className="flex items-center gap-1.5">
                                    <div className="w-16 h-1.5 rounded-full bg-slate-200 overflow-hidden">
                                      <div
                                        className="h-full bg-[#0F766E]"
                                        style={{ width: `${o.production.overallPct}%` }}
                                      />
                                    </div>
                                    <span className="font-mono text-[11px] font-semibold text-[#0F223D]">
                                      {o.production.overallPct}%
                                    </span>
                                  </div>
                                  <div className="text-[10px] font-mono text-slate-400">
                                    {formatNumber(o.production.cuttingQty)}/{formatNumber(o.production.sewingQty)}/{formatNumber(o.production.finishingQty)}
                                  </div>
                                </td>
                                <td className={`px-3 py-2.5 text-center font-mono ${o.quality.openCaps > 0 ? 'text-rose-700 font-semibold' : o.quality.totalChecks > 0 ? 'text-emerald-700 font-semibold' : 'text-slate-400'}`}>
                                  {o.quality.totalChecks === 0 ? '—' : o.quality.openCaps > 0 ? `${o.quality.openCaps} CAP` : 'Pass'}
                                </td>
                                <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                                  <div>{formatNumber(o.shipments.shippedQty)}</div>
                                  <div className="text-[10px] text-slate-400">{o.shipments.latestStatus}</div>
                                </td>
                                <td className={`px-3 py-2.5 text-right font-mono tabular-nums whitespace-nowrap ${o.finance.balanceDueInr > 0 ? 'text-amber-700 font-semibold' : 'text-slate-400'}`}>
                                  {o.finance.balanceDueInr > 0 ? formatCurrency(o.finance.balanceDueInr, 'INR') : '—'}
                                </td>
                                <td className="px-3 py-2.5 text-right">
                                  <button
                                    type="button"
                                    onClick={() => setDetailOrder({ buyer, order: o })}
                                    className="p-1.5 rounded-md border border-slate-200 text-[#0F223D] hover:bg-slate-100 cursor-pointer"
                                    title="View full linked status"
                                    aria-label={`View full linked status for ${o.orderNo}`}
                                  >
                                    <Eye className="w-3.5 h-3.5" />
                                  </button>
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
            );
          })}
        </div>
      )}

      {/* ORDER MATRIX FLAT SHEET VIEW */}
      {viewMode === 'matrix' && (
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-5 py-3 border-b border-slate-200 flex items-center justify-between text-xs">
            <span className="font-display font-semibold text-[#0F223D]">
              Order-in-Hand Master Matrix
            </span>
            <span className="text-slate-500">{flatRows.length} linked order(s)</span>
          </div>
          {flatRows.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">
              No orders match your current filters.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 text-[11px] font-medium text-slate-500 border-b border-slate-200">
                  <tr>
                    <th className="px-4 py-2.5 text-left">Buyer</th>
                    <th className="px-3 py-2.5 text-left">Order / PO / Style</th>
                    <th className="px-3 py-2.5 text-left">Merchandiser</th>
                    <th className="px-3 py-2.5 text-right">Qty / INR</th>
                    <th className="px-3 py-2.5 text-left">Delivery</th>
                    <th className="px-3 py-2.5 text-left">Status</th>
                    <th className="px-3 py-2.5 text-center">Cost</th>
                    <th className="px-3 py-2.5 text-center">Samp</th>
                    <th className="px-3 py-2.5 text-center">Trims</th>
                    <th className="px-3 py-2.5 text-right">Fabric</th>
                    <th className="px-3 py-2.5 text-center">POs</th>
                    <th className="px-3 py-2.5 text-left">Prod %</th>
                    <th className="px-3 py-2.5 text-center">QC</th>
                    <th className="px-3 py-2.5 text-right">Shipped</th>
                    <th className="px-3 py-2.5 text-right">Due (INR)</th>
                    <th className="px-3 py-2.5 text-right">Open</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {flatRows.map(({ buyer, order: o }) => (
                    <tr key={o.orderId} className="hover:bg-slate-50/80">
                      <td className="px-4 py-2.5">
                        <div className="font-semibold text-[#0F223D] whitespace-nowrap">{buyer.companyName}</div>
                        <div className="text-[10px] font-mono text-slate-400">{buyer.buyerCode}</div>
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="font-mono font-semibold text-[#0F223D]">{o.orderNo}</div>
                        <div className="text-[10px] text-slate-500">
                          {o.styleNumber}{o.buyerPoNumber ? ` · PO ${o.buyerPoNumber}` : ''}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-slate-600 whitespace-nowrap">{o.merchandiserName || '—'}</td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums whitespace-nowrap">
                        <div>{formatNumber(o.orderQty)} pcs</div>
                        <div className="text-[10px] text-slate-400">{formatCurrency(o.valueInr, 'INR')}</div>
                      </td>
                      <td className={`px-3 py-2.5 font-mono whitespace-nowrap ${o.isOverdue ? 'text-rose-700 font-semibold' : 'text-slate-700'}`}>
                        {o.deliveryDate || o.shipmentDate || '—'}
                      </td>
                      <td className="px-3 py-2.5"><StatusText status={o.status} /></td>
                      <td className={`px-3 py-2.5 text-center font-mono ${ratioTone(o.costing.approved, o.costing.total)}`}>
                        {ratioLabel(o.costing.approved, o.costing.total)}
                      </td>
                      <td className={`px-3 py-2.5 text-center font-mono ${ratioTone(o.sampling.approved, o.sampling.total, o.sampling.rejected)}`}>
                        {ratioLabel(o.sampling.approved, o.sampling.total)}
                      </td>
                      <td className={`px-3 py-2.5 text-center font-mono ${ratioTone(o.trims.approved, o.trims.total, o.trims.rejected)}`}>
                        {ratioLabel(o.trims.approved, o.trims.total)}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono text-slate-600">
                        {o.fabric.issuedQty > 0 ? o.fabric.issuedQty : '—'}
                      </td>
                      <td className="px-3 py-2.5 text-center font-mono text-slate-700">
                        {o.purchasing.totalPos === 0 ? '—' : `${o.purchasing.openPos}/${o.purchasing.totalPos}`}
                      </td>
                      <td className="px-3 py-2.5 font-mono font-semibold text-[#0F766E]">{o.production.overallPct}%</td>
                      <td className={`px-3 py-2.5 text-center font-mono ${o.quality.openCaps > 0 ? 'text-rose-700 font-semibold' : o.quality.totalChecks > 0 ? 'text-emerald-700 font-semibold' : 'text-slate-400'}`}>
                        {o.quality.totalChecks === 0 ? '—' : o.quality.openCaps > 0 ? `${o.quality.openCaps} CAP` : 'Pass'}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums">{formatNumber(o.shipments.shippedQty)}</td>
                      <td className={`px-3 py-2.5 text-right font-mono tabular-nums whitespace-nowrap ${o.finance.balanceDueInr > 0 ? 'text-amber-700 font-semibold' : 'text-slate-400'}`}>
                        {o.finance.balanceDueInr > 0 ? formatCurrency(o.finance.balanceDueInr, 'INR') : '—'}
                      </td>
                      <td className="px-3 py-2.5 text-right">
                        <button
                          type="button"
                          onClick={() => setDetailOrder({ buyer, order: o })}
                          className="p-1.5 rounded-md border border-slate-200 text-[#0F223D] hover:bg-slate-100 cursor-pointer"
                          title="Open 360° Order Status"
                        >
                          <Eye className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* 360° Linked Order Status Modal */}
      <Modal
        open={Boolean(detailOrder)}
        title={
          detailOrder
            ? `${detailOrder.buyer.companyName} — ${detailOrder.order.orderNo} (${detailOrder.order.styleNumber})`
            : 'Order Linked Status'
        }
        onClose={() => setDetailOrder(null)}
        maxWidth="max-w-4xl"
      >
        {detailOrder && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-lg bg-slate-50 border border-slate-200 text-xs">
              <div className="space-y-0.5">
                <div className="font-semibold text-[#0F223D]">
                  {detailOrder.buyer.companyName} ({detailOrder.buyer.buyerCode}) · {detailOrder.order.category} · {detailOrder.order.colour}
                </div>
                <div className="text-slate-500">
                  PO: <span className="font-mono text-slate-700">{detailOrder.order.buyerPoNumber || '—'}</span> · Merchandiser:{' '}
                  <span className="text-slate-700">{detailOrder.order.merchandiserName || '—'}</span> · Delivery:{' '}
                  <span className={`font-mono ${detailOrder.order.isOverdue ? 'text-rose-700 font-semibold' : 'text-slate-700'}`}>
                    {detailOrder.order.deliveryDate || detailOrder.order.shipmentDate || '—'}
                  </span>
                </div>
              </div>
              <div className="flex items-center gap-3">
                <div className="text-right font-mono">
                  <div className="font-semibold text-[#0F223D]">{formatNumber(detailOrder.order.orderQty)} pcs</div>
                  <div className="text-[11px] text-slate-500">{formatCurrency(detailOrder.order.valueInr, 'INR')}</div>
                </div>
                <StatusText status={detailOrder.order.status} />
              </div>
            </div>

            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {[
                {
                  title: 'Costing',
                  module: 'costing' as ModuleKey,
                  primary: ratioLabel(detailOrder.order.costing.approved, detailOrder.order.costing.total),
                  sub: `${detailOrder.order.costing.status} · Margin ${detailOrder.order.costing.avgMarginPct}%`,
                },
                {
                  title: 'Sampling',
                  module: 'sampling' as ModuleKey,
                  primary: ratioLabel(detailOrder.order.sampling.approved, detailOrder.order.sampling.total),
                  sub: `${detailOrder.order.sampling.pending} pending · ${detailOrder.order.sampling.rejected} rejected`,
                },
                {
                  title: 'Trims Approvals',
                  module: 'trims' as ModuleKey,
                  primary: ratioLabel(detailOrder.order.trims.approved, detailOrder.order.trims.total),
                  sub: `${detailOrder.order.trims.pending} pending · ${detailOrder.order.trims.rejected} rejected`,
                },
                {
                  title: 'Fabric & Store Ledger',
                  module: 'inventory' as ModuleKey,
                  primary: `${detailOrder.order.fabric.issuedQty} issued`,
                  sub: `${detailOrder.order.fabric.receivedQty} inward · ${detailOrder.order.fabric.txnCount} txns`,
                },
                {
                  title: 'Purchasing POs',
                  module: 'purchasing' as ModuleKey,
                  primary: `${detailOrder.order.purchasing.openPos} open / ${detailOrder.order.purchasing.totalPos}`,
                  sub: `${detailOrder.order.purchasing.receivedPos} received · ${formatCurrency(detailOrder.order.purchasing.totalPoValueInr, 'INR')}`,
                },
                {
                  title: 'Production Floor',
                  module: 'production' as ModuleKey,
                  primary: `${detailOrder.order.production.overallPct}% complete`,
                  sub: `Cut ${formatNumber(detailOrder.order.production.cuttingQty)} · Sew ${formatNumber(detailOrder.order.production.sewingQty)} · Fin ${formatNumber(detailOrder.order.production.finishingQty)}`,
                },
                {
                  title: 'Quality & CAP',
                  module: 'quality' as ModuleKey,
                  primary:
                    detailOrder.order.quality.totalChecks === 0
                      ? 'Not inspected'
                      : `${detailOrder.order.quality.passedChecks}/${detailOrder.order.quality.totalChecks} Passed`,
                  sub: `${detailOrder.order.quality.openCaps} open CAP · ${detailOrder.order.quality.failedChecks} failed`,
                },
                {
                  title: 'Packing & Shipment',
                  module: 'shipments' as ModuleKey,
                  primary: `${formatNumber(detailOrder.order.shipments.shippedQty)} shipped`,
                  sub: `Packed ${formatNumber(detailOrder.order.shipments.packedQty)} · Pending ${formatNumber(detailOrder.order.shipments.pendingQty)} · ${detailOrder.order.shipments.latestStatus}`,
                },
                {
                  title: 'Finance & Receivables',
                  module: 'accounts' as ModuleKey,
                  primary: formatCurrency(detailOrder.order.finance.balanceDueInr, 'INR'),
                  sub: `Invoiced ${formatCurrency(detailOrder.order.finance.invoicedInr, 'INR')} · Recd ${formatCurrency(detailOrder.order.finance.receivedInr, 'INR')}`,
                },
              ].map((card) => (
                <div key={card.title} className="p-3.5 rounded-lg border border-slate-200 bg-white flex flex-col justify-between gap-2">
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-medium text-slate-500">{card.title}</span>
                      <button
                        type="button"
                        onClick={() => {
                          setDetailOrder(null);
                          onNavigate(card.module);
                        }}
                        className="text-[11px] font-medium text-[#0F766E] hover:underline flex items-center gap-0.5 cursor-pointer"
                      >
                        Open <ExternalLink className="w-3 h-3" />
                      </button>
                    </div>
                    <div className="mt-1 font-mono text-base font-semibold text-[#0F223D]">{card.primary}</div>
                  </div>
                  <div className="text-[11px] text-slate-500">{card.sub}</div>
                </div>
              ))}
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
              <button
                type="button"
                onClick={() => {
                  setDetailOrder(null);
                  onNavigate('orders');
                }}
                className={btnPrimary}
              >
                Open Orders Module
              </button>
              <button type="button" onClick={() => setDetailOrder(null)} className={btnSecondary}>
                Close
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}

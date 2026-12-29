import { useEffect, useMemo, useState } from 'react';
import {
  Building2,
  CheckCircle2,
  ClipboardList,
  Download,
  Eye,
  FileText,
  Image as ImageIcon,
  Loader2,
  Lock,
  LogOut,
  Paperclip,
  Search,
  ShoppingBag,
  ZoomIn,
  ZoomOut,
  RotateCcw,
} from 'lucide-react';
import { BrandLogo } from '../BrandLogo.tsx';
import { authFetch } from '../../lib/firebase.ts';
import { formatCurrency, formatNumber, safeJsonParse } from '../../lib/erp-constants.ts';
import { isPdfDataUrl } from '../../lib/pdf-renderer.ts';
import { fetchAttachmentAsBlob, formatBytes } from '../../lib/costing-uploads.ts';
import { PdfCanvasViewer, PdfThumbnail } from '../ui/PdfViewer.tsx';
import { btnPrimary, btnSecondary, btnTeal, Modal, StatusText } from '../ui/Primitives.tsx';

interface SupplierProfile {
  id: number;
  supplierCode: string;
  companyName: string;
  category: string;
  subCategories?: string[];
  city: string;
}

interface LinkedBuyerItem {
  id: number;
  buyerCode: string;
  companyName: string;
}

interface ConfirmedCosting {
  id: number;
  buyerId: number | null;
  buyerName: string;
  buyerCode: string;
  orderId: number | null;
  orderNo: string;
  buyerPoNumber: string;
  styleNumber: string;
  versionNo: number;
  currency: string;
  orderQty: number;
  description: string;
  sizeRange: string;
  costingDate: string;
  fabricTotalPerPc: number;
  trimsTotalPerPc: number;
  printingTotalPerPc: number;
  cmtTotalPerPc: number;
  productionBudgetCapInr: number;
  totalWeightKgs: number;
  topWeightKgs: number;
  bottomWeightKgs: number;
  topConsumptionGms: number;
  bottomConsumptionGms: number;
  topFabricCostPerKg: number;
  bottomFabricCostPerKg: number;
  gsmTop: number;
  gsmBottom: number;
  fabricSpec: {
    yarnTitle: string;
    topLossPct: number;
    bottomLossPct: number;
    processes: Array<{ label: string; top: number; bottom: number }>;
    yarnBlends: Array<{ yarn: string; pct: number; rate: number }>;
    qtyPcsTop: number;
    qtyPcsBottom: number;
    excessPctTop: number;
    excessPctBottom: number;
  } | null;
  trimsRows: Array<{ label: string; amount: number }>;
  cmtRows: Array<{ label: string; top: number; bottom: number }>;
  cadImageName: string;
  cadImageDataUrl: string;
  cadImage2Name: string;
  cadImage2DataUrl: string;
  cadImage3Name: string;
  cadImage3DataUrl: string;
  techpackName: string;
  techpackDataUrl: string;
  techpackAttachmentId: number | null;
  techpackSizeBytes: number;
  techpackMimeType: string;
  approvedBy: string;
  approvedAt: string;
  notes: string;
}

interface SupplierPo {
  id: number;
  poNumber: string;
  poDate: string;
  supplierId: number;
  supplierName: string;
  buyerId?: number | null;
  buyerCode?: string;
  buyerName: string;
  orderId: number | null;
  orderNo: string;
  buyerPoNumber?: string;
  styleNumber: string;
  category: string;
  deliveryDate: string;
  currency: string;
  subtotal: number;
  totalAmount: number;
  status: string;
  itemsJson: string;
  terms: string;
}

interface SupplierJobWork {
  id: number;
  challanNo: string;
  challanDate: string;
  supplierId: number;
  supplierName: string;
  buyerId?: number | null;
  buyerCode?: string;
  buyerName: string;
  orderId: number | null;
  orderNo: string;
  buyerPoNumber?: string;
  styleNumber: string;
  processName: string;
  lotNumber: string;
  materialDesc: string;
  outwardWeightKg: number;
  returnWeightKg: number;
  acceptedWeightKg: number;
  rejectedWeightKg: number;
  ratePerKg: number;
  amount: number;
  status: string;
  remarks: string;
}

interface PoLineItem {
  description?: string;
  name?: string;
  qty?: number;
  unit?: string;
  rate?: number;
  amount?: number;
}

interface PreviewDoc {
  title: string;
  fileName: string;
  dataUrl?: string;
  attachmentId?: number | null;
  mimeType?: string;
  fileSizeBytes?: number;
}

async function downloadAttachment(attachmentId: number, fileName: string) {
  const blob = await fetchAttachmentAsBlob(attachmentId);
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName || 'techpack.pdf';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export function SupplierPortalView({
  user,
  onLogout,
}: {
  user: { fullName: string; email: string; role: string; username?: string | null };
  onLogout: () => void;
}) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [tab, setTab] = useState<'costings' | 'pos' | 'jobwork'>('costings');
  const [profile, setProfile] = useState<SupplierProfile | null>(null);
  const [linkedBuyers, setLinkedBuyers] = useState<LinkedBuyerItem[]>([]);
  const [costings, setCostings] = useState<ConfirmedCosting[]>([]);
  const [pos, setPos] = useState<SupplierPo[]>([]);
  const [jobWork, setJobWork] = useState<SupplierJobWork[]>([]);

  const [buyerFilter, setBuyerFilter] = useState<string>('ALL');
  const [orderFilter, setOrderFilter] = useState<string>('ALL');
  const [search, setSearch] = useState('');

  const [selectedSheet, setSelectedSheet] = useState<ConfirmedCosting | null>(null);
  const [previewDoc, setPreviewDoc] = useState<PreviewDoc | null>(null);
  const [zoom, setZoom] = useState(100);
  const [downloadingId, setDownloadingId] = useState<number | null>(null);

  async function loadPortal() {
    setLoading(true);
    setError('');
    try {
      const res = await authFetch('/api/supplier-portal/overview');
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(json.error || 'Failed to load Supplier Portal.');
        return;
      }
      setProfile(json.supplierProfile ?? null);
      setLinkedBuyers(Array.isArray(json.linkedBuyers) ? json.linkedBuyers : []);
      setCostings(Array.isArray(json.confirmedCostings) ? json.confirmedCostings : []);
      setPos(Array.isArray(json.purchaseOrders) ? json.purchaseOrders : []);
      setJobWork(Array.isArray(json.jobWorkChallans) ? json.jobWorkChallans : []);
    } catch {
      setError('Unable to reach the server. Please try again.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadPortal();
  }, []);

  const buyerOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const b of linkedBuyers) {
      map.set(String(b.id), b.companyName);
    }
    for (const c of costings) {
      const key = c.buyerId ? String(c.buyerId) : 'UNLINKED';
      if (!map.has(key)) {
        map.set(key, c.buyerId ? c.buyerName : 'General Confirmed Styles');
      }
    }
    for (const p of pos) {
      if (p.buyerId && !map.has(String(p.buyerId))) {
        map.set(String(p.buyerId), p.buyerName || `Buyer #${p.buyerId}`);
      }
    }
    for (const j of jobWork) {
      if (j.buyerId && !map.has(String(j.buyerId))) {
        map.set(String(j.buyerId), j.buyerName || `Buyer #${j.buyerId}`);
      }
    }
    return Array.from(map.entries()).map(([id, name]) => ({ id, name }));
  }, [linkedBuyers, costings, pos, jobWork]);

  const orderOptions = useMemo(() => {
    const seen = new Map<string, string>();
    for (const c of costings) {
      if (buyerFilter !== 'ALL' && (c.buyerId ? String(c.buyerId) : 'UNLINKED') !== buyerFilter) continue;
      if (c.orderId) seen.set(String(c.orderId), `${c.orderNo} · ${c.styleNumber}`);
    }
    for (const p of pos) {
      if (buyerFilter !== 'ALL' && String(p.buyerId ?? 'UNLINKED') !== buyerFilter) continue;
      if (p.orderId) seen.set(String(p.orderId), `${p.orderNo} · ${p.styleNumber}`);
    }
    for (const j of jobWork) {
      if (buyerFilter !== 'ALL' && String(j.buyerId ?? 'UNLINKED') !== buyerFilter) continue;
      if (j.orderId) seen.set(String(j.orderId), `${j.orderNo} · ${j.styleNumber}`);
    }
    return Array.from(seen.entries()).map(([id, label]) => ({ id, label }));
  }, [costings, pos, jobWork, buyerFilter]);

  const filteredCostings = useMemo(() => {
    const q = search.trim().toLowerCase();
    return costings.filter((c) => {
      const bKey = c.buyerId ? String(c.buyerId) : 'UNLINKED';
      if (buyerFilter !== 'ALL' && bKey !== buyerFilter) return false;
      if (orderFilter !== 'ALL' && String(c.orderId ?? '') !== orderFilter) return false;
      if (q) {
        const hay = `${c.buyerName} ${c.orderNo} ${c.buyerPoNumber} ${c.styleNumber} ${c.description}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [costings, buyerFilter, orderFilter, search]);

  const filteredPos = useMemo(() => {
    const q = search.trim().toLowerCase();
    return pos.filter((p) => {
      const bKey = p.buyerId ? String(p.buyerId) : 'UNLINKED';
      if (buyerFilter !== 'ALL' && bKey !== buyerFilter) return false;
      if (orderFilter !== 'ALL' && String(p.orderId ?? '') !== orderFilter) return false;
      if (q) {
        const hay = `${p.poNumber} ${p.orderNo} ${p.buyerPoNumber || ''} ${p.buyerName} ${p.styleNumber} ${p.category} ${p.status}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [pos, buyerFilter, orderFilter, search]);

  const filteredJobWork = useMemo(() => {
    const q = search.trim().toLowerCase();
    return jobWork.filter((j) => {
      const bKey = j.buyerId ? String(j.buyerId) : 'UNLINKED';
      if (buyerFilter !== 'ALL' && bKey !== buyerFilter) return false;
      if (orderFilter !== 'ALL' && String(j.orderId ?? '') !== orderFilter) return false;
      if (q) {
        const hay = `${j.challanNo} ${j.orderNo} ${j.buyerPoNumber || ''} ${j.buyerName} ${j.styleNumber} ${j.processName} ${j.status}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [jobWork, buyerFilter, orderFilter, search]);

  const totalApprovedBudgetInr = filteredCostings.reduce((s, c) => s + (c.productionBudgetCapInr || 0), 0);
  const openPosCount = filteredPos.filter((p) => p.status !== 'Paid' && p.status !== 'Cancelled').length;

  function openCadOrTech(doc: PreviewDoc) {
    setZoom(100);
    setPreviewDoc(doc);
  }

  async function handleDownloadTech(c: ConfirmedCosting) {
    if (c.techpackAttachmentId) {
      setDownloadingId(c.techpackAttachmentId);
      try {
        await downloadAttachment(c.techpackAttachmentId, c.techpackName || 'techpack.pdf');
      } finally {
        setDownloadingId(null);
      }
    }
  }

  return (
    <div className="min-h-screen bg-[#F5F7FA] flex flex-col">
      {/* Dedicated Supplier Portal Header */}
      <header className="bg-[#0F223D] text-white border-b border-white/10 sticky top-0 z-30">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-4 min-w-0">
            <BrandLogo light />
            <div className="hidden sm:block h-6 w-px bg-white/20" />
            <div className="hidden sm:block min-w-0">
              <div className="text-xs font-semibold text-teal-300 flex items-center gap-1.5">
                <Building2 className="w-3.5 h-3.5 shrink-0" />
                Supplier Portal
              </div>
              <div className="text-xs text-slate-300 truncate">
                {profile ? `${profile.companyName} (${profile.supplierCode})` : user.fullName || user.username}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <div className="text-right hidden md:block">
              <div className="text-xs font-medium text-white truncate max-w-[180px]">{user.fullName || user.username}</div>
              <div className="text-[11px] text-slate-300">{user.username || user.email}</div>
            </div>
            <button
              type="button"
              onClick={onLogout}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-white/10 hover:bg-white/20 text-xs font-medium text-white transition-colors cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" /> Sign Out
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-7xl w-full mx-auto px-4 sm:px-6 py-6 space-y-5 flex-1">
        {/* Welcome / Summary */}
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="font-display text-xl font-semibold text-[#0F223D]">
              Admin-Confirmed Buyer Order Costings &amp; Purchase Orders
            </h1>
            <p className="text-xs text-slate-600 mt-0.5">
              Only final Admin-approved production specifications and rate caps are displayed here. Internal factory margins and buyer pricing are hidden.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1 p-1 bg-white border border-slate-200 rounded-lg text-xs">
            <button
              type="button"
              onClick={() => setTab('costings')}
              className={`px-3 py-1.5 rounded-md font-medium flex items-center gap-1.5 cursor-pointer transition-colors ${
                tab === 'costings' ? 'bg-[#0F223D] text-white' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <CheckCircle2 className="w-3.5 h-3.5" /> Confirmed Costings ({filteredCostings.length})
            </button>
            <button
              type="button"
              onClick={() => setTab('pos')}
              className={`px-3 py-1.5 rounded-md font-medium flex items-center gap-1.5 cursor-pointer transition-colors ${
                tab === 'pos' ? 'bg-[#0F223D] text-white' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <ShoppingBag className="w-3.5 h-3.5" /> My POs ({filteredPos.length})
            </button>
            <button
              type="button"
              onClick={() => setTab('jobwork')}
              className={`px-3 py-1.5 rounded-md font-medium flex items-center gap-1.5 cursor-pointer transition-colors ${
                tab === 'jobwork' ? 'bg-[#0F223D] text-white' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <ClipboardList className="w-3.5 h-3.5" /> Job Work ({filteredJobWork.length})
            </button>
          </div>
        </div>

        {/* KPI Cards */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="bg-white border border-slate-200 rounded-lg p-4">
            <div className="text-xs text-slate-500">Confirmed Buyer Orders</div>
            <div className="mt-1 font-mono text-2xl font-semibold text-[#0F223D] tabular-nums">{filteredCostings.length}</div>
          </div>
          <div className="bg-white border border-slate-200 rounded-lg p-4">
            <div className="text-xs text-slate-500">Approved Material Budget Cap</div>
            <div className="mt-1 font-mono text-xl font-semibold text-[#0F766E] tabular-nums">
              {formatCurrency(totalApprovedBudgetInr, 'INR')}
            </div>
          </div>
          <div className="bg-white border border-slate-200 rounded-lg p-4">
            <div className="text-xs text-slate-500">Linked POs / Open</div>
            <div className="mt-1 font-mono text-2xl font-semibold text-[#0F223D] tabular-nums">
              {filteredPos.length}
              <span className="text-xs font-normal text-amber-700 ml-1.5">({openPosCount} open)</span>
            </div>
          </div>
          <div className="bg-white border border-slate-200 rounded-lg p-4">
            <div className="text-xs text-slate-500">Job Work Challans</div>
            <div className="mt-1 font-mono text-2xl font-semibold text-[#0F223D] tabular-nums">{filteredJobWork.length}</div>
          </div>
        </div>

        {error && (
          <div className="p-3 rounded-md bg-rose-50 border border-rose-200 text-xs text-rose-800">{error}</div>
        )}

        {/* Filter Bar */}
        <div className="bg-white border border-slate-200 rounded-lg p-3 flex flex-wrap items-center gap-3">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={
                tab === 'costings'
                  ? 'Search buyer, order no, PO or style…'
                  : tab === 'pos'
                    ? 'Search PO number, buyer, order or category…'
                    : 'Search challan no, buyer, order, style or process…'
              }
              className="w-full h-9 pl-8 pr-3 rounded-md border border-slate-200 text-xs bg-slate-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0F766E]/25"
            />
          </div>
          <select
            value={buyerFilter}
            onChange={(e) => {
              setBuyerFilter(e.target.value);
              setOrderFilter('ALL');
            }}
            className="h-9 px-3 rounded-md border border-slate-200 text-xs bg-white text-slate-800"
          >
            <option value="ALL">All Linked Buyers ({buyerOptions.length})</option>
            {buyerOptions.map((b) => (
              <option key={b.id} value={b.id}>{b.name}</option>
            ))}
          </select>
          <select
            value={orderFilter}
            onChange={(e) => setOrderFilter(e.target.value)}
            className="h-9 px-3 rounded-md border border-slate-200 text-xs bg-white text-slate-800"
          >
            <option value="ALL">All Orders ({orderOptions.length})</option>
            {orderOptions.map((o) => (
              <option key={o.id} value={o.id}>{o.label}</option>
            ))}
          </select>
        </div>

        {/* Loading State */}
        {loading ? (
          <div className="bg-white border border-slate-200 rounded-lg py-16 flex flex-col items-center justify-center text-slate-500 gap-2">
            <Loader2 className="w-6 h-6 animate-spin text-[#0F766E]" />
            <span className="text-xs">Loading confirmed specs &amp; purchase orders…</span>
          </div>
        ) : tab === 'costings' ? (
          <div className="space-y-3">
            {buyerOptions.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setBuyerFilter('ALL');
                    setOrderFilter('ALL');
                  }}
                  className={`px-2.5 py-1 rounded-md text-xs font-medium border transition-colors cursor-pointer ${
                    buyerFilter === 'ALL'
                      ? 'bg-[#0F223D] text-white border-[#0F223D]'
                      : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  All Buyers ({costings.length})
                </button>
                {buyerOptions.map((b) => {
                  const count = costings.filter((c) => (c.buyerId ? String(c.buyerId) : 'UNLINKED') === b.id).length;
                  return (
                    <button
                      key={b.id}
                      type="button"
                      onClick={() => {
                        setBuyerFilter(b.id);
                        setOrderFilter('ALL');
                      }}
                      className={`px-2.5 py-1 rounded-md text-xs font-medium border transition-colors cursor-pointer ${
                        buyerFilter === b.id
                          ? 'bg-[#0F766E] text-white border-[#0F766E]'
                          : 'bg-white text-slate-700 border-slate-200 hover:bg-teal-50'
                      }`}
                    >
                      {b.name} ({count})
                    </button>
                  );
                })}
              </div>
            )}

            <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="bg-slate-50 text-xs font-medium text-slate-500 border-b border-slate-200">
                    <tr>
                      <th className="px-4 py-2.5 text-left">Buyer &amp; Order</th>
                      <th className="px-4 py-2.5 text-left">Style / CAD</th>
                      <th className="px-4 py-2.5 text-right">Qty / Wt. kgs</th>
                      <th className="px-4 py-2.5 text-right">Fabric Cap/pc</th>
                      <th className="px-4 py-2.5 text-right">Trims Cap/pc</th>
                      <th className="px-4 py-2.5 text-right">Print / CMT Cap/pc</th>
                      <th className="px-4 py-2.5 text-right">Approved Budget Cap</th>
                      <th className="px-4 py-2.5 text-left">Confirmed</th>
                      <th className="px-4 py-2.5 text-right">Specs &amp; Files</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredCostings.length === 0 ? (
                      <tr>
                        <td colSpan={9} className="px-6 py-12 text-center text-xs text-slate-500">
                          <Lock className="w-6 h-6 text-slate-300 mx-auto mb-2" />
                          No Admin-confirmed costing sheets match your filter yet. Once Admin approves &amp; confirms a buyer order costing, it appears here automatically.
                        </td>
                      </tr>
                    ) : (
                      filteredCostings.map((c) => {
                        const cads = [
                          c.cadImageDataUrl ? { label: 'CAD 1', name: c.cadImageName || 'cad-1', url: c.cadImageDataUrl } : null,
                          c.cadImage2DataUrl ? { label: 'CAD 2', name: c.cadImage2Name || 'cad-2', url: c.cadImage2DataUrl } : null,
                          c.cadImage3DataUrl ? { label: 'CAD 3', name: c.cadImage3Name || 'cad-3', url: c.cadImage3DataUrl } : null,
                        ].filter((x): x is { label: string; name: string; url: string } => Boolean(x));
                        const hasTech = Boolean(c.techpackAttachmentId || c.techpackDataUrl);

                        return (
                          <tr key={c.id} className="hover:bg-slate-50/70">
                            <td className="px-4 py-3">
                              <div className="font-semibold text-[#0F223D] text-xs">{c.buyerName}</div>
                              <div className="font-mono text-[11px] text-[#0F766E]">
                                {c.orderNo ? `${c.orderNo}${c.buyerPoNumber ? ` · PO ${c.buyerPoNumber}` : ''}` : 'Confirmed Style'}
                              </div>
                            </td>
                            <td className="px-4 py-3">
                              <div className="flex items-center gap-2">
                                {cads.length > 0 ? (
                                  <div className="flex items-center gap-1 shrink-0">
                                    {cads.map((cad) => (
                                      <button
                                        key={cad.label}
                                        type="button"
                                        onClick={() => openCadOrTech({ title: `${c.styleNumber} — ${cad.label}`, fileName: cad.name, dataUrl: cad.url })}
                                        className="cursor-pointer hover:opacity-80"
                                        title={`View ${cad.label}`}
                                      >
                                        <PdfThumbnail
                                          dataUrl={cad.url}
                                          alt={cad.label}
                                          className="w-8 h-8 rounded border border-slate-200 object-cover bg-white"
                                          fallbackClassName="w-8 h-8 rounded border border-slate-200 bg-[#0F223D] text-white flex items-center justify-center"
                                          maxWidth={100}
                                        />
                                      </button>
                                    ))}
                                  </div>
                                ) : (
                                  <div className="w-8 h-8 rounded border border-dashed border-slate-200 flex items-center justify-center text-slate-300 shrink-0">
                                    <ImageIcon className="w-3.5 h-3.5" />
                                  </div>
                                )}
                                <div className="min-w-0">
                                  <div className="font-mono text-xs font-semibold text-[#0F223D] truncate">
                                    {c.styleNumber} · Rev {c.versionNo}
                                  </div>
                                  <div className="text-[11px] text-slate-500 truncate max-w-[180px]">
                                    {c.description || c.sizeRange || '—'}
                                  </div>
                                </div>
                              </div>
                            </td>
                            <td className="px-4 py-3 text-right font-mono text-xs tabular-nums whitespace-nowrap">
                              <div className="font-semibold text-slate-800">{formatNumber(c.orderQty)} pcs</div>
                              <div className="text-[11px] text-slate-500">
                                {c.totalWeightKgs > 0 ? `${formatNumber(c.totalWeightKgs, 1)} kg` : '—'}
                              </div>
                            </td>
                            <td className="px-4 py-3 text-right font-mono text-xs tabular-nums whitespace-nowrap">
                              {formatCurrency(c.fabricTotalPerPc, 'INR')}
                              {c.topFabricCostPerKg > 0 && (
                                <div className="text-[10px] text-slate-500">₹{c.topFabricCostPerKg}/kg</div>
                              )}
                            </td>
                            <td className="px-4 py-3 text-right font-mono text-xs tabular-nums whitespace-nowrap">
                              {formatCurrency(c.trimsTotalPerPc, 'INR')}
                            </td>
                            <td className="px-4 py-3 text-right font-mono text-xs tabular-nums whitespace-nowrap">
                              <div>{formatCurrency(c.printingTotalPerPc + c.cmtTotalPerPc, 'INR')}</div>
                              <div className="text-[10px] text-slate-500">
                                Print {formatCurrency(c.printingTotalPerPc, 'INR')} · CMT {formatCurrency(c.cmtTotalPerPc, 'INR')}
                              </div>
                            </td>
                            <td className="px-4 py-3 text-right font-mono text-xs font-semibold text-[#0F766E] tabular-nums whitespace-nowrap">
                              {formatCurrency(c.productionBudgetCapInr, 'INR')}
                            </td>
                            <td className="px-4 py-3 text-[11px] whitespace-nowrap">
                              <div className="flex items-center gap-1 text-emerald-700 font-semibold">
                                <Lock className="w-3 h-3" /> Confirmed
                              </div>
                              <div className="text-slate-500">{c.approvedAt || '—'}</div>
                            </td>
                            <td className="px-4 py-3 text-right whitespace-nowrap">
                              <div className="inline-flex items-center gap-1.5">
                                {hasTech && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      openCadOrTech({
                                        title: `${c.styleNumber} — Techpack`,
                                        fileName: c.techpackName || 'techpack.pdf',
                                        dataUrl: c.techpackAttachmentId ? undefined : c.techpackDataUrl,
                                        attachmentId: c.techpackAttachmentId,
                                        mimeType: c.techpackMimeType,
                                        fileSizeBytes: c.techpackSizeBytes,
                                      })
                                    }
                                    className="px-2 py-1 rounded border border-teal-200 bg-teal-50 text-[#0F766E] hover:bg-teal-100 text-[11px] font-medium flex items-center gap-1 cursor-pointer"
                                  >
                                    <Paperclip className="w-3 h-3" /> Techpack
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => setSelectedSheet(c)}
                                  className={`${btnPrimary} py-1 px-2.5 text-[11px]`}
                                >
                                  <Eye className="w-3 h-3" /> View Spec
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        ) : tab === 'pos' ? (
          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 text-xs font-medium text-slate-500 border-b border-slate-200">
                  <tr>
                    <th className="px-4 py-2.5 text-left">PO Number / Date</th>
                    <th className="px-4 py-2.5 text-left">Buyer / Order / Style</th>
                    <th className="px-4 py-2.5 text-left">Category</th>
                    <th className="px-4 py-2.5 text-left">Items Summary</th>
                    <th className="px-4 py-2.5 text-left">Delivery</th>
                    <th className="px-4 py-2.5 text-right">Amount</th>
                    <th className="px-4 py-2.5 text-left">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredPos.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-6 py-12 text-center text-xs text-slate-500">
                        <ClipboardList className="w-6 h-6 text-slate-300 mx-auto mb-2" />
                        No purchase orders match your filter yet.
                      </td>
                    </tr>
                  ) : (
                    filteredPos.map((po) => {
                      const items = safeJsonParse<PoLineItem[]>(po.itemsJson, []);
                      return (
                        <tr key={po.id} className="hover:bg-slate-50/70">
                          <td className="px-4 py-3 whitespace-nowrap">
                            <div className="font-mono text-xs font-semibold text-[#0F223D]">{po.poNumber}</div>
                            <div className="text-[11px] text-slate-500">{po.poDate || '—'}</div>
                          </td>
                          <td className="px-4 py-3">
                            <div className="text-xs font-medium text-slate-900">{po.buyerName || '—'}</div>
                            <div className="font-mono text-[11px] text-[#0F766E]">
                              {po.orderNo ? `${po.orderNo} · ${po.styleNumber}` : 'General PO'}
                            </div>
                          </td>
                          <td className="px-4 py-3 text-xs text-slate-700 whitespace-nowrap">{po.category}</td>
                          <td className="px-4 py-3 text-xs text-slate-600">
                            {items.length === 0
                              ? '—'
                              : items
                                  .slice(0, 2)
                                  .map((it) => `${it.description || it.name || 'Item'} (${it.qty ?? 0} ${it.unit || ''})`)
                                  .join(', ') + (items.length > 2 ? ` +${items.length - 2} more` : '')}
                          </td>
                          <td className="px-4 py-3 font-mono text-xs text-slate-600 whitespace-nowrap">{po.deliveryDate || '—'}</td>
                          <td className="px-4 py-3 text-right font-mono text-xs font-semibold text-[#0F223D] tabular-nums whitespace-nowrap">
                            {formatCurrency(po.totalAmount, po.currency)}
                          </td>
                          <td className="px-4 py-3 whitespace-nowrap">
                            <StatusText status={po.status} />
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        ) : (
          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 text-xs font-medium text-slate-500 border-b border-slate-200">
                  <tr>
                    <th className="px-4 py-2.5 text-left">Challan No / Date</th>
                    <th className="px-4 py-2.5 text-left">Buyer / Order / Style</th>
                    <th className="px-4 py-2.5 text-left">Process / Material</th>
                    <th className="px-4 py-2.5 text-right">Outward / Return (kg)</th>
                    <th className="px-4 py-2.5 text-right">Rate / kg</th>
                    <th className="px-4 py-2.5 text-right">Amount</th>
                    <th className="px-4 py-2.5 text-left">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredJobWork.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-6 py-12 text-center text-xs text-slate-500">
                        <ClipboardList className="w-6 h-6 text-slate-300 mx-auto mb-2" />
                        No job work challans are mapped to this filter yet.
                      </td>
                    </tr>
                  ) : (
                    filteredJobWork.map((j) => (
                      <tr key={j.id} className="hover:bg-slate-50/70">
                        <td className="px-4 py-3 whitespace-nowrap">
                          <div className="font-mono text-xs font-semibold text-[#0F223D]">{j.challanNo}</div>
                          <div className="text-[11px] text-slate-500">{j.challanDate || '—'}</div>
                        </td>
                        <td className="px-4 py-3">
                          <div className="text-xs font-medium text-slate-900">{j.buyerName || '—'}</div>
                          <div className="font-mono text-[11px] text-[#0F766E]">
                            {j.orderNo ? `${j.orderNo} · ${j.styleNumber}` : j.styleNumber || 'General'}
                          </div>
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-700">
                          <div className="font-semibold">{j.processName}</div>
                          {j.materialDesc && <div className="text-[11px] text-slate-500">{j.materialDesc}</div>}
                        </td>
                        <td className="px-4 py-3 text-right font-mono text-xs tabular-nums whitespace-nowrap">
                          {formatNumber(j.outwardWeightKg, 1)} / {formatNumber(j.returnWeightKg, 1)} kg
                        </td>
                        <td className="px-4 py-3 text-right font-mono text-xs tabular-nums whitespace-nowrap">
                          {formatCurrency(j.ratePerKg, 'INR')}
                        </td>
                        <td className="px-4 py-3 text-right font-mono text-xs font-semibold text-[#0F223D] tabular-nums whitespace-nowrap">
                          {formatCurrency(j.amount, 'INR')}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <StatusText status={j.status} />
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </main>

      {/* Supplier Costing Spec Modal (No internal margins / buyer FOB shown) */}
      <Modal
        open={Boolean(selectedSheet)}
        title={
          selectedSheet
            ? `Confirmed Spec — ${selectedSheet.buyerName} · ${selectedSheet.orderNo || selectedSheet.styleNumber}`
            : 'Confirmed Spec'
        }
        onClose={() => setSelectedSheet(null)}
        maxWidth="max-w-5xl"
      >
        {selectedSheet && (
          <div className="space-y-4 text-xs">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 bg-slate-50 border border-slate-200 rounded-lg p-3">
              <div>
                <div className="text-slate-500">Buyer / Order</div>
                <div className="font-semibold text-[#0F223D]">{selectedSheet.buyerName}</div>
                <div className="font-mono text-[#0F766E]">{selectedSheet.orderNo || '—'}</div>
              </div>
              <div>
                <div className="text-slate-500">Style / Size Range</div>
                <div className="font-mono font-semibold text-[#0F223D]">{selectedSheet.styleNumber}</div>
                <div className="text-slate-600">{selectedSheet.sizeRange || '—'}</div>
              </div>
              <div>
                <div className="text-slate-500">Order Qty / Total Weight</div>
                <div className="font-mono font-semibold text-[#0F223D]">{formatNumber(selectedSheet.orderQty)} pcs</div>
                <div className="font-mono text-slate-600">
                  {selectedSheet.totalWeightKgs > 0 ? `${formatNumber(selectedSheet.totalWeightKgs, 1)} kg` : '—'}
                </div>
              </div>
              <div>
                <div className="text-slate-500">Approved Rate Cap Budget</div>
                <div className="font-mono font-semibold text-[#0F766E]">
                  {formatCurrency(selectedSheet.productionBudgetCapInr, 'INR')}
                </div>
                <div className="text-[10px] text-slate-500">Confirmed {selectedSheet.approvedAt}</div>
              </div>
            </div>

            <div className="grid md:grid-cols-2 gap-4">
              {/* Fabric & Process Caps */}
              <div className="border border-slate-200 rounded-lg overflow-hidden">
                <div className="px-3 py-2 bg-[#0F223D] text-white font-semibold flex items-center justify-between">
                  <span>Fabric &amp; Process Rate Caps (INR/kg)</span>
                  <span className="font-mono">₹{selectedSheet.fabricTotalPerPc}/pc</span>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead className="bg-slate-50 text-slate-500 border-b border-slate-200">
                      <tr>
                        <th className="px-3 py-1.5 text-left">Particulars</th>
                        <th className="px-3 py-1.5 text-right">Top</th>
                        <th className="px-3 py-1.5 text-right">Bottom</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {(selectedSheet.fabricSpec?.processes ?? []).map((p, idx) => (
                        <tr key={idx}>
                          <td className="px-3 py-1.5 text-slate-700">{p.label || '—'}</td>
                          <td className="px-3 py-1.5 text-right font-mono">{p.top}</td>
                          <td className="px-3 py-1.5 text-right font-mono">{p.bottom}</td>
                        </tr>
                      ))}
                      <tr className="bg-yellow-50 font-semibold">
                        <td className="px-3 py-1.5">Fabric Cost / kg (incl. loss)</td>
                        <td className="px-3 py-1.5 text-right font-mono">₹{selectedSheet.topFabricCostPerKg}</td>
                        <td className="px-3 py-1.5 text-right font-mono">₹{selectedSheet.bottomFabricCostPerKg}</td>
                      </tr>
                      <tr className="bg-slate-50">
                        <td className="px-3 py-1.5">Consumption (g/pc) · Wt. (kgs)</td>
                        <td className="px-3 py-1.5 text-right font-mono">
                          {selectedSheet.topConsumptionGms}g · {selectedSheet.topWeightKgs}kg
                        </td>
                        <td className="px-3 py-1.5 text-right font-mono">
                          {selectedSheet.bottomConsumptionGms}g · {selectedSheet.bottomWeightKgs}kg
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Trims & CMT Caps */}
              <div className="space-y-3">
                <div className="border border-slate-200 rounded-lg overflow-hidden">
                  <div className="px-3 py-2 bg-[#0F766E] text-white font-semibold flex items-center justify-between">
                    <span>Trims Rate Cap (INR/pc)</span>
                    <span className="font-mono">₹{selectedSheet.trimsTotalPerPc}/pc</span>
                  </div>
                  <div className="max-h-48 overflow-y-auto overflow-x-auto">
                    <table className="w-full text-xs">
                      <tbody className="divide-y divide-slate-100">
                        {selectedSheet.trimsRows.filter((t) => t.amount > 0 || t.label).map((t, idx) => (
                          <tr key={idx}>
                            <td className="px-3 py-1.5 text-slate-700">{t.label}</td>
                            <td className="px-3 py-1.5 text-right font-mono">₹{t.amount}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                <div className="border border-slate-200 rounded-lg overflow-hidden">
                  <div className="px-3 py-2 bg-[#0F223D] text-white font-semibold flex items-center justify-between">
                    <span>CMT / Job Work Rate Cap (INR/pc)</span>
                    <span className="font-mono">₹{selectedSheet.cmtTotalPerPc}/pc</span>
                  </div>
                  <div className="max-h-48 overflow-y-auto overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead className="bg-slate-50 text-slate-500 border-b border-slate-200">
                        <tr>
                          <th className="px-3 py-1 text-left">Operation</th>
                          <th className="px-3 py-1 text-right">Top</th>
                          <th className="px-3 py-1 text-right">Bottom</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {selectedSheet.cmtRows.filter((c) => c.top > 0 || c.bottom > 0 || c.label).map((c, idx) => (
                          <tr key={idx}>
                            <td className="px-3 py-1 text-slate-700">{c.label}</td>
                            <td className="px-3 py-1 text-right font-mono">₹{c.top}</td>
                            <td className="px-3 py-1 text-right font-mono">₹{c.bottom}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            </div>

            {/* CAD 1-3 & Techpack */}
            <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg flex flex-wrap items-center gap-3">
              {[
                { label: 'CAD 1', name: selectedSheet.cadImageName, url: selectedSheet.cadImageDataUrl },
                { label: 'CAD 2', name: selectedSheet.cadImage2Name, url: selectedSheet.cadImage2DataUrl },
                { label: 'CAD 3', name: selectedSheet.cadImage3Name, url: selectedSheet.cadImage3DataUrl },
              ]
                .filter((x) => Boolean(x.url))
                .map((cad) => (
                  <button
                    key={cad.label}
                    type="button"
                    onClick={() => openCadOrTech({ title: `${selectedSheet.styleNumber} — ${cad.label}`, fileName: cad.name || cad.label, dataUrl: cad.url })}
                    className="flex items-center gap-2 px-2.5 py-1.5 rounded-md bg-white border border-slate-200 hover:border-[#0F766E] cursor-pointer"
                  >
                    <PdfThumbnail
                      dataUrl={cad.url}
                      alt={cad.label}
                      className="w-8 h-8 rounded object-cover bg-white"
                      fallbackClassName="w-8 h-8 rounded bg-[#0F223D] text-white flex items-center justify-center"
                      maxWidth={100}
                    />
                    <span className="font-medium text-[#0F223D]">View {cad.label}</span>
                  </button>
                ))}
              {(selectedSheet.techpackAttachmentId || selectedSheet.techpackDataUrl) && (
                <div className="flex items-center gap-2 ml-auto">
                  <button
                    type="button"
                    onClick={() =>
                      openCadOrTech({
                        title: `${selectedSheet.styleNumber} — Full Techpack`,
                        fileName: selectedSheet.techpackName || 'techpack.pdf',
                        dataUrl: selectedSheet.techpackAttachmentId ? undefined : selectedSheet.techpackDataUrl,
                        attachmentId: selectedSheet.techpackAttachmentId,
                        mimeType: selectedSheet.techpackMimeType,
                        fileSizeBytes: selectedSheet.techpackSizeBytes,
                      })
                    }
                    className={btnTeal}
                  >
                    <FileText className="w-3.5 h-3.5" /> View Techpack
                    {selectedSheet.techpackSizeBytes ? ` (${formatBytes(selectedSheet.techpackSizeBytes)})` : ''}
                  </button>
                  {selectedSheet.techpackAttachmentId ? (
                    <button
                      type="button"
                      disabled={downloadingId === selectedSheet.techpackAttachmentId}
                      onClick={() => void handleDownloadTech(selectedSheet)}
                      className={btnSecondary}
                    >
                      {downloadingId === selectedSheet.techpackAttachmentId ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Download className="w-3.5 h-3.5" />
                      )}
                      Download
                    </button>
                  ) : (
                    <a
                      href={selectedSheet.techpackDataUrl}
                      download={selectedSheet.techpackName || 'techpack.pdf'}
                      className={btnSecondary}
                    >
                      <Download className="w-3.5 h-3.5" /> Download
                    </a>
                  )}
                </div>
              )}
            </div>

            {selectedSheet.notes && (
              <div className="text-xs text-slate-600 bg-white border border-slate-200 rounded p-2.5">
                <span className="font-semibold text-[#0F223D]">Production Remarks:</span> {selectedSheet.notes}
              </div>
            )}

            <div className="flex justify-end pt-2 border-t border-slate-200">
              <button type="button" onClick={() => setSelectedSheet(null)} className={btnSecondary}>
                Close
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* Inline CAD / Techpack Document Viewer */}
      <Modal
        open={Boolean(previewDoc)}
        title={previewDoc?.title ?? 'Document Viewer'}
        onClose={() => setPreviewDoc(null)}
        maxWidth="max-w-5xl"
      >
        {previewDoc && (
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-200 text-xs">
              <span className="font-mono text-slate-600 truncate">{previewDoc.fileName}</span>
              <div className="flex items-center gap-1.5 shrink-0">
                <button type="button" onClick={() => setZoom((z) => Math.max(50, z - 25))} className={`${btnSecondary} px-2 py-1`}>
                  <ZoomOut className="w-3.5 h-3.5" />
                </button>
                <span className="font-mono w-10 text-center">{zoom}%</span>
                <button type="button" onClick={() => setZoom((z) => Math.min(250, z + 25))} className={`${btnSecondary} px-2 py-1`}>
                  <ZoomIn className="w-3.5 h-3.5" />
                </button>
                <button type="button" onClick={() => setZoom(100)} className={`${btnSecondary} px-2 py-1`}>
                  <RotateCcw className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
            <div className="h-[72vh] rounded-lg border border-slate-200 bg-slate-100 overflow-hidden flex flex-col">
              {(previewDoc.attachmentId
                ? (previewDoc.mimeType || '').toLowerCase() === 'application/pdf' ||
                  previewDoc.fileName.toLowerCase().endsWith('.pdf')
                : isPdfDataUrl(previewDoc.dataUrl)) ? (
                <PdfCanvasViewer
                  dataUrl={previewDoc.attachmentId ? undefined : previewDoc.dataUrl}
                  attachmentId={previewDoc.attachmentId || undefined}
                  zoom={zoom}
                  fileName={previewDoc.fileName}
                />
              ) : (
                <div className="flex-1 overflow-auto flex items-center justify-center p-4">
                  <img
                    src={previewDoc.dataUrl}
                    alt={previewDoc.title}
                    style={{ transform: `scale(${zoom / 100})`, transformOrigin: 'center center' }}
                    className="max-w-full max-h-full object-contain bg-white rounded shadow-sm"
                  />
                </div>
              )}
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}

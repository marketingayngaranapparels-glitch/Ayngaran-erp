import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Search,
  X,
  ArrowRight,
  Users,
  ClipboardList,
  Building2,
  ShoppingBag,
  Compass,
  Loader2,
} from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import type { NavModuleKey } from '../lib/erp-constants.ts';

interface SearchResultBuyer {
  id: number;
  buyerCode: string;
  companyName: string;
  merchandiserName: string;
}

interface SearchResultOrder {
  id: number;
  orderNo: string;
  buyerId: number;
  buyerName: string;
  buyerPoNumber: string;
  styleNumber: string;
  orderQty: number;
  status: string;
}

interface SearchResultSupplier {
  id: number;
  supplierCode: string;
  companyName: string;
  category: string;
}

interface SearchResultPo {
  id: number;
  poNumber: string;
  department: string;
  orderId: number | null;
  buyerId?: number | null;
  supplierName: string;
  status: string;
}

interface QuickItem {
  id: string;
  group: string;
  label: string;
  subtitle: string;
  icon: React.FC<{ className?: string }>;
  action: () => void;
}

export function QuickSearchPalette({
  open,
  onClose,
  navItems,
  onSelectModule,
  onSelectActiveBuyer,
}: {
  open: boolean;
  onClose: () => void;
  navItems: Array<{ key: NavModuleKey; label: string; group: string }>;
  onSelectModule: (key: NavModuleKey) => void;
  onSelectActiveBuyer?: (buyerId: number | null, jumpToModule?: NavModuleKey) => void;
}) {
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const [results, setResults] = useState<{
    buyers: SearchResultBuyer[];
    orders: SearchResultOrder[];
    suppliers: SearchResultSupplier[];
    purchaseOrders: SearchResultPo[];
  }>({ buyers: [], orders: [], suppliers: [], purchaseOrders: [] });

  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setActiveIndex(0);
    setTimeout(() => inputRef.current?.focus(), 20);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      setLoading(true);
      try {
        const res = await authFetch(`/api/quick-search?q=${encodeURIComponent(query.trim())}`);
        if (!res.ok) return;
        const json = await res.json();
        if (!cancelled && json) {
          setResults({
            buyers: Array.isArray(json.buyers) ? json.buyers : [],
            orders: Array.isArray(json.orders) ? json.orders : [],
            suppliers: Array.isArray(json.suppliers) ? json.suppliers : [],
            purchaseOrders: Array.isArray(json.purchaseOrders) ? json.purchaseOrders : [],
          });
        }
      } catch {
        // ignore transient search errors
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, query ? 160 : 0);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [open, query]);

  const items = useMemo<QuickItem[]>(() => {
    const q = query.trim().toLowerCase();
    const out: QuickItem[] = [];

    const matchedNav = navItems
      .filter((n) => !q || n.label.toLowerCase().includes(q) || n.group.toLowerCase().includes(q))
      .slice(0, q ? 8 : 6);

    for (const n of matchedNav) {
      out.push({
        id: `nav:${n.key}`,
        group: 'Modules',
        label: n.label,
        subtitle: n.group,
        icon: Compass,
        action: () => {
          onSelectModule(n.key);
          onClose();
        },
      });
    }

    for (const b of results.buyers) {
      out.push({
        id: `buyer:${b.id}`,
        group: 'Buyers',
        label: b.companyName,
        subtitle: [b.buyerCode, b.merchandiserName].filter(Boolean).join(' · '),
        icon: Users,
        action: () => {
          if (onSelectActiveBuyer) onSelectActiveBuyer(b.id, 'orders');
          else onSelectModule('buyers');
          onClose();
        },
      });
    }

    for (const o of results.orders) {
      out.push({
        id: `order:${o.id}`,
        group: 'Orders / Styles / Buyer POs',
        label: `${o.orderNo} — ${o.styleNumber}`,
        subtitle: [o.buyerName, o.buyerPoNumber ? `PO ${o.buyerPoNumber}` : '', `${o.orderQty} pcs`, o.status]
          .filter(Boolean)
          .join(' · '),
        icon: ClipboardList,
        action: () => {
          if (onSelectActiveBuyer) onSelectActiveBuyer(o.buyerId, 'orders');
          else onSelectModule('orders');
          onClose();
        },
      });
    }

    for (const s of results.suppliers) {
      out.push({
        id: `supplier:${s.id}`,
        group: 'Suppliers',
        label: s.companyName,
        subtitle: [s.supplierCode, s.category].filter(Boolean).join(' · '),
        icon: Building2,
        action: () => {
          onSelectModule('suppliers');
          onClose();
        },
      });
    }

    for (const p of results.purchaseOrders) {
      out.push({
        id: `po:${p.id}`,
        group: 'Purchase Orders',
        label: p.poNumber,
        subtitle: [p.supplierName, p.department, p.status].filter(Boolean).join(' · '),
        icon: ShoppingBag,
        action: () => {
          if (p.buyerId && onSelectActiveBuyer) onSelectActiveBuyer(p.buyerId, 'purchasing');
          else onSelectModule('purchasing');
          onClose();
        },
      });
    }

    return out;
  }, [navItems, query, results, onSelectModule, onSelectActiveBuyer, onClose]);

  useEffect(() => {
    setActiveIndex(0);
  }, [items.length, query]);

  if (!open) return null;

  function handleKeyDown(e: React.KeyboardEvent) {
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((prev) => (items.length ? (prev + 1) % items.length : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((prev) => (items.length ? (prev - 1 + items.length) % items.length : 0));
    } else if (e.key === 'Enter' && items[activeIndex]) {
      e.preventDefault();
      items[activeIndex].action();
    }
  }

  const grouped = items.reduce<Array<{ group: string; entries: Array<{ item: QuickItem; idx: number }> }>>(
    (acc, item, idx) => {
      const existing = acc.find((g) => g.group === item.group);
      if (existing) existing.entries.push({ item, idx });
      else acc.push({ group: item.group, entries: [{ item, idx }] });
      return acc;
    },
    [],
  );

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-[10vh] px-4 bg-slate-950/45 backdrop-blur-[1px]"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Quick Find"
    >
      <div
        className="w-full max-w-[640px] bg-white rounded-xl shadow-2xl border border-slate-200 overflow-hidden"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={handleKeyDown}
      >
        <div className="flex items-center gap-2.5 px-4 h-12 border-b border-slate-200">
          <Search className="w-4 h-4 text-slate-400 shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Jump to module, buyer, order no., style, buyer PO, supplier, or PO..."
            className="flex-1 bg-transparent text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none"
          />
          {loading && <Loader2 className="w-4 h-4 animate-spin text-[#0F766E] shrink-0" />}
          <button
            type="button"
            onClick={onClose}
            className="p-1 text-slate-400 hover:text-slate-600 rounded cursor-pointer"
            aria-label="Close quick find"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="max-h-[60vh] overflow-y-auto py-2">
          {grouped.length === 0 ? (
            <div className="px-4 py-10 text-center text-xs text-slate-500">
              No matching modules, buyers, orders, suppliers, or POs found.
            </div>
          ) : (
            grouped.map((section) => (
              <div key={section.group} className="mb-2 last:mb-0">
                <div className="px-4 py-1 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  {section.group}
                </div>
                {section.entries.map(({ item, idx }) => {
                  const Icon = item.icon;
                  const active = idx === activeIndex;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onMouseEnter={() => setActiveIndex(idx)}
                      onClick={item.action}
                      className={`w-full px-4 py-2 flex items-center justify-between gap-3 text-left transition-colors cursor-pointer ${
                        active ? 'bg-teal-50 text-[#0F223D]' : 'text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <Icon
                          className={`w-4 h-4 shrink-0 ${active ? 'text-[#0F766E]' : 'text-slate-400'}`}
                        />
                        <div className="min-w-0">
                          <div className="text-[13px] font-medium truncate">{item.label}</div>
                          {item.subtitle && (
                            <div className="text-[11px] text-slate-500 truncate">{item.subtitle}</div>
                          )}
                        </div>
                      </div>
                      {active && <ArrowRight className="w-3.5 h-3.5 text-[#0F766E] shrink-0" />}
                    </button>
                  );
                })}
              </div>
            ))
          )}
        </div>

        <div className="px-4 py-2 border-t border-slate-100 bg-slate-50 flex items-center justify-between text-[11px] text-slate-500">
          <span>Use ↑ ↓ to navigate · Enter to open · Esc to close</span>
          <span className="font-mono">Ctrl / ⌘ + K</span>
        </div>
      </div>
    </div>
  );
}

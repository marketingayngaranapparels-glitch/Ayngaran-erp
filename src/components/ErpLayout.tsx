import React, { useState } from 'react';
import {
  LayoutDashboard,
  Users,
  Building2,
  ClipboardList,
  Calculator,
  Layers,
  Tag,
  Scissors,
  ShoppingBag,
  Factory,
  ShieldCheck,
  Database,
  ScanText,
  Truck,
  Wallet,
  UserCheck,
  FileBarChart2,
  Settings,
  LogOut,
  Menu,
  X,
  Activity,
  CalendarClock,
  ArrowLeftRight,
  TrendingUp,
  Briefcase,
  QrCode,
  Bell,
  SlidersHorizontal,
  History,
  Target,
  Search,
  HelpCircle,
  Compass,
  MessageSquare,
  FileCheck2,
  KeyRound,
} from 'lucide-react';
import { BrandLogo } from './BrandLogo.tsx';
import { QuickSearchPalette } from './QuickSearchPalette.tsx';
import { ErpGuideModal } from './ErpGuideModal.tsx';
import type { NavModuleKey } from '../lib/erp-constants.ts';

interface NavGroup {
  label: string;
  items: Array<{
    key: NavModuleKey;
    label: string;
    icon: React.FC<{ className?: string }>;
  }>;
}

const NAV_GROUPS: NavGroup[] = [
  {
    label: 'Overview',
    items: [
      { key: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
      { key: 'onhand', label: 'All Buyer Status', icon: Activity },
    ],
  },
  {
    label: 'Merchandising',
    items: [
      { key: 'commercial', label: 'Commercial', icon: Briefcase },
      { key: 'buyers', label: 'Buyers', icon: Users },
      { key: 'orders', label: 'Orders', icon: ClipboardList },
      { key: 'costing', label: 'Costing', icon: Calculator },
      { key: 'budget', label: 'Budget Fixing', icon: Target },
      { key: 'sampling', label: 'Sampling', icon: Scissors },
      { key: 'tna', label: 'T&A Calendar', icon: CalendarClock },
    ],
  },
  {
    label: 'Sourcing & Stores',
    items: [
      { key: 'suppliers', label: 'Suppliers', icon: Building2 },
      { key: 'purchasing', label: 'Purchasing', icon: ShoppingBag },
      { key: 'fabric', label: 'Fabric', icon: Layers },
      { key: 'trims', label: 'Trims & Accessories', icon: Tag },
      { key: 'inventory', label: 'Inventory Ledger', icon: Database },
    ],
  },
  {
    label: 'Production & Dispatch',
    items: [
      { key: 'jobwork', label: 'Job Work & Challans', icon: ArrowLeftRight },
      { key: 'production', label: 'Production Floor', icon: Factory },
      { key: 'qr', label: 'Barcode / QR', icon: QrCode },
      { key: 'quality', label: 'Quality & Finishing', icon: ShieldCheck },
      { key: 'tiruppur', label: 'Tiruppur Knit Suite', icon: Compass },
      { key: 'shipments', label: 'Packing & Shipment', icon: Truck },
    ],
  },
  {
    label: 'Finance, AI & Admin',
    items: [
      { key: 'comms', label: 'Task Comms & Alerts', icon: MessageSquare },
      { key: 'alerts', label: 'Alerts & Approvals', icon: Bell },
      { key: 'ocr', label: 'AI OCR Documents', icon: ScanText },
      { key: 'billpass', label: 'Bill Passing & AP', icon: FileCheck2 },
      { key: 'accounts', label: 'Accounts & Finance', icon: Wallet },
      { key: 'pnl', label: 'Order P&L & Closure', icon: TrendingUp },
      { key: 'hr', label: 'HR & Payroll', icon: UserCheck },
      { key: 'reports', label: 'Reports', icon: FileBarChart2 },
      { key: 'masters', label: 'Master Settings', icon: SlidersHorizontal },
      { key: 'admin', label: 'Users & Permissions', icon: Settings },
      { key: 'audit', label: 'Audit Logs', icon: History },
    ],
  },
];

export function ErpLayout({
  activeModule,
  onSelectModule,
  user,
  allowedModules,
  buyers = [],
  activeBuyerId = null,
  activeBuyerName = '',
  isBuyerLocked = false,
  isMerchMultiBuyer = false,
  onSelectActiveBuyer,
  onChangePassword,
  onLogout,
  children,
}: {
  activeModule: NavModuleKey;
  onSelectModule: (key: NavModuleKey) => void;
  user: { fullName: string; email: string; role: string; department: string };
  allowedModules: Set<string>;
  buyers?: Array<{ id: number; buyerCode: string; companyName: string }>;
  activeBuyerId?: number | null;
  activeBuyerName?: string;
  isBuyerLocked?: boolean;
  isMerchMultiBuyer?: boolean;
  onSelectActiveBuyer?: (buyerId: number | null, jumpToModule?: NavModuleKey) => void;
  onChangePassword?: () => void;
  onLogout: () => void;
  children: React.ReactNode;
}) {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [quickFindOpen, setQuickFindOpen] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);

  React.useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setQuickFindOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const visibleNavFlat = React.useMemo(
    () =>
      NAV_GROUPS.flatMap((group) =>
        group.items
          .filter((item) => {
            if (user.role === 'Managing Director') return true;
            if (item.key === 'onhand') return allowedModules.has('dashboard') || allowedModules.has('orders');
            return allowedModules.has(item.key);
          })
          .map((item) => ({ key: item.key, label: item.label, group: group.label })),
      ),
    [user.role, allowedModules],
  );

  const canSwitchBuyer = !isBuyerLocked && user.role !== 'Buyer' && Boolean(onSelectActiveBuyer) && buyers.length > 0;
  const quickBuyerTabDefs: Array<{ key: NavModuleKey; label: string }> = [
    { key: 'onhand', label: 'Status' },
    { key: 'orders', label: 'PO / Orders' },
    { key: 'tna', label: 'T&A' },
    { key: 'sampling', label: 'Sampling / MD' },
    { key: 'costing', label: 'Costing' },
    { key: 'budget', label: 'Budget Fixing' },
    { key: 'purchasing', label: 'Purchase Orders' },
    { key: 'production', label: 'Production' },
    { key: 'suppliers', label: 'Suppliers' },
    { key: 'buyers', label: 'Buyer Profile' },
  ];
  const quickBuyerTabs = quickBuyerTabDefs.filter((t) => {
    if (user.role === 'Managing Director') return true;
    if (t.key === 'onhand') return allowedModules.has('dashboard') || allowedModules.has('orders');
    return allowedModules.has(t.key);
  });
  const canOpenTna = user.role === 'Managing Director' || allowedModules.has('tna');

  const renderSidebarContent = () => (
    <div className="flex flex-col h-full bg-[#0F223D] text-slate-200">
      <div className="px-4 py-4 border-b border-white/10 flex items-center justify-between">
        <BrandLogo light />
        <button
          type="button"
          onClick={() => setDrawerOpen(false)}
          className="lg:hidden p-1.5 text-slate-300 hover:text-white"
          aria-label="Close navigation"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
        {NAV_GROUPS.map((group) => {
          const visibleItems = group.items.filter((item) => {
            if (user.role === 'Managing Director') return true;
            if (item.key === 'onhand') return allowedModules.has('dashboard') || allowedModules.has('orders');
            return allowedModules.has(item.key);
          });
          if (!visibleItems.length) return null;
          return (
            <div key={group.label}>
              <div className="px-2.5 mb-1.5 text-[11px] font-medium text-slate-400">
                {group.label}
              </div>
              <div className="space-y-0.5">
                {visibleItems.map((item) => {
                  const Icon = item.icon;
                  const active = activeModule === item.key;
                  return (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() => {
                        onSelectModule(item.key);
                        setDrawerOpen(false);
                      }}
                      className={`w-full flex items-center gap-2.5 px-2.5 py-2 text-[13px] font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        active
                          ? 'bg-[#0F766E] text-white'
                          : 'text-slate-300 hover:bg-white/8 hover:text-white'
                      }`}
                    >
                      <Icon className="w-4 h-4 shrink-0 opacity-90" />
                      <span className="truncate">{item.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </nav>

      <div className="p-3.5 border-t border-white/10 space-y-2.5">
        {onChangePassword && (
          <button
            type="button"
            onClick={() => {
              setDrawerOpen(false);
              onChangePassword();
            }}
            className="w-full flex items-center justify-center gap-2 px-2.5 py-1.5 text-xs font-semibold text-teal-200 bg-white/5 hover:bg-white/15 border border-white/15 rounded-md transition-colors cursor-pointer"
          >
            <KeyRound className="w-3.5 h-3.5" />
            <span>Change Password</span>
          </button>
        )}
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="text-xs font-semibold text-white truncate">
              {user.fullName || user.email}
            </div>
            <div className="text-[11px] text-slate-400 truncate">{user.role}</div>
          </div>
          <button
            type="button"
            onClick={onLogout}
            className="p-2 text-slate-300 hover:text-white hover:bg-white/10 rounded-md transition-colors cursor-pointer shrink-0"
            title="Sign out"
            aria-label="Sign out"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );

  const currentLabel =
    NAV_GROUPS.flatMap((g) => g.items).find((i) => i.key === activeModule)?.label ?? 'Dashboard';

  return (
    <div className="min-h-screen flex bg-[#F4F6F9]">
      {/* Desktop sidebar */}
      <aside className="hidden lg:block w-[248px] shrink-0 sticky top-0 h-screen border-r border-[#0A1628]">
        {renderSidebarContent()}
      </aside>

      {/* Mobile drawer */}
      {drawerOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-950/50"
            onClick={() => setDrawerOpen(false)}
          />
          <aside className="relative w-[264px] max-w-[82vw] h-full shadow-2xl">
            {renderSidebarContent()}
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="sticky top-0 z-30 h-14 bg-white border-b border-slate-200 px-4 lg:px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              className="lg:hidden p-1.5 text-slate-600 hover:text-slate-900 rounded-md"
              aria-label="Open navigation menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="text-xs text-slate-500 flex items-center gap-2 whitespace-nowrap truncate">
              <span className="font-medium text-slate-400">Ayngaran Apparels</span>
              <span aria-hidden="true">/</span>
              <span className="font-semibold text-[#0F223D]">{currentLabel}</span>
            </div>
          </div>
          <div className="flex items-center gap-2 sm:gap-3 text-xs text-slate-500 shrink-0">
            <button
              type="button"
              onClick={() => setQuickFindOpen(true)}
              className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-md border border-slate-300 bg-slate-50 text-slate-600 hover:bg-white hover:border-[#0F766E] hover:text-[#0F223D] text-xs font-medium transition-colors cursor-pointer whitespace-nowrap"
              title="Quick Find (Ctrl+K)"
            >
              <Search className="w-3.5 h-3.5" />
              <span className="hidden md:inline">Quick Find</span>
              <span className="hidden lg:inline font-mono text-[10px] text-slate-400 border border-slate-200 rounded px-1">
                ⌘K
              </span>
            </button>
            <button
              type="button"
              onClick={() => setGuideOpen(true)}
              className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-md border border-slate-300 bg-white text-slate-700 hover:border-[#0F766E] hover:text-[#0F766E] text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
              title="Complete User Manual & PDF Download"
              aria-label="Complete User Manual & PDF Download"
            >
              <HelpCircle className="w-3.5 h-3.5 text-[#0F766E]" />
              <span className="hidden md:inline">Manual</span>
            </button>
            {onChangePassword && (
              <button
                type="button"
                onClick={onChangePassword}
                className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-md border border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
                title="Change or Reset Your Password"
              >
                <KeyRound className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Change Password</span>
              </button>
            )}
            {canOpenTna && user.role !== 'Buyer' && user.role !== 'Supplier' && (
              <button
                type="button"
                onClick={() => onSelectModule('tna')}
                className={`inline-flex items-center gap-1.5 h-8 px-2.5 rounded-md border text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  activeModule === 'tna'
                    ? 'bg-[#0F766E] text-white border-[#0F766E]'
                    : 'bg-teal-50/70 text-[#0F766E] border-teal-200 hover:bg-[#0F766E] hover:text-white'
                }`}
                title="Open T&A Calendar Status"
              >
                <CalendarClock className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">T&amp;A Status</span>
                <span className="sm:hidden">T&amp;A</span>
              </button>
            )}
            {canSwitchBuyer && (
              <div className="flex items-center gap-1.5">
                <span className="hidden md:inline text-[11px] font-medium text-slate-500 whitespace-nowrap">
                  Buyer:
                </span>
                <select
                  aria-label="Active buyer workspace"
                  value={activeBuyerId ? String(activeBuyerId) : ''}
                  onChange={(e) => {
                    const v = e.target.value;
                    onSelectActiveBuyer?.(v ? Number(v) : null);
                  }}
                  className={`h-8 max-w-[200px] rounded-md border px-2 text-xs font-medium focus:outline-none focus:ring-2 focus:ring-[#0F766E]/30 ${
                    activeBuyerId
                      ? 'border-[#0F766E] bg-teal-50 text-[#0F766E]'
                      : 'border-slate-300 bg-white text-slate-700'
                  }`}
                >
                  <option value="">
                    {isMerchMultiBuyer ? `All My Buyers (${buyers.length})` : 'All Buyers'}
                  </option>
                  {buyers.map((b) => (
                    <option key={b.id} value={String(b.id)}>
                      {b.companyName}
                    </option>
                  ))}
                </select>
              </div>
            )}
            <span className="hidden lg:inline whitespace-nowrap">{user.role}</span>
            <span className="hidden lg:inline text-slate-300" aria-hidden="true">·</span>
            <span className="hidden sm:inline whitespace-nowrap truncate max-w-[160px] text-slate-700 font-medium">
              {user.email}
            </span>
          </div>
        </header>

        {activeBuyerId && (
          <div className="bg-[#0F766E] text-white px-4 lg:px-6 py-2 flex flex-wrap items-center justify-between gap-2 text-xs border-b border-teal-800/40">
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              <span className="font-semibold tracking-wide truncate">
                Buyer Focus: {activeBuyerName || `Buyer #${activeBuyerId}`}
              </span>
              <span className="hidden sm:inline text-teal-100 text-[11px]">
                — {isBuyerLocked ? 'Assigned Buyer Login — ' : ''}Showing only this buyer&apos;s PO / Orders, Costing, Budget Fixing &amp; Purchase Orders
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {quickBuyerTabs.map((t) => (
                <button
                  key={t.key}
                  type="button"
                  onClick={() => onSelectModule(t.key)}
                  className={`px-2.5 py-1 rounded text-[11px] font-semibold transition-colors cursor-pointer ${
                    activeModule === t.key
                      ? 'bg-white text-[#0F766E]'
                      : 'bg-white/15 text-white hover:bg-white/25'
                  }`}
                >
                  {t.label}
                </button>
              ))}
              {!isBuyerLocked && user.role !== 'Buyer' && onSelectActiveBuyer && (
                <button
                  type="button"
                  onClick={() => onSelectActiveBuyer(null)}
                  className="ml-1 inline-flex items-center gap-1 px-2.5 py-1 rounded bg-slate-900/35 hover:bg-slate-900/55 text-white text-[11px] font-semibold cursor-pointer"
                >
                  <X className="w-3 h-3" /> {isMerchMultiBuyer ? 'All My Buyers' : 'All Buyers'}
                </button>
              )}
            </div>
          </div>
        )}

        <main className="flex-1 px-4 lg:px-6 py-5 max-w-[1480px] w-full mx-auto">
          {children}
        </main>

        <footer className="mt-auto border-t border-slate-200 bg-white px-4 lg:px-6 py-3 text-[11px] text-slate-500 flex flex-wrap items-center justify-between gap-2">
          <span>
            © {new Date().getFullYear()} <strong className="font-semibold text-[#0F223D]">Ayngaran Apparels</strong>, Tiruppur, Tamil Nadu, India. All rights reserved.
          </span>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setQuickFindOpen(true)}
              className="hover:text-[#0F766E] font-medium cursor-pointer"
            >
              Quick Find (Ctrl+K)
            </button>
            <span className="text-slate-300" aria-hidden="true">·</span>
            <button
              type="button"
              onClick={() => setGuideOpen(true)}
              className="hover:text-[#0F766E] font-medium cursor-pointer"
            >
              Workflow Guide
            </button>
            {canOpenTna && user.role !== 'Buyer' && user.role !== 'Supplier' && (
              <>
                <span className="text-slate-300" aria-hidden="true">·</span>
                <button
                  type="button"
                  onClick={() => onSelectModule('tna')}
                  className="hover:text-[#0F766E] font-medium cursor-pointer"
                >
                  T&amp;A Calendar
                </button>
              </>
            )}
          </div>
        </footer>
      </div>

      <QuickSearchPalette
        open={quickFindOpen}
        onClose={() => setQuickFindOpen(false)}
        navItems={visibleNavFlat}
        onSelectModule={onSelectModule}
        onSelectActiveBuyer={onSelectActiveBuyer}
      />

      <ErpGuideModal
        open={guideOpen}
        onClose={() => setGuideOpen(false)}
        allowedModules={allowedModules}
        isAdmin={user.role === 'Managing Director'}
        onNavigate={onSelectModule}
      />
    </div>
  );
}

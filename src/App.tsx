import { useCallback, useEffect, useMemo, useState } from 'react';
import { authFetch, logOut } from './lib/firebase.ts';
import type { ModuleKey, NavModuleKey, PermissionSet } from './lib/erp-constants.ts';
import { LoginScreen, type LoginSuccessPayload } from './components/LoginScreen.tsx';
import { ErpLayout } from './components/ErpLayout.tsx';
import { DashboardView } from './components/modules/DashboardView.tsx';
import { OnHandBuyerStatusView } from './components/modules/OnHandBuyerStatusView.tsx';
import { BuyersView, SuppliersView } from './components/modules/BuyersSuppliersView.tsx';
import { OrdersView } from './components/modules/OrdersView.tsx';
import { CostingView } from './components/modules/CostingView.tsx';
import { InventoryWorkspaceView } from './components/modules/InventoryViews.tsx';
import { SamplingView } from './components/modules/SamplingView.tsx';
import { PurchasingView } from './components/modules/PurchasingView.tsx';
import { ProductionView, QualityView } from './components/modules/ProductionQualityViews.tsx';
import { FinanceView, ShipmentsView } from './components/modules/ShipmentsFinanceViews.tsx';
import { AdminView, HrView, ReportsView } from './components/modules/HrAdminReportsViews.tsx';
import { OcrView } from './components/modules/OcrView.tsx';
import { SupplierPortalView } from './components/modules/SupplierPortalView.tsx';
import { TnaView } from './components/modules/TnaView.tsx';
import { JobWorkView } from './components/modules/JobWorkView.tsx';
import { OrderPnlView } from './components/modules/OrderPnlView.tsx';
import { CommercialView } from './components/modules/CommercialView.tsx';
import { QrTrackingView } from './components/modules/QrTrackingView.tsx';
import { TiruppurKnitSuiteView } from './components/modules/TiruppurKnitSuiteView.tsx';
import { AlertsApprovalsView } from './components/modules/AlertsApprovalsView.tsx';
import { MasterSettingsView } from './components/modules/MasterSettingsView.tsx';
import { AuditLogsView } from './components/modules/AuditLogsView.tsx';
import { BudgetFixingView } from './components/modules/BudgetFixingView.tsx';
import { TaskCommsView } from './components/modules/TaskCommsView.tsx';
import { BillPassingView } from './components/modules/BillPassingView.tsx';
import { ChangePasswordModal } from './components/modules/AdminDashboardPanels.tsx';

interface ErpUser {
  id: number;
  email: string;
  fullName: string;
  role: string;
  department: string;
  username?: string | null;
  buyerId?: number | null;
  assignedBuyerIds?: number[];
  supplierId?: number | null;
  mustChangePassword?: boolean;
}

const ACTIVE_BUYER_STORAGE_KEY = 'ayngaran_active_buyer_id';

function isMerchandisingRole(role?: string): boolean {
  return role === 'Merchandiser' || role === 'Merchandising Manager';
}

export default function App() {
  const [erpUser, setErpUser] = useState<ErpUser | null>(null);
  const [permissions, setPermissions] = useState<Record<string, PermissionSet>>({});
  const [bootError, setBootError] = useState('');
  const [activeModule, setActiveModule] = useState<NavModuleKey>('dashboard');
  const [costingTarget, setCostingTarget] = useState<{ buyerId: number; orderId: number } | null>(null);
  const [changePwOpen, setChangePwOpen] = useState(false);
  const [pwUpdatedNotice, setPwUpdatedNotice] = useState(false);
  const [workspaceBuyers, setWorkspaceBuyers] = useState<Array<{ id: number; buyerCode: string; companyName: string }>>([]);
  const [activeBuyerId, setActiveBuyerId] = useState<number | null>(() => {
    try {
      // Purge any stale cross-tab buyer filter left in localStorage from older sessions
      window.localStorage.removeItem(ACTIVE_BUYER_STORAGE_KEY);
      const saved = window.sessionStorage.getItem(ACTIVE_BUYER_STORAGE_KEY);
      const num = saved ? Number(saved) : NaN;
      return Number.isFinite(num) && num > 0 ? num : null;
    } catch {
      return null;
    }
  });

  const assignedBuyerIds = useMemo(
    () =>
      Array.isArray(erpUser?.assignedBuyerIds)
        ? erpUser!.assignedBuyerIds.map(Number).filter((n) => Number.isInteger(n) && n > 0)
        : [],
    [erpUser?.assignedBuyerIds],
  );
  const isSingleBuyerMerch =
    isMerchandisingRole(erpUser?.role) && assignedBuyerIds.length === 1;
  const isMerchMultiBuyer =
    isMerchandisingRole(erpUser?.role) && assignedBuyerIds.length > 1;
  const isBuyerLocked = erpUser?.role === 'Buyer' || isSingleBuyerMerch;

  const refreshWorkspaceBuyers = useCallback(async () => {
    try {
      const res = await authFetch('/api/buyers');
      if (!res.ok) return;
      const list = await res.json();
      if (Array.isArray(list)) {
        setWorkspaceBuyers(
          list.map((b: { id: number; buyerCode?: string; companyName?: string }) => ({
            id: Number(b.id),
            buyerCode: String(b.buyerCode || ''),
            companyName: String(b.companyName || ''),
          })),
        );
      }
    } catch {
      // ignore transient network errors
    }
  }, []);

  useEffect(() => {
    if (!erpUser || erpUser.role === 'Supplier') {
      setWorkspaceBuyers([]);
      return;
    }
    if (erpUser.role === 'Buyer' && erpUser.buyerId) {
      setActiveBuyerId(erpUser.buyerId);
    } else if (isSingleBuyerMerch) {
      setActiveBuyerId(assignedBuyerIds[0]);
    }
    void refreshWorkspaceBuyers();
  }, [erpUser?.id, erpUser?.role, erpUser?.buyerId, isSingleBuyerMerch, assignedBuyerIds, refreshWorkspaceBuyers]);

  function selectActiveBuyer(buyerId: number | null, jumpToModule?: NavModuleKey) {
    if (erpUser?.role === 'Buyer' && erpUser.buyerId) {
      setActiveBuyerId(erpUser.buyerId);
      if (jumpToModule) setActiveModule(jumpToModule);
      return;
    }
    if (isSingleBuyerMerch) {
      setActiveBuyerId(assignedBuyerIds[0]);
      if (jumpToModule) setActiveModule(jumpToModule);
      return;
    }
    if (buyerId && isMerchMultiBuyer && !assignedBuyerIds.includes(buyerId)) {
      return;
    }
    setActiveBuyerId(buyerId);
    try {
      window.localStorage.removeItem(ACTIVE_BUYER_STORAGE_KEY);
      if (buyerId) {
        window.sessionStorage.setItem(ACTIVE_BUYER_STORAGE_KEY, String(buyerId));
      } else {
        window.sessionStorage.removeItem(ACTIVE_BUYER_STORAGE_KEY);
      }
    } catch {
      // ignore storage errors
    }
    if (jumpToModule) setActiveModule(jumpToModule);
  }

  // Ensure a deleted or unassigned buyer does not stay stuck selected
  useEffect(() => {
    if (activeBuyerId && workspaceBuyers.length > 0 && !isBuyerLocked) {
      const exists = workspaceBuyers.some((b) => b.id === activeBuyerId);
      if (!exists) {
        selectActiveBuyer(null);
      }
    }
  }, [workspaceBuyers, activeBuyerId, isBuyerLocked]);

  const activeBuyerName = useMemo(() => {
    if (!activeBuyerId) return '';
    return workspaceBuyers.find((b) => b.id === activeBuyerId)?.companyName || `Buyer #${activeBuyerId}`;
  }, [workspaceBuyers, activeBuyerId]);

  const allowedModules = useMemo(() => {
    const s = new Set<string>();
    for (const [k, v] of Object.entries(permissions)) {
      if (v.canView) s.add(k);
    }
    return s;
  }, [permissions]);

  function perm(key: ModuleKey): PermissionSet {
    if (erpUser?.role === 'Managing Director') {
      return {
        canView: true,
        canCreate: true,
        canEdit: true,
        canApprove: true,
        canDelete: true,
        canExport: true,
      };
    }
    return (
      permissions[key] ?? {
        canView: key === 'dashboard',
        canCreate: false,
        canEdit: false,
        canApprove: false,
        canDelete: false,
        canExport: false,
      }
    );
  }

  function handlePasswordLogin(payload: LoginSuccessPayload) {
    setBootError('');
    setErpUser(payload.user);
    setPermissions(payload.permissions);
    setActiveModule('dashboard');
    const ids = Array.isArray(payload.user.assignedBuyerIds)
      ? payload.user.assignedBuyerIds.map(Number).filter((n) => Number.isInteger(n) && n > 0)
      : [];
    if (payload.user.role === 'Buyer' && payload.user.buyerId) {
      setActiveBuyerId(payload.user.buyerId);
      try {
        window.localStorage.removeItem(ACTIVE_BUYER_STORAGE_KEY);
        window.sessionStorage.setItem(ACTIVE_BUYER_STORAGE_KEY, String(payload.user.buyerId));
      } catch {
        // ignore
      }
    } else if (isMerchandisingRole(payload.user.role) && ids.length === 1) {
      setActiveBuyerId(ids[0]);
      try {
        window.localStorage.removeItem(ACTIVE_BUYER_STORAGE_KEY);
        window.sessionStorage.setItem(ACTIVE_BUYER_STORAGE_KEY, String(ids[0]));
      } catch {
        // ignore
      }
    } else if (isMerchandisingRole(payload.user.role) && ids.length > 1) {
      setActiveBuyerId(null);
      try {
        window.localStorage.removeItem(ACTIVE_BUYER_STORAGE_KEY);
        window.sessionStorage.removeItem(ACTIVE_BUYER_STORAGE_KEY);
      } catch {
        // ignore
      }
    } else {
      // Admin / unrestricted roles always start with ALL buyers synced
      setActiveBuyerId(null);
      try {
        window.localStorage.removeItem(ACTIVE_BUYER_STORAGE_KEY);
        window.sessionStorage.removeItem(ACTIVE_BUYER_STORAGE_KEY);
      } catch {
        // ignore
      }
    }
  }

  if (!erpUser) {
    return <LoginScreen error={bootError} onPasswordLogin={handlePasswordLogin} />;
  }

  if (erpUser.role === 'Supplier') {
    return (
      <SupplierPortalView
        user={erpUser}
        onLogout={() => {
          void logOut().finally(() => {
            setErpUser(null);
            setPermissions({});
            setActiveModule('dashboard');
            setCostingTarget(null);
          });
        }}
      />
    );
  }

  const p = perm(activeModule === 'onhand' ? 'dashboard' : activeModule);

  function clearSessionState() {
    setErpUser(null);
    setPermissions({});
    setActiveModule('dashboard');
    setCostingTarget(null);
    setActiveBuyerId(null);
    setWorkspaceBuyers([]);
    try {
      window.localStorage.removeItem(ACTIVE_BUYER_STORAGE_KEY);
      window.sessionStorage.removeItem(ACTIVE_BUYER_STORAGE_KEY);
    } catch {
      // ignore
    }
  }

  return (
    <ErpLayout
      activeModule={activeModule}
      onSelectModule={setActiveModule}
      user={erpUser}
      allowedModules={allowedModules}
      buyers={workspaceBuyers}
      activeBuyerId={activeBuyerId}
      activeBuyerName={activeBuyerName}
      isBuyerLocked={isBuyerLocked}
      isMerchMultiBuyer={isMerchMultiBuyer}
      onSelectActiveBuyer={(buyerId, jumpToModule) => selectActiveBuyer(buyerId, jumpToModule)}
      onChangePassword={() => setChangePwOpen(true)}
      onLogout={() => {
        void logOut().finally(clearSessionState);
      }}
    >
      {pwUpdatedNotice && (
        <div className="mb-4 flex items-center justify-between rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-800">
          <span>Your password has been updated successfully.</span>
          <button
            type="button"
            onClick={() => setPwUpdatedNotice(false)}
            className="text-xs font-medium underline cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}
      {activeModule === 'dashboard' && (
        <DashboardView
          onNavigate={(k) => setActiveModule(k as NavModuleKey)}
          isBuyer={erpUser.role === 'Buyer'}
          activeBuyerId={activeBuyerId}
          onSelectActiveBuyer={(buyerId, jumpToModule) => selectActiveBuyer(buyerId, jumpToModule as NavModuleKey | undefined)}
        />
      )}
      {activeModule === 'onhand' && (
        <OnHandBuyerStatusView
          onNavigate={(k) => setActiveModule(k as NavModuleKey)}
          isBuyer={erpUser.role === 'Buyer'}
          activeBuyerId={activeBuyerId}
          onSelectActiveBuyer={(buyerId) => selectActiveBuyer(buyerId)}
        />
      )}
      {activeModule === 'buyers' && (
        <BuyersView
          canCreate={p.canCreate}
          canEdit={p.canEdit}
          canDelete={p.canDelete}
          activeBuyerId={activeBuyerId}
          onSelectBuyerWorkspace={(buyerId) => selectActiveBuyer(buyerId, buyerId ? 'orders' : undefined)}
          onBuyersChanged={() => void refreshWorkspaceBuyers()}
        />
      )}
      {activeModule === 'suppliers' && (
        <SuppliersView
          canCreate={p.canCreate}
          canEdit={p.canEdit}
          canDelete={p.canDelete}
          activeBuyerId={activeBuyerId}
          onSelectActiveBuyer={(buyerId, jumpToModule) => selectActiveBuyer(buyerId, jumpToModule as NavModuleKey | undefined)}
          onNavigate={(k) => setActiveModule(k as NavModuleKey)}
        />
      )}
      {activeModule === 'orders' && (
        <OrdersView
          canCreate={p.canCreate}
          canEdit={p.canEdit}
          canDelete={p.canDelete}
          isBuyer={erpUser.role === 'Buyer'}
          activeBuyerId={activeBuyerId}
          onSelectActiveBuyer={(buyerId) => selectActiveBuyer(buyerId)}
          onOpenCosting={(bId, oId) => {
            selectActiveBuyer(bId);
            setCostingTarget({ buyerId: bId, orderId: oId });
            setActiveModule('costing');
          }}
        />
      )}
      {activeModule === 'costing' && (
        <CostingView
          canCreate={p.canCreate}
          canEdit={p.canEdit}
          canApprove={p.canApprove}
          canDelete={p.canDelete}
          isAdmin={erpUser.role === 'Managing Director'}
          activeBuyerId={activeBuyerId}
          onSelectActiveBuyer={(buyerId) => selectActiveBuyer(buyerId)}
          preselectedBuyerId={costingTarget?.buyerId ?? null}
          preselectedOrderId={costingTarget?.orderId ?? null}
          onConsumePreselect={() => setCostingTarget(null)}
        />
      )}
      {activeModule === 'budget' && (
        <BudgetFixingView
          canCreate={p.canCreate}
          canEdit={p.canEdit}
          canApprove={p.canApprove}
          isAdmin={erpUser.role === 'Managing Director'}
          activeBuyerId={activeBuyerId}
          onSelectActiveBuyer={(buyerId) => selectActiveBuyer(buyerId)}
          onOpenCosting={(bId, oId) => {
            selectActiveBuyer(bId);
            setCostingTarget({ buyerId: bId, orderId: oId });
            setActiveModule('costing');
          }}
          onOpenPurchasing={() => setActiveModule('purchasing')}
        />
      )}
      {activeModule === 'fabric' && (
        <InventoryWorkspaceView mode="fabric" canCreate={p.canCreate} canEdit={p.canEdit} canApprove={p.canApprove} canDelete={p.canDelete} />
      )}
      {activeModule === 'trims' && (
        <InventoryWorkspaceView mode="trims" canCreate={p.canCreate} canEdit={p.canEdit} canApprove={p.canApprove} canDelete={p.canDelete} />
      )}
      {activeModule === 'inventory' && (
        <InventoryWorkspaceView mode="inventory" canCreate={p.canCreate} canEdit={p.canEdit} canApprove={p.canApprove} canDelete={p.canDelete} />
      )}
      {activeModule === 'sampling' && (
        <SamplingView
          canCreate={p.canCreate}
          canEdit={p.canEdit}
          canApprove={p.canApprove}
          canDelete={p.canDelete}
          isAdmin={erpUser.role === 'Managing Director'}
          activeBuyerId={activeBuyerId}
        />
      )}
      {activeModule === 'tna' && (
        <TnaView
          canCreate={p.canCreate}
          canEdit={p.canEdit}
          canDelete={p.canDelete}
          activeBuyerId={activeBuyerId}
        />
      )}
      {activeModule === 'purchasing' && (
        <PurchasingView
          canCreate={p.canCreate}
          canEdit={p.canEdit}
          canApprove={p.canApprove}
          canDelete={p.canDelete}
          isAdmin={erpUser.role === 'Managing Director'}
          activeBuyerId={activeBuyerId}
          currentUserName={erpUser.fullName || erpUser.username || ''}
        />
      )}
      {activeModule === 'jobwork' && (
        <JobWorkView
          canCreate={p.canCreate}
          canEdit={p.canEdit}
          canDelete={p.canDelete}
          activeBuyerId={activeBuyerId}
        />
      )}
      {activeModule === 'production' && (
        <ProductionView
          canCreate={p.canCreate}
          canEdit={p.canEdit}
          canDelete={p.canDelete}
          activeBuyerId={activeBuyerId}
        />
      )}
      {activeModule === 'quality' && (
        <QualityView canCreate={p.canCreate} canEdit={p.canEdit} canDelete={p.canDelete} />
      )}
      {activeModule === 'tiruppur' && (
        <TiruppurKnitSuiteView
          canCreate={p.canCreate}
          canEdit={p.canEdit}
          canDelete={p.canDelete}
          currentUserName={erpUser.fullName || erpUser.username || ''}
        />
      )}
      {activeModule === 'shipments' && (
        <ShipmentsView canCreate={p.canCreate} canEdit={p.canEdit} canDelete={p.canDelete} />
      )}
      {activeModule === 'billpass' && (
        <BillPassingView
          canCreate={p.canCreate}
          canEdit={p.canEdit}
          canApprove={p.canApprove}
          userRole={erpUser.role}
          currentUsername={erpUser.username || erpUser.email || ''}
        />
      )}
      {activeModule === 'accounts' && (
        <FinanceView canCreate={p.canCreate} canEdit={p.canEdit} canDelete={p.canDelete} />
      )}
      {activeModule === 'pnl' && (
        <OrderPnlView
          canApprove={p.canApprove}
          isAdmin={erpUser.role === 'Managing Director'}
          userRole={erpUser.role}
          activeBuyerId={activeBuyerId}
        />
      )}
      {activeModule === 'hr' && (
        <HrView canCreate={p.canCreate} canEdit={p.canEdit} canDelete={p.canDelete} />
      )}
      {activeModule === 'comms' && (
        <TaskCommsView onBackToDashboard={() => setActiveModule('dashboard')} />
      )}
      {activeModule === 'ocr' && (
        <OcrView canCreate={p.canCreate} canApprove={p.canApprove} canDelete={p.canDelete} />
      )}
      {activeModule === 'commercial' && (
        <CommercialView
          canCreate={p.canCreate}
          canEdit={p.canEdit}
          canApprove={p.canApprove}
          canDelete={p.canDelete}
          activeBuyerId={activeBuyerId}
        />
      )}
      {activeModule === 'qr' && (
        <QrTrackingView canCreate={p.canCreate} canDelete={p.canDelete} />
      )}
      {activeModule === 'alerts' && (
        <AlertsApprovalsView canApprove={p.canApprove} canCreate={p.canCreate} />
      )}
      {activeModule === 'masters' && (
        <MasterSettingsView
          canCreate={p.canCreate}
          canEdit={p.canEdit}
          canDelete={p.canDelete}
        />
      )}
      {activeModule === 'reports' && <ReportsView />}
      {activeModule === 'admin' && <AdminView />}
      {activeModule === 'audit' && <AuditLogsView />}
      {(erpUser.mustChangePassword || changePwOpen) && (
        <ChangePasswordModal
          mandatory={Boolean(erpUser.mustChangePassword)}
          username={erpUser.username || erpUser.email}
          onClose={erpUser.mustChangePassword ? undefined : () => setChangePwOpen(false)}
          onSuccess={() => {
            setErpUser((prev) => (prev ? { ...prev, mustChangePassword: false } : prev));
            setChangePwOpen(false);
            setPwUpdatedNotice(true);
            setTimeout(() => setPwUpdatedNotice(false), 5000);
          }}
        />
      )}
    </ErpLayout>
  );
}

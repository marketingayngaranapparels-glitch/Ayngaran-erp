import { useMemo, useState } from 'react';
import { logOut } from './lib/firebase.ts';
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
import { AlertsApprovalsView } from './components/modules/AlertsApprovalsView.tsx';
import { MasterSettingsView } from './components/modules/MasterSettingsView.tsx';
import { AuditLogsView } from './components/modules/AuditLogsView.tsx';
import { BudgetFixingView } from './components/modules/BudgetFixingView.tsx';

interface ErpUser {
  id: number;
  email: string;
  fullName: string;
  role: string;
  department: string;
  username?: string | null;
  buyerId?: number | null;
  supplierId?: number | null;
}

export default function App() {
  const [erpUser, setErpUser] = useState<ErpUser | null>(null);
  const [permissions, setPermissions] = useState<Record<string, PermissionSet>>({});
  const [bootError, setBootError] = useState('');
  const [activeModule, setActiveModule] = useState<NavModuleKey>('dashboard');
  const [costingTarget, setCostingTarget] = useState<{ buyerId: number; orderId: number } | null>(null);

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

  return (
    <ErpLayout
      activeModule={activeModule}
      onSelectModule={setActiveModule}
      user={erpUser}
      allowedModules={allowedModules}
      onLogout={() => {
        void logOut().finally(() => {
          setErpUser(null);
          setPermissions({});
          setActiveModule('dashboard');
        });
      }}
    >
      {activeModule === 'dashboard' && (
        <DashboardView
          onNavigate={(k) => setActiveModule(k as NavModuleKey)}
          isBuyer={erpUser.role === 'Buyer'}
        />
      )}
      {activeModule === 'onhand' && (
        <OnHandBuyerStatusView
          onNavigate={(k) => setActiveModule(k as NavModuleKey)}
          isBuyer={erpUser.role === 'Buyer'}
        />
      )}
      {activeModule === 'buyers' && (
        <BuyersView canCreate={p.canCreate} canEdit={p.canEdit} canDelete={p.canDelete} />
      )}
      {activeModule === 'suppliers' && (
        <SuppliersView canCreate={p.canCreate} canEdit={p.canEdit} canDelete={p.canDelete} />
      )}
      {activeModule === 'orders' && (
        <OrdersView
          canCreate={p.canCreate}
          canEdit={p.canEdit}
          canDelete={p.canDelete}
          isBuyer={erpUser.role === 'Buyer'}
          onOpenCosting={(bId, oId) => {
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
          preselectedBuyerId={costingTarget?.buyerId ?? null}
          preselectedOrderId={costingTarget?.orderId ?? null}
          onConsumePreselect={() => setCostingTarget(null)}
        />
      )}
      {activeModule === 'budget' && (
        <BudgetFixingView
          canApprove={p.canApprove}
          isAdmin={erpUser.role === 'Managing Director'}
          onOpenCosting={(bId, oId) => {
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
        <SamplingView canCreate={p.canCreate} canEdit={p.canEdit} canDelete={p.canDelete} />
      )}
      {activeModule === 'tna' && (
        <TnaView canCreate={p.canCreate} canEdit={p.canEdit} canDelete={p.canDelete} />
      )}
      {activeModule === 'purchasing' && (
        <PurchasingView
          canCreate={p.canCreate}
          canEdit={p.canEdit}
          canApprove={p.canApprove}
          canDelete={p.canDelete}
          isAdmin={erpUser.role === 'Managing Director'}
        />
      )}
      {activeModule === 'jobwork' && (
        <JobWorkView canCreate={p.canCreate} canEdit={p.canEdit} canDelete={p.canDelete} />
      )}
      {activeModule === 'production' && (
        <ProductionView canCreate={p.canCreate} canEdit={p.canEdit} canDelete={p.canDelete} />
      )}
      {activeModule === 'quality' && (
        <QualityView canCreate={p.canCreate} canEdit={p.canEdit} canDelete={p.canDelete} />
      )}
      {activeModule === 'shipments' && (
        <ShipmentsView canCreate={p.canCreate} canEdit={p.canEdit} canDelete={p.canDelete} />
      )}
      {activeModule === 'accounts' && (
        <FinanceView canCreate={p.canCreate} canEdit={p.canEdit} canDelete={p.canDelete} />
      )}
      {activeModule === 'pnl' && (
        <OrderPnlView
          canApprove={p.canApprove}
          isAdmin={erpUser.role === 'Managing Director'}
          userRole={erpUser.role}
        />
      )}
      {activeModule === 'hr' && (
        <HrView canCreate={p.canCreate} canEdit={p.canEdit} canDelete={p.canDelete} />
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
    </ErpLayout>
  );
}

import { useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import { Loader2 } from 'lucide-react';
import { auth, authFetch, getLocalSessionToken, logOut } from './lib/firebase.ts';
import type { ModuleKey, PermissionSet } from './lib/erp-constants.ts';
import { LoginScreen, type LoginSuccessPayload } from './components/LoginScreen.tsx';
import { ErpLayout } from './components/ErpLayout.tsx';
import { DashboardView } from './components/modules/DashboardView.tsx';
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

interface ErpUser {
  id: number;
  email: string;
  fullName: string;
  role: string;
  department: string;
}

export default function App() {
  const [authReady, setAuthReady] = useState(false);
  const [erpUser, setErpUser] = useState<ErpUser | null>(null);
  const [permissions, setPermissions] = useState<Record<string, PermissionSet>>({});
  const [bootError, setBootError] = useState('');
  const [activeModule, setActiveModule] = useState<ModuleKey>('dashboard');

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (fbUser) => {
      if (!fbUser) {
        if (!getLocalSessionToken()) {
          setErpUser(null);
          setPermissions({});
        }
        setAuthReady(true);
        return;
      }
      try {
        setBootError('');
        const res = await authFetch('/api/bootstrap', { method: 'POST' });
        const json = await res.json();
        if (!res.ok) {
          throw new Error(json.error || 'Failed to initialize ERP session.');
        }
        setErpUser(json.user);
        setPermissions(json.permissions ?? {});
      } catch (err) {
        setBootError(err instanceof Error ? err.message : 'Unable to connect to ERP server.');
        setErpUser(null);
      } finally {
        setAuthReady(true);
      }
    });
    return () => unsub();
  }, []);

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

  if (!authReady) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F4F6F9]">
        <div className="flex items-center gap-2.5 text-sm font-medium text-[#0F223D]">
          <Loader2 className="w-5 h-5 animate-spin text-[#0F766E]" />
          Loading Ayngaran Apparels ERP...
        </div>
      </div>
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

  const p = perm(activeModule);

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
        <DashboardView onNavigate={(k) => setActiveModule(k as ModuleKey)} />
      )}
      {activeModule === 'buyers' && (
        <BuyersView canCreate={p.canCreate} canEdit={p.canEdit} canDelete={p.canDelete} />
      )}
      {activeModule === 'suppliers' && (
        <SuppliersView canCreate={p.canCreate} canEdit={p.canEdit} canDelete={p.canDelete} />
      )}
      {activeModule === 'orders' && (
        <OrdersView canCreate={p.canCreate} canEdit={p.canEdit} canDelete={p.canDelete} />
      )}
      {activeModule === 'costing' && (
        <CostingView canCreate={p.canCreate} canEdit={p.canEdit} canApprove={p.canApprove} canDelete={p.canDelete} />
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
      {activeModule === 'purchasing' && (
        <PurchasingView canCreate={p.canCreate} canEdit={p.canEdit} canDelete={p.canDelete} />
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
      {activeModule === 'hr' && (
        <HrView canCreate={p.canCreate} canEdit={p.canEdit} canDelete={p.canDelete} />
      )}
      {activeModule === 'ocr' && (
        <OcrView canCreate={p.canCreate} canApprove={p.canApprove} canDelete={p.canDelete} />
      )}
      {activeModule === 'reports' && <ReportsView />}
      {activeModule === 'admin' && <AdminView />}
    </ErpLayout>
  );
}

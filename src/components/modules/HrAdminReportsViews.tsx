import React, { useEffect, useState } from 'react';
import {
  Plus,
  FileDown,
  ShieldCheck,
  KeyRound,
  Copy,
  Check,
  Mail,
  Users,
  UserPlus,
  Loader2,
} from 'lucide-react';
import { authFetch } from '../../lib/firebase.ts';
import {
  ERP_MODULES,
  ERP_ROLES,
  formatCurrency,
} from '../../lib/erp-constants.ts';
import { exportTableToPdf, exportToCsv } from '../../lib/export-utils.ts';
import {
  btnPrimary,
  btnSecondary,
  btnTeal,
  ConfirmDeleteModal,
  DetailGrid,
  FormField,
  inputClass,
  Modal,
  PageHeader,
  RowActionButtons,
  selectClass,
  StatusText,
} from '../ui/Primitives.tsx';

interface EmployeeRow {
  id: number;
  empCode: string;
  fullName: string;
  department: string;
  designation: string;
  joiningDate: string;
  phone: string;
  monthlySalary: number | null;
  status: string;
  efficiencyPct: number;
}

export function HrView({
  canCreate,
  canEdit,
  canDelete,
}: {
  canCreate: boolean;
  canEdit: boolean;
  canDelete: boolean;
}) {
  const [employees, setEmployees] = useState<EmployeeRow[]>([]);
  const [canSeeSalary, setCanSeeSalary] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [viewingEmp, setViewingEmp] = useState<EmployeeRow | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<EmployeeRow | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState('');
  const [form, setForm] = useState({
    fullName: '',
    department: 'Sewing',
    designation: 'Tailor',
    phone: '',
    monthlySalary: 18000,
    efficiencyPct: 85,
    status: 'Active',
  });

  async function load() {
    const res = await authFetch('/api/hr');
    if (res.ok) {
      const json = await res.json();
      setEmployees(json.employees ?? []);
      setCanSeeSalary(Boolean(json.canSeeSalary));
    }
  }

  useEffect(() => {
    void load();
  }, []);

  function openNew() {
    setEditingId(null);
    setError('');
    setForm({
      fullName: '',
      department: 'Sewing',
      designation: 'Tailor',
      phone: '',
      monthlySalary: 18000,
      efficiencyPct: 85,
      status: 'Active',
    });
    setModalOpen(true);
  }

  function openEdit(emp: EmployeeRow) {
    setEditingId(emp.id);
    setError('');
    setForm({
      fullName: emp.fullName,
      department: emp.department,
      designation: emp.designation,
      phone: emp.phone,
      monthlySalary: emp.monthlySalary ?? 0,
      efficiencyPct: emp.efficiencyPct,
      status: emp.status,
    });
    setModalOpen(true);
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    const payload = canSeeSalary
      ? form
      : { ...form, monthlySalary: undefined };
    const res = await authFetch(
      editingId ? `/api/hr/employees/${editingId}` : '/api/hr/employees',
      {
        method: editingId ? 'PUT' : 'POST',
        body: JSON.stringify(payload),
      },
    );
    if (!res.ok) {
      const json = await res.json().catch(() => ({}));
      setError(json.error || 'Failed to save employee.');
      return;
    }
    setModalOpen(false);
    setEditingId(null);
    await load();
  }

  async function confirmDelete() {
    if (!deleteTarget) return;
    setDeleting(true);
    setError('');
    try {
      const res = await authFetch(`/api/hr/employees/${deleteTarget.id}`, { method: 'DELETE' });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(json.error || 'Failed to delete employee.');
        return;
      }
      setDeleteTarget(null);
      await load();
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="HR, Manpower & Payroll"
        subtitle="Manage employee master, department-wise manpower, operator efficiency, and role-restricted salary records."
        actions={
          canCreate ? (
            <button type="button" onClick={openNew} className={btnPrimary}>
              <Plus className="w-3.5 h-3.5" /> Add employee
            </button>
          ) : undefined
        }
      />

      {error && (
        <div className="p-3 rounded-md bg-rose-50 border border-rose-200 text-xs text-rose-800">{error}</div>
      )}

      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-xs font-medium text-slate-500 border-b border-slate-200">
              <tr>
                <th className="px-4 py-2.5 text-left">ID / Name</th>
                <th className="px-4 py-2.5 text-left">Department</th>
                <th className="px-4 py-2.5 text-left">Designation</th>
                <th className="px-4 py-2.5 text-left">Joined</th>
                <th className="px-4 py-2.5 text-right">Efficiency</th>
                {canSeeSalary && <th className="px-4 py-2.5 text-right">Monthly Salary</th>}
                <th className="px-4 py-2.5 text-left">Status</th>
                <th className="px-4 py-2.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {employees.map((emp) => (
                <tr key={emp.id}>
                  <td className="px-4 py-3">
                    <div className="font-semibold text-[#0F223D]">{emp.fullName}</div>
                    <div className="font-mono text-xs text-slate-500">{emp.empCode} · {emp.phone}</div>
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-700">{emp.department}</td>
                  <td className="px-4 py-3 text-xs text-slate-600">{emp.designation}</td>
                  <td className="px-4 py-3 font-mono text-xs text-slate-600">{emp.joiningDate || '—'}</td>
                  <td className="px-4 py-3 text-right font-mono text-xs text-[#0F766E] font-semibold">{emp.efficiencyPct}%</td>
                  {canSeeSalary && (
                    <td className="px-4 py-3 text-right font-mono text-xs">
                      {emp.monthlySalary !== null ? formatCurrency(emp.monthlySalary) : 'Restricted'}
                    </td>
                  )}
                  <td className="px-4 py-3"><StatusText status={emp.status} /></td>
                  <td className="px-4 py-3 text-right whitespace-nowrap">
                    <RowActionButtons
                      label={`employee ${emp.fullName}`}
                      onView={() => setViewingEmp(emp)}
                      onEdit={canEdit ? () => openEdit(emp) : undefined}
                      onDelete={canDelete ? () => setDeleteTarget(emp) : undefined}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <Modal open={modalOpen} title={editingId ? `Edit Employee — ${form.fullName}` : 'Add Employee'} onClose={() => { setModalOpen(false); setEditingId(null); }}>
        <form onSubmit={handleSave} className="grid sm:grid-cols-2 gap-3.5">
          <FormField label="Full Name" required className="sm:col-span-2">
            <input className={inputClass} required value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} />
          </FormField>
          <FormField label="Department">
            <select className={selectClass} value={form.department} onChange={(e) => setForm({ ...form, department: e.target.value })}>
              <option>Cutting</option><option>Sewing</option><option>Finishing</option><option>Quality</option><option>Stores</option><option>Merchandising</option><option>Accounts</option>
            </select>
          </FormField>
          <FormField label="Designation">
            <input className={inputClass} value={form.designation} onChange={(e) => setForm({ ...form, designation: e.target.value })} />
          </FormField>
          <FormField label="Phone">
            <input className={inputClass} value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
          </FormField>
          {canSeeSalary && (
            <FormField label="Monthly Salary (INR)">
              <input type="number" className={inputClass} value={form.monthlySalary} onChange={(e) => setForm({ ...form, monthlySalary: Number(e.target.value) })} />
            </FormField>
          )}
          <FormField label="Efficiency %">
            <input type="number" min="0" max="120" className={inputClass} value={form.efficiencyPct} onChange={(e) => setForm({ ...form, efficiencyPct: Number(e.target.value) })} />
          </FormField>
          {editingId && (
            <FormField label="Status">
              <select className={selectClass} value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>
                <option>Active</option><option>On Leave</option><option>Inactive</option>
              </select>
            </FormField>
          )}
          <div className="sm:col-span-2 flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => { setModalOpen(false); setEditingId(null); }} className={btnSecondary}>Cancel</button>
            <button type="submit" className={btnPrimary}>{editingId ? 'Save changes' : 'Save employee'}</button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(viewingEmp)}
        title={viewingEmp ? `Employee — ${viewingEmp.fullName}` : 'Employee'}
        onClose={() => setViewingEmp(null)}
        maxWidth="max-w-lg"
      >
        {viewingEmp && (
          <div className="space-y-5">
            <DetailGrid
              items={[
                { label: 'Employee Code', value: viewingEmp.empCode, mono: true },
                { label: 'Status', value: <StatusText status={viewingEmp.status} /> },
                { label: 'Full Name', value: viewingEmp.fullName },
                { label: 'Department', value: viewingEmp.department },
                { label: 'Designation', value: viewingEmp.designation },
                { label: 'Phone', value: viewingEmp.phone, mono: true },
                { label: 'Joining Date', value: viewingEmp.joiningDate, mono: true },
                { label: 'Efficiency', value: `${viewingEmp.efficiencyPct}%`, mono: true },
                ...(canSeeSalary
                  ? [{ label: 'Monthly Salary', value: viewingEmp.monthlySalary !== null ? formatCurrency(viewingEmp.monthlySalary) : 'Restricted', mono: true }]
                  : []),
              ]}
            />
            <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
              {canEdit && (
                <button
                  type="button"
                  onClick={() => {
                    const emp = viewingEmp;
                    setViewingEmp(null);
                    openEdit(emp);
                  }}
                  className={btnPrimary}
                >
                  Edit employee
                </button>
              )}
              <button type="button" onClick={() => setViewingEmp(null)} className={btnSecondary}>Close</button>
            </div>
          </div>
        )}
      </Modal>

      <ConfirmDeleteModal
        open={Boolean(deleteTarget)}
        title="Delete Employee"
        entityLabel={
          <>
            employee <span className="font-semibold text-[#0F223D]">{deleteTarget?.fullName}</span>{' '}
            (<span className="font-mono">{deleteTarget?.empCode}</span>)
          </>
        }
        buttonLabel="Delete employee"
        busy={deleting}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => void confirmDelete()}
      />
    </div>
  );
}

const REPORT_CARDS = [
  { key: 'buyers', label: 'Buyer Master Report', desc: 'Export and domestic buyer directory with payment terms.' },
  { key: 'suppliers', label: 'Supplier Performance Register', desc: 'Vendor GST details, categories, and ratings.' },
  { key: 'orders', label: 'Buyer-wise Order Register', desc: 'Order quantities, styles, values, and shipment dates.' },
  { key: 'costing', label: 'Order-wise Costing Report', desc: 'Fabric, trims, printing, CM, margins, and selling prices.' },
  { key: 'inventory', label: 'Live Stock Statement', desc: 'Current balances, min stock alerts, and locations.' },
  { key: 'stock-ledger', label: 'Stock Movement Ledger', desc: 'Audit-safe inward and outward transactions.' },
  { key: 'purchasing', label: 'Purchase Register', desc: 'PR, PO, supplier, taxes, GRN, and invoice status.' },
  { key: 'production', label: 'Production Floor Report', desc: 'Cutting, sewing, finishing, efficiency, and rejections.' },
  { key: 'quality', label: 'Quality & CAP Report', desc: 'Inspections, defect categories, and corrective actions.' },
  { key: 'shipments', label: 'Packing & Shipment Report', desc: 'Packing lists, cartons, weights, and dispatch status.' },
  { key: 'finance', label: 'Accounts & Outstanding Report', desc: 'Invoices, bills, receivables, payables, and expenses.' },
];

export function ReportsView() {
  const [busy, setBusy] = useState('');

  async function downloadReport(key: string, format: 'csv' | 'pdf', label: string) {
    setBusy(`${key}-${format}`);
    try {
      const res = await authFetch(`/api/reports/${key}`);
      if (!res.ok) return;
      const json = await res.json();
      const rows = (json.rows ?? []) as Array<Record<string, unknown>>;
      if (!rows.length) return;
      if (format === 'csv') {
        exportToCsv(`ayngaran-${key}-report.csv`, rows);
      } else {
        const cols = Object.keys(rows[0]).slice(0, 8);
        exportTableToPdf(
          label,
          `${rows.length} records exported from PostgreSQL`,
          cols,
          rows.map((r) => cols.map((c) => String(r[c] ?? ''))),
          `ayngaran-${key}-report.pdf`,
        );
      }
    } finally {
      setBusy('');
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="Management Reports & Exports"
        subtitle="Generate live downloadable CSV (Excel-compatible) and PDF reports directly from the central ERP database."
      />

      <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {REPORT_CARDS.map((rep) => (
          <div key={rep.key} className="bg-white border border-slate-200 rounded-lg p-5 flex flex-col justify-between">
            <div>
              <h3 className="font-display text-sm font-semibold text-[#0F223D]">{rep.label}</h3>
              <p className="mt-1 text-xs text-slate-500">{rep.desc}</p>
            </div>
            <div className="mt-4 pt-3 border-t border-slate-100 flex items-center gap-2">
              <button
                type="button"
                disabled={busy === `${rep.key}-csv`}
                onClick={() => downloadReport(rep.key, 'csv', rep.label)}
                className={btnSecondary}
              >
                <FileDown className="w-3.5 h-3.5" /> Excel / CSV
              </button>
              <button
                type="button"
                disabled={busy === `${rep.key}-pdf`}
                onClick={() => downloadReport(rep.key, 'pdf', rep.label)}
                className={btnPrimary}
              >
                <FileDown className="w-3.5 h-3.5" /> PDF
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

interface AdminUserRow {
  id: number;
  uid: string;
  username: string | null;
  email: string;
  fullName: string;
  role: string;
  department: string;
  buyerId: number | null;
  supplierId: number | null;
  authProvider: string;
  isActive: boolean;
  createdAt?: string;
}

interface AdminBuyerOption {
  id: number;
  buyerCode: string;
  companyName: string;
  contactPerson: string;
  email: string;
  country: string;
}

interface AdminSupplierOption {
  id: number;
  supplierCode: string;
  companyName: string;
  category: string;
  contactPerson: string;
  email: string;
  city: string;
}

interface IssuedCredential {
  buyerName?: string;
  buyerCode?: string;
  fullName?: string;
  email: string;
  role: string;
  username: string;
  password: string;
}

function generateClientPassword(len = 10): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
  const buf = new Uint8Array(len);
  crypto.getRandomValues(buf);
  let out = '';
  for (let i = 0; i < len; i++) {
    out += chars[buf[i] % chars.length];
  }
  return out;
}

export function AdminView() {
  const [users, setUsers] = useState<AdminUserRow[]>([]);
  const [buyers, setBuyers] = useState<AdminBuyerOption[]>([]);
  const [suppliers, setSuppliers] = useState<AdminSupplierOption[]>([]);
  const [perms, setPerms] = useState<
    Array<{
      role: string;
      moduleKey: string;
      canView: boolean;
      canCreate: boolean;
      canEdit: boolean;
      canApprove: boolean;
      canDelete: boolean;
      canExport: boolean;
    }>
  >([]);
  const [logs, setLogs] = useState<
    Array<{
      id: number;
      userEmail: string;
      userRole: string;
      moduleKey: string;
      action: string;
      details: string;
      createdAt: string;
    }>
  >([]);
  const [selectedRole, setSelectedRole] = useState<string>('Merchandiser');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [roleFilter, setRoleFilter] = useState<'All' | 'Merchandiser' | 'Buyer' | 'Supplier' | 'Staff'>('All');

  // Create / Edit User modal
  const [userModalOpen, setUserModalOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<AdminUserRow | null>(null);
  const [viewingUser, setViewingUser] = useState<AdminUserRow | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<AdminUserRow | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [bulkBusy, setBulkBusy] = useState(false);

  // Bulk Merchandiser Unique ID generator modal
  const [merchBulkOpen, setMerchBulkOpen] = useState(false);
  const [merchBulkCount, setMerchBulkCount] = useState(15);
  const [merchBulkPrefix, setMerchBulkPrefix] = useState('merch');

  // One-time Credentials share modal
  const [issuedList, setIssuedList] = useState<IssuedCredential[]>([]);
  const [copiedIdx, setCopiedIdx] = useState<string | null>(null);

  const [form, setForm] = useState({
    fullName: '',
    username: '',
    email: '',
    password: '',
    role: 'Buyer',
    department: 'Buyer Portal',
    buyerId: '',
    supplierId: '',
    isActive: true,
  });

  async function load() {
    const res = await authFetch('/api/admin');
    if (res.ok) {
      const json = await res.json();
      setUsers(json.users ?? []);
      setBuyers(json.buyers ?? []);
      setSuppliers(json.suppliers ?? []);
      setPerms(json.permissions ?? []);
      setLogs(json.activityLogs ?? []);
    } else {
      const json = await res.json().catch(() => ({}));
      setError(json.error || 'Failed to load admin configuration.');
    }
  }

  useEffect(() => {
    void load();
  }, []);

  function getBuyerLabel(buyerId: number | null) {
    if (!buyerId) return '—';
    const b = buyers.find((x) => x.id === buyerId);
    return b ? `${b.companyName} (${b.buyerCode})` : `Buyer #${buyerId}`;
  }

  function getSupplierLabel(supplierId: number | null) {
    if (!supplierId) return '—';
    const s = suppliers.find((x) => x.id === supplierId);
    return s ? `${s.companyName} (${s.supplierCode})` : `Supplier #${supplierId}`;
  }

  const linkedBuyerIds = new Set(
    users.filter((u) => u.role === 'Buyer' && u.buyerId).map((u) => Number(u.buyerId)),
  );
  const linkedSupplierIds = new Set(
    users.filter((u) => u.role === 'Supplier' && u.supplierId).map((u) => Number(u.supplierId)),
  );
  const unlinkedBuyers = buyers.filter((b) => !linkedBuyerIds.has(b.id));
  const adminUsersCount = users.filter((u) => u.role === 'Managing Director').length;
  const merchUsersCount = users.filter(
    (u) => u.role === 'Merchandiser' || u.role === 'Merchandising Manager',
  ).length;
  const activeCount = users.filter((u) => u.isActive).length;

  function suggestNextMerchId(prefix = 'merch'): string {
    const cleanPrefix = prefix.trim().toLowerCase().replace(/[^a-z0-9._-]+/g, '.') || 'merch';
    const taken = new Set(users.map((u) => (u.username || '').toLowerCase()).filter(Boolean));
    for (let i = 1; i <= 200; i++) {
      const candidate = `${cleanPrefix}.${String(i).padStart(2, '0')}`;
      if (!taken.has(candidate)) return candidate;
    }
    return `${cleanPrefix}.${Date.now().toString().slice(-4)}`;
  }

  function openCreateUser(presetRole: string = 'Merchandiser') {
    setEditingUser(null);
    setError('');
    setForm({
      fullName: '',
      username: presetRole === 'Merchandiser' ? suggestNextMerchId('merch') : '',
      email: '',
      password: generateClientPassword(10),
      role: presetRole,
      department:
        presetRole === 'Buyer'
          ? 'Buyer Portal'
          : presetRole === 'Supplier'
            ? 'Supplier Portal'
            : presetRole.includes('Merchandis')
              ? 'Merchandising'
              : 'Operations',
      buyerId: '',
      supplierId: '',
      isActive: true,
    });
    setUserModalOpen(true);
  }

  function openMerchBulkModal() {
    setError('');
    const remaining = Math.max(1, 15 - merchUsersCount);
    setMerchBulkCount(merchUsersCount >= 15 ? 5 : remaining);
    setMerchBulkPrefix('merch');
    setMerchBulkOpen(true);
  }

  async function handleGenerateMerchandisers(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setNotice('');
    setBulkBusy(true);
    try {
      const res = await authFetch('/api/admin/users/generate-merchandisers', {
        method: 'POST',
        body: JSON.stringify({
          count: Math.min(Math.max(Number(merchBulkCount) || 15, 1), 50),
          prefix: merchBulkPrefix.trim() || 'merch',
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(json.error || 'Failed to generate Merchandiser IDs.');
        return;
      }
      const list = Array.isArray(json.credentials) ? json.credentials : [];
      setMerchBulkOpen(false);
      setIssuedList(
        list.map((c: IssuedCredential) => ({
          fullName: c.fullName,
          email: c.email,
          role: 'Merchandiser',
          username: c.username,
          password: c.password,
        })),
      );
      setNotice(`Generated ${list.length} unique Merchandiser ID(s). Copy, email, or download the CSV now.`);
      await load();
    } finally {
      setBulkBusy(false);
    }
  }

  function openEditUser(u: AdminUserRow) {
    setEditingUser(u);
    setError('');
    setForm({
      fullName: u.fullName || '',
      username: u.username || '',
      email: u.email || '',
      password: '',
      role: u.role,
      department: u.department || '',
      buyerId: u.buyerId ? String(u.buyerId) : '',
      supplierId: u.supplierId ? String(u.supplierId) : '',
      isActive: u.isActive,
    });
    setUserModalOpen(true);
  }

  async function handleSaveUser(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setNotice('');
    setSaving(true);
    try {
      const payload = {
        fullName: form.fullName,
        username: form.username,
        email: form.email,
        role: form.role,
        department: form.department,
        buyerId: form.role === 'Buyer' && form.buyerId ? Number(form.buyerId) : null,
        supplierId: form.role === 'Supplier' && form.supplierId ? Number(form.supplierId) : null,
        isActive: form.isActive,
        ...(form.password.trim() ? { password: form.password.trim() } : {}),
      };
      const res = await authFetch(editingUser ? `/api/admin/users/${editingUser.id}` : '/api/admin/users', {
        method: editingUser ? 'PUT' : 'POST',
        body: JSON.stringify(payload),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(json.error || 'Failed to save user account.');
        return;
      }

      setUserModalOpen(false);
      await load();

      if (!editingUser && json.user && json.generatedPassword) {
        const b = buyers.find((x) => x.id === json.user.buyerId);
        const s = suppliers.find((x) => x.id === json.user.supplierId);
        setIssuedList([
          {
            buyerName: b?.companyName ?? s?.companyName,
            buyerCode: b?.buyerCode ?? s?.supplierCode,
            fullName: json.user.fullName,
            email: json.user.email,
            role: json.user.role,
            username: json.user.username,
            password: json.generatedPassword,
          },
        ]);
        setNotice(`Created login "${json.user.username}". Save or send the credentials shown.`);
      } else if (editingUser && form.password.trim()) {
        const b = buyers.find((x) => x.id === json.buyerId);
        const s = suppliers.find((x) => x.id === json.supplierId);
        setIssuedList([
          {
            buyerName: b?.companyName ?? s?.companyName,
            buyerCode: b?.buyerCode ?? s?.supplierCode,
            fullName: json.fullName,
            email: json.email,
            role: json.role,
            username: json.username || editingUser.username || editingUser.email,
            password: form.password.trim(),
          },
        ]);
        setNotice(`Updated account & password for "${json.username || json.email}".`);
      } else {
        setNotice('User account updated.');
      }
    } finally {
      setSaving(false);
    }
  }

  async function handleResetPassword(u: AdminUserRow) {
    setError('');
    setNotice('');
    const res = await authFetch(`/api/admin/users/${u.id}/reset-password`, {
      method: 'POST',
      body: JSON.stringify({}),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      setError(json.error || 'Failed to reset password.');
      return;
    }
    const b = buyers.find((x) => x.id === u.buyerId);
    const s = suppliers.find((x) => x.id === u.supplierId);
    setIssuedList([
      {
        buyerName: b?.companyName ?? s?.companyName,
        buyerCode: b?.buyerCode ?? s?.supplierCode,
        fullName: u.fullName,
        email: u.email,
        role: u.role,
        username: u.username || u.email,
        password: json.generatedPassword,
      },
    ]);
    setNotice(`New password generated for "${u.username || u.email}". Previous sessions have been signed out.`);
  }

  async function handleGenerateBuyerLogins() {
    setError('');
    setNotice('');
    setBulkBusy(true);
    try {
      const res = await authFetch('/api/admin/users/generate-buyers', {
        method: 'POST',
        body: JSON.stringify({ limit: 15 }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(json.error || 'Failed to generate buyer logins.');
        return;
      }
      const list = Array.isArray(json.credentials) ? json.credentials : [];
      setIssuedList(
        list.map((c: IssuedCredential) => ({
          buyerName: c.buyerName,
          buyerCode: c.buyerCode,
          email: c.email,
          role: 'Buyer',
          username: c.username,
          password: c.password,
        })),
      );
      setNotice(`Generated ${list.length} separate Buyer login ID(s). Copy, email, or download the CSV now.`);
      await load();
    } finally {
      setBulkBusy(false);
    }
  }

  async function confirmDeleteUser() {
    if (!deleteTarget) return;
    setDeleting(true);
    setError('');
    try {
      const res = await authFetch(`/api/admin/users/${deleteTarget.id}`, { method: 'DELETE' });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(json.error || 'Failed to delete user.');
        setDeleteTarget(null);
        return;
      }
      setNotice(`Deleted login "${deleteTarget.username || deleteTarget.email}".`);
      setDeleteTarget(null);
      await load();
    } finally {
      setDeleting(false);
    }
  }

  async function updateUserRole(user: AdminUserRow, role: string) {
    setError('');
    const res = await authFetch(`/api/admin/users/${user.id}`, {
      method: 'PUT',
      body: JSON.stringify({ role }),
    });
    if (!res.ok) {
      const json = await res.json().catch(() => ({}));
      setError(json.error || 'Failed to update role.');
      return;
    }
    await load();
  }

  async function togglePerm(
    moduleKey: string,
    field: 'canView' | 'canCreate' | 'canEdit' | 'canApprove' | 'canDelete' | 'canExport',
  ) {
    const existing = perms.find((p) => p.role === selectedRole && p.moduleKey === moduleKey) ?? {
      role: selectedRole,
      moduleKey,
      canView: false,
      canCreate: false,
      canEdit: false,
      canApprove: false,
      canDelete: false,
      canExport: false,
    };
    const next = { ...existing, [field]: !existing[field] };
    await authFetch('/api/admin/permissions', {
      method: 'PUT',
      body: JSON.stringify(next),
    });
    await load();
  }

  function formatCredentialMessage(c: IssuedCredential): string {
    const portalUrl = typeof window !== 'undefined' ? window.location.origin : '';
    const who = c.buyerName ? `${c.buyerName} (${c.buyerCode || ''})` : c.fullName || c.username;
    return [
      `Ayngaran Apparels ERP — Login Credentials`,
      `Account: ${who}`,
      `Role: ${c.role}`,
      `Portal URL: ${portalUrl}`,
      `Username: ${c.username}`,
      `Password: ${c.password}`,
      ``,
      `Keep these credentials confidential. Contact Admin for a password reset anytime.`,
    ].join('\n');
  }

  async function copyText(text: string, key: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedIdx(key);
      setTimeout(() => setCopiedIdx((cur) => (cur === key ? null : cur)), 1800);
    } catch {
      setError('Unable to copy automatically. Please highlight and copy the credentials manually.');
    }
  }

  function buildMailtoHref(c: IssuedCredential): string {
    const to = c.email && !c.email.endsWith('.local') ? c.email : '';
    const subject = encodeURIComponent('Ayngaran Apparels ERP — Your Login Credentials');
    const body = encodeURIComponent(formatCredentialMessage(c));
    return `mailto:${to}?subject=${subject}&body=${body}`;
  }

  function downloadIssuedCsv() {
    const portalUrl = typeof window !== 'undefined' ? window.location.origin : '';
    exportToCsv(
      `Ayngaran_Login_Credentials_${new Date().toISOString().slice(0, 10)}.csv`,
      issuedList.map((c) => ({
        Role: c.role,
        Buyer_Or_Name: c.buyerName || c.fullName || '—',
        Buyer_Code: c.buyerCode || '—',
        Username: c.username,
        Password: c.password,
        Email: c.email,
        Portal_URL: portalUrl,
      })),
    );
  }

  const visibleUsers = users.filter((u) => {
    if (roleFilter === 'All') return true;
    if (roleFilter === 'Buyer') return u.role === 'Buyer';
    if (roleFilter === 'Supplier') return u.role === 'Supplier';
    if (roleFilter === 'Merchandiser') return u.role === 'Merchandiser' || u.role === 'Merchandising Manager';
    return u.role !== 'Buyer' && u.role !== 'Supplier' && u.role !== 'Merchandiser' && u.role !== 'Merchandising Manager';
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title="Admin & Merchandiser Unique IDs & Permissions"
        subtitle="Manage your single Admin account and create up to 15+ unique Merchandiser IDs with salted password logins. No Google sign-in required."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={bulkBusy}
              onClick={openMerchBulkModal}
              className={`${btnTeal} whitespace-nowrap shrink-0`}
            >
              {bulkBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Users className="w-3.5 h-3.5" />}
              {merchUsersCount < 15 ? `Generate ${15 - merchUsersCount} Merch IDs` : 'Generate Merch IDs'}
            </button>
            <button
              type="button"
              onClick={() => openCreateUser('Merchandiser')}
              className={`${btnPrimary} whitespace-nowrap shrink-0`}
            >
              <UserPlus className="w-3.5 h-3.5" /> Add Merch ID
            </button>
            <button
              type="button"
              onClick={() => openCreateUser('Supplier')}
              className={`${btnSecondary} whitespace-nowrap shrink-0`}
            >
              <UserPlus className="w-3.5 h-3.5" /> Add Supplier Login
            </button>
            {unlinkedBuyers.length > 0 && (
              <button
                type="button"
                disabled={bulkBusy}
                onClick={() => void handleGenerateBuyerLogins()}
                className={`${btnSecondary} whitespace-nowrap shrink-0`}
              >
                Generate Buyer Logins
              </button>
            )}
          </div>
        }
      />

      {error && !userModalOpen && !merchBulkOpen && (
        <div className="p-3 rounded-md bg-rose-50 border border-rose-200 text-xs text-rose-800 flex items-center justify-between gap-3">
          <span>{error}</span>
          <button type="button" onClick={() => setError('')} className="font-semibold underline cursor-pointer shrink-0">
            Dismiss
          </button>
        </div>
      )}

      {notice && (
        <div className="p-3 rounded-md bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 flex items-center justify-between gap-3">
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice('')} className="font-semibold underline cursor-pointer shrink-0">
            Dismiss
          </button>
        </div>
      )}

      {/* Admin Control Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs text-slate-500">Total Login Accounts</div>
          <div className="mt-1 font-mono text-2xl font-semibold text-[#0F223D] tabular-nums">{users.length}</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs text-slate-500">Admin Account</div>
          <div className="mt-1 font-mono text-2xl font-semibold text-[#0F223D] tabular-nums">
            {adminUsersCount}
            <span className="text-xs font-normal text-slate-500"> / 1 max</span>
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs text-slate-500">Merchandiser Unique IDs</div>
          <div className="mt-1 font-mono text-2xl font-semibold text-[#0F766E] tabular-nums">
            {merchUsersCount}
            <span className="text-xs font-normal text-slate-500"> / 15 target</span>
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs text-slate-500">Active Accounts</div>
          <div className="mt-1 font-mono text-2xl font-semibold text-emerald-700 tabular-nums">{activeCount}</div>
        </div>
      </div>

      {/* User Directory */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-display text-sm font-semibold text-[#0F223D]">Registered Admin &amp; Merchandiser Logins</h2>
          <div className="flex items-center gap-1 p-1 bg-slate-50 border border-slate-200 rounded-md text-xs">
            {(['All', 'Merchandiser', 'Buyer', 'Supplier', 'Staff'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setRoleFilter(tab)}
                className={`px-2.5 py-1 rounded font-medium cursor-pointer transition-colors ${
                  roleFilter === tab ? 'bg-[#0F223D] text-white' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab}
              </button>
            ))}
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-xs font-medium text-slate-500 border-b border-slate-200">
              <tr>
                <th className="px-4 py-2.5 text-left">User / Name</th>
                <th className="px-4 py-2.5 text-left">Username / Email</th>
                <th className="px-4 py-2.5 text-left">Linked Party / Dept</th>
                <th className="px-4 py-2.5 text-left">Assigned Role</th>
                <th className="px-4 py-2.5 text-left">Status</th>
                <th className="px-4 py-2.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {visibleUsers.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-xs text-slate-500">
                    No users match this filter yet. Use &ldquo;Create User Login&rdquo; or &ldquo;Generate Buyer Logins&rdquo; above.
                  </td>
                </tr>
              )}
              {visibleUsers.map((u) => (
                <tr key={u.id} className="hover:bg-slate-50/70">
                  <td className="px-4 py-3">
                    <div className="font-medium text-[#0F223D]">{u.fullName || '—'}</div>
                    <div className="text-[11px] text-slate-400">
                      Unique ID &amp; Password
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    {u.username && (
                      <div className="font-mono text-xs font-semibold text-[#0F766E]">{u.username}</div>
                    )}
                    <div className="font-mono text-xs text-slate-500">{u.email}</div>
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-700">
                    {u.role === 'Buyer'
                      ? getBuyerLabel(u.buyerId)
                      : u.role === 'Supplier'
                        ? getSupplierLabel(u.supplierId)
                        : u.department || '—'}
                  </td>
                  <td className="px-4 py-3">
                    <select
                      value={u.role}
                      disabled={u.role === 'Managing Director'}
                      onChange={(e) => void updateUserRole(u, e.target.value)}
                      className={`${selectClass} w-48 h-8 text-xs disabled:bg-slate-50 disabled:text-slate-500`}
                    >
                      {ERP_ROLES.filter((r) => r !== 'Managing Director' || u.role === 'Managing Director').map((r) => (
                        <option key={r}>{r}</option>
                      ))}
                    </select>
                  </td>
                  <td className="px-4 py-3">
                    <StatusText status={u.isActive ? 'Active' : 'Inactive'} />
                  </td>
                  <td className="px-4 py-3 text-right whitespace-nowrap">
                    <RowActionButtons
                      label={`user ${u.username || u.email}`}
                      onView={() => setViewingUser(u)}
                      onEdit={() => openEditUser(u)}
                      onDelete={u.role !== 'Managing Director' ? () => setDeleteTarget(u) : undefined}
                      extra={
                        <button
                          type="button"
                          onClick={() => void handleResetPassword(u)}
                          title="Reset password & share"
                          aria-label={`Reset password for ${u.username || u.email}`}
                          className="p-1.5 rounded-md border border-slate-200 text-amber-700 hover:bg-amber-50 hover:border-amber-300 transition-colors cursor-pointer"
                        >
                          <KeyRound className="w-3.5 h-3.5" />
                        </button>
                      }
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Role Permission Matrix */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-[#0F766E]" />
            <h2 className="font-display text-sm font-semibold text-[#0F223D]">Role Permission Matrix</h2>
          </div>
          <select
            value={selectedRole}
            onChange={(e) => setSelectedRole(e.target.value)}
            className={`${selectClass} w-60 h-8 text-xs`}
          >
            {ERP_ROLES.map((r) => (
              <option key={r}>{r}</option>
            ))}
          </select>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 font-medium text-slate-500 border-b border-slate-200">
              <tr>
                <th className="px-4 py-2 text-left">Module</th>
                <th className="px-3 py-2 text-center">View</th>
                <th className="px-3 py-2 text-center">Create</th>
                <th className="px-3 py-2 text-center">Edit</th>
                <th className="px-3 py-2 text-center">Approve</th>
                <th className="px-3 py-2 text-center">Delete</th>
                <th className="px-3 py-2 text-center">Export</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {ERP_MODULES.map((m) => {
                const p = perms.find((x) => x.role === selectedRole && x.moduleKey === m.key);
                const disabled = selectedRole === 'Managing Director';
                return (
                  <tr key={m.key}>
                    <td className="px-4 py-2 font-medium text-slate-800">{m.label}</td>
                    {(['canView', 'canCreate', 'canEdit', 'canApprove', 'canDelete', 'canExport'] as const).map(
                      (field) => (
                        <td key={field} className="px-3 py-2 text-center">
                          <input
                            type="checkbox"
                            disabled={disabled}
                            checked={disabled ? true : Boolean(p?.[field])}
                            onChange={() => void togglePerm(m.key, field)}
                            className="accent-[#0F766E] w-4 h-4 cursor-pointer"
                          />
                        </td>
                      ),
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Activity Logs */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200">
          <h2 className="font-display text-sm font-semibold text-[#0F223D]">User Activity & Approval History</h2>
        </div>
        <div className="overflow-x-auto max-h-80">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 text-slate-500 border-b border-slate-200 sticky top-0">
              <tr>
                <th className="px-4 py-2 text-left">Timestamp</th>
                <th className="px-4 py-2 text-left">User</th>
                <th className="px-4 py-2 text-left">Module</th>
                <th className="px-4 py-2 text-left">Action</th>
                <th className="px-4 py-2 text-left">Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {logs.map((l) => (
                <tr key={l.id}>
                  <td className="px-4 py-2 font-mono text-slate-500">
                    {new Date(l.createdAt).toLocaleString('en-IN')}
                  </td>
                  <td className="px-4 py-2 font-medium text-slate-800">{l.userEmail}</td>
                  <td className="px-4 py-2 text-slate-600">{l.moduleKey}</td>
                  <td className="px-4 py-2 font-mono font-semibold text-[#0F223D]">{l.action}</td>
                  <td className="px-4 py-2 text-slate-600">{l.details}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Bulk Generate Merchandiser Unique IDs Modal */}
      <Modal
        open={merchBulkOpen}
        title="Generate Merchandiser Unique IDs"
        onClose={() => setMerchBulkOpen(false)}
        maxWidth="max-w-md"
      >
        <form onSubmit={handleGenerateMerchandisers} className="space-y-4">
          {error && (
            <div className="p-3 rounded-md bg-rose-50 border border-rose-200 text-xs text-rose-800">{error}</div>
          )}
          <p className="text-xs text-slate-600">
            Creates sequential Unique IDs (for example <span className="font-mono font-semibold text-[#0F766E]">{merchBulkPrefix || 'merch'}.01</span>, <span className="font-mono font-semibold text-[#0F766E]">{merchBulkPrefix || 'merch'}.02</span>, …) with secure random passwords you can copy or export to CSV immediately.
          </p>
          <div className="grid grid-cols-2 gap-3">
            <FormField label="Unique ID Prefix" required>
              <input
                className={`${inputClass} font-mono`}
                required
                placeholder="merch"
                value={merchBulkPrefix}
                onChange={(e) => setMerchBulkPrefix(e.target.value)}
              />
            </FormField>
            <FormField label="How many IDs?" required>
              <input
                type="number"
                min={1}
                max={50}
                required
                className={`${inputClass} font-mono`}
                value={merchBulkCount}
                onChange={(e) => setMerchBulkCount(Number(e.target.value))}
              />
            </FormField>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setMerchBulkOpen(false)} className={btnSecondary}>
              Cancel
            </button>
            <button type="submit" disabled={bulkBusy} className={btnTeal}>
              {bulkBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Users className="w-3.5 h-3.5" />}
              {bulkBusy ? 'Generating…' : `Generate ${merchBulkCount || 0} Unique IDs`}
            </button>
          </div>
        </form>
      </Modal>

      {/* Create / Edit User Login Modal */}
      <Modal
        open={userModalOpen}
        title={editingUser ? `Edit User — ${editingUser.username || editingUser.email}` : 'Create Unique User Login'}
        onClose={() => setUserModalOpen(false)}
        maxWidth="max-w-xl"
      >
        <form onSubmit={handleSaveUser} className="space-y-4">
          {error && (
            <div className="p-3 rounded-md bg-rose-50 border border-rose-200 text-xs text-rose-800">{error}</div>
          )}
          <div className="grid sm:grid-cols-2 gap-3">
            <FormField label="Role" required>
              <select
                className={selectClass}
                value={form.role}
                disabled={editingUser?.role === 'Managing Director'}
                onChange={(e) => {
                  const r = e.target.value;
                  setForm((f) => ({
                    ...f,
                    role: r,
                    department:
                      r === 'Buyer'
                        ? 'Buyer Portal'
                        : r === 'Supplier'
                          ? 'Supplier Portal'
                          : r.includes('Merchandis')
                            ? 'Merchandising'
                            : f.department,
                  }));
                }}
              >
                {ERP_ROLES.filter((r) => r !== 'Managing Director' || editingUser?.role === 'Managing Director').map((r) => (
                  <option key={r} value={r}>{r}</option>
                ))}
              </select>
            </FormField>

            {form.role === 'Buyer' ? (
              <FormField label="Assign Buyer (1 login per buyer)">
                <select
                  className={selectClass}
                  value={form.buyerId}
                  onChange={(e) => {
                    const id = e.target.value;
                    const b = buyers.find((x) => String(x.id) === id);
                    setForm((f) => ({
                      ...f,
                      buyerId: id,
                      fullName: b && !f.fullName ? b.contactPerson || b.companyName : f.fullName,
                      email: b && !f.email ? b.email || '' : f.email,
                      username:
                        b && !f.username && !editingUser
                          ? `${b.companyName.split(/\s+/)[0].toLowerCase().replace(/[^a-z0-9]/g, '')}.${b.buyerCode.toLowerCase().replace(/[^a-z0-9]/g, '')}`
                          : f.username,
                    }));
                  }}
                >
                  <option value="">Select Buyer…</option>
                  {buyers.map((b) => {
                    const taken =
                      linkedBuyerIds.has(b.id) && String(editingUser?.buyerId ?? '') !== String(b.id);
                    return (
                      <option key={b.id} value={b.id} disabled={taken}>
                        {b.companyName} ({b.buyerCode}){taken ? ' — Already has login' : ''}
                      </option>
                    );
                  })}
                </select>
              </FormField>
            ) : form.role === 'Supplier' ? (
              <FormField label="Assign Supplier (1 login per supplier)" required>
                <select
                  className={selectClass}
                  required
                  value={form.supplierId}
                  onChange={(e) => {
                    const id = e.target.value;
                    const s = suppliers.find((x) => String(x.id) === id);
                    setForm((f) => ({
                      ...f,
                      supplierId: id,
                      fullName: s && !f.fullName ? s.contactPerson || s.companyName : f.fullName,
                      email: s && !f.email ? s.email || '' : f.email,
                      username:
                        s && !f.username && !editingUser
                          ? `${s.companyName.split(/\s+/)[0].toLowerCase().replace(/[^a-z0-9]/g, '')}.${s.supplierCode.toLowerCase().replace(/[^a-z0-9]/g, '')}`
                          : f.username,
                    }));
                  }}
                >
                  <option value="">Select Supplier…</option>
                  {suppliers.map((s) => {
                    const taken =
                      linkedSupplierIds.has(s.id) && String(editingUser?.supplierId ?? '') !== String(s.id);
                    return (
                      <option key={s.id} value={s.id} disabled={taken}>
                        {s.companyName} ({s.supplierCode}){taken ? ' — Already has login' : ''}
                      </option>
                    );
                  })}
                </select>
              </FormField>
            ) : (
              <FormField label="Department">
                <input
                  className={inputClass}
                  value={form.department}
                  onChange={(e) => setForm({ ...form, department: e.target.value })}
                />
              </FormField>
            )}

            <FormField label="Full Name / Contact" required>
              <input
                className={inputClass}
                required
                placeholder={form.role === 'Buyer' ? 'Buyer contact person' : 'e.g. Revathi M'}
                value={form.fullName}
                onChange={(e) => setForm({ ...form, fullName: e.target.value })}
              />
            </FormField>

            <FormField label="Login Username" required>
              <input
                className={`${inputClass} font-mono`}
                required
                placeholder={form.role === 'Buyer' ? 'e.g. nordic.byr001' : 'e.g. revathi.merch'}
                value={form.username}
                onChange={(e) => setForm({ ...form, username: e.target.value })}
              />
            </FormField>

            <FormField label="Email (for sending credentials)">
              <input
                type="email"
                className={inputClass}
                placeholder="name@company.com"
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
              />
            </FormField>

            <FormField label={editingUser ? 'New Password (leave blank to keep)' : 'Password'} required={!editingUser}>
              <div className="flex gap-1.5">
                <input
                  type="text"
                  className={`${inputClass} font-mono`}
                  required={!editingUser}
                  minLength={editingUser ? undefined : 6}
                  placeholder={editingUser ? 'Unchanged' : 'Min 6 characters'}
                  value={form.password}
                  onChange={(e) => setForm({ ...form, password: e.target.value })}
                />
                <button
                  type="button"
                  onClick={() => setForm({ ...form, password: generateClientPassword(10) })}
                  className={`${btnSecondary} px-2.5 text-xs whitespace-nowrap shrink-0`}
                >
                  Generate
                </button>
              </div>
            </FormField>
          </div>

          <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={form.isActive}
              onChange={(e) => setForm({ ...form, isActive: e.target.checked })}
              className="accent-[#0F766E] w-4 h-4"
            />
            Account active (user can sign in immediately)
          </label>

          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setUserModalOpen(false)} className={btnSecondary}>
              Cancel
            </button>
            <button type="submit" disabled={saving} className={btnTeal}>
              {saving ? 'Saving…' : editingUser ? 'Save changes' : 'Create & Issue Login'}
            </button>
          </div>
        </form>
      </Modal>

      {/* View User Details Modal */}
      <Modal
        open={Boolean(viewingUser)}
        title={viewingUser ? `Account Details — ${viewingUser.username || viewingUser.email}` : 'Account Details'}
        onClose={() => setViewingUser(null)}
        maxWidth="max-w-lg"
      >
        {viewingUser && (
          <div className="space-y-4">
            <DetailGrid
              items={[
                { label: 'Full Name', value: viewingUser.fullName || '—' },
                { label: 'Role', value: viewingUser.role },
                { label: 'Unique ID', value: viewingUser.username || 'Not set', mono: true },
                { label: 'Email', value: viewingUser.email, mono: true },
                { label: 'Department / Buyer', value: viewingUser.role === 'Buyer' ? getBuyerLabel(viewingUser.buyerId) : viewingUser.department },
                { label: 'Status', value: <StatusText status={viewingUser.isActive ? 'Active' : 'Inactive'} /> },
              ]}
            />
            <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
              <button
                type="button"
                onClick={() => {
                  const u = viewingUser;
                  setViewingUser(null);
                  void handleResetPassword(u);
                }}
                className={btnSecondary}
              >
                <KeyRound className="w-3.5 h-3.5" /> Reset Password
              </button>
              <button
                type="button"
                onClick={() => {
                  const u = viewingUser;
                  setViewingUser(null);
                  openEditUser(u);
                }}
                className={btnPrimary}
              >
                Edit User
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* One-time Share Credentials Modal */}
      <Modal
        open={issuedList.length > 0}
        title={`Share Login Credentials (${issuedList.length} ${issuedList.length === 1 ? 'account' : 'accounts'})`}
        onClose={() => setIssuedList([])}
        maxWidth="max-w-3xl"
      >
        <div className="space-y-4">
          <div className="p-3 rounded-md bg-amber-50 border border-amber-200 text-xs text-amber-900">
            Save or send these passwords now. For security, passwords are stored hashed and cannot be viewed again after closing this window (you can always generate a new password with Reset Password).
          </div>

          <div className="max-h-96 overflow-y-auto border border-slate-200 rounded-lg divide-y divide-slate-100">
            {issuedList.map((c, idx) => (
              <div key={`${c.username}-${idx}`} className="p-3.5 flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0 space-y-0.5">
                  <div className="text-xs font-semibold text-[#0F223D]">
                    {c.buyerName ? `${c.buyerName} (${c.buyerCode})` : c.fullName || c.username}
                    <span className="ml-2 font-normal text-slate-500">· {c.role}</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-3 font-mono text-xs">
                    <span>
                      <span className="text-slate-400">ID:</span>{' '}
                      <span className="font-semibold text-[#0F766E]">{c.username}</span>
                    </span>
                    <span>
                      <span className="text-slate-400">Pass:</span>{' '}
                      <span className="font-semibold text-[#0F223D]">{c.password}</span>
                    </span>
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => void copyText(formatCredentialMessage(c), c.username)}
                    className={`${btnSecondary} py-1.5 px-2.5 text-xs`}
                  >
                    {copiedIdx === c.username ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                    {copiedIdx === c.username ? 'Copied' : 'Copy'}
                  </button>
                  <a
                    href={buildMailtoHref(c)}
                    className={`${btnSecondary} py-1.5 px-2.5 text-xs inline-flex items-center gap-1.5`}
                  >
                    <Mail className="w-3.5 h-3.5" /> Email
                  </a>
                </div>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap justify-between items-center gap-2 pt-2">
            <div className="flex gap-2">
              <button type="button" onClick={downloadIssuedCsv} className={btnSecondary}>
                <FileDown className="w-3.5 h-3.5" /> Download CSV
              </button>
              {issuedList.length > 1 && (
                <button
                  type="button"
                  onClick={() =>
                    void copyText(
                      issuedList.map(formatCredentialMessage).join('\n\n---\n\n'),
                      '__all__',
                    )
                  }
                  className={btnSecondary}
                >
                  {copiedIdx === '__all__' ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                  {copiedIdx === '__all__' ? 'Copied All' : 'Copy All'}
                </button>
              )}
            </div>
            <button type="button" onClick={() => setIssuedList([])} className={btnPrimary}>
              Done
            </button>
          </div>
        </div>
      </Modal>

      <ConfirmDeleteModal
        open={Boolean(deleteTarget)}
        title="Delete User Login"
        entityLabel={
          <>
            login account{' '}
            <span className="font-mono font-semibold text-[#0F223D]">
              {deleteTarget?.username || deleteTarget?.email}
            </span>
          </>
        }
        hint="They will immediately lose access to the ERP."
        buttonLabel="Delete login"
        busy={deleting}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => void confirmDeleteUser()}
      />
    </div>
  );
}


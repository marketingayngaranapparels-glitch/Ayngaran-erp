import React, { useEffect, useState } from 'react';
import {
  Users,
  Activity,
  ShieldCheck,
  LogOut,
  RefreshCw,
  KeyRound,
  RotateCcw,
  X,
  CheckCircle2,
  MonitorSmartphone,
  Clock,
  Lock,
  Loader2,
} from 'lucide-react';
import { authFetch, setLocalSessionToken } from '../../lib/firebase.ts';
import {
  btnPrimary,
  btnSecondary,
  btnTeal,
  FormField,
  inputClass,
  selectClass,
} from '../ui/Primitives.tsx';

export interface AdminStats {
  totalUsers: number;
  activeUsers: number;
  inactiveUsers: number;
  activeSessionsNow: number;
  uniqueUsersOnlineNow: number;
  totalLoginsToday: number;
}

export interface SessionRow {
  id: number;
  sessionId: string;
  userId: number;
  username: string;
  userRole: string;
  deviceInfo: string;
  ipAddress: string;
  loginAt: string;
  lastActivityAt: string;
  logoutAt: string | null;
  expiresAt: string;
  status: string;
}

export interface UserPermMatrixRow {
  moduleKey: string;
  label: string;
  isOverridden: boolean;
  canView: boolean;
  canCreate: boolean;
  canEdit: boolean;
  canApprove: boolean;
  canDelete: boolean;
  canExport: boolean;
  roleDefault: {
    canView: boolean;
    canCreate: boolean;
    canEdit: boolean;
    canApprove: boolean;
    canDelete: boolean;
    canExport: boolean;
  };
}

function fmtTime(val: string | null | undefined): string {
  if (!val) return '—';
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return String(val);
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function sessionStatusBadge(status: string): string {
  switch (status) {
    case 'Active':
      return 'border-emerald-200 bg-emerald-50 text-emerald-700';
    case 'Logged Out':
      return 'border-slate-200 bg-slate-50 text-slate-600';
    case 'Revoked':
      return 'border-rose-200 bg-rose-50 text-rose-700';
    case 'Expired':
      return 'border-amber-200 bg-amber-50 text-amber-700';
    default:
      return 'border-slate-200 bg-slate-50 text-slate-600';
  }
}

// ================= KPI STRIP =================
export function AdminStatsCards({ stats }: { stats: AdminStats }) {
  const cards = [
    {
      label: 'Total Registered Users',
      value: stats.totalUsers,
      sub: 'Min. 50 supported (scales to 200+)',
      tone: 'text-[#0F223D]',
      icon: Users,
    },
    {
      label: 'Active Accounts',
      value: stats.activeUsers,
      sub: `${stats.inactiveUsers} deactivated`,
      tone: 'text-emerald-700',
      icon: CheckCircle2,
    },
    {
      label: 'Live Concurrent Sessions',
      value: stats.activeSessionsNow,
      sub: `${stats.uniqueUsersOnlineNow} user(s) online right now`,
      tone: 'text-[#0F766E]',
      icon: MonitorSmartphone,
    },
    {
      label: 'Logins Today',
      value: stats.totalLoginsToday,
      sub: 'All devices & browsers tracked',
      tone: 'text-sky-700',
      icon: Activity,
    },
  ];

  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {cards.map((c) => {
        const Icon = c.icon;
        return (
          <div key={c.label} className="rounded-lg border border-slate-200 bg-white p-4">
            <div className="flex items-center justify-between text-xs font-medium text-slate-500">
              <span>{c.label}</span>
              <Icon className="h-4 w-4 text-slate-400" />
            </div>
            <div className={`mt-1 text-2xl font-bold ${c.tone}`}>{c.value}</div>
            <div className="mt-0.5 text-[11px] text-slate-500">{c.sub}</div>
          </div>
        );
      })}
    </div>
  );
}

// ================= LIVE SESSIONS & LOGIN/LOGOUT HISTORY =================
export function AdminSessionsPanel({
  activeSessions,
  sessionHistory,
  onRevoked,
  onRefresh,
}: {
  activeSessions: SessionRow[];
  sessionHistory: SessionRow[];
  onRevoked: (msg: string) => void;
  onRefresh: () => Promise<void>;
}) {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('All');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const handleRevoke = async (sessionId: string, username: string) => {
    setBusyId(sessionId);
    try {
      const resp = await authFetch(`/api/admin/sessions/${encodeURIComponent(sessionId)}/revoke`, {
        method: 'POST',
      });
      if (resp.ok) {
        onRevoked(`Signed out session for "${username}".`);
        await onRefresh();
      }
    } finally {
      setBusyId(null);
    }
  };

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await onRefresh();
    } finally {
      setRefreshing(false);
    }
  };

  const filteredHistory = sessionHistory.filter((s) => {
    if (statusFilter !== 'All' && s.status !== statusFilter) return false;
    if (search.trim()) {
      const hay = `${s.username} ${s.userRole} ${s.deviceInfo} ${s.ipAddress}`.toLowerCase();
      if (!hay.includes(search.trim().toLowerCase())) return false;
    }
    return true;
  });

  return (
    <div className="space-y-4">
      {/* Live Active Concurrent Sessions */}
      <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-4 py-3">
          <div>
            <h3 className="text-sm font-semibold text-[#0F223D]">
              Live Concurrent Sessions ({activeSessions.length})
            </h3>
            <p className="text-xs text-slate-500">
              All users can work simultaneously across desktop, laptop, and mobile devices without session conflicts.
            </p>
          </div>
          <button type="button" onClick={() => void handleRefresh()} className={btnSecondary} disabled={refreshing}>
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} /> Refresh
          </button>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-600">
              <tr>
                <th className="px-4 py-2.5">Username</th>
                <th className="px-4 py-2.5">Role</th>
                <th className="px-4 py-2.5">Device / Browser</th>
                <th className="px-4 py-2.5">IP Address</th>
                <th className="px-4 py-2.5">Login Time</th>
                <th className="px-4 py-2.5">Last Active</th>
                <th className="px-4 py-2.5 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {activeSessions.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-6 text-center text-slate-400">
                    No active sessions recorded yet.
                  </td>
                </tr>
              ) : (
                activeSessions.map((s) => (
                  <tr key={s.sessionId}>
                    <td className="px-4 py-2.5 font-mono font-semibold text-[#0F223D]">{s.username}</td>
                    <td className="px-4 py-2.5 text-slate-600">{s.userRole}</td>
                    <td className="px-4 py-2.5 text-slate-700">{s.deviceInfo || '—'}</td>
                    <td className="px-4 py-2.5 font-mono text-slate-500">{s.ipAddress || '—'}</td>
                    <td className="px-4 py-2.5 text-slate-600">{fmtTime(s.loginAt)}</td>
                    <td className="px-4 py-2.5 text-slate-600">{fmtTime(s.lastActivityAt)}</td>
                    <td className="px-4 py-2.5 text-right">
                      <button
                        type="button"
                        disabled={busyId === s.sessionId}
                        onClick={() => void handleRevoke(s.sessionId, s.username)}
                        className="inline-flex items-center gap-1 rounded border border-rose-300 bg-rose-50 px-2.5 py-1 text-[11px] font-medium text-rose-700 hover:bg-rose-100"
                      >
                        <LogOut className="h-3 w-3" /> Force Sign-Out
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Complete Login / Logout History */}
      <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-4 py-3">
          <div className="flex items-center gap-2">
            <Clock className="h-4 w-4 text-slate-500" />
            <h3 className="text-sm font-semibold text-[#0F223D]">Login & Logout History</h3>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              placeholder="Search user, role, device, IP..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className={`${inputClass} w-56`}
            />
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className={`${selectClass} w-36`}
            >
              <option value="All">All Statuses</option>
              <option value="Active">Active</option>
              <option value="Logged Out">Logged Out</option>
              <option value="Revoked">Revoked</option>
              <option value="Expired">Expired</option>
            </select>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-600">
              <tr>
                <th className="px-4 py-2.5">Username</th>
                <th className="px-4 py-2.5">Role</th>
                <th className="px-4 py-2.5">Device / IP</th>
                <th className="px-4 py-2.5">Login Time</th>
                <th className="px-4 py-2.5">Logout Time</th>
                <th className="px-4 py-2.5">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredHistory.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-6 text-center text-slate-400">
                    No matching login history entries.
                  </td>
                </tr>
              ) : (
                filteredHistory.map((s) => (
                  <tr key={s.id}>
                    <td className="px-4 py-2 font-mono font-medium text-[#0F223D]">{s.username}</td>
                    <td className="px-4 py-2 text-slate-600">{s.userRole}</td>
                    <td className="px-4 py-2 text-slate-600">
                      {s.deviceInfo || '—'}{' '}
                      {s.ipAddress ? <span className="font-mono text-[11px] text-slate-400">· {s.ipAddress}</span> : ''}
                    </td>
                    <td className="px-4 py-2 text-slate-600">{fmtTime(s.loginAt)}</td>
                    <td className="px-4 py-2 text-slate-600">{fmtTime(s.logoutAt)}</td>
                    <td className="px-4 py-2">
                      <span className={`rounded border px-2 py-0.5 text-[11px] font-medium ${sessionStatusBadge(s.status)}`}>
                        {s.status}
                      </span>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

// ================= PER-USER MODULE PERMISSIONS MODAL =================
export function AdminUserPermissionsModal({
  userId,
  username,
  role,
  onClose,
  onChanged,
}: {
  userId: number;
  username: string;
  role: string;
  onClose: () => void;
  onChanged: () => void;
}) {
  const [modules, setModules] = useState<UserPermMatrixRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [savingKey, setSavingKey] = useState<string | null>(null);
  const [error, setError] = useState('');

  const loadPerms = async () => {
    setLoading(true);
    setError('');
    try {
      const resp = await authFetch(`/api/admin/users/${userId}/permissions`);
      const json = await resp.json();
      if (!resp.ok) {
        setError(json.error || 'Failed to load user permissions.');
        return;
      }
      setModules(json.modules ?? []);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadPerms();
  }, [userId]);

  const toggleFlag = async (
    mod: UserPermMatrixRow,
    field: 'canView' | 'canCreate' | 'canEdit' | 'canApprove' | 'canDelete' | 'canExport',
  ) => {
    setSavingKey(mod.moduleKey);
    setError('');
    try {
      const next = {
        moduleKey: mod.moduleKey,
        canView: mod.canView,
        canCreate: mod.canCreate,
        canEdit: mod.canEdit,
        canApprove: mod.canApprove,
        canDelete: mod.canDelete,
        canExport: mod.canExport,
        [field]: !mod[field],
      };
      const resp = await authFetch(`/api/admin/users/${userId}/permissions`, {
        method: 'PUT',
        body: JSON.stringify(next),
      });
      if (!resp.ok) {
        const json = await resp.json().catch(() => ({}));
        setError(json.error || 'Failed to update permission.');
        return;
      }
      setModules((prev) =>
        prev.map((m) => (m.moduleKey === mod.moduleKey ? { ...m, ...next, isOverridden: true } : m)),
      );
      onChanged();
    } finally {
      setSavingKey(null);
    }
  };

  const resetModule = async (moduleKey?: string) => {
    setSavingKey(moduleKey || '__all__');
    try {
      const qs = moduleKey ? `?moduleKey=${encodeURIComponent(moduleKey)}` : '';
      const resp = await authFetch(`/api/admin/users/${userId}/permissions${qs}`, {
        method: 'DELETE',
      });
      if (resp.ok) {
        await loadPerms();
        onChanged();
      }
    } finally {
      setSavingKey(null);
    }
  };

  const fields: Array<{ key: 'canView' | 'canCreate' | 'canEdit' | 'canApprove' | 'canDelete' | 'canExport'; label: string }> = [
    { key: 'canView', label: 'View' },
    { key: 'canCreate', label: 'Create' },
    { key: 'canEdit', label: 'Edit' },
    { key: 'canApprove', label: 'Approve' },
    { key: 'canDelete', label: 'Delete' },
    { key: 'canExport', label: 'Export' },
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
      <div className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-lg border border-slate-200 bg-white shadow-xl">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <ShieldCheck className="h-5 w-5 text-[#0F766E]" />
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                Individual Module Permissions — <span className="font-mono">{username}</span>
              </h3>
              <p className="text-xs text-slate-500">
                Base role: <strong>{role}</strong>. Custom toggles override the role default strictly for this user.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={savingKey !== null}
              onClick={() => void resetModule()}
              className={btnSecondary}
            >
              <RotateCcw className="h-3.5 w-3.5" /> Reset All to Role Default
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              aria-label="Close"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {error && (
          <div className="mx-5 mt-3 rounded border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
            {error}
          </div>
        )}

        <div className="flex-1 overflow-y-auto p-4">
          {loading ? (
            <div className="flex items-center justify-center gap-2 py-12 text-xs text-slate-500">
              <Loader2 className="h-4 w-4 animate-spin text-[#0F766E]" /> Loading module permissions...
            </div>
          ) : (
            <div className="overflow-x-auto rounded border border-slate-200">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-600">
                  <tr>
                    <th className="px-3 py-2.5">ERP Module</th>
                    {fields.map((f) => (
                      <th key={f.key} className="px-2 py-2.5 text-center">{f.label}</th>
                    ))}
                    <th className="px-3 py-2.5 text-right">Source</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {modules.map((m) => (
                    <tr key={m.moduleKey} className={m.isOverridden ? 'bg-teal-50/40' : ''}>
                      <td className="px-3 py-2 font-medium text-slate-800">{m.label}</td>
                      {fields.map((f) => (
                        <td key={f.key} className="px-2 py-2 text-center">
                          <input
                            type="checkbox"
                            checked={m[f.key]}
                            disabled={savingKey === m.moduleKey || role === 'Managing Director'}
                            onChange={() => void toggleFlag(m, f.key)}
                            className="h-4 w-4 cursor-pointer rounded border-slate-300 text-[#0F766E]"
                          />
                        </td>
                      ))}
                      <td className="px-3 py-2 text-right whitespace-nowrap">
                        {m.isOverridden ? (
                          <button
                            type="button"
                            onClick={() => void resetModule(m.moduleKey)}
                            className="rounded border border-teal-300 bg-white px-2 py-0.5 text-[11px] font-medium text-teal-700 hover:bg-teal-50"
                          >
                            Custom · Reset
                          </button>
                        ) : (
                          <span className="text-[11px] text-slate-400">Role Default</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
        <div className="flex justify-end border-t border-slate-200 px-5 py-3">
          <button type="button" onClick={onClose} className={btnPrimary}>Done</button>
        </div>
      </div>
    </div>
  );
}

// ================= GENERATE 50 USERS MODAL =================
export function Generate50UsersModal({
  currentCount,
  onClose,
  onGenerated,
}: {
  currentCount: number;
  onClose: () => void;
  onGenerated: (creds: Array<{ username: string; password: string; fullName: string; email: string; role: string; department: string }>, message: string) => void;
}) {
  const [count, setCount] = useState(50);
  const [mode, setMode] = useState<'topup' | 'create'>(currentCount > 1 && currentCount < 50 ? 'topup' : 'create');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const resp = await authFetch('/api/admin/users/generate-50', {
        method: 'POST',
        body: JSON.stringify({ count, mode }),
      });
      const json = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        setError(json.error || 'Failed to generate user accounts.');
        return;
      }
      const list = Array.isArray(json.credentials) ? json.credentials : [];
      if (list.length === 0) {
        onGenerated([], json.message || `Workspace already has ${json.totalUsers} users.`);
        onClose();
        return;
      }
      onGenerated(
        list,
        `Generated ${list.length} unique user accounts (Total now: ${json.totalUsers}). Download the CSV immediately — passwords are shown only once.`,
      );
      onClose();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
      <div className="w-full max-w-lg rounded-lg border border-slate-200 bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
          <div className="flex items-center gap-2">
            <Users className="h-5 w-5 text-[#0F766E]" />
            <h3 className="text-sm font-semibold text-slate-900">Generate Unique ERP Users (50–200 Scale)</h3>
          </div>
          <button type="button" onClick={onClose} className="rounded p-1 text-slate-400 hover:bg-slate-100">
            <X className="h-4 w-4" />
          </button>
        </div>
        <form onSubmit={(e) => void handleGenerate(e)} className="space-y-4 p-5">
          <div className="rounded border border-teal-200 bg-teal-50 p-3 text-xs text-teal-900">
            Creates unique login IDs across Merchandising, Purchase, Fabric, Stores, Trims, Sampling, Production, Cutting, Printing, Embroidery, Sewing, Finishing, Quality, Dispatch, Accounts, HR, and GM — each with an individual encrypted temporary password and forced change on first login.
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <FormField label="Target Number of Users (1–200)">
              <input
                type="number"
                min={1}
                max={200}
                value={count}
                onChange={(e) => setCount(Math.min(200, Math.max(1, Number(e.target.value) || 50)))}
                className={inputClass}
              />
            </FormField>
            <FormField label="Generation Mode">
              <select
                value={mode}
                onChange={(e) => setMode(e.target.value as 'topup' | 'create')}
                className={selectClass}
              >
                <option value="topup">Top-up to reach target (current: {currentCount})</option>
                <option value="create">Create {count} additional new accounts</option>
              </select>
            </FormField>
          </div>

          {error && (
            <div className="rounded border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
              {error}
            </div>
          )}

          <div className="flex justify-end gap-2 border-t border-slate-200 pt-3">
            <button type="button" onClick={onClose} className={btnSecondary}>Cancel</button>
            <button type="submit" disabled={busy} className={btnTeal}>
              {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <KeyRound className="h-3.5 w-3.5" />}
              {busy ? 'Generating...' : 'Generate Accounts & Passwords'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

// ================= CHANGE PASSWORD MODAL (First-Login Temp Password & Self-Service) =================
export function ChangePasswordModal({
  mandatory,
  username,
  onSuccess,
  onClose,
}: {
  mandatory: boolean;
  username: string;
  onSuccess: () => void;
  onClose?: () => void;
}) {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (newPassword.length < 6) {
      setError('New password must be at least 6 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('New passwords do not match.');
      return;
    }
    setBusy(true);
    try {
      const resp = await authFetch('/api/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      const json = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        setError(json.error || 'Failed to update password.');
        return;
      }
      if (json.token) {
        setLocalSessionToken(json.token);
      }
      onSuccess();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/60 p-4">
      <div className="w-full max-w-md rounded-lg border border-slate-200 bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
          <div className="flex items-center gap-2">
            <Lock className="h-4 w-4 text-[#0F766E]" />
            <h3 className="text-sm font-semibold text-slate-900">
              {mandatory ? 'Set Your Personal Password' : 'Change Password'}
            </h3>
          </div>
          {!mandatory && onClose && (
            <button type="button" onClick={onClose} className="rounded p-1 text-slate-400 hover:bg-slate-100">
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3.5 p-5">
          {mandatory && (
            <div className="rounded border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
              Welcome <strong className="font-mono">{username}</strong>. You signed in with a temporary password. Please choose a new personal password to continue.
            </div>
          )}
          <FormField label="Current / Temporary Password" required>
            <input
              type="password"
              required
              autoComplete="current-password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              className={inputClass}
            />
          </FormField>
          <FormField label="New Password (min 6 characters)" required>
            <input
              type="password"
              required
              minLength={6}
              autoComplete="new-password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className={inputClass}
            />
          </FormField>
          <FormField label="Confirm New Password" required>
            <input
              type="password"
              required
              minLength={6}
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              className={inputClass}
            />
          </FormField>
          {error && (
            <div className="rounded border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
              {error}
            </div>
          )}
          <div className="flex justify-end gap-2 border-t border-slate-200 pt-3">
            {!mandatory && onClose && (
              <button type="button" onClick={onClose} className={btnSecondary}>Cancel</button>
            )}
            <button type="submit" disabled={busy} className={btnPrimary}>
              {busy ? 'Updating...' : 'Update Password'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

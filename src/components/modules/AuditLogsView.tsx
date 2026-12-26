import { useEffect, useMemo, useState } from 'react';
import { FileDown, Loader2, RefreshCw, ShieldAlert } from 'lucide-react';
import { authFetch } from '../../lib/firebase.ts';
import { exportToCsv } from '../../lib/export-utils.ts';
import {
  EmptyState,
  KpiCard,
  PageHeader,
  btnSecondary,
  inputClass,
  selectClass,
} from '../ui/Primitives.tsx';

interface AuditRow {
  id: number;
  userEmail: string;
  userRole: string;
  module: string;
  action: string;
  entityType: string;
  entityId: string;
  details: string;
  createdAt: string;
}

function formatIst(iso: string): string {
  try {
    return new Date(iso).toLocaleString('en-IN', {
      timeZone: 'Asia/Kolkata',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: true,
    });
  } catch {
    return iso;
  }
}

export function AuditLogsView() {
  const [rows, setRows] = useState<AuditRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [moduleFilter, setModuleFilter] = useState('all');
  const [actionFilter, setActionFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');

  async function load() {
    setLoading(true);
    setError('');
    try {
      const qs = new URLSearchParams();
      if (moduleFilter !== 'all') qs.set('module', moduleFilter);
      if (actionFilter !== 'all') qs.set('action', actionFilter);
      if (search.trim()) qs.set('search', search.trim());
      if (fromDate) qs.set('from', fromDate);
      if (toDate) qs.set('to', toDate);
      const res = await authFetch(`/api/audit-logs?${qs.toString()}`);
      const json = await res.json().catch(() => []);
      if (!res.ok) {
        setError((json as { error?: string }).error || 'Failed to load audit logs.');
        return;
      }
      setRows(Array.isArray(json) ? json : []);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, [moduleFilter, actionFilter, fromDate, toDate]);

  const modules = useMemo(
    () => Array.from(new Set(rows.map((r) => r.module))).sort(),
    [rows],
  );
  const creates = rows.filter((r) => r.action.includes('CREATE') || r.action.includes('INWARD')).length;
  const approvals = rows.filter((r) => r.action.includes('APPROVE') || r.action.includes('LOCK')).length;
  const deletes = rows.filter((r) => r.action.includes('DELETE') || r.action.includes('REJECT')).length;

  return (
    <div className="space-y-5">
      <PageHeader
        title="System Audit Logs"
        subtitle="Immutable record of who created, edited, approved, exported, or deleted transactions (timestamps shown in IST)."
        actions={
          <>
            <button
              type="button"
              disabled={!rows.length}
              onClick={() =>
                exportToCsv(
                  'ayngaran-audit-logs.csv',
                  rows.map((r) => ({
                    id: r.id,
                    timestampIST: formatIst(r.createdAt),
                    userEmail: r.userEmail,
                    role: r.userRole,
                    module: r.module,
                    action: r.action,
                    entity: `${r.entityType}:${r.entityId}`,
                    details: r.details,
                  })),
                )
              }
              className={btnSecondary}
            >
              <FileDown className="w-3.5 h-3.5" /> Export CSV
            </button>
            <button type="button" onClick={() => void load()} className={btnSecondary}>
              <RefreshCw className="w-3.5 h-3.5" /> Refresh
            </button>
          </>
        }
      />

      {error && <div className="p-3 rounded-md bg-rose-50 border border-rose-200 text-xs text-rose-800">{error}</div>}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <KpiCard label="Log Entries" value={rows.length} subtext="Up to latest 500" />
        <KpiCard label="Creates / Inwards" value={creates} subtext="New transactions" tone="teal" />
        <KpiCard label="Approvals / Locks" value={approvals} subtext="Authorisations" />
        <KpiCard label="Deletes / Rejections" value={deletes} subtext="Controlled removals" tone={deletes > 0 ? 'rose' : 'default'} />
      </div>

      <div className="bg-white border border-slate-200 rounded-lg p-3.5 grid sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
        <input
          className={inputClass}
          placeholder="Search user, entity, details..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && void load()}
        />
        <select className={selectClass} value={moduleFilter} onChange={(e) => setModuleFilter(e.target.value)}>
          <option value="all">All Modules</option>
          {['commercial', 'buyers', 'suppliers', 'orders', 'costing', 'purchasing', 'inventory', 'jobwork', 'production', 'qr', 'quality', 'shipments', 'accounts', 'hr', 'reports', 'masters', 'admin', 'auth', 'alerts', 'tna', 'ocr'].map((m) => (
            <option key={m} value={m}>{m}</option>
          ))}
          {modules.filter((m) => !['commercial', 'buyers', 'suppliers', 'orders', 'costing', 'purchasing', 'inventory', 'jobwork', 'production', 'qr', 'quality', 'shipments', 'accounts', 'hr', 'reports', 'masters', 'admin', 'auth', 'alerts', 'tna', 'ocr'].includes(m)).map((m) => (
            <option key={m} value={m}>{m}</option>
          ))}
        </select>
        <select className={selectClass} value={actionFilter} onChange={(e) => setActionFilter(e.target.value)}>
          <option value="all">All Actions</option>
          <option value="CREATE">CREATE</option>
          <option value="UPDATE">UPDATE</option>
          <option value="APPROVE">APPROVE</option>
          <option value="DELETE">DELETE</option>
          <option value="EXPORT">EXPORT</option>
          <option value="LOGIN">LOGIN</option>
          <option value="GRN">GRN</option>
          <option value="SCAN">SCAN</option>
          <option value="REVISE">REVISE</option>
        </select>
        <input type="date" className={inputClass} value={fromDate} onChange={(e) => setFromDate(e.target.value)} />
        <input type="date" className={inputClass} value={toDate} onChange={(e) => setToDate(e.target.value)} />
      </div>

      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-xs text-slate-500"><Loader2 className="w-4 h-4 animate-spin inline mr-2" />Loading audit trail...</div>
        ) : rows.length === 0 ? (
          <EmptyState
            title="No audit records match these filters"
            description="Try clearing your search or widening the date range."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-xs font-medium text-slate-500 border-b border-slate-200">
                <tr>
                  <th className="px-4 py-2.5 text-left">Timestamp (IST)</th>
                  <th className="px-4 py-2.5 text-left">User / Role</th>
                  <th className="px-4 py-2.5 text-left">Module</th>
                  <th className="px-4 py-2.5 text-left">Action</th>
                  <th className="px-4 py-2.5 text-left">Entity</th>
                  <th className="px-4 py-2.5 text-left">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((r) => (
                  <tr key={r.id}>
                    <td className="px-4 py-2.5 font-mono text-[11px] text-slate-600 whitespace-nowrap">{formatIst(r.createdAt)}</td>
                    <td className="px-4 py-2.5 text-xs">
                      <div className="font-medium text-slate-800">{r.userEmail || 'system'}</div>
                      <div className="text-[11px] text-slate-500">{r.userRole || '—'}</div>
                    </td>
                    <td className="px-4 py-2.5 font-mono text-[11px] text-[#0F223D] font-medium">{r.module}</td>
                    <td className="px-4 py-2.5 font-mono text-[11px] font-semibold text-[#0F766E]">{r.action}</td>
                    <td className="px-4 py-2.5 font-mono text-[11px] text-slate-600">{r.entityType}{r.entityId ? ` #${r.entityId}` : ''}</td>
                    <td className="px-4 py-2.5 text-xs text-slate-700 max-w-[340px] truncate" title={r.details}>{r.details || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

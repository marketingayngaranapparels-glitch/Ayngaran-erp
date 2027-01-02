import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  BellRing,
  CheckCircle2,
  Clock,
  ExternalLink,
  KeyRound,
  Loader2,
  Mail,
  MessageSquare,
  RefreshCw,
  Save,
  Send,
  Settings,
} from 'lucide-react';
import { authFetch } from '../../lib/firebase.ts';
import {
  FormField,
  Modal,
  btnPrimary,
  btnSecondary,
  btnTeal,
  inputClass,
} from '../ui/Primitives.tsx';

const TNA_DEPARTMENTS = [
  'Merchandising',
  'Fabric',
  'Purchasing',
  'Quality',
  'Production',
  'Dispatch',
] as const;

interface DeptManagerContact {
  name: string;
  phone: string;
  email: string;
}

interface TnaDelaySettings {
  id: number | null;
  enabled: boolean;
  enableWhatsApp: boolean;
  enableEmail: boolean;
  repeatIntervalHours: number;
  triggerOnDelayedStatus: boolean;
  alsoNotifyDefaultManager: boolean;
  defaultManagerName: string;
  defaultManagerPhone: string;
  defaultManagerEmail: string;
  deptManagers: Record<string, DeptManagerContact>;
  lastSweepAt: string;
  updatedBy: string;
  updatedAt: string | null;
}

interface CommsReadiness {
  whatsAppConfigured: boolean;
  emailConfigured: boolean;
  senderEmail: string;
  smtpHost: string;
}

interface ApiSettingsForm {
  wabaId: string;
  phoneNumberId: string;
  whatsappAccessToken: string;
  hasWhatsAppAccessToken: boolean;
  smtpHost: string;
  smtpPort: number;
  smtpSecure: boolean;
  smtpUser: string;
  senderEmail: string;
  senderName: string;
  smtpPass: string;
  hasSmtpPass: boolean;
  enabledEvents?: Record<string, boolean>;
}

interface DelayedTnaItem {
  id: number;
  orderId: number;
  orderNo: string;
  buyerName: string;
  buyerPoNumber: string;
  styleNumber: string;
  poNumber: string;
  supplierName: string;
  milestone: string;
  department: string;
  responsibleName: string;
  plannedEnd: string;
  status: string;
  daysDelayed: number;
  delayReason: string;
  managerName: string;
  managerPhone: string;
  managerEmail: string;
  contactSource: string;
  escalationName: string;
  escalationPhone: string;
  escalationEmail: string;
  lastAlertAt: string;
  lastAlertStatus: string;
  lastAlertChannel: string;
  waDigits?: string;
  waAlertText?: string;
  emailAlertSubject?: string;
  emailAlertBody?: string;
}

interface TnaDelayLog {
  id: number;
  sourceId?: number | null;
  taskCode: string;
  taskTitle: string;
  department: string;
  channel: string;
  recipientName: string;
  recipientContact: string;
  subject?: string;
  messageBody?: string;
  deliveryStatus: string;
  errorReason: string;
  sentBy: string;
  sentAt: string;
}

function emptySettings(): TnaDelaySettings {
  const deptManagers: Record<string, DeptManagerContact> = {};
  for (const d of TNA_DEPARTMENTS) deptManagers[d] = { name: '', phone: '', email: '' };
  return {
    id: null,
    enabled: false,
    enableWhatsApp: true,
    enableEmail: true,
    repeatIntervalHours: 24,
    triggerOnDelayedStatus: true,
    alsoNotifyDefaultManager: true,
    defaultManagerName: '',
    defaultManagerPhone: '',
    defaultManagerEmail: '',
    deptManagers,
    lastSweepAt: '',
    updatedBy: '',
    updatedAt: null,
  };
}

function emptyApiForm(): ApiSettingsForm {
  return {
    wabaId: '',
    phoneNumberId: '',
    whatsappAccessToken: '',
    hasWhatsAppAccessToken: false,
    smtpHost: 'smtp.gmail.com',
    smtpPort: 587,
    smtpSecure: false,
    smtpUser: 'marketing.ayngaranapparels@gmail.com',
    senderEmail: 'marketing.ayngaranapparels@gmail.com',
    senderName: 'Ayngaran Apparels Management',
    smtpPass: '',
    hasSmtpPass: false,
  };
}

function buildWaUrl(digits: string, text: string): string {
  const clean = String(digits || '').replace(/[^\d]/g, '');
  if (clean.length < 10) return '';
  return `https://wa.me/${clean}?text=${encodeURIComponent(text || '')}`;
}

function buildMailtoUrl(email: string, subject: string, body: string): string {
  const clean = String(email || '').trim();
  if (!clean || !clean.includes('@')) return '';
  return `mailto:${encodeURIComponent(clean)}?subject=${encodeURIComponent(subject || '')}&body=${encodeURIComponent(body || '')}`;
}

export function TnaDelayAlertsModal({
  open,
  initialTab = 'delayed',
  canEdit,
  onClose,
  onChanged,
}: {
  open: boolean;
  initialTab?: 'delayed' | 'setup' | 'api' | 'history';
  canEdit: boolean;
  onClose: () => void;
  onChanged?: (delayedCount: number) => void;
}) {
  const [tab, setTab] = useState<'delayed' | 'setup' | 'api' | 'history'>(initialTab);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savingApi, setSavingApi] = useState(false);
  const [testingChannel, setTestingChannel] = useState<'WhatsApp' | 'Email' | null>(null);
  const [sendingAll, setSendingAll] = useState(false);
  const [sendingId, setSendingId] = useState<number | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [settings, setSettings] = useState<TnaDelaySettings>(emptySettings());
  const [readiness, setReadiness] = useState<CommsReadiness>({
    whatsAppConfigured: false,
    emailConfigured: false,
    senderEmail: '',
    smtpHost: '',
  });
  const [apiForm, setApiForm] = useState<ApiSettingsForm>(emptyApiForm());
  const [canEditApi, setCanEditApi] = useState(false);
  const [testWaPhone, setTestWaPhone] = useState('');
  const [testEmail, setTestEmail] = useState('');

  const [delayed, setDelayed] = useState<DelayedTnaItem[]>([]);
  const [logs, setLogs] = useState<TnaDelayLog[]>([]);

  useEffect(() => {
    if (open) setTab(initialTab);
  }, [open, initialTab]);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [settingsRes, delayedRes, logsRes, apiRes] = await Promise.all([
        authFetch('/api/tna/delay-alerts/settings'),
        authFetch('/api/tna/delay-alerts/delayed'),
        authFetch('/api/tna/delay-alerts/logs'),
        authFetch('/api/comms/settings'),
      ]);
      if (settingsRes.ok) {
        const sj = await settingsRes.json();
        if (sj.settings) {
          setSettings(sj.settings);
          setTestWaPhone((p) => p || sj.settings.defaultManagerPhone || '');
          setTestEmail((e) => e || sj.settings.defaultManagerEmail || '');
        }
        if (sj.readiness) setReadiness(sj.readiness);
      }
      if (delayedRes.ok) {
        const dj = await delayedRes.json();
        const items = (dj.items ?? []) as DelayedTnaItem[];
        setDelayed(items);
        onChanged?.(items.length);
      }
      if (logsRes.ok) {
        const lj = await logsRes.json();
        setLogs((lj.logs ?? []) as TnaDelayLog[]);
      }
      if (apiRes.ok) {
        const aj = await apiRes.json();
        setCanEditApi(Boolean(aj.canEditSettings));
        if (aj.settings) {
          const s = aj.settings;
          setApiForm({
            wabaId: s.wabaId || '',
            phoneNumberId: s.phoneNumberId || '',
            whatsappAccessToken: '',
            hasWhatsAppAccessToken: Boolean(s.hasWhatsAppAccessToken),
            smtpHost: s.smtpHost || 'smtp.gmail.com',
            smtpPort: Number(s.smtpPort || 587),
            smtpSecure: Boolean(s.smtpSecure),
            smtpUser: s.smtpUser || 'marketing.ayngaranapparels@gmail.com',
            senderEmail: s.senderEmail || 'marketing.ayngaranapparels@gmail.com',
            senderName: s.senderName || 'Ayngaran Apparels Management',
            smtpPass: '',
            hasSmtpPass: Boolean(s.hasSmtpPass),
            enabledEvents: s.enabledEvents,
          });
        }
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load T&A delay alerts.');
    } finally {
      setLoading(false);
    }
  }, [onChanged]);

  useEffect(() => {
    if (open) {
      setNotice('');
      setError('');
      void loadAll();
    }
  }, [open, loadAll]);

  async function handleSaveSettings(e: React.FormEvent) {
    e.preventDefault();
    if (!canEdit) return;
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const res = await authFetch('/api/tna/delay-alerts/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(settings),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Failed to save T&A delay alert settings.');
      if (data.settings) setSettings(data.settings);
      setNotice('T&A Delay Alert settings saved (applies strictly to T&A milestones only).');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save settings.');
    } finally {
      setSaving(false);
    }
  }

  async function handleSaveApiCredentials(e: React.FormEvent) {
    e.preventDefault();
    if (!canEditApi) return;
    setSavingApi(true);
    setError('');
    setNotice('');
    try {
      const res = await authFetch('/api/comms/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          wabaId: apiForm.wabaId,
          phoneNumberId: apiForm.phoneNumberId,
          whatsappAccessToken: apiForm.whatsappAccessToken,
          smtpHost: apiForm.smtpHost,
          smtpPort: Number(apiForm.smtpPort || 587),
          smtpSecure: apiForm.smtpSecure,
          smtpUser: apiForm.smtpUser,
          senderEmail: apiForm.senderEmail,
          senderName: apiForm.senderName,
          smtpPass: apiForm.smtpPass,
          ...(apiForm.enabledEvents ? { enabledEvents: apiForm.enabledEvents } : {}),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Failed to save API credentials.');
      setApiForm((prev) => ({ ...prev, whatsappAccessToken: '', smtpPass: '' }));
      setNotice('WhatsApp / Email API credentials saved securely. Use the Test buttons below to verify live sending.');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save API credentials.');
    } finally {
      setSavingApi(false);
    }
  }

  async function handleTestChannel(channel: 'WhatsApp' | 'Email') {
    const recipient = (channel === 'WhatsApp' ? testWaPhone : testEmail).trim();
    if (!recipient) {
      setError(`Enter a test ${channel === 'WhatsApp' ? 'WhatsApp mobile number' : 'email address'} first.`);
      return;
    }
    setTestingChannel(channel);
    setError('');
    setNotice('');
    try {
      const res = await authFetch('/api/comms/settings/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ channel, recipient }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.ok) {
        setNotice(data.message || `${channel} test sent successfully!`);
      } else {
        setError(data.message || data.error || `${channel} test failed.`);
      }
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : `${channel} test failed.`);
    } finally {
      setTestingChannel(null);
    }
  }

  async function handleSendOne(item: DelayedTnaItem) {
    if (!canEdit) return;
    setSendingId(item.id);
    setError('');
    setNotice('');
    try {
      const res = await authFetch(`/api/tna/delay-alerts/send/${item.id}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ force: true }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Failed to send delay alert.');
      if (data.missingContact) {
        setError(
          `No WhatsApp number or Email configured for "${item.milestone}" (${item.department}). Add it in Manager Setup first.`,
        );
      } else if (data.sentCount > 0 && data.failedCount === 0) {
        setNotice(`Delay alert sent (${data.sentCount} message(s)) for "${item.milestone}".`);
      } else if (data.sentCount > 0 && data.failedCount > 0) {
        setNotice(`Sent ${data.sentCount}, failed ${data.failedCount} for "${item.milestone}". Check Alert History.`);
      } else {
        const firstErr = data.details?.find((d: { error?: string }) => d.error)?.error;
        setError(firstErr || `Alert failed for "${item.milestone}". Check Alert History & API Setup.`);
      }
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to send alert.');
    } finally {
      setSendingId(null);
    }
  }

  async function handleSendAll() {
    if (!canEdit) return;
    setSendingAll(true);
    setError('');
    setNotice('');
    try {
      const res = await authFetch('/api/tna/delay-alerts/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ force: true }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Failed to run T&A delay alerts.');
      const msg = `Processed ${data.checkedDelayed} delayed T&A milestone(s): ${data.sentCount} sent, ${data.failedCount} failed, ${data.missingContactCount} missing manager contact.`;
      if (data.sentCount > 0) {
        setNotice(msg);
      } else {
        setError(msg);
      }
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to run delay alerts.');
    } finally {
      setSendingAll(false);
    }
  }

  function updateDept(dept: string, field: keyof DeptManagerContact, value: string) {
    setSettings((prev) => ({
      ...prev,
      deptManagers: {
        ...prev.deptManagers,
        [dept]: {
          ...(prev.deptManagers[dept] ?? { name: '', phone: '', email: '' }),
          [field]: value,
        },
      },
    }));
  }

  const missingAnyApi = !readiness.whatsAppConfigured || !readiness.emailConfigured;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="T&A Delay Alerts — WhatsApp & Email (T&A Only)"
      maxWidth="max-w-5xl"
    >
      <div className="space-y-4">
        {/* Readiness & Scope Strip */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="font-semibold text-[#0F223D]">Scope: T&amp;A Only</span>
            <button
              type="button"
              onClick={() => setTab('api')}
              className={`inline-flex items-center gap-1 rounded px-2 py-0.5 font-medium cursor-pointer ${
                readiness.whatsAppConfigured
                  ? 'bg-emerald-100 text-emerald-800'
                  : 'bg-amber-100 text-amber-800 hover:bg-amber-200'
              }`}
            >
              <MessageSquare className="h-3 w-3" />
              WhatsApp: {readiness.whatsAppConfigured ? 'Ready' : 'API Not Configured'}
            </button>
            <button
              type="button"
              onClick={() => setTab('api')}
              className={`inline-flex items-center gap-1 rounded px-2 py-0.5 font-medium cursor-pointer ${
                readiness.emailConfigured
                  ? 'bg-emerald-100 text-emerald-800'
                  : 'bg-amber-100 text-amber-800 hover:bg-amber-200'
              }`}
            >
              <Mail className="h-3 w-3" />
              Email: {readiness.emailConfigured ? 'Ready' : 'SMTP Password Missing'}
            </button>
            <span
              className={`inline-flex items-center gap-1 rounded px-2 py-0.5 font-medium ${
                settings.enabled ? 'bg-teal-100 text-teal-800' : 'bg-slate-200 text-slate-700'
              }`}
            >
              <Clock className="h-3 w-3" />
              Auto Sweep: {settings.enabled ? `ON (every ${settings.repeatIntervalHours}h)` : 'OFF'}
            </span>
          </div>
          <button
            type="button"
            onClick={() => void loadAll()}
            className="inline-flex items-center gap-1 text-slate-600 hover:text-[#0F223D] cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
          </button>
        </div>

        {missingAnyApi && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-900">
            <span>
              <strong>Automatic API sending is paused</strong> until you save your Gmail App Password and/or Meta WhatsApp API token.
              You can still send immediately via the one-click <strong>WA</strong> / <strong>Email</strong> buttons in <strong>Delayed Now</strong>.
            </span>
            {tab !== 'api' && (
              <button
                type="button"
                onClick={() => setTab('api')}
                className="inline-flex items-center gap-1 rounded bg-amber-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-amber-700 cursor-pointer shrink-0"
              >
                <KeyRound className="h-3 w-3" /> Configure API Keys
              </button>
            )}
          </div>
        )}

        {error && (
          <div className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
            {error}
          </div>
        )}
        {notice && (
          <div className="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
            {notice}
          </div>
        )}

        {/* Sub-tabs */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200">
          <div className="flex flex-wrap gap-1">
            {[
              { id: 'delayed' as const, label: `Delayed Now (${delayed.length})`, icon: AlertTriangle },
              { id: 'setup' as const, label: 'Manager Setup', icon: Settings },
              { id: 'api' as const, label: 'API Setup', icon: KeyRound },
              { id: 'history' as const, label: `Alert History (${logs.length})`, icon: BellRing },
            ].map((t) => {
              const Icon = t.icon;
              const active = tab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTab(t.id)}
                  className={`inline-flex items-center gap-1.5 border-b-2 px-3 py-2 text-xs font-semibold cursor-pointer ${
                    active
                      ? 'border-[#0F766E] text-[#0F223D]'
                      : 'border-transparent text-slate-500 hover:text-slate-800'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {t.label}
                </button>
              );
            })}
          </div>
          {tab === 'delayed' && canEdit && delayed.length > 0 && (
            <button
              type="button"
              disabled={sendingAll || (!readiness.whatsAppConfigured && !readiness.emailConfigured)}
              title={
                !readiness.whatsAppConfigured && !readiness.emailConfigured
                  ? 'Configure WhatsApp API or Gmail App Password in API Setup first'
                  : 'Send automatic alerts to all delayed T&A milestones'
              }
              onClick={() => void handleSendAll()}
              className="mb-1.5 inline-flex items-center gap-1.5 rounded-md bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-50 cursor-pointer"
            >
              {sendingAll ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
              Send Alerts to All Delayed ({delayed.length})
            </button>
          )}
        </div>

        {/* TAB 1: DELAYED NOW */}
        {tab === 'delayed' && (
          <div className="max-h-[420px] overflow-auto rounded-lg border border-slate-200">
            {loading ? (
              <div className="p-8 text-center text-xs text-slate-500">
                <Loader2 className="mx-auto mb-2 h-5 w-5 animate-spin text-[#0F766E]" /> Checking delayed T&amp;A milestones...
              </div>
            ) : delayed.length === 0 ? (
              <div className="p-8 text-center text-xs text-emerald-700">
                <CheckCircle2 className="mx-auto mb-2 h-6 w-6 text-emerald-600" />
                No delayed or overdue T&amp;A milestones right now. All schedules are on track.
              </div>
            ) : (
              <table className="w-full border-collapse text-left text-xs">
                <thead className="sticky top-0 bg-slate-50 text-slate-600 border-b border-slate-200">
                  <tr>
                    <th className="px-3 py-2 font-semibold">Order / Style</th>
                    <th className="px-3 py-2 font-semibold">Milestone &amp; Dept</th>
                    <th className="px-3 py-2 font-semibold">Planned / Delay</th>
                    <th className="px-3 py-2 font-semibold">Concerned Manager</th>
                    <th className="px-3 py-2 font-semibold">Last Alert</th>
                    <th className="px-3 py-2 text-right font-semibold">Send Alert</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {delayed.map((item) => {
                    const hasContact = Boolean(
                      item.managerPhone || item.managerEmail || item.escalationPhone || item.escalationEmail,
                    );
                    const waUrl = buildWaUrl(
                      item.waDigits || item.managerPhone || item.escalationPhone,
                      item.waAlertText ||
                        `URGENT T&A DELAY ALERT: ${item.orderNo} — ${item.milestone} (${item.department}) is overdue (Planned: ${item.plannedEnd}). Please update in ERP.`,
                    );
                    const mailUrl = buildMailtoUrl(
                      item.managerEmail || item.escalationEmail,
                      item.emailAlertSubject || `T&A DELAY ALERT – ${item.orderNo} – ${item.milestone}`,
                      item.emailAlertBody || '',
                    );
                    return (
                      <tr key={item.id} className="hover:bg-rose-50/40">
                        <td className="px-3 py-2 whitespace-nowrap">
                          <div className="font-semibold text-[#0F223D]">{item.orderNo || `ORD-${item.orderId}`}</div>
                          <div className="text-[11px] text-slate-500">{item.styleNumber || '—'}</div>
                          {item.buyerName && <div className="text-[10px] text-slate-400">{item.buyerName}</div>}
                        </td>
                        <td className="px-3 py-2">
                          <div className="font-medium text-slate-900">{item.milestone}</div>
                          <div className="text-[11px] text-slate-500">
                            {item.department}
                            {item.responsibleName ? ` · ${item.responsibleName}` : ''}
                          </div>
                        </td>
                        <td className="px-3 py-2 whitespace-nowrap">
                          <div className="font-mono text-slate-700">{item.plannedEnd || '—'}</div>
                          <span className="inline-block rounded bg-rose-100 px-1.5 py-0.5 text-[10px] font-semibold text-rose-700">
                            {item.daysDelayed > 0 ? `${item.daysDelayed}d overdue` : item.delayReason}
                          </span>
                        </td>
                        <td className="px-3 py-2">
                          <div className="font-medium text-slate-800">{item.managerName}</div>
                          <div className="text-[11px] text-slate-600">
                            WA: {item.managerPhone || <span className="text-amber-700">Missing</span>}
                          </div>
                          <div className="text-[11px] text-slate-600">
                            Email: {item.managerEmail || <span className="text-amber-700">Missing</span>}
                          </div>
                        </td>
                        <td className="px-3 py-2 whitespace-nowrap text-[11px]">
                          {item.lastAlertAt ? (
                            <>
                              <div className={item.lastAlertStatus === 'Failed' ? 'text-rose-700 font-medium' : 'text-emerald-700 font-medium'}>
                                {item.lastAlertChannel} · {item.lastAlertStatus}
                              </div>
                              <div className="text-slate-400">
                                {new Date(item.lastAlertAt).toLocaleString()}
                              </div>
                            </>
                          ) : (
                            <span className="text-slate-400">Never alerted</span>
                          )}
                        </td>
                        <td className="px-3 py-2 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            {waUrl && (
                              <a
                                href={waUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                title="Open pre-filled WhatsApp message now (works without API key)"
                                className="inline-flex items-center gap-1 rounded border border-emerald-200 bg-emerald-50 px-2 py-1 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-100"
                              >
                                <MessageSquare className="h-3 w-3" />
                                WA
                                <ExternalLink className="h-2.5 w-2.5 opacity-70" />
                              </a>
                            )}
                            {mailUrl && (
                              <a
                                href={mailUrl}
                                title="Open pre-filled Email draft now (works without SMTP password)"
                                className="inline-flex items-center gap-1 rounded border border-sky-200 bg-sky-50 px-2 py-1 text-[11px] font-semibold text-sky-700 hover:bg-sky-100"
                              >
                                <Mail className="h-3 w-3" />
                                Mail
                              </a>
                            )}
                            {canEdit && (
                              <button
                                type="button"
                                disabled={sendingId === item.id || !hasContact}
                                onClick={() => void handleSendOne(item)}
                                title={
                                  !readiness.whatsAppConfigured && !readiness.emailConfigured
                                    ? 'Configure API keys in API Setup tab for automatic sending'
                                    : 'Send automatic API alert (WhatsApp + Email)'
                                }
                                className="inline-flex items-center gap-1 rounded border border-rose-200 bg-rose-50 px-2 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-50 cursor-pointer"
                              >
                                {sendingId === item.id ? (
                                  <Loader2 className="h-3 w-3 animate-spin" />
                                ) : (
                                  <BellRing className="h-3 w-3" />
                                )}
                                Auto Send
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        )}

        {/* TAB 2: MANAGER SETUP */}
        {tab === 'setup' && (
          <form onSubmit={handleSaveSettings} className="space-y-4 max-h-[450px] overflow-auto pr-1">
            <div className="grid gap-3 rounded-lg border border-slate-200 bg-slate-50/70 p-3.5 sm:grid-cols-2">
              <label className="flex items-start gap-2 text-xs cursor-pointer">
                <input
                  type="checkbox"
                  disabled={!canEdit}
                  checked={settings.enabled}
                  onChange={(e) => setSettings((s) => ({ ...s, enabled: e.target.checked }))}
                  className="mt-0.5 rounded border-slate-300 text-[#0F766E]"
                />
                <span>
                  <strong className="block text-slate-900">Enable Automatic T&amp;A Delay Alerts</strong>
                  <span className="text-slate-500">Checks overdue T&amp;A milestones every 15 min (ignores general tasks).</span>
                </span>
              </label>

              <label className="flex items-start gap-2 text-xs cursor-pointer">
                <input
                  type="checkbox"
                  disabled={!canEdit}
                  checked={settings.triggerOnDelayedStatus}
                  onChange={(e) => setSettings((s) => ({ ...s, triggerOnDelayedStatus: e.target.checked }))}
                  className="mt-0.5 rounded border-slate-300 text-[#0F766E]"
                />
                <span>
                  <strong className="block text-slate-900">Instant Alert When Marked &quot;Delayed&quot;</strong>
                  <span className="text-slate-500">Sends alert right away when a milestone status is changed to Delayed.</span>
                </span>
              </label>

              <div className="flex flex-wrap items-center gap-4 text-xs">
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    disabled={!canEdit}
                    checked={settings.enableWhatsApp}
                    onChange={(e) => setSettings((s) => ({ ...s, enableWhatsApp: e.target.checked }))}
                    className="rounded border-slate-300 text-emerald-600"
                  />
                  <MessageSquare className="h-3.5 w-3.5 text-emerald-700" /> WhatsApp Alert
                </label>
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    disabled={!canEdit}
                    checked={settings.enableEmail}
                    onChange={(e) => setSettings((s) => ({ ...s, enableEmail: e.target.checked }))}
                    className="rounded border-slate-300 text-sky-600"
                  />
                  <Mail className="h-3.5 w-3.5 text-sky-700" /> Email Alert
                </label>
              </div>

              <div className="flex items-center gap-2 text-xs">
                <span className="text-slate-700 font-medium whitespace-nowrap">Repeat Interval (hours):</span>
                <input
                  type="number"
                  min={1}
                  max={168}
                  disabled={!canEdit}
                  value={settings.repeatIntervalHours}
                  onChange={(e) =>
                    setSettings((s) => ({
                      ...s,
                      repeatIntervalHours: Math.max(1, Math.min(168, Number(e.target.value) || 24)),
                    }))
                  }
                  className={`${inputClass} max-w-[90px]`}
                />
              </div>
            </div>

            <div className="rounded-lg border border-slate-200 p-3.5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h4 className="text-xs font-semibold text-[#0F223D]">Default / Overall T&amp;A Manager</h4>
                  <p className="text-[11px] text-slate-500">Used as fallback when a department has no contact, and optionally receives every delay alert.</p>
                </div>
                <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    disabled={!canEdit}
                    checked={settings.alsoNotifyDefaultManager}
                    onChange={(e) => setSettings((s) => ({ ...s, alsoNotifyDefaultManager: e.target.checked }))}
                    className="rounded border-slate-300 text-[#0F766E]"
                  />
                  Also notify on every delay
                </label>
              </div>
              <div className="grid gap-3 sm:grid-cols-3">
                <FormField label="Manager Name">
                  <input
                    disabled={!canEdit}
                    value={settings.defaultManagerName}
                    onChange={(e) => setSettings((s) => ({ ...s, defaultManagerName: e.target.value }))}
                    placeholder="e.g., Managing Director / T&A Head"
                    className={inputClass}
                  />
                </FormField>
                <FormField label="WhatsApp Mobile (with +91)">
                  <input
                    disabled={!canEdit}
                    value={settings.defaultManagerPhone}
                    onChange={(e) => setSettings((s) => ({ ...s, defaultManagerPhone: e.target.value }))}
                    placeholder="e.g., +9198XXXXXXXX"
                    className={inputClass}
                  />
                </FormField>
                <FormField label="Email Address">
                  <input
                    type="email"
                    disabled={!canEdit}
                    value={settings.defaultManagerEmail}
                    onChange={(e) => setSettings((s) => ({ ...s, defaultManagerEmail: e.target.value }))}
                    placeholder="e.g., marketing.ayngaranapparels@gmail.com"
                    className={inputClass}
                  />
                </FormField>
              </div>
            </div>

            <div className="rounded-lg border border-slate-200 overflow-hidden">
              <div className="bg-slate-50 border-b border-slate-200 px-3.5 py-2">
                <h4 className="text-xs font-semibold text-[#0F223D]">Department-wise T&amp;A Task Managers</h4>
                <p className="text-[11px] text-slate-500">Alerts for delayed milestones route automatically to the concerned department manager below.</p>
              </div>
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50/60 text-slate-600 border-b border-slate-100">
                  <tr>
                    <th className="px-3 py-2 font-semibold w-36">Department</th>
                    <th className="px-3 py-2 font-semibold">Manager Name</th>
                    <th className="px-3 py-2 font-semibold">WhatsApp Number</th>
                    <th className="px-3 py-2 font-semibold">Email ID</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {TNA_DEPARTMENTS.map((dept) => {
                    const c = settings.deptManagers[dept] ?? { name: '', phone: '', email: '' };
                    return (
                      <tr key={dept}>
                        <td className="px-3 py-2 font-medium text-slate-800">{dept}</td>
                        <td className="px-3 py-1.5">
                          <input
                            disabled={!canEdit}
                            value={c.name}
                            onChange={(e) => updateDept(dept, 'name', e.target.value)}
                            placeholder="Task Manager name"
                            className={`${inputClass} py-1.5 text-xs`}
                          />
                        </td>
                        <td className="px-3 py-1.5">
                          <input
                            disabled={!canEdit}
                            value={c.phone}
                            onChange={(e) => updateDept(dept, 'phone', e.target.value)}
                            placeholder="+91XXXXXXXXXX"
                            className={`${inputClass} py-1.5 text-xs`}
                          />
                        </td>
                        <td className="px-3 py-1.5">
                          <input
                            type="email"
                            disabled={!canEdit}
                            value={c.email}
                            onChange={(e) => updateDept(dept, 'email', e.target.value)}
                            placeholder="manager@company.com"
                            className={`${inputClass} py-1.5 text-xs`}
                          />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="flex items-center justify-between pt-1">
              <span className="text-[11px] text-slate-400">
                {settings.lastSweepAt
                  ? `Last auto-sweep: ${new Date(settings.lastSweepAt).toLocaleString()}`
                  : 'Auto-sweep has not run yet.'}
              </span>
              <div className="flex gap-2">
                <button type="button" onClick={onClose} className={btnSecondary}>
                  Close
                </button>
                {canEdit && (
                  <button type="submit" disabled={saving} className={btnTeal}>
                    {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
                    Save T&amp;A Alert Setup
                  </button>
                )}
              </div>
            </div>
          </form>
        )}

        {/* TAB 3: API SETUP (Gmail SMTP + Meta WhatsApp Cloud API) */}
        {tab === 'api' && (
          <form onSubmit={handleSaveApiCredentials} className="space-y-4 max-h-[450px] overflow-auto pr-1">
            {!canEditApi && (
              <div className="rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600">
                Only the Managing Director (Admin) can save WhatsApp Business API and Gmail SMTP credentials.
              </div>
            )}

            {/* Gmail SMTP Section */}
            <div className="rounded-lg border border-slate-200 p-3.5 space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <h4 className="text-xs font-semibold text-[#0F223D]">1. Gmail / SMTP Email Configuration</h4>
                  <p className="text-[11px] text-slate-500">
                    For Gmail, create a <strong>16-character App Password</strong> at Google Account → Security → 2-Step Verification → App passwords.
                  </p>
                </div>
                <span className={`rounded px-2 py-0.5 text-[10px] font-semibold ${apiForm.hasSmtpPass ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'}`}>
                  {apiForm.hasSmtpPass ? 'Password Saved' : 'Password Missing'}
                </span>
              </div>
              <div className="grid gap-3 sm:grid-cols-3">
                <FormField label="SMTP Host">
                  <input
                    disabled={!canEditApi}
                    value={apiForm.smtpHost}
                    onChange={(e) => setApiForm((f) => ({ ...f, smtpHost: e.target.value }))}
                    placeholder="smtp.gmail.com"
                    className={inputClass}
                  />
                </FormField>
                <FormField label="SMTP Port">
                  <input
                    type="number"
                    disabled={!canEditApi}
                    value={apiForm.smtpPort}
                    onChange={(e) => setApiForm((f) => ({ ...f, smtpPort: Number(e.target.value) || 587 }))}
                    className={inputClass}
                  />
                </FormField>
                <FormField label="Sender Name">
                  <input
                    disabled={!canEditApi}
                    value={apiForm.senderName}
                    onChange={(e) => setApiForm((f) => ({ ...f, senderName: e.target.value }))}
                    className={inputClass}
                  />
                </FormField>
                <FormField label="SMTP Login Email">
                  <input
                    type="email"
                    disabled={!canEditApi}
                    value={apiForm.smtpUser}
                    onChange={(e) => setApiForm((f) => ({ ...f, smtpUser: e.target.value }))}
                    placeholder="marketing.ayngaranapparels@gmail.com"
                    className={inputClass}
                  />
                </FormField>
                <FormField label="Sender Email">
                  <input
                    type="email"
                    disabled={!canEditApi}
                    value={apiForm.senderEmail}
                    onChange={(e) => setApiForm((f) => ({ ...f, senderEmail: e.target.value }))}
                    placeholder="marketing.ayngaranapparels@gmail.com"
                    className={inputClass}
                  />
                </FormField>
                <FormField label="Gmail App Password (Write-only)">
                  <input
                    type="password"
                    autoComplete="new-password"
                    disabled={!canEditApi}
                    value={apiForm.smtpPass}
                    onChange={(e) => setApiForm((f) => ({ ...f, smtpPass: e.target.value }))}
                    placeholder={apiForm.hasSmtpPass ? 'Leave blank to keep saved password' : 'Paste 16-char App Password'}
                    className={inputClass}
                  />
                </FormField>
              </div>
              {canEditApi && (
                <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-slate-100">
                  <input
                    type="email"
                    value={testEmail}
                    onChange={(e) => setTestEmail(e.target.value)}
                    placeholder="Test recipient email"
                    className={`${inputClass} max-w-xs py-1.5 text-xs`}
                  />
                  <button
                    type="button"
                    disabled={testingChannel === 'Email'}
                    onClick={() => void handleTestChannel('Email')}
                    className={btnSecondary}
                  >
                    {testingChannel === 'Email' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Mail className="h-3.5 w-3.5" />}
                    Send Test Email
                  </button>
                </div>
              )}
            </div>

            {/* Meta WhatsApp Business Cloud API Section */}
            <div className="rounded-lg border border-slate-200 p-3.5 space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <h4 className="text-xs font-semibold text-[#0F223D]">2. Meta WhatsApp Business Cloud API</h4>
                  <p className="text-[11px] text-slate-500">
                    Get your <strong>Phone Number ID</strong> and <strong>Access Token</strong> from Meta for Developers → WhatsApp → API Setup.
                  </p>
                </div>
                <span className={`rounded px-2 py-0.5 text-[10px] font-semibold ${readiness.whatsAppConfigured ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'}`}>
                  {readiness.whatsAppConfigured ? 'Connected' : 'Not Configured'}
                </span>
              </div>
              <div className="grid gap-3 sm:grid-cols-3">
                <FormField label="Phone Number ID">
                  <input
                    disabled={!canEditApi}
                    value={apiForm.phoneNumberId}
                    onChange={(e) => setApiForm((f) => ({ ...f, phoneNumberId: e.target.value }))}
                    placeholder="e.g., 104XXXXXXXXXXXX"
                    className={inputClass}
                  />
                </FormField>
                <FormField label="WhatsApp Business Account ID">
                  <input
                    disabled={!canEditApi}
                    value={apiForm.wabaId}
                    onChange={(e) => setApiForm((f) => ({ ...f, wabaId: e.target.value }))}
                    placeholder="Optional WABA ID"
                    className={inputClass}
                  />
                </FormField>
                <FormField label="Permanent Access Token (Write-only)">
                  <input
                    type="password"
                    autoComplete="new-password"
                    disabled={!canEditApi}
                    value={apiForm.whatsappAccessToken}
                    onChange={(e) => setApiForm((f) => ({ ...f, whatsappAccessToken: e.target.value }))}
                    placeholder={apiForm.hasWhatsAppAccessToken ? 'Leave blank to keep saved token' : 'Paste Meta EAAG... token'}
                    className={inputClass}
                  />
                </FormField>
              </div>
              {canEditApi && (
                <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-slate-100">
                  <input
                    value={testWaPhone}
                    onChange={(e) => setTestWaPhone(e.target.value)}
                    placeholder="+9198XXXXXXXX"
                    className={`${inputClass} max-w-xs py-1.5 text-xs`}
                  />
                  <button
                    type="button"
                    disabled={testingChannel === 'WhatsApp'}
                    onClick={() => void handleTestChannel('WhatsApp')}
                    className={btnSecondary}
                  >
                    {testingChannel === 'WhatsApp' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <MessageSquare className="h-3.5 w-3.5" />}
                    Send Test WhatsApp
                  </button>
                </div>
              )}
            </div>

            <div className="flex items-center justify-between pt-1">
              <span className="text-[11px] text-slate-500">
                Save credentials first before clicking the Test buttons. For persistence across server restarts, also add them in Environment Secrets.
              </span>
              <div className="flex gap-2">
                <button type="button" onClick={onClose} className={btnSecondary}>
                  Close
                </button>
                {canEditApi && (
                  <button type="submit" disabled={savingApi} className={btnTeal}>
                    {savingApi ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
                    Save API Credentials
                  </button>
                )}
              </div>
            </div>
          </form>
        )}

        {/* TAB 4: ALERT HISTORY */}
        {tab === 'history' && (
          <div className="max-h-[420px] overflow-auto rounded-lg border border-slate-200">
            {logs.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                No T&amp;A delay alerts have been sent yet.
              </div>
            ) : (
              <table className="w-full border-collapse text-left text-xs">
                <thead className="sticky top-0 bg-slate-50 border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="px-3 py-2 font-semibold">Sent Time</th>
                    <th className="px-3 py-2 font-semibold">Order / Milestone</th>
                    <th className="px-3 py-2 font-semibold">Channel</th>
                    <th className="px-3 py-2 font-semibold">Recipient</th>
                    <th className="px-3 py-2 font-semibold">Status</th>
                    <th className="px-3 py-2 font-semibold">Quick Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {logs.map((l) => {
                    const waFallback =
                      l.channel === 'WhatsApp'
                        ? buildWaUrl(l.recipientContact, l.messageBody || `T&A Delay Alert: ${l.taskCode} — ${l.taskTitle}`)
                        : '';
                    const mailFallback =
                      l.channel === 'Email'
                        ? buildMailtoUrl(l.recipientContact, l.subject || `T&A Delay Alert: ${l.taskCode} — ${l.taskTitle}`, l.messageBody || '')
                        : '';
                    return (
                      <tr key={l.id} className="hover:bg-slate-50">
                        <td className="px-3 py-2 whitespace-nowrap text-[11px] text-slate-600">
                          {l.sentAt ? new Date(l.sentAt).toLocaleString() : '—'}
                        </td>
                        <td className="px-3 py-2">
                          <div className="font-medium text-slate-900">{l.taskTitle}</div>
                          <div className="text-[11px] text-slate-500">
                            {l.taskCode} · {l.department}
                          </div>
                        </td>
                        <td className="px-3 py-2 whitespace-nowrap">{l.channel}</td>
                        <td className="px-3 py-2">
                          <div className="font-medium text-slate-800">{l.recipientName}</div>
                          <div className="text-[11px] text-slate-500">{l.recipientContact}</div>
                        </td>
                        <td className="px-3 py-2">
                          <span
                            className={`inline-block rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                              l.deliveryStatus === 'Failed'
                                ? 'bg-rose-100 text-rose-700'
                                : l.deliveryStatus === 'Delivered' || l.deliveryStatus === 'Read'
                                  ? 'bg-emerald-100 text-emerald-700'
                                  : 'bg-sky-100 text-sky-700'
                            }`}
                          >
                            {l.deliveryStatus}
                          </span>
                          {l.errorReason && (
                            <div className="text-[10px] text-rose-600 mt-0.5 max-w-[230px]">{l.errorReason}</div>
                          )}
                        </td>
                        <td className="px-3 py-2 whitespace-nowrap">
                          {waFallback && (
                            <a
                              href={waFallback}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 rounded border border-emerald-200 bg-emerald-50 px-2 py-1 text-[10px] font-semibold text-emerald-700 hover:bg-emerald-100"
                            >
                              Open WA <ExternalLink className="h-2.5 w-2.5" />
                            </a>
                          )}
                          {mailFallback && (
                            <a
                              href={mailFallback}
                              className="inline-flex items-center gap-1 rounded border border-sky-200 bg-sky-50 px-2 py-1 text-[10px] font-semibold text-sky-700 hover:bg-sky-100"
                            >
                              Open Mail
                            </a>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        )}

        {tab !== 'setup' && tab !== 'api' && (
          <div className="flex justify-end gap-2">
            <button type="button" onClick={onClose} className={btnPrimary}>
              Done
            </button>
          </div>
        )}
      </div>
    </Modal>
  );
}

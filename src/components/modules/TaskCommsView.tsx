import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  MessageSquare,
  Mail,
  Bell,
  AlertTriangle,
  Plus,
  History,
  RefreshCw,
  Send,
  Paperclip,
  X,
  CheckCircle2,
  XCircle,
  Clock,
  Settings,
  BarChart3,
  Edit2,
  Trash2,
  Shield,
  Copy,
} from 'lucide-react';
import { authFetch } from '../../lib/firebase.ts';
import {
  buildEmailTaskBody,
  buildEmailTaskSubject,
  buildWhatsAppTaskMessage,
  COMMS_EVENT_LABELS,
  TASK_DEPARTMENTS,
  TASK_PRIORITIES,
  TASK_STATUSES,
  type CommsChannel,
  type CommsEventType,
} from '../../lib/comms-templates.ts';
import {
  btnPrimary,
  btnSecondary,
  btnTeal,
  FormField,
  inputClass,
  PageHeader,
  selectClass,
  textareaClass,
} from '../ui/Primitives.tsx';

type CommsTab = 'tasks' | 'dashboard' | 'history' | 'reminders' | 'settings';

export interface CommsEmployee {
  id: number;
  empCode: string;
  fullName: string;
  department: string;
  designation: string;
  phone: string;
  email: string;
  status: string;
}

interface ErpTaskRow {
  id: number;
  taskCode: string;
  title: string;
  department: string;
  description: string;
  priority: string;
  orderId: number | null;
  assignedEmployeeId: number | null;
  assignedName: string;
  assignedPhone: string;
  assignedEmail: string;
  departmentHeadEmployeeId: number | null;
  assignedDate: string;
  dueDate: string;
  status: string;
  requiresApproval: boolean;
  createdByName: string;
  remarks: string;
  completedAt: string;
  whatsappCount: number;
  emailCount: number;
  failedCount: number;
  lastSentAt: string;
  isOverdue: boolean;
}

interface CommLogRow {
  id: number;
  sourceType: string;
  sourceId: number | null;
  taskCode: string;
  taskTitle: string;
  department: string;
  channel: string;
  eventType: string;
  recipientEmployeeId: number | null;
  recipientName: string;
  recipientContact: string;
  subject: string;
  messageBody: string;
  templateName: string;
  attachmentsJson: string;
  sentBy: string;
  sentAt: string;
  deliveryStatus: string;
  providerMessageId: string;
  apiResponse: string;
  errorReason: string;
  retryCount: number;
}

interface EnabledEventsMap {
  TASK_ASSIGNED: boolean;
  APPROACHING_DEADLINE: boolean;
  PENDING_REMINDER: boolean;
  OVERDUE: boolean;
  AWAITING_APPROVAL: boolean;
  COMPLETED: boolean;
  REASSIGNED: boolean;
}

interface PublicCommsSettings {
  wabaId: string;
  phoneNumberId: string;
  useTemplate: boolean;
  defaultTemplateName: string;
  templateLanguage: string;
  hasWhatsAppAccessToken: boolean;
  hasWebhookVerifyToken: boolean;
  hasAppSecret: boolean;
  whatsAppConfigured: boolean;
  smtpHost: string;
  smtpPort: number;
  smtpSecure: boolean;
  smtpUser: string;
  senderEmail: string;
  senderName: string;
  hasSmtpPass: boolean;
  emailConfigured: boolean;
  autoRemindersEnabled: boolean;
  approachingHoursBefore: number;
  pendingIntervalHours: number;
  overdueIntervalHours: number;
  enableWhatsApp: boolean;
  enableEmail: boolean;
  enabledEvents: EnabledEventsMap;
  escalationPhone: string;
  escalationEmail: string;
  lastSweepAt: string;
  updatedBy: string;
  updatedAt: string | null;
  sources: {
    whatsappAccessToken: 'env' | 'db' | 'none';
    webhookVerifyToken: 'env' | 'db' | 'none';
    whatsappAppSecret: 'env' | 'db' | 'none';
    smtpPass: 'env' | 'db' | 'none';
  };
}

interface DashboardData {
  kpis: {
    totalWhatsApp: number;
    totalEmails: number;
    delivered: number;
    sent: number;
    failed: number;
    pending: number;
    overdueReminders: number;
    openTasks: number;
    overdueTasks: number;
  };
  departmentSummary: Array<{
    department: string;
    whatsapp: number;
    email: number;
    delivered: number;
    failed: number;
    overdueReminders: number;
  }>;
  employeeSummary: Array<{
    employeeKey: string;
    employeeName: string;
    department: string;
    whatsapp: number;
    email: number;
    failed: number;
    lastSentAt: string;
  }>;
}

interface AttachmentDraft {
  filename: string;
  contentType: string;
  contentBase64: string;
  size: number;
}

export interface ComposerTarget {
  sourceType: 'task' | 'tna';
  sourceId: number | null;
  taskCode: string;
  taskTitle: string;
  department: string;
  description: string;
  priority: string;
  assignedDate: string;
  dueDate: string;
  status?: string;
  recipientEmployeeId?: number | null;
  recipientName?: string;
  recipientPhone?: string;
  recipientEmail?: string;
  defaultChannel: CommsChannel;
  defaultEventType: CommsEventType;
}

function fmtDateTime(val: string): string {
  if (!val) return '—';
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return val;
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function statusBadgeClasses(status: string): string {
  switch (status) {
    case 'Delivered':
    case 'Read':
    case 'Completed':
      return 'bg-emerald-50 text-emerald-700 border-emerald-200';
    case 'Sent':
    case 'In Progress':
      return 'bg-sky-50 text-sky-700 border-sky-200';
    case 'Failed':
    case 'Overdue':
      return 'bg-rose-50 text-rose-700 border-rose-200';
    case 'Awaiting Approval':
    case 'Pending':
      return 'bg-amber-50 text-amber-700 border-amber-200';
    default:
      return 'bg-slate-50 text-slate-700 border-slate-200';
  }
}

// ================= REUSABLE ONE-CLICK COMPOSER MODAL =================
export function TaskCommsComposerModal({
  target,
  employees,
  onClose,
  onSent,
}: {
  target: ComposerTarget;
  employees: CommsEmployee[];
  onClose: () => void;
  onSent?: (result: { ok: boolean; message: string }) => void;
}) {
  const [channel, setChannel] = useState<CommsChannel>(target.defaultChannel);
  const [eventType, setEventType] = useState<CommsEventType>(target.defaultEventType);
  const [selectedEmpId, setSelectedEmpId] = useState<string>(
    target.recipientEmployeeId ? String(target.recipientEmployeeId) : '',
  );
  const [recipientName, setRecipientName] = useState<string>(target.recipientName || '');
  const [recipientContact, setRecipientContact] = useState<string>(
    target.defaultChannel === 'WhatsApp' ? target.recipientPhone || '' : target.recipientEmail || '',
  );
  const [subject, setSubject] = useState<string>(() =>
    buildEmailTaskSubject(
      {
        employeeName: target.recipientName || 'Team Member',
        taskName: target.taskTitle,
        department: target.department,
        description: target.description,
        priority: target.priority,
        assignedDate: target.assignedDate,
        dueDate: target.dueDate,
        status: target.status,
      },
      target.defaultEventType,
    ),
  );
  const [messageBody, setMessageBody] = useState<string>(() => {
    const ctx = {
      employeeName: target.recipientName || 'Team Member',
      taskName: target.taskTitle,
      department: target.department,
      description: target.description,
      priority: target.priority,
      assignedDate: target.assignedDate,
      dueDate: target.dueDate,
      status: target.status,
    };
    return target.defaultChannel === 'WhatsApp'
      ? buildWhatsAppTaskMessage(ctx, target.defaultEventType)
      : buildEmailTaskBody(ctx, target.defaultEventType);
  });
  const [attachments, setAttachments] = useState<AttachmentDraft[]>([]);
  const [sending, setSending] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const rebuildMessage = useCallback(
    (nextChannel: CommsChannel, nextEvent: CommsEventType, nextName: string) => {
      const ctx = {
        employeeName: nextName || 'Team Member',
        taskName: target.taskTitle,
        department: target.department,
        description: target.description,
        priority: target.priority,
        assignedDate: target.assignedDate,
        dueDate: target.dueDate,
        status: target.status,
      };
      setSubject(buildEmailTaskSubject(ctx, nextEvent));
      setMessageBody(
        nextChannel === 'WhatsApp'
          ? buildWhatsAppTaskMessage(ctx, nextEvent)
          : buildEmailTaskBody(ctx, nextEvent),
      );
    },
    [target],
  );

  const handleChannelChange = (nextChannel: CommsChannel) => {
    setChannel(nextChannel);
    const emp = employees.find((e) => String(e.id) === selectedEmpId);
    if (emp) {
      setRecipientContact(nextChannel === 'WhatsApp' ? emp.phone : emp.email);
    } else {
      setRecipientContact(
        nextChannel === 'WhatsApp' ? target.recipientPhone || '' : target.recipientEmail || '',
      );
    }
    rebuildMessage(nextChannel, eventType, recipientName);
  };

  const handleEmployeePick = (empIdStr: string) => {
    setSelectedEmpId(empIdStr);
    const emp = employees.find((e) => String(e.id) === empIdStr);
    if (emp) {
      setRecipientName(emp.fullName);
      setRecipientContact(channel === 'WhatsApp' ? emp.phone : emp.email);
      rebuildMessage(channel, eventType, emp.fullName);
    }
  };

  const handleEventChange = (nextEvent: CommsEventType) => {
    setEventType(nextEvent);
    rebuildMessage(channel, nextEvent, recipientName);
  };

  const handleAttachmentFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const next: AttachmentDraft[] = [...attachments];
    for (const file of Array.from(files)) {
      if (next.length >= 5) {
        setFeedback({ ok: false, text: 'Maximum 5 attachments allowed per email.' });
        break;
      }
      if (file.size > 5 * 1024 * 1024) {
        setFeedback({ ok: false, text: `"${file.name}" exceeds the 5 MB attachment limit.` });
        continue;
      }
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Failed to read file'));
        reader.readAsDataURL(file);
      });
      next.push({
        filename: file.name,
        contentType: file.type || 'application/octet-stream',
        contentBase64: dataUrl,
        size: file.size,
      });
    }
    setAttachments(next);
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    setSending(true);
    setFeedback(null);
    try {
      const resp = await authFetch('/api/comms/send', {
        method: 'POST',
        body: JSON.stringify({
          sourceType: target.sourceType,
          sourceId: target.sourceId,
          taskCode: target.taskCode,
          taskTitle: target.taskTitle,
          department: target.department,
          channel,
          eventType,
          recipientEmployeeId: selectedEmpId ? Number(selectedEmpId) : null,
          recipientName: recipientName.trim() || 'Team Member',
          recipientContact: recipientContact.trim(),
          subject: channel === 'Email' ? subject.trim() : '',
          messageBody,
          attachments: channel === 'Email' ? attachments : [],
        }),
      });
      const data = await resp.json();
      if (resp.ok && data.ok) {
        const msg = `${channel} sent successfully to ${recipientName || recipientContact}.`;
        setFeedback({ ok: true, text: msg });
        onSent?.({ ok: true, message: msg });
      } else {
        const errMsg = data?.error || data?.log?.errorReason || 'Failed to send message.';
        setFeedback({ ok: false, text: `Recorded as Failed: ${errMsg}` });
        onSent?.({ ok: false, message: errMsg });
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Network error sending communication.';
      setFeedback({ ok: false, text: msg });
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
      <div className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-lg border border-slate-200 bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            {channel === 'WhatsApp' ? (
              <MessageSquare className="h-5 w-5 text-emerald-600" />
            ) : (
              <Mail className="h-5 w-5 text-sky-600" />
            )}
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                {eventType === 'ESCALATION'
                  ? 'Management Escalation'
                  : eventType === 'MANUAL_FOLLOWUP'
                    ? 'Task Follow-Up Reminder'
                    : channel === 'WhatsApp'
                      ? 'Send WhatsApp Task Message'
                      : 'Send Task Email'}
              </h3>
              <p className="text-xs text-slate-500">
                {target.taskCode ? `${target.taskCode} · ` : ''}
                {target.taskTitle} ({target.department})
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            aria-label="Close"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSend} className="space-y-4 p-5">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <FormField label="Communication Channel">
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => handleChannelChange('WhatsApp')}
                  className={`flex items-center justify-center gap-1.5 rounded border px-3 py-2 text-xs font-medium ${
                    channel === 'WhatsApp'
                      ? 'border-emerald-600 bg-emerald-50 text-emerald-700'
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  <MessageSquare className="h-3.5 w-3.5" /> WhatsApp
                </button>
                <button
                  type="button"
                  onClick={() => handleChannelChange('Email')}
                  className={`flex items-center justify-center gap-1.5 rounded border px-3 py-2 text-xs font-medium ${
                    channel === 'Email'
                      ? 'border-sky-600 bg-sky-50 text-sky-700'
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  <Mail className="h-3.5 w-3.5" /> Email
                </button>
              </div>
            </FormField>

            <FormField label="Communication Type">
              <select
                value={eventType}
                onChange={(e) => handleEventChange(e.target.value as CommsEventType)}
                className={selectClass}
              >
                {Object.entries(COMMS_EVENT_LABELS).map(([k, label]) => (
                  <option key={k} value={k}>
                    {label}
                  </option>
                ))}
              </select>
            </FormField>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <FormField label="Select Employee (Auto-Fill)">
              <select
                value={selectedEmpId}
                onChange={(e) => handleEmployeePick(e.target.value)}
                className={selectClass}
              >
                <option value="">-- Choose Employee --</option>
                {employees.map((emp) => (
                  <option key={emp.id} value={String(emp.id)}>
                    {emp.fullName} ({emp.department})
                  </option>
                ))}
              </select>
            </FormField>
            <FormField label="Recipient Name">
              <input
                type="text"
                value={recipientName}
                onChange={(e) => setRecipientName(e.target.value)}
                className={inputClass}
                required
              />
            </FormField>
            <FormField label={channel === 'WhatsApp' ? 'Mobile Number (with country code)' : 'Email Address'}>
              <input
                type={channel === 'Email' ? 'email' : 'tel'}
                value={recipientContact}
                onChange={(e) => setRecipientContact(e.target.value)}
                placeholder={channel === 'WhatsApp' ? '919876543210' : 'name@ayngaranapparels.com'}
                className={inputClass}
                required
              />
            </FormField>
          </div>

          {channel === 'Email' && (
            <FormField label="Email Subject">
              <input
                type="text"
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                className={inputClass}
                required
              />
            </FormField>
          )}

          <FormField label="Message Content (Editable before sending)">
            <textarea
              rows={11}
              value={messageBody}
              onChange={(e) => setMessageBody(e.target.value)}
              className={`${textareaClass} font-mono text-xs leading-relaxed`}
              required
            />
          </FormField>

          {channel === 'Email' && (
            <div className="space-y-2 rounded border border-dashed border-slate-300 bg-slate-50 p-3">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1.5 text-xs font-medium text-slate-700">
                  <Paperclip className="h-3.5 w-3.5" /> Attachments (optional, max 5 × 5 MB)
                </span>
                <label className="cursor-pointer rounded border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100">
                  Add File
                  <input
                    type="file"
                    multiple
                    className="hidden"
                    onChange={(e) => void handleAttachmentFiles(e.target.files)}
                  />
                </label>
              </div>
              {attachments.length > 0 && (
                <div className="space-y-1">
                  {attachments.map((att, idx) => (
                    <div
                      key={`${att.filename}-${idx}`}
                      className="flex items-center justify-between rounded bg-white px-2.5 py-1 text-xs text-slate-700 border border-slate-200"
                    >
                      <span className="truncate">
                        {att.filename} ({(att.size / 1024).toFixed(1)} KB)
                      </span>
                      <button
                        type="button"
                        onClick={() => setAttachments((prev) => prev.filter((_, i) => i !== idx))}
                        className="ml-2 text-slate-400 hover:text-rose-600"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {feedback && (
            <div
              className={`rounded border px-3 py-2 text-xs ${
                feedback.ok
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                  : 'border-rose-200 bg-rose-50 text-rose-800'
              }`}
            >
              {feedback.text}
            </div>
          )}

          <div className="flex items-center justify-end gap-2 border-t border-slate-200 pt-3">
            <button type="button" onClick={onClose} className={btnSecondary}>
              Close
            </button>
            <button type="submit" disabled={sending} className={channel === 'WhatsApp' ? btnTeal : btnPrimary}>
              <Send className="h-3.5 w-3.5" />
              {sending ? 'Sending...' : channel === 'WhatsApp' ? 'Send via WhatsApp API' : 'Send Email'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

// ================= MAIN MODULE VIEW =================
export function TaskCommsView({
  onBackToDashboard,
}: {
  onBackToDashboard?: () => void;
}) {
  const [activeTab, setActiveTab] = useState<CommsTab>('tasks');
  const [tasks, setTasks] = useState<ErpTaskRow[]>([]);
  const [employees, setEmployees] = useState<CommsEmployee[]>([]);
  const [orders, setOrders] = useState<Array<{ id: number; orderNo: string; styleNumber: string }>>([]);
  const [logs, setLogs] = useState<CommLogRow[]>([]);
  const [dashboard, setDashboard] = useState<DashboardData | null>(null);
  const [settings, setSettings] = useState<PublicCommsSettings | null>(null);
  const [canEditSettings, setCanEditSettings] = useState(false);
  const [webhookPath, setWebhookPath] = useState('/api/webhooks/whatsapp');
  const [loading, setLoading] = useState(false);
  const [toast, setToast] = useState<{ ok: boolean; text: string } | null>(null);

  // Filters
  const [taskDeptFilter, setTaskDeptFilter] = useState('All');
  const [taskStatusFilter, setTaskStatusFilter] = useState('All');
  const [taskSearch, setTaskSearch] = useState('');

  const [histChannel, setHistChannel] = useState('All');
  const [histStatus, setHistStatus] = useState('All');
  const [histDept, setHistDept] = useState('All');
  const [histEmp, setHistEmp] = useState('');
  const [histFrom, setHistFrom] = useState('');
  const [histTo, setHistTo] = useState('');
  const [histSearch, setHistSearch] = useState('');
  const [expandedLogId, setExpandedLogId] = useState<number | null>(null);

  // Modals
  const [showTaskForm, setShowTaskForm] = useState(false);
  const [editingTask, setEditingTask] = useState<ErpTaskRow | null>(null);
  const [composerTarget, setComposerTarget] = useState<ComposerTarget | null>(null);
  const [historyDrawerTask, setHistoryDrawerTask] = useState<ErpTaskRow | null>(null);
  const [taskDrawerLogs, setTaskDrawerLogs] = useState<CommLogRow[]>([]);
  const [deleteConfirmId, setDeleteConfirmId] = useState<number | null>(null);

  // Task form state
  const [taskForm, setTaskForm] = useState({
    title: '',
    department: 'Merchandising',
    description: '',
    priority: 'Medium',
    orderId: '',
    assignedEmployeeId: '',
    assignedName: '',
    assignedPhone: '',
    assignedEmail: '',
    departmentHeadEmployeeId: '',
    assignedDate: new Date().toISOString().slice(0, 10),
    dueDate: '',
    status: 'Pending',
    requiresApproval: false,
    remarks: '',
    sendAutoNotify: true,
  });

  // Write-only secret inputs for API Settings (never pre-populated from server)
  const [secretInputs, setSecretInputs] = useState({
    whatsappAccessToken: '',
    webhookVerifyToken: '',
    whatsappAppSecret: '',
    smtpPass: '',
  });
  const [testRecipientWa, setTestRecipientWa] = useState('');
  const [testRecipientEmail, setTestRecipientEmail] = useState('');
  const [savingSettings, setSavingSettings] = useState(false);
  const [runningSweep, setRunningSweep] = useState(false);

  const showToast = useCallback((ok: boolean, text: string) => {
    setToast({ ok, text });
    window.setTimeout(() => setToast(null), 5000);
  }, []);

  const loadTasks = useCallback(async () => {
    const qs = new URLSearchParams();
    if (taskDeptFilter !== 'All') qs.set('department', taskDeptFilter);
    if (taskStatusFilter !== 'All') qs.set('status', taskStatusFilter);
    if (taskSearch.trim()) qs.set('search', taskSearch.trim());
    const resp = await authFetch(`/api/comms/tasks?${qs.toString()}`);
    if (resp.ok) {
      const data = await resp.json();
      setTasks(data.tasks ?? []);
      setEmployees(data.employees ?? []);
      setOrders(data.orders ?? []);
    }
  }, [taskDeptFilter, taskStatusFilter, taskSearch]);

  const loadLogs = useCallback(async () => {
    const qs = new URLSearchParams();
    if (histChannel !== 'All') qs.set('channel', histChannel);
    if (histStatus !== 'All') qs.set('deliveryStatus', histStatus);
    if (histDept !== 'All') qs.set('department', histDept);
    if (histEmp) qs.set('employeeId', histEmp);
    if (histFrom) qs.set('fromDate', histFrom);
    if (histTo) qs.set('toDate', histTo);
    if (histSearch.trim()) qs.set('search', histSearch.trim());
    const resp = await authFetch(`/api/comms/logs?${qs.toString()}`);
    if (resp.ok) {
      const data = await resp.json();
      setLogs(data.logs ?? []);
    }
  }, [histChannel, histStatus, histDept, histEmp, histFrom, histTo, histSearch]);

  const loadDashboard = useCallback(async () => {
    const qs = new URLSearchParams();
    if (histChannel !== 'All') qs.set('channel', histChannel);
    if (histDept !== 'All') qs.set('department', histDept);
    if (histEmp) qs.set('employeeId', histEmp);
    if (histFrom) qs.set('fromDate', histFrom);
    if (histTo) qs.set('toDate', histTo);
    const resp = await authFetch(`/api/comms/dashboard?${qs.toString()}`);
    if (resp.ok) {
      const data = await resp.json();
      setDashboard(data);
    }
  }, [histChannel, histDept, histEmp, histFrom, histTo]);

  const loadSettings = useCallback(async () => {
    const resp = await authFetch('/api/comms/settings');
    if (resp.ok) {
      const data = await resp.json();
      setSettings(data.settings ?? null);
      setCanEditSettings(Boolean(data.canEditSettings));
      setWebhookPath(data.webhookPath || '/api/webhooks/whatsapp');
    }
  }, []);

  const refreshAll = useCallback(async () => {
    setLoading(true);
    try {
      await Promise.all([loadTasks(), loadLogs(), loadDashboard(), loadSettings()]);
    } finally {
      setLoading(false);
    }
  }, [loadTasks, loadLogs, loadDashboard, loadSettings]);

  useEffect(() => {
    void refreshAll();
  }, [refreshAll]);

  const openTaskDrawer = async (task: ErpTaskRow) => {
    setHistoryDrawerTask(task);
    const resp = await authFetch(`/api/comms/logs?sourceType=task&sourceId=${task.id}`);
    if (resp.ok) {
      const data = await resp.json();
      setTaskDrawerLogs(data.logs ?? []);
    }
  };

  const openNewTask = () => {
    setEditingTask(null);
    setTaskForm({
      title: '',
      department: 'Merchandising',
      description: '',
      priority: 'Medium',
      orderId: '',
      assignedEmployeeId: '',
      assignedName: '',
      assignedPhone: '',
      assignedEmail: '',
      departmentHeadEmployeeId: '',
      assignedDate: new Date().toISOString().slice(0, 10),
      dueDate: '',
      status: 'Pending',
      requiresApproval: false,
      remarks: '',
      sendAutoNotify: true,
    });
    setShowTaskForm(true);
  };

  const openEditTask = (t: ErpTaskRow) => {
    setEditingTask(t);
    setTaskForm({
      title: t.title,
      department: t.department,
      description: t.description,
      priority: t.priority,
      orderId: t.orderId ? String(t.orderId) : '',
      assignedEmployeeId: t.assignedEmployeeId ? String(t.assignedEmployeeId) : '',
      assignedName: t.assignedName,
      assignedPhone: t.assignedPhone,
      assignedEmail: t.assignedEmail,
      departmentHeadEmployeeId: t.departmentHeadEmployeeId ? String(t.departmentHeadEmployeeId) : '',
      assignedDate: t.assignedDate,
      dueDate: t.dueDate,
      status: t.status,
      requiresApproval: t.requiresApproval,
      remarks: t.remarks,
      sendAutoNotify: false,
    });
    setShowTaskForm(true);
  };

  const handleTaskEmployeeChange = (empIdStr: string) => {
    const emp = employees.find((e) => String(e.id) === empIdStr);
    setTaskForm((prev) => ({
      ...prev,
      assignedEmployeeId: empIdStr,
      assignedName: emp ? emp.fullName : prev.assignedName,
      assignedPhone: emp ? emp.phone : prev.assignedPhone,
      assignedEmail: emp ? emp.email : prev.assignedEmail,
      department: emp?.department || prev.department,
    }));
  };

  const handleSaveTask = async (e: React.FormEvent) => {
    e.preventDefault();
    const url = editingTask ? `/api/comms/tasks/${editingTask.id}` : '/api/comms/tasks';
    const method = editingTask ? 'PUT' : 'POST';
    const resp = await authFetch(url, {
      method,
      body: JSON.stringify(taskForm),
    });
    const data = await resp.json();
    if (!resp.ok) {
      showToast(false, data.error || 'Failed to save task.');
      return;
    }
    setShowTaskForm(false);
    showToast(true, editingTask ? 'Task updated.' : 'Task created successfully.');
    await Promise.all([loadTasks(), loadDashboard(), loadLogs()]);
  };

  const handleDeleteTask = async (id: number) => {
    const resp = await authFetch(`/api/comms/tasks/${id}`, { method: 'DELETE' });
    if (resp.ok) {
      setDeleteConfirmId(null);
      showToast(true, 'Task removed. Previous communication history is preserved.');
      await Promise.all([loadTasks(), loadDashboard()]);
    } else {
      const data = await resp.json();
      showToast(false, data.error || 'Failed to delete task.');
    }
  };

  const handleRetryLog = async (logId: number) => {
    const resp = await authFetch(`/api/comms/logs/${logId}/retry`, { method: 'POST' });
    const data = await resp.json();
    if (data.ok) {
      showToast(true, 'Message retried and sent successfully.');
    } else {
      showToast(false, `Retry failed: ${data.error || 'Check API settings.'}`);
    }
    await Promise.all([loadLogs(), loadDashboard(), loadTasks()]);
    if (historyDrawerTask) {
      await openTaskDrawer(historyDrawerTask);
    }
  };

  const openComposer = (
    task: ErpTaskRow,
    channel: CommsChannel,
    eventType: CommsEventType,
  ) => {
    const headEmp =
      eventType === 'ESCALATION' && task.departmentHeadEmployeeId
        ? employees.find((e) => e.id === task.departmentHeadEmployeeId)
        : undefined;
    setComposerTarget({
      sourceType: 'task',
      sourceId: task.id,
      taskCode: task.taskCode,
      taskTitle: task.title,
      department: task.department,
      description: task.description,
      priority: task.priority,
      assignedDate: task.assignedDate,
      dueDate: task.dueDate,
      status: task.status,
      recipientEmployeeId: headEmp?.id ?? task.assignedEmployeeId,
      recipientName: headEmp?.fullName ?? task.assignedName,
      recipientPhone: headEmp?.phone ?? (eventType === 'ESCALATION' ? settings?.escalationPhone || task.assignedPhone : task.assignedPhone),
      recipientEmail: headEmp?.email ?? (eventType === 'ESCALATION' ? settings?.escalationEmail || task.assignedEmail : task.assignedEmail),
      defaultChannel: channel,
      defaultEventType: eventType,
    });
  };

  const handleSaveSettings = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!settings) return;
    setSavingSettings(true);
    try {
      const resp = await authFetch('/api/comms/settings', {
        method: 'PUT',
        body: JSON.stringify({
          ...settings,
          ...secretInputs,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        showToast(false, data.error || 'Failed to save settings.');
        return;
      }
      setSettings(data.settings);
      setSecretInputs({
        whatsappAccessToken: '',
        webhookVerifyToken: '',
        whatsappAppSecret: '',
        smtpPass: '',
      });
      showToast(true, 'Communication settings saved securely.');
    } finally {
      setSavingSettings(false);
    }
  };

  const handleTestChannel = async (channel: CommsChannel) => {
    const recipient = channel === 'WhatsApp' ? testRecipientWa : testRecipientEmail;
    const resp = await authFetch('/api/comms/settings/test', {
      method: 'POST',
      body: JSON.stringify({ channel, recipient }),
    });
    const data = await resp.json();
    showToast(Boolean(data.ok), data.message || (data.ok ? 'Test succeeded.' : 'Test failed.'));
    await Promise.all([loadLogs(), loadDashboard()]);
  };

  const handleRunSweep = async () => {
    setRunningSweep(true);
    try {
      const resp = await authFetch('/api/comms/reminders/run', { method: 'POST' });
      const data = await resp.json();
      if (resp.ok) {
        showToast(true, `Checked ${data.checkedTasks ?? 0} active tasks. Sent ${data.sentCount ?? 0} reminder(s).`);
        await Promise.all([loadSettings(), loadLogs(), loadDashboard(), loadTasks()]);
      } else {
        showToast(false, data.error || 'Reminder sweep failed.');
      }
    } finally {
      setRunningSweep(false);
    }
  };

  const webhookFullUrl = useMemo(() => {
    if (typeof window === 'undefined') return webhookPath;
    return `${window.location.origin}${webhookPath}`;
  }, [webhookPath]);

  const copyWebhookUrl = async () => {
    try {
      await navigator.clipboard.writeText(webhookFullUrl);
      showToast(true, 'Webhook URL copied.');
    } catch {
      showToast(false, 'Unable to copy automatically.');
    }
  };

  const tabs: Array<{ key: CommsTab; label: string; icon: React.FC<{ className?: string }> }> = [
    { key: 'tasks', label: 'Tasks & Follow-Up', icon: MessageSquare },
    { key: 'dashboard', label: 'Monitoring Dashboard', icon: BarChart3 },
    { key: 'history', label: 'Communication History', icon: History },
    { key: 'reminders', label: 'Auto Reminders', icon: Bell },
    { key: 'settings', label: 'API Settings', icon: Settings },
  ];

  return (
    <div className="space-y-5">
      <PageHeader
        title="Task Comms & Alerts"
        subtitle="One-click WhatsApp Business Cloud API & Email task notifications, follow-ups, escalations, and immutable audit history."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={() => void refreshAll()} className={btnSecondary} disabled={loading}>
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
            </button>
            <button type="button" onClick={openNewTask} className={btnPrimary}>
              <Plus className="h-3.5 w-3.5" /> New Task
            </button>
          </div>
        }
      />

      {toast && (
        <div
          className={`flex items-center justify-between rounded-md border px-4 py-2.5 text-sm ${
            toast.ok
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
              : 'border-rose-200 bg-rose-50 text-rose-800'
          }`}
        >
          <span>{toast.text}</span>
          <button type="button" onClick={() => setToast(null)} className="ml-3 opacity-70 hover:opacity-100">
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Navigation Tabs */}
      <div className="flex flex-wrap gap-1 border-b border-slate-200">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => setActiveTab(tab.key)}
              className={`flex items-center gap-1.5 border-b-2 px-3.5 py-2.5 text-xs font-semibold transition-colors ${
                active
                  ? 'border-[#1E3A5F] text-[#1E3A5F]'
                  : 'border-transparent text-slate-500 hover:border-slate-300 hover:text-slate-700'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* ================= TAB 1: TASKS & FOLLOW-UP ================= */}
      {activeTab === 'tasks' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-3 rounded-lg border border-slate-200 bg-white p-3 sm:grid-cols-4">
            <input
              type="text"
              placeholder="Search task code, title, assignee..."
              value={taskSearch}
              onChange={(e) => setTaskSearch(e.target.value)}
              className={inputClass}
            />
            <select value={taskDeptFilter} onChange={(e) => setTaskDeptFilter(e.target.value)} className={selectClass}>
              <option value="All">All Departments</option>
              {TASK_DEPARTMENTS.map((d) => (
                <option key={d} value={d}>{d}</option>
              ))}
            </select>
            <select value={taskStatusFilter} onChange={(e) => setTaskStatusFilter(e.target.value)} className={selectClass}>
              <option value="All">All Statuses</option>
              {TASK_STATUSES.map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
            <div className="flex items-center gap-2 text-xs text-slate-500">
              <span>{tasks.length} task(s)</span>
              {settings && !settings.whatsAppConfigured && !settings.emailConfigured && (
                <button
                  type="button"
                  onClick={() => setActiveTab('settings')}
                  className="ml-auto font-medium text-amber-700 underline hover:text-amber-900"
                >
                  Configure API
                </button>
              )}
            </div>
          </div>

          {tasks.length === 0 ? (
            <div className="rounded-lg border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">
              No tasks created yet. Click <strong>New Task</strong> to assign a task and send one-click WhatsApp or Email alerts.
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3">
              {tasks.map((task) => (
                <div
                  key={task.id}
                  className="rounded-lg border border-slate-200 bg-white p-4 shadow-sm transition-colors hover:border-slate-300"
                >
                  <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
                    <div className="space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs font-semibold text-[#1E3A5F]">{task.taskCode}</span>
                        <h3 className="text-sm font-semibold text-slate-900">{task.title}</h3>
                        <span className={`rounded border px-2 py-0.5 text-[11px] font-medium ${statusBadgeClasses(task.isOverdue ? 'Overdue' : task.status)}`}>
                          {task.isOverdue ? 'Overdue' : task.status}
                        </span>
                        <span className="rounded border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-slate-600">
                          {task.priority}
                        </span>
                        <span className="text-xs text-slate-500">{task.department}</span>
                      </div>
                      {task.description && <p className="text-xs text-slate-600">{task.description}</p>}
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500">
                        <span><strong>Assigned:</strong> {task.assignedName || 'Unassigned'}</span>
                        <span><strong>Mobile:</strong> {task.assignedPhone || '—'}</span>
                        <span><strong>Email:</strong> {task.assignedEmail || '—'}</span>
                        <span><strong>Assigned Date:</strong> {task.assignedDate || '—'}</span>
                        <span><strong>Target Date:</strong> {task.dueDate || '—'}</span>
                      </div>
                      <div className="flex flex-wrap items-center gap-3 pt-0.5 text-[11px] text-slate-500">
                        <span>WhatsApp: {task.whatsappCount}</span>
                        <span>Email: {task.emailCount}</span>
                        {task.failedCount > 0 && <span className="font-semibold text-rose-600">Failed: {task.failedCount}</span>}
                        {task.lastSentAt && <span>Last sent: {fmtDateTime(task.lastSentAt)}</span>}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 lg:justify-end">
                      <button
                        type="button"
                        onClick={() => openComposer(task, 'WhatsApp', 'TASK_ASSIGNED')}
                        className="inline-flex items-center gap-1 rounded border border-emerald-600 bg-emerald-50 px-2.5 py-1.5 text-xs font-medium text-emerald-700 hover:bg-emerald-100"
                      >
                        <MessageSquare className="h-3.5 w-3.5" /> WhatsApp
                      </button>
                      <button
                        type="button"
                        onClick={() => openComposer(task, 'Email', 'TASK_ASSIGNED')}
                        className="inline-flex items-center gap-1 rounded border border-sky-600 bg-sky-50 px-2.5 py-1.5 text-xs font-medium text-sky-700 hover:bg-sky-100"
                      >
                        <Mail className="h-3.5 w-3.5" /> Email
                      </button>
                      <button
                        type="button"
                        onClick={() => openComposer(task, 'WhatsApp', 'MANUAL_FOLLOWUP')}
                        className="inline-flex items-center gap-1 rounded border border-amber-500 bg-amber-50 px-2.5 py-1.5 text-xs font-medium text-amber-800 hover:bg-amber-100"
                      >
                        <Bell className="h-3.5 w-3.5" /> Reminder
                      </button>
                      <button
                        type="button"
                        onClick={() => openComposer(task, 'Email', 'ESCALATION')}
                        className="inline-flex items-center gap-1 rounded border border-rose-500 bg-rose-50 px-2.5 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-100"
                      >
                        <AlertTriangle className="h-3.5 w-3.5" /> Escalate
                      </button>
                      <button
                        type="button"
                        onClick={() => void openTaskDrawer(task)}
                        className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                      >
                        <History className="h-3.5 w-3.5" /> History
                      </button>
                      <button
                        type="button"
                        onClick={() => openEditTask(task)}
                        className="rounded border border-slate-200 p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-800"
                        title="Edit task"
                      >
                        <Edit2 className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteConfirmId(task.id)}
                        className="rounded border border-slate-200 p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                        title="Delete task"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  {deleteConfirmId === task.id && (
                    <div className="mt-3 flex items-center justify-between rounded border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
                      <span>Delete task {task.taskCode}? Previous communication logs will be kept for audit.</span>
                      <div className="flex gap-2">
                        <button type="button" onClick={() => setDeleteConfirmId(null)} className="rounded border border-slate-300 bg-white px-2 py-1 text-slate-700">
                          Cancel
                        </button>
                        <button type="button" onClick={() => void handleDeleteTask(task.id)} className="rounded bg-rose-600 px-2.5 py-1 font-medium text-white hover:bg-rose-700">
                          Confirm Delete
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ================= TAB 2: MONITORING DASHBOARD ================= */}
      {activeTab === 'dashboard' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-3 rounded-lg border border-slate-200 bg-white p-3 sm:grid-cols-5">
            <select value={histChannel} onChange={(e) => setHistChannel(e.target.value)} className={selectClass}>
              <option value="All">All Channels</option>
              <option value="WhatsApp">WhatsApp</option>
              <option value="Email">Email</option>
            </select>
            <select value={histDept} onChange={(e) => setHistDept(e.target.value)} className={selectClass}>
              <option value="All">All Departments</option>
              {TASK_DEPARTMENTS.map((d) => <option key={d} value={d}>{d}</option>)}
            </select>
            <select value={histEmp} onChange={(e) => setHistEmp(e.target.value)} className={selectClass}>
              <option value="">All Employees</option>
              {employees.map((emp) => <option key={emp.id} value={String(emp.id)}>{emp.fullName}</option>)}
            </select>
            <input type="date" value={histFrom} onChange={(e) => setHistFrom(e.target.value)} className={inputClass} />
            <input type="date" value={histTo} onChange={(e) => setHistTo(e.target.value)} className={inputClass} />
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {[
              { label: 'WhatsApp Sent', val: dashboard?.kpis.totalWhatsApp ?? 0, tone: 'text-emerald-700', icon: MessageSquare },
              { label: 'Emails Sent', val: dashboard?.kpis.totalEmails ?? 0, tone: 'text-sky-700', icon: Mail },
              { label: 'Delivered / Read', val: dashboard?.kpis.delivered ?? 0, tone: 'text-emerald-700', icon: CheckCircle2 },
              { label: 'Failed Messages', val: dashboard?.kpis.failed ?? 0, tone: 'text-rose-700', icon: XCircle },
              { label: 'Pending Notifications', val: dashboard?.kpis.pending ?? 0, tone: 'text-amber-700', icon: Clock },
              { label: 'Overdue Reminders', val: dashboard?.kpis.overdueReminders ?? 0, tone: 'text-rose-700', icon: AlertTriangle },
              { label: 'Open Tasks', val: dashboard?.kpis.openTasks ?? 0, tone: 'text-slate-800', icon: Bell },
              { label: 'Overdue Tasks', val: dashboard?.kpis.overdueTasks ?? 0, tone: 'text-rose-700', icon: AlertTriangle },
            ].map((k) => {
              const Icon = k.icon;
              return (
                <div key={k.label} className="rounded-lg border border-slate-200 bg-white p-4">
                  <div className="flex items-center justify-between text-xs text-slate-500">
                    <span>{k.label}</span>
                    <Icon className="h-4 w-4 text-slate-400" />
                  </div>
                  <div className={`mt-1.5 text-2xl font-bold ${k.tone}`}>{k.val}</div>
                </div>
              );
            })}
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
              <div className="border-b border-slate-200 px-4 py-3 text-sm font-semibold text-slate-900">
                Department-wise Communication Summary
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-slate-600">
                    <tr>
                      <th className="px-3 py-2">Department</th>
                      <th className="px-3 py-2 text-right">WhatsApp</th>
                      <th className="px-3 py-2 text-right">Email</th>
                      <th className="px-3 py-2 text-right">Delivered</th>
                      <th className="px-3 py-2 text-right">Failed</th>
                      <th className="px-3 py-2 text-right">Overdue</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {(dashboard?.departmentSummary ?? []).length === 0 ? (
                      <tr><td colSpan={6} className="px-3 py-6 text-center text-slate-400">No communication records in selected filter.</td></tr>
                    ) : (
                      (dashboard?.departmentSummary ?? []).map((r) => (
                        <tr key={r.department}>
                          <td className="px-3 py-2 font-medium text-slate-800">{r.department}</td>
                          <td className="px-3 py-2 text-right text-emerald-700">{r.whatsapp}</td>
                          <td className="px-3 py-2 text-right text-sky-700">{r.email}</td>
                          <td className="px-3 py-2 text-right">{r.delivered}</td>
                          <td className="px-3 py-2 text-right text-rose-600">{r.failed}</td>
                          <td className="px-3 py-2 text-right text-amber-700">{r.overdueReminders}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
              <div className="border-b border-slate-200 px-4 py-3 text-sm font-semibold text-slate-900">
                Employee-wise Task Notification Summary
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-slate-600">
                    <tr>
                      <th className="px-3 py-2">Employee</th>
                      <th className="px-3 py-2">Department</th>
                      <th className="px-3 py-2 text-right">WhatsApp</th>
                      <th className="px-3 py-2 text-right">Email</th>
                      <th className="px-3 py-2 text-right">Failed</th>
                      <th className="px-3 py-2">Last Sent</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {(dashboard?.employeeSummary ?? []).length === 0 ? (
                      <tr><td colSpan={6} className="px-3 py-6 text-center text-slate-400">No communication records in selected filter.</td></tr>
                    ) : (
                      (dashboard?.employeeSummary ?? []).map((r) => (
                        <tr key={r.employeeKey}>
                          <td className="px-3 py-2 font-medium text-slate-800">{r.employeeName}</td>
                          <td className="px-3 py-2 text-slate-600">{r.department}</td>
                          <td className="px-3 py-2 text-right text-emerald-700">{r.whatsapp}</td>
                          <td className="px-3 py-2 text-right text-sky-700">{r.email}</td>
                          <td className="px-3 py-2 text-right text-rose-600">{r.failed}</td>
                          <td className="px-3 py-2 text-slate-500">{fmtDateTime(r.lastSentAt)}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ================= TAB 3: COMMUNICATION HISTORY ================= */}
      {activeTab === 'history' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-2 rounded-lg border border-slate-200 bg-white p-3 sm:grid-cols-6">
            <input
              type="text"
              placeholder="Search task, recipient, message..."
              value={histSearch}
              onChange={(e) => setHistSearch(e.target.value)}
              className={`${inputClass} sm:col-span-2`}
            />
            <select value={histChannel} onChange={(e) => setHistChannel(e.target.value)} className={selectClass}>
              <option value="All">All Channels</option>
              <option value="WhatsApp">WhatsApp</option>
              <option value="Email">Email</option>
            </select>
            <select value={histStatus} onChange={(e) => setHistStatus(e.target.value)} className={selectClass}>
              <option value="All">All Status</option>
              <option value="Sent">Sent</option>
              <option value="Delivered">Delivered</option>
              <option value="Read">Read</option>
              <option value="Pending">Pending</option>
              <option value="Failed">Failed</option>
            </select>
            <select value={histDept} onChange={(e) => setHistDept(e.target.value)} className={selectClass}>
              <option value="All">All Depts</option>
              {TASK_DEPARTMENTS.map((d) => <option key={d} value={d}>{d}</option>)}
            </select>
            <select value={histEmp} onChange={(e) => setHistEmp(e.target.value)} className={selectClass}>
              <option value="">All Employees</option>
              {employees.map((emp) => <option key={emp.id} value={String(emp.id)}>{emp.fullName}</option>)}
            </select>
          </div>

          <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-600">
                  <tr>
                    <th className="px-3 py-2.5">Date & Time</th>
                    <th className="px-3 py-2.5">Channel</th>
                    <th className="px-3 py-2.5">Task</th>
                    <th className="px-3 py-2.5">Recipient</th>
                    <th className="px-3 py-2.5">Subject / Event</th>
                    <th className="px-3 py-2.5">Sent By</th>
                    <th className="px-3 py-2.5">Status</th>
                    <th className="px-3 py-2.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {logs.length === 0 ? (
                    <tr><td colSpan={8} className="px-4 py-8 text-center text-slate-400">No communication history recorded yet.</td></tr>
                  ) : (
                    logs.map((l) => (
                      <React.Fragment key={l.id}>
                        <tr className="hover:bg-slate-50">
                          <td className="whitespace-nowrap px-3 py-2 text-slate-600">{fmtDateTime(l.sentAt)}</td>
                          <td className="px-3 py-2">
                            <span className={`font-medium ${l.channel === 'WhatsApp' ? 'text-emerald-700' : 'text-sky-700'}`}>
                              {l.channel}
                            </span>
                          </td>
                          <td className="px-3 py-2">
                            <div className="font-mono text-[11px] text-slate-500">{l.taskCode || l.sourceType.toUpperCase()}</div>
                            <div className="font-medium text-slate-800">{l.taskTitle}</div>
                          </td>
                          <td className="px-3 py-2">
                            <div className="font-medium text-slate-800">{l.recipientName}</div>
                            <div className="text-[11px] text-slate-500">{l.recipientContact}</div>
                          </td>
                          <td className="max-w-xs truncate px-3 py-2 text-slate-700">
                            {l.subject || COMMS_EVENT_LABELS[l.eventType as CommsEventType] || l.eventType}
                          </td>
                          <td className="px-3 py-2 text-slate-600">{l.sentBy}</td>
                          <td className="px-3 py-2">
                            <span className={`rounded border px-2 py-0.5 text-[11px] font-medium ${statusBadgeClasses(l.deliveryStatus)}`}>
                              {l.deliveryStatus}
                            </span>
                          </td>
                          <td className="whitespace-nowrap px-3 py-2 text-right">
                            <div className="flex items-center justify-end gap-1.5">
                              <button
                                type="button"
                                onClick={() => setExpandedLogId(expandedLogId === l.id ? null : l.id)}
                                className="rounded border border-slate-200 px-2 py-1 text-[11px] text-slate-600 hover:bg-slate-100"
                              >
                                {expandedLogId === l.id ? 'Hide' : 'Details'}
                              </button>
                              {l.deliveryStatus === 'Failed' && (
                                <button
                                  type="button"
                                  onClick={() => void handleRetryLog(l.id)}
                                  className="rounded border border-rose-500 bg-rose-50 px-2 py-1 text-[11px] font-medium text-rose-700 hover:bg-rose-100"
                                >
                                  Retry
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                        {expandedLogId === l.id && (
                          <tr className="bg-slate-50">
                            <td colSpan={8} className="space-y-2 px-4 py-3 text-xs">
                              <pre className="whitespace-pre-wrap rounded border border-slate-200 bg-white p-3 font-mono text-[11px] text-slate-700">
                                {l.messageBody}
                              </pre>
                              {l.errorReason && (
                                <div className="text-rose-700"><strong>Failure Reason:</strong> {l.errorReason}</div>
                              )}
                              {l.providerMessageId && (
                                <div className="text-slate-600"><strong>Provider Message ID:</strong> {l.providerMessageId}</div>
                              )}
                              {l.retryCount > 0 && (
                                <div className="text-slate-600"><strong>Retry Count:</strong> {l.retryCount}</div>
                              )}
                              {l.apiResponse && (
                                <div className="truncate text-[11px] text-slate-500"><strong>API Response:</strong> {l.apiResponse}</div>
                              )}
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ================= TAB 4: AUTO REMINDERS ================= */}
      {activeTab === 'reminders' && settings && (
        <div className="rounded-lg border border-slate-200 bg-white p-5 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-3">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">Automatic Task Reminder Rules</h3>
              <p className="text-xs text-slate-500">
                Duplicate prevention is enforced per task, event, channel, and reminder window.
                {settings.lastSweepAt ? ` Last sweep: ${fmtDateTime(settings.lastSweepAt)}` : ''}
              </p>
            </div>
            {canEditSettings && (
              <button type="button" onClick={() => void handleRunSweep()} disabled={runningSweep} className={btnSecondary}>
                <RefreshCw className={`h-3.5 w-3.5 ${runningSweep ? 'animate-spin' : ''}`} />
                {runningSweep ? 'Running...' : 'Run Reminder Sweep Now'}
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <label className="flex items-center gap-2.5 rounded border border-slate-200 p-3 text-sm font-medium text-slate-800">
              <input
                type="checkbox"
                checked={settings.autoRemindersEnabled}
                disabled={!canEditSettings}
                onChange={(e) => setSettings({ ...settings, autoRemindersEnabled: e.target.checked })}
              />
              Enable Automatic Reminders
            </label>
            <label className="flex items-center gap-2.5 rounded border border-slate-200 p-3 text-sm text-slate-700">
              <input
                type="checkbox"
                checked={settings.enableWhatsApp}
                disabled={!canEditSettings}
                onChange={(e) => setSettings({ ...settings, enableWhatsApp: e.target.checked })}
              />
              Send via WhatsApp
            </label>
            <label className="flex items-center gap-2.5 rounded border border-slate-200 p-3 text-sm text-slate-700">
              <input
                type="checkbox"
                checked={settings.enableEmail}
                disabled={!canEditSettings}
                onChange={(e) => setSettings({ ...settings, enableEmail: e.target.checked })}
              />
              Send via Email
            </label>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <FormField label="Approaching Deadline (Hours Before)">
              <input
                type="number"
                min={1}
                max={720}
                value={settings.approachingHoursBefore}
                disabled={!canEditSettings}
                onChange={(e) => setSettings({ ...settings, approachingHoursBefore: Number(e.target.value) })}
                className={inputClass}
              />
            </FormField>
            <FormField label="Pending Reminder Interval (Hours)">
              <input
                type="number"
                min={1}
                max={720}
                value={settings.pendingIntervalHours}
                disabled={!canEditSettings}
                onChange={(e) => setSettings({ ...settings, pendingIntervalHours: Number(e.target.value) })}
                className={inputClass}
              />
            </FormField>
            <FormField label="Overdue Reminder Interval (Hours)">
              <input
                type="number"
                min={1}
                max={720}
                value={settings.overdueIntervalHours}
                disabled={!canEditSettings}
                onChange={(e) => setSettings({ ...settings, overdueIntervalHours: Number(e.target.value) })}
                className={inputClass}
              />
            </FormField>
          </div>

          <div>
            <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Notification Events</div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {(Object.keys(settings.enabledEvents) as Array<keyof EnabledEventsMap>).map((evKey) => (
                <label key={evKey} className="flex items-center gap-2 rounded border border-slate-200 px-3 py-2 text-xs text-slate-700">
                  <input
                    type="checkbox"
                    checked={settings.enabledEvents[evKey]}
                    disabled={!canEditSettings}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        enabledEvents: { ...settings.enabledEvents, [evKey]: e.target.checked },
                      })
                    }
                  />
                  {COMMS_EVENT_LABELS[evKey]}
                </label>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <FormField label="Default Escalation Mobile (Management)">
              <input
                type="tel"
                value={settings.escalationPhone}
                disabled={!canEditSettings}
                onChange={(e) => setSettings({ ...settings, escalationPhone: e.target.value })}
                placeholder="919566566888"
                className={inputClass}
              />
            </FormField>
            <FormField label="Default Escalation Email (Management)">
              <input
                type="email"
                value={settings.escalationEmail}
                disabled={!canEditSettings}
                onChange={(e) => setSettings({ ...settings, escalationEmail: e.target.value })}
                placeholder="management@ayngaranapparels.com"
                className={inputClass}
              />
            </FormField>
          </div>

          {canEditSettings ? (
            <div className="flex justify-end border-t border-slate-200 pt-3">
              <button type="button" onClick={() => void handleSaveSettings()} disabled={savingSettings} className={btnPrimary}>
                {savingSettings ? 'Saving...' : 'Save Reminder Rules'}
              </button>
            </div>
          ) : (
            <p className="text-xs text-slate-500">Only the Managing Director (Admin) can modify automatic reminder settings.</p>
          )}
        </div>
      )}

      {/* ================= TAB 5: API SETTINGS ================= */}
      {activeTab === 'settings' && settings && (
        <form onSubmit={(e) => void handleSaveSettings(e)} className="space-y-5">
          {!canEditSettings && (
            <div className="flex items-center gap-2 rounded border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-800">
              <Shield className="h-4 w-4" /> View-only mode. Only the Managing Director (Admin) can configure WhatsApp & SMTP credentials.
            </div>
          )}

          {/* Meta WhatsApp Cloud API */}
          <div className="rounded-lg border border-slate-200 bg-white p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3">
              <div className="flex items-center gap-2">
                <MessageSquare className="h-4 w-4 text-emerald-600" />
                <h3 className="text-sm font-semibold text-slate-900">Meta WhatsApp Business Cloud API</h3>
              </div>
              <span className={`rounded border px-2 py-0.5 text-[11px] font-medium ${settings.whatsAppConfigured ? 'border-emerald-200 bg-emerald-50 text-emerald-700' : 'border-amber-200 bg-amber-50 text-amber-700'}`}>
                {settings.whatsAppConfigured ? 'Configured' : 'Not Configured'}
              </span>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <FormField label="WhatsApp Business Account ID (WABA ID)">
                <input
                  type="text"
                  value={settings.wabaId}
                  disabled={!canEditSettings}
                  onChange={(e) => setSettings({ ...settings, wabaId: e.target.value })}
                  className={inputClass}
                />
              </FormField>
              <FormField label="Phone Number ID">
                <input
                  type="text"
                  value={settings.phoneNumberId}
                  disabled={!canEditSettings}
                  onChange={(e) => setSettings({ ...settings, phoneNumberId: e.target.value })}
                  className={inputClass}
                />
              </FormField>
              <FormField label={`Access Token (Write-only · ${settings.hasWhatsAppAccessToken ? `Saved via ${settings.sources.whatsappAccessToken.toUpperCase()}` : 'Not set'})`}>
                <input
                  type="password"
                  value={secretInputs.whatsappAccessToken}
                  disabled={!canEditSettings}
                  onChange={(e) => setSecretInputs({ ...secretInputs, whatsappAccessToken: e.target.value })}
                  placeholder={settings.hasWhatsAppAccessToken ? 'Leave blank to keep existing token' : 'Enter Meta permanent token'}
                  autoComplete="new-password"
                  className={inputClass}
                />
              </FormField>
              <FormField label={`Webhook Verify Token (Write-only · ${settings.hasWebhookVerifyToken ? `Saved via ${settings.sources.webhookVerifyToken.toUpperCase()}` : 'Not set'})`}>
                <input
                  type="password"
                  value={secretInputs.webhookVerifyToken}
                  disabled={!canEditSettings}
                  onChange={(e) => setSecretInputs({ ...secretInputs, webhookVerifyToken: e.target.value })}
                  placeholder={settings.hasWebhookVerifyToken ? 'Leave blank to keep existing token' : 'Enter custom verify string'}
                  autoComplete="new-password"
                  className={inputClass}
                />
              </FormField>
              <FormField label={`Meta App Secret (Optional HMAC check · ${settings.hasAppSecret ? `Saved via ${settings.sources.whatsappAppSecret.toUpperCase()}` : 'Not set'})`}>
                <input
                  type="password"
                  value={secretInputs.whatsappAppSecret}
                  disabled={!canEditSettings}
                  onChange={(e) => setSecretInputs({ ...secretInputs, whatsappAppSecret: e.target.value })}
                  placeholder={settings.hasAppSecret ? 'Leave blank to keep existing secret' : 'Enter Meta App Secret'}
                  autoComplete="new-password"
                  className={inputClass}
                />
              </FormField>
              <FormField label="Approved Template Name & Language">
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={settings.defaultTemplateName}
                    disabled={!canEditSettings}
                    onChange={(e) => setSettings({ ...settings, defaultTemplateName: e.target.value })}
                    className={inputClass}
                    placeholder="task_notification"
                  />
                  <input
                    type="text"
                    value={settings.templateLanguage}
                    disabled={!canEditSettings}
                    onChange={(e) => setSettings({ ...settings, templateLanguage: e.target.value })}
                    className={`${inputClass} w-20`}
                    placeholder="en"
                  />
                </div>
              </FormField>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 rounded bg-slate-50 px-3 py-2 text-xs text-slate-600">
              <div className="truncate">
                <strong>Webhook Callback URL:</strong> <span className="font-mono">{webhookFullUrl}</span>
              </div>
              <button type="button" onClick={() => void copyWebhookUrl()} className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2 py-1 text-[11px] hover:bg-slate-100">
                <Copy className="h-3 w-3" /> Copy
              </button>
            </div>

            <label className="flex items-center gap-2 text-xs text-slate-700">
              <input
                type="checkbox"
                checked={settings.useTemplate}
                disabled={!canEditSettings}
                onChange={(e) => setSettings({ ...settings, useTemplate: e.target.checked })}
              />
              Use approved WhatsApp message template for business-initiated notifications
            </label>

            {canEditSettings && (
              <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
                <input
                  type="tel"
                  value={testRecipientWa}
                  onChange={(e) => setTestRecipientWa(e.target.value)}
                  placeholder="Test mobile (e.g. 919876543210)"
                  className={`${inputClass} max-w-xs`}
                />
                <button type="button" onClick={() => void handleTestChannel('WhatsApp')} className={btnTeal}>
                  Send Test WhatsApp
                </button>
              </div>
            )}
          </div>

          {/* SMTP Email Settings */}
          <div className="rounded-lg border border-slate-200 bg-white p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3">
              <div className="flex items-center gap-2">
                <Mail className="h-4 w-4 text-sky-600" />
                <h3 className="text-sm font-semibold text-slate-900">Email Service (SMTP / Gmail App Password)</h3>
              </div>
              <span className={`rounded border px-2 py-0.5 text-[11px] font-medium ${settings.emailConfigured ? 'border-emerald-200 bg-emerald-50 text-emerald-700' : 'border-amber-200 bg-amber-50 text-amber-700'}`}>
                {settings.emailConfigured ? 'Configured' : 'Not Configured'}
              </span>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <FormField label="SMTP Host">
                <input
                  type="text"
                  value={settings.smtpHost}
                  disabled={!canEditSettings}
                  onChange={(e) => setSettings({ ...settings, smtpHost: e.target.value })}
                  className={inputClass}
                />
              </FormField>
              <FormField label="SMTP Port">
                <input
                  type="number"
                  value={settings.smtpPort}
                  disabled={!canEditSettings}
                  onChange={(e) => setSettings({ ...settings, smtpPort: Number(e.target.value) })}
                  className={inputClass}
                />
              </FormField>
              <FormField label="Sender Name">
                <input
                  type="text"
                  value={settings.senderName}
                  disabled={!canEditSettings}
                  onChange={(e) => setSettings({ ...settings, senderName: e.target.value })}
                  className={inputClass}
                />
              </FormField>
              <FormField label="SMTP Username / Login Email">
                <input
                  type="text"
                  value={settings.smtpUser}
                  disabled={!canEditSettings}
                  onChange={(e) => setSettings({ ...settings, smtpUser: e.target.value })}
                  className={inputClass}
                />
              </FormField>
              <FormField label="Sender Email Address">
                <input
                  type="email"
                  value={settings.senderEmail}
                  disabled={!canEditSettings}
                  onChange={(e) => setSettings({ ...settings, senderEmail: e.target.value })}
                  className={inputClass}
                />
              </FormField>
              <FormField label={`SMTP Password / App Password (Write-only · ${settings.hasSmtpPass ? `Saved via ${settings.sources.smtpPass.toUpperCase()}` : 'Not set'})`}>
                <input
                  type="password"
                  value={secretInputs.smtpPass}
                  disabled={!canEditSettings}
                  onChange={(e) => setSecretInputs({ ...secretInputs, smtpPass: e.target.value })}
                  placeholder={settings.hasSmtpPass ? 'Leave blank to keep existing password' : 'Enter SMTP / Gmail App Password'}
                  autoComplete="new-password"
                  className={inputClass}
                />
              </FormField>
            </div>

            <label className="flex items-center gap-2 text-xs text-slate-700">
              <input
                type="checkbox"
                checked={settings.smtpSecure}
                disabled={!canEditSettings}
                onChange={(e) => setSettings({ ...settings, smtpSecure: e.target.checked })}
              />
              Use SSL/TLS (enable for port 465; leave unchecked for STARTTLS port 587)
            </label>

            {canEditSettings && (
              <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
                <input
                  type="email"
                  value={testRecipientEmail}
                  onChange={(e) => setTestRecipientEmail(e.target.value)}
                  placeholder="Test email address"
                  className={`${inputClass} max-w-xs`}
                />
                <button type="button" onClick={() => void handleTestChannel('Email')} className={btnSecondary}>
                  Send Test Email
                </button>
              </div>
            )}
          </div>

          {canEditSettings && (
            <div className="flex justify-end">
              <button type="submit" disabled={savingSettings} className={btnPrimary}>
                {savingSettings ? 'Saving...' : 'Save API Settings Securely'}
              </button>
            </div>
          )}
        </form>
      )}

      {/* ================= CREATE / EDIT TASK MODAL ================= */}
      {showTaskForm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-lg border border-slate-200 bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
              <h3 className="text-sm font-semibold text-slate-900">
                {editingTask ? `Edit Task (${editingTask.taskCode})` : 'Create & Assign New Task'}
              </h3>
              <button type="button" onClick={() => setShowTaskForm(false)} className="rounded p-1 text-slate-400 hover:bg-slate-100">
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={(e) => void handleSaveTask(e)} className="space-y-4 p-5">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <FormField label="Task Name *">
                  <input
                    type="text"
                    required
                    value={taskForm.title}
                    onChange={(e) => setTaskForm({ ...taskForm, title: e.target.value })}
                    className={inputClass}
                  />
                </FormField>
                <FormField label="Department">
                  <select
                    value={taskForm.department}
                    onChange={(e) => setTaskForm({ ...taskForm, department: e.target.value })}
                    className={selectClass}
                  >
                    {TASK_DEPARTMENTS.map((d) => <option key={d} value={d}>{d}</option>)}
                  </select>
                </FormField>
                <FormField label="Assign Employee (from HR Master)">
                  <select
                    value={taskForm.assignedEmployeeId}
                    onChange={(e) => handleTaskEmployeeChange(e.target.value)}
                    className={selectClass}
                  >
                    <option value="">-- Select Employee --</option>
                    {employees.map((emp) => (
                      <option key={emp.id} value={String(emp.id)}>
                        {emp.fullName} · {emp.department}
                      </option>
                    ))}
                  </select>
                </FormField>
                <FormField label="Department Head (for Escalations)">
                  <select
                    value={taskForm.departmentHeadEmployeeId}
                    onChange={(e) => setTaskForm({ ...taskForm, departmentHeadEmployeeId: e.target.value })}
                    className={selectClass}
                  >
                    <option value="">-- Default Management Contact --</option>
                    {employees.map((emp) => (
                      <option key={emp.id} value={String(emp.id)}>
                        {emp.fullName} · {emp.designation || emp.department}
                      </option>
                    ))}
                  </select>
                </FormField>
                <FormField label="Mobile Number">
                  <input
                    type="tel"
                    value={taskForm.assignedPhone}
                    onChange={(e) => setTaskForm({ ...taskForm, assignedPhone: e.target.value })}
                    className={inputClass}
                  />
                </FormField>
                <FormField label="Email Address">
                  <input
                    type="email"
                    value={taskForm.assignedEmail}
                    onChange={(e) => setTaskForm({ ...taskForm, assignedEmail: e.target.value })}
                    className={inputClass}
                  />
                </FormField>
                <FormField label="Priority">
                  <select
                    value={taskForm.priority}
                    onChange={(e) => setTaskForm({ ...taskForm, priority: e.target.value })}
                    className={selectClass}
                  >
                    {TASK_PRIORITIES.map((p) => <option key={p} value={p}>{p}</option>)}
                  </select>
                </FormField>
                <FormField label="Status">
                  <select
                    value={taskForm.status}
                    onChange={(e) => setTaskForm({ ...taskForm, status: e.target.value })}
                    className={selectClass}
                  >
                    {TASK_STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
                  </select>
                </FormField>
                <FormField label="Assigned Date">
                  <input
                    type="date"
                    value={taskForm.assignedDate}
                    onChange={(e) => setTaskForm({ ...taskForm, assignedDate: e.target.value })}
                    className={inputClass}
                  />
                </FormField>
                <FormField label="Target Completion Date">
                  <input
                    type="date"
                    value={taskForm.dueDate}
                    onChange={(e) => setTaskForm({ ...taskForm, dueDate: e.target.value })}
                    className={inputClass}
                  />
                </FormField>
                <FormField label="Linked Order (Optional)">
                  <select
                    value={taskForm.orderId}
                    onChange={(e) => setTaskForm({ ...taskForm, orderId: e.target.value })}
                    className={selectClass}
                  >
                    <option value="">-- None --</option>
                    {orders.map((o) => (
                      <option key={o.id} value={String(o.id)}>
                        {o.orderNo} ({o.styleNumber})
                      </option>
                    ))}
                  </select>
                </FormField>
                <div className="flex items-end gap-4 pb-2">
                  <label className="flex items-center gap-2 text-xs text-slate-700">
                    <input
                      type="checkbox"
                      checked={taskForm.requiresApproval}
                      onChange={(e) => setTaskForm({ ...taskForm, requiresApproval: e.target.checked })}
                    />
                    Requires Approval
                  </label>
                  {!editingTask && (
                    <label className="flex items-center gap-2 text-xs text-slate-700">
                      <input
                        type="checkbox"
                        checked={taskForm.sendAutoNotify}
                        onChange={(e) => setTaskForm({ ...taskForm, sendAutoNotify: e.target.checked })}
                      />
                      Auto-Notify if Enabled
                    </label>
                  )}
                </div>
              </div>
              <FormField label="Task Description">
                <textarea
                  rows={3}
                  value={taskForm.description}
                  onChange={(e) => setTaskForm({ ...taskForm, description: e.target.value })}
                  className={textareaClass}
                />
              </FormField>
              <div className="flex justify-end gap-2 border-t border-slate-200 pt-3">
                <button type="button" onClick={() => setShowTaskForm(false)} className={btnSecondary}>Cancel</button>
                <button type="submit" className={btnPrimary}>{editingTask ? 'Save Changes' : 'Create Task'}</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ================= PER-TASK HISTORY DRAWER ================= */}
      {historyDrawerTask && (
        <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/40">
          <div className="flex h-full w-full max-w-xl flex-col bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">Communication History</h3>
                <p className="text-xs text-slate-500">{historyDrawerTask.taskCode} · {historyDrawerTask.title}</p>
              </div>
              <button type="button" onClick={() => setHistoryDrawerTask(null)} className="rounded p-1 text-slate-400 hover:bg-slate-100">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex-1 space-y-3 overflow-y-auto p-4">
              {taskDrawerLogs.length === 0 ? (
                <div className="rounded border border-slate-200 bg-slate-50 p-6 text-center text-xs text-slate-500">
                  No WhatsApp or Email messages sent for this task yet.
                </div>
              ) : (
                taskDrawerLogs.map((l) => (
                  <div key={l.id} className="space-y-1.5 rounded-lg border border-slate-200 bg-white p-3 text-xs">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <span className={`font-semibold ${l.channel === 'WhatsApp' ? 'text-emerald-700' : 'text-sky-700'}`}>
                          {l.channel}
                        </span>
                        <span className={`rounded border px-1.5 py-0.5 text-[10px] font-medium ${statusBadgeClasses(l.deliveryStatus)}`}>
                          {l.deliveryStatus}
                        </span>
                      </div>
                      <span className="text-[11px] text-slate-500">{fmtDateTime(l.sentAt)}</span>
                    </div>
                    <div className="text-slate-700">
                      <strong>To:</strong> {l.recipientName} ({l.recipientContact})
                    </div>
                    {l.subject && <div className="text-slate-700"><strong>Subject:</strong> {l.subject}</div>}
                    <pre className="whitespace-pre-wrap rounded bg-slate-50 p-2 font-mono text-[11px] text-slate-700">
                      {l.messageBody}
                    </pre>
                    <div className="flex items-center justify-between text-[11px] text-slate-500">
                      <span>Sent by: {l.sentBy}</span>
                      {l.deliveryStatus === 'Failed' && (
                        <button
                          type="button"
                          onClick={() => void handleRetryLog(l.id)}
                          className="rounded border border-rose-500 bg-rose-50 px-2 py-0.5 font-medium text-rose-700 hover:bg-rose-100"
                        >
                          Retry
                        </button>
                      )}
                    </div>
                    {l.errorReason && <div className="text-[11px] text-rose-700"><strong>Error:</strong> {l.errorReason}</div>}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* ================= ONE-CLICK COMPOSER MODAL ================= */}
      {composerTarget && (
        <TaskCommsComposerModal
          target={composerTarget}
          employees={employees}
          onClose={() => setComposerTarget(null)}
          onSent={(res) => {
            showToast(res.ok, res.message);
            void Promise.all([loadTasks(), loadLogs(), loadDashboard()]);
          }}
        />
      )}
    </div>
  );
}

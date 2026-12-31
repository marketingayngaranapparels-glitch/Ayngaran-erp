import crypto from 'crypto';
import nodemailer from 'nodemailer';
import { and, desc, eq, ne } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  communicationLogs,
  communicationSettings,
  employees,
  erpTasks,
} from '../db/schema.ts';
import {
  buildEmailTaskBody,
  buildEmailTaskSubject,
  buildWhatsAppTaskMessage,
  normalizeWhatsAppPhone,
  type CommsChannel,
  type CommsEventType,
} from '../lib/comms-templates.ts';

// ================= ENCRYPTION (AES-256-GCM) =================
// Key is derived from COMMS_ENCRYPTION_KEY or SESSION_SECRET in process.env.
// Never uses a hardcoded fallback key string.
const EPHEMERAL_FALLBACK_KEY = crypto.randomBytes(32);

function getEncryptionKey(): Buffer {
  const raw = (process.env.COMMS_ENCRYPTION_KEY || process.env.SESSION_SECRET || '').trim();
  if (!raw) return EPHEMERAL_FALLBACK_KEY;
  return crypto.createHash('sha256').update(raw).digest();
}

export function encryptSecret(plain: string): string {
  const value = String(plain ?? '').trim();
  if (!value) return '';
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getEncryptionKey(), iv);
  const encrypted = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1:${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
}

export function decryptSecret(cipherText: string): string {
  const raw = String(cipherText ?? '').trim();
  if (!raw || !raw.startsWith('v1:')) return '';
  const parts = raw.split(':');
  if (parts.length !== 4) return '';
  try {
    const iv = Buffer.from(parts[1], 'hex');
    const tag = Buffer.from(parts[2], 'hex');
    const encrypted = Buffer.from(parts[3], 'hex');
    const decipher = crypto.createDecipheriv('aes-256-gcm', getEncryptionKey(), iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString('utf8');
  } catch {
    return '';
  }
}

// ================= TYPES =================
export interface EnabledEventsMap {
  TASK_ASSIGNED: boolean;
  APPROACHING_DEADLINE: boolean;
  PENDING_REMINDER: boolean;
  OVERDUE: boolean;
  AWAITING_APPROVAL: boolean;
  COMPLETED: boolean;
  REASSIGNED: boolean;
}

export const DEFAULT_ENABLED_EVENTS: EnabledEventsMap = {
  TASK_ASSIGNED: true,
  APPROACHING_DEADLINE: true,
  PENDING_REMINDER: true,
  OVERDUE: true,
  AWAITING_APPROVAL: true,
  COMPLETED: true,
  REASSIGNED: true,
};

export interface EffectiveCommsConfig {
  settingsId: number | null;
  wabaId: string;
  phoneNumberId: string;
  useTemplate: boolean;
  defaultTemplateName: string;
  templateLanguage: string;
  whatsappAccessToken: string;
  webhookVerifyToken: string;
  whatsappAppSecret: string;
  smtpHost: string;
  smtpPort: number;
  smtpSecure: boolean;
  smtpUser: string;
  senderEmail: string;
  senderName: string;
  smtpPass: string;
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

export interface EmailAttachmentInput {
  filename: string;
  contentType?: string;
  contentBase64: string;
}

export interface DispatchInput {
  sourceType: 'task' | 'tna' | 'test';
  sourceId: number | null;
  taskCode: string;
  taskTitle: string;
  department: string;
  channel: CommsChannel;
  eventType: CommsEventType;
  recipientEmployeeId?: number | null;
  recipientName: string;
  recipientContact: string;
  subject?: string;
  messageBody: string;
  templateName?: string;
  templateParams?: string[];
  attachments?: EmailAttachmentInput[];
  sentByUserId: number | null;
  sentBy: string;
  dedupKey?: string;
  retryLogId?: number | null;
}

// ================= HELPERS =================
function stripHeaderNewlines(value: string): string {
  return String(value ?? '').replace(/[\r\n]+/g, ' ').trim();
}

function isValidEmail(email: string): boolean {
  const s = String(email ?? '').trim();
  if (!s || s.length > 254 || /[\r\n]/.test(s)) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);
}

function parseEnabledEvents(raw: string | undefined | null): EnabledEventsMap {
  try {
    const parsed = JSON.parse(String(raw ?? '{}')) as Partial<EnabledEventsMap>;
    return {
      TASK_ASSIGNED: parsed.TASK_ASSIGNED !== false,
      APPROACHING_DEADLINE: parsed.APPROACHING_DEADLINE !== false,
      PENDING_REMINDER: parsed.PENDING_REMINDER !== false,
      OVERDUE: parsed.OVERDUE !== false,
      AWAITING_APPROVAL: parsed.AWAITING_APPROVAL !== false,
      COMPLETED: parsed.COMPLETED !== false,
      REASSIGNED: parsed.REASSIGNED !== false,
    };
  } catch {
    return { ...DEFAULT_ENABLED_EVENTS };
  }
}

const MAX_ATTACHMENTS = 5;
const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024; // 5 MB each

export function sanitizeEmailAttachments(raw: unknown): Array<{
  filename: string;
  contentType: string;
  content: Buffer;
  size: number;
}> {
  if (!Array.isArray(raw) || raw.length === 0) return [];
  const out: Array<{ filename: string; contentType: string; content: Buffer; size: number }> = [];
  for (const item of raw.slice(0, MAX_ATTACHMENTS)) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Partial<EmailAttachmentInput>;
    const rawName = String(rec.filename ?? 'attachment').trim();
    const safeName = rawName.replace(/[^a-zA-Z0-9._ -]/g, '_').slice(0, 120) || 'attachment';
    let b64 = String(rec.contentBase64 ?? '').trim();
    if (!b64) continue;
    const commaIdx = b64.indexOf(',');
    if (b64.startsWith('data:') && commaIdx !== -1) {
      b64 = b64.slice(commaIdx + 1);
    }
    const buf = Buffer.from(b64, 'base64');
    if (buf.length === 0 || buf.length > MAX_ATTACHMENT_BYTES) {
      throw new Error(`Attachment "${safeName}" exceeds the 5 MB limit or is empty.`);
    }
    const ct = stripHeaderNewlines(String(rec.contentType ?? 'application/octet-stream')).slice(0, 100);
    out.push({ filename: safeName, contentType: ct || 'application/octet-stream', content: buf, size: buf.length });
  }
  return out;
}

// ================= CONFIG LOAD / SAVE =================
export async function getEffectiveCommsConfig(): Promise<EffectiveCommsConfig> {
  const rows = await db.select().from(communicationSettings).orderBy(communicationSettings.id).limit(1);
  const row = rows[0];

  const envToken = (process.env.WHATSAPP_ACCESS_TOKEN || '').trim();
  const dbToken = row ? decryptSecret(row.whatsappAccessTokenEnc) : '';
  const whatsappAccessToken = dbToken || envToken;

  const envVerify = (process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN || '').trim();
  const dbVerify = row ? decryptSecret(row.webhookVerifyTokenEnc) : '';
  const webhookVerifyToken = dbVerify || envVerify;

  const envSecret = (process.env.WHATSAPP_APP_SECRET || '').trim();
  const dbSecret = row ? decryptSecret(row.whatsappAppSecretEnc) : '';
  const whatsappAppSecret = dbSecret || envSecret;

  const envSmtpPass = (process.env.SMTP_PASS || '').trim();
  const dbSmtpPass = row ? decryptSecret(row.smtpPassEnc) : '';
  const smtpPass = dbSmtpPass || envSmtpPass;

  const envFrom = (process.env.SMTP_FROM || '').trim();
  const envUser = (process.env.SMTP_USER || '').trim();
  const envHost = (process.env.SMTP_HOST || '').trim();
  const envPort = Number(process.env.SMTP_PORT || 0);
  const envSecure = String(process.env.SMTP_SECURE || '').toLowerCase() === 'true';

  const smtpPortRaw = row?.smtpPort || envPort || 587;
  const smtpPort = Number.isInteger(smtpPortRaw) && smtpPortRaw > 0 && smtpPortRaw <= 65535 ? smtpPortRaw : 587;

  return {
    settingsId: row?.id ?? null,
    wabaId: (row?.wabaId || process.env.WHATSAPP_WABA_ID || '').trim(),
    phoneNumberId: (row?.phoneNumberId || process.env.WHATSAPP_PHONE_NUMBER_ID || '').trim(),
    useTemplate: Boolean(row?.useTemplate ?? false),
    defaultTemplateName: (row?.defaultTemplateName || 'task_notification').trim(),
    templateLanguage: (row?.templateLanguage || 'en').trim(),
    whatsappAccessToken,
    webhookVerifyToken,
    whatsappAppSecret,
    smtpHost: (row?.smtpHost || envHost || 'smtp.gmail.com').trim(),
    smtpPort,
    smtpSecure: row ? Boolean(row.smtpSecure) : envSecure,
    smtpUser: (row?.smtpUser || envUser || '').trim(),
    senderEmail: (row?.senderEmail || envFrom || row?.smtpUser || envUser || '').trim(),
    senderName: (row?.senderName || 'Ayngaran Apparels Management').trim(),
    smtpPass,
    autoRemindersEnabled: Boolean(row?.autoRemindersEnabled ?? false),
    approachingHoursBefore: Math.max(1, Math.min(720, Number(row?.approachingHoursBefore ?? 24))),
    pendingIntervalHours: Math.max(1, Math.min(720, Number(row?.pendingIntervalHours ?? 24))),
    overdueIntervalHours: Math.max(1, Math.min(720, Number(row?.overdueIntervalHours ?? 12))),
    enableWhatsApp: row ? Boolean(row.enableWhatsApp) : true,
    enableEmail: row ? Boolean(row.enableEmail) : true,
    enabledEvents: parseEnabledEvents(row?.enabledEventsJson),
    escalationPhone: (row?.escalationPhone || '').trim(),
    escalationEmail: (row?.escalationEmail || '').trim(),
    lastSweepAt: row?.lastSweepAt || '',
    updatedBy: row?.updatedBy || '',
    updatedAt: row?.updatedAt ? new Date(row.updatedAt).toISOString() : null,
    sources: {
      whatsappAccessToken: dbToken ? 'db' : envToken ? 'env' : 'none',
      webhookVerifyToken: dbVerify ? 'db' : envVerify ? 'env' : 'none',
      whatsappAppSecret: dbSecret ? 'db' : envSecret ? 'env' : 'none',
      smtpPass: dbSmtpPass ? 'db' : envSmtpPass ? 'env' : 'none',
    },
  };
}

/** Returns a strictly non-secret view of communication settings safe for the browser. */
export function toPublicCommsSettings(cfg: EffectiveCommsConfig) {
  return {
    wabaId: cfg.wabaId,
    phoneNumberId: cfg.phoneNumberId,
    useTemplate: cfg.useTemplate,
    defaultTemplateName: cfg.defaultTemplateName,
    templateLanguage: cfg.templateLanguage,
    hasWhatsAppAccessToken: Boolean(cfg.whatsappAccessToken),
    hasWebhookVerifyToken: Boolean(cfg.webhookVerifyToken),
    hasAppSecret: Boolean(cfg.whatsappAppSecret),
    whatsAppConfigured: Boolean(cfg.phoneNumberId && cfg.whatsappAccessToken),
    smtpHost: cfg.smtpHost,
    smtpPort: cfg.smtpPort,
    smtpSecure: cfg.smtpSecure,
    smtpUser: cfg.smtpUser,
    senderEmail: cfg.senderEmail,
    senderName: cfg.senderName,
    hasSmtpPass: Boolean(cfg.smtpPass),
    emailConfigured: Boolean(cfg.smtpHost && cfg.smtpUser && cfg.smtpPass && cfg.senderEmail),
    autoRemindersEnabled: cfg.autoRemindersEnabled,
    approachingHoursBefore: cfg.approachingHoursBefore,
    pendingIntervalHours: cfg.pendingIntervalHours,
    overdueIntervalHours: cfg.overdueIntervalHours,
    enableWhatsApp: cfg.enableWhatsApp,
    enableEmail: cfg.enableEmail,
    enabledEvents: cfg.enabledEvents,
    escalationPhone: cfg.escalationPhone,
    escalationEmail: cfg.escalationEmail,
    lastSweepAt: cfg.lastSweepAt,
    updatedBy: cfg.updatedBy,
    updatedAt: cfg.updatedAt,
    sources: cfg.sources,
  };
}

// ================= META WHATSAPP BUSINESS CLOUD API =================
export async function sendWhatsAppMessage(
  cfg: EffectiveCommsConfig,
  args: {
    toPhone: string;
    messageBody: string;
    useTemplate?: boolean;
    templateName?: string;
    templateLanguage?: string;
    templateParams?: string[];
  },
): Promise<{
  ok: boolean;
  status: 'Sent' | 'Failed';
  providerMessageId: string;
  apiResponse: string;
  errorReason: string;
}> {
  const normalizedPhone = normalizeWhatsAppPhone(args.toPhone);
  if (!normalizedPhone || normalizedPhone.length < 10 || normalizedPhone.length > 15) {
    return {
      ok: false,
      status: 'Failed',
      providerMessageId: '',
      apiResponse: '',
      errorReason: 'Invalid or missing employee mobile number.',
    };
  }
  if (!cfg.phoneNumberId || !cfg.whatsappAccessToken) {
    return {
      ok: false,
      status: 'Failed',
      providerMessageId: '',
      apiResponse: '',
      errorReason:
        'WhatsApp Business Cloud API is not configured. Admin must add Phone Number ID and Access Token in API Settings or .env.',
    };
  }

  const endpoint = `https://graph.facebook.com/v21.0/${encodeURIComponent(cfg.phoneNumberId)}/messages`;
  const shouldUseTemplate = args.useTemplate ?? cfg.useTemplate;
  const tplName = (args.templateName || cfg.defaultTemplateName || '').trim();
  const tplLang = (args.templateLanguage || cfg.templateLanguage || 'en').trim();

  const payload =
    shouldUseTemplate && tplName
      ? {
          messaging_product: 'whatsapp',
          recipient_type: 'individual',
          to: normalizedPhone,
          type: 'template',
          template: {
            name: tplName,
            language: { code: tplLang },
            components:
              args.templateParams && args.templateParams.length > 0
                ? [
                    {
                      type: 'body',
                      parameters: args.templateParams.map((p) => ({
                        type: 'text',
                        text: String(p || '—').slice(0, 1024),
                      })),
                    },
                  ]
                : [],
          },
        }
      : {
          messaging_product: 'whatsapp',
          recipient_type: 'individual',
          to: normalizedPhone,
          type: 'text',
          text: {
            preview_url: false,
            body: String(args.messageBody || '').slice(0, 4096),
          },
        };

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    const resp = await fetch(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${cfg.whatsappAccessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
      signal: controller.signal,
    }).finally(() => clearTimeout(timer));

    const text = await resp.text();
    let json: Record<string, any> = {};
    try {
      json = text ? JSON.parse(text) : {};
    } catch {
      json = {};
    }

    if (!resp.ok) {
      const apiErr = json?.error?.message || `Meta API HTTP ${resp.status}`;
      return {
        ok: false,
        status: 'Failed',
        providerMessageId: '',
        apiResponse: text.slice(0, 2000),
        errorReason: apiErr,
      };
    }

    const wamid = String(json?.messages?.[0]?.id ?? '');
    return {
      ok: true,
      status: 'Sent',
      providerMessageId: wamid,
      apiResponse: text.slice(0, 2000),
      errorReason: '',
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Network error calling Meta WhatsApp Cloud API.';
    return {
      ok: false,
      status: 'Failed',
      providerMessageId: '',
      apiResponse: '',
      errorReason: msg,
    };
  }
}

// ================= SMTP EMAIL (NODEMAILER) =================
export async function sendEmailMessage(
  cfg: EffectiveCommsConfig,
  args: {
    toEmail: string;
    subject: string;
    bodyText: string;
    attachments?: Array<{ filename: string; contentType: string; content: Buffer; size: number }>;
  },
): Promise<{
  ok: boolean;
  status: 'Sent' | 'Failed';
  providerMessageId: string;
  apiResponse: string;
  errorReason: string;
}> {
  const cleanTo = stripHeaderNewlines(args.toEmail);
  if (!isValidEmail(cleanTo)) {
    return {
      ok: false,
      status: 'Failed',
      providerMessageId: '',
      apiResponse: '',
      errorReason: 'Invalid or missing employee email address.',
    };
  }
  if (!cfg.smtpHost || !cfg.smtpUser || !cfg.smtpPass || !isValidEmail(cfg.senderEmail)) {
    return {
      ok: false,
      status: 'Failed',
      providerMessageId: '',
      apiResponse: '',
      errorReason:
        'SMTP Email service is not configured. Admin must add SMTP Host, User, Password/App Password, and Sender Email in API Settings or .env.',
    };
  }

  try {
    const transporter = nodemailer.createTransport({
      host: cfg.smtpHost,
      port: cfg.smtpPort,
      secure: cfg.smtpSecure,
      auth: {
        user: cfg.smtpUser,
        pass: cfg.smtpPass,
      },
      connectionTimeout: 15000,
      greetingTimeout: 15000,
      socketTimeout: 20000,
    });

    const cleanSenderName = stripHeaderNewlines(cfg.senderName || 'Ayngaran Apparels Management').replace(/"/g, '');
    const cleanSubject = stripHeaderNewlines(args.subject || 'Task Notification');
    const info = await transporter.sendMail({
      from: `"${cleanSenderName}" <${cfg.senderEmail}>`,
      to: cleanTo,
      subject: cleanSubject,
      text: String(args.bodyText ?? ''),
      attachments: (args.attachments ?? []).map((a) => ({
        filename: a.filename,
        content: a.content,
        contentType: a.contentType,
      })),
    });

    return {
      ok: true,
      status: 'Sent',
      providerMessageId: String(info.messageId ?? ''),
      apiResponse: JSON.stringify({
        accepted: info.accepted,
        rejected: info.rejected,
        response: info.response,
      }).slice(0, 2000),
      errorReason: '',
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'SMTP delivery failed.';
    return {
      ok: false,
      status: 'Failed',
      providerMessageId: '',
      apiResponse: '',
      errorReason: msg,
    };
  }
}

// ================= DISPATCH + AUDIT LOG =================
export async function dispatchCommunication(input: DispatchInput) {
  const cfg = await getEffectiveCommsConfig();

  // Optional duplicate prevention for automatic reminders
  if (input.dedupKey) {
    const existing = await db
      .select({ id: communicationLogs.id })
      .from(communicationLogs)
      .where(and(eq(communicationLogs.dedupKey, input.dedupKey), eq(communicationLogs.channel, input.channel)))
      .limit(1);
    if (existing.length > 0) {
      return { skippedDuplicate: true, log: null, ok: false };
    }
  }

  let contact = String(input.recipientContact ?? '').trim();
  let result: {
    ok: boolean;
    status: 'Sent' | 'Failed';
    providerMessageId: string;
    apiResponse: string;
    errorReason: string;
  };
  let safeAttMeta: Array<{ filename: string; contentType: string; size: number }> = [];

  if (input.channel === 'WhatsApp') {
    contact = normalizeWhatsAppPhone(contact) || contact;
    result = await sendWhatsAppMessage(cfg, {
      toPhone: contact,
      messageBody: input.messageBody,
      templateName: input.templateName,
      templateParams: input.templateParams,
    });
  } else {
    let attachments: Array<{ filename: string; contentType: string; content: Buffer; size: number }> = [];
    try {
      attachments = sanitizeEmailAttachments(input.attachments);
      safeAttMeta = attachments.map((a) => ({
        filename: a.filename,
        contentType: a.contentType,
        size: a.size,
      }));
    } catch (attErr) {
      result = {
        ok: false,
        status: 'Failed',
        providerMessageId: '',
        apiResponse: '',
        errorReason: attErr instanceof Error ? attErr.message : 'Invalid attachment.',
      };
      return persistLog(result);
    }
    result = await sendEmailMessage(cfg, {
      toEmail: contact,
      subject: input.subject || `Task Notification – ${input.taskTitle}`,
      bodyText: input.messageBody,
      attachments,
    });
  }

  return persistLog(result);

  async function persistLog(resObj: {
    ok: boolean;
    status: 'Sent' | 'Failed';
    providerMessageId: string;
    apiResponse: string;
    errorReason: string;
  }) {
    if (input.retryLogId) {
      const prev = await db
        .select()
        .from(communicationLogs)
        .where(eq(communicationLogs.id, input.retryLogId))
        .limit(1);
      const nextRetry = (prev[0]?.retryCount ?? 0) + 1;
      const updated = await db
        .update(communicationLogs)
        .set({
          deliveryStatus: resObj.status,
          providerMessageId: resObj.providerMessageId,
          apiResponse: resObj.apiResponse,
          errorReason: resObj.errorReason,
          retryCount: nextRetry,
          sentAt: new Date(),
          sentByUserId: input.sentByUserId,
          sentBy: input.sentBy,
        })
        .where(eq(communicationLogs.id, input.retryLogId))
        .returning();
      return { skippedDuplicate: false, log: updated[0] ?? null, ok: resObj.ok };
    }

    const inserted = await db
      .insert(communicationLogs)
      .values({
        sourceType: input.sourceType,
        sourceId: input.sourceId,
        taskCode: input.taskCode,
        taskTitle: input.taskTitle,
        department: input.department,
        channel: input.channel,
        eventType: input.eventType,
        recipientEmployeeId: input.recipientEmployeeId ?? null,
        recipientName: input.recipientName,
        recipientContact: contact,
        subject: input.subject || '',
        messageBody: input.messageBody,
        templateName: input.channel === 'WhatsApp' && cfg.useTemplate ? (input.templateName || cfg.defaultTemplateName) : '',
        attachmentsJson: JSON.stringify(safeAttMeta),
        sentByUserId: input.sentByUserId,
        sentBy: input.sentBy,
        deliveryStatus: resObj.status,
        providerMessageId: resObj.providerMessageId,
        apiResponse: resObj.apiResponse,
        errorReason: resObj.errorReason,
        dedupKey: input.dedupKey || '',
        retryCount: 0,
      })
      .returning();

    return { skippedDuplicate: false, log: inserted[0] ?? null, ok: resObj.ok };
  }
}

// ================= TASK EVENT NOTIFICATION HELPER =================
export async function triggerTaskLifecycleEvent(
  task: typeof erpTasks.$inferSelect,
  eventType: CommsEventType,
  triggeredByUserId: number | null,
  triggeredByName: string,
) {
  const cfg = await getEffectiveCommsConfig();
  if (!cfg.autoRemindersEnabled) return { triggered: 0, skipped: 0 };
  if (!(eventType in cfg.enabledEvents)) return { triggered: 0, skipped: 0 };
  if (!cfg.enabledEvents[eventType as keyof EnabledEventsMap]) return { triggered: 0, skipped: 0 };

  let recipientName = task.assignedName || 'Team Member';
  let recipientPhone = task.assignedPhone || '';
  let recipientEmail = task.assignedEmail || '';
  let recipientEmployeeId = task.assignedEmployeeId;

  // For approval requests, notify department head if configured
  if (eventType === 'AWAITING_APPROVAL' && task.departmentHeadEmployeeId) {
    const headRows = await db
      .select()
      .from(employees)
      .where(eq(employees.id, task.departmentHeadEmployeeId))
      .limit(1);
    if (headRows[0]) {
      recipientName = headRows[0].fullName;
      recipientPhone = headRows[0].phone || recipientPhone;
      recipientEmail = headRows[0].email || recipientEmail;
      recipientEmployeeId = headRows[0].id;
    }
  } else if (task.assignedEmployeeId) {
    const empRows = await db
      .select()
      .from(employees)
      .where(eq(employees.id, task.assignedEmployeeId))
      .limit(1);
    if (empRows[0]) {
      recipientName = empRows[0].fullName;
      recipientPhone = empRows[0].phone || recipientPhone;
      recipientEmail = empRows[0].email || recipientEmail;
    }
  }

  const ctx = {
    employeeName: recipientName,
    taskName: task.title,
    department: task.department,
    description: task.description,
    priority: task.priority,
    assignedDate: task.assignedDate,
    dueDate: task.dueDate,
    status: task.status,
  };

  const eventStamp =
    eventType === 'REASSIGNED'
      ? `${recipientEmployeeId ?? recipientPhone}:${new Date().toISOString().slice(0, 13)}`
      : eventType === 'COMPLETED'
        ? 'done'
        : eventType === 'AWAITING_APPROVAL'
          ? new Date().toISOString().slice(0, 10)
          : `assign:${recipientEmployeeId ?? recipientPhone}`;

  const dedupBase = `task:${task.id}:${eventType}:${eventStamp}`;
  let triggered = 0;
  let skipped = 0;

  if (cfg.enableWhatsApp && recipientPhone) {
    const out = await dispatchCommunication({
      sourceType: 'task',
      sourceId: task.id,
      taskCode: task.taskCode,
      taskTitle: task.title,
      department: task.department,
      channel: 'WhatsApp',
      eventType,
      recipientEmployeeId,
      recipientName,
      recipientContact: recipientPhone,
      messageBody: buildWhatsAppTaskMessage(ctx, eventType),
      templateParams: [recipientName, task.title, task.department, task.priority, task.dueDate || '—'],
      sentByUserId: triggeredByUserId,
      sentBy: triggeredByName,
      dedupKey: `${dedupBase}:wa`,
    });
    if (out.skippedDuplicate) skipped++;
    else triggered++;
  }

  if (cfg.enableEmail && recipientEmail) {
    const out = await dispatchCommunication({
      sourceType: 'task',
      sourceId: task.id,
      taskCode: task.taskCode,
      taskTitle: task.title,
      department: task.department,
      channel: 'Email',
      eventType,
      recipientEmployeeId,
      recipientName,
      recipientContact: recipientEmail,
      subject: buildEmailTaskSubject(ctx, eventType),
      messageBody: buildEmailTaskBody(ctx, eventType),
      sentByUserId: triggeredByUserId,
      sentBy: triggeredByName,
      dedupKey: `${dedupBase}:email`,
    });
    if (out.skippedDuplicate) skipped++;
    else triggered++;
  }

  return { triggered, skipped };
}

// ================= AUTOMATIC REMINDER SWEEP =================
let sweepInFlight = false;

export async function runAutomaticReminderSweep(options: { force?: boolean; triggeredBy?: string } = {}) {
  if (sweepInFlight) {
    return { skipped: true, reason: 'Reminder sweep already running.', sentCount: 0, checkedTasks: 0 };
  }
  sweepInFlight = true;
  try {
    const cfg = await getEffectiveCommsConfig();
    if (!options.force && !cfg.autoRemindersEnabled) {
      return { skipped: true, reason: 'Automatic reminders are disabled.', sentCount: 0, checkedTasks: 0 };
    }

    const activeTasks = await db
      .select()
      .from(erpTasks)
      .where(ne(erpTasks.status, 'Completed'))
      .orderBy(desc(erpTasks.id));

    const empRows = await db.select().from(employees);
    const empById = new Map<number, typeof employees.$inferSelect>();
    for (const e of empRows) empById.set(e.id, e);

    const now = Date.now();
    const hourMs = 3600 * 1000;
    const triggeredBy = options.triggeredBy || 'Auto Reminder Scheduler';
    let sentCount = 0;

    for (const task of activeTasks) {
      if (!task.dueDate) continue;
      const dueMs = Date.parse(`${task.dueDate}T18:00:00+05:30`);
      if (!Number.isFinite(dueMs)) continue;

      const emp = task.assignedEmployeeId ? empById.get(task.assignedEmployeeId) : undefined;
      const recipientName = emp?.fullName || task.assignedName || 'Team Member';
      const recipientPhone = emp?.phone || task.assignedPhone || '';
      const recipientEmail = emp?.email || task.assignedEmail || '';

      const hoursToDue = (dueMs - now) / hourMs;
      let eventType: CommsEventType | null = null;
      let bucket = '';

      if (task.status === 'Awaiting Approval' && cfg.enabledEvents.AWAITING_APPROVAL) {
        eventType = 'AWAITING_APPROVAL';
        bucket = String(Math.floor(now / (cfg.pendingIntervalHours * hourMs)));
      } else if (hoursToDue < 0 && cfg.enabledEvents.OVERDUE) {
        eventType = 'OVERDUE';
        bucket = String(Math.floor(now / (cfg.overdueIntervalHours * hourMs)));
        if (task.status !== 'Overdue') {
          await db
            .update(erpTasks)
            .set({ status: 'Overdue', updatedAt: new Date() })
            .where(eq(erpTasks.id, task.id));
        }
      } else if (hoursToDue >= 0 && hoursToDue <= cfg.approachingHoursBefore && cfg.enabledEvents.APPROACHING_DEADLINE) {
        eventType = 'APPROACHING_DEADLINE';
        bucket = task.dueDate;
      } else if (task.status === 'Pending' && cfg.enabledEvents.PENDING_REMINDER) {
        eventType = 'PENDING_REMINDER';
        bucket = String(Math.floor(now / (cfg.pendingIntervalHours * hourMs)));
      }

      if (!eventType) continue;

      const targetEmp =
        eventType === 'AWAITING_APPROVAL' && task.departmentHeadEmployeeId
          ? empById.get(task.departmentHeadEmployeeId)
          : emp;
      const finalName = targetEmp?.fullName || recipientName;
      const finalPhone = targetEmp?.phone || recipientPhone;
      const finalEmail = targetEmp?.email || recipientEmail;
      const finalEmpId = targetEmp?.id ?? task.assignedEmployeeId;

      const ctx = {
        employeeName: finalName,
        taskName: task.title,
        department: task.department,
        description: task.description,
        priority: task.priority,
        assignedDate: task.assignedDate,
        dueDate: task.dueDate,
        status: task.status,
      };
      const dedupBase = `sweep:task:${task.id}:${eventType}:${bucket}`;

      if (cfg.enableWhatsApp && finalPhone) {
        const res = await dispatchCommunication({
          sourceType: 'task',
          sourceId: task.id,
          taskCode: task.taskCode,
          taskTitle: task.title,
          department: task.department,
          channel: 'WhatsApp',
          eventType,
          recipientEmployeeId: finalEmpId,
          recipientName: finalName,
          recipientContact: finalPhone,
          messageBody: buildWhatsAppTaskMessage(ctx, eventType),
          templateParams: [finalName, task.title, task.department, task.priority, task.dueDate],
          sentByUserId: null,
          sentBy: triggeredBy,
          dedupKey: `${dedupBase}:wa`,
        });
        if (!res.skippedDuplicate) sentCount++;
      }

      if (cfg.enableEmail && finalEmail) {
        const res = await dispatchCommunication({
          sourceType: 'task',
          sourceId: task.id,
          taskCode: task.taskCode,
          taskTitle: task.title,
          department: task.department,
          channel: 'Email',
          eventType,
          recipientEmployeeId: finalEmpId,
          recipientName: finalName,
          recipientContact: finalEmail,
          subject: buildEmailTaskSubject(ctx, eventType),
          messageBody: buildEmailTaskBody(ctx, eventType),
          sentByUserId: null,
          sentBy: triggeredBy,
          dedupKey: `${dedupBase}:email`,
        });
        if (!res.skippedDuplicate) sentCount++;
      }
    }

    const sweepStamp = new Date().toISOString();
    if (cfg.settingsId) {
      await db
        .update(communicationSettings)
        .set({ lastSweepAt: sweepStamp, updatedAt: new Date() })
        .where(eq(communicationSettings.id, cfg.settingsId));
    }

    return { skipped: false, sentCount, checkedTasks: activeTasks.length, lastSweepAt: sweepStamp };
  } finally {
    sweepInFlight = false;
  }
}

// ================= META WEBHOOK VERIFICATION & STATUS UPDATE =================
export function verifyMetaWebhookSignature(rawBody: Buffer | string, signatureHeader: string | undefined, appSecret: string): boolean {
  if (!appSecret) return true; // Only enforced when App Secret is configured
  if (!signatureHeader || !signatureHeader.startsWith('sha256=')) return false;
  const expected = crypto.createHmac('sha256', appSecret).update(rawBody).digest('hex');
  const provided = signatureHeader.slice('sha256='.length).trim();
  const a = Buffer.from(expected, 'hex');
  const b = Buffer.from(provided, 'hex');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export async function processWhatsAppWebhookPayload(body: unknown): Promise<number> {
  if (!body || typeof body !== 'object') return 0;
  const root = body as { entry?: Array<{ changes?: Array<{ value?: { statuses?: Array<Record<string, any>> } }> }> };
  let updatedCount = 0;

  for (const entry of root.entry ?? []) {
    for (const change of entry.changes ?? []) {
      const statuses = change?.value?.statuses;
      if (!Array.isArray(statuses)) continue;
      for (const st of statuses) {
        const wamid = String(st?.id ?? '').trim();
        const rawStatus = String(st?.status ?? '').toLowerCase();
        if (!wamid) continue;

        const mapped =
          rawStatus === 'read'
            ? 'Read'
            : rawStatus === 'delivered'
              ? 'Delivered'
              : rawStatus === 'failed'
                ? 'Failed'
                : rawStatus === 'sent'
                  ? 'Sent'
                  : '';
        if (!mapped) continue;

        const errTitle =
          mapped === 'Failed'
            ? String(st?.errors?.[0]?.title || st?.errors?.[0]?.message || 'Delivery failed via Meta webhook')
            : '';

        const res = await db
          .update(communicationLogs)
          .set({
            deliveryStatus: mapped,
            apiResponse: JSON.stringify(st).slice(0, 2000),
            ...(mapped === 'Failed' ? { errorReason: errTitle } : {}),
          })
          .where(eq(communicationLogs.providerMessageId, wamid))
          .returning({ id: communicationLogs.id });
        updatedCount += res.length;
      }
    }
  }
  return updatedCount;
}

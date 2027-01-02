import { and, asc, desc, eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  buyers,
  communicationLogs,
  employees,
  orders,
  purchaseOrders,
  suppliers,
  tnaDelayAlertSettings,
  tnaTasks,
  users,
} from '../db/schema.ts';
import {
  dispatchCommunication,
  getEffectiveCommsConfig,
  toPublicCommsSettings,
} from './comms-service.ts';
import { normalizeWhatsAppPhone } from '../lib/comms-templates.ts';

export const TNA_DEPARTMENTS = [
  'Merchandising',
  'Fabric',
  'Purchasing',
  'Quality',
  'Production',
  'Dispatch',
] as const;

export interface TnaDeptManagerContact {
  name: string;
  phone: string;
  email: string;
}

export type TnaDeptManagersMap = Record<string, TnaDeptManagerContact>;

export interface TnaDelaySettingsDTO {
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
  deptManagers: TnaDeptManagersMap;
  lastSweepAt: string;
  updatedBy: string;
  updatedAt: string | null;
}

export interface TnaDelayedItemDTO {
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
  delayReason: 'Status Delayed' | 'Overdue' | 'Overdue & Delayed';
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
  waDigits: string;
  waAlertText: string;
  emailAlertSubject: string;
  emailAlertBody: string;
}

function getTodayIst(): string {
  // Format current date in Asia/Kolkata (YYYY-MM-DD) for Tiruppur factory operations
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const y = parts.find((p) => p.type === 'year')?.value ?? '';
  const m = parts.find((p) => p.type === 'month')?.value ?? '';
  const d = parts.find((p) => p.type === 'day')?.value ?? '';
  return `${y}-${m}-${d}`;
}

export function computeDaysDelayed(plannedEnd: string, todayStr: string = getTodayIst()): number {
  const pe = String(plannedEnd ?? '').trim().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(pe)) return 0;
  const dueMs = Date.parse(`${pe}T00:00:00+05:30`);
  const todayMs = Date.parse(`${todayStr}T00:00:00+05:30`);
  if (!Number.isFinite(dueMs) || !Number.isFinite(todayMs)) return 0;
  const diffDays = Math.floor((todayMs - dueMs) / 86400000);
  return diffDays > 0 ? diffDays : 0;
}

function isRealEmail(email: string): boolean {
  const s = String(email ?? '').trim();
  if (!s || s.length > 254 || /[\r\n]/.test(s)) return false;
  if (s.toLowerCase().endsWith('.local')) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);
}

function cleanDeptManagersMap(raw: unknown): TnaDeptManagersMap {
  let obj: Record<string, unknown> = {};
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') obj = parsed as Record<string, unknown>;
    } catch {
      obj = {};
    }
  } else if (raw && typeof raw === 'object') {
    obj = raw as Record<string, unknown>;
  }

  const out: TnaDeptManagersMap = {};
  for (const dept of TNA_DEPARTMENTS) {
    const entry = obj[dept];
    if (entry && typeof entry === 'object') {
      const e = entry as Partial<TnaDeptManagerContact>;
      out[dept] = {
        name: String(e.name ?? '').trim().slice(0, 120),
        phone: String(e.phone ?? '').trim().slice(0, 30),
        email: String(e.email ?? '').trim().slice(0, 200),
      };
    } else {
      out[dept] = { name: '', phone: '', email: '' };
    }
  }
  return out;
}

export async function getTnaDelaySettings(): Promise<TnaDelaySettingsDTO> {
  const rows = await db
    .select()
    .from(tnaDelayAlertSettings)
    .orderBy(tnaDelayAlertSettings.id)
    .limit(1);
  const row = rows[0];
  return {
    id: row?.id ?? null,
    enabled: Boolean(row?.enabled ?? false),
    enableWhatsApp: row ? Boolean(row.enableWhatsApp) : true,
    enableEmail: row ? Boolean(row.enableEmail) : true,
    repeatIntervalHours: Math.max(1, Math.min(168, Number(row?.repeatIntervalHours ?? 24))),
    triggerOnDelayedStatus: row ? Boolean(row.triggerOnDelayedStatus) : true,
    alsoNotifyDefaultManager: row ? Boolean(row.alsoNotifyDefaultManager) : true,
    defaultManagerName: String(row?.defaultManagerName ?? '').trim(),
    defaultManagerPhone: String(row?.defaultManagerPhone ?? '').trim(),
    defaultManagerEmail: String(row?.defaultManagerEmail ?? '').trim(),
    deptManagers: cleanDeptManagersMap(row?.deptManagersJson ?? '{}'),
    lastSweepAt: String(row?.lastSweepAt ?? ''),
    updatedBy: String(row?.updatedBy ?? ''),
    updatedAt: row?.updatedAt ? new Date(row.updatedAt).toISOString() : null,
  };
}

export async function saveTnaDelaySettings(
  input: Partial<TnaDelaySettingsDTO>,
  updatedBy: string,
): Promise<TnaDelaySettingsDTO> {
  const existing = await getTnaDelaySettings();
  const payload = {
    enabled: input.enabled !== undefined ? Boolean(input.enabled) : existing.enabled,
    enableWhatsApp:
      input.enableWhatsApp !== undefined ? Boolean(input.enableWhatsApp) : existing.enableWhatsApp,
    enableEmail: input.enableEmail !== undefined ? Boolean(input.enableEmail) : existing.enableEmail,
    repeatIntervalHours: Math.max(
      1,
      Math.min(168, Math.round(Number(input.repeatIntervalHours ?? existing.repeatIntervalHours) || 24)),
    ),
    triggerOnDelayedStatus:
      input.triggerOnDelayedStatus !== undefined
        ? Boolean(input.triggerOnDelayedStatus)
        : existing.triggerOnDelayedStatus,
    alsoNotifyDefaultManager:
      input.alsoNotifyDefaultManager !== undefined
        ? Boolean(input.alsoNotifyDefaultManager)
        : existing.alsoNotifyDefaultManager,
    defaultManagerName:
      input.defaultManagerName !== undefined
        ? String(input.defaultManagerName).trim().slice(0, 120)
        : existing.defaultManagerName,
    defaultManagerPhone:
      input.defaultManagerPhone !== undefined
        ? String(input.defaultManagerPhone).trim().slice(0, 30)
        : existing.defaultManagerPhone,
    defaultManagerEmail:
      input.defaultManagerEmail !== undefined
        ? String(input.defaultManagerEmail).trim().slice(0, 200)
        : existing.defaultManagerEmail,
    deptManagersJson: JSON.stringify(
      input.deptManagers !== undefined ? cleanDeptManagersMap(input.deptManagers) : existing.deptManagers,
    ),
    updatedBy: String(updatedBy || '').slice(0, 120),
    updatedAt: new Date(),
  };

  if (existing.id) {
    await db
      .update(tnaDelayAlertSettings)
      .set(payload)
      .where(eq(tnaDelayAlertSettings.id, existing.id));
  } else {
    await db.insert(tnaDelayAlertSettings).values(payload);
  }
  return getTnaDelaySettings();
}

export function buildTnaDelayWhatsAppMessage(item: TnaDelayedItemDTO, recipientName: string): string {
  const delayLine =
    item.daysDelayed > 0
      ? `${item.daysDelayed} day${item.daysDelayed === 1 ? '' : 's'} overdue`
      : 'Marked Delayed';
  return [
    `Dear ${recipientName || 'Task Manager'},`,
    '',
    'URGENT T&A DELAY ALERT — Ayngaran Apparels ERP',
    '',
    `Order No: ${item.orderNo || `ORD-${item.orderId}`}`,
    ...(item.buyerName ? [`Buyer: ${item.buyerName}`] : []),
    ...(item.buyerPoNumber ? [`Buyer PO: ${item.buyerPoNumber}`] : []),
    ...(item.styleNumber ? [`Style: ${item.styleNumber}`] : []),
    `Milestone: ${item.milestone}`,
    `Department: ${item.department}`,
    ...(item.poNumber ? [`Linked PO: ${item.poNumber}`] : []),
    ...(item.supplierName ? [`Supplier: ${item.supplierName}`] : []),
    `Planned End Date: ${item.plannedEnd || 'Not set'}`,
    `Delay: ${delayLine}`,
    `Status: ${item.status}`,
    ...(item.responsibleName ? [`Responsible: ${item.responsibleName}`] : []),
    '',
    'Please review this T&A delay immediately, coordinate corrective action, and update the status in the ERP T&A Calendar.',
    '',
    'Regards,',
    'Ayngaran Apparels Management',
  ].join('\n');
}

export function buildTnaDelayEmailSubject(item: TnaDelayedItemDTO): string {
  const orderTag = item.orderNo || `ORD-${item.orderId}`;
  const delayTag = item.daysDelayed > 0 ? `${item.daysDelayed}d Overdue` : 'Delayed';
  return `T&A DELAY ALERT [${delayTag}] – ${orderTag} – ${item.milestone} (${item.department})`;
}

export function buildTnaDelayEmailBody(item: TnaDelayedItemDTO, recipientName: string): string {
  const delayLine =
    item.daysDelayed > 0
      ? `${item.daysDelayed} day${item.daysDelayed === 1 ? '' : 's'} past planned completion date`
      : 'Manually marked as Delayed';
  return [
    `Dear ${recipientName || 'Task Manager'},`,
    '',
    'This is an automated Time & Action (T&A) Delay Alert from the Ayngaran Apparels ERP system.',
    '',
    'A milestone under your department requires immediate attention:',
    '',
    `Order No: ${item.orderNo || `ORD-${item.orderId}`}`,
    `Buyer: ${item.buyerName || '—'}`,
    `Buyer PO: ${item.buyerPoNumber || '—'}`,
    `Style Number: ${item.styleNumber || '—'}`,
    `Milestone: ${item.milestone}`,
    `Department: ${item.department}`,
    `Responsible Person: ${item.responsibleName || '—'}`,
    `Linked PO: ${item.poNumber || '—'}`,
    `Supplier: ${item.supplierName || '—'}`,
    `Planned End Date: ${item.plannedEnd || '—'}`,
    `Current Status: ${item.status}`,
    `Delay Summary: ${delayLine}`,
    '',
    'Kindly take immediate action to resolve this delay and update the actual date and progress in the Time & Action (T&A) module.',
    '',
    'Regards,',
    'Ayngaran Apparels Management',
  ].join('\n');
}

function resolveRecipientsForTask(
  task: typeof tnaTasks.$inferSelect,
  settings: TnaDelaySettingsDTO,
  empByName: Map<string, typeof employees.$inferSelect>,
  userByName: Map<string, typeof users.$inferSelect>,
) {
  const respKey = String(task.responsibleName ?? '').trim().toLowerCase();
  const matchedEmp = respKey ? empByName.get(respKey) : undefined;
  const matchedUser = respKey ? userByName.get(respKey) : undefined;
  const deptCfg = settings.deptManagers[task.department] ?? { name: '', phone: '', email: '' };

  const sources: string[] = [];
  let phone = String(task.managerPhone ?? '').trim();
  if (phone) sources.push('Milestone WA');
  else if (matchedEmp?.phone) {
    phone = matchedEmp.phone.trim();
    sources.push('Employee WA');
  } else if (deptCfg.phone) {
    phone = deptCfg.phone.trim();
    sources.push(`${task.department} Mgr WA`);
  } else if (settings.defaultManagerPhone) {
    phone = settings.defaultManagerPhone.trim();
    sources.push('Default Mgr WA');
  }

  let email = String(task.managerEmail ?? '').trim();
  if (isRealEmail(email)) {
    sources.push('Milestone Email');
  } else {
    email = '';
    if (matchedEmp?.email && isRealEmail(matchedEmp.email)) {
      email = matchedEmp.email.trim();
      sources.push('Employee Email');
    } else if (matchedUser?.email && isRealEmail(matchedUser.email)) {
      email = matchedUser.email.trim();
      sources.push('User Email');
    } else if (deptCfg.email && isRealEmail(deptCfg.email)) {
      email = deptCfg.email.trim();
      sources.push(`${task.department} Mgr Email`);
    } else if (settings.defaultManagerEmail && isRealEmail(settings.defaultManagerEmail)) {
      email = settings.defaultManagerEmail.trim();
      sources.push('Default Mgr Email');
    }
  }

  const managerName =
    deptCfg.name && (sources.some((s) => s.includes('Mgr')) || !task.responsibleName)
      ? deptCfg.name
      : task.responsibleName || matchedEmp?.fullName || deptCfg.name || settings.defaultManagerName || 'Task Manager';

  const escalationPhone =
    settings.alsoNotifyDefaultManager && settings.defaultManagerPhone
      ? settings.defaultManagerPhone.trim()
      : '';
  const escalationEmail =
    settings.alsoNotifyDefaultManager && isRealEmail(settings.defaultManagerEmail)
      ? settings.defaultManagerEmail.trim()
      : '';

  return {
    managerName,
    managerPhone: phone,
    managerEmail: email,
    contactSource: sources.length > 0 ? sources.join(' · ') : 'Not configured',
    escalationName: settings.defaultManagerName || 'Overall T&A Manager',
    escalationPhone,
    escalationEmail,
  };
}

export async function listDelayedTnaMilestones(options?: {
  includeTaskId?: number;
}): Promise<{ items: TnaDelayedItemDTO[]; settings: TnaDelaySettingsDTO; todayIst: string }> {
  const todayIst = getTodayIst();
  const [settings, allTasks, allOrders, allBuyers, allSuppliers, allPos, allEmps, allUsers, recentLogs] =
    await Promise.all([
      getTnaDelaySettings(),
      db.select().from(tnaTasks).orderBy(asc(tnaTasks.plannedEnd), asc(tnaTasks.id)),
      db.select({
        id: orders.id,
        orderNo: orders.orderNo,
        buyerId: orders.buyerId,
        buyerPoNumber: orders.buyerPoNumber,
        styleNumber: orders.styleNumber,
      }).from(orders),
      db.select({ id: buyers.id, companyName: buyers.companyName }).from(buyers),
      db.select({ id: suppliers.id, companyName: suppliers.companyName }).from(suppliers),
      db.select({ id: purchaseOrders.id, poNumber: purchaseOrders.poNumber, supplierId: purchaseOrders.supplierId }).from(purchaseOrders),
      db.select().from(employees),
      db.select().from(users),
      db
        .select()
        .from(communicationLogs)
        .where(and(eq(communicationLogs.sourceType, 'tna'), eq(communicationLogs.eventType, 'OVERDUE')))
        .orderBy(desc(communicationLogs.id))
        .limit(500),
    ]);

  const orderMap = new Map(allOrders.map((o) => [o.id, o]));
  const buyerMap = new Map(allBuyers.map((b) => [b.id, b]));
  const supMap = new Map(allSuppliers.map((s) => [s.id, s]));
  const poMap = new Map(allPos.map((p) => [p.id, p]));
  const empByName = new Map(
    allEmps.map((e) => [String(e.fullName ?? '').trim().toLowerCase(), e]),
  );
  const userByName = new Map(
    allUsers
      .filter((u) => u.isActive && u.fullName)
      .map((u) => [String(u.fullName ?? '').trim().toLowerCase(), u]),
  );

  const lastLogByTask = new Map<number, typeof communicationLogs.$inferSelect>();
  for (const log of recentLogs) {
    if (log.sourceId && !lastLogByTask.has(log.sourceId)) {
      lastLogByTask.set(log.sourceId, log);
    }
  }

  const items: TnaDelayedItemDTO[] = [];
  for (const task of allTasks) {
    const isCompleted = task.status === 'Completed';
    const isStatusDelayed = task.status === 'Delayed';
    const isOverdue = !isCompleted && Boolean(task.plannedEnd) && task.plannedEnd < todayIst;
    const forceInclude = options?.includeTaskId === task.id;
    if (!forceInclude && (isCompleted || (!isStatusDelayed && !isOverdue))) continue;

    const ord = orderMap.get(task.orderId);
    const buyer = ord ? buyerMap.get(ord.buyerId) : undefined;
    const po = task.poId ? poMap.get(task.poId) : undefined;
    const supId = task.supplierId ?? po?.supplierId ?? null;
    const sup = supId ? supMap.get(supId) : undefined;
    const daysDelayed = computeDaysDelayed(task.plannedEnd, todayIst);
    const delayReason: TnaDelayedItemDTO['delayReason'] =
      isStatusDelayed && isOverdue
        ? 'Overdue & Delayed'
        : isStatusDelayed
          ? 'Status Delayed'
          : 'Overdue';

    const resolved = resolveRecipientsForTask(task, settings, empByName, userByName);
    const lastLog = lastLogByTask.get(task.id);

    const baseItem: TnaDelayedItemDTO = {
      id: task.id,
      orderId: task.orderId,
      orderNo: ord?.orderNo ?? '',
      buyerName: buyer?.companyName ?? '',
      buyerPoNumber: ord?.buyerPoNumber ?? '',
      styleNumber: task.styleNumber || ord?.styleNumber || '',
      poNumber: po?.poNumber ?? '',
      supplierName: sup?.companyName ?? '',
      milestone: task.milestone,
      department: task.department,
      responsibleName: task.responsibleName,
      plannedEnd: task.plannedEnd,
      status: task.status,
      daysDelayed,
      delayReason,
      ...resolved,
      lastAlertAt: lastLog?.sentAt ? new Date(lastLog.sentAt).toISOString() : '',
      lastAlertStatus: lastLog?.deliveryStatus ?? '',
      lastAlertChannel: lastLog?.channel ?? '',
      waDigits: normalizeWhatsAppPhone(resolved.managerPhone || resolved.escalationPhone),
      waAlertText: '',
      emailAlertSubject: '',
      emailAlertBody: '',
    };
    baseItem.waAlertText = buildTnaDelayWhatsAppMessage(baseItem, baseItem.managerName);
    baseItem.emailAlertSubject = buildTnaDelayEmailSubject(baseItem);
    baseItem.emailAlertBody = buildTnaDelayEmailBody(baseItem, baseItem.managerName);
    items.push(baseItem);
  }

  // Sort most delayed first
  items.sort((a, b) => b.daysDelayed - a.daysDelayed || a.plannedEnd.localeCompare(b.plannedEnd));
  return { items, settings, todayIst };
}

export async function getTnaDelayAlertLogs(limit = 150) {
  return db
    .select()
    .from(communicationLogs)
    .where(and(eq(communicationLogs.sourceType, 'tna'), eq(communicationLogs.eventType, 'OVERDUE')))
    .orderBy(desc(communicationLogs.id))
    .limit(Math.max(1, Math.min(500, limit)));
}

export async function sendAlertsForDelayedItem(
  item: TnaDelayedItemDTO,
  settings: TnaDelaySettingsDTO,
  options: {
    channels?: Array<'WhatsApp' | 'Email'>;
    force?: boolean;
    triggeredBy?: string;
    triggeredByUserId?: number | null;
  } = {},
) {
  const allowedChannels = options.channels ?? [
    ...(settings.enableWhatsApp ? (['WhatsApp'] as const) : []),
    ...(settings.enableEmail ? (['Email'] as const) : []),
  ];

  const intervalMs = Math.max(1, settings.repeatIntervalHours) * 3600 * 1000;
  const bucket = options.force ? `manual:${Date.now()}` : `auto:${Math.floor(Date.now() / intervalMs)}`;
  const triggeredBy = options.triggeredBy || 'T&A Delay Alert System';
  const taskCode = item.orderNo || `TNA-${item.id}`;

  const targets: Array<{ name: string; phone: string; email: string; tag: string }> = [
    {
      name: item.managerName || item.responsibleName || 'Task Manager',
      phone: item.managerPhone,
      email: item.managerEmail,
      tag: 'primary',
    },
  ];

  // Add default / escalation manager if distinct
  const normPrimaryWa = normalizeWhatsAppPhone(item.managerPhone);
  const normEscWa = normalizeWhatsAppPhone(item.escalationPhone);
  const escPhoneDistinct = Boolean(normEscWa && normEscWa !== normPrimaryWa);
  const escEmailDistinct = Boolean(
    item.escalationEmail &&
      item.escalationEmail.toLowerCase() !== (item.managerEmail || '').toLowerCase(),
  );
  if (settings.alsoNotifyDefaultManager && (escPhoneDistinct || escEmailDistinct)) {
    targets.push({
      name: item.escalationName || 'Overall T&A Manager',
      phone: escPhoneDistinct ? item.escalationPhone : '',
      email: escEmailDistinct ? item.escalationEmail : '',
      tag: 'escalation',
    });
  }

  let sentCount = 0;
  let failedCount = 0;
  let skippedDuplicateCount = 0;
  let attemptedAny = false;
  const details: Array<{ channel: string; recipient: string; status: string; error?: string }> = [];

  for (const target of targets) {
    if (allowedChannels.includes('WhatsApp') && target.phone) {
      attemptedAny = true;
      const res = await dispatchCommunication({
        sourceType: 'tna',
        sourceId: item.id,
        taskCode,
        taskTitle: item.milestone,
        department: item.department,
        channel: 'WhatsApp',
        eventType: 'OVERDUE',
        recipientName: target.name,
        recipientContact: target.phone,
        messageBody: buildTnaDelayWhatsAppMessage(item, target.name),
        templateParams: [
          target.name,
          `${taskCode} — ${item.milestone}`,
          item.department,
          item.daysDelayed > 0 ? `${item.daysDelayed}d Overdue` : 'Delayed',
          item.plannedEnd || '—',
        ],
        sentByUserId: options.triggeredByUserId ?? null,
        sentBy: triggeredBy,
        dedupKey: `tna-delay:${item.id}:${target.tag}:${bucket}:wa`,
      });
      if (res.skippedDuplicate) {
        skippedDuplicateCount++;
      } else if (res.ok) {
        sentCount++;
        details.push({ channel: 'WhatsApp', recipient: target.phone, status: 'Sent' });
      } else {
        failedCount++;
        details.push({
          channel: 'WhatsApp',
          recipient: target.phone,
          status: 'Failed',
          error: res.log?.errorReason || 'Failed to send WhatsApp alert.',
        });
      }
    }

    if (allowedChannels.includes('Email') && isRealEmail(target.email)) {
      attemptedAny = true;
      const res = await dispatchCommunication({
        sourceType: 'tna',
        sourceId: item.id,
        taskCode,
        taskTitle: item.milestone,
        department: item.department,
        channel: 'Email',
        eventType: 'OVERDUE',
        recipientName: target.name,
        recipientContact: target.email,
        subject: buildTnaDelayEmailSubject(item),
        messageBody: buildTnaDelayEmailBody(item, target.name),
        sentByUserId: options.triggeredByUserId ?? null,
        sentBy: triggeredBy,
        dedupKey: `tna-delay:${item.id}:${target.tag}:${bucket}:email`,
      });
      if (res.skippedDuplicate) {
        skippedDuplicateCount++;
      } else if (res.ok) {
        sentCount++;
        details.push({ channel: 'Email', recipient: target.email, status: 'Sent' });
      } else {
        failedCount++;
        details.push({
          channel: 'Email',
          recipient: target.email,
          status: 'Failed',
          error: res.log?.errorReason || 'Failed to send Email alert.',
        });
      }
    }
  }

  return {
    tnaTaskId: item.id,
    milestone: item.milestone,
    attemptedAny,
    sentCount,
    failedCount,
    skippedDuplicateCount,
    missingContact: !attemptedAny,
    details,
  };
}

export async function sendSingleTnaDelayAlert(
  tnaTaskId: number,
  options: {
    channels?: Array<'WhatsApp' | 'Email'>;
    force?: boolean;
    triggeredBy?: string;
    triggeredByUserId?: number | null;
  } = {},
) {
  const { items, settings } = await listDelayedTnaMilestones({ includeTaskId: tnaTaskId });
  const item = items.find((i) => i.id === tnaTaskId);
  if (!item) {
    throw new Error('T&A milestone not found.');
  }
  return sendAlertsForDelayedItem(item, settings, options);
}

let tnaSweepInFlight = false;

export async function runTnaDelayAlertSweep(
  options: { force?: boolean; triggeredBy?: string; triggeredByUserId?: number | null } = {},
) {
  if (tnaSweepInFlight) {
    return {
      skipped: true,
      reason: 'T&A delay alert sweep is already running.',
      checkedDelayed: 0,
      sentCount: 0,
      failedCount: 0,
      skippedDuplicateCount: 0,
      missingContactCount: 0,
      results: [] as Awaited<ReturnType<typeof sendAlertsForDelayedItem>>[],
    };
  }
  tnaSweepInFlight = true;
  try {
    const { items, settings } = await listDelayedTnaMilestones();
    if (!options.force && !settings.enabled) {
      return {
        skipped: true,
        reason: 'Automatic T&A delay alerts are disabled.',
        checkedDelayed: items.length,
        sentCount: 0,
        failedCount: 0,
        skippedDuplicateCount: 0,
        missingContactCount: 0,
        results: [],
      };
    }

    let sentCount = 0;
    let failedCount = 0;
    let skippedDuplicateCount = 0;
    let missingContactCount = 0;
    const results: Awaited<ReturnType<typeof sendAlertsForDelayedItem>>[] = [];

    for (const item of items) {
      const r = await sendAlertsForDelayedItem(item, settings, {
        force: options.force,
        triggeredBy: options.triggeredBy || 'T&A Delay Auto-Alert',
        triggeredByUserId: options.triggeredByUserId ?? null,
      });
      sentCount += r.sentCount;
      failedCount += r.failedCount;
      skippedDuplicateCount += r.skippedDuplicateCount;
      if (r.missingContact) missingContactCount++;
      results.push(r);
    }

    const sweepStamp = new Date().toISOString();
    if (settings.id) {
      await db
        .update(tnaDelayAlertSettings)
        .set({ lastSweepAt: sweepStamp, updatedAt: new Date() })
        .where(eq(tnaDelayAlertSettings.id, settings.id));
    }

    return {
      skipped: false,
      checkedDelayed: items.length,
      sentCount,
      failedCount,
      skippedDuplicateCount,
      missingContactCount,
      lastSweepAt: sweepStamp,
      results,
    };
  } finally {
    tnaSweepInFlight = false;
  }
}

export async function getTnaDelayCommsReadiness() {
  const cfg = toPublicCommsSettings(await getEffectiveCommsConfig());
  return {
    whatsAppConfigured: cfg.whatsAppConfigured,
    emailConfigured: cfg.emailConfigured,
    senderEmail: cfg.senderEmail,
    smtpHost: cfg.smtpHost,
  };
}

import 'dotenv/config';
import crypto from 'crypto';
import express, { type Response } from 'express';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { and, asc, desc, eq, ilike, inArray, isNull, sql } from 'drizzle-orm';
import { db } from './src/db/index.ts';
import {
  activityLogs,
  alerts,
  attendanceLogs,
  buyers,
  costingAttachmentChunks,
  costingAttachments,
  costingSheets,
  employees,
  enquiries,
  financeTransactions,
  grnReceipts,
  inventoryItems,
  inventoryTransactions,
  jobWorkChallans,
  masterRecords,
  ocrDocuments,
  orderBudgetSheets,
  orderClosures,
  orderItems,
  orders,
  processRates,
  productionLogs,
  purchaseOrders,
  qrCodes,
  qrScanLogs,
  qualityInspections,
  quotations,
  rolePermissions,
  samples,
  shipments,
  suppliers,
  taxConfigs,
  tnaTasks,
  trimsApprovals,
  users,
  tiruppurKnitProgrammes,
  exportIncentiveRecords,
  pieceRateEntries,
  qcComplianceLogs,
  ieLinePlans,
  dppComplianceRecords,
  erpTasks,
  communicationLogs,
  communicationSettings,
  userPermissions,
  userSessions,
  passwordResetTokens,
} from './src/db/schema.ts';
import {
  dispatchCommunication,
  encryptSecret,
  getEffectiveCommsConfig,
  processWhatsAppWebhookPayload,
  runAutomaticReminderSweep,
  sendEmailMessage,
  sendWhatsAppMessage,
  toPublicCommsSettings,
  triggerTaskLifecycleEvent,
  verifyMetaWebhookSignature,
  type EnabledEventsMap,
} from './src/server/comms-service.ts';
import {
  getTnaDelayAlertLogs,
  getTnaDelayCommsReadiness,
  getTnaDelaySettings,
  listDelayedTnaMilestones,
  runTnaDelayAlertSweep,
  saveTnaDelaySettings,
  sendSingleTnaDelayAlert,
} from './src/server/tna-delay-alerts.ts';
import { registerBillPassingRoutes } from './src/server/bill-passing-routes.ts';
import {
  buildEmailTaskBody,
  buildEmailTaskSubject,
  buildWhatsAppTaskMessage,
  normalizeWhatsAppPhone,
  type CommsChannel,
  type CommsEventType,
} from './src/lib/comms-templates.ts';
import {
  computeKnitProgramme,
  evaluateAqlInspection,
  evaluateFourPointRoll,
  evaluateSection143Ageing,
  computeIeLineBalance,
  computeEsgFootprint,
  evaluateCertExpiry,
} from './src/lib/tiruppur-calculations.ts';
import {
  clearSessionTouchCache,
  parseAssignedBuyerIds,
  requireAuth,
  type AuthRequest,
} from './src/middleware/auth.ts';
import { seedInitialErpDataIfEmpty, ensureRolePermissionsSeeded } from './src/server/seed.ts';
import {
  computeCostingTemplate,
  parseCostingTemplateJson,
  templateToLegacyItems,
} from './src/lib/costing-template.ts';
import {
  buildBudgetSheetRefLines,
  buildCostingLineCaps,
  evaluatePoAgainstCosting,
  normalizeCostBucket,
  suggestCostingLineKey,
  type CostBucketKey,
} from './src/lib/costing-po-mapping.ts';
import { computeAccessoryPoTotals, type PoDocumentMeta, type PoLineItem } from './src/lib/po-templates.ts';
import {
  clearFailedLogins,
  checkLoginRateLimit,
  generateStrongPassword,
  hashPassword,
  hashPasswordAsync,
  isValidUsername,
  parseDeviceLabel,
  recordFailedLogin,
  sanitizeUsername,
  SESSION_TTL_MS,
  signLocalToken,
  verifyPassword,
  verifyPasswordAsync,
} from './src/server/credentials.ts';
import {
  extractBuyerDetailsWithGemini,
  extractBuyerOrderSheetWithGemini,
  extractCostingSheetWithGemini,
  extractDocumentWithGemini,
  extractSupplierSheetWithGemini,
  generateManagementInsightWithGemini,
} from './src/server/gemini.ts';
import {
  ERP_MODULES,
  ERP_ROLES,
  getDefaultPermissionForRole,
  safeJsonParse,
  type PermissionSet,
} from './src/lib/erp-constants.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
app.set('trust proxy', 1);
app.use(
  express.json({
    limit: '16mb',
    verify: (req, _res, buf) => {
      if (req.url && req.url.startsWith('/api/webhooks/whatsapp')) {
        (req as express.Request & { rawBody?: Buffer }).rawBody = Buffer.from(buf);
      }
    },
  }),
);
app.use(express.urlencoded({ extended: true, limit: '16mb' }));

app.use((err: { status?: number; type?: string; message?: string }, _req: express.Request, res: Response, next: express.NextFunction) => {
  if (err?.type === 'entity.too.large' || err?.status === 413) {
    res.status(413).json({ error: 'Uploaded file is too large. Please upload a file under 10 MB.' });
    return;
  }
  if (err instanceof SyntaxError && 'body' in err) {
    res.status(400).json({ error: 'Invalid JSON request payload.' });
    return;
  }
  next(err);
});

// Helper: log activity
async function logActivity(
  req: AuthRequest,
  moduleKey: string,
  action: string,
  entityType = '',
  entityId: string | number = '',
  details = '',
) {
  try {
    await db.insert(activityLogs).values({
      userId: req.erpUser?.id ?? null,
      userEmail: req.erpUser?.username || req.erpUser?.email || 'unknown',
      userRole: req.erpUser?.role ?? '',
      moduleKey,
      action,
      entityType,
      entityId: String(entityId),
      details,
    });
  } catch (err) {
    console.error('Activity log write error:', err);
  }
}

// Helper: fetch effective permissions for a role
async function getPermissionsForRole(role: string): Promise<Record<string, PermissionSet>> {
  const out: Record<string, PermissionSet> = {};
  if (role === 'Managing Director') {
    for (const m of ERP_MODULES) {
      out[m.key] = {
        canView: true,
        canCreate: true,
        canEdit: true,
        canApprove: true,
        canDelete: true,
        canExport: true,
      };
    }
    return out;
  }
  const rows = await db.select().from(rolePermissions).where(eq(rolePermissions.role, role));
  for (const r of rows) {
    out[r.moduleKey] = {
      canView: r.canView,
      canCreate: r.canCreate,
      canEdit: r.canEdit,
      canApprove: r.canApprove,
      canDelete: r.canDelete,
      canExport: r.canExport,
    };
  }
  // Ensure every module key has at least its default definition
  for (const m of ERP_MODULES) {
    if (!out[m.key]) {
      out[m.key] = getDefaultPermissionForRole(role, m.key);
    }
  }
  return out;
}

// Helper: merge role defaults with per-user explicit permission overrides
async function getEffectivePermissionsForUser(
  userId: number,
  role: string,
): Promise<Record<string, PermissionSet>> {
  const base = await getPermissionsForRole(role);
  if (role === 'Managing Director') return base;
  const overrides = await db
    .select()
    .from(userPermissions)
    .where(eq(userPermissions.userId, userId));
  for (const o of overrides) {
    base[o.moduleKey] = {
      canView: o.canView,
      canCreate: o.canCreate,
      canEdit: o.canEdit,
      canApprove: o.canApprove,
      canDelete: o.canDelete,
      canExport: o.canExport,
    };
  }
  return base;
}

async function getSingleModulePermission(
  userId: number | undefined,
  role: string,
  moduleKey: string,
): Promise<PermissionSet> {
  if (role === 'Managing Director') {
    return {
      canView: true,
      canCreate: true,
      canEdit: true,
      canApprove: true,
      canDelete: true,
      canExport: true,
    };
  }
  if (userId) {
    const userOverride = await db
      .select()
      .from(userPermissions)
      .where(and(eq(userPermissions.userId, userId), eq(userPermissions.moduleKey, moduleKey)))
      .limit(1);
    if (userOverride[0]) {
      return {
        canView: userOverride[0].canView,
        canCreate: userOverride[0].canCreate,
        canEdit: userOverride[0].canEdit,
        canApprove: userOverride[0].canApprove,
        canDelete: userOverride[0].canDelete,
        canExport: userOverride[0].canExport,
      };
    }
  }
  const rows = await db
    .select()
    .from(rolePermissions)
    .where(and(eq(rolePermissions.role, role), eq(rolePermissions.moduleKey, moduleKey)))
    .limit(1);
  return rows[0] ?? getDefaultPermissionForRole(role, moduleKey);
}

async function checkPermission(
  req: AuthRequest,
  res: Response,
  moduleKey: string,
  action: keyof PermissionSet,
): Promise<boolean> {
  const role = req.erpUser?.role ?? 'Merchandiser';
  if (role === 'Managing Director') return true;
  const perm = await getSingleModulePermission(req.erpUser?.id, role, moduleKey);
  if (!perm[action]) {
    res.status(403).json({
      error: `Permission denied: your account (${role}) does not have ${action.replace('can', '').toLowerCase()} access for ${moduleKey}.`,
    });
    return false;
  }
  return true;
}

async function checkAnyPermission(
  req: AuthRequest,
  res: Response,
  checks: Array<{ moduleKey: string; action: keyof PermissionSet }>,
): Promise<boolean> {
  const role = req.erpUser?.role ?? 'Merchandiser';
  if (role === 'Managing Director') return true;
  for (const c of checks) {
    const perm = await getSingleModulePermission(req.erpUser?.id, role, c.moduleKey);
    if (perm[c.action]) return true;
  }
  res.status(403).json({
    error: `Permission denied: your role (${role}) does not have access to perform this action.`,
  });
  return false;
}

function parseSubCategories(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((x) => String(x ?? '').trim())
      .filter((x) => x.length > 0)
      .slice(0, 100);
  } catch {
    return [];
  }
}

function normalizeSubCategories(value: unknown): string {
  let list: string[] = [];
  if (Array.isArray(value)) {
    list = value.map((x) => String(x ?? '').trim());
  } else if (typeof value === 'string' && value.trim()) {
    try {
      const parsed = JSON.parse(value);
      if (Array.isArray(parsed)) {
        list = parsed.map((x) => String(x ?? '').trim());
      } else {
        list = value.split(',').map((x) => x.trim());
      }
    } catch {
      list = value.split(',').map((x) => x.trim());
    }
  }
  const seen = new Set<string>();
  const cleaned: string[] = [];
  for (const item of list) {
    if (!item || item.length > 80) continue;
    const key = item.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    cleaned.push(item);
    if (cleaned.length >= 100) break;
  }
  return JSON.stringify(cleaned);
}

function sendError(res: Response, err: unknown, fallback = 'Database operation failed.') {
  const pgErr = err as {
    code?: string;
    status?: number;
    statusCode?: number;
    message?: string;
    cause?: { code?: string };
    error?: { error?: { message?: string } };
  };
  const code = pgErr?.code || pgErr?.cause?.code;
  if (code === '23505') {
    res.status(409).json({ error: 'A record with this unique code or number already exists.' });
    return;
  }
  if (code === '23503') {
    res.status(409).json({ error: fallback || 'Cannot complete operation: referenced record is linked to other records.' });
    return;
  }
  const cleanMsg = pgErr?.error?.error?.message || pgErr?.message || fallback;
  const status = pgErr?.status || pgErr?.statusCode;
  if (status && status >= 400 && status < 600) {
    console.error(`${fallback} [${status}]: ${cleanMsg}`);
    res.status(status).json({ error: cleanMsg });
    return;
  }
  console.error(`${fallback}: ${cleanMsg}`);
  res.status(500).json({ error: fallback });
}

// Health check (unauthenticated)
app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', service: 'ayngaran-apparels-erp' });
});

function getScopedBuyerId(req: AuthRequest): number | null | 'none' {
  if (req.erpUser?.role === 'Buyer') {
    return req.erpUser.buyerId ? Number(req.erpUser.buyerId) : 'none';
  }
  return null;
}

/**
 * Returns the list of Buyer IDs visible to the signed-in user:
 * - Buyer role: [buyerId] (or [] if unassigned)
 * - Merchandiser / Merchandising Manager with assignedBuyerIds: strictly those IDs
 * - Admin / Managing Director / unassigned staff: null (all buyers visible)
 */
function getScopedBuyerIds(req: AuthRequest): number[] | null {
  if (!req.erpUser) return [];
  if (req.erpUser.role === 'Buyer') {
    return req.erpUser.buyerId ? [Number(req.erpUser.buyerId)] : [];
  }
  if (
    (req.erpUser.role === 'Merchandiser' || req.erpUser.role === 'Merchandising Manager') &&
    Array.isArray(req.erpUser.assignedBuyerIds) &&
    req.erpUser.assignedBuyerIds.length > 0
  ) {
    return req.erpUser.assignedBuyerIds;
  }
  return null;
}

function canAccessBuyer(req: AuthRequest, buyerId: number | null | undefined): boolean {
  const allowed = getScopedBuyerIds(req);
  if (allowed === null) return true;
  if (!buyerId || !Number.isInteger(Number(buyerId))) return false;
  return allowed.includes(Number(buyerId));
}

async function canAccessOrder(req: AuthRequest, orderId: number | null | undefined): Promise<boolean> {
  const allowed = getScopedBuyerIds(req);
  if (allowed === null) return true;
  if (!orderId || !Number.isInteger(Number(orderId))) return false;
  const [ord] = await db
    .select({ buyerId: orders.buyerId })
    .from(orders)
    .where(eq(orders.id, Number(orderId)))
    .limit(1);
  if (!ord) return false;
  return allowed.includes(Number(ord.buyerId));
}

function formatUserResponse<T extends { assignedBuyerIds?: unknown }>(u: T): Omit<T, 'assignedBuyerIds'> & { assignedBuyerIds: number[] } {
  return { ...u, assignedBuyerIds: parseAssignedBuyerIds(u.assignedBuyerIds) };
}

function getScopedSupplierId(req: AuthRequest): number | null | 'none' {
  if (req.erpUser?.role === 'Supplier') {
    return req.erpUser.supplierId ? Number(req.erpUser.supplierId) : 'none';
  }
  return null;
}

function denySupplier(req: AuthRequest, res: Response): boolean {
  if (req.erpUser?.role === 'Supplier') {
    res.status(403).json({
      error: 'Access restricted: Supplier accounts can only view Admin-confirmed costing sheets and their own purchase orders in the Supplier Portal.',
    });
    return true;
  }
  return false;
}

function denyBuyer(req: AuthRequest, res: Response): boolean {
  if (req.erpUser?.role === 'Supplier') {
    return denySupplier(req, res);
  }
  if (req.erpUser?.role === 'Buyer') {
    res.status(403).json({ error: 'Access restricted: Buyer accounts can only view their own orders, samples, and shipments.' });
    return true;
  }
  return false;
}

const publicUserColumns = {
  id: users.id,
  uid: users.uid,
  username: users.username,
  email: users.email,
  fullName: users.fullName,
  role: users.role,
  department: users.department,
  buyerId: users.buyerId,
  assignedBuyerIds: users.assignedBuyerIds,
  supplierId: users.supplierId,
  authProvider: users.authProvider,
  isActive: users.isActive,
  mustChangePassword: users.mustChangePassword,
  lastLoginAt: users.lastLoginAt,
  lastLogoutAt: users.lastLogoutAt,
  lastSeenIp: users.lastSeenIp,
  lastDevice: users.lastDevice,
  version: users.version,
  createdAt: users.createdAt,
  updatedAt: users.updatedAt,
};

async function createUserSession(
  userRow: { id: number; uid: string; username: string | null; email: string; role: string; passwordHash: string },
  req: express.Request,
): Promise<{ sessionId: string; token: string; deviceInfo: string; ipAddress: string }> {
  const sessionId = `sess_${crypto.randomBytes(18).toString('hex')}`;
  const ipAddress = String(req.ip || req.socket.remoteAddress || '').slice(0, 64);
  const deviceInfo = parseDeviceLabel(req.headers['user-agent']);
  const now = new Date();
  const expiresAt = new Date(now.getTime() + SESSION_TTL_MS);

  await db.insert(userSessions).values({
    sessionId,
    userId: userRow.id,
    username: userRow.username || userRow.email,
    userRole: userRow.role,
    deviceInfo,
    ipAddress,
    loginAt: now,
    lastActivityAt: now,
    expiresAt,
    status: 'Active',
  });

  await db
    .update(users)
    .set({ lastLoginAt: now, lastSeenIp: ipAddress, lastDevice: deviceInfo })
    .where(eq(users.id, userRow.id));

  const token = signLocalToken(userRow.id, userRow.uid, userRow.passwordHash, sessionId);
  return { sessionId, token, deviceInfo, ipAddress };
}

async function revokeAllSessionsForUser(userId: number, reason: 'Revoked' | 'Logged Out' = 'Revoked') {
  const rows = await db
    .update(userSessions)
    .set({ status: reason, logoutAt: new Date() })
    .where(and(eq(userSessions.userId, userId), eq(userSessions.status, 'Active')))
    .returning({ sessionId: userSessions.sessionId });
  for (const r of rows) {
    clearSessionTouchCache(r.sessionId);
  }
  return rows.length;
}

// Check whether the single Admin Unique ID & password has been configured yet
app.get('/api/auth/setup-status', async (_req, res) => {
  try {
    const admins = await db
      .select({ id: users.id })
      .from(users)
      .where(
        sql`${users.role} = 'Managing Director' AND ${users.passwordHash} <> '' AND coalesce(${users.username}, '') <> ''`,
      )
      .limit(1);
    res.json({ adminConfigured: admins.length > 0 });
  } catch (err) {
    sendError(res, err, 'Failed to check setup status.');
  }
});

// One-time first-run Admin Unique ID + password setup (locks automatically once claimed)
app.post('/api/auth/setup-admin', async (req, res) => {
  try {
    const existingAdmins = await db
      .select()
      .from(users)
      .where(eq(users.role, 'Managing Director'))
      .orderBy(users.id);

    const alreadyConfigured = existingAdmins.some(
      (u) => Boolean(u.passwordHash) && Boolean(u.username),
    );
    if (alreadyConfigured) {
      res.status(403).json({
        error: 'Admin login is already configured. Please sign in with your Unique ID and password.',
      });
      return;
    }

    const username = sanitizeUsername(String(req.body?.username ?? ''));
    if (!isValidUsername(username)) {
      res.status(400).json({
        error: 'Admin Unique ID must be 3–48 characters using lowercase letters, numbers, dots, underscores, or hyphens.',
      });
      return;
    }

    const password = String(req.body?.password ?? '');
    if (password.length < 6) {
      res.status(400).json({ error: 'Admin password must be at least 6 characters.' });
      return;
    }

    const fullName = String(req.body?.fullName ?? '').trim() || 'Ayngaran Admin';
    const rawEmail = String(req.body?.email ?? '').trim().toLowerCase();
    const email = rawEmail || `${username}@ayngaranapparels.local`;
    const passwordHash = hashPassword(password);

    const adminRow = await db.transaction(async (tx) => {
      // Re-check inside transaction to avoid concurrent first-run claims
      const lockedAdmins = await tx
        .select()
        .from(users)
        .where(eq(users.role, 'Managing Director'))
        .orderBy(users.id);

      if (lockedAdmins.some((u) => Boolean(u.passwordHash) && Boolean(u.username))) {
        return null;
      }

      const dupUser = await tx
        .select({ id: users.id })
        .from(users)
        .where(sql`lower(coalesce(${users.username}, '')) = ${username}`)
        .limit(1);
      if (dupUser.length > 0 && (!lockedAdmins[0] || dupUser[0].id !== lockedAdmins[0].id)) {
        throw new Error(`USERNAME_TAKEN:${username}`);
      }

      let primary: typeof users.$inferSelect;
      if (lockedAdmins.length > 0) {
        const [updated] = await tx
          .update(users)
          .set({
            username,
            passwordHash,
            fullName,
            email,
            department: 'Management',
            authProvider: 'local',
            isActive: true,
            updatedAt: new Date(),
          })
          .where(eq(users.id, lockedAdmins[0].id))
          .returning();
        primary = updated;

        // Clean up any extra passwordless duplicate MD rows
        for (const extra of lockedAdmins.slice(1)) {
          if (!extra.passwordHash) {
            await tx.update(activityLogs).set({ userId: primary.id }).where(eq(activityLogs.userId, extra.id));
            await tx.delete(users).where(eq(users.id, extra.id));
          }
        }
      } else {
        const [inserted] = await tx
          .insert(users)
          .values({
            uid: `local_${crypto.randomBytes(12).toString('hex')}`,
            username,
            passwordHash,
            fullName,
            email,
            role: 'Managing Director',
            department: 'Management',
            authProvider: 'local',
            isActive: true,
          })
          .returning();
        primary = inserted;
      }
      return primary;
    });

    if (!adminRow) {
      res.status(403).json({
        error: 'Admin login is already configured. Please sign in with your Unique ID and password.',
      });
      return;
    }

    await ensureRolePermissionsSeeded();
    const permissions = await getEffectivePermissionsForUser(adminRow.id, adminRow.role);
    const { token, deviceInfo, ipAddress } = await createUserSession(adminRow, req);

    await db.insert(activityLogs).values({
      userId: adminRow.id,
      userEmail: adminRow.username || adminRow.email,
      userRole: adminRow.role,
      moduleKey: 'auth',
      action: 'SETUP_ADMIN',
      entityType: 'user',
      entityId: String(adminRow.id),
      details: `Configured single Admin Unique ID: ${username} (${deviceInfo}, ${ipAddress})`,
    });

    res.status(201).json({
      token,
      user: {
        id: adminRow.id,
        uid: adminRow.uid,
        username: adminRow.username,
        email: adminRow.email,
        fullName: adminRow.fullName,
        role: adminRow.role,
        department: adminRow.department,
        buyerId: adminRow.buyerId,
        assignedBuyerIds: parseAssignedBuyerIds(adminRow.assignedBuyerIds),
        supplierId: adminRow.supplierId,
        authProvider: adminRow.authProvider,
        isActive: adminRow.isActive,
        mustChangePassword: adminRow.mustChangePassword,
        version: adminRow.version,
      },
      permissions,
    });
  } catch (err) {
    if (err instanceof Error && err.message.startsWith('USERNAME_TAKEN:')) {
      res.status(409).json({ error: `Unique ID "${err.message.split(':')[1]}" is already in use.` });
      return;
    }
    sendError(res, err, 'Failed to set up Admin login.');
  }
});

// Local Unique ID + password login supporting 50–200+ simultaneous concurrent sessions
app.post('/api/auth/login', async (req, res) => {
  try {
    const rawUser = String(req.body?.username ?? '').trim().toLowerCase();
    const password = String(req.body?.password ?? '');
    if (!rawUser || !password) {
      res.status(400).json({ error: 'Please enter both username and password.' });
      return;
    }

    const rateKey = `${req.ip || 'unknown'}:${rawUser}`;
    const limit = checkLoginRateLimit(rateKey);
    if (!limit.allowed) {
      res.status(429).json({
        error: `Too many failed sign-in attempts. Please wait ${limit.retryAfterSec} seconds and try again.`,
      });
      return;
    }

    const matches = await db
      .select()
      .from(users)
      .where(sql`lower(coalesce(${users.username}, '')) = ${rawUser} OR (lower(${users.email}) = ${rawUser} AND ${users.passwordHash} <> '')`)
      .limit(1);

    const userRow = matches[0];
    const okPassword =
      userRow && userRow.passwordHash ? await verifyPasswordAsync(password, userRow.passwordHash) : false;

    if (!userRow || !okPassword) {
      recordFailedLogin(rateKey);
      const deviceInfo = parseDeviceLabel(req.headers['user-agent']);
      void db
        .insert(activityLogs)
        .values({
          userId: userRow?.id ?? null,
          userEmail: rawUser,
          userRole: userRow?.role ?? 'Unknown',
          moduleKey: 'auth',
          action: 'FAILED_LOGIN',
          entityType: 'user',
          entityId: userRow ? String(userRow.id) : '',
          details: `Failed sign-in attempt from ${deviceInfo} (${req.ip || 'unknown'})`,
        })
        .catch(() => {});
      res.status(401).json({ error: 'Invalid username or password.' });
      return;
    }

    if (!userRow.isActive) {
      res.status(403).json({ error: 'Your account has been deactivated. Please contact Ayngaran Apparels Admin.' });
      return;
    }

    clearFailedLogins(rateKey);
    await ensureRolePermissionsSeeded();
    const [permissions, sessionInfo] = await Promise.all([
      getEffectivePermissionsForUser(userRow.id, userRow.role),
      createUserSession(userRow, req),
    ]);

    await db.insert(activityLogs).values({
      userId: userRow.id,
      userEmail: userRow.username || userRow.email,
      userRole: userRow.role,
      moduleKey: 'auth',
      action: 'LOGIN',
      entityType: 'session',
      entityId: sessionInfo.sessionId,
      details: `Signed in from ${sessionInfo.deviceInfo} (${sessionInfo.ipAddress})`,
    });

    res.json({
      token: sessionInfo.token,
      user: {
        id: userRow.id,
        uid: userRow.uid,
        username: userRow.username,
        email: userRow.email,
        fullName: userRow.fullName,
        role: userRow.role,
        department: userRow.department,
        buyerId: userRow.buyerId,
        assignedBuyerIds: parseAssignedBuyerIds(userRow.assignedBuyerIds),
        supplierId: userRow.supplierId,
        authProvider: userRow.authProvider,
        isActive: userRow.isActive,
        mustChangePassword: userRow.mustChangePassword,
        version: userRow.version,
      },
      permissions,
    });
  } catch (err) {
    sendError(res, err, 'Login failed. Please try again.');
  }
});

// Authenticated logout (closes ONLY the caller's device session)
app.post('/api/auth/logout', requireAuth, async (req: AuthRequest, res) => {
  try {
    const now = new Date();
    if (req.sessionId) {
      await db
        .update(userSessions)
        .set({ status: 'Logged Out', logoutAt: now })
        .where(eq(userSessions.sessionId, req.sessionId));
      clearSessionTouchCache(req.sessionId);
    }
    if (req.erpUser?.id) {
      await db
        .update(users)
        .set({ lastLogoutAt: now })
        .where(eq(users.id, req.erpUser.id));
    }
    await logActivity(
      req,
      'auth',
      'LOGOUT',
      'session',
      req.sessionId || String(req.erpUser?.id ?? ''),
      `Signed out from ${parseDeviceLabel(req.headers['user-agent'])} (${req.ip || 'unknown'})`,
    );
    res.json({ ok: true });
  } catch (err) {
    sendError(res, err, 'Failed to record logout.');
  }
});

// Self-service password change (used for temporary passwords & regular password rotation)
app.post('/api/auth/change-password', requireAuth, async (req: AuthRequest, res) => {
  try {
    const currentPassword = String(req.body?.currentPassword ?? '');
    const newPassword = String(req.body?.newPassword ?? '');
    if (!currentPassword || !newPassword) {
      res.status(400).json({ error: 'Please enter both your current password and a new password.' });
      return;
    }
    if (newPassword.length < 6) {
      res.status(400).json({ error: 'New password must be at least 6 characters.' });
      return;
    }
    if (newPassword === currentPassword) {
      res.status(400).json({ error: 'New password must be different from your current password.' });
      return;
    }
    const rows = await db.select().from(users).where(eq(users.id, req.erpUser!.id)).limit(1);
    const userRow = rows[0];
    if (!userRow || !(await verifyPasswordAsync(currentPassword, userRow.passwordHash))) {
      res.status(401).json({ error: 'Current password is incorrect.' });
      return;
    }

    const nextHash = await hashPasswordAsync(newPassword);
    const [updated] = await db
      .update(users)
      .set({
        passwordHash: nextHash,
        mustChangePassword: false,
        version: sql`${users.version} + 1`,
        updatedAt: new Date(),
      })
      .where(eq(users.id, userRow.id))
      .returning();

    // Revoke previous active sessions and issue a fresh session token for this device
    await revokeAllSessionsForUser(userRow.id, 'Revoked');
    const sessionInfo = await createUserSession(updated, req);

    await logActivity(req, 'auth', 'CHANGE_PASSWORD', 'user', userRow.id, 'User changed own password and refreshed session');

    res.json({
      ok: true,
      token: sessionInfo.token,
      user: {
        ...req.erpUser,
        mustChangePassword: false,
        version: updated.version,
      },
    });
  } catch (err) {
    sendError(res, err, 'Failed to change password.');
  }
});

// Rate-limit map for unauthenticated forgot-password requests (max 6 per 15 min per IP)
const forgotPwHits = new Map<string, { count: number; resetAt: number }>();

function checkForgotPwRateLimit(ip: string): boolean {
  const now = Date.now();
  const entry = forgotPwHits.get(ip);
  if (!entry || entry.resetAt <= now) {
    forgotPwHits.set(ip, { count: 1, resetAt: now + 15 * 60 * 1000 });
    return true;
  }
  if (entry.count >= 6) return false;
  entry.count += 1;
  return true;
}

function hashResetToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

function resolveRequestOrigin(req: AuthRequest): string {
  const configured = String(process.env.APP_URL || '').trim().replace(/\/+$/, '');
  if (configured && /^https?:\/\//i.test(configured)) return configured;
  const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'https').split(',')[0].trim();
  const host = String(req.headers['x-forwarded-host'] || req.get('host') || 'localhost:3000').split(',')[0].trim();
  return `${proto}://${host}`;
}

// Public: Request a password reset link by email (requires SMTP configured)
app.post('/api/auth/forgot-password', async (req: AuthRequest, res) => {
  try {
    const ip = String(req.headers['x-forwarded-for'] || req.ip || 'unknown').split(',')[0].trim();
    if (!checkForgotPwRateLimit(ip)) {
      res.status(429).json({ error: 'Too many reset requests. Please wait a few minutes and try again.' });
      return;
    }

    const identifier = String(req.body?.identifier ?? '').trim().toLowerCase();
    if (!identifier) {
      res.status(400).json({ error: 'Please enter your Unique ID or registered email address.' });
      return;
    }

    const cfg = await getEffectiveCommsConfig();
    const smtpConfigured = Boolean(cfg.smtpHost && cfg.smtpUser && cfg.smtpPass && cfg.senderEmail);
    if (!smtpConfigured) {
      res.status(503).json({
        ok: false,
        smtpConfigured: false,
        error:
          'Email delivery (SMTP) is not configured yet, so reset emails cannot be sent automatically. Ask your Managing Director / Admin to open Users & Permissions, view your account, and click Generate Reset Link (works immediately without email setup).',
      });
      return;
    }

    // Always return the same neutral message to avoid disclosing which accounts exist
    const neutralMsg =
      'If an active account with a deliverable email matches that ID, a single-use password reset link (valid 30 minutes) has been emailed.';

    const rows = await db
      .select({
        id: users.id,
        username: users.username,
        email: users.email,
        fullName: users.fullName,
        isActive: users.isActive,
      })
      .from(users)
      .where(sql`LOWER(${users.username}) = ${identifier} OR LOWER(${users.email}) = ${identifier}`)
      .limit(1);

    const userRow = rows[0];
    if (
      userRow &&
      userRow.isActive &&
      userRow.email &&
      /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(userRow.email) &&
      !userRow.email.toLowerCase().endsWith('.local')
    ) {
      const rawToken = crypto.randomBytes(32).toString('base64url');
      const tokenHash = hashResetToken(rawToken);
      const expiresAt = new Date(Date.now() + 30 * 60 * 1000);

      await db.insert(passwordResetTokens).values({
        userId: userRow.id,
        tokenHash,
        expiresAt,
      });

      const resetUrl = `${resolveRequestOrigin(req)}/?reset_token=${encodeURIComponent(rawToken)}`;
      const bodyText = [
        `Dear ${userRow.fullName || userRow.username || 'User'},`,
        '',
        'We received a request to reset your Ayngaran Apparels ERP password.',
        '',
        'Open the single-use link below within 30 minutes to set a new password:',
        resetUrl,
        '',
        'If you did not request this, you can safely ignore this email.',
        '',
        'Regards,',
        'Ayngaran Apparels Management',
      ].join('\n');

      const mailResult = await sendEmailMessage(cfg, {
        toEmail: userRow.email,
        subject: 'Ayngaran Apparels ERP — Password Reset Link',
        bodyText,
      }).catch((err) => {
        console.error('Password reset email send error:', err);
        return null;
      });
      if (mailResult && !mailResult.ok) {
        console.error('Password reset email failed:', mailResult.errorReason);
      }
    }

    res.json({ ok: true, smtpConfigured: true, message: neutralMsg });
  } catch (err) {
    sendError(res, err, 'Failed to process password reset request.');
  }
});

// Public: Verify whether a reset link token is valid before showing the new password form
app.get('/api/auth/reset-password/verify', async (req: AuthRequest, res) => {
  try {
    const rawToken = String(req.query.token ?? '').trim();
    if (!rawToken || rawToken.length < 20) {
      res.json({ valid: false });
      return;
    }
    const tokenHash = hashResetToken(rawToken);
    const rows = await db
      .select({
        id: passwordResetTokens.id,
        expiresAt: passwordResetTokens.expiresAt,
        usedAt: passwordResetTokens.usedAt,
        username: users.username,
        email: users.email,
        isActive: users.isActive,
      })
      .from(passwordResetTokens)
      .innerJoin(users, eq(users.id, passwordResetTokens.userId))
      .where(eq(passwordResetTokens.tokenHash, tokenHash))
      .limit(1);

    const row = rows[0];
    if (!row || !row.isActive || row.usedAt || new Date(row.expiresAt).getTime() <= Date.now()) {
      res.json({ valid: false });
      return;
    }
    res.json({ valid: true, username: row.username || row.email });
  } catch {
    res.json({ valid: false });
  }
});

// Public: Consume a valid single-use reset token and update password
app.post('/api/auth/reset-password', async (req: AuthRequest, res) => {
  try {
    const rawToken = String(req.body?.token ?? '').trim();
    const newPassword = String(req.body?.newPassword ?? '');
    if (!rawToken || rawToken.length < 20) {
      res.status(400).json({ error: 'Invalid or missing password reset token.' });
      return;
    }
    if (newPassword.length < 6) {
      res.status(400).json({ error: 'New password must be at least 6 characters.' });
      return;
    }

    const tokenHash = hashResetToken(rawToken);
    const nextHash = await hashPasswordAsync(newPassword);

    const result = await db.transaction(async (tx) => {
      const [tokenRow] = await tx
        .select()
        .from(passwordResetTokens)
        .where(and(eq(passwordResetTokens.tokenHash, tokenHash), isNull(passwordResetTokens.usedAt)))
        .limit(1);

      if (!tokenRow || new Date(tokenRow.expiresAt).getTime() <= Date.now()) {
        return null;
      }

      const [consumed] = await tx
        .update(passwordResetTokens)
        .set({ usedAt: new Date() })
        .where(and(eq(passwordResetTokens.id, tokenRow.id), isNull(passwordResetTokens.usedAt)))
        .returning();

      if (!consumed) return null;

      const [updatedUser] = await tx
        .update(users)
        .set({
          passwordHash: nextHash,
          mustChangePassword: false,
          version: sql`${users.version} + 1`,
          updatedAt: new Date(),
        })
        .where(eq(users.id, tokenRow.userId))
        .returning({ id: users.id, username: users.username, email: users.email, role: users.role });

      return updatedUser ?? null;
    });

    if (!result) {
      res.status(400).json({ error: 'This password reset link is invalid, expired, or has already been used.' });
      return;
    }

    await revokeAllSessionsForUser(result.id, 'Revoked');
    await db.insert(activityLogs).values({
      userId: result.id,
      userEmail: result.username || result.email,
      userRole: result.role,
      moduleKey: 'auth',
      action: 'PASSWORD_RESET_LINK',
      entityType: 'user',
      entityId: String(result.id),
      details: 'Password reset using single-use reset link; previous sessions revoked',
    });

    res.json({ ok: true, username: result.username || result.email });
  } catch (err) {
    sendError(res, err, 'Failed to reset password.');
  }
});

// Bootstrap current user session + effective per-user permissions + optional initial seed
app.post('/api/bootstrap', requireAuth, async (req: AuthRequest, res) => {
  try {
    const seedResult = await seedInitialErpDataIfEmpty();
    const permissions = await getEffectivePermissionsForUser(req.erpUser!.id, req.erpUser!.role);
    res.json({
      user: req.erpUser,
      permissions,
      seeded: seedResult.seeded,
    });
  } catch (err) {
    sendError(res, err, 'Failed to initialize ERP workspace.');
  }
});

// Currency converter helper to INR for consolidated management reporting
const DEFAULT_FX_TO_INR: Record<string, number> = {
  INR: 1,
  USD: 84,
  EUR: 90.5,
  GBP: 106,
  AED: 22.9,
};

function toInr(amount: number, currency = 'INR', explicitRate?: number): number {
  const rate =
    explicitRate && explicitRate > 0 ? explicitRate : (DEFAULT_FX_TO_INR[currency] ?? 1);
  return amount * rate;
}

function costingToInrFactor(costingRow: { currency?: string | null; templateJson?: string | null } | null | undefined): number {
  if (!costingRow) return 1;
  // Template-based costing sheets store all component rates & totals in INR even when the buyer currency is USD/EUR.
  if (parseCostingTemplateJson(costingRow.templateJson || '')) return 1;
  return toInr(1, costingRow.currency || 'INR');
}

// ================= GLOBAL QUICK SEARCH (COMMAND PALETTE) =================
app.get('/api/quick-search', requireAuth, async (req: AuthRequest, res) => {
  if (denySupplier(req, res)) return;
  try {
    const q = String(req.query.q ?? '').trim().toLowerCase();
    const scopedBuyerIds = getScopedBuyerIds(req);
    const isBuyerRole = req.erpUser?.role === 'Buyer';
    const hasRestrictedScope = scopedBuyerIds !== null && scopedBuyerIds.length === 0;

    const [allBuyers, allOrders, allSuppliers, allPos] = await Promise.all([
      hasRestrictedScope
        ? Promise.resolve([])
        : scopedBuyerIds !== null
          ? db
              .select({
                id: buyers.id,
                buyerCode: buyers.buyerCode,
                companyName: buyers.companyName,
                merchandiserName: buyers.merchandiserName,
              })
              .from(buyers)
              .where(inArray(buyers.id, scopedBuyerIds))
          : db
              .select({
                id: buyers.id,
                buyerCode: buyers.buyerCode,
                companyName: buyers.companyName,
                merchandiserName: buyers.merchandiserName,
              })
              .from(buyers),
      hasRestrictedScope
        ? Promise.resolve([])
        : scopedBuyerIds !== null
          ? db
              .select({
                id: orders.id,
                orderNo: orders.orderNo,
                buyerId: orders.buyerId,
                buyerPoNumber: orders.buyerPoNumber,
                styleNumber: orders.styleNumber,
                orderQty: orders.orderQty,
                status: orders.status,
              })
              .from(orders)
              .where(inArray(orders.buyerId, scopedBuyerIds))
              .orderBy(desc(orders.id))
          : db
              .select({
                id: orders.id,
                orderNo: orders.orderNo,
                buyerId: orders.buyerId,
                buyerPoNumber: orders.buyerPoNumber,
                styleNumber: orders.styleNumber,
                orderQty: orders.orderQty,
                status: orders.status,
              })
              .from(orders)
              .orderBy(desc(orders.id)),
      isBuyerRole
        ? Promise.resolve([])
        : db
            .select({
              id: suppliers.id,
              supplierCode: suppliers.supplierCode,
              companyName: suppliers.companyName,
              category: suppliers.category,
            })
            .from(suppliers),
      isBuyerRole || hasRestrictedScope
        ? Promise.resolve([])
        : db
            .select({
              id: purchaseOrders.id,
              poNumber: purchaseOrders.poNumber,
              department: purchaseOrders.department,
              orderId: purchaseOrders.orderId,
              supplierId: purchaseOrders.supplierId,
              status: purchaseOrders.status,
            })
            .from(purchaseOrders)
            .orderBy(desc(purchaseOrders.id)),
    ]);

    const buyerMap = new Map(allBuyers.map((b) => [b.id, b.companyName]));
    const allowedOrderIds = new Set(allOrders.map((o) => o.id));
    const supplierMap = new Map(allSuppliers.map((s) => [s.id, s.companyName]));

    const matches = (val: unknown) => !q || String(val ?? '').toLowerCase().includes(q);

    const matchedBuyers = allBuyers
      .filter((b) => matches(b.companyName) || matches(b.buyerCode) || matches(b.merchandiserName))
      .slice(0, 8);

    const matchedOrders = allOrders
      .filter(
        (o) =>
          matches(o.orderNo) ||
          matches(o.buyerPoNumber) ||
          matches(o.styleNumber) ||
          matches(buyerMap.get(o.buyerId)),
      )
      .slice(0, 10)
      .map((o) => ({
        ...o,
        buyerName: buyerMap.get(o.buyerId) ?? '',
      }));

    const matchedSuppliers = allSuppliers
      .filter((s) => matches(s.companyName) || matches(s.supplierCode) || matches(s.category))
      .slice(0, 8);

    const orderBuyerMap = new Map(allOrders.map((o) => [o.id, o.buyerId]));
    const matchedPos = allPos
      .filter((p) => {
        if (scopedBuyerIds !== null && (!p.orderId || !allowedOrderIds.has(p.orderId))) return false;
        return (
          matches(p.poNumber) ||
          matches(p.department) ||
          matches(supplierMap.get(p.supplierId))
        );
      })
      .slice(0, 8)
      .map((p) => ({
        ...p,
        buyerId: p.orderId ? (orderBuyerMap.get(p.orderId) ?? null) : null,
        supplierName: supplierMap.get(p.supplierId) ?? '',
      }));

    res.json({
      buyers: matchedBuyers,
      orders: matchedOrders,
      suppliers: matchedSuppliers,
      purchaseOrders: matchedPos,
    });
  } catch (err) {
    sendError(res, err, 'Quick search failed.');
  }
});

// ================= DASHBOARD =================
app.get('/api/dashboard', requireAuth, async (req: AuthRequest, res) => {
  if (denySupplier(req, res)) return;
  try {
    const scopedBuyer = getScopedBuyerId(req);
    const scopedBuyerIds = getScopedBuyerIds(req);
    const isBuyerScoped = scopedBuyer !== null;
    const rawQueryBuyerId = req.query.buyerId ? Number(req.query.buyerId) : null;
    const requestedBuyerId =
      rawQueryBuyerId && Number.isInteger(rawQueryBuyerId) && rawQueryBuyerId > 0
        ? rawQueryBuyerId
        : null;
    const buyerIdFilter =
      scopedBuyer === 'none'
        ? -1
        : scopedBuyer !== null
          ? scopedBuyer
          : requestedBuyerId && (scopedBuyerIds === null || scopedBuyerIds.includes(requestedBuyerId))
            ? requestedBuyerId
            : null;
    const rawOrderId = req.query.orderId ? Number(req.query.orderId) : null;
    const orderIdFilter =
      rawOrderId && Number.isInteger(rawOrderId) && rawOrderId > 0 ? rawOrderId : null;
    const stageFilter = typeof req.query.department === 'string' ? req.query.department : '';
    const fromDate = typeof req.query.fromDate === 'string' ? req.query.fromDate : '';
    const toDate = typeof req.query.toDate === 'string' ? req.query.toDate : '';

    const [
      allBuyersRaw,
      allSuppliers,
      allOrdersRaw,
      allItems,
      allPos,
      allSamples,
      allProdLogs,
      allShipments,
      allFinance,
      allCostings,
      allQuality,
      allTna,
    ] = await Promise.all([
      db.select().from(buyers),
      db.select().from(suppliers),
      db.select().from(orders),
      db.select().from(inventoryItems),
      db.select().from(purchaseOrders),
      db.select().from(samples),
      db.select().from(productionLogs),
      db.select().from(shipments),
      db.select().from(financeTransactions),
      db
        .select({
          id: costingSheets.id,
          orderId: costingSheets.orderId,
          costPerGarment: costingSheets.costPerGarment,
        })
        .from(costingSheets),
      db.select().from(qualityInspections),
      db
        .select({
          id: tnaTasks.id,
          orderId: tnaTasks.orderId,
          milestone: tnaTasks.milestone,
          plannedEnd: tnaTasks.plannedEnd,
          status: tnaTasks.status,
          supplierId: tnaTasks.supplierId,
          poId: tnaTasks.poId,
          sortOrder: tnaTasks.sortOrder,
        })
        .from(tnaTasks),
    ]);

    const allBuyers =
      scopedBuyerIds !== null ? allBuyersRaw.filter((b) => scopedBuyerIds.includes(b.id)) : allBuyersRaw;
    const allOrders =
      scopedBuyerIds !== null ? allOrdersRaw.filter((o) => scopedBuyerIds.includes(o.buyerId)) : allOrdersRaw;

    const buyerScopedOrders = buyerIdFilter
      ? allOrders.filter((o) => o.buyerId === buyerIdFilter)
      : allOrders;

    const filteredOrders = buyerScopedOrders.filter((o) => {
      if (orderIdFilter && o.id !== orderIdFilter) return false;
      return true;
    });
    const orderIdSet = new Set(filteredOrders.map((o) => o.id));
    const hasOrderScope = Boolean(orderIdFilter || buyerIdFilter || scopedBuyerIds !== null);

    const filteredProd = allProdLogs.filter((p) => {
      if (hasOrderScope && !orderIdSet.has(p.orderId)) return false;
      if (stageFilter && stageFilter !== 'All' && p.stage !== stageFilter) return false;
      if (fromDate && p.logDate < fromDate) return false;
      if (toDate && p.logDate > toDate) return false;
      return true;
    });

    const runningOrders = filteredOrders.filter(
      (o) => o.status !== 'Shipped' && o.status !== 'Cancelled',
    );
    const totalOrderValueInr = filteredOrders.reduce(
      (sum, o) => sum + toInr(o.orderQty * o.unitPrice, o.currency),
      0,
    );

    const fabricStockKg = isBuyerScoped
      ? 0
      : allItems
          .filter((i) => i.category === 'Raw Fabric' && i.unit === 'kg')
          .reduce((sum, i) => sum + i.balanceQty, 0);
    const trimsStockPcs = isBuyerScoped
      ? 0
      : allItems
          .filter((i) => i.category === 'Trims' || i.category === 'Accessories')
          .reduce((sum, i) => sum + i.balanceQty, 0);
    const lowStockAlerts = isBuyerScoped
      ? []
      : allItems.filter((i) => i.balanceQty <= i.minStockLevel);

    const pendingPos = allPos
      .filter((p) => !hasOrderScope || (p.orderId !== null && orderIdSet.has(p.orderId)))
      .filter((p) => !['GRN Received', 'Invoiced', 'Paid', 'Cancelled'].includes(p.status)).length;
    const pendingSamples = allSamples
      .filter((s) => {
        if (!hasOrderScope) return true;
        if (orderIdFilter) return s.orderId !== null && orderIdSet.has(s.orderId);
        return (
          (s.orderId !== null && orderIdSet.has(s.orderId)) ||
          (buyerIdFilter !== null && s.buyerId === buyerIdFilter)
        );
      })
      .filter((s) => !['Approved', 'Rejected'].includes(s.approvalStatus)).length;

    const totalOrderedQty = filteredOrders.reduce((s, o) => s + o.orderQty, 0) || 1;
    const sumStage = (stage: string) =>
      filteredProd.filter((p) => p.stage === stage).reduce((s, p) => s + p.goodQty, 0);
    const cuttingQty = sumStage('Cutting');
    const sewingQty = sumStage('Sewing');
    const finishingQty = sumStage('Finishing');
    const packedQty =
      sumStage('Packing') ||
      allShipments
        .filter((sh) => !hasOrderScope || orderIdSet.has(sh.orderId))
        .reduce((s, sh) => s + sh.packedQty, 0);

    const shipmentPendingQty = Math.max(
      0,
      filteredOrders.reduce((s, o) => s + o.orderQty, 0) -
        allShipments
          .filter((sh) => sh.dispatchStatus === 'Dispatched' || sh.dispatchStatus === 'Delivered')
          .filter((sh) => !hasOrderScope || orderIdSet.has(sh.orderId))
          .reduce((s, sh) => s + sh.packedQty, 0),
    );

    const supplierPayables = isBuyerScoped
      ? 0
      : allFinance
          .filter((f) => !hasOrderScope || (f.orderId !== null && orderIdSet.has(f.orderId)))
          .filter((f) => f.entryType === 'Supplier Bill' && f.paymentStatus !== 'Paid')
          .reduce((s, f) => s + toInr(f.totalAmount, f.currency, f.exchangeRate), 0);
    const supplierPaymentsMade = isBuyerScoped
      ? 0
      : allFinance
          .filter((f) => !hasOrderScope || (f.orderId !== null && orderIdSet.has(f.orderId)))
          .filter((f) => f.entryType === 'Supplier Payment')
          .reduce((s, f) => s + toInr(f.totalAmount, f.currency, f.exchangeRate), 0);

    const scopedFinance = hasOrderScope
      ? allFinance.filter((f) => f.orderId !== null && orderIdSet.has(f.orderId))
      : allFinance;

    const buyerInvoiced = scopedFinance
      .filter((f) => f.entryType === 'Buyer Invoice')
      .reduce((s, f) => s + toInr(f.totalAmount, f.currency, f.exchangeRate), 0);
    const buyerReceipts = scopedFinance
      .filter((f) => f.entryType === 'Buyer Receipt')
      .reduce((s, f) => s + toInr(f.totalAmount, f.currency, f.exchangeRate), 0);

    const monthlySales = scopedFinance
      .filter((f) => f.entryType === 'Buyer Invoice')
      .filter((f) => (!fromDate || f.entryDate >= fromDate) && (!toDate || f.entryDate <= toDate))
      .reduce((s, f) => s + toInr(f.totalAmount, f.currency, f.exchangeRate), 0);

    const monthlyPurchase = isBuyerScoped
      ? 0
      : allPos
          .filter((p) => !hasOrderScope || (p.orderId !== null && orderIdSet.has(p.orderId)))
          .filter((p) => p.status !== 'Cancelled')
          .reduce((s, p) => s + toInr(p.totalAmount, p.currency), 0);

    const avgEfficiency =
      filteredProd.length > 0
        ? filteredProd.reduce((s, p) => s + p.efficiencyPct, 0) / filteredProd.length
        : 0;

    // Order-wise profitability & Buyer→Order→PO→Style→T&A mapping (cost/margin redacted for Buyer logins)
    const todayIso = new Date().toISOString().slice(0, 10);
    const buyerMap = new Map(allBuyers.map((b) => [b.id, b.companyName]));
    const buyerCodeMap = new Map(allBuyers.map((b) => [b.id, b.buyerCode]));
    const supNameMap = new Map(allSuppliers.map((s) => [s.id, s.companyName]));

    const scopedTna = allTna.filter((t) => !hasOrderScope || orderIdSet.has(t.orderId));
    const tnaTotal = scopedTna.length;
    const tnaCompleted = scopedTna.filter((t) => t.status === 'Completed').length;
    const tnaOverdue = scopedTna.filter((t) => t.status !== 'Completed' && Boolean(t.plannedEnd) && t.plannedEnd < todayIso).length;
    const tnaCompletionPct = tnaTotal > 0 ? Math.round((tnaCompleted / tnaTotal) * 100) : 0;

    const orderProfitability = filteredOrders.map((o) => {
      const revenueInr = toInr(o.orderQty * o.unitPrice, o.currency);
      const costing = allCostings.find((c) => c.orderId === o.id);
      const estimatedCostInr = costing
        ? costing.costPerGarment * o.orderQty
        : revenueInr * 0.78;
      const profitInr = revenueInr - estimatedCostInr;
      const marginPct = revenueInr > 0 ? (profitInr / revenueInr) * 100 : 0;
      const oTna = allTna
        .filter((t) => t.orderId === o.id)
        .sort((a, b) => a.sortOrder - b.sortOrder || a.id - b.id);
      const oDone = oTna.filter((t) => t.status === 'Completed').length;
      const oLate = oTna.filter((t) => t.status !== 'Completed' && Boolean(t.plannedEnd) && t.plannedEnd < todayIso).length;
      const oNext = oTna.find((t) => t.status !== 'Completed');
      const oPos = allPos.filter((p) => p.orderId === o.id);
      const oSupIds = new Set<number>();
      for (const p of oPos) if (p.supplierId) oSupIds.add(p.supplierId);
      for (const t of oTna) if (t.supplierId) oSupIds.add(t.supplierId);
      const oTodayOut = allProdLogs
        .filter((l) => l.orderId === o.id && l.logDate === todayIso)
        .reduce((s, l) => s + Number(l.goodQty || 0), 0);
      return {
        orderId: o.id,
        buyerId: o.buyerId,
        buyerCode: buyerCodeMap.get(o.buyerId) ?? '',
        buyerPoNumber: o.buyerPoNumber ?? '',
        orderNo: o.orderNo,
        styleNumber: o.styleNumber,
        buyerName: buyerMap.get(o.buyerId) ?? '—',
        status: o.status,
        orderQty: o.orderQty,
        deliveryDate: o.deliveryDate || o.shipmentDate || '',
        revenueInr: Math.round(revenueInr),
        costInr: isBuyerScoped ? 0 : Math.round(estimatedCostInr),
        profitInr: isBuyerScoped ? 0 : Math.round(profitInr),
        marginPct: isBuyerScoped ? 0 : Number(marginPct.toFixed(1)),
        tnaTotal: oTna.length,
        tnaCompleted: oDone,
        tnaOverdue: oLate,
        tnaProgressPct: oTna.length > 0 ? Math.round((oDone / oTna.length) * 100) : 0,
        nextMilestone: oNext ? `${oNext.milestone}${oNext.plannedEnd ? ` (${oNext.plannedEnd})` : ''}` : oTna.length > 0 ? 'All completed' : 'No T&A yet',
        poCount: oPos.length,
        poNumbers: oPos.slice(0, 3).map((p) => p.poNumber),
        supplierNames: Array.from(oSupIds).map((sid) => supNameMap.get(sid) ?? '').filter(Boolean),
        todayOutputQty: oTodayOut,
      };
    });

    // Stage progress breakdown chart data
    const stageProgress = ['Cutting', 'Sewing', 'Finishing', 'Packing'].map((stage) => {
      const good = filteredProd
        .filter((p) => p.stage === stage)
        .reduce((s, p) => s + p.goodQty, 0);
      const target = filteredProd
        .filter((p) => p.stage === stage)
        .reduce((s, p) => s + p.targetQty, 0);
      return {
        stage,
        goodQty: good,
        targetQty: target || oSafeTarget(totalOrderedQty),
        completionPct: Math.min(100, Math.round((good / totalOrderedQty) * 100)),
      };
    });

    const visibleBuyersList = isBuyerScoped
      ? allBuyers.filter((b) => b.id === buyerIdFilter)
      : allBuyers;
    const openQualityCaps = allQuality
      .filter((q) => !hasOrderScope || (q.orderId !== null && orderIdSet.has(q.orderId)))
      .filter((q) => q.status === 'Open CAP' || q.status === 'Fail');

    const buyerSummaryStats = visibleBuyersList.map((b) => {
      const bOrds = allOrders.filter((o) => o.buyerId === b.id);
      const bOrdIds = new Set(bOrds.map((o) => o.id));
      const bTna = allTna.filter((t) => bOrdIds.has(t.orderId));
      const bDone = bTna.filter((t) => t.status === 'Completed').length;
      const bLate = bTna.filter((t) => t.status !== 'Completed' && Boolean(t.plannedEnd) && t.plannedEnd < todayIso).length;
      const bPos = allPos.filter((p) => p.orderId !== null && bOrdIds.has(p.orderId)).length;
      return {
        id: b.id,
        buyerCode: b.buyerCode,
        companyName: b.companyName,
        ordersCount: bOrds.length,
        poCount: bPos,
        tnaTotal: bTna.length,
        tnaCompleted: bDone,
        tnaOverdue: bLate,
        tnaProgressPct: bTna.length > 0 ? Math.round((bDone / bTna.length) * 100) : 0,
      };
    });

    res.json({
      kpis: {
        activeBuyers: visibleBuyersList.filter((b) => b.isActive).length,
        totalSuppliers: isBuyerScoped ? 0 : allSuppliers.filter((s) => s.isActive).length,
        runningOrders: runningOrders.length,
        totalOrderValueInr: Math.round(totalOrderValueInr),
        fabricStockKg: Number(fabricStockKg.toFixed(1)),
        trimsStockPcs: Math.round(trimsStockPcs),
        pendingPurchaseOrders: pendingPos,
        pendingSampleApprovals: pendingSamples,
        cuttingProgressPct: Math.min(100, Math.round((cuttingQty / totalOrderedQty) * 100)),
        sewingProgressPct: Math.min(100, Math.round((sewingQty / totalOrderedQty) * 100)),
        finishingProgressPct: Math.min(100, Math.round((finishingQty / totalOrderedQty) * 100)),
        packedQty,
        shipmentPendingQty,
        outstandingSupplierPaymentsInr: Math.round(Math.max(0, supplierPayables - supplierPaymentsMade)),
        buyerReceivablesInr: Math.round(Math.max(0, buyerInvoiced - buyerReceipts)),
        monthlySalesInr: Math.round(monthlySales),
        monthlyPurchaseInr: Math.round(monthlyPurchase),
        productionEfficiencyPct: Number(avgEfficiency.toFixed(1)),
        tnaTotal,
        tnaCompleted,
        tnaOverdue,
        tnaCompletionPct,
      },
      lowStockAlerts: lowStockAlerts.slice(0, 6),
      openQualityCaps,
      stageProgress,
      orderProfitability,
      buyers: buyerSummaryStats,
      orders: buyerScopedOrders.map((o) => ({
        id: o.id,
        buyerId: o.buyerId,
        buyerPoNumber: o.buyerPoNumber ?? '',
        orderNo: o.orderNo,
        styleNumber: o.styleNumber,
      })),
    });
  } catch (err) {
    sendError(res, err, 'Failed to load dashboard metrics.');
  }
});

function oSafeTarget(qty: number) {
  return Math.max(qty, 1);
}

// ================= ALL ON-HAND BUYER STATUS (CROSS-MODULE LINKED) =================
app.get('/api/onhand-buyer-status', requireAuth, async (req: AuthRequest, res) => {
  if (denySupplier(req, res)) return;
  try {
    const scopedBuyer = getScopedBuyerId(req);
    if (scopedBuyer === 'none') {
      res.json({
        totals: {
          totalBuyers: 0,
          activeBuyersWithOnHand: 0,
          totalOnHandOrders: 0,
          totalOnHandQty: 0,
          totalOnHandValueInr: 0,
          overdueOrders: 0,
          totalPackedQty: 0,
          totalShippedQty: 0,
          totalReceivablesInr: 0,
          pendingSamples: 0,
          pendingTrims: 0,
          openQualityCaps: 0,
        },
        merchandisers: [],
        buyers: [],
      });
      return;
    }

    const buyerIdFilter =
      scopedBuyer !== null
        ? scopedBuyer
        : req.query.buyerId
          ? Number(req.query.buyerId)
          : null;

    const [
      allBuyers,
      allOrders,
      allCostings,
      allSamples,
      allTrims,
      allInvTxns,
      allPos,
      allProdLogs,
      allQuality,
      allShipments,
      allFinance,
    ] = await Promise.all([
      db.select().from(buyers).orderBy(buyers.companyName),
      db.select().from(orders).orderBy(desc(orders.createdAt)),
      db
        .select({
          id: costingSheets.id,
          orderId: costingSheets.orderId,
          versionNo: costingSheets.versionNo,
          status: costingSheets.status,
          profitMarginPct: costingSheets.profitMarginPct,
        })
        .from(costingSheets),
      db.select().from(samples),
      db.select().from(trimsApprovals),
      db.select().from(inventoryTransactions),
      db.select().from(purchaseOrders),
      db.select().from(productionLogs),
      db.select().from(qualityInspections),
      db.select().from(shipments),
      db.select().from(financeTransactions),
    ]);

    const todayStr = new Date().toISOString().slice(0, 10);

    // Group order-linked records by orderId for O(1) lookup
    const costingByOrder = new Map<number, typeof allCostings>();
    for (const c of allCostings) {
      if (!c.orderId) continue;
      const arr = costingByOrder.get(c.orderId) ?? [];
      arr.push(c);
      costingByOrder.set(c.orderId, arr);
    }

    const samplesByOrder = new Map<number, typeof allSamples>();
    for (const s of allSamples) {
      if (!s.orderId) continue;
      const arr = samplesByOrder.get(s.orderId) ?? [];
      arr.push(s);
      samplesByOrder.set(s.orderId, arr);
    }

    const trimsByOrder = new Map<number, typeof allTrims>();
    for (const t of allTrims) {
      if (!t.orderId) continue;
      const arr = trimsByOrder.get(t.orderId) ?? [];
      arr.push(t);
      trimsByOrder.set(t.orderId, arr);
    }

    const invByOrder = new Map<number, typeof allInvTxns>();
    for (const tx of allInvTxns) {
      if (!tx.orderId) continue;
      const arr = invByOrder.get(tx.orderId) ?? [];
      arr.push(tx);
      invByOrder.set(tx.orderId, arr);
    }

    const poByOrder = new Map<number, typeof allPos>();
    for (const po of allPos) {
      if (!po.orderId) continue;
      const arr = poByOrder.get(po.orderId) ?? [];
      arr.push(po);
      poByOrder.set(po.orderId, arr);
    }

    const prodByOrder = new Map<number, typeof allProdLogs>();
    for (const p of allProdLogs) {
      const arr = prodByOrder.get(p.orderId) ?? [];
      arr.push(p);
      prodByOrder.set(p.orderId, arr);
    }

    const qcByOrder = new Map<number, typeof allQuality>();
    for (const q of allQuality) {
      const arr = qcByOrder.get(q.orderId) ?? [];
      arr.push(q);
      qcByOrder.set(q.orderId, arr);
    }

    const shipByOrder = new Map<number, typeof allShipments>();
    for (const sh of allShipments) {
      const arr = shipByOrder.get(sh.orderId) ?? [];
      arr.push(sh);
      shipByOrder.set(sh.orderId, arr);
    }

    const finByOrder = new Map<number, typeof allFinance>();
    for (const f of allFinance) {
      if (!f.orderId) continue;
      const arr = finByOrder.get(f.orderId) ?? [];
      arr.push(f);
      finByOrder.set(f.orderId, arr);
    }

    const scopedBuyerIdsForStatus = getScopedBuyerIds(req);
    const merchSet = new Set<string>();
    const visibleBuyers = buyerIdFilter
      ? allBuyers.filter((b) => b.id === buyerIdFilter && (scopedBuyerIdsForStatus === null || scopedBuyerIdsForStatus.includes(b.id)))
      : scopedBuyerIdsForStatus !== null
        ? allBuyers.filter((b) => scopedBuyerIdsForStatus.includes(b.id))
        : allBuyers;

    let totalOnHandOrders = 0;
    let totalOnHandQty = 0;
    let totalOnHandValueInr = 0;
    let activeBuyersWithOnHand = 0;
    let totalOverdueOrders = 0;
    let totalPackedQty = 0;
    let totalShippedQty = 0;
    let totalReceivablesInr = 0;
    let totalPendingSamples = 0;
    let totalPendingTrims = 0;
    let totalOpenQualityCaps = 0;

    const buyerSummaries = visibleBuyers.map((buyer) => {
      const buyerOrdersRaw = allOrders.filter((o) => o.buyerId === buyer.id);

      const stageCounts: Record<string, number> = {};
      let onHandOrders = 0;
      let shippedOrders = 0;
      let cancelledOrders = 0;
      let onHandQty = 0;
      let totalOrderQty = 0;
      let onHandValueInr = 0;
      let totalValueInr = 0;
      let overdueOrders = 0;
      let nearestDeliveryDate = '';

      const bCosting = { total: 0, approved: 0, draft: 0, marginSum: 0, marginCount: 0 };
      const bSampling = { total: 0, approved: 0, pending: 0, rejected: 0 };
      const bTrims = { total: 0, approved: 0, pending: 0, rejected: 0 };
      const bFabric = { issuedQty: 0, receivedQty: 0, txnCount: 0 };
      const bPurchasing = { totalPos: 0, openPos: 0, receivedPos: 0, totalPoValueInr: 0 };
      const bProd = { cuttingQty: 0, sewingQty: 0, finishingQty: 0, packingQty: 0 };
      const bQuality = { totalChecks: 0, passedChecks: 0, failedChecks: 0, openCaps: 0 };
      const bShip = { totalShipments: 0, packedQty: 0, shippedQty: 0, pendingQty: 0 };
      const bFin = { invoicedInr: 0, receivedInr: 0, balanceDueInr: 0 };

      const linkedOrders = buyerOrdersRaw.map((o) => {
        if (o.merchandiserName?.trim()) merchSet.add(o.merchandiserName.trim());
        stageCounts[o.status] = (stageCounts[o.status] ?? 0) + 1;

        const isOnHand = o.status !== 'Shipped' && o.status !== 'Cancelled';
        const valueInr = Number(toInr(o.orderQty * o.unitPrice, o.currency).toFixed(2));
        totalOrderQty += o.orderQty;
        totalValueInr += valueInr;

        const targetDate = o.deliveryDate || o.shipmentDate || '';
        const isOverdue = Boolean(isOnHand && targetDate && targetDate < todayStr);

        if (isOnHand) {
          onHandOrders += 1;
          onHandQty += o.orderQty;
          onHandValueInr += valueInr;
          if (isOverdue) overdueOrders += 1;
          if (targetDate && (!nearestDeliveryDate || targetDate < nearestDeliveryDate)) {
            nearestDeliveryDate = targetDate;
          }
        } else if (o.status === 'Shipped') {
          shippedOrders += 1;
        } else if (o.status === 'Cancelled') {
          cancelledOrders += 1;
        }

        // Costing linked to order
        const oCost = costingByOrder.get(o.id) ?? [];
        const costApproved = oCost.filter((c) => c.status === 'Approved').length;
        const costDraft = oCost.length - costApproved;
        const latestCost = [...oCost].sort((a, b) => b.versionNo - a.versionNo)[0];
        const avgMarginPct = latestCost ? Number(latestCost.profitMarginPct.toFixed(1)) : 0;
        bCosting.total += oCost.length;
        bCosting.approved += costApproved;
        bCosting.draft += costDraft;
        if (latestCost) {
          bCosting.marginSum += latestCost.profitMarginPct;
          bCosting.marginCount += 1;
        }

        // Sampling linked to order
        const oSamp = samplesByOrder.get(o.id) ?? [];
        const sampApproved = oSamp.filter((s) => s.approvalStatus === 'Approved').length;
        const sampRejected = oSamp.filter((s) => s.approvalStatus === 'Rejected').length;
        const sampPending = oSamp.length - sampApproved - sampRejected;
        bSampling.total += oSamp.length;
        bSampling.approved += sampApproved;
        bSampling.pending += sampPending;
        bSampling.rejected += sampRejected;

        // Trims linked to order
        const oTrim = trimsByOrder.get(o.id) ?? [];
        const trimApproved = oTrim.filter((t) => t.status === 'Approved').length;
        const trimRejected = oTrim.filter((t) => t.status === 'Rejected').length;
        const trimPending = oTrim.length - trimApproved - trimRejected;
        bTrims.total += oTrim.length;
        bTrims.approved += trimApproved;
        bTrims.pending += trimPending;
        bTrims.rejected += trimRejected;

        // Fabric & store ledger linked to order
        const oInv = invByOrder.get(o.id) ?? [];
        const fabIssued = oInv.reduce((sum, tx) => sum + (tx.outwardQty || 0), 0);
        const fabReceived = oInv.reduce((sum, tx) => sum + (tx.inwardQty || 0), 0);
        bFabric.issuedQty += fabIssued;
        bFabric.receivedQty += fabReceived;
        bFabric.txnCount += oInv.length;

        // Purchasing / POs linked to order
        const oPo = poByOrder.get(o.id) ?? [];
        const poReceived = oPo.filter((p) => p.status === 'Received' || p.status === 'Closed').length;
        const poOpen = oPo.filter((p) => p.status !== 'Received' && p.status !== 'Closed' && p.status !== 'Cancelled').length;
        const poValueInr = oPo.reduce((sum, p) => sum + toInr(p.totalAmount, p.currency), 0);
        bPurchasing.totalPos += oPo.length;
        bPurchasing.openPos += poOpen;
        bPurchasing.receivedPos += poReceived;
        bPurchasing.totalPoValueInr += poValueInr;

        // Production floor linked to order
        const oProd = prodByOrder.get(o.id) ?? [];
        const cuttingQty = oProd.filter((p) => p.stage === 'Cutting').reduce((s, p) => s + p.goodQty, 0);
        const sewingQty = oProd.filter((p) => p.stage === 'Sewing').reduce((s, p) => s + p.goodQty, 0);
        const finishingQty = oProd.filter((p) => p.stage === 'Finishing').reduce((s, p) => s + p.goodQty, 0);
        const packingQty = oProd.filter((p) => p.stage === 'Packing').reduce((s, p) => s + p.goodQty, 0);
        const tgt = oSafeTarget(o.orderQty);
        const overallPct = Math.min(
          100,
          Math.round(((cuttingQty + sewingQty + finishingQty) / (tgt * 3)) * 100),
        );
        bProd.cuttingQty += cuttingQty;
        bProd.sewingQty += sewingQty;
        bProd.finishingQty += finishingQty;
        bProd.packingQty += packingQty;

        // Quality inspections linked to order
        const oQc = qcByOrder.get(o.id) ?? [];
        const qcPass = oQc.filter((q) => q.status === 'Pass').length;
        const qcFail = oQc.filter((q) => q.status === 'Fail').length;
        const qcCap = oQc.filter((q) => q.status === 'Open CAP' || q.status === 'Fail').length;
        bQuality.totalChecks += oQc.length;
        bQuality.passedChecks += qcPass;
        bQuality.failedChecks += qcFail;
        bQuality.openCaps += qcCap;

        // Shipments linked to order
        const oShip = shipByOrder.get(o.id) ?? [];
        const packedQty = oShip.reduce((s, sh) => s + sh.packedQty, 0);
        const shippedQty = oShip
          .filter((sh) => sh.dispatchStatus === 'Dispatched' || sh.dispatchStatus === 'Delivered')
          .reduce((s, sh) => s + sh.packedQty, 0);
        const pendingQty = Math.max(0, o.orderQty - shippedQty);
        const latestShipStatus =
          oShip.length > 0
            ? oShip[oShip.length - 1].dispatchStatus
            : o.status === 'Shipped'
              ? 'Dispatched'
              : 'Not Packed';
        bShip.totalShipments += oShip.length;
        bShip.packedQty += packedQty;
        bShip.shippedQty += shippedQty;
        bShip.pendingQty += pendingQty;

        // Finance / Receivables linked to order
        const oFin = finByOrder.get(o.id) ?? [];
        const invoicedInr = oFin
          .filter((f) => f.entryType === 'Sales Invoice')
          .reduce((s, f) => s + toInr(f.totalAmount, f.currency, f.exchangeRate), 0);
        const receivedInr = oFin
          .filter((f) => f.entryType === 'Buyer Receipt' || (f.entryType === 'Sales Invoice' && f.paymentStatus === 'Paid'))
          .reduce((s, f) => s + toInr(f.totalAmount, f.currency, f.exchangeRate), 0);
        const balanceDueInr = Math.max(0, invoicedInr - receivedInr);
        bFin.invoicedInr += invoicedInr;
        bFin.receivedInr += receivedInr;
        bFin.balanceDueInr += balanceDueInr;

        return {
          orderId: o.id,
          orderNo: o.orderNo,
          buyerPoNumber: o.buyerPoNumber,
          styleNumber: o.styleNumber,
          category: o.category,
          colour: o.colour,
          orderQty: o.orderQty,
          unitPrice: o.unitPrice,
          currency: o.currency,
          valueInr,
          deliveryDate: o.deliveryDate,
          shipmentDate: o.shipmentDate,
          status: o.status,
          isOnHand,
          isOverdue,
          merchandiserName: o.merchandiserName,
          costing: {
            total: oCost.length,
            approved: costApproved,
            draft: costDraft,
            avgMarginPct,
            status: latestCost?.status ?? 'None',
          },
          sampling: {
            total: oSamp.length,
            approved: sampApproved,
            pending: sampPending,
            rejected: sampRejected,
          },
          trims: {
            total: oTrim.length,
            approved: trimApproved,
            pending: trimPending,
            rejected: trimRejected,
          },
          fabric: {
            issuedQty: Number(fabIssued.toFixed(1)),
            receivedQty: Number(fabReceived.toFixed(1)),
            txnCount: oInv.length,
          },
          purchasing: {
            totalPos: oPo.length,
            openPos: poOpen,
            receivedPos: poReceived,
            totalPoValueInr: Number(poValueInr.toFixed(0)),
          },
          production: {
            cuttingQty,
            sewingQty,
            finishingQty,
            packingQty,
            overallPct,
          },
          quality: {
            totalChecks: oQc.length,
            passedChecks: qcPass,
            failedChecks: qcFail,
            openCaps: qcCap,
          },
          shipments: {
            totalShipments: oShip.length,
            packedQty,
            shippedQty,
            pendingQty,
            latestStatus: latestShipStatus,
          },
          finance: {
            invoicedInr: Number(invoicedInr.toFixed(0)),
            receivedInr: Number(receivedInr.toFixed(0)),
            balanceDueInr: Number(balanceDueInr.toFixed(0)),
          },
        };
      });

      // Also include unlinked buyer-level samples so nothing is missed
      const unlinkedBuyerSamples = allSamples.filter((s) => s.buyerId === buyer.id && !s.orderId);
      if (unlinkedBuyerSamples.length > 0) {
        const sApp = unlinkedBuyerSamples.filter((s) => s.approvalStatus === 'Approved').length;
        const sRej = unlinkedBuyerSamples.filter((s) => s.approvalStatus === 'Rejected').length;
        bSampling.total += unlinkedBuyerSamples.length;
        bSampling.approved += sApp;
        bSampling.rejected += sRej;
        bSampling.pending += unlinkedBuyerSamples.length - sApp - sRej;
      }

      if (onHandOrders > 0) activeBuyersWithOnHand += 1;
      totalOnHandOrders += onHandOrders;
      totalOnHandQty += onHandQty;
      totalOnHandValueInr += onHandValueInr;
      totalOverdueOrders += overdueOrders;
      totalPackedQty += bShip.packedQty;
      totalShippedQty += bShip.shippedQty;
      totalReceivablesInr += bFin.balanceDueInr;
      totalPendingSamples += bSampling.pending;
      totalPendingTrims += bTrims.pending;
      totalOpenQualityCaps += bQuality.openCaps;

      const prodOverallPct =
        totalOrderQty > 0
          ? Math.min(
              100,
              Math.round(((bProd.cuttingQty + bProd.sewingQty + bProd.finishingQty) / (totalOrderQty * 3)) * 100),
            )
          : 0;

      return {
        buyerId: buyer.id,
        buyerCode: buyer.buyerCode,
        companyName: buyer.companyName,
        contactPerson: buyer.contactPerson,
        country: buyer.country,
        currency: buyer.currency,
        paymentTerms: buyer.paymentTerms,
        isActive: buyer.isActive,
        totalOrders: buyerOrdersRaw.length,
        onHandOrders,
        shippedOrders,
        cancelledOrders,
        onHandQty,
        totalOrderQty,
        onHandValueInr: Number(onHandValueInr.toFixed(0)),
        totalValueInr: Number(totalValueInr.toFixed(0)),
        nearestDeliveryDate,
        overdueOrders,
        stageCounts,
        costing: {
          total: bCosting.total,
          approved: bCosting.approved,
          draft: bCosting.draft,
          avgMarginPct:
            bCosting.marginCount > 0 ? Number((bCosting.marginSum / bCosting.marginCount).toFixed(1)) : 0,
        },
        sampling: bSampling,
        trims: bTrims,
        fabric: {
          issuedQty: Number(bFabric.issuedQty.toFixed(1)),
          receivedQty: Number(bFabric.receivedQty.toFixed(1)),
          txnCount: bFabric.txnCount,
        },
        purchasing: {
          totalPos: bPurchasing.totalPos,
          openPos: bPurchasing.openPos,
          receivedPos: bPurchasing.receivedPos,
          totalPoValueInr: Number(bPurchasing.totalPoValueInr.toFixed(0)),
        },
        production: {
          ...bProd,
          overallPct: prodOverallPct,
        },
        quality: bQuality,
        shipments: bShip,
        finance: {
          invoicedInr: Number(bFin.invoicedInr.toFixed(0)),
          receivedInr: Number(bFin.receivedInr.toFixed(0)),
          balanceDueInr: Number(bFin.balanceDueInr.toFixed(0)),
        },
        orders: linkedOrders,
      };
    });

    // Sort buyers with on-hand orders first, then by on-hand value desc
    buyerSummaries.sort((a, b) => {
      if (b.onHandOrders !== a.onHandOrders) return b.onHandOrders - a.onHandOrders;
      if (b.onHandValueInr !== a.onHandValueInr) return b.onHandValueInr - a.onHandValueInr;
      return a.companyName.localeCompare(b.companyName);
    });

    res.json({
      totals: {
        totalBuyers: visibleBuyers.length,
        activeBuyersWithOnHand,
        totalOnHandOrders,
        totalOnHandQty,
        totalOnHandValueInr: Number(totalOnHandValueInr.toFixed(0)),
        overdueOrders: totalOverdueOrders,
        totalPackedQty,
        totalShippedQty,
        totalReceivablesInr: Number(totalReceivablesInr.toFixed(0)),
        pendingSamples: totalPendingSamples,
        pendingTrims: totalPendingTrims,
        openQualityCaps: totalOpenQualityCaps,
      },
      merchandisers: Array.from(merchSet).sort(),
      buyers: buyerSummaries,
    });
  } catch (err) {
    sendError(res, err, 'Failed to load all on-hand buyer status.');
  }
});

// ================= BUYERS =================
app.get('/api/buyers', requireAuth, async (req: AuthRequest, res) => {
  if (denySupplier(req, res)) return;
  try {
    const scopedBuyerIds = getScopedBuyerIds(req);
    if (scopedBuyerIds !== null && scopedBuyerIds.length === 0) {
      res.json([]);
      return;
    }
    const rows =
      scopedBuyerIds !== null
        ? await db.select().from(buyers).where(inArray(buyers.id, scopedBuyerIds)).orderBy(desc(buyers.id))
        : await db.select().from(buyers).orderBy(desc(buyers.id));
    res.json(rows);
  } catch (err) {
    sendError(res, err, 'Failed to fetch buyers.');
  }
});

app.post('/api/buyers/extract-document', requireAuth, async (req: AuthRequest, res) => {
  if (!(await checkPermission(req, res, 'buyers', 'canCreate'))) return;
  try {
    const { fileName, mimeType, fileDataBase64 } = req.body ?? {};
    const safeMime = String(mimeType ?? '').toLowerCase();
    const allowedMimes = new Set(['application/pdf', 'image/png', 'image/jpeg', 'image/webp']);
    if (!allowedMimes.has(safeMime)) {
      res.status(400).json({ error: 'Please upload a PDF, PNG, JPG, or WEBP file containing buyer details.' });
      return;
    }
    if (!fileDataBase64 || typeof fileDataBase64 !== 'string') {
      res.status(400).json({ error: 'Uploaded file content is missing.' });
      return;
    }
    const cleanBase64 = fileDataBase64.includes(',')
      ? fileDataBase64.split(',')[1]
      : fileDataBase64;
    if (cleanBase64.length > 14_000_000) {
      res.status(400).json({ error: 'File is too large. Please keep uploads under 10 MB.' });
      return;
    }

    const extracted = await extractBuyerDetailsWithGemini(cleanBase64, safeMime);

    // Check for potential duplicate buyer by name or email
    let duplicateBuyer: { id: number; buyerCode: string; companyName: string } | null = null;
    const allBuyers = await db
      .select({ id: buyers.id, buyerCode: buyers.buyerCode, companyName: buyers.companyName, email: buyers.email })
      .from(buyers);
    const nameNeedle = extracted.companyName.trim().toLowerCase();
    const emailNeedle = extracted.email.trim().toLowerCase();
    const matched = allBuyers.find((b) => {
      if (emailNeedle && b.email.trim().toLowerCase() === emailNeedle) return true;
      if (!nameNeedle) return false;
      const bn = b.companyName.trim().toLowerCase();
      return bn === nameNeedle || (bn.length >= 3 && (bn.includes(nameNeedle) || nameNeedle.includes(bn)));
    });
    if (matched) {
      duplicateBuyer = {
        id: matched.id,
        buyerCode: matched.buyerCode,
        companyName: matched.companyName,
      };
    }

    const [archived] = await db
      .insert(ocrDocuments)
      .values({
        fileName: String(fileName ?? 'buyer-details').slice(0, 200),
        mimeType: safeMime,
        docType: 'Buyer Profile',
        fileDataBase64: cleanBase64,
        extractedJson: JSON.stringify(extracted),
        supplierName: extracted.companyName || '',
        invoiceNumber: extracted.email || extracted.phone || '',
        invoiceDate: new Date().toISOString().slice(0, 10),
        totalAmount: 0,
        currency: extracted.currency || 'USD',
        confidenceScore: Number(extracted.confidenceScore || 0),
        status: 'Pending Review',
        uploadedBy: req.erpUser?.fullName || req.erpUser?.email || 'User',
      })
      .returning({ id: ocrDocuments.id });

    await logActivity(
      req,
      'buyers',
      'EXTRACT_DOC',
      'ocr_document',
      archived.id,
      `Buyer Details: ${String(fileName ?? 'upload')}`,
    );

    res.json({ extracted, duplicateBuyer, ocrDocId: archived.id });
  } catch (err) {
    sendError(res, err, 'Failed to extract buyer details from the uploaded file.');
  }
});

app.post('/api/buyers', requireAuth, async (req: AuthRequest, res) => {
  if (!(await checkPermission(req, res, 'buyers', 'canCreate'))) return;
  try {
    const body = req.body ?? {};
    if (!body.companyName?.trim()) {
      res.status(400).json({ error: 'Company name is required.' });
      return;
    }
    const buyerCode =
      body.buyerCode?.trim() || `BYR-${String(Date.now()).slice(-4)}`;
    const inserted = await db
      .insert(buyers)
      .values({
        buyerCode,
        companyName: body.companyName.trim(),
        contactPerson: String(body.contactPerson ?? ''),
        email: String(body.email ?? ''),
        phone: String(body.phone ?? ''),
        billingAddress: String(body.billingAddress ?? ''),
        shippingAddress: String(body.shippingAddress ?? ''),
        country: String(body.country ?? 'India'),
        paymentTerms: String(body.paymentTerms ?? 'Net 30 Days'),
        currency: String(body.currency ?? 'USD'),
        merchandiserName: String(body.merchandiserName ?? ''),
        requirements: String(body.requirements ?? ''),
        isActive: body.isActive !== false,
      })
      .returning();

    if (body.ocrDocId && Number.isFinite(Number(body.ocrDocId))) {
      await db
        .update(ocrDocuments)
        .set({
          status: 'Posted',
          postedModule: 'buyers',
          postedRefId: inserted[0].buyerCode,
        })
        .where(eq(ocrDocuments.id, Number(body.ocrDocId)));
    }

    await logActivity(req, 'buyers', 'CREATE', 'buyer', inserted[0].id, inserted[0].companyName);
    res.status(201).json(inserted[0]);
  } catch (err) {
    sendError(res, err, 'Failed to create buyer.');
  }
});

app.put('/api/buyers/:id', requireAuth, async (req: AuthRequest, res) => {
  if (!(await checkPermission(req, res, 'buyers', 'canEdit'))) return;
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid buyer ID.' });
      return;
    }
    if (!canAccessBuyer(req, id)) {
      res.status(403).json({ error: 'You do not have access to modify this buyer.' });
      return;
    }
    const b = req.body ?? {};
    const updated = await db
      .update(buyers)
      .set({
        companyName: b.companyName,
        contactPerson: b.contactPerson,
        email: b.email,
        phone: b.phone,
        billingAddress: b.billingAddress,
        shippingAddress: b.shippingAddress,
        country: b.country,
        paymentTerms: b.paymentTerms,
        currency: b.currency,
        ...(b.merchandiserName !== undefined ? { merchandiserName: String(b.merchandiserName ?? '') } : {}),
        requirements: b.requirements,
        isActive: b.isActive,
      })
      .where(eq(buyers.id, id))
      .returning();
    if (!updated.length) {
      res.status(404).json({ error: 'Buyer not found.' });
      return;
    }
    await logActivity(req, 'buyers', 'UPDATE', 'buyer', id, updated[0].companyName);
    res.json(updated[0]);
  } catch (err) {
    sendError(res, err, 'Failed to update buyer.');
  }
});

app.delete('/api/buyers/:id', requireAuth, async (req: AuthRequest, res) => {
  if (!(await checkPermission(req, res, 'buyers', 'canDelete'))) return;
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid buyer ID.' });
      return;
    }

    const [existing] = await db
      .select({ id: buyers.id, companyName: buyers.companyName })
      .from(buyers)
      .where(eq(buyers.id, id))
      .limit(1);

    if (!existing) {
      res.status(404).json({ error: 'Buyer not found.' });
      return;
    }

    const [orderRows, sampleRows, shipRows] = await Promise.all([
      db.select({ id: orders.id }).from(orders).where(eq(orders.buyerId, id)),
      db.select({ count: sql<number>`count(*)::int` }).from(samples).where(eq(samples.buyerId, id)),
      db.select({ count: sql<number>`count(*)::int` }).from(shipments).where(eq(shipments.buyerId, id)),
    ]);

    const orderIds = orderRows.map((o) => o.id);
    const linkedCounts = {
      orders: orderIds.length,
      samples: Number(sampleRows[0]?.count ?? 0),
      shipments: Number(shipRows[0]?.count ?? 0),
    };
    const totalLinked = linkedCounts.orders + linkedCounts.samples + linkedCounts.shipments;
    const force = req.query.force === 'true';

    if (totalLinked > 0 && !force) {
      const parts: string[] = [];
      if (linkedCounts.orders > 0) parts.push(`${linkedCounts.orders} order${linkedCounts.orders === 1 ? '' : 's'}`);
      if (linkedCounts.samples > 0) parts.push(`${linkedCounts.samples} sample${linkedCounts.samples === 1 ? '' : 's'}`);
      if (linkedCounts.shipments > 0) parts.push(`${linkedCounts.shipments} shipment${linkedCounts.shipments === 1 ? '' : 's'}`);
      res.status(409).json({
        error: `Buyer "${existing.companyName}" is linked to ${parts.join(', ')}. Confirm if you want to remove those linked records as well.`,
        linkedCounts,
        requiresForce: true,
      });
      return;
    }

    await db.transaction(async (tx) => {
      if (linkedCounts.shipments > 0) {
        await tx.delete(shipments).where(eq(shipments.buyerId, id));
      }
      if (orderIds.length > 0) {
        await tx.delete(shipments).where(inArray(shipments.orderId, orderIds));
        await tx.delete(productionLogs).where(inArray(productionLogs.orderId, orderIds));
        await tx.delete(qualityInspections).where(inArray(qualityInspections.orderId, orderIds));
        await tx.delete(orders).where(eq(orders.buyerId, id));
      }
      if (linkedCounts.samples > 0) {
        await tx.delete(samples).where(eq(samples.buyerId, id));
      }
      await tx.delete(buyers).where(eq(buyers.id, id));
    });

    await logActivity(
      req,
      'buyers',
      'DELETE',
      'buyer',
      id,
      totalLinked > 0
        ? `Deleted ${existing.companyName} with ${totalLinked} linked record(s)`
        : `Deleted ${existing.companyName}`,
    );
    res.json({ deleted: true, companyName: existing.companyName, removedLinkedCount: totalLinked });
  } catch (err) {
    sendError(res, err, 'Unable to delete buyer right now.');
  }
});

// ================= SUPPLIERS =================
const ALLOWED_SUPPLIER_CATEGORIES = new Set([
  'Fabric',
  'Trims',
  'Packing',
  'Printing',
  'Embroidery',
  'Washing',
  'Job Work',
  'Other',
]);
const ALLOWED_SUPPLIER_CURRENCIES = new Set(['INR', 'USD', 'EUR', 'GBP', 'AED']);

function normalizeSupplierCategory(raw: unknown): string {
  const val = String(raw ?? '').trim();
  if (ALLOWED_SUPPLIER_CATEGORIES.has(val)) return val;
  const lower = val.toLowerCase();
  if (lower.includes('fabric') || lower.includes('yarn') || lower.includes('knit') || lower.includes('dye')) return 'Fabric';
  if (lower.includes('trim') || lower.includes('label') || lower.includes('tag') || lower.includes('thread') || lower.includes('button') || lower.includes('zip')) return 'Trims';
  if (lower.includes('pack') || lower.includes('carton') || lower.includes('poly')) return 'Packing';
  if (lower.includes('print')) return 'Printing';
  if (lower.includes('emb')) return 'Embroidery';
  if (lower.includes('wash')) return 'Washing';
  if (lower.includes('job') || lower.includes('cmt') || lower.includes('stitch') || lower.includes('cut')) return 'Job Work';
  return 'Other';
}

function normalizeSupplierCurrency(raw: unknown): string {
  const up = String(raw ?? '').trim().toUpperCase();
  return ALLOWED_SUPPLIER_CURRENCIES.has(up) ? up : 'INR';
}

function clampSupplierRating(raw: unknown): number {
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return 4.5;
  return Math.min(5, Math.max(1, Math.round(n * 10) / 10));
}

function resolveSupplierActive(statusVal: unknown, fallback = true): boolean {
  if (typeof statusVal === 'boolean') return statusVal;
  const s = String(statusVal ?? '').trim().toLowerCase();
  if (!s) return fallback;
  if (['inactive', 'disabled', 'blocked', 'blacklisted', 'closed', 'hold', 'suspended', 'false', '0'].some((k) => s.includes(k))) {
    return false;
  }
  if (['active', 'approved', 'verified', 'open', 'enabled', 'true', '1'].some((k) => s.includes(k))) {
    return true;
  }
  return fallback;
}

async function hasSupplierPermission(
  req: AuthRequest,
  res: Response,
  actions: Array<keyof PermissionSet>,
): Promise<boolean> {
  const role = req.erpUser?.role ?? 'Merchandiser';
  if (role === 'Managing Director') return true;
  const rows = await db
    .select()
    .from(rolePermissions)
    .where(and(eq(rolePermissions.role, role), eq(rolePermissions.moduleKey, 'suppliers')))
    .limit(1);
  const perm = rows[0] ?? getDefaultPermissionForRole(role, 'suppliers');
  if (actions.some((a) => Boolean(perm[a]))) return true;
  res.status(403).json({
    error: `Permission denied: your role (${role}) does not have access to modify suppliers.`,
  });
  return false;
}

const BANK_PRIVILEGED_ROLES = new Set([
  'Managing Director',
  'General Manager',
  'Accounts Manager',
  'Purchase Manager',
]);

function canAccessSupplierBank(role?: string): boolean {
  return BANK_PRIVILEGED_ROLES.has(String(role ?? ''));
}

function maskAccountNo(acct: string): string {
  const clean = String(acct ?? '').trim();
  if (!clean) return '';
  if (clean.length <= 4) return '••••';
  return `${'•'.repeat(Math.min(8, clean.length - 4))}${clean.slice(-4)}`;
}

app.get('/api/suppliers', requireAuth, async (req: AuthRequest, res) => {
  if (denyBuyer(req, res)) return;
  try {
    const canBank = canAccessSupplierBank(req.erpUser?.role);
    const categoryQuery = typeof req.query.category === 'string' ? req.query.category.trim() : '';
    const buyerIdParam = req.query.buyerId ? Number(req.query.buyerId) : null;
    const requestedBuyerId =
      buyerIdParam && Number.isInteger(buyerIdParam) && buyerIdParam > 0 ? buyerIdParam : null;
    const scopedBuyerIds = getScopedBuyerIds(req);

    const [rows, supplierDocs, allPos, allJw, allOrds, allBuyers] = await Promise.all([
      categoryQuery && categoryQuery !== 'All'
        ? db.select().from(suppliers).where(eq(suppliers.category, categoryQuery)).orderBy(desc(suppliers.id))
        : db.select().from(suppliers).orderBy(desc(suppliers.id)),
      db
        .select({
          id: ocrDocuments.id,
          fileName: ocrDocuments.fileName,
          mimeType: ocrDocuments.mimeType,
          postedRefId: ocrDocuments.postedRefId,
          status: ocrDocuments.status,
          createdAt: ocrDocuments.createdAt,
        })
        .from(ocrDocuments)
        .where(eq(ocrDocuments.postedModule, 'suppliers'))
        .orderBy(desc(ocrDocuments.id)),
      db
        .select({
          id: purchaseOrders.id,
          supplierId: purchaseOrders.supplierId,
          orderId: purchaseOrders.orderId,
          totalAmount: purchaseOrders.totalAmount,
          currency: purchaseOrders.currency,
          status: purchaseOrders.status,
        })
        .from(purchaseOrders),
      db
        .select({
          id: jobWorkChallans.id,
          supplierId: jobWorkChallans.supplierId,
          orderId: jobWorkChallans.orderId,
          amount: jobWorkChallans.amount,
          status: jobWorkChallans.status,
        })
        .from(jobWorkChallans),
      db
        .select({
          id: orders.id,
          buyerId: orders.buyerId,
          orderNo: orders.orderNo,
          styleNumber: orders.styleNumber,
        })
        .from(orders),
      db
        .select({
          id: buyers.id,
          buyerCode: buyers.buyerCode,
          companyName: buyers.companyName,
        })
        .from(buyers),
    ]);

    const orderMap = new Map(allOrds.map((o) => [o.id, o]));
    const buyerMap = new Map(allBuyers.map((b) => [b.id, b]));
    const canSeeOrder = (orderId: number | null) => {
      if (scopedBuyerIds === null) return true;
      if (!orderId) return false;
      const ord = orderMap.get(orderId);
      return Boolean(ord && scopedBuyerIds.includes(ord.buyerId));
    };

    const docByCode = new Map<string, { id: number; fileName: string; mimeType: string; status: string; createdAt: Date }>();
    for (const d of supplierDocs) {
      const refs = String(d.postedRefId ?? '')
        .split(',')
        .map((x) => x.trim())
        .filter(Boolean);
      for (const ref of refs) {
        if (!docByCode.has(ref)) {
          docByCode.set(ref, {
            id: d.id,
            fileName: d.fileName,
            mimeType: d.mimeType,
            status: d.status,
            createdAt: d.createdAt,
          });
        }
      }
    }

    const enriched = rows.map((r) => {
      const supPos = allPos.filter((p) => p.supplierId === r.id && canSeeOrder(p.orderId));
      const supJw = allJw.filter((j) => j.supplierId === r.id && canSeeOrder(j.orderId));
      const linkedOrderIds = new Set<number>();
      const linkedBuyerMap = new Map<number, { id: number; buyerCode: string; companyName: string }>();

      for (const p of supPos) {
        if (p.orderId) {
          linkedOrderIds.add(p.orderId);
          const ord = orderMap.get(p.orderId);
          const b = ord ? buyerMap.get(ord.buyerId) : undefined;
          if (b) linkedBuyerMap.set(b.id, b);
        }
      }
      for (const j of supJw) {
        if (j.orderId) {
          linkedOrderIds.add(j.orderId);
          const ord = orderMap.get(j.orderId);
          const b = ord ? buyerMap.get(ord.buyerId) : undefined;
          if (b) linkedBuyerMap.set(b.id, b);
        }
      }

      const activePos = supPos.filter((p) => p.status !== 'Cancelled' && p.status !== 'Cost Rejected');
      const openPosCount = activePos.filter(
        (p) => !['GRN Received', 'Invoiced', 'Paid', 'Closed'].includes(p.status),
      ).length;
      const totalPoValueInr = Number(
        activePos.reduce((s, p) => s + toInr(p.totalAmount || 0, p.currency), 0).toFixed(0),
      );
      const jobWorkValueInr = Number(
        supJw.reduce((s, j) => s + Number(j.amount || 0), 0).toFixed(0),
      );

      return {
        ...r,
        panNumber: canBank ? r.panNumber : r.panNumber ? 'Restricted' : '',
        bankName: canBank ? r.bankName : r.bankName ? 'Restricted' : '',
        bankAccountNo: canBank ? r.bankAccountNo : maskAccountNo(r.bankAccountNo),
        bankIfsc: canBank ? r.bankIfsc : r.bankIfsc ? 'Restricted' : '',
        bankRestricted: !canBank,
        subCategories: parseSubCategories(r.subCategories),
        latestDoc: docByCode.get(r.supplierCode) ?? null,
        linkedBuyers: Array.from(linkedBuyerMap.values()),
        linkedOrdersCount: linkedOrderIds.size,
        totalPosCount: activePos.length,
        openPosCount,
        totalPoValueInr,
        jobWorkCount: supJw.length,
        jobWorkValueInr,
      };
    });

    res.json(
      requestedBuyerId
        ? enriched.filter((s) => s.linkedBuyers.some((b) => b.id === requestedBuyerId))
        : enriched,
    );
  } catch (err) {
    sendError(res, err, 'Failed to fetch suppliers.');
  }
});

// Full cross-module mapping for a single supplier: linked buyers, orders, purchase orders & job work challans
app.get('/api/suppliers/:id/details', requireAuth, async (req: AuthRequest, res) => {
  if (denyBuyer(req, res)) return;
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid supplier ID.' });
      return;
    }
    const scopedBuyerIds = getScopedBuyerIds(req);
    const [supRows, pos, challans, allOrders, allBuyers] = await Promise.all([
      db.select().from(suppliers).where(eq(suppliers.id, id)).limit(1),
      db.select().from(purchaseOrders).where(eq(purchaseOrders.supplierId, id)).orderBy(desc(purchaseOrders.id)),
      db.select().from(jobWorkChallans).where(eq(jobWorkChallans.supplierId, id)).orderBy(desc(jobWorkChallans.id)),
      db
        .select({
          id: orders.id,
          buyerId: orders.buyerId,
          orderNo: orders.orderNo,
          buyerPoNumber: orders.buyerPoNumber,
          styleNumber: orders.styleNumber,
          orderQty: orders.orderQty,
          status: orders.status,
          deliveryDate: orders.deliveryDate,
        })
        .from(orders),
      db
        .select({
          id: buyers.id,
          buyerCode: buyers.buyerCode,
          companyName: buyers.companyName,
          merchandiserName: buyers.merchandiserName,
        })
        .from(buyers),
    ]);

    const supplier = supRows[0];
    if (!supplier) {
      res.status(404).json({ error: 'Supplier not found.' });
      return;
    }

    const orderMap = new Map(allOrders.map((o) => [o.id, o]));
    const buyerMap = new Map(allBuyers.map((b) => [b.id, b]));
    const allowOrder = (orderId: number | null) => {
      if (scopedBuyerIds === null) return true;
      if (!orderId) return false;
      const ord = orderMap.get(orderId);
      return Boolean(ord && scopedBuyerIds.includes(ord.buyerId));
    };

    const linkedOrderIds = new Set<number>();
    const linkedBuyerMap = new Map<
      number,
      { id: number; buyerCode: string; companyName: string; merchandiserName: string; poCount: number; jobWorkCount: number; totalInr: number }
    >();

    const formattedPos = pos
      .filter((p) => allowOrder(p.orderId))
      .map((p) => {
        const ord = p.orderId ? orderMap.get(p.orderId) : undefined;
        const b = ord ? buyerMap.get(ord.buyerId) : undefined;
        const amtInr = p.status !== 'Cancelled' && p.status !== 'Cost Rejected' ? toInr(p.totalAmount || 0, p.currency) : 0;
        if (ord) linkedOrderIds.add(ord.id);
        if (b) {
          const cur = linkedBuyerMap.get(b.id) ?? {
            ...b,
            poCount: 0,
            jobWorkCount: 0,
            totalInr: 0,
          };
          cur.poCount += 1;
          cur.totalInr += amtInr;
          linkedBuyerMap.set(b.id, cur);
        }
        return {
          id: p.id,
          poNumber: p.poNumber,
          orderId: p.orderId,
          orderNo: ord?.orderNo ?? '',
          buyerPoNumber: ord?.buyerPoNumber ?? '',
          buyerId: b?.id ?? null,
          buyerCode: b?.buyerCode ?? '',
          buyerName: b?.companyName ?? '',
          styleNumber: ord?.styleNumber ?? '',
          category: p.category,
          expectedDelivery: p.expectedDelivery || '',
          currency: p.currency,
          totalAmount: p.totalAmount,
          totalInr: Math.round(amtInr),
          status: p.status,
          createdAt: p.createdAt,
        };
      });

    const formattedChallans = challans
      .filter((j) => allowOrder(j.orderId))
      .map((j) => {
        const ord = j.orderId ? orderMap.get(j.orderId) : undefined;
        const b = ord ? buyerMap.get(ord.buyerId) : undefined;
        if (ord) linkedOrderIds.add(ord.id);
        if (b) {
          const cur = linkedBuyerMap.get(b.id) ?? {
            ...b,
            poCount: 0,
            jobWorkCount: 0,
            totalInr: 0,
          };
          cur.jobWorkCount += 1;
          cur.totalInr += Number(j.amount || 0);
          linkedBuyerMap.set(b.id, cur);
        }
        return {
          id: j.id,
          challanNo: j.challanNo,
          challanDate: j.challanDate,
          orderId: j.orderId,
          orderNo: ord?.orderNo ?? '',
          buyerId: b?.id ?? null,
          buyerCode: b?.buyerCode ?? '',
          buyerName: b?.companyName ?? '',
          styleNumber: j.styleNumber || ord?.styleNumber || '',
          processName: j.processName,
          outwardWeightKg: j.outwardWeightKg,
          returnWeightKg: j.returnWeightKg,
          ratePerKg: j.ratePerKg,
          amount: j.amount,
          status: j.status,
        };
      });

    const linkedOrders = Array.from(linkedOrderIds)
      .map((oid) => {
        const ord = orderMap.get(oid);
        if (!ord) return null;
        const b = buyerMap.get(ord.buyerId);
        return {
          id: ord.id,
          orderNo: ord.orderNo,
          buyerPoNumber: ord.buyerPoNumber,
          styleNumber: ord.styleNumber,
          buyerId: ord.buyerId,
          buyerCode: b?.buyerCode ?? '',
          buyerName: b?.companyName ?? '',
          orderQty: ord.orderQty,
          deliveryDate: ord.deliveryDate,
          status: ord.status,
        };
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x));

    const totalPoValueInr = Math.round(
      formattedPos
        .filter((p) => p.status !== 'Cancelled' && p.status !== 'Cost Rejected')
        .reduce((s, p) => s + p.totalInr, 0),
    );
    const totalJobWorkInr = Math.round(
      formattedChallans.reduce((s, j) => s + Number(j.amount || 0), 0),
    );

    res.json({
      supplierId: supplier.id,
      linkedBuyers: Array.from(linkedBuyerMap.values()).map((b) => ({ ...b, totalInr: Math.round(b.totalInr) })),
      linkedOrders,
      purchaseOrders: formattedPos,
      jobWorkChallans: formattedChallans,
      summary: {
        buyersCount: linkedBuyerMap.size,
        ordersCount: linkedOrders.length,
        poCount: formattedPos.length,
        openPoCount: formattedPos.filter(
          (p) => !['Cancelled', 'Cost Rejected', 'GRN Received', 'Invoiced', 'Paid', 'Closed'].includes(p.status),
        ).length,
        jobWorkCount: formattedChallans.length,
        totalPoValueInr,
        totalJobWorkInr,
        grandTotalInr: totalPoValueInr + totalJobWorkInr,
      },
    });
  } catch (err) {
    sendError(res, err, 'Failed to load supplier mapping details.');
  }
});

app.post('/api/suppliers/extract-document', requireAuth, async (req: AuthRequest, res) => {
  if (!(await hasSupplierPermission(req, res, ['canCreate', 'canEdit']))) return;
  try {
    const { fileName, mimeType, fileDataBase64 } = req.body ?? {};
    const safeMime = String(mimeType ?? '').toLowerCase();
    const allowedMimes = new Set(['application/pdf', 'image/png', 'image/jpeg', 'image/webp']);
    if (!allowedMimes.has(safeMime)) {
      res.status(400).json({ error: 'Please upload a PDF, PNG, JPG, or WEBP file containing supplier details.' });
      return;
    }
    if (!fileDataBase64 || typeof fileDataBase64 !== 'string') {
      res.status(400).json({ error: 'Uploaded file content is missing.' });
      return;
    }
    const cleanBase64 = fileDataBase64.includes(',')
      ? fileDataBase64.split(',')[1]
      : fileDataBase64;
    if (cleanBase64.length > 14_000_000) {
      res.status(400).json({ error: 'File is too large. Please keep uploads under 10 MB.' });
      return;
    }

    const extracted = await extractSupplierSheetWithGemini(cleanBase64, safeMime);
    const existingSuppliers = await db
      .select({
        id: suppliers.id,
        supplierCode: suppliers.supplierCode,
        companyName: suppliers.companyName,
        gstNumber: suppliers.gstNumber,
        email: suppliers.email,
        isActive: suppliers.isActive,
      })
      .from(suppliers);

    const rawItems = Array.isArray(extracted.suppliers) ? extracted.suppliers : [];
    const enriched = rawItems
      .filter((item) => item && String(item.companyName ?? '').trim().length > 0)
      .map((item) => {
        const nameNeedle = String(item.companyName ?? '').trim().toLowerCase();
        const gstNeedle = String(item.gstNumber ?? '').trim().toUpperCase();
        const emailNeedle = String(item.email ?? '').trim().toLowerCase();
        const matched = existingSuppliers.find((s) => {
          if (gstNeedle && s.gstNumber && s.gstNumber.trim().toUpperCase() === gstNeedle) return true;
          if (emailNeedle && s.email && s.email.trim().toLowerCase() === emailNeedle) return true;
          if (!nameNeedle) return false;
          const sn = s.companyName.trim().toLowerCase();
          return sn === nameNeedle || (sn.length >= 4 && nameNeedle.length >= 4 && (sn.includes(nameNeedle) || nameNeedle.includes(sn)));
        });
        return {
          companyName: String(item.companyName ?? '').trim(),
          category: normalizeSupplierCategory(item.category),
          subCategories: Array.isArray(item.subCategories)
            ? Array.from(new Set(item.subCategories.map((x) => String(x ?? '').trim()).filter(Boolean)))
            : [],
          contactPerson: String(item.contactPerson ?? '').trim(),
          email: String(item.email ?? '').trim(),
          phone: String(item.phone ?? '').trim(),
          gstNumber: String(item.gstNumber ?? '').trim().toUpperCase(),
          panNumber: String(item.panNumber ?? '').trim().toUpperCase(),
          bankName: String(item.bankName ?? '').trim(),
          bankAccountNo: String(item.bankAccountNo ?? '').trim(),
          bankIfsc: String(item.bankIfsc ?? '').trim().toUpperCase(),
          city: String(item.city ?? '').trim() || 'Tiruppur',
          address: String(item.address ?? '').trim(),
          paymentTerms: String(item.paymentTerms ?? '').trim() || 'Net 30 Days',
          currency: normalizeSupplierCurrency(item.currency),
          rating: clampSupplierRating(item.rating),
          isActive: resolveSupplierActive(item.status, matched ? matched.isActive : true),
          detectedStatus: String(item.status ?? '').trim(),
          notes: String(item.notes ?? '').trim(),
          matchedSupplier: matched
            ? {
                id: matched.id,
                supplierCode: matched.supplierCode,
                companyName: matched.companyName,
                isActive: matched.isActive,
              }
            : null,
        };
      });

    const firstSupplier = enriched[0];
    const [archived] = await db
      .insert(ocrDocuments)
      .values({
        fileName: String(fileName ?? 'supplier-sheet.pdf').slice(0, 200),
        mimeType: safeMime,
        docType: 'Supplier Sheet',
        fileDataBase64: cleanBase64,
        extractedJson: JSON.stringify({ ...extracted, suppliers: enriched }),
        supplierName:
          enriched.length > 1
            ? `${firstSupplier?.companyName ?? 'Supplier Sheet'} (+${enriched.length - 1} more)`
            : firstSupplier?.companyName || '',
        invoiceNumber: firstSupplier?.gstNumber || firstSupplier?.email || firstSupplier?.phone || '',
        invoiceDate: new Date().toISOString().slice(0, 10),
        totalAmount: 0,
        currency: firstSupplier?.currency || 'INR',
        confidenceScore: Number(extracted.confidenceScore || 0),
        status: 'Pending Review',
        uploadedBy: req.erpUser?.fullName || req.erpUser?.email || 'User',
      })
      .returning({ id: ocrDocuments.id });

    await logActivity(
      req,
      'suppliers',
      'EXTRACT_DOC',
      'ocr_document',
      archived.id,
      `Supplier Sheet: ${String(fileName ?? 'upload')} (${enriched.length} supplier${enriched.length === 1 ? '' : 's'} detected)`,
    );

    res.json({
      suppliers: enriched,
      confidenceScore: Number(extracted.confidenceScore || 0),
      warnings: Array.isArray(extracted.warnings) ? extracted.warnings : [],
      ocrDocId: archived.id,
      fileName: String(fileName ?? 'supplier-sheet.pdf').slice(0, 200),
    });
  } catch (err) {
    sendError(res, err, 'Failed to extract supplier details from the uploaded file.');
  }
});

app.post('/api/suppliers/bulk-import', requireAuth, async (req: AuthRequest, res) => {
  try {
    const items = Array.isArray(req.body?.suppliers) ? req.body.suppliers : [];
    const ocrDocId = Number(req.body?.ocrDocId);
    if (!items.length) {
      res.status(400).json({ error: 'Please select at least one supplier to save or update.' });
      return;
    }

    const needsCreate = items.some((x: Record<string, unknown>) => !x.updateSupplierId);
    const needsEdit = items.some((x: Record<string, unknown>) => Boolean(x.updateSupplierId));
    const requiredActions: Array<keyof PermissionSet> = [];
    if (needsCreate) requiredActions.push('canCreate');
    if (needsEdit) requiredActions.push('canEdit');
    for (const act of requiredActions) {
      if (!(await checkPermission(req, res, 'suppliers', act))) return;
    }

    const result = await db.transaction(async (tx) => {
      let createdCount = 0;
      let updatedCount = 0;
      const linkedCodes: string[] = [];
      const savedRows: Array<Record<string, unknown>> = [];

      for (let i = 0; i < items.length; i++) {
        const s = items[i] ?? {};
        const companyName = String(s.companyName ?? '').trim();
        if (!companyName) continue;

        const payload = {
          companyName,
          category: normalizeSupplierCategory(s.category),
          subCategories: normalizeSubCategories(s.subCategories),
          contactPerson: String(s.contactPerson ?? '').trim(),
          email: String(s.email ?? '').trim(),
          phone: String(s.phone ?? '').trim(),
          address: String(s.address ?? '').trim(),
          city: String(s.city ?? 'Tiruppur').trim() || 'Tiruppur',
          gstNumber: String(s.gstNumber ?? '').trim().toUpperCase(),
          panNumber: String(s.panNumber ?? '').trim().toUpperCase(),
          bankName: String(s.bankName ?? '').trim(),
          bankAccountNo: String(s.bankAccountNo ?? '').trim(),
          bankIfsc: String(s.bankIfsc ?? '').trim().toUpperCase(),
          paymentTerms: String(s.paymentTerms ?? 'Net 30 Days').trim() || 'Net 30 Days',
          currency: normalizeSupplierCurrency(s.currency),
          rating: clampSupplierRating(s.rating),
          isActive: resolveSupplierActive(s.isActive, true),
        };

        const targetId = Number(s.updateSupplierId);
        if (Number.isInteger(targetId) && targetId > 0) {
          const [updated] = await tx
            .update(suppliers)
            .set(payload)
            .where(eq(suppliers.id, targetId))
            .returning();
          if (updated) {
            updatedCount++;
            linkedCodes.push(updated.supplierCode);
            savedRows.push({ ...updated, subCategories: parseSubCategories(updated.subCategories) });
          }
        } else {
          const uniqueSuffix = `${String(Date.now()).slice(-5)}${String(i).padStart(2, '0')}`;
          const [created] = await tx
            .insert(suppliers)
            .values({
              supplierCode: String(s.supplierCode ?? '').trim() || `SUP-${uniqueSuffix}`,
              ...payload,
            })
            .returning();
          if (created) {
            createdCount++;
            linkedCodes.push(created.supplierCode);
            savedRows.push({ ...created, subCategories: parseSubCategories(created.subCategories) });
          }
        }
      }

      if (Number.isInteger(ocrDocId) && ocrDocId > 0 && linkedCodes.length > 0) {
        await tx
          .update(ocrDocuments)
          .set({
            status: 'Posted',
            postedModule: 'suppliers',
            postedRefId: linkedCodes.join(',').slice(0, 500),
          })
          .where(eq(ocrDocuments.id, ocrDocId));
      }

      return { createdCount, updatedCount, linkedCodes, savedRows };
    });

    await logActivity(
      req,
      'suppliers',
      'BULK_IMPORT',
      'supplier',
      result.linkedCodes.join(',').slice(0, 120),
      `Imported from PDF sheet: ${result.createdCount} added, ${result.updatedCount} updated`,
    );

    res.json({
      createdCount: result.createdCount,
      updatedCount: result.updatedCount,
      suppliers: result.savedRows,
    });
  } catch (err) {
    sendError(res, err, 'Failed to import suppliers from uploaded sheet.');
  }
});

app.get('/api/suppliers/:id/document', requireAuth, async (req: AuthRequest, res) => {
  if (denyBuyer(req, res)) return;
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid supplier ID.' });
      return;
    }
    const [supplier] = await db
      .select({ id: suppliers.id, supplierCode: suppliers.supplierCode })
      .from(suppliers)
      .where(eq(suppliers.id, id))
      .limit(1);
    if (!supplier) {
      res.status(404).json({ error: 'Supplier not found.' });
      return;
    }

    const docs = await db
      .select({
        id: ocrDocuments.id,
        fileName: ocrDocuments.fileName,
        mimeType: ocrDocuments.mimeType,
        fileDataBase64: ocrDocuments.fileDataBase64,
        postedRefId: ocrDocuments.postedRefId,
      })
      .from(ocrDocuments)
      .where(eq(ocrDocuments.postedModule, 'suppliers'))
      .orderBy(desc(ocrDocuments.id));

    const match = docs.find((d) =>
      String(d.postedRefId ?? '')
        .split(',')
        .map((x) => x.trim())
        .includes(supplier.supplierCode),
    );
    if (!match || !match.fileDataBase64) {
      res.status(404).json({ error: 'No attached PDF sheet found for this supplier.' });
      return;
    }

    const safeFileName = String(match.fileName || 'supplier-sheet.pdf').replace(/["\r\n]/g, '_');
    const safeMime = ['application/pdf', 'image/png', 'image/jpeg', 'image/webp'].includes(match.mimeType)
      ? match.mimeType
      : 'application/pdf';
    const buf = Buffer.from(match.fileDataBase64, 'base64');
    res.setHeader('Content-Type', safeMime);
    res.setHeader('Content-Disposition', `inline; filename="${safeFileName}"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.send(buf);
  } catch (err) {
    sendError(res, err, 'Failed to retrieve supplier document.');
  }
});

app.post('/api/suppliers', requireAuth, async (req: AuthRequest, res) => {
  if (!(await checkPermission(req, res, 'suppliers', 'canCreate'))) return;
  try {
    const s = req.body ?? {};
    if (!s.companyName?.trim()) {
      res.status(400).json({ error: 'Supplier company name is required.' });
      return;
    }
    const inserted = await db
      .insert(suppliers)
      .values({
        supplierCode: s.supplierCode?.trim() || `SUP-${String(Date.now()).slice(-4)}`,
        companyName: s.companyName.trim(),
        category: normalizeSupplierCategory(s.category ?? 'Fabric'),
        subCategories: normalizeSubCategories(s.subCategories),
        contactPerson: String(s.contactPerson ?? ''),
        email: String(s.email ?? ''),
        phone: String(s.phone ?? ''),
        address: String(s.address ?? ''),
        city: String(s.city ?? 'Tiruppur'),
        gstNumber: String(s.gstNumber ?? '').trim().toUpperCase(),
        panNumber: String(s.panNumber ?? '').trim().toUpperCase(),
        bankName: String(s.bankName ?? '').trim(),
        bankAccountNo: String(s.bankAccountNo ?? '').trim(),
        bankIfsc: String(s.bankIfsc ?? '').trim().toUpperCase(),
        paymentTerms: String(s.paymentTerms ?? 'Net 30 Days'),
        currency: normalizeSupplierCurrency(s.currency ?? 'INR'),
        rating: clampSupplierRating(s.rating ?? 4.5),
        isActive: resolveSupplierActive(s.isActive, true),
      })
      .returning();

    if (s.ocrDocId && Number.isInteger(Number(s.ocrDocId)) && Number(s.ocrDocId) > 0) {
      await db
        .update(ocrDocuments)
        .set({
          status: 'Posted',
          postedModule: 'suppliers',
          postedRefId: inserted[0].supplierCode,
        })
        .where(eq(ocrDocuments.id, Number(s.ocrDocId)));
    }

    await logActivity(req, 'suppliers', 'CREATE', 'supplier', inserted[0].id, inserted[0].companyName);
    res.status(201).json({
      ...inserted[0],
      subCategories: parseSubCategories(inserted[0].subCategories),
    });
  } catch (err) {
    sendError(res, err, 'Failed to create supplier.');
  }
});

app.put('/api/suppliers/:id', requireAuth, async (req: AuthRequest, res) => {
  if (!(await checkPermission(req, res, 'suppliers', 'canEdit'))) return;
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid supplier ID.' });
      return;
    }
    const s = req.body ?? {};
    const updatePayload: Record<string, unknown> = {};
    if (s.companyName !== undefined) updatePayload.companyName = String(s.companyName).trim();
    if (s.category !== undefined) updatePayload.category = normalizeSupplierCategory(s.category);
    if (s.subCategories !== undefined) updatePayload.subCategories = normalizeSubCategories(s.subCategories);
    if (s.contactPerson !== undefined) updatePayload.contactPerson = String(s.contactPerson ?? '');
    if (s.email !== undefined) updatePayload.email = String(s.email ?? '');
    if (s.phone !== undefined) updatePayload.phone = String(s.phone ?? '');
    if (s.address !== undefined) updatePayload.address = String(s.address ?? '');
    if (s.city !== undefined) updatePayload.city = String(s.city ?? '');
    if (s.gstNumber !== undefined) updatePayload.gstNumber = String(s.gstNumber ?? '').trim().toUpperCase();
    if (canAccessSupplierBank(req.erpUser?.role)) {
      if (s.panNumber !== undefined) updatePayload.panNumber = String(s.panNumber ?? '').trim().toUpperCase();
      if (s.bankName !== undefined) updatePayload.bankName = String(s.bankName ?? '').trim();
      if (s.bankAccountNo !== undefined) updatePayload.bankAccountNo = String(s.bankAccountNo ?? '').trim();
      if (s.bankIfsc !== undefined) updatePayload.bankIfsc = String(s.bankIfsc ?? '').trim().toUpperCase();
    }
    if (s.paymentTerms !== undefined) updatePayload.paymentTerms = String(s.paymentTerms ?? '');
    if (s.currency !== undefined) updatePayload.currency = normalizeSupplierCurrency(s.currency);
    if (s.rating !== undefined) updatePayload.rating = clampSupplierRating(s.rating);
    if (s.isActive !== undefined) updatePayload.isActive = Boolean(s.isActive);

    const updated = await db
      .update(suppliers)
      .set(updatePayload)
      .where(eq(suppliers.id, id))
      .returning();
    if (!updated.length) {
      res.status(404).json({ error: 'Supplier not found.' });
      return;
    }

    if (s.ocrDocId && Number.isInteger(Number(s.ocrDocId)) && Number(s.ocrDocId) > 0) {
      await db
        .update(ocrDocuments)
        .set({
          status: 'Posted',
          postedModule: 'suppliers',
          postedRefId: updated[0].supplierCode,
        })
        .where(eq(ocrDocuments.id, Number(s.ocrDocId)));
    }

    await logActivity(req, 'suppliers', 'UPDATE', 'supplier', id, updated[0].companyName);
    res.json({
      ...updated[0],
      subCategories: parseSubCategories(updated[0].subCategories),
    });
  } catch (err) {
    sendError(res, err, 'Failed to update supplier.');
  }
});

app.delete('/api/suppliers/:id', requireAuth, async (req: AuthRequest, res) => {
  if (!(await checkPermission(req, res, 'suppliers', 'canDelete'))) return;
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid supplier ID.' });
      return;
    }

    const [existing] = await db
      .select({ id: suppliers.id, companyName: suppliers.companyName })
      .from(suppliers)
      .where(eq(suppliers.id, id))
      .limit(1);

    if (!existing) {
      res.status(404).json({ error: 'Supplier not found.' });
      return;
    }

    const [poRows] = await Promise.all([
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(purchaseOrders)
        .where(eq(purchaseOrders.supplierId, id)),
    ]);

    const linkedPoCount = Number(poRows[0]?.count ?? 0);
    const force = req.query.force === 'true';

    if (linkedPoCount > 0 && !force) {
      res.status(409).json({
        error: `Supplier "${existing.companyName}" is linked to ${linkedPoCount} purchase order${linkedPoCount === 1 ? '' : 's'}. Confirm if you want to delete those purchase orders as well.`,
        linkedCounts: { purchaseOrders: linkedPoCount },
        requiresForce: true,
      });
      return;
    }

    await db.transaction(async (tx) => {
      if (linkedPoCount > 0) {
        await tx.delete(purchaseOrders).where(eq(purchaseOrders.supplierId, id));
      }
      await tx.delete(suppliers).where(eq(suppliers.id, id));
    });

    await logActivity(
      req,
      'suppliers',
      'DELETE',
      'supplier',
      id,
      linkedPoCount > 0
        ? `Deleted ${existing.companyName} with ${linkedPoCount} linked PO(s)`
        : `Deleted ${existing.companyName}`,
    );
    res.json({ deleted: true, companyName: existing.companyName, removedLinkedCount: linkedPoCount });
  } catch (err) {
    sendError(res, err, 'Unable to delete supplier right now.');
  }
});

// ================= ORDERS =================
app.get('/api/orders', requireAuth, async (req: AuthRequest, res) => {
  if (denySupplier(req, res)) return;
  try {
    const scopedBuyerIds = getScopedBuyerIds(req);
    if (scopedBuyerIds !== null && scopedBuyerIds.length === 0) {
      res.json([]);
      return;
    }
    const [allOrders, allBuyers, allItems, allTrims] = await Promise.all([
      scopedBuyerIds !== null
        ? db.select().from(orders).where(inArray(orders.buyerId, scopedBuyerIds)).orderBy(desc(orders.id))
        : db.select().from(orders).orderBy(desc(orders.id)),
      db.select().from(buyers),
      db.select().from(orderItems),
      db
        .select({
          orderId: trimsApprovals.orderId,
          trimType: trimsApprovals.trimType,
          status: trimsApprovals.status,
        })
        .from(trimsApprovals),
    ]);
    const buyerMap = new Map(allBuyers.map((b) => [b.id, b.companyName]));
    const itemsByOrder = new Map<number, typeof allItems>();
    for (const item of allItems) {
      const list = itemsByOrder.get(item.orderId) ?? [];
      list.push(item);
      itemsByOrder.set(item.orderId, list);
    }
    const trimsByOrder = new Map<number, { count: number; approved: number; types: string[] }>();
    for (const tr of allTrims) {
      if (!tr.orderId) continue;
      const entry = trimsByOrder.get(tr.orderId) ?? { count: 0, approved: 0, types: [] };
      entry.count += 1;
      if (tr.status === 'Approved') entry.approved += 1;
      if (tr.trimType && !entry.types.includes(tr.trimType)) entry.types.push(tr.trimType);
      trimsByOrder.set(tr.orderId, entry);
    }
    res.json(
      allOrders.map((o) => {
        const trimMeta = trimsByOrder.get(o.id) ?? { count: 0, approved: 0, types: [] };
        return {
          ...o,
          buyerName: buyerMap.get(o.buyerId) ?? '—',
          items: itemsByOrder.get(o.id) ?? [],
          trimsCount: trimMeta.count,
          trimsApprovedCount: trimMeta.approved,
          trimsSummary: trimMeta.types,
        };
      }),
    );
  } catch (err) {
    sendError(res, err, 'Failed to fetch orders.');
  }
});

app.post('/api/orders/extract-pdf', requireAuth, async (req: AuthRequest, res) => {
  if (!(await checkPermission(req, res, 'orders', 'canCreate'))) return;
  try {
    const { fileName, mimeType, fileDataBase64 } = req.body ?? {};
    const safeMime = String(mimeType ?? '').toLowerCase();
    const allowedMimes = new Set(['application/pdf', 'image/png', 'image/jpeg', 'image/webp']);
    if (!allowedMimes.has(safeMime)) {
      res.status(400).json({ error: 'Please upload a PDF, PNG, JPG, or WEBP buyer order sheet.' });
      return;
    }
    if (!fileDataBase64 || typeof fileDataBase64 !== 'string') {
      res.status(400).json({ error: 'Uploaded file content is missing.' });
      return;
    }
    const cleanBase64 = fileDataBase64.includes(',')
      ? fileDataBase64.split(',')[1]
      : fileDataBase64;
    if (cleanBase64.length > 14_000_000) {
      res.status(400).json({ error: 'File is too large. Please keep uploads under 10 MB.' });
      return;
    }

    const extracted = await extractBuyerOrderSheetWithGemini(cleanBase64, safeMime);

    // Try matching extracted buyerName against existing buyers
    let matchedBuyerId: number | null = null;
    const allBuyers = await db.select().from(buyers);
    const needle = extracted.buyerName.trim().toLowerCase();
    if (needle) {
      const exact = allBuyers.find((b) => b.companyName.trim().toLowerCase() === needle);
      const partial = exact
        ? exact
        : allBuyers.find((b) => {
            const name = b.companyName.trim().toLowerCase();
            return name.length >= 3 && (name.includes(needle) || needle.includes(name));
          });
      if (partial) {
        matchedBuyerId = partial.id;
      }
    }

    const totalAmt = Number(extracted.orderQty || 0) * Number(extracted.unitPrice || 0);
    const [archived] = await db
      .insert(ocrDocuments)
      .values({
        fileName: String(fileName ?? 'buyer-order-sheet.pdf').slice(0, 200),
        mimeType: safeMime,
        docType: 'Buyer Order Sheet',
        fileDataBase64: cleanBase64,
        extractedJson: JSON.stringify(extracted),
        supplierName: extracted.buyerName || '',
        invoiceNumber: extracted.buyerPoNumber || extracted.styleNumber || '',
        invoiceDate: extracted.deliveryDate || extracted.shipmentDate || '',
        totalAmount: totalAmt,
        currency: extracted.currency || 'USD',
        confidenceScore: Number(extracted.confidenceScore || 0),
        status: 'Pending Review',
        uploadedBy: req.erpUser?.fullName || req.erpUser?.email || 'User',
      })
      .returning({ id: ocrDocuments.id });

    await logActivity(
      req,
      'orders',
      'EXTRACT_PDF',
      'ocr_document',
      archived.id,
      `Buyer Order Sheet: ${String(fileName ?? 'upload')}`,
    );

    res.json({
      extracted,
      matchedBuyerId,
      ocrDocId: archived.id,
    });
  } catch (err) {
    sendError(res, err, 'Failed to extract details from the buyer order sheet.');
  }
});

app.post('/api/orders', requireAuth, async (req: AuthRequest, res) => {
  if (!(await checkPermission(req, res, 'orders', 'canCreate'))) return;
  try {
    const o = req.body ?? {};
    if (!o.buyerId || !o.styleNumber?.trim()) {
      res.status(400).json({ error: 'Buyer and style number are required.' });
      return;
    }
    if (!canAccessBuyer(req, Number(o.buyerId))) {
      res.status(403).json({ error: 'Access restricted: you can only create orders for your assigned buyers.' });
      return;
    }
    const orderNo = o.orderNo?.trim() || `AA-${new Date().getFullYear()}-${String(Date.now()).slice(-4)}`;
    const inserted = await db
      .insert(orders)
      .values({
        orderNo,
        buyerId: Number(o.buyerId),
        buyerPoNumber: String(o.buyerPoNumber ?? ''),
        styleNumber: o.styleNumber.trim(),
        description: String(o.description ?? ''),
        category: String(o.category ?? 'T-Shirt'),
        fabricComposition: String(o.fabricComposition ?? ''),
        gsm: Number(o.gsm ?? 180),
        colour: String(o.colour ?? ''),
        sizeRatio: String(o.sizeRatio ?? 'S:1 M:2 L:2 XL:1'),
        orderQty: Number(o.orderQty ?? 0),
        unitPrice: Number(o.unitPrice ?? 0),
        currency: String(o.currency ?? 'USD'),
        deliveryDate: String(o.deliveryDate ?? ''),
        shipmentDate: String(o.shipmentDate ?? ''),
        status: String(o.status ?? 'Confirmed'),
        merchandiserName: String(o.merchandiserName ?? req.erpUser?.fullName ?? ''),
        notes: String(o.notes ?? ''),
      })
      .returning();

    if (Array.isArray(o.items) && o.items.length > 0) {
      await db.insert(orderItems).values(
        o.items.map((it: { styleNumber?: string; colour?: string; size?: string; qty?: number; unitPrice?: number }) => ({
          orderId: inserted[0].id,
          styleNumber: it.styleNumber || inserted[0].styleNumber,
          colour: it.colour || inserted[0].colour,
          size: it.size || 'M',
          qty: Number(it.qty ?? 0),
          unitPrice: Number(it.unitPrice ?? inserted[0].unitPrice),
        })),
      );
    }

    if (o.ocrDocId && Number.isFinite(Number(o.ocrDocId))) {
      await db
        .update(ocrDocuments)
        .set({
          status: 'Posted',
          postedModule: 'orders',
          postedRefId: inserted[0].orderNo,
        })
        .where(eq(ocrDocuments.id, Number(o.ocrDocId)));
    }

    await logActivity(req, 'orders', 'CREATE', 'order', inserted[0].id, inserted[0].orderNo);
    res.status(201).json(inserted[0]);
  } catch (err) {
    sendError(res, err, 'Failed to create order.');
  }
});

app.put('/api/orders/:id', requireAuth, async (req: AuthRequest, res) => {
  if (!(await checkPermission(req, res, 'orders', 'canEdit'))) return;
  try {
    const id = Number(req.params.id);
    if (!Number.isFinite(id)) {
      res.status(400).json({ error: 'Invalid order ID.' });
      return;
    }
    if (!(await canAccessOrder(req, id))) {
      res.status(403).json({ error: 'Access restricted to your assigned buyers.' });
      return;
    }
    const o = req.body ?? {};
    if (o.buyerId && Number.isFinite(Number(o.buyerId)) && !canAccessBuyer(req, Number(o.buyerId))) {
      res.status(403).json({ error: 'Access restricted: cannot reassign order to an unassigned buyer.' });
      return;
    }
    const updatePayload: Record<string, unknown> = {
      buyerPoNumber: String(o.buyerPoNumber ?? ''),
      styleNumber: String(o.styleNumber ?? ''),
      description: String(o.description ?? ''),
      category: String(o.category ?? 'T-Shirt'),
      fabricComposition: String(o.fabricComposition ?? ''),
      gsm: Number(o.gsm ?? 180),
      colour: String(o.colour ?? ''),
      sizeRatio: String(o.sizeRatio ?? ''),
      orderQty: Number(o.orderQty ?? 0),
      unitPrice: Number(o.unitPrice ?? 0),
      currency: String(o.currency ?? 'USD'),
      deliveryDate: String(o.deliveryDate ?? ''),
      shipmentDate: String(o.shipmentDate ?? ''),
      status: String(o.status ?? 'Confirmed'),
      merchandiserName: String(o.merchandiserName ?? ''),
      notes: String(o.notes ?? ''),
    };
    if (o.buyerId && Number.isFinite(Number(o.buyerId))) {
      updatePayload.buyerId = Number(o.buyerId);
    }
    const updated = await db
      .update(orders)
      .set(updatePayload)
      .where(eq(orders.id, id))
      .returning();
    if (!updated.length) {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }
    if (Array.isArray(o.items)) {
      await db.delete(orderItems).where(eq(orderItems.orderId, id));
      if (o.items.length > 0) {
        await db.insert(orderItems).values(
          o.items.map((it: { styleNumber?: string; colour?: string; size?: string; qty?: number; unitPrice?: number }) => ({
            orderId: id,
            styleNumber: it.styleNumber || updated[0].styleNumber,
            colour: it.colour || updated[0].colour,
            size: it.size || 'M',
            qty: Number(it.qty ?? 0),
            unitPrice: Number(it.unitPrice ?? updated[0].unitPrice),
          })),
        );
      }
    }
    await logActivity(req, 'orders', 'UPDATE', 'order', id, `${updated[0].orderNo} · ${updated[0].status}`);
    res.json(updated[0]);
  } catch (err) {
    sendError(res, err, 'Failed to update order.');
  }
});

app.delete('/api/orders/:id', requireAuth, async (req: AuthRequest, res) => {
  if (!(await checkPermission(req, res, 'orders', 'canDelete'))) return;
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid order ID.' });
      return;
    }

    const [existing] = await db
      .select({ id: orders.id, orderNo: orders.orderNo, buyerId: orders.buyerId })
      .from(orders)
      .where(eq(orders.id, id))
      .limit(1);

    if (!existing) {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }
    if (!canAccessBuyer(req, existing.buyerId)) {
      res.status(403).json({ error: 'Access restricted to your assigned buyers.' });
      return;
    }

    const [prodRows, qcRows, shipRows] = await Promise.all([
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(productionLogs)
        .where(eq(productionLogs.orderId, id)),
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(qualityInspections)
        .where(eq(qualityInspections.orderId, id)),
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(shipments)
        .where(eq(shipments.orderId, id)),
    ]);

    const linkedCounts = {
      productionLogs: Number(prodRows[0]?.count ?? 0),
      qualityInspections: Number(qcRows[0]?.count ?? 0),
      shipments: Number(shipRows[0]?.count ?? 0),
    };
    const totalLinked =
      linkedCounts.productionLogs + linkedCounts.qualityInspections + linkedCounts.shipments;
    const force = req.query.force === 'true';

    if (totalLinked > 0 && !force) {
      const parts: string[] = [];
      if (linkedCounts.productionLogs > 0) {
        parts.push(`${linkedCounts.productionLogs} production log${linkedCounts.productionLogs === 1 ? '' : 's'}`);
      }
      if (linkedCounts.qualityInspections > 0) {
        parts.push(`${linkedCounts.qualityInspections} quality inspection${linkedCounts.qualityInspections === 1 ? '' : 's'}`);
      }
      if (linkedCounts.shipments > 0) {
        parts.push(`${linkedCounts.shipments} shipment${linkedCounts.shipments === 1 ? '' : 's'}`);
      }
      res.status(409).json({
        error: `Order ${existing.orderNo} is linked to ${parts.join(', ')}. Confirm if you want to remove those linked records as well.`,
        linkedCounts,
        requiresForce: true,
      });
      return;
    }

    await db.transaction(async (tx) => {
      if (linkedCounts.productionLogs > 0) {
        await tx.delete(productionLogs).where(eq(productionLogs.orderId, id));
      }
      if (linkedCounts.qualityInspections > 0) {
        await tx.delete(qualityInspections).where(eq(qualityInspections.orderId, id));
      }
      if (linkedCounts.shipments > 0) {
        await tx.delete(shipments).where(eq(shipments.orderId, id));
      }
      await tx.delete(orders).where(eq(orders.id, id));
    });

    await logActivity(
      req,
      'orders',
      'DELETE',
      'order',
      id,
      totalLinked > 0
        ? `Deleted ${existing.orderNo} with ${totalLinked} linked record(s)`
        : `Deleted ${existing.orderNo}`,
    );
    res.json({ deleted: true, orderNo: existing.orderNo, removedLinkedCount: totalLinked });
  } catch (err) {
    sendError(res, err, 'Unable to delete order right now.');
  }
});

// ================= COSTING =================
type CostBucket = 'fabric' | 'trims' | 'printing' | 'mfg' | 'other';

function mapToCostBucket(deptOrCategory = '', secondary = ''): CostBucket {
  const txt = `${deptOrCategory} ${secondary}`.toLowerCase();
  if (
    txt.includes('fabric') ||
    txt.includes('yarn') ||
    txt.includes('knit') ||
    txt.includes('dye') ||
    txt.includes('compact') ||
    txt.includes('stenter') ||
    txt.includes('rib') ||
    txt.includes('contrast')
  ) {
    return 'fabric';
  }
  if (txt.includes('trim') || txt.includes('accessor') || txt.includes('label') || txt.includes('button') || txt.includes('zip') || txt.includes('thread') || txt.includes('packing') || txt.includes('polybag') || txt.includes('carton')) {
    return 'trims';
  }
  if (txt.includes('print') || txt.includes('embroid') || txt.includes('wash')) {
    return 'printing';
  }
  if (txt.includes('job work') || txt.includes('stitch') || txt.includes('sewing') || txt.includes('cut') || txt.includes('finish') || txt.includes('cm') || txt.includes('iron')) {
    return 'mfg';
  }
  return 'other';
}

const BUCKET_LABELS: Record<CostBucket, string> = {
  fabric: 'Fabric & Yarn (Body/Rib/Contrast/Trim)',
  trims: 'Trims & Packing',
  printing: 'Printing / Embroidery / Washing',
  mfg: 'CM / Job Work',
  other: 'Other & Overhead',
};

function validateAttachmentDataUrl(
  raw: unknown,
  allowedMimes: string[],
  label: string,
): { ok: true; value: string } | { ok: false; error: string } {
  const str = typeof raw === 'string' ? raw.trim() : '';
  if (!str) return { ok: true, value: '' };
  const match = str.match(/^data:([a-zA-Z0-9/+.-]+);base64,([A-Za-z0-9+/=]+)$/);
  if (!match) {
    return { ok: false, error: `Invalid ${label} file format.` };
  }
  const mime = match[1].toLowerCase();
  if (!allowedMimes.includes(mime)) {
    return { ok: false, error: `${label} must be ${allowedMimes.map((m) => m.split('/')[1].toUpperCase()).join(', ')}.` };
  }
  if (match[2].length > 11_000_000) {
    return { ok: false, error: `${label} is too large. Please keep files under 8 MB.` };
  }
  return { ok: true, value: str };
}

function isSupplierBillType(entryType = ''): boolean {
  const t = entryType.toLowerCase();
  return t.includes('supplier bill') || t.includes('purchase invoice') || t.includes('supplier invoice');
}

interface BudgetSheetLine {
  key: string;
  bucket: CostBucketKey;
  group: 'Fabric' | 'Fabric Process' | 'Trims' | 'Print & Emb' | 'CMT / Process' | 'Other';
  label: string;
  unit: 'kg' | 'pc';
  costingRate: number;
  costingQty: number;
  costingAmountInr: number;
  fixedRate: number;
  fixedQty: number;
  fixedBudgetInr: number;
  remarks: string;
  topQty?: number;
  topRate?: number;
  bottomQty?: number;
  bottomRate?: number;
  costingTopRate?: number;
  costingBottomRate?: number;
}

const VALID_BUDGET_BUCKETS = new Set<CostBucketKey>(['fabric', 'trims', 'printing', 'mfg', 'other']);
const VALID_BUDGET_GROUPS = new Set<BudgetSheetLine['group']>([
  'Fabric',
  'Fabric Process',
  'Trims',
  'Print & Emb',
  'CMT / Process',
  'Other',
]);

function sanitizeBudgetSheetLines(raw: unknown): BudgetSheetLine[] {
  let list: unknown[] = [];
  if (typeof raw === 'string') {
    list = safeJsonParse<unknown[]>(raw, []);
  } else if (Array.isArray(raw)) {
    list = raw;
  }
  const out: BudgetSheetLine[] = [];
  const usedKeys = new Set<string>();
  for (let i = 0; i < list.length; i++) {
    const r = (list[i] ?? {}) as Record<string, unknown>;
    const label = String(r.label ?? '').trim();
    if (!label) continue;
    const rawBucket = String(r.bucket ?? 'other') as CostBucketKey;
    const bucket: CostBucketKey = VALID_BUDGET_BUCKETS.has(rawBucket) ? rawBucket : 'other';
    const rawGroup = String(r.group ?? 'Other') as BudgetSheetLine['group'];
    const group: BudgetSheetLine['group'] = VALID_BUDGET_GROUPS.has(rawGroup)
      ? rawGroup
      : bucket === 'fabric'
        ? 'Fabric'
        : bucket === 'trims'
          ? 'Trims'
          : bucket === 'printing'
            ? 'Print & Emb'
            : bucket === 'mfg'
              ? 'CMT / Process'
              : 'Other';
    const unit: 'kg' | 'pc' = String(r.unit ?? 'pc').toLowerCase() === 'kg' ? 'kg' : 'pc';
    const hasTopBot =
      r.topQty !== undefined || r.topRate !== undefined || r.bottomQty !== undefined || r.bottomRate !== undefined;
    const topQty = Math.max(0, Number(r.topQty ?? 0) || 0);
    const topRate = Math.max(0, Number(r.topRate ?? 0) || 0);
    const bottomQty = Math.max(0, Number(r.bottomQty ?? 0) || 0);
    const bottomRate = Math.max(0, Number(r.bottomRate ?? 0) || 0);
    const costingTopRate = Math.max(0, Number(r.costingTopRate ?? 0) || 0);
    const costingBottomRate = Math.max(0, Number(r.costingBottomRate ?? 0) || 0);

    let fixedQty = Math.max(0, Number(r.fixedQty ?? 0) || 0);
    let fixedRate = Math.max(0, Number(r.fixedRate ?? 0) || 0);
    let fixedBudgetInr = Math.max(0, Number(r.fixedBudgetInr ?? 0) || 0);

    if (hasTopBot && group === 'Fabric Process') {
      fixedQty = Number((topQty + bottomQty).toFixed(3));
      fixedRate = Number(Math.max(topRate, bottomRate).toFixed(4));
      fixedBudgetInr = Number((topQty * topRate + bottomQty * bottomRate).toFixed(2));
    } else if (hasTopBot && group === 'CMT / Process') {
      const cmtQty = fixedQty > 0 ? fixedQty : Math.max(topQty, bottomQty);
      fixedQty = Number(cmtQty.toFixed(3));
      fixedRate = Number((topRate + bottomRate).toFixed(4));
      fixedBudgetInr = Number((cmtQty * (topRate + bottomRate)).toFixed(2));
    } else {
      const computedAmt = Number((fixedQty * fixedRate).toFixed(2));
      fixedBudgetInr = fixedQty > 0 && fixedRate > 0 ? computedAmt : fixedBudgetInr;
    }

    let key = String(r.key ?? '').trim() || `bline_${i}_${label.toLowerCase().replace(/[^a-z0-9]+/g, '_').slice(0, 24)}`;
    if (usedKeys.has(key)) key = `${key}_${i}`;
    usedKeys.add(key);
    out.push({
      key,
      bucket,
      group,
      label,
      unit,
      costingRate: Number(r.costingRate ?? 0) || 0,
      costingQty: Number(r.costingQty ?? 0) || 0,
      costingAmountInr: Number(r.costingAmountInr ?? 0) || 0,
      fixedRate: Number(fixedRate.toFixed(4)),
      fixedQty: Number(fixedQty.toFixed(3)),
      fixedBudgetInr: Number(fixedBudgetInr.toFixed(2)),
      remarks: String(r.remarks ?? ''),
      ...(hasTopBot
        ? {
            topQty: Number(topQty.toFixed(3)),
            topRate: Number(topRate.toFixed(4)),
            bottomQty: Number(bottomQty.toFixed(3)),
            bottomRate: Number(bottomRate.toFixed(4)),
            costingTopRate: Number(costingTopRate.toFixed(4)),
            costingBottomRate: Number(costingBottomRate.toFixed(4)),
          }
        : {}),
    });
  }
  return out;
}

async function findCostingForOrder(ord: { id: number; buyerId: number; styleNumber: string }) {
  const exactOrderCostings = await db
    .select()
    .from(costingSheets)
    .where(eq(costingSheets.orderId, ord.id))
    .orderBy(desc(costingSheets.versionNo), desc(costingSheets.id));

  if (exactOrderCostings.length > 0) {
    const locked = exactOrderCostings.find((c) => c.status === 'Approved' || c.isLocked) ?? null;
    return {
      costing: locked ?? exactOrderCostings[0],
      matchType: 'order' as const,
      allOrderCostings: exactOrderCostings,
    };
  }

  // Fallback: unlinked costing sheet matching exact SAME buyer + exact SAME style number
  const normStyle = String(ord.styleNumber || '').trim().toLowerCase();
  if (normStyle) {
    const buyerCostings = await db
      .select()
      .from(costingSheets)
      .where(and(eq(costingSheets.buyerId, ord.buyerId), isNull(costingSheets.orderId)))
      .orderBy(desc(costingSheets.versionNo), desc(costingSheets.id));
    const matched = buyerCostings.filter(
      (c) => String(c.styleNumber || '').trim().toLowerCase() === normStyle,
    );
    if (matched.length > 0) {
      const locked = matched.find((c) => c.status === 'Approved' || c.isLocked) ?? null;
      return {
        costing: locked ?? matched[0],
        matchType: 'buyer_style' as const,
        allOrderCostings: matched,
      };
    }
  }

  return {
    costing: null,
    matchType: 'none' as const,
    allOrderCostings: [],
  };
}

async function syncDraftBudgetFromCosting(
  orderId: number,
  costingRow: typeof costingSheets.$inferSelect,
  updatedBy: string,
  overwriteUnlockedDraft = true,
): Promise<'synced' | 'frozen_protected' | 'skipped'> {
  const [ordRows, existingRows] = await Promise.all([
    db.select().from(orders).where(eq(orders.id, orderId)).limit(1),
    db.select().from(orderBudgetSheets).where(eq(orderBudgetSheets.orderId, orderId)).limit(1),
  ]);
  const ord = ordRows[0];
  if (!ord) return 'skipped';
  const existing = existingRows[0] ?? null;

  // STRICT FREEZE RULE: Once a Budget Sheet is frozen (isLocked / status='Fixed'),
  // Cost Sheet edits MUST NEVER overwrite its frozen prices.
  if (existing && (existing.isLocked || existing.status === 'Fixed')) return 'frozen_protected';
  if (existing && !overwriteUnlockedDraft) return 'skipped';

  const fx = costingToInrFactor(costingRow);
  const refData = buildBudgetSheetRefLines(costingRow, ord.orderQty || 0, fx);
  if (!refData.lines.length) return 'skipped';
  const totalBudgetInr = Number(refData.lines.reduce((s, l) => s + l.fixedBudgetInr, 0).toFixed(2));
  const sourceCostingRev = `Rev v${costingRow.versionNo}`;

  if (existing) {
    await db
      .update(orderBudgetSheets)
      .set({
        sourceCostingId: costingRow.id,
        sourceCostingRev,
        linesJson: JSON.stringify(refData.lines),
        totalBudgetInr,
        updatedBy,
        updatedAt: new Date(),
      })
      .where(eq(orderBudgetSheets.id, existing.id));
  } else {
    await db.insert(orderBudgetSheets).values({
      orderId,
      sourceCostingId: costingRow.id,
      sourceCostingRev,
      linesJson: JSON.stringify(refData.lines),
      totalBudgetInr,
      status: 'Draft',
      isLocked: false,
      remarks: `Auto-synced from Costing ${costingRow.styleNumber} (${sourceCostingRev})`,
      updatedBy,
    });
  }
  return 'synced';
}

async function syncMatchingUnlinkedOrderBudgets(
  costingRow: typeof costingSheets.$inferSelect,
  updatedBy: string,
): Promise<'synced' | 'frozen_protected' | 'skipped'> {
  if (costingRow.orderId) {
    return syncDraftBudgetFromCosting(costingRow.orderId, costingRow, updatedBy, true);
  }
  const normStyle = String(costingRow.styleNumber ?? '').trim().toLowerCase();
  if (!normStyle || !costingRow.buyerId) return 'skipped';
  const buyerOrders = await db
    .select({ id: orders.id, styleNumber: orders.styleNumber })
    .from(orders)
    .where(eq(orders.buyerId, costingRow.buyerId));
  const matchingOrders = buyerOrders.filter(
    (o) => String(o.styleNumber ?? '').trim().toLowerCase() === normStyle,
  );
  let syncedCount = 0;
  let frozenCount = 0;
  for (const ord of matchingOrders) {
    // Only sync if this order has no explicit orderId-linked costing sheet overriding it
    const directCosting = await db
      .select({ id: costingSheets.id })
      .from(costingSheets)
      .where(eq(costingSheets.orderId, ord.id))
      .limit(1);
    if (directCosting.length > 0) continue;
    const status = await syncDraftBudgetFromCosting(ord.id, costingRow, updatedBy, true);
    if (status === 'synced') syncedCount += 1;
    else if (status === 'frozen_protected') frozenCount += 1;
  }
  if (syncedCount > 0) return 'synced';
  if (frozenCount > 0) return 'frozen_protected';
  return 'skipped';
}

async function getOrderCostBudget(
  orderId: number,
  excludePoId?: number,
  excludeFinanceId?: number,
) {
  const [orderPos, orderFin, orderRows, orderTrims, budgetSheetRows, itemRows] = await Promise.all([
    db.select().from(purchaseOrders).where(eq(purchaseOrders.orderId, orderId)),
    db.select().from(financeTransactions).where(eq(financeTransactions.orderId, orderId)),
    db.select().from(orders).where(eq(orders.id, orderId)).limit(1),
    db.select().from(trimsApprovals).where(eq(trimsApprovals.orderId, orderId)),
    db.select().from(orderBudgetSheets).where(eq(orderBudgetSheets.orderId, orderId)).limit(1),
    db.select({ colour: orderItems.colour }).from(orderItems).where(eq(orderItems.orderId, orderId)),
  ]);

  const orderRow = orderRows[0] ?? null;
  const buyerRow = orderRow
    ? (await db.select({ id: buyers.id, buyerCode: buyers.buyerCode, companyName: buyers.companyName }).from(buyers).where(eq(buyers.id, orderRow.buyerId)).limit(1))[0] ?? null
    : null;
  const availableColours = Array.from(
    new Set(
      [orderRow?.colour, ...itemRows.map((it) => it.colour)]
        .map((c) => String(c ?? '').trim())
        .filter(Boolean),
    ),
  );
  const costingMatch = orderRow
    ? await findCostingForOrder(orderRow)
    : { costing: null, matchType: 'none' as const, allOrderCostings: [] };
  const fixed = costingMatch.costing;
  const budgetSheet = budgetSheetRows[0] ?? null;
  const customLines = budgetSheet ? sanitizeBudgetSheetLines(budgetSheet.linesJson) : [];
  const useCustomBudgetSheet = Boolean(budgetSheet && customLines.length > 0);

  const zeroBuckets = () => ({ fabric: 0, trims: 0, printing: 0, mfg: 0, other: 0, total: 0 });
  const committedPos = zeroBuckets();
  const committedByLine: Record<string, { amountInr: number; qty: number }> = {};

  const fxCosting = fixed ? costingToInrFactor(fixed) : 1;
  const qty = fixed ? Math.max(fixed.orderQty || orderRow?.orderQty || 0, 1) : Math.max(orderRow?.orderQty || 0, 0);
  const lineCaps = useCustomBudgetSheet
    ? customLines.map((l) => ({
        key: l.key,
        bucket: l.bucket,
        group: l.group,
        label: l.label,
        unit: l.unit,
        fixedRate: l.fixedRate,
        rateNote: l.remarks || 'Fixed Budget Sheet',
        fixedQty: l.fixedQty,
        fixedBudgetInr: l.fixedBudgetInr,
      }))
    : fixed
      ? buildCostingLineCaps(fixed, qty, fxCosting)
      : [];
  const capMap = new Map(lineCaps.map((c) => [c.key, c]));

  const pendingApprovalPos: Array<{
    id: number;
    poNumber: string;
    totalAmount: number;
    currency: string;
    costApprovalReason: string;
  }> = [];

  for (const po of orderPos) {
    if (po.status === 'Pending Cost Approval' || po.costApprovalStatus === 'Pending Approval') {
      pendingApprovalPos.push({
        id: po.id,
        poNumber: po.poNumber,
        totalAmount: po.totalAmount,
        currency: po.currency,
        costApprovalReason: po.costApprovalReason || '',
      });
    }
    if (excludePoId && po.id === excludePoId) continue;
    if (po.status === 'Cancelled' || po.status === 'Cost Rejected' || po.costApprovalStatus === 'Rejected') continue;

    const poFx = toInr(1, po.currency);
    const poItems = safeJsonParse<PoLineItem[]>(po.itemsJson, []);
    const defaultBucket = normalizeCostBucket(po.department, po.category);

    if (poItems.length > 0 && lineCaps.length > 0) {
      for (const it of poItems) {
        const lineQty = Math.max(0, Number(it.qty || 0));
        const lineAmtInr = Number(it.qty || 0) * Number(it.rate || 0) * poFx;
        const mappedKey =
          it.costingLineKey && capMap.has(it.costingLineKey)
            ? it.costingLineKey
            : suggestCostingLineKey(String(it.item || ''), lineCaps, defaultBucket);
        const mappedCap = mappedKey ? capMap.get(mappedKey) : undefined;
        const bucket: CostBucketKey = mappedCap?.bucket ?? defaultBucket;
        committedPos[bucket] += lineAmtInr;
        committedPos.total += lineAmtInr;
        if (mappedCap) {
          const prev = committedByLine[mappedCap.key] ?? { amountInr: 0, qty: 0 };
          committedByLine[mappedCap.key] = {
            amountInr: Number((prev.amountInr + lineAmtInr).toFixed(2)),
            qty: Number((prev.qty + lineQty).toFixed(2)),
          };
        }
      }
    } else {
      const amtInr = toInr(po.subtotal > 0 ? po.subtotal : po.totalAmount, po.currency);
      const bucket = mapToCostBucket(po.department, po.category);
      committedPos[bucket] += amtInr;
      committedPos.total += amtInr;
    }
  }

  let billedFinanceInr = 0;
  for (const tx of orderFin) {
    if (excludeFinanceId && tx.id === excludeFinanceId) continue;
    if (!isSupplierBillType(tx.entryType)) continue;
    billedFinanceInr += toInr(tx.baseAmount > 0 ? tx.baseAmount : tx.totalAmount, tx.currency, tx.exchangeRate);
  }

  if (!fixed && !useCustomBudgetSheet) {
    return {
      hasFixedCost: false,
      costingStatus: '',
      costingVersionLabel: '',
      budgetSource: 'none' as const,
      order: orderRow,
      buyerName: buyerRow?.companyName ?? '',
      buyerCode: buyerRow?.buyerCode ?? '',
      buyerPoNumber: orderRow?.buyerPoNumber ?? '',
      colour: orderRow?.colour ?? '',
      availableColours,
      trimsApprovals: orderTrims,
      costingId: null,
      styleNumber: orderRow?.styleNumber ?? '',
      versionNo: null,
      currency: orderRow?.currency ?? 'INR',
      orderQty: orderRow?.orderQty ?? 0,
      isLocked: false,
      approvedBy: '',
      approvedAt: '',
      budgets: zeroBuckets(),
      committedPos,
      committedByLine: {},
      lineCaps: [],
      lineRollup: [],
      pendingApprovalPos,
      billedFinanceInr: Number(billedFinanceInr.toFixed(2)),
      remainingForPo: zeroBuckets(),
      remainingTotalBillInr: 0,
    };
  }

  const isLocked = useCustomBudgetSheet
    ? Boolean(budgetSheet!.isLocked || budgetSheet!.status === 'Fixed')
    : Boolean(fixed!.isLocked || fixed!.status === 'Approved');
  const costingVersionLabel = useCustomBudgetSheet
    ? `Fixed Budget Sheet${isLocked ? ' · Locked' : ' · Draft'}`
    : `Rev ${fixed!.versionNo}${isLocked ? ' · Locked' : ' · Saved'}`;

  const budgets = zeroBuckets();
  if (useCustomBudgetSheet) {
    for (const l of customLines) {
      budgets[l.bucket] += l.fixedBudgetInr;
      budgets.total += l.fixedBudgetInr;
    }
    budgets.fabric = Number(budgets.fabric.toFixed(2));
    budgets.trims = Number(budgets.trims.toFixed(2));
    budgets.printing = Number(budgets.printing.toFixed(2));
    budgets.mfg = Number(budgets.mfg.toFixed(2));
    budgets.other = Number(budgets.other.toFixed(2));
    budgets.total = Number(budgets.total.toFixed(2));
  } else {
    budgets.fabric = Number((fixed!.fabricTotal * qty * fxCosting).toFixed(2));
    budgets.trims = Number((fixed!.trimsTotal * qty * fxCosting).toFixed(2));
    budgets.printing = Number((fixed!.printingTotal * qty * fxCosting).toFixed(2));
    budgets.mfg = Number((fixed!.manufacturingTotal * qty * fxCosting).toFixed(2));
    budgets.other = Number((fixed!.otherTotal * qty * fxCosting).toFixed(2));
    budgets.total = Number((fixed!.totalProductionCost * qty * fxCosting).toFixed(2));
  }

  // Ensure line-level direct cost budgets don't silently exceed summary total when template differs slightly
  const roundedCommitted = {
    fabric: Number(committedPos.fabric.toFixed(2)),
    trims: Number(committedPos.trims.toFixed(2)),
    printing: Number(committedPos.printing.toFixed(2)),
    mfg: Number(committedPos.mfg.toFixed(2)),
    other: Number(committedPos.other.toFixed(2)),
    total: Number(committedPos.total.toFixed(2)),
  };

  const remainingForPo = {
    fabric: Number(Math.max(0, budgets.fabric - roundedCommitted.fabric).toFixed(2)),
    trims: Number(Math.max(0, budgets.trims - roundedCommitted.trims).toFixed(2)),
    printing: Number(Math.max(0, budgets.printing - roundedCommitted.printing).toFixed(2)),
    mfg: Number(Math.max(0, budgets.mfg - roundedCommitted.mfg).toFixed(2)),
    other: Number(Math.max(0, budgets.other - roundedCommitted.other).toFixed(2)),
    total: Number(Math.max(0, budgets.total - roundedCommitted.total).toFixed(2)),
  };

  const lineRollup = lineCaps.map((cap) => {
    const used = committedByLine[cap.key] ?? { amountInr: 0, qty: 0 };
    const availableInr = Number(Math.max(0, cap.fixedBudgetInr - used.amountInr).toFixed(2));
    const varianceInr = Number((used.amountInr - cap.fixedBudgetInr).toFixed(2));
    const variancePct = cap.fixedBudgetInr > 0 ? Number(((varianceInr / cap.fixedBudgetInr) * 100).toFixed(1)) : 0;
    return {
      ...cap,
      alreadyUsedInr: used.amountInr,
      alreadyUsedQty: used.qty,
      thisPoInr: 0,
      thisPoQty: 0,
      availableInr,
      newTotalUsedInr: used.amountInr,
      varianceInr,
      variancePct,
      status:
        cap.fixedBudgetInr > 0 && used.amountInr > cap.fixedBudgetInr + 1
          ? ('over' as const)
          : used.amountInr > 0
            ? ('within' as const)
            : ('unused' as const),
    };
  });

  return {
    hasFixedCost: true,
    costingStatus: useCustomBudgetSheet ? budgetSheet!.status : fixed!.status,
    costingVersionLabel,
    budgetSource: useCustomBudgetSheet ? ('budget_sheet' as const) : ('costing' as const),
    order: orderRow,
    buyerName: buyerRow?.companyName ?? '',
    buyerCode: buyerRow?.buyerCode ?? '',
    buyerPoNumber: orderRow?.buyerPoNumber ?? '',
    colour: orderRow?.colour ?? '',
    availableColours,
    trimsApprovals: orderTrims,
    costingId: fixed?.id ?? null,
    styleNumber: fixed?.styleNumber ?? orderRow?.styleNumber ?? '',
    versionNo: fixed?.versionNo ?? null,
    currency: useCustomBudgetSheet || parseCostingTemplateJson(fixed!.templateJson || '') ? 'INR' : fixed!.currency,
    orderQty: qty,
    isLocked,
    approvedBy: useCustomBudgetSheet ? budgetSheet!.fixedBy : fixed!.approvedBy,
    approvedAt: useCustomBudgetSheet ? budgetSheet!.fixedAt : fixed!.approvedAt,
    budgets,
    committedPos: roundedCommitted,
    committedByLine,
    lineCaps,
    lineRollup,
    pendingApprovalPos,
    billedFinanceInr: Number(billedFinanceInr.toFixed(2)),
    remainingForPo,
    remainingTotalBillInr: Number(Math.max(0, budgets.total - billedFinanceInr).toFixed(2)),
  };
}

app.get('/api/costing/order-budget/:orderId', requireAuth, async (req: AuthRequest, res) => {
  if (denyBuyer(req, res)) return;
  try {
    const orderId = Number(req.params.orderId);
    if (!Number.isInteger(orderId) || orderId <= 0) {
      res.status(400).json({ error: 'Invalid order ID.' });
      return;
    }
    if (!(await canAccessOrder(req, orderId))) {
      res.status(403).json({ error: 'Access restricted to your assigned buyers.' });
      return;
    }
    const excludePoId = req.query.excludePoId ? Number(req.query.excludePoId) : undefined;
    const budget = await getOrderCostBudget(orderId, excludePoId);
    res.json(budget);
  } catch (err) {
    sendError(res, err, 'Failed to load order costing budget.');
  }
});

app.get('/api/budgets/overview', requireAuth, async (req: AuthRequest, res) => {
  if (denyBuyer(req, res)) return;
  try {
    const scopedBuyerIds = getScopedBuyerIds(req);
    const [allOrdsRaw, allBuyers, allCostings, allBudgetSheets] = await Promise.all([
      scopedBuyerIds !== null && scopedBuyerIds.length > 0
        ? db.select().from(orders).where(inArray(orders.buyerId, scopedBuyerIds)).orderBy(desc(orders.id))
        : scopedBuyerIds !== null
          ? Promise.resolve([])
          : db.select().from(orders).orderBy(desc(orders.id)),
      db.select({ id: buyers.id, companyName: buyers.companyName }).from(buyers),
      db
        .select({
          id: costingSheets.id,
          orderId: costingSheets.orderId,
          versionNo: costingSheets.versionNo,
          status: costingSheets.status,
          isLocked: costingSheets.isLocked,
        })
        .from(costingSheets),
      db.select().from(orderBudgetSheets),
    ]);
    const allOrds = allOrdsRaw;
    const buyerMap = new Map(allBuyers.map((b) => [b.id, b.companyName]));
    const bsMap = new Map(allBudgetSheets.map((bs) => [bs.orderId, bs]));

    const rows = await Promise.all(
      allOrds.map(async (ord) => {
        const b = await getOrderCostBudget(ord.id);
        const ordCostings = allCostings
          .filter((c) => c.orderId === ord.id)
          .sort((a, c) => (c.versionNo || 0) - (a.versionNo || 0) || c.id - a.id);
        const locked = ordCostings.find((c) => c.isLocked || c.status === 'Approved');
        const activeCosting = locked ?? ordCostings[0] ?? null;
        const bs = bsMap.get(ord.id) ?? null;
        const fixedTotalInr = b.budgets.total;
        const committedPoInr = b.committedPos.total;
        const remainingInr = b.remainingForPo.total;
        const varianceInr = Number((committedPoInr - fixedTotalInr).toFixed(2));
        const overBudgetCount = (b.lineRollup ?? []).filter((r) => r.status === 'over').length;
        return {
          orderId: ord.id,
          orderNo: ord.orderNo,
          buyerId: ord.buyerId,
          buyerName: buyerMap.get(ord.buyerId) ?? '',
          buyerPoNumber: ord.buyerPoNumber,
          styleNumber: ord.styleNumber,
          colour: ord.colour,
          availableColours: b.availableColours ?? [],
          orderQty: ord.orderQty,
          currency: ord.currency,
          orderStatus: ord.status,
          costingId: activeCosting?.id ?? null,
          hasFixedCost: b.hasFixedCost,
          hasBudgetSheet: Boolean(bs),
          budgetSheetStatus: bs?.status ?? '',
          budgetSheetLocked: Boolean(bs?.isLocked || bs?.status === 'Fixed'),
          budgetSource: b.budgetSource ?? 'none',
          budgetLineCount: (b.lineCaps ?? []).length,
          costingStatus: b.costingStatus ?? activeCosting?.status ?? 'No Costing',
          costingVersionLabel: b.costingVersionLabel ?? (activeCosting ? `Rev v${activeCosting.versionNo}` : ''),
          isLocked: Boolean(b.isLocked),
          approvedBy: b.approvedBy ?? '',
          approvedAt: b.approvedAt ?? '',
          fixedTotalInr,
          committedPoInr,
          billedFinanceInr: b.billedFinanceInr,
          remainingInr,
          varianceInr,
          overBudgetCount,
          pendingApprovalPoCount: (b.pendingApprovalPos ?? []).length,
          budgets: b.budgets,
          committedPos: b.committedPos,
          costingOutOfSync: Boolean(
            bs && activeCosting && bs.sourceCostingId && bs.sourceCostingId !== activeCosting.id,
          ),
          orderUnitPrice: ord.unitPrice,
        };
      }),
    );

    res.json({ rows });
  } catch (err) {
    sendError(res, err, 'Failed to load budget fixing overview.');
  }
});

// ================= SEPARATE ORDER-WISE FIXED BUDGET SHEET APIs =================
app.get('/api/budget-sheets/:orderId', requireAuth, async (req: AuthRequest, res) => {
  if (denyBuyer(req, res)) return;
  try {
    const orderId = Number(req.params.orderId);
    if (!Number.isInteger(orderId) || orderId <= 0) {
      res.status(400).json({ error: 'Invalid order ID.' });
      return;
    }
    const [ordRows, existingSheets] = await Promise.all([
      db.select().from(orders).where(eq(orders.id, orderId)).limit(1),
      db.select().from(orderBudgetSheets).where(eq(orderBudgetSheets.orderId, orderId)).limit(1),
    ]);
    const ord = ordRows[0];
    if (!ord) {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }
    if (!canAccessBuyer(req, ord.buyerId)) {
      res.status(403).json({ error: 'Access restricted to your assigned buyers.' });
      return;
    }
    const costingMatch = await findCostingForOrder(ord);
    const lockedCost = costingMatch.costing;
    const fx = lockedCost ? costingToInrFactor(lockedCost) : 1;
    const refData = buildBudgetSheetRefLines(lockedCost, ord.orderQty || 0, fx);
    const costingRefTotalInr = Number(refData.lines.reduce((s, l) => s + l.costingAmountInr, 0).toFixed(2));

    const sheet = existingSheets[0] ?? null;
    const sheetLines = sheet ? sanitizeBudgetSheetLines(sheet.linesJson) : [];
    const savedCostingSnapTotal = Number(sheetLines.reduce((s, l) => s + l.costingAmountInr, 0).toFixed(2));
    const costingOutOfSync = Boolean(
      lockedCost &&
        sheet &&
        (sheet.sourceCostingId !== lockedCost.id ||
          Math.abs(costingRefTotalInr - savedCostingSnapTotal) > 1),
    );

    res.json({
      order: ord,
      sourceCosting: lockedCost
        ? {
            id: lockedCost.id,
            versionNo: lockedCost.versionNo,
            status: lockedCost.status,
            isLocked: lockedCost.isLocked,
            styleNumber: lockedCost.styleNumber,
            currency: lockedCost.currency,
            sellingPrice: lockedCost.sellingPrice,
            matchType: costingMatch.matchType,
            costingRefTotalInr,
          }
        : null,
      budgetSheet: sheet
        ? {
            ...sheet,
            lines: sheetLines,
          }
        : null,
      costingOutOfSync,
      costingRefLines: refData.lines,
      refMeta: {
        topWtKg: refData.topWtKg,
        bottomWtKg: refData.bottomWtKg,
        orderQty: refData.orderQty,
        costingRefTotalInr,
      },
    });
  } catch (err) {
    sendError(res, err, 'Failed to load fixed budget sheet.');
  }
});

app.put('/api/budget-sheets/:orderId', requireAuth, async (req: AuthRequest, res) => {
  if (!(await checkPermission(req, res, 'budget', 'canEdit'))) return;
  try {
    const orderId = Number(req.params.orderId);
    if (!Number.isInteger(orderId) || orderId <= 0) {
      res.status(400).json({ error: 'Invalid order ID.' });
      return;
    }
    if (!(await canAccessOrder(req, orderId))) {
      res.status(403).json({ error: 'Access restricted to your assigned buyers.' });
      return;
    }
    const existing = await db.select().from(orderBudgetSheets).where(eq(orderBudgetSheets.orderId, orderId)).limit(1);
    if (existing[0] && (existing[0].isLocked || existing[0].status === 'Fixed')) {
      res.status(409).json({
        error: 'This Budget Sheet is Frozen. Prices cannot be changed while frozen.',
      });
      return;
    }

    const lines = sanitizeBudgetSheetLines(req.body?.lines ?? []);
    if (!lines.length) {
      res.status(400).json({ error: 'Please include at least one fabric, trim, or process line item.' });
      return;
    }
    const totalBudgetInr = Number(lines.reduce((s, l) => s + l.fixedBudgetInr, 0).toFixed(2));
    const sourceCostingId = req.body?.sourceCostingId ? Number(req.body.sourceCostingId) : existing[0]?.sourceCostingId ?? null;
    const sourceCostingRev = String(req.body?.sourceCostingRev ?? existing[0]?.sourceCostingRev ?? '');
    const remarks = String(req.body?.remarks ?? existing[0]?.remarks ?? '');

    if (existing[0]) {
      const [updated] = await db
        .update(orderBudgetSheets)
        .set({
          sourceCostingId,
          sourceCostingRev,
          linesJson: JSON.stringify(lines),
          totalBudgetInr,
          remarks,
          updatedBy: req.erpUser?.email ?? '',
          updatedAt: new Date(),
        })
        .where(eq(orderBudgetSheets.id, existing[0].id))
        .returning();
      await logActivity(req, 'budget', 'UPDATE', 'order_budget_sheet', updated.id, `Order #${orderId} · ${lines.length} lines · ₹${totalBudgetInr}`);
      res.json({ ...updated, lines });
    } else {
      const [created] = await db
        .insert(orderBudgetSheets)
        .values({
          orderId,
          sourceCostingId,
          sourceCostingRev,
          linesJson: JSON.stringify(lines),
          totalBudgetInr,
          status: 'Draft',
          isLocked: false,
          remarks,
          updatedBy: req.erpUser?.email ?? '',
        })
        .returning();
      await logActivity(req, 'budget', 'CREATE', 'order_budget_sheet', created.id, `Order #${orderId} · ${lines.length} lines · ₹${totalBudgetInr}`);
      res.status(201).json({ ...created, lines });
    }
  } catch (err) {
    sendError(res, err, 'Failed to save fixed budget sheet.');
  }
});

app.post('/api/budget-sheets/:orderId/fix', requireAuth, async (req: AuthRequest, res) => {
  if (!(await checkPermission(req, res, 'budget', 'canApprove'))) return;
  try {
    const orderId = Number(req.params.orderId);
    if (!Number.isInteger(orderId) || orderId <= 0) {
      res.status(400).json({ error: 'Invalid order ID.' });
      return;
    }
    if (!(await canAccessOrder(req, orderId))) {
      res.status(403).json({ error: 'Access restricted to your assigned buyers.' });
      return;
    }
    const [existing] = await db.select().from(orderBudgetSheets).where(eq(orderBudgetSheets.orderId, orderId)).limit(1);
    if (existing && (existing.isLocked || existing.status === 'Fixed')) {
      res.status(409).json({
        error: 'This Budget Sheet is already Frozen. Prices cannot be changed while frozen.',
      });
      return;
    }
    const incomingLines = req.body?.lines ? sanitizeBudgetSheetLines(req.body.lines) : null;
    const finalLines = incomingLines && incomingLines.length > 0
      ? incomingLines
      : existing
        ? sanitizeBudgetSheetLines(existing.linesJson)
        : [];
    if (!finalLines.length) {
      res.status(400).json({ error: 'Add or load at least one line item before fixing this budget.' });
      return;
    }
    const totalBudgetInr = Number(finalLines.reduce((s, l) => s + l.fixedBudgetInr, 0).toFixed(2));
    const fixedBy = req.erpUser?.fullName || req.erpUser?.email || 'Admin';
    const fixedAt = new Date().toISOString();

    if (existing) {
      const [updated] = await db
        .update(orderBudgetSheets)
        .set({
          sourceCostingId: req.body?.sourceCostingId ? Number(req.body.sourceCostingId) : existing.sourceCostingId,
          sourceCostingRev: String(req.body?.sourceCostingRev ?? existing.sourceCostingRev),
          linesJson: JSON.stringify(finalLines),
          totalBudgetInr,
          status: 'Fixed',
          isLocked: true,
          fixedBy,
          fixedAt,
          remarks: String(req.body?.remarks ?? existing.remarks),
          updatedBy: req.erpUser?.email ?? '',
          updatedAt: new Date(),
        })
        .where(eq(orderBudgetSheets.id, existing.id))
        .returning();
      await logActivity(req, 'budget', 'APPROVE', 'order_budget_sheet', updated.id, `Fixed & Locked Order #${orderId} · ${finalLines.length} lines · ₹${totalBudgetInr}`);
      res.json({ ...updated, lines: finalLines });
    } else {
      const [created] = await db
        .insert(orderBudgetSheets)
        .values({
          orderId,
          sourceCostingId: req.body?.sourceCostingId ? Number(req.body.sourceCostingId) : null,
          sourceCostingRev: String(req.body?.sourceCostingRev ?? ''),
          linesJson: JSON.stringify(finalLines),
          totalBudgetInr,
          status: 'Fixed',
          isLocked: true,
          fixedBy,
          fixedAt,
          remarks: String(req.body?.remarks ?? ''),
          updatedBy: req.erpUser?.email ?? '',
        })
        .returning();
      await logActivity(req, 'budget', 'APPROVE', 'order_budget_sheet', created.id, `Fixed & Locked Order #${orderId} · ${finalLines.length} lines · ₹${totalBudgetInr}`);
      res.status(201).json({ ...created, lines: finalLines });
    }
  } catch (err) {
    sendError(res, err, 'Failed to fix and lock budget sheet.');
  }
});

app.post('/api/budget-sheets/:orderId/unlock', requireAuth, async (req: AuthRequest, res) => {
  if (req.erpUser?.role !== 'Managing Director') {
    res.status(403).json({ error: 'Only Managing Director / Admin can unlock a Fixed Budget Sheet.' });
    return;
  }
  try {
    const orderId = Number(req.params.orderId);
    const [existing] = await db.select().from(orderBudgetSheets).where(eq(orderBudgetSheets.orderId, orderId)).limit(1);
    if (!existing) {
      res.status(404).json({ error: 'Fixed budget sheet not found.' });
      return;
    }
    const [updated] = await db
      .update(orderBudgetSheets)
      .set({ status: 'Draft', isLocked: false, updatedBy: req.erpUser?.email ?? '', updatedAt: new Date() })
      .where(eq(orderBudgetSheets.id, existing.id))
      .returning();
    await logActivity(req, 'budget', 'UNLOCK', 'order_budget_sheet', updated.id, `Unlocked Fixed Budget Sheet for Order #${orderId}`);
    res.json({ ...updated, lines: sanitizeBudgetSheetLines(updated.linesJson) });
  } catch (err) {
    sendError(res, err, 'Failed to unlock fixed budget sheet.');
  }
});

const MAX_TECHPACK_BYTES = 50 * 1024 * 1024; // 50 MB
const UPLOAD_CHUNK_BYTES = 4 * 1024 * 1024; // 4 MB (safely under Cloud Run's 32 MB single-request limit)
const ALLOWED_COSTING_DOC_MIMES = new Set([
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
]);

function sanitizeAttachmentFileName(name: string, fallback: string): string {
  const cleaned = String(name || fallback)
    .replace(/[\r\n"\\/:*?<>|]+/g, '_')
    .trim()
    .slice(0, 180);
  return cleaned || fallback;
}

function verifyFileMagicBytes(buf: Buffer, mimeType: string): boolean {
  const m = mimeType.toLowerCase();
  if (m === 'application/pdf') {
    return buf.length >= 5 && buf.subarray(0, 5).toString('ascii') === '%PDF-';
  }
  if (m === 'image/png') {
    return buf.length >= 4 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
  }
  if (m === 'image/jpeg' || m === 'image/jpg') {
    return buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  }
  if (m === 'image/webp') {
    return (
      buf.length >= 12 &&
      buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buf.subarray(8, 12).toString('ascii') === 'WEBP'
    );
  }
  return false;
}

// Step 1: Initialize chunked upload (up to 50 MB)
app.post('/api/costing/attachments/init', requireAuth, async (req: AuthRequest, res) => {
  if (denyBuyer(req, res)) return;
  try {
    const perms = await getPermissionsForRole(req.erpUser!.role);
    const p = perms['costing'];
    if (!p?.canCreate && !p?.canEdit) {
      res.status(403).json({ error: 'You do not have permission to upload costing attachments.' });
      return;
    }
    const { fileName, mimeType, fileSize, slot } = req.body ?? {};
    const normalizedMime = String(mimeType ?? '').toLowerCase();
    const resolvedMime =
      normalizedMime === 'image/jpg'
        ? 'image/jpeg'
        : normalizedMime || (String(fileName ?? '').toLowerCase().endsWith('.pdf') ? 'application/pdf' : '');
    if (!ALLOWED_COSTING_DOC_MIMES.has(resolvedMime)) {
      res.status(400).json({ error: 'Attachment must be a PDF, PNG, JPG, or WEBP file.' });
      return;
    }
    const size = Number(fileSize ?? 0);
    if (!Number.isFinite(size) || size <= 0) {
      res.status(400).json({ error: 'Attachment file appears empty.' });
      return;
    }
    if (size > MAX_TECHPACK_BYTES) {
      res.status(400).json({ error: 'Techpack file must be 50 MB or smaller.' });
      return;
    }
    const safeSlot = ['techpack', 'cad1', 'cad2', 'cad3', 'cad4'].includes(String(slot)) ? String(slot) : 'techpack';
    const safeName = sanitizeAttachmentFileName(
      String(fileName ?? ''),
      resolvedMime === 'application/pdf' ? `${safeSlot}.pdf` : `${safeSlot}.png`,
    );
    const [row] = await db
      .insert(costingAttachments)
      .values({
        slot: safeSlot,
        fileName: safeName,
        mimeType: resolvedMime,
        fileSize: Math.round(size),
        chunkCount: Math.ceil(size / UPLOAD_CHUNK_BYTES),
        isComplete: false,
        createdBy: req.erpUser?.username || req.erpUser?.fullName || '',
      })
      .returning();

    res.status(201).json({
      attachmentId: row.id,
      fileName: row.fileName,
      mimeType: row.mimeType,
      fileSize: row.fileSize,
      chunkSize: UPLOAD_CHUNK_BYTES,
    });
  } catch (err) {
    sendError(res, err, 'Failed to initialize file upload.');
  }
});

// Step 2: Upload a single binary chunk (<= 5 MB)
app.put(
  '/api/costing/attachments/:id/chunk/:index',
  requireAuth,
  express.raw({ type: ['application/octet-stream'], limit: '6mb' }),
  async (req: AuthRequest, res) => {
    if (denyBuyer(req, res)) return;
    try {
      const id = Number(req.params.id);
      const index = Number(req.params.index);
      if (!Number.isInteger(id) || id <= 0 || !Number.isInteger(index) || index < 0 || index > 20) {
        res.status(400).json({ error: 'Invalid upload chunk parameters.' });
        return;
      }
      const [meta] = await db.select().from(costingAttachments).where(eq(costingAttachments.id, id)).limit(1);
      if (!meta) {
        res.status(404).json({ error: 'Upload session not found.' });
        return;
      }
      if (meta.isComplete) {
        res.status(400).json({ error: 'Upload session is already finalized.' });
        return;
      }
      const buf = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
      if (buf.length === 0 || buf.length > UPLOAD_CHUNK_BYTES + 1024 * 1024) {
        res.status(400).json({ error: 'Invalid chunk size.' });
        return;
      }
      if (index === 0 && !verifyFileMagicBytes(buf, meta.mimeType)) {
        await db.delete(costingAttachments).where(eq(costingAttachments.id, id));
        res.status(400).json({ error: 'File contents do not match the declared PDF/image type.' });
        return;
      }
      await db
        .delete(costingAttachmentChunks)
        .where(and(eq(costingAttachmentChunks.attachmentId, id), eq(costingAttachmentChunks.chunkIndex, index)));
      await db.insert(costingAttachmentChunks).values({
        attachmentId: id,
        chunkIndex: index,
        chunkData: buf.toString('base64'),
      });
      res.json({ ok: true, index, bytes: buf.length });
    } catch (err) {
      sendError(res, err, 'Failed to store upload chunk.');
    }
  },
);

// Step 3: Finalize chunked upload
app.post('/api/costing/attachments/:id/complete', requireAuth, async (req: AuthRequest, res) => {
  if (denyBuyer(req, res)) return;
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid attachment ID.' });
      return;
    }
    const [meta] = await db.select().from(costingAttachments).where(eq(costingAttachments.id, id)).limit(1);
    if (!meta) {
      res.status(404).json({ error: 'Upload session not found.' });
      return;
    }
    const chunkRows = await db
      .select({ chunkIndex: costingAttachmentChunks.chunkIndex, chunkLen: sql<number>`length(${costingAttachmentChunks.chunkData})` })
      .from(costingAttachmentChunks)
      .where(eq(costingAttachmentChunks.attachmentId, id))
      .orderBy(asc(costingAttachmentChunks.chunkIndex));

    if (!chunkRows.length) {
      res.status(400).json({ error: 'No uploaded chunks found.' });
      return;
    }
    const approxBytes = chunkRows.reduce((s, r) => s + Math.floor((Number(r.chunkLen) * 3) / 4), 0);
    if (approxBytes > MAX_TECHPACK_BYTES + 4096) {
      await db.delete(costingAttachments).where(eq(costingAttachments.id, id));
      res.status(400).json({ error: 'Uploaded file exceeds the 50 MB limit.' });
      return;
    }
    const [updated] = await db
      .update(costingAttachments)
      .set({ isComplete: true, chunkCount: chunkRows.length })
      .where(eq(costingAttachments.id, id))
      .returning();

    res.json({
      attachmentId: updated.id,
      fileName: updated.fileName,
      mimeType: updated.mimeType,
      fileSize: updated.fileSize,
    });
  } catch (err) {
    sendError(res, err, 'Failed to finalize upload.');
  }
});

// Stream completed attachment (up to 50 MB) without loading full file into RAM
app.get('/api/costing/attachments/:id', requireAuth, async (req: AuthRequest, res) => {
  if (req.erpUser?.role === 'Buyer') {
    res.status(403).json({ error: 'Access restricted: Buyer accounts cannot download internal costing attachments.' });
    return;
  }
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid attachment ID.' });
      return;
    }
    const [meta] = await db.select().from(costingAttachments).where(eq(costingAttachments.id, id)).limit(1);
    if (!meta || !meta.isComplete) {
      res.status(404).json({ error: 'Attachment not found.' });
      return;
    }
    // Suppliers may ONLY download attachments linked to an Admin-confirmed & locked costing sheet.
    if (req.erpUser?.role === 'Supplier') {
      const confirmedSheet = await db
        .select({ id: costingSheets.id })
        .from(costingSheets)
        .where(
          and(
            eq(costingSheets.techpackAttachmentId, id),
            eq(costingSheets.status, 'Approved'),
            eq(costingSheets.isLocked, true),
          ),
        )
        .limit(1);
      if (!confirmedSheet.length) {
        res.status(403).json({ error: 'Only attachments for Admin-confirmed costings are available in the Supplier Portal.' });
        return;
      }
    }
    const safeName = sanitizeAttachmentFileName(meta.fileName, 'attachment.pdf');
    res.setHeader('Content-Type', meta.mimeType || 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="${safeName}"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, max-age=300');

    const chunkIds = await db
      .select({ id: costingAttachmentChunks.id, chunkIndex: costingAttachmentChunks.chunkIndex })
      .from(costingAttachmentChunks)
      .where(eq(costingAttachmentChunks.attachmentId, id))
      .orderBy(asc(costingAttachmentChunks.chunkIndex));

    for (const c of chunkIds) {
      const [row] = await db
        .select({ chunkData: costingAttachmentChunks.chunkData })
        .from(costingAttachmentChunks)
        .where(eq(costingAttachmentChunks.id, c.id))
        .limit(1);
      if (row?.chunkData) {
        res.write(Buffer.from(row.chunkData, 'base64'));
      }
    }
    res.end();
  } catch (err) {
    if (!res.headersSent) {
      sendError(res, err, 'Failed to download attachment.');
    } else {
      res.end();
    }
  }
});

// Delete an unlinked/replaced attachment cleanly
app.delete('/api/costing/attachments/:id', requireAuth, async (req: AuthRequest, res) => {
  if (denyBuyer(req, res)) return;
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid attachment ID.' });
      return;
    }
    await db.delete(costingAttachments).where(eq(costingAttachments.id, id));
    res.json({ deleted: true });
  } catch (err) {
    sendError(res, err, 'Failed to delete attachment.');
  }
});

function computeOrderUnitPriceFromCosting(params: {
  orderCurrency: string;
  sheetCurrency: string;
  sellingPrice: number;
  templateJson: string;
}): number {
  const orderCur = (params.orderCurrency || 'INR').toUpperCase();
  const sheetCur = (params.sheetCurrency || 'INR').toUpperCase();
  const parsedTpl = parseCostingTemplateJson(params.templateJson);
  if (parsedTpl) {
    const calc = computeCostingTemplate(parsedTpl);
    if (orderCur === 'USD' && parsedTpl.exchangeRate > 0) {
      return Number((calc.rateInr / parsedTpl.exchangeRate).toFixed(2));
    }
    if (orderCur === 'INR') {
      return Number(calc.rateInr.toFixed(2));
    }
    const targetToInr = DEFAULT_FX_TO_INR[orderCur] ?? 1;
    return Number((calc.rateInr / targetToInr).toFixed(2));
  }
  const amountInInr = toInr(params.sellingPrice, sheetCur);
  if (orderCur === 'INR') {
    return Number(amountInInr.toFixed(2));
  }
  const targetToInr = DEFAULT_FX_TO_INR[orderCur] ?? 1;
  return Number((amountInInr / targetToInr).toFixed(2));
}

async function resolveBuyerAndOrderForCosting(
  rawBuyerId: unknown,
  rawOrderId: unknown,
): Promise<
  | {
      ok: true;
      buyerId: number | null;
      orderId: number | null;
      orderRow: typeof orders.$inferSelect | null;
    }
  | { ok: false; error: string }
> {
  const orderIdNum =
    rawOrderId !== undefined && rawOrderId !== null && rawOrderId !== '' && Number(rawOrderId) > 0
      ? Number(rawOrderId)
      : null;
  const buyerIdNum =
    rawBuyerId !== undefined && rawBuyerId !== null && rawBuyerId !== '' && Number(rawBuyerId) > 0
      ? Number(rawBuyerId)
      : null;

  if (orderIdNum !== null && (!Number.isInteger(orderIdNum) || orderIdNum <= 0)) {
    return { ok: false, error: 'Invalid buyer order selection.' };
  }
  if (buyerIdNum !== null && (!Number.isInteger(buyerIdNum) || buyerIdNum <= 0)) {
    return { ok: false, error: 'Invalid buyer selection.' };
  }

  let orderRow: typeof orders.$inferSelect | null = null;
  if (orderIdNum !== null) {
    const found = await db.select().from(orders).where(eq(orders.id, orderIdNum)).limit(1);
    if (!found.length) {
      return { ok: false, error: 'Selected buyer order was not found.' };
    }
    orderRow = found[0];
    if (buyerIdNum !== null && orderRow.buyerId !== buyerIdNum) {
      return { ok: false, error: 'Selected order does not belong to the chosen buyer.' };
    }
  }

  const resolvedBuyerId = orderRow ? orderRow.buyerId : buyerIdNum;
  if (resolvedBuyerId !== null) {
    const buyerFound = await db
      .select({ id: buyers.id })
      .from(buyers)
      .where(eq(buyers.id, resolvedBuyerId))
      .limit(1);
    if (!buyerFound.length) {
      return { ok: false, error: 'Selected buyer was not found.' };
    }
  }

  return {
    ok: true,
    buyerId: resolvedBuyerId,
    orderId: orderRow ? orderRow.id : null,
    orderRow,
  };
}

// Supplier Portal overview: ONLY Admin-confirmed & locked costing sheets (redacted of internal margins/overhead/commission/buyer FOB) + Supplier's own POs
app.get('/api/supplier-portal/overview', requireAuth, async (req: AuthRequest, res) => {
  const role = req.erpUser?.role ?? '';
  const isSupplier = role === 'Supplier';
  const isAdminPreview = role === 'Managing Director' || role === 'Purchase Manager';
  if (!isSupplier && !isAdminPreview) {
    res.status(403).json({ error: 'Access restricted to Supplier Portal accounts.' });
    return;
  }
  try {
    const scopedSupplier = getScopedSupplierId(req);
    const [confirmedRows, allOrders, allBuyers, allSuppliers, supplierPos, supplierJw] = await Promise.all([
      db
        .select()
        .from(costingSheets)
        .where(and(eq(costingSheets.status, 'Approved'), eq(costingSheets.isLocked, true)))
        .orderBy(desc(costingSheets.id)),
      db.select().from(orders),
      db
        .select({
          id: buyers.id,
          buyerCode: buyers.buyerCode,
          companyName: buyers.companyName,
        })
        .from(buyers),
      db
        .select({
          id: suppliers.id,
          supplierCode: suppliers.supplierCode,
          companyName: suppliers.companyName,
          category: suppliers.category,
          subCategories: suppliers.subCategories,
          city: suppliers.city,
        })
        .from(suppliers),
      isSupplier
        ? scopedSupplier === 'none'
          ? Promise.resolve([])
          : db
              .select()
              .from(purchaseOrders)
              .where(eq(purchaseOrders.supplierId, scopedSupplier as number))
              .orderBy(desc(purchaseOrders.id))
        : db.select().from(purchaseOrders).orderBy(desc(purchaseOrders.id)),
      isSupplier
        ? scopedSupplier === 'none'
          ? Promise.resolve([])
          : db
              .select()
              .from(jobWorkChallans)
              .where(eq(jobWorkChallans.supplierId, scopedSupplier as number))
              .orderBy(desc(jobWorkChallans.id))
        : db.select().from(jobWorkChallans).orderBy(desc(jobWorkChallans.id)),
    ]);

    const orderMap = new Map(allOrders.map((o) => [o.id, o]));
    const buyerMap = new Map(allBuyers.map((b) => [b.id, b]));
    const supplierMap = new Map(allSuppliers.map((s) => [s.id, { ...s, subCategories: parseSubCategories(s.subCategories) }]));

    // Redact all internal factory profitability fields (margin, O/H, commission, rej+sample, selling price, buyer FOB).
    const confirmedCostings = confirmedRows.map((r) => {
      const ord = r.orderId ? orderMap.get(r.orderId) : undefined;
      const resolvedBuyerId = r.buyerId ?? ord?.buyerId ?? null;
      const buyer = resolvedBuyerId ? buyerMap.get(resolvedBuyerId) : undefined;
      const tpl = parseCostingTemplateJson(r.templateJson);
      const calc = tpl ? computeCostingTemplate(tpl) : null;
      const fabricItems = tpl ? [] : safeJsonParse<Array<Record<string, unknown>>>(r.fabricItemsJson, []);
      const trimsItems = tpl ? [] : safeJsonParse<Array<Record<string, unknown>>>(r.trimsItemsJson, []);
      const printingItems = safeJsonParse<Array<Record<string, unknown>>>(r.printingItemsJson, []);
      const manufacturingItems = tpl ? [] : safeJsonParse<Array<Record<string, unknown>>>(r.manufacturingItemsJson, []);

      return {
        id: r.id,
        buyerId: resolvedBuyerId,
        buyerName: buyer?.companyName ?? '—',
        buyerCode: buyer?.buyerCode ?? '',
        orderId: r.orderId,
        orderNo: ord?.orderNo ?? '',
        buyerPoNumber: ord?.buyerPoNumber ?? '',
        styleNumber: r.styleNumber,
        versionNo: r.versionNo,
        currency: 'INR',
        orderQty: r.orderQty,
        description: tpl?.description ?? ord?.description ?? '',
        sizeRange: tpl?.sizeRange ?? ord?.sizeRatio ?? '',
        costingDate: tpl?.sheetDate ?? '',
        // Production material specs & rate caps only
        fabricTotalPerPc: Number((calc ? calc.fabTotal : r.fabricTotal).toFixed(2)),
        trimsTotalPerPc: Number((calc ? calc.trimsTotal : r.trimsTotal).toFixed(2)),
        printingTotalPerPc: Number(r.printingTotal.toFixed(2)),
        cmtTotalPerPc: Number((calc ? calc.cmtTotal : r.manufacturingTotal).toFixed(2)),
        productionBudgetCapInr: Number(
          (
            (calc
              ? calc.fabTotal + calc.trimsTotal + calc.cmtTotal + r.printingTotal
              : r.fabricTotal + r.trimsTotal + r.manufacturingTotal + r.printingTotal) *
            Math.max(r.orderQty, 1)
          ).toFixed(0),
        ),
        totalWeightKgs: calc ? calc.wtKgsTotal : 0,
        topWeightKgs: calc ? calc.wtKgsTop : 0,
        bottomWeightKgs: calc ? calc.wtKgsBottom : 0,
        topConsumptionGms: calc ? calc.topConsumption : 0,
        bottomConsumptionGms: calc ? calc.bottomConsumption : 0,
        topFabricCostPerKg: calc ? calc.topFabCost : 0,
        bottomFabricCostPerKg: calc ? calc.bottomFabCost : 0,
        gsmTop: tpl?.topGsm ?? ord?.gsm ?? 0,
        gsmBottom: tpl?.bottomGsm ?? 0,
        fabricSpec: tpl
          ? {
              yarnTitle: tpl.yarnLabel ?? '',
              topLossPct: tpl.topLossPct,
              bottomLossPct: tpl.bottomLossPct,
              processes: [
                { label: tpl.yarnLabel || 'Yarn', top: tpl.yarnTop, bottom: tpl.yarnBottom },
                ...tpl.processRows.map((p) => ({
                  label: p.label,
                  top: p.top,
                  bottom: p.bottom,
                })),
              ],
              yarnBlends: tpl.yarnBlend.map((b) => ({
                yarn: b.count,
                pct: b.pct,
                rate: b.rate,
              })),
              qtyPcsTop: tpl.qtyTop,
              qtyPcsBottom: tpl.qtyBottom,
              excessPctTop: tpl.excessTopPct,
              excessPctBottom: tpl.excessBottomPct,
            }
          : null,
        fabricItems,
        trimsItems,
        printingItems,
        manufacturingItems,
        trimsRows: tpl ? tpl.trimsRows.map((t) => ({ label: t.label, amount: t.rate })) : [],
        cmtRows: tpl ? tpl.cmtRows.map((c) => ({ label: c.label, top: c.top, bottom: c.bottom })) : [],
        cadImageName: r.cadImageName,
        cadImageDataUrl: r.cadImageDataUrl,
        cadImage2Name: r.cadImage2Name,
        cadImage2DataUrl: r.cadImage2DataUrl,
        cadImage3Name: r.cadImage3Name,
        cadImage3DataUrl: r.cadImage3DataUrl,
        techpackName: r.techpackName,
        techpackDataUrl: r.techpackDataUrl,
        techpackAttachmentId: r.techpackAttachmentId,
        techpackSizeBytes: r.techpackSizeBytes,
        techpackMimeType: r.techpackMimeType,
        approvedBy: r.approvedBy,
        approvedAt: r.approvedAt,
        notes: r.notes,
      };
    });

    const formattedPos = supplierPos
      .filter(
        (po) =>
          po.status !== 'Pending Cost Approval' &&
          po.status !== 'Cost Rejected' &&
          po.costApprovalStatus !== 'Pending Approval' &&
          po.costApprovalStatus !== 'Rejected',
      )
      .map((po) => {
        const ord = po.orderId ? orderMap.get(po.orderId) : undefined;
        const buyer = ord ? buyerMap.get(ord.buyerId) : undefined;
        const sup = supplierMap.get(po.supplierId);
        return {
          id: po.id,
          poNumber: po.poNumber,
          poDate: po.createdAt ? new Date(po.createdAt).toISOString().slice(0, 10) : '',
          supplierId: po.supplierId,
          supplierName: sup?.companyName ?? '—',
          buyerId: buyer?.id ?? null,
          buyerCode: buyer?.buyerCode ?? '',
          buyerName: buyer?.companyName ?? '',
          orderId: po.orderId,
          orderNo: ord?.orderNo ?? '',
          buyerPoNumber: ord?.buyerPoNumber ?? '',
          styleNumber: ord?.styleNumber ?? '',
          category: po.category,
          deliveryDate: po.expectedDelivery || '',
          currency: po.currency,
          subtotal: po.subtotal,
          totalAmount: po.totalAmount,
          status: po.status,
          itemsJson: po.itemsJson,
          terms: po.notes || '',
        };
      });

    const formattedJobWork = supplierJw.map((j) => {
      const ord = j.orderId ? orderMap.get(j.orderId) : undefined;
      const buyer = ord ? buyerMap.get(ord.buyerId) : undefined;
      const sup = supplierMap.get(j.supplierId);
      return {
        id: j.id,
        challanNo: j.challanNo,
        challanDate: j.challanDate,
        supplierId: j.supplierId,
        supplierName: sup?.companyName ?? '—',
        buyerId: buyer?.id ?? null,
        buyerCode: buyer?.buyerCode ?? '',
        buyerName: buyer?.companyName ?? '',
        orderId: j.orderId,
        orderNo: ord?.orderNo ?? '',
        buyerPoNumber: ord?.buyerPoNumber ?? '',
        styleNumber: j.styleNumber || ord?.styleNumber || '',
        processName: j.processName,
        lotNumber: j.lotNumber,
        materialDesc: j.materialDesc,
        outwardWeightKg: j.outwardWeightKg,
        returnWeightKg: j.returnWeightKg,
        acceptedWeightKg: j.acceptedWeightKg,
        rejectedWeightKg: j.rejectedWeightKg,
        ratePerKg: j.ratePerKg,
        amount: j.amount,
        status: j.status,
        remarks: j.remarks,
      };
    });

    const linkedBuyerMap = new Map<number, { id: number; buyerCode: string; companyName: string }>();
    for (const c of confirmedCostings) {
      if (c.buyerId) {
        const b = buyerMap.get(c.buyerId);
        if (b) linkedBuyerMap.set(b.id, b);
      }
    }
    for (const p of formattedPos) {
      if (p.buyerId) {
        const b = buyerMap.get(p.buyerId);
        if (b) linkedBuyerMap.set(b.id, b);
      }
    }
    for (const j of formattedJobWork) {
      if (j.buyerId) {
        const b = buyerMap.get(j.buyerId);
        if (b) linkedBuyerMap.set(b.id, b);
      }
    }

    res.json({
      supplierProfile:
        isSupplier && typeof scopedSupplier === 'number'
          ? supplierMap.get(scopedSupplier) ?? null
          : null,
      linkedBuyers: Array.from(linkedBuyerMap.values()),
      confirmedCostings,
      purchaseOrders: formattedPos,
      jobWorkChallans: formattedJobWork,
    });
  } catch (err) {
    sendError(res, err, 'Failed to load Supplier Portal.');
  }
});

app.get('/api/costing', requireAuth, async (req: AuthRequest, res) => {
  if (denyBuyer(req, res)) return;
  try {
    const [rows, allPos, allFin, allOrders, allBuyers] = await Promise.all([
      db.select().from(costingSheets).orderBy(desc(costingSheets.id)),
      db.select().from(purchaseOrders),
      db.select().from(financeTransactions),
      db.select().from(orders),
      db
        .select({
          id: buyers.id,
          buyerCode: buyers.buyerCode,
          companyName: buyers.companyName,
          currency: buyers.currency,
        })
        .from(buyers),
    ]);

    const orderMap = new Map(allOrders.map((o) => [o.id, o]));
    const buyerMap = new Map(allBuyers.map((b) => [b.id, b]));

    const poSumByOrder = new Map<number, number>();
    for (const po of allPos) {
      if (!po.orderId || po.status === 'Cancelled') continue;
      const amt = toInr(po.subtotal > 0 ? po.subtotal : po.totalAmount, po.currency);
      poSumByOrder.set(po.orderId, (poSumByOrder.get(po.orderId) ?? 0) + amt);
    }
    const billSumByOrder = new Map<number, number>();
    for (const tx of allFin) {
      if (!tx.orderId || !isSupplierBillType(tx.entryType)) continue;
      const amt = toInr(tx.baseAmount > 0 ? tx.baseAmount : tx.totalAmount, tx.currency, tx.exchangeRate);
      billSumByOrder.set(tx.orderId, (billSumByOrder.get(tx.orderId) ?? 0) + amt);
    }

    const scopedBuyerIds = getScopedBuyerIds(req);
    const enrichedAll = rows.map((r) => {
      const ord = r.orderId ? orderMap.get(r.orderId) : undefined;
      const resolvedBuyerId = r.buyerId ?? ord?.buyerId ?? null;
      const buyer = resolvedBuyerId ? buyerMap.get(resolvedBuyerId) : undefined;
      const totalBudgetInr = Number((r.totalProductionCost * Math.max(r.orderQty, 1) * costingToInrFactor(r)).toFixed(0));
      const committedPoInr = r.orderId ? Number((poSumByOrder.get(r.orderId) ?? 0).toFixed(0)) : 0;
      const billedInr = r.orderId ? Number((billSumByOrder.get(r.orderId) ?? 0).toFixed(0)) : 0;
      return {
        ...r,
        buyerId: resolvedBuyerId,
        buyerName: buyer?.companyName ?? '',
        buyerCode: buyer?.buyerCode ?? '',
        orderNo: ord?.orderNo ?? '',
        buyerPoNumber: ord?.buyerPoNumber ?? '',
        orderStyleNumber: ord?.styleNumber ?? '',
        orderCurrency: ord?.currency ?? r.currency,
        orderUnitPrice: ord?.unitPrice ?? null,
        orderQtyLinked: ord?.orderQty ?? null,
        budgetUsage: {
          totalBudgetInr,
          committedPoInr,
          billedInr,
          remainingPoInr: Math.max(0, totalBudgetInr - committedPoInr),
          remainingBillInr: Math.max(0, totalBudgetInr - billedInr),
        },
      };
    });
    const enriched =
      scopedBuyerIds !== null
        ? enrichedAll.filter((r) => r.buyerId !== null && scopedBuyerIds.includes(r.buyerId))
        : enrichedAll;
    res.json(enriched);
  } catch (err) {
    sendError(res, err, 'Failed to fetch costing sheets.');
  }
});

app.post('/api/costing/extract-pdf', requireAuth, async (req: AuthRequest, res) => {
  if (!(await checkPermission(req, res, 'costing', 'canCreate'))) return;
  try {
    const { fileName, mimeType, fileDataBase64 } = req.body ?? {};
    const safeMime = String(mimeType ?? '').toLowerCase();
    const allowedMimes = new Set(['application/pdf', 'image/png', 'image/jpeg', 'image/webp']);
    if (!allowedMimes.has(safeMime)) {
      res.status(400).json({ error: 'Please upload a PDF, PNG, JPG, or WEBP costing sheet.' });
      return;
    }
    if (!fileDataBase64 || typeof fileDataBase64 !== 'string') {
      res.status(400).json({ error: 'Uploaded file content is missing.' });
      return;
    }
    const cleanBase64 = fileDataBase64.includes(',')
      ? fileDataBase64.split(',')[1]
      : fileDataBase64;
    if (cleanBase64.length > 14_000_000) {
      res.status(400).json({ error: 'File is too large. Please keep uploads under 10 MB.' });
      return;
    }

    const extracted = await extractCostingSheetWithGemini(cleanBase64, safeMime);

    // Try matching linked order by orderNo, buyerPoNumber, or styleNumber
    let matchedOrderId: number | null = null;
    const allOrders = await db.select().from(orders);
    const refNeedle = extracted.linkedOrderNo.trim().toLowerCase();
    const styleNeedle = extracted.styleNumber.trim().toLowerCase();
    const matchedOrder =
      (refNeedle
        ? allOrders.find(
            (o) =>
              o.orderNo.trim().toLowerCase() === refNeedle ||
              o.buyerPoNumber.trim().toLowerCase() === refNeedle,
          )
        : undefined) ??
      (styleNeedle
        ? allOrders.find((o) => o.styleNumber.trim().toLowerCase() === styleNeedle)
        : undefined);
    if (matchedOrder) {
      matchedOrderId = matchedOrder.id;
    }

    const [archived] = await db
      .insert(ocrDocuments)
      .values({
        fileName: String(fileName ?? 'costing-sheet.pdf').slice(0, 200),
        mimeType: safeMime,
        docType: 'Costing Sheet',
        fileDataBase64: cleanBase64,
        extractedJson: JSON.stringify(extracted),
        supplierName: extracted.buyerName || '',
        invoiceNumber: extracted.styleNumber || extracted.linkedOrderNo || '',
        invoiceDate: new Date().toISOString().slice(0, 10),
        totalAmount: Number(extracted.fobPrice || 0) * Number(extracted.orderQty || 0),
        currency: extracted.currency || 'INR',
        confidenceScore: Number(extracted.confidenceScore || 0),
        status: 'Pending Review',
        uploadedBy: req.erpUser?.fullName || req.erpUser?.email || 'User',
      })
      .returning({ id: ocrDocuments.id });

    await logActivity(
      req,
      'costing',
      'EXTRACT_PDF',
      'ocr_document',
      archived.id,
      `Costing Sheet: ${String(fileName ?? 'upload')}`,
    );

    res.json({
      extracted,
      matchedOrderId,
      ocrDocumentId: archived.id,
      fileName: String(fileName ?? 'costing-sheet.pdf'),
    });
  } catch (err) {
    sendError(res, err, 'Failed to extract costing sheet details.');
  }
});

app.post('/api/costing', requireAuth, async (req: AuthRequest, res) => {
  if (!(await checkPermission(req, res, 'costing', 'canCreate'))) return;
  try {
    const c = req.body ?? {};
    if (!c.styleNumber?.trim()) {
      res.status(400).json({ error: 'Style number is required.' });
      return;
    }
    const linkCheck = await resolveBuyerAndOrderForCosting(c.buyerId, c.orderId);
    if (!linkCheck.ok) {
      res.status(400).json({ error: linkCheck.error });
      return;
    }
    if (!canAccessBuyer(req, linkCheck.buyerId)) {
      res.status(403).json({ error: 'Access restricted: you can only create costing sheets for your assigned buyers.' });
      return;
    }
    const existingVersions = await db
      .select({ versionNo: costingSheets.versionNo })
      .from(costingSheets)
      .where(
        linkCheck.orderId
          ? eq(costingSheets.orderId, linkCheck.orderId)
          : eq(costingSheets.styleNumber, c.styleNumber.trim()),
      );
    const nextVersion =
      c.versionNo ||
      (existingVersions.length > 0
        ? Math.max(...existingVersions.map((v) => v.versionNo)) + 1
        : 1);

    const parsedTemplate = parseCostingTemplateJson(
      typeof c.templateJson === 'string' ? c.templateJson : c.templateJson ? JSON.stringify(c.templateJson) : '',
    );
    const syncedFromTpl = parsedTemplate ? templateToLegacyItems(parsedTemplate) : null;

    const fabricItems = syncedFromTpl ? syncedFromTpl.fabricItems : Array.isArray(c.fabricItems) ? c.fabricItems : [];
    const trimsItems = syncedFromTpl ? syncedFromTpl.trimsItems : Array.isArray(c.trimsItems) ? c.trimsItems : [];
    const printingItems = syncedFromTpl ? syncedFromTpl.printingItems : Array.isArray(c.printingItems) ? c.printingItems : [];
    const mfgItems = syncedFromTpl ? syncedFromTpl.manufacturingItems : Array.isArray(c.manufacturingItems) ? c.manufacturingItems : [];
    const otherItems = syncedFromTpl ? syncedFromTpl.otherCosts : Array.isArray(c.otherCosts) ? c.otherCosts : [];

    const fabricTotal = syncedFromTpl
      ? syncedFromTpl.calculated.fabTotal
      : fabricItems.reduce(
          (s: number, i: { consumption?: number; wastagePct?: number; rate?: number }) =>
            s + Number(i.consumption ?? 0) * (1 + Number(i.wastagePct ?? 0) / 100) * Number(i.rate ?? 0),
          0,
        );
    const trimsTotal = syncedFromTpl
      ? syncedFromTpl.calculated.trimsTotal
      : trimsItems.reduce(
          (s: number, i: { qty?: number; rate?: number }) => s + Number(i.qty ?? 1) * Number(i.rate ?? 0),
          0,
        );
    const printingTotal = printingItems.reduce(
      (s: number, i: { qty?: number; rate?: number }) => s + Number(i.qty ?? 1) * Number(i.rate ?? 0),
      0,
    );
    const mfgTotal = syncedFromTpl
      ? syncedFromTpl.calculated.cmtTotal
      : mfgItems.reduce(
          (s: number, i: { rate?: number }) => s + Number(i.rate ?? 0),
          0,
        );
    const otherTotal = otherItems.reduce(
      (s: number, i: { rate?: number }) => s + Number(i.rate ?? 0),
      0,
    );
    const totalProd = syncedFromTpl
      ? syncedFromTpl.calculated.baseTotal
      : fabricTotal + trimsTotal + printingTotal + mfgTotal + otherTotal;
    const marginPct = syncedFromTpl ? syncedFromTpl.profitMarginPct : Number(c.profitMarginPct ?? 18);
    const sellingPrice = syncedFromTpl ? syncedFromTpl.calculated.rateInr : totalProd * (1 + marginPct / 100);
    const orderQty = Number(c.orderQty ?? 1000);
    const fobPrice = syncedFromTpl
      ? syncedFromTpl.calculated.rateInr
      : Number(c.fobPrice) > 0
        ? Number(c.fobPrice)
        : sellingPrice;
    const serializedTemplateJson = parsedTemplate ? JSON.stringify(parsedTemplate) : '{}';

    const allowedCadMimes = ['application/pdf', 'image/png', 'image/jpeg', 'image/jpg', 'image/webp'];
    const cad1Check = validateAttachmentDataUrl(c.cadImageDataUrl, allowedCadMimes, 'CAD 1');
    if (!cad1Check.ok) {
      res.status(400).json({ error: cad1Check.error });
      return;
    }
    const cad2Check = validateAttachmentDataUrl(c.cadImage2DataUrl, allowedCadMimes, 'CAD 2');
    if (!cad2Check.ok) {
      res.status(400).json({ error: cad2Check.error });
      return;
    }
    const cad3Check = validateAttachmentDataUrl(c.cadImage3DataUrl, allowedCadMimes, 'CAD 3');
    if (!cad3Check.ok) {
      res.status(400).json({ error: cad3Check.error });
      return;
    }
    const cad4Check = validateAttachmentDataUrl(c.cadImage4DataUrl, allowedCadMimes, 'CAD 4');
    if (!cad4Check.ok) {
      res.status(400).json({ error: cad4Check.error });
      return;
    }
    const techCheck = validateAttachmentDataUrl(c.techpackDataUrl, allowedCadMimes, 'Techpack');
    if (!techCheck.ok) {
      res.status(400).json({ error: techCheck.error });
      return;
    }

    let linkedTechId: number | null = null;
    let linkedTechName = '';
    let linkedTechSize = 0;
    let linkedTechMime = '';
    if (c.techpackAttachmentId) {
      const candidateId = Number(c.techpackAttachmentId);
      if (Number.isInteger(candidateId) && candidateId > 0) {
        const [att] = await db
          .select()
          .from(costingAttachments)
          .where(and(eq(costingAttachments.id, candidateId), eq(costingAttachments.isComplete, true)))
          .limit(1);
        if (!att) {
          res.status(400).json({ error: 'Uploaded techpack attachment not found or incomplete.' });
          return;
        }
        linkedTechId = att.id;
        linkedTechName = att.fileName;
        linkedTechSize = att.fileSize;
        linkedTechMime = att.mimeType;
      }
    }

    const inserted = await db
      .insert(costingSheets)
      .values({
        buyerId: linkCheck.buyerId,
        orderId: linkCheck.orderId,
        styleNumber: c.styleNumber.trim(),
        versionNo: nextVersion,
        currency: String(c.currency ?? 'INR'),
        orderQty,
        fabricItemsJson: JSON.stringify(fabricItems),
        trimsItemsJson: JSON.stringify(trimsItems),
        printingItemsJson: JSON.stringify(printingItems),
        manufacturingItemsJson: JSON.stringify(mfgItems),
        otherCostsJson: JSON.stringify(otherItems),
        fabricTotal: Number(fabricTotal.toFixed(2)),
        trimsTotal: Number(trimsTotal.toFixed(2)),
        printingTotal: Number(printingTotal.toFixed(2)),
        manufacturingTotal: Number(mfgTotal.toFixed(2)),
        otherTotal: Number(otherTotal.toFixed(2)),
        totalProductionCost: Number(totalProd.toFixed(2)),
        costPerGarment: Number(totalProd.toFixed(2)),
        profitMarginPct: marginPct,
        sellingPrice: Number(sellingPrice.toFixed(2)),
        fobPrice: Number(fobPrice.toFixed(2)),
        orderTotalValue: Number((sellingPrice * orderQty).toFixed(2)),
        status:
          req.erpUser?.role === 'Managing Director' && String(c.status ?? 'Draft') === 'Approved'
            ? 'Approved'
            : 'Draft',
        isLocked:
          req.erpUser?.role === 'Managing Director' && String(c.status ?? 'Draft') === 'Approved',
        approvedBy:
          req.erpUser?.role === 'Managing Director' && String(c.status ?? 'Draft') === 'Approved'
            ? req.erpUser?.fullName || req.erpUser?.username || 'Admin'
            : '',
        approvedAt:
          req.erpUser?.role === 'Managing Director' && String(c.status ?? 'Draft') === 'Approved'
            ? new Date().toISOString().slice(0, 10)
            : '',
        cadImageName: cad1Check.value
          ? String(c.cadImageName ?? (cad1Check.value.startsWith('data:application/pdf') ? 'cad-1.pdf' : 'cad-1.png')).slice(0, 200)
          : '',
        cadImageDataUrl: cad1Check.value,
        cadImage2Name: cad2Check.value
          ? String(c.cadImage2Name ?? (cad2Check.value.startsWith('data:application/pdf') ? 'cad-2.pdf' : 'cad-2.png')).slice(0, 200)
          : '',
        cadImage2DataUrl: cad2Check.value,
        cadImage3Name: cad3Check.value
          ? String(c.cadImage3Name ?? (cad3Check.value.startsWith('data:application/pdf') ? 'cad-3.pdf' : 'cad-3.png')).slice(0, 200)
          : '',
        cadImage3DataUrl: cad3Check.value,
        cadImage4Name: cad4Check.value
          ? String(c.cadImage4Name ?? (cad4Check.value.startsWith('data:application/pdf') ? 'cad-4.pdf' : 'cad-4.png')).slice(0, 200)
          : '',
        cadImage4DataUrl: cad4Check.value,
        buyerTargetPrice: Number(c.buyerTargetPrice ?? 0) || 0,
        negotiationComments: String(c.negotiationComments ?? ''),
        revisionReason: String(c.revisionReason ?? ''),
        techpackName: linkedTechId
          ? linkedTechName
          : techCheck.value
            ? String(c.techpackName ?? 'techpack.pdf').slice(0, 200)
            : '',
        techpackDataUrl: linkedTechId ? '' : techCheck.value,
        techpackAttachmentId: linkedTechId,
        techpackSizeBytes: linkedTechId ? linkedTechSize : 0,
        techpackMimeType: linkedTechId ? linkedTechMime : '',
        notes: String(c.notes ?? ''),
        templateJson: serializedTemplateJson,
      })
      .returning();

    if (linkedTechId) {
      await db
        .update(costingAttachments)
        .set({ costingId: inserted[0].id })
        .where(eq(costingAttachments.id, linkedTechId));
    }

    // Update ONLY this specific buyer order's unit price — never common pricing or other orders.
    let updatedOrder: {
      id: number;
      orderNo: string;
      buyerId: number;
      currency: string;
      unitPrice: number;
    } | null = null;
    let budgetSyncStatus: 'synced' | 'frozen_protected' | 'skipped' = 'skipped';
    if (linkCheck.orderRow) {
      const nextUnitPrice = computeOrderUnitPriceFromCosting({
        orderCurrency: linkCheck.orderRow.currency,
        sheetCurrency: String(c.currency ?? 'INR'),
        sellingPrice: Number(sellingPrice.toFixed(2)),
        templateJson: serializedTemplateJson,
      });
      await db
        .update(orders)
        .set({ unitPrice: nextUnitPrice })
        .where(eq(orders.id, linkCheck.orderRow.id));
      budgetSyncStatus = await syncDraftBudgetFromCosting(
        linkCheck.orderRow.id,
        inserted[0],
        req.erpUser?.email ?? '',
        true,
      );
      updatedOrder = {
        id: linkCheck.orderRow.id,
        orderNo: linkCheck.orderRow.orderNo,
        buyerId: linkCheck.orderRow.buyerId,
        currency: linkCheck.orderRow.currency,
        unitPrice: nextUnitPrice,
      };
    } else {
      budgetSyncStatus = await syncMatchingUnlinkedOrderBudgets(inserted[0], req.erpUser?.email ?? '');
    }

    await logActivity(
      req,
      'costing',
      'CREATE',
      'costing_sheet',
      inserted[0].id,
      `${c.styleNumber} Rev ${nextVersion}${updatedOrder ? ` → updated Order ${updatedOrder.orderNo} price to ${updatedOrder.currency} ${updatedOrder.unitPrice}` : ''}`,
    );
    res.status(201).json({ ...inserted[0], updatedOrder, budgetSyncStatus });
  } catch (err) {
    sendError(res, err, 'Failed to save costing sheet.');
  }
});

app.post('/api/costing/:id/approve', requireAuth, async (req: AuthRequest, res) => {
  if (!(await checkPermission(req, res, 'costing', 'canApprove'))) return;
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid costing sheet ID.' });
      return;
    }
    const [checkSheet] = await db.select({ buyerId: costingSheets.buyerId, orderId: costingSheets.orderId }).from(costingSheets).where(eq(costingSheets.id, id)).limit(1);
    if (!checkSheet) {
      res.status(404).json({ error: 'Costing sheet not found.' });
      return;
    }
    if (!canAccessBuyer(req, checkSheet.buyerId) && !(checkSheet.orderId && (await canAccessOrder(req, checkSheet.orderId)))) {
      res.status(403).json({ error: 'Access restricted to your assigned buyers.' });
      return;
    }
    const updated = await db
      .update(costingSheets)
      .set({
        status: 'Approved',
        isLocked: true,
        approvedBy: req.erpUser?.fullName || req.erpUser?.username || req.erpUser?.email || 'Admin',
        approvedAt: new Date().toISOString().slice(0, 10),
      })
      .where(eq(costingSheets.id, id))
      .returning();
    if (!updated.length) {
      res.status(404).json({ error: 'Costing sheet not found.' });
      return;
    }
    const sheet = updated[0];
    let updatedOrder: {
      id: number;
      orderNo: string;
      buyerId: number;
      currency: string;
      unitPrice: number;
    } | null = null;
    let budgetSyncStatus: 'synced' | 'frozen_protected' | 'skipped' = 'skipped';
    if (sheet.orderId) {
      const [ord] = await db.select().from(orders).where(eq(orders.id, sheet.orderId)).limit(1);
      if (ord) {
        const nextUnitPrice = computeOrderUnitPriceFromCosting({
          orderCurrency: ord.currency,
          sheetCurrency: sheet.currency,
          sellingPrice: sheet.sellingPrice,
          templateJson: sheet.templateJson,
        });
        await db.update(orders).set({ unitPrice: nextUnitPrice }).where(eq(orders.id, ord.id));
        if (sheet.buyerId !== ord.buyerId) {
          await db.update(costingSheets).set({ buyerId: ord.buyerId }).where(eq(costingSheets.id, id));
          sheet.buyerId = ord.buyerId;
        }
        budgetSyncStatus = await syncDraftBudgetFromCosting(
          ord.id,
          sheet,
          req.erpUser?.email ?? '',
          true,
        );
        updatedOrder = {
          id: ord.id,
          orderNo: ord.orderNo,
          buyerId: ord.buyerId,
          currency: ord.currency,
          unitPrice: nextUnitPrice,
        };
      }
    } else {
      budgetSyncStatus = await syncMatchingUnlinkedOrderBudgets(sheet, req.erpUser?.email ?? '');
    }
    await logActivity(
      req,
      'costing',
      'APPROVE_LOCK',
      'costing_sheet',
      id,
      `Admin confirmed & locked ${sheet.styleNumber} Rev ${sheet.versionNo}${updatedOrder ? ` (Order ${updatedOrder.orderNo} set to ${updatedOrder.currency} ${updatedOrder.unitPrice})` : ''} — published to Supplier Portal`,
    );
    res.json({ ...sheet, updatedOrder, budgetSyncStatus });
  } catch (err) {
    sendError(res, err, 'Failed to approve costing sheet.');
  }
});

// Admin-only unlock of a fixed costing sheet
app.post('/api/costing/:id/unlock', requireAuth, async (req: AuthRequest, res) => {
  if (req.erpUser?.role !== 'Managing Director') {
    res.status(403).json({ error: 'Only the Admin (Managing Director) can unlock a fixed costing sheet.' });
    return;
  }
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid costing sheet ID.' });
      return;
    }
    const updated = await db
      .update(costingSheets)
      .set({ status: 'Draft', isLocked: false })
      .where(eq(costingSheets.id, id))
      .returning();
    if (!updated.length) {
      res.status(404).json({ error: 'Costing sheet not found.' });
      return;
    }
    await logActivity(req, 'costing', 'UNLOCK', 'costing_sheet', id, `Unlocked costing sheet ${updated[0].styleNumber} Rev ${updated[0].versionNo}`);
    res.json(updated[0]);
  } catch (err) {
    sendError(res, err, 'Failed to unlock costing sheet.');
  }
});

app.put('/api/costing/:id', requireAuth, async (req: AuthRequest, res) => {
  if (!(await checkPermission(req, res, 'costing', 'canEdit'))) return;
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid costing sheet ID.' });
      return;
    }
    const existingRows = await db.select().from(costingSheets).where(eq(costingSheets.id, id)).limit(1);
    const existingSheet = existingRows[0];
    if (!existingSheet) {
      res.status(404).json({ error: 'Costing sheet not found.' });
      return;
    }
    if (!canAccessBuyer(req, existingSheet.buyerId) && !(existingSheet.orderId && (await canAccessOrder(req, existingSheet.orderId)))) {
      res.status(403).json({ error: 'Access restricted to your assigned buyers.' });
      return;
    }
    if ((existingSheet.isLocked || existingSheet.status === 'Approved') && req.erpUser?.role !== 'Managing Director') {
      res.status(403).json({
        error: 'This costing sheet is Fixed & Locked. Only Admin can unlock or edit it.',
      });
      return;
    }

    const c = req.body ?? {};
    if (!c.styleNumber?.trim()) {
      res.status(400).json({ error: 'Style number is required.' });
      return;
    }
    const linkCheck = await resolveBuyerAndOrderForCosting(
      c.buyerId !== undefined ? c.buyerId : existingSheet.buyerId,
      c.orderId !== undefined ? c.orderId : existingSheet.orderId,
    );
    if (!linkCheck.ok) {
      res.status(400).json({ error: linkCheck.error });
      return;
    }
    const allowedCadMimes = ['application/pdf', 'image/png', 'image/jpeg', 'image/jpg', 'image/webp'];
    const cad1Check = c.cadImageDataUrl !== undefined
      ? validateAttachmentDataUrl(c.cadImageDataUrl, allowedCadMimes, 'CAD 1')
      : { ok: true as const, value: existingSheet.cadImageDataUrl };
    if (!cad1Check.ok) {
      res.status(400).json({ error: cad1Check.error });
      return;
    }
    const cad2Check = c.cadImage2DataUrl !== undefined
      ? validateAttachmentDataUrl(c.cadImage2DataUrl, allowedCadMimes, 'CAD 2')
      : { ok: true as const, value: existingSheet.cadImage2DataUrl };
    if (!cad2Check.ok) {
      res.status(400).json({ error: cad2Check.error });
      return;
    }
    const cad3Check = c.cadImage3DataUrl !== undefined
      ? validateAttachmentDataUrl(c.cadImage3DataUrl, allowedCadMimes, 'CAD 3')
      : { ok: true as const, value: existingSheet.cadImage3DataUrl };
    if (!cad3Check.ok) {
      res.status(400).json({ error: cad3Check.error });
      return;
    }
    const cad4Check = c.cadImage4DataUrl !== undefined
      ? validateAttachmentDataUrl(c.cadImage4DataUrl, allowedCadMimes, 'CAD 4')
      : { ok: true as const, value: existingSheet.cadImage4DataUrl };
    if (!cad4Check.ok) {
      res.status(400).json({ error: cad4Check.error });
      return;
    }
    const techCheck = c.techpackDataUrl !== undefined
      ? validateAttachmentDataUrl(c.techpackDataUrl, allowedCadMimes, 'Techpack')
      : { ok: true as const, value: existingSheet.techpackDataUrl };
    if (!techCheck.ok) {
      res.status(400).json({ error: techCheck.error });
      return;
    }

    let linkedTechId: number | null = existingSheet.techpackAttachmentId ?? null;
    let linkedTechName = existingSheet.techpackName;
    let linkedTechSize = existingSheet.techpackSizeBytes ?? 0;
    let linkedTechMime = existingSheet.techpackMimeType ?? '';
    let replacedOldAttId: number | null = null;

    if (c.techpackAttachmentId !== undefined) {
      if (c.techpackAttachmentId === null || c.techpackAttachmentId === '' || c.techpackAttachmentId === 0) {
        if (existingSheet.techpackAttachmentId) {
          replacedOldAttId = existingSheet.techpackAttachmentId;
        }
        linkedTechId = null;
        linkedTechSize = 0;
        linkedTechMime = '';
        linkedTechName = techCheck.value ? String(c.techpackName ?? 'techpack.pdf').slice(0, 200) : '';
      } else {
        const candidateId = Number(c.techpackAttachmentId);
        if (!Number.isInteger(candidateId) || candidateId <= 0) {
          res.status(400).json({ error: 'Invalid techpack attachment ID.' });
          return;
        }
        if (candidateId !== existingSheet.techpackAttachmentId) {
          const [att] = await db
            .select()
            .from(costingAttachments)
            .where(and(eq(costingAttachments.id, candidateId), eq(costingAttachments.isComplete, true)))
            .limit(1);
          if (!att) {
            res.status(400).json({ error: 'Uploaded techpack attachment not found or incomplete.' });
            return;
          }
          if (existingSheet.techpackAttachmentId) {
            replacedOldAttId = existingSheet.techpackAttachmentId;
          }
          linkedTechId = att.id;
          linkedTechName = att.fileName;
          linkedTechSize = att.fileSize;
          linkedTechMime = att.mimeType;
        }
      }
    }

    const rawTplInput =
      c.templateJson !== undefined
        ? typeof c.templateJson === 'string'
          ? c.templateJson
          : c.templateJson
            ? JSON.stringify(c.templateJson)
            : ''
        : existingSheet.templateJson;
    const parsedTemplate = parseCostingTemplateJson(rawTplInput);
    const syncedFromTpl = parsedTemplate ? templateToLegacyItems(parsedTemplate) : null;

    const fabricItems = syncedFromTpl ? syncedFromTpl.fabricItems : Array.isArray(c.fabricItems) ? c.fabricItems : [];
    const trimsItems = syncedFromTpl ? syncedFromTpl.trimsItems : Array.isArray(c.trimsItems) ? c.trimsItems : [];
    const printingItems = syncedFromTpl ? syncedFromTpl.printingItems : Array.isArray(c.printingItems) ? c.printingItems : [];
    const mfgItems = syncedFromTpl ? syncedFromTpl.manufacturingItems : Array.isArray(c.manufacturingItems) ? c.manufacturingItems : [];
    const otherItems = syncedFromTpl ? syncedFromTpl.otherCosts : Array.isArray(c.otherCosts) ? c.otherCosts : [];

    const fabricTotal = syncedFromTpl
      ? syncedFromTpl.calculated.fabTotal
      : fabricItems.reduce(
          (s: number, i: { consumption?: number; wastagePct?: number; rate?: number }) =>
            s + Number(i.consumption ?? 0) * (1 + Number(i.wastagePct ?? 0) / 100) * Number(i.rate ?? 0),
          0,
        );
    const trimsTotal = syncedFromTpl
      ? syncedFromTpl.calculated.trimsTotal
      : trimsItems.reduce(
          (s: number, i: { qty?: number; rate?: number }) => s + Number(i.qty ?? 1) * Number(i.rate ?? 0),
          0,
        );
    const printingTotal = printingItems.reduce(
      (s: number, i: { qty?: number; rate?: number }) => s + Number(i.qty ?? 1) * Number(i.rate ?? 0),
      0,
    );
    const mfgTotal = syncedFromTpl
      ? syncedFromTpl.calculated.cmtTotal
      : mfgItems.reduce(
          (s: number, i: { rate?: number }) => s + Number(i.rate ?? 0),
          0,
        );
    const otherTotal = otherItems.reduce(
      (s: number, i: { rate?: number }) => s + Number(i.rate ?? 0),
      0,
    );
    const totalProd = syncedFromTpl
      ? syncedFromTpl.calculated.baseTotal
      : fabricTotal + trimsTotal + printingTotal + mfgTotal + otherTotal;
    const marginPct = syncedFromTpl ? syncedFromTpl.profitMarginPct : Number(c.profitMarginPct ?? 18);
    const sellingPrice = syncedFromTpl ? syncedFromTpl.calculated.rateInr : totalProd * (1 + marginPct / 100);
    const orderQty = Number(c.orderQty ?? 1000);
    const fobPrice = syncedFromTpl
      ? syncedFromTpl.calculated.rateInr
      : Number(c.fobPrice) > 0
        ? Number(c.fobPrice)
        : sellingPrice;
    const serializedTemplateJson = parsedTemplate ? JSON.stringify(parsedTemplate) : '{}';

    const updated = await db
      .update(costingSheets)
      .set({
        buyerId: linkCheck.buyerId,
        orderId: linkCheck.orderId,
        styleNumber: c.styleNumber.trim(),
        currency: String(c.currency ?? 'INR'),
        orderQty,
        fabricItemsJson: JSON.stringify(fabricItems),
        trimsItemsJson: JSON.stringify(trimsItems),
        printingItemsJson: JSON.stringify(printingItems),
        manufacturingItemsJson: JSON.stringify(mfgItems),
        otherCostsJson: JSON.stringify(otherItems),
        fabricTotal: Number(fabricTotal.toFixed(2)),
        trimsTotal: Number(trimsTotal.toFixed(2)),
        printingTotal: Number(printingTotal.toFixed(2)),
        manufacturingTotal: Number(mfgTotal.toFixed(2)),
        otherTotal: Number(otherTotal.toFixed(2)),
        totalProductionCost: Number(totalProd.toFixed(2)),
        costPerGarment: Number(totalProd.toFixed(2)),
        profitMarginPct: marginPct,
        sellingPrice: Number(sellingPrice.toFixed(2)),
        fobPrice: Number(fobPrice.toFixed(2)),
        orderTotalValue: Number((sellingPrice * orderQty).toFixed(2)),
        cadImageName: cad1Check.value
          ? String(c.cadImageName ?? existingSheet.cadImageName ?? (cad1Check.value.startsWith('data:application/pdf') ? 'cad-1.pdf' : 'cad-1.png')).slice(0, 200)
          : '',
        cadImageDataUrl: cad1Check.value,
        cadImage2Name: cad2Check.value
          ? String(c.cadImage2Name ?? existingSheet.cadImage2Name ?? (cad2Check.value.startsWith('data:application/pdf') ? 'cad-2.pdf' : 'cad-2.png')).slice(0, 200)
          : '',
        cadImage2DataUrl: cad2Check.value,
        cadImage3Name: cad3Check.value
          ? String(c.cadImage3Name ?? existingSheet.cadImage3Name ?? (cad3Check.value.startsWith('data:application/pdf') ? 'cad-3.pdf' : 'cad-3.png')).slice(0, 200)
          : '',
        cadImage3DataUrl: cad3Check.value,
        cadImage4Name: cad4Check.value
          ? String(c.cadImage4Name ?? existingSheet.cadImage4Name ?? (cad4Check.value.startsWith('data:application/pdf') ? 'cad-4.pdf' : 'cad-4.png')).slice(0, 200)
          : '',
        cadImage4DataUrl: cad4Check.value,
        buyerTargetPrice: c.buyerTargetPrice !== undefined ? Number(c.buyerTargetPrice ?? 0) || 0 : existingSheet.buyerTargetPrice,
        negotiationComments: c.negotiationComments !== undefined ? String(c.negotiationComments ?? '') : existingSheet.negotiationComments,
        revisionReason: c.revisionReason !== undefined ? String(c.revisionReason ?? '') : existingSheet.revisionReason,
        techpackName: linkedTechId
          ? linkedTechName
          : techCheck.value
            ? String(c.techpackName ?? existingSheet.techpackName ?? 'techpack.pdf').slice(0, 200)
            : '',
        techpackDataUrl: linkedTechId ? '' : techCheck.value,
        techpackAttachmentId: linkedTechId,
        techpackSizeBytes: linkedTechId ? linkedTechSize : 0,
        techpackMimeType: linkedTechId ? linkedTechMime : '',
        notes: String(c.notes ?? ''),
        templateJson: serializedTemplateJson,
      })
      .where(eq(costingSheets.id, id))
      .returning();

    if (!updated.length) {
      res.status(404).json({ error: 'Costing sheet not found.' });
      return;
    }
    if (linkedTechId) {
      await db.update(costingAttachments).set({ costingId: id }).where(eq(costingAttachments.id, linkedTechId));
    }
    if (replacedOldAttId) {
      await db.delete(costingAttachments).where(eq(costingAttachments.id, replacedOldAttId));
    }
    // Update ONLY this linked buyer order's unit price — never common pricing or other orders.
    let updatedOrder: {
      id: number;
      orderNo: string;
      buyerId: number;
      currency: string;
      unitPrice: number;
    } | null = null;
    let budgetSyncStatus: 'synced' | 'frozen_protected' | 'skipped' = 'skipped';
    if (linkCheck.orderRow) {
      const nextUnitPrice = computeOrderUnitPriceFromCosting({
        orderCurrency: linkCheck.orderRow.currency,
        sheetCurrency: String(c.currency ?? 'INR'),
        sellingPrice: Number(sellingPrice.toFixed(2)),
        templateJson: serializedTemplateJson,
      });
      await db
        .update(orders)
        .set({ unitPrice: nextUnitPrice })
        .where(eq(orders.id, linkCheck.orderRow.id));
      budgetSyncStatus = await syncDraftBudgetFromCosting(
        linkCheck.orderRow.id,
        updated[0],
        req.erpUser?.email ?? '',
        true,
      );
      updatedOrder = {
        id: linkCheck.orderRow.id,
        orderNo: linkCheck.orderRow.orderNo,
        buyerId: linkCheck.orderRow.buyerId,
        currency: linkCheck.orderRow.currency,
        unitPrice: nextUnitPrice,
      };
    } else {
      budgetSyncStatus = await syncMatchingUnlinkedOrderBudgets(updated[0], req.erpUser?.email ?? '');
    }

    await logActivity(
      req,
      'costing',
      'UPDATE',
      'costing_sheet',
      id,
      `${updated[0].styleNumber} Rev ${updated[0].versionNo}${updatedOrder ? ` → updated Order ${updatedOrder.orderNo} price to ${updatedOrder.currency} ${updatedOrder.unitPrice}` : ''}`,
    );
    res.json({ ...updated[0], updatedOrder, budgetSyncStatus });
  } catch (err) {
    sendError(res, err, 'Failed to update costing sheet.');
  }
});

app.delete('/api/costing/:id', requireAuth, async (req: AuthRequest, res) => {
  if (!(await checkPermission(req, res, 'costing', 'canDelete'))) return;
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid costing sheet ID.' });
      return;
    }
    const [delCheck] = await db.select({ buyerId: costingSheets.buyerId, orderId: costingSheets.orderId }).from(costingSheets).where(eq(costingSheets.id, id)).limit(1);
    if (!delCheck) {
      res.status(404).json({ error: 'Costing sheet not found.' });
      return;
    }
    if (!canAccessBuyer(req, delCheck.buyerId) && !(delCheck.orderId && (await canAccessOrder(req, delCheck.orderId)))) {
      res.status(403).json({ error: 'Access restricted to your assigned buyers.' });
      return;
    }
    const deleted = await db
      .delete(costingSheets)
      .where(eq(costingSheets.id, id))
      .returning({
        id: costingSheets.id,
        styleNumber: costingSheets.styleNumber,
        versionNo: costingSheets.versionNo,
        techpackAttachmentId: costingSheets.techpackAttachmentId,
      });
    if (!deleted.length) {
      res.status(404).json({ error: 'Costing sheet not found.' });
      return;
    }
    if (deleted[0].techpackAttachmentId) {
      await db.delete(costingAttachments).where(eq(costingAttachments.id, deleted[0].techpackAttachmentId));
    }
    await logActivity(req, 'costing', 'DELETE', 'costing_sheet', id, `Deleted ${deleted[0].styleNumber} Rev ${deleted[0].versionNo}`);
    res.json({ deleted: true });
  } catch (err) {
    sendError(res, err, 'Failed to delete costing sheet.');
  }
});

// ================= INVENTORY & STOCK LEDGER (TRANSACTIONAL) =================
app.get('/api/inventory', requireAuth, async (req: AuthRequest, res) => {
  if (denyBuyer(req, res)) return;
  try {
    const [items, txns, allSuppliers] = await Promise.all([
      db.select().from(inventoryItems).orderBy(desc(inventoryItems.id)),
      db.select().from(inventoryTransactions).orderBy(desc(inventoryTransactions.id)).limit(200),
      db.select().from(suppliers),
    ]);
    const supMap = new Map(allSuppliers.map((s) => [s.id, s.companyName]));
    res.json({
      items: items.map((i) => ({ ...i, supplierName: i.supplierId ? supMap.get(i.supplierId) ?? '—' : '—' })),
      transactions: txns,
    });
  } catch (err) {
    sendError(res, err, 'Failed to load inventory.');
  }
});

app.post('/api/inventory/items', requireAuth, async (req: AuthRequest, res) => {
  if (!(await checkPermission(req, res, 'inventory', 'canCreate'))) return;
  try {
    const it = req.body ?? {};
    if (!it.itemName?.trim()) {
      res.status(400).json({ error: 'Item name is required.' });
      return;
    }
    const itemCode = it.itemCode?.trim() || `ITM-${String(Date.now()).slice(-5)}`;
    const initialQty = Number(it.initialQty ?? 0);

    const created = await db.transaction(async (tx) => {
      const [item] = await tx
        .insert(inventoryItems)
        .values({
          itemCode,
          itemName: it.itemName.trim(),
          category: String(it.category ?? 'Raw Fabric'),
          subCategory: String(it.subCategory ?? 'Single Jersey'),
          supplierId: it.supplierId ? Number(it.supplierId) : null,
          composition: String(it.composition ?? ''),
          gsm: Number(it.gsm ?? 0),
          colour: String(it.colour ?? ''),
          lotNumber: String(it.lotNumber ?? ''),
          rollNumber: String(it.rollNumber ?? ''),
          unit: String(it.unit ?? 'kg'),
          unitRate: Number(it.unitRate ?? 0),
          minStockLevel: Number(it.minStockLevel ?? 0),
          reorderLevel: Number(it.reorderLevel ?? 0),
          receivedTotal: initialQty > 0 ? initialQty : 0,
          issuedTotal: 0,
          balanceQty: initialQty > 0 ? initialQty : 0,
          rejectedQty: 0,
          location: String(it.location ?? 'Main Store'),
        })
        .returning();

      if (initialQty > 0) {
        await tx.insert(inventoryTransactions).values({
          txnCode: `TXN-${Date.now()}-${Math.floor(Math.random() * 100)}`,
          txnDate: new Date().toISOString().slice(0, 10),
          itemId: item.id,
          itemCode: item.itemCode,
          supplierOrDept: 'Opening Stock',
          txnType: 'Inward',
          inwardQty: initialQty,
          outwardQty: 0,
          balanceAfter: initialQty,
          referenceDoc: it.referenceDoc || 'OPENING',
          userName: req.erpUser?.fullName || req.erpUser?.email || 'User',
          approvalStatus: 'Approved',
          notes: 'Initial opening balance registered via ledger.',
        });
      }
      return item;
    });

    await logActivity(req, 'inventory', 'CREATE', 'inventory_item', created.id, created.itemCode);
    res.status(201).json(created);
  } catch (err) {
    sendError(res, err, 'Failed to create inventory item.');
  }
});

app.put('/api/inventory/items/:id', requireAuth, async (req: AuthRequest, res) => {
  if (!(await checkPermission(req, res, 'inventory', 'canEdit'))) return;
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid inventory item ID.' });
      return;
    }
    const it = req.body ?? {};
    if (!it.itemName?.trim()) {
      res.status(400).json({ error: 'Item name is required.' });
      return;
    }
    const updated = await db
      .update(inventoryItems)
      .set({
        itemName: it.itemName.trim(),
        category: String(it.category ?? 'Raw Fabric'),
        subCategory: String(it.subCategory ?? 'Single Jersey'),
        supplierId: it.supplierId ? Number(it.supplierId) : null,
        composition: String(it.composition ?? ''),
        gsm: Number(it.gsm ?? 0),
        colour: String(it.colour ?? ''),
        lotNumber: String(it.lotNumber ?? ''),
        rollNumber: String(it.rollNumber ?? ''),
        unit: String(it.unit ?? 'kg'),
        unitRate: Number(it.unitRate ?? 0),
        minStockLevel: Number(it.minStockLevel ?? 0),
        reorderLevel: Number(it.reorderLevel ?? 0),
        location: String(it.location ?? 'Main Store'),
        updatedAt: new Date(),
      })
      .where(eq(inventoryItems.id, id))
      .returning();
    if (!updated.length) {
      res.status(404).json({ error: 'Inventory item not found.' });
      return;
    }
    await logActivity(req, 'inventory', 'UPDATE', 'inventory_item', id, updated[0].itemCode);
    res.json(updated[0]);
  } catch (err) {
    sendError(res, err, 'Failed to update inventory item.');
  }
});

app.delete('/api/inventory/items/:id', requireAuth, async (req: AuthRequest, res) => {
  if (!(await checkPermission(req, res, 'inventory', 'canDelete'))) return;
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid inventory item ID.' });
      return;
    }
    const [existing] = await db
      .select({ id: inventoryItems.id, itemCode: inventoryItems.itemCode, itemName: inventoryItems.itemName })
      .from(inventoryItems)
      .where(eq(inventoryItems.id, id))
      .limit(1);
    if (!existing) {
      res.status(404).json({ error: 'Inventory item not found.' });
      return;
    }
    const [txnRows] = await Promise.all([
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(inventoryTransactions)
        .where(eq(inventoryTransactions.itemId, id)),
    ]);
    const linkedTxns = Number(txnRows[0]?.count ?? 0);
    const force = req.query.force === 'true';

    if (linkedTxns > 0 && !force) {
      res.status(409).json({
        error: `Item "${existing.itemName}" (${existing.itemCode}) has ${linkedTxns} stock ledger transaction${linkedTxns === 1 ? '' : 's'}. Confirm if you want to remove those ledger records as well.`,
        linkedCounts: { transactions: linkedTxns },
        requiresForce: true,
      });
      return;
    }

    await db.transaction(async (tx) => {
      if (linkedTxns > 0) {
        await tx.delete(inventoryTransactions).where(eq(inventoryTransactions.itemId, id));
      }
      await tx.delete(inventoryItems).where(eq(inventoryItems.id, id));
    });

    await logActivity(req, 'inventory', 'DELETE', 'inventory_item', id, `Deleted ${existing.itemCode}`);
    res.json({ deleted: true, itemCode: existing.itemCode, removedLinkedCount: linkedTxns });
  } catch (err) {
    sendError(res, err, 'Unable to delete inventory item right now.');
  }
});

// Atomic stock movement ledger transaction (never overwrites balance directly)
app.post('/api/inventory/transactions', requireAuth, async (req: AuthRequest, res) => {
  if (!(await checkPermission(req, res, 'inventory', 'canCreate'))) return;
  try {
    const b = req.body ?? {};
    const itemId = Number(b.itemId);
    const txnType = String(b.txnType ?? 'Inward');
    const qty = Number(b.qty ?? 0);
    const allowNegativeOverride = Boolean(b.allowNegativeOverride);

    if (!itemId || qty <= 0) {
      res.status(400).json({ error: 'Valid item and positive quantity are required.' });
      return;
    }

    if (allowNegativeOverride) {
      const canApprove =
        req.erpUser?.role === 'Managing Director' ||
        req.erpUser?.role === 'General Manager' ||
        req.erpUser?.role === 'Fabric Manager';
      if (!canApprove) {
        res.status(403).json({
          error: 'Negative stock override requires Managing Director, General Manager, or Fabric Manager approval.',
        });
        return;
      }
    }

    const result = await db.transaction(async (tx) => {
      const [item] = await tx
        .select()
        .from(inventoryItems)
        .where(eq(inventoryItems.id, itemId))
        .limit(1);
      if (!item) throw new Error('ITEM_NOT_FOUND');

      const isInward = txnType === 'Inward' || txnType === 'Return';
      const inwardQty = isInward ? qty : 0;
      const outwardQty = isInward ? 0 : qty;
      const newBalance = Number((item.balanceQty + inwardQty - outwardQty).toFixed(3));

      if (newBalance < 0 && !allowNegativeOverride) {
        throw new Error(`INSUFFICIENT_STOCK:${item.balanceQty}:${item.unit}`);
      }

      const newReceived = item.receivedTotal + inwardQty;
      const newIssued = item.issuedTotal + (txnType === 'Issue' ? qty : 0);
      const newRejected = item.rejectedQty + (txnType === 'Rejection' ? qty : 0);

      await tx
        .update(inventoryItems)
        .set({
          receivedTotal: Number(newReceived.toFixed(3)),
          issuedTotal: Number(newIssued.toFixed(3)),
          rejectedQty: Number(newRejected.toFixed(3)),
          balanceQty: newBalance,
          updatedAt: new Date(),
        })
        .where(eq(inventoryItems.id, item.id));

      const [txn] = await tx
        .insert(inventoryTransactions)
        .values({
          txnCode: `TXN-${new Date().getFullYear()}-${String(Date.now()).slice(-6)}`,
          txnDate: b.txnDate || new Date().toISOString().slice(0, 10),
          itemId: item.id,
          itemCode: item.itemCode,
          orderId: b.orderId ? Number(b.orderId) : null,
          supplierOrDept: String(b.supplierOrDept ?? 'Main Store'),
          txnType,
          inwardQty,
          outwardQty,
          balanceAfter: newBalance,
          referenceDoc: String(b.referenceDoc ?? ''),
          userName: req.erpUser?.fullName || req.erpUser?.email || 'User',
          approvalStatus: allowNegativeOverride ? 'Approved' : 'Approved',
          allowNegativeOverride,
          notes: String(b.notes ?? ''),
        })
        .returning();

      return { txn, newBalance };
    });

    await logActivity(req, 'inventory', txnType.toUpperCase(), 'stock_txn', result.txn.txnCode, `Qty ${qty}`);
    res.status(201).json(result);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : '';
    if (msg === 'ITEM_NOT_FOUND') {
      res.status(404).json({ error: 'Inventory item not found.' });
      return;
    }
    if (msg.startsWith('INSUFFICIENT_STOCK:')) {
      const [, bal, unit] = msg.split(':');
      res.status(400).json({
        error: `Insufficient stock (${bal} ${unit} available). Negative stock requires authorised approval override.`,
      });
      return;
    }
    sendError(res, err, 'Failed to post inventory transaction.');
  }
});

// ================= TRIMS APPROVALS =================
async function enrichTrimRows(rows: Array<typeof trimsApprovals.$inferSelect>) {
  if (!rows.length) return [];
  const [allOrders, allBuyers, allSuppliers] = await Promise.all([
    db
      .select({
        id: orders.id,
        orderNo: orders.orderNo,
        styleNumber: orders.styleNumber,
        orderQty: orders.orderQty,
        buyerId: orders.buyerId,
      })
      .from(orders),
    db.select({ id: buyers.id, companyName: buyers.companyName }).from(buyers),
    db.select({ id: suppliers.id, companyName: suppliers.companyName }).from(suppliers),
  ]);
  const buyerMap = new Map(allBuyers.map((b) => [b.id, b.companyName]));
  const orderMap = new Map(allOrders.map((o) => [o.id, o]));
  const supplierMap = new Map(allSuppliers.map((s) => [s.id, s.companyName]));
  return rows.map((r) => {
    const ord = r.orderId ? orderMap.get(r.orderId) : undefined;
    const computedTotal =
      r.totalRequiredQty > 0
        ? r.totalRequiredQty
        : ord && r.qtyPerGarment > 0
          ? Number((ord.orderQty * r.qtyPerGarment).toFixed(2))
          : 0;
    return {
      ...r,
      orderNo: ord?.orderNo ?? '',
      orderStyleNumber: ord?.styleNumber ?? '',
      orderQty: ord?.orderQty ?? 0,
      buyerName: ord ? buyerMap.get(ord.buyerId) ?? '' : '',
      supplierName: r.supplierId ? supplierMap.get(r.supplierId) ?? '' : '',
      styleNumber: r.styleNumber || ord?.styleNumber || '',
      totalRequiredQty: computedTotal,
    };
  });
}

app.get('/api/trims-approvals', requireAuth, async (req: AuthRequest, res) => {
  if (denyBuyer(req, res)) return;
  try {
    const orderIdParam = req.query.orderId ? Number(req.query.orderId) : null;
    if (orderIdParam !== null && (!Number.isInteger(orderIdParam) || orderIdParam <= 0)) {
      res.status(400).json({ error: 'Invalid orderId filter.' });
      return;
    }
    const rows = orderIdParam
      ? await db.select().from(trimsApprovals).where(eq(trimsApprovals.orderId, orderIdParam)).orderBy(desc(trimsApprovals.id))
      : await db.select().from(trimsApprovals).orderBy(desc(trimsApprovals.id));
    res.json(await enrichTrimRows(rows));
  } catch (err) {
    sendError(res, err, 'Failed to fetch trims approvals.');
  }
});

app.post('/api/trims-approvals', requireAuth, async (req: AuthRequest, res) => {
  if (
    !(await checkAnyPermission(req, res, [
      { moduleKey: 'trims', action: 'canCreate' },
      { moduleKey: 'orders', action: 'canCreate' },
      { moduleKey: 'orders', action: 'canEdit' },
    ]))
  ) {
    return;
  }
  try {
    const t = req.body ?? {};
    const orderId = t.orderId ? Number(t.orderId) : null;
    if (orderId !== null && (!Number.isInteger(orderId) || orderId <= 0)) {
      res.status(400).json({ error: 'Invalid order ID.' });
      return;
    }
    const supplierId = t.supplierId ? Number(t.supplierId) : null;
    if (supplierId !== null && (!Number.isInteger(supplierId) || supplierId <= 0)) {
      res.status(400).json({ error: 'Invalid supplier ID.' });
      return;
    }

    let orderStyle = '';
    let orderQty = 0;
    if (orderId) {
      const [ord] = await db
        .select({ styleNumber: orders.styleNumber, orderQty: orders.orderQty })
        .from(orders)
        .where(eq(orders.id, orderId))
        .limit(1);
      if (ord) {
        orderStyle = ord.styleNumber;
        orderQty = ord.orderQty;
      }
    }

    const qtyPerGarment = Number.isFinite(Number(t.qtyPerGarment)) && Number(t.qtyPerGarment) >= 0 ? Number(t.qtyPerGarment) : 1;
    const explicitTotal = Number(t.totalRequiredQty ?? 0);
    const totalRequiredQty =
      Number.isFinite(explicitTotal) && explicitTotal > 0
        ? explicitTotal
        : orderQty > 0
          ? Number((orderQty * qtyPerGarment).toFixed(2))
          : 0;

    const itemName = String(t.itemName ?? '').trim() || String(t.trimType ?? 'Trim Item').trim();
    const inserted = await db
      .insert(trimsApprovals)
      .values({
        orderId,
        styleNumber: String(t.styleNumber ?? '').trim() || orderStyle,
        itemName,
        trimType: String(t.trimType ?? 'Main Label').trim() || 'Main Label',
        colourSpec: String(t.colourSpec ?? '').trim(),
        unit: String(t.unit ?? 'pcs').trim() || 'pcs',
        qtyPerGarment,
        totalRequiredQty,
        supplierId,
        sampleImageUrl: String(t.sampleImageUrl ?? ''),
        submissionDate: String(t.submissionDate ?? new Date().toISOString().slice(0, 10)),
        approvalDate: t.status === 'Approved' ? String(t.approvalDate || new Date().toISOString().slice(0, 10)) : String(t.approvalDate ?? ''),
        status: String(t.status ?? 'Pending'),
        comments: String(t.comments ?? ''),
      })
      .returning();
    await logActivity(req, 'trims', 'CREATE', 'trim_approval', inserted[0].id, inserted[0].itemName);
    const [enriched] = await enrichTrimRows(inserted);
    res.status(201).json(enriched);
  } catch (err) {
    sendError(res, err, 'Failed to save trim approval.');
  }
});

app.post('/api/trims-approvals/bulk', requireAuth, async (req: AuthRequest, res) => {
  if (
    !(await checkAnyPermission(req, res, [
      { moduleKey: 'trims', action: 'canCreate' },
      { moduleKey: 'orders', action: 'canCreate' },
      { moduleKey: 'orders', action: 'canEdit' },
    ]))
  ) {
    return;
  }
  try {
    const orderId = Number(req.body?.orderId ?? 0);
    const rawItems = Array.isArray(req.body?.items) ? req.body.items : [];
    if (!Number.isInteger(orderId) || orderId <= 0) {
      res.status(400).json({ error: 'Valid orderId is required.' });
      return;
    }
    if (!rawItems.length) {
      res.status(200).json([]);
      return;
    }
    const [ord] = await db
      .select({ id: orders.id, styleNumber: orders.styleNumber, orderQty: orders.orderQty })
      .from(orders)
      .where(eq(orders.id, orderId))
      .limit(1);
    if (!ord) {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }
    const existing = await db
      .select({ trimType: trimsApprovals.trimType, itemName: trimsApprovals.itemName })
      .from(trimsApprovals)
      .where(eq(trimsApprovals.orderId, orderId));
    const existingKeys = new Set(existing.map((e) => e.trimType.trim().toLowerCase()));
    const today = new Date().toISOString().slice(0, 10);

    const toInsert = rawItems
      .map((item: { trimType?: string; itemName?: string; colourSpec?: string; unit?: string; qtyPerGarment?: number; supplierId?: number | null; comments?: string }) => {
        const trimType = String(item?.trimType ?? '').trim();
        if (!trimType || existingKeys.has(trimType.toLowerCase())) return null;
        existingKeys.add(trimType.toLowerCase());
        const qtyPerGarment =
          Number.isFinite(Number(item?.qtyPerGarment)) && Number(item?.qtyPerGarment) >= 0
            ? Number(item?.qtyPerGarment)
            : 1;
        return {
          orderId,
          styleNumber: ord.styleNumber,
          itemName: String(item?.itemName ?? '').trim() || `${trimType} (${ord.styleNumber})`,
          trimType,
          colourSpec: String(item?.colourSpec ?? '').trim(),
          unit: String(item?.unit ?? 'pcs').trim() || 'pcs',
          qtyPerGarment,
          totalRequiredQty: Number((ord.orderQty * qtyPerGarment).toFixed(2)),
          supplierId: item?.supplierId && Number.isInteger(Number(item.supplierId)) ? Number(item.supplierId) : null,
          sampleImageUrl: '',
          submissionDate: today,
          approvalDate: '',
          status: 'Pending',
          comments: String(item?.comments ?? '').trim(),
        };
      })
      .filter((x: unknown): x is NonNullable<typeof x> => x !== null);

    if (!toInsert.length) {
      res.status(200).json([]);
      return;
    }
    const inserted = await db.insert(trimsApprovals).values(toInsert).returning();
    await logActivity(req, 'trims', 'BULK_CREATE', 'order', orderId, `Added ${inserted.length} trims`);
    res.status(201).json(await enrichTrimRows(inserted));
  } catch (err) {
    sendError(res, err, 'Failed to add trims to order.');
  }
});

app.put('/api/trims-approvals/:id', requireAuth, async (req: AuthRequest, res) => {
  if (
    !(await checkAnyPermission(req, res, [
      { moduleKey: 'trims', action: 'canEdit' },
      { moduleKey: 'orders', action: 'canEdit' },
    ]))
  ) {
    return;
  }
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid trim approval ID.' });
      return;
    }
    const t = req.body ?? {};
    const updatePayload: Record<string, unknown> = {
      updatedAt: new Date(),
    };
    if (t.itemName !== undefined) updatePayload.itemName = String(t.itemName).trim();
    if (t.trimType !== undefined) updatePayload.trimType = String(t.trimType).trim();
    if (t.styleNumber !== undefined) updatePayload.styleNumber = String(t.styleNumber).trim();
    if (t.colourSpec !== undefined) updatePayload.colourSpec = String(t.colourSpec).trim();
    if (t.unit !== undefined) updatePayload.unit = String(t.unit).trim() || 'pcs';
    if (t.qtyPerGarment !== undefined) {
      const q = Number(t.qtyPerGarment);
      updatePayload.qtyPerGarment = Number.isFinite(q) && q >= 0 ? q : 1;
    }
    if (t.totalRequiredQty !== undefined) {
      const tot = Number(t.totalRequiredQty);
      updatePayload.totalRequiredQty = Number.isFinite(tot) && tot >= 0 ? tot : 0;
    }
    if (t.orderId !== undefined) updatePayload.orderId = t.orderId ? Number(t.orderId) : null;
    if (t.supplierId !== undefined) updatePayload.supplierId = t.supplierId ? Number(t.supplierId) : null;
    if (t.sampleImageUrl !== undefined) updatePayload.sampleImageUrl = String(t.sampleImageUrl);
    if (t.submissionDate !== undefined) updatePayload.submissionDate = String(t.submissionDate);
    if (t.status !== undefined) {
      updatePayload.status = String(t.status);
      updatePayload.approvalDate =
        t.status === 'Approved' ? t.approvalDate || new Date().toISOString().slice(0, 10) : String(t.approvalDate ?? '');
    } else if (t.approvalDate !== undefined) {
      updatePayload.approvalDate = String(t.approvalDate);
    }
    if (t.comments !== undefined) updatePayload.comments = String(t.comments);

    const updated = await db
      .update(trimsApprovals)
      .set(updatePayload)
      .where(eq(trimsApprovals.id, id))
      .returning();
    if (!updated.length) {
      res.status(404).json({ error: 'Trim approval not found.' });
      return;
    }
    await logActivity(req, 'trims', 'UPDATE', 'trim_approval', id, updated[0].itemName);
    const [enriched] = await enrichTrimRows(updated);
    res.json(enriched);
  } catch (err) {
    sendError(res, err, 'Failed to update trim approval.');
  }
});

app.delete('/api/trims-approvals/:id', requireAuth, async (req: AuthRequest, res) => {
  if (
    !(await checkAnyPermission(req, res, [
      { moduleKey: 'trims', action: 'canDelete' },
      { moduleKey: 'orders', action: 'canDelete' },
    ]))
  ) {
    return;
  }
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid trim approval ID.' });
      return;
    }
    const deleted = await db
      .delete(trimsApprovals)
      .where(eq(trimsApprovals.id, id))
      .returning({ id: trimsApprovals.id, itemName: trimsApprovals.itemName });
    if (!deleted.length) {
      res.status(404).json({ error: 'Trim approval not found.' });
      return;
    }
    await logActivity(req, 'trims', 'DELETE', 'trim_approval', id, deleted[0].itemName);
    res.json({ deleted: true });
  } catch (err) {
    sendError(res, err, 'Failed to delete trim approval.');
  }
});

// ================= SAMPLES & MD SAMPLE APPROVALS =================
app.get('/api/samples', requireAuth, async (req: AuthRequest, res) => {
  if (denySupplier(req, res)) return;
  try {
    const allowedBuyers = getScopedBuyerIds(req);
    if (allowedBuyers !== null && allowedBuyers.length === 0) {
      res.json([]);
      return;
    }
    const queryBuyerId = req.query.buyerId ? Number(req.query.buyerId) : null;
    if (queryBuyerId && !canAccessBuyer(req, queryBuyerId)) {
      res.json([]);
      return;
    }

    const [rows, allBuyers, allOrders] = await Promise.all([
      queryBuyerId
        ? db.select().from(samples).where(eq(samples.buyerId, queryBuyerId)).orderBy(desc(samples.id))
        : allowedBuyers !== null
          ? db.select().from(samples).where(inArray(samples.buyerId, allowedBuyers)).orderBy(desc(samples.id))
          : db.select().from(samples).orderBy(desc(samples.id)),
      db
        .select({
          id: buyers.id,
          companyName: buyers.companyName,
          buyerCode: buyers.buyerCode,
          merchandiserName: buyers.merchandiserName,
        })
        .from(buyers),
      db
        .select({
          id: orders.id,
          orderNo: orders.orderNo,
          buyerPoNumber: orders.buyerPoNumber,
          styleNumber: orders.styleNumber,
        })
        .from(orders),
    ]);

    const bMap = new Map(allBuyers.map((b) => [b.id, b]));
    const oMap = new Map(allOrders.map((o) => [o.id, o]));
    res.json(
      rows.map((r) => {
        const buyer = bMap.get(r.buyerId);
        const ord = r.orderId ? oMap.get(r.orderId) : undefined;
        return {
          ...r,
          buyerName: buyer?.companyName ?? '—',
          buyerCode: buyer?.buyerCode ?? '',
          merchandiserName: buyer?.merchandiserName ?? '',
          orderNo: ord?.orderNo ?? '',
          buyerPoNumber: ord?.buyerPoNumber ?? '',
        };
      }),
    );
  } catch (err) {
    sendError(res, err, 'Failed to fetch samples.');
  }
});

app.post('/api/samples', requireAuth, async (req: AuthRequest, res) => {
  if (!(await checkPermission(req, res, 'sampling', 'canCreate'))) return;
  try {
    const s = req.body ?? {};
    const buyerId = Number(s.buyerId);
    if (!Number.isInteger(buyerId) || buyerId <= 0) {
      res.status(400).json({ error: 'Please select a buyer.' });
      return;
    }
    if (!canAccessBuyer(req, buyerId)) {
      res.status(403).json({ error: 'You do not have access to create samples for this buyer.' });
      return;
    }
    const orderId = s.orderId ? Number(s.orderId) : null;
    let styleNumber = String(s.styleNumber ?? '').trim();
    if (orderId) {
      const [ord] = await db
        .select({ id: orders.id, buyerId: orders.buyerId, styleNumber: orders.styleNumber })
        .from(orders)
        .where(eq(orders.id, orderId))
        .limit(1);
      if (!ord || ord.buyerId !== buyerId) {
        res.status(400).json({ error: 'Linked order does not belong to the selected buyer.' });
        return;
      }
      if (!styleNumber) styleNumber = ord.styleNumber;
    }
    if (!styleNumber) {
      res.status(400).json({ error: 'Style number is required.' });
      return;
    }

    const saveAsDraft = s.submitForMdApproval === false || s.mdApprovalStatus === 'Draft';
    const requester = req.erpUser?.fullName || req.erpUser?.username || req.erpUser?.email || 'User';
    const stamp = new Date().toISOString().slice(0, 16).replace('T', ' ');
    const mdApprovalStatus = saveAsDraft ? 'Draft' : 'Pending MD Approval';
    const approvalStatus = saveAsDraft ? 'Draft' : 'Pending MD Approval';

    const inserted = await db
      .insert(samples)
      .values({
        orderId,
        buyerId,
        styleNumber,
        colour: String(s.colour ?? '').trim(),
        sampleType: String(s.sampleType ?? 'Proto'),
        fabricStatus: String(s.fabricStatus ?? 'Pending'),
        trimsStatus: String(s.trimsStatus ?? 'Pending'),
        printingStatus: String(s.printingStatus ?? 'N/A'),
        sampleQty: Math.max(1, Number(s.sampleQty ?? 2)),
        submissionDate: String(s.submissionDate ?? ''),
        dueDate: String(s.dueDate ?? ''),
        buyerComments: String(s.buyerComments ?? ''),
        requestNotes: String(s.requestNotes ?? '').trim(),
        approvalStatus,
        mdApprovalStatus,
        mdRequestedBy: saveAsDraft ? '' : requester,
        mdRequestedAt: saveAsDraft ? '' : stamp,
        mdApprovedBy: '',
        mdApprovedAt: '',
        mdRemarks: '',
        revisionNo: Math.max(1, Number(s.revisionNo ?? 1)),
        finalApprovalDate: '',
        attachmentName: String(s.attachmentName ?? ''),
        attachmentDataUrl: String(s.attachmentDataUrl ?? ''),
      })
      .returning();

    if (inserted[0].orderId) {
      await safeSyncOrderTna(inserted[0].orderId);
    }
    await logActivity(
      req,
      'sampling',
      saveAsDraft ? 'CREATE_DRAFT' : 'SUBMIT_MD_APPROVAL',
      'sample',
      inserted[0].id,
      `${inserted[0].styleNumber} (${inserted[0].sampleType}) — ${mdApprovalStatus}`,
    );
    res.status(201).json(inserted[0]);
  } catch (err) {
    sendError(res, err, 'Failed to create sample entry.');
  }
});

app.put('/api/samples/:id', requireAuth, async (req: AuthRequest, res) => {
  if (!(await checkPermission(req, res, 'sampling', 'canEdit'))) return;
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid sample ID.' });
      return;
    }
    const [existing] = await db.select().from(samples).where(eq(samples.id, id)).limit(1);
    if (!existing) {
      res.status(404).json({ error: 'Sample not found.' });
      return;
    }
    if (!canAccessBuyer(req, existing.buyerId)) {
      res.status(403).json({ error: 'You do not have access to this buyer sample.' });
      return;
    }

    const s = req.body ?? {};
    const isMd = req.erpUser?.role === 'Managing Director';
    const nextBuyerId = s.buyerId !== undefined ? Number(s.buyerId) : existing.buyerId;
    if (!canAccessBuyer(req, nextBuyerId)) {
      res.status(403).json({ error: 'You do not have access to move this sample to another buyer.' });
      return;
    }

    const nextApprovalStatus = s.approvalStatus !== undefined ? String(s.approvalStatus) : existing.approvalStatus;
    const postMdStatuses = new Set(['In Progress', 'Submitted', 'Approved', 'Buyer Approved']);
    if (!isMd && existing.mdApprovalStatus !== 'MD Approved' && postMdStatuses.has(nextApprovalStatus)) {
      res.status(400).json({
        error: 'MD approval is required before making, submitting, or approving this sample. Please submit it for MD Approval first.',
      });
      return;
    }

    const updatePayload: Record<string, unknown> = {
      buyerId: nextBuyerId,
      fabricStatus: s.fabricStatus !== undefined ? String(s.fabricStatus) : existing.fabricStatus,
      trimsStatus: s.trimsStatus !== undefined ? String(s.trimsStatus) : existing.trimsStatus,
      printingStatus: s.printingStatus !== undefined ? String(s.printingStatus) : existing.printingStatus,
      approvalStatus: nextApprovalStatus,
      buyerComments: s.buyerComments !== undefined ? String(s.buyerComments) : existing.buyerComments,
      revisionNo: s.revisionNo !== undefined ? Math.max(1, Number(s.revisionNo)) : existing.revisionNo,
      submissionDate: s.submissionDate !== undefined ? String(s.submissionDate) : existing.submissionDate,
      finalApprovalDate:
        nextApprovalStatus === 'Approved' || nextApprovalStatus === 'Buyer Approved'
          ? String(s.finalApprovalDate || existing.finalApprovalDate || new Date().toISOString().slice(0, 10))
          : s.finalApprovalDate !== undefined
            ? String(s.finalApprovalDate)
            : existing.finalApprovalDate,
    };
    if (s.orderId !== undefined) updatePayload.orderId = s.orderId ? Number(s.orderId) : null;
    if (s.styleNumber !== undefined) updatePayload.styleNumber = String(s.styleNumber).trim();
    if (s.colour !== undefined) updatePayload.colour = String(s.colour).trim();
    if (s.requestNotes !== undefined) updatePayload.requestNotes = String(s.requestNotes).trim();
    if (s.sampleType !== undefined) updatePayload.sampleType = String(s.sampleType);
    if (s.sampleQty !== undefined) updatePayload.sampleQty = Math.max(1, Number(s.sampleQty));
    if (s.dueDate !== undefined) updatePayload.dueDate = String(s.dueDate);
    if (s.attachmentName !== undefined) updatePayload.attachmentName = String(s.attachmentName);
    if (s.attachmentDataUrl !== undefined) updatePayload.attachmentDataUrl = String(s.attachmentDataUrl);

    const updated = await db
      .update(samples)
      .set(updatePayload)
      .where(eq(samples.id, id))
      .returning();

    if (updated[0].orderId) {
      await safeSyncOrderTna(updated[0].orderId);
    }
    await logActivity(req, 'sampling', 'UPDATE', 'sample', id, `${updated[0].styleNumber} (${updated[0].sampleType})`);
    res.json(updated[0]);
  } catch (err) {
    sendError(res, err, 'Failed to update sample.');
  }
});

// Submit or re-submit a sample request for MD Approval
app.post('/api/samples/:id/submit-md', requireAuth, async (req: AuthRequest, res) => {
  if (!(await checkPermission(req, res, 'sampling', 'canEdit'))) return;
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid sample ID.' });
      return;
    }
    const [existing] = await db.select().from(samples).where(eq(samples.id, id)).limit(1);
    if (!existing) {
      res.status(404).json({ error: 'Sample not found.' });
      return;
    }
    if (!canAccessBuyer(req, existing.buyerId)) {
      res.status(403).json({ error: 'You do not have access to this buyer sample.' });
      return;
    }
    if (existing.mdApprovalStatus === 'MD Approved') {
      res.status(400).json({ error: 'This sample is already MD Approved.' });
      return;
    }

    const requester = req.erpUser?.fullName || req.erpUser?.username || req.erpUser?.email || 'User';
    const stamp = new Date().toISOString().slice(0, 16).replace('T', ' ');
    const nextNotes =
      req.body?.requestNotes !== undefined ? String(req.body.requestNotes).trim() : existing.requestNotes;
    const nextRev =
      existing.mdApprovalStatus === 'Revision Required' || existing.mdApprovalStatus === 'Rejected'
        ? existing.revisionNo + 1
        : existing.revisionNo;

    const [updated] = await db
      .update(samples)
      .set({
        mdApprovalStatus: 'Pending MD Approval',
        approvalStatus: 'Pending MD Approval',
        mdRequestedBy: requester,
        mdRequestedAt: stamp,
        requestNotes: nextNotes,
        revisionNo: nextRev,
      })
      .where(eq(samples.id, id))
      .returning();

    await logActivity(
      req,
      'sampling',
      'SUBMIT_MD_APPROVAL',
      'sample',
      id,
      `${existing.styleNumber} Rev ${nextRev} submitted for MD approval by ${requester}`,
    );
    res.json(updated);
  } catch (err) {
    sendError(res, err, 'Failed to submit sample for MD approval.');
  }
});

// Managing Director approval / revision / rejection for buyer sample requests
app.post('/api/samples/:id/md-approval', requireAuth, async (req: AuthRequest, res) => {
  if (req.erpUser?.role !== 'Managing Director') {
    res.status(403).json({
      error: 'Only the Managing Director (MD) can approve, request revision, or reject buyer sample requests.',
    });
    return;
  }
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid sample ID.' });
      return;
    }
    const [existing] = await db.select().from(samples).where(eq(samples.id, id)).limit(1);
    if (!existing) {
      res.status(404).json({ error: 'Sample not found.' });
      return;
    }
    const decision = String(req.body?.decision ?? '').toLowerCase();
    if (decision !== 'approve' && decision !== 'revision' && decision !== 'reject') {
      res.status(400).json({ error: 'Decision must be "approve", "revision", or "reject".' });
      return;
    }
    const remarks = String(req.body?.remarks ?? '').trim();
    if ((decision === 'revision' || decision === 'reject') && !remarks) {
      res.status(400).json({
        error: `Please enter MD remarks before marking this sample as ${decision === 'revision' ? 'Revision Required' : 'Rejected'}.`,
      });
      return;
    }

    const approver = req.erpUser.fullName || req.erpUser.username || req.erpUser.email || 'Managing Director';
    const stamp = new Date().toISOString().slice(0, 16).replace('T', ' ');

    const mdApprovalStatus =
      decision === 'approve'
        ? 'MD Approved'
        : decision === 'revision'
          ? 'Revision Required'
          : 'Rejected';
    const approvalStatus =
      decision === 'approve'
        ? ['Submitted', 'Approved', 'Buyer Approved'].includes(existing.approvalStatus)
          ? existing.approvalStatus
          : 'In Progress'
        : mdApprovalStatus;

    const [updated] = await db
      .update(samples)
      .set({
        mdApprovalStatus,
        approvalStatus,
        mdApprovedBy: approver,
        mdApprovedAt: stamp,
        mdRemarks: remarks,
      })
      .where(eq(samples.id, id))
      .returning();

    if (updated.orderId) {
      await safeSyncOrderTna(updated.orderId);
    }
    await logActivity(
      req,
      'sampling',
      decision === 'approve' ? 'APPROVE_SAMPLE_MD' : decision === 'revision' ? 'REVISION_SAMPLE_MD' : 'REJECT_SAMPLE_MD',
      'sample',
      id,
      `${existing.styleNumber} (${existing.sampleType}) — ${mdApprovalStatus} by ${approver}${remarks ? `: ${remarks}` : ''}`,
    );
    res.json(updated);
  } catch (err) {
    sendError(res, err, 'Failed to process MD sample approval.');
  }
});

app.delete('/api/samples/:id', requireAuth, async (req: AuthRequest, res) => {
  if (!(await checkPermission(req, res, 'sampling', 'canDelete'))) return;
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid sample ID.' });
      return;
    }
    const [existing] = await db.select().from(samples).where(eq(samples.id, id)).limit(1);
    if (!existing) {
      res.status(404).json({ error: 'Sample not found.' });
      return;
    }
    if (!canAccessBuyer(req, existing.buyerId)) {
      res.status(403).json({ error: 'You do not have access to delete this buyer sample.' });
      return;
    }
    const deleted = await db
      .delete(samples)
      .where(eq(samples.id, id))
      .returning({ id: samples.id, styleNumber: samples.styleNumber });
    if (!deleted.length) {
      res.status(404).json({ error: 'Sample not found.' });
      return;
    }
    await logActivity(req, 'sampling', 'DELETE', 'sample', id, deleted[0].styleNumber);
    res.json({ deleted: true });
  } catch (err) {
    sendError(res, err, 'Failed to delete sample.');
  }
});

// ================= PURCHASING =================
app.get('/api/purchasing', requireAuth, async (req: AuthRequest, res) => {
  if (denyBuyer(req, res)) return;
  try {
    const [pos, allSuppliers, allOrders, allBuyers, allOrderItems, allCostings] = await Promise.all([
      db.select().from(purchaseOrders).orderBy(desc(purchaseOrders.id)),
      db.select().from(suppliers),
      db.select().from(orders),
      db.select({ id: buyers.id, buyerCode: buyers.buyerCode, companyName: buyers.companyName }).from(buyers),
      db.select({ orderId: orderItems.orderId, colour: orderItems.colour }).from(orderItems),
      db
        .select({
          id: costingSheets.id,
          orderId: costingSheets.orderId,
          versionNo: costingSheets.versionNo,
          status: costingSheets.status,
          isLocked: costingSheets.isLocked,
        })
        .from(costingSheets)
        .orderBy(desc(costingSheets.versionNo), desc(costingSheets.id)),
    ]);
    const sMap = new Map(allSuppliers.map((s) => [s.id, s]));
    const oMap = new Map(allOrders.map((o) => [o.id, o]));
    const bMap = new Map(allBuyers.map((b) => [b.id, b]));
    const coloursByOrder = new Map<number, string[]>();
    for (const o of allOrders) {
      if (o.colour?.trim()) coloursByOrder.set(o.id, [o.colour.trim()]);
    }
    for (const it of allOrderItems) {
      const c = String(it.colour ?? '').trim();
      if (!c) continue;
      const list = coloursByOrder.get(it.orderId) ?? [];
      if (!list.includes(c)) list.push(c);
      coloursByOrder.set(it.orderId, list);
    }
    const costingByOrder = new Map<number, { versionNo: number; status: string; isLocked: boolean }>();
    for (const c of allCostings) {
      if (!c.orderId) continue;
      const existing = costingByOrder.get(c.orderId);
      if (!existing || ((c.isLocked || c.status === 'Approved') && !(existing.isLocked || existing.status === 'Approved'))) {
        costingByOrder.set(c.orderId, { versionNo: c.versionNo, status: c.status, isLocked: c.isLocked });
      }
    }
    const scopedBuyerIds = getScopedBuyerIds(req);
    const visiblePos =
      scopedBuyerIds !== null
        ? pos.filter((p) => {
            const ord = p.orderId ? oMap.get(p.orderId) : undefined;
            return Boolean(ord && scopedBuyerIds.includes(ord.buyerId));
          })
        : pos;
    res.json(
      visiblePos.map((p) => {
        const sup = sMap.get(p.supplierId);
        const ord = p.orderId ? oMap.get(p.orderId) : undefined;
        const buyer = ord ? bMap.get(ord.buyerId) : undefined;
        const costMeta = p.orderId ? costingByOrder.get(p.orderId) : undefined;
        return {
          ...p,
          supplierName: sup?.companyName ?? '—',
          supplierAddress: sup?.address ?? '',
          supplierCity: sup?.city ?? '',
          supplierGst: sup?.gstNumber ?? '',
          supplierContact: sup?.contactPerson ?? '',
          supplierPhone: sup?.phone ?? '',
          supplierEmail: sup?.email ?? '',
          supplierPaymentTerms: sup?.paymentTerms ?? '',
          orderNo: ord?.orderNo ?? 'General',
          buyerId: ord?.buyerId ?? null,
          buyerName: buyer?.companyName ?? '',
          buyerCode: buyer?.buyerCode ?? '',
          buyerPoNumber: ord?.buyerPoNumber ?? '',
          styleNumber: ord?.styleNumber ?? '',
          orderColour: ord?.colour ?? '',
          availableColours: ord ? (coloursByOrder.get(ord.id) ?? []) : [],
          hasSavedCosting: Boolean(costMeta),
          costingVersionNo: costMeta?.versionNo ?? null,
          costingSheetStatus: costMeta?.status ?? '',
        };
      }),
    );
  } catch (err) {
    sendError(res, err, 'Failed to fetch purchase orders.');
  }
});

app.post('/api/purchasing', requireAuth, async (req: AuthRequest, res) => {
  if (!(await checkPermission(req, res, 'purchasing', 'canCreate'))) return;
  try {
    const p = req.body ?? {};
    const rawItems: PoLineItem[] = Array.isArray(p.items) ? p.items : [];
    const currency = String(p.currency ?? 'INR');
    const orderIdNum = p.orderId ? Number(p.orderId) : null;
    const supplierIdNum = Number(p.supplierId);
    const dept = String(p.department ?? 'Fabric');
    const category = String(p.category ?? 'Raw Fabric');
    const costApprovalReason = String(p.costApprovalReason ?? '').trim();
    const rawPoMeta: PoDocumentMeta = p.poMeta && typeof p.poMeta === 'object' ? p.poMeta : {};

    let status = String(p.status ?? 'Requisition');
    const taxPct = Number(p.taxPct ?? 5);
    let resolvedItems: PoLineItem[] = rawItems.map((it) => ({
      ...it,
      orderStyle: String(it.orderStyle ?? '').trim(),
      size: String(it.size ?? '').trim(),
      qty: Number(it.qty ?? 0),
      rate: Number(it.rate ?? 0),
      gstPct:
        it.gstPct !== undefined && it.gstPct !== null && String(it.gstPct) !== ''
          ? Number(it.gstPct)
          : taxPct,
      amount: Number((Number(it.qty ?? 0) * Number(it.rate ?? 0)).toFixed(2)),
    }));
    const supplierRows = Number.isInteger(supplierIdNum) && supplierIdNum > 0
      ? await db.select({ gstNumber: suppliers.gstNumber }).from(suppliers).where(eq(suppliers.id, supplierIdNum)).limit(1)
      : [];
    const computedTotals = computeAccessoryPoTotals({
      items: resolvedItems,
      defaultTaxPct: taxPct,
      supplierGst: supplierRows[0]?.gstNumber ?? '',
      gstMode: rawPoMeta.gstMode ?? 'AUTO',
      autoRoundOff: Boolean(rawPoMeta.autoRoundOff),
      manualRoundOff: Number(rawPoMeta.roundOff ?? 0),
      currency,
    });
    const subtotal = resolvedItems.length > 0 ? computedTotals.subtotal : Number(p.subtotal || 0);
    const taxAmount = resolvedItems.length > 0 ? computedTotals.taxTotal : (subtotal * taxPct) / 100;
    const totalAmount = resolvedItems.length > 0 ? computedTotals.netAmount : subtotal + taxAmount;
    const poMetaToSave: PoDocumentMeta = {
      ...rawPoMeta,
      roundOff: computedTotals.roundOff,
    };

    let costApprovalStatus = '';
    let costApprovedBy = '';
    let costApprovedAt = '';
    let costVarianceJson = '[]';

    // STRICT Fixed & Frozen Budget Gate: POs AT or BELOW frozen value are allowed; ABOVE or UN-FROZEN are blocked.
    if (orderIdNum && status !== 'Cancelled' && status !== 'Cost Rejected') {
      const budget = await getOrderCostBudget(orderIdNum);
      if (!budget.hasFixedCost || !budget.isLocked) {
        const orderLabel = budget.order
          ? `${budget.order.orderNo}${budget.buyerPoNumber ? ` / PO ${budget.buyerPoNumber}` : ''} (${budget.order.styleNumber})`
          : `Order #${orderIdNum}`;
        res.status(400).json({
          error: `Blocked: Budget is not fixed & frozen for ${orderLabel}. Open Budget Fixing, sync values from the Cost Sheet, and click "Save & Fix Budget" before creating a Purchase Order.`,
          budgetNotFixed: true,
        });
        return;
      }

      // Persist auto-mapped costingLineKey / label on every PO line
      const defaultBucket = normalizeCostBucket(dept, category);
      const capMap = new Map(budget.lineCaps.map((c) => [c.key, c]));
      resolvedItems = resolvedItems.map((it) => {
        const key =
          it.costingLineKey && capMap.has(it.costingLineKey)
            ? it.costingLineKey
            : suggestCostingLineKey(String(it.item || ''), budget.lineCaps, defaultBucket);
        const cap = key ? capMap.get(key) : undefined;
        return {
          ...it,
          colour: String(it.colour || budget.colour || '').trim(),
          costingLineKey: cap?.key ?? '',
          costingLineLabel: cap?.label ?? '',
        };
      });

      const evaluation = evaluatePoAgainstCosting({
        hasCosting: true,
        costingVersionLabel: budget.costingVersionLabel,
        lineCaps: budget.lineCaps,
        budgets: budget.budgets,
        committedByBucket: budget.committedPos,
        committedByLine: budget.committedByLine,
        poDepartment: dept,
        poCategory: category,
        poCurrency: currency,
        poItems: resolvedItems,
        poFxToInr: toInr(1, currency),
      });

      if (!evaluation.withinLimit) {
        res.status(400).json({
          error: `Blocked: PO exceeds Fixed & Frozen Budget (${budget.costingVersionLabel}). Only values AT or BELOW the fixed budget are allowed. ${evaluation.violations[0]?.message || ''} To increase this cap, unlock & revise the Fixed Budget Sheet first.`,
          budgetExceeded: true,
          violations: evaluation.violations,
          evaluation,
        });
        return;
      }

      costApprovalStatus = 'Within Cost';
      costVarianceJson = '[]';
    }

    const poNumber = String(p.poNumber ?? '').trim() || `PO-${new Date().getFullYear()}-${String(Date.now()).slice(-4)}`;
    const dupPo = await db.select({ id: purchaseOrders.id }).from(purchaseOrders).where(eq(purchaseOrders.poNumber, poNumber)).limit(1);
    if (dupPo.length > 0) {
      res.status(409).json({ error: `PO No. "${poNumber}" already exists. Enter a different PO number.` });
      return;
    }

    const inserted = await db
      .insert(purchaseOrders)
      .values({
        poNumber,
        prNumber: String(p.prNumber ?? `PR-${String(Date.now()).slice(-4)}`),
        department: dept,
        orderId: orderIdNum,
        supplierId: supplierIdNum,
        category,
        itemsJson: JSON.stringify(resolvedItems),
        quotationsJson: JSON.stringify(Array.isArray(p.quotations) ? p.quotations : []),
        subtotal: Number(subtotal.toFixed(2)),
        taxPct,
        taxAmount: Number(taxAmount.toFixed(2)),
        totalAmount: Number(totalAmount.toFixed(2)),
        currency,
        status,
        expectedDelivery: String(p.expectedDelivery ?? ''),
        grnNumber: String(p.grnNumber ?? ''),
        invoiceNumber: String(p.invoiceNumber ?? ''),
        approvedBy: costApprovedBy,
        costApprovalStatus,
        costApprovalReason: costApprovalStatus === 'Within Cost' ? '' : costApprovalReason,
        costApprovedBy,
        costApprovedAt,
        costVarianceJson,
        poMetaJson: JSON.stringify(poMetaToSave),
        notes: String(p.notes ?? ''),
      })
      .returning();
    await logActivity(
      req,
      'purchasing',
      costApprovalStatus === 'Pending Approval' ? 'REQUEST_COST_APPROVAL' : 'CREATE',
      'po',
      inserted[0].id,
      `${inserted[0].poNumber}${costApprovalStatus ? ` [${costApprovalStatus}]` : ''}`,
    );
    if (inserted[0].orderId) {
      await safeSyncOrderTna(inserted[0].orderId);
    }
    res.status(201).json(inserted[0]);
  } catch (err) {
    sendError(res, err, 'Failed to create purchase order.');
  }
});

app.put('/api/purchasing/:id', requireAuth, async (req: AuthRequest, res) => {
  if (!(await checkPermission(req, res, 'purchasing', 'canEdit'))) return;
  try {
    const id = Number(req.params.id);
    const existingRows = await db.select().from(purchaseOrders).where(eq(purchaseOrders.id, id)).limit(1);
    const existingPo = existingRows[0];
    if (!existingPo) {
      res.status(404).json({ error: 'Purchase order not found.' });
      return;
    }

    const p = req.body ?? {};
    const isAdmin = req.erpUser?.role === 'Managing Director';
    const nextOrderId = p.orderId !== undefined ? (p.orderId ? Number(p.orderId) : null) : existingPo.orderId;
    const nextDept = p.department !== undefined ? String(p.department) : existingPo.department;
    const nextCategory = p.category !== undefined ? String(p.category) : existingPo.category;
    const nextCurrency = p.currency !== undefined ? String(p.currency) : existingPo.currency;
    let nextStatus = p.status !== undefined ? String(p.status) : existingPo.status;
    const costApprovalReason =
      p.costApprovalReason !== undefined ? String(p.costApprovalReason).trim() : existingPo.costApprovalReason;

    // Non-Admins cannot advance an unapproved/rejected over-cost PO into active purchasing statuses
    const wasBlockedStatus =
      existingPo.status === 'Pending Cost Approval' ||
      existingPo.status === 'Cost Rejected' ||
      existingPo.costApprovalStatus === 'Pending Approval' ||
      existingPo.costApprovalStatus === 'Rejected';
    const activeStatuses = new Set(['Approved', 'Issued', 'GRN Received', 'Invoiced', 'Paid']);
    if (!isAdmin && wasBlockedStatus && activeStatuses.has(nextStatus)) {
      res.status(403).json({
        error: 'This PO exceeds fixed costing and cannot be Approved or Issued until the Admin Manager (Managing Director) approves it.',
        requiresAdminApproval: true,
      });
      return;
    }

    const rawItems: PoLineItem[] = Array.isArray(p.items)
      ? p.items
      : safeJsonParse<PoLineItem[]>(existingPo.itemsJson, []);
    let resolvedItems: PoLineItem[] = rawItems.map((it) => ({
      ...it,
      qty: Number(it.qty ?? 0),
      rate: Number(it.rate ?? 0),
      amount: Number((Number(it.qty ?? 0) * Number(it.rate ?? 0)).toFixed(2)),
    }));
    const nextSubtotal = Array.isArray(p.items)
      ? resolvedItems.reduce((s, i) => s + Number(i.qty ?? 0) * Number(i.rate ?? 0), 0)
      : existingPo.subtotal;

    const updatePayload: Record<string, unknown> = {
      status: nextStatus,
      grnNumber: p.grnNumber ?? existingPo.grnNumber,
      invoiceNumber: p.invoiceNumber ?? existingPo.invoiceNumber,
      notes: p.notes ?? existingPo.notes,
    };
    const nextPoNumber = p.poNumber !== undefined ? String(p.poNumber).trim() : '';
    if (nextPoNumber && nextPoNumber !== existingPo.poNumber) {
      const dupPo = await db.select({ id: purchaseOrders.id }).from(purchaseOrders).where(eq(purchaseOrders.poNumber, nextPoNumber)).limit(1);
      if (dupPo.length > 0 && dupPo[0].id !== id) {
        res.status(409).json({ error: `PO No. "${nextPoNumber}" already exists. Enter a different PO number.` });
        return;
      }
      updatePayload.poNumber = nextPoNumber;
    }
    if (p.supplierId !== undefined) updatePayload.supplierId = Number(p.supplierId);
    if (p.orderId !== undefined) updatePayload.orderId = nextOrderId;
    if (p.department !== undefined) updatePayload.department = nextDept;
    if (p.category !== undefined) updatePayload.category = nextCategory;
    if (p.currency !== undefined) updatePayload.currency = nextCurrency;
    if (p.expectedDelivery !== undefined) updatePayload.expectedDelivery = String(p.expectedDelivery);

    // Check whether commercial figures changed (if unchanged and Admin already approved, allow status advance like GRN/Issued)
    const itemsChanged = Array.isArray(p.items);
    const sameOrderAndAmount =
      existingPo.orderId === nextOrderId &&
      existingPo.currency === nextCurrency &&
      Math.abs(nextSubtotal - existingPo.subtotal) <= 0.05 &&
      !itemsChanged;

    // STRICT Fixed & Frozen Budget Gate on update: POs AT or BELOW frozen value are allowed; ABOVE or UN-FROZEN are blocked.
    if (nextOrderId && nextStatus !== 'Cancelled' && nextStatus !== 'Cost Rejected') {
      const budget = await getOrderCostBudget(nextOrderId, id);
      if (!budget.hasFixedCost || !budget.isLocked) {
        const orderLabel = budget.order
          ? `${budget.order.orderNo}${budget.buyerPoNumber ? ` / PO ${budget.buyerPoNumber}` : ''} (${budget.order.styleNumber})`
          : `Order #${nextOrderId}`;
        res.status(400).json({
          error: `Blocked: Budget is not fixed & frozen for ${orderLabel}. Open Budget Fixing, sync values from the Cost Sheet, and click "Save & Fix Budget" before updating this Purchase Order.`,
          budgetNotFixed: true,
        });
        return;
      }

      const defaultBucket = normalizeCostBucket(nextDept, nextCategory);
      const capMap = new Map(budget.lineCaps.map((c) => [c.key, c]));
      if (itemsChanged) {
        resolvedItems = resolvedItems.map((it) => {
          const key =
            it.costingLineKey && capMap.has(it.costingLineKey)
              ? it.costingLineKey
              : suggestCostingLineKey(String(it.item || ''), budget.lineCaps, defaultBucket);
          const cap = key ? capMap.get(key) : undefined;
          return {
            ...it,
            colour: String(it.colour || budget.colour || '').trim(),
            costingLineKey: cap?.key ?? '',
            costingLineLabel: cap?.label ?? '',
          };
        });
      }

      const evaluation = evaluatePoAgainstCosting({
        hasCosting: true,
        costingVersionLabel: budget.costingVersionLabel,
        lineCaps: budget.lineCaps,
        budgets: budget.budgets,
        committedByBucket: budget.committedPos,
        committedByLine: budget.committedByLine,
        poDepartment: nextDept,
        poCategory: nextCategory,
        poCurrency: nextCurrency,
        poItems: resolvedItems,
        poFxToInr: toInr(1, nextCurrency),
      });

      if (!evaluation.withinLimit) {
        res.status(400).json({
          error: `Blocked: PO exceeds Fixed & Frozen Budget (${budget.costingVersionLabel}). Only values AT or BELOW the fixed budget are allowed. ${evaluation.violations[0]?.message || ''} To increase this cap, unlock & revise the Fixed Budget Sheet first.`,
          budgetExceeded: true,
          violations: evaluation.violations,
          evaluation,
        });
        return;
      }

      updatePayload.costApprovalStatus = 'Within Cost';
      updatePayload.costApprovalReason = '';
      updatePayload.costVarianceJson = '[]';
      if (existingPo.status === 'Pending Cost Approval' && p.status === undefined) {
        nextStatus = 'Requisition';
        updatePayload.status = nextStatus;
      }
    }

    const existingPoMeta = safeJsonParse<PoDocumentMeta>(existingPo.poMetaJson, {});
    const metaChanged = Boolean(p.poMeta && typeof p.poMeta === 'object');
    const mergedPoMeta: PoDocumentMeta = metaChanged
      ? { ...existingPoMeta, ...(p.poMeta as PoDocumentMeta) }
      : existingPoMeta;

    if (itemsChanged || metaChanged || p.taxPct !== undefined) {
      const taxPct = Number(p.taxPct ?? existingPo.taxPct ?? 5);
      const nextSupplierId = p.supplierId !== undefined ? Number(p.supplierId) : existingPo.supplierId;
      const supplierRows = nextSupplierId
        ? await db.select({ gstNumber: suppliers.gstNumber }).from(suppliers).where(eq(suppliers.id, nextSupplierId)).limit(1)
        : [];
      const normalizedLines: PoLineItem[] = resolvedItems.map((it) => ({
        ...it,
        orderStyle: String(it.orderStyle ?? '').trim(),
        size: String(it.size ?? '').trim(),
        gstPct:
          it.gstPct !== undefined && it.gstPct !== null && String(it.gstPct) !== ''
            ? Number(it.gstPct)
            : taxPct,
      }));
      const computedTotals = computeAccessoryPoTotals({
        items: normalizedLines,
        defaultTaxPct: taxPct,
        supplierGst: supplierRows[0]?.gstNumber ?? '',
        gstMode: mergedPoMeta.gstMode ?? 'AUTO',
        autoRoundOff: Boolean(mergedPoMeta.autoRoundOff),
        manualRoundOff: Number(mergedPoMeta.roundOff ?? 0),
        currency: nextCurrency,
      });
      if (itemsChanged) {
        updatePayload.itemsJson = JSON.stringify(normalizedLines);
      }
      updatePayload.subtotal = computedTotals.subtotal;
      updatePayload.taxPct = taxPct;
      updatePayload.taxAmount = computedTotals.taxTotal;
      updatePayload.totalAmount = computedTotals.netAmount;
      updatePayload.poMetaJson = JSON.stringify({
        ...mergedPoMeta,
        roundOff: computedTotals.roundOff,
      });
    }

    if (nextStatus === 'Approved' && !updatePayload.approvedBy) {
      updatePayload.approvedBy = req.erpUser?.fullName || req.erpUser?.username || req.erpUser?.email || 'Manager';
    }
    const updated = await db
      .update(purchaseOrders)
      .set(updatePayload)
      .where(eq(purchaseOrders.id, id))
      .returning();
    await logActivity(req, 'purchasing', 'UPDATE', 'po', id, `Status -> ${nextStatus}`);
    if (updated[0]?.orderId) {
      await safeSyncOrderTna(updated[0].orderId);
    }
    res.json(updated[0]);
  } catch (err) {
    sendError(res, err, 'Failed to update purchase order.');
  }
});

// Admin Manager (Managing Director) approval/rejection for over-cost POs
app.post('/api/purchasing/:id/cost-approval', requireAuth, async (req: AuthRequest, res) => {
  if (req.erpUser?.role !== 'Managing Director') {
    res.status(403).json({
      error: 'Only the Admin Manager (Managing Director) can approve or reject over-cost Purchase Orders.',
    });
    return;
  }
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid purchase order ID.' });
      return;
    }
    const [existing] = await db.select().from(purchaseOrders).where(eq(purchaseOrders.id, id)).limit(1);
    if (!existing) {
      res.status(404).json({ error: 'Purchase order not found.' });
      return;
    }
    const decision = String(req.body?.decision ?? '').toLowerCase();
    if (decision !== 'approve' && decision !== 'reject') {
      res.status(400).json({ error: 'Decision must be "approve" or "reject".' });
      return;
    }
    const reason = String(req.body?.reason ?? '').trim() || existing.costApprovalReason || '';
    const approver = req.erpUser.fullName || req.erpUser.username || req.erpUser.email || 'Managing Director';
    const stamp = new Date().toISOString().slice(0, 16).replace('T', ' ');

    const isApprove = decision === 'approve';
    if (isApprove) {
      res.status(400).json({
        error:
          'Strict frozen-budget restriction is active: POs exceeding the frozen Budget Sheet cannot be approved. Reject this legacy PO, lower the PO rate/qty, or update & re-freeze the order Budget Sheet first.',
      });
      return;
    }
    const nextStatus = 'Cost Rejected';

    const [updated] = await db
      .update(purchaseOrders)
      .set({
        status: nextStatus,
        approvedBy: isApprove ? approver : existing.approvedBy,
        costApprovalStatus: isApprove ? 'Approved' : 'Rejected',
        costApprovalReason: reason,
        costApprovedBy: approver,
        costApprovedAt: stamp,
      })
      .where(eq(purchaseOrders.id, id))
      .returning();

    await logActivity(
      req,
      'purchasing',
      isApprove ? 'APPROVE_OVER_COST_PO' : 'REJECT_OVER_COST_PO',
      'po',
      id,
      `${existing.poNumber} ${isApprove ? 'approved' : 'rejected'} by ${approver}${reason ? `: ${reason}` : ''}`,
    );

    res.json(updated);
  } catch (err) {
    sendError(res, err, 'Failed to process over-cost PO approval.');
  }
});

app.delete('/api/purchasing/:id', requireAuth, async (req: AuthRequest, res) => {
  if (!(await checkPermission(req, res, 'purchasing', 'canDelete'))) return;
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid purchase order ID.' });
      return;
    }
    const deleted = await db
      .delete(purchaseOrders)
      .where(eq(purchaseOrders.id, id))
      .returning({ id: purchaseOrders.id, poNumber: purchaseOrders.poNumber });
    if (!deleted.length) {
      res.status(404).json({ error: 'Purchase order not found.' });
      return;
    }
    await logActivity(req, 'purchasing', 'DELETE', 'po', id, `Deleted ${deleted[0].poNumber}`);
    res.json({ deleted: true });
  } catch (err) {
    sendError(res, err, 'Failed to delete purchase order.');
  }
});

// ================= PRODUCTION (Cutting, Sewing, Finishing, Packing) =================
app.get('/api/production', requireAuth, async (req: AuthRequest, res) => {
  if (denyBuyer(req, res)) return;
  try {
    const scopedBuyerIds = getScopedBuyerIds(req);
    if (scopedBuyerIds !== null && scopedBuyerIds.length === 0) {
      res.json([]);
      return;
    }
    const [logs, allOrders, allBuyers] = await Promise.all([
      db.select().from(productionLogs).orderBy(desc(productionLogs.logDate), desc(productionLogs.id)),
      db.select().from(orders),
      db.select({ id: buyers.id, companyName: buyers.companyName, buyerCode: buyers.buyerCode }).from(buyers),
    ]);
    const oMap = new Map(allOrders.map((o) => [o.id, o]));
    const bMap = new Map(allBuyers.map((b) => [b.id, b]));
    const allowedSet = scopedBuyerIds !== null ? new Set(scopedBuyerIds) : null;
    res.json(
      logs
        .filter((l) => {
          if (!allowedSet) return true;
          const ord = oMap.get(l.orderId);
          return Boolean(ord && allowedSet.has(ord.buyerId));
        })
        .map((l) => {
          const ord = oMap.get(l.orderId);
          const buyer = ord ? bMap.get(ord.buyerId) : undefined;
          return {
            ...l,
            buyerId: ord?.buyerId ?? null,
            buyerName: buyer?.companyName ?? '—',
            buyerCode: buyer?.buyerCode ?? '',
            buyerPoNumber: ord?.buyerPoNumber ?? '',
            orderNo: ord?.orderNo ?? '—',
            styleNumber: ord?.styleNumber ?? '—',
            orderQty: ord?.orderQty ?? 0,
          };
        }),
    );
  } catch (err) {
    sendError(res, err, 'Failed to fetch production logs.');
  }
});

app.post('/api/production', requireAuth, async (req: AuthRequest, res) => {
  if (!(await checkPermission(req, res, 'production', 'canCreate'))) return;
  try {
    const p = req.body ?? {};
    const actualQty = Number(p.actualQty ?? 0);
    const rejectedQty = Number(p.rejectedQty ?? 0);
    const reworkQty = Number(p.reworkQty ?? 0);
    const targetQty = Number(p.targetQty ?? 0);
    const goodQty = Math.max(0, actualQty - rejectedQty - reworkQty);
    const efficiencyPct =
      Number(p.efficiencyPct) || (targetQty > 0 ? Math.min(120, (actualQty / targetQty) * 100) : 0);

    const inserted = await db
      .insert(productionLogs)
      .values({
        logDate: String(p.logDate ?? new Date().toISOString().slice(0, 10)),
        orderId: Number(p.orderId),
        stage: String(p.stage ?? 'Sewing'),
        lineNumber: String(p.lineNumber ?? ''),
        supervisorName: String(p.supervisorName ?? req.erpUser?.fullName ?? ''),
        operatorCount: Number(p.operatorCount ?? 0),
        markerNumber: String(p.markerNumber ?? ''),
        markerEfficiency: Number(p.markerEfficiency ?? 0),
        bundleNumber: String(p.bundleNumber ?? ''),
        sizeColourBreakdown: String(p.sizeColourBreakdown ?? ''),
        fabricLot: String(p.fabricLot ?? ''),
        fabricWastageKg: Number(p.fabricWastageKg ?? 0),
        targetQty,
        actualQty,
        rejectedQty,
        reworkQty,
        goodQty,
        hourlyOutputJson: JSON.stringify(Array.isArray(p.hourlyOutput) ? p.hourlyOutput : []),
        efficiencyPct: Number(efficiencyPct.toFixed(1)),
        notes: String(p.notes ?? ''),
      })
      .returning();
    await logActivity(req, 'production', 'CREATE', 'production_log', inserted[0].id, `${inserted[0].stage}: ${actualQty} pcs`);
    if (inserted[0].orderId) await safeSyncOrderTna(inserted[0].orderId);
    res.status(201).json(inserted[0]);
  } catch (err) {
    sendError(res, err, 'Failed to record production entry.');
  }
});

app.put('/api/production/:id', requireAuth, async (req: AuthRequest, res) => {
  if (!(await checkPermission(req, res, 'production', 'canEdit'))) return;
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid production log ID.' });
      return;
    }
    const p = req.body ?? {};
    const actualQty = Number(p.actualQty ?? 0);
    const rejectedQty = Number(p.rejectedQty ?? 0);
    const reworkQty = Number(p.reworkQty ?? 0);
    const targetQty = Number(p.targetQty ?? 0);
    const goodQty = Math.max(0, actualQty - rejectedQty - reworkQty);
    const efficiencyPct = targetQty > 0 ? Math.min(120, (actualQty / targetQty) * 100) : 0;

    const updated = await db
      .update(productionLogs)
      .set({
        logDate: String(p.logDate ?? new Date().toISOString().slice(0, 10)),
        orderId: Number(p.orderId),
        stage: String(p.stage ?? 'Sewing'),
        lineNumber: String(p.lineNumber ?? ''),
        supervisorName: String(p.supervisorName ?? ''),
        operatorCount: Number(p.operatorCount ?? 0),
        markerNumber: String(p.markerNumber ?? ''),
        markerEfficiency: Number(p.markerEfficiency ?? 0),
        fabricLot: String(p.fabricLot ?? ''),
        fabricWastageKg: Number(p.fabricWastageKg ?? 0),
        targetQty,
        actualQty,
        rejectedQty,
        reworkQty,
        goodQty,
        efficiencyPct: Number(efficiencyPct.toFixed(1)),
        notes: String(p.notes ?? ''),
      })
      .where(eq(productionLogs.id, id))
      .returning();
    if (!updated.length) {
      res.status(404).json({ error: 'Production entry not found.' });
      return;
    }
    await logActivity(req, 'production', 'UPDATE', 'production_log', id, `${updated[0].stage}: ${actualQty} pcs`);
    if (updated[0].orderId) await safeSyncOrderTna(updated[0].orderId);
    res.json(updated[0]);
  } catch (err) {
    sendError(res, err, 'Failed to update production entry.');
  }
});

app.delete('/api/production/:id', requireAuth, async (req: AuthRequest, res) => {
  if (!(await checkPermission(req, res, 'production', 'canDelete'))) return;
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid production log ID.' });
      return;
    }
    const deleted = await db
      .delete(productionLogs)
      .where(eq(productionLogs.id, id))
      .returning({ id: productionLogs.id, stage: productionLogs.stage });
    if (!deleted.length) {
      res.status(404).json({ error: 'Production entry not found.' });
      return;
    }
    await logActivity(req, 'production', 'DELETE', 'production_log', id, `Deleted ${deleted[0].stage} log`);
    res.json({ deleted: true });
  } catch (err) {
    sendError(res, err, 'Failed to delete production entry.');
  }
});

// ================= QUALITY =================
app.get('/api/quality', requireAuth, async (req: AuthRequest, res) => {
  if (denyBuyer(req, res)) return;
  try {
    const [rows, allOrders] = await Promise.all([
      db.select().from(qualityInspections).orderBy(desc(qualityInspections.id)),
      db.select().from(orders),
    ]);
    const oMap = new Map(allOrders.map((o) => [o.id, o]));
    res.json(
      rows.map((r) => ({
        ...r,
        orderNo: oMap.get(r.orderId)?.orderNo ?? '—',
        styleNumber: oMap.get(r.orderId)?.styleNumber ?? '—',
      })),
    );
  } catch (err) {
    sendError(res, err, 'Failed to fetch quality inspections.');
  }
});

app.post('/api/quality', requireAuth, async (req: AuthRequest, res) => {
  if (!(await checkPermission(req, res, 'quality', 'canCreate'))) return;
  try {
    const q = req.body ?? {};
    const inserted = await db
      .insert(qualityInspections)
      .values({
        inspectionDate: String(q.inspectionDate ?? new Date().toISOString().slice(0, 10)),
        orderId: Number(q.orderId),
        inspectionType: String(q.inspectionType ?? 'Inline'),
        checkedQty: Number(q.checkedQty ?? 0),
        passedQty: Number(q.passedQty ?? 0),
        rejectedQty: Number(q.rejectedQty ?? 0),
        reworkQty: Number(q.reworkQty ?? 0),
        defectCategory: String(q.defectCategory ?? 'None'),
        defectDetails: String(q.defectDetails ?? ''),
        defectImageUrl: String(q.defectImageUrl ?? ''),
        correctiveAction: String(q.correctiveAction ?? ''),
        responsibleDept: String(q.responsibleDept ?? 'Sewing'),
        status: String(q.status ?? 'Pass'),
        inspectorName: String(q.inspectorName ?? req.erpUser?.fullName ?? ''),
      })
      .returning();
    await logActivity(req, 'quality', 'CREATE', 'inspection', inserted[0].id, `${inserted[0].inspectionType} (${inserted[0].status})`);
    if (inserted[0].orderId) await safeSyncOrderTna(inserted[0].orderId);
    res.status(201).json(inserted[0]);
  } catch (err) {
    sendError(res, err, 'Failed to save quality inspection.');
  }
});

app.put('/api/quality/:id', requireAuth, async (req: AuthRequest, res) => {
  if (!(await checkPermission(req, res, 'quality', 'canEdit'))) return;
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid inspection ID.' });
      return;
    }
    const q = req.body ?? {};
    const updated = await db
      .update(qualityInspections)
      .set({
        inspectionDate: String(q.inspectionDate ?? new Date().toISOString().slice(0, 10)),
        orderId: Number(q.orderId),
        inspectionType: String(q.inspectionType ?? 'Inline'),
        checkedQty: Number(q.checkedQty ?? 0),
        passedQty: Number(q.passedQty ?? 0),
        rejectedQty: Number(q.rejectedQty ?? 0),
        reworkQty: Number(q.reworkQty ?? 0),
        defectCategory: String(q.defectCategory ?? 'None'),
        defectDetails: String(q.defectDetails ?? ''),
        correctiveAction: String(q.correctiveAction ?? ''),
        responsibleDept: String(q.responsibleDept ?? 'Sewing'),
        status: String(q.status ?? 'Pass'),
        inspectorName: String(q.inspectorName ?? ''),
      })
      .where(eq(qualityInspections.id, id))
      .returning();
    if (!updated.length) {
      res.status(404).json({ error: 'Quality inspection not found.' });
      return;
    }
    await logActivity(req, 'quality', 'UPDATE', 'inspection', id, `${updated[0].inspectionType} (${updated[0].status})`);
    if (updated[0].orderId) await safeSyncOrderTna(updated[0].orderId);
    res.json(updated[0]);
  } catch (err) {
    sendError(res, err, 'Failed to update quality inspection.');
  }
});

app.delete('/api/quality/:id', requireAuth, async (req: AuthRequest, res) => {
  if (!(await checkPermission(req, res, 'quality', 'canDelete'))) return;
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid inspection ID.' });
      return;
    }
    const deleted = await db
      .delete(qualityInspections)
      .where(eq(qualityInspections.id, id))
      .returning({ id: qualityInspections.id, inspectionType: qualityInspections.inspectionType });
    if (!deleted.length) {
      res.status(404).json({ error: 'Quality inspection not found.' });
      return;
    }
    await logActivity(req, 'quality', 'DELETE', 'inspection', id, `Deleted ${deleted[0].inspectionType} inspection`);
    res.json({ deleted: true });
  } catch (err) {
    sendError(res, err, 'Failed to delete quality inspection.');
  }
});

// ================= SHIPMENTS =================
app.get('/api/shipments', requireAuth, async (req: AuthRequest, res) => {
  if (denySupplier(req, res)) return;
  try {
    const scopedBuyer = getScopedBuyerId(req);
    if (scopedBuyer === 'none') {
      res.json([]);
      return;
    }
    const [rows, allOrders, allBuyers] = await Promise.all([
      scopedBuyer !== null
        ? db.select().from(shipments).where(eq(shipments.buyerId, scopedBuyer)).orderBy(desc(shipments.id))
        : db.select().from(shipments).orderBy(desc(shipments.id)),
      db.select().from(orders),
      db.select().from(buyers),
    ]);
    const oMap = new Map(allOrders.map((o) => [o.id, o]));
    const bMap = new Map(allBuyers.map((b) => [b.id, b.companyName]));
    res.json(
      rows.map((r) => ({
        ...r,
        orderNo: oMap.get(r.orderId)?.orderNo ?? '—',
        styleNumber: oMap.get(r.orderId)?.styleNumber ?? '—',
        buyerName: bMap.get(r.buyerId) ?? '—',
      })),
    );
  } catch (err) {
    sendError(res, err, 'Failed to fetch shipments.');
  }
});

app.post('/api/shipments', requireAuth, async (req: AuthRequest, res) => {
  if (!(await checkPermission(req, res, 'shipments', 'canCreate'))) return;
  try {
    const sh = req.body ?? {};
    const inserted = await db
      .insert(shipments)
      .values({
        orderId: Number(sh.orderId),
        buyerId: Number(sh.buyerId),
        packingListNo: sh.packingListNo?.trim() || `PL-${new Date().getFullYear()}-${String(Date.now()).slice(-4)}`,
        invoiceNo: String(sh.invoiceNo ?? ''),
        colour: String(sh.colour ?? ''),
        sizeBreakdown: String(sh.sizeBreakdown ?? ''),
        packedQty: Number(sh.packedQty ?? 0),
        cartonCount: Number(sh.cartonCount ?? 0),
        cartonDimensions: String(sh.cartonDimensions ?? '60 x 40 x 40 cm'),
        grossWeightKg: Number(sh.grossWeightKg ?? 0),
        netWeightKg: Number(sh.netWeightKg ?? 0),
        shipmentDate: String(sh.shipmentDate ?? ''),
        transportMode: String(sh.transportMode ?? 'Sea Freight'),
        carrierDetails: String(sh.carrierDetails ?? ''),
        dispatchStatus: String(sh.dispatchStatus ?? 'Packing'),
      })
      .returning();
    await logActivity(req, 'shipments', 'CREATE', 'shipment', inserted[0].id, inserted[0].packingListNo);
    if (inserted[0].orderId) await safeSyncOrderTna(inserted[0].orderId);
    res.status(201).json(inserted[0]);
  } catch (err) {
    sendError(res, err, 'Failed to create packing list / shipment.');
  }
});

app.put('/api/shipments/:id', requireAuth, async (req: AuthRequest, res) => {
  if (!(await checkPermission(req, res, 'shipments', 'canEdit'))) return;
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid shipment ID.' });
      return;
    }
    const sh = req.body ?? {};
    const updatePayload: Record<string, unknown> = {};
    if (sh.orderId !== undefined) updatePayload.orderId = Number(sh.orderId);
    if (sh.buyerId !== undefined) updatePayload.buyerId = Number(sh.buyerId);
    if (sh.packingListNo !== undefined) updatePayload.packingListNo = String(sh.packingListNo);
    if (sh.invoiceNo !== undefined) updatePayload.invoiceNo = String(sh.invoiceNo);
    if (sh.colour !== undefined) updatePayload.colour = String(sh.colour);
    if (sh.sizeBreakdown !== undefined) updatePayload.sizeBreakdown = String(sh.sizeBreakdown);
    if (sh.packedQty !== undefined) updatePayload.packedQty = Number(sh.packedQty);
    if (sh.cartonCount !== undefined) updatePayload.cartonCount = Number(sh.cartonCount);
    if (sh.cartonDimensions !== undefined) updatePayload.cartonDimensions = String(sh.cartonDimensions);
    if (sh.grossWeightKg !== undefined) updatePayload.grossWeightKg = Number(sh.grossWeightKg);
    if (sh.netWeightKg !== undefined) updatePayload.netWeightKg = Number(sh.netWeightKg);
    if (sh.shipmentDate !== undefined) updatePayload.shipmentDate = String(sh.shipmentDate);
    if (sh.transportMode !== undefined) updatePayload.transportMode = String(sh.transportMode);
    if (sh.carrierDetails !== undefined) updatePayload.carrierDetails = String(sh.carrierDetails);
    if (sh.dispatchStatus !== undefined) updatePayload.dispatchStatus = String(sh.dispatchStatus);

    const updated = await db
      .update(shipments)
      .set(updatePayload)
      .where(eq(shipments.id, id))
      .returning();
    if (!updated.length) {
      res.status(404).json({ error: 'Shipment not found.' });
      return;
    }
    await logActivity(req, 'shipments', 'UPDATE', 'shipment', id, updated[0].packingListNo);
    if (updated[0].orderId) await safeSyncOrderTna(updated[0].orderId);
    res.json(updated[0]);
  } catch (err) {
    sendError(res, err, 'Failed to update shipment.');
  }
});

app.delete('/api/shipments/:id', requireAuth, async (req: AuthRequest, res) => {
  if (!(await checkPermission(req, res, 'shipments', 'canDelete'))) return;
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid shipment ID.' });
      return;
    }
    const deleted = await db
      .delete(shipments)
      .where(eq(shipments.id, id))
      .returning({ id: shipments.id, packingListNo: shipments.packingListNo });
    if (!deleted.length) {
      res.status(404).json({ error: 'Shipment not found.' });
      return;
    }
    await logActivity(req, 'shipments', 'DELETE', 'shipment', id, deleted[0].packingListNo);
    res.json({ deleted: true });
  } catch (err) {
    sendError(res, err, 'Failed to delete shipment.');
  }
});

// ================= ACCOUNTS & FINANCE =================
app.get('/api/finance', requireAuth, async (req: AuthRequest, res) => {
  if (!(await checkPermission(req, res, 'accounts', 'canView'))) return;
  try {
    const [txns, taxes] = await Promise.all([
      db.select().from(financeTransactions).orderBy(desc(financeTransactions.entryDate), desc(financeTransactions.id)),
      db.select().from(taxConfigs).orderBy(taxConfigs.ratePct),
    ]);
    res.json({ transactions: txns, taxConfigs: taxes });
  } catch (err) {
    sendError(res, err, 'Failed to fetch finance ledger.');
  }
});

app.post('/api/finance', requireAuth, async (req: AuthRequest, res) => {
  if (!(await checkPermission(req, res, 'accounts', 'canCreate'))) return;
  try {
    const f = req.body ?? {};
    const entryType = String(f.entryType ?? 'Factory Expense');
    const baseAmount = Number(f.baseAmount ?? 0);
    const gstPct = Number(f.gstPct ?? 0);
    const gstAmount = (baseAmount * gstPct) / 100;
    const totalAmount = baseAmount + gstAmount;
    const currency = String(f.currency ?? 'INR');
    const exchangeRate = Number(f.exchangeRate) || (DEFAULT_FX_TO_INR[currency] ?? 1);
    const poIdNum = f.poId ? Number(f.poId) : null;
    let orderIdNum = f.orderId ? Number(f.orderId) : null;

    if (!orderIdNum && poIdNum) {
      const poRow = await db
        .select({ orderId: purchaseOrders.orderId })
        .from(purchaseOrders)
        .where(eq(purchaseOrders.id, poIdNum))
        .limit(1);
      if (poRow[0]?.orderId) orderIdNum = poRow[0].orderId;
    }

    // Strict Supplier Bill cap against Fixed Costing Sheet
    if (orderIdNum && isSupplierBillType(entryType)) {
      const budget = await getOrderCostBudget(orderIdNum);
      if (budget.hasFixedCost) {
        const billInr = toInr(baseAmount, currency, exchangeRate);
        if (budget.billedFinanceInr + billInr > budget.budgets.total + 1) {
          const overBy = Math.round(budget.billedFinanceInr + billInr - budget.budgets.total);
          res.status(400).json({
            error: `Blocked: Supplier bill exceeds fixed costing total (Rev ${budget.versionNo}). Fixed Budget: ₹${Math.round(budget.budgets.total).toLocaleString('en-IN')}, Already Billed: ₹${Math.round(budget.billedFinanceInr).toLocaleString('en-IN')}, This Bill: ₹${Math.round(billInr).toLocaleString('en-IN')}, Over by: ₹${overBy.toLocaleString('en-IN')}.`,
          });
          return;
        }
      }
    }

    const inserted = await db
      .insert(financeTransactions)
      .values({
        entryDate: String(f.entryDate ?? new Date().toISOString().slice(0, 10)),
        entryType,
        partyType: String(f.partyType ?? 'Internal'),
        partyName: String(f.partyName ?? ''),
        orderId: orderIdNum,
        poId: poIdNum,
        referenceNo: String(f.referenceNo ?? ''),
        baseAmount: Number(baseAmount.toFixed(2)),
        gstPct,
        gstAmount: Number(gstAmount.toFixed(2)),
        totalAmount: Number(totalAmount.toFixed(2)),
        currency,
        exchangeRate,
        paymentStatus: String(f.paymentStatus ?? 'Unpaid'),
        dueDate: String(f.dueDate ?? ''),
        notes: String(f.notes ?? ''),
      })
      .returning();
    await logActivity(req, 'accounts', 'CREATE', 'finance', inserted[0].id, `${inserted[0].entryType} ${currency} ${totalAmount}`);
    res.status(201).json(inserted[0]);
  } catch (err) {
    sendError(res, err, 'Failed to save finance transaction.');
  }
});

app.put('/api/finance/:id', requireAuth, async (req: AuthRequest, res) => {
  if (!(await checkPermission(req, res, 'accounts', 'canEdit'))) return;
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid finance entry ID.' });
      return;
    }
    const existingRows = await db.select().from(financeTransactions).where(eq(financeTransactions.id, id)).limit(1);
    const existingTx = existingRows[0];
    if (!existingTx) {
      res.status(404).json({ error: 'Finance entry not found.' });
      return;
    }

    const f = req.body ?? {};
    const updatePayload: Record<string, unknown> = {};
    if (f.paymentStatus !== undefined) updatePayload.paymentStatus = String(f.paymentStatus);
    if (f.entryDate !== undefined) updatePayload.entryDate = String(f.entryDate);
    if (f.entryType !== undefined) updatePayload.entryType = String(f.entryType);
    if (f.partyType !== undefined) updatePayload.partyType = String(f.partyType);
    if (f.partyName !== undefined) updatePayload.partyName = String(f.partyName);
    if (f.referenceNo !== undefined) updatePayload.referenceNo = String(f.referenceNo);
    if (f.dueDate !== undefined) updatePayload.dueDate = String(f.dueDate);
    if (f.notes !== undefined) updatePayload.notes = String(f.notes);
    if (f.orderId !== undefined) updatePayload.orderId = f.orderId ? Number(f.orderId) : null;
    if (f.poId !== undefined) updatePayload.poId = f.poId ? Number(f.poId) : null;

    const nextEntryType = f.entryType !== undefined ? String(f.entryType) : existingTx.entryType;
    const nextOrderId = f.orderId !== undefined ? (f.orderId ? Number(f.orderId) : null) : existingTx.orderId;
    const nextCurrency = f.currency !== undefined ? String(f.currency) : existingTx.currency;
    const nextFx = Number(f.exchangeRate) || (f.currency !== undefined ? (DEFAULT_FX_TO_INR[nextCurrency] ?? 1) : existingTx.exchangeRate);
    const nextBase = f.baseAmount !== undefined ? Number(f.baseAmount) : existingTx.baseAmount;

    if (f.currency !== undefined) {
      updatePayload.currency = nextCurrency;
      updatePayload.exchangeRate = nextFx;
    }
    if (f.baseAmount !== undefined || f.gstPct !== undefined) {
      const gstPct = f.gstPct !== undefined ? Number(f.gstPct) : existingTx.gstPct;
      const gstAmount = (nextBase * gstPct) / 100;
      const totalAmount = nextBase + gstAmount;
      updatePayload.baseAmount = Number(nextBase.toFixed(2));
      updatePayload.gstPct = gstPct;
      updatePayload.gstAmount = Number(gstAmount.toFixed(2));
      updatePayload.totalAmount = Number(totalAmount.toFixed(2));
    }

    // Strict Supplier Bill cap on edit
    if (nextOrderId && isSupplierBillType(nextEntryType)) {
      const budget = await getOrderCostBudget(nextOrderId, undefined, id);
      if (budget.hasFixedCost) {
        const billInr = toInr(nextBase, nextCurrency, nextFx);
        if (budget.billedFinanceInr + billInr > budget.budgets.total + 1) {
          const overBy = Math.round(budget.billedFinanceInr + billInr - budget.budgets.total);
          res.status(400).json({
            error: `Blocked: Updated supplier bill exceeds fixed costing total (Rev ${budget.versionNo}) by ₹${overBy.toLocaleString('en-IN')}.`,
          });
          return;
        }
      }
    }

    const updated = await db
      .update(financeTransactions)
      .set(updatePayload)
      .where(eq(financeTransactions.id, id))
      .returning();
    if (!updated.length) {
      res.status(404).json({ error: 'Finance entry not found.' });
      return;
    }
    await logActivity(req, 'accounts', 'UPDATE', 'finance', id, `${updated[0].entryType} (${updated[0].paymentStatus})`);
    res.json(updated[0]);
  } catch (err) {
    sendError(res, err, 'Failed to update finance entry.');
  }
});

app.delete('/api/finance/:id', requireAuth, async (req: AuthRequest, res) => {
  if (!(await checkPermission(req, res, 'accounts', 'canDelete'))) return;
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid finance entry ID.' });
      return;
    }
    const deleted = await db
      .delete(financeTransactions)
      .where(eq(financeTransactions.id, id))
      .returning({ id: financeTransactions.id, referenceNo: financeTransactions.referenceNo, entryType: financeTransactions.entryType });
    if (!deleted.length) {
      res.status(404).json({ error: 'Finance entry not found.' });
      return;
    }
    await logActivity(req, 'accounts', 'DELETE', 'finance', id, deleted[0].referenceNo || deleted[0].entryType);
    res.json({ deleted: true });
  } catch (err) {
    sendError(res, err, 'Failed to delete finance entry.');
  }
});

app.post('/api/tax-configs', requireAuth, async (req: AuthRequest, res) => {
  if (!(await checkPermission(req, res, 'accounts', 'canApprove'))) return;
  try {
    const t = req.body ?? {};
    const inserted = await db
      .insert(taxConfigs)
      .values({
        taxName: String(t.taxName ?? ''),
        ratePct: Number(t.ratePct ?? 0),
        hsnSac: String(t.hsnSac ?? ''),
        isDefault: Boolean(t.isDefault),
        description: String(t.description ?? ''),
      })
      .returning();
    res.status(201).json(inserted[0]);
  } catch (err) {
    sendError(res, err, 'Failed to add tax configuration.');
  }
});

// ================= HR & PAYROLL =================
app.get('/api/hr', requireAuth, async (req: AuthRequest, res) => {
  if (!(await checkPermission(req, res, 'hr', 'canView'))) return;
  try {
    const [emps, attendance] = await Promise.all([
      db.select().from(employees).orderBy(employees.empCode),
      db.select().from(attendanceLogs).orderBy(desc(attendanceLogs.logDate), desc(attendanceLogs.id)).limit(150),
    ]);
    const canSeeSalary =
      req.erpUser?.role === 'Managing Director' ||
      req.erpUser?.role === 'HR Manager' ||
      req.erpUser?.role === 'Accounts Manager';
    res.json({
      employees: emps.map((e) => ({
        ...e,
        monthlySalary: canSeeSalary ? e.monthlySalary : null,
      })),
      attendance,
      canSeeSalary,
    });
  } catch (err) {
    sendError(res, err, 'Failed to fetch HR records.');
  }
});

app.post('/api/hr/employees', requireAuth, async (req: AuthRequest, res) => {
  if (!(await checkPermission(req, res, 'hr', 'canCreate'))) return;
  try {
    const e = req.body ?? {};
    const inserted = await db
      .insert(employees)
      .values({
        empCode: e.empCode?.trim() || `EMP-${String(Date.now()).slice(-3)}`,
        fullName: String(e.fullName ?? ''),
        department: String(e.department ?? 'Sewing'),
        designation: String(e.designation ?? ''),
        joiningDate: String(e.joiningDate ?? new Date().toISOString().slice(0, 10)),
        phone: String(e.phone ?? ''),
        email: String(e.email ?? '').trim(),
        monthlySalary: Number(e.monthlySalary ?? 0),
        status: String(e.status ?? 'Active'),
        efficiencyPct: Number(e.efficiencyPct ?? 85),
      })
      .returning();
    await logActivity(req, 'hr', 'CREATE', 'employee', inserted[0].id, inserted[0].fullName);
    res.status(201).json(inserted[0]);
  } catch (err) {
    sendError(res, err, 'Failed to add employee.');
  }
});

app.put('/api/hr/employees/:id', requireAuth, async (req: AuthRequest, res) => {
  if (!(await checkPermission(req, res, 'hr', 'canEdit'))) return;
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid employee ID.' });
      return;
    }
    const e = req.body ?? {};
    const canSeeSalary =
      req.erpUser?.role === 'Managing Director' ||
      req.erpUser?.role === 'HR Manager' ||
      req.erpUser?.role === 'Accounts Manager';
    const updatePayload: Record<string, unknown> = {
      fullName: String(e.fullName ?? ''),
      department: String(e.department ?? 'Sewing'),
      designation: String(e.designation ?? ''),
      phone: String(e.phone ?? ''),
      email: String(e.email ?? '').trim(),
      status: String(e.status ?? 'Active'),
      efficiencyPct: Number(e.efficiencyPct ?? 85),
    };
    if (e.joiningDate) updatePayload.joiningDate = String(e.joiningDate);
    if (canSeeSalary && e.monthlySalary !== null && e.monthlySalary !== undefined) {
      updatePayload.monthlySalary = Number(e.monthlySalary);
    }
    const updated = await db
      .update(employees)
      .set(updatePayload)
      .where(eq(employees.id, id))
      .returning();
    if (!updated.length) {
      res.status(404).json({ error: 'Employee not found.' });
      return;
    }
    await logActivity(req, 'hr', 'UPDATE', 'employee', id, updated[0].fullName);
    res.json({
      ...updated[0],
      monthlySalary: canSeeSalary ? updated[0].monthlySalary : null,
    });
  } catch (err) {
    sendError(res, err, 'Failed to update employee.');
  }
});

app.delete('/api/hr/employees/:id', requireAuth, async (req: AuthRequest, res) => {
  if (!(await checkPermission(req, res, 'hr', 'canDelete'))) return;
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid employee ID.' });
      return;
    }
    const deleted = await db
      .delete(employees)
      .where(eq(employees.id, id))
      .returning({ id: employees.id, fullName: employees.fullName });
    if (!deleted.length) {
      res.status(404).json({ error: 'Employee not found.' });
      return;
    }
    await logActivity(req, 'hr', 'DELETE', 'employee', id, deleted[0].fullName);
    res.json({ deleted: true });
  } catch (err) {
    sendError(res, err, 'Failed to delete employee.');
  }
});

app.post('/api/hr/attendance', requireAuth, async (req: AuthRequest, res) => {
  if (!(await checkPermission(req, res, 'hr', 'canCreate'))) return;
  try {
    const a = req.body ?? {};
    const empId = Number(a.employeeId);
    if (!Number.isInteger(empId) || empId <= 0) {
      res.status(400).json({ error: 'Please select a valid employee.' });
      return;
    }
    const inserted = await db
      .insert(attendanceLogs)
      .values({
        logDate: String(a.logDate ?? new Date().toISOString().slice(0, 10)),
        employeeId: empId,
        status: String(a.status ?? 'Present'),
        shift: String(a.shift ?? 'Day'),
        overtimeHours: Math.max(0, Number(a.overtimeHours ?? 0) || 0),
        notes: String(a.notes ?? ''),
      })
      .returning();
    await logActivity(req, 'hr', 'CREATE', 'attendance', inserted[0].id, `${inserted[0].logDate} · ${inserted[0].status} (${inserted[0].shift})`);
    res.status(201).json(inserted[0]);
  } catch (err) {
    sendError(res, err, 'Failed to record attendance.');
  }
});

app.delete('/api/hr/attendance/:id', requireAuth, async (req: AuthRequest, res) => {
  if (!(await checkPermission(req, res, 'hr', 'canDelete'))) return;
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid attendance ID.' });
      return;
    }
    const deleted = await db.delete(attendanceLogs).where(eq(attendanceLogs.id, id)).returning();
    if (!deleted.length) {
      res.status(404).json({ error: 'Attendance record not found.' });
      return;
    }
    await logActivity(req, 'hr', 'DELETE', 'attendance', id, `${deleted[0].logDate} · Emp #${deleted[0].employeeId}`);
    res.json({ deleted: true });
  } catch (err) {
    sendError(res, err, 'Failed to delete attendance record.');
  }
});

// ================= AI OCR DOCUMENT MANAGEMENT =================
app.get('/api/ocr', requireAuth, async (req: AuthRequest, res) => {
  if (denyBuyer(req, res)) return;
  try {
    const rows = await db
      .select({
        id: ocrDocuments.id,
        fileName: ocrDocuments.fileName,
        mimeType: ocrDocuments.mimeType,
        docType: ocrDocuments.docType,
        extractedJson: ocrDocuments.extractedJson,
        supplierName: ocrDocuments.supplierName,
        invoiceNumber: ocrDocuments.invoiceNumber,
        invoiceDate: ocrDocuments.invoiceDate,
        totalAmount: ocrDocuments.totalAmount,
        currency: ocrDocuments.currency,
        confidenceScore: ocrDocuments.confidenceScore,
        status: ocrDocuments.status,
        postedModule: ocrDocuments.postedModule,
        postedRefId: ocrDocuments.postedRefId,
        correctionHistoryJson: ocrDocuments.correctionHistoryJson,
        uploadedBy: ocrDocuments.uploadedBy,
        createdAt: ocrDocuments.createdAt,
      })
      .from(ocrDocuments)
      .orderBy(desc(ocrDocuments.id));
    res.json(rows);
  } catch (err) {
    sendError(res, err, 'Failed to fetch OCR documents.');
  }
});

app.get('/api/ocr/:id/file', requireAuth, async (req: AuthRequest, res) => {
  if (denyBuyer(req, res)) return;
  try {
    const id = Number(req.params.id);
    const rows = await db
      .select({
        fileName: ocrDocuments.fileName,
        mimeType: ocrDocuments.mimeType,
        fileDataBase64: ocrDocuments.fileDataBase64,
      })
      .from(ocrDocuments)
      .where(eq(ocrDocuments.id, id))
      .limit(1);
    if (!rows.length) {
      res.status(404).json({ error: 'Document not found.' });
      return;
    }
    res.json(rows[0]);
  } catch (err) {
    sendError(res, err, 'Failed to retrieve original document.');
  }
});

app.post('/api/ocr/extract', requireAuth, async (req: AuthRequest, res) => {
  if (!(await checkPermission(req, res, 'ocr', 'canCreate'))) return;
  try {
    const { fileName, mimeType, docType, fileDataBase64 } = req.body ?? {};
    if (!fileDataBase64 || !mimeType) {
      res.status(400).json({ error: 'Please upload a valid PDF, JPG, or PNG file.' });
      return;
    }
    const cleanBase64 = String(fileDataBase64).includes(',')
      ? String(fileDataBase64).split(',')[1]
      : String(fileDataBase64);

    const extracted = await extractDocumentWithGemini(
      cleanBase64,
      String(mimeType),
      String(docType ?? 'Supplier Invoice'),
    );

    // Check duplicate invoice number warning
    let duplicateFound = false;
    if (extracted.invoiceNumber) {
      const dupes = await db
        .select({ id: ocrDocuments.id })
        .from(ocrDocuments)
        .where(
          and(
            ilike(ocrDocuments.invoiceNumber, extracted.invoiceNumber),
            eq(ocrDocuments.status, 'Posted'),
          ),
        )
        .limit(1);
      if (dupes.length > 0) {
        duplicateFound = true;
        extracted.warnings = [
          ...extracted.warnings,
          `Duplicate alert: Invoice ${extracted.invoiceNumber} has already been posted to ERP.`,
        ];
      }
    }

    const inserted = await db
      .insert(ocrDocuments)
      .values({
        fileName: String(fileName ?? 'document'),
        mimeType: String(mimeType),
        docType: String(docType ?? 'Supplier Invoice'),
        fileDataBase64: cleanBase64,
        extractedJson: JSON.stringify(extracted),
        supplierName: extracted.supplierName,
        invoiceNumber: extracted.invoiceNumber,
        invoiceDate: extracted.invoiceDate,
        totalAmount: extracted.totalAmount,
        currency: extracted.currency || 'INR',
        confidenceScore: extracted.confidenceScore,
        status: 'Pending Review',
        uploadedBy: req.erpUser?.fullName || req.erpUser?.email || 'User',
      })
      .returning({
        id: ocrDocuments.id,
        fileName: ocrDocuments.fileName,
        mimeType: ocrDocuments.mimeType,
        docType: ocrDocuments.docType,
        extractedJson: ocrDocuments.extractedJson,
        supplierName: ocrDocuments.supplierName,
        invoiceNumber: ocrDocuments.invoiceNumber,
        invoiceDate: ocrDocuments.invoiceDate,
        totalAmount: ocrDocuments.totalAmount,
        currency: ocrDocuments.currency,
        confidenceScore: ocrDocuments.confidenceScore,
        status: ocrDocuments.status,
        uploadedBy: ocrDocuments.uploadedBy,
        createdAt: ocrDocuments.createdAt,
      });

    await logActivity(req, 'ocr', 'EXTRACT', 'ocr_document', inserted[0].id, inserted[0].fileName);
    res.status(201).json({ document: inserted[0], duplicateFound });
  } catch (err: unknown) {
    sendError(res, err, 'Gemini OCR extraction failed.');
  }
});

app.delete('/api/ocr/:id', requireAuth, async (req: AuthRequest, res) => {
  if (!(await checkPermission(req, res, 'ocr', 'canDelete'))) return;
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid document ID.' });
      return;
    }
    const deleted = await db
      .delete(ocrDocuments)
      .where(eq(ocrDocuments.id, id))
      .returning({ id: ocrDocuments.id, fileName: ocrDocuments.fileName });
    if (!deleted.length) {
      res.status(404).json({ error: 'OCR document not found.' });
      return;
    }
    await logActivity(req, 'ocr', 'DELETE', 'ocr_document', id, deleted[0].fileName);
    res.json({ deleted: true });
  } catch (err) {
    sendError(res, err, 'Failed to delete OCR document.');
  }
});

// Verify & Save corrections + optionally post ONLY after human approval
app.post('/api/ocr/:id/post', requireAuth, async (req: AuthRequest, res) => {
  if (!(await checkPermission(req, res, 'ocr', 'canApprove'))) return;
  try {
    const id = Number(req.params.id);
    const {
      supplierName,
      invoiceNumber,
      invoiceDate,
      currency,
      totalAmount,
      taxAmount,
      targetModule,
      items,
      correctionNote,
    } = req.body ?? {};

    const [doc] = await db.select().from(ocrDocuments).where(eq(ocrDocuments.id, id)).limit(1);
    if (!doc) {
      res.status(404).json({ error: 'OCR document not found.' });
      return;
    }
    if (doc.status === 'Posted') {
      res.status(409).json({ error: 'This document has already been posted.' });
      return;
    }

    // Duplicate invoice guard
    if (invoiceNumber) {
      const dupes = await db
        .select({ id: financeTransactions.id })
        .from(financeTransactions)
        .where(ilike(financeTransactions.referenceNo, String(invoiceNumber).trim()))
        .limit(1);
      if (dupes.length > 0 && targetModule === 'accounts') {
        res.status(409).json({
          error: `Duplicate invoice prevented: reference ${invoiceNumber} already exists in Accounts.`,
        });
        return;
      }
    }

    const history = safeJsonParse<Array<Record<string, unknown>>>(doc.correctionHistoryJson, []);
    history.push({
      at: new Date().toISOString(),
      by: req.erpUser?.fullName || req.erpUser?.email,
      note: correctionNote || `Verified and posted to ${targetModule}`,
      previousInvoice: doc.invoiceNumber,
      verifiedInvoice: invoiceNumber,
    });

    let postedRefId = '';
    if (targetModule === 'accounts') {
      const baseAmount = Math.max(0, Number(totalAmount ?? 0) - Number(taxAmount ?? 0));
      const gstPct = baseAmount > 0 ? Number(((Number(taxAmount ?? 0) / baseAmount) * 100).toFixed(2)) : 0;
      const [fin] = await db
        .insert(financeTransactions)
        .values({
          entryDate: invoiceDate || new Date().toISOString().slice(0, 10),
          entryType: 'Supplier Bill',
          partyType: 'Supplier',
          partyName: String(supplierName ?? doc.supplierName ?? 'OCR Supplier'),
          referenceNo: String(invoiceNumber ?? doc.invoiceNumber ?? `OCR-${doc.id}`),
          baseAmount,
          gstPct,
          gstAmount: Number(taxAmount ?? 0),
          totalAmount: Number(totalAmount ?? 0),
          currency: String(currency ?? 'INR'),
          exchangeRate: DEFAULT_FX_TO_INR[String(currency ?? 'INR')] ?? 1,
          paymentStatus: 'Unpaid',
          notes: `Posted from verified AI OCR document: ${doc.fileName}`,
        })
        .returning();
      postedRefId = `FIN-${fin.id}`;
    }

    const updatedExtracted = {
      ...safeJsonParse<Record<string, unknown>>(doc.extractedJson, {}),
      supplierName,
      invoiceNumber,
      invoiceDate,
      currency,
      totalAmount: Number(totalAmount ?? 0),
      taxAmount: Number(taxAmount ?? 0),
      items: Array.isArray(items) ? items : [],
    };

    const [updated] = await db
      .update(ocrDocuments)
      .set({
        supplierName: String(supplierName ?? ''),
        invoiceNumber: String(invoiceNumber ?? ''),
        invoiceDate: String(invoiceDate ?? ''),
        currency: String(currency ?? 'INR'),
        totalAmount: Number(totalAmount ?? 0),
        extractedJson: JSON.stringify(updatedExtracted),
        status: targetModule === 'verify-only' ? 'Verified' : 'Posted',
        postedModule: targetModule === 'verify-only' ? '' : String(targetModule),
        postedRefId,
        correctionHistoryJson: JSON.stringify(history),
      })
      .where(eq(ocrDocuments.id, id))
      .returning({
        id: ocrDocuments.id,
        fileName: ocrDocuments.fileName,
        docType: ocrDocuments.docType,
        supplierName: ocrDocuments.supplierName,
        invoiceNumber: ocrDocuments.invoiceNumber,
        invoiceDate: ocrDocuments.invoiceDate,
        totalAmount: ocrDocuments.totalAmount,
        currency: ocrDocuments.currency,
        confidenceScore: ocrDocuments.confidenceScore,
        status: ocrDocuments.status,
        postedModule: ocrDocuments.postedModule,
        postedRefId: ocrDocuments.postedRefId,
        correctionHistoryJson: ocrDocuments.correctionHistoryJson,
        uploadedBy: ocrDocuments.uploadedBy,
        createdAt: ocrDocuments.createdAt,
      });

    await logActivity(req, 'ocr', 'POST', 'ocr_document', id, `Posted to ${targetModule} (${postedRefId || 'Verified'})`);
    res.json(updated);
  } catch (err) {
    sendError(res, err, 'Failed to post verified OCR document.');
  }
});

// ================= AI INTELLIGENT ERP REPORT =================
app.post('/api/ai/insight', requireAuth, async (req: AuthRequest, res) => {
  try {
    const question = typeof req.body?.question === 'string' ? req.body.question : '';
    const [allOrders, allItems, allSamples, allQuality, allFinance, allPos] = await Promise.all([
      db.select().from(orders),
      db.select().from(inventoryItems),
      db.select().from(samples),
      db.select().from(qualityInspections),
      db.select().from(financeTransactions),
      db.select().from(purchaseOrders),
    ]);

    const summary = JSON.stringify({
      totalOrders: allOrders.length,
      runningOrders: allOrders
        .filter((o) => o.status !== 'Shipped' && o.status !== 'Cancelled')
        .map((o) => ({ orderNo: o.orderNo, style: o.styleNumber, qty: o.orderQty, status: o.status, shipDate: o.shipmentDate })),
      lowStockItems: allItems
        .filter((i) => i.balanceQty <= i.minStockLevel)
        .map((i) => ({ code: i.itemCode, name: i.itemName, balance: i.balanceQty, min: i.minStockLevel, unit: i.unit })),
      pendingSamples: allSamples
        .filter((s) => !['Approved', 'Rejected'].includes(s.approvalStatus))
        .map((s) => ({ style: s.styleNumber, type: s.sampleType, due: s.dueDate, status: s.approvalStatus })),
      openQualityCaps: allQuality
        .filter((q) => q.status === 'Open CAP' || q.status === 'Fail')
        .map((q) => ({ type: q.inspectionType, defect: q.defectCategory, dept: q.responsibleDept })),
      pendingPurchaseOrders: allPos
        .filter((p) => !['Paid', 'Cancelled', 'GRN Received'].includes(p.status))
        .map((p) => ({ po: p.poNumber, status: p.status, total: p.totalAmount, currency: p.currency })),
      unpaidBuyerInvoices: allFinance
        .filter((f) => f.entryType === 'Buyer Invoice' && f.paymentStatus !== 'Paid')
        .map((f) => ({ ref: f.referenceNo, party: f.partyName, total: f.totalAmount, currency: f.currency })),
      unpaidSupplierBills: allFinance
        .filter((f) => f.entryType === 'Supplier Bill' && f.paymentStatus !== 'Paid')
        .map((f) => ({ ref: f.referenceNo, party: f.partyName, total: f.totalAmount, currency: f.currency })),
    });

    const insight = await generateManagementInsightWithGemini(summary, question);
    res.json({ insight });
  } catch (err: unknown) {
    sendError(res, err, 'Failed to generate AI report.');
  }
});

// ================= ADMIN: USERS, SESSIONS, PERMISSIONS, ACTIVITY LOGS =================
app.get('/api/admin', requireAuth, async (req: AuthRequest, res) => {
  if (!(await checkPermission(req, res, 'admin', 'canView'))) return;
  try {
    await ensureRolePermissionsSeeded();
    const [allUsers, allBuyers, allSuppliers, perms, userPermRows, activeSessionRows, recentSessionRows, logs] =
      await Promise.all([
        db.select(publicUserColumns).from(users).orderBy(users.id),
        db
          .select({
            id: buyers.id,
            buyerCode: buyers.buyerCode,
            companyName: buyers.companyName,
            contactPerson: buyers.contactPerson,
            email: buyers.email,
            country: buyers.country,
          })
          .from(buyers)
          .orderBy(buyers.companyName),
        db
          .select({
            id: suppliers.id,
            supplierCode: suppliers.supplierCode,
            companyName: suppliers.companyName,
            category: suppliers.category,
            contactPerson: suppliers.contactPerson,
            email: suppliers.email,
            city: suppliers.city,
          })
          .from(suppliers)
          .orderBy(suppliers.companyName),
        db.select().from(rolePermissions).orderBy(rolePermissions.role, rolePermissions.moduleKey),
        db.select().from(userPermissions).orderBy(userPermissions.userId, userPermissions.moduleKey),
        db
          .select()
          .from(userSessions)
          .where(eq(userSessions.status, 'Active'))
          .orderBy(desc(userSessions.lastActivityAt)),
        db
          .select()
          .from(userSessions)
          .orderBy(desc(userSessions.loginAt))
          .limit(200),
        db.select().from(activityLogs).orderBy(desc(activityLogs.id)).limit(250),
      ]);

    const nowMs = Date.now();
    const validActiveSessions = activeSessionRows.filter((s) => new Date(s.expiresAt).getTime() > nowMs);
    const activeSessionCountByUser = new Map<number, number>();
    const onlineUsersSet = new Set<number>();
    for (const s of validActiveSessions) {
      activeSessionCountByUser.set(s.userId, (activeSessionCountByUser.get(s.userId) ?? 0) + 1);
      onlineUsersSet.add(s.userId);
    }

    const customPermCountByUser = new Map<number, number>();
    for (const p of userPermRows) {
      customPermCountByUser.set(p.userId, (customPermCountByUser.get(p.userId) ?? 0) + 1);
    }

    const todayStr = new Date().toISOString().slice(0, 10);
    const totalLoginsToday = recentSessionRows.filter(
      (s) => s.loginAt && new Date(s.loginAt).toISOString().slice(0, 10) === todayStr,
    ).length;

    const enrichedUsers = allUsers.map((u) => ({
      ...formatUserResponse(u),
      activeSessionsCount: activeSessionCountByUser.get(u.id) ?? 0,
      customPermCount: customPermCountByUser.get(u.id) ?? 0,
    }));

    res.json({
      users: enrichedUsers,
      buyers: allBuyers,
      suppliers: allSuppliers,
      permissions: perms,
      userPermissions: userPermRows,
      activeSessions: validActiveSessions,
      sessionHistory: recentSessionRows,
      activityLogs: logs,
      stats: {
        totalUsers: allUsers.length,
        activeUsers: allUsers.filter((u) => u.isActive).length,
        inactiveUsers: allUsers.filter((u) => !u.isActive).length,
        activeSessionsNow: validActiveSessions.length,
        uniqueUsersOnlineNow: onlineUsersSet.size,
        totalLoginsToday,
      },
    });
  } catch (err) {
    sendError(res, err, 'Failed to fetch admin configuration.');
  }
});

app.post('/api/admin/users', requireAuth, async (req: AuthRequest, res) => {
  if (!(await checkPermission(req, res, 'admin', 'canCreate'))) return;
  try {
    const body = req.body ?? {};
    const username = sanitizeUsername(String(body.username ?? ''));
    if (!isValidUsername(username)) {
      res.status(400).json({
        error: 'Username must be 3–48 characters using lowercase letters, numbers, dots, underscores, or hyphens.',
      });
      return;
    }

    const plainPassword =
      typeof body.password === 'string' && body.password.trim().length > 0
        ? body.password.trim()
        : generateStrongPassword(10);
    if (plainPassword.length < 6) {
      res.status(400).json({ error: 'Password must be at least 6 characters.' });
      return;
    }

    const role = String(body.role ?? 'Merchandiser');
    if (!(ERP_ROLES as readonly string[]).includes(role)) {
      res.status(400).json({ error: 'Please select a valid ERP role.' });
      return;
    }

    // Enforce single Admin (Managing Director) account
    if (role === 'Managing Director') {
      const existingAdmin = await db
        .select({ id: users.id, username: users.username })
        .from(users)
        .where(eq(users.role, 'Managing Director'))
        .limit(1);
      if (existingAdmin.length > 0) {
        res.status(400).json({
          error: 'Only 1 Admin (Managing Director) account is allowed. Create Merchandiser or staff Unique IDs instead.',
        });
        return;
      }
    }

    const fullName = String(body.fullName ?? '').trim();
    const email = String(body.email ?? `${username}@ayngaranapparels.local`).trim().toLowerCase();
    const department =
      String(body.department ?? '').trim() ||
      (role === 'Buyer'
        ? 'Buyer Portal'
        : role === 'Supplier'
          ? 'Supplier Portal'
          : role.includes('Merchandis')
            ? 'Merchandising'
            : 'Operations');
    const buyerId = role === 'Buyer' && body.buyerId ? Number(body.buyerId) : null;
    if (role === 'Buyer' && (!buyerId || !Number.isInteger(buyerId) || buyerId <= 0)) {
      res.status(400).json({ error: 'Please select a Buyer to link this Buyer Portal login.' });
      return;
    }
    const supplierId = role === 'Supplier' && body.supplierId ? Number(body.supplierId) : null;
    if (role === 'Supplier' && (!supplierId || !Number.isInteger(supplierId) || supplierId <= 0)) {
      res.status(400).json({ error: 'Please select a Supplier to link this Supplier Portal login.' });
      return;
    }

    // Check username uniqueness (case-insensitive)
    const dupUser = await db
      .select({ id: users.id })
      .from(users)
      .where(sql`lower(coalesce(${users.username}, '')) = ${username}`)
      .limit(1);
    if (dupUser.length > 0) {
      res.status(409).json({ error: `Username "${username}" is already in use. Choose another username.` });
      return;
    }

    // Enforce 1 dedicated login per Buyer and verify buyer exists
    if (role === 'Buyer' && buyerId) {
      const [buyerExists] = await db
        .select({ id: buyers.id })
        .from(buyers)
        .where(eq(buyers.id, buyerId))
        .limit(1);
      if (!buyerExists) {
        res.status(400).json({ error: 'Selected buyer does not exist.' });
        return;
      }
      const existingForBuyer = await db
        .select({ id: users.id, username: users.username })
        .from(users)
        .where(and(eq(users.role, 'Buyer'), eq(users.buyerId, buyerId)))
        .limit(1);
      if (existingForBuyer.length > 0) {
        res.status(409).json({
          error: `This buyer already has a dedicated login (${existingForBuyer[0].username || 'User #' + existingForBuyer[0].id}). Edit or reset that account instead.`,
        });
        return;
      }
    }

    // Enforce 1 dedicated login per Supplier
    if (role === 'Supplier' && supplierId) {
      const [supExists] = await db
        .select({ id: suppliers.id })
        .from(suppliers)
        .where(eq(suppliers.id, supplierId))
        .limit(1);
      if (!supExists) {
        res.status(400).json({ error: 'Selected supplier does not exist.' });
        return;
      }
      const existingForSupplier = await db
        .select({ id: users.id, username: users.username })
        .from(users)
        .where(and(eq(users.role, 'Supplier'), eq(users.supplierId, supplierId)))
        .limit(1);
      if (existingForSupplier.length > 0) {
        res.status(409).json({
          error: `This supplier already has a dedicated login (${existingForSupplier[0].username || 'User #' + existingForSupplier[0].id}). Edit or reset that account instead.`,
        });
        return;
      }
    }

    const isMerchRole = role === 'Merchandiser' || role === 'Merchandising Manager';
    const assignedBuyerIds = isMerchRole ? parseAssignedBuyerIds(body.assignedBuyerIds) : [];

    const uid = `local_${crypto.randomBytes(12).toString('hex')}`;
    const [created] = await db
      .insert(users)
      .values({
        uid,
        username,
        passwordHash: await hashPasswordAsync(plainPassword),
        email,
        fullName: fullName || username,
        role,
        department,
        buyerId,
        assignedBuyerIds: JSON.stringify(assignedBuyerIds),
        supplierId,
        authProvider: 'local',
        isActive: body.isActive !== false,
        mustChangePassword: body.mustChangePassword !== false,
        version: 1,
      })
      .returning(publicUserColumns);

    if (isMerchRole && assignedBuyerIds.length > 0) {
      const merchDisplayName = (fullName || username).trim();
      await db
        .update(buyers)
        .set({ merchandiserName: merchDisplayName })
        .where(inArray(buyers.id, assignedBuyerIds));
      await db
        .update(orders)
        .set({ merchandiserName: merchDisplayName })
        .where(inArray(orders.buyerId, assignedBuyerIds));
    }

    await logActivity(
      req,
      'admin',
      'CREATE_USER',
      'user',
      created.id,
      `Created ${role} login: ${username}${buyerId ? ` (Buyer #${buyerId})` : ''}${assignedBuyerIds.length ? ` (Assigned Buyers: ${assignedBuyerIds.join(', ')})` : ''}${supplierId ? ` (Supplier #${supplierId})` : ''}`,
    );

    res.status(201).json({
      user: formatUserResponse(created),
      generatedPassword: plainPassword,
    });
  } catch (err) {
    sendError(res, err, 'Failed to create user login.');
  }
});

// One-click generator: create unique Merchandiser IDs (default 15, max 50) with random salted passwords
app.post('/api/admin/users/generate-merchandisers', requireAuth, async (req: AuthRequest, res) => {
  if (!(await checkPermission(req, res, 'admin', 'canCreate'))) return;
  try {
    const requestedCount = Number(req.body?.count ?? 15);
    const count = Math.min(Math.max(Number.isFinite(requestedCount) ? Math.floor(requestedCount) : 15, 1), 50);
    const rawPrefix = sanitizeUsername(String(req.body?.prefix ?? 'merch')).replace(/\.+$/g, '') || 'merch';

    const existingUsers = await db
      .select({ username: users.username })
      .from(users);
    const takenUsernames = new Set(
      existingUsers.map((u) => (u.username || '').toLowerCase()).filter(Boolean),
    );

    const credentials: Array<{
      id: number;
      fullName: string;
      username: string;
      password: string;
      email: string;
      role: string;
    }> = [];

    let seq = 1;
    for (let i = 0; i < count; i++) {
      let candidate = '';
      let displaySeq = '';
      while (!candidate) {
        const padded = String(seq).padStart(2, '0');
        const nextId = sanitizeUsername(`${rawPrefix}.${padded}`);
        seq += 1;
        if (isValidUsername(nextId) && !takenUsernames.has(nextId)) {
          candidate = nextId;
          displaySeq = padded;
        }
      }
      takenUsernames.add(candidate);

      const plainPassword = generateStrongPassword(10);
      const uid = `local_${crypto.randomBytes(12).toString('hex')}`;
      const email = `${candidate}@ayngaranapparels.local`;
      const fullName = `Merchandiser ${displaySeq}`;

      const [created] = await db
        .insert(users)
        .values({
          uid,
          username: candidate,
          passwordHash: hashPassword(plainPassword),
          email,
          fullName,
          role: 'Merchandiser',
          department: 'Merchandising',
          buyerId: null,
          authProvider: 'local',
          isActive: true,
        })
        .returning(publicUserColumns);

      credentials.push({
        id: created.id,
        fullName,
        username: candidate,
        password: plainPassword,
        email,
        role: 'Merchandiser',
      });
    }

    await logActivity(
      req,
      'admin',
      'BULK_CREATE_MERCH_USERS',
      'user',
      '',
      `Generated ${credentials.length} Merchandiser Unique ID(s) with prefix "${rawPrefix}"`,
    );

    res.status(201).json({ credentials });
  } catch (err) {
    sendError(res, err, 'Failed to generate Merchandiser login IDs.');
  }
});

// One-click generator: create 1 separate login ID per unlinked Buyer (default up to 15, max 50)
app.post('/api/admin/users/generate-buyers', requireAuth, async (req: AuthRequest, res) => {
  if (!(await checkPermission(req, res, 'admin', 'canCreate'))) return;
  try {
    const requestedLimit = Number(req.body?.limit ?? 15);
    const maxCount = Math.min(Math.max(Number.isFinite(requestedLimit) ? requestedLimit : 15, 1), 50);

    const [allBuyers, existingUsers] = await Promise.all([
      db.select().from(buyers).orderBy(buyers.id),
      db.select({ id: users.id, username: users.username, role: users.role, buyerId: users.buyerId }).from(users),
    ]);

    const takenUsernames = new Set(
      existingUsers.map((u) => (u.username || '').toLowerCase()).filter(Boolean),
    );
    const linkedBuyerIds = new Set(
      existingUsers.filter((u) => u.role === 'Buyer' && u.buyerId).map((u) => Number(u.buyerId)),
    );

    const unlinkedBuyers = allBuyers.filter((b) => !linkedBuyerIds.has(b.id)).slice(0, maxCount);
    if (unlinkedBuyers.length === 0) {
      res.status(400).json({ error: 'All existing buyers already have dedicated user logins.' });
      return;
    }

    const credentials: Array<{
      id: number;
      buyerId: number;
      buyerCode: string;
      buyerName: string;
      username: string;
      password: string;
      email: string;
      role: string;
    }> = [];

    for (const buyer of unlinkedBuyers) {
      const codePart = sanitizeUsername(buyer.buyerCode || `buyer.${buyer.id}`).slice(0, 14);
      const namePart = sanitizeUsername(buyer.companyName.split(/\s+/)[0] || 'buyer').slice(0, 14);
      let candidate = sanitizeUsername(`${namePart}.${codePart}`) || `buyer.${buyer.id}`;
      let suffix = 1;
      while (takenUsernames.has(candidate) || !isValidUsername(candidate)) {
        candidate = sanitizeUsername(`${namePart}.${buyer.id}.${suffix}`);
        suffix += 1;
      }
      takenUsernames.add(candidate);

      const plainPassword = generateStrongPassword(10);
      const uid = `local_${crypto.randomBytes(12).toString('hex')}`;
      const email = buyer.email?.trim() ? buyer.email.trim().toLowerCase() : `${candidate}@buyer.ayngaran.local`;

      const [created] = await db
        .insert(users)
        .values({
          uid,
          username: candidate,
          passwordHash: hashPassword(plainPassword),
          email,
          fullName: buyer.contactPerson?.trim() || buyer.companyName,
          role: 'Buyer',
          department: 'Buyer Portal',
          buyerId: buyer.id,
          authProvider: 'local',
          isActive: true,
        })
        .returning(publicUserColumns);

      credentials.push({
        id: created.id,
        buyerId: buyer.id,
        buyerCode: buyer.buyerCode,
        buyerName: buyer.companyName,
        username: candidate,
        password: plainPassword,
        email,
        role: 'Buyer',
      });
    }

    await logActivity(
      req,
      'admin',
      'BULK_CREATE_BUYER_USERS',
      'user',
      '',
      `Generated ${credentials.length} separate Buyer login ID(s)`,
    );

    res.status(201).json({ credentials });
  } catch (err) {
    sendError(res, err, 'Failed to generate buyer login IDs.');
  }
});

// One-click 50-user (or custom 1–200) unique ERP account generator across all departments
const BULK_ROLE_BLUEPRINT: Array<{ role: string; department: string; prefix: string; title: string; count: number }> = [
  { role: 'General Manager', department: 'Management', prefix: 'gm', title: 'General Manager', count: 2 },
  { role: 'Merchandising Manager', department: 'Merchandising', prefix: 'mm', title: 'Merchandising Manager', count: 3 },
  { role: 'Merchandiser', department: 'Merchandising', prefix: 'mer', title: 'Merchandiser', count: 8 },
  { role: 'Purchase Manager', department: 'Purchasing', prefix: 'pm', title: 'Purchase Manager', count: 2 },
  { role: 'Purchase Executive', department: 'Purchasing', prefix: 'pur', title: 'Purchase Executive', count: 3 },
  { role: 'Fabric Manager', department: 'Fabric', prefix: 'fab', title: 'Fabric Manager', count: 3 },
  { role: 'Stores In-charge', department: 'Stores', prefix: 'str', title: 'Stores In-charge', count: 3 },
  { role: 'Trims Manager', department: 'Trims', prefix: 'trm', title: 'Trims Manager', count: 2 },
  { role: 'Sampling Manager', department: 'Sampling', prefix: 'smp', title: 'Sampling Manager', count: 2 },
  { role: 'Production Manager', department: 'Production', prefix: 'prd', title: 'Production Manager', count: 2 },
  { role: 'Cutting Supervisor', department: 'Cutting', prefix: 'cut', title: 'Cutting Supervisor', count: 3 },
  { role: 'Printing Supervisor', department: 'Printing', prefix: 'prt', title: 'Printing Supervisor', count: 2 },
  { role: 'Embroidery Supervisor', department: 'Embroidery', prefix: 'emb', title: 'Embroidery Supervisor', count: 2 },
  { role: 'Sewing Supervisor', department: 'Sewing', prefix: 'sew', title: 'Sewing Supervisor', count: 4 },
  { role: 'Finishing Supervisor', department: 'Finishing', prefix: 'fin', title: 'Finishing Supervisor', count: 2 },
  { role: 'Quality Manager', department: 'Quality', prefix: 'qc', title: 'Quality Manager', count: 3 },
  { role: 'Packing & Dispatch Manager', department: 'Packing & Dispatch', prefix: 'pck', title: 'Packing & Dispatch', count: 2 },
  { role: 'Accounts Manager', department: 'Accounts', prefix: 'acc', title: 'Accounts Manager', count: 1 },
  { role: 'HR Manager', department: 'HR', prefix: 'hr', title: 'HR Manager', count: 1 },
];

app.post('/api/admin/users/generate-50', requireAuth, async (req: AuthRequest, res) => {
  if (!(await checkPermission(req, res, 'admin', 'canCreate'))) return;
  try {
    const rawCount = Number(req.body?.count ?? 50);
    const targetCount = Number.isInteger(rawCount) ? Math.min(200, Math.max(1, rawCount)) : 50;
    const mode = req.body?.mode === 'topup' ? 'topup' : 'create';

    const existingRows = await db.select({ username: users.username, email: users.email, role: users.role }).from(users);
    const existingNames = new Set(
      existingRows.map((r) => String(r.username || '').toLowerCase()).filter(Boolean),
    );
    const currentTotal = existingRows.length;
    const needed = mode === 'topup' ? Math.max(0, targetCount - currentTotal) : targetCount;

    if (needed === 0) {
      res.json({
        createdCount: 0,
        totalUsers: currentTotal,
        credentials: [],
        message: `Workspace already has ${currentTotal} user accounts (minimum ${targetCount} met).`,
      });
      return;
    }

    // Build flat role slots scaling blueprint cleanly for 50 to 200 users
    const slots: Array<{ role: string; department: string; prefix: string; title: string }> = [];
    while (slots.length < needed) {
      for (const b of BULK_ROLE_BLUEPRINT) {
        for (let k = 0; k < b.count && slots.length < needed; k++) {
          slots.push({ role: b.role, department: b.department, prefix: b.prefix, title: b.title });
        }
      }
    }

    const counters = new Map<string, number>();
    const pendingToInsert: Array<{
      slot: (typeof slots)[number];
      username: string;
      email: string;
      fullName: string;
      tempPassword: string;
      uid: string;
    }> = [];

    for (const slot of slots) {
      let num = (counters.get(slot.prefix) ?? 0) + 1;
      let candidate = `${slot.prefix}${String(num).padStart(2, '0')}`;
      while (existingNames.has(candidate)) {
        num++;
        candidate = `${slot.prefix}${String(num).padStart(2, '0')}`;
      }
      counters.set(slot.prefix, num);
      existingNames.add(candidate);
      pendingToInsert.push({
        slot,
        username: candidate,
        email: `${candidate}@ayngaranapparels.local`,
        fullName: `${slot.title} ${String(num).padStart(2, '0')}`,
        tempPassword: generateStrongPassword(10),
        uid: `local_${crypto.randomBytes(12).toString('hex')}`,
      });
    }

    // Hash passwords concurrently in batches of 10 using async scrypt (never blocks event loop)
    const credentials: Array<{
      username: string;
      password: string;
      fullName: string;
      email: string;
      role: string;
      department: string;
    }> = [];

    for (let i = 0; i < pendingToInsert.length; i += 10) {
      const batch = pendingToInsert.slice(i, i + 10);
      const hashedBatch = await Promise.all(
        batch.map(async (item) => ({
          ...item,
          passwordHash: await hashPasswordAsync(item.tempPassword),
        })),
      );

      await db.transaction(async (tx) => {
        await tx.insert(users).values(
          hashedBatch.map((item) => ({
            uid: item.uid,
            username: item.username,
            passwordHash: item.passwordHash,
            email: item.email,
            fullName: item.fullName,
            role: item.slot.role,
            department: item.slot.department,
            assignedBuyerIds: '[]',
            authProvider: 'local',
            isActive: true,
            mustChangePassword: true,
            version: 1,
          })),
        );
      });

      for (const item of hashedBatch) {
        credentials.push({
          username: item.username,
          password: item.tempPassword,
          fullName: item.fullName,
          email: item.email,
          role: item.slot.role,
          department: item.slot.department,
        });
      }
    }

    await logActivity(
      req,
      'admin',
      'GENERATE_BULK_USERS',
      'user',
      String(credentials.length),
      `Generated ${credentials.length} unique ERP user accounts across departments (mode: ${mode})`,
    );

    res.status(201).json({
      createdCount: credentials.length,
      totalUsers: currentTotal + credentials.length,
      credentials,
    });
  } catch (err) {
    sendError(res, err, 'Failed to generate bulk user accounts.');
  }
});

// Live sessions & login/logout history monitoring
app.get('/api/admin/sessions', requireAuth, async (req: AuthRequest, res) => {
  if (!(await checkPermission(req, res, 'admin', 'canView'))) return;
  try {
    const statusFilter = String(req.query.status ?? '').trim();
    const userFilter = String(req.query.search ?? '').trim().toLowerCase();
    const rows = await db
      .select()
      .from(userSessions)
      .orderBy(desc(userSessions.loginAt))
      .limit(300);

    const filtered = rows.filter((s) => {
      if (statusFilter && statusFilter !== 'All' && s.status !== statusFilter) return false;
      if (userFilter) {
        const hay = `${s.username} ${s.userRole} ${s.deviceInfo} ${s.ipAddress}`.toLowerCase();
        if (!hay.includes(userFilter)) return false;
      }
      return true;
    });

    res.json({ sessions: filtered });
  } catch (err) {
    sendError(res, err, 'Failed to load session history.');
  }
});

app.post('/api/admin/sessions/:sessionId/revoke', requireAuth, async (req: AuthRequest, res) => {
  if (!(await checkPermission(req, res, 'admin', 'canEdit'))) return;
  try {
    const sessionId = String(req.params.sessionId ?? '').trim();
    if (!sessionId) {
      res.status(400).json({ error: 'Invalid session ID.' });
      return;
    }
    const [updated] = await db
      .update(userSessions)
      .set({ status: 'Revoked', logoutAt: new Date() })
      .where(and(eq(userSessions.sessionId, sessionId), eq(userSessions.status, 'Active')))
      .returning();
    if (!updated) {
      res.status(404).json({ error: 'Active session not found or already closed.' });
      return;
    }
    clearSessionTouchCache(sessionId);
    await logActivity(req, 'admin', 'FORCE_LOGOUT', 'session', sessionId, `Force signed out ${updated.username} (${updated.deviceInfo})`);
    res.json({ revoked: true, session: updated });
  } catch (err) {
    sendError(res, err, 'Failed to revoke session.');
  }
});

app.post('/api/admin/users/:id/revoke-sessions', requireAuth, async (req: AuthRequest, res) => {
  if (!(await checkPermission(req, res, 'admin', 'canEdit'))) return;
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid user ID.' });
      return;
    }
    const count = await revokeAllSessionsForUser(id, 'Revoked');
    await logActivity(req, 'admin', 'FORCE_LOGOUT_ALL', 'user', id, `Revoked ${count} active session(s)`);
    res.json({ revokedCount: count });
  } catch (err) {
    sendError(res, err, 'Failed to revoke user sessions.');
  }
});

// Per-user module permission overrides (Super Admin control)
app.get('/api/admin/users/:id/permissions', requireAuth, async (req: AuthRequest, res) => {
  if (!(await checkPermission(req, res, 'admin', 'canView'))) return;
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid user ID.' });
      return;
    }
    const [target] = await db.select(publicUserColumns).from(users).where(eq(users.id, id)).limit(1);
    if (!target) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }
    const [roleDefaults, overrides] = await Promise.all([
      getPermissionsForRole(target.role),
      db.select().from(userPermissions).where(eq(userPermissions.userId, id)),
    ]);
    const overrideMap = new Map<string, typeof userPermissions.$inferSelect>();
    for (const o of overrides) overrideMap.set(o.moduleKey, o);

    const modules = ERP_MODULES.map((m) => {
      const ov = overrideMap.get(m.key);
      const base = roleDefaults[m.key] ?? getDefaultPermissionForRole(target.role, m.key);
      return {
        moduleKey: m.key,
        label: m.label,
        isOverridden: Boolean(ov),
        canView: ov ? ov.canView : base.canView,
        canCreate: ov ? ov.canCreate : base.canCreate,
        canEdit: ov ? ov.canEdit : base.canEdit,
        canApprove: ov ? ov.canApprove : base.canApprove,
        canDelete: ov ? ov.canDelete : base.canDelete,
        canExport: ov ? ov.canExport : base.canExport,
        roleDefault: base,
      };
    });

    res.json({ user: formatUserResponse(target), modules });
  } catch (err) {
    sendError(res, err, 'Failed to load user permissions.');
  }
});

app.put('/api/admin/users/:id/permissions', requireAuth, async (req: AuthRequest, res) => {
  if (!(await checkPermission(req, res, 'admin', 'canEdit'))) return;
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid user ID.' });
      return;
    }
    const { moduleKey, canView, canCreate, canEdit, canApprove, canDelete, canExport } = req.body ?? {};
    const validModule = ERP_MODULES.some((m) => m.key === moduleKey);
    if (!validModule) {
      res.status(400).json({ error: 'Invalid module key.' });
      return;
    }
    const [target] = await db.select({ id: users.id, username: users.username, role: users.role }).from(users).where(eq(users.id, id)).limit(1);
    if (!target) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }
    const [saved] = await db
      .insert(userPermissions)
      .values({
        userId: id,
        moduleKey: String(moduleKey),
        canView: Boolean(canView),
        canCreate: Boolean(canCreate),
        canEdit: Boolean(canEdit),
        canApprove: Boolean(canApprove),
        canDelete: Boolean(canDelete),
        canExport: Boolean(canExport),
        updatedBy: req.erpUser?.username || req.erpUser?.email || 'admin',
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: [userPermissions.userId, userPermissions.moduleKey],
        set: {
          canView: Boolean(canView),
          canCreate: Boolean(canCreate),
          canEdit: Boolean(canEdit),
          canApprove: Boolean(canApprove),
          canDelete: Boolean(canDelete),
          canExport: Boolean(canExport),
          updatedBy: req.erpUser?.username || req.erpUser?.email || 'admin',
          updatedAt: new Date(),
        },
      })
      .returning();
    await logActivity(
      req,
      'admin',
      'UPDATE_USER_PERM',
      'user_permission',
      `${id}:${moduleKey}`,
      `Set custom ${moduleKey} permissions for ${target.username || id}`,
    );
    res.json(saved);
  } catch (err) {
    sendError(res, err, 'Failed to update user permission.');
  }
});

app.delete('/api/admin/users/:id/permissions', requireAuth, async (req: AuthRequest, res) => {
  if (!(await checkPermission(req, res, 'admin', 'canEdit'))) return;
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid user ID.' });
      return;
    }
    const moduleKey = String(req.query.moduleKey ?? '').trim();
    if (moduleKey) {
      await db
        .delete(userPermissions)
        .where(and(eq(userPermissions.userId, id), eq(userPermissions.moduleKey, moduleKey)));
    } else {
      await db.delete(userPermissions).where(eq(userPermissions.userId, id));
    }
    await logActivity(
      req,
      'admin',
      'CLEAR_USER_PERM',
      'user_permission',
      moduleKey ? `${id}:${moduleKey}` : String(id),
      moduleKey ? `Reset ${moduleKey} override to role default` : 'Reset all custom overrides to role defaults',
    );
    res.json({ cleared: true });
  } catch (err) {
    sendError(res, err, 'Failed to clear user permission overrides.');
  }
});

app.put('/api/admin/users/:id', requireAuth, async (req: AuthRequest, res) => {
  if (!(await checkPermission(req, res, 'admin', 'canEdit'))) return;
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid user ID.' });
      return;
    }

    const existingRows = await db.select().from(users).where(eq(users.id, id)).limit(1);
    const existing = existingRows[0];
    if (!existing) {
      res.status(404).json({ error: 'User account not found.' });
      return;
    }

    const { role, department, isActive, fullName, email, username, buyerId, supplierId, password } = req.body ?? {};
    const nextRole = role ? String(role) : existing.role;
    if (!(ERP_ROLES as readonly string[]).includes(nextRole)) {
      res.status(400).json({ error: 'Please select a valid ERP role.' });
      return;
    }

    // Prevent self-lockout and enforce single Admin account
    if (req.erpUser?.id === id) {
      if (isActive === false) {
        res.status(400).json({ error: 'You cannot deactivate your own admin account.' });
        return;
      }
      if (existing.role === 'Managing Director' && nextRole !== 'Managing Director') {
        res.status(400).json({ error: 'You cannot remove your own Managing Director role.' });
        return;
      }
    }
    if (existing.role !== 'Managing Director' && nextRole === 'Managing Director') {
      const existingAdmin = await db
        .select({ id: users.id })
        .from(users)
        .where(sql`${users.role} = 'Managing Director' AND ${users.id} <> ${id}`)
        .limit(1);
      if (existingAdmin.length > 0) {
        res.status(400).json({
          error: 'Only 1 Admin (Managing Director) account is allowed.',
        });
        return;
      }
    }

    let nextUsername = existing.username;
    if (typeof username === 'string' && username.trim() !== '') {
      const cleaned = sanitizeUsername(username);
      if (!isValidUsername(cleaned)) {
        res.status(400).json({ error: 'Username must be 3–48 characters (lowercase letters, numbers, . _ -).' });
        return;
      }
      const dup = await db
        .select({ id: users.id })
        .from(users)
        .where(sql`lower(coalesce(${users.username}, '')) = ${cleaned} AND ${users.id} <> ${id}`)
        .limit(1);
      if (dup.length > 0) {
        res.status(409).json({ error: `Username "${cleaned}" is already taken.` });
        return;
      }
      nextUsername = cleaned;
    }

    const nextBuyerId =
      nextRole === 'Buyer'
        ? buyerId !== undefined
          ? buyerId
            ? Number(buyerId)
            : null
          : existing.buyerId
        : null;

    if (nextRole === 'Buyer') {
      if (!nextBuyerId || !Number.isInteger(nextBuyerId) || nextBuyerId <= 0) {
        res.status(400).json({ error: 'Please select a Buyer to link this Buyer Portal login.' });
        return;
      }
      const [buyerExists] = await db
        .select({ id: buyers.id })
        .from(buyers)
        .where(eq(buyers.id, nextBuyerId))
        .limit(1);
      if (!buyerExists) {
        res.status(400).json({ error: 'Selected buyer does not exist.' });
        return;
      }
      const dupBuyer = await db
        .select({ id: users.id, username: users.username })
        .from(users)
        .where(sql`${users.role} = 'Buyer' AND ${users.buyerId} = ${nextBuyerId} AND ${users.id} <> ${id}`)
        .limit(1);
      if (dupBuyer.length > 0) {
        res.status(409).json({
          error: `This buyer is already assigned to login "${dupBuyer[0].username || 'User #' + dupBuyer[0].id}".`,
        });
        return;
      }
    }

    const nextSupplierId =
      nextRole === 'Supplier'
        ? supplierId !== undefined
          ? supplierId
            ? Number(supplierId)
            : null
          : existing.supplierId
        : null;

    if (nextRole === 'Supplier') {
      if (!nextSupplierId || !Number.isInteger(nextSupplierId) || nextSupplierId <= 0) {
        res.status(400).json({ error: 'Please select a Supplier to link this Supplier Portal login.' });
        return;
      }
      const dupSupplier = await db
        .select({ id: users.id, username: users.username })
        .from(users)
        .where(sql`${users.role} = 'Supplier' AND ${users.supplierId} = ${nextSupplierId} AND ${users.id} <> ${id}`)
        .limit(1);
      if (dupSupplier.length > 0) {
        res.status(409).json({
          error: `This supplier is already assigned to login "${dupSupplier[0].username || 'User #' + dupSupplier[0].id}".`,
        });
        return;
      }
    }

    const isMerchRole = nextRole === 'Merchandiser' || nextRole === 'Merchandising Manager';
    const nextAssignedBuyerIds = isMerchRole
      ? req.body?.assignedBuyerIds !== undefined
        ? parseAssignedBuyerIds(req.body.assignedBuyerIds)
        : parseAssignedBuyerIds(existing.assignedBuyerIds)
      : [];

    const updateSet: Record<string, unknown> = {
      role: nextRole,
      department: department !== undefined ? String(department) : existing.department,
      isActive: isActive !== undefined ? Boolean(isActive) : existing.isActive,
      fullName: fullName !== undefined ? String(fullName).trim() : existing.fullName,
      email: email !== undefined ? String(email).trim().toLowerCase() : existing.email,
      username: nextUsername,
      buyerId: nextBuyerId,
      assignedBuyerIds: JSON.stringify(nextAssignedBuyerIds),
      supplierId: nextSupplierId,
      version: sql`${users.version} + 1`,
      updatedAt: new Date(),
    };

    const passwordWasChanged = typeof password === 'string' && password.trim().length > 0;
    if (passwordWasChanged) {
      if (password.trim().length < 6) {
        res.status(400).json({ error: 'New password must be at least 6 characters.' });
        return;
      }
      updateSet.passwordHash = await hashPasswordAsync(password.trim());
      updateSet.mustChangePassword = true;
    }

    const expectedVersion =
      req.body?.expectedVersion !== undefined ? Number(req.body.expectedVersion) : null;
    const whereClause =
      expectedVersion && Number.isInteger(expectedVersion) && expectedVersion > 0
        ? and(eq(users.id, id), eq(users.version, expectedVersion))
        : eq(users.id, id);

    const updated = await db
      .update(users)
      .set(updateSet)
      .where(whereClause)
      .returning(publicUserColumns);

    if (updated.length === 0) {
      res.status(409).json({
        error: 'This user record was modified by another administrator at the same time. Please refresh and try again.',
      });
      return;
    }

    // Revoke all active sessions if account deactivated or password changed
    if (isActive === false || passwordWasChanged) {
      await revokeAllSessionsForUser(id, 'Revoked');
    }

    if (isMerchRole && nextAssignedBuyerIds.length > 0) {
      const merchDisplayName = (updated[0].fullName || updated[0].username || '').trim();
      await db
        .update(buyers)
        .set({ merchandiserName: merchDisplayName })
        .where(inArray(buyers.id, nextAssignedBuyerIds));
      await db
        .update(orders)
        .set({ merchandiserName: merchDisplayName })
        .where(inArray(orders.buyerId, nextAssignedBuyerIds));
    }

    await logActivity(
      req,
      'admin',
      'UPDATE_USER',
      'user',
      id,
      `Updated ${updated[0].username || updated[0].email} (${nextRole})${isActive === false ? ' [Deactivated]' : ''}${passwordWasChanged ? ' [Password Reset]' : ''}${nextAssignedBuyerIds.length ? ` · Buyers: ${nextAssignedBuyerIds.join(', ')}` : ''}`,
    );
    res.json(formatUserResponse(updated[0]));
  } catch (err) {
    sendError(res, err, 'Failed to update user account.');
  }
});

app.post('/api/admin/users/:id/reset-password', requireAuth, async (req: AuthRequest, res) => {
  if (!(await checkPermission(req, res, 'admin', 'canEdit'))) return;
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid user ID.' });
      return;
    }
    const existingRows = await db.select().from(users).where(eq(users.id, id)).limit(1);
    const existing = existingRows[0];
    if (!existing) {
      res.status(404).json({ error: 'User account not found.' });
      return;
    }
    const plainPassword =
      typeof req.body?.password === 'string' && req.body.password.trim().length > 0
        ? req.body.password.trim()
        : generateStrongPassword(10);
    if (plainPassword.length < 6) {
      res.status(400).json({ error: 'Password must be at least 6 characters.' });
      return;
    }

    const [updated] = await db
      .update(users)
      .set({
        passwordHash: await hashPasswordAsync(plainPassword),
        mustChangePassword: true,
        version: sql`${users.version} + 1`,
        updatedAt: new Date(),
      })
      .where(eq(users.id, id))
      .returning(publicUserColumns);

    await revokeAllSessionsForUser(id, 'Revoked');

    await logActivity(req, 'admin', 'RESET_PASSWORD', 'user', id, `Reset password & revoked active sessions for ${updated.username || updated.email}`);
    res.json({ user: formatUserResponse(updated), generatedPassword: plainPassword });
  } catch (err) {
    sendError(res, err, 'Failed to reset password.');
  }
});

// Admin / MD: Generate a copyable single-use 24-hour password reset link (works even without SMTP)
app.post('/api/admin/users/:id/reset-link', requireAuth, async (req: AuthRequest, res) => {
  if (!(await checkPermission(req, res, 'admin', 'canEdit'))) return;
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid user ID.' });
      return;
    }
    const existingRows = await db.select().from(users).where(eq(users.id, id)).limit(1);
    const existing = existingRows[0];
    if (!existing) {
      res.status(404).json({ error: 'User account not found.' });
      return;
    }

    const rawToken = crypto.randomBytes(32).toString('base64url');
    const tokenHash = hashResetToken(rawToken);
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);

    await db.insert(passwordResetTokens).values({
      userId: existing.id,
      tokenHash,
      createdByUserId: req.erpUser?.id ?? null,
      expiresAt,
    });

    const resetUrl = `${resolveRequestOrigin(req)}/?reset_token=${encodeURIComponent(rawToken)}`;
    await logActivity(
      req,
      'admin',
      'CREATE_RESET_LINK',
      'user',
      existing.id,
      `Generated 24-hour one-time password reset link for ${existing.username || existing.email}`,
    );

    res.json({
      ok: true,
      resetUrl,
      expiresAt: expiresAt.toISOString(),
      username: existing.username || existing.email,
      email: existing.email,
    });
  } catch (err) {
    sendError(res, err, 'Failed to generate password reset link.');
  }
});

app.delete('/api/admin/users/:id', requireAuth, async (req: AuthRequest, res) => {
  if (!(await checkPermission(req, res, 'admin', 'canDelete'))) return;
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid user ID.' });
      return;
    }
    if (req.erpUser?.id === id) {
      res.status(400).json({ error: 'You cannot delete your own active admin account.' });
      return;
    }
    const target = await db
      .select({ id: users.id, role: users.role })
      .from(users)
      .where(eq(users.id, id))
      .limit(1);
    if (!target.length) {
      res.status(404).json({ error: 'User account not found.' });
      return;
    }
    if (target[0].role === 'Managing Director') {
      res.status(400).json({ error: 'The primary Admin (Managing Director) account cannot be deleted.' });
      return;
    }
    const deleted = await db
      .delete(users)
      .where(eq(users.id, id))
      .returning({ id: users.id, username: users.username, email: users.email });
    if (!deleted.length) {
      res.status(404).json({ error: 'User account not found.' });
      return;
    }
    await logActivity(req, 'admin', 'DELETE_USER', 'user', id, `Deleted login: ${deleted[0].username || deleted[0].email}`);
    res.json({ deleted: true });
  } catch (err) {
    sendError(res, err, 'Failed to delete user account.');
  }
});

app.put('/api/admin/permissions', requireAuth, async (req: AuthRequest, res) => {
  if (!(await checkPermission(req, res, 'admin', 'canEdit'))) return;
  try {
    const { role, moduleKey, canView, canCreate, canEdit, canApprove, canDelete, canExport } = req.body ?? {};
    const updated = await db
      .insert(rolePermissions)
      .values({
        role,
        moduleKey,
        canView: Boolean(canView),
        canCreate: Boolean(canCreate),
        canEdit: Boolean(canEdit),
        canApprove: Boolean(canApprove),
        canDelete: Boolean(canDelete),
        canExport: Boolean(canExport),
      })
      .onConflictDoUpdate({
        target: [rolePermissions.role, rolePermissions.moduleKey],
        set: {
          canView: Boolean(canView),
          canCreate: Boolean(canCreate),
          canEdit: Boolean(canEdit),
          canApprove: Boolean(canApprove),
          canDelete: Boolean(canDelete),
          canExport: Boolean(canExport),
        },
      })
      .returning();
    await logActivity(req, 'admin', 'UPDATE_PERM', 'role_permission', `${role}:${moduleKey}`, 'Updated matrix');
    res.json(updated[0]);
  } catch (err) {
    sendError(res, err, 'Failed to update role permission.');
  }
});

// ================= REPORTS (UNIFIED DATA EXPORT) =================
app.get('/api/reports/:type', requireAuth, async (req: AuthRequest, res) => {
  if (!(await checkPermission(req, res, 'reports', 'canView'))) return;
  try {
    const type = String(req.params.type);
    const fromDate = String(req.query.from ?? '').trim();
    const toDate = String(req.query.to ?? '').trim();
    const buyerIdParam = Number(req.query.buyerId || 0);

    const filterByDate = (dateVal: string | null | undefined) => {
      if (!fromDate && !toDate) return true;
      const d = String(dateVal ?? '').slice(0, 10);
      if (!d) return false;
      if (fromDate && d < fromDate) return false;
      if (toDate && d > toDate) return false;
      return true;
    };

    let rows: Array<Record<string, unknown>> = [];

    if (type === 'buyers') {
      const data = await db.select().from(buyers).orderBy(buyers.companyName);
      rows = buyerIdParam ? data.filter((b) => b.id === buyerIdParam) : data;
    } else if (type === 'suppliers') {
      rows = await db.select().from(suppliers).orderBy(suppliers.companyName);
    } else if (type === 'orders') {
      const data = await db.select().from(orders).orderBy(desc(orders.id));
      rows = data.filter((o) => (!buyerIdParam || o.buyerId === buyerIdParam) && filterByDate(o.createdAt ? new Date(o.createdAt).toISOString() : o.shipmentDate));
    } else if (type === 'costing') {
      const data = await db.select().from(costingSheets).orderBy(desc(costingSheets.id));
      rows = data
        .filter((c) => !buyerIdParam || c.buyerId === buyerIdParam)
        .map(({ cadImageDataUrl: _c1, cadImage2DataUrl: _c2, cadImage3DataUrl: _c3, cadImage4DataUrl: _c4, techpackDataUrl: _tp, ...rest }) => rest);
    } else if (type === 'inventory') {
      rows = await db.select().from(inventoryItems).orderBy(inventoryItems.category, inventoryItems.itemCode);
    } else if (type === 'stock-ledger') {
      const data = await db.select().from(inventoryTransactions).orderBy(desc(inventoryTransactions.id));
      rows = data.filter((t) => filterByDate(t.createdAt ? new Date(t.createdAt).toISOString() : ''));
    } else if (type === 'purchasing') {
      const data = await db.select().from(purchaseOrders).orderBy(desc(purchaseOrders.id));
      rows = data.filter((p) => filterByDate(p.createdAt ? new Date(p.createdAt).toISOString() : p.expectedDelivery));
    } else if (type === 'grn') {
      const data = await db.select().from(grnReceipts).orderBy(desc(grnReceipts.id));
      rows = data.filter((g) => filterByDate(g.grnDate));
    } else if (type === 'production') {
      const data = await db.select().from(productionLogs).orderBy(desc(productionLogs.logDate));
      rows = data.filter((p) => filterByDate(p.logDate));
    } else if (type === 'quality') {
      const data = await db.select().from(qualityInspections).orderBy(desc(qualityInspections.inspectionDate));
      rows = data.filter((q) => filterByDate(q.inspectionDate));
    } else if (type === 'shipments') {
      const data = await db.select().from(shipments).orderBy(desc(shipments.id));
      rows = data.filter((s) => (!buyerIdParam || s.buyerId === buyerIdParam) && filterByDate(s.shipmentDate));
    } else if (type === 'finance') {
      const data = await db.select().from(financeTransactions).orderBy(desc(financeTransactions.entryDate));
      rows = data.filter((f) => filterByDate(f.entryDate));
    } else if (type === 'enquiries') {
      const data = await db.select().from(enquiries).orderBy(desc(enquiries.id));
      rows = data.filter((e) => (!buyerIdParam || e.buyerId === buyerIdParam) && filterByDate(e.enquiryDate));
    } else if (type === 'quotations') {
      const data = await db.select().from(quotations).orderBy(desc(quotations.id));
      rows = data.filter((q) => !buyerIdParam || q.buyerId === buyerIdParam);
    } else if (type === 'tna') {
      const [tasks, ords] = await Promise.all([
        db.select().from(tnaTasks).orderBy(asc(tnaTasks.plannedEnd)),
        db.select({ id: orders.id, orderNo: orders.orderNo, buyerId: orders.buyerId }).from(orders),
      ]);
      const om = new Map(ords.map((o) => [o.id, o]));
      rows = tasks
        .filter((t) => (!buyerIdParam || om.get(t.orderId)?.buyerId === buyerIdParam) && filterByDate(t.plannedEnd))
        .map((t) => ({
          orderNo: om.get(t.orderId)?.orderNo ?? '',
          milestone: t.milestone,
          department: t.department,
          owner: t.responsibleName,
          plannedStart: t.plannedStart,
          plannedEnd: t.plannedEnd,
          actualEnd: t.actualEnd,
          status: t.status,
          remarks: t.remarks,
        }));
    } else if (type === 'job-work') {
      const [challs, ords, sups] = await Promise.all([
        db.select().from(jobWorkChallans).orderBy(desc(jobWorkChallans.id)),
        db.select({ id: orders.id, orderNo: orders.orderNo, buyerId: orders.buyerId }).from(orders),
        db.select({ id: suppliers.id, companyName: suppliers.companyName }).from(suppliers),
      ]);
      const om = new Map(ords.map((o) => [o.id, o]));
      const sm = new Map(sups.map((s) => [s.id, s.companyName]));
      rows = challs
        .filter((c) => (!buyerIdParam || (c.orderId ? om.get(c.orderId)?.buyerId === buyerIdParam : false)) && filterByDate(c.challanDate))
        .map((c) => ({
          challanNo: c.challanNo,
          challanDate: c.challanDate,
          orderNo: c.orderId ? om.get(c.orderId)?.orderNo ?? '' : '',
          jobWorker: c.supplierId ? sm.get(c.supplierId) ?? '' : '',
          process: c.processName,
          outwardKg: c.outwardWeightKg,
          returnedKg: c.returnWeightKg,
          lossKg: Number((c.outwardWeightKg - c.returnWeightKg).toFixed(2)),
          expectedLossPct: c.expectedLossPct,
          amountInr: c.amount,
          status: c.status,
        }));
    } else if (type === 'qr-codes') {
      const [data, ords] = await Promise.all([
        db.select().from(qrCodes).orderBy(desc(qrCodes.id)),
        db.select({ id: orders.id, orderNo: orders.orderNo }).from(orders),
      ]);
      const om = new Map(ords.map((o) => [o.id, o.orderNo]));
      rows = data.map((q) => ({
        qrCode: q.qrCode,
        entityType: q.entityType,
        entityRef: q.entityRef,
        orderNo: q.orderId ? om.get(q.orderId) ?? '' : '',
        styleNumber: q.styleNumber,
        buyerName: q.buyerName,
        colour: q.colour,
        sizeInfo: q.sizeInfo,
        dyeLot: q.dyeLot,
        qty: q.qty,
        unit: q.unit,
        currentLocation: q.currentLocation,
        status: q.status,
      }));
    } else if (type === 'alerts') {
      const data = await db.select().from(alerts).orderBy(desc(alerts.id));
      rows = data.filter((a) => filterByDate(a.dueDate || (a.createdAt ? new Date(a.createdAt).toISOString() : '')));
    } else if (type === 'attendance') {
      const [att, emps] = await Promise.all([
        db.select().from(attendanceLogs).orderBy(desc(attendanceLogs.logDate), desc(attendanceLogs.id)),
        db.select({ id: employees.id, empCode: employees.empCode, fullName: employees.fullName, department: employees.department }).from(employees),
      ]);
      const em = new Map(emps.map((e) => [e.id, e]));
      rows = att
        .filter((a) => filterByDate(a.logDate))
        .map((a) => ({
          logDate: a.logDate,
          empCode: em.get(a.employeeId)?.empCode ?? '',
          employee: em.get(a.employeeId)?.fullName ?? '',
          department: em.get(a.employeeId)?.department ?? '',
          shift: a.shift,
          status: a.status,
          overtimeHours: a.overtimeHours,
          notes: a.notes,
        }));
    } else if (type === 'profitability') {
      const [allOrds, allBuyers, allCostings, allPos, allFin, allJw] = await Promise.all([
        db.select().from(orders).orderBy(desc(orders.id)),
        db.select({ id: buyers.id, companyName: buyers.companyName }).from(buyers),
        db
          .select({
            id: costingSheets.id,
            orderId: costingSheets.orderId,
            versionNo: costingSheets.versionNo,
            costPerGarment: costingSheets.costPerGarment,
            currency: costingSheets.currency,
          })
          .from(costingSheets),
        db.select().from(purchaseOrders),
        db.select().from(financeTransactions),
        db.select().from(jobWorkChallans),
      ]);
      const bm = new Map(allBuyers.map((b) => [b.id, b.companyName]));
      rows = allOrds
        .filter((o) => !buyerIdParam || o.buyerId === buyerIdParam)
        .map((o) => {
          const ordCost = allCostings.filter((c) => c.orderId === o.id).sort((a, b) => b.versionNo - a.versionNo)[0];
          const revInr = o.orderQty * o.unitPrice * (o.currency === 'INR' ? 1 : 84);
          const budgetInr = ordCost ? ordCost.costPerGarment * o.orderQty * (ordCost.currency === 'INR' ? 1 : 84) : 0;
          const poCommitted = allPos
            .filter((p) => p.orderId === o.id && !['Cancelled', 'Cost Rejected'].includes(p.status))
            .reduce((s, p) => s + Number(p.totalAmount || 0) * (p.currency === 'INR' ? 1 : 84), 0);
          const jwCost = allJw
            .filter((j) => j.orderId === o.id)
            .reduce((s, j) => s + Number(j.amount || 0), 0);
          const actualExpenses = allFin
            .filter((f) => f.orderId === o.id && ['Supplier Bill', 'Factory Expense', 'Job Work Expense', 'Salary Expense'].includes(f.entryType))
            .reduce((s, f) => s + Number(f.totalAmount || 0) * (f.currency === 'INR' ? 1 : 84), 0);
          const effectiveCost = Math.max(actualExpenses, poCommitted + jwCost);
          const profit = revInr - effectiveCost;
          const marginPct = revInr > 0 ? Number(((profit / revInr) * 100).toFixed(1)) : 0;
          return {
            orderNo: o.orderNo,
            buyer: bm.get(o.buyerId) ?? '',
            styleNumber: o.styleNumber,
            qty: o.orderQty,
            currency: o.currency,
            revenueInr: Math.round(revInr),
            budgetInr: Math.round(budgetInr),
            poCommittedInr: Math.round(poCommitted),
            jobWorkInr: Math.round(jwCost),
            actualInvoicedInr: Math.round(actualExpenses),
            profitInr: Math.round(profit),
            marginPct,
            status: o.status,
          };
        });
    } else if (type === 'audit-logs') {
      if (!(await checkPermission(req, res, 'audit', 'canView'))) return;
      const data = await db.select().from(activityLogs).orderBy(desc(activityLogs.id)).limit(500);
      rows = data
        .filter((l) => filterByDate(l.createdAt ? new Date(l.createdAt).toISOString() : ''))
        .map((l) => ({
          id: l.id,
          timestamp: l.createdAt,
          userEmail: l.userEmail,
          userRole: l.userRole,
          module: l.moduleKey,
          action: l.action,
          entityType: l.entityType,
          entityId: l.entityId,
          details: l.details,
        }));
    } else {
      rows = await db.select({ total: sql<number>`count(*)::int` }).from(orders);
    }

    await logActivity(req, 'reports', 'EXPORT', type, '', `Generated ${type} report (${rows.length} rows)`);
    res.json({ type, generatedAt: new Date().toISOString(), rows });
  } catch (err) {
    sendError(res, err, 'Failed to generate report data.');
  }
});

// ================= API 404 JSON GUARD =================
// ================= COSTING REVISION (VERSION HISTORY) =================
app.post('/api/costing/:id/revise', requireAuth, async (req: AuthRequest, res) => {
  if (!(await checkPermission(req, res, 'costing', 'canCreate'))) return;
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid costing ID.' });
      return;
    }
    const [orig] = await db.select().from(costingSheets).where(eq(costingSheets.id, id)).limit(1);
    if (!orig) {
      res.status(404).json({ error: 'Costing sheet not found.' });
      return;
    }
    if (!canAccessBuyer(req, orig.buyerId) && !(orig.orderId && (await canAccessOrder(req, orig.orderId)))) {
      res.status(403).json({ error: 'Access restricted to your assigned buyers.' });
      return;
    }

    const siblings = orig.orderId
      ? await db.select({ versionNo: costingSheets.versionNo }).from(costingSheets).where(eq(costingSheets.orderId, orig.orderId))
      : await db.select({ versionNo: costingSheets.versionNo }).from(costingSheets).where(eq(costingSheets.styleNumber, orig.styleNumber));
    const maxVersion = siblings.reduce((m, r) => Math.max(m, Number(r.versionNo || 1)), orig.versionNo || 1);
    const nextVersion = maxVersion + 1;

    const reason = String(req.body?.revisionReason ?? `Negotiation revision v${nextVersion}`).trim();
    const targetPrice =
      req.body?.buyerTargetPrice !== undefined
        ? Number(req.body.buyerTargetPrice) || 0
        : orig.buyerTargetPrice;

    const [created] = await db
      .insert(costingSheets)
      .values({
        buyerId: orig.buyerId,
        orderId: orig.orderId,
        styleNumber: orig.styleNumber,
        versionNo: nextVersion,
        currency: orig.currency,
        orderQty: orig.orderQty,
        fabricItemsJson: orig.fabricItemsJson,
        trimsItemsJson: orig.trimsItemsJson,
        printingItemsJson: orig.printingItemsJson,
        manufacturingItemsJson: orig.manufacturingItemsJson,
        otherCostsJson: orig.otherCostsJson,
        fabricTotal: orig.fabricTotal,
        trimsTotal: orig.trimsTotal,
        printingTotal: orig.printingTotal,
        manufacturingTotal: orig.manufacturingTotal,
        otherTotal: orig.otherTotal,
        totalProductionCost: orig.totalProductionCost,
        costPerGarment: orig.costPerGarment,
        profitMarginPct: orig.profitMarginPct,
        sellingPrice: orig.sellingPrice,
        fobPrice: orig.fobPrice,
        orderTotalValue: orig.orderTotalValue,
        status: 'Draft',
        isLocked: false,
        approvedBy: '',
        approvedAt: '',
        cadImageName: orig.cadImageName,
        cadImageDataUrl: orig.cadImageDataUrl,
        cadImage2Name: orig.cadImage2Name,
        cadImage2DataUrl: orig.cadImage2DataUrl,
        cadImage3Name: orig.cadImage3Name,
        cadImage3DataUrl: orig.cadImage3DataUrl,
        cadImage4Name: orig.cadImage4Name,
        cadImage4DataUrl: orig.cadImage4DataUrl,
        buyerTargetPrice: targetPrice,
        negotiationComments: String(req.body?.negotiationComments ?? orig.negotiationComments ?? ''),
        revisionReason: reason,
        techpackName: orig.techpackName,
        techpackDataUrl: orig.techpackDataUrl,
        techpackAttachmentId: null,
        techpackSizeBytes: orig.techpackAttachmentId ? 0 : orig.techpackSizeBytes,
        techpackMimeType: orig.techpackAttachmentId ? '' : orig.techpackMimeType,
        notes: orig.notes,
        templateJson: orig.templateJson,
      })
      .returning();

    const budgetSyncStatus = await syncMatchingUnlinkedOrderBudgets(created, req.erpUser?.email ?? '');

    await logActivity(
      req,
      'costing',
      'REVISE',
      'costing_sheet',
      created.id,
      `Created v${nextVersion} from v${orig.versionNo} (${orig.styleNumber}) — ${reason}`,
    );
    res.status(201).json({ ...created, budgetSyncStatus });
  } catch (err) {
    sendError(res, err, 'Failed to create costing revision.');
  }
});

// ================= MASTER PROCESS RATE CARD =================
app.get('/api/process-rates', requireAuth, async (req: AuthRequest, res) => {
  if (denyBuyer(req, res)) return;
  try {
    const [rows, allSuppliers] = await Promise.all([
      db.select().from(processRates).orderBy(desc(processRates.id)),
      db.select({ id: suppliers.id, companyName: suppliers.companyName, supplierCode: suppliers.supplierCode }).from(suppliers),
    ]);
    const supMap = new Map(allSuppliers.map((s) => [s.id, s]));
    res.json(
      rows.map((r) => ({
        ...r,
        supplierName: r.supplierId ? supMap.get(r.supplierId)?.companyName ?? '' : 'Standard / Any',
      })),
    );
  } catch (err) {
    sendError(res, err, 'Failed to fetch process rate master.');
  }
});

app.post('/api/process-rates', requireAuth, async (req: AuthRequest, res) => {
  if (!(await checkPermission(req, res, 'costing', 'canCreate'))) return;
  try {
    const b = req.body ?? {};
    const processName = String(b.processName ?? '').trim();
    if (!processName) {
      res.status(400).json({ error: 'Process name is required.' });
      return;
    }
    const isMd = req.erpUser?.role === 'Managing Director';
    const [inserted] = await db
      .insert(processRates)
      .values({
        processName,
        supplierId: b.supplierId ? Number(b.supplierId) : null,
        unit: String(b.unit ?? 'kg').trim() || 'kg',
        rate: Number(b.rate ?? 0) || 0,
        currency: String(b.currency ?? 'INR').trim().toUpperCase() || 'INR',
        effectiveDate: String(b.effectiveDate ?? new Date().toISOString().slice(0, 10)),
        approvalStatus: isMd && b.approvalStatus === 'Approved' ? 'Approved' : 'Pending',
        approvedBy: isMd && b.approvalStatus === 'Approved' ? req.erpUser?.fullName || 'Admin' : '',
        notes: String(b.notes ?? ''),
      })
      .returning();
    await logActivity(req, 'costing', 'CREATE', 'process_rate', inserted.id, `${processName} @ ${inserted.rate}/${inserted.unit}`);
    res.status(201).json(inserted);
  } catch (err) {
    sendError(res, err, 'Failed to save process rate.');
  }
});

app.put('/api/process-rates/:id', requireAuth, async (req: AuthRequest, res) => {
  if (!(await checkPermission(req, res, 'costing', 'canEdit'))) return;
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid rate ID.' });
      return;
    }
    const b = req.body ?? {};
    const [updated] = await db
      .update(processRates)
      .set({
        processName: b.processName !== undefined ? String(b.processName).trim() : undefined,
        supplierId: b.supplierId !== undefined ? (b.supplierId ? Number(b.supplierId) : null) : undefined,
        unit: b.unit !== undefined ? String(b.unit).trim() : undefined,
        rate: b.rate !== undefined ? Number(b.rate) || 0 : undefined,
        currency: b.currency !== undefined ? String(b.currency).trim().toUpperCase() : undefined,
        effectiveDate: b.effectiveDate !== undefined ? String(b.effectiveDate) : undefined,
        notes: b.notes !== undefined ? String(b.notes) : undefined,
        updatedAt: new Date(),
      })
      .where(eq(processRates.id, id))
      .returning();
    if (!updated) {
      res.status(404).json({ error: 'Process rate not found.' });
      return;
    }
    await logActivity(req, 'costing', 'UPDATE', 'process_rate', id, `${updated.processName} @ ${updated.rate}/${updated.unit}`);
    res.json(updated);
  } catch (err) {
    sendError(res, err, 'Failed to update process rate.');
  }
});

app.post('/api/process-rates/:id/approve', requireAuth, async (req: AuthRequest, res) => {
  if (!(await checkPermission(req, res, 'costing', 'canApprove'))) return;
  try {
    const id = Number(req.params.id);
    const [updated] = await db
      .update(processRates)
      .set({
        approvalStatus: 'Approved',
        approvedBy: req.erpUser?.fullName || req.erpUser?.email || 'Manager',
        updatedAt: new Date(),
      })
      .where(eq(processRates.id, id))
      .returning();
    if (!updated) {
      res.status(404).json({ error: 'Process rate not found.' });
      return;
    }
    await logActivity(req, 'costing', 'APPROVE', 'process_rate', id, `Approved ${updated.processName} @ ${updated.rate}`);
    res.json(updated);
  } catch (err) {
    sendError(res, err, 'Failed to approve process rate.');
  }
});

app.delete('/api/process-rates/:id', requireAuth, async (req: AuthRequest, res) => {
  if (!(await checkPermission(req, res, 'costing', 'canDelete'))) return;
  try {
    const id = Number(req.params.id);
    await db.delete(processRates).where(eq(processRates.id, id));
    await logActivity(req, 'costing', 'DELETE', 'process_rate', id, 'Deleted process rate');
    res.json({ ok: true });
  } catch (err) {
    sendError(res, err, 'Failed to delete process rate.');
  }
});

// ================= T&A — TIME AND ACTION CALENDAR =================
const DEFAULT_TNA_MILESTONES: Array<{ milestone: string; department: string; startOffsetPct: number; endOffsetPct: number; dependency: string }> = [
  { milestone: 'Order Confirmation', department: 'Merchandising', startOffsetPct: 0, endOffsetPct: 3, dependency: '' },
  { milestone: 'Techpack & CAD Approval', department: 'Merchandising', startOffsetPct: 2, endOffsetPct: 8, dependency: 'Order Confirmation' },
  { milestone: 'Lab Dip Submission', department: 'Fabric', startOffsetPct: 4, endOffsetPct: 12, dependency: 'Order Confirmation' },
  { milestone: 'Lab Dip Approval', department: 'Merchandising', startOffsetPct: 12, endOffsetPct: 18, dependency: 'Lab Dip Submission' },
  { milestone: 'Fabric Booking & Yarn Purchase', department: 'Purchasing', startOffsetPct: 14, endOffsetPct: 22, dependency: 'Lab Dip Approval' },
  { milestone: 'Knitting', department: 'Fabric', startOffsetPct: 22, endOffsetPct: 34, dependency: 'Fabric Booking & Yarn Purchase' },
  { milestone: 'Dyeing', department: 'Fabric', startOffsetPct: 34, endOffsetPct: 45, dependency: 'Knitting' },
  { milestone: 'Fabric Finishing (Heat Set / Compact / Stenter)', department: 'Fabric', startOffsetPct: 45, endOffsetPct: 52, dependency: 'Dyeing' },
  { milestone: 'Fabric Inspection', department: 'Quality', startOffsetPct: 52, endOffsetPct: 56, dependency: 'Fabric Finishing (Heat Set / Compact / Stenter)' },
  { milestone: 'Trims Approval', department: 'Merchandising', startOffsetPct: 10, endOffsetPct: 25, dependency: 'Order Confirmation' },
  { milestone: 'Trims Purchase & Inward', department: 'Purchasing', startOffsetPct: 25, endOffsetPct: 45, dependency: 'Trims Approval' },
  { milestone: 'Cutting', department: 'Production', startOffsetPct: 56, endOffsetPct: 63, dependency: 'Fabric Inspection' },
  { milestone: 'Printing / Embroidery', department: 'Production', startOffsetPct: 61, endOffsetPct: 70, dependency: 'Cutting' },
  { milestone: 'Sewing', department: 'Production', startOffsetPct: 68, endOffsetPct: 82, dependency: 'Printing / Embroidery' },
  { milestone: 'Washing & Finishing', department: 'Production', startOffsetPct: 82, endOffsetPct: 89, dependency: 'Sewing' },
  { milestone: 'Final Inspection', department: 'Quality', startOffsetPct: 89, endOffsetPct: 93, dependency: 'Washing & Finishing' },
  { milestone: 'Packing', department: 'Production', startOffsetPct: 93, endOffsetPct: 97, dependency: 'Final Inspection' },
  { milestone: 'Shipment / Dispatch', department: 'Dispatch', startOffsetPct: 97, endOffsetPct: 100, dependency: 'Packing' },
];

function addDaysIso(baseIso: string, days: number): string {
  const dt = new Date(baseIso);
  if (Number.isNaN(dt.getTime())) return new Date().toISOString().slice(0, 10);
  dt.setDate(dt.getDate() + Math.round(days));
  return dt.toISOString().slice(0, 10);
}

function isDonePoStatus(status: string): boolean {
  const s = (status || '').toLowerCase();
  return s.includes('grn') || s.includes('received') || s.includes('closed') || s.includes('completed');
}

function isInProgressPoStatus(status: string): boolean {
  const s = (status || '').toLowerCase();
  return s.includes('issued') || s.includes('sent') || s.includes('approved') || s.includes('partial') || s.includes('transit') || s.includes('confirmed');
}

function prodStageBucket(stage: string): 'cutting' | 'printEmb' | 'sewing' | 'finishing' | 'packing' | 'other' {
  const s = (stage || '').toLowerCase();
  if (s.includes('cut')) return 'cutting';
  if (s.includes('print') || s.includes('embroid')) return 'printEmb';
  if (s.includes('sew') || s.includes('stitch')) return 'sewing';
  if (s.includes('wash') || s.includes('finish') || s.includes('iron') || s.includes('check')) return 'finishing';
  if (s.includes('pack') || s.includes('fold')) return 'packing';
  return 'other';
}

function dateOf(val: unknown): string {
  if (!val) return '';
  if (typeof val === 'string') return val.slice(0, 10);
  if (val instanceof Date) return val.toISOString().slice(0, 10);
  return '';
}

async function syncOrderTnaMilestones(
  orderId: number,
  options?: { createIfMissing?: boolean },
): Promise<{ orderId: number; created: number; updated: number }> {
  const [ord] = await db.select().from(orders).where(eq(orders.id, orderId)).limit(1);
  if (!ord) return { orderId, created: 0, updated: 0 };

  let tasks = await db
    .select()
    .from(tnaTasks)
    .where(eq(tnaTasks.orderId, orderId))
    .orderBy(asc(tnaTasks.sortOrder), asc(tnaTasks.id));

  let created = 0;
  if (tasks.length === 0 && options?.createIfMissing) {
    const startDate = ord.createdAt ? new Date(ord.createdAt).toISOString().slice(0, 10) : new Date().toISOString().slice(0, 10);
    const targetEnd = ord.shipmentDate || ord.deliveryDate || addDaysIso(startDate, 60);
    const totalDays = Math.max(15, Math.round((new Date(targetEnd).getTime() - new Date(startDate).getTime()) / (1000 * 60 * 60 * 24)));
    tasks = await db
      .insert(tnaTasks)
      .values(
        DEFAULT_TNA_MILESTONES.map((m, idx) => ({
          orderId,
          styleNumber: ord.styleNumber,
          milestone: m.milestone,
          department: m.department,
          responsibleName: ord.merchandiserName || '',
          plannedStart: addDaysIso(startDate, (totalDays * m.startOffsetPct) / 100),
          plannedEnd: addDaysIso(startDate, (totalDays * m.endOffsetPct) / 100),
          status: idx === 0 ? 'Completed' : 'Pending',
          actualStart: idx === 0 ? startDate : '',
          actualEnd: idx === 0 ? startDate : '',
          dependency: m.dependency,
          sortOrder: idx + 1,
          remarks: '',
          syncSource: idx === 0 ? 'Order' : '',
          lastSyncedAt: idx === 0 ? new Date().toISOString().slice(0, 10) : '',
        })),
      )
      .returning();
    created = tasks.length;
  }

  if (tasks.length === 0) return { orderId, created: 0, updated: 0 };

  const [pos, challans, grns, orderSamples, trims, costings, prodLogs, qcs, ships, allSuppliers] = await Promise.all([
    db.select().from(purchaseOrders).where(eq(purchaseOrders.orderId, orderId)).orderBy(desc(purchaseOrders.id)),
    db.select().from(jobWorkChallans).where(eq(jobWorkChallans.orderId, orderId)).orderBy(desc(jobWorkChallans.id)),
    db.select().from(grnReceipts).where(eq(grnReceipts.orderId, orderId)).orderBy(desc(grnReceipts.id)),
    db.select().from(samples).where(eq(samples.orderId, orderId)).orderBy(desc(samples.id)),
    db.select().from(trimsApprovals).where(eq(trimsApprovals.orderId, orderId)).orderBy(desc(trimsApprovals.id)),
    db
      .select({
        id: costingSheets.id,
        status: costingSheets.status,
        isLocked: costingSheets.isLocked,
        approvedAt: costingSheets.approvedAt,
        createdAt: costingSheets.createdAt,
      })
      .from(costingSheets)
      .where(eq(costingSheets.orderId, orderId))
      .orderBy(desc(costingSheets.versionNo)),
    db.select().from(productionLogs).where(eq(productionLogs.orderId, orderId)).orderBy(asc(productionLogs.logDate), asc(productionLogs.id)),
    db.select().from(qualityInspections).where(eq(qualityInspections.orderId, orderId)).orderBy(desc(qualityInspections.inspectionDate)),
    db.select().from(shipments).where(eq(shipments.orderId, orderId)).orderBy(desc(shipments.id)),
    db.select({ id: suppliers.id, companyName: suppliers.companyName }).from(suppliers),
  ]);

  const supName = (id: number | null | undefined) => (id ? allSuppliers.find((s) => s.id === id)?.companyName ?? '' : '');
  const today = new Date().toISOString().slice(0, 10);
  const orderQty = Number(ord.orderQty || 0);

  const fabricPos = pos.filter((p) => /fabric|yarn|knit|dye/i.test(`${p.department} ${p.category}`));
  const trimPos = pos.filter((p) => /trim|accessor|label|pack|button|zip|thread|poly/i.test(`${p.department} ${p.category}`));
  const matchChallans = (rx: RegExp) => challans.filter((c) => rx.test(c.processName || ''));
  const matchProd = (bucket: ReturnType<typeof prodStageBucket>) => prodLogs.filter((l) => prodStageBucket(l.stage) === bucket);

  let updated = 0;

  for (const task of tasks) {
    const ml = (task.milestone || '').toLowerCase();
    let patch: Record<string, unknown> | null = null;

    const applyProd = (bucket: ReturnType<typeof prodStageBucket>, label: string, extraChallans: typeof challans = []) => {
      const logs = matchProd(bucket);
      if (logs.length === 0 && extraChallans.length === 0) return;
      const dates = logs.map((l) => l.logDate).filter(Boolean).sort();
      const totalGood = logs.reduce((s, l) => s + Number(l.goodQty || 0), 0);
      const totalActual = logs.reduce((s, l) => s + Number(l.actualQty || 0), 0);
      const pct = orderQty > 0 ? Math.min(100, Math.round((totalGood / orderQty) * 100)) : 0;
      const latestChallan = extraChallans[0];
      let nextStatus = task.status;
      if (logs.length > 0) {
        if (orderQty > 0 && totalGood >= orderQty) nextStatus = 'Completed';
        else if (totalActual > 0 && nextStatus !== 'Completed') nextStatus = 'In Progress';
      } else if (latestChallan) {
        const cs = (latestChallan.status || '').toLowerCase();
        if (cs === 'completed' || cs === 'returned') nextStatus = 'Completed';
        else if (nextStatus !== 'Completed') nextStatus = 'In Progress';
      }
      const notes: string[] = [];
      if (logs.length > 0) notes.push(`${label}: ${totalGood.toLocaleString('en-IN')}${orderQty > 0 ? `/${orderQty.toLocaleString('en-IN')} (${pct}%)` : ' pcs'}`);
      if (latestChallan) notes.push(`DC ${latestChallan.challanNo} (${supName(latestChallan.supplierId) || 'Job Worker'})`);
      patch = {
        status: nextStatus,
        actualStart: task.actualStart || dates[0] || latestChallan?.challanDate || today,
        actualEnd: nextStatus === 'Completed' ? task.actualEnd || dates[dates.length - 1] || today : task.actualEnd,
        supplierId: latestChallan?.supplierId ?? task.supplierId ?? null,
        syncSource: logs.length > 0 ? 'Production' : 'JobWork',
        remarks: notes.join(' · '),
        lastSyncedAt: today,
      };
    };

    const applyChallans = (list: typeof challans) => {
      if (list.length === 0) return;
      const latest = list[0];
      const allDone = list.every((c) => ['completed', 'returned'].includes((c.status || '').toLowerCase()));
      const outKg = list.reduce((s, c) => s + Number(c.outwardWeightKg || 0), 0);
      const retKg = list.reduce((s, c) => s + Number(c.returnWeightKg || 0), 0);
      const dates = list.map((c) => c.challanDate).filter(Boolean).sort();
      const nextStatus = allDone ? 'Completed' : task.status === 'Completed' ? 'Completed' : 'In Progress';
      patch = {
        status: nextStatus,
        supplierId: latest.supplierId,
        actualStart: task.actualStart || dates[0] || today,
        actualEnd: nextStatus === 'Completed' ? task.actualEnd || today : task.actualEnd,
        syncSource: 'JobWork',
        remarks: `DC ${latest.challanNo} · ${supName(latest.supplierId) || 'Vendor'} · Out ${outKg.toFixed(1)}kg / Ret ${retKg.toFixed(1)}kg (${latest.status})`,
        lastSyncedAt: today,
      };
    };

    const applyPos = (list: typeof pos, label: string) => {
      if (list.length === 0) return;
      const latest = list[0];
      const allDone = list.every((p) => isDonePoStatus(p.status));
      const anyActive = list.some((p) => isInProgressPoStatus(p.status) || isDonePoStatus(p.status));
      const linkedGrn = grns.find((g) => list.some((p) => p.id === g.poId));
      let nextStatus = task.status;
      if (allDone || linkedGrn?.postedToStock) nextStatus = 'Completed';
      else if (anyActive && nextStatus !== 'Completed') nextStatus = 'In Progress';
      patch = {
        status: nextStatus,
        poId: latest.id,
        supplierId: latest.supplierId,
        actualStart: task.actualStart || dateOf(latest.createdAt) || today,
        actualEnd: nextStatus === 'Completed' ? task.actualEnd || linkedGrn?.grnDate || today : task.actualEnd,
        syncSource: linkedGrn ? 'GRN' : 'PO',
        remarks: `${label}: ${list.map((p) => p.poNumber).slice(0, 3).join(', ')} (${supName(latest.supplierId) || 'Vendor'} · ${latest.status}${latest.expectedDelivery ? ` · ETA ${latest.expectedDelivery}` : ''})`,
        lastSyncedAt: today,
      };
    };

    if (ml.includes('order confirmation')) {
      const ordDate = dateOf(ord.createdAt) || today;
      patch = {
        status: 'Completed',
        actualStart: task.actualStart || ordDate,
        actualEnd: task.actualEnd || ordDate,
        syncSource: 'Order',
        remarks: `Order ${ord.orderNo}${ord.buyerPoNumber ? ` · PO ${ord.buyerPoNumber}` : ''} (${orderQty.toLocaleString('en-IN')} pcs)`,
        lastSyncedAt: today,
      };
    } else if (ml.includes('techpack') || ml.includes('cad')) {
      if (costings.length > 0) {
        const c = costings[0];
        const done = c.isLocked || /approved|confirmed|final/i.test(c.status);
        patch = {
          status: done ? 'Completed' : task.status === 'Completed' ? 'Completed' : 'In Progress',
          actualStart: task.actualStart || dateOf(c.createdAt) || today,
          actualEnd: done ? task.actualEnd || dateOf(c.approvedAt) || today : task.actualEnd,
          syncSource: 'Costing',
          remarks: `Costing ${c.status}${c.isLocked ? ' (Locked)' : ''}`,
          lastSyncedAt: today,
        };
      }
    } else if (ml.includes('lab dip')) {
      const dipSamples = orderSamples.filter((s) => /lab|dip|proto/i.test(s.sampleType || ''));
      if (dipSamples.length > 0) {
        const s = dipSamples[0];
        const done = /approved/i.test(s.approvalStatus);
        patch = {
          status: done ? 'Completed' : task.status === 'Completed' ? 'Completed' : 'In Progress',
          actualStart: task.actualStart || s.submissionDate || today,
          actualEnd: done ? task.actualEnd || s.finalApprovalDate || today : task.actualEnd,
          syncSource: 'Sample',
          remarks: `${s.sampleType} Rev ${s.revisionNo}: ${s.approvalStatus}`,
          lastSyncedAt: today,
        };
      }
    } else if (ml.includes('fabric booking') || ml.includes('yarn')) {
      applyPos(fabricPos, 'Fabric/Yarn PO');
    } else if (ml.includes('knitting')) {
      const kChallans = matchChallans(/knit/i);
      if (kChallans.length > 0) applyChallans(kChallans);
      else {
        const kPos = pos.filter((p) => /knit/i.test(`${p.department} ${p.category} ${p.notes}`));
        if (kPos.length > 0) applyPos(kPos, 'Knitting PO');
      }
    } else if (ml.includes('dyeing')) {
      const dChallans = matchChallans(/dye/i);
      if (dChallans.length > 0) applyChallans(dChallans);
      else {
        const dPos = pos.filter((p) => /dye/i.test(`${p.department} ${p.category} ${p.notes}`));
        if (dPos.length > 0) applyPos(dPos, 'Dyeing PO');
      }
    } else if (ml.includes('fabric finishing') || ml.includes('heat set') || ml.includes('stenter') || ml.includes('compact')) {
      const fChallans = matchChallans(/heat|compact|stenter|brush/i);
      if (fChallans.length > 0) applyChallans(fChallans);
    } else if (ml.includes('fabric inspection')) {
      const fQc = qcs.filter((q) => /fabric/i.test(q.inspectionType || ''));
      const fGrn = grns.filter((g) => g.inspectionStatus && g.inspectionStatus !== 'Pending');
      if (fQc.length > 0) {
        const q = fQc[0];
        const done = /pass|closed/i.test(q.status);
        patch = {
          status: done ? 'Completed' : 'In Progress',
          actualStart: task.actualStart || q.inspectionDate || today,
          actualEnd: done ? task.actualEnd || q.inspectionDate || today : task.actualEnd,
          syncSource: 'Quality',
          remarks: `Fabric QC: ${q.passedQty}/${q.checkedQty} passed (${q.status})`,
          lastSyncedAt: today,
        };
      } else if (fGrn.length > 0) {
        const g = fGrn[0];
        const done = /approved|pass/i.test(g.inspectionStatus);
        patch = {
          status: done ? 'Completed' : 'In Progress',
          supplierId: g.supplierId ?? task.supplierId ?? null,
          poId: g.poId ?? task.poId ?? null,
          actualStart: task.actualStart || g.grnDate || today,
          actualEnd: done ? task.actualEnd || g.grnDate || today : task.actualEnd,
          syncSource: 'GRN',
          remarks: `GRN ${g.grnNumber}: ${g.acceptedQty} ${g.unit} accepted (${g.inspectionStatus})`,
          lastSyncedAt: today,
        };
      }
    } else if (ml.includes('trims approval')) {
      if (trims.length > 0) {
        const approvedCount = trims.filter((t) => /approved/i.test(t.status)).length;
        const done = approvedCount === trims.length;
        const supId = trims.find((t) => t.supplierId)?.supplierId ?? task.supplierId ?? null;
        patch = {
          status: done ? 'Completed' : task.status === 'Completed' ? 'Completed' : 'In Progress',
          supplierId: supId,
          actualStart: task.actualStart || trims[0].submissionDate || today,
          actualEnd: done ? task.actualEnd || trims[0].approvalDate || today : task.actualEnd,
          syncSource: 'Trims',
          remarks: `${approvedCount}/${trims.length} trims approved`,
          lastSyncedAt: today,
        };
      }
    } else if (ml.includes('trims purchase') || ml.includes('trims inward')) {
      applyPos(trimPos, 'Trims PO');
    } else if (ml.includes('cutting')) {
      applyProd('cutting', 'Cut');
    } else if (ml.includes('printing') || ml.includes('embroidery')) {
      applyProd('printEmb', 'Print/Emb', matchChallans(/print|embroid/i));
    } else if (ml.includes('sewing')) {
      applyProd('sewing', 'Sewn');
    } else if (ml.includes('washing') || ml.includes('finishing')) {
      applyProd('finishing', 'Finished', matchChallans(/wash/i));
    } else if (ml.includes('final inspection')) {
      const finQc = qcs.filter((q) => /final|audit/i.test(q.inspectionType || ''));
      if (finQc.length > 0) {
        const q = finQc[0];
        const done = /pass|closed/i.test(q.status);
        patch = {
          status: done ? 'Completed' : 'In Progress',
          actualStart: task.actualStart || q.inspectionDate || today,
          actualEnd: done ? task.actualEnd || q.inspectionDate || today : task.actualEnd,
          syncSource: 'Quality',
          remarks: `${q.inspectionType}: ${q.passedQty}/${q.checkedQty} passed (${q.status})`,
          lastSyncedAt: today,
        };
      }
    } else if (ml.includes('packing')) {
      const pLogs = matchProd('packing');
      const totalPacked = ships.reduce((s, sh) => s + Number(sh.packedQty || 0), 0);
      if (pLogs.length > 0) {
        applyProd('packing', 'Packed');
      } else if (totalPacked > 0) {
        const done = orderQty > 0 && totalPacked >= orderQty;
        patch = {
          status: done ? 'Completed' : 'In Progress',
          actualStart: task.actualStart || ships[0].shipmentDate || today,
          actualEnd: done ? task.actualEnd || ships[0].shipmentDate || today : task.actualEnd,
          syncSource: 'Shipment',
          remarks: `Packed: ${totalPacked.toLocaleString('en-IN')}${orderQty > 0 ? `/${orderQty.toLocaleString('en-IN')}` : ' pcs'} (${ships[0].cartonCount} ctns)`,
          lastSyncedAt: today,
        };
      }
    } else if (ml.includes('shipment') || ml.includes('dispatch')) {
      if (ships.length > 0) {
        const totalPacked = ships.reduce((s, sh) => s + Number(sh.packedQty || 0), 0);
        const dispatched = ships.every((sh) => /dispatch|shipped|delivered/i.test(sh.dispatchStatus || ''));
        patch = {
          status: dispatched ? 'Completed' : task.status === 'Completed' ? 'Completed' : 'In Progress',
          actualStart: task.actualStart || ships[0].shipmentDate || today,
          actualEnd: dispatched ? task.actualEnd || ships[0].shipmentDate || today : task.actualEnd,
          syncSource: 'Shipment',
          remarks: `${ships[0].packingListNo}: ${totalPacked.toLocaleString('en-IN')} pcs (${ships[0].dispatchStatus})`,
          lastSyncedAt: today,
        };
      }
    }

    if (patch) {
      const needsUpdate =
        (patch.status !== undefined && patch.status !== task.status) ||
        (patch.supplierId !== undefined && patch.supplierId !== task.supplierId) ||
        (patch.poId !== undefined && patch.poId !== task.poId) ||
        (patch.syncSource !== undefined && patch.syncSource !== task.syncSource) ||
        (patch.remarks !== undefined && patch.remarks !== task.remarks) ||
        (patch.actualStart !== undefined && patch.actualStart !== task.actualStart) ||
        (patch.actualEnd !== undefined && patch.actualEnd !== task.actualEnd);
      if (needsUpdate) {
        await db.update(tnaTasks).set(patch).where(eq(tnaTasks.id, task.id));
        updated += 1;
      }
    }
  }

  return { orderId, created, updated };
}

async function safeSyncOrderTna(orderId: number | null | undefined) {
  if (!orderId || !Number.isInteger(orderId) || orderId <= 0) return;
  try {
    await syncOrderTnaMilestones(orderId);
  } catch (err) {
    console.warn(`[TNA auto-sync] skipped for order ${orderId}:`, err instanceof Error ? err.message : err);
  }
}

app.get('/api/tna', requireAuth, async (req: AuthRequest, res) => {
  if (denyBuyer(req, res)) return;
  try {
    const scopedBuyerIds = getScopedBuyerIds(req);
    if (scopedBuyerIds !== null && scopedBuyerIds.length === 0) {
      res.json([]);
      return;
    }
    const orderIdFilter = req.query.orderId ? Number(req.query.orderId) : null;
    const [tasks, allOrders, allBuyers, allSuppliers, allPos] = await Promise.all([
      orderIdFilter && Number.isInteger(orderIdFilter)
        ? db.select().from(tnaTasks).where(eq(tnaTasks.orderId, orderIdFilter)).orderBy(asc(tnaTasks.sortOrder), asc(tnaTasks.id))
        : db.select().from(tnaTasks).orderBy(asc(tnaTasks.orderId), asc(tnaTasks.sortOrder), asc(tnaTasks.id)),
      db.select({
        id: orders.id,
        orderNo: orders.orderNo,
        buyerId: orders.buyerId,
        buyerPoNumber: orders.buyerPoNumber,
        styleNumber: orders.styleNumber,
        orderQty: orders.orderQty,
        deliveryDate: orders.deliveryDate,
        shipmentDate: orders.shipmentDate,
      }).from(orders),
      db.select({ id: buyers.id, companyName: buyers.companyName, buyerCode: buyers.buyerCode }).from(buyers),
      db.select({ id: suppliers.id, companyName: suppliers.companyName, category: suppliers.category }).from(suppliers),
      db.select({
        id: purchaseOrders.id,
        poNumber: purchaseOrders.poNumber,
        status: purchaseOrders.status,
        department: purchaseOrders.department,
        supplierId: purchaseOrders.supplierId,
        expectedDelivery: purchaseOrders.expectedDelivery,
        totalAmount: purchaseOrders.totalAmount,
        currency: purchaseOrders.currency,
      }).from(purchaseOrders),
    ]);
    const orderMap = new Map(allOrders.map((o) => [o.id, o]));
    const buyerMap = new Map(allBuyers.map((b) => [b.id, b]));
    const supMap = new Map(allSuppliers.map((s) => [s.id, s]));
    const poMap = new Map(allPos.map((p) => [p.id, p]));
    const today = new Date().toISOString().slice(0, 10);
    const allowedSet = scopedBuyerIds !== null ? new Set(scopedBuyerIds) : null;
    res.json(
      tasks
        .filter((t) => {
          if (!allowedSet) return true;
          const ord = orderMap.get(t.orderId);
          return Boolean(ord && allowedSet.has(ord.buyerId));
        })
        .map((t) => {
          const ord = orderMap.get(t.orderId);
          const buyer = ord ? buyerMap.get(ord.buyerId) : undefined;
          const po = t.poId ? poMap.get(t.poId) : undefined;
          const resolvedSupId = t.supplierId ?? po?.supplierId ?? null;
          const sup = resolvedSupId ? supMap.get(resolvedSupId) : undefined;
          const isOverdue =
            t.status !== 'Completed' &&
            Boolean(t.plannedEnd) &&
            t.plannedEnd < today;
          return {
            ...t,
            supplierId: resolvedSupId,
            supplierName: sup?.companyName ?? '',
            supplierCategory: sup?.category ?? '',
            poNumber: po?.poNumber ?? '',
            poStatus: po?.status ?? '',
            poDepartment: po?.department ?? '',
            poExpectedDelivery: po?.expectedDelivery ?? '',
            poTotalAmount: po?.totalAmount ?? 0,
            poCurrency: po?.currency ?? 'INR',
            buyerId: ord?.buyerId ?? null,
            buyerCode: buyer?.buyerCode ?? '',
            buyerPoNumber: ord?.buyerPoNumber ?? '',
            orderNo: ord?.orderNo ?? '',
            orderQty: ord?.orderQty ?? 0,
            deliveryDate: ord?.deliveryDate ?? '',
            shipmentDate: ord?.shipmentDate ?? '',
            buyerName: buyer?.companyName ?? '',
            isOverdue,
          };
        }),
    );
  } catch (err) {
    sendError(res, err, 'Failed to fetch T&A tasks.');
  }
});

app.get('/api/tna/overview', requireAuth, async (req: AuthRequest, res) => {
  if (denyBuyer(req, res)) return;
  try {
    const scopedBuyerIds = getScopedBuyerIds(req);
    if (scopedBuyerIds !== null && scopedBuyerIds.length === 0) {
      res.json({ orderSummaries: [], supplierSummaries: [], dailyProduction: [], todaySummary: { date: new Date().toISOString().slice(0, 10), targetQty: 0, actualQty: 0, goodQty: 0, rejectedQty: 0, reworkQty: 0, avgEfficiencyPct: 0, entries: 0 } });
      return;
    }
    const buyerIdParam = req.query.buyerId ? Number(req.query.buyerId) : null;
    const orderIdParam = req.query.orderId ? Number(req.query.orderId) : null;
    const dateParam = typeof req.query.date === 'string' && req.query.date.trim() ? req.query.date.trim() : '';

    const [allOrders, allBuyers, allSuppliers, allTasks, allPos, allChallans, allProdLogs] = await Promise.all([
      db.select({
        id: orders.id,
        orderNo: orders.orderNo,
        buyerId: orders.buyerId,
        buyerPoNumber: orders.buyerPoNumber,
        styleNumber: orders.styleNumber,
        orderQty: orders.orderQty,
        deliveryDate: orders.deliveryDate,
        shipmentDate: orders.shipmentDate,
        status: orders.status,
        merchandiserName: orders.merchandiserName,
      }).from(orders).orderBy(desc(orders.id)),
      db.select({ id: buyers.id, buyerCode: buyers.buyerCode, companyName: buyers.companyName }).from(buyers),
      db.select({ id: suppliers.id, supplierCode: suppliers.supplierCode, companyName: suppliers.companyName, category: suppliers.category }).from(suppliers),
      db.select().from(tnaTasks).orderBy(asc(tnaTasks.sortOrder), asc(tnaTasks.id)),
      db.select({
        id: purchaseOrders.id,
        poNumber: purchaseOrders.poNumber,
        orderId: purchaseOrders.orderId,
        supplierId: purchaseOrders.supplierId,
        department: purchaseOrders.department,
        status: purchaseOrders.status,
        expectedDelivery: purchaseOrders.expectedDelivery,
        totalAmount: purchaseOrders.totalAmount,
        currency: purchaseOrders.currency,
      }).from(purchaseOrders),
      db.select({
        id: jobWorkChallans.id,
        challanNo: jobWorkChallans.challanNo,
        orderId: jobWorkChallans.orderId,
        supplierId: jobWorkChallans.supplierId,
        processName: jobWorkChallans.processName,
        outwardWeightKg: jobWorkChallans.outwardWeightKg,
        returnWeightKg: jobWorkChallans.returnWeightKg,
        status: jobWorkChallans.status,
      }).from(jobWorkChallans),
      db.select().from(productionLogs).orderBy(desc(productionLogs.logDate), desc(productionLogs.id)),
    ]);

    const allowedSet = scopedBuyerIds !== null ? new Set(scopedBuyerIds) : null;
    const filteredOrders = allOrders.filter((o) => {
      if (allowedSet && !allowedSet.has(o.buyerId)) return false;
      if (buyerIdParam && o.buyerId !== buyerIdParam) return false;
      if (orderIdParam && o.id !== orderIdParam) return false;
      return true;
    });
    const orderIdSet = new Set(filteredOrders.map((o) => o.id));
    const buyerMap = new Map(allBuyers.map((b) => [b.id, b]));
    const supMap = new Map(allSuppliers.map((s) => [s.id, s]));
    const orderMap = new Map(allOrders.map((o) => [o.id, o]));
    const today = new Date().toISOString().slice(0, 10);

    // Order-wise summary
    const orderSummaries = filteredOrders.map((ord) => {
      const buyer = buyerMap.get(ord.buyerId);
      const oTasks = allTasks.filter((t) => t.orderId === ord.id);
      const oPos = allPos.filter((p) => p.orderId === ord.id);
      const oChallans = allChallans.filter((c) => c.orderId === ord.id);
      const oLogs = allProdLogs.filter((l) => l.orderId === ord.id);

      const completed = oTasks.filter((t) => t.status === 'Completed').length;
      const inProgress = oTasks.filter((t) => t.status === 'In Progress').length;
      const overdue = oTasks.filter((t) => t.status !== 'Completed' && Boolean(t.plannedEnd) && t.plannedEnd < today).length;
      const nextMilestone = oTasks.find((t) => t.status !== 'Completed');

      const supplierIdSet = new Set<number>();
      for (const p of oPos) if (p.supplierId) supplierIdSet.add(p.supplierId);
      for (const c of oChallans) if (c.supplierId) supplierIdSet.add(c.supplierId);
      for (const t of oTasks) if (t.supplierId) supplierIdSet.add(t.supplierId);
      const linkedSuppliers = Array.from(supplierIdSet)
        .map((sid) => {
          const s = supMap.get(sid);
          return s ? { id: s.id, name: s.companyName, category: s.category } : null;
        })
        .filter(Boolean);

      const stages = { cutting: 0, printEmb: 0, sewing: 0, finishing: 0, packing: 0 };
      let todayOutputQty = 0;
      let latestLogDate = '';
      for (const l of oLogs) {
        const b = prodStageBucket(l.stage);
        if (b !== 'other') stages[b] += Number(l.goodQty || 0);
        if (l.logDate === today) todayOutputQty += Number(l.goodQty || 0);
        if (l.logDate && l.logDate > latestLogDate) latestLogDate = l.logDate;
      }

      return {
        orderId: ord.id,
        orderNo: ord.orderNo,
        buyerId: ord.buyerId,
        buyerCode: buyer?.buyerCode ?? '',
        buyerName: buyer?.companyName ?? '',
        buyerPoNumber: ord.buyerPoNumber,
        styleNumber: ord.styleNumber,
        orderQty: ord.orderQty,
        deliveryDate: ord.deliveryDate || ord.shipmentDate,
        orderStatus: ord.status,
        merchandiserName: ord.merchandiserName,
        tnaTotal: oTasks.length,
        tnaCompleted: completed,
        tnaInProgress: inProgress,
        tnaOverdue: overdue,
        tnaProgressPct: oTasks.length > 0 ? Math.round((completed / oTasks.length) * 100) : 0,
        nextMilestone: nextMilestone ? `${nextMilestone.milestone} (${nextMilestone.plannedEnd || 'TBD'})` : oTasks.length > 0 ? 'All completed' : 'No T&A yet',
        linkedPosCount: oPos.length,
        linkedPosValue: Number(oPos.reduce((s, p) => s + Number(p.totalAmount || 0), 0).toFixed(2)),
        linkedPosNumbers: oPos.map((p) => ({ id: p.id, poNumber: p.poNumber, status: p.status, department: p.department, expectedDelivery: p.expectedDelivery })),
        linkedChallansCount: oChallans.length,
        linkedSuppliers,
        stages,
        todayOutputQty,
        latestLogDate,
      };
    });

    // Supplier-wise T&A rollup
    const supplierSummaries = allSuppliers
      .map((sup) => {
        const sTasks = allTasks.filter((t) => {
          if (!orderIdSet.has(t.orderId)) return false;
          if (t.supplierId === sup.id) return true;
          if (t.poId) {
            const po = allPos.find((p) => p.id === t.poId);
            if (po?.supplierId === sup.id) return true;
          }
          return false;
        });
        const sPos = allPos.filter((p) => p.supplierId === sup.id && p.orderId && orderIdSet.has(p.orderId));
        const sChallans = allChallans.filter((c) => c.supplierId === sup.id && c.orderId && orderIdSet.has(c.orderId));
        const affectedOrderIds = new Set<number>();
        for (const t of sTasks) affectedOrderIds.add(t.orderId);
        for (const p of sPos) if (p.orderId) affectedOrderIds.add(p.orderId);
        for (const c of sChallans) if (c.orderId) affectedOrderIds.add(c.orderId);

        const done = sTasks.filter((t) => t.status === 'Completed').length;
        const inProgress = sTasks.filter((t) => t.status === 'In Progress').length;
        const overdue = sTasks.filter((t) => t.status !== 'Completed' && Boolean(t.plannedEnd) && t.plannedEnd < today).length;
        const pendingDates = sTasks
          .filter((t) => t.status !== 'Completed' && Boolean(t.plannedEnd))
          .map((t) => t.plannedEnd)
          .sort();

        return {
          supplierId: sup.id,
          supplierCode: sup.supplierCode,
          supplierName: sup.companyName,
          category: sup.category,
          ordersCount: affectedOrderIds.size,
          orders: Array.from(affectedOrderIds).map((oid) => {
            const o = orderMap.get(oid);
            return o ? { id: o.id, orderNo: o.orderNo, buyerPoNumber: o.buyerPoNumber, styleNumber: o.styleNumber } : null;
          }).filter(Boolean),
          posCount: sPos.length,
          openPosCount: sPos.filter((p) => !isDonePoStatus(p.status)).length,
          posValue: Number(sPos.reduce((s, p) => s + Number(p.totalAmount || 0), 0).toFixed(2)),
          challansCount: sChallans.length,
          openChallansCount: sChallans.filter((c) => !['completed', 'returned'].includes((c.status || '').toLowerCase())).length,
          milestonesTotal: sTasks.length,
          milestonesCompleted: done,
          milestonesInProgress: inProgress,
          milestonesOverdue: overdue,
          nextDueDate: pendingDates[0] || '',
        };
      })
      .filter((s) => s.ordersCount > 0 || s.milestonesTotal > 0 || s.posCount > 0 || s.challansCount > 0)
      .sort((a, b) => b.milestonesOverdue - a.milestonesOverdue || b.milestonesTotal - a.milestonesTotal || b.posCount - a.posCount);

    // Daily production logs within scoped orders
    const scopedLogs = allProdLogs.filter((l) => {
      if (!orderIdSet.has(l.orderId)) return false;
      if (dateParam && l.logDate !== dateParam) return false;
      return true;
    });
    const cumulativeByOrderStage = new Map<string, number>();
    for (const l of allProdLogs) {
      if (!orderIdSet.has(l.orderId)) continue;
      const key = `${l.orderId}:${prodStageBucket(l.stage)}`;
      cumulativeByOrderStage.set(key, (cumulativeByOrderStage.get(key) ?? 0) + Number(l.goodQty || 0));
    }

    const dailyProduction = scopedLogs.map((l) => {
      const ord = orderMap.get(l.orderId);
      const buyer = ord ? buyerMap.get(ord.buyerId) : undefined;
      const bucket = prodStageBucket(l.stage);
      const cumGood = cumulativeByOrderStage.get(`${l.orderId}:${bucket}`) ?? Number(l.goodQty || 0);
      const orderQty = Number(ord?.orderQty || 0);
      return {
        id: l.id,
        logDate: l.logDate,
        orderId: l.orderId,
        orderNo: ord?.orderNo ?? '',
        buyerId: ord?.buyerId ?? null,
        buyerCode: buyer?.buyerCode ?? '',
        buyerName: buyer?.companyName ?? '',
        buyerPoNumber: ord?.buyerPoNumber ?? '',
        styleNumber: ord?.styleNumber ?? '',
        orderQty,
        stage: l.stage,
        lineNumber: l.lineNumber,
        supervisorName: l.supervisorName,
        operatorCount: l.operatorCount,
        targetQty: l.targetQty,
        actualQty: l.actualQty,
        rejectedQty: l.rejectedQty,
        reworkQty: l.reworkQty,
        goodQty: l.goodQty,
        efficiencyPct: l.efficiencyPct,
        cumulativeStageGood: cumGood,
        stageProgressPct: orderQty > 0 ? Math.min(100, Math.round((cumGood / orderQty) * 100)) : 0,
        notes: l.notes,
      };
    });

    const summaryDate = dateParam || today;
    const dayLogs = allProdLogs.filter((l) => orderIdSet.has(l.orderId) && l.logDate === summaryDate);
    const tTarget = dayLogs.reduce((s, l) => s + Number(l.targetQty || 0), 0);
    const tActual = dayLogs.reduce((s, l) => s + Number(l.actualQty || 0), 0);
    const tGood = dayLogs.reduce((s, l) => s + Number(l.goodQty || 0), 0);
    const tRej = dayLogs.reduce((s, l) => s + Number(l.rejectedQty || 0), 0);
    const tRew = dayLogs.reduce((s, l) => s + Number(l.reworkQty || 0), 0);
    const todaySummary = {
      date: summaryDate,
      targetQty: tTarget,
      actualQty: tActual,
      goodQty: tGood,
      rejectedQty: tRej,
      reworkQty: tRew,
      avgEfficiencyPct: tTarget > 0 ? Number(Math.min(120, (tActual / tTarget) * 100).toFixed(1)) : 0,
      entries: dayLogs.length,
    };

    res.json({ orderSummaries, supplierSummaries, dailyProduction, todaySummary });
  } catch (err) {
    sendError(res, err, 'Failed to build T&A overview.');
  }
});

app.post('/api/tna/sync', requireAuth, async (req: AuthRequest, res) => {
  if (!(await checkPermission(req, res, 'tna', 'canEdit'))) return;
  try {
    const scopedBuyerIds = getScopedBuyerIds(req);
    if (scopedBuyerIds !== null && scopedBuyerIds.length === 0) {
      res.json({ ok: true, ordersSynced: 0, created: 0, updated: 0 });
      return;
    }
    const orderId = req.body?.orderId ? Number(req.body.orderId) : null;
    const createMissing = req.body?.createMissing === true;
    const buyerId = req.body?.buyerId ? Number(req.body.buyerId) : null;

    let targetOrderIds: number[] = [];
    if (orderId && Number.isInteger(orderId) && orderId > 0) {
      const [ord] = await db.select({ id: orders.id, buyerId: orders.buyerId }).from(orders).where(eq(orders.id, orderId)).limit(1);
      if (!ord) {
        res.status(404).json({ error: 'Order not found.' });
        return;
      }
      if (scopedBuyerIds !== null && !scopedBuyerIds.includes(ord.buyerId)) {
        res.status(403).json({ error: 'You do not have access to this buyer order.' });
        return;
      }
      targetOrderIds = [ord.id];
    } else {
      const allOrds = await db.select({ id: orders.id, buyerId: orders.buyerId }).from(orders);
      targetOrderIds = allOrds
        .filter((o) => {
          if (scopedBuyerIds !== null && !scopedBuyerIds.includes(o.buyerId)) return false;
          if (buyerId && o.buyerId !== buyerId) return false;
          return true;
        })
        .map((o) => o.id);
    }

    let totalCreated = 0;
    let totalUpdated = 0;
    for (const oid of targetOrderIds) {
      const r = await syncOrderTnaMilestones(oid, { createIfMissing: createMissing });
      totalCreated += r.created;
      totalUpdated += r.updated;
    }

    await logActivity(req, 'tna', 'SYNC', 'tna_calendar', orderId ?? 'all', `Synced ${targetOrderIds.length} orders (${totalCreated} created, ${totalUpdated} updated)`);
    res.json({ ok: true, ordersSynced: targetOrderIds.length, created: totalCreated, updated: totalUpdated });
  } catch (err) {
    sendError(res, err, 'Failed to sync T&A calendar.');
  }
});

app.post('/api/tna/generate/:orderId', requireAuth, async (req: AuthRequest, res) => {
  if (!(await checkPermission(req, res, 'tna', 'canCreate'))) return;
  try {
    const orderId = Number(req.params.orderId);
    const [ord] = await db.select().from(orders).where(eq(orders.id, orderId)).limit(1);
    if (!ord) {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }
    const existing = await db.select({ id: tnaTasks.id }).from(tnaTasks).where(eq(tnaTasks.orderId, orderId));
    if (existing.length > 0 && req.body?.replace !== true) {
      res.status(409).json({ error: 'T&A calendar already exists for this order. Choose Replace to regenerate.' });
      return;
    }

    const startDate = ord.createdAt ? new Date(ord.createdAt).toISOString().slice(0, 10) : new Date().toISOString().slice(0, 10);
    const targetEnd = ord.shipmentDate || ord.deliveryDate || addDaysIso(startDate, 60);
    const totalDays = Math.max(15, Math.round((new Date(targetEnd).getTime() - new Date(startDate).getTime()) / (1000 * 60 * 60 * 24)));

    await db.transaction(async (tx) => {
      if (existing.length > 0) {
        await tx.delete(tnaTasks).where(eq(tnaTasks.orderId, orderId));
      }
      await tx.insert(tnaTasks).values(
        DEFAULT_TNA_MILESTONES.map((m, idx) => ({
          orderId,
          styleNumber: ord.styleNumber,
          milestone: m.milestone,
          department: m.department,
          responsibleName: ord.merchandiserName || '',
          plannedStart: addDaysIso(startDate, (totalDays * m.startOffsetPct) / 100),
          plannedEnd: addDaysIso(startDate, (totalDays * m.endOffsetPct) / 100),
          status: idx === 0 ? 'Completed' : 'Pending',
          actualStart: idx === 0 ? startDate : '',
          actualEnd: idx === 0 ? startDate : '',
          dependency: m.dependency,
          sortOrder: idx + 1,
          remarks: '',
          syncSource: idx === 0 ? 'Order' : '',
          lastSyncedAt: idx === 0 ? new Date().toISOString().slice(0, 10) : '',
        })),
      );
    });

    await safeSyncOrderTna(orderId);
    await logActivity(req, 'tna', 'GENERATE', 'order', orderId, `Generated & synced 18-milestone T&A for ${ord.orderNo}`);
    res.status(201).json({ ok: true, count: DEFAULT_TNA_MILESTONES.length });
  } catch (err) {
    sendError(res, err, 'Failed to generate T&A calendar.');
  }
});

app.post('/api/tna', requireAuth, async (req: AuthRequest, res) => {
  if (!(await checkPermission(req, res, 'tna', 'canCreate'))) return;
  try {
    const b = req.body ?? {};
    const orderId = Number(b.orderId);
    if (!Number.isInteger(orderId) || orderId <= 0 || !String(b.milestone ?? '').trim()) {
      res.status(400).json({ error: 'Order and milestone name are required.' });
      return;
    }
    const supplierIdNum = b.supplierId ? Number(b.supplierId) : null;
    const poIdNum = b.poId ? Number(b.poId) : null;
    const [inserted] = await db
      .insert(tnaTasks)
      .values({
        orderId,
        styleNumber: String(b.styleNumber ?? ''),
        milestone: String(b.milestone).trim(),
        department: String(b.department ?? 'Merchandising'),
        responsibleName: String(b.responsibleName ?? ''),
        supplierId: supplierIdNum && Number.isInteger(supplierIdNum) && supplierIdNum > 0 ? supplierIdNum : null,
        poId: poIdNum && Number.isInteger(poIdNum) && poIdNum > 0 ? poIdNum : null,
        syncSource: 'Manual',
        plannedStart: String(b.plannedStart ?? ''),
        plannedEnd: String(b.plannedEnd ?? ''),
        actualStart: String(b.actualStart ?? ''),
        actualEnd: String(b.actualEnd ?? ''),
        status: String(b.status ?? 'Pending'),
        dependency: String(b.dependency ?? ''),
        sortOrder: Number(b.sortOrder ?? 99),
        remarks: String(b.remarks ?? ''),
        managerPhone: String(b.managerPhone ?? '').trim().slice(0, 30),
        managerEmail: String(b.managerEmail ?? '').trim().slice(0, 200),
      })
      .returning();
    await logActivity(req, 'tna', 'CREATE', 'tna_task', inserted.id, inserted.milestone);
    if (inserted.status === 'Delayed') {
      getTnaDelaySettings()
        .then((s) => {
          if (s.triggerOnDelayedStatus) {
            return sendSingleTnaDelayAlert(inserted.id, {
              force: false,
              triggeredBy: req.erpUser?.fullName || req.erpUser?.username || 'T&A Delay Trigger',
              triggeredByUserId: req.erpUser?.id ?? null,
            });
          }
          return null;
        })
        .catch((err) => console.error('T&A delayed-create alert error:', err));
    }
    res.status(201).json(inserted);
  } catch (err) {
    sendError(res, err, 'Failed to create T&A milestone.');
  }
});

app.put('/api/tna/:id', requireAuth, async (req: AuthRequest, res) => {
  if (!(await checkPermission(req, res, 'tna', 'canEdit'))) return;
  try {
    const id = Number(req.params.id);
    const b = req.body ?? {};
    const [existing] = await db.select({ status: tnaTasks.status }).from(tnaTasks).where(eq(tnaTasks.id, id)).limit(1);
    const updateData: Record<string, unknown> = {};
    if (b.milestone !== undefined) updateData.milestone = String(b.milestone).trim();
    if (b.department !== undefined) updateData.department = String(b.department);
    if (b.responsibleName !== undefined) updateData.responsibleName = String(b.responsibleName);
    if (b.supplierId !== undefined) {
      const n = b.supplierId ? Number(b.supplierId) : null;
      updateData.supplierId = n && Number.isInteger(n) && n > 0 ? n : null;
    }
    if (b.poId !== undefined) {
      const n = b.poId ? Number(b.poId) : null;
      updateData.poId = n && Number.isInteger(n) && n > 0 ? n : null;
    }
    if (b.plannedStart !== undefined) updateData.plannedStart = String(b.plannedStart);
    if (b.plannedEnd !== undefined) updateData.plannedEnd = String(b.plannedEnd);
    if (b.actualStart !== undefined) updateData.actualStart = String(b.actualStart);
    if (b.actualEnd !== undefined) updateData.actualEnd = String(b.actualEnd);
    if (b.status !== undefined) updateData.status = String(b.status);
    if (b.remarks !== undefined) updateData.remarks = String(b.remarks);
    if (b.managerPhone !== undefined) updateData.managerPhone = String(b.managerPhone).trim().slice(0, 30);
    if (b.managerEmail !== undefined) updateData.managerEmail = String(b.managerEmail).trim().slice(0, 200);

    const [updated] = await db.update(tnaTasks).set(updateData).where(eq(tnaTasks.id, id)).returning();
    if (!updated) {
      res.status(404).json({ error: 'T&A task not found.' });
      return;
    }
    await logActivity(req, 'tna', 'UPDATE', 'tna_task', id, `${updated.milestone}: ${updated.status}`);
    if (updated.status === 'Delayed' && existing?.status !== 'Delayed') {
      getTnaDelaySettings()
        .then((s) => {
          if (s.triggerOnDelayedStatus) {
            return sendSingleTnaDelayAlert(updated.id, {
              force: false,
              triggeredBy: req.erpUser?.fullName || req.erpUser?.username || 'T&A Delay Trigger',
              triggeredByUserId: req.erpUser?.id ?? null,
            });
          }
          return null;
        })
        .catch((err) => console.error('T&A delayed-status alert error:', err));
    }
    res.json(updated);
  } catch (err) {
    sendError(res, err, 'Failed to update T&A task.');
  }
});

// ================= T&A-ONLY DELAY ALERT ROUTES =================
app.get('/api/tna/delay-alerts/settings', requireAuth, async (req: AuthRequest, res) => {
  if (!(await checkPermission(req, res, 'tna', 'canView'))) return;
  try {
    const [settings, readiness, delayed] = await Promise.all([
      getTnaDelaySettings(),
      getTnaDelayCommsReadiness(),
      listDelayedTnaMilestones(),
    ]);
    res.json({ settings, readiness, delayedCount: delayed.items.length });
  } catch (err) {
    sendError(res, err, 'Failed to fetch T&A delay alert settings.');
  }
});

app.put('/api/tna/delay-alerts/settings', requireAuth, async (req: AuthRequest, res) => {
  if (!(await checkPermission(req, res, 'tna', 'canEdit'))) return;
  try {
    const updatedBy = req.erpUser?.fullName || req.erpUser?.username || req.erpUser?.email || 'Admin';
    const settings = await saveTnaDelaySettings(req.body ?? {}, updatedBy);
    await logActivity(req, 'tna', 'UPDATE', 'tna_delay_alert_settings', settings.id ?? 1, `enabled=${settings.enabled}`);
    res.json({ ok: true, settings });
  } catch (err) {
    sendError(res, err, 'Failed to save T&A delay alert settings.');
  }
});

app.get('/api/tna/delay-alerts/delayed', requireAuth, async (req: AuthRequest, res) => {
  if (!(await checkPermission(req, res, 'tna', 'canView'))) return;
  try {
    const data = await listDelayedTnaMilestones();
    res.json(data);
  } catch (err) {
    sendError(res, err, 'Failed to list delayed T&A milestones.');
  }
});

app.get('/api/tna/delay-alerts/logs', requireAuth, async (req: AuthRequest, res) => {
  if (!(await checkPermission(req, res, 'tna', 'canView'))) return;
  try {
    const limit = Number(req.query.limit || 150);
    const logs = await getTnaDelayAlertLogs(limit);
    res.json({ logs });
  } catch (err) {
    sendError(res, err, 'Failed to fetch T&A delay alert logs.');
  }
});

app.post('/api/tna/delay-alerts/send/:id', requireAuth, async (req: AuthRequest, res) => {
  if (!(await checkPermission(req, res, 'tna', 'canEdit'))) return;
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid T&A milestone ID.' });
      return;
    }
    const rawChannels = Array.isArray(req.body?.channels) ? req.body.channels : undefined;
    const channels = rawChannels
      ? (rawChannels.filter((c: unknown) => c === 'WhatsApp' || c === 'Email') as Array<'WhatsApp' | 'Email'>)
      : undefined;
    const result = await sendSingleTnaDelayAlert(id, {
      channels,
      force: req.body?.force !== false,
      triggeredBy: req.erpUser?.fullName || req.erpUser?.username || 'T&A User',
      triggeredByUserId: req.erpUser?.id ?? null,
    });
    await logActivity(req, 'tna', 'SEND_DELAY_ALERT', 'tna_task', id, `${result.sentCount} sent / ${result.failedCount} failed`);
    res.json(result);
  } catch (err) {
    sendError(res, err, 'Failed to send T&A delay alert.');
  }
});

app.post('/api/tna/delay-alerts/run', requireAuth, async (req: AuthRequest, res) => {
  if (!(await checkPermission(req, res, 'tna', 'canEdit'))) return;
  try {
    const result = await runTnaDelayAlertSweep({
      force: Boolean(req.body?.force),
      triggeredBy: req.erpUser?.fullName || req.erpUser?.username || 'T&A User',
      triggeredByUserId: req.erpUser?.id ?? null,
    });
    await logActivity(req, 'tna', 'RUN_DELAY_ALERTS', 'tna_delay_alert_settings', 1, `${result.sentCount} sent / ${result.checkedDelayed} checked`);
    res.json(result);
  } catch (err) {
    sendError(res, err, 'Failed to run T&A delay alerts.');
  }
});

app.delete('/api/tna/:id', requireAuth, async (req: AuthRequest, res) => {
  if (!(await checkPermission(req, res, 'tna', 'canDelete'))) return;
  try {
    const id = Number(req.params.id);
    await db.delete(tnaTasks).where(eq(tnaTasks.id, id));
    res.json({ ok: true });
  } catch (err) {
    sendError(res, err, 'Failed to delete T&A task.');
  }
});

// ================= JOB WORK & DELIVERY CHALLANS =================
function computeJobWorkMetrics(row: {
  outwardWeightKg: number;
  returnWeightKg: number;
  acceptedWeightKg: number;
  rejectedWeightKg: number;
  expectedLossPct: number;
  ratePerKg: number;
}) {
  const outward = Number(row.outwardWeightKg || 0);
  const ret = Number(row.returnWeightKg || 0);
  const accepted = Number(row.acceptedWeightKg || 0);
  const rejected = Number(row.rejectedWeightKg || 0);
  const weightDiffKg = ret > 0 ? Number((outward - ret).toFixed(2)) : 0;
  const actualLossPct = outward > 0 && ret > 0 ? Number((((outward - ret) / outward) * 100).toFixed(2)) : 0;
  const balanceWeightKg = Number((outward - accepted - rejected).toFixed(2));
  const billableWeight = accepted > 0 ? accepted : ret;
  const amount = Number((billableWeight * Number(row.ratePerKg || 0)).toFixed(2));
  const excessLossFlag = ret > 0 && actualLossPct > Number(row.expectedLossPct || 0);
  return { weightDiffKg, actualLossPct, balanceWeightKg, amount, excessLossFlag };
}

app.get('/api/job-work', requireAuth, async (req: AuthRequest, res) => {
  if (denyBuyer(req, res)) return;
  try {
    const scopedBuyerIds = getScopedBuyerIds(req);
    if (scopedBuyerIds !== null && scopedBuyerIds.length === 0) {
      res.json([]);
      return;
    }
    const [rows, allOrders, allSuppliers] = await Promise.all([
      db.select().from(jobWorkChallans).orderBy(desc(jobWorkChallans.id)),
      db.select({ id: orders.id, buyerId: orders.buyerId, orderNo: orders.orderNo, styleNumber: orders.styleNumber }).from(orders),
      db.select({ id: suppliers.id, companyName: suppliers.companyName, gstNumber: suppliers.gstNumber, address: suppliers.address, city: suppliers.city }).from(suppliers),
    ]);
    const ordMap = new Map(allOrders.map((o) => [o.id, o]));
    const supMap = new Map(allSuppliers.map((s) => [s.id, s]));
    const allowedSet = scopedBuyerIds !== null ? new Set(scopedBuyerIds) : null;
    res.json(
      rows
        .filter((r) => {
          if (!allowedSet) return true;
          if (!r.orderId) return false;
          const ord = ordMap.get(r.orderId);
          return Boolean(ord && allowedSet.has(ord.buyerId));
        })
        .map((r) => {
          const metrics = computeJobWorkMetrics(r);
          const ord = r.orderId ? ordMap.get(r.orderId) : undefined;
          const sup = supMap.get(r.supplierId);
          return {
            ...r,
            ...metrics,
            buyerId: ord?.buyerId ?? null,
            orderNo: ord?.orderNo ?? '',
            supplierName: sup?.companyName ?? '',
            supplierGst: sup?.gstNumber ?? '',
            supplierCity: sup?.city ?? '',
          };
        }),
    );
  } catch (err) {
    sendError(res, err, 'Failed to fetch job work challans.');
  }
});

app.post('/api/job-work', requireAuth, async (req: AuthRequest, res) => {
  if (!(await checkPermission(req, res, 'jobwork', 'canCreate'))) return;
  try {
    const b = req.body ?? {};
    const supplierId = Number(b.supplierId);
    if (!Number.isInteger(supplierId) || supplierId <= 0) {
      res.status(400).json({ error: 'Supplier is required for a job work challan.' });
      return;
    }
    const outwardWeightKg = Number(b.outwardWeightKg ?? 0) || 0;
    const returnWeightKg = Number(b.returnWeightKg ?? 0) || 0;
    const acceptedWeightKg = Number(b.acceptedWeightKg ?? 0) || 0;
    const rejectedWeightKg = Number(b.rejectedWeightKg ?? 0) || 0;
    const expectedLossPct = Number(b.expectedLossPct ?? 3);
    const ratePerKg = Number(b.ratePerKg ?? 0) || 0;
    const metrics = computeJobWorkMetrics({
      outwardWeightKg,
      returnWeightKg,
      acceptedWeightKg,
      rejectedWeightKg,
      expectedLossPct,
      ratePerKg,
    });
    const challanNo = String(b.challanNo ?? '').trim() || `DC-${new Date().getFullYear()}-${String(Date.now()).slice(-4)}`;

    const [inserted] = await db
      .insert(jobWorkChallans)
      .values({
        challanNo,
        challanDate: String(b.challanDate ?? new Date().toISOString().slice(0, 10)),
        orderId: b.orderId ? Number(b.orderId) : null,
        styleNumber: String(b.styleNumber ?? ''),
        supplierId,
        processName: String(b.processName ?? 'Knitting'),
        lotNumber: String(b.lotNumber ?? ''),
        materialDesc: String(b.materialDesc ?? ''),
        outwardWeightKg,
        returnWeightKg,
        acceptedWeightKg,
        rejectedWeightKg,
        expectedLossPct,
        ratePerKg,
        amount: metrics.amount,
        status: String(b.status ?? (returnWeightKg > 0 ? 'Returned' : 'Outward')),
        remarks: String(b.remarks ?? ''),
      })
      .returning();

    await logActivity(req, 'jobwork', 'CREATE', 'job_work_challan', inserted.id, `${challanNo} (${inserted.processName})`);
    if (inserted.orderId) await safeSyncOrderTna(inserted.orderId);
    res.status(201).json({ ...inserted, ...metrics });
  } catch (err) {
    sendError(res, err, 'Failed to create job work challan.');
  }
});

app.put('/api/job-work/:id', requireAuth, async (req: AuthRequest, res) => {
  if (!(await checkPermission(req, res, 'jobwork', 'canEdit'))) return;
  try {
    const id = Number(req.params.id);
    const [existing] = await db.select().from(jobWorkChallans).where(eq(jobWorkChallans.id, id)).limit(1);
    if (!existing) {
      res.status(404).json({ error: 'Challan not found.' });
      return;
    }
    const b = req.body ?? {};
    const merged = {
      outwardWeightKg: b.outwardWeightKg !== undefined ? Number(b.outwardWeightKg) || 0 : existing.outwardWeightKg,
      returnWeightKg: b.returnWeightKg !== undefined ? Number(b.returnWeightKg) || 0 : existing.returnWeightKg,
      acceptedWeightKg: b.acceptedWeightKg !== undefined ? Number(b.acceptedWeightKg) || 0 : existing.acceptedWeightKg,
      rejectedWeightKg: b.rejectedWeightKg !== undefined ? Number(b.rejectedWeightKg) || 0 : existing.rejectedWeightKg,
      expectedLossPct: b.expectedLossPct !== undefined ? Number(b.expectedLossPct) || 0 : existing.expectedLossPct,
      ratePerKg: b.ratePerKg !== undefined ? Number(b.ratePerKg) || 0 : existing.ratePerKg,
    };
    const metrics = computeJobWorkMetrics(merged);

    const [updated] = await db
      .update(jobWorkChallans)
      .set({
        ...merged,
        orderId: b.orderId !== undefined ? (b.orderId ? Number(b.orderId) : null) : existing.orderId,
        styleNumber: b.styleNumber !== undefined ? String(b.styleNumber) : existing.styleNumber,
        supplierId: b.supplierId !== undefined ? Number(b.supplierId) : existing.supplierId,
        processName: b.processName !== undefined ? String(b.processName) : existing.processName,
        lotNumber: b.lotNumber !== undefined ? String(b.lotNumber) : existing.lotNumber,
        materialDesc: b.materialDesc !== undefined ? String(b.materialDesc) : existing.materialDesc,
        amount: metrics.amount,
        status: b.status !== undefined ? String(b.status) : existing.status,
        remarks: b.remarks !== undefined ? String(b.remarks) : existing.remarks,
      })
      .where(eq(jobWorkChallans.id, id))
      .returning();

    await logActivity(req, 'jobwork', 'UPDATE', 'job_work_challan', id, `${updated.challanNo} — Loss ${metrics.actualLossPct}%`);
    if (updated.orderId) await safeSyncOrderTna(updated.orderId);
    res.json({ ...updated, ...metrics });
  } catch (err) {
    sendError(res, err, 'Failed to update job work challan.');
  }
});

app.delete('/api/job-work/:id', requireAuth, async (req: AuthRequest, res) => {
  if (!(await checkPermission(req, res, 'jobwork', 'canDelete'))) return;
  try {
    const id = Number(req.params.id);
    await db.delete(jobWorkChallans).where(eq(jobWorkChallans.id, id));
    res.json({ ok: true });
  } catch (err) {
    sendError(res, err, 'Failed to delete job work challan.');
  }
});

// ================= ORDER-WISE P&L & CLOSURE =================
async function computeOrderPnlList() {
  const [allOrders, allBuyers, allCostings, allPos, allJw, allFin, allShipments, allQuality, allProd, allClosures] = await Promise.all([
    db.select().from(orders).orderBy(desc(orders.id)),
    db.select().from(buyers),
    db
      .select({
        id: costingSheets.id,
        orderId: costingSheets.orderId,
        isLocked: costingSheets.isLocked,
        status: costingSheets.status,
        totalProductionCost: costingSheets.totalProductionCost,
        orderQty: costingSheets.orderQty,
        currency: costingSheets.currency,
        templateJson: costingSheets.templateJson,
      })
      .from(costingSheets)
      .orderBy(desc(costingSheets.id)),
    db.select().from(purchaseOrders),
    db.select().from(jobWorkChallans),
    db.select().from(financeTransactions),
    db.select().from(shipments),
    db.select().from(qualityInspections),
    db.select().from(productionLogs),
    db.select().from(orderClosures).orderBy(desc(orderClosures.id)),
  ]);

  const buyerMap = new Map(allBuyers.map((b) => [b.id, b]));
  return allOrders.map((ord) => {
    const buyer = buyerMap.get(ord.buyerId);
    const ordCostings = allCostings.filter((c) => c.orderId === ord.id);
    const activeCosting = ordCostings.find((c) => c.isLocked || c.status === 'Approved') ?? ordCostings[0] ?? null;

    const confirmedRevenueInr = Number(toInr(ord.orderQty * ord.unitPrice, ord.currency).toFixed(0));
    const ordShipments = allShipments.filter((s) => s.orderId === ord.id);
    const shippedQty = ordShipments.reduce((s, x) => s + Number(x.packedQty || 0), 0);
    const shippedRevenueInr = Number(toInr(shippedQty * ord.unitPrice, ord.currency).toFixed(0));

    const budgetInr = activeCosting
      ? Number((activeCosting.totalProductionCost * Math.max(activeCosting.orderQty || ord.orderQty, 1) * costingToInrFactor(activeCosting)).toFixed(0))
      : 0;

    const ordPos = allPos.filter((p) => p.orderId === ord.id && p.status !== 'Cancelled' && p.status !== 'Cost Rejected');
    const poCommitmentInr = Number(ordPos.reduce((s, p) => s + toInr(p.subtotal > 0 ? p.subtotal : p.totalAmount, p.currency), 0).toFixed(0));

    const ordJw = allJw.filter((j) => j.orderId === ord.id);
    const jobWorkCostInr = Number(ordJw.reduce((s, j) => s + Number(j.amount || 0), 0).toFixed(0));
    const fabricLossKg = Number(
      ordJw.reduce((s, j) => s + (j.returnWeightKg > 0 ? Math.max(0, j.outwardWeightKg - j.returnWeightKg) : 0), 0).toFixed(2),
    );

    const ordFin = allFin.filter((f) => f.orderId === ord.id);
    const actualInvoicedCostInr = Number(
      ordFin
        .filter((f) => ['Supplier Bill', 'Job Work Expense', 'Factory Expense', 'Salary Expense', 'Petty Cash'].includes(f.entryType))
        .reduce((s, f) => s + toInr(f.totalAmount, f.currency, f.exchangeRate), 0)
        .toFixed(0),
    );
    const actualPaidCostInr = Number(
      ordFin
        .filter((f) => f.entryType === 'Supplier Payment' || (f.paymentStatus === 'Paid' && isSupplierBillType(f.entryType)))
        .reduce((s, f) => s + toInr(f.totalAmount, f.currency, f.exchangeRate), 0)
        .toFixed(0),
    );
    const buyerReceivedInr = Number(
      ordFin
        .filter((f) => f.entryType === 'Buyer Receipt')
        .reduce((s, f) => s + toInr(f.totalAmount, f.currency, f.exchangeRate), 0)
        .toFixed(0),
    );

    const effectiveCostInr = actualInvoicedCostInr > 0 ? actualInvoicedCostInr : Math.max(poCommitmentInr, jobWorkCostInr);
    const effectiveRevenueInr = shippedRevenueInr > 0 ? shippedRevenueInr : confirmedRevenueInr;
    const profitInr = effectiveRevenueInr - effectiveCostInr;
    const marginPct = effectiveRevenueInr > 0 ? Number(((profitInr / effectiveRevenueInr) * 100).toFixed(1)) : 0;
    const budgetVarianceInr = budgetInr > 0 ? budgetInr - effectiveCostInr : 0;

    const ordQc = allQuality.filter((q) => q.orderId === ord.id);
    const finalQcPassed = ordQc.some((q) => q.inspectionType === 'Final' && q.status === 'Pass') || ordQc.some((q) => q.status === 'Pass');
    const ordProd = allProd.filter((p) => p.orderId === ord.id);
    const producedQty = ordProd.reduce((s, p) => s + Number(p.goodQty || p.actualQty || 0), 0);
    const pendingPos = ordPos.filter((p) => p.status === 'Pending Cost Approval').length;
    const unpaidBills = ordFin.filter((f) => isSupplierBillType(f.entryType) && f.paymentStatus !== 'Paid').length;

    const checklist = [
      { key: 'costing', label: 'Costing approved / saved', passed: Boolean(activeCosting) },
      { key: 'production', label: 'Production logged', passed: producedQty > 0 },
      { key: 'quality', label: 'Quality inspection passed', passed: finalQcPassed },
      { key: 'shipment', label: 'Shipment completed', passed: shippedQty >= ord.orderQty && ord.orderQty > 0 },
      { key: 'poApproval', label: 'No pending over-cost POs', passed: pendingPos === 0 },
      { key: 'billsPaid', label: 'All supplier bills settled', passed: unpaidBills === 0 },
    ];

    const closureHistory = allClosures.filter((c) => c.orderId === ord.id);
    return {
      orderId: ord.id,
      orderNo: ord.orderNo,
      buyerId: ord.buyerId,
      buyerPoNumber: ord.buyerPoNumber,
      buyerName: buyer?.companyName ?? '',
      styleNumber: ord.styleNumber,
      status: ord.status,
      currency: ord.currency,
      confirmedQty: ord.orderQty,
      shippedQty,
      producedQty,
      confirmedRevenueInr,
      shippedRevenueInr,
      budgetInr,
      poCommitmentInr,
      jobWorkCostInr,
      fabricLossKg,
      actualInvoicedCostInr,
      actualPaidCostInr,
      buyerReceivedInr,
      effectiveCostInr,
      costPerGarmentInr: ord.orderQty > 0 ? Number((effectiveCostInr / ord.orderQty).toFixed(2)) : 0,
      profitInr,
      marginPct,
      budgetVarianceInr,
      costType: actualInvoicedCostInr > 0 ? 'Actual Invoiced' : poCommitmentInr > 0 ? 'PO Committed (Est.)' : 'Pending Bills',
      checklist,
      readyToClose: checklist.every((c) => c.passed),
      latestClosure: closureHistory[0] ?? null,
    };
  });
}

app.get('/api/order-pnl', requireAuth, async (req: AuthRequest, res) => {
  if (denyBuyer(req, res)) return;
  try {
    const scopedBuyerIds = getScopedBuyerIds(req);
    const list = await computeOrderPnlList();
    res.json(
      scopedBuyerIds !== null
        ? list.filter((row) => scopedBuyerIds.includes(row.buyerId))
        : list,
    );
  } catch (err) {
    sendError(res, err, 'Failed to calculate order P&L.');
  }
});

app.post('/api/orders/:id/close', requireAuth, async (req: AuthRequest, res) => {
  const role = req.erpUser?.role ?? '';
  if (!['Managing Director', 'General Manager', 'Accounts Manager'].includes(role)) {
    res.status(403).json({ error: 'Only Managing Director, General Manager, or Accounts Manager can close orders.' });
    return;
  }
  try {
    const orderId = Number(req.params.id);
    const list = await computeOrderPnlList();
    const pnl = list.find((x) => x.orderId === orderId);
    if (!pnl) {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }
    const remarks = String(req.body?.remarks ?? '').trim();
    const forceClose = req.body?.force === true;
    if (!pnl.readyToClose && !forceClose) {
      res.status(400).json({
        error: 'Some order closure checks are incomplete. Review the checklist or provide a manager override reason.',
        checklist: pnl.checklist,
        requiresForce: true,
      });
      return;
    }
    if (!pnl.readyToClose && remarks.length < 5) {
      res.status(400).json({ error: 'Please enter a manager reason (at least 5 characters) to close with pending items.' });
      return;
    }

    await db.transaction(async (tx) => {
      await tx.update(orders).set({ status: 'Closed' }).where(eq(orders.id, orderId));
      await tx.insert(orderClosures).values({
        orderId,
        action: 'Closed',
        closedBy: req.erpUser?.fullName || req.erpUser?.email || 'Manager',
        confirmedQty: pnl.confirmedQty,
        shippedQty: pnl.shippedQty,
        revenueInr: pnl.shippedRevenueInr > 0 ? pnl.shippedRevenueInr : pnl.confirmedRevenueInr,
        budgetInr: pnl.budgetInr,
        actualCostInr: pnl.effectiveCostInr,
        profitInr: pnl.profitInr,
        marginPct: pnl.marginPct,
        fabricLossKg: pnl.fabricLossKg,
        checklistJson: JSON.stringify(pnl.checklist),
        remarks,
      });
    });
    await logActivity(req, 'pnl', 'CLOSE_ORDER', 'order', orderId, `Closed ${pnl.orderNo} — Net Profit INR ${pnl.profitInr}`);
    res.json({ ok: true, pnl });
  } catch (err) {
    sendError(res, err, 'Failed to close order.');
  }
});

app.post('/api/orders/:id/reopen', requireAuth, async (req: AuthRequest, res) => {
  if (req.erpUser?.role !== 'Managing Director') {
    res.status(403).json({ error: 'Only the Managing Director can reopen a closed order.' });
    return;
  }
  try {
    const orderId = Number(req.params.id);
    const remarks = String(req.body?.remarks ?? 'Reopened by Managing Director').trim();
    await db.transaction(async (tx) => {
      await tx.update(orders).set({ status: 'Confirmed' }).where(eq(orders.id, orderId));
      await tx.insert(orderClosures).values({
        orderId,
        action: 'Reopened',
        closedBy: req.erpUser?.fullName || 'Managing Director',
        remarks,
      });
    });
    await logActivity(req, 'pnl', 'REOPEN_ORDER', 'order', orderId, remarks);
    res.json({ ok: true });
  } catch (err) {
    sendError(res, err, 'Failed to reopen order.');
  }
});

// ================= COMMERCIAL: ENQUIRIES & QUOTATIONS =================
app.get('/api/enquiries', requireAuth, async (req: AuthRequest, res) => {
  if (denyBuyer(req, res)) return;
  try {
    const scopedBuyerIds = getScopedBuyerIds(req);
    if (scopedBuyerIds !== null && scopedBuyerIds.length === 0) {
      res.json([]);
      return;
    }
    const [rows, allBuyers, allOrders] = await Promise.all([
      scopedBuyerIds !== null
        ? db.select().from(enquiries).where(inArray(enquiries.buyerId, scopedBuyerIds)).orderBy(desc(enquiries.id))
        : db.select().from(enquiries).orderBy(desc(enquiries.id)),
      db.select({ id: buyers.id, companyName: buyers.companyName, buyerCode: buyers.buyerCode }).from(buyers),
      db.select({ id: orders.id, orderNo: orders.orderNo }).from(orders),
    ]);
    const buyerMap = new Map(allBuyers.map((b) => [b.id, b]));
    const orderMap = new Map(allOrders.map((o) => [o.id, o]));
    res.json(
      rows.map((r) => ({
        ...r,
        buyerName: buyerMap.get(r.buyerId)?.companyName ?? '',
        convertedOrderNo: r.convertedOrderId ? orderMap.get(r.convertedOrderId)?.orderNo ?? '' : '',
      })),
    );
  } catch (err) {
    sendError(res, err, 'Failed to fetch buyer enquiries.');
  }
});

app.post('/api/enquiries', requireAuth, async (req: AuthRequest, res) => {
  if (!(await checkPermission(req, res, 'commercial', 'canCreate'))) return;
  try {
    const b = req.body ?? {};
    const buyerId = Number(b.buyerId);
    const styleRef = String(b.styleRef ?? '').trim();
    if (!Number.isInteger(buyerId) || buyerId <= 0 || !styleRef) {
      res.status(400).json({ error: 'Buyer and style reference are required.' });
      return;
    }
    const enquiryNo = String(b.enquiryNo ?? '').trim() || `ENQ-${new Date().getFullYear()}-${String(Date.now()).slice(-4)}`;
    const [inserted] = await db
      .insert(enquiries)
      .values({
        enquiryNo,
        enquiryDate: String(b.enquiryDate ?? new Date().toISOString().slice(0, 10)),
        buyerId,
        styleRef,
        category: String(b.category ?? 'Knitwear'),
        description: String(b.description ?? ''),
        fabricSpec: String(b.fabricSpec ?? ''),
        gsm: Number(b.gsm ?? 0) || 0,
        colourSize: String(b.colourSize ?? ''),
        printEmbReq: String(b.printEmbReq ?? ''),
        sampleReq: String(b.sampleReq ?? ''),
        qty: Number(b.qty ?? 0) || 0,
        targetPrice: Number(b.targetPrice ?? 0) || 0,
        currency: String(b.currency ?? 'USD').toUpperCase(),
        targetDeliveryDate: String(b.targetDeliveryDate ?? ''),
        followUpNotes: String(b.followUpNotes ?? ''),
        status: String(b.status ?? 'Open'),
        createdBy: req.erpUser?.fullName || req.erpUser?.email || '',
      })
      .returning();
    await logActivity(req, 'commercial', 'CREATE', 'enquiry', inserted.id, `${enquiryNo} (${styleRef})`);
    res.status(201).json(inserted);
  } catch (err) {
    sendError(res, err, 'Failed to create enquiry.');
  }
});

app.put('/api/enquiries/:id', requireAuth, async (req: AuthRequest, res) => {
  if (!(await checkPermission(req, res, 'commercial', 'canEdit'))) return;
  try {
    const id = Number(req.params.id);
    const b = req.body ?? {};
    const [updated] = await db
      .update(enquiries)
      .set({
        buyerId: b.buyerId !== undefined ? Number(b.buyerId) : undefined,
        styleRef: b.styleRef !== undefined ? String(b.styleRef).trim() : undefined,
        category: b.category !== undefined ? String(b.category) : undefined,
        description: b.description !== undefined ? String(b.description) : undefined,
        fabricSpec: b.fabricSpec !== undefined ? String(b.fabricSpec) : undefined,
        gsm: b.gsm !== undefined ? Number(b.gsm) || 0 : undefined,
        colourSize: b.colourSize !== undefined ? String(b.colourSize) : undefined,
        printEmbReq: b.printEmbReq !== undefined ? String(b.printEmbReq) : undefined,
        sampleReq: b.sampleReq !== undefined ? String(b.sampleReq) : undefined,
        qty: b.qty !== undefined ? Number(b.qty) || 0 : undefined,
        targetPrice: b.targetPrice !== undefined ? Number(b.targetPrice) || 0 : undefined,
        currency: b.currency !== undefined ? String(b.currency).toUpperCase() : undefined,
        targetDeliveryDate: b.targetDeliveryDate !== undefined ? String(b.targetDeliveryDate) : undefined,
        followUpNotes: b.followUpNotes !== undefined ? String(b.followUpNotes) : undefined,
        status: b.status !== undefined ? String(b.status) : undefined,
      })
      .where(eq(enquiries.id, id))
      .returning();
    if (!updated) {
      res.status(404).json({ error: 'Enquiry not found.' });
      return;
    }
    await logActivity(req, 'commercial', 'UPDATE', 'enquiry', id, `${updated.enquiryNo} — ${updated.status}`);
    res.json(updated);
  } catch (err) {
    sendError(res, err, 'Failed to update enquiry.');
  }
});

app.delete('/api/enquiries/:id', requireAuth, async (req: AuthRequest, res) => {
  if (!(await checkPermission(req, res, 'commercial', 'canDelete'))) return;
  try {
    const id = Number(req.params.id);
    await db.delete(enquiries).where(eq(enquiries.id, id));
    await logActivity(req, 'commercial', 'DELETE', 'enquiry', id, 'Deleted enquiry');
    res.json({ ok: true });
  } catch (err) {
    sendError(res, err, 'Failed to delete enquiry.');
  }
});

app.get('/api/quotations', requireAuth, async (req: AuthRequest, res) => {
  if (denyBuyer(req, res)) return;
  try {
    const scopedBuyerIds = getScopedBuyerIds(req);
    if (scopedBuyerIds !== null && scopedBuyerIds.length === 0) {
      res.json([]);
      return;
    }
    const [rows, allBuyers, allEnqs, allOrders] = await Promise.all([
      scopedBuyerIds !== null
        ? db.select().from(quotations).where(inArray(quotations.buyerId, scopedBuyerIds)).orderBy(desc(quotations.id))
        : db.select().from(quotations).orderBy(desc(quotations.id)),
      db.select({ id: buyers.id, companyName: buyers.companyName }).from(buyers),
      db.select({ id: enquiries.id, enquiryNo: enquiries.enquiryNo }).from(enquiries),
      db.select({ id: orders.id, orderNo: orders.orderNo }).from(orders),
    ]);
    const bMap = new Map(allBuyers.map((b) => [b.id, b]));
    const eMap = new Map(allEnqs.map((e) => [e.id, e]));
    const oMap = new Map(allOrders.map((o) => [o.id, o]));
    res.json(
      rows.map((r) => ({
        ...r,
        buyerName: bMap.get(r.buyerId)?.companyName ?? '',
        enquiryNo: r.enquiryId ? eMap.get(r.enquiryId)?.enquiryNo ?? '' : '',
        convertedOrderNo: r.convertedOrderId ? oMap.get(r.convertedOrderId)?.orderNo ?? '' : '',
      })),
    );
  } catch (err) {
    sendError(res, err, 'Failed to fetch quotations.');
  }
});

app.post('/api/quotations', requireAuth, async (req: AuthRequest, res) => {
  if (!(await checkPermission(req, res, 'commercial', 'canCreate'))) return;
  try {
    const b = req.body ?? {};
    const buyerId = Number(b.buyerId);
    const styleNumber = String(b.styleNumber ?? '').trim();
    if (!Number.isInteger(buyerId) || buyerId <= 0 || !styleNumber) {
      res.status(400).json({ error: 'Buyer and style number are required.' });
      return;
    }
    const quotationNo = String(b.quotationNo ?? '').trim() || `QTN-${new Date().getFullYear()}-${String(Date.now()).slice(-4)}`;
    const costPerPc = Number(b.costPerPc ?? 0) || 0;
    const marginPct = Number(b.marginPct ?? 15) || 0;
    const unitPrice = Number(b.unitPrice ?? 0) > 0 ? Number(b.unitPrice) : Number((costPerPc * (1 + marginPct / 100)).toFixed(2));
    const [inserted] = await db
      .insert(quotations)
      .values({
        quotationNo,
        enquiryId: b.enquiryId ? Number(b.enquiryId) : null,
        buyerId,
        versionNo: 1,
        styleNumber,
        description: String(b.description ?? ''),
        qty: Number(b.qty ?? 0) || 0,
        costPerPc,
        marginPct,
        unitPrice,
        currency: String(b.currency ?? 'USD').toUpperCase(),
        paymentTerms: String(b.paymentTerms ?? 'LC 60 Days'),
        deliveryTerms: String(b.deliveryTerms ?? 'FOB Tiruppur / Tuticorin'),
        validUntil: String(b.validUntil ?? ''),
        negotiationNotes: String(b.negotiationNotes ?? ''),
        status: 'Draft',
        createdBy: req.erpUser?.fullName || req.erpUser?.email || '',
      })
      .returning();
    if (inserted.enquiryId) {
      await db.update(enquiries).set({ status: 'Quoted' }).where(eq(enquiries.id, inserted.enquiryId));
    }
    await logActivity(req, 'commercial', 'CREATE', 'quotation', inserted.id, `${quotationNo} (${styleNumber})`);
    res.status(201).json(inserted);
  } catch (err) {
    sendError(res, err, 'Failed to create quotation.');
  }
});

app.put('/api/quotations/:id', requireAuth, async (req: AuthRequest, res) => {
  if (!(await checkPermission(req, res, 'commercial', 'canEdit'))) return;
  try {
    const id = Number(req.params.id);
    const b = req.body ?? {};
    const [updated] = await db
      .update(quotations)
      .set({
        styleNumber: b.styleNumber !== undefined ? String(b.styleNumber).trim() : undefined,
        description: b.description !== undefined ? String(b.description) : undefined,
        qty: b.qty !== undefined ? Number(b.qty) || 0 : undefined,
        costPerPc: b.costPerPc !== undefined ? Number(b.costPerPc) || 0 : undefined,
        marginPct: b.marginPct !== undefined ? Number(b.marginPct) || 0 : undefined,
        unitPrice: b.unitPrice !== undefined ? Number(b.unitPrice) || 0 : undefined,
        currency: b.currency !== undefined ? String(b.currency).toUpperCase() : undefined,
        paymentTerms: b.paymentTerms !== undefined ? String(b.paymentTerms) : undefined,
        deliveryTerms: b.deliveryTerms !== undefined ? String(b.deliveryTerms) : undefined,
        validUntil: b.validUntil !== undefined ? String(b.validUntil) : undefined,
        negotiationNotes: b.negotiationNotes !== undefined ? String(b.negotiationNotes) : undefined,
        status: b.status !== undefined ? String(b.status) : undefined,
      })
      .where(eq(quotations.id, id))
      .returning();
    if (!updated) {
      res.status(404).json({ error: 'Quotation not found.' });
      return;
    }
    await logActivity(req, 'commercial', 'UPDATE', 'quotation', id, `${updated.quotationNo} — ${updated.status}`);
    res.json(updated);
  } catch (err) {
    sendError(res, err, 'Failed to update quotation.');
  }
});

app.post('/api/quotations/:id/revise', requireAuth, async (req: AuthRequest, res) => {
  if (!(await checkPermission(req, res, 'commercial', 'canCreate'))) return;
  try {
    const id = Number(req.params.id);
    const [orig] = await db.select().from(quotations).where(eq(quotations.id, id)).limit(1);
    if (!orig) {
      res.status(404).json({ error: 'Quotation not found.' });
      return;
    }
    const nextVer = (orig.versionNo || 1) + 1;
    const baseNo = orig.quotationNo.replace(/-R\d+$/, '');
    const [created] = await db
      .insert(quotations)
      .values({
        quotationNo: `${baseNo}-R${nextVer}`,
        enquiryId: orig.enquiryId,
        buyerId: orig.buyerId,
        versionNo: nextVer,
        styleNumber: orig.styleNumber,
        description: orig.description,
        qty: orig.qty,
        costPerPc: orig.costPerPc,
        marginPct: orig.marginPct,
        unitPrice: orig.unitPrice,
        currency: orig.currency,
        paymentTerms: orig.paymentTerms,
        deliveryTerms: orig.deliveryTerms,
        validUntil: orig.validUntil,
        negotiationNotes: orig.negotiationNotes,
        status: 'Draft',
        createdBy: req.erpUser?.fullName || req.erpUser?.email || '',
      })
      .returning();
    await logActivity(req, 'commercial', 'REVISE', 'quotation', created.id, `Created ${created.quotationNo} from ${orig.quotationNo}`);
    res.status(201).json(created);
  } catch (err) {
    sendError(res, err, 'Failed to revise quotation.');
  }
});

app.post('/api/quotations/:id/approve', requireAuth, async (req: AuthRequest, res) => {
  if (!(await checkPermission(req, res, 'commercial', 'canApprove'))) return;
  try {
    const id = Number(req.params.id);
    const [updated] = await db
      .update(quotations)
      .set({
        status: 'Approved',
        approvedBy: req.erpUser?.fullName || req.erpUser?.email || 'Manager',
        approvedAt: new Date().toISOString().slice(0, 10),
      })
      .where(eq(quotations.id, id))
      .returning();
    if (!updated) {
      res.status(404).json({ error: 'Quotation not found.' });
      return;
    }
    await logActivity(req, 'commercial', 'APPROVE', 'quotation', id, `Approved ${updated.quotationNo} @ ${updated.currency} ${updated.unitPrice}`);
    res.json(updated);
  } catch (err) {
    sendError(res, err, 'Failed to approve quotation.');
  }
});

app.post('/api/quotations/:id/convert-order', requireAuth, async (req: AuthRequest, res) => {
  if (!(await checkPermission(req, res, 'orders', 'canCreate'))) return;
  try {
    const id = Number(req.params.id);
    const [qtn] = await db.select().from(quotations).where(eq(quotations.id, id)).limit(1);
    if (!qtn) {
      res.status(404).json({ error: 'Quotation not found.' });
      return;
    }
    if (qtn.convertedOrderId) {
      res.status(409).json({ error: 'This quotation has already been converted to an order.' });
      return;
    }
    const orderNo = `AA-${new Date().getFullYear()}-${String(Math.floor(1000 + Math.random() * 9000))}`;
    const buyerPoNumber = String(req.body?.buyerPoNumber ?? qtn.quotationNo).trim();
    const deliveryDate = String(req.body?.deliveryDate ?? qtn.validUntil ?? '').trim();

    const createdOrder = await db.transaction(async (tx) => {
      const [ord] = await tx
        .insert(orders)
        .values({
          orderNo,
          buyerId: qtn.buyerId,
          buyerPoNumber,
          styleNumber: qtn.styleNumber,
          description: qtn.description,
          category: 'Knitwear',
          orderQty: Math.max(1, qtn.qty || 1),
          unitPrice: qtn.unitPrice,
          currency: qtn.currency,
          deliveryDate,
          shipmentDate: deliveryDate,
          status: 'Confirmed',
          merchandiserName: req.erpUser?.fullName || '',
          notes: `Converted from quotation ${qtn.quotationNo} (Rev ${qtn.versionNo}). ${qtn.paymentTerms} · ${qtn.deliveryTerms}`,
        })
        .returning();

      await tx.update(quotations).set({ status: 'Accepted', convertedOrderId: ord.id }).where(eq(quotations.id, qtn.id));
      if (qtn.enquiryId) {
        await tx.update(enquiries).set({ status: 'Won', convertedOrderId: ord.id }).where(eq(enquiries.id, qtn.enquiryId));
      }
      return ord;
    });

    await logActivity(req, 'commercial', 'CONVERT_ORDER', 'order', createdOrder.id, `Converted ${qtn.quotationNo} -> ${createdOrder.orderNo}`);
    res.status(201).json(createdOrder);
  } catch (err) {
    sendError(res, err, 'Failed to convert quotation to order.');
  }
});

app.delete('/api/quotations/:id', requireAuth, async (req: AuthRequest, res) => {
  if (!(await checkPermission(req, res, 'commercial', 'canDelete'))) return;
  try {
    const id = Number(req.params.id);
    await db.delete(quotations).where(eq(quotations.id, id));
    res.json({ ok: true });
  } catch (err) {
    sendError(res, err, 'Failed to delete quotation.');
  }
});

// ================= BARCODE / QR CODE TRACKING =================
app.get('/api/qr-codes', requireAuth, async (req: AuthRequest, res) => {
  if (denyBuyer(req, res)) return;
  try {
    const [codes, allOrders, recentLogs] = await Promise.all([
      db.select().from(qrCodes).orderBy(desc(qrCodes.id)),
      db.select({ id: orders.id, orderNo: orders.orderNo }).from(orders),
      db.select().from(qrScanLogs).orderBy(desc(qrScanLogs.id)).limit(100),
    ]);
    const oMap = new Map(allOrders.map((o) => [o.id, o]));
    res.json({
      codes: codes.map((c) => ({ ...c, orderNo: c.orderId ? oMap.get(c.orderId)?.orderNo ?? '' : '' })),
      recentLogs,
    });
  } catch (err) {
    sendError(res, err, 'Failed to load QR codes.');
  }
});

app.post('/api/qr-codes', requireAuth, async (req: AuthRequest, res) => {
  if (!(await checkPermission(req, res, 'qr', 'canCreate'))) return;
  try {
    const b = req.body ?? {};
    const entityType = String(b.entityType ?? 'Fabric Roll').trim();
    const entityRef = String(b.entityRef ?? '').trim();
    if (!entityRef) {
      res.status(400).json({ error: 'Reference number (roll/batch/bundle/carton) is required.' });
      return;
    }
    const prefix = entityType.startsWith('Fabric')
      ? 'FR'
      : entityType.startsWith('Trims')
        ? 'TR'
        : entityType.startsWith('Production')
          ? 'BD'
          : 'CT';
    const rand = crypto.randomBytes(3).toString('hex').toUpperCase();
    const qrCodeStr = String(b.qrCode ?? '').trim() || `AA-${prefix}-${new Date().getFullYear().toString().slice(-2)}-${rand}`;

    const [inserted] = await db
      .insert(qrCodes)
      .values({
        qrCode: qrCodeStr,
        entityType,
        entityRef,
        orderId: b.orderId ? Number(b.orderId) : null,
        styleNumber: String(b.styleNumber ?? ''),
        buyerName: String(b.buyerName ?? ''),
        supplierName: String(b.supplierName ?? ''),
        colour: String(b.colour ?? ''),
        sizeInfo: String(b.sizeInfo ?? ''),
        dyeLot: String(b.dyeLot ?? ''),
        gsm: Number(b.gsm ?? 0) || 0,
        qty: Number(b.qty ?? 0) || 0,
        unit: String(b.unit ?? (entityType.startsWith('Fabric') ? 'kg' : 'pcs')),
        currentLocation: String(b.currentLocation ?? 'Main Store'),
        status: 'Active',
        remarks: String(b.remarks ?? ''),
        createdBy: req.erpUser?.fullName || req.erpUser?.email || '',
      })
      .returning();

    await logActivity(req, 'qr', 'CREATE', 'qr_code', inserted.id, `Generated ${qrCodeStr} (${entityType}: ${entityRef})`);
    res.status(201).json(inserted);
  } catch (err) {
    sendError(res, err, 'Failed to generate QR code.');
  }
});

app.get('/api/qr-codes/lookup/:code', requireAuth, async (req: AuthRequest, res) => {
  if (denyBuyer(req, res)) return;
  try {
    const code = String(req.params.code || '').trim();
    const [item] = await db.select().from(qrCodes).where(eq(qrCodes.qrCode, code)).limit(1);
    if (!item) {
      res.status(404).json({ error: `QR code "${code}" not found in ERP.` });
      return;
    }
    const logs = await db.select().from(qrScanLogs).where(eq(qrScanLogs.qrId, item.id)).orderBy(desc(qrScanLogs.id));
    res.json({ item, logs });
  } catch (err) {
    sendError(res, err, 'QR lookup failed.');
  }
});

app.post('/api/qr-codes/scan', requireAuth, async (req: AuthRequest, res) => {
  if (denyBuyer(req, res)) return;
  try {
    const b = req.body ?? {};
    const code = String(b.qrCode ?? '').trim();
    const scanStage = String(b.scanStage ?? '').trim();
    const location = String(b.location ?? '').trim();
    if (!code || !scanStage) {
      res.status(400).json({ error: 'QR code and scan stage are required.' });
      return;
    }
    const [item] = await db.select().from(qrCodes).where(eq(qrCodes.qrCode, code)).limit(1);
    if (!item) {
      res.status(404).json({ error: `QR code "${code}" is not registered in the ERP.` });
      return;
    }

    // Duplicate scan protection for identical stage unless explicitly overridden as Re-check
    const prior = await db
      .select()
      .from(qrScanLogs)
      .where(and(eq(qrScanLogs.qrId, item.id), eq(qrScanLogs.scanStage, scanStage), eq(qrScanLogs.result, 'Success')))
      .limit(1);
    const isDuplicate = prior.length > 0 && b.allowRecheck !== true;

    const resultStatus = isDuplicate ? 'Duplicate Blocked' : 'Success';
    const [logRow] = await db
      .insert(qrScanLogs)
      .values({
        qrId: item.id,
        qrCode: item.qrCode,
        scanStage,
        actionType: String(b.actionType ?? (isDuplicate ? 'Duplicate Attempt' : 'Stage Scan')),
        location: location || item.currentLocation,
        scannedBy: req.erpUser?.fullName || req.erpUser?.email || '',
        userRole: req.erpUser?.role || '',
        result: resultStatus,
        remarks: String(b.remarks ?? ''),
      })
      .returning();

    if (isDuplicate) {
      res.status(409).json({
        error: `Duplicate scan blocked: ${item.qrCode} was already scanned at "${scanStage}".`,
        item,
        log: logRow,
        duplicate: true,
      });
      return;
    }

    const nextStatus =
      scanStage === 'Shipment'
        ? 'Shipped'
        : scanStage === 'Packing'
          ? 'Packed'
          : scanStage === 'Fabric Issue'
            ? 'Issued'
            : ['Cutting', 'Printing', 'Embroidery', 'Sewing', 'Finishing', 'Quality'].includes(scanStage)
              ? 'In Production'
              : item.status;

    const [updatedItem] = await db
      .update(qrCodes)
      .set({
        currentLocation: location || scanStage,
        status: nextStatus,
      })
      .where(eq(qrCodes.id, item.id))
      .returning();

    await logActivity(req, 'qr', 'SCAN', 'qr_code', item.id, `${item.qrCode} scanned at ${scanStage}`);
    res.json({ item: updatedItem, log: logRow });
  } catch (err) {
    sendError(res, err, 'Failed to process QR scan.');
  }
});

app.get('/api/qr-codes/:id/logs', requireAuth, async (req: AuthRequest, res) => {
  if (denyBuyer(req, res)) return;
  try {
    const id = Number(req.params.id);
    const logs = await db.select().from(qrScanLogs).where(eq(qrScanLogs.qrId, id)).orderBy(desc(qrScanLogs.id));
    res.json(logs);
  } catch (err) {
    sendError(res, err, 'Failed to load scan logs.');
  }
});

app.delete('/api/qr-codes/:id', requireAuth, async (req: AuthRequest, res) => {
  if (!(await checkPermission(req, res, 'qr', 'canDelete'))) return;
  try {
    const id = Number(req.params.id);
    await db.delete(qrCodes).where(eq(qrCodes.id, id));
    res.json({ ok: true });
  } catch (err) {
    sendError(res, err, 'Failed to delete QR record.');
  }
});

// ================= CENTRALISED MASTER DATA =================
app.get('/api/masters', requireAuth, async (req: AuthRequest, res) => {
  if (denyBuyer(req, res)) return;
  try {
    const masterType = req.query.masterType ? String(req.query.masterType) : '';
    const rows = masterType
      ? await db.select().from(masterRecords).where(eq(masterRecords.masterType, masterType)).orderBy(asc(masterRecords.code))
      : await db.select().from(masterRecords).orderBy(asc(masterRecords.masterType), asc(masterRecords.code));
    res.json(rows);
  } catch (err) {
    sendError(res, err, 'Failed to fetch master records.');
  }
});

app.post('/api/masters', requireAuth, async (req: AuthRequest, res) => {
  if (!(await checkPermission(req, res, 'masters', 'canCreate'))) return;
  try {
    const b = req.body ?? {};
    const masterType = String(b.masterType ?? '').trim();
    const code = String(b.code ?? '').trim().toUpperCase();
    const name = String(b.name ?? '').trim();
    if (!masterType || !code || !name) {
      res.status(400).json({ error: 'Master type, unique code, and name are required.' });
      return;
    }
    const existing = await db
      .select({ id: masterRecords.id })
      .from(masterRecords)
      .where(and(eq(masterRecords.masterType, masterType), eq(masterRecords.code, code)))
      .limit(1);
    if (existing.length > 0) {
      res.status(409).json({ error: `Duplicate code "${code}" already exists under ${masterType}.` });
      return;
    }
    const [inserted] = await db
      .insert(masterRecords)
      .values({
        masterType,
        code,
        name,
        description: String(b.description ?? ''),
        extraValue: String(b.extraValue ?? ''),
        isActive: b.isActive !== false,
        createdBy: req.erpUser?.fullName || req.erpUser?.email || '',
      })
      .returning();
    await logActivity(req, 'masters', 'CREATE', 'master_record', inserted.id, `${masterType}: ${code} (${name})`);
    res.status(201).json(inserted);
  } catch (err) {
    sendError(res, err, 'Failed to create master record.');
  }
});

app.put('/api/masters/:id', requireAuth, async (req: AuthRequest, res) => {
  if (!(await checkPermission(req, res, 'masters', 'canEdit'))) return;
  try {
    const id = Number(req.params.id);
    const b = req.body ?? {};
    const [updated] = await db
      .update(masterRecords)
      .set({
        name: b.name !== undefined ? String(b.name).trim() : undefined,
        description: b.description !== undefined ? String(b.description) : undefined,
        extraValue: b.extraValue !== undefined ? String(b.extraValue) : undefined,
        isActive: b.isActive !== undefined ? Boolean(b.isActive) : undefined,
      })
      .where(eq(masterRecords.id, id))
      .returning();
    if (!updated) {
      res.status(404).json({ error: 'Master record not found.' });
      return;
    }
    res.json(updated);
  } catch (err) {
    sendError(res, err, 'Failed to update master record.');
  }
});

app.delete('/api/masters/:id', requireAuth, async (req: AuthRequest, res) => {
  if (!(await checkPermission(req, res, 'masters', 'canDelete'))) return;
  try {
    const id = Number(req.params.id);
    await db.delete(masterRecords).where(eq(masterRecords.id, id));
    res.json({ ok: true });
  } catch (err) {
    sendError(res, err, 'Failed to delete master record.');
  }
});

// ================= CENTRALISED ALERTS & MD APPROVAL CENTRE =================
app.get('/api/alerts/overview', requireAuth, async (req: AuthRequest, res) => {
  if (denyBuyer(req, res)) return;
  try {
    const today = new Date().toISOString().slice(0, 10);
    const [savedAlerts, allTna, allSamples, allJw, allInv, allCostings, allPos, allOrders, allFin, allBuyers] = await Promise.all([
      db.select().from(alerts).orderBy(desc(alerts.id)),
      db.select().from(tnaTasks),
      db.select().from(samples),
      db.select().from(jobWorkChallans),
      db.select().from(inventoryItems),
      db
        .select({
          id: costingSheets.id,
          styleNumber: costingSheets.styleNumber,
          versionNo: costingSheets.versionNo,
          orderId: costingSheets.orderId,
          currency: costingSheets.currency,
          sellingPrice: costingSheets.sellingPrice,
          status: costingSheets.status,
          isLocked: costingSheets.isLocked,
        })
        .from(costingSheets),
      db.select().from(purchaseOrders),
      db.select({ id: orders.id, orderNo: orders.orderNo, buyerPoNumber: orders.buyerPoNumber, styleNumber: orders.styleNumber, deliveryDate: orders.deliveryDate, status: orders.status }).from(orders),
      db.select().from(financeTransactions),
      db.select({ id: buyers.id, companyName: buyers.companyName, buyerCode: buyers.buyerCode }).from(buyers),
    ]);

    const ordMap = new Map(allOrders.map((o) => [o.id, o]));
    const buyerLookup = new Map(allBuyers.map((b) => [b.id, b]));
    const savedMap = new Map(savedAlerts.map((a) => [a.alertKey, a]));

    const liveAlerts: Array<{
      alertKey: string;
      department: string;
      orderId: number | null;
      orderNo: string;
      priority: string;
      title: string;
      description: string;
      requiredAction: string;
      dueDate: string;
      status: string;
      source: 'live' | 'manual';
      id?: number;
    }> = [];

    for (const t of allTna) {
      if (t.status !== 'Completed' && t.plannedEnd && t.plannedEnd < today) {
        const key = `tna-overdue-${t.id}`;
        const saved = savedMap.get(key);
        if (saved?.status === 'Resolved') continue;
        liveAlerts.push({
          alertKey: key,
          department: t.department || 'Merchandising',
          orderId: t.orderId,
          orderNo: ordMap.get(t.orderId)?.orderNo ?? '',
          priority: 'High',
          title: `Overdue T&A: ${t.milestone}`,
          description: `Planned end ${t.plannedEnd} is past due (${t.status}).`,
          requiredAction: 'Update milestone actual date or status in T&A Calendar.',
          dueDate: t.plannedEnd,
          status: saved?.status ?? 'Open',
          source: 'live',
        });
      }
    }

    for (const s of allSamples) {
      if (!['Approved', 'Completed'].includes(s.approvalStatus) && s.dueDate && s.dueDate < today) {
        const key = `sample-delay-${s.id}`;
        const saved = savedMap.get(key);
        if (saved?.status === 'Resolved') continue;
        liveAlerts.push({
          alertKey: key,
          department: 'Sampling',
          orderId: s.orderId,
          orderNo: s.orderId ? ordMap.get(s.orderId)?.orderNo ?? '' : '',
          priority: 'High',
          title: `Sample Delay: ${s.sampleType} (${s.styleNumber})`,
          description: `Due date ${s.dueDate} missed. Current status: ${s.approvalStatus}.`,
          requiredAction: 'Expedite sample submission & buyer approval.',
          dueDate: s.dueDate,
          status: saved?.status ?? 'Open',
          source: 'live',
        });
      }
    }

    for (const j of allJw) {
      const m = computeJobWorkMetrics(j);
      if (m.excessLossFlag) {
        const key = `jw-loss-${j.id}`;
        const saved = savedMap.get(key);
        if (saved?.status === 'Resolved') continue;
        liveAlerts.push({
          alertKey: key,
          department: 'Job Work',
          orderId: j.orderId,
          orderNo: j.orderId ? ordMap.get(j.orderId)?.orderNo ?? '' : '',
          priority: 'Critical',
          title: `Excess Loss: ${j.challanNo} (${j.processName})`,
          description: `Actual loss ${m.actualLossPct}% exceeds allowed ${j.expectedLossPct}% (${m.weightDiffKg} kg lost).`,
          requiredAction: 'Reconcile with job worker before approving bill.',
          dueDate: j.challanDate,
          status: saved?.status ?? 'Open',
          source: 'live',
        });
      }
    }

    for (const inv of allInv) {
      if (inv.reorderLevel > 0 && inv.balanceQty <= inv.reorderLevel) {
        const key = `low-stock-${inv.id}`;
        const saved = savedMap.get(key);
        if (saved?.status === 'Resolved') continue;
        liveAlerts.push({
          alertKey: key,
          department: inv.category.includes('Trim') ? 'Trims' : 'Fabric',
          orderId: null,
          orderNo: '',
          priority: 'Medium',
          title: `Low Stock: ${inv.itemName}`,
          description: `Available ${inv.balanceQty} ${inv.unit} is at or below reorder level (${inv.reorderLevel}).`,
          requiredAction: 'Raise purchase requisition.',
          dueDate: today,
          status: saved?.status ?? 'Open',
          source: 'live',
        });
      }
    }

    for (const f of allFin) {
      if (f.paymentStatus !== 'Paid' && f.dueDate && f.dueDate < today) {
        const key = `fin-overdue-${f.id}`;
        const saved = savedMap.get(key);
        if (saved?.status === 'Resolved') continue;
        liveAlerts.push({
          alertKey: key,
          department: 'Accounts',
          orderId: f.orderId,
          orderNo: f.orderId ? ordMap.get(f.orderId)?.orderNo ?? '' : '',
          priority: 'High',
          title: `Overdue ${f.entryType}: ${f.referenceNo || f.partyName}`,
          description: `Due ${f.dueDate} · ${f.currency} ${f.totalAmount.toLocaleString()} (${f.paymentStatus}).`,
          requiredAction: 'Follow up payment / settlement in Accounts.',
          dueDate: f.dueDate,
          status: saved?.status ?? 'Open',
          source: 'live',
        });
      }
    }

    for (const a of savedAlerts) {
      if (a.alertKey.startsWith('manual-')) {
        liveAlerts.push({
          alertKey: a.alertKey,
          department: a.department,
          orderId: a.orderId,
          orderNo: a.orderId ? ordMap.get(a.orderId)?.orderNo ?? '' : '',
          priority: a.priority,
          title: a.title,
          description: a.description,
          requiredAction: a.requiredAction,
          dueDate: a.dueDate,
          status: a.status,
          source: 'manual',
          id: a.id,
        });
      }
    }

    const pendingApprovals = {
      costings: allCostings
        .filter((c) => !c.isLocked && c.status !== 'Approved')
        .map((c) => ({
          id: c.id,
          styleNumber: c.styleNumber,
          versionNo: c.versionNo,
          orderId: c.orderId,
          orderNo: c.orderId ? ordMap.get(c.orderId)?.orderNo ?? '' : '',
          currency: c.currency,
          sellingPrice: c.sellingPrice,
          status: c.status,
        })),
      purchaseOrders: allPos
        .filter((p) => ['Pending Cost Approval', 'Requisition', 'Quotation'].includes(p.status))
        .map((p) => ({
          id: p.id,
          poNumber: p.poNumber,
          department: p.department,
          category: p.category,
          orderId: p.orderId,
          orderNo: p.orderId ? ordMap.get(p.orderId)?.orderNo ?? '' : '',
          currency: p.currency,
          totalAmount: p.totalAmount,
          status: p.status,
          costVarianceNote: p.costApprovalReason,
        })),
      samples: allSamples
        .filter((s) => s.mdApprovalStatus === 'Pending MD Approval')
        .map((s) => {
          const b = buyerLookup.get(s.buyerId);
          const o = s.orderId ? ordMap.get(s.orderId) : undefined;
          return {
            id: s.id,
            buyerId: s.buyerId,
            buyerName: b?.companyName ?? '—',
            buyerCode: b?.buyerCode ?? '',
            orderId: s.orderId,
            orderNo: o?.orderNo ?? '',
            buyerPoNumber: o?.buyerPoNumber ?? '',
            styleNumber: s.styleNumber,
            colour: s.colour,
            sampleType: s.sampleType,
            sampleQty: s.sampleQty,
            dueDate: s.dueDate,
            revisionNo: s.revisionNo,
            requestNotes: s.requestNotes,
            mdRequestedBy: s.mdRequestedBy,
            mdRequestedAt: s.mdRequestedAt,
            mdApprovalStatus: s.mdApprovalStatus,
          };
        }),
    };

    res.json({ alerts: liveAlerts, pendingApprovals });
  } catch (err) {
    sendError(res, err, 'Failed to load alerts & approvals.');
  }
});

app.post('/api/alerts/status', requireAuth, async (req: AuthRequest, res) => {
  if (denyBuyer(req, res)) return;
  try {
    const b = req.body ?? {};
    const alertKey = String(b.alertKey ?? '').trim();
    const status = String(b.status ?? 'Acknowledged');
    if (!alertKey) {
      res.status(400).json({ error: 'Alert key is required.' });
      return;
    }
    const [existing] = await db.select().from(alerts).where(eq(alerts.alertKey, alertKey)).limit(1);
    const actor = req.erpUser?.fullName || req.erpUser?.email || '';
    if (existing) {
      const [updated] = await db
        .update(alerts)
        .set({
          status,
          resolvedBy: status === 'Resolved' ? actor : existing.resolvedBy,
          resolvedAt: status === 'Resolved' ? new Date().toISOString().slice(0, 10) : existing.resolvedAt,
        })
        .where(eq(alerts.id, existing.id))
        .returning();
      res.json(updated);
      return;
    }
    const [inserted] = await db
      .insert(alerts)
      .values({
        alertKey,
        department: String(b.department ?? 'Management'),
        orderId: b.orderId ? Number(b.orderId) : null,
        priority: String(b.priority ?? 'High'),
        title: String(b.title ?? alertKey),
        description: String(b.description ?? ''),
        status,
        resolvedBy: actor,
        resolvedAt: status === 'Resolved' ? new Date().toISOString().slice(0, 10) : '',
      })
      .returning();
    res.json(inserted);
  } catch (err) {
    sendError(res, err, 'Failed to update alert status.');
  }
});

app.post('/api/alerts', requireAuth, async (req: AuthRequest, res) => {
  if (!(await checkPermission(req, res, 'alerts', 'canCreate'))) return;
  try {
    const b = req.body ?? {};
    const title = String(b.title ?? '').trim();
    if (!title) {
      res.status(400).json({ error: 'Alert title is required.' });
      return;
    }
    const [inserted] = await db
      .insert(alerts)
      .values({
        alertKey: `manual-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        department: String(b.department ?? 'Management'),
        orderId: b.orderId ? Number(b.orderId) : null,
        priority: String(b.priority ?? 'Medium'),
        title,
        description: String(b.description ?? ''),
        requiredAction: String(b.requiredAction ?? ''),
        dueDate: String(b.dueDate ?? ''),
        responsibleName: String(b.responsibleName ?? ''),
        status: 'Open',
      })
      .returning();
    res.status(201).json(inserted);
  } catch (err) {
    sendError(res, err, 'Failed to create alert.');
  }
});

// ================= GOODS RECEIPT NOTES (GRN) & MATERIAL INWARD =================
app.get('/api/grn', requireAuth, async (req: AuthRequest, res) => {
  if (denyBuyer(req, res)) return;
  try {
    const [rows, pos, ords, sups, invItems] = await Promise.all([
      db.select().from(grnReceipts).orderBy(desc(grnReceipts.id)),
      db.select({ id: purchaseOrders.id, poNumber: purchaseOrders.poNumber }).from(purchaseOrders),
      db.select({ id: orders.id, orderNo: orders.orderNo }).from(orders),
      db.select({ id: suppliers.id, companyName: suppliers.companyName }).from(suppliers),
      db.select({ id: inventoryItems.id, itemCode: inventoryItems.itemCode, itemName: inventoryItems.itemName }).from(inventoryItems),
    ]);
    const poMap = new Map(pos.map((p) => [p.id, p.poNumber]));
    const ordMap = new Map(ords.map((o) => [o.id, o.orderNo]));
    const supMap = new Map(sups.map((s) => [s.id, s.companyName]));
    const invMap = new Map(invItems.map((i) => [i.id, `${i.itemCode} · ${i.itemName}`]));
    res.json(
      rows.map((r) => ({
        ...r,
        poNumber: r.poId ? poMap.get(r.poId) ?? '' : '',
        orderNo: r.orderId ? ordMap.get(r.orderId) ?? '' : '',
        supplierName: r.supplierId ? supMap.get(r.supplierId) ?? '' : '',
        inventoryLabel: r.inventoryItemId ? invMap.get(r.inventoryItemId) ?? '' : '',
      })),
    );
  } catch (err) {
    sendError(res, err, 'Failed to load GRN receipts.');
  }
});

app.post('/api/grn', requireAuth, async (req: AuthRequest, res) => {
  if (!(await checkPermission(req, res, 'purchasing', 'canCreate'))) return;
  try {
    const b = req.body ?? {};
    const itemDescription = String(b.itemDescription ?? '').trim();
    if (!itemDescription) {
      res.status(400).json({ error: 'Item description is required.' });
      return;
    }
    const grnDate = String(b.grnDate ?? new Date().toISOString().slice(0, 10));
    const yr = grnDate.slice(0, 4) || String(new Date().getFullYear());
    const providedNo = String(b.grnNumber ?? '').trim().toUpperCase();
    const grnNumber = providedNo || `GRN-${yr}-${String(Date.now()).slice(-4)}${Math.floor(Math.random() * 9)}`;

    const dup = await db
      .select({ id: grnReceipts.id })
      .from(grnReceipts)
      .where(eq(grnReceipts.grnNumber, grnNumber))
      .limit(1);
    if (dup.length) {
      res.status(409).json({ error: `Duplicate GRN prevented: ${grnNumber} already exists.` });
      return;
    }

    const receivedQty = Math.max(0, Number(b.receivedQty ?? 0) || 0);
    const rejectedQty = Math.max(0, Number(b.rejectedQty ?? 0) || 0);
    const acceptedQty =
      b.acceptedQty !== undefined && b.acceptedQty !== ''
        ? Math.max(0, Number(b.acceptedQty) || 0)
        : Math.max(0, receivedQty - rejectedQty);

    if (acceptedQty + rejectedQty > receivedQty + 0.001) {
      res.status(400).json({ error: 'Accepted + rejected quantity cannot exceed received quantity.' });
      return;
    }

    const [created] = await db
      .insert(grnReceipts)
      .values({
        grnNumber,
        grnDate,
        poId: b.poId ? Number(b.poId) : null,
        orderId: b.orderId ? Number(b.orderId) : null,
        supplierId: b.supplierId ? Number(b.supplierId) : null,
        inventoryItemId: b.inventoryItemId ? Number(b.inventoryItemId) : null,
        itemDescription,
        challanRef: String(b.challanRef ?? ''),
        invoiceRef: String(b.invoiceRef ?? ''),
        dyeLot: String(b.dyeLot ?? ''),
        gsmChecked: Number(b.gsmChecked ?? 0) || 0,
        widthChecked: String(b.widthChecked ?? ''),
        shadeStatus: String(b.shadeStatus ?? 'Matched'),
        unit: String(b.unit ?? 'kg'),
        receivedQty,
        acceptedQty,
        rejectedQty,
        warehouseLocation: String(b.warehouseLocation ?? 'Main Store'),
        inspectionStatus: String(b.inspectionStatus ?? 'Pending'),
        inspectorName: String(b.inspectorName ?? ''),
        postedToStock: false,
        remarks: String(b.remarks ?? ''),
        createdBy: req.erpUser?.email ?? '',
      })
      .returning();

    if (created.poId) {
      await db
        .update(purchaseOrders)
        .set({ grnNumber: created.grnNumber })
        .where(eq(purchaseOrders.id, created.poId));
    }

    await logActivity(req, 'purchasing', 'CREATE', 'grn', created.id, `${created.grnNumber} · ${created.receivedQty} ${created.unit}`);
    if (created.orderId) await safeSyncOrderTna(created.orderId);
    res.status(201).json(created);
  } catch (err) {
    sendError(res, err, 'Failed to create GRN receipt.');
  }
});

app.post('/api/grn/:id/post-stock', requireAuth, async (req: AuthRequest, res) => {
  if (!(await checkPermission(req, res, 'inventory', 'canCreate'))) return;
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid GRN ID.' });
      return;
    }

    const result = await db.transaction(async (tx) => {
      const [grn] = await tx.select().from(grnReceipts).where(eq(grnReceipts.id, id)).limit(1);
      if (!grn) throw new Error('NOT_FOUND');
      if (grn.postedToStock) throw new Error('ALREADY_POSTED');
      if (!grn.inventoryItemId) throw new Error('NO_ITEM');
      if (grn.acceptedQty <= 0) throw new Error('ZERO_ACCEPTED');
      if (grn.inspectionStatus === 'Rejected') throw new Error('INSPECTION_REJECTED');

      const [item] = await tx.select().from(inventoryItems).where(eq(inventoryItems.id, grn.inventoryItemId)).limit(1);
      if (!item) throw new Error('ITEM_NOT_FOUND');

      const newReceived = Number((item.receivedTotal + grn.acceptedQty).toFixed(3));
      const newBalance = Number((item.balanceQty + grn.acceptedQty).toFixed(3));
      const newRejected = Number((item.rejectedQty + grn.rejectedQty).toFixed(3));

      await tx
        .update(inventoryItems)
        .set({
          receivedTotal: newReceived,
          balanceQty: newBalance,
          rejectedQty: newRejected,
          updatedAt: new Date(),
        })
        .where(eq(inventoryItems.id, item.id));

      const txnCode = `GRN-IN-${grn.grnNumber}`;
      await tx.insert(inventoryTransactions).values({
        txnCode,
        txnDate: grn.grnDate,
        itemId: item.id,
        itemCode: item.itemCode,
        orderId: grn.orderId,
        supplierOrDept: 'Stores / GRN',
        txnType: 'Inward',
        inwardQty: grn.acceptedQty,
        outwardQty: 0,
        balanceAfter: newBalance,
        referenceDoc: grn.grnNumber,
        userName: req.erpUser?.email ?? 'ERP',
        approvalStatus: 'Approved',
        allowNegativeOverride: false,
        notes: `Accepted from ${grn.grnNumber}${grn.dyeLot ? ` · Lot ${grn.dyeLot}` : ''}${grn.rejectedQty > 0 ? ` · Rejected ${grn.rejectedQty} ${grn.unit}` : ''}`,
      });

      const [updatedGrn] = await tx
        .update(grnReceipts)
        .set({ postedToStock: true, inspectionStatus: grn.inspectionStatus === 'Pending' ? 'Approved' : grn.inspectionStatus })
        .where(eq(grnReceipts.id, id))
        .returning();

      if (grn.poId) {
        await tx
          .update(purchaseOrders)
          .set({ status: 'GRN Received', grnNumber: grn.grnNumber })
          .where(eq(purchaseOrders.id, grn.poId));
      }

      return { grn: updatedGrn, itemCode: item.itemCode, newBalance };
    });

    await logActivity(req, 'inventory', 'GRN_INWARD', 'grn', id, `Posted ${result.grn.acceptedQty} ${result.grn.unit} to ${result.itemCode} (bal ${result.newBalance})`);
    if (result.grn.orderId) await safeSyncOrderTna(result.grn.orderId);
    res.json(result);
  } catch (err) {
    const code = err instanceof Error ? err.message : '';
    if (code === 'NOT_FOUND') return void res.status(404).json({ error: 'GRN not found.' });
    if (code === 'ALREADY_POSTED') return void res.status(409).json({ error: 'This GRN has already been posted to stock.' });
    if (code === 'NO_ITEM') return void res.status(400).json({ error: 'Link an Inventory Item to this GRN before posting to stock.' });
    if (code === 'ZERO_ACCEPTED') return void res.status(400).json({ error: 'Accepted quantity must be greater than zero to post stock.' });
    if (code === 'INSPECTION_REJECTED') return void res.status(400).json({ error: 'Cannot post a rejected GRN to good stock.' });
    if (code === 'ITEM_NOT_FOUND') return void res.status(404).json({ error: 'Linked inventory item no longer exists.' });
    sendError(res, err, 'Failed to post GRN to inventory.');
  }
});

app.delete('/api/grn/:id', requireAuth, async (req: AuthRequest, res) => {
  if (!(await checkPermission(req, res, 'purchasing', 'canDelete'))) return;
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid GRN ID.' });
      return;
    }
    const [existing] = await db.select().from(grnReceipts).where(eq(grnReceipts.id, id)).limit(1);
    if (!existing) {
      res.status(404).json({ error: 'GRN not found.' });
      return;
    }
    if (existing.postedToStock) {
      res.status(409).json({ error: 'Cannot delete a GRN already posted to stock. Record a stock adjustment or return instead.' });
      return;
    }
    await db.delete(grnReceipts).where(eq(grnReceipts.id, id));
    await logActivity(req, 'purchasing', 'DELETE', 'grn', id, existing.grnNumber);
    res.json({ deleted: true });
  } catch (err) {
    sendError(res, err, 'Failed to delete GRN.');
  }
});

// ================= STANDALONE AUDIT LOGS =================
app.get('/api/audit-logs', requireAuth, async (req: AuthRequest, res) => {
  if (!(await checkPermission(req, res, 'audit', 'canView'))) return;
  try {
    const moduleFilter = String(req.query.module ?? '').trim().toLowerCase();
    const actionFilter = String(req.query.action ?? '').trim().toLowerCase();
    const search = String(req.query.search ?? '').trim().toLowerCase();
    const fromDate = String(req.query.from ?? '').trim();
    const toDate = String(req.query.to ?? '').trim();

    const rows = await db.select().from(activityLogs).orderBy(desc(activityLogs.id)).limit(500);
    const filtered = rows
      .filter((l) => {
        if (moduleFilter && moduleFilter !== 'all' && l.moduleKey.toLowerCase() !== moduleFilter) return false;
        if (actionFilter && actionFilter !== 'all' && !l.action.toLowerCase().includes(actionFilter)) return false;
        if (search) {
          const hay = `${l.userEmail} ${l.userRole} ${l.moduleKey} ${l.action} ${l.entityType} ${l.entityId} ${l.details}`.toLowerCase();
          if (!hay.includes(search)) return false;
        }
        const d = l.createdAt ? new Date(l.createdAt).toISOString().slice(0, 10) : '';
        if (fromDate && d < fromDate) return false;
        if (toDate && d > toDate) return false;
        return true;
      })
      .map((l) => ({
        id: l.id,
        userEmail: l.userEmail,
        userRole: l.userRole,
        module: l.moduleKey,
        action: l.action,
        entityType: l.entityType,
        entityId: l.entityId,
        details: l.details,
        createdAt: l.createdAt,
      }));
    res.json(filtered);
  } catch (err) {
    sendError(res, err, 'Failed to load audit logs.');
  }
});

// ================= TIRUPPUR KNIT GARMENT SUITE (ADDITIVE) =================
app.get('/api/tiruppur/programmes', requireAuth, async (req: AuthRequest, res) => {
  if (denyBuyer(req, res)) return;
  if (!(await checkPermission(req, res, 'tiruppur', 'canView'))) return;
  try {
    const [rows, allOrders] = await Promise.all([
      db.select().from(tiruppurKnitProgrammes).orderBy(desc(tiruppurKnitProgrammes.id)),
      db.select({ id: orders.id, orderNo: orders.orderNo, buyerPoNumber: orders.buyerPoNumber, styleNumber: orders.styleNumber, buyerId: orders.buyerId }).from(orders),
    ]);
    const oMap = new Map(allOrders.map((o) => [o.id, o]));
    const scopedBuyerIds = getScopedBuyerIds(req);
    const visible =
      scopedBuyerIds !== null
        ? rows.filter((r) => !r.orderId || (oMap.get(r.orderId) && scopedBuyerIds.includes(oMap.get(r.orderId)!.buyerId)))
        : rows;
    res.json(
      visible.map((r) => {
        const ord = r.orderId ? oMap.get(r.orderId) : undefined;
        return {
          ...r,
          orderNo: ord?.orderNo ?? '',
          buyerPoNumber: ord?.buyerPoNumber ?? '',
        };
      }),
    );
  } catch (err) {
    sendError(res, err, 'Failed to load knit programmes.');
  }
});

app.post('/api/tiruppur/programmes', requireAuth, async (req: AuthRequest, res) => {
  if (denyBuyer(req, res)) return;
  if (!(await checkPermission(req, res, 'tiruppur', 'canCreate'))) return;
  try {
    const b = req.body ?? {};
    const calc = computeKnitProgramme({
      orderQty: Number(b.orderQty || 0),
      excessPct: Number(b.excessPct ?? 3),
      consumptionPerPcKg: Number(b.consumptionPerPcKg || 0),
      knittingLossPct: Number(b.knittingLossPct ?? 2.5),
      dyeingLossPct: Number(b.dyeingLossPct ?? 7),
      compactingLossPct: Number(b.compactingLossPct ?? 3),
      cuttingLossPct: Number(b.cuttingLossPct ?? 8),
      bagWeightKg: Number(b.bagWeightKg ?? 60),
      actualIssuedKg: Number(b.actualIssuedKg || 0),
      actualCutPcs: Number(b.actualCutPcs || 0),
      actualEndBitsKg: Number(b.actualEndBitsKg || 0),
    });
    const programmeNo =
      String(b.programmeNo ?? '').trim() || `KPG-${new Date().getFullYear()}-${String(Date.now()).slice(-4)}`;
    const inserted = await db
      .insert(tiruppurKnitProgrammes)
      .values({
        programmeNo,
        orderId: b.orderId ? Number(b.orderId) : null,
        buyerName: String(b.buyerName ?? '').trim(),
        styleNumber: String(b.styleNumber ?? '').trim(),
        fabricType: String(b.fabricType ?? 'Single Jersey'),
        yarnCount: String(b.yarnCount ?? '30s Combed'),
        yarnBlendJson: JSON.stringify(Array.isArray(b.yarnBlend) ? b.yarnBlend : []),
        gsm: Number(b.gsm || 180),
        diaInch: Number(b.diaInch || 30),
        orderQty: Number(b.orderQty || 0),
        excessPct: Number(b.excessPct ?? 3),
        consumptionPerPcKg: Number(b.consumptionPerPcKg || 0),
        knittingLossPct: Number(b.knittingLossPct ?? 2.5),
        dyeingLossPct: Number(b.dyeingLossPct ?? 7),
        compactingLossPct: Number(b.compactingLossPct ?? 3),
        cuttingLossPct: Number(b.cuttingLossPct ?? 8),
        bagWeightKg: Number(b.bagWeightKg ?? 60),
        netGarmentKg: calc.netGarmentKg,
        cuttingFabricKg: calc.cuttingFabricKg,
        dyedFabricKg: calc.dyedFabricKg,
        greyFabricKg: calc.greyFabricKg,
        totalYarnKg: calc.totalYarnKg,
        bagsRequired: calc.bagsRequired,
        actualIssuedKg: Number(b.actualIssuedKg || 0),
        actualCutPcs: Number(b.actualCutPcs || 0),
        actualEndBitsKg: Number(b.actualEndBitsKg || 0),
        remarks: String(b.remarks ?? '').trim(),
        createdBy: req.erpUser?.fullName || req.erpUser?.email || '',
      })
      .returning();
    await logActivity(req, 'tiruppur', 'CREATE', 'knit_programme', inserted[0].id, `${programmeNo} · ${calc.totalYarnKg} kg yarn`);
    res.status(201).json(inserted[0]);
  } catch (err) {
    sendError(res, err, 'Failed to save knit programme.');
  }
});

app.put('/api/tiruppur/programmes/:id', requireAuth, async (req: AuthRequest, res) => {
  if (denyBuyer(req, res)) return;
  if (!(await checkPermission(req, res, 'tiruppur', 'canEdit'))) return;
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return void res.status(400).json({ error: 'Invalid ID.' });
    const [existing] = await db.select().from(tiruppurKnitProgrammes).where(eq(tiruppurKnitProgrammes.id, id)).limit(1);
    if (!existing) return void res.status(404).json({ error: 'Knit programme not found.' });
    const b = req.body ?? {};
    const merged = {
      orderQty: Number(b.orderQty ?? existing.orderQty),
      excessPct: Number(b.excessPct ?? existing.excessPct),
      consumptionPerPcKg: Number(b.consumptionPerPcKg ?? existing.consumptionPerPcKg),
      knittingLossPct: Number(b.knittingLossPct ?? existing.knittingLossPct),
      dyeingLossPct: Number(b.dyeingLossPct ?? existing.dyeingLossPct),
      compactingLossPct: Number(b.compactingLossPct ?? existing.compactingLossPct),
      cuttingLossPct: Number(b.cuttingLossPct ?? existing.cuttingLossPct),
      bagWeightKg: Number(b.bagWeightKg ?? existing.bagWeightKg),
      actualIssuedKg: Number(b.actualIssuedKg ?? existing.actualIssuedKg),
      actualCutPcs: Number(b.actualCutPcs ?? existing.actualCutPcs),
      actualEndBitsKg: Number(b.actualEndBitsKg ?? existing.actualEndBitsKg),
    };
    const calc = computeKnitProgramme(merged);
    const updated = await db
      .update(tiruppurKnitProgrammes)
      .set({
        orderId: b.orderId !== undefined ? (b.orderId ? Number(b.orderId) : null) : existing.orderId,
        buyerName: b.buyerName !== undefined ? String(b.buyerName).trim() : existing.buyerName,
        styleNumber: b.styleNumber !== undefined ? String(b.styleNumber).trim() : existing.styleNumber,
        fabricType: b.fabricType !== undefined ? String(b.fabricType) : existing.fabricType,
        yarnCount: b.yarnCount !== undefined ? String(b.yarnCount) : existing.yarnCount,
        gsm: b.gsm !== undefined ? Number(b.gsm) : existing.gsm,
        diaInch: b.diaInch !== undefined ? Number(b.diaInch) : existing.diaInch,
        ...merged,
        netGarmentKg: calc.netGarmentKg,
        cuttingFabricKg: calc.cuttingFabricKg,
        dyedFabricKg: calc.dyedFabricKg,
        greyFabricKg: calc.greyFabricKg,
        totalYarnKg: calc.totalYarnKg,
        bagsRequired: calc.bagsRequired,
        remarks: b.remarks !== undefined ? String(b.remarks).trim() : existing.remarks,
      })
      .where(eq(tiruppurKnitProgrammes.id, id))
      .returning();
    await logActivity(req, 'tiruppur', 'UPDATE', 'knit_programme', id, `${existing.programmeNo} updated`);
    res.json(updated[0]);
  } catch (err) {
    sendError(res, err, 'Failed to update knit programme.');
  }
});

app.delete('/api/tiruppur/programmes/:id', requireAuth, async (req: AuthRequest, res) => {
  if (denyBuyer(req, res)) return;
  if (!(await checkPermission(req, res, 'tiruppur', 'canDelete'))) return;
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return void res.status(400).json({ error: 'Invalid ID.' });
    await db.delete(tiruppurKnitProgrammes).where(eq(tiruppurKnitProgrammes.id, id));
    await logActivity(req, 'tiruppur', 'DELETE', 'knit_programme', id, 'Deleted knit programme');
    res.json({ deleted: true });
  } catch (err) {
    sendError(res, err, 'Failed to delete knit programme.');
  }
});

// Live read-only GST Section 143 Job-Work Return Ageing from existing job_work_challans
app.get('/api/tiruppur/sec143-ageing', requireAuth, async (req: AuthRequest, res) => {
  if (denyBuyer(req, res)) return;
  if (!(await checkPermission(req, res, 'tiruppur', 'canView'))) return;
  try {
    const [challans, allSuppliers, allOrders] = await Promise.all([
      db.select().from(jobWorkChallans).orderBy(desc(jobWorkChallans.id)),
      db.select({ id: suppliers.id, companyName: suppliers.companyName }).from(suppliers),
      db.select({ id: orders.id, orderNo: orders.orderNo, styleNumber: orders.styleNumber, buyerId: orders.buyerId }).from(orders),
    ]);
    const sMap = new Map(allSuppliers.map((s) => [s.id, s.companyName]));
    const oMap = new Map(allOrders.map((o) => [o.id, o]));
    const scopedBuyerIds = getScopedBuyerIds(req);
    const visible =
      scopedBuyerIds !== null
        ? challans.filter((c) => !c.orderId || (oMap.get(c.orderId) && scopedBuyerIds.includes(oMap.get(c.orderId)!.buyerId)))
        : challans;

    const rows = visible.map((c) => {
      const metrics = computeJobWorkMetrics(c);
      const balKg = Math.max(0, metrics.balanceWeightKg);
      const ageing = evaluateSection143Ageing(c.challanDate, balKg);
      const ord = c.orderId ? oMap.get(c.orderId) : undefined;
      return {
        id: c.id,
        challanNo: c.challanNo,
        challanDate: c.challanDate,
        processName: c.processName,
        supplierName: sMap.get(c.supplierId) ?? '—',
        orderNo: ord?.orderNo ?? 'General',
        styleNumber: ord?.styleNumber ?? '',
        outwardWeightKg: Number(c.outwardWeightKg || 0),
        returnWeightKg: Number(c.returnWeightKg || 0),
        balanceWeightKg: Number(balKg.toFixed(2)),
        actualLossPct: metrics.actualLossPct,
        expectedLossPct: Number(c.expectedLossPct || 0),
        excessLossFlag: metrics.excessLossFlag,
        status: c.status,
        daysElapsed: ageing.daysElapsed,
        daysRemaining: ageing.daysRemaining,
        band: ageing.band,
      };
    });
    res.json(rows);
  } catch (err) {
    sendError(res, err, 'Failed to load GST Section 143 ageing.');
  }
});

// Export Incentives: DBK, RoDTEP, LUT & E-Way Bill Reconciliation
app.get('/api/tiruppur/incentives', requireAuth, async (req: AuthRequest, res) => {
  if (denyBuyer(req, res)) return;
  if (!(await checkPermission(req, res, 'tiruppur', 'canView'))) return;
  try {
    const [rows, allOrders] = await Promise.all([
      db.select().from(exportIncentiveRecords).orderBy(desc(exportIncentiveRecords.id)),
      db.select({ id: orders.id, orderNo: orders.orderNo, styleNumber: orders.styleNumber, buyerId: orders.buyerId }).from(orders),
    ]);
    const oMap = new Map(allOrders.map((o) => [o.id, o]));
    const scopedBuyerIds = getScopedBuyerIds(req);
    const visible =
      scopedBuyerIds !== null
        ? rows.filter((r) => !r.orderId || (oMap.get(r.orderId) && scopedBuyerIds.includes(oMap.get(r.orderId)!.buyerId)))
        : rows;
    res.json(visible.map((r) => ({ ...r, orderNo: r.orderId ? oMap.get(r.orderId)?.orderNo ?? '' : '' })));
  } catch (err) {
    sendError(res, err, 'Failed to load export incentive records.');
  }
});

app.post('/api/tiruppur/incentives', requireAuth, async (req: AuthRequest, res) => {
  if (denyBuyer(req, res)) return;
  if (!(await checkPermission(req, res, 'tiruppur', 'canCreate'))) return;
  try {
    const b = req.body ?? {};
    const fob = Math.max(0, Number(b.fobValueInr || 0));
    const dbkRate = Math.max(0, Number(b.dbkRatePct ?? 2.6));
    const rodtepRate = Math.max(0, Number(b.rodtepRatePct ?? 3.1));
    const inserted = await db
      .insert(exportIncentiveRecords)
      .values({
        orderId: b.orderId ? Number(b.orderId) : null,
        shipmentId: b.shipmentId ? Number(b.shipmentId) : null,
        invoiceNo: String(b.invoiceNo ?? '').trim(),
        shippingBillNo: String(b.shippingBillNo ?? '').trim(),
        shippingBillDate: String(b.shippingBillDate ?? '').trim(),
        buyerName: String(b.buyerName ?? '').trim(),
        portOfLoading: String(b.portOfLoading ?? 'Tuticorin (INTUT1)'),
        hsnCode: String(b.hsnCode ?? '6109').trim(),
        lutNumber: String(b.lutNumber ?? '').trim(),
        ewayBillNo: String(b.ewayBillNo ?? '').trim(),
        fobValueInr: Number(fob.toFixed(2)),
        dbkRatePct: dbkRate,
        dbkAmountInr: Number(((fob * dbkRate) / 100).toFixed(2)),
        rodtepRatePct: rodtepRate,
        rodtepAmountInr: Number(((fob * rodtepRate) / 100).toFixed(2)),
        incentiveStatus: String(b.incentiveStatus ?? 'Pending'),
        realizedDate: String(b.realizedDate ?? '').trim(),
        remarks: String(b.remarks ?? '').trim(),
        createdBy: req.erpUser?.fullName || req.erpUser?.email || '',
      })
      .returning();
    await logActivity(req, 'tiruppur', 'CREATE', 'export_incentive', inserted[0].id, inserted[0].invoiceNo || inserted[0].shippingBillNo);
    res.status(201).json(inserted[0]);
  } catch (err) {
    sendError(res, err, 'Failed to save export incentive record.');
  }
});

app.put('/api/tiruppur/incentives/:id', requireAuth, async (req: AuthRequest, res) => {
  if (denyBuyer(req, res)) return;
  if (!(await checkPermission(req, res, 'tiruppur', 'canEdit'))) return;
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return void res.status(400).json({ error: 'Invalid ID.' });
    const [existing] = await db.select().from(exportIncentiveRecords).where(eq(exportIncentiveRecords.id, id)).limit(1);
    if (!existing) return void res.status(404).json({ error: 'Record not found.' });
    const b = req.body ?? {};
    const fob = Math.max(0, Number(b.fobValueInr ?? existing.fobValueInr));
    const dbkRate = Math.max(0, Number(b.dbkRatePct ?? existing.dbkRatePct));
    const rodtepRate = Math.max(0, Number(b.rodtepRatePct ?? existing.rodtepRatePct));
    const updated = await db
      .update(exportIncentiveRecords)
      .set({
        invoiceNo: b.invoiceNo !== undefined ? String(b.invoiceNo).trim() : existing.invoiceNo,
        shippingBillNo: b.shippingBillNo !== undefined ? String(b.shippingBillNo).trim() : existing.shippingBillNo,
        shippingBillDate: b.shippingBillDate !== undefined ? String(b.shippingBillDate).trim() : existing.shippingBillDate,
        buyerName: b.buyerName !== undefined ? String(b.buyerName).trim() : existing.buyerName,
        portOfLoading: b.portOfLoading !== undefined ? String(b.portOfLoading) : existing.portOfLoading,
        hsnCode: b.hsnCode !== undefined ? String(b.hsnCode).trim() : existing.hsnCode,
        lutNumber: b.lutNumber !== undefined ? String(b.lutNumber).trim() : existing.lutNumber,
        ewayBillNo: b.ewayBillNo !== undefined ? String(b.ewayBillNo).trim() : existing.ewayBillNo,
        fobValueInr: Number(fob.toFixed(2)),
        dbkRatePct: dbkRate,
        dbkAmountInr: Number(((fob * dbkRate) / 100).toFixed(2)),
        rodtepRatePct: rodtepRate,
        rodtepAmountInr: Number(((fob * rodtepRate) / 100).toFixed(2)),
        incentiveStatus: b.incentiveStatus !== undefined ? String(b.incentiveStatus) : existing.incentiveStatus,
        realizedDate: b.realizedDate !== undefined ? String(b.realizedDate).trim() : existing.realizedDate,
        remarks: b.remarks !== undefined ? String(b.remarks).trim() : existing.remarks,
      })
      .where(eq(exportIncentiveRecords.id, id))
      .returning();
    await logActivity(req, 'tiruppur', 'UPDATE', 'export_incentive', id, `Status -> ${updated[0].incentiveStatus}`);
    res.json(updated[0]);
  } catch (err) {
    sendError(res, err, 'Failed to update export incentive record.');
  }
});

app.delete('/api/tiruppur/incentives/:id', requireAuth, async (req: AuthRequest, res) => {
  if (denyBuyer(req, res)) return;
  if (!(await checkPermission(req, res, 'tiruppur', 'canDelete'))) return;
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return void res.status(400).json({ error: 'Invalid ID.' });
    await db.delete(exportIncentiveRecords).where(eq(exportIncentiveRecords.id, id));
    res.json({ deleted: true });
  } catch (err) {
    sendError(res, err, 'Failed to delete export incentive record.');
  }
});

// Piece-Rate Wages & Contractor Output
app.get('/api/tiruppur/piece-rates', requireAuth, async (req: AuthRequest, res) => {
  if (denyBuyer(req, res)) return;
  if (!(await checkPermission(req, res, 'tiruppur', 'canView'))) return;
  try {
    const [rows, allOrders] = await Promise.all([
      db.select().from(pieceRateEntries).orderBy(desc(pieceRateEntries.id)),
      db.select({ id: orders.id, orderNo: orders.orderNo, styleNumber: orders.styleNumber }).from(orders),
    ]);
    const oMap = new Map(allOrders.map((o) => [o.id, o]));
    res.json(
      rows.map((r) => ({
        ...r,
        orderNo: r.orderId ? oMap.get(r.orderId)?.orderNo ?? '' : '',
        styleNumber: r.orderId ? oMap.get(r.orderId)?.styleNumber ?? '' : '',
      })),
    );
  } catch (err) {
    sendError(res, err, 'Failed to load piece-rate entries.');
  }
});

app.post('/api/tiruppur/piece-rates', requireAuth, async (req: AuthRequest, res) => {
  if (denyBuyer(req, res)) return;
  if (!(await checkPermission(req, res, 'tiruppur', 'canCreate'))) return;
  try {
    const b = req.body ?? {};
    const worker = String(b.workerOrContractor ?? '').trim();
    if (!worker) return void res.status(400).json({ error: 'Worker / contractor name is required.' });
    const qty = Math.max(0, Math.floor(Number(b.qtyDone || 0)));
    const rate = Math.max(0, Number(b.ratePerPc || 0));
    const inserted = await db
      .insert(pieceRateEntries)
      .values({
        workDate: String(b.workDate || new Date().toISOString().slice(0, 10)),
        orderId: b.orderId ? Number(b.orderId) : null,
        workerOrContractor: worker,
        department: String(b.department ?? 'Sewing'),
        operationName: String(b.operationName ?? 'Overlock').trim(),
        qtyDone: qty,
        ratePerPc: rate,
        amountInr: Number((qty * rate).toFixed(2)),
        paymentStatus: String(b.paymentStatus ?? 'Pending'),
        remarks: String(b.remarks ?? '').trim(),
        createdBy: req.erpUser?.fullName || req.erpUser?.email || '',
      })
      .returning();
    await logActivity(req, 'tiruppur', 'CREATE', 'piece_rate', inserted[0].id, `${worker} · ${qty} pcs`);
    res.status(201).json(inserted[0]);
  } catch (err) {
    sendError(res, err, 'Failed to save piece-rate entry.');
  }
});

app.put('/api/tiruppur/piece-rates/:id', requireAuth, async (req: AuthRequest, res) => {
  if (denyBuyer(req, res)) return;
  if (!(await checkPermission(req, res, 'tiruppur', 'canEdit'))) return;
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return void res.status(400).json({ error: 'Invalid ID.' });
    const [existing] = await db.select().from(pieceRateEntries).where(eq(pieceRateEntries.id, id)).limit(1);
    if (!existing) return void res.status(404).json({ error: 'Entry not found.' });
    const b = req.body ?? {};
    const qty = Math.max(0, Math.floor(Number(b.qtyDone ?? existing.qtyDone)));
    const rate = Math.max(0, Number(b.ratePerPc ?? existing.ratePerPc));
    const updated = await db
      .update(pieceRateEntries)
      .set({
        qtyDone: qty,
        ratePerPc: rate,
        amountInr: Number((qty * rate).toFixed(2)),
        paymentStatus: b.paymentStatus !== undefined ? String(b.paymentStatus) : existing.paymentStatus,
        remarks: b.remarks !== undefined ? String(b.remarks).trim() : existing.remarks,
      })
      .where(eq(pieceRateEntries.id, id))
      .returning();
    res.json(updated[0]);
  } catch (err) {
    sendError(res, err, 'Failed to update piece-rate entry.');
  }
});

app.delete('/api/tiruppur/piece-rates/:id', requireAuth, async (req: AuthRequest, res) => {
  if (denyBuyer(req, res)) return;
  if (!(await checkPermission(req, res, 'tiruppur', 'canDelete'))) return;
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return void res.status(400).json({ error: 'Invalid ID.' });
    await db.delete(pieceRateEntries).where(eq(pieceRateEntries.id, id));
    res.json({ deleted: true });
  } catch (err) {
    sendError(res, err, 'Failed to delete piece-rate entry.');
  }
});

// QC Compliance Logs: AQL 2.5/4.0, 4-Point Fabric Roll & Needle Detector
app.get('/api/tiruppur/qc-logs', requireAuth, async (req: AuthRequest, res) => {
  if (denyBuyer(req, res)) return;
  if (!(await checkPermission(req, res, 'tiruppur', 'canView'))) return;
  try {
    const [rows, allOrders] = await Promise.all([
      db.select().from(qcComplianceLogs).orderBy(desc(qcComplianceLogs.id)),
      db.select({ id: orders.id, orderNo: orders.orderNo, styleNumber: orders.styleNumber }).from(orders),
    ]);
    const oMap = new Map(allOrders.map((o) => [o.id, o]));
    res.json(
      rows.map((r) => ({
        ...r,
        orderNo: r.orderId ? oMap.get(r.orderId)?.orderNo ?? '' : '',
        styleNumber: r.orderId ? oMap.get(r.orderId)?.styleNumber ?? '' : '',
      })),
    );
  } catch (err) {
    sendError(res, err, 'Failed to load QC compliance logs.');
  }
});

app.post('/api/tiruppur/qc-logs', requireAuth, async (req: AuthRequest, res) => {
  if (denyBuyer(req, res)) return;
  if (!(await checkPermission(req, res, 'tiruppur', 'canCreate'))) return;
  try {
    const b = req.body ?? {};
    const logType = String(b.logType ?? 'AQL').toUpperCase();
    let sampleSize = Number(b.sampleSize || 0);
    let pointsPer100SqYd = Number(b.pointsPer100SqYd || 0);
    let verdict = String(b.verdict || 'Pass');

    if (logType === 'AQL') {
      const aqlLvl = (['1.5', '2.5', '4.0'].includes(String(b.aqlLevel)) ? String(b.aqlLevel) : '2.5') as '1.5' | '2.5' | '4.0';
      const evalAql = evaluateAqlInspection({
        lotSize: Number(b.lotSize || 0),
        majorAql: aqlLvl,
        majorFound: Number(b.majorFound || 0),
        minorFound: Number(b.minorFound || 0),
      });
      sampleSize = evalAql.sampleSize;
      verdict = evalAql.verdict;
    } else if (logType === 'FOUR_POINT') {
      const eval4p = evaluateFourPointRoll({
        defectPoints: Number(b.defectPoints || 0),
        rollLengthYds: Number(b.rollLengthYds || 0),
        rollWidthInch: Number(b.rollWidthInch || 0),
      });
      pointsPer100SqYd = eval4p.pointsPer100SqYd;
      verdict = eval4p.verdict;
    } else if (logType === 'NEEDLE_DETECTOR') {
      verdict = String(b.needleTestResult || 'Pass') === 'Fail' ? 'Fail' : 'Pass';
    }

    const inserted = await db
      .insert(qcComplianceLogs)
      .values({
        logType,
        logDate: String(b.logDate || new Date().toISOString().slice(0, 10)),
        orderId: b.orderId ? Number(b.orderId) : null,
        supplierOrLine: String(b.supplierOrLine ?? '').trim(),
        referenceNo: String(b.referenceNo ?? '').trim(),
        lotSize: Number(b.lotSize || 0),
        sampleSize,
        aqlLevel: String(b.aqlLevel ?? '2.5'),
        majorFound: Number(b.majorFound || 0),
        minorFound: Number(b.minorFound || 0),
        defectPoints: Number(b.defectPoints || 0),
        rollLengthYds: Number(b.rollLengthYds || 0),
        rollWidthInch: Number(b.rollWidthInch || 0),
        pointsPer100SqYd,
        needleTestResult: String(b.needleTestResult ?? 'Pass'),
        sensitivityMm: String(b.sensitivityMm ?? '1.0 mm Fe').trim(),
        verdict,
        inspectorName: String(b.inspectorName || req.erpUser?.fullName || '').trim(),
        remarks: String(b.remarks ?? '').trim(),
        createdBy: req.erpUser?.fullName || req.erpUser?.email || '',
      })
      .returning();
    await logActivity(req, 'tiruppur', 'CREATE', 'qc_compliance', inserted[0].id, `${logType} -> ${verdict}`);
    res.status(201).json(inserted[0]);
  } catch (err) {
    sendError(res, err, 'Failed to save QC compliance log.');
  }
});

app.delete('/api/tiruppur/qc-logs/:id', requireAuth, async (req: AuthRequest, res) => {
  if (denyBuyer(req, res)) return;
  if (!(await checkPermission(req, res, 'tiruppur', 'canDelete'))) return;
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return void res.status(400).json({ error: 'Invalid ID.' });
    await db.delete(qcComplianceLogs).where(eq(qcComplianceLogs.id, id));
    res.json({ deleted: true });
  } catch (err) {
    sendError(res, err, 'Failed to delete QC compliance log.');
  }
});

// Live Shop-Floor Analytics: Line Efficiency %, DHU % & First-Pass Yield (read-only over existing tables)
app.get('/api/tiruppur/floor-analytics', requireAuth, async (req: AuthRequest, res) => {
  if (denyBuyer(req, res)) return;
  if (!(await checkPermission(req, res, 'tiruppur', 'canView'))) return;
  try {
    const [prodRows, qcRows, allOrders] = await Promise.all([
      db.select().from(productionLogs).orderBy(desc(productionLogs.id)),
      db.select().from(qualityInspections).orderBy(desc(qualityInspections.id)),
      db.select({ id: orders.id, buyerId: orders.buyerId, orderNo: orders.orderNo }).from(orders),
    ]);
    const oMap = new Map(allOrders.map((o) => [o.id, o]));
    const scopedBuyerIds = getScopedBuyerIds(req);
    const allowOrder = (orderId: number | null | undefined) => {
      if (scopedBuyerIds === null) return true;
      if (!orderId) return true;
      const ord = oMap.get(orderId);
      return Boolean(ord && scopedBuyerIds.includes(ord.buyerId));
    };

    const visProd = prodRows.filter((p) => allowOrder(p.orderId));
    const visQc = qcRows.filter((q) => allowOrder(q.orderId));

    const lineAgg = new Map<
      string,
      {
        lineNumber: string;
        stage: string;
        logsCount: number;
        totalTarget: number;
        totalActual: number;
        totalGood: number;
        totalRejected: number;
        totalRework: number;
        effSum: number;
      }
    >();
    for (const p of visProd) {
      const line = String(p.lineNumber || p.stage || 'General').trim();
      const key = `${line}::${p.stage}`;
      const cur = lineAgg.get(key) ?? {
        lineNumber: line,
        stage: p.stage,
        logsCount: 0,
        totalTarget: 0,
        totalActual: 0,
        totalGood: 0,
        totalRejected: 0,
        totalRework: 0,
        effSum: 0,
      };
      cur.logsCount += 1;
      cur.totalTarget += Number(p.targetQty || 0);
      cur.totalActual += Number(p.actualQty || 0);
      cur.totalGood += Number(p.goodQty || 0);
      cur.totalRejected += Number(p.rejectedQty || 0);
      cur.totalRework += Number(p.reworkQty || 0);
      cur.effSum += Number(p.efficiencyPct || 0);
      lineAgg.set(key, cur);
    }

    const lines = Array.from(lineAgg.values()).map((l) => {
      const avgEff =
        l.totalTarget > 0
          ? Number(((l.totalActual / l.totalTarget) * 100).toFixed(1))
          : l.logsCount > 0
            ? Number((l.effSum / l.logsCount).toFixed(1))
            : 0;
      const dhuPct =
        l.totalActual > 0
          ? Number((((l.totalRejected + l.totalRework) / l.totalActual) * 100).toFixed(2))
          : 0;
      const firstPassYieldPct =
        l.totalActual > 0
          ? Number((Math.max(0, l.totalActual - l.totalRejected - l.totalRework) / l.totalActual * 100).toFixed(1))
          : 0;
      return {
        ...l,
        avgEfficiencyPct: avgEff,
        dhuPct,
        firstPassYieldPct,
      };
    });

    const totalChecked = visQc.reduce((s, q) => s + Number(q.checkedQty || 0), 0);
    const totalPassed = visQc.reduce((s, q) => s + Number(q.passedQty || 0), 0);
    const totalQcRej = visQc.reduce((s, q) => s + Number(q.rejectedQty || 0), 0);
    const totalQcRework = visQc.reduce((s, q) => s + Number(q.reworkQty || 0), 0);
    const overallDhuPct =
      totalChecked > 0 ? Number((((totalQcRej + totalQcRework) / totalChecked) * 100).toFixed(2)) : 0;
    const overallFpyPct =
      totalChecked > 0 ? Number(((totalPassed / totalChecked) * 100).toFixed(1)) : 0;

    res.json({
      summary: {
        totalInspections: visQc.length,
        totalChecked,
        totalPassed,
        overallDhuPct,
        overallFpyPct,
        activeLines: lines.length,
      },
      lines,
    });
  } catch (err) {
    sendError(res, err, 'Failed to load live floor efficiency & DHU analytics.');
  }
});

// Industrial Engineering: SMV / SAM & Line Balancing Plans
app.get('/api/tiruppur/ie-plans', requireAuth, async (req: AuthRequest, res) => {
  if (denyBuyer(req, res)) return;
  if (!(await checkPermission(req, res, 'tiruppur', 'canView'))) return;
  try {
    const [rows, allOrders] = await Promise.all([
      db.select().from(ieLinePlans).orderBy(desc(ieLinePlans.id)),
      db.select({ id: orders.id, buyerId: orders.buyerId, orderNo: orders.orderNo, styleNumber: orders.styleNumber }).from(orders),
    ]);
    const oMap = new Map(allOrders.map((o) => [o.id, o]));
    const scopedBuyerIds = getScopedBuyerIds(req);
    const visible =
      scopedBuyerIds !== null
        ? rows.filter((r) => !r.orderId || (oMap.get(r.orderId) && scopedBuyerIds.includes(oMap.get(r.orderId)!.buyerId)))
        : rows;
    res.json(
      visible.map((r) => ({
        ...r,
        orderNo: r.orderId ? oMap.get(r.orderId)?.orderNo ?? '' : '',
      })),
    );
  } catch (err) {
    sendError(res, err, 'Failed to load IE / SMV line plans.');
  }
});

app.post('/api/tiruppur/ie-plans', requireAuth, async (req: AuthRequest, res) => {
  if (denyBuyer(req, res)) return;
  if (!(await checkPermission(req, res, 'tiruppur', 'canCreate'))) return;
  try {
    const b = req.body ?? {};
    const calc = computeIeLineBalance({
      smvMinutes: Number(b.smvMinutes || 8.5),
      operatorCount: Number(b.operatorCount || 20),
      shiftHours: Number(b.shiftHours || 8),
      targetEfficiencyPct: Number(b.targetEfficiencyPct || 65),
      orderQty: Number(b.orderQty || 0),
      hourlyWageInr: Number(b.hourlyWageInr || 85),
    });
    const inserted = await db
      .insert(ieLinePlans)
      .values({
        orderId: b.orderId ? Number(b.orderId) : null,
        styleNumber: String(b.styleNumber ?? '').trim(),
        lineNumber: String(b.lineNumber ?? 'Line 01').trim(),
        garmentType: String(b.garmentType ?? 'Basic Crew Neck T-Shirt').trim(),
        smvMinutes: Number(b.smvMinutes || 8.5),
        operatorCount: Math.max(1, Math.floor(Number(b.operatorCount || 20))),
        helperCount: Math.max(0, Math.floor(Number(b.helperCount || 4))),
        shiftHours: Number(b.shiftHours || 8),
        targetEfficiencyPct: Number(b.targetEfficiencyPct || 65),
        orderQty: Math.max(0, Math.floor(Number(b.orderQty || 0))),
        hourlyWageInr: Number(b.hourlyWageInr || 85),
        targetPerHour: calc.targetPerHour,
        targetPerDay: calc.targetPerDay,
        requiredLineDays: calc.requiredLineDays,
        cmtCostPerPcInr: calc.cmtCostPerPcInr,
        remarks: String(b.remarks ?? '').trim(),
        createdBy: req.erpUser?.fullName || req.erpUser?.email || '',
      })
      .returning();
    await logActivity(req, 'tiruppur', 'CREATE', 'ie_line_plan', inserted[0].id, `${inserted[0].lineNumber} · ${calc.targetPerDay} pcs/day`);
    res.status(201).json(inserted[0]);
  } catch (err) {
    sendError(res, err, 'Failed to save IE / SMV line plan.');
  }
});

app.delete('/api/tiruppur/ie-plans/:id', requireAuth, async (req: AuthRequest, res) => {
  if (denyBuyer(req, res)) return;
  if (!(await checkPermission(req, res, 'tiruppur', 'canDelete'))) return;
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return void res.status(400).json({ error: 'Invalid ID.' });
    await db.delete(ieLinePlans).where(eq(ieLinePlans.id, id));
    res.json({ deleted: true });
  } catch (err) {
    sendError(res, err, 'Failed to delete IE / SMV line plan.');
  }
});

// EU Digital Product Passport (DPP), ESG Carbon/Water Footprint & Compliance Certifications
app.get('/api/tiruppur/dpp-records', requireAuth, async (req: AuthRequest, res) => {
  if (denyBuyer(req, res)) return;
  if (!(await checkPermission(req, res, 'tiruppur', 'canView'))) return;
  try {
    const [rows, allOrders, allSuppliers] = await Promise.all([
      db.select().from(dppComplianceRecords).orderBy(desc(dppComplianceRecords.id)),
      db.select({ id: orders.id, buyerId: orders.buyerId, orderNo: orders.orderNo, styleNumber: orders.styleNumber }).from(orders),
      db.select({ id: suppliers.id, companyName: suppliers.companyName }).from(suppliers),
    ]);
    const oMap = new Map(allOrders.map((o) => [o.id, o]));
    const sMap = new Map(allSuppliers.map((s) => [s.id, s.companyName]));
    const scopedBuyerIds = getScopedBuyerIds(req);
    const visible =
      scopedBuyerIds !== null
        ? rows.filter((r) => !r.orderId || (oMap.get(r.orderId) && scopedBuyerIds.includes(oMap.get(r.orderId)!.buyerId)))
        : rows;
    res.json(
      visible.map((r) => {
        const exp = evaluateCertExpiry(r.validUntil);
        return {
          ...r,
          orderNo: r.orderId ? oMap.get(r.orderId)?.orderNo ?? '' : '',
          supplierName: r.supplierId ? sMap.get(r.supplierId) ?? '' : '',
          daysRemaining: exp.daysRemaining,
          expiryBand: exp.expiryBand,
        };
      }),
    );
  } catch (err) {
    sendError(res, err, 'Failed to load DPP / ESG compliance records.');
  }
});

app.post('/api/tiruppur/dpp-records', requireAuth, async (req: AuthRequest, res) => {
  if (denyBuyer(req, res)) return;
  if (!(await checkPermission(req, res, 'tiruppur', 'canCreate'))) return;
  try {
    const b = req.body ?? {};
    const recordType = b.recordType === 'Certificate' ? 'Certificate' : 'DPP';
    const fiberType = String(b.fiberType ?? 'Organic Cotton');
    const garmentWeightKg = Math.max(0.01, Number(b.garmentWeightKg || 0.22));
    const zldDyeing = Boolean(b.zldDyeing ?? true);
    const solarPowered = Boolean(b.solarPowered ?? false);
    const recycledPackaging = Boolean(b.recycledPackaging ?? true);
    const esg = computeEsgFootprint({ fiberType, garmentWeightKg, zldDyeing, solarPowered, recycledPackaging });
    const exp = evaluateCertExpiry(String(b.validUntil ?? ''));
    const computedStatus =
      recordType === 'Certificate' && exp.expiryBand === 'Expired'
        ? 'Expired'
        : String(b.status || 'Active');

    const inserted = await db
      .insert(dppComplianceRecords)
      .values({
        orderId: b.orderId ? Number(b.orderId) : null,
        supplierId: b.supplierId ? Number(b.supplierId) : null,
        recordType,
        buyerName: String(b.buyerName ?? '').trim(),
        styleNumber: String(b.styleNumber ?? '').trim(),
        fiberType,
        garmentWeightKg,
        zldDyeing,
        solarPowered,
        recycledPackaging,
        waterLitersPerPc: esg.waterLitersPerPc,
        co2KgPerPc: esg.co2KgPerPc,
        certStandard: String(b.certStandard ?? 'GOTS').trim(),
        certNumber: String(b.certNumber ?? '').trim(),
        issuingBody: String(b.issuingBody ?? '').trim(),
        validFrom: String(b.validFrom ?? '').trim(),
        validUntil: String(b.validUntil ?? '').trim(),
        scopeNotes: String(b.scopeNotes ?? '').trim(),
        status: computedStatus,
        createdBy: req.erpUser?.fullName || req.erpUser?.email || '',
      })
      .returning();
    await logActivity(req, 'tiruppur', 'CREATE', 'dpp_compliance', inserted[0].id, `${recordType} · ${inserted[0].certStandard}`);
    res.status(201).json({ ...inserted[0], ...exp });
  } catch (err) {
    sendError(res, err, 'Failed to save DPP / ESG compliance record.');
  }
});

app.delete('/api/tiruppur/dpp-records/:id', requireAuth, async (req: AuthRequest, res) => {
  if (denyBuyer(req, res)) return;
  if (!(await checkPermission(req, res, 'tiruppur', 'canDelete'))) return;
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return void res.status(400).json({ error: 'Invalid ID.' });
    await db.delete(dppComplianceRecords).where(eq(dppComplianceRecords.id, id));
    res.json({ deleted: true });
  } catch (err) {
    sendError(res, err, 'Failed to delete DPP / ESG compliance record.');
  }
});

// ================= WHATSAPP & EMAIL TASK COMMUNICATIONS =================
function isCommsAdmin(req: AuthRequest): boolean {
  return req.erpUser?.role === 'Managing Director';
}

// Public Meta WhatsApp webhook verification endpoint
app.get('/api/webhooks/whatsapp', async (req, res) => {
  try {
    const mode = String(req.query['hub.mode'] ?? '');
    const token = String(req.query['hub.verify_token'] ?? '');
    const challenge = String(req.query['hub.challenge'] ?? '');
    const cfg = await getEffectiveCommsConfig();
    if (!cfg.webhookVerifyToken) {
      res.status(403).send('Webhook verify token not configured');
      return;
    }
    const a = Buffer.from(token);
    const b = Buffer.from(cfg.webhookVerifyToken);
    if (mode === 'subscribe' && a.length === b.length && crypto.timingSafeEqual(a, b)) {
      res.status(200).type('text/plain').send(challenge);
      return;
    }
    res.status(403).send('Forbidden');
  } catch (err) {
    console.error('WhatsApp webhook verification error:', err);
    res.status(500).send('Verification error');
  }
});

// Public Meta WhatsApp delivery/read status webhook
app.post('/api/webhooks/whatsapp', async (req: express.Request & { rawBody?: Buffer }, res) => {
  try {
    const cfg = await getEffectiveCommsConfig();
    if (cfg.whatsappAppSecret) {
      const sig = String(req.headers['x-hub-signature-256'] ?? '');
      const raw = req.rawBody ?? Buffer.from(JSON.stringify(req.body ?? {}));
      if (!verifyMetaWebhookSignature(raw, sig, cfg.whatsappAppSecret)) {
        res.status(403).json({ error: 'Invalid webhook signature.' });
        return;
      }
    }
    const updated = await processWhatsAppWebhookPayload(req.body);
    res.status(200).json({ ok: true, updated });
  } catch (err) {
    console.error('WhatsApp webhook processing error:', err);
    res.status(500).json({ error: 'Webhook processing error.' });
  }
});

// Tasks list + employees picker + per-task communication counters
app.get('/api/comms/tasks', requireAuth, async (req: AuthRequest, res) => {
  if (denyBuyer(req, res) || denySupplier(req, res)) return;
  if (!(await checkPermission(req, res, 'comms', 'canView'))) return;
  try {
    const [taskRows, empRows, logRows, orderRows] = await Promise.all([
      db.select().from(erpTasks).orderBy(desc(erpTasks.id)),
      db
        .select({
          id: employees.id,
          empCode: employees.empCode,
          fullName: employees.fullName,
          department: employees.department,
          designation: employees.designation,
          phone: employees.phone,
          email: employees.email,
          status: employees.status,
        })
        .from(employees)
        .orderBy(employees.fullName),
      db
        .select({
          id: communicationLogs.id,
          sourceType: communicationLogs.sourceType,
          sourceId: communicationLogs.sourceId,
          channel: communicationLogs.channel,
          deliveryStatus: communicationLogs.deliveryStatus,
          sentAt: communicationLogs.sentAt,
        })
        .from(communicationLogs)
        .where(eq(communicationLogs.sourceType, 'task'))
        .orderBy(desc(communicationLogs.id)),
      db
        .select({ id: orders.id, orderNo: orders.orderNo, styleNumber: orders.styleNumber })
        .from(orders)
        .orderBy(desc(orders.id))
        .limit(200),
    ]);

    const today = new Date().toISOString().slice(0, 10);
    const statsByTask = new Map<
      number,
      { whatsappCount: number; emailCount: number; failedCount: number; lastSentAt: string }
    >();
    for (const l of logRows) {
      if (!l.sourceId) continue;
      const cur = statsByTask.get(l.sourceId) ?? {
        whatsappCount: 0,
        emailCount: 0,
        failedCount: 0,
        lastSentAt: '',
      };
      if (l.channel === 'WhatsApp') cur.whatsappCount++;
      if (l.channel === 'Email') cur.emailCount++;
      if (l.deliveryStatus === 'Failed') cur.failedCount++;
      const ts = l.sentAt ? new Date(l.sentAt).toISOString() : '';
      if (ts && (!cur.lastSentAt || ts > cur.lastSentAt)) cur.lastSentAt = ts;
      statsByTask.set(l.sourceId, cur);
    }

    const enrichedTasks = taskRows.map((t) => {
      const s = statsByTask.get(t.id) ?? {
        whatsappCount: 0,
        emailCount: 0,
        failedCount: 0,
        lastSentAt: '',
      };
      const isOverdue = Boolean(t.dueDate && t.dueDate < today && t.status !== 'Completed');
      return { ...t, ...s, isOverdue };
    });

    const deptFilter = String(req.query.department ?? '').trim();
    const statusFilter = String(req.query.status ?? '').trim();
    const empFilter = Number(req.query.employeeId ?? 0);
    const search = String(req.query.search ?? '').trim().toLowerCase();

    const filtered = enrichedTasks.filter((t) => {
      if (deptFilter && deptFilter !== 'All' && t.department !== deptFilter) return false;
      if (statusFilter && statusFilter !== 'All') {
        if (statusFilter === 'Overdue' && !t.isOverdue && t.status !== 'Overdue') return false;
        if (statusFilter !== 'Overdue' && t.status !== statusFilter) return false;
      }
      if (empFilter > 0 && t.assignedEmployeeId !== empFilter) return false;
      if (search) {
        const hay = `${t.taskCode} ${t.title} ${t.department} ${t.assignedName} ${t.description}`.toLowerCase();
        if (!hay.includes(search)) return false;
      }
      return true;
    });

    res.json({ tasks: filtered, employees: empRows, orders: orderRows });
  } catch (err) {
    sendError(res, err, 'Failed to load ERP tasks.');
  }
});

app.post('/api/comms/tasks', requireAuth, async (req: AuthRequest, res) => {
  if (denyBuyer(req, res) || denySupplier(req, res)) return;
  if (!(await checkPermission(req, res, 'comms', 'canCreate'))) return;
  try {
    const b = req.body ?? {};
    const title = String(b.title ?? '').trim();
    if (!title) {
      res.status(400).json({ error: 'Task name is required.' });
      return;
    }

    const assignedEmployeeId = b.assignedEmployeeId ? Number(b.assignedEmployeeId) : null;
    const deptHeadEmployeeId = b.departmentHeadEmployeeId ? Number(b.departmentHeadEmployeeId) : null;
    const orderId = b.orderId ? Number(b.orderId) : null;

    let assignedName = String(b.assignedName ?? '').trim();
    let assignedPhone = String(b.assignedPhone ?? '').trim();
    let assignedEmail = String(b.assignedEmail ?? '').trim();

    if (assignedEmployeeId && Number.isInteger(assignedEmployeeId) && assignedEmployeeId > 0) {
      const emp = await db
        .select()
        .from(employees)
        .where(eq(employees.id, assignedEmployeeId))
        .limit(1);
      if (emp[0]) {
        assignedName = assignedName || emp[0].fullName;
        assignedPhone = assignedPhone || emp[0].phone;
        assignedEmail = assignedEmail || emp[0].email;
      }
    }

    const codeSuffix = String(Date.now()).slice(-6);
    const taskCode = `TASK-${codeSuffix}`;
    const today = new Date().toISOString().slice(0, 10);

    const inserted = await db
      .insert(erpTasks)
      .values({
        taskCode,
        title,
        department: String(b.department ?? 'Merchandising').trim() || 'Merchandising',
        description: String(b.description ?? '').trim(),
        priority: String(b.priority ?? 'Medium').trim() || 'Medium',
        orderId: orderId && Number.isInteger(orderId) && orderId > 0 ? orderId : null,
        assignedEmployeeId:
          assignedEmployeeId && Number.isInteger(assignedEmployeeId) && assignedEmployeeId > 0
            ? assignedEmployeeId
            : null,
        assignedName,
        assignedPhone,
        assignedEmail,
        departmentHeadEmployeeId:
          deptHeadEmployeeId && Number.isInteger(deptHeadEmployeeId) && deptHeadEmployeeId > 0
            ? deptHeadEmployeeId
            : null,
        assignedDate: String(b.assignedDate ?? today).trim() || today,
        dueDate: String(b.dueDate ?? '').trim(),
        status: String(b.status ?? 'Pending').trim() || 'Pending',
        requiresApproval: Boolean(b.requiresApproval),
        createdByUserId: req.erpUser?.id ?? null,
        createdByName: req.erpUser?.fullName ?? req.erpUser?.username ?? 'System',
        remarks: String(b.remarks ?? '').trim(),
      })
      .returning();

    const task = inserted[0];
    await logActivity(req, 'comms', 'CREATE', 'erp_task', task.id, `${task.taskCode} · ${task.title}`);

    // Automatically trigger TASK_ASSIGNED notification if auto reminders are enabled
    let autoNotified = { triggered: 0, skipped: 0 };
    if (b.sendAutoNotify !== false) {
      autoNotified = await triggerTaskLifecycleEvent(
        task,
        'TASK_ASSIGNED',
        req.erpUser?.id ?? null,
        req.erpUser?.fullName ?? 'ERP Management',
      );
    }

    res.status(201).json({ task, autoNotified });
  } catch (err) {
    sendError(res, err, 'Failed to create task.');
  }
});

app.put('/api/comms/tasks/:id', requireAuth, async (req: AuthRequest, res) => {
  if (denyBuyer(req, res) || denySupplier(req, res)) return;
  if (!(await checkPermission(req, res, 'comms', 'canEdit'))) return;
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid task ID.' });
      return;
    }
    const existingRows = await db.select().from(erpTasks).where(eq(erpTasks.id, id)).limit(1);
    const existing = existingRows[0];
    if (!existing) {
      res.status(404).json({ error: 'Task not found.' });
      return;
    }

    const b = req.body ?? {};
    const nextEmpId =
      b.assignedEmployeeId !== undefined
        ? b.assignedEmployeeId
          ? Number(b.assignedEmployeeId)
          : null
        : existing.assignedEmployeeId;

    let nextName = b.assignedName !== undefined ? String(b.assignedName ?? '').trim() : existing.assignedName;
    let nextPhone = b.assignedPhone !== undefined ? String(b.assignedPhone ?? '').trim() : existing.assignedPhone;
    let nextEmail = b.assignedEmail !== undefined ? String(b.assignedEmail ?? '').trim() : existing.assignedEmail;

    if (nextEmpId && nextEmpId !== existing.assignedEmployeeId) {
      const emp = await db.select().from(employees).where(eq(employees.id, nextEmpId)).limit(1);
      if (emp[0]) {
        nextName = emp[0].fullName;
        nextPhone = emp[0].phone;
        nextEmail = emp[0].email;
      }
    }

    const nextStatus = b.status !== undefined ? String(b.status).trim() : existing.status;
    const completedAt =
      nextStatus === 'Completed' && existing.status !== 'Completed'
        ? new Date().toISOString()
        : nextStatus !== 'Completed'
          ? ''
          : existing.completedAt;

    const updatedRows = await db
      .update(erpTasks)
      .set({
        title: b.title !== undefined ? String(b.title).trim() || existing.title : existing.title,
        department: b.department !== undefined ? String(b.department).trim() : existing.department,
        description: b.description !== undefined ? String(b.description).trim() : existing.description,
        priority: b.priority !== undefined ? String(b.priority).trim() : existing.priority,
        orderId:
          b.orderId !== undefined ? (b.orderId ? Number(b.orderId) : null) : existing.orderId,
        assignedEmployeeId: nextEmpId,
        assignedName: nextName,
        assignedPhone: nextPhone,
        assignedEmail: nextEmail,
        departmentHeadEmployeeId:
          b.departmentHeadEmployeeId !== undefined
            ? b.departmentHeadEmployeeId
              ? Number(b.departmentHeadEmployeeId)
              : null
            : existing.departmentHeadEmployeeId,
        assignedDate: b.assignedDate !== undefined ? String(b.assignedDate).trim() : existing.assignedDate,
        dueDate: b.dueDate !== undefined ? String(b.dueDate).trim() : existing.dueDate,
        status: nextStatus,
        requiresApproval:
          b.requiresApproval !== undefined ? Boolean(b.requiresApproval) : existing.requiresApproval,
        remarks: b.remarks !== undefined ? String(b.remarks).trim() : existing.remarks,
        completedAt,
        updatedAt: new Date(),
      })
      .where(eq(erpTasks.id, id))
      .returning();

    const updated = updatedRows[0];
    await logActivity(req, 'comms', 'UPDATE', 'erp_task', id, `${updated.taskCode} · ${updated.status}`);

    // Lifecycle auto-notifications (never deletes previous communication logs)
    const actor = req.erpUser?.fullName ?? 'ERP Management';
    if (nextEmpId && nextEmpId !== existing.assignedEmployeeId) {
      await triggerTaskLifecycleEvent(updated, 'REASSIGNED', req.erpUser?.id ?? null, actor);
    }
    if (nextStatus === 'Awaiting Approval' && existing.status !== 'Awaiting Approval') {
      await triggerTaskLifecycleEvent(updated, 'AWAITING_APPROVAL', req.erpUser?.id ?? null, actor);
    }
    if (nextStatus === 'Completed' && existing.status !== 'Completed') {
      await triggerTaskLifecycleEvent(updated, 'COMPLETED', req.erpUser?.id ?? null, actor);
    }

    res.json({ task: updated });
  } catch (err) {
    sendError(res, err, 'Failed to update task.');
  }
});

app.delete('/api/comms/tasks/:id', requireAuth, async (req: AuthRequest, res) => {
  if (denyBuyer(req, res) || denySupplier(req, res)) return;
  if (!(await checkPermission(req, res, 'comms', 'canDelete'))) return;
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid task ID.' });
      return;
    }
    // Intentionally leaves communication_logs intact as immutable audit trail
    const deleted = await db
      .delete(erpTasks)
      .where(eq(erpTasks.id, id))
      .returning({ id: erpTasks.id, taskCode: erpTasks.taskCode });
    if (!deleted.length) {
      res.status(404).json({ error: 'Task not found.' });
      return;
    }
    await logActivity(req, 'comms', 'DELETE', 'erp_task', id, deleted[0].taskCode);
    res.json({ deleted: true });
  } catch (err) {
    sendError(res, err, 'Failed to delete task.');
  }
});

// Unified send endpoint (WhatsApp / Email / Reminder / Escalation) for erp_tasks or tna_tasks
app.post('/api/comms/send', requireAuth, async (req: AuthRequest, res) => {
  if (denyBuyer(req, res) || denySupplier(req, res)) return;
  if (!(await checkPermission(req, res, 'comms', 'canView'))) return;
  try {
    const b = req.body ?? {};
    const channel: CommsChannel = b.channel === 'Email' ? 'Email' : 'WhatsApp';
    const sourceType: 'task' | 'tna' | 'test' =
      b.sourceType === 'tna' ? 'tna' : b.sourceType === 'test' ? 'test' : 'task';
    const sourceId = b.sourceId ? Number(b.sourceId) : null;
    const eventType = (String(b.eventType ?? 'TASK_ASSIGNED') as CommsEventType) || 'TASK_ASSIGNED';

    let recipientName = String(b.recipientName ?? '').trim();
    let recipientContact = String(b.recipientContact ?? '').trim();
    const recipientEmployeeId = b.recipientEmployeeId ? Number(b.recipientEmployeeId) : null;
    let department = String(b.department ?? '').trim();
    let taskCode = String(b.taskCode ?? '').trim();
    let taskTitle = String(b.taskTitle ?? '').trim();
    let messageBody = String(b.messageBody ?? '').trim();
    let subject = String(b.subject ?? '').trim();

    if (recipientEmployeeId && Number.isInteger(recipientEmployeeId) && recipientEmployeeId > 0) {
      const emp = await db
        .select()
        .from(employees)
        .where(eq(employees.id, recipientEmployeeId))
        .limit(1);
      if (emp[0]) {
        recipientName = recipientName || emp[0].fullName;
        if (!recipientContact) {
          recipientContact = channel === 'WhatsApp' ? emp[0].phone : emp[0].email;
        }
        department = department || emp[0].department;
      }
    }

    let templateParams: string[] | undefined;
    if (sourceType === 'task' && sourceId && Number.isInteger(sourceId)) {
      const rows = await db.select().from(erpTasks).where(eq(erpTasks.id, sourceId)).limit(1);
      const t = rows[0];
      if (t) {
        taskCode = taskCode || t.taskCode;
        taskTitle = taskTitle || t.title;
        department = department || t.department;
        recipientName = recipientName || t.assignedName || 'Team Member';
        if (!recipientContact) {
          recipientContact = channel === 'WhatsApp' ? t.assignedPhone : t.assignedEmail;
        }
        const ctx = {
          employeeName: recipientName,
          taskName: t.title,
          department: t.department,
          description: t.description,
          priority: t.priority,
          assignedDate: t.assignedDate,
          dueDate: t.dueDate,
          status: t.status,
        };
        if (!messageBody) {
          messageBody =
            channel === 'WhatsApp'
              ? buildWhatsAppTaskMessage(ctx, eventType)
              : buildEmailTaskBody(ctx, eventType);
        }
        if (channel === 'Email' && !subject) {
          subject = buildEmailTaskSubject(ctx, eventType);
        }
        templateParams = [recipientName, t.title, t.department, t.priority, t.dueDate || '—'];
      }
    }

    if (!messageBody) {
      res.status(400).json({ error: 'Message content cannot be empty.' });
      return;
    }
    if (!recipientContact) {
      res.status(400).json({
        error:
          channel === 'WhatsApp'
            ? 'No mobile number found for this recipient. Update the employee record in HR & Payroll or enter a number.'
            : 'No email address found for this recipient. Update the employee record in HR & Payroll or enter an email.',
      });
      return;
    }

    const result = await dispatchCommunication({
      sourceType,
      sourceId: sourceId && Number.isInteger(sourceId) ? sourceId : null,
      taskCode,
      taskTitle: taskTitle || 'Task Notification',
      department: department || 'General',
      channel,
      eventType,
      recipientEmployeeId:
        recipientEmployeeId && Number.isInteger(recipientEmployeeId) ? recipientEmployeeId : null,
      recipientName: recipientName || 'Team Member',
      recipientContact,
      subject: channel === 'Email' ? subject || `Task Notification – ${taskTitle || 'ERP Task'}` : '',
      messageBody,
      templateName: b.templateName ? String(b.templateName).trim() : undefined,
      templateParams,
      attachments: Array.isArray(b.attachments) ? b.attachments : undefined,
      sentByUserId: req.erpUser?.id ?? null,
      sentBy: req.erpUser?.fullName ?? req.erpUser?.username ?? 'ERP User',
    });

    await logActivity(
      req,
      'comms',
      'SEND',
      channel.toLowerCase(),
      result.log?.id ?? undefined,
      `${channel} ${result.ok ? 'sent' : 'failed'} → ${recipientName} (${taskCode || taskTitle})`,
    );

    res.status(result.ok ? 200 : 202).json({
      ok: result.ok,
      log: result.log,
      error: result.ok ? null : result.log?.errorReason || 'Delivery failed.',
    });
  } catch (err) {
    sendError(res, err, 'Failed to send communication.');
  }
});

// Retry a failed message
app.post('/api/comms/logs/:id/retry', requireAuth, async (req: AuthRequest, res) => {
  if (denyBuyer(req, res) || denySupplier(req, res)) return;
  if (!(await checkPermission(req, res, 'comms', 'canView'))) return;
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid communication log ID.' });
      return;
    }
    const rows = await db
      .select()
      .from(communicationLogs)
      .where(eq(communicationLogs.id, id))
      .limit(1);
    const prev = rows[0];
    if (!prev) {
      res.status(404).json({ error: 'Communication log not found.' });
      return;
    }
    const result = await dispatchCommunication({
      sourceType: (prev.sourceType as 'task' | 'tna' | 'test') || 'task',
      sourceId: prev.sourceId,
      taskCode: prev.taskCode,
      taskTitle: prev.taskTitle,
      department: prev.department,
      channel: prev.channel === 'Email' ? 'Email' : 'WhatsApp',
      eventType: (prev.eventType as CommsEventType) || 'MANUAL_FOLLOWUP',
      recipientEmployeeId: prev.recipientEmployeeId,
      recipientName: prev.recipientName,
      recipientContact: prev.recipientContact,
      subject: prev.subject,
      messageBody: prev.messageBody,
      templateName: prev.templateName || undefined,
      sentByUserId: req.erpUser?.id ?? null,
      sentBy: req.erpUser?.fullName ?? req.erpUser?.username ?? 'ERP User',
      retryLogId: prev.id,
    });
    res.status(result.ok ? 200 : 202).json({
      ok: result.ok,
      log: result.log,
      error: result.ok ? null : result.log?.errorReason || 'Retry failed.',
    });
  } catch (err) {
    sendError(res, err, 'Failed to retry communication.');
  }
});

// Communication History (filterable)
app.get('/api/comms/logs', requireAuth, async (req: AuthRequest, res) => {
  if (denyBuyer(req, res) || denySupplier(req, res)) return;
  if (!(await checkPermission(req, res, 'comms', 'canView'))) return;
  try {
    const sourceType = String(req.query.sourceType ?? '').trim();
    const sourceId = Number(req.query.sourceId ?? 0);
    const channel = String(req.query.channel ?? '').trim();
    const deliveryStatus = String(req.query.deliveryStatus ?? '').trim();
    const department = String(req.query.department ?? '').trim();
    const employeeId = Number(req.query.employeeId ?? 0);
    const fromDate = String(req.query.fromDate ?? '').trim();
    const toDate = String(req.query.toDate ?? '').trim();
    const search = String(req.query.search ?? '').trim().toLowerCase();

    const rows = await db
      .select()
      .from(communicationLogs)
      .orderBy(desc(communicationLogs.sentAt), desc(communicationLogs.id))
      .limit(500);

    const filtered = rows.filter((l) => {
      if (sourceType && l.sourceType !== sourceType) return false;
      if (sourceId > 0 && l.sourceId !== sourceId) return false;
      if (channel && channel !== 'All' && l.channel !== channel) return false;
      if (deliveryStatus && deliveryStatus !== 'All' && l.deliveryStatus !== deliveryStatus) return false;
      if (department && department !== 'All' && l.department !== department) return false;
      if (employeeId > 0 && l.recipientEmployeeId !== employeeId) return false;
      const d = l.sentAt ? new Date(l.sentAt).toISOString().slice(0, 10) : '';
      if (fromDate && d && d < fromDate) return false;
      if (toDate && d && d > toDate) return false;
      if (search) {
        const hay = `${l.taskCode} ${l.taskTitle} ${l.recipientName} ${l.recipientContact} ${l.subject} ${l.messageBody} ${l.sentBy}`.toLowerCase();
        if (!hay.includes(search)) return false;
      }
      return true;
    });

    res.json({ logs: filtered });
  } catch (err) {
    sendError(res, err, 'Failed to load communication history.');
  }
});

// Management Monitoring Dashboard
app.get('/api/comms/dashboard', requireAuth, async (req: AuthRequest, res) => {
  if (denyBuyer(req, res) || denySupplier(req, res)) return;
  if (!(await checkPermission(req, res, 'comms', 'canView'))) return;
  try {
    const channel = String(req.query.channel ?? '').trim();
    const department = String(req.query.department ?? '').trim();
    const employeeId = Number(req.query.employeeId ?? 0);
    const fromDate = String(req.query.fromDate ?? '').trim();
    const toDate = String(req.query.toDate ?? '').trim();

    const [allLogs, allTasks] = await Promise.all([
      db.select().from(communicationLogs).orderBy(desc(communicationLogs.sentAt)),
      db.select().from(erpTasks),
    ]);

    const logs = allLogs.filter((l) => {
      if (channel && channel !== 'All' && l.channel !== channel) return false;
      if (department && department !== 'All' && l.department !== department) return false;
      if (employeeId > 0 && l.recipientEmployeeId !== employeeId) return false;
      const d = l.sentAt ? new Date(l.sentAt).toISOString().slice(0, 10) : '';
      if (fromDate && d && d < fromDate) return false;
      if (toDate && d && d > toDate) return false;
      return true;
    });

    const totalWhatsApp = logs.filter((l) => l.channel === 'WhatsApp').length;
    const totalEmails = logs.filter((l) => l.channel === 'Email').length;
    const delivered = logs.filter((l) => l.deliveryStatus === 'Delivered' || l.deliveryStatus === 'Read').length;
    const sent = logs.filter((l) => l.deliveryStatus === 'Sent').length;
    const failed = logs.filter((l) => l.deliveryStatus === 'Failed').length;
    const pending = logs.filter((l) => l.deliveryStatus === 'Pending').length;
    const overdueReminders = logs.filter((l) => l.eventType === 'OVERDUE').length;

    const today = new Date().toISOString().slice(0, 10);
    const openTasks = allTasks.filter((t) => t.status !== 'Completed').length;
    const overdueTasks = allTasks.filter((t) => t.dueDate && t.dueDate < today && t.status !== 'Completed').length;

    const deptMap = new Map<
      string,
      { department: string; whatsapp: number; email: number; delivered: number; failed: number; overdueReminders: number }
    >();
    const empMap = new Map<
      string,
      { employeeKey: string; employeeName: string; department: string; whatsapp: number; email: number; failed: number; lastSentAt: string }
    >();

    for (const l of logs) {
      const dk = l.department || 'General';
      const dc = deptMap.get(dk) ?? {
        department: dk,
        whatsapp: 0,
        email: 0,
        delivered: 0,
        failed: 0,
        overdueReminders: 0,
      };
      if (l.channel === 'WhatsApp') dc.whatsapp++;
      else dc.email++;
      if (l.deliveryStatus === 'Delivered' || l.deliveryStatus === 'Read') dc.delivered++;
      if (l.deliveryStatus === 'Failed') dc.failed++;
      if (l.eventType === 'OVERDUE') dc.overdueReminders++;
      deptMap.set(dk, dc);

      const ek = l.recipientEmployeeId ? `emp:${l.recipientEmployeeId}` : `name:${l.recipientName}`;
      const ec = empMap.get(ek) ?? {
        employeeKey: ek,
        employeeName: l.recipientName || 'Unassigned',
        department: dk,
        whatsapp: 0,
        email: 0,
        failed: 0,
        lastSentAt: '',
      };
      if (l.channel === 'WhatsApp') ec.whatsapp++;
      else ec.email++;
      if (l.deliveryStatus === 'Failed') ec.failed++;
      const ts = l.sentAt ? new Date(l.sentAt).toISOString() : '';
      if (ts && (!ec.lastSentAt || ts > ec.lastSentAt)) ec.lastSentAt = ts;
      empMap.set(ek, ec);
    }

    res.json({
      kpis: {
        totalWhatsApp,
        totalEmails,
        delivered,
        sent,
        failed,
        pending,
        overdueReminders,
        openTasks,
        overdueTasks,
      },
      departmentSummary: Array.from(deptMap.values()).sort((a, b) => b.whatsapp + b.email - (a.whatsapp + a.email)),
      employeeSummary: Array.from(empMap.values()).sort((a, b) => b.whatsapp + b.email - (a.whatsapp + a.email)),
    });
  } catch (err) {
    sendError(res, err, 'Failed to build communication dashboard.');
  }
});

// Communication API Settings (secrets NEVER returned in GET)
app.get('/api/comms/settings', requireAuth, async (req: AuthRequest, res) => {
  if (denyBuyer(req, res) || denySupplier(req, res)) return;
  if (!(await checkPermission(req, res, 'comms', 'canView'))) return;
  try {
    const cfg = await getEffectiveCommsConfig();
    res.json({
      settings: toPublicCommsSettings(cfg),
      canEditSettings: isCommsAdmin(req),
      webhookPath: '/api/webhooks/whatsapp',
    });
  } catch (err) {
    sendError(res, err, 'Failed to load communication settings.');
  }
});

app.put('/api/comms/settings', requireAuth, async (req: AuthRequest, res) => {
  if (denyBuyer(req, res) || denySupplier(req, res)) return;
  if (!isCommsAdmin(req)) {
    res.status(403).json({ error: 'Only the Managing Director (Admin) can update API credentials and reminder rules.' });
    return;
  }
  try {
    const b = req.body ?? {};
    const existingRows = await db.select().from(communicationSettings).orderBy(communicationSettings.id).limit(1);
    const existing = existingRows[0];

    const enabledEventsRaw = (b.enabledEvents ?? {}) as Partial<EnabledEventsMap>;
    const enabledEvents: EnabledEventsMap = {
      TASK_ASSIGNED: enabledEventsRaw.TASK_ASSIGNED !== false,
      APPROACHING_DEADLINE: enabledEventsRaw.APPROACHING_DEADLINE !== false,
      PENDING_REMINDER: enabledEventsRaw.PENDING_REMINDER !== false,
      OVERDUE: enabledEventsRaw.OVERDUE !== false,
      AWAITING_APPROVAL: enabledEventsRaw.AWAITING_APPROVAL !== false,
      COMPLETED: enabledEventsRaw.COMPLETED !== false,
      REASSIGNED: enabledEventsRaw.REASSIGNED !== false,
    };

    const smtpPortNum = Number(b.smtpPort ?? existing?.smtpPort ?? 587);
    const payload: Record<string, unknown> = {
      wabaId: String(b.wabaId ?? existing?.wabaId ?? '').trim(),
      phoneNumberId: String(b.phoneNumberId ?? existing?.phoneNumberId ?? '').trim(),
      useTemplate: b.useTemplate !== undefined ? Boolean(b.useTemplate) : Boolean(existing?.useTemplate ?? false),
      defaultTemplateName: String(b.defaultTemplateName ?? existing?.defaultTemplateName ?? 'task_notification').trim(),
      templateLanguage: String(b.templateLanguage ?? existing?.templateLanguage ?? 'en').trim(),
      smtpHost: String(b.smtpHost ?? existing?.smtpHost ?? 'smtp.gmail.com').trim(),
      smtpPort: Number.isInteger(smtpPortNum) && smtpPortNum > 0 && smtpPortNum <= 65535 ? smtpPortNum : 587,
      smtpSecure: b.smtpSecure !== undefined ? Boolean(b.smtpSecure) : Boolean(existing?.smtpSecure ?? false),
      smtpUser: String(b.smtpUser ?? existing?.smtpUser ?? '').trim(),
      senderEmail: String(b.senderEmail ?? existing?.senderEmail ?? '').trim(),
      senderName: String(b.senderName ?? existing?.senderName ?? 'Ayngaran Apparels Management').trim(),
      autoRemindersEnabled: Boolean(b.autoRemindersEnabled ?? existing?.autoRemindersEnabled ?? false),
      approachingHoursBefore: Math.max(1, Math.min(720, Number(b.approachingHoursBefore ?? existing?.approachingHoursBefore ?? 24))),
      pendingIntervalHours: Math.max(1, Math.min(720, Number(b.pendingIntervalHours ?? existing?.pendingIntervalHours ?? 24))),
      overdueIntervalHours: Math.max(1, Math.min(720, Number(b.overdueIntervalHours ?? existing?.overdueIntervalHours ?? 12))),
      enableWhatsApp: b.enableWhatsApp !== undefined ? Boolean(b.enableWhatsApp) : Boolean(existing?.enableWhatsApp ?? true),
      enableEmail: b.enableEmail !== undefined ? Boolean(b.enableEmail) : Boolean(existing?.enableEmail ?? true),
      enabledEventsJson: JSON.stringify(enabledEvents),
      escalationPhone: normalizeWhatsAppPhone(String(b.escalationPhone ?? existing?.escalationPhone ?? '')),
      escalationEmail: String(b.escalationEmail ?? existing?.escalationEmail ?? '').trim(),
      updatedBy: req.erpUser?.fullName ?? req.erpUser?.username ?? 'Admin',
      updatedAt: new Date(),
    };

    // Write-only encrypted secret updates: blank leaves existing secret untouched
    if (typeof b.whatsappAccessToken === 'string' && b.whatsappAccessToken.trim()) {
      payload.whatsappAccessTokenEnc = encryptSecret(b.whatsappAccessToken.trim());
    }
    if (typeof b.webhookVerifyToken === 'string' && b.webhookVerifyToken.trim()) {
      payload.webhookVerifyTokenEnc = encryptSecret(b.webhookVerifyToken.trim());
    }
    if (typeof b.whatsappAppSecret === 'string' && b.whatsappAppSecret.trim()) {
      payload.whatsappAppSecretEnc = encryptSecret(b.whatsappAppSecret.trim());
    }
    if (typeof b.smtpPass === 'string' && b.smtpPass.trim()) {
      payload.smtpPassEnc = encryptSecret(b.smtpPass.trim());
    }

    if (b.clearWhatsAppAccessToken) payload.whatsappAccessTokenEnc = '';
    if (b.clearWebhookVerifyToken) payload.webhookVerifyTokenEnc = '';
    if (b.clearAppSecret) payload.whatsappAppSecretEnc = '';
    if (b.clearSmtpPass) payload.smtpPassEnc = '';

    if (existing) {
      await db
        .update(communicationSettings)
        .set(payload)
        .where(eq(communicationSettings.id, existing.id));
    } else {
      await db.insert(communicationSettings).values(payload as typeof communicationSettings.$inferInsert);
    }

    await logActivity(req, 'comms', 'UPDATE', 'communication_settings', existing?.id ?? 1, 'Updated API/reminder settings');
    const updatedCfg = await getEffectiveCommsConfig();
    res.json({ settings: toPublicCommsSettings(updatedCfg) });
  } catch (err) {
    sendError(res, err, 'Failed to save communication settings.');
  }
});

// Admin test send for WhatsApp or Email SMTP
app.post('/api/comms/settings/test', requireAuth, async (req: AuthRequest, res) => {
  if (denyBuyer(req, res) || denySupplier(req, res)) return;
  if (!isCommsAdmin(req)) {
    res.status(403).json({ error: 'Only the Managing Director (Admin) can run integration tests.' });
    return;
  }
  try {
    const channel: CommsChannel = req.body?.channel === 'Email' ? 'Email' : 'WhatsApp';
    const recipient = String(req.body?.recipient ?? '').trim();
    if (!recipient) {
      res.status(400).json({ error: `Enter a test ${channel === 'WhatsApp' ? 'mobile number' : 'email address'}.` });
      return;
    }
    const cfg = await getEffectiveCommsConfig();
    const out =
      channel === 'WhatsApp'
        ? await sendWhatsAppMessage(cfg, {
            toPhone: recipient,
            messageBody: 'Ayngaran Apparels ERP: Test WhatsApp Business Cloud API connection successful.',
          })
        : await sendEmailMessage(cfg, {
            toEmail: recipient,
            subject: 'Ayngaran Apparels ERP – SMTP Test Email',
            bodyText: 'Your SMTP Email integration for Task Manager communications is working properly.',
          });

    await db.insert(communicationLogs).values({
      sourceType: 'test',
      sourceId: null,
      taskCode: 'TEST',
      taskTitle: `${channel} Connection Test`,
      department: 'Management',
      channel,
      eventType: 'MANUAL_FOLLOWUP',
      recipientName: 'Admin Test',
      recipientContact: channel === 'WhatsApp' ? normalizeWhatsAppPhone(recipient) || recipient : recipient,
      subject: channel === 'Email' ? 'Ayngaran Apparels ERP – SMTP Test Email' : '',
      messageBody: `${channel} configuration connectivity test.`,
      sentByUserId: req.erpUser?.id ?? null,
      sentBy: req.erpUser?.fullName ?? 'Admin',
      deliveryStatus: out.status,
      providerMessageId: out.providerMessageId,
      apiResponse: out.apiResponse,
      errorReason: out.errorReason,
    });

    res.status(out.ok ? 200 : 202).json({
      ok: out.ok,
      message: out.ok ? `${channel} test sent successfully.` : out.errorReason,
      providerMessageId: out.providerMessageId,
    });
  } catch (err) {
    sendError(res, err, 'Failed to run communication test.');
  }
});

// Trigger manual automatic reminder sweep
app.post('/api/comms/reminders/run', requireAuth, async (req: AuthRequest, res) => {
  if (denyBuyer(req, res) || denySupplier(req, res)) return;
  if (!isCommsAdmin(req)) {
    res.status(403).json({ error: 'Only the Managing Director (Admin) can trigger a reminder sweep.' });
    return;
  }
  try {
    const result = await runAutomaticReminderSweep({
      force: true,
      triggeredBy: `Manual Sweep (${req.erpUser?.fullName ?? 'Admin'})`,
    });
    res.json(result);
  } catch (err) {
    sendError(res, err, 'Failed to run reminder sweep.');
  }
});

registerBillPassingRoutes(app, {
  requireAuth,
  denyBuyer,
  denySupplier,
  checkPermission,
  logActivity,
  sendError,
});

app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'API endpoint not found.' });
});

// ================= VITE / STATIC SERVING =================
async function startServer() {
  const port = Number(process.env.PORT || 3000);
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distPath, 'index.html'));
      });
    }
  }

  app.listen(port, '0.0.0.0', () => {
    console.log(`Ayngaran Apparels ERP server listening on http://0.0.0.0:${port}`);
    // Run automatic reminder sweep + T&A-only delay alert sweep every 15 minutes (no-ops unless enabled)
    const sweepTimer = setInterval(() => {
      runAutomaticReminderSweep().catch((err) => {
        console.error('Auto-reminder sweep failed:', err);
      });
      runTnaDelayAlertSweep().catch((err) => {
        console.error('T&A delay alert sweep failed:', err);
      });
    }, 15 * 60 * 1000);
    if (typeof sweepTimer.unref === 'function') sweepTimer.unref();
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});

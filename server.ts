import 'dotenv/config';
import crypto from 'crypto';
import express, { type Response } from 'express';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { and, desc, eq, ilike, inArray, sql } from 'drizzle-orm';
import { db } from './src/db/index.ts';
import {
  activityLogs,
  attendanceLogs,
  buyers,
  costingSheets,
  employees,
  financeTransactions,
  inventoryItems,
  inventoryTransactions,
  ocrDocuments,
  orderItems,
  orders,
  productionLogs,
  purchaseOrders,
  qualityInspections,
  rolePermissions,
  samples,
  shipments,
  suppliers,
  taxConfigs,
  trimsApprovals,
  users,
} from './src/db/schema.ts';
import { requireAuth, type AuthRequest } from './src/middleware/auth.ts';
import { seedInitialErpDataIfEmpty, ensureRolePermissionsSeeded } from './src/server/seed.ts';
import {
  clearFailedLogins,
  checkLoginRateLimit,
  generateStrongPassword,
  hashPassword,
  isValidUsername,
  recordFailedLogin,
  sanitizeUsername,
  signLocalToken,
  verifyPassword,
} from './src/server/credentials.ts';
import {
  extractBuyerDetailsWithGemini,
  extractBuyerOrderSheetWithGemini,
  extractCostingSheetWithGemini,
  extractDocumentWithGemini,
  generateManagementInsightWithGemini,
} from './src/server/gemini.ts';
import {
  ERP_ROLES,
  getDefaultPermissionForRole,
  safeJsonParse,
  type PermissionSet,
} from './src/lib/erp-constants.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
app.use(express.json({ limit: '16mb' }));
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
  if (role === 'Managing Director') {
    const out: Record<string, PermissionSet> = {};
    const rows = await db.select().from(rolePermissions).where(eq(rolePermissions.role, role));
    for (const r of rows) {
      out[r.moduleKey] = {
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
  const map: Record<string, PermissionSet> = {};
  for (const r of rows) {
    map[r.moduleKey] = {
      canView: r.canView,
      canCreate: r.canCreate,
      canEdit: r.canEdit,
      canApprove: r.canApprove,
      canDelete: r.canDelete,
      canExport: r.canExport,
    };
  }
  return map;
}

async function checkPermission(
  req: AuthRequest,
  res: Response,
  moduleKey: string,
  action: keyof PermissionSet,
): Promise<boolean> {
  const role = req.erpUser?.role ?? 'Merchandiser';
  if (role === 'Managing Director') return true;
  const rows = await db
    .select()
    .from(rolePermissions)
    .where(and(eq(rolePermissions.role, role), eq(rolePermissions.moduleKey, moduleKey)))
    .limit(1);
  const perm = rows[0] ?? getDefaultPermissionForRole(role, moduleKey);
  if (!perm[action]) {
    res.status(403).json({
      error: `Permission denied: your role (${role}) does not have ${action.replace('can', '').toLowerCase()} access for ${moduleKey}.`,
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
    const rows = await db
      .select()
      .from(rolePermissions)
      .where(and(eq(rolePermissions.role, role), eq(rolePermissions.moduleKey, c.moduleKey)))
      .limit(1);
    const perm = rows[0] ?? getDefaultPermissionForRole(role, c.moduleKey);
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

function denyBuyer(req: AuthRequest, res: Response): boolean {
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
  authProvider: users.authProvider,
  isActive: users.isActive,
  createdAt: users.createdAt,
  updatedAt: users.updatedAt,
};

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
    const permissions = await getPermissionsForRole(adminRow.role);
    const token = signLocalToken(adminRow.id, adminRow.uid, adminRow.passwordHash);

    await db.insert(activityLogs).values({
      userId: adminRow.id,
      userEmail: adminRow.username || adminRow.email,
      userRole: adminRow.role,
      moduleKey: 'auth',
      action: 'SETUP_ADMIN',
      entityType: 'user',
      entityId: String(adminRow.id),
      details: `Configured single Admin Unique ID: ${username}`,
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
        authProvider: adminRow.authProvider,
        isActive: adminRow.isActive,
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

// Local Unique ID + password login for Admin & Merchandiser / staff accounts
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
    if (!userRow || !userRow.passwordHash || !verifyPassword(password, userRow.passwordHash)) {
      recordFailedLogin(rateKey);
      res.status(401).json({ error: 'Invalid username or password.' });
      return;
    }

    if (!userRow.isActive) {
      res.status(403).json({ error: 'Your account has been deactivated. Please contact Ayngaran Apparels Admin.' });
      return;
    }

    clearFailedLogins(rateKey);
    await ensureRolePermissionsSeeded();
    const permissions = await getPermissionsForRole(userRow.role);
    const token = signLocalToken(userRow.id, userRow.uid, userRow.passwordHash);

    await db.insert(activityLogs).values({
      userId: userRow.id,
      userEmail: userRow.username || userRow.email,
      userRole: userRow.role,
      moduleKey: 'auth',
      action: 'LOGIN',
      entityType: 'user',
      entityId: String(userRow.id),
      details: 'Password login',
    });

    res.json({
      token,
      user: {
        id: userRow.id,
        uid: userRow.uid,
        username: userRow.username,
        email: userRow.email,
        fullName: userRow.fullName,
        role: userRow.role,
        department: userRow.department,
        buyerId: userRow.buyerId,
        authProvider: userRow.authProvider,
        isActive: userRow.isActive,
      },
      permissions,
    });
  } catch (err) {
    sendError(res, err, 'Login failed. Please try again.');
  }
});

// Bootstrap current user session + permissions + optional initial seed
app.post('/api/bootstrap', requireAuth, async (req: AuthRequest, res) => {
  try {
    const seedResult = await seedInitialErpDataIfEmpty();
    const permissions = await getPermissionsForRole(req.erpUser!.role);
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

// ================= DASHBOARD =================
app.get('/api/dashboard', requireAuth, async (req: AuthRequest, res) => {
  try {
    const scopedBuyer = getScopedBuyerId(req);
    const buyerIdFilter =
      scopedBuyer === 'none'
        ? -1
        : scopedBuyer !== null
          ? scopedBuyer
          : req.query.buyerId
            ? Number(req.query.buyerId)
            : null;
    const orderIdFilter = req.query.orderId ? Number(req.query.orderId) : null;
    const stageFilter = typeof req.query.department === 'string' ? req.query.department : '';
    const fromDate = typeof req.query.fromDate === 'string' ? req.query.fromDate : '';
    const toDate = typeof req.query.toDate === 'string' ? req.query.toDate : '';

    const [
      allBuyers,
      allSuppliers,
      allOrders,
      allItems,
      allPos,
      allSamples,
      allProdLogs,
      allShipments,
      allFinance,
      allCostings,
      allQuality,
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
      db.select().from(costingSheets),
      db.select().from(qualityInspections),
    ]);

    const filteredOrders = allOrders.filter((o) => {
      if (buyerIdFilter && o.buyerId !== buyerIdFilter) return false;
      if (orderIdFilter && o.id !== orderIdFilter) return false;
      return true;
    });
    const orderIdSet = new Set(filteredOrders.map((o) => o.id));

    const filteredProd = allProdLogs.filter((p) => {
      if (orderIdFilter || buyerIdFilter) {
        if (!orderIdSet.has(p.orderId)) return false;
      }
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

    const fabricStockKg = allItems
      .filter((i) => i.category === 'Raw Fabric' && i.unit === 'kg')
      .reduce((sum, i) => sum + i.balanceQty, 0);
    const trimsStockPcs = allItems
      .filter((i) => i.category === 'Trims' || i.category === 'Accessories')
      .reduce((sum, i) => sum + i.balanceQty, 0);
    const lowStockAlerts = allItems.filter((i) => i.balanceQty <= i.minStockLevel);

    const pendingPos = allPos.filter(
      (p) => !['GRN Received', 'Invoiced', 'Paid', 'Cancelled'].includes(p.status),
    ).length;
    const pendingSamples = allSamples.filter(
      (s) => !['Approved', 'Rejected'].includes(s.approvalStatus),
    ).length;

    const totalOrderedQty = filteredOrders.reduce((s, o) => s + o.orderQty, 0) || 1;
    const sumStage = (stage: string) =>
      filteredProd.filter((p) => p.stage === stage).reduce((s, p) => s + p.goodQty, 0);
    const cuttingQty = sumStage('Cutting');
    const sewingQty = sumStage('Sewing');
    const finishingQty = sumStage('Finishing');
    const packedQty =
      sumStage('Packing') ||
      allShipments
        .filter((sh) => (!orderIdFilter && !buyerIdFilter) || orderIdSet.has(sh.orderId))
        .reduce((s, sh) => s + sh.packedQty, 0);

    const shipmentPendingQty = Math.max(0, totalOrderedQty - allShipments
      .filter((sh) => sh.dispatchStatus === 'Dispatched' || sh.dispatchStatus === 'Delivered')
      .filter((sh) => (!orderIdFilter && !buyerIdFilter) || orderIdSet.has(sh.orderId))
      .reduce((s, sh) => s + sh.packedQty, 0));

    const supplierPayables = allFinance
      .filter((f) => f.entryType === 'Supplier Bill' && f.paymentStatus !== 'Paid')
      .reduce((s, f) => s + toInr(f.totalAmount, f.currency, f.exchangeRate), 0);
    const supplierPaymentsMade = allFinance
      .filter((f) => f.entryType === 'Supplier Payment')
      .reduce((s, f) => s + toInr(f.totalAmount, f.currency, f.exchangeRate), 0);

    const buyerInvoiced = allFinance
      .filter((f) => f.entryType === 'Buyer Invoice')
      .reduce((s, f) => s + toInr(f.totalAmount, f.currency, f.exchangeRate), 0);
    const buyerReceipts = allFinance
      .filter((f) => f.entryType === 'Buyer Receipt')
      .reduce((s, f) => s + toInr(f.totalAmount, f.currency, f.exchangeRate), 0);

    const monthlySales = allFinance
      .filter((f) => f.entryType === 'Buyer Invoice')
      .filter((f) => (!fromDate || f.entryDate >= fromDate) && (!toDate || f.entryDate <= toDate))
      .reduce((s, f) => s + toInr(f.totalAmount, f.currency, f.exchangeRate), 0);

    const monthlyPurchase = allPos
      .filter((p) => p.status !== 'Cancelled')
      .reduce((s, p) => s + toInr(p.totalAmount, p.currency), 0);

    const avgEfficiency =
      filteredProd.length > 0
        ? filteredProd.reduce((s, p) => s + p.efficiencyPct, 0) / filteredProd.length
        : 0;

    // Order-wise profitability
    const buyerMap = new Map(allBuyers.map((b) => [b.id, b.companyName]));
    const orderProfitability = filteredOrders.map((o) => {
      const revenueInr = toInr(o.orderQty * o.unitPrice, o.currency);
      const costing = allCostings.find((c) => c.orderId === o.id);
      const estimatedCostInr = costing
        ? costing.costPerGarment * o.orderQty
        : revenueInr * 0.78;
      const profitInr = revenueInr - estimatedCostInr;
      const marginPct = revenueInr > 0 ? (profitInr / revenueInr) * 100 : 0;
      return {
        orderId: o.id,
        orderNo: o.orderNo,
        styleNumber: o.styleNumber,
        buyerName: buyerMap.get(o.buyerId) ?? '—',
        status: o.status,
        orderQty: o.orderQty,
        revenueInr: Math.round(revenueInr),
        costInr: Math.round(estimatedCostInr),
        profitInr: Math.round(profitInr),
        marginPct: Number(marginPct.toFixed(1)),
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

    res.json({
      kpis: {
        activeBuyers: allBuyers.filter((b) => b.isActive).length,
        totalSuppliers: allSuppliers.filter((s) => s.isActive).length,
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
      },
      lowStockAlerts: lowStockAlerts.slice(0, 6),
      openQualityCaps: allQuality.filter((q) => q.status === 'Open CAP' || q.status === 'Fail'),
      stageProgress,
      orderProfitability,
      buyers: allBuyers.map((b) => ({ id: b.id, companyName: b.companyName })),
      orders: allOrders.map((o) => ({ id: o.id, orderNo: o.orderNo, styleNumber: o.styleNumber })),
    });
  } catch (err) {
    sendError(res, err, 'Failed to load dashboard metrics.');
  }
});

function oSafeTarget(qty: number) {
  return Math.max(qty, 1);
}

// ================= BUYERS =================
app.get('/api/buyers', requireAuth, async (req: AuthRequest, res) => {
  try {
    const scopedBuyer = getScopedBuyerId(req);
    if (scopedBuyer === 'none') {
      res.json([]);
      return;
    }
    const rows =
      scopedBuyer !== null
        ? await db.select().from(buyers).where(eq(buyers.id, scopedBuyer))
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
app.get('/api/suppliers', requireAuth, async (req: AuthRequest, res) => {
  if (denyBuyer(req, res)) return;
  try {
    const categoryQuery = typeof req.query.category === 'string' ? req.query.category.trim() : '';
    const rows =
      categoryQuery && categoryQuery !== 'All'
        ? await db.select().from(suppliers).where(eq(suppliers.category, categoryQuery)).orderBy(desc(suppliers.id))
        : await db.select().from(suppliers).orderBy(desc(suppliers.id));
    res.json(
      rows.map((r) => ({
        ...r,
        subCategories: parseSubCategories(r.subCategories),
      })),
    );
  } catch (err) {
    sendError(res, err, 'Failed to fetch suppliers.');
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
        category: String(s.category ?? 'Fabric'),
        subCategories: normalizeSubCategories(s.subCategories),
        contactPerson: String(s.contactPerson ?? ''),
        email: String(s.email ?? ''),
        phone: String(s.phone ?? ''),
        address: String(s.address ?? ''),
        city: String(s.city ?? 'Tiruppur'),
        gstNumber: String(s.gstNumber ?? ''),
        paymentTerms: String(s.paymentTerms ?? 'Net 30 Days'),
        currency: String(s.currency ?? 'INR'),
        rating: Number(s.rating ?? 4.5),
        isActive: s.isActive !== false,
      })
      .returning();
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
    if (s.category !== undefined) updatePayload.category = String(s.category);
    if (s.subCategories !== undefined) updatePayload.subCategories = normalizeSubCategories(s.subCategories);
    if (s.contactPerson !== undefined) updatePayload.contactPerson = String(s.contactPerson ?? '');
    if (s.email !== undefined) updatePayload.email = String(s.email ?? '');
    if (s.phone !== undefined) updatePayload.phone = String(s.phone ?? '');
    if (s.address !== undefined) updatePayload.address = String(s.address ?? '');
    if (s.city !== undefined) updatePayload.city = String(s.city ?? '');
    if (s.gstNumber !== undefined) updatePayload.gstNumber = String(s.gstNumber ?? '');
    if (s.paymentTerms !== undefined) updatePayload.paymentTerms = String(s.paymentTerms ?? '');
    if (s.currency !== undefined) updatePayload.currency = String(s.currency ?? 'INR');
    if (s.rating !== undefined) updatePayload.rating = Number(s.rating ?? 4.5);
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
  try {
    const scopedBuyer = getScopedBuyerId(req);
    if (scopedBuyer === 'none') {
      res.json([]);
      return;
    }
    const [allOrders, allBuyers, allItems, allTrims] = await Promise.all([
      scopedBuyer !== null
        ? db.select().from(orders).where(eq(orders.buyerId, scopedBuyer)).orderBy(desc(orders.id))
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
    const o = req.body ?? {};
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
      .select({ id: orders.id, orderNo: orders.orderNo })
      .from(orders)
      .where(eq(orders.id, id))
      .limit(1);

    if (!existing) {
      res.status(404).json({ error: 'Order not found.' });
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
app.get('/api/costing', requireAuth, async (req: AuthRequest, res) => {
  if (denyBuyer(req, res)) return;
  try {
    const rows = await db.select().from(costingSheets).orderBy(desc(costingSheets.id));
    res.json(rows);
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
    const existingVersions = await db
      .select({ versionNo: costingSheets.versionNo })
      .from(costingSheets)
      .where(eq(costingSheets.styleNumber, c.styleNumber.trim()));
    const nextVersion =
      c.versionNo ||
      (existingVersions.length > 0
        ? Math.max(...existingVersions.map((v) => v.versionNo)) + 1
        : 1);

    const fabricItems = Array.isArray(c.fabricItems) ? c.fabricItems : [];
    const trimsItems = Array.isArray(c.trimsItems) ? c.trimsItems : [];
    const printingItems = Array.isArray(c.printingItems) ? c.printingItems : [];
    const mfgItems = Array.isArray(c.manufacturingItems) ? c.manufacturingItems : [];
    const otherItems = Array.isArray(c.otherCosts) ? c.otherCosts : [];

    const fabricTotal = fabricItems.reduce(
      (s: number, i: { consumption?: number; wastagePct?: number; rate?: number }) =>
        s + Number(i.consumption ?? 0) * (1 + Number(i.wastagePct ?? 0) / 100) * Number(i.rate ?? 0),
      0,
    );
    const trimsTotal = trimsItems.reduce(
      (s: number, i: { qty?: number; rate?: number }) => s + Number(i.qty ?? 1) * Number(i.rate ?? 0),
      0,
    );
    const printingTotal = printingItems.reduce(
      (s: number, i: { qty?: number; rate?: number }) => s + Number(i.qty ?? 1) * Number(i.rate ?? 0),
      0,
    );
    const mfgTotal = mfgItems.reduce(
      (s: number, i: { rate?: number }) => s + Number(i.rate ?? 0),
      0,
    );
    const otherTotal = otherItems.reduce(
      (s: number, i: { rate?: number }) => s + Number(i.rate ?? 0),
      0,
    );
    const totalProd = fabricTotal + trimsTotal + printingTotal + mfgTotal + otherTotal;
    const marginPct = Number(c.profitMarginPct ?? 18);
    const sellingPrice = totalProd * (1 + marginPct / 100);
    const orderQty = Number(c.orderQty ?? 1000);
    const fobPrice = Number(c.fobPrice) > 0 ? Number(c.fobPrice) : sellingPrice;

    const inserted = await db
      .insert(costingSheets)
      .values({
        orderId: c.orderId ? Number(c.orderId) : null,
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
        status: String(c.status ?? 'Draft'),
        notes: String(c.notes ?? ''),
      })
      .returning();

    await logActivity(req, 'costing', 'CREATE', 'costing_sheet', inserted[0].id, `${c.styleNumber} Rev ${nextVersion}`);
    res.status(201).json(inserted[0]);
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
    const updated = await db
      .update(costingSheets)
      .set({
        status: 'Approved',
        approvedBy: req.erpUser?.fullName || req.erpUser?.email || 'MD',
        approvedAt: new Date().toISOString().slice(0, 10),
      })
      .where(eq(costingSheets.id, id))
      .returning();
    if (!updated.length) {
      res.status(404).json({ error: 'Costing sheet not found.' });
      return;
    }
    await logActivity(req, 'costing', 'APPROVE', 'costing_sheet', id, 'Approved costing sheet');
    res.json(updated[0]);
  } catch (err) {
    sendError(res, err, 'Failed to approve costing sheet.');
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
    const c = req.body ?? {};
    if (!c.styleNumber?.trim()) {
      res.status(400).json({ error: 'Style number is required.' });
      return;
    }
    const fabricItems = Array.isArray(c.fabricItems) ? c.fabricItems : [];
    const trimsItems = Array.isArray(c.trimsItems) ? c.trimsItems : [];
    const printingItems = Array.isArray(c.printingItems) ? c.printingItems : [];
    const mfgItems = Array.isArray(c.manufacturingItems) ? c.manufacturingItems : [];
    const otherItems = Array.isArray(c.otherCosts) ? c.otherCosts : [];

    const fabricTotal = fabricItems.reduce(
      (s: number, i: { consumption?: number; wastagePct?: number; rate?: number }) =>
        s + Number(i.consumption ?? 0) * (1 + Number(i.wastagePct ?? 0) / 100) * Number(i.rate ?? 0),
      0,
    );
    const trimsTotal = trimsItems.reduce(
      (s: number, i: { qty?: number; rate?: number }) => s + Number(i.qty ?? 1) * Number(i.rate ?? 0),
      0,
    );
    const printingTotal = printingItems.reduce(
      (s: number, i: { qty?: number; rate?: number }) => s + Number(i.qty ?? 1) * Number(i.rate ?? 0),
      0,
    );
    const mfgTotal = mfgItems.reduce(
      (s: number, i: { rate?: number }) => s + Number(i.rate ?? 0),
      0,
    );
    const otherTotal = otherItems.reduce(
      (s: number, i: { rate?: number }) => s + Number(i.rate ?? 0),
      0,
    );
    const totalProd = fabricTotal + trimsTotal + printingTotal + mfgTotal + otherTotal;
    const marginPct = Number(c.profitMarginPct ?? 18);
    const sellingPrice = totalProd * (1 + marginPct / 100);
    const orderQty = Number(c.orderQty ?? 1000);
    const fobPrice = Number(c.fobPrice) > 0 ? Number(c.fobPrice) : sellingPrice;

    const updated = await db
      .update(costingSheets)
      .set({
        orderId: c.orderId ? Number(c.orderId) : null,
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
        notes: String(c.notes ?? ''),
      })
      .where(eq(costingSheets.id, id))
      .returning();

    if (!updated.length) {
      res.status(404).json({ error: 'Costing sheet not found.' });
      return;
    }
    await logActivity(req, 'costing', 'UPDATE', 'costing_sheet', id, `${updated[0].styleNumber} Rev ${updated[0].versionNo}`);
    res.json(updated[0]);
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
    const deleted = await db
      .delete(costingSheets)
      .where(eq(costingSheets.id, id))
      .returning({ id: costingSheets.id, styleNumber: costingSheets.styleNumber, versionNo: costingSheets.versionNo });
    if (!deleted.length) {
      res.status(404).json({ error: 'Costing sheet not found.' });
      return;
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

// ================= SAMPLES =================
app.get('/api/samples', requireAuth, async (req: AuthRequest, res) => {
  try {
    const scopedBuyer = getScopedBuyerId(req);
    if (scopedBuyer === 'none') {
      res.json([]);
      return;
    }
    const [rows, allBuyers] = await Promise.all([
      scopedBuyer !== null
        ? db.select().from(samples).where(eq(samples.buyerId, scopedBuyer)).orderBy(desc(samples.id))
        : db.select().from(samples).orderBy(desc(samples.id)),
      db.select().from(buyers),
    ]);
    const bMap = new Map(allBuyers.map((b) => [b.id, b.companyName]));
    res.json(rows.map((r) => ({ ...r, buyerName: bMap.get(r.buyerId) ?? '—' })));
  } catch (err) {
    sendError(res, err, 'Failed to fetch samples.');
  }
});

app.post('/api/samples', requireAuth, async (req: AuthRequest, res) => {
  if (!(await checkPermission(req, res, 'sampling', 'canCreate'))) return;
  try {
    const s = req.body ?? {};
    const inserted = await db
      .insert(samples)
      .values({
        orderId: s.orderId ? Number(s.orderId) : null,
        buyerId: Number(s.buyerId),
        styleNumber: String(s.styleNumber ?? ''),
        sampleType: String(s.sampleType ?? 'Proto'),
        fabricStatus: String(s.fabricStatus ?? 'Pending'),
        trimsStatus: String(s.trimsStatus ?? 'Pending'),
        printingStatus: String(s.printingStatus ?? 'N/A'),
        sampleQty: Number(s.sampleQty ?? 2),
        submissionDate: String(s.submissionDate ?? ''),
        dueDate: String(s.dueDate ?? ''),
        buyerComments: String(s.buyerComments ?? ''),
        approvalStatus: String(s.approvalStatus ?? 'Pending'),
        revisionNo: Number(s.revisionNo ?? 1),
        finalApprovalDate: String(s.finalApprovalDate ?? ''),
        attachmentName: String(s.attachmentName ?? ''),
        attachmentDataUrl: String(s.attachmentDataUrl ?? ''),
      })
      .returning();
    await logActivity(req, 'sampling', 'CREATE', 'sample', inserted[0].id, `${inserted[0].styleNumber} (${inserted[0].sampleType})`);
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
    const s = req.body ?? {};
    const updatePayload: Record<string, unknown> = {
      fabricStatus: s.fabricStatus,
      trimsStatus: s.trimsStatus,
      printingStatus: s.printingStatus,
      approvalStatus: s.approvalStatus,
      buyerComments: s.buyerComments,
      revisionNo: Number(s.revisionNo ?? 1),
      submissionDate: s.submissionDate,
      finalApprovalDate:
        s.approvalStatus === 'Approved'
          ? s.finalApprovalDate || new Date().toISOString().slice(0, 10)
          : s.finalApprovalDate,
    };
    if (s.buyerId !== undefined) updatePayload.buyerId = Number(s.buyerId);
    if (s.styleNumber !== undefined) updatePayload.styleNumber = String(s.styleNumber);
    if (s.sampleType !== undefined) updatePayload.sampleType = String(s.sampleType);
    if (s.sampleQty !== undefined) updatePayload.sampleQty = Number(s.sampleQty);
    if (s.dueDate !== undefined) updatePayload.dueDate = String(s.dueDate);

    const updated = await db
      .update(samples)
      .set(updatePayload)
      .where(eq(samples.id, id))
      .returning();
    if (!updated.length) {
      res.status(404).json({ error: 'Sample not found.' });
      return;
    }
    await logActivity(req, 'sampling', 'UPDATE', 'sample', id, `${updated[0].styleNumber} (${updated[0].sampleType})`);
    res.json(updated[0]);
  } catch (err) {
    sendError(res, err, 'Failed to update sample.');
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
    const [pos, allSuppliers, allOrders] = await Promise.all([
      db.select().from(purchaseOrders).orderBy(desc(purchaseOrders.id)),
      db.select().from(suppliers),
      db.select().from(orders),
    ]);
    const sMap = new Map(allSuppliers.map((s) => [s.id, s]));
    const oMap = new Map(allOrders.map((o) => [o.id, o]));
    res.json(
      pos.map((p) => {
        const sup = sMap.get(p.supplierId);
        const ord = p.orderId ? oMap.get(p.orderId) : undefined;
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
          styleNumber: ord?.styleNumber ?? '',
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
    const items = Array.isArray(p.items) ? p.items : [];
    const subtotal =
      Number(p.subtotal) ||
      items.reduce(
        (s: number, i: { qty?: number; rate?: number }) => s + Number(i.qty ?? 0) * Number(i.rate ?? 0),
        0,
      );
    const taxPct = Number(p.taxPct ?? 5);
    const taxAmount = (subtotal * taxPct) / 100;
    const totalAmount = subtotal + taxAmount;
    const poNumber = p.poNumber?.trim() || `PO-${new Date().getFullYear()}-${String(Date.now()).slice(-4)}`;

    const inserted = await db
      .insert(purchaseOrders)
      .values({
        poNumber,
        prNumber: String(p.prNumber ?? `PR-${String(Date.now()).slice(-4)}`),
        department: String(p.department ?? 'Fabric'),
        orderId: p.orderId ? Number(p.orderId) : null,
        supplierId: Number(p.supplierId),
        category: String(p.category ?? 'Raw Fabric'),
        itemsJson: JSON.stringify(items),
        quotationsJson: JSON.stringify(Array.isArray(p.quotations) ? p.quotations : []),
        subtotal: Number(subtotal.toFixed(2)),
        taxPct,
        taxAmount: Number(taxAmount.toFixed(2)),
        totalAmount: Number(totalAmount.toFixed(2)),
        currency: String(p.currency ?? 'INR'),
        status: String(p.status ?? 'Requisition'),
        expectedDelivery: String(p.expectedDelivery ?? ''),
        grnNumber: String(p.grnNumber ?? ''),
        invoiceNumber: String(p.invoiceNumber ?? ''),
        notes: String(p.notes ?? ''),
      })
      .returning();
    await logActivity(req, 'purchasing', 'CREATE', 'po', inserted[0].id, inserted[0].poNumber);
    res.status(201).json(inserted[0]);
  } catch (err) {
    sendError(res, err, 'Failed to create purchase order.');
  }
});

app.put('/api/purchasing/:id', requireAuth, async (req: AuthRequest, res) => {
  if (!(await checkPermission(req, res, 'purchasing', 'canEdit'))) return;
  try {
    const id = Number(req.params.id);
    const p = req.body ?? {};
    const updatePayload: Record<string, unknown> = {
      status: p.status,
      grnNumber: p.grnNumber,
      invoiceNumber: p.invoiceNumber,
      notes: p.notes,
    };
    if (p.supplierId !== undefined) updatePayload.supplierId = Number(p.supplierId);
    if (p.orderId !== undefined) updatePayload.orderId = p.orderId ? Number(p.orderId) : null;
    if (p.department !== undefined) updatePayload.department = String(p.department);
    if (p.category !== undefined) updatePayload.category = String(p.category);
    if (p.currency !== undefined) updatePayload.currency = String(p.currency);
    if (p.expectedDelivery !== undefined) updatePayload.expectedDelivery = String(p.expectedDelivery);
    if (Array.isArray(p.items)) {
      const subtotal = p.items.reduce(
        (s: number, i: { qty?: number; rate?: number }) => s + Number(i.qty ?? 0) * Number(i.rate ?? 0),
        0,
      );
      const taxPct = Number(p.taxPct ?? 5);
      const taxAmount = (subtotal * taxPct) / 100;
      updatePayload.itemsJson = JSON.stringify(p.items);
      updatePayload.subtotal = Number(subtotal.toFixed(2));
      updatePayload.taxPct = taxPct;
      updatePayload.taxAmount = Number(taxAmount.toFixed(2));
      updatePayload.totalAmount = Number((subtotal + taxAmount).toFixed(2));
    }
    if (p.status === 'Approved') {
      updatePayload.approvedBy = req.erpUser?.fullName || req.erpUser?.email || 'Manager';
    }
    const updated = await db
      .update(purchaseOrders)
      .set(updatePayload)
      .where(eq(purchaseOrders.id, id))
      .returning();
    await logActivity(req, 'purchasing', 'UPDATE', 'po', id, `Status -> ${p.status}`);
    res.json(updated[0]);
  } catch (err) {
    sendError(res, err, 'Failed to update purchase order.');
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
    const [logs, allOrders] = await Promise.all([
      db.select().from(productionLogs).orderBy(desc(productionLogs.logDate), desc(productionLogs.id)),
      db.select().from(orders),
    ]);
    const oMap = new Map(allOrders.map((o) => [o.id, o]));
    res.json(
      logs.map((l) => ({
        ...l,
        orderNo: oMap.get(l.orderId)?.orderNo ?? '—',
        styleNumber: oMap.get(l.orderId)?.styleNumber ?? '—',
        orderQty: oMap.get(l.orderId)?.orderQty ?? 0,
      })),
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
    const baseAmount = Number(f.baseAmount ?? 0);
    const gstPct = Number(f.gstPct ?? 0);
    const gstAmount = (baseAmount * gstPct) / 100;
    const totalAmount = baseAmount + gstAmount;
    const currency = String(f.currency ?? 'INR');
    const exchangeRate = Number(f.exchangeRate) || (DEFAULT_FX_TO_INR[currency] ?? 1);

    const inserted = await db
      .insert(financeTransactions)
      .values({
        entryDate: String(f.entryDate ?? new Date().toISOString().slice(0, 10)),
        entryType: String(f.entryType ?? 'Factory Expense'),
        partyType: String(f.partyType ?? 'Internal'),
        partyName: String(f.partyName ?? ''),
        orderId: f.orderId ? Number(f.orderId) : null,
        poId: f.poId ? Number(f.poId) : null,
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
    if (f.currency !== undefined) {
      const currency = String(f.currency);
      updatePayload.currency = currency;
      updatePayload.exchangeRate = Number(f.exchangeRate) || (DEFAULT_FX_TO_INR[currency] ?? 1);
    }
    if (f.baseAmount !== undefined || f.gstPct !== undefined) {
      const baseAmount = Number(f.baseAmount ?? 0);
      const gstPct = Number(f.gstPct ?? 0);
      const gstAmount = (baseAmount * gstPct) / 100;
      const totalAmount = baseAmount + gstAmount;
      updatePayload.baseAmount = Number(baseAmount.toFixed(2));
      updatePayload.gstPct = gstPct;
      updatePayload.gstAmount = Number(gstAmount.toFixed(2));
      updatePayload.totalAmount = Number(totalAmount.toFixed(2));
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
    const inserted = await db
      .insert(attendanceLogs)
      .values({
        logDate: String(a.logDate ?? new Date().toISOString().slice(0, 10)),
        employeeId: Number(a.employeeId),
        status: String(a.status ?? 'Present'),
        overtimeHours: Number(a.overtimeHours ?? 0),
        notes: String(a.notes ?? ''),
      })
      .returning();
    res.status(201).json(inserted[0]);
  } catch (err) {
    sendError(res, err, 'Failed to record attendance.');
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

// ================= ADMIN: USERS, PERMISSIONS, ACTIVITY LOGS =================
app.get('/api/admin', requireAuth, async (req: AuthRequest, res) => {
  if (!(await checkPermission(req, res, 'admin', 'canView'))) return;
  try {
    await ensureRolePermissionsSeeded();
    const [allUsers, allBuyers, perms, logs] = await Promise.all([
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
      db.select().from(rolePermissions).orderBy(rolePermissions.role, rolePermissions.moduleKey),
      db.select().from(activityLogs).orderBy(desc(activityLogs.id)).limit(100),
    ]);
    res.json({ users: allUsers, buyers: allBuyers, permissions: perms, activityLogs: logs });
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
      (role === 'Buyer' ? 'Buyer Portal' : role.includes('Merchandis') ? 'Merchandising' : 'Operations');
    const buyerId = role === 'Buyer' && body.buyerId ? Number(body.buyerId) : null;
    if (role === 'Buyer' && buyerId !== null && (!Number.isInteger(buyerId) || buyerId <= 0)) {
      res.status(400).json({ error: 'Invalid buyer selection.' });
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

    // Enforce 1 dedicated login per Buyer
    if (role === 'Buyer' && buyerId) {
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

    const uid = `local_${crypto.randomBytes(12).toString('hex')}`;
    const [created] = await db
      .insert(users)
      .values({
        uid,
        username,
        passwordHash: hashPassword(plainPassword),
        email,
        fullName: fullName || username,
        role,
        department,
        buyerId,
        authProvider: 'local',
        isActive: body.isActive !== false,
      })
      .returning(publicUserColumns);

    await logActivity(
      req,
      'admin',
      'CREATE_USER',
      'user',
      created.id,
      `Created ${role} login: ${username}${buyerId ? ` (Buyer #${buyerId})` : ''}`,
    );

    res.status(201).json({
      user: created,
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

    const { role, department, isActive, fullName, email, username, buyerId, password } = req.body ?? {};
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

    if (nextRole === 'Buyer' && nextBuyerId) {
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

    const updateSet: Partial<typeof users.$inferInsert> = {
      role: nextRole,
      department: department !== undefined ? String(department) : existing.department,
      isActive: isActive !== undefined ? Boolean(isActive) : existing.isActive,
      fullName: fullName !== undefined ? String(fullName).trim() : existing.fullName,
      email: email !== undefined ? String(email).trim().toLowerCase() : existing.email,
      username: nextUsername,
      buyerId: nextBuyerId,
      updatedAt: new Date(),
    };

    if (typeof password === 'string' && password.trim().length > 0) {
      if (password.trim().length < 6) {
        res.status(400).json({ error: 'New password must be at least 6 characters.' });
        return;
      }
      updateSet.passwordHash = hashPassword(password.trim());
    }

    const updated = await db
      .update(users)
      .set(updateSet)
      .where(eq(users.id, id))
      .returning(publicUserColumns);

    await logActivity(req, 'admin', 'UPDATE_USER', 'user', id, `Updated ${updated[0].username || updated[0].email} (${nextRole})`);
    res.json(updated[0]);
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
        passwordHash: hashPassword(plainPassword),
        updatedAt: new Date(),
      })
      .where(eq(users.id, id))
      .returning(publicUserColumns);

    await logActivity(req, 'admin', 'RESET_PASSWORD', 'user', id, `Reset password for ${updated.username || updated.email}`);
    res.json({ user: updated, generatedPassword: plainPassword });
  } catch (err) {
    sendError(res, err, 'Failed to reset password.');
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
    const rows =
      type === 'buyers'
        ? await db.select().from(buyers).orderBy(buyers.companyName)
        : type === 'suppliers'
          ? await db.select().from(suppliers).orderBy(suppliers.companyName)
          : type === 'orders'
            ? await db.select().from(orders).orderBy(desc(orders.id))
            : type === 'costing'
              ? await db.select().from(costingSheets).orderBy(desc(costingSheets.id))
              : type === 'inventory'
                ? await db.select().from(inventoryItems).orderBy(inventoryItems.category, inventoryItems.itemCode)
                : type === 'stock-ledger'
                  ? await db.select().from(inventoryTransactions).orderBy(desc(inventoryTransactions.id))
                  : type === 'purchasing'
                    ? await db.select().from(purchaseOrders).orderBy(desc(purchaseOrders.id))
                    : type === 'production'
                      ? await db.select().from(productionLogs).orderBy(desc(productionLogs.logDate))
                      : type === 'quality'
                        ? await db.select().from(qualityInspections).orderBy(desc(qualityInspections.inspectionDate))
                        : type === 'shipments'
                          ? await db.select().from(shipments).orderBy(desc(shipments.id))
                          : type === 'finance'
                            ? await db.select().from(financeTransactions).orderBy(desc(financeTransactions.entryDate))
                            : await db.select({ total: sql<number>`count(*)::int` }).from(orders);

    await logActivity(req, 'reports', 'EXPORT', type, '', `Generated ${type} report`);
    res.json({ type, generatedAt: new Date().toISOString(), rows });
  } catch (err) {
    sendError(res, err, 'Failed to generate report data.');
  }
});

// ================= API 404 JSON GUARD =================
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
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});

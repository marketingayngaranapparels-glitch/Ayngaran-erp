import type { Request, Response, NextFunction } from 'express';
import { eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { users, userSessions } from '../db/schema.ts';
import {
  isLocalToken,
  passwordFingerprint,
  verifyLocalToken,
} from '../server/credentials.ts';

export function parseAssignedBuyerIds(raw: unknown): number[] {
  let arr: unknown[] = [];
  if (Array.isArray(raw)) {
    arr = raw;
  } else if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) arr = parsed;
    } catch {
      arr = raw.split(',');
    }
  }
  const seen = new Set<number>();
  const out: number[] = [];
  for (const item of arr) {
    const num = Number(item);
    if (Number.isInteger(num) && num > 0 && !seen.has(num)) {
      seen.add(num);
      out.push(num);
    }
  }
  return out.sort((a, b) => a - b);
}

export interface ErpUserRecord {
  id: number;
  uid: string;
  username: string | null;
  email: string;
  fullName: string;
  role: string;
  department: string;
  buyerId: number | null;
  assignedBuyerIds: number[];
  supplierId: number | null;
  authProvider: string;
  isActive: boolean;
  mustChangePassword?: boolean;
  version?: number;
}

export interface AuthRequest extends Request {
  erpUser?: ErpUserRecord;
  sessionId?: string;
}

// Throttle lastActivityAt updates per session (max once per 60s) to keep 50-200 concurrent users fast
const lastTouchMap = new Map<string, number>();
const TOUCH_INTERVAL_MS = 60 * 1000;

export function clearSessionTouchCache(sessionId?: string) {
  if (sessionId) lastTouchMap.delete(sessionId);
  else lastTouchMap.clear();
}

function toSafeUser(row: typeof users.$inferSelect): ErpUserRecord {
  return {
    id: row.id,
    uid: row.uid,
    username: row.username ?? null,
    email: row.email,
    fullName: row.fullName,
    role: row.role,
    department: row.department,
    buyerId: row.buyerId ?? null,
    assignedBuyerIds: parseAssignedBuyerIds(row.assignedBuyerIds),
    supplierId: row.supplierId ?? null,
    authProvider: row.authProvider,
    isActive: row.isActive,
    mustChangePassword: row.mustChangePassword,
    version: row.version,
  };
}

export const requireAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Unauthorized: Please sign in with your Unique ID and password.' });
    return;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token || !isLocalToken(token)) {
    res.status(401).json({ error: 'Unauthorized: Invalid session token. Please sign in again.' });
    return;
  }

  const payload = verifyLocalToken(token);
  if (!payload) {
    res.status(401).json({ error: 'Unauthorized: Invalid or expired session. Please sign in again.' });
    return;
  }

  try {
    const existing = await db.select().from(users).where(eq(users.id, payload.userId)).limit(1);
    const userRow = existing[0];
    if (!userRow || userRow.uid !== payload.uid || !userRow.passwordHash) {
      res.status(401).json({ error: 'Unauthorized: Account not found or removed.' });
      return;
    }
    if (passwordFingerprint(userRow.passwordHash) !== payload.pwdFp) {
      res.status(401).json({ error: 'Session invalidated after password change. Please sign in again.' });
      return;
    }
    if (!userRow.isActive) {
      res.status(403).json({ error: 'Account is deactivated. Contact your Admin.' });
      return;
    }

    // Verify tracked concurrent session if present
    if (payload.sid) {
      const sessRows = await db
        .select()
        .from(userSessions)
        .where(eq(userSessions.sessionId, payload.sid))
        .limit(1);
      const sess = sessRows[0];
      if (!sess || sess.userId !== userRow.id) {
        res.status(401).json({ error: 'Session not found. Please sign in again.' });
        return;
      }
      if (sess.status !== 'Active') {
        res.status(401).json({
          error:
            sess.status === 'Revoked'
              ? 'Your session was signed out by an administrator. Please sign in again.'
              : 'Your session has ended. Please sign in again.',
        });
        return;
      }
      if (new Date(sess.expiresAt).getTime() < Date.now()) {
        await db
          .update(userSessions)
          .set({ status: 'Expired' })
          .where(eq(userSessions.id, sess.id));
        res.status(401).json({ error: 'Session expired. Please sign in again.' });
        return;
      }

      const now = Date.now();
      const prevTouch = lastTouchMap.get(payload.sid) ?? 0;
      if (now - prevTouch >= TOUCH_INTERVAL_MS) {
        lastTouchMap.set(payload.sid, now);
        // Bound cache size cleanly
        if (lastTouchMap.size > 2000) {
          for (const [k, t] of lastTouchMap) {
            if (now - t > 10 * 60 * 1000) lastTouchMap.delete(k);
          }
        }
        void db
          .update(userSessions)
          .set({ lastActivityAt: new Date(now) })
          .where(eq(userSessions.id, sess.id))
          .catch(() => {});
      }

      req.sessionId = payload.sid;
    }

    req.erpUser = toSafeUser(userRow);
    next();
  } catch (error) {
    console.error('Auth verification error:', error);
    res.status(500).json({ error: 'Authentication check failed.' });
  }
};

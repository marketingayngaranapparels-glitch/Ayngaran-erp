import type { Request, Response, NextFunction } from 'express';
import { eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { users } from '../db/schema.ts';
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
}

export interface AuthRequest extends Request {
  erpUser?: ErpUserRecord;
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
    req.erpUser = toSafeUser(userRow);
    next();
  } catch (error) {
    console.error('Auth verification error:', error);
    res.status(500).json({ error: 'Authentication check failed.' });
  }
};

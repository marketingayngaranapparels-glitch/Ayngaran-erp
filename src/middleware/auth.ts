import type { Request, Response, NextFunction } from 'express';
import type { DecodedIdToken } from 'firebase-admin/auth';
import { eq } from 'drizzle-orm';
import { adminAuth } from '../lib/firebase-admin.ts';
import { db } from '../db/index.ts';
import { users } from '../db/schema.ts';
import {
  isLocalToken,
  passwordFingerprint,
  verifyLocalToken,
} from '../server/credentials.ts';

export interface ErpUserRecord {
  id: number;
  uid: string;
  username: string | null;
  email: string;
  fullName: string;
  role: string;
  department: string;
  buyerId: number | null;
  authProvider: string;
  isActive: boolean;
}

export interface AuthRequest extends Request {
  user?: DecodedIdToken;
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
    res.status(401).json({ error: 'Unauthorized: Missing token' });
    return;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    res.status(401).json({ error: 'Unauthorized: Empty token' });
    return;
  }

  // Branch 1: Username/Password local session token (signed HMAC-SHA256)
  if (isLocalToken(token)) {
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
        res.status(403).json({ error: 'Account is deactivated. Contact your Managing Director.' });
        return;
      }
      req.erpUser = toSafeUser(userRow);
      next();
      return;
    } catch (error) {
      console.error('Local auth verification error:', error);
      res.status(500).json({ error: 'Authentication check failed.' });
      return;
    }
  }

  // Branch 2: Firebase Google Sign-In ID token
  try {
    const decoded = await adminAuth.verifyIdToken(token);
    req.user = decoded;

    const email = decoded.email ?? '';
    const displayName =
      typeof decoded.name === 'string' && decoded.name.trim()
        ? decoded.name.trim()
        : email.split('@')[0] || 'Team Member';

    const existing = await db.select().from(users).where(eq(users.uid, decoded.uid)).limit(1);
    if (existing.length > 0) {
      req.erpUser = toSafeUser(existing[0]);
    } else {
      const allUsers = await db.select({ id: users.id, role: users.role }).from(users);
      const hasMd = allUsers.some((u) => u.role === 'Managing Director');
      const isOwnerEmail = email.toLowerCase() === 'marketing.ayngaranapparels@gmail.com';
      const defaultRole = isOwnerEmail || !hasMd ? 'Managing Director' : 'Merchandiser';
      const defaultDept = defaultRole === 'Managing Director' ? 'Management' : 'Merchandising';

      const inserted = await db
        .insert(users)
        .values({
          uid: decoded.uid,
          email,
          fullName: displayName,
          role: defaultRole,
          department: defaultDept,
          authProvider: 'google',
          isActive: true,
        })
        .onConflictDoUpdate({
          target: users.uid,
          set: { email, updatedAt: new Date() },
        })
        .returning();
      req.erpUser = toSafeUser(inserted[0]);
    }

    if (!req.erpUser?.isActive) {
      res.status(403).json({ error: 'Account is deactivated. Contact your Managing Director.' });
      return;
    }

    next();
  } catch (error) {
    console.error('Auth verification error:', error);
    res.status(401).json({ error: 'Unauthorized: Invalid or expired session token' });
  }
};

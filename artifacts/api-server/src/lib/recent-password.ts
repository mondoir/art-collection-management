// The most sensitive actions need the password to have been given recently, at
// sign-in or since. A borrowed or unattended session is not enough.
import type { NextFunction, Request, Response } from "express";
import { eq } from "drizzle-orm";
import { db, userSessionsTable } from "@workspace/db";

export const RECENT_PASSWORD_MS = 15 * 60 * 1000;

export async function hasRecentPassword(req: Request): Promise<boolean> {
  const [session] = await db
    .select({ createdAt: userSessionsTable.createdAt, confirmedAt: userSessionsTable.confirmedAt })
    .from(userSessionsTable)
    .where(eq(userSessionsTable.id, req.operator!.sessionId));
  if (!session) return false;
  return Date.now() - Math.max(session.createdAt.getTime(), session.confirmedAt?.getTime() ?? 0) < RECENT_PASSWORD_MS;
}

export async function requireRecentPassword(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    if (await hasRecentPassword(req)) return next();
    res.status(403).json({ error: "Enter your password to continue.", code: "REAUTH_REQUIRED" });
  } catch (err) {
    next(err);
  }
}

import crypto from "node:crypto";
import type { Request, Response } from "express";
import { and, eq, isNotNull, isNull } from "drizzle-orm";
import { db, sessionGeneration, orgUsersTable, userSessionsTable, type OrgUserRow } from "@workspace/db";
import { recordAuditEvent } from "./audit";
import { deadline } from "./session-clock";
import { limitsFor, liveSessions, sessionPolicy } from "./session-policy";
import { lockAccounts } from "./admin-continuity";
import { requireNetwork } from "./network-policy";
import { logger } from "./logger";

export const SESSION_COOKIE_NAME = "mcm_session";
export const CSRF_COOKIE_NAME = "mcm_csrf";
type Executor = Parameters<Parameters<typeof db.transaction>[0]>[0];
export interface IssuedSession {
  rawToken: string;
  csrfToken: string;
  maxAgeMs: number;
}
export class SessionLimitReached extends Error {
  readonly statusCode = 409;
  readonly code = "SESSION_LIMIT";
  constructor() {
    super("This account is already signed in on the maximum number of devices. Sign out elsewhere or ask an administrator.");
  }
}

export const hashSessionToken = (rawToken: string) =>
  crypto.createHash("sha256").update(rawToken).digest("hex");

/**
 * Store a session without telling the browser. Send the cookies only after the
 * surrounding transaction, including its audit entry, has committed. The account
 * lock makes the concurrent-session limit hold for simultaneous sign-ins.
 */
export async function createUserSession(req: Request, user: OrgUserRow, tx: Executor): Promise<IssuedSession> {
  await lockAccounts(tx);
  // Every way of obtaining a session passes here.
  await requireNetwork(req, user.role, tx);
  const policy = await sessionPolicy(tx);
  const limits = limitsFor(policy, user.role);
  const now = new Date();
  if (limits.maxSessions !== null) {
    const live = await liveSessions(user.id, user.role, tx, now);
    const excess = live.length - limits.maxSessions + 1;
    if (excess > 0) {
      if (policy.overflow === "deny") throw new SessionLimitReached();
      for (const old of live.slice(0, excess)) {
        await tx.update(userSessionsTable).set({ revokedAt: now }).where(eq(userSessionsTable.id, old.id));
      }
      await recordAuditEvent({
        req,
        tx,
        actor: user,
        procedure: "Access & Identity",
        action: "SESSION_REPLACED",
        entityType: "user",
        entityId: user.id,
        summary: `Ended ${excess} older session(s) of ${user.email} to stay within the limit.`,
      });
    }
  }
  const rawToken = crypto.randomBytes(32).toString("hex");
  const csrfToken = crypto.randomBytes(24).toString("hex");
  await tx.insert(userSessionsTable).values({
    id: hashSessionToken(rawToken),
    generation: sessionGeneration(),
    userId: user.id,
    csrfToken,
    ipAddress: req.ip || "127.0.0.1",
    userAgent: (req.headers["user-agent"] || "").slice(0, 250),
    createdAt: now,
    lastSeenAt: now,
    expiresAt: deadline(now, now, limits),
  });
  return { rawToken, csrfToken, maxAgeMs: limits.absoluteHours * 3_600_000 };
}

// The server decides when a session ends. The cookie only has to outlast it.
export function sendSessionCookies(res: Response, { rawToken, csrfToken, maxAgeMs }: IssuedSession) {
  const options = {
    sameSite: "lax" as const,
    secure: process.env["NODE_ENV"] === "production",
    maxAge: maxAgeMs,
    path: "/",
  };
  res.cookie(SESSION_COOKIE_NAME, rawToken, { ...options, httpOnly: true });
  res.cookie(CSRF_COOKIE_NAME, csrfToken, { ...options, httpOnly: false });
}

export async function revokeAllUserSessions(userId: number, tx?: Pick<typeof db, "update">) {
  await (tx ?? db)
    .update(userSessionsTable)
    .set({ revokedAt: new Date() })
    .where(and(eq(userSessionsTable.userId, userId), isNull(userSessionsTable.revokedAt)));
}

/**
 * End the current session. Revocation and audit commit together. If the audit
 * cannot be written, the session is still revoked and marked, and the entry is
 * written later. If revocation itself fails the error reaches the caller and
 * the cookies stay, so that signing out can be tried again.
 */
export async function endCurrentSession(req: Request, res: Response): Promise<{ auditDeferred: boolean }> {
  const id = req.operator!.sessionId;
  const live = and(eq(userSessionsTable.id, id), isNull(userSessionsTable.revokedAt));
  let auditDeferred = false;
  try {
    await db.transaction(async (tx) => {
      const [ended] = await tx
        .update(userSessionsTable)
        .set({ revokedAt: new Date() })
        .where(live)
        .returning({ id: userSessionsTable.id });
      if (!ended) return;
      await recordAuditEvent({
        req,
        tx,
        procedure: "Access & Identity",
        action: "OPERATOR_SIGN_OUT",
        entityType: "user",
        entityId: req.operator!.user.id,
        summary: `Signed out ${req.operator!.user.email}.`,
      });
    });
  } catch (err) {
    logger.error({ err }, "Sign-out audit failed. Revoking the session and deferring the entry");
    const now = new Date();
    await db.update(userSessionsTable).set({ revokedAt: now, signOutAuditPendingAt: now }).where(live);
    auditDeferred = true;
  }
  res.clearCookie(SESSION_COOKIE_NAME, { path: "/" });
  res.clearCookie(CSRF_COOKIE_NAME, { path: "/" });
  return { auditDeferred };
}

/** Write sign-out entries that could not be written when they happened. */
export async function reconcileSignOutAudits(within?: Executor): Promise<void> {
  const run = async (tx: Executor) => {
    const pending = await tx
      .select({ id: userSessionsTable.id, at: userSessionsTable.signOutAuditPendingAt, user: orgUsersTable })
      .from(userSessionsTable)
      .innerJoin(orgUsersTable, eq(orgUsersTable.id, userSessionsTable.userId))
      .where(isNotNull(userSessionsTable.signOutAuditPendingAt))
      .for("update", { of: userSessionsTable, skipLocked: true });
    for (const { id, at, user } of pending) {
      await tx.update(userSessionsTable).set({ signOutAuditPendingAt: null }).where(eq(userSessionsTable.id, id));
      await recordAuditEvent({
        tx,
        actor: user,
        procedure: "Access & Identity",
        action: "OPERATOR_SIGN_OUT_RECOVERED",
        entityType: "user",
        entityId: user.id,
        summary: `Signed out ${user.email} at ${at!.toISOString()}. Recorded after audit storage recovered.`,
      });
    }
  };
  await (within ? run(within) : db.transaction(run));
}

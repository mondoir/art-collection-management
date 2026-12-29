import { Router, type IRouter, type Request, type Response, type NextFunction } from "express";
import { and, eq, inArray } from "drizzle-orm";
import { db, orgUsersTable, sessionPolicyTable, userSessionsTable, type OrgUserRow } from "@workspace/db";
import { requirePermission } from "../lib/auth";
import { recordAuditEvent } from "../lib/audit";
import { lockAccounts, lockManager } from "../lib/admin-continuity";
import { confirmOperatorPassword } from "../lib/account-changes";
import { liveSessions, sessionPolicy } from "../lib/session-policy";
import { describeSession, isPresent, sessionKey } from "../lib/session-view";
import { parsePolicy } from "../lib/session-policy-input";

const router: IRouter = Router();
type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

const handle = (work: (req: Request, res: Response) => Promise<unknown>) =>
  (req: Request, res: Response, next: NextFunction) => {
    work(req, res).catch((err: { statusCode?: number; code?: string; message?: string }) => {
      if (err.statusCode && err.statusCode < 500) res.status(err.statusCode).json({ error: err.message, code: err.code });
      else next(err);
    });
  };
const missing = (what: string) => Object.assign(Error(`${what} not found.`), { statusCode: 404, code: "NOT_FOUND" });

async function account(id: number, tx: Tx | typeof db = db) {
  const [row] = await tx.select().from(orgUsersTable).where(eq(orgUsersTable.id, id));
  if (!row) throw missing("User");
  return row;
}

async function listFor(user: OrgUserRow, currentId: string) {
  const now = new Date();
  const { presenceSeconds } = await sessionPolicy();
  const rows = await liveSessions(user.id, user.role, db, now);
  return rows.map((row) => describeSession(row, presenceSeconds, currentId, now)).reverse();
}

/** Revoke the chosen live sessions and record it, together. */
async function revoke(req: Request, tx: Tx, user: OrgUserRow, choose: (id: string) => boolean) {
  const ids = (await liveSessions(user.id, user.role, tx)).map((row) => row.id).filter(choose);
  if (!ids.length) return 0;
  await tx.update(userSessionsTable).set({ revokedAt: new Date() }).where(inArray(userSessionsTable.id, ids));
  await recordAuditEvent({
    req,
    tx,
    procedure: "Access & Identity",
    action: "SESSIONS_REVOKED",
    entityType: "user",
    entityId: user.id,
    summary: `Ended ${ids.length} session(s) of ${user.email}.`,
  });
  return ids.length;
}

// Sent by a visible tab after real input. It is the evidence of presence.
router.post("/auth/presence", handle(async (_req, res) => {
  const { presenceSeconds } = await sessionPolicy();
  res.json({ presenceSeconds });
}));

router.get("/auth/sessions", handle(async (req, res) => {
  res.json(await listFor(req.operator!.user, req.operator!.sessionId));
}));

// scope: "one" (with key), "others" or "all".
router.post("/auth/sessions/revoke", handle(async (req, res) => {
  const { scope, key } = (req.body ?? {}) as { scope?: unknown; key?: unknown };
  const current = req.operator!.sessionId;
  const choose =
    scope === "all" ? () => true
    : scope === "others" ? (id: string) => id !== current
    : scope === "one" && typeof key === "string" ? (id: string) => sessionKey(id) === key
    : null;
  if (!choose) throw Object.assign(Error("Choose which sessions to end."), { statusCode: 400, code: "VALIDATION_ERROR" });
  const revoked = await db.transaction(async (tx) => {
    await lockAccounts(tx);
    return revoke(req, tx, req.operator!.user, choose);
  });
  res.json({ revoked });
}));

router.get("/users/presence", requirePermission("canManageUsers"), handle(async (_req, res) => {
  const now = new Date();
  const { presenceSeconds } = await sessionPolicy();
  const users = await db.select({ id: orgUsersTable.id, role: orgUsersTable.role }).from(orgUsersTable);
  const summaries = [];
  for (const user of users) {
    const rows = await liveSessions(user.id, user.role, db, now);
    summaries.push({
      userId: user.id,
      sessions: rows.length,
      present: rows.some((row) => isPresent(row, presenceSeconds, now)),
    });
  }
  res.json(summaries);
}));

router.get("/users/:id/sessions", requirePermission("canManageUsers"), handle(async (req, res) => {
  res.json(await listFor(await account(Number(req.params.id) || 0), req.operator!.sessionId));
}));

router.post("/users/:id/sessions/revoke", requirePermission("canManageUsers"), handle(async (req, res) => {
  const key = (req.body as { key?: unknown } | undefined)?.key;
  const revoked = await db.transaction(async (tx) => {
    await lockManager(tx, req.operator!);
    const user = await account(Number(req.params.id) || 0, tx);
    return revoke(req, tx, user, typeof key === "string" ? (id) => sessionKey(id) === key : () => true);
  });
  res.json({ revoked });
}));

router.get("/system/session-policy", requirePermission("canManageUsers"), handle(async (_req, res) => {
  res.json(await sessionPolicy());
}));

router.put("/system/session-policy", requirePermission("canManageUsers"), handle(async (req, res) => {
  const values = parsePolicy(req.body);
  await confirmOperatorPassword(req);
  const saved = await db.transaction(async (tx) => {
    await lockManager(tx, req.operator!);
    const before = await sessionPolicy(tx);
    const [row] = await tx
      .update(sessionPolicyTable)
      .set({ ...values, updatedAt: new Date() })
      .where(eq(sessionPolicyTable.id, 1))
      .returning();
    await recordAuditEvent({
      req,
      tx,
      procedure: "Access & Identity",
      action: "SESSION_POLICY_CHANGED",
      entityType: "session_policy",
      entityId: 1,
      summary: "Changed the sign-in session policy.",
      details: { from: before, to: row },
    });
    return row!;
  });
  res.json(saved);
}));

export default router;

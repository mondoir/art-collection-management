import { STORED_PASSWORD } from "./credential-format";
import { and, eq, gt, isNull, ne, sql } from "drizzle-orm";
import {
  db,
  maintenanceTable,
  orgUsersTable as users,
  userSessionsTable as sessions,
  sessionGeneration,
  type OrgUserRow,
} from "@workspace/db";
import type { RequestOperator } from "./auth";
type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
export const ADMIN = "super_admin",
  ACTIVE = "active";
export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export async function lockAccounts(tx: Tx) {
  await tx.execute(sql`SELECT pg_advisory_xact_lock(8842102)`);
}
export async function initialized(tx: Tx | typeof db = db) {
  const [host] = await tx
    .select({ closed: maintenanceTable.bootstrapClosed })
    .from(maintenanceTable)
    .where(eq(maintenanceTable.id, 1));
  if (!host) throw Error("Missing installation identity");
  if (host.closed) return true;
  const [first] = await tx.select({ id: users.id }).from(users).limit(1);
  return !!first;
}
export function unlocked(user: OrgUserRow) {
  return !user.lockedUntil || user.lockedUntil.getTime() <= Date.now();
}
export function eligible(user: OrgUserRow, allowRotation = false) {
  return (
    user.role === ADMIN &&
    user.status === ACTIVE &&
    EMAIL_RE.test(user.email) &&
    user.email === user.email.toLowerCase() &&
    STORED_PASSWORD.test(user.passwordHash ?? "") &&
    unlocked(user) &&
    (allowRotation || !user.mustChangePassword)
  );
}
// A request may have waited behind another administrator's committed demotion or reset.
export async function lockManager(tx: Tx, op: RequestOperator) {
  await lockAccounts(tx);
  const [actor] = await tx
    .select()
    .from(users)
    .where(eq(users.id, op.user.id))
    .for("update");
  const [live] = await tx
    .select({ id: sessions.id })
    .from(sessions)
    .where(
      and(
        eq(sessions.id, op.sessionId),
        eq(sessions.userId, op.user.id),
        eq(sessions.generation, sessionGeneration()),
        eq(sessions.csrfToken, op.csrfToken),
        isNull(sessions.revokedAt),
        gt(sessions.expiresAt, new Date()),
      ),
    )
    .for("update");
  if (!actor || !eligible(actor) || !live)
    throw Object.assign(Error("Administrator access changed. Sign in again."), {
      statusCode: 403,
      code: "ADMIN_CHANGED",
    });
}
export async function requireAlternate(tx: Tx, target: OrgUserRow) {
  if (target.role !== ADMIN || target.status !== ACTIVE) return;
  const others = await tx
    .select()
    .from(users)
    .where(
      and(
        eq(users.role, ADMIN),
        eq(users.status, ACTIVE),
        ne(users.id, target.id),
      ),
    )
    .for("update");
  if (!others.some((row) => eligible(row)))
    throw Object.assign(
      Error(
        "Another active, unlocked Super Admin with a current password is required.",
      ),
      { statusCode: 400, code: "LAST_SUPER_ADMIN" },
    );
}

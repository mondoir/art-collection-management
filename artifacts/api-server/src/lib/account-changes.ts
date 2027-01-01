import type { Request } from "express";
import { eq } from "drizzle-orm";
import { db, orgUsersTable, type OrgUserRow } from "@workspace/db";
import { verifyPassword } from "./auth";
import { unlocked } from "./admin-continuity";
import { recordFailedCredential } from "./credential-failures";

const refuse = (statusCode: number, code: string, message: string) =>
  Object.assign(Error(message), { statusCode, code });

/**
 * Whether the signed-in person gave their own password. A wrong one counts
 * toward the same lockout as a wrong sign-in, and a locked account is refused.
 */
export async function isOwnPassword(req: Request, supplied: unknown): Promise<boolean> {
  if (typeof supplied !== "string" || !supplied || supplied.length > 200) return false;
  const [actor] = await db.select().from(orgUsersTable).where(eq(orgUsersTable.id, req.operator!.user.id));
  if (!actor || !unlocked(actor)) return false;
  if (await verifyPassword(supplied, actor.passwordHash)) return true;
  await recordFailedCredential(req, actor.id);
  return false;
}

/**
 * A sensitive account change needs the administrator's own password at the time
 * of the change. A borrowed or unattended session is not enough.
 */
export async function confirmOperatorPassword(req: Request): Promise<void> {
  const supplied = (req.body as { currentPassword?: unknown } | undefined)?.currentPassword;
  if (typeof supplied !== "string" || !supplied || supplied.length > 200)
    throw refuse(403, "REAUTH_REQUIRED", "Enter your own password to confirm this change.");
  const [actor] = await db.select().from(orgUsersTable).where(eq(orgUsersTable.id, req.operator!.user.id));
  if (!actor || !unlocked(actor))
    throw refuse(403, "ACCOUNT_LOCKED", "Too many wrong passwords. Wait for the lockout to expire.");
  if (!(await verifyPassword(supplied, actor.passwordHash))) {
    await recordFailedCredential(req, actor.id);
    throw refuse(403, "REAUTH_FAILED", "Your password is incorrect. Nothing was changed.");
  }
}

/** Refuse a change that was prepared against an account which has since moved on. */
export function requireRevision(req: Request, target: OrgUserRow): void {
  const expected = (req.body as { expectedRevision?: unknown } | undefined)?.expectedRevision;
  if (expected !== target.securityRevision)
    throw refuse(409, "STALE_ACCOUNT", "This account changed since you opened it. Review its current role and status, then try again.");
}

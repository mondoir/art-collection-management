import type { Request } from "express";
import { eq } from "drizzle-orm";
import { db, orgUsersTable } from "@workspace/db";
import { lockAccounts } from "./admin-continuity";
import { recordAuditEvent } from "./audit";

const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_MS = 15 * 60 * 1000;

/**
 * Count a wrong password against the locked account row, so parallel attempts
 * reach the lockout threshold together.
 */
export async function recordFailedCredential(req: Request, userId: number): Promise<void> {
  await db.transaction(async (tx) => {
    await lockAccounts(tx);
    const [row] = await tx.select().from(orgUsersTable).where(eq(orgUsersTable.id, userId)).for("update");
    if (!row) return;
    const now = new Date();
    const event = { req, tx, procedure: "Access & Identity", entityType: "user", entityId: row.id };
    if (row.lockedUntil && row.lockedUntil > now) {
      await recordAuditEvent({ ...event, action: "LOGIN_LOCKED", summary: `Rejected concurrent login attempt on locked account ${row.email}.` });
      return;
    }
    const attempts = (row.lockedUntil ? 0 : (row.failedLoginAttempts ?? 0)) + 1;
    const locks = attempts >= MAX_FAILED_ATTEMPTS;
    await tx
      .update(orgUsersTable)
      .set({ failedLoginAttempts: attempts, lockedUntil: locks ? new Date(now.getTime() + LOCKOUT_MS) : null, updatedAt: now })
      .where(eq(orgUsersTable.id, row.id));
    await recordAuditEvent({
      ...event,
      action: locks ? "LOGIN_LOCKOUT" : "LOGIN_FAILED",
      summary: locks
        ? `Account ${row.email} locked for 15 minutes after ${attempts} failed login attempts.`
        : `Failed login attempt ${attempts} for ${row.email}.`,
    });
  });
}

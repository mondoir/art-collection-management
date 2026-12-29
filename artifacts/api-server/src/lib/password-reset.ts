import crypto from "node:crypto";
import type { Request } from "express";
import { and, eq, isNull, lt, or } from "drizzle-orm";
import { db, sessionGeneration, orgUsersTable, passwordResetTokensTable as tokens, type OrgUserRow } from "@workspace/db";
import { recordAuditEvent } from "./audit";
import { lockAccounts } from "./admin-continuity";
import { hashPassword } from "./auth";
import { requireNetwork } from "./network-policy";
import { revokeAllUserSessions } from "./sessions";

export const RESET_MINUTES = 30;
const digest = (value: string) => crypto.createHash("sha256").update(value).digest("hex");
const passwordMark = (user: OrgUserRow) => digest(`reset:${user.passwordHash ?? ""}`);

/** A token for an active account, replacing any earlier one. Null for everyone else. */
export async function issueResetToken(req: Request, email: string): Promise<{ user: OrgUserRow; token: string } | null> {
  return db.transaction(async (tx) => {
    await lockAccounts(tx);
    const now = new Date();
    await tx.delete(tokens).where(or(lt(tokens.expiresAt, now), lt(tokens.createdAt, new Date(now.getTime() - 86_400_000))));
    const [user] = await tx.select().from(orgUsersTable).where(eq(orgUsersTable.email, email));
    if (!user || user.status !== "active") return null;
    await tx.delete(tokens).where(eq(tokens.userId, user.id));
    const token = crypto.randomBytes(32).toString("base64url");
    await tx.insert(tokens).values({
      tokenHash: digest(token),
      userId: user.id,
      generation: sessionGeneration(),
      securityRevision: user.securityRevision,
      passwordMark: passwordMark(user),
      expiresAt: new Date(now.getTime() + RESET_MINUTES * 60_000),
    });
    await recordAuditEvent({
      req,
      tx,
      procedure: "Access & Identity",
      action: "PASSWORD_RESET_REQUESTED",
      entityType: "user",
      entityId: user.id,
      summary: `A password reset link was requested for ${user.email}.`,
    });
    return { user, token };
  });
}

/** Spend the token once. False covers every unusable case alike. */
export async function redeemResetToken(req: Request, token: string, password: string): Promise<boolean> {
  return db.transaction(async (tx) => {
    await lockAccounts(tx);
    const [row] = await tx.select().from(tokens).where(and(eq(tokens.tokenHash, digest(token)), isNull(tokens.usedAt))).for("update");
    if (!row || row.expiresAt <= new Date() || row.generation !== sessionGeneration()) return false;
    const [user] = await tx.select().from(orgUsersTable).where(eq(orgUsersTable.id, row.userId)).for("update");
    if (!user || user.status !== "active") return false;
    // An administrator's change, or any password change, voids earlier links.
    if (user.securityRevision !== row.securityRevision || passwordMark(user) !== row.passwordMark) return false;
    await requireNetwork(req, user.role, tx);
    await tx
      .update(orgUsersTable)
      .set({ passwordHash: await hashPassword(password), mustChangePassword: false, failedLoginAttempts: 0, lockedUntil: null, updatedAt: new Date() })
      .where(eq(orgUsersTable.id, user.id));
    await tx.update(tokens).set({ usedAt: new Date() }).where(eq(tokens.tokenHash, row.tokenHash));
    await revokeAllUserSessions(user.id, tx);
    await recordAuditEvent({
      req,
      tx,
      actor: user,
      procedure: "Access & Identity",
      action: "PASSWORD_RESET_BY_EMAIL",
      entityType: "user",
      entityId: user.id,
      summary: `Reset the password of ${user.email} from an emailed link and ended all sessions.`,
    });
    return true;
  });
}

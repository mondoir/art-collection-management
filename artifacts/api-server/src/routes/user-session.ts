import {capacity} from "../lib/runtime-capacity";
import {lockAccounts,unlocked} from "../lib/admin-continuity";
import { Router, type IRouter } from "express";
import { and, eq, gt, isNull } from "drizzle-orm";
import { db, orgUsersTable, userSessionsTable } from "@workspace/db";
import { SwitchOperatorBody } from "@workspace/api-zod";
import { formatUser } from "./user-response";
import {
  createUserSession,
  getPermissionsForRole,
  hashPassword,
  requireAuth,
  requireCsrf,
  revokeAllUserSessions,
  endCurrentSession,
  sendSessionCookies,
  verifyPassword,
} from "../lib/auth";
import { recordAuditEvent } from "../lib/audit";
import { recordFailedCredential } from "../lib/credential-failures";
import { confirmOperatorPassword } from "../lib/account-changes";
import { hasRecentPassword } from "../lib/recent-password";
export const sessionRouter: IRouter = Router();
const ChangePasswordBody = {
  safeParse(
    input: unknown,
  ): { success: true; data: { currentPassword: string; newPassword: string } } | { success: false } {
    const b = (input ?? {}) as Record<string, unknown>;
    if (
      typeof b["currentPassword"] === "string" &&
      b["currentPassword"].length >= 1 &&
      b["currentPassword"].length <= 200 &&
      typeof b["newPassword"] === "string" &&
      b["newPassword"].length >= 12 &&
      b["newPassword"].length <= 200
    ) {
      return {
        success: true,
        data: { currentPassword: b["currentPassword"], newPassword: b["newPassword"] },
      };
    }
    return { success: false };
  },
};

sessionRouter.post("/auth/logout", requireAuth, requireCsrf, async (req, res, next) => {
  try {
    const { auditDeferred } = await endCurrentSession(req, res);
    res.json({ signedOut: true, ...(auditDeferred ? { auditDeferred } : {}) });
  } catch (err) {
    next(err);
  }
});

sessionRouter.post("/auth/change-password", requireAuth, requireCsrf, capacity("credentials"), async (req, res, next) => {
  try {
    const parsed = ChangePasswordBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: "New password must be at least 12 characters.",
        code: "VALIDATION_ERROR",
      });
      return;
    }

    const op = req.operator!.user;
    const currentSessionId = req.operator!.sessionId;

    // MCM-075-04: Re-verify active status, current session validity, AND currentPassword against the
    // locked org_users row INSIDE ONE FOR UPDATE transaction so an interleaved admin reset, disable,
    // or simultaneous self-password change cannot be bypassed by a stale pre-lock credential check.
    const changeResult = await db.transaction(async (tx) => {
      await lockAccounts(tx);
      const [lockedRow] = await tx
        .select()
        .from(orgUsersTable)
        .where(eq(orgUsersTable.id, op.id))
        .for("update");

      const txNow = new Date();
      if (!lockedRow || !unlocked(lockedRow) || lockedRow.status !== "active") {
        return { ok: false as const, status: 401, code: "ACCOUNT_INACTIVE", error: "Account is no longer active." };
      }

      const [activeSession] = await tx
        .select({ id: userSessionsTable.id })
        .from(userSessionsTable)
        .where(
          and(
            eq(userSessionsTable.id, currentSessionId),
            eq(userSessionsTable.userId, op.id),
            isNull(userSessionsTable.revokedAt),
            gt(userSessionsTable.expiresAt, txNow),
          ),
        )
        .limit(1);

      if (!activeSession) {
        return { ok: false as const, status: 401, code: "SESSION_REVOKED", error: "Session has been invalidated. Sign in again." };
      }

      if (!await verifyPassword(parsed.data.currentPassword, lockedRow.passwordHash)) {
        return { ok: false as const, status: 401, code: "INVALID_CREDENTIALS", error: "Current password is incorrect." };
      }

      if (parsed.data.currentPassword === parsed.data.newPassword) {
        return { ok: false as const, status: 400, code: "PASSWORD_UNCHANGED", error: "Choose a different password." };
      }
      await tx
        .update(orgUsersTable)
        .set({
          passwordHash: await hashPassword(parsed.data.newPassword),
          mustChangePassword: false,
          updatedAt: txNow,
        })
        .where(eq(orgUsersTable.id, op.id));

      await revokeAllUserSessions(op.id, tx);
      const session = await createUserSession(req, lockedRow, tx);

      await recordAuditEvent({
        req,
        tx,
        procedure: "Access & Identity",
        action: "CHANGE_PASSWORD",
        entityType: "user",
        entityId: op.id,
        summary: `Rotated password and invalidated prior sessions for ${lockedRow.email}.`,
      });

      return { ok: true as const, session };
    });

    // Counted once the transaction has released the account row.
    if (!changeResult.ok && changeResult.code === "INVALID_CREDENTIALS") await recordFailedCredential(req, op.id);

    if (!changeResult.ok) {
      res.status(changeResult.status).json({ error: changeResult.error, code: changeResult.code });
      return;
    }

    sendSessionCookies(res, changeResult.session);
    res.json({ updated: true, csrfToken: changeResult.session.csrfToken });
  } catch (err) {
    next(err);
  }
});

// Dev-only operator switch (strictly disabled in production and off by default unless opted in)
sessionRouter.post("/auth/switch", async (req, res, next) => {
  try {
    if (
      process.env["NODE_ENV"] === "production" ||
      process.env["ALLOW_DEV_OPERATOR_SWITCH"] !== "true"
    ) {
      res.status(403).json({
        error: "Operator switching is disabled. Sign out and sign in with your own credentials.",
        code: "SWITCH_DISABLED",
      });
      return;
    }

    const parsed = SwitchOperatorBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid credentials." });
      return;
    }

    const email = parsed.data.email.trim().toLowerCase();
    const [target] = await db
      .select()
      .from(orgUsersTable)
      .where(eq(orgUsersTable.email, email))
      .limit(1);

    if (!target || target.status !== "active") {
      res.status(401).json({ error: "Invalid credentials." });
      return;
    }

    const session = await db.transaction((tx) => createUserSession(req, target, tx));
    sendSessionCookies(res, session);

    res.json({
      user: formatUser(target),
      permissions: getPermissionsForRole(target.role),
      csrfToken: session.csrfToken,
    });
  } catch (err) {
    next(err);
  }
});

// Giving the password again, before an action that asks for a recent one.
sessionRouter.get("/auth/confirm-password", requireAuth, async (req, res, next) => {
  try {
    res.json({ recent: await hasRecentPassword(req) });
  } catch (err) {
    next(err);
  }
});

sessionRouter.post("/auth/confirm-password", requireAuth, requireCsrf, capacity("credentials"), async (req, res, next) => {
  try {
    await confirmOperatorPassword(req);
    await db.update(userSessionsTable).set({ confirmedAt: new Date() }).where(eq(userSessionsTable.id, req.operator!.sessionId));
    res.json({ recent: true });
  } catch (err) {
    next(err);
  }
});

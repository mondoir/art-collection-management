import {capacity} from "../lib/runtime-capacity";
import {lockManager,requireAlternate,unlocked} from "../lib/admin-continuity";
import crypto from "node:crypto";
import { Router, type IRouter, type Response, type NextFunction } from "express";
import { asc, eq, or, ilike } from "drizzle-orm";
import { db, orgUsersTable } from "@workspace/db";
import { hashPassword, requirePermission, revokeAllUserSessions } from "../lib/auth";
import { recordAuditEvent } from "../lib/audit";
import { confirmOperatorPassword, requireRevision } from "../lib/account-changes";
import { reconcileSignOutAudits } from "../lib/sessions";
export {authPublicRouter,getActiveSetupToken,initFirstBootSetupToken} from "./user-login";
import { formatUser } from "./user-response";
import {
  CreateOrgUserBody,
  UpdateOrgUserBody,
  UpdateOrgUserParams,
  DeleteOrgUserParams,
} from "@workspace/api-zod";
import { pageWindow, pageHeaders } from "../lib/page-window";
export const usersAdminRouter: IRouter = Router();

const CreateUserWithPasswordBody = {
  safeParse(input: unknown) {
    const base = CreateOrgUserBody.safeParse(input);
    if (!base.success) return { success: false as const };
    const b = (input ?? {}) as Record<string, unknown>;
    let password: string | undefined;
    if (b["password"] !== undefined && b["password"] !== "") {
      if (typeof b["password"] !== "string" || b["password"].length < 12 || b["password"].length > 200) {
        return { success: false as const };
      }
      password = b["password"];
    }
    return { success: true as const, data: { ...base.data, password } };
  },
};

const accountState = (u: typeof orgUsersTable.$inferSelect) => ({
  role: u.role,
  status: u.status,
  fullName: u.fullName,
  department: u.department,
});

function accountError(err: unknown, res: Response, next: NextFunction) {
  const e = err as { statusCode?: number; code?: string; message?: string };
  if (e.statusCode && e.statusCode < 500) {
    res.status(e.statusCode).json({ error: e.message, ...(e.code ? { code: e.code } : {}) });
    return;
  }
  next(err);
}

// --- Protected User Administration Routes ---

// One bounded page of accounts. The total is in X-Total-Count.
usersAdminRouter.get("/users", requirePermission("canManageUsers"), async (req, res, next) => {
  try {
    const { limit, offset } = pageWindow(req, 100, 250);
    const text = typeof req.query["search"] === "string" ? req.query["search"].trim().slice(0, 100) : "";
    const like = `%${text.replace(/[\\%_]/g, "\\$&")}%`;
    const where = text
      ? or(...[orgUsersTable.fullName, orgUsersTable.email, orgUsersTable.role, orgUsersTable.department, orgUsersTable.status].map((column) => ilike(column, like)))
      : undefined;
    const rows = await db.select().from(orgUsersTable).where(where).orderBy(asc(orgUsersTable.id)).limit(limit).offset(offset);
    pageHeaders(res, await db.$count(orgUsersTable, where), offset, rows.length);
    res.json(rows.map(formatUser));
  } catch (err) {
    next(err);
  }
});

usersAdminRouter.post("/users", requirePermission("canManageUsers"), capacity("credentials"), async (req, res, next) => {
  try {
    const parsed = CreateUserWithPasswordBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Please provide full name, email, and role." });
      return;
    }

    const email = parsed.data.email.trim().toLowerCase();

    const [existing] = await db
      .select({ id: orgUsersTable.id })
      .from(orgUsersTable)
      .where(eq(orgUsersTable.email, email))
      .limit(1);

    if (existing) {
      res.status(409).json({
        error: `An account with email ${email} already exists.`,
        code: "DUPLICATE_EMAIL",
      });
      return;
    }

    const tempPassword = parsed.data.password || `MCM-${crypto.randomBytes(9).toString("base64url")}`;
    const generatedTemp = !parsed.data.password;
    if (parsed.data.role === "super_admin") await confirmOperatorPassword(req);

    const created = await db.transaction(async (tx) => {
      await lockManager(tx,req.operator!);
      const [row] = await tx
        .insert(orgUsersTable)
        .values({
          email,
          fullName: parsed.data.fullName.trim(),
          role: parsed.data.role,
          department: parsed.data.department?.trim() || null,
          status: "active",
          passwordHash: await hashPassword(tempPassword),
          // Somebody else chose or saw this password. Its owner must replace it.
          mustChangePassword: true,
        })
        .returning();

      await recordAuditEvent({
        req,
        tx,
        procedure: "Access & Identity",
        action: "CREATE_USER",
        entityType: "user",
        entityId: row!.id,
        summary: `Created ${row!.role} account for ${row!.fullName} (${row!.email}).`,
        details: { email: row!.email, role: row!.role, department: row!.department },
      });

      return row!;
    });

    res.status(201).json({
      ...formatUser(created),
      ...(generatedTemp ? { temporaryPassword: tempPassword } : {}),
    });
  } catch (err) {
    accountError(err, res, next);
  }
});

usersAdminRouter.patch("/users/:id", requirePermission("canManageUsers"), async (req, res, next) => {
  try {
    const params = UpdateOrgUserParams.safeParse(req.params);
    const body = UpdateOrgUserBody.safeParse(req.body);
    if (!params.success || !body.success) {
      res.status(400).json({ error: "Invalid user update payload." });
      return;
    }

    // Role and status changes are sensitive. Profile edits are not.
    const { expectedRevision: _revision, currentPassword: _password, ...changes } = body.data;
    const sensitive = body.data.role !== undefined || body.data.status !== undefined;
    if (sensitive) await confirmOperatorPassword(req);

    // FRESH-11: Acquire shared transaction-scoped advisory lock across all admin account transitions
    // so two concurrent PATCH/DELETE requests targeting separate admins cannot leave zero viable super_admins.
    const updated = await db.transaction(async (tx) => {
      await lockManager(tx,req.operator!);

      const [target] = await tx
        .select()
        .from(orgUsersTable)
        .where(eq(orgUsersTable.id, params.data.id))
        .for("update");

      if (!target) {
        throw Object.assign(new Error("User not found."), { statusCode: 404 });
      }

      if (sensitive) requireRevision(req, target);
      const nextRole = body.data.role ?? target.role;
      const nextStatus = body.data.status ?? target.status;
      if (
        target.role === "super_admin" &&
        target.status === "active" &&
        (nextRole !== "super_admin" || nextStatus !== "active")
      ) {
        await requireAlternate(tx,target);
      }

      const [row] = await tx
        .update(orgUsersTable)
        .set({
          ...changes,
          securityRevision: target.securityRevision + (nextRole !== target.role || nextStatus !== target.status ? 1 : 0),
          updatedAt: new Date(),
        })
        .where(eq(orgUsersTable.id, params.data.id))
        .returning();

      // A new role starts with a new sign-in.
      if (nextStatus !== "active" || nextRole !== target.role) {
        await revokeAllUserSessions(target.id, tx);
      }

      await recordAuditEvent({
        req,
        tx,
        procedure: "Access & Identity",
        action: "UPDATE_USER",
        entityType: "user",
        entityId: row!.id,
        summary: `Updated account ${row!.email} (role: ${row!.role}, status: ${row!.status}).`,
        details: { from: accountState(target), to: accountState(row!) },
      });

      return row!;
    });

    res.json(formatUser(updated));
  } catch (err) {
    accountError(err, res, next);
  }
});

usersAdminRouter.post("/users/:id/reset-password", requirePermission("canManageUsers"), capacity("credentials"), async (req, res, next) => {
  try {
    const params = DeleteOrgUserParams.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({ error: "Invalid user ID." });
      return;
    }

    await confirmOperatorPassword(req);
    const tempPassword = `MCM-${crypto.randomBytes(9).toString("base64url")}`;
    const target=await db.transaction(async (tx) => {
      await lockManager(tx,req.operator!);
      const [target]=await tx.select().from(orgUsersTable).where(eq(orgUsersTable.id,params.data.id)).for('update');
      if(!target)throw Object.assign(Error('User not found.'),{statusCode:404,code:'NOT_FOUND'});
      requireRevision(req,target);
      await requireAlternate(tx,target);
      if(!unlocked(target))throw Object.assign(Error('Wait for the lockout to expire.'),{statusCode:409,code:'ACCOUNT_LOCKED'});
      await tx
        .update(orgUsersTable)
        .set({
          passwordHash: await hashPassword(tempPassword),
          mustChangePassword: true,
          securityRevision: target.securityRevision + 1,
          failedLoginAttempts: 0,
          lockedUntil: null,
          updatedAt: new Date(),
        })
        .where(eq(orgUsersTable.id, target.id));

      // MCM-074-05: Revoke all active sessions inside the same FOR UPDATE transaction as the credential reset
      await revokeAllUserSessions(target.id, tx);

      await recordAuditEvent({
        req,
        tx,
        procedure: "Access & Identity",
        action: "ADMIN_RESET_PASSWORD",
        entityType: "user",
        entityId: target.id,
        summary: `Issued one-time password reset for ${target.fullName} (${target.email}) and revoked active sessions.`,
      });
      return target;
    });

    res.json({
      id: target.id,
      email: target.email,
      fullName: target.fullName,
      mustChangePassword: true,
      temporaryPassword: tempPassword,
    });
  } catch (err) {
    accountError(err, res, next);
  }
});

usersAdminRouter.delete("/users/:id", requirePermission("canManageUsers"), async (req, res, next) => {
  try {
    const params = DeleteOrgUserParams.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({ error: "Invalid user ID." });
      return;
    }

    if (req.operator?.user.id === params.data.id) {
      res.status(400).json({ error: "You cannot delete your own active account." });
      return;
    }

    await confirmOperatorPassword(req);
    // FRESH-11: Acquire shared transaction-scoped advisory lock (8842102, same as bootstrap & PATCH /users)
    const deletedId = await db.transaction(async (tx) => {
      await lockManager(tx,req.operator!);

      const [target] = await tx
        .select()
        .from(orgUsersTable)
        .where(eq(orgUsersTable.id, params.data.id))
        .for("update");

      if (!target) {
        throw Object.assign(new Error("User not found."), { statusCode: 404 });
      }

      requireRevision(req, target);
      if (target.role === "super_admin" && target.status === "active") {
        await requireAlternate(tx,target);
      }

      await revokeAllUserSessions(target.id, tx);
      // Deleting the account removes its sessions and any entry still owed for them.
      await reconcileSignOutAudits(tx);
      await tx.delete(orgUsersTable).where(eq(orgUsersTable.id, params.data.id));

      await recordAuditEvent({
        req,
        tx,
        procedure: "Access & Identity",
        action: "DELETE_USER",
        entityType: "user",
        entityId: target.id,
        summary: `Removed user account ${target.fullName} (${target.email}).`,
      });
      return target.id;
    });

    res.json({ deleted: true, id: deletedId });
  } catch (err) {
    accountError(err, res, next);
  }
});

export default usersAdminRouter;

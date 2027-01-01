import {deadline,isLive,renewDue,revokeCutoffAt} from "./session-clock";
import {limitsFor,sessionPolicy} from "./session-policy";
import {hashSessionToken,reconcileSignOutAudits,SESSION_COOKIE_NAME} from "./sessions";
import {logger} from "./logger";
import {deriveKey} from "./derive-key";
import { PASSWORD_COST, PASSWORD_PREFIX, STORED_PASSWORD } from "./credential-format";
import {ROLE_PERMISSIONS,type RoleName,type RolePermissions} from "../../../../lib/role-permissions.mjs";
import crypto from "node:crypto";
import type { Request, Response, NextFunction } from "express";
import { and, eq, gt, isNotNull, isNull, lt, or } from "drizzle-orm";
import {
  db,
  sessionGeneration,
  orgUsersTable,
  userSessionsTable,
  type OrgUserRow,
} from "@workspace/db";

export type { RoleName, RolePermissions };

/** An unknown role may only read. */
export function getPermissionsForRole(role: string): RolePermissions {
  return Object.hasOwn(ROLE_PERMISSIONS, role)
    ? ROLE_PERMISSIONS[role as RoleName]
    : ROLE_PERMISSIONS.viewer;
}

export * from "./sessions";


export function assertRequiredRuntimeSecrets(): void {
  const secret = process.env["SESSION_SECRET"];
  if (process.env["NODE_ENV"] === "production" && (!secret || secret.trim().length < 24)) {
    throw new Error(
      "SESSION_SECRET environment variable must be set to at least 24 characters in production.",
    );
  }
}

/**
 * Offline-capable password hashing using Node.js built-in scrypt (zero network or external dependencies).
 * The stored form is described in credential-format.ts.
 */
export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = (await deriveKey(password, salt, 64, PASSWORD_COST)).toString("hex");
  return `${PASSWORD_PREFIX}${salt}$${derived}`;
}

export async function verifyPassword(password: string, storedHash: string | null | undefined): Promise<boolean> {
  const current = !!storedHash && STORED_PASSWORD.test(storedHash) && storedHash.startsWith(PASSWORD_PREFIX);
  // The same work for an old, an unusable or a missing password as for a current
  // one, so that accounts cannot be told apart by how long a refusal takes.
  if (!current) await deriveKey(password, "0".repeat(32), 64, PASSWORD_COST);
  if (!storedHash || !STORED_PASSWORD.test(storedHash)) return false;
  const [salt, expectedHex] = storedHash.split("$").slice(-2) as [string, string];
  const derived = await deriveKey(password, salt, 64, current ? PASSWORD_COST : undefined);
  return crypto.timingSafeEqual(derived, Buffer.from(expectedHex, "hex"));
}

export interface RequestOperator {
  user: OrgUserRow;
  permissions: RolePermissions;
  sessionId: string;
  csrfToken: string;
}

declare global {
  namespace Express {
    interface Request {
      operator?: RequestOperator;
    }
  }
}

/**
 * Attaches req.operator strictly from a valid, non-revoked, non-expired server-side session.
 * Never falls back to any default user or Super Admin.
 */
let lastSessionPruneMs = 0;
const SESSION_PRUNE_INTERVAL_MS = 60 * 60 * 1000;

export async function attachOperator(
  req: Request,
  _res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const now = new Date();

    // FRESH-23: Periodically prune expired/revoked sessions so user_sessions does not grow unbounded
    if (now.getTime() - lastSessionPruneMs > SESSION_PRUNE_INTERVAL_MS) {
      lastSessionPruneMs = now.getTime();
      const revokeCutoff = revokeCutoffAt(now);
      // Still impaired audit storage must not stop requests. The sessions stay marked.
      await reconcileSignOutAudits().catch((err) => logger.error({ err }, "Sign-out audit entries are still pending"));
      await db.delete(userSessionsTable)
        .where(
          and(isNull(userSessionsTable.signOutAuditPendingAt), or(
            lt(userSessionsTable.expiresAt, now),
            and(isNotNull(userSessionsTable.revokedAt), lt(userSessionsTable.revokedAt, revokeCutoff)),
          )),
        );
    }

    const rawToken = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
    if (!rawToken || typeof rawToken !== 'string' || rawToken.length<32){next();return}
    const sessionId=hashSessionToken(rawToken);
    const [session] = await db
      .select()
      .from(userSessionsTable)
      .where(
        and(
          eq(userSessionsTable.id, sessionId),
          eq(userSessionsTable.generation, sessionGeneration()),
          isNull(userSessionsTable.revokedAt),
          gt(userSessionsTable.expiresAt, now),
        ),
      )
      .limit(1);

    if (!session) {
      next();
      return;
    }

    const [user] = await db
      .select()
      .from(orgUsersTable)
      .where(eq(orgUsersTable.id, session.userId))
      .limit(1);

    if (!user || user.status !== "active") {
      next();
      return;
    }

    const limits = limitsFor(await sessionPolicy(), user.role);
    if (!isLive(session, limits, now)) {
      next();
      return;
    }
    // Reading does not prove anybody is there. Changes do, and so does the
    // presence signal, which the browser sends only after real input.
    if (!["GET", "HEAD", "OPTIONS"].includes(req.method.toUpperCase()) && renewDue(session, now)) {
      await db
        .update(userSessionsTable)
        .set({ lastSeenAt: now, expiresAt: deadline(session.createdAt, now, limits) })
        .where(and(eq(userSessionsTable.id,session.id),isNull(userSessionsTable.revokedAt),gt(userSessionsTable.expiresAt,now)));
    }

    req.operator = {
      user,
      permissions: getPermissionsForRole(user.role),
      sessionId: session.id,
      csrfToken: session.csrfToken,
    };

    next();
  } catch (err) {
    next(err);
  }
}

// The original session can be reset, revoked or demoted as older requests drain.
export async function canStillRestore(operator?:RequestOperator){
  if (!operator) return false;
  const [current] = await db.select({role:orgUsersTable.role})
    .from(userSessionsTable).innerJoin(orgUsersTable,eq(orgUsersTable.id,userSessionsTable.userId))
    .where(and(
      eq(userSessionsTable.id,operator.sessionId),
      eq(userSessionsTable.generation,sessionGeneration()),
      eq(userSessionsTable.csrfToken,operator.csrfToken),
      isNull(userSessionsTable.revokedAt),gt(userSessionsTable.expiresAt,new Date()),
      eq(orgUsersTable.id,operator.user.id),eq(orgUsersTable.status,"active"),
      eq(orgUsersTable.mustChangePassword,false),
    )).limit(1);
  return !!current && getPermissionsForRole(current.role).canManageSettings;
}

export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  if (!req.operator) {
    res.status(401).json({ error: "Authentication required.", code: "UNAUTHENTICATED" });
    return;
  }
  next();
}

export function requireCsrf(req: Request, res: Response, next: NextFunction): void {
  const method = req.method.toUpperCase();
  if (method === "GET" || method === "HEAD" || method === "OPTIONS") {
    next();
    return;
  }
  if (!req.operator) {
    next();
    return;
  }
  const provided = (req.headers["x-csrf-token"] as string | undefined) || "";
  const expected = req.operator.csrfToken;
  if (
    !provided ||
    provided.length !== expected.length ||
    !crypto.timingSafeEqual(Buffer.from(provided), Buffer.from(expected))
  ) {
    res.status(403).json({ error: "Invalid or missing CSRF token.", code: "INVALID_CSRF" });
    return;
  }
  next();
}

export function requirePermission(perm: keyof RolePermissions) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const op = req.operator;
    if (!op) {
      res.status(401).json({ error: "Authentication required.", code: "UNAUTHENTICATED" });
      return;
    }
    if (!op.permissions[perm]) {
      res.status(403).json({
        error: `Access denied for role "${op.user.role}". This action requires ${perm.replace(/^can/, "")} permission.`,
        code: "FORBIDDEN",
      });
      return;
    }
    next();
  };
}

/**
 * Enforces mustChangePassword on all protected routes until the user updates their temporary password (N12).
 */
export function requirePasswordCurrent(req: Request, res: Response, next: NextFunction): void {
  if (req.operator?.user.mustChangePassword) {
    res.setHeader("Cache-Control", "no-store");
    res.status(403).json({
      error: "You must change your temporary password before accessing the collection.",
      code: "PASSWORD_CHANGE_REQUIRED",
    });
    return;
  }
  next();
}

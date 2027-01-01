import {capacity} from "../lib/runtime-capacity";
import {initialized,lockAccounts,EMAIL_RE} from "../lib/admin-continuity";
import {ensureOrganisation} from "../lib/organisation-currency";
import crypto from "node:crypto";
import { Router, type IRouter } from "express";
import { eq } from "drizzle-orm";
import { db, orgUsersTable, orgSettingsTable,maintenanceTable,sessionGeneration } from "@workspace/db";
import { SessionLimitReached,createUserSession,sendSessionCookies,getPermissionsForRole, hashPassword, verifyPassword } from "../lib/auth";
import { recordFailedCredential } from "../lib/credential-failures";
import { sessionRouter } from "./user-session";
import { NetworkDenied } from "../lib/network-policy";
import { resolveMail } from "../lib/integration-store";
import { formatUser } from "./user-response";
import { logger } from "../lib/logger";
import { recordAuditEvent } from "../lib/audit";
import { getCustomLanguageCodeSet, normalizeLanguageCode, resolveDefaultLanguage } from "../lib/i18n";
import { createRateLimiter } from "../lib/rate-limit";
import { needsRehash } from "../lib/credential-format";

export const authPublicRouter: IRouter = Router();
const loginLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 15,
  label: "auth-login",
});

// Precomputed dummy scrypt hash so non-existent email checks take the same CPU time as real lookups
const DUMMY_HASH = hashPassword("mondoir-timing-equalizer-placeholder-2026");

// One-time setup token for fresh first-boot bootstrap so anonymous internet visitors cannot hijack setup (N6/R2)
let generatedSetupToken: string | null = null;
export function getActiveSetupToken(): string {
  const configured = process.env["MONDOIR_CM_SETUP_TOKEN"]?.trim();
  if (configured) return configured;
  if (!generatedSetupToken) {
    generatedSetupToken = crypto.randomBytes(24).toString("hex");
    logger.warn(
      { setupToken: generatedSetupToken },
      "First-boot Super Admin setup token generated (check docker compose logs and enter this token on the setup screen)",
    );
  }
  return generatedSetupToken;
}

export async function initFirstBootSetupToken(): Promise<void> {
  if (!(await initialized())) {
    getActiveSetupToken();
  }
}


const LoginBody = {
  safeParse(input: unknown): { success: true; data: { email: string; password: string } } | { success: false } {
    const b = (input ?? {}) as Record<string, unknown>;
    if (
      typeof b["email"] === "string" &&
      EMAIL_RE.test(b["email"].trim()) &&
      typeof b["password"] === "string" &&
      b["password"].length >= 1 &&
      b["password"].length <= 200
    ) {
      return { success: true, data: { email: b["email"].trim(), password: b["password"] } };
    }
    return { success: false };
  },
};

const BootstrapBody = {
  safeParse(
    input: unknown,
  ): { success: true; data: { email: string; fullName: string; password: string } } | { success: false } {
    const b = (input ?? {}) as Record<string, unknown>;
    if (
      typeof b["email"] === "string" &&
      EMAIL_RE.test(b["email"].trim()) &&
      typeof b["fullName"] === "string" &&
      b["fullName"].trim().length >= 2 &&
      b["fullName"].trim().length <= 120 &&
      typeof b["password"] === "string" &&
      b["password"].length >= 12 &&
      b["password"].length <= 200
    ) {
      return {
        success: true,
        data: { email: b["email"].trim(), fullName: b["fullName"].trim(), password: b["password"] },
      };
    }
    return { success: false };
  },
};

authPublicRouter.get("/auth/setup-status", async (_req, res, next) => {
  try {
    const needsBootstrap = !(await initialized());
    const [settingsRow] = await db
      .select({
        language: orgSettingsTable.language,
        translationOverrides: orgSettingsTable.translationOverrides,
      })
      .from(orgSettingsTable)
      .limit(1);
    const customLangCodes = getCustomLanguageCodeSet(settingsRow?.translationOverrides);
    const defaultLanguage = settingsRow?.language
      ? normalizeLanguageCode(settingsRow.language, customLangCodes)
      : resolveDefaultLanguage();
    res.json({
      needsBootstrap,
      defaultLanguage,
      recoveryAvailable: Boolean((await resolveMail()).config),
      devQuickLoginAvailable:
        process.env["NODE_ENV"] !== "production" &&
        process.env["ALLOW_DEV_OPERATOR_SWITCH"] === "true",
    });
  } catch (err) {
    next(err);
  }
});

authPublicRouter.post("/auth/bootstrap", loginLimiter, capacity("credentials"), async (req, res, next) => {
  try {
    const parsed = BootstrapBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: "Provide a valid email, full name, and a password of at least 12 characters.",
        code: "VALIDATION_ERROR",
      });
      return;
    }

    // Require one-time setup token in production (N6)
    const suppliedToken =
      typeof (req.body as Record<string, unknown>)["setupToken"] === "string"
        ? String((req.body as Record<string, unknown>)["setupToken"]).trim()
        : (req.headers["x-setup-token"] as string | undefined)?.trim() || "";
    // Do not issue a fresh token for a closed installation. Validate known tokens before the locked decision.
    const expectedToken = process.env["MONDOIR_CM_SETUP_TOKEN"]?.trim() || generatedSetupToken ||
      (!(await initialized()) ? getActiveSetupToken() : null);
    const tokenOk = expectedToken !== null &&
      suppliedToken.length > 0 &&
      crypto.timingSafeEqual(
        crypto.createHash("sha256").update(suppliedToken).digest(),
        crypto.createHash("sha256").update(expectedToken).digest(),
      );
    if (!tokenOk) {
      res.status(403).json({
        error:
          "Valid one-time setup token is required to initialize the Super Admin account. Check the installer output or run `docker compose logs collection-manager` to retrieve it.",
        code: "INVALID_SETUP_TOKEN",
      });
      return;
    }

    const email = parsed.data.email.trim().toLowerCase();

    // Atomic check-and-insert/upgrade under a transaction-scoped PostgreSQL advisory lock (N6/S3)
    const created = await db.transaction(async (tx) => {
      await lockAccounts(tx);
      if(await initialized(tx))return null;
      await tx.update(maintenanceTable).set({bootstrapClosed:true}).where(eq(maintenanceTable.id,1));
      await ensureOrganisation(tx,true);
      const [row] = await tx
        .insert(orgUsersTable)
        .values({
          email,
          fullName: parsed.data.fullName.trim(),
          role: "super_admin",
          department: "Administration",
          status: "active",
          passwordHash: await hashPassword(parsed.data.password),
          mustChangePassword: false,
          lastLoginAt: new Date(),
        })
        .returning();

      if (row) {
        await recordAuditEvent({
          req,
          tx,
          procedure: "Access & Identity",
          action: "BOOTSTRAP_SUPER_ADMIN",
          entityType: "user",
          entityId: row.id,
          actorName: row.fullName,
          summary: `Completed initial offline Super Admin setup for ${row.email}.`,
        });
      }
      return row ? { user: row, session: await createUserSession(req, row, tx) } : null;
    });

    if (!created) {
      res.status(409).json({
        error: "Initial administrator setup has already been completed.",
        code: "ALREADY_INITIALIZED",
      });
      return;
    }

    generatedSetupToken = null;
    sendSessionCookies(res, created.session);

    res.status(201).json({
      user: formatUser(created.user),
      permissions: getPermissionsForRole(created.user.role),
      csrfToken: created.session.csrfToken,
    });
  } catch (err) {
    next(err);
  }
});

authPublicRouter.get("/auth/me", (req, res) => {
  if (!req.operator) {
    res.status(401).json({ error: "Authentication required.", code: "UNAUTHENTICATED" });
    return;
  }
  res.json({
    user: formatUser(req.operator.user),
    permissions: req.operator.permissions,
    csrfToken: req.operator.csrfToken,
    // Which collection this page shows, and the name its unsaved work is kept under.
    collectionGeneration: sessionGeneration(),
    draftScope: `${req.operator.user.identity}.${sessionGeneration()}`,
  });
});

authPublicRouter.post("/auth/login", loginLimiter, capacity("credentials"), async (req, res, next) => {
  try {
    const parsed = LoginBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid email or password.", code: "INVALID_CREDENTIALS" });
      return;
    }

    const email = parsed.data.email.trim().toLowerCase();
    const [target] = await db
      .select()
      .from(orgUsersTable)
      .where(eq(orgUsersTable.email, email))
      .limit(1);

    // Always run scrypt even when user does not exist to eliminate timing enumeration
    if (!target) {
      await verifyPassword(parsed.data.password, await DUMMY_HASH);
      res.status(401).json({ error: "Invalid email or password.", code: "INVALID_CREDENTIALS" });
      return;
    }

    const now = new Date();
    if (target.lockedUntil && target.lockedUntil > now) {
      await verifyPassword(parsed.data.password, await DUMMY_HASH);
      await recordAuditEvent({
        req,
        procedure: "Access & Identity",
        action: "LOGIN_LOCKED",
        entityType: "user",
        entityId: target.id,
        summary: `Rejected login attempt on locked account ${target.email}.`,
      });
      res.status(401).json({ error: "Invalid email or password.", code: "INVALID_CREDENTIALS" });
      return;
    }

    const passwordOk = await verifyPassword(parsed.data.password, target.passwordHash);
    if (!passwordOk || target.status !== "active") {
      await recordFailedCredential(req, target.id);

      res.status(401).json({ error: "Invalid email or password.", code: "INVALID_CREDENTIALS" });
      return;
    }

    // MCM-073-09 & MCM-074-05: Re-verify active status, lock state, and credential revision AND insert
    // the new session inside ONE FOR UPDATE transaction so a concurrent password reset or disable
    // cannot interleave session revocation before session insertion.
    // A password stored with the earlier, weaker settings is stored again now that it is known.
    const rehashed = needsRehash(target.passwordHash) ? await hashPassword(parsed.data.password) : null;
    const signInResult = await db.transaction(async (tx) => {
      await lockAccounts(tx);
      const [lockedRow] = await tx
        .select()
        .from(orgUsersTable)
        .where(eq(orgUsersTable.id, target.id))
        .for("update");
      const txNow = new Date();
      if (
        !lockedRow ||
        lockedRow.status !== "active" ||
        lockedRow.passwordHash !== target.passwordHash ||
        (lockedRow.lockedUntil && lockedRow.lockedUntil > txNow)
      ) {
        return null;
      }
      const [updated] = await tx
        .update(orgUsersTable)
        .set({
          failedLoginAttempts: 0,
          lockedUntil: null,
          lastLoginAt: txNow,
          ...(rehashed ? { passwordHash: rehashed } : {}),
          updatedAt: txNow,
        })
        .where(eq(orgUsersTable.id, lockedRow.id))
        .returning();
      const userRow = updated ?? lockedRow;
      const session = await createUserSession(req, userRow, tx);
      // Part of the same transaction: no session exists without its audit entry.
      await recordAuditEvent({
        req,
        tx,
        actor: userRow,
        procedure: "Access & Identity",
        action: "OPERATOR_SIGN_IN",
        entityType: "user",
        entityId: userRow.id,
        summary: `Signed in as ${userRow.fullName} (${userRow.email}, role: ${userRow.role}).`,
      });
      return { userRow, session };
    });

    if (!signInResult) {
      res.status(401).json({ error: "Invalid email or password.", code: "INVALID_CREDENTIALS" });
      return;
    }

    const { userRow, session } = signInResult;
    sendSessionCookies(res, session);
    res.json({
      user: formatUser(userRow),
      permissions: getPermissionsForRole(userRow.role),
      csrfToken: session.csrfToken,
    });
  } catch (err) {
    // Reached only with a correct password, so saying why reveals nothing to others.
    if (err instanceof SessionLimitReached || err instanceof NetworkDenied) {
      await recordAuditEvent({
        req,
        procedure: "Access & Identity",
        action: "LOGIN_REFUSED",
        entityType: "user",
        summary: `Refused sign-in for ${String(req.body?.email).slice(0, 200)}: ${err.code}.`,
      }).catch((error) => logger.error({ err: error }, "A refused sign-in could not be audited"));
      res.status(err.statusCode).json({ error: err.message, code: err.code });
      return;
    }
    next(err);
  }
});

authPublicRouter.use(sessionRouter);

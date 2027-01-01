import crypto from "node:crypto";
import { Router, type IRouter, type Request, type Response, type NextFunction } from "express";
import { desc, eq, sql } from "drizzle-orm";
import { db, apiKeysTable } from "@workspace/db";
import { CreateApiKeyBody, RevokeApiKeyParams } from "@workspace/api-zod";
import { requirePermission } from "../lib/auth";
import { recordAuditEvent } from "../lib/audit";
import { createRateLimiter } from "../lib/rate-limit";
import { isCalendarDate } from "../lib/calendar-date";
import { requireRecentPassword } from "../lib/recent-password";

export const publishingAdminRouter: IRouter = Router();


export const publicApiLimiter = createRateLimiter({ windowMs: 60 * 1000, max: 120, label: "public-api" });

// Throttle API key usage writes so public reads do not hammer Postgres on every request (M8)
const usageBuffer = new Map<number, { count: number; lastFlushedAt: number }>();
const USAGE_FLUSH_MS = 60 * 1000;

function recordKeyUsageThrottled(keyId: number): void {
  const now = Date.now();
  const entry = usageBuffer.get(keyId);
  if (!entry) {
    usageBuffer.set(keyId, { count: 1, lastFlushedAt: now });
    void db
      .update(apiKeysTable)
      .set({ lastUsedAt: new Date(now), requestCount: sql`${apiKeysTable.requestCount} + 1` })
      .where(eq(apiKeysTable.id, keyId))
      .catch(() => {});
    return;
  }
  entry.count += 1;
  if (now - entry.lastFlushedAt >= USAGE_FLUSH_MS) {
    const delta = entry.count;
    entry.count = 0;
    entry.lastFlushedAt = now;
    void db
      .update(apiKeysTable)
      .set({
        lastUsedAt: new Date(now),
        requestCount: sql`${apiKeysTable.requestCount} + ${delta}`,
      })
      .where(eq(apiKeysTable.id, keyId))
      .catch(() => {});
  }
}

function hashApiKey(rawKey: string): string {
  return crypto.createHash("sha256").update(rawKey).digest("hex");
}

function formatApiKey(k: typeof apiKeysTable.$inferSelect) {
  return {
    id: k.id,
    name: k.name,
    keyPrefix: k.keyPrefix,
    scopes: k.scopes,
    createdByEmail: k.createdByEmail,
    expiresAt: k.expiresAt ? k.expiresAt.toISOString() : null,
    lastUsedAt: k.lastUsedAt ? k.lastUsedAt.toISOString() : null,
    requestCount: k.requestCount,
    isRevoked: k.isRevoked,
    createdAt: k.createdAt.toISOString(),
  };
}

// --- Internal Scoped API Key Management ---
const KEY_SCOPES = ["read:published", "read:artworks", "read:manifest", "read:media", "read:all", "public:read", "*"];

publishingAdminRouter.get("/api-keys", requirePermission("canManageApiKeys"), async (_req, res, next) => {
  try {
    const rows = await db.select().from(apiKeysTable).orderBy(desc(apiKeysTable.createdAt));
    res.json(rows.map(formatApiKey));
  } catch (err) {
    next(err);
  }
});

publishingAdminRouter.post("/api-keys", requirePermission("canManageApiKeys"), requireRecentPassword, async (req, res, next) => {
  try {
    const parsed = CreateApiKeyBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Provide a key name and at least one scope." });
      return;
    }

    // "2027-02-30" parses as March, so check the written day before trusting it.
    const written = typeof req.body?.expiresAt === "string" ? req.body.expiresAt.trim() : "";
    if (written && (!isCalendarDate(written.slice(0, 10)) || Number.isNaN(Date.parse(written)))) {
      res.status(400).json({ error: "expiresAt is not a real calendar date.", code: "INVALID_DATE" });
      return;
    }

    const randomToken = crypto.randomBytes(24).toString("hex");
    const plaintextKey = `mcm_live_${randomToken}`;
    const keyPrefix = plaintextKey.slice(0, 18);
    const keyHash = hashApiKey(plaintextKey);
    if (parsed.data.scopes.split(/[\s,]+/).some((scope) => scope && !KEY_SCOPES.includes(scope.toLowerCase()))) {
      res.status(400).json({ error: "Choose a scope from the list.", code: "VALIDATION_ERROR" });
      return;
    }
    const unknown = parsed.data.scopes.split(/[\s,]+/).filter((scope) => scope && !KEY_SCOPES.includes(scope));
    if (unknown.length) {
      res.status(400).json({ error: "Choose a scope from the list.", code: "VALIDATION_ERROR" });
      return;
    }
    const expiresAt = parsed.data.expiresAt ? new Date(parsed.data.expiresAt) : null;

    const created = await db.transaction(async (tx) => {
      const [row] = await tx
        .insert(apiKeysTable)
        .values({
          name: parsed.data.name.trim(),
          keyPrefix,
          keyHash,
          scopes: parsed.data.scopes.trim(),
          createdByUserId: req.operator?.user.id ?? null,
          createdByEmail: req.operator?.user.email ?? null,
          expiresAt: expiresAt && !Number.isNaN(expiresAt.getTime()) ? expiresAt : null,
          isRevoked: false,
        })
        .returning();

      await recordAuditEvent({
        req,
        tx,
        procedure: "Web Publishing & API",
        action: "CREATE_API_KEY",
        entityType: "api_key",
        entityId: row!.id,
        summary: `Created API key "${row!.name}" (${keyPrefix}...) with scopes: ${row!.scopes}.`,
        details: { name: row!.name, scopes: row!.scopes },
      });

      return row!;
    });

    res.status(201).json({
      ...formatApiKey(created),
      plaintextKey,
    });
  } catch (err) {
    next(err);
  }
});

publishingAdminRouter.delete("/api-keys/:id", requirePermission("canManageApiKeys"), async (req, res, next) => {
  try {
    const params = RevokeApiKeyParams.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({ error: "Invalid API key ID." });
      return;
    }

    const revoked = await db.transaction(async (tx) => {
      const [row] = await tx
        .update(apiKeysTable)
        .set({ isRevoked: true })
        .where(eq(apiKeysTable.id, params.data.id))
        .returning();

      if (!row) return null;

      await recordAuditEvent({
        req,
        tx,
        procedure: "Web Publishing & API",
        action: "REVOKE_API_KEY",
        entityType: "api_key",
        entityId: row.id,
        summary: `Revoked API key "${row.name}" (${row.keyPrefix}...).`,
      });

      return row;
    });

    if (!revoked) {
      res.status(404).json({ error: "API key not found." });
      return;
    }

    res.json({ deleted: true, id: revoked.id });
  } catch (err) {
    next(err);
  }
});

// --- Public Web Publishing REST API (v1) with Scope Enforcement (M8) ---
export function verifyPublicApiKey(requiredScope: string) {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      res.setHeader("Cache-Control","private, no-store");
      const headerKey =
        (req.headers["x-api-key"] as string | undefined) ||
        (req.headers["authorization"]?.startsWith("Bearer ")
          ? req.headers["authorization"].slice(7)
          : undefined);

      if (!headerKey) {
        res.status(401).json({
          error: "Missing API key. Supply X-API-Key or Authorization: Bearer <key>.",
          code: "MISSING_API_KEY",
        });
        return;
      }

      const keyHash = hashApiKey(headerKey.trim());
      const [keyRow] = await db
        .select()
        .from(apiKeysTable)
        .where(eq(apiKeysTable.keyHash, keyHash))
        .limit(1);

      if (!keyRow || keyRow.isRevoked) {
        res.status(401).json({ error: "Invalid or revoked API key.", code: "INVALID_API_KEY" });
        return;
      }

      if (keyRow.expiresAt && keyRow.expiresAt.getTime() < Date.now()) {
        res.status(401).json({ error: "API key has expired.", code: "EXPIRED_API_KEY" });
        return;
      }

      const grantedScopes = keyRow.scopes
        .split(/[,\s]+/)
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean);

      const hasScope =
        grantedScopes.includes("*") ||
        grantedScopes.includes("read:all") ||
        grantedScopes.includes("public:read") ||
        // The scope the application issues, and the database default. It never covers image bytes.
        (grantedScopes.includes("read:published") && ["read:artworks", "read:manifest"].includes(requiredScope)) ||
        grantedScopes.includes(requiredScope.toLowerCase());

      if (!hasScope) {
        res.status(403).json({
          error: `API key lacks required scope "${requiredScope}".`,
          code: "INSUFFICIENT_SCOPE",
        });
        return;
      }

      // R07: Attach verified API key scopes to request so downstream media guards fail closed
      (req as unknown as { apiKeyScopes: string[] }).apiKeyScopes = grantedScopes;
      res.locals.mediaKey=keyRow.id;
      recordKeyUsageThrottled(keyRow.id);
      next();
    } catch (err) {
      next(err);
    }
  };
}

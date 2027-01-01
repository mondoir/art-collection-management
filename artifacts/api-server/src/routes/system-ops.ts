import { latestReleaseUrl } from "../../../../lib/release-identity.mjs";
import registerRouter from "./permanent-register";
import quarantineRouter from "./file-quarantine";
import { POLICY_LOCK,VERIFIED_REPLICA,PENDING_REPLICA } from "../lib/backup-replication";
import { backupKeyConfigured } from "../lib/backup-encryption";
import { captureOffsite } from "../lib/offsite-proof";
import { dedicatedPrefix } from "../lib/provider-retention";
import {availableBackup} from "../lib/backup-publication";
import { Router, type IRouter } from "express";
import { and, desc, eq, sql } from "drizzle-orm";
import {
  db,
  backupSettingsTable,
  backupSnapshotsTable,
} from "@workspace/db";
import { requirePermission, verifyPassword } from "../lib/auth";
import { recordAuditEvent } from "../lib/audit";
import { unlocked } from "../lib/admin-continuity";
import { recordFailedCredential } from "../lib/credential-failures";
import { validateOutboundUrl } from "../lib/ssrf";
import { requireRevision } from "../lib/revision";
import backupStatusRouter from "./backup-status";
import { evaluateBackupHealth } from "../lib/backup-advisor";
import { resolveStorageKeys } from "../lib/integration-store";
import { getOrCreateBackupSettings } from "../lib/backup-engine";
import systemUpdatesRouter from "./system-updates";
import backupArchivesRouter from "./backup-archives";

const router: IRouter = Router();
router.use(systemUpdatesRouter);
router.use(backupArchivesRouter);
router.use(backupStatusRouter);
router.use(quarantineRouter);
router.use(registerRouter);
const ALLOWED_PROVIDERS = new Set(["s3", "r2", "b2", "wasabi"]);

/** The note about the server's keys stays on the server. */
const visible = <T extends { offsiteServerKeys: string | null }>({ offsiteServerKeys: _, ...row }: T) => row;

async function computeBackupHealth() {
  const settings = await getOrCreateBackupSettings();
  const snapshots = await db
    .select({
      createdAt: backupSnapshotsTable.createdAt,
      state: backupSnapshotsTable.replicationState,
      proof: backupSnapshotsTable.replicationProof,
    })
    .from(backupSnapshotsTable)
    .where(availableBackup)
    .orderBy(desc(backupSnapshotsTable.createdAt))
    .limit(1);
  const [countRow] = await db.select({ c: sql<number>`count(*)::int` }).from(backupSnapshotsTable).where(availableBackup);
  const [pending] = await db.select({ count: sql<number>`count(*)::int` }).from(backupSnapshotsTable).where(and(availableBackup,eq(backupSnapshotsTable.replicationState,PENDING_REPLICA)));
  const latest = snapshots[0];
  const offsite = await captureOffsite();
  return {
    settings: { ...visible(settings), pendingReplicas: pending?.count ?? 0 },
    backupHealth: evaluateBackupHealth({
      autoBackupEnabled: settings.autoBackupEnabled,
      offsiteEnabled: settings.offsiteEnabled,
      offsiteEndpoint: settings.offsiteEndpoint,
      defaultS3Endpoint: settings.offsiteProvider === "s3",
      offsiteBucket: settings.offsiteBucket,
      s3CredentialsConfigured: Boolean((await resolveStorageKeys(settings.offsiteEndpoint)).keys),
      encryptionConfigured: await backupKeyConfigured(),
      lastSnapshotAt: latest?.createdAt ?? null,
      lastSnapshotOffsiteSynced: (pending?.count ?? 0)===0 && latest?.state===VERIFIED_REPLICA && !offsite?.problem && latest.proof===offsite?.identity,
      totalSnapshots: countRow?.c ?? 0,
    }),
  };
}

// --- Backup & Update Policy ---
router.get("/system/backups/settings", requirePermission("canManageSettings"), async (_req, res, next) => {
  try {
    const { settings, backupHealth } = await computeBackupHealth();
    res.json({
      ...settings,
      s3CredentialsConfigured: Boolean((await resolveStorageKeys(settings.offsiteEndpoint)).keys),
      encryptionConfigured: await backupKeyConfigured(),
      backupHealth,
    });
  } catch (err) {
    next(err);
  }
});

router.get("/system/backups/health", requirePermission("canManageSettings"), async (_req, res, next) => {
  try {
    const { backupHealth } = await computeBackupHealth();
    res.json(backupHealth);
  } catch (err) {
    next(err);
  }
});

router.patch("/system/backups/settings", requirePermission("canManageSettings"), async (req, res, next) => {
  try {
    const b = (req.body ?? {}) as Record<string, unknown>;
    if (b.updateManifestUrl !== undefined && b.updateManifestUrl !== latestReleaseUrl) {
      res.status(400).json({ error: "The update source is fixed.", code: "INVALID_MANIFEST_URL" });
      return;
    }
    const days=b["offsiteRetentionDays"];
    if (["offsiteEnabled","encryptionEnabled"].some(key=>b[key]!==undefined && typeof b[key]!=="boolean") ||
      (days!==undefined && (typeof days!=="number" || !Number.isInteger(days) || days<1 || days>730)) ||
      (b["offsitePrefix"]!==undefined && typeof b["offsitePrefix"]!=="string")) {
      res.status(400).json({error:"Invalid backup protection settings."});return;
    }
    const existingRow = await getOrCreateBackupSettings();
    // Pre-validate outbound URLs ONLY if supplied and actually changing or enabling off-site
    let validatedEndpoint: string | null | undefined = undefined;
    if (b["offsiteEndpoint"] === null) {
      validatedEndpoint = null;
    } else if (typeof b["offsiteEndpoint"] === "string" && b["offsiteEndpoint"].trim().length > 0) {
      const normalizedRaw = b["offsiteEndpoint"].trim().replace(/\/+$/, "");
      const prevEndpoint = existingRow.offsiteEndpoint?.replace(/\/+$/, "") ?? null;
      if (normalizedRaw !== prevEndpoint || b["offsiteEnabled"] === true) {
        try {
          const validated = await validateOutboundUrl(b["offsiteEndpoint"], "backup");
          validatedEndpoint = validated.url.toString().replace(/\/+$/, "");
        } catch (err) {
          res.status(400).json({
            error: err instanceof Error ? err.message : "Invalid off-site backup endpoint.",
            code: "INVALID_ENDPOINT",
          });
          return;
        }
      } else {
        validatedEndpoint = prevEndpoint;
      }
    }

    const txResult = await db.transaction(async (tx) => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(${POLICY_LOCK})`);
      const [existing] = await tx
        .select()
        .from(backupSettingsTable)
        .where(eq(backupSettingsTable.id, existingRow.id))
        .for("update");
      if (!existing) {
        return { kind: "conflict" as const };
      }

      requireRevision(b, existing.revision);

      const normStr = (v: unknown): string | null =>
        typeof v === "string" ? (v.trim() || null) : null;
      const nextOffsiteEnabled = typeof b["offsiteEnabled"] === "boolean" ? b["offsiteEnabled"] : existing.offsiteEnabled;
      const nextProvider =
        typeof b["offsiteProvider"] === "string" && ALLOWED_PROVIDERS.has(b["offsiteProvider"])
          ? b["offsiteProvider"]
          : existing.offsiteProvider;
      const nextEndpoint = validatedEndpoint !== undefined ? validatedEndpoint : existing.offsiteEndpoint;
      const nextBucket = b["offsiteBucket"] !== undefined ? normStr(b["offsiteBucket"]) : existing.offsiteBucket;
      const nextRegion = typeof b["offsiteRegion"] === "string" && b["offsiteRegion"].trim().length >= 2
        ? b["offsiteRegion"].trim()
        : existing.offsiteRegion;
      const nextPrefix = typeof b["offsitePrefix"] === "string" ? b["offsitePrefix"].trim() : existing.offsitePrefix;

      // R14-03 & R15-03: Require password reauthentication when enabling or modifying off-site target settings (including provider)
      const changingOffsiteTarget =
        nextOffsiteEnabled !== existing.offsiteEnabled ||
        (days!==undefined && days!==existing.offsiteRetentionDays) ||
        nextProvider !== existing.offsiteProvider ||
        (nextEndpoint?.replace(/\/+$/, "") ?? null) !== (existing.offsiteEndpoint?.replace(/\/+$/, "") ?? null) ||
        nextBucket !== (existing.offsiteBucket ?? null) ||
        nextRegion !== existing.offsiteRegion ||
        nextPrefix !== existing.offsitePrefix;

      const disablingEncryption=existing.encryptionEnabled && b["encryptionEnabled"]===false;
      if(nextOffsiteEnabled){
        if(!(b["encryptionEnabled"]??existing.encryptionEnabled)||!nextBucket)return {kind:"invalid" as const};
        try{dedicatedPrefix(nextPrefix)}catch{return {kind:"invalid" as const}}
      }
      if (changingOffsiteTarget || disablingEncryption) {
        const currentPassword = typeof b["currentPassword"] === "string" ? b["currentPassword"] : "";
        if (!unlocked(req.operator!.user) || !await verifyPassword(currentPassword, req.operator?.user.passwordHash)) {
          return { kind: "reauth" as const, wrong: currentPassword !== "" };
        }
      }

      const patch: Partial<typeof backupSettingsTable.$inferInsert> = {};
      if (typeof b["autoBackupEnabled"] === "boolean") patch.autoBackupEnabled = b["autoBackupEnabled"];
      if (typeof b["scheduleHourUtc"] === "number" && Number.isInteger(b["scheduleHourUtc"]) && b["scheduleHourUtc"] >= 0 && b["scheduleHourUtc"] <= 23) {
        patch.scheduleHourUtc = b["scheduleHourUtc"];
      }
      if (typeof b["localRetentionDays"] === "number" && Number.isInteger(b["localRetentionDays"]) && b["localRetentionDays"] >= 1 && b["localRetentionDays"] <= 365) {
        patch.localRetentionDays = b["localRetentionDays"];
      }
      if (typeof b["offsiteEnabled"] === "boolean") patch.offsiteEnabled = b["offsiteEnabled"];
      if (typeof b["offsiteProvider"] === "string" && ALLOWED_PROVIDERS.has(b["offsiteProvider"])) {
        patch.offsiteProvider = b["offsiteProvider"];
      }
      if (validatedEndpoint !== undefined) patch.offsiteEndpoint = validatedEndpoint;
      if (b["offsiteBucket"] === null || typeof b["offsiteBucket"] === "string") {
        patch.offsiteBucket = typeof b["offsiteBucket"] === "string" ? b["offsiteBucket"].trim() : null;
      }
      if (typeof b["offsiteRegion"] === "string" && b["offsiteRegion"].trim().length >= 2) {
        patch.offsiteRegion = b["offsiteRegion"].trim();
      }
      if (typeof b["offsitePrefix"] === "string") patch.offsitePrefix = b["offsitePrefix"].trim();
      if (typeof b["offsiteRetentionDays"] === "number" && Number.isInteger(b["offsiteRetentionDays"]) && b["offsiteRetentionDays"] >= 1 && b["offsiteRetentionDays"] <= 730) {
        patch.offsiteRetentionDays = b["offsiteRetentionDays"];
      }
      if (typeof b["encryptionEnabled"] === "boolean") patch.encryptionEnabled = b["encryptionEnabled"];
      if (b["encryptionKeyHint"] === null || typeof b["encryptionKeyHint"] === "string") patch.encryptionKeyHint = b["encryptionKeyHint"];
      if (typeof b["autoCheckUpdates"] === "boolean") patch.autoCheckUpdates = b["autoCheckUpdates"];

      const [updated] = await tx
        .update(backupSettingsTable)
        .set({ ...patch, updatedAt: new Date() })
        .where(eq(backupSettingsTable.id, existing.id))
        .returning();

      await recordAuditEvent({
        req,
        tx,
        procedure: "Backup & System Operations",
        action: "UPDATE_BACKUP_SETTINGS",
        entityType: "system",
        summary: `Updated backup policy (daily=${updated?.autoBackupEnabled}, offsite=${updated?.offsiteEnabled}, encryption=${updated?.encryptionEnabled}, local retention=${updated?.localRetentionDays}d, remote retention=${updated?.offsiteRetentionDays}d).`,
      });

      return { kind: "ok" as const, updated: updated! };
    });

    if (txResult.kind === "conflict") {
      res.status(409).json({ error: "Backup settings are unavailable. Reload the page.", code: "STALE_REVISION" });
      return;
    }
    if(txResult.kind==="invalid"){
      res.status(400).json({error:"Off-site replication requires encryption, a bucket and a dedicated prefix."});return;
    }
    if (txResult.kind === "reauth") {
      // Counted once the transaction has released its locks.
      if (txResult.wrong) await recordFailedCredential(req, req.operator!.user.id);
      res.status(401).json({
        error: "Please re-enter your current administrator password to change backup protection.",
        code: "REAUTH_REQUIRED",
      });
      return;
    }

    const updated = txResult.updated;

    const { backupHealth, settings: policy } = await computeBackupHealth();
    res.json({
      ...visible(updated),
      pendingReplicas: policy.pendingReplicas,
      s3CredentialsConfigured: Boolean((await resolveStorageKeys(updated.offsiteEndpoint)).keys),
      encryptionConfigured: await backupKeyConfigured(),
      backupHealth,
    });
  } catch (err) {
    next(err);
  }
});

export default router;

import { Router, type IRouter } from "express";
import { and, ilike, or } from "drizzle-orm";
import { db, backupSnapshotsTable as snapshots } from "@workspace/db";
import { requirePermission } from "../lib/auth";
import { recordAuditEvent } from "../lib/audit";
import { availableBackup } from "../lib/backup-publication";
import { getOrCreateBackupSettings } from "../lib/backup-engine";
import { backupStatus, recordOffsiteTest } from "../lib/backup-status";
import { captureOffsite } from "../lib/offsite-proof";
import { createRateLimiter } from "../lib/rate-limit";
import { verifyPassword } from "../lib/auth";
import { db as database } from "@workspace/db";
import { saveRecoveryKey, describeRecoveryKey } from "../lib/recovery-key";
import { IntegrationRefused } from "../lib/integration-input";
import { testOffsiteCopy, type OffsiteTest } from "../lib/offsite-test";
import { listPage } from "../lib/page-window";

const router: IRouter = Router();
const manage = requirePermission("canManageSettings");
const testLimit = createRateLimiter({ label: "off-site test", max: 6, windowMs: 15 * 60_000 });
const keyLimit = createRateLimiter({ label: "recovery key change", max: 6, windowMs: 15 * 60_000 });
let testing = false;

// The key itself is never returned, only whether one is in place.
router.put("/system/backups/recovery-key", manage, keyLimit, async (req, res, next) => {
  try {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const given = body["currentPassword"];
    if (typeof given !== "string" || !(await verifyPassword(given, req.operator?.user.passwordHash))) {
      res.status(403).json({ error: "Enter your own password to confirm this change.", code: "REAUTH_REQUIRED" });
      return;
    }
    await database.transaction(async (tx) => {
      const { replaced } = await saveRecoveryKey(tx, body, req.operator!.user.fullName);
      await recordAuditEvent({ req, tx, procedure: "Backup & System Operations", action: "RECOVERY_KEY_SAVE", entityType: "system", summary: replaced ? "Replaced the backup recovery key. Earlier backups still need the earlier key." : "Set up the backup recovery key." });
    });
    res.json(await describeRecoveryKey());
  } catch (err) {
    if (err instanceof IntegrationRefused) res.status(err.statusCode).json({ error: err.message, code: err.code });
    else next(err);
  }
});

router.get("/system/backups/status", manage, async (_req, res, next) => {
  try {
    res.json(await backupStatus());
  } catch (err) {
    next(err);
  }
});

// Writes a test object, so it uses the saved destination only: saving it needs the password.
router.post("/system/backups/test-offsite", manage, testLimit, async (req, res, next) => {
  if (testing) {
    res.status(409).json({ ok: false, error: "A test is already running." });
    return;
  }
  testing = true;
  try {
    const settings = await getOrCreateBackupSettings();
    if (!settings.offsiteBucket) {
      res.status(400).json({ ok: false, error: "Save a destination first." });
      return;
    }
    const operation = (await captureOffsite())!;
    const result: OffsiteTest = operation.problem
      ? { ok: false, step: "write", error: operation.problem }
      : await testOffsiteCopy(operation.cfg);
    // A test of settings that have since changed says nothing about the present ones.
    const current = await recordOffsiteTest(settings.id, result.ok ? null : result.step, operation.identity);
    await recordAuditEvent({
      req,
      procedure: "Backup & System Operations",
      action: "OFFSITE_TEST",
      entityType: "system",
      summary: result.ok ? `Off-site write and read test passed (${result.objectKey}).` : `Off-site test failed at the ${result.step} step.`,
    });
    if (!current) res.status(409).json({ ok: false, code: "OFFSITE_TEST_OUTDATED", error: "The settings changed during the test. Test again." });
    else res.status(result.ok ? 200 : 400).json({ ...result, identity: operation.identity });
  } catch (err) {
    next(err);
  } finally {
    testing = false;
  }
});

// The archives themselves: backup-archives.ts
router.get("/system/backups", manage, async (req, res, next) => {
  try {
    const q = typeof req.query["q"] === "string" ? req.query["q"].trim().slice(0, 100) : "";
    const like = `%${q.replace(/[\\%_]/g, "\\$&")}%`;
    const where = and(availableBackup, q ? or(ilike(snapshots.filename, like), ilike(snapshots.createdBy, like), ilike(snapshots.checksumSha256, like)) : undefined);
    const rows = await listPage(req, res, snapshots, snapshots.createdAt, where);
    await getOrCreateBackupSettings();
    const operation = await captureOffsite();
    const proof = operation && !operation.problem ? operation.identity : null;
    res.json(rows.map(({ offsiteUploadProof: _, ...row }) => ({ ...row, currentDestination: proof !== null && row.replicationProof === proof })));
  } catch (err) {
    next(err);
  }
});

export default router;

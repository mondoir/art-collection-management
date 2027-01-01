import express, { Router, type IRouter, type Response } from "express";
import { MaintenanceBusy, sessionGeneration } from "@workspace/db";
import { jsonAdmission, NoArchive, refused, withArchive } from "../lib/archive-request";
import { recordAuditEvent } from "../lib/audit";
import { requirePermission } from "../lib/auth";
import { recordFileCheck } from "../lib/backup-status";
import { stageBackup } from "../lib/backup-stage";
import { sendBackup } from "../lib/backup-download";
import { createSnapshotInternal, validateArchiveIntegrity } from "../lib/backup-engine";
import { openBackup } from "../lib/backup-publication";
import {
  beginUpload,
  dropUpload,
  expireUploads,
  PART_LIMIT,
  receivePart,
  uploadStatus,
} from "../lib/backup-uploads";
import { longReply, reportProgress } from "../lib/long-reply";
import { releaseCollection } from "../lib/maintenance-request";
import { sameInstallation } from "../lib/recovery-policy";
import { registerConflict } from "../lib/register-conflict";
import { restoreCollection } from "../lib/restore-collection";
import { claimRestore, describeRestore, failRestore, findRestore, NOTHING_CHANGED, operationId, recentRestores, settleRestore, shownRestore } from "../lib/restore-operations";
import { capacity } from "../lib/runtime-capacity";
import { uploadOwner } from "../lib/upload-owner";
import { isOwnPassword } from "../lib/account-changes";
import { requireRecentPassword } from "../lib/recent-password";

const router: IRouter = Router();
const manage = requirePermission("canManageSettings");
const archiveJson = express.json({ limit: "64mb", inflate: false });
const INTERACTIVE_WAIT_MS = 5000;
const CONFIRMATION_REQUIRED = "CONFIRMATION_REQUIRED";

router.post("/system/backups/create", manage, requireRecentPassword, longReply, async (req, res, next) => {
  try {
    const { passphrase } = (req.body ?? {}) as { passphrase?: unknown };
    if (
      passphrase !== undefined &&
      (typeof passphrase !== "string" || passphrase.length > 256)
    ) {
      res.status(400).json({ error: "Invalid backup passphrase." });
      return;
    }
    const { snapshot, offsiteError, restoreNotice } = await createSnapshotInternal(
      {
        triggerType: "manual",
        passphrase,
        createdBy: req.operator?.user.fullName ?? "Super Admin",
        progress: (done, total) => reportProgress(res, done, total),
      },
      INTERACTIVE_WAIT_MS,
    );
    await recordAuditEvent({
      req,
      procedure: "Backup & System Operations",
      action: "BACKUP_CREATED",
      entityType: "backup_snapshot",
      entityId: snapshot.id,
      summary: `Created ${snapshot.encrypted ? "AES-256-GCM encrypted" : "unencrypted"} backup snapshot ${snapshot.filename} (${Math.round(snapshot.byteSize / 1024)} KB, target=${snapshot.storageTarget}).`,
    });
    res.status(201).json({ ...snapshot, offsiteError, restoreNotice });
  } catch (err) {
    next(err);
  }
});

router.get("/system/backups/:id/download", manage, requireRecentPassword, async (req, res, next) => {
  try {
    const id = Number(req.params["id"]);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: "Invalid snapshot ID." });
      return;
    }
    const opened = await openBackup(id);
    if (!opened) {
      res.status(404).json({ error: "Backup snapshot not available." });
      return;
    }
    await sendBackup(req, res, opened);
  } catch (err) {
    next(err);
  }
});

// A backup already on this server, handed to the same check and restore as a chosen file.
router.post("/system/backups/:id/stage", manage, async (req, res, next) => {
  try {
    const id = Number(req.params["id"]);
    const opened = Number.isInteger(id) && id > 0 ? await openBackup(id) : null;
    if (!opened) {
      res.status(404).json({ error: "Backup snapshot not available." });
      return;
    }
    const owner = uploadOwner(req);
    releaseCollection(res);
    res.status(201).json(await stageBackup(owner, opened));
  } catch (err) {
    next(err);
  }
});

// --- A large backup file arrives in parts ---
router.post("/system/backups/uploads", manage, async (req, res, next) => {
  try {
    const { size } = (req.body ?? {}) as { size?: unknown };
    res.status(201).json(await beginUpload(uploadOwner(req), size));
  } catch (err) {
    next(err);
  }
});
router
  .route("/system/backups/uploads/:id")
  .all(manage)
  .get(async (req, res, next) => {
    try {
      res.json(await uploadStatus(uploadOwner(req), req.params.id));
    } catch (err) {
      next(err);
    }
  })
  .put(async (req, res, next) => {
    try {
      const offset = Number(req.query["offset"]);
      const length = Number(req.headers["content-length"]);
      if (
        !req.is("application/octet-stream") ||
        typeof req.query["offset"] !== "string" ||
        !/^(0|[1-9]\d*)$/.test(req.query["offset"]) ||
        !Number.isSafeInteger(offset) ||
        offset < 0 ||
        !(length > 0 && length <= PART_LIMIT)
      ) {
        res.status(400).json({ error: "Invalid part of a backup upload." });
        return;
      }
      const owner = uploadOwner(req);
      // Nothing below uses the database, and a slow sender may take a while.
      releaseCollection(res);
      res.json(await receivePart(owner, req.params.id, offset, req, length));
    } catch (err) {
      if (req.destroyed && !req.complete) return;
      next(err);
    }
  })
  .delete(async (req, res, next) => {
    try {
      await dropUpload(uploadOwner(req), req.params.id);
      res.json({ removed: true });
    } catch (err) {
      next(err);
    }
  });

function failed(err: unknown, res: Response) {
  if (refused(err, res)) return true;
  if (!(err instanceof NoArchive)) return false;
  res.status(400).json({ error: err.message });
  return true;
}
const archiveBody = [manage, longReply, capacity("recovery"), jsonAdmission, archiveJson];

router.post("/system/backups/verify", ...archiveBody, async (req, res) => {
  try {
    await withArchive(req, res, async ({ archive, contents }, digest) => {
      const integrity = validateArchiveIntegrity(archive, contents);
      const sha256 = await digest();
      await recordFileCheck(sha256, archive.createdAt);
      res.json({
        sha256,
        valid: true,
        verification: "integrity",
        sameInstallation: await sameInstallation(archive),
        scheduleHourUtc: archive.recovery?.scheduleHourUtc ?? null,
        createdAt: archive.createdAt,
        appVersion: archive.appVersion,
        installationId: archive.installationId,
        counts: archive.counts,
        mediaFilesVerified: integrity.requiredMediaCount,
        documentFilesVerified: integrity.requiredDocCount,
      });
    });
  } catch (err) {
    if (failed(err, res)) return;
    res
      .status(400)
      .json({ error: err instanceof Error ? err.message : "Could not verify backup archive." });
  }
});

router.post("/system/backups/restore", requireRecentPassword, ...archiveBody, async (req, res) => {
  let replacing = false;
  let operation: string | null = null;
  try {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const uploaded = typeof body["uploadId"] === "string" ? body["uploadId"] : null;
    const binary = !!req.is("application/octet-stream");
    // The older JSON transport reports a missing file before a missing confirmation.
    if (!binary && !uploaded && typeof body["dataBase64"] !== "string")
      throw new NoArchive("Please attach a verified backup archive to restore.");
    const confirmed = binary
      ? req.headers["x-confirm-overwrite"] === "true"
      : body["confirmOverwrite"] === true;
    if (!confirmed) {
      res.status(400).json({
        error: `Explicit confirmation ${binary ? "header (X-Confirm-Overwrite: true)" : "(confirmOverwrite: true)"} is required before replacing database records.`,
        code: CONFIRMATION_REQUIRED,
      });
      return;
    }
    const disasterRecoveryMode = binary
      ? req.headers["x-disaster-recovery"] === "true"
      : body["disasterRecoveryMode"] === true;
    // Replacing data without a safety copy is exceptional and needs the password again.
    if (disasterRecoveryMode && !(await isOwnPassword(req, body["currentPassword"]))) {
      res.status(401).json({ error: "Enter your current password to restore without a safety copy.", code: "REAUTH_REQUIRED" });
      return;
    }
    const id = operationId(binary ? req.headers["x-restore-operation"] : body["operationId"]);
    await claimRestore(id, req);
    operation = id;
    const replaced = sessionGeneration();
    const outcome = await withArchive(req, res, async (opened, digest) => {
      // R5-01: Validate replacement archive BEFORE attempting pre-restore safety snapshot
      validateArchiveIntegrity(opened.archive, opened.contents);
      replacing = true;
      await describeRestore(id, await digest());
      return restoreCollection(req, opened, disasterRecoveryMode, id);
    });
    if (outcome.status === 200)
      // Already unusable since the commit. This only frees the space.
      await expireUploads(replaced + 1).catch((err: unknown) =>
        req.log.warn({ err }, "Uploaded backups will be removed later"),
      );
    else {
      const refusal = outcome.body as { error?: string; code?: string };
      await failRestore(id, refusal.error ?? NOTHING_CHANGED, refusal.code ?? null);
    }
    res.status(outcome.status).json(outcome.body);
  } catch (err) {
    // A commit can succeed although its answer is lost. The record decides.
    const recorded = operation ? await recordFailure(operation, err, replacing).catch(() => null) : null;
    if (recorded?.state === "committed") {
      res.status(200).json({ restored: true, signInRequired: true, operationId: recorded.id, message: recorded.message });
      return;
    }
    if (refused(err, res)) return;
    const code = (err as { code?: string }).code;
    if (code === "VALIDATION_ERROR" || code === "RESTORE_REFERENCE_REQUIRED") {
      res.status(400).json({ error: (err as Error).message, code });
      return;
    }
    if (failed(err, res)) return;
    if (err instanceof MaintenanceBusy) {
      res.status(503).json({ error: err.message });
      return;
    }
    const conflict = registerConflict(err);
    if (conflict) {
      res.status(409).json(conflict);
      return;
    }
    if (!replacing) {
      // Nothing has changed yet, so say what is wrong with the file or passphrase.
      res
        .status(400)
        .json({ error: err instanceof Error ? err.message : "Could not read the backup archive." });
      return;
    }
    req.log.error(
      { errorType: err instanceof Error ? err.name : "unknown" },
      "Restore failed",
    );
    res
      .status(400)
      .json({ error: "Restore could not be confirmed. Check maintenance status before retrying." });
  }
});

/** Kept for the operator: before the change the reason is known, after it only that nothing was replaced. */
async function recordFailure(id: string, err: unknown, replacing: boolean) {
  await failRestore(id, !replacing && err instanceof Error ? err.message : NOTHING_CHANGED);
  return findRestore(id);
}

router.post("/system/backups/restore-operations/:id/settle", manage, async (req, res, next) => {
  try {
    res.json(shownRestore(await settleRestore(operationId(req.params["id"]), req)));
  } catch (err) {
    if (!refused(err, res)) next(err);
  }
});
router.get("/system/backups/restore-operations", manage, async (_req, res, next) => {
  try {
    res.json((await recentRestores()).map(shownRestore));
  } catch (err) {
    next(err);
  }
});

export default router;

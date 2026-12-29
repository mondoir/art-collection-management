import { ExternalRecoveryRequired, requireSpace } from "./backup-capacity";
import { DamagedSource } from "./backup-source";
import { BackupPolicyError } from "./backup-encryption";
import { sameInstallation } from "./recovery-policy";
import type { Request } from "express";
import { withRestore } from "@workspace/db";
import { canStillRestore } from "./auth";
import { logger } from "./logger";
import {
  createSnapshotInternal,
  restoreBackupArchiveTransactional,
} from "./backup-engine";
import { commitRestore } from "./restore-operations";
import type { OpenArchive } from "./archive-container";

export function restoreCollection(
  req: Request,
  { archive, contents }: OpenArchive,
  disasterRecoveryMode: boolean,
  operation: string,
) {
  return withRestore(async () => {
    if (!(await canStillRestore(req.operator)))
      return {
        status: 401,
        body: {
          error:
            "Session changed while waiting for maintenance. Sign in again.",
        },
      };
    const local = await sameInstallation(archive);
    const confirmedForeign = req.headers["x-confirm-recovery"] === "true";
    const importHour = req.headers["x-import-backup-hour"] === "true";
    if (!local && !confirmedForeign)
      return {
        status: 409,
        body: {
          error:
            "Confirm destination-only recovery before restoring a foreign or legacy archive.",
        },
      };
    if (importHour && !archive.recovery)
      return {
        status: 400,
        body: { error: "This archive has no portable schedule." },
      };
    // Before the safety snapshot, which needs space of its own, and after it.
    await requireSpace(contents?.bytes ?? 0);
    let safetySnap: { id: number; filename: string } | null = null;
    let preRestoreWarning: string | null = null;
    try {
      const created = await createSnapshotInternal({
        triggerType: "pre_restore",
        createdBy: req.operator?.user.fullName ?? "Super Admin",
      });
      safetySnap = created.snapshot;
    } catch (snapErr) {
      if(snapErr instanceof BackupPolicyError || snapErr instanceof ExternalRecoveryRequired)return {status:snapErr.statusCode,body:{error:snapErr.message,code:snapErr.code}};
      logger.error(
        { errorType: snapErr instanceof Error ? snapErr.name : "unknown" },
        "Safety snapshot failed",
      );
      if (!disasterRecoveryMode) {
        return {
          status: 409,
          body: {
            error: `Pre-restore safety snapshot failed before data replacement. ${snapErr instanceof DamagedSource ? snapErr.message : "Check storage and file integrity."} If this installation is damaged and you have checked this backup, restore without a safety copy (disasterRecoveryMode: true with your current password).`,
            code: "SAFETY_SNAPSHOT_FAILED_DAMAGED_HOST",
          },
        };
      }
      preRestoreWarning = `Disaster-recovery mode bypassed failed pre-restore safety snapshot on damaged host.`;
    }

    await requireSpace(contents?.bytes ?? 0);
    const message = `Collection restored atomically from ${archive.createdAt.slice(0, 10)} (${archive.counts["artworks"] ?? 0} artworks).${safetySnap ? ` Pre-restore safety snapshot saved as ${safetySnap.filename}.` : " Restored in disaster-recovery mode."}`;
    const history = await restoreBackupArchiveTransactional(
      archive,
      {
        req,
        procedure: "Backup & System Operations",
        details: {
          sameInstallation: local,
          importHour,
          sessionsRevoked: true,
          apiKeysRevoked: true,
        },
        action: disasterRecoveryMode
          ? "DISASTER_RECOVERY_RESTORED"
          : "BACKUP_RESTORED",
        entityType: "backup_snapshot",
        entityId: safetySnap?.id ?? null,
        summary: `Restored collection archive from ${archive.createdAt} (${archive.counts["artworks"] ?? 0} artworks, ${archive.counts["locations"] ?? 0} locations). ${safetySnap ? `Safety snapshot saved as ${safetySnap.filename}.` : (preRestoreWarning ?? "Disaster recovery mode.")}`,
      },
      { confirmedForeign, importHour },
      contents,
      (tx) => commitRestore(tx, operation, safetySnap?.filename ?? null, [message, preRestoreWarning].filter(Boolean).join(" ")),
    );
    return {
      status: 200,
      body: {
        restored: true,
        signInRequired: true,
        passwordChangeRequired: !local,
        disasterRecoveryMode,
        safetySnapshot: safetySnap?.filename ?? null,
        preRestoreWarning,
        historyConflicts: history.auditConflicts + history.rightsConflicts,
        archiveCreatedAt: archive.createdAt,
        counts: archive.counts,
        message,
        operationId: operation,
      },
    };
  });
}

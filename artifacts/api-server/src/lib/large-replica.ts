import { setTimeout as delay } from "node:timers/promises";
import { and, asc, eq } from "drizzle-orm";
import {
  backupSettingsTable,
  backupSnapshotsTable as snapshots,
  db,
  MaintenanceBusy,
  withCollection,
  type BackupSnapshotRow,
} from "@workspace/db";
import { fromFile } from "./archive-source";
import { storedBackup } from "./backup-files";
import {
  blocked,
  confirmed,
  dueReplicas,
  eligible,
  large,
  retryTime,
  UNCONFIRMED,
} from "./backup-replication";
import { logger } from "./logger";
import { captureOffsite } from "./offsite-proof";
import { abandonUpload, uploadInParts } from "./s3-multipart";

/**
 * Off-site copies of large backups. A copy can take hours, so it must not hold
 * a lease: a restore waits for every lease. The due time marks the owner
 * instead. It moves forward while parts arrive, and when it passes, any
 * process may continue the copy.
 */
const OWNED_MS = 15 * 60_000;
const BEAT_MS = 60_000;
const PATIENCE = 60;
class Stopped extends Error {}

const settings = async () => {
  const [row] = await db
    .select()
    .from(backupSettingsTable)
    .orderBy(backupSettingsTable.id)
    .limit(1);
  return row;
};
async function claim() {
  return withCollection(async () => {
    const policy = await settings();
    if (!policy) return;
    const [next] = await db
      .select()
      .from(snapshots)
      .where(and(dueReplicas(), large))
      .orderBy(asc(snapshots.replicationDueAt), asc(snapshots.id))
      .limit(1);
    if (!next) return;
    const refusal = blocked(next, policy);
    const [row] = await db
      .update(snapshots)
      .set({
        replicationAttempts: next.replicationAttempts + 1,
        replicationDueAt: refusal
          ? retryTime(next.replicationAttempts)
          : new Date(Date.now() + OWNED_MS),
        replicationIssue: refusal ?? "The copy is sent in parts in the background",
      })
      // Another process may have taken it since.
      .where(and(eq(snapshots.id, next.id), dueReplicas()))
      .returning();
    return row && !refusal ? { row } : undefined;
  });
}
/** Only the attempt that claimed the copy writes to it. A later claim owns it. */
const save = (job: BackupSnapshotRow, patch: Partial<BackupSnapshotRow>) =>
  withCollection(() =>
    db
      .update(snapshots)
      .set(patch)
      .where(and(eq(snapshots.id, job.id), eq(snapshots.replicationAttempts, job.replicationAttempts), eligible))
      .returning({ id: snapshots.id }),
  );
/** A restore can hold the collection for a while. The copy itself goes on. */
async function saveLater(job: BackupSnapshotRow, patch: Partial<BackupSnapshotRow>) {
  for (let tried = 1; ; tried++) {
    try {
      return await save(job, patch);
    } catch (error) {
      if (!(error instanceof MaintenanceBusy) || tried === PATIENCE) throw error;
      await delay(BEAT_MS / 2);
    }
  }
}
async function send({ row }: NonNullable<Awaited<ReturnType<typeof claim>>>) {
  let progressed = false;
  let patch: Partial<BackupSnapshotRow> | undefined;
  try {
    const operation = await withCollection(captureOffsite);
    if (!operation || blocked(row, operation.policy)) throw new Stopped();
    if (operation.problem) {
      await saveLater(row, { replicationIssue: operation.problem, replicationDueAt: retryTime(row.replicationAttempts - 1) });
      return;
    }
    // The digest of the content is checked while it is sent.
    const file = await storedBackup(row);
    if (!file) throw Error("Missing local snapshot");
    // Parts sent to another destination or with other keys are not continued.
    let uploadId = row.offsiteUploadId;
    if (uploadId && row.offsiteUploadProof !== operation.binding) {
      if (!(await abandonUpload(operation.cfg, row.filename, uploadId)))
        logger.warn({ snapshotId: row.id }, "An unfinished off-site copy could not be abandoned; the provider's retention rule must remove it");
      uploadId = null;
      await saveLater(row, { offsiteUploadId: null, offsiteUploadProof: null });
    }
    try {
      let beat = Date.now();
      const receipt = await uploadInParts(
        operation.cfg,
        row.filename,
        { ...fromFile(file, row.byteSize), sha256: row.checksumSha256 },
        {
          uploadId,
          remember: async (offsiteUploadId) => {
            const [owned] = await saveLater(row, { offsiteUploadId, offsiteUploadProof: operation.binding });
            if (!owned) throw new Stopped();
          },
          advanced: async () => {
            progressed = true;
            if (Date.now() - beat < BEAT_MS) return;
            beat = Date.now();
            try {
              const now = await withCollection(settings);
              if (!now || blocked(row, now) || (await withCollection(captureOffsite))?.binding !== operation.binding) throw new Stopped();
              const [owned] = await save(row, { replicationDueAt: new Date(Date.now() + OWNED_MS) });
              if (!owned) throw new Stopped();
            } catch (error) {
              if (!(error instanceof MaintenanceBusy)) throw error;
            }
          },
        },
      );
      if (receipt.ok && receipt.versionId && receipt.objectKey)
        patch = {
          ...confirmed(receipt.versionId, receipt.objectKey, operation.identity),
          offsiteUploadId: null,
          offsiteUploadProof: null,
        };
    } finally {
      await file.close();
    }
  } catch (error) {
    logger.warn(
      { snapshotId: row.id, errorType: error instanceof Error ? error.name : "unknown" },
      "Copy in parts interrupted; local copy retained",
    );
  }
  await saveLater(
    row,
    patch ?? {
      replicationIssue: UNCONFIRMED,
      // Parts that arrived are kept, so a copy that moves is tried again soon.
      replicationDueAt: retryTime(progressed ? 0 : row.replicationAttempts - 1),
    },
  );
}
let running = false;
export async function copyLarge() {
  if (running) return;
  running = true;
  try {
    const job = await claim();
    if (job) await send(job);
  } catch (err) {
    if (!(err instanceof MaintenanceBusy)) logger.error({ err }, "Off-site copy in parts failed");
  } finally {
    running = false;
  }
}

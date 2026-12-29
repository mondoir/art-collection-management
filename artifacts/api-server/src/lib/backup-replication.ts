import { createHash } from "node:crypto";
import { and, eq, gt, lte, sql } from "drizzle-orm";
import {
  db,
  backupSnapshotsTable as snapshots,
  type BackupSettingsRow,
  type BackupSnapshotRow,
} from "@workspace/db";
import { verifiedBackup } from "./backup-files";
import { uploadBackupToS3 } from "./s3-upload";
import { fromFile } from "./archive-source";
import { logger } from "./logger";
import { captureOffsite, destination } from "./offsite-proof";

export const POLICY_LOCK = 8842403;
const REPLICA_LOCK = 8842404,
  RETRY_BATCH = 3,
  INITIAL_WAIT = 15 * 60_000,
  MAX_EXPONENT = 6;
export const PENDING_REPLICA = "pending",
  VERIFIED_REPLICA = "verified";
export const eligible = and(
  eq(snapshots.status, "completed"),
  eq(snapshots.replicationState, PENDING_REPLICA),
);
export const dueReplicas = () =>
  and(eligible, lte(snapshots.replicationDueAt, new Date()));
export function replicaDestination(policy: BackupSettingsRow) {
  const { retentionDays: _, ...target } = destination(policy);
  return createHash("sha256").update(JSON.stringify(target)).digest("hex");
}
/** Larger archives are sent in parts, outside the lease: see large-replica.ts. */
export const SINGLE_REQUEST = 256 * 1024 * 1024;
export const large = gt(snapshots.byteSize, SINGLE_REQUEST);
export function initialReplica(policy: BackupSettingsRow, size = 0) {
  return policy.offsiteEnabled
    ? {
        ...(size > SINGLE_REQUEST && {
          replicationIssue: "The copy is sent in parts in the background",
        }),
        replicationState: PENDING_REPLICA,
        replicationTarget: replicaDestination(policy),
        replicationDueAt: new Date(),
      }
    : {};
}
export const retryTime = (attempts: number) =>
  new Date(Date.now() + INITIAL_WAIT * 2 ** Math.min(MAX_EXPONENT, attempts));
/** Why this copy must not be sent now. */
export function blocked(row: BackupSnapshotRow, policy: BackupSettingsRow) {
  if (!policy.offsiteEnabled || replicaDestination(policy) !== row.replicationTarget)
    return "Paused: original destination disabled or changed";
  return row.encrypted ? null : "Blocked: unencrypted archive";
}
export const UNCONFIRMED = "Provider unavailable or retention/version unverified";
export function confirmed(versionId: string, objectKey: string, proof: string): Partial<BackupSnapshotRow> {
  const now = new Date();
  return {
    replicationState: VERIFIED_REPLICA,
    offsiteObjectKey: objectKey,
    replicationProof: proof,
    offsiteVersionId: versionId,
    storageTarget: "local_and_offsite",
    retentionVerifiedAt: now,
    offsiteSyncedAt: now,
    replicationDueAt: null,
    replicationIssue: null,
  };
}
// The attempt and next deadline are committed before network I/O. Connection loss
// releases the lock, not the work. An unconfirmed copy never permits local pruning.
export async function replicate(id: number) {
  const lock = await db.execute<{ locked: boolean }>(
    sql`SELECT pg_try_advisory_lock(${REPLICA_LOCK}::int,${id}::int) AS locked`,
  );
  if (!lock.rows[0]?.locked) return;
  const [row] = await db
    .select()
    .from(snapshots)
    .where(and(eq(snapshots.id, id), dueReplicas(), lte(snapshots.byteSize, SINGLE_REQUEST)))
    .limit(1);
  if (!row) return;
  const retryAt = retryTime(row.replicationAttempts);
  const where = and(eq(snapshots.id, id), eligible);
  const [claimed] = await db
    .update(snapshots)
    .set({
      replicationAttempts: row.replicationAttempts + 1,
      replicationDueAt: retryAt,
      replicationIssue: "Awaiting remote confirmation",
    })
    .where(where)
    .returning();
  if (!claimed) throw Error("Replication claim changed");
  const operation = await captureOffsite();
  if (!operation) return;
  const refusal = blocked(row, operation.policy) ?? operation.problem;
  let patch: Partial<BackupSnapshotRow> = { replicationIssue: refusal ?? UNCONFIRMED };
  if (!refusal) {
    try {
      const file = await verifiedBackup(row);
      if (!file) throw Error("Missing local snapshot");
      let receipt: Awaited<ReturnType<typeof uploadBackupToS3>>;
      try {
        // The descriptor was hashed above. The provider rejects any other bytes
        // because the same digest is part of the signed request.
        receipt = await uploadBackupToS3(operation.cfg, row.filename, {
          ...fromFile(file, row.byteSize),
          sha256: row.checksumSha256,
        });
      } finally {
        await file.close();
      }
      // Recorded under what was used. If that has changed, it is history only.
      if (receipt.ok && receipt.versionId && receipt.objectKey)
        patch = confirmed(receipt.versionId, receipt.objectKey, operation.identity);
    } catch (error) {
      logger.warn(
        {
          snapshotId: id,
          errorType: error instanceof Error ? error.name : "unknown",
        },
        "Replication interrupted; local copy retained",
      );
    }
  }
  const [saved] = await db
    .update(snapshots)
    .set(patch)
    .where(where)
    .returning();
  if (!saved) throw Error("Replication state changed");
  if (saved.replicationIssue)
    logger.warn(
      { snapshotId: id, issue: saved.replicationIssue },
      "Backup replication deferred",
    );
  return saved;
}
export async function retryDue() {
  const rows = await db
    .select({ id: snapshots.id })
    .from(snapshots)
    .where(and(dueReplicas(), lte(snapshots.byteSize, SINGLE_REQUEST)))
    .orderBy(snapshots.replicationDueAt, snapshots.id)
    .limit(RETRY_BATCH);
  for (const { id } of rows) await replicate(id);
}

import { randomUUID } from "node:crypto";
import { and, desc, eq, inArray, lt, ne, notInArray, or, sql } from "drizzle-orm";
import {
  db,
  backupSnapshotsTable as snapshots,
  type BackupSnapshotRow,
  type BackupSettingsRow,
  withCollection,
  sessionGeneration,
} from "@workspace/db";
import {
  publishStaged,
  discardStaging,
  recoverFile,
  retireFile,
  storedBackup,
} from "./backup-files";
import type { StagedArchive } from "./archive-writer";
import { lockOffsite } from "./offsite-proof";
import type { Executor } from "./integration-store";
import { ensureSystemDirs } from "./backup-paths";
import { expireUploads } from "./backup-uploads";
import { logger } from "./logger";
import { APP_VERSION } from "./version";
import { VERIFIED_REPLICA,
  replicate,
  initialReplica,
  PENDING_REPLICA,
} from "./backup-replication";

// Session locks are held on the collection lease and released by withCollection.
const PUBLICATION = 8842401,
  RETENTION = 8842402;
const KEEP = 5,
  BATCH = 50,
  DAY_MS = 86400000;
const PENDING = "publishing",
  READY = "completed",
  RETIRING = "retiring",
  FAILED = "failed",
  RETIRED = "retired";
export const availableBackup = eq(snapshots.status, READY);
type Publication = Pick<
  BackupSnapshotRow,
  | "recoveryDigest"
  | "triggerType"
  | "createdBy"
  | "recordCountsJson"
  | "encrypted"
>;
async function advance(
  row: BackupSnapshotRow,
  status: string,
  values: Partial<BackupSnapshotRow> = {},
) {
  const [updated] = await db
    .update(snapshots)
    .set({ ...values, status })
    .where(and(eq(snapshots.id, row.id), eq(snapshots.status, row.status)))
    .returning();
  if (!updated) throw Error("Backup publication state changed");
  return updated;
}
async function retire(row: BackupSnapshotRow) {
  await retireFile(row);
  await advance(row, RETIRED);
}

/**
 * With off-site copies switched on, a copy made under earlier settings is not
 * protection. Its local file stays until a newer backup has a current copy.
 * The answer holds only while the caller's transaction does.
 */
async function notAwaitingCurrentCopy(tx: Executor) {
  const state = await lockOffsite(tx);
  if (!state?.policy.offsiteEnabled) return undefined;
  // Without usable keys no copy counts as current, so copied files stay here.
  if (state.problem) return ne(snapshots.replicationState, VERIFIED_REPLICA);
  const [newestCopy] = await tx
    .select({ id: snapshots.id })
    .from(snapshots)
    .where(and(availableBackup, eq(snapshots.replicationState, VERIFIED_REPLICA), eq(snapshots.replicationProof, state.identity)))
    .orderBy(desc(snapshots.id))
    .limit(1);
  return or(
    ne(snapshots.replicationState, VERIFIED_REPLICA),
    eq(snapshots.replicationProof, state.identity),
    lt(snapshots.id, newestCopy?.id ?? 0),
  );
}

export async function prune(days: number) {
  await db.execute(sql`SELECT pg_advisory_lock(${RETENTION})`);
  const cutoff = new Date(Date.now() - days * DAY_MS);
  // Decided and recorded under one view of the destination and its keys.
  const claimed = await db.transaction(async (tx) => {
    const allowed = await notAwaitingCurrentCopy(tx);
    const newest = tx
      .select({ id: snapshots.id })
      .from(snapshots)
      .where(availableBackup)
      .orderBy(desc(snapshots.createdAt), desc(snapshots.id))
      .limit(KEEP);
    const candidates = await tx
      .select({ id: snapshots.id })
      .from(snapshots)
      .where(
        and(
          availableBackup,
          ne(snapshots.replicationState, PENDING_REPLICA),
          lt(snapshots.createdAt, cutoff),
          allowed,
          notInArray(snapshots.id, newest),
        ),
      )
      .orderBy(snapshots.id)
      .limit(BATCH);
    if (!candidates.length) return [];
    // Hide the row durably before unlinking; never reuse a retired name.
    return tx
      .update(snapshots)
      .set({ status: RETIRING })
      .where(and(availableBackup, inArray(snapshots.id, candidates.map((c) => c.id))))
      .returning();
  });
  for (const row of claimed) await retire(row);
}

/** Whether an interrupted retirement may finish under the settings now in force. */
async function stillReplaced(row: BackupSnapshotRow) {
  const file = await storedBackup(row);
  if (!file) return true;
  await file.close();
  return db.transaction(async (tx) => {
    const allowed = await notAwaitingCurrentCopy(tx);
    const found = await tx.select({ id: snapshots.id }).from(snapshots).where(and(eq(snapshots.id, row.id), allowed));
    return found.length > 0;
  });
}
export function reconcileBackups() {
  return withCollection(async () => {
    await db.execute(sql`SELECT pg_advisory_lock(${PUBLICATION})`);
    ensureSystemDirs();
    // Never reserved, never published. No writer can hold one under this lock.
    await discardStaging();
    await expireUploads(sessionGeneration());
    for (;;) {
      const rows = await db
        .select()
        .from(snapshots)
        .where(inArray(snapshots.status, [PENDING, RETIRING]))
        .limit(BATCH);
      if (!rows.length) return;
      for (const row of rows) {
        try {
          if (row.status === RETIRING) {
            if (await stillReplaced(row)) await retire(row);
            else await advance(row, READY);
            continue;
          }
          const valid = await recoverFile(row);
          await advance(row, valid ? READY : FAILED);
          logger.warn(
            { snapshotId: row.id, valid },
            "Interrupted local backup reconciled; remote copy not assumed",
          );
        } catch (error) {
          logger.error(
            {
              snapshotId: row.id,
              errorType: error instanceof Error ? error.name : "unknown",
            },
            "Backup needs operator review; files retained",
          );
          await advance(row, FAILED);
        }
      }
    }
  });
}
/** Held from the first staged byte. Startup recovery waits for it. */
export async function holdPublication() {
  await db.execute(sql`SELECT pg_advisory_lock_shared(${PUBLICATION})`);
}
export async function publishBackup(
  meta: Publication,
  staged: StagedArchive,
  settings: BackupSettingsRow,
) {
  const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
  const ext = meta.encrypted ? "mondoir-backup.enc" : "mondoir-backup.tar";
  const filename = `mondoir-${meta.triggerType}-${stamp}-${randomUUID()}.${ext}`;
  const [reservation] = await db
    .insert(snapshots)
    .values({
      ...meta,
      ...initialReplica(settings, staged.size),
      filename,
      status: PENDING,
      byteSize: staged.size,
      checksumSha256: staged.checksum,
      appVersion: APP_VERSION,
    })
    .returning();
  if (!reservation) throw Error("Backup reservation failed");
  await publishStaged(reservation, staged.path);
  const published = await advance(reservation, READY);
  const snapshot = settings.offsiteEnabled
    ? ((await replicate(published.id)) ?? published)
    : published;
  const offsiteError =
    snapshot.replicationState === PENDING_REPLICA
      ? (snapshot.replicationIssue ?? "Remote confirmation pending")
      : null;
  await prune(settings.localRetentionDays);
  return { snapshot, offsiteError };
}
/** The content is not checked yet: see sendBackup. */
export async function openBackup(id: number) {
  // Open while the record is share locked. The resulting descriptor pins this inode even after unlink.
  return db.transaction(async (tx) => {
    const [row] = await tx
      .select()
      .from(snapshots)
      .where(and(eq(snapshots.id, id), availableBackup))
      .limit(1)
      .for("share");
    if (!row) return null;
    const file = await storedBackup(row);
    return file ? { row, file } : null;
  });
}

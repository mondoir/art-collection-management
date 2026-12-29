import { statfs } from "node:fs/promises";
import { and, desc, eq, sql } from "drizzle-orm";
import { db, backupSnapshotsTable as snapshots, backupSettingsTable } from "@workspace/db";
import { BACKUP_DIR, ensureSystemDirs } from "./backup-paths";
import { availableBackup } from "./backup-publication";
import { describeRecoveryKey } from "./recovery-key";
import { identityOf, offsiteState, withOffsite } from "./offsite-proof";
import { observeServerKeys, storageRecord, INTEGRATION_LOCK, type Executor } from "./integration-store";
import { getOrCreateBackupSettings } from "./backup-engine";

const HOUR = 3_600_000;
/** The next time the daily backup is due. Null when it is off. */
export function nextScheduledRun(enabled: boolean, hourUtc: number, lastScheduled: Date | null, now = new Date()) {
  if (!enabled) return null;
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), hourUtc);
  const done = lastScheduled?.toISOString().slice(0, 10) === now.toISOString().slice(0, 10);
  if (done) return new Date(today + 24 * HOUR);
  return new Date(Math.max(today, now.getTime()));
}

export async function backupStatus() {
  await getOrCreateBackupSettings();
  const recovery = await describeRecoveryKey();
  ensureSystemDirs();
  const disk = await statfs(BACKUP_DIR);
  // Settings, keys, availability and proofs as they stood at one moment.
  const state = (await withOffsite(async (tx, found) => {
    const settings = found.policy;
    const { identity: proof, keys, problem } = await offsiteState(tx, found);
    const newest = async (executor: Executor, ...where: Parameters<typeof and>) => {
      const [row] = await executor
        .select({ id: snapshots.id, createdAt: snapshots.createdAt, byteSize: snapshots.byteSize, encrypted: snapshots.encrypted, triggerType: snapshots.triggerType })
        .from(snapshots)
        .where(and(availableBackup, ...where))
        .orderBy(desc(snapshots.createdAt))
        .limit(1);
      return row ?? null;
    };
    const verified = eq(snapshots.replicationState, "verified");
    const [pending] = await tx
      .select({ count: sql<number>`count(*)::int`, issue: sql<string | null>`(array_agg(${snapshots.replicationIssue} ORDER BY ${snapshots.createdAt} DESC))[1]` })
      .from(snapshots)
      .where(and(availableBackup, eq(snapshots.replicationState, "pending")));
    const tested = !settings.lastOffsiteTestAt ? "none" : settings.lastOffsiteTestProof !== proof ? "outdated" : settings.lastOffsiteTestIssue ? "failed" : "passed";
    const scheduled = await newest(tx, eq(snapshots.triggerType, "scheduled"));
    return {
      latest: await newest(tx),
      // Current: made under the settings and keys in force, which can be used now.
      latestOffsite: problem ? null : await newest(tx, verified, eq(snapshots.replicationProof, proof)),
      // History: the newest copy the provider ever confirmed.
      lastVerifiedOffsite: await newest(tx, verified),
      offsiteIdentity: proof,
      offsiteProblem: settings.offsiteEnabled ? problem : null,
      pendingCopies: pending?.count ?? 0,
      pendingIssue: pending?.issue ?? null,
      offsiteTest: tested === "passed" && problem ? "unavailable" : tested,
      nextRunAt: nextScheduledRun(settings.autoBackupEnabled, settings.scheduleHourUtc, scheduled?.createdAt ?? null),
      lastScheduledAt: settings.lastScheduledAt,
      lastScheduledIssue: settings.lastScheduledIssue,
      lastOffsiteTestAt: settings.lastOffsiteTestAt,
      lastOffsiteTestIssue: settings.lastOffsiteTestIssue,
      lastFileCheckAt: settings.lastFileCheckAt,
      lastFileCheck: settings.lastFileCheckDigest ? { digest: settings.lastFileCheckDigest, createdAt: settings.lastFileCheckCreatedAt } : null,
      s3CredentialsOnServer: Boolean(keys),
    };
  }))!;
  return { ...state, freeBytes: disk.bavail * disk.bsize, passphraseOnServer: recovery.configured, recoveryKey: recovery };
}

export async function recordScheduledRun(id: number, issue: string | null) {
  await db.update(backupSettingsTable).set({ lastScheduledAt: new Date(), lastScheduledIssue: issue }).where(eq(backupSettingsTable.id, id));
}
/**
 * Stores a test result only while it describes the settings in force, so a late
 * answer never replaces a newer one. Returns whether it was stored.
 */
export async function recordOffsiteTest(id: number, issue: string | null, identity: string): Promise<boolean> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(${INTEGRATION_LOCK})`);
    await observeServerKeys(tx);
    const [policy] = await tx.select().from(backupSettingsTable).where(eq(backupSettingsTable.id, id)).for("update");
    if (!policy || identityOf(policy, await storageRecord(tx)) !== identity) return false;
    await tx.update(backupSettingsTable).set({ lastOffsiteTestAt: new Date(), lastOffsiteTestIssue: issue, lastOffsiteTestProof: identity }).where(eq(backupSettingsTable.id, id));
    return true;
  });
}
export async function recordFileCheck(digest: string, createdAt: string) {
  const { id } = await getOrCreateBackupSettings();
  await db.update(backupSettingsTable).set({ lastFileCheckAt: new Date(), lastFileCheckDigest: digest, lastFileCheckCreatedAt: createdAt }).where(eq(backupSettingsTable.id, id));
}

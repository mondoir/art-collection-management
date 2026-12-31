import { recordScheduledRun } from "./backup-status";
import { BackupPolicyError } from "./backup-encryption";
import { DamagedSource } from "./backup-source";
import { normalizeUpdateSettings } from "./update-settings";
import { and, desc, eq, sql } from "drizzle-orm";
import {
  db,
  withCollection, MaintenanceBusy,
  backupSettingsTable,
  maintenanceTable,
  backupSnapshotsTable,
} from "@workspace/db";
import { MANIFEST_VERSION } from "./backup-manifest";
import {captureReceipts} from "./receipt-archive";
import {captureRights} from "./portable-history";
import {captureRegister} from "./register-archive";
import {archiveMemory,logicalSizeQuery,requireSpace,StorageTooSmall} from "./backup-capacity";
import {POLICY_LOCK,dueReplicas,retryDue} from "./backup-replication";
import {copyLarge} from "./large-replica";
import {encryptionKey} from "./backup-encryption";
import {DESTINATION_POLICY} from "./recovery-policy";
import {ArchiveBusy,withArchiveSlot} from "./archive-slot";
import {datasetCounts,dropStaged,stageArchive} from "./archive-writer";
import {COMPLETE_FORMAT} from "./archive-container";
import {checkPresent,plannedFiles} from "./backup-source";
import { APP_VERSION } from "./version";
import {prune,publishBackup,holdPublication,availableBackup} from "./backup-publication";
import { logger } from "./logger";

import { ensureSystemDirs } from "./backup-paths";
import { latestReleaseUrl } from "../../../../lib/release-identity.mjs";
export { BACKUP_DIR, UPDATER_DIR, ensureSystemDirs } from "./backup-paths";
export { ARCHIVE_DATASET_MANIFEST } from "./backup-manifest";
export { validateArchiveIntegrity } from "./backup-integrity";
export { hydrateTableDates, restoreBackupArchiveTransactional } from "./backup-restore";
export { encryptPayload, decryptPayload, parseBackupBuffer, parseUploadedBackup, type BackupArchivePayload } from "./backup-codec";

export async function getOrCreateBackupSettings() {
  const [existing] = await db.select().from(backupSettingsTable).orderBy(backupSettingsTable.id).limit(1);
  if (existing?.updateManifestUrl === latestReleaseUrl) return existing;
  return db.transaction(async tx=>{
  await tx.execute(sql`SELECT pg_advisory_xact_lock(8842405)`);
  await normalizeUpdateSettings(tx);
  const [winner]=await tx.select().from(backupSettingsTable).orderBy(backupSettingsTable.id).limit(1);
  if(winner)return winner;
  const [created] = await tx
    .insert(backupSettingsTable)
    .values({ updateManifestUrl: latestReleaseUrl })
    .returning();
  return created!;
  });
}

type SnapshotOptions = {
  triggerType: "manual" | "scheduled" | "pre_upgrade" | "pre_restore";
  passphrase?: string;
  createdBy: string;
  progress?: (done: number, total: number) => void;
};
export function createSnapshotInternal(opts: SnapshotOptions, wait?: number) {
  return withArchiveSlot(async () => {
    try {
      return await captureSnapshot(opts);
    } catch (error) {
      if (!(error instanceof StorageTooSmall)) throw error;
      // Backups past their retention period go first. Then it fits, or it does not.
      await prune((await getOrCreateBackupSettings()).localRetentionDays);
      return captureSnapshot(opts);
    }
  }, wait);
}
const restoreNotice = (memory: number) =>
  memory > archiveMemory()
    ? `The backup is complete. To restore its records the application needs ${(memory / 1024 ** 3 + 0.4).toFixed(1)} GB of memory, more than it has now.`
    : null;
async function captureSnapshot(opts: SnapshotOptions) {
  await db.execute(sql`SELECT pg_advisory_lock_shared(${POLICY_LOCK})`);
  const settings=await getOrCreateBackupSettings();
  const passphrase=await encryptionKey(settings,opts.passphrase);
  ensureSystemDirs();
  await holdPublication();
  const [control]=await db.select({id:maintenanceTable.installationId}).from(maintenanceTable).where(eq(maintenanceTable.id,1));
  if(!control)throw Error("Missing recovery identity");
  let written:string|undefined;
  try{
  // F06: Read all tables inside a single REPEATABLE READ read-only transaction for a consistent MVCC snapshot
  const {staged,counts} = await db.transaction(
    async (tx) => {
      const measured=await tx.execute<{bytes:string}>(logicalSizeQuery());
      const files=await plannedFiles(tx);
      // Reject what is missing, and what does not fit, before reading any file.
      for(const file of files)await checkPresent(file);
      // The records exist twice for a moment: in the working file and in the archive.
      const total=files.reduce((sum,file)=>sum+file.size,0)+2*Number(measured.rows[0]?.bytes);
      await requireSpace(total);
      // R8-03 & R9-02: Derive counts from the single canonical ARCHIVE_DATASET_MANIFEST
      const counts=await datasetCounts(tx);
      const staged=await stageArchive(tx,{
        header:{
          format: COMPLETE_FORMAT,
          manifestVersion: MANIFEST_VERSION,
          createdAt: new Date().toISOString(),
          appVersion: APP_VERSION,
          installationId: control.id,
          recovery: {policy:DESTINATION_POLICY,scheduleHourUtc:settings.scheduleHourUtc},
          register: await captureRegister(tx),
          receipts: await captureReceipts(tx),
          rights: await captureRights(tx),
        },
        counts,
        files,
        project:{
          // The address, and whether outsiders may harvest it, belong to this server alone.
          orgSettings: ({publicBaseUrl: _local, harvestEnabled: _harvest, ...collection})=>collection,
          orgUsers: ({id,identity,email,role,fullName,department,status,createdAt,updatedAt})=>({id,identity,email,role,fullName,department,status,createdAt,updatedAt}),
        },
      },passphrase,opts.progress && (done=>opts.progress!(Math.min(done,total),total)));
      written=staged.path;
      return {staged,counts};
    },
    { isolationLevel: "repeatable read", accessMode: "read only" },
  );
  const notice=restoreNotice(staged.memory);
  if(notice)logger.warn({memory:staged.memory},notice);
  const published=await publishBackup({
    triggerType: opts.triggerType,
    createdBy: opts.createdBy,
    encrypted: Boolean(passphrase),
    recordCountsJson: JSON.stringify(counts),
    recoveryDigest: staged.digest,
  }, staged, settings);
  return {...published,restoreNotice:notice};
  }catch(error){
    // A failed commit, reservation or publication must not leave a full copy behind.
    // Once linked under its reserved name, the bytes stay for startup recovery.
    if(written)await dropStaged(written);
    throw error;
  }
}
/** A fixed word for the screen: error texts may name files. */
function runIssue(error: unknown) {
  if (error instanceof BackupPolicyError) return "passphrase";
  if (error instanceof StorageTooSmall) return "space";
  if (error instanceof DamagedSource) return "files";
  return "failed";
}
export async function runScheduledBackup(){
  return withCollection(async () => {
      const lock = await db.execute<{locked:boolean}>(sql`SELECT pg_try_advisory_lock(8842101) AS locked`);
      if(!lock.rows[0]?.locked) return;
      await db.execute(sql`SELECT pg_advisory_lock_shared(${POLICY_LOCK})`);
      const settings = await getOrCreateBackupSettings();
      const [waiting] = await db.select({id:backupSnapshotsTable.id}).from(backupSnapshotsTable).where(dueReplicas()).limit(1);
      if(waiting) await withArchiveSlot(()=>retryDue(),0);
      if (!settings.autoBackupEnabled) return;
      const now = new Date();
      if (now.getUTCHours() < settings.scheduleHourUtc) return;

      const todayPrefix = now.toISOString().slice(0, 10);
      const [latest] = await db
        .select()
        .from(backupSnapshotsTable)
        .where(and(availableBackup, eq(backupSnapshotsTable.triggerType, "scheduled")))
        .orderBy(desc(backupSnapshotsTable.createdAt))
        .limit(1);

      if (latest && latest.createdAt.toISOString().slice(0, 10) === todayPrefix) {
        return;
      }

      const { snapshot, offsiteError } = await createSnapshotInternal({
        triggerType: "scheduled",
        createdBy: "Automated Daily Scheduler",
      },0).catch(async (error: unknown) => {
        // A busy server tries again shortly. Anything else is shown to the administrator.
        if (!(error instanceof MaintenanceBusy || error instanceof ArchiveBusy))
          await recordScheduledRun(settings.id, runIssue(error));
        throw error;
      });
      await recordScheduledRun(settings.id, null);
      logger.info(
        { filename: snapshot.filename, encrypted: snapshot.encrypted, offsiteError },
        "Completed scheduled daily backup snapshot",
      );
  });
}

const LARGE_COPY_MS = 60_000;
let schedulerTimer: NodeJS.Timeout | null = null;

/** Runs every 15 minutes to execute unattended daily backups when enabled and due. */
export function startBackupScheduler() {
  if (schedulerTimer) return;
  // Apart from the schedule: a large copy can take hours and holds no lease.
  setInterval(() => void copyLarge(), LARGE_COPY_MS).unref();
  const tick = async () => {
    try {
      await runScheduledBackup();
    } catch (err) {
      if (err instanceof MaintenanceBusy || err instanceof ArchiveBusy) logger.info("Scheduled backup deferred while other maintenance or archive work runs");
      else logger.error({ err }, "Scheduled daily backup tick failed");
    }
  };

  // Run initial check shortly after boot (instead of waiting 15 minutes), then every 15 minutes
  const bootCheck = setTimeout(() => void tick(), 10_000);
  bootCheck.unref?.();
  schedulerTimer = setInterval(() => void tick(), 15 * 60 * 1000);
  schedulerTimer.unref?.();
}

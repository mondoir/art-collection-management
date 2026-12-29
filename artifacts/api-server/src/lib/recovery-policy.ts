import { normalizeUpdateSettings } from "./update-settings";
import {eligible,lockAccounts} from "./admin-continuity";
import { createHash } from "node:crypto";
import { and, eq, inArray } from "drizzle-orm";
import {
  db,
  backupSettingsTable,
  backupSnapshotsTable,
  maintenanceTable,
  orgUsersTable,
  orgSettingsTable,
  type OrgUserRow,
  type InsertOrgUserRow,
} from "@workspace/db";
import { jsonChunks } from "./archive-json";
import type { BackupArchivePayload } from "./backup-codec";

export const DESTINATION_POLICY = "destination-accounts-v1";
type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
/** The digest of the decoded archive, equal for any container that carries it. */
export function recoveryDigest(archive: BackupArchivePayload) {
  const hash = createHash("sha256");
  for (const chunk of jsonChunks(archive)) hash.update(chunk);
  return hash.digest("hex");
}
export function validateRecovery(archive: BackupArchivePayload) {
  const policy = archive.recovery;
  if (policy === undefined) return;
  if (
    !policy ||
    policy.policy !== DESTINATION_POLICY ||
    Object.keys(policy).length !== 2 ||
    !Number.isInteger(policy.scheduleHourUtc) ||
    policy.scheduleHourUtc < 0 ||
    policy.scheduleHourUtc > 23 ||
    !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(
      archive.installationId,
    )
  )
    throw Error("Invalid recovery policy.");
}
// Recompressed or re-encrypted containers may carry the same decoded archive.
// An installation label by itself never establishes origin.
export async function sameInstallation(archive: BackupArchivePayload) {
  if (!archive.recovery) return false;
  const [control] = await db
    .select({ id: maintenanceTable.installationId })
    .from(maintenanceTable)
    .where(eq(maintenanceTable.id, 1));
  if (control?.id !== archive.installationId) return false;
  const digest = recoveryDigest(archive);
  const [match] = await db
    .select({ id: backupSnapshotsTable.id })
    .from(backupSnapshotsTable)
    .where(
      and(
        eq(backupSnapshotsTable.recoveryDigest, digest),
        inArray(backupSnapshotsTable.status, [
          "completed",
          "retired",
          "retiring",
        ]),
      ),
    )
    .limit(1);
  return !!match;
}
export interface RecoveryOptions {
  importHour: boolean;
  confirmedForeign: boolean;
}
export async function recoverDestination(
  tx: Tx,
  data: BackupArchivePayload["data"],
  archive: BackupArchivePayload,
  local: boolean,
  operatorId?: number,
  options?: RecoveryOptions,
) {
  await lockAccounts(tx);
  const current = await tx.select().from(orgUsersTable).for("update");
  const byId = new Map(current.map((u) => [u.id, u]));
  const usable = (user:OrgUserRow)=>eligible(user,operatorId===undefined);
  // Offline recovery also requires an existing viable administrator. It never imports a password.
  const owner =
    operatorId === undefined ? current.find(usable) : byId.get(operatorId);
  if (!owner || !usable(owner))
    throw Error("A current recovery administrator is required.");
  if (operatorId !== undefined && !local && !options?.confirmedForeign)
    throw Error("Destination recovery not confirmed.");
  const users: InsertOrgUserRow[] = [];
  for (const user of data.orgUsers) {
    const id = Number(user.id),
      email = String(user.email);
    if (email === owner.email) continue;
    const live = byId.get(id);
    if (
      local &&
      live &&
      live.email === email &&
      live.createdAt.toISOString() === user.createdAt
    ) {
      users.push(live);
      continue;
    }
    users.push({
      id,
      // An earlier archive names no identity. The recovering owner keeps their own.
      ...(typeof user.identity === "string" && user.identity !== owner.identity ? { identity: user.identity } : {}),
      email,
      fullName: String(user.fullName),
      department: typeof user.department === "string" ? user.department : null,
      role: String(user.role),
      status: "suspended",
      passwordHash: null,
      mustChangePassword: true,
    });
  }
  // A foreign user can have the same numeric ID. Never attach the local credential to that record.
  const taken = new Set(users.map((u) => u.id));
  let ownerId = owner.id;
  if (taken.has(ownerId)) {
    ownerId = 1;
    while (taken.has(ownerId)) ownerId++;
  }
  users.push({
    ...owner,
    id: ownerId,
    mustChangePassword: !local || owner.mustChangePassword,
  });
  const [settings] = await tx
    .select({ url: orgSettingsTable.publicBaseUrl })
    .from(orgSettingsTable)
    .limit(1);
  for (const row of data.orgSettings) row.publicBaseUrl = settings?.url ?? null;
  // Release authority is local, never an archive setting.
  await normalizeUpdateSettings(tx);
  if (options?.importHour) {
    if (!archive.recovery) throw Error("No portable schedule.");
    const patch = {
      scheduleHourUtc: archive.recovery.scheduleHourUtc,
      updatedAt: new Date(),
    };
    const [config] = await tx
      .select({ id: backupSettingsTable.id })
      .from(backupSettingsTable)
      .limit(1);
    if (config)
      await tx
        .update(backupSettingsTable)
        .set(patch)
        .where(eq(backupSettingsTable.id, config.id));
    else await tx.insert(backupSettingsTable).values(patch);
  }
  return users;
}

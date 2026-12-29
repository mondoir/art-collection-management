// What a successful test or copy proves: that it was made with one configuration
// of the destination. Every change to the policy or the keys makes a new
// identity, also a change back, so an earlier proof never counts again.
import { createHash } from "node:crypto";
import { sql } from "drizzle-orm";
import { backupSettingsTable, db, type BackupSettingsRow } from "@workspace/db";
import { INTEGRATION_LOCK, observeServerKeys, serverKeyCommitment, storageKeysIn, storageKeysVersion, storageRecord, type Executor, type IntegrationRecord } from "./integration-store";
import type { S3UploadConfig } from "./s3-request";

export function destination(policy: BackupSettingsRow): S3UploadConfig {
  return {
    provider: policy.offsiteProvider,
    endpoint: policy.offsiteEndpoint,
    bucket: policy.offsiteBucket ?? "",
    region: policy.offsiteRegion,
    prefix: policy.offsitePrefix,
    retentionDays: policy.offsiteRetentionDays,
  };
}

export function identityOf(policy: BackupSettingsRow, keys: IntegrationRecord | null): string {
  const identity = [3, policy.offsiteGeneration, policy.offsiteEnabled, policy.encryptionEnabled, destination(policy), storageKeysVersion(keys)];
  return createHash("sha256").update(JSON.stringify(identity)).digest("hex");
}

/**
 * What the parts of an unfinished copy were sent under: the account and the
 * destination. A pause or a retention change does not make them unusable.
 */
function uploadBinding(policy: BackupSettingsRow, keys: IntegrationRecord | null) {
  const { retentionDays: _, ...target } = destination(policy);
  const version = storageKeysVersion(keys);
  return createHash("sha256").update(JSON.stringify([target, version, version.saved ? null : policy.offsiteServerKeys])).digest("hex");
}

async function read(executor: Executor) {
  const [policy] = await executor.select().from(backupSettingsTable).orderBy(backupSettingsTable.id).limit(1);
  return policy && { policy, keys: await storageRecord(executor) };
}
/**
 * One moment of policy, keys and whatever is read beside them. The server's
 * keys are noted first, so a change of them is already part of that moment.
 */
export async function withOffsite<T>(work: (tx: Executor, found: NonNullable<Awaited<ReturnType<typeof read>>>) => Promise<T>): Promise<T | null> {
  await observeServerKeys();
  return db.transaction(async (tx) => {
    const found = await read(tx);
    return found ? work(tx, found) : null;
  }, { isolationLevel: "repeatable read" });
}
const current = () => withOffsite(async (_tx, found) => found);

const MIXED_KEYS = "The storage keys of this server process differ from those in use. Restart every server process with the same keys.";

/** The identity in force, and why the destination cannot be used now, if it cannot. */
export async function offsiteState(tx: Executor, found: NonNullable<Awaited<ReturnType<typeof read>>>) {
  // Server keys are this process's own. They count only if the settings read
  // here were recorded for the same keys, not for those of another process.
  if (!found.keys?.active && found.policy.offsiteServerKeys !== serverKeyCommitment())
    return { identity: identityOf(found.policy, found.keys), keys: null, problem: MIXED_KEYS };
  const { keys, problem } = await storageKeysIn(found.keys, found.policy.offsiteEndpoint);
  return {
    identity: identityOf(found.policy, found.keys),
    keys,
    problem: keys ? null : (problem ?? "Off-site storage keys are not entered."),
  };
}

/**
 * For a decision that removes a local file: the policy and keys cannot change
 * until this transaction ends. Settings saves lock in the same order.
 */
export async function lockOffsite(tx: Executor) {
  await tx.execute(sql`SELECT pg_advisory_xact_lock(${INTEGRATION_LOCK})`);
  await observeServerKeys(tx);
  const [policy] = await tx.select().from(backupSettingsTable).orderBy(backupSettingsTable.id).limit(1).for("update");
  return policy ? { policy, ...(await offsiteState(tx, { policy, keys: await storageRecord(tx) })) } : null;
}

export async function offsiteIdentity(): Promise<string | null> {
  const found = await current();
  return found ? identityOf(found.policy, found.keys) : null;
}

export interface OffsiteOperation {
  /** Recorded with whatever the operation proves. */
  identity: string;
  /** Recorded with an unfinished copy in parts. */
  binding: string;
  policy: BackupSettingsRow;
  /** Destination and keys, fixed for every request of the operation. */
  cfg: S3UploadConfig;
  /** Why nothing can be sent. */
  problem: string | null;
}

/** Fixes what one remote operation uses, before its first request. */
export async function captureOffsite(): Promise<OffsiteOperation | null> {
  return withOffsite(async (tx, found) => {
    const { identity, keys, problem } = await offsiteState(tx, found);
    return { identity, binding: uploadBinding(found.policy, found.keys), policy: found.policy, cfg: { ...destination(found.policy), ...(keys && { credentials: keys }) }, problem };
  });
}

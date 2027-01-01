// The passphrase that encrypts backups. The server variable, set by the
// operator, wins. Otherwise the one entered in the application is used. It is
// stored sealed and never returned.
import { eq, sql } from "drizzle-orm";
import { db, integrationSettingsTable as records } from "@workspace/db";
import { open, seal, SecretUnreadable } from "./secret-box";
import { IntegrationRefused, secretContext, type Integration } from "./integration-input";
import { INTEGRATION_LOCK, type Executor } from "./integration-store";

const NAME = "recovery";
const CONTEXT = secretContext(NAME as Integration, {});
export const MIN_PASSPHRASE = 8;
/** For a passphrase typed for one new backup. Keys already in use keep working. */
export const MIN_MANUAL_PASSPHRASE = 12;
/** A new key entered in the application has to resist guessing. */
export const NEW_PASSPHRASE = 20;

export interface RecoveryKey {
  key: string;
  source: "server" | "app" | "none";
  problem: string | null;
}
const serverKey = () =>
  process.env["MONDOIR_CM_BACKUP_PASSPHRASE"]?.trim() || process.env["ATHAR_BACKUP_PASSPHRASE"]?.trim() || "";

async function record(executor: Executor = db) {
  const [row] = await executor.select().from(records).where(eq(records.name, NAME));
  return row;
}

export async function recoveryKey(): Promise<RecoveryKey> {
  const fixed = serverKey();
  if (fixed) return { key: fixed.length >= MIN_PASSPHRASE ? fixed : "", source: "server", problem: null };
  const row = await record();
  if (!row?.active || !row.secret) return { key: "", source: "none", problem: null };
  try {
    return { key: await open(row.secret, CONTEXT), source: "app", problem: null };
  } catch (error) {
    if (!(error instanceof SecretUnreadable)) throw error;
    return { key: "", source: "app", problem: error.message };
  }
}

export async function describeRecoveryKey() {
  const { key, source, problem } = await recoveryKey();
  const row = await record();
  return { source, configured: Boolean(key), problem, revision: row?.revision ?? 0 };
}

/** Never replaces a key without being told to: earlier backups still need the earlier one. */
export async function saveRecoveryKey(tx: Executor, input: { passphrase?: unknown; replace?: unknown; expectedRevision?: unknown }, actor: string) {
  if (serverKey()) throw new IntegrationRefused("The recovery key is set by the server and cannot be changed here.", 409, "MANAGED_BY_SERVER");
  const passphrase = typeof input.passphrase === "string" ? input.passphrase.trim() : "";
  if (passphrase.length < NEW_PASSPHRASE || passphrase.length > 256 || /[\r\n\0]/.test(passphrase))
    throw new IntegrationRefused(`Use a recovery key of ${NEW_PASSPHRASE} to 256 characters.`);
  await tx.execute(sql`SELECT pg_advisory_xact_lock(${INTEGRATION_LOCK})`);
  const previous = await record(tx);
  if (input.expectedRevision !== (previous?.revision ?? 0))
    throw new IntegrationRefused("The recovery key was changed by someone else. Reload and try again.", 409, "REVISION_CONFLICT");
  if (previous?.active && input.replace !== true)
    throw new IntegrationRefused("A recovery key exists. Confirm that it is to be replaced.", 409, "KEY_EXISTS");
  const value = {
    name: NAME, revision: (previous?.revision ?? 0) + 1, active: true, settings: {},
    secret: await seal(passphrase, CONTEXT), updatedAt: new Date(), updatedBy: actor,
  };
  if (previous) await tx.update(records).set(value).where(eq(records.name, NAME));
  else await tx.insert(records).values(value);
  return { replaced: Boolean(previous?.active) };
}

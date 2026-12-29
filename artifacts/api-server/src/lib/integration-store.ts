// The settings in force for each integration. Settings saved in the application
// are used alone; until then the server variables apply, as before.
import { createHmac } from "node:crypto";
import { eq, inArray, isNull, sql } from "drizzle-orm";
import { db, integrationSettingsTable as records, passwordResetTokensTable as resetTokens } from "@workspace/db";
import { readMailConfig, canonicalUrl, type MailConfig } from "./mail-config";
import { addKey, open, retireKeys, seal, SecretUnreadable } from "./secret-box";
import {
  IntegrationRefused, parseOrigin, parseS3, parseSecret, parseSmtp, secretContext, storageService,
  type Integration, type OriginSettings, type S3Settings, type Secret, type SmtpSettings,
} from "./integration-input";

export const INTEGRATION_LOCK = 8842410;
const SECRET_NAMES: Record<string, string> = { smtp: "mail password", s3: "storage keys", recovery: "backup recovery key" };
export type Source = "app" | "server" | "none";
export type Executor = Pick<typeof db, "select" | "insert" | "update" | "delete" | "execute">;
export type IntegrationRecord = typeof records.$inferSelect;
export interface StorageKeys {
  accessKeyId: string;
  secretAccessKey: string;
}

async function record(name: Integration, executor: Executor = db): Promise<IntegrationRecord | null> {
  const [row] = await executor.select().from(records).where(eq(records.name, name));
  return row ?? null;
}
const active = async (name: Integration) => {
  const row = await record(name);
  return row?.active ? row : null;
};
async function secretOf(name: Integration, row: IntegrationRecord): Promise<Secret | null> {
  return row.secret ? (JSON.parse(await open(row.secret, secretContext(name, row.settings))) as Secret) : null;
}

/** The address used in email links. A server variable always wins. */
export async function resolveOrigin(row?: IntegrationRecord | null): Promise<{ publicUrl: string | null; source: Source }> {
  const fixed = process.env["MONDOIR_CM_PUBLIC_URL"]?.trim();
  if (fixed) return { publicUrl: canonicalUrl(fixed), source: "server" };
  const found = row === undefined ? await active("origin") : row?.active ? row : null;
  return found ? { publicUrl: (found.settings as OriginSettings).publicUrl, source: "app" } : { publicUrl: null, source: "none" };
}

export async function resolveMail(): Promise<{ config: MailConfig | null; problem: string | null; source: Source }> {
  // One statement, so the server and the link address are of the same version.
  const rows = await db.select().from(records).where(inArray(records.name, ["smtp", "origin"]));
  const row = rows.find((r) => r.name === "smtp" && r.active);
  if (!row) {
    const server = readMailConfig();
    return { ...server, source: server.config || server.problem ? "server" : "none" };
  }
  const settings = row.settings as SmtpSettings;
  const off = (problem: string | null) => ({ config: null, problem, source: "app" as const });
  if (!settings.enabled) return off(null);
  const { publicUrl } = await resolveOrigin(rows.find((r) => r.name === "origin") ?? null);
  if (!publicUrl) return off("Enter the https address of this installation.");
  let password = "";
  try {
    password = (await secretOf("smtp", row))?.["password"] ?? "";
  } catch (error) {
    if (!(error instanceof SecretUnreadable)) throw error;
    return off(error.message);
  }
  if (settings.user && !password) return off("Enter the mail password.");
  const { enabled: _enabled, ...server } = settings;
  return { config: { ...server, password, publicUrl, checkDestination: true }, problem: null, source: "app" };
}

/** Settings typed but not saved, for a test. A saved password is used only for the same server and user. */
export async function candidateMail(input: Record<string, unknown>): Promise<MailConfig> {
  const settings = parseSmtp({ ...input, enabled: true });
  let password = "";
  if (settings.user) {
    password = parseSecret("smtp", input)?.["password"] ?? "";
    if (!password) {
      const row = await active("smtp");
      if (row?.secret && secretContext("smtp", row.settings) === secretContext("smtp", settings)) password = (await secretOf("smtp", row))?.["password"] ?? "";
    }
    if (!password) throw new IntegrationRefused("Enter the password for this mail server.");
  }
  const { enabled: _enabled, ...server } = settings;
  return { ...server, password, publicUrl: "", checkDestination: true };
}

function serverKeys(): StorageKeys | null {
  const accessKeyId = (process.env["MONDOIR_CM_S3_ACCESS_KEY_ID"] || process.env["ATHAR_S3_ACCESS_KEY_ID"])?.trim();
  const secretAccessKey = (process.env["MONDOIR_CM_S3_SECRET_ACCESS_KEY"] || process.env["ATHAR_S3_SECRET_ACCESS_KEY"])?.trim();
  return accessKeyId && secretAccessKey ? { accessKeyId, secretAccessKey } : null;
}

export async function resolveStorageKeys(endpoint: string | null | undefined, executor: Executor = db) {
  return storageKeysIn(await record("s3", executor), endpoint);
}

/** The keys one stored record gives for a destination, without reading it again. */
export async function storageKeysIn(row: IntegrationRecord | null, endpoint: string | null | undefined): Promise<{ keys: StorageKeys | null; problem: string | null; source: Source }> {
  if (!row?.active) {
    const keys = serverKeys();
    return { keys, problem: null, source: keys ? "server" : "none" };
  }
  const none = (problem: string) => ({ keys: null, problem, source: "app" as const });
  const entered = storageService((row.settings as S3Settings).endpoint);
  if (entered !== storageService(endpoint)) return none("The storage keys were entered for a different endpoint. Enter the keys for this destination.");
  try {
    const keys = (await secretOf("s3", row)) as StorageKeys | null;
    return keys ? { keys, problem: null, source: "app" } : none("Off-site storage keys are not entered.");
  } catch (error) {
    if (!(error instanceof SecretUnreadable)) throw error;
    return none(error.message);
  }
}

/**
 * What changes whenever saved keys do. Server keys are tracked by the
 * generation instead (see observeServerKeys), so nothing here is derived from a secret.
 */
export function storageKeysVersion(row: IntegrationRecord | null) {
  return { revision: row?.revision ?? 0, saved: Boolean(row?.active) };
}

/** Keyed with a server secret, so the stored value cannot be used to test guesses. */
export function serverKeyCommitment(): string | null {
  const keys = serverKeys();
  const key = process.env["SESSION_SECRET"] || "mondoir-offsite-development";
  return keys ? createHmac("sha256", key).update(JSON.stringify(["offsite-server-keys", keys.accessKeyId, keys.secretAccessKey])).digest("hex") : null;
}

/**
 * Server keys can change between restarts without any saved setting changing.
 * Each change raises the off-site generation, also a change back, so earlier
 * tests and copies never count for other credentials.
 */
export async function observeServerKeys(executor: Executor = db) {
  if ((await record("s3", executor))?.active) return;
  const seen = serverKeyCommitment();
  await executor.execute(sql`UPDATE backup_settings SET offsite_server_keys = ${seen}, offsite_generation = offsite_generation + 1
    WHERE id = (SELECT min(id) FROM backup_settings) AND offsite_server_keys IS DISTINCT FROM ${seen}::text`);
}
export const storageRecord = (executor: Executor = db) => record("s3", executor);

/** Everything the administrator may see. There is no way to read a secret back. */
export async function describeIntegration(name: Integration) {
  const row = await record(name);
  let secret: "set" | "unreadable" | "none" = "none";
  if (row?.active && row.secret) {
    secret = await secretOf(name, row).then(() => "set" as const, (error) => {
      if (error instanceof SecretUnreadable) return "unreadable" as const;
      throw error;
    });
  }
  const server =
    name === "smtp" ? Boolean(process.env["MONDOIR_CM_SMTP_HOST"]?.trim())
    : name === "s3" ? Boolean(serverKeys())
    : Boolean(process.env["MONDOIR_CM_PUBLIC_URL"]?.trim());
  // The operator's address cannot be replaced; the other server settings can.
  const locked = name === "origin" && server;
  const source: Source = row?.active && !locked ? "app" : server ? "server" : "none";
  const serverOrigin = source === "server" && name === "origin" ? { publicUrl: process.env["MONDOIR_CM_PUBLIC_URL"]!.trim() } : null;
  return {
    name,
    source,
    serverAvailable: server,
    locked,
    revision: row?.revision ?? 0,
    settings: source === "app" ? row!.settings : serverOrigin,
    secret,
    updatedAt: row?.updatedAt ?? null,
    updatedBy: row?.updatedBy ?? null,
  };
}

async function locked(tx: Executor, name: Integration, expected: unknown) {
  await tx.execute(sql`SELECT pg_advisory_xact_lock(${INTEGRATION_LOCK})`);
  const row = await record(name, tx);
  if (typeof expected !== "number" || expected !== (row?.revision ?? 0))
    throw new IntegrationRefused("These settings were changed by someone else. Reload and try again.", 409, "REVISION_CONFLICT");
  return row;
}
async function write(tx: Executor, name: Integration, previous: IntegrationRecord | null, value: Pick<IntegrationRecord, "active" | "settings" | "secret" | "updatedBy">) {
  const next = { ...value, name, revision: (previous?.revision ?? 0) + 1, updatedAt: new Date() };
  if (previous) await tx.update(records).set(next).where(eq(records.name, name));
  else await tx.insert(records).values(next);
  return next.revision;
}

/**
 * Links in email lead wherever this says, so it is accepted only from an
 * administrator who is using the application at that very address. The browser
 * states that address itself; a page elsewhere cannot.
 */
async function adoptOrigin(tx: Executor, previous: IntegrationRecord | null, publicUrl: string, requestOrigin: string | undefined) {
  if (previous?.active && (previous.settings as OriginSettings).publicUrl === publicUrl) return;
  if (requestOrigin !== new URL(publicUrl).origin)
    throw new IntegrationRefused("Open the application at that address and save from there, or set MONDOIR_CM_PUBLIC_URL on the server.", 409, "ORIGIN_UNPROVEN");
  // Links sent under the earlier address stop working.
  await tx.delete(resetTokens).where(isNull(resetTokens.usedAt));
}

/** The mail server and the link address change together or not at all. */
export async function saveMail(tx: Executor, input: Record<string, unknown>, actor: string, requestOrigin: string | undefined) {
  if (!process.env["MONDOIR_CM_PUBLIC_URL"]?.trim()) {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(${INTEGRATION_LOCK})`);
    const origin = await record("origin", tx);
    const unchanged = origin?.active && (origin.settings as OriginSettings).publicUrl === parseOrigin(input).publicUrl;
    if (unchanged) await locked(tx, "origin", input["expectedOriginRevision"]);
    else await saveIntegration(tx, "origin", input, input["expectedOriginRevision"], actor, requestOrigin);
  }
  return saveIntegration(tx, "smtp", { ...input, enabled: true }, input["expectedRevision"], actor);
}

/** One transaction: the settings and their secret change together or not at all. */
export async function saveIntegration(tx: Executor, name: Integration, input: Record<string, unknown>, expected: unknown, actor: string, requestOrigin?: string) {
  if (name === "origin" && process.env["MONDOIR_CM_PUBLIC_URL"]?.trim())
    throw new IntegrationRefused("The address is fixed by the server setting MONDOIR_CM_PUBLIC_URL.", 409, "MANAGED_BY_SERVER");
  const settings: Record<string, unknown> =
    name === "smtp" ? parseSmtp(input) : name === "s3" ? parseS3(input) : parseOrigin(input);
  const previous = await locked(tx, name, expected);
  // Turning email off is a pause: the server and its password are kept.
  if (name === "smtp" && settings["enabled"] === false && previous?.active && (previous.settings as SmtpSettings).host) {
    const paused = { ...previous.settings, enabled: false };
    return { revision: await write(tx, name, previous, { active: true, settings: paused, secret: previous.secret, updatedBy: actor }), secretChanged: false };
  }
  if (name === "origin") await adoptOrigin(tx, previous, settings["publicUrl"] as string, requestOrigin);
  const supplied = parseSecret(name, input);
  const needsSecret = name === "s3" || (name === "smtp" && settings["enabled"] === true && settings["user"] !== "");
  let secret = null;
  let secretChanged = false;
  if (needsSecret && supplied) {
    secret = await seal(JSON.stringify(supplied), secretContext(name, settings));
    secretChanged = true;
  } else if (needsSecret) {
    const unchanged = previous?.active && previous.secret && secretContext(name, previous.settings) === secretContext(name, settings);
    if (!unchanged) throw new IntegrationRefused(name === "s3" ? "Enter both storage keys for this destination." : "Enter the password for this mail server.");
    // Refuse to carry forward a secret that this installation can no longer read.
    await secretOf(name, previous);
    secret = previous.secret;
  }
  const revision = await write(tx, name, previous, { active: true, settings, secret, updatedBy: actor });
  return { revision, secretChanged };
}

/** Forget what was entered. Server variables, where present, apply again. */
export async function clearIntegration(tx: Executor, name: Integration, expected: unknown, actor: string) {
  const previous = await locked(tx, name, expected);
  if (!previous?.active) throw new IntegrationRefused("Nothing was entered in the application.", 409, "NOTHING_TO_CLEAR");
  return { revision: await write(tx, name, previous, { active: false, settings: {}, secret: null, updatedBy: actor }) };
}

/**
 * Encrypt every stored secret under a new key. Everything happens under the lock
 * that saving a secret takes, so rotations follow one another across processes
 * and no secret can be sealed with the replaced key meanwhile. The database is
 * the only record of which keys are in use: stopping at any point leaves every
 * secret with a key that is still there.
 */
export async function rotateSecretKey(run: (work: (tx: Executor) => Promise<number>) => Promise<number>): Promise<number> {
  return run(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(${INTEGRATION_LOCK})`);
    const stored = (await tx.select().from(records)).filter((row) => row.secret);
    const readable: { name: string; context: string; plain: string }[] = [];
    const unreadable: string[] = [];
    for (const row of stored) {
      const context = secretContext(row.name as Integration, row.settings);
      try {
        readable.push({ name: row.name, context, plain: await open(row.secret!, context) });
      } catch (error) {
        if (!(error instanceof SecretUnreadable)) throw error;
        unreadable.push(SECRET_NAMES[row.name] ?? row.name);
      }
    }
    if (unreadable.length)
      throw new IntegrationRefused(`Nothing was changed. This cannot be read and has to be entered again first: ${unreadable.join(", ")}.`, 409, "ROTATION_BLOCKED");
    await retireKeys(new Set(stored.map((row) => row.secret!.keyId)));
    await addKey();
    for (const { name, context, plain } of readable)
      await tx.update(records).set({ secret: await seal(plain, context) }).where(eq(records.name, name));
    return readable.length;
  });
}

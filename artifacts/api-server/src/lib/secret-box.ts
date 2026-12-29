// Authenticated encryption for integration credentials. The master keys live in
// private files beside the collection data: never in the database, never in a
// collection archive, and never returned by any request.
//
// Each key has its own numbered file, created once and never rewritten, so two
// processes adding keys at the same moment cannot lose one another's. The highest
// number is used for new secrets. An older key is removed only by retireKeys.
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { chmod, link, mkdir, open as openFile, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";

export interface SealedSecret {
  format: 1;
  keyId: string;
  nonce: string;
  data: string;
}
/** The key cannot be read or does not match. The text is safe to show. */
export class SecretUnreadable extends Error {
  readonly statusCode = 409;
  readonly code = "SECRET_UNREADABLE";
  constructor() {
    super("The stored credential cannot be read on this installation. Enter it again.");
  }
}

/** How long a replaced key is kept for requests that are still using it. */
export const KEY_GRACE_MS = 24 * 60 * 60_000;

interface Key {
  id: string;
  key: string;
  sequence: number;
  file: string;
}
const KEY_FILE = /^(\d{12})\.key$/;
const keyId = (key: string) => createHash("sha256").update(key).digest("hex").slice(0, 16);

export function secretsDir(env: NodeJS.ProcessEnv = process.env): string {
  return env["MONDOIR_CM_SECRETS_DIR"] || path.join(env["MONDOIR_CM_DATA_DIR"] || path.resolve(process.cwd(), "data"), "secrets");
}
const keysDir = () => path.join(secretsDir(), "integration-keys");
/** The single file written by the first builds. Read, never written. */
const earlierFile = () => path.join(secretsDir(), "integration-keys.json");

const missing = (error: unknown) => (error as NodeJS.ErrnoException).code === "ENOENT";

/** Every key present, oldest first. The last one is the current key. */
async function readKeys(): Promise<Key[]> {
  const keys: Key[] = [];
  try {
    const ring = JSON.parse(await readFile(earlierFile(), "utf8")) as { current: string; keys: Record<string, string> };
    if (!ring?.keys?.[ring.current]) throw new SecretUnreadable();
    for (const [id, key] of Object.entries(ring.keys)) keys.push({ id, key, sequence: id === ring.current ? 0 : -1, file: earlierFile() });
  } catch (error) {
    if (!missing(error)) throw error;
  }
  let names: string[] = [];
  try {
    names = await readdir(keysDir());
  } catch (error) {
    if (!missing(error)) throw error;
  }
  for (const name of names) {
    const found = KEY_FILE.exec(name);
    if (!found) continue;
    const file = path.join(keysDir(), name);
    try {
      const key = (await readFile(file, "utf8")).trim();
      keys.push({ id: keyId(key), key, sequence: Number(found[1]), file });
    } catch (error) {
      // Retired between the listing and the read.
      if (!missing(error)) throw error;
    }
  }
  return keys.sort((a, b) => a.sequence - b.sequence);
}

/** A new entry survives a power cut only once its directory has been written out. */
async function syncDirectory(directory: string): Promise<void> {
  if (process.platform === "win32") return;
  const handle = await openFile(directory, "r");
  try {
    await handle.sync();
  } finally {
    await handle.close();
  }
}

/** Returns null when another process has already taken this number. */
async function createKey(sequence: number): Promise<string | null> {
  const directory = keysDir();
  await mkdir(directory, { recursive: true, mode: 0o700 });
  await chmod(secretsDir(), 0o700);
  await chmod(directory, 0o700);
  const key = randomBytes(32).toString("base64");
  const target = path.join(directory, `${String(sequence).padStart(12, "0")}.key`);
  const staged = `${target}.${randomBytes(6).toString("hex")}`;
  await writeFile(staged, key, { mode: 0o600, flag: "wx", flush: true });
  try {
    // The key appears complete or not at all, and never replaces another.
    await link(staged, target);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "EEXIST") return null;
    throw error;
  } finally {
    await rm(staged, { force: true });
  }
  await syncDirectory(directory);
  await syncDirectory(secretsDir());
  return keyId(key);
}

async function currentKey(): Promise<Key> {
  const present = (await readKeys()).at(-1);
  if (present) return present;
  // Processes starting together agree on whichever of them was first.
  await createKey(1);
  return (await readKeys()).at(-1)!;
}

/** Create the key at startup, so it exists before the first credential is entered. */
export async function ensureSecretKey(): Promise<void> {
  await currentKey();
}

export async function seal(plaintext: string, context: string): Promise<SealedSecret> {
  const current = await currentKey();
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", Buffer.from(current.key, "base64"), nonce);
  cipher.setAAD(Buffer.from(context));
  const data = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final(), cipher.getAuthTag()]);
  return { format: 1, keyId: current.id, nonce: nonce.toString("base64"), data: data.toString("base64") };
}

export async function open(box: SealedSecret, context: string): Promise<string> {
  const key = (await readKeys()).find((candidate) => candidate.id === box.keyId)?.key;
  if (!key || box.format !== 1) throw new SecretUnreadable();
  try {
    const data = Buffer.from(box.data, "base64");
    const decipher = createDecipheriv("aes-256-gcm", Buffer.from(key, "base64"), Buffer.from(box.nonce, "base64"), { authTagLength: 16 });
    decipher.setAAD(Buffer.from(context));
    decipher.setAuthTag(data.subarray(-16));
    return Buffer.concat([decipher.update(data.subarray(0, -16)), decipher.final()]).toString("utf8");
  } catch {
    throw new SecretUnreadable();
  }
}

/** Add a new current key. No key is removed. */
export async function addKey(): Promise<string> {
  for (;;) {
    const id = await createKey(Math.max(0, (await currentKey()).sequence) + 1);
    if (id) return id;
  }
}

/**
 * Remove keys that no stored secret uses and that were replaced long enough ago.
 * The caller holds the lock under which secrets are sealed and passes the key of
 * every stored secret.
 */
export async function retireKeys(inUse: ReadonlySet<string>, now = Date.now()): Promise<void> {
  const keys = await readKeys();
  const replacedBefore = async (index: number) => now - (await stat(keys[index + 1]!.file)).mtimeMs >= KEY_GRACE_MS;
  const kept = new Set<string>();
  const spare: string[] = [];
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i]!;
    if (i === keys.length - 1 || inUse.has(key.id) || !(await replacedBefore(i))) kept.add(key.file);
    else spare.push(key.file);
  }
  // The earlier single file goes only when none of its keys is needed.
  for (const file of new Set(spare)) if (!kept.has(file)) await rm(file, { force: true });
}

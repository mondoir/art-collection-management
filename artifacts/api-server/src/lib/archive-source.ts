import crypto from "node:crypto";
import { constants, type FileHandle } from "node:fs/promises";
import { open, unlink } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import zlib from "node:zlib";
import { deriveKey } from "./derive-key";
import { parseArchive } from "./archive-json";
import { openSealed, SEALED_MAGIC, TAG } from "./archive-cipher";
import { readContainer, type OpenArchive } from "./archive-container";
import { isTar, RECORD } from "./archive-tar";
import { BACKUP_DIR } from "./backup-paths";
import {
  admitArchive,
  MAX_BACKUP_DECOMPRESSED_BYTES,
  MAX_LEGACY_BYTES,
  requireSpace,
} from "./backup-capacity";
import type { BackupArchivePayload } from "./backup-codec";

export const MAGIC = "ATHARENC1";
export const HEADER = 53; // magic 9, salt 16, iv 12, tag 16
const CHUNK = 256 * 1024;

/** Archive bytes that can be read more than once without holding them all. */
export interface ArchiveSource {
  size: number;
  read(start?: number, end?: number): AsyncIterable<Buffer>;
}
export function fromBuffer(raw: Buffer): ArchiveSource {
  return {
    size: raw.length,
    async *read(start = 0, end = raw.length) {
      for (let i = start; i < end; i += CHUNK) {
        yield raw.subarray(i, Math.min(end, i + CHUNK));
        await new Promise(setImmediate);
      }
    },
  };
}
export function fromFile(file: FileHandle, size: number): ArchiveSource {
  return {
    size,
    async *read(start = 0, end = size) {
      while (start < end) {
        const chunk = Buffer.allocUnsafe(Math.min(CHUNK, end - start));
        const { bytesRead } = await file.read(chunk, 0, chunk.length, start);
        if (!bytesRead) throw Error("Archive truncated.");
        start += bytesRead;
        yield chunk.subarray(0, bytesRead);
      }
    },
  };
}
/**
 * Receive an upload on disk. The name is removed before the first byte, so a
 * crash at any point returns the space and leaves nothing to clean up.
 */
export async function spool(input: AsyncIterable<Buffer>, declared: number) {
  await requireSpace(declared);
  const name = path.join(BACKUP_DIR, `.upload-${crypto.randomUUID()}`);
  const file = await open(
    name,
    constants.O_RDWR | constants.O_CREAT | constants.O_EXCL,
    0o600,
  );
  try {
    await unlink(name);
    let size = 0;
    let checked = declared;
    for await (const chunk of input) {
      size += chunk.length;
      // A sender that declares no size is measured as it goes.
      if (size > checked) {
        await requireSpace(SPACE_STEP);
        checked = size + SPACE_STEP;
      }
      await file.writeFile(chunk);
    }
    return { file, source: fromFile(file, size) };
  } catch (error) {
    await file.close();
    throw error;
  }
}
const SPACE_STEP = 64 * 1024 * 1024;

async function head(source: ArchiveSource, length: number) {
  const parts: Buffer[] = [];
  let size = 0;
  for await (const chunk of source.read()) {
    parts.push(chunk);
    size += chunk.length;
    if (size >= length) break;
  }
  return Buffer.concat(parts).subarray(0, length);
}
async function* decrypted(source: ArchiveSource, key: Buffer, header: Buffer) {
  const decipher = crypto.createDecipheriv(
    "aes-256-gcm",
    key,
    header.subarray(25, 37),
    { authTagLength: TAG },
  );
  decipher.setAuthTag(header.subarray(37, HEADER));
  for await (const chunk of source.read(HEADER)) yield decipher.update(chunk);
  yield decipher.final();
}
/** Expand with a hard output limit and hand the chunks to one consumer. */
async function expand<T>(
  read: () => AsyncIterable<Buffer>,
  consume: (chunks: AsyncIterable<Buffer>) => Promise<T>,
): Promise<T> {
  let first: Buffer | undefined;
  for await (const chunk of read())
    if (chunk.length) {
      first = chunk;
      break;
    }
  const zipped = first?.[0] === 0x1f && first[1] === 0x8b;
  let result!: T;
  async function bounded(chunks: AsyncIterable<Buffer>) {
    result = await consume(
      (async function* () {
        let bytes = 0;
        for await (const chunk of chunks) {
          bytes += chunk.length;
          if (bytes > MAX_BACKUP_DECOMPRESSED_BYTES)
            throw new Error(
              "Backup archive exceeds the 256 MB decompressed safety limit.",
            );
          yield chunk;
        }
      })(),
    );
  }
  const input = Readable.from(read(), { objectMode: false });
  // Archives from before compression was introduced are plain JSON.
  if (zipped)
    await pipeline(input, zlib.createGunzip({ chunkSize: CHUNK }), bounded);
  else await pipeline(input, bounded);
  return result;
}
/** Open a backup of any generation. */
export async function openArchive(
  source: ArchiveSource,
  passphrase?: string,
  progress?: (bytes: number) => void,
): Promise<OpenArchive> {
  const start = await head(source, RECORD);
  if (start.toString("latin1", 0, SEALED_MAGIC.length) === SEALED_MAGIC) {
    if (!passphrase?.trim()) throw encrypted();
    const plain = await openSealed(source, passphrase.trim());
    return readContainer(plain, progress);
  }
  if (isTar(start)) return readContainer(source, progress);
  return { archive: await readLegacy(source, passphrase) };
}
const encrypted = () =>
  new Error(
    "This backup archive is encrypted with AES-256-GCM. Please provide your recovery passphrase.",
  );
/**
 * Archives up to version 1.0.78 are one JSON document with every file inside.
 * Three passes over the same bytes: authenticate, measure, then parse. Nothing
 * is decompressed before authentication or parsed before memory is admitted.
 */
async function readLegacy(
  source: ArchiveSource,
  passphrase?: string,
): Promise<BackupArchivePayload> {
  if (source.size > MAX_LEGACY_BYTES)
    throw Error("The file is too large for a backup of an earlier version.");
  const header = await head(source, HEADER);
  let read = () => source.read();
  if (header.subarray(0, MAGIC.length).toString("utf8") === MAGIC) {
    if (!passphrase?.trim()) throw encrypted();
    if (header.length < HEADER) throw new Error("Archive truncated.");
    const key = await deriveKey(passphrase.trim(), header.subarray(9, 25), 32);
    try {
      for await (const _ of decrypted(source, key, header));
    } catch {
      throw new Error(
        "Decryption failed. Verify that the recovery passphrase is correct.",
      );
    }
    read = () => decrypted(source, key, header);
  }
  const need = await expand(read, async (chunks) => {
    const count = new Tally();
    for await (const chunk of chunks) count.add(chunk);
    return count;
  });
  admitArchive(need);
  const parsed = await expand(read, parseArchive);
  if (
    parsed?.format !== "athar-backup-v1" ||
    !parsed.data ||
    !Array.isArray(parsed.data.artworks)
  )
    throw new Error("Unrecognized backup archive format.");
  return parsed;
}
/** Expanded bytes, and the separators that become objects once parsed. */
export class Tally {
  bytes = 0;
  values = 0;
  add(chunk: Buffer) {
    this.bytes += chunk.length;
    for (let i = 0; i < chunk.length; i++) {
      const c = chunk[i]!;
      if (c === 44 || c === 91 || c === 123) this.values++;
    }
  }
}

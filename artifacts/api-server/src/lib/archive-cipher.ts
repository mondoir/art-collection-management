import crypto from "node:crypto";
import type { ArchiveSource } from "./archive-source";
import { deriveKey } from "./derive-key";

/**
 * Encryption in separately authenticated blocks, so an archive of any size can
 * be checked and read from any position with one block in memory. The number of
 * each block and a mark on the last one are part of its nonce: a block that is
 * changed, moved, repeated or missing does not decrypt.
 */
export const SEALED_MAGIC = "ATHARENC2";
const SALT = 16;
const PREFIX = 7;
const HEAD = SEALED_MAGIC.length + SALT + PREFIX;
export const TAG = 16;
export const BLOCK = 256 * 1024;

export class SealBroken extends Error {
  constructor(first: boolean) {
    super(
      first
        ? "Decryption failed. Verify that the recovery passphrase is correct."
        : "Decryption failed. The backup file is damaged or incomplete.",
    );
  }
}
function nonce(prefix: Buffer, index: number, last: boolean) {
  const out = Buffer.alloc(12);
  prefix.copy(out);
  out.writeUInt32BE(index, PREFIX);
  out[11] = last ? 1 : 0;
  return out;
}
/** Exact blocks. The last one is marked and may be short or empty. */
async function* split(input: AsyncIterable<Buffer>) {
  let parts: Buffer[] = [];
  let size = 0;
  for await (const chunk of input) {
    let at = 0;
    while (at < chunk.length) {
      // A full block is sent only when more follows, or the end has no mark.
      if (size === BLOCK) {
        yield { block: Buffer.concat(parts, size), last: false };
        parts = [];
        size = 0;
      }
      const piece = chunk.subarray(at, at + BLOCK - size);
      parts.push(piece);
      size += piece.length;
      at += piece.length;
    }
  }
  yield { block: Buffer.concat(parts, size), last: true };
}
async function* sealWith(input: AsyncIterable<Buffer>, key: Buffer, head: Buffer) {
  yield head;
  let index = 0;
  for await (const { block, last } of split(input)) {
    const cipher = crypto.createCipheriv(
      "aes-256-gcm",
      key,
      nonce(head.subarray(-PREFIX), index++, last),
    );
    cipher.setAAD(head);
    yield Buffer.concat([cipher.update(block), cipher.final(), cipher.getAuthTag()]);
  }
}
export async function* seal(input: AsyncIterable<Buffer>, passphrase: string) {
  const salt = crypto.randomBytes(SALT);
  const key = await deriveKey(passphrase, salt, 32);
  yield* sealWith(
    input,
    key,
    Buffer.concat([Buffer.from(SEALED_MAGIC), salt, crypto.randomBytes(PREFIX)]),
  );
}
/** For a working file of this process. The key is never stored. */
export function temporarySeal() {
  const key = crypto.randomBytes(32);
  const head = crypto.randomBytes(HEAD);
  return {
    seal: (input: AsyncIterable<Buffer>) => sealWith(input, key, head),
    open: (source: ArchiveSource) => unsealed(source, key, head),
  };
}
export async function openSealed(source: ArchiveSource, passphrase: string) {
  const parts: Buffer[] = [];
  for await (const part of source.read(0, Math.min(HEAD, source.size))) parts.push(part);
  const head = Buffer.concat(parts);
  if (head.length < HEAD) throw Error("Archive truncated.");
  const salt = head.subarray(SEALED_MAGIC.length, SEALED_MAGIC.length + SALT);
  return unsealed(source, await deriveKey(passphrase, salt, 32), head);
}
function unsealed(source: ArchiveSource, key: Buffer, head: Buffer): ArchiveSource {
  const body = source.size - HEAD;
  const blocks = Math.ceil(body / (BLOCK + TAG));
  const rest = body - (blocks - 1) * (BLOCK + TAG);
  if (body < TAG || rest < TAG) throw Error("Archive truncated.");
  const size = body - blocks * TAG;
  async function* read(start = 0, end = size): AsyncGenerator<Buffer> {
    if (start < 0 || end > size) throw Error("Archive truncated.");
    let index = Math.floor(start / BLOCK);
    let skip = start - index * BLOCK;
    let left = end - start;
    // The whole archive is one read, so that its end is always checked.
    const stop = Math.min(blocks, Math.max(index + 1, Math.ceil(end / BLOCK)));
    const until = end === size ? blocks : stop;
    let parts: Buffer[] = [];
    let held = 0;
    const input = source.read(
      HEAD + index * (BLOCK + TAG),
      Math.min(source.size, HEAD + until * (BLOCK + TAG)),
    );
    const open = (raw: Buffer) => {
      const last = index === blocks - 1;
      const decipher = crypto.createDecipheriv(
        "aes-256-gcm",
        key,
        nonce(head.subarray(-PREFIX), index, last),
        { authTagLength: TAG },
      );
      decipher.setAAD(head);
      decipher.setAuthTag(raw.subarray(-TAG));
      let plain: Buffer;
      try {
        plain = Buffer.concat([decipher.update(raw.subarray(0, -TAG)), decipher.final()]);
      } catch {
        throw new SealBroken(index === 0);
      }
      index++;
      const out = plain.subarray(skip, skip + left);
      skip = 0;
      left -= out.length;
      return out;
    };
    for await (const chunk of input) {
      let at = 0;
      while (at < chunk.length) {
        const piece = chunk.subarray(at, at + BLOCK + TAG - held);
        parts.push(piece);
        held += piece.length;
        at += piece.length;
        if (held === BLOCK + TAG) {
          const out = open(Buffer.concat(parts, held));
          parts = [];
          held = 0;
          if (out.length) yield out;
        }
      }
    }
    if (held) {
      const out = open(Buffer.concat(parts, held));
      if (out.length) yield out;
    }
    if (left) throw Error("Archive truncated.");
  }
  return { size, read };
}

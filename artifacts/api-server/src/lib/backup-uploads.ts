import { createHash, randomUUID } from "node:crypto";
import { constants } from "node:fs";
import {
  open,
  readdir,
  rename,
  stat,
  unlink,
  type FileHandle,
} from "node:fs/promises";
import path from "node:path";
import { BACKUP_DIR } from "./backup-paths";
import { requireSpace } from "./backup-capacity";
import { exclusive, UploadBusy, UploadProblem } from "./backup-upload-lock";

// The directory entry is the commit record. Bytes after its offset did not
// commit. Old unjournalled uploads can expire but cannot be trusted to resume.
// An upload belongs to one person and one collection. A restore replaces the
// collection, so from that moment earlier files cannot be found.
const NAME =
  /^\.upload-([0-9a-f-]{36})\.(\d+)-(\d+)-([0-9a-f-]{36})(?:\.(\d+)(?:\.([0-9a-f]{64}))?)?$/;
// Files of earlier versions, named by account number. Never read, only removed.
const EARLIER = /^\.upload-\d+-\d+-[0-9a-f-]{36}(?:\.\d+(?:\.[0-9a-f]{64})?)?$/;
export interface UploadOwner {
  identity: string;
  generation: number;
}
const KEEP_MS = 24 * 60 * 60_000;
export const PART_LIMIT = 16 * 1024 * 1024;
const invalid = () =>
  new UploadProblem(
    409,
    "The stored upload has changed. Select the file again.",
  );
const wrongLength = () =>
  new UploadProblem(400, "The part does not match the announced length.");
const location = (name: string) => path.join(BACKUP_DIR, name);
const entry = (
  owner: UploadOwner,
  size: number,
  id: string,
  offset: number,
  hash?: string,
) =>
  location(`.upload-${owner.identity}.${owner.generation}-${size}-${id}.${offset}${hash ? "." + hash : ""}`);
const belongs = (match: RegExpExecArray | null, owner: UploadOwner) =>
  match?.[1] === owner.identity && Number(match[2]) === owner.generation;
async function syncDirectory() {
  const dir = await open(BACKUP_DIR, "r");
  try {
    await dir.sync();
  } finally {
    await dir.close();
  }
}
async function outdated(file: string) {
  try {
    return Date.now() - (await stat(file)).mtimeMs > KEEP_MS;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return false;
    throw err;
  }
}
/**
 * Removes what is a day old or was prepared for a collection that has since been
 * replaced. Files for this collection or a later one are never taken as superseded.
 */
export async function expireUploads(generation: number) {
  for (const name of await readdir(BACKUP_DIR)) {
    const parts = NAME.exec(name);
    const superseded = () => (parts ? Number(parts[2]) < generation : EARLIER.test(name));
    if (!parts) {
      if (superseded()) await unlink(location(name)).catch(missing);
      continue;
    }
    if (!superseded() && !(await outdated(location(name)))) continue;
    try {
      await exclusive(parts[1]!, async () => {
        if (superseded() || (await outdated(location(name)))) {
          await unlink(location(name)).catch(missing);
          await syncDirectory();
        }
      });
    } catch (err) {
      if (!(err instanceof UploadBusy)) throw err;
    }
  }
}
function missing(err: NodeJS.ErrnoException) {
  if (err.code !== "ENOENT") throw err;
}
export async function beginUpload(owner: UploadOwner, size: unknown) {
  if (typeof size !== "number" || !Number.isSafeInteger(size) || size < 10)
    throw new UploadProblem(400, "Please attach a backup archive file.");
  await expireUploads(owner.generation);
  return exclusive(owner.identity, async () => {
    await requireSpace(size);
    for (const name of await readdir(BACKUP_DIR))
      if (belongs(NAME.exec(name), owner)) await unlink(location(name));
    const id = randomUUID();
    const handle = await open(entry(owner, size, id, 0), "wx", 0o600);
    try {
      await handle.sync();
      await syncDirectory();
    } finally {
      await handle.close();
    }
    return { id, received: 0, size, partLimit: PART_LIMIT };
  });
}
async function find(owner: UploadOwner, id: string) {
  for (const name of await readdir(BACKUP_DIR)) {
    const match = NAME.exec(name);
    if (!match || !belongs(match, owner) || match[4] !== id || match[5] === undefined)
      continue;
    const size = Number(match[3]),
      received = Number(match[5]),
      checksumSha256 = match[6];
    if (
      !Number.isSafeInteger(size) ||
      received > size ||
      (received === size) !== !!checksumSha256
    )
      throw invalid();
    return {
      file: location(name),
      status: { id, size, received, partLimit: PART_LIMIT, checksumSha256 },
    };
  }
  throw new UploadProblem(
    404,
    "The upload does not exist any more. Select the file again.",
  );
}
async function recover(file: FileHandle, received: number, sealed: boolean) {
  const info = await file.stat();
  if (
    !info.isFile() ||
    info.size < received ||
    (sealed && info.size !== received)
  )
    throw invalid();
  if (info.size > received) {
    await file.truncate(received);
    await file.sync();
  }
}
export function uploadStatus(owner: UploadOwner, id: string) {
  return exclusive(owner.identity, async () => {
    const { file, status } = await find(owner, id);
    const sealed = !!status.checksumSha256;
    const handle = await open(
      file,
      (sealed ? constants.O_RDONLY : constants.O_RDWR) | constants.O_NOFOLLOW,
    );
    try {
      await recover(handle, status.received, sealed);
      await syncDirectory();
      return status;
    } finally {
      await handle.close();
    }
  });
}
export function dropUpload(owner: UploadOwner, id: string) {
  return exclusive(owner.identity, async () => {
    await unlink((await find(owner, id)).file);
    await syncDirectory();
  });
}
async function digest(handle: FileHandle) {
  const hash = createHash("sha256");
  for await (const chunk of handle.createReadStream({
    start: 0,
    autoClose: false,
  }))
    hash.update(chunk);
  return hash.digest("hex");
}

type Write = (
  data: Buffer,
  start: number,
  length: number,
  position: number,
) => Promise<{ bytesWritten: number }>;
export async function writePart(
  write: Write,
  input: AsyncIterable<Buffer>,
  offset: number,
  length: number,
) {
  let at = offset;
  for await (const chunk of input) {
    if (chunk.length > length - (at - offset)) throw wrongLength();
    for (let i = 0; i < chunk.length;) {
      const { bytesWritten } = await write(chunk, i, chunk.length - i, at);
      if (!bytesWritten) throw invalid();
      i += bytesWritten;
      at += bytesWritten;
    }
  }
  if (at - offset !== length) throw wrongLength();
  return at;
}
export function receivePart(
  owner: UploadOwner,
  id: string,
  offset: number,
  input: AsyncIterable<Buffer>,
  length: number,
) {
  return exclusive(owner.identity, async () => {
    const { file, status } = await find(owner, id);
    if (status.checksumSha256 || offset !== status.received)
      throw new UploadProblem(409, "The part does not continue the upload.");
    if (
      !Number.isSafeInteger(length) ||
      length < 1 ||
      length > PART_LIMIT ||
      length > status.size - offset
    )
      throw wrongLength();
    const handle = await open(file, constants.O_RDWR | constants.O_NOFOLLOW);
    try {
      await recover(handle, offset, false);
      await requireSpace(length);
      const received = await writePart(
        (...args) => handle.write(...args),
        input,
        offset,
        length,
      );
      await handle.sync();
      if ((await handle.stat()).size !== received) throw invalid();
      const checksumSha256 =
        received === status.size ? await digest(handle) : undefined;
      await rename(
        file,
        entry(owner, status.size, id, received, checksumSha256),
      );
      await syncDirectory();
      return { ...status, received, checksumSha256 };
    } finally {
      await handle.close();
    }
  });
}
/** Recheck the seal on the same descriptor used to read the entire archive.
 * The owner lock covers all passes, including materialization during restore. */
export function withUpload<T>(
  owner: UploadOwner,
  id: string,
  use: (file: FileHandle, size: number) => Promise<T>,
) {
  return exclusive(owner.identity, async () => {
    const { file, status } = await find(owner, id);
    if (!status.checksumSha256)
      throw new UploadProblem(409, "The upload is not complete.");
    const handle = await open(file, constants.O_RDONLY | constants.O_NOFOLLOW);
    try {
      await recover(handle, status.size, true);
      if ((await digest(handle)) !== status.checksumSha256) throw invalid();
      return await use(handle, status.size);
    } finally {
      await handle.close();
    }
  });
}

import { createHash } from "node:crypto";
import { constants } from "node:fs";
import { open, lstat, mkdir, unlink } from "node:fs/promises";
import path from "node:path";
import { MEDIA_DIR, DOCS_DIR } from "./backup-paths";
const ROOT = path.dirname(MEDIA_DIR);
export const STAGING = path.join(ROOT, ".file-quarantine");
const RECOVERY = path.join(ROOT, "recovery-copies");
export type FileKey = { id: string; bucket: string; name: string };
export function paths({ bucket, name, id }: FileKey) {
  const dir =
    bucket === "media" ? MEDIA_DIR : bucket === "documents" ? DOCS_DIR : null;
  if (
    !dir ||
    !name ||
    name === "." ||
    name === ".." ||
    path.basename(name) !== name ||
    name.includes("\\") ||
    !/^[a-f0-9-]{36}$/.test(id)
  )
    throw new Error("Unsafe managed file key");
  return { final: path.join(dir, name), stage: path.join(STAGING, id), dir };
}
export async function stat(file: string) {
  try {
    return await lstat(file, { bigint: true });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return;
    throw error;
  }
}
export async function syncDir(dir: string) {
  const handle = await open(
    dir,
    constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW,
  );
  try {
    await handle.sync();
  } finally {
    await handle.close();
  }
}
export async function prepareStorage() {
  for (const dir of [STAGING, MEDIA_DIR, DOCS_DIR]) {
    await mkdir(dir, { recursive: true, mode: 0o700 });
    await syncDir(dir);
  }
  await syncDir(ROOT);
}
export async function removeEntry(file: string) {
  await unlink(file);
  await syncDir(path.dirname(file));
}
export async function inspectFile(file: string) {
  if (!(await stat(path.dirname(file)))?.isDirectory()) return;
  const meta = await stat(file);
  if (!meta?.isFile()) return;
  const handle = await open(
    file,
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
  );
  try {
    const hash = createHash("sha256");
    for await (const part of handle.createReadStream({ autoClose: false }))
      hash.update(part);
    const end = await handle.stat({ bigint: true });
    if (
      meta.ino !== end.ino ||
      meta.dev !== end.dev ||
      meta.ctimeNs !== end.ctimeNs
    )
      return;
    return { meta, digest: hash.digest("hex") };
  } finally {
    await handle.close();
  }
}
export async function verifiedPair(file: string, digest: string) {
  if (!/^[a-f0-9]{64}$/.test(digest)) return false;
  const recovery = await inspectFile(path.join(RECOVERY, digest));
  if (recovery?.digest !== digest) return false;
  const source = await inspectFile(file);
  return (
    source?.digest === digest &&
    source.meta.nlink === 1n &&
    (source.meta.dev !== recovery.meta.dev ||
      source.meta.ino !== recovery.meta.ino)
  );
}

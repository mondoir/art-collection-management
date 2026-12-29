import { createHash } from "node:crypto";
import { constants } from "node:fs";
import { open, link, readdir, unlink, type FileHandle } from "node:fs/promises";
import path from "node:path";
import type { BackupSnapshotRow } from "@workspace/db";
import { BACKUP_DIR } from "./backup-paths";
import { STAGING_PREFIX } from "./archive-writer";

function paths({ filename }: BackupSnapshotRow) {
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]+$/.test(filename))
    throw Error("Invalid backup name");
  return {
    target: path.join(BACKUP_DIR, filename),
    temp: path.join(BACKUP_DIR, `.${filename}.part`),
  };
}
async function flushDirectory(dir = BACKUP_DIR) {
  const handle = await open(dir, "r");
  try {
    await handle.sync();
  } finally {
    await handle.close();
  }
}
async function inspect(file: string, row: BackupSnapshotRow, content = true) {
  let handle: FileHandle;
  try {
    handle = await open(
      file,
      constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
    );
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
  try {
    const stat = await handle.stat();
    if (!stat.isFile() || stat.size !== row.byteSize)
      throw Error("Backup size mismatch");
    if (!content) return handle;
    const hash = createHash("sha256");
    const chunk = Buffer.alloc(1024 * 1024);
    let offset = 0;
    while (offset < stat.size) {
      const { bytesRead } = await handle.read(chunk, 0, chunk.length, offset);
      if (!bytesRead) throw Error("Backup truncated");
      hash.update(chunk.subarray(0, bytesRead));
      offset += bytesRead;
    }
    if (hash.digest("hex") !== row.checksumSha256)
      throw Error("Backup digest mismatch");
    return handle;
  } catch (error) {
    await handle.close();
    throw error;
  }
}
export function verifiedBackup(row: BackupSnapshotRow) {
  return inspect(paths(row).target, row);
}
/** Only its size is checked here. The caller checks the content. */
export function storedBackup(row: BackupSnapshotRow) {
  return inspect(paths(row).target, row, false);
}

// A hard link publishes an already flushed inode atomically and never replaces an existing name.
export async function publishFile(row: BackupSnapshotRow, bytes: Buffer) {
  const { temp } = paths(row);
  await flushDirectory(path.dirname(BACKUP_DIR));
  const handle = await open(temp, "wx", 0o600);
  try {
    await handle.writeFile(bytes);
    await handle.sync();
  } finally {
    await handle.close();
  }
  await reveal(row);
}
/** Move a finished staging file into the reserved name without copying it. */
export async function publishStaged(row: BackupSnapshotRow, staged: string) {
  await flushDirectory(path.dirname(BACKUP_DIR));
  const handle = await open(staged, "r+");
  try {
    await handle.sync();
  } finally {
    await handle.close();
  }
  await link(staged, paths(row).temp);
  await unlink(staged);
  await reveal(row);
}
export async function discardStaging() {
  for (const name of await readdir(BACKUP_DIR))
    if (name.startsWith(STAGING_PREFIX)) await unlink(path.join(BACKUP_DIR, name));
}
async function reveal(row: BackupSnapshotRow) {
  const { temp, target } = paths(row);
  await link(temp, target);
  await flushDirectory();
  await unlink(temp);
  await flushDirectory();
  const published = await verifiedBackup(row);
  if (!published) throw Error("Published backup missing");
  await published.close();
}
export async function recoverFile(row: BackupSnapshotRow) {
  const { temp, target } = paths(row);
  const final = await verifiedBackup(row);
  if (final) await final.close();
  const staged = await inspect(temp, row);
  if (staged) {
    try {
      await staged.sync();
    } finally {
      await staged.close();
    }
    if (!final) {
      await link(temp, target);
      await flushDirectory();
    }
    await unlink(temp);
  }
  await flushDirectory();
  return !!(final || staged);
}
export async function retireFile(row: BackupSnapshotRow) {
  const file = await verifiedBackup(row);
  if (file) {
    try {
      await unlink(paths(row).target);
    } finally {
      await file.close();
    }
  }
  await flushDirectory();
}

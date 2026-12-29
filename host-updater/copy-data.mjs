// Executed as UID 1001 in a networkless container with a read-only source.
import { createHash } from "node:crypto";
import { open, opendir, mkdir, stat } from "node:fs/promises";
// Only one file is processed at a time. Reuse the same allocation for
// both passes and bound outstanding dirty writes, which also count against
// the worker's memory cgroup. A final fsync is still required before reread.
const buffer = Buffer.alloc(64 * 1024);
const flushBytes = 8 * 1024 * 1024;
async function digest(path, output) {
  const hash = createHash("sha256");
  const input = await open(path, "r");
  let dirty = 0;
  try {
    for (;;) {
      const { bytesRead } = await input.read(buffer, 0, buffer.length, null);
      if (!bytesRead) break;
      hash.update(buffer.subarray(0, bytesRead));
      if (!output) continue;
      let offset = 0;
      while (offset < bytesRead) {
        const { bytesWritten } = await output.write(
          buffer,
          offset,
          bytesRead - offset,
          null,
        );
        if (!bytesWritten) throw Error("Copy made no progress");
        offset += bytesWritten;
      }
      dirty += bytesRead;
      if (dirty >= flushBytes) {
        await output.datasync();
        dirty = 0;
      }
    }
  } finally {
    await input.close();
  }
  return hash.digest("hex");
}
async function copy(source, dest) {
  for await (const entry of await opendir(source, { encoding: "utf8" })) {
    if (entry.name.includes("\ufffd")) throw Error("Invalid filename");
    const from = source + "/" + entry.name,
      to = dest + "/" + entry.name;
    if (entry.isDirectory()) {
      await mkdir(to, { mode: 0o700, recursive: true });
      await copy(from, to);
    } else {
      if (!entry.isFile() || (await stat(from)).nlink !== 1)
        throw Error("Unsupported object");
      const handle = await open(to, "wx", 0o600);
      let sourceHash;
      try {
        sourceHash = await digest(from, handle);
        await handle.sync();
      } finally {
        await handle.close();
      }
      if (sourceHash !== (await digest(to))) throw Error("Data copy differs");
    }
  }
  const dir = await open(dest, "r");
  try {
    await dir.sync();
  } finally {
    await dir.close();
  }
}
await copy("/source", "/app/data");

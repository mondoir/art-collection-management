import { createHash } from "node:crypto";
import type { FileHandle } from "node:fs/promises";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { Request, Response } from "express";
import type { BackupSnapshotRow } from "@workspace/db";
import { fromFile } from "./archive-source";
import { releaseCollection } from "./maintenance-request";

/** Up to this size the file is checked before the reply starts. */
const CHECK_FIRST = 64 * 1024 * 1024;
const TYPES: [string, string][] = [
  [".tar", "application/x-tar"],
  [".gz", "application/gzip"],
];
/** One range, as browsers and download managers use to continue. */
function range(req: Request, size: number, tag: string) {
  const header = req.headers.range;
  const only = req.headers["if-range"];
  if (!header || (only && only !== tag)) return null;
  const match = /^bytes=(\d+)-(\d*)$/.exec(header);
  if (!match) return null;
  const start = Number(match[1]);
  const end = match[2] ? Math.min(Number(match[2]), size - 1) : size - 1;
  return start < size && start <= end ? { start, end } : "outside";
}
/**
 * Send a stored backup. A large one starts at once, while the whole file is
 * hashed beside it. The last piece waits for the result, so a damaged file
 * never arrives as a complete download.
 */
const CLOSE_WATCHERS = 14;
export async function sendBackup(
  req: Request,
  res: Response,
  { row, file }: { row: BackupSnapshotRow; file: FileHandle },
) {
  let stopped = false;
  const source = fromFile(file, row.byteSize);
  const check = (async () => {
    const hash = createHash("sha256");
    for await (const chunk of source.read()) {
      if (stopped) return;
      hash.update(chunk);
    }
    if (hash.digest("hex") !== row.checksumSha256) throw Error("Backup digest mismatch");
  })();
  // Reported where it is awaited.
  check.catch(() => undefined);
  try {
    if (row.byteSize <= CHECK_FIRST) await check;
    const tag = `"${row.checksumSha256}"`;
    const part = range(req, row.byteSize, tag);
    res.setHeader("Accept-Ranges", "bytes");
    if (part === "outside") {
      res.setHeader("Content-Range", `bytes */${row.byteSize}`);
      res.status(416).json({ error: "The requested part is outside the file." });
      return;
    }
    const { start, end } = part ?? { start: 0, end: row.byteSize - 1 };
    const type = TYPES.find(([ext]) => row.filename.endsWith(ext))?.[1];
    res.status(part ? 206 : 200);
    if (part) res.setHeader("Content-Range", `bytes ${start}-${end}/${row.byteSize}`);
    res.setHeader("Content-Type", type ?? "application/octet-stream");
    res.setHeader("Content-Length", String(end - start + 1));
    res.setHeader("ETag", tag);
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="${row.filename}"; filename*=UTF-8''${encodeURIComponent(row.filename)}`,
    );
    res.setHeader("Cache-Control", "private, no-store");
    res.setHeader("X-Backup-SHA256", row.checksumSha256);
    // The open file stays readable. Maintenance need not wait for this client.
    releaseCollection(res);
    async function* body() {
      let held: Buffer | undefined;
      for await (const chunk of source.read(start, end + 1)) {
        if (held) yield held;
        held = chunk;
      }
      await check;
      if (held) yield held;
    }
    // Each safeguard on the way here and each stream stage watches the response
    // once: 11 at once, whatever the size. Above this, Node still warns.
    res.setMaxListeners(CLOSE_WATCHERS);
    await pipeline(Readable.from(body(), { objectMode: false }), res);
  } finally {
    stopped = true;
    await check.catch(() => undefined);
    await file.close();
  }
}

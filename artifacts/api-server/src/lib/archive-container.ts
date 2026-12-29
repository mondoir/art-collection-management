import crypto from "node:crypto";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import zlib from "node:zlib";
import { parseArchive } from "./archive-json";
import { Tally, type ArchiveSource } from "./archive-source";
import { padding, TarReader } from "./archive-tar";
import { admitArchive, archiveMemory, indexCost } from "./backup-capacity";
import { restoreBasename, type Measured } from "./backup-bundle";
import type { BackupArchivePayload } from "./backup-codec";

/**
 * A complete backup is a tar archive: every image and PDF as it is stored,
 * then the compressed database records. Only the index and records need
 * to fit in memory.
 */
export const COMPLETE_FORMAT = "athar-backup-v2";
export const RECORDS = "collection.json.gz";
const FILE = /^(media|documents)\/([^/\\\0]+)$/;
const CHUNK = 256 * 1024;

export interface StoredFile extends Measured {
  kind: "media" | "documents";
  name: string;
}
/** The images and PDFs of a complete backup, measured and not yet copied. */
export interface ArchiveContents {
  files: ReadonlyMap<string, StoredFile>;
  bytes: number;
  read(key: string): AsyncIterable<Buffer>;
}
export interface OpenArchive {
  archive: BackupArchivePayload;
  /** Absent for archives that carry their files inside the records. */
  contents?: ArchiveContents;
}
async function expanded<T>(
  source: ArchiveSource,
  start: number,
  end: number,
  consume: (chunks: AsyncIterable<Buffer>) => Promise<T>,
) {
  let result!: T;
  await pipeline(
    Readable.from(source.read(start, end), { objectMode: false }),
    zlib.createGunzip({ chunkSize: CHUNK }),
    async (chunks: AsyncIterable<Buffer>) => {
      result = await consume(chunks);
    },
  );
  return result;
}
/**
 * One pass over the whole archive authenticates and measures it. The records
 * are then measured before they are parsed.
 */
export async function readContainer(
  source: ArchiveSource,
  progress?: (bytes: number) => void,
): Promise<OpenArchive> {
  const budget = archiveMemory();
  const tally = new Tally();
  let indexBytes = 0;
  const files = new Map<string, StoredFile>();
  const offsets = new Map<string, number>();
  const tar = new TarReader(source.read());
  let records: { start: number; end: number } | undefined;
  let bytes = 0;
  for (let entry = await tar.next(); entry; entry = await tar.next()) {
    const start = tar.at;
    if (entry.size > source.size - start - padding(entry.size)) throw Error('Archive truncated.');
    if (entry.name === RECORDS) {
      if (records) throw Error("The backup holds its records twice.");
      records = { start, end: start + entry.size };
      await tar.skip(entry.size);
    } else {
      const [, kind, name] = FILE.exec(entry.name) ?? [];
      if (!kind || !name || !entry.size || files.has(entry.name))
        throw Error("Invalid or unreferenced bundled file.");
      restoreBasename(name);
      indexBytes += indexCost(entry.name);
      admitArchive(tally, indexBytes, budget);
      const hash = crypto.createHash("sha256");
      for await (const part of tar.take(entry.size)) hash.update(part);
      files.set(entry.name, {
        kind: kind as StoredFile["kind"],
        name,
        size: entry.size,
        hash: hash.digest("hex"),
      });
      offsets.set(entry.name, start);
      bytes += entry.size;
    }
    await tar.zeros(padding(entry.size));
    progress?.(tar.at);
  }
  if (!records) throw Error("The backup does not contain the collection records.");
  const { start, end } = records;
  await expanded(source, start, end, async (chunks) => {
    for await (const chunk of chunks) {
      tally.add(chunk);
      admitArchive(tally, indexBytes, budget);
    }
  });
  const archive = await expanded(source, start, end, parseArchive);
  if (archive?.format !== COMPLETE_FORMAT || !Array.isArray(archive.data?.artworks))
    throw new Error("Unrecognized backup archive format.");
  return {
    archive,
    contents: {
      files,
      bytes,
      read(key) {
        const file = files.get(key);
        const from = offsets.get(key);
        if (!file || from === undefined) throw Error("Missing file data.");
        return source.read(from, from + file.size);
      },
    },
  };
}

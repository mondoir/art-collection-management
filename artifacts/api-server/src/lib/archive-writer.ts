import crypto from "node:crypto";
import fs from "node:fs";
import { open, unlink } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import zlib from "node:zlib";
import { asc, count, getTableColumns, sql } from "drizzle-orm";
import { getTableConfig, type PgTable } from "drizzle-orm/pg-core";
import type { db } from "@workspace/db";
import { jsonChunks } from "./archive-json";
import { seal, temporarySeal } from "./archive-cipher";
import { RECORDS } from "./archive-container";
import { fromFile, Tally } from "./archive-source";
import { END, entryHeader, padding } from "./archive-tar";
import { indexCost, recordMemory } from "./backup-capacity";
import { ARCHIVE_DATASET_MANIFEST } from "./backup-manifest";
import type { Measured } from "./backup-bundle";
import { BACKUP_DIR } from "./backup-paths";
import {
  checkStreamed,
  locate,
  sourceCheck,
  type ArchiveFile,
} from "./backup-source";
import type { BackupArchivePayload } from "./backup-codec";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Row = Record<string, unknown>;
type Dataset = (typeof ARCHIVE_DATASET_MANIFEST)[number]["dataKey"];
const PAGE = 500;
// Legacy image and document rows can carry whole files.
const FILE_PAGE = 4;
const FILE_CHUNK = 256 * 1024;
export const STAGING_PREFIX = ".staging-";

/** Every row of one table, a page at a time, from the caller's MVCC snapshot. */
export async function* rowsOf(tx: Tx, table: PgTable, size: number) {
  const columns = Object.values(getTableColumns(table));
  const own = columns.filter((c) => c.primary);
  const keys = own.length
    ? own
    : (getTableConfig(table).primaryKeys[0]?.columns ?? []);
  if (!keys.length) throw Error("Archive tables need a primary key.");
  const names = Object.entries(getTableColumns(table));
  const fields = keys.map((k) => names.find(([, c]) => c.name === k.name)![0]);
  let last: Row | undefined;
  for (;;) {
    const page: Row[] = await tx
      .select()
      .from(table)
      .where(
        last &&
          sql`(${sql.join(keys, sql`,`)}) > (${sql.join(
            fields.map((f) => sql`${last![f]}`),
            sql`,`,
          )})`,
      )
      .orderBy(...keys.map((k) => asc(k)))
      .limit(size);
    yield* page;
    if (page.length < size) return;
    last = page.at(-1);
  }
}
export async function datasetCounts(tx: Tx) {
  const counts: Record<string, number> = {};
  for (const { table, countKey } of ARCHIVE_DATASET_MANIFEST) {
    const [row] = await tx.select({ n: count() }).from(table);
    counts[countKey] = row!.n;
  }
  return counts;
}
async function* storedFile(file: ArchiveFile, streamed: Map<string, Measured>) {
  yield entryHeader(`${file.kind}/${file.name}`, file.size);
  let size = 0;
  const hash = crypto.createHash("sha256");
  const handle = await open(locate(file), "r");
  try {
    for (;;) {
      const chunk = Buffer.allocUnsafe(FILE_CHUNK);
      const { bytesRead } = await handle.read(chunk, 0, chunk.length, null);
      if (!bytesRead) break;
      const bytes = chunk.subarray(0, bytesRead);
      hash.update(bytes);
      size += bytesRead;
      yield bytes;
    }
  } finally {
    await handle.close();
  }
  const bytes = { size, hash: hash.digest("hex") };
  checkStreamed(file, bytes);
  streamed.set(`${file.kind}/${file.name}`, bytes);
  yield Buffer.alloc(padding(size));
}
export interface ArchivePlan {
  header: Omit<BackupArchivePayload, "files" | "data" | "counts">;
  counts: Record<string, number>;
  files: ArchiveFile[];
  project: Partial<Record<Dataset, (row: Row) => Row>>;
}
/** The record text. Must equal JSON.stringify of the archive it decodes to. */
async function* recordText(
  tx: Tx,
  plan: ArchivePlan,
  streamed: Map<string, Measured>,
): AsyncGenerator<string> {
  let head = "";
  for (const chunk of jsonChunks({ ...plan.header, counts: plan.counts })) {
    if (head) yield head;
    head = chunk;
  }
  yield head.slice(0, -1);
  const manifest = Object.fromEntries([...streamed].map(([k, b]) => [k, b.hash]));
  yield `,"files":{"manifest":${JSON.stringify(manifest)}},"data":{`;
  const source = sourceCheck(streamed);
  let comma = "";
  for (const { table, dataKey, countKey } of ARCHIVE_DATASET_MANIFEST) {
    yield `${comma}"${dataKey}":[`;
    comma = ",";
    const heavy = dataKey === "mediaAssets" || dataKey === "documentAssets";
    const project = plan.project[dataKey] ?? ((row: Row) => row);
    const check = source.reader(dataKey, table);
    let written = 0;
    for await (const row of rowsOf(tx, table, heavy ? FILE_PAGE : PAGE)) {
      const item = project(row);
      check(item);
      yield `${written++ ? "," : ""}${JSON.stringify(item)}`;
    }
    if (written !== plan.counts[countKey])
      throw Error(`Incomplete ${dataKey} in the backup.`);
    yield "]";
  }
  source.finish();
  yield "}}";
}
const BLOCK = 256 * 1024;
async function* blocks(
  text: AsyncIterable<string>,
  see: (chunk: Buffer) => void,
) {
  let pending = "";
  const flush = () => {
    const chunk = Buffer.from(pending);
    pending = "";
    see(chunk);
    return chunk;
  };
  for await (const piece of text) {
    pending += piece;
    if (pending.length >= BLOCK) yield flush();
  }
  yield flush();
}
export interface StagedArchive {
  path: string;
  size: number;
  checksum: string;
  digest: string;
  /** Memory that a restore of the records needs. */
  memory: number;
}
/** Remove a staging file that will not be published, if it is still there. */
export async function dropStaged(target: string) {
  await unlink(target).catch((e: NodeJS.ErrnoException) => {
    if (e.code !== "ENOENT") throw e;
  });
}
const stagingFile = () =>
  path.join(BACKUP_DIR, STAGING_PREFIX + crypto.randomUUID());
const create = (target: string) =>
  fs.createWriteStream(target, { flags: "wx", mode: 0o600 });
/**
 * The compressed records. Their size goes before them in the archive, so they
 * wait in a working file. It is encrypted with a key that only this call has:
 * the policy may promise that nothing readable reaches the disk.
 */
async function* records(
  text: AsyncIterable<Buffer>,
): AsyncGenerator<Buffer> {
  const target = stagingFile();
  const cover = temporarySeal();
  try {
    await pipeline(
      Readable.from(text, { objectMode: false }),
      zlib.createGzip({ level: 6 }),
      (packed: AsyncIterable<Buffer>) => cover.seal(packed),
      create(target),
    );
    const handle = await open(target, "r");
    try {
      const packed = cover.open(fromFile(handle, (await handle.stat()).size));
      yield entryHeader(RECORDS, packed.size);
      yield* packed.read();
      yield Buffer.alloc(padding(packed.size));
    } finally {
      await handle.close();
    }
  } finally {
    await dropStaged(target);
  }
}
/**
 * Write the archive to a private staging file. Memory is one page of rows or
 * one piece of a file, whatever the size of the collection. The caller holds
 * the publication lock, so startup recovery never removes a live staging file.
 */
export async function stageArchive(
  tx: Tx,
  plan: ArchivePlan,
  passphrase?: string,
  progress?: (bytes: number) => void,
): Promise<StagedArchive> {
  const target = stagingFile();
  const digest = crypto.createHash("sha256");
  const checksum = crypto.createHash("sha256");
  const tally = new Tally();
  let size = 0;
  async function* tar() {
    const streamed = new Map<string, Measured>();
    for (const file of plan.files) yield* storedFile(file, streamed);
    yield* records(
      blocks(recordText(tx, plan, streamed), (chunk) => {
        digest.update(chunk);
        tally.add(chunk);
      }),
    );
    yield END;
  }
  async function* counted(input: AsyncIterable<Buffer>) {
    for await (const chunk of input) {
      checksum.update(chunk);
      size += chunk.length;
      progress?.(size);
      yield chunk;
    }
  }
  try {
    const content = passphrase ? seal(tar(), passphrase) : tar();
    await pipeline(
      Readable.from(counted(content), { objectMode: false }),
      create(target),
    );
    return {
      path: target,
      size,
      checksum: checksum.digest("hex"),
      digest: digest.digest("hex"),
      memory: recordMemory(tally) + plan.files.reduce((sum, file) => sum + indexCost(`${file.kind}/${file.name}`), 0),
    };
  } catch (error) {
    await dropStaged(target);
    throw error;
  }
}

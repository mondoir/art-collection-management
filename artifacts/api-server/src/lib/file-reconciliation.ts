import { db, filePublicationTable as files } from "@workspace/db";
import { sql, eq, and, isNull, or, isNotNull, inArray, gt } from "drizzle-orm";
import {
  paths,
  stat,
  removeEntry,
  inspectFile,
  type FileKey,
  prepareStorage,
} from "./file-storage";
import { recordAuditEvent } from "./audit";
import { logger } from "./logger";

export type Entry = typeof files.$inferSelect;
const PAGE = 64;
// Keep soft-deleted rows too. The three physical columns are authoritative,
// not the higher-level artwork/document URLs or a snapshot's creation time.
export const referenced = sql`EXISTS (
 SELECT 1 FROM document_assets WHERE file_publication.bucket='documents' AND regexp_replace(storage_path, '^.*/', '')=file_publication.name
 UNION ALL SELECT 1 FROM media_assets WHERE file_publication.bucket='media' AND (regexp_replace(display_path, '^.*/', '')=file_publication.name OR regexp_replace(thumb_path, '^.*/', '')=file_publication.name)
)`;
export const LOCK_ASSETS = sql`LOCK TABLE media_assets,document_assets IN SHARE MODE`;
export const eligible = sql`quarantined_at <= clock_timestamp() - interval '720 hours'`;
export const original = (row: Entry) =>
  row.published ? paths(row).final : paths(row).stage;
export async function recordRemoval(
  tx: Pick<typeof db, "insert" | "update">,
  row: Entry,
) {
  await tx
    .update(files)
    .set({ deletedAt: new Date(), updatedAt: new Date() })
    .where(eq(files.id, row.id));
  await recordAuditEvent({
    tx,
    procedure: "Digital Asset Management",
    action: "FILE_REMOVAL_CONFIRMED",
    entityType: "file",
    summary: `Confirmed removal of ${row.id}`,
    details: { digest: row.digest },
  });
}
async function settle(row: Entry, live: boolean) {
  const { stage, final } = paths(row);
  const source = await stat(stage),
    dest = await stat(final);
  const same =
    source?.isFile() &&
    dest?.isFile() &&
    source.dev === dest.dev &&
    source.ino === dest.ino;
  if (row.approvedAt) {
    // Replay only the receipt, never an unlink. A surviving file needs fresh consent.
    if (!live && !(await stat(original(row)))) {
      await db.transaction((tx) => recordRemoval(tx, row));
      return;
    }
    await db
      .update(files)
      .set({ approvedAt: null, updatedAt: new Date() })
      .where(eq(files.id, row.id));
  }
  if (row.settled) return;
  if (live && !row.published)
    throw new Error("Unexpected live reference to unfinished file");
  if (row.published) {
    if (!dest?.isFile() || (source && !same))
      throw new Error("Inconsistent file publication");
    if (same) await removeEntry(stage);
  } else {
    if (!source) {
      if (dest) throw new Error("Unconfirmed target ownership");
      await db
        .update(files)
        .set({ deletedAt: new Date(), updatedAt: new Date() })
        .where(eq(files.id, row.id));
      return;
    }
    if (!source.isFile()) throw new Error("Unexpected staged file type");
    // Only remove the redundant link to a quarantined inode, never foreign bytes.
    if (same) await removeEntry(final);
    const partial = await inspectFile(stage);
    if (!partial) throw new Error("Cannot verify interrupted write");
    row.digest = partial.digest;
  }
  await db
    .update(files)
    .set({ digest: row.digest, settled: true, updatedAt: new Date() })
    .where(eq(files.id, row.id));
}
// Must run under the file lock. New work is proportional to the current batch;
// full reconciliation also retires superseded generations after a restore.
export async function reconcileFiles(batch?: FileKey[]) {
  if (batch?.length === 0) return;
  await prepareStorage();
  const scope = and(
    isNull(files.deletedAt),
    batch
      ? inArray(
          files.id,
          batch.map((k) => k.id),
        )
      : undefined,
  );
  let cursor: string | undefined;
  do {
    const rows: Array<{ file: Entry; live: boolean }> = await db
      .select({ file: files, live: sql<boolean>`${referenced}` })
      .from(files)
      .where(
        and(
          scope,
          or(eq(files.settled, false), isNotNull(files.approvedAt)),
          cursor ? gt(files.id, cursor) : undefined,
        ),
      )
      .orderBy(files.id)
      .limit(PAGE);
    for (const { file, live } of rows) {
      try {
        await settle(file, live);
      } catch (err) {
        logger.error(
          { err, fileId: file.id },
          "Uncertain ownership: retained for operator review",
        );
      }
    }
    cursor = rows.length === PAGE ? rows.at(-1)?.file.id : undefined;
  } while (cursor);
  await db
    .update(files)
    .set({ quarantinedAt: null, updatedAt: new Date() })
    .where(and(scope, isNotNull(files.quarantinedAt), referenced));
  await db
    .update(files)
    .set({ quarantinedAt: sql`clock_timestamp()`, updatedAt: new Date() })
    .where(
      and(
        scope,
        eq(files.settled, true),
        isNull(files.quarantinedAt),
        sql`NOT ${referenced}`,
      ),
    );
}

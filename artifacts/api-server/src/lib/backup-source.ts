import { stat } from "node:fs/promises";
import path from "node:path";
import { getTableColumns, sql } from "drizzle-orm";
import {
  documentAssetsTable as documents,
  mediaAssetsTable as media,
  type db,
} from "@workspace/db";
import {
  bundledName,
  checkNames,
  checkRef,
  documentRefs,
  mediaRefs,
  type FileRef,
  type Measured,
} from "./backup-bundle";
import { ARCHIVE_DATASET_MANIFEST } from "./backup-manifest";
import { DOCS_DIR, MEDIA_DIR } from "./backup-paths";
import { checkAccounts, linkedArtworks, rowReader } from "./backup-rows";

type Row = Record<string, unknown>;
type Dataset = (typeof ARCHIVE_DATASET_MANIFEST)[number]["dataKey"];
type Reader = Pick<typeof db, "select">;

/** What is stored no longer agrees with what was recorded. */
export class DamagedSource extends Error {
  readonly code = "BACKUP_SOURCE_DAMAGED";
  readonly statusCode = 409;
  constructor(subject: string, problem: string) {
    super(
      `Backup refused: ${subject} ${problem}. Nothing was published and earlier backups are unchanged. Repair it from a verified copy, then back up again.`,
    );
  }
}
export interface ArchiveFile {
  kind: FileRef["kind"];
  name: string;
  /** As recorded with the original, not as measured now. */
  size: number;
  checksum?: string;
  subject: string;
}
const directory = { media: MEDIA_DIR, documents: DOCS_DIR };
export const locate = (file: Pick<ArchiveFile, "kind" | "name">) =>
  path.join(directory[file.kind], file.name);

const { displayDataBase64, thumbDataBase64, ...image } = getTableColumns(media);
const { dataBase64, ...document } = getTableColumns(documents);
const refsOf: Partial<Record<Dataset, (row: Row) => FileRef[]>> = {
  mediaAssets: mediaRefs,
  documentAssets: documentRefs,
};
// Reasons reach the server log, so they name the stored file, not its title.
const subjectOf = (ref: FileRef, row: Row) =>
  `${ref.part} ${String(row.id)} (${ref.relative ? `${ref.kind}/${path.basename(String(ref.relative))}` : "embedded in its record"})`;

/** R06 + P0-D: every file that a record refers to, once, with its recorded identity. */
export async function plannedFiles(tx: Reader) {
  const files = new Map<string, ArchiveFile>();
  const add = (row: Row, refs: FileRef[]) => {
    for (const ref of refs) {
      const subject = subjectOf(ref, row);
      let name: string | null;
      try {
        name = bundledName(ref);
      } catch {
        throw new DamagedSource(subject, "has an invalid file reference");
      }
      if (!name) continue;
      const checksum = ref.checksum as string | undefined;
      const size = ref.size as number;
      const key = `${ref.kind}/${name}`;
      const known = files.get(key);
      if (
        known &&
        (known.size !== size ||
          (checksum && known.checksum && known.checksum !== checksum))
      )
        throw new DamagedSource(
          subject,
          `and ${known.subject} share one file but record different contents`,
        );
      files.set(key, {
        kind: ref.kind,
        name,
        size,
        checksum: checksum ?? known?.checksum,
        subject: known?.subject ?? subject,
      });
    }
  };
  for (const row of await tx.select(image).from(media)) add(row, mediaRefs(row));
  for (const row of await tx.select(document).from(documents))
    add(row, documentRefs(row));
  const planned = [...files.values()];
  for (const kind of ["media", "documents"] as const)
    try {
      checkNames(kind, planned.filter((f) => f.kind === kind).map((f) => f.name));
    } catch (error) {
      throw new DamagedSource(`the ${kind} storage`, `is ambiguous: ${(error as Error).message}`);
    }
  return planned;
}
/** Before any content is read. */
export async function checkPresent(file: ArchiveFile) {
  const info = await stat(locate(file)).catch((e: NodeJS.ErrnoException) => {
    if (e.code !== "ENOENT") throw e;
  });
  if (!info?.isFile())
    throw new DamagedSource(file.subject, "is missing from storage");
  if (info.size !== file.size) throw mismatch(file.subject);
}
const mismatch = (subject: string) =>
  new DamagedSource(subject, "does not match its recorded size or SHA-256");
/** The bytes that went into the archive, not a second reading of the file. */
export function checkStreamed(file: ArchiveFile, bytes: Measured) {
  if (
    !bytes.size ||
    bytes.size !== file.size ||
    (file.checksum && bytes.hash !== file.checksum)
  )
    throw mismatch(file.subject);
}

/** Every value as the archive will carry it. */
function carried(row: Row) {
  const out: Row = {};
  for (const [key, value] of Object.entries(row))
    out[key] = value instanceof Date ? value.toISOString() : value;
  return out;
}
/**
 * Hold each row to the rules of the restore while it is written. Relations and
 * unique values are constraints of the database that the snapshot reads, so
 * only the rules it does not enforce need memory: a few numbers per work.
 */
export function sourceCheck(streamed: ReadonlyMap<string, Measured>) {
  const works = new Set<unknown>();
  const linked = new Map<number, string>();
  const accounts: Row[] = [];
  let settings = 0;
  return {
    reader(dataset: Dataset, table: (typeof ARCHIVE_DATASET_MANIFEST)[number]["table"]) {
      const read = rowReader(table, dataset, null, 3, false);
      const refs = refsOf[dataset];
      let index = 0;
      return (row: Row) => {
        const subject = `${dataset} record ${String(row.id ?? index)}`;
        try {
          read(carried(row), index++);
          if (dataset === "loans" || dataset === "entryExits")
            for (const id of linkedArtworks(row)) linked.set(id, subject);
        } catch (error) {
          throw new DamagedSource(subject, `could not be restored: ${(error as Error).message.replace(/\.$/, "")}`);
        }
        if (dataset === "artworks") works.add(row.id);
        if (dataset === "orgSettings") settings++;
        if (dataset === "orgUsers") accounts.push({ role: row.role, status: row.status });
        for (const ref of refs?.(row) ?? [])
          try {
            checkRef(ref, (key) => {
              const bytes = streamed.get(key);
              if (!bytes) throw Error("Missing file data.");
              return bytes;
            });
          } catch (error) {
            throw new DamagedSource(subjectOf(ref, row), `does not agree with its record: ${(error as Error).message}`);
          }
      };
    },
    finish() {
      for (const [id, subject] of linked)
        if (!works.has(id))
          throw new DamagedSource(subject, `refers to artwork ${id}, which does not exist`);
      try {
        checkAccounts(accounts, settings, true);
      } catch (error) {
        throw new DamagedSource("the installation", `could not be restored: ${(error as Error).message.replace(/\.$/, "")}`);
      }
    },
  };
}

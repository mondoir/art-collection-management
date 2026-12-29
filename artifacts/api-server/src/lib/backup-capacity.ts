import { sql } from "drizzle-orm";
import { getHeapStatistics } from "node:v8";
import { constrainedMemory, memoryUsage } from "node:process";
import { statfs } from "node:fs/promises";
import { ARCHIVE_DATASET_MANIFEST } from "./backup-manifest";
import { BACKUP_DIR } from "./backup-paths";

// Measure logical rows in the writer's MVCC snapshot, not physical table sizes
// (which include dead tuples and can hide compressed and out-of-line values).
export function logicalSizeQuery() {
  const sizes = ARCHIVE_DATASET_MANIFEST.map(
    ({ table }) =>
      sql`select sum(octet_length(row_to_json(r)::text)+1) as bytes from ${table} r`,
  );
  sizes.push(sql`select sum(octet_length(row_to_json(r)::text)+1) as bytes from permanent_register r`);
  sizes.push(sql`select sum(octet_length(row_to_json(r)::text)+1) as bytes from receipt_history r`);
  sizes.push(sql`select sum(octet_length(row_to_json(r)::text)+1) as bytes from rights_history r`);
  sizes.push(sql`select sum(octet_length(row_to_json(r)::text)+1) as bytes from rights_attributions r`);
  return sql`select coalesce(sum(bytes),0)::text as bytes from (${sql.join(sizes, sql` union all `)}) totals`;
}
export class ExternalRecoveryRequired extends Error {
  readonly code = "HOST_RECOVERY_REQUIRED";
  readonly statusCode = 409;
}
const GIB = 1024 ** 3;
const gib = (bytes: number) => `${(bytes / GIB).toFixed(1)} GB`;
// Archives up to version 1.0.78 hold every file as text and were never larger.
export const MAX_BACKUP_DECOMPRESSED_BYTES = 256 * 1024 * 1024;
export const MAX_LEGACY_BYTES = MAX_BACKUP_DECOMPRESSED_BYTES + 1024 * 1024; // gzip framing and GCM envelope

export interface ArchiveSize {
  bytes: number;
  values: number;
}
// Measured with test-capacity.sh. Restore holds the parsed rows and a
// normalised copy. Text costs its bytes. Each value also costs object slots.
const PER_VALUE = 96;
const HEAP_RESERVE = 96 * 1024 * 1024;
const PROCESS_RESERVE = 224 * 1024 * 1024;
/**
 * Capture headroom once before indexing. Charging the live index again by
 * resampling during admission would count the same storage twice.
 */
export function archiveMemory() {
  const container = constrainedMemory() || Infinity;
  const { heapUsed, rss } = memoryUsage();
  return Math.max(
    0,
    Math.min(
      getHeapStatistics().heap_size_limit - Math.max(HEAP_RESERVE, heapUsed + HEAP_RESERVE / 2),
      container - Math.max(PROCESS_RESERVE, rss + HEAP_RESERVE),
    ),
  );
}
export const recordMemory = ({ bytes, values }: ArchiveSize) =>
  bytes + values * PER_VALUE;
// Conservative allowance for both maps, SHA-256, offsets, reference sets,
// generation rename maps and publication state. A fixed minimum also bounds
// entry count, even for one-byte files. File contents are never charged.
const PER_FILE = 3072;
const NAME_COPIES_UTF16 = 12;
export const indexCost = (key: string) => PER_FILE + NAME_COPIES_UTF16 * Buffer.byteLength(key);
export function admitArchive(size: ArchiveSize, indexBytes = 0, budget = archiveMemory()) {
  const need = recordMemory(size) + indexBytes;
  if (need > budget)
    throw new ExternalRecoveryRequired(
      `The records in this backup need more memory than the application has (${gib(budget)} available). The backup is not damaged. Give the application more memory and try again.`,
    );
}
/** What the database and everybody else keep while an archive is written. */
const DISK_SHARE = 0.02;
const DISK_LEAST = 256 * 1024 * 1024;
export async function requireSpace(bytes: number) {
  if (!Number.isSafeInteger(bytes) || bytes < 0) throw Error("Invalid backup size.");
  const disk = await statfs(BACKUP_DIR);
  const free = disk.bavail * disk.bsize;
  const reserve = Math.max(DISK_LEAST, disk.blocks * disk.bsize * DISK_SHARE);
  if (bytes + reserve > free)
    throw new StorageTooSmall(
      `Not enough free disk space on the server: this needs ${gib(bytes + reserve)} and ${gib(free)} is free. Nothing was changed. Free some space, keep fewer local backups, or add disk space.`,
    );
}
export class StorageTooSmall extends ExternalRecoveryRequired {}

import { getTableColumns, sql, type SQL } from "drizzle-orm";
import type { PgTable } from "drizzle-orm/pg-core";
import type { db } from "@workspace/db";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Row = Record<string, unknown>;
// The PostgreSQL protocol counts bind parameters in 16 bits. Every declared
// column is counted for every row, including columns that bind nothing.
export const PROTOCOL_PARAMETERS = 65_535;
export const BATCH_PARAMETERS = 30_000;
export const BATCH_BYTES = 4 * 1024 * 1024;

function weigh(row: Row) {
  let bytes = 0;
  for (const value of Object.values(row)) {
    if (typeof value === "string") bytes += Buffer.byteLength(value);
    else if (value && typeof value === "object" && !(value instanceof Date))
      bytes += Buffer.byteLength(JSON.stringify(value));
    else bytes += 16;
  }
  return bytes;
}
/** Split rows by parameters and bytes. One oversized row is still one statement. */
export function* batches<T extends Row>(columns: number, rows: Iterable<T>) {
  const most = Math.max(1, Math.floor(BATCH_PARAMETERS / columns));
  let batch: T[] = [];
  let bytes = 0;
  for (const row of rows) {
    const size = weigh(row);
    if (batch.length && (batch.length === most || bytes + size > BATCH_BYTES)) {
      yield batch;
      batch = [];
      bytes = 0;
    }
    batch.push(row);
    bytes += size;
  }
  if (batch.length) yield batch;
}
/**
 * Row triggers and foreign keys keep the plan made for the first row. In an
 * empty destination that plan is a full scan, so the cost grows with the square
 * of the collection. Current statistics replace it after the first batch.
 */
async function replan(tx: Tx, table: PgTable, batch: number) {
  if (batch === 0) await tx.execute(sql`ANALYZE ${table}`);
}
/**
 * Insert any number of rows inside the caller's transaction. The caller still
 * owns atomicity: a failure in a later batch rejects and must roll back all.
 */
export async function insertRows(
  tx: Tx,
  table: PgTable,
  rows: Iterable<Row>,
  prepare: (rows: Row[]) => Row[] = (r) => r,
) {
  const columns = Object.keys(getTableColumns(table)).length;
  let done = 0;
  for (const batch of batches(columns, rows)) {
    await tx.insert(table).values(prepare(batch) as never[]);
    await replan(tx, table, done++);
  }
}
/** The same batches, skipping rows whose key exists. Returns the inserted keys. */
export async function insertNew<T>(
  tx: Tx,
  table: PgTable,
  rows: Iterable<Row>,
  key: SQL<T>,
  prepare: (rows: Row[]) => Row[] = (r) => r,
) {
  const added = new Set<T>();
  const columns = Object.keys(getTableColumns(table)).length;
  let done = 0;
  for (const batch of batches(columns, rows)) {
    const result = await tx
      .insert(table)
      .values(prepare(batch) as never[])
      .onConflictDoNothing()
      .returning({ key });
    for (const row of result) added.add(row.key as T);
    await replan(tx, table, done++);
  }
  return added;
}

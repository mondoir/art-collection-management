import type { Request, Response } from "express";
import { desc, sql, type SQL } from "drizzle-orm";
import type { AnyPgColumn, PgTable } from "drizzle-orm/pg-core";
import { db } from "@workspace/db";
import type { RolePermissions } from "../auth";
import { pageHeaders, pageWindow } from "../page-window";
import type { Tx } from "../publication-policy";

/**
 * One institutional ledger. A page and a complete report share the selection,
 * the order, the relations and the role restrictions, so they cannot disagree.
 */
export interface Ledger {
  readonly table: PgTable & { id: AnyPgColumn };
  /** Newest first. The identity always breaks a tie. */
  readonly newest: AnyPgColumn;
  readonly permission?: keyof RolePermissions;
  /** Selection from the request. Throws `InvalidFilter` for a filter it cannot honour. */
  where(req: Request): SQL | undefined;
  /** The given records, in any order, as this role may read them. */
  load(req: Request, tx: Tx, ids: number[]): Promise<{ id: number }[]>;
  /** Sorts before the date, for a register that is read in another order. */
  group?(req: Request): SQL | undefined;
  /** What the selection covers, when the request limits it to some works. */
  scope?(req: Request): string | undefined;
}
export class InvalidFilter extends Error {
  readonly statusCode = 400;
  readonly code = "INVALID_FILTER";
}
export const PAGE_DEFAULT = 100;
export const PAGE_MAXIMUM = 250;
/** Records read, related and serialized at once. */
export const CHUNK = 250;

const order = (l: Ledger, req: Request) => {
  const newest = sql`${desc(l.newest)}, ${desc(l.table.id)}`;
  const group = l.group?.(req);
  return group ? sql`${group}, ${newest}` : newest;
};
/** One view of the database for every statement in `work`. */
export const snapshot = <T>(work: (tx: Tx) => Promise<T>) =>
  db.transaction(work, {
    isolationLevel: "repeatable read",
    accessMode: "read only",
  });
async function arranged(l: Ledger, req: Request, tx: Tx, ids: number[]) {
  if (!ids.length) return [];
  const rows = new Map(
    (await l.load(req, tx, ids)).map((row) => [row.id, row]),
  );
  return ids.map((id) => {
    const row = rows.get(id);
    if (!row) throw new Error("A selected record is missing.");
    return row;
  });
}
/** A bounded page with the total of the same snapshot. */
export async function readPage(l: Ledger, req: Request, res: Response) {
  const { limit, offset } = pageWindow(req, PAGE_DEFAULT, PAGE_MAXIMUM);
  const where = l.where(req);
  const { items, total } = await snapshot(async (tx) => {
    const ids = await tx
      .select({ id: l.table.id })
      .from(l.table)
      .where(where)
      .orderBy(order(l, req))
      .limit(limit)
      .offset(offset);
    return {
      total: await tx.$count(l.table, where),
      items: await arranged(l, req, tx, ids.map((r) => Number(r.id))),
    };
  });
  pageHeaders(res, total, offset, items.length);
  return { items, total };
}
/** Every selected record of the caller's snapshot, a chunk at a time. */
export async function* readEvery(
  l: Ledger,
  req: Request,
  tx: Tx,
  signal: AbortSignal,
) {
  const where = l.where(req);
  const ids = tx
    .select({ id: l.table.id })
    .from(l.table)
    .where(where)
    .orderBy(order(l, req));
  await tx.execute(sql`DECLARE ledger NO SCROLL CURSOR FOR ${ids}`);
  for (;;) {
    signal.throwIfAborted();
    const { rows } = await tx.execute<{ id: number }>(
      sql.raw(`FETCH ${CHUNK} FROM ledger`),
    );
    yield* await arranged(l, req, tx, rows.map((r) => Number(r.id)));
    if (rows.length < CHUNK) break;
  }
  await tx.execute(sql`CLOSE ledger`);
}

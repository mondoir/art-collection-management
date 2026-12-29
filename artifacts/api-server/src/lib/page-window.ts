import type { Request, Response } from "express";
import { desc, type SQL } from "drizzle-orm";
import type { AnyPgColumn, PgTable } from "drizzle-orm/pg-core";
import { db } from "@workspace/db";
const MAX_OFFSET = 2147483647;
export function pageWindow(req: Request, defaultSize: number, maximum: number) {
  const bounded = (
    value: unknown,
    fallback: number,
    min: number,
    max: number,
  ) =>
    typeof value === "string" && /^\d+$/.test(value)
      ? Math.min(max, Math.max(min, Number(value)))
      : fallback;
  return {
    limit: bounded(req.query.limit, defaultSize, 1, maximum),
    offset: bounded(req.query.offset, 0, 0, MAX_OFFSET),
  };
}
export function pageHeaders(
  res: Response,
  total: number,
  offset: number,
  length: number,
) {
  res.setHeader("Cache-Control", "private, no-store");
  res.setHeader("X-Total-Count", String(total));
  res.setHeader("X-Has-More", String(offset + length < total));
}
/** One bounded page of a working list, newest first, with its total in the headers. */
export async function listPage<T extends PgTable & { id: AnyPgColumn }>(
  req: Request,
  res: Response,
  table: T,
  newest: AnyPgColumn,
  where?: SQL,
) {
  const { limit, offset } = pageWindow(req, 100, 250);
  const rows = await db
    .select()
    .from(table as PgTable)
    .where(where)
    .orderBy(desc(newest), desc(table.id))
    .limit(limit)
    .offset(offset);
  pageHeaders(res, await db.$count(table, where), offset, rows.length);
  return rows as T["$inferSelect"][];
}

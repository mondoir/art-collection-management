// One object's histories, newest first, always a bounded page at a time.
import type { Request } from "express";
import { desc, eq, inArray, or, type SQL } from "drizzle-orm";
import type { PgTable, AnyPgColumn } from "drizzle-orm/pg-core";
import {
  db,
  movementsTable,
  conditionReportsTable,
  valuationsTable,
  loansTable,
  loanObjectsTable,
  entryExitsTable,
  entryExitObjectsTable,
} from "@workspace/db";
import { locationNames } from "./artwork-row";
import { reportAccess, hiddenLoan, hiddenReceipt } from "./document-policy";

/** Newest entries sent with the record. Older ones are read page by page. */
export const HISTORY_PAGE = 50;
export const HISTORY_KINDS = ["movements", "conditionReports", "valuations", "loans", "entryExits"] as const;
export type HistoryKind = (typeof HISTORY_KINDS)[number];
type Work = { id: number; title: string; accessionNumber: string | null };

async function slice<T extends PgTable & { id: AnyPgColumn }>(table: T, where: SQL, newest: AnyPgColumn, limit: number, offset: number) {
  const [rows, total] = await Promise.all([
    db.select().from(table as PgTable).where(where).orderBy(desc(newest), desc(table.id)).limit(limit).offset(offset),
    db.$count(table, where),
  ]);
  return { rows: rows as T["$inferSelect"][], total };
}

export async function historyPage(req: Request, work: Work, kind: HistoryKind, limit: number, offset: number): Promise<{ rows: unknown[]; total: number }> {
  const money = Boolean(req.operator?.permissions.canViewValuations);
  const labels = { artworkTitle: work.title, accessionNumber: work.accessionNumber };
  const shown = <T extends { createdAt: Date }>(row: T) => ({ ...row, ...labels, createdAt: row.createdAt.toISOString() });
  switch (kind) {
    case "movements": {
      const { rows, total } = await slice(movementsTable, eq(movementsTable.artworkId, work.id), movementsTable.movedAt, limit, offset);
      const names = await locationNames(rows.flatMap((m) => [m.fromLocationId, m.toLocationId]));
      return {
        total,
        rows: rows.map((m) => ({
          ...shown(m),
          fromLocationName: m.fromLocationId ? (names.get(m.fromLocationId) ?? null) : null,
          toLocationName: names.get(m.toLocationId) ?? null,
        })),
      };
    }
    case "conditionReports": {
      const { rows, total } = await slice(conditionReportsTable, eq(conditionReportsTable.artworkId, work.id), conditionReportsTable.inspectionDate, limit, offset);
      const report = await reportAccess(req, rows);
      return { total, rows: rows.map((c) => ({ ...shown(c), ...report(c) })) };
    }
    case "valuations": {
      if (!money) return { rows: [], total: 0 };
      const { rows, total } = await slice(valuationsTable, eq(valuationsTable.artworkId, work.id), valuationsTable.valuationDate, limit, offset);
      return { total, rows: rows.map(shown) };
    }
    case "loans": {
      // Primary object or any object of a multi-object loan, each loan once.
      const linked = db.select({ id: loanObjectsTable.loanId }).from(loanObjectsTable).where(eq(loanObjectsTable.artworkId, work.id));
      const where = or(eq(loansTable.artworkId, work.id), inArray(loansTable.id, linked))!;
      const { rows, total } = await slice(loansTable, where, loansTable.startDate, limit, offset);
      return {
        total,
        rows: rows.map((l) => ({
          ...shown(l),
          ...(money ? {} : { ...hiddenLoan, contactName: null, contactEmail: null, insuranceValueAed: null }),
        })),
      };
    }
    case "entryExits": {
      const linked = db.select({ id: entryExitObjectsTable.entryExitId }).from(entryExitObjectsTable).where(eq(entryExitObjectsTable.artworkId, work.id));
      const where = or(eq(entryExitsTable.artworkId, work.id), inArray(entryExitsTable.id, linked))!;
      const { rows, total } = await slice(entryExitsTable, where, entryExitsTable.recordedDate, limit, offset);
      return { total, rows: rows.map((e) => ({ ...shown(e), ...(money ? {} : hiddenReceipt) })) };
    }
  }
}

/** The newest page of every history, with the full count of each. */
export async function recentHistory(req: Request, work: Work) {
  const pages = await Promise.all(HISTORY_KINDS.map((kind) => historyPage(req, work, kind, HISTORY_PAGE, 0)));
  return {
    ...Object.fromEntries(HISTORY_KINDS.map((kind, i) => [kind, pages[i]!.rows])),
    historyTotals: Object.fromEntries(HISTORY_KINDS.map((kind, i) => [kind, pages[i]!.total])),
  };
}

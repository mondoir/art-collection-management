import { Router, type IRouter } from "express";
import { sql } from "drizzle-orm";
import { db } from "@workspace/db";
import { requirePermission } from "../lib/auth";
import { DATE_COLUMNS } from "../lib/date-columns";

const router: IRouter = Router();
const LIMIT = 1_000;

/** Stored values that are not real dates. Listed only; a person decides the correction. */
export async function invalidDates(limit = LIMIT) {
  const parts = DATE_COLUMNS.map(
    ({ table, column, timed }) =>
      sql`select ${table}::text as "table", id, ${column}::text as "column", ${sql.identifier(column)} as value from ${sql.identifier(table)}
          where ${sql.identifier(column)} is not null and ${sql.identifier(column)} <> '' and not mcm_is_date(${sql.identifier(column)}, ${timed}::boolean)`,
  );
  const result = await db.execute(sql`select * from (${sql.join(parts, sql` union all `)}) found order by "table", id limit ${limit + 1}`);
  const rows = result.rows as unknown as { table: string; id: number; column: string; value: string }[];
  return { rows: rows.slice(0, limit), more: rows.length > limit };
}

router.get("/system/invalid-dates", requirePermission("canManageSettings"), async (req, res, next) => {
  try {
    const found = await invalidDates(req.query["format"] === "csv" ? 100_000 : LIMIT);
    if (req.query["format"] !== "csv") {
      res.json(found);
      return;
    }
    // Quoted, with formula characters neutralised for spreadsheets.
    const cell = (value: unknown) => `"${String(value).replace(/^[=+\-@\t\r]/, "'$&").replace(/"/g, '""')}"`;
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", 'attachment; filename="dates-needing-correction.csv"');
    res.end(["record type,record id,field,stored value", ...found.rows.map((r) => [r.table, r.id, r.column, r.value].map(cell).join(","))].join("\r\n"));
  } catch (err) {
    next(err);
  }
});

export default router;

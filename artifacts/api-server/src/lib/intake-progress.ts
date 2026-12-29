// Which steps are still missing. An arrival is one object on one entry receipt,
// and its evidence is what was recorded for that receipt (migration 0047).
import { sql, type SQL } from "drizzle-orm";
import { db } from "@workspace/db";

/** Every object of every entry receipt. */
const arrivals = sql`
  SELECT e.id, e.reference_number, e.recorded_date, e.status, j.artwork_id
  FROM entry_exits e JOIN entry_exit_objects j ON j.entry_exit_id = e.id
  WHERE e.record_type = 'entry'`;
const isOpen = (status: SQL) => sql`${status} IN ('received', 'open')`;

/**
 * Current work is judged by where the object is now: put somewhere for this
 * arrival and not in transit. An ended arrival is history: it was put in a place
 * at some time during it, whatever happened to the object afterwards.
 */
const placed = (work: SQL, receipt: SQL, status: SQL) => sql`EXISTS (
    SELECT 1 FROM movements m JOIN locations t ON t.id = m.to_location_id
    WHERE m.artwork_id = ${work}.id AND m.receipt_id = ${receipt} AND (${isOpen(status)} OR t.location_type <> 'transit'))
  AND (NOT ${isOpen(status)} OR EXISTS (SELECT 1 FROM locations l WHERE l.id = ${work}.current_location_id AND l.location_type <> 'transit'))`;

/** The named arrival of an object, and no other. Unnamed: its newest open one, else its newest. */
export async function arrivalOf(artworkId: number, receiptId?: number) {
  const { rows } = await db.execute<{ id: number; reference: string; date: string; status: string; open: boolean; placed: boolean }>(sql`
    SELECT a.id, a.reference_number AS reference, a.recorded_date AS date, a.status, ${isOpen(sql`a.status`)} AS open,
           (${placed(sql`w`, sql`a.id`, sql`a.status`)}) AS placed
    FROM (${arrivals}) a JOIN artworks w ON w.id = a.artwork_id
    WHERE a.artwork_id = ${artworkId} ${receiptId ? sql`AND a.id = ${receiptId}` : sql``}
    ORDER BY ${isOpen(sql`a.status`)} DESC, a.id DESC LIMIT 1`);
  return rows[0] ?? null;
}

export type Step = "condition" | "location" | "image";
export type OpenItem = {
  id: number;
  title: string;
  number: string;
  receiptId: number | null;
  outstanding: Step[];
};

export async function openWork(options: { backlog?: boolean; q?: string; receiptId?: number; includeDone?: boolean; offset?: number; limit: number }) {
  const { backlog, q, receiptId, includeDone, offset = 0, limit } = options;
  const like = `%${(q ?? "").replace(/[\\%_]/g, "\\$&")}%`;
  const rows = backlog
    ? sql`
      SELECT w.id, w.title, coalesce(w.accession_number, w.object_number) AS number, NULL::int AS "receiptId",
        array_remove(ARRAY[
          CASE WHEN w.image_url IS NULL AND NOT EXISTS (SELECT 1 FROM media_assets i WHERE i.artwork_id = w.id) THEN 'image' END,
          CASE WHEN NOT EXISTS (SELECT 1 FROM condition_reports c WHERE c.artwork_id = w.id) THEN 'condition' END
        ], NULL) AS outstanding
      FROM artworks w WHERE w.deleted_at IS NULL AND w.status = 'in_storage'`
    : sql`
      SELECT w.id, w.title, coalesce(w.accession_number, w.object_number) AS number, a.id AS "receiptId",
        array_remove(ARRAY[
          CASE WHEN NOT EXISTS (SELECT 1 FROM condition_reports c WHERE c.artwork_id = w.id AND c.receipt_id = a.id) THEN 'condition' END,
          CASE WHEN NOT (${placed(sql`w`, sql`a.id`, sql`a.status`)}) THEN 'location' END
        ], NULL) AS outstanding
      FROM (${arrivals}) a JOIN artworks w ON w.id = a.artwork_id
      WHERE w.deleted_at IS NULL ${receiptId ? sql`AND a.id = ${receiptId}` : sql`AND ${isOpen(sql`a.status`)}`}`;
  // Counted apart from the page, so that a page beyond the end keeps the total.
  const result = await db.execute<OpenItem & { total: number }>(sql`
    WITH matched AS (
      SELECT * FROM (${rows}) r
      WHERE ${includeDone ? sql`TRUE` : sql`cardinality(outstanding) > 0`} ${q ? sql`AND (title ILIKE ${like} OR number ILIKE ${like})` : sql``})
    SELECT t.total, p.* FROM (SELECT count(*)::int AS total FROM matched) t
    LEFT JOIN (SELECT * FROM matched ORDER BY "receiptId" DESC, id DESC LIMIT ${limit} OFFSET ${offset}) p ON TRUE
    ORDER BY p."receiptId" DESC, p.id DESC`);
  return { total: result.rows[0]!.total, items: result.rows.filter((r) => r.id !== null).map(({ total: _, ...item }) => item) };
}

/** One object cannot be on two open arrivals: the earlier one is completed first. */
export async function requireNoOpenArrival(tx: Pick<typeof db, "execute">, artworkIds: number[]) {
  if (!artworkIds.length) return;
  const ids = sql.join(artworkIds.map((id) => sql`${id}`), sql`, `);
  await tx.execute(sql`SELECT id FROM artworks WHERE id IN (${ids}) ORDER BY id FOR UPDATE`);
  const { rows } = await tx.execute<{ reference: string }>(sql`SELECT reference_number AS reference FROM (${arrivals}) a WHERE artwork_id IN (${ids}) AND ${isOpen(sql`status`)} LIMIT 1`);
  if (rows[0])
    throw Object.assign(new Error(`An object is still on the open entry receipt ${rows[0].reference}. Complete that receipt first.`), { statusCode: 409, code: "RECEIPT_OVERLAP" });
}

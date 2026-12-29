import { inArray, sql } from "drizzle-orm";
import { db, artworksTable } from "@workspace/db";

/** Names the object a register row is about, so nobody has to read a database id. */
export async function withArtworkLabels<T extends { artworkId: number | null }>(rows: T[]) {
  const ids = [...new Set(rows.flatMap((row) => (row.artworkId ? [row.artworkId] : [])))];
  const found = ids.length
    ? await db
        .select({ id: artworksTable.id, title: artworksTable.title, number: sql<string>`coalesce(${artworksTable.accessionNumber}, ${artworksTable.objectNumber})` })
        .from(artworksTable)
        .where(inArray(artworksTable.id, ids))
    : [];
  const labels = new Map(found.map((a) => [a.id, `${a.number} : ${a.title}`]));
  return rows.map((row) => ({ ...row, artworkLabel: row.artworkId ? (labels.get(row.artworkId) ?? null) : null }));
}

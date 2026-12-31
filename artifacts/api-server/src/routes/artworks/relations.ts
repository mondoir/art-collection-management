// Parts, pairs and related works. One row serves both works: each sees it from
// its own side, and removing it on either side removes it for both.
import { Router, type IRouter } from "express";
import { and, asc, eq, inArray, isNull, or, sql } from "drizzle-orm";
import { db, artworkRelationsTable, artworksTable } from "@workspace/db";
import { recordAuditEvent } from "../../lib/audit";
import { requirePermission } from "../../lib/auth";
import { identifier } from "../../lib/receipt-review";
import type { Tx } from "../../lib/publication-policy";

const router: IRouter = Router();
const PAGE = 100;
const relationRefused = (statusCode: number, code: string, message: string) => Object.assign(new Error(message), { statusCode, code });
/** How the other work stands to the one asked about. */
const SIDES = ["part_of", "has_part", "pair", "related"] as const;
type Side = (typeof SIDES)[number];

const touching = (id: number) => or(eq(artworkRelationsTable.artworkId, id), eq(artworkRelationsTable.relatedId, id));
const sideOf = (row: { artworkId: number; kind: string }, id: number): Side =>
  row.kind !== "part_of" ? (row.kind as Side) : row.artworkId === id ? "part_of" : "has_part";
const numberOf = sql<string>`coalesce(${artworksTable.accessionNumber}, ${artworksTable.objectNumber})`;

router.get("/artworks/:id/relations", async (req, res) => {
  const id = identifier(req.params["id"]);
  const offset = Math.max(0, Math.trunc(Number(req.query["offset"])) || 0);
  const [count] = await db.select({ n: sql<number>`count(*)` }).from(artworkRelationsTable).where(touching(id));
  // The whole and the pair come first; parts and related works may be many.
  const rows = await db.select().from(artworkRelationsTable).where(touching(id))
    .orderBy(sql`CASE WHEN ${artworkRelationsTable.kind} = 'part_of' AND ${artworkRelationsTable.artworkId} = ${id} THEN 0 WHEN ${artworkRelationsTable.kind} = 'pair' THEN 1 WHEN ${artworkRelationsTable.kind} = 'part_of' THEN 2 ELSE 3 END`, asc(artworkRelationsTable.id))
    .limit(PAGE).offset(offset);
  const others = rows.map((row) => (row.artworkId === id ? row.relatedId : row.artworkId));
  const works = others.length
    ? await db.select({ id: artworksTable.id, title: artworksTable.title, number: numberOf, deletedAt: artworksTable.deletedAt }).from(artworksTable).where(inArray(artworksTable.id, others))
    : [];
  res.json({ total: Number(count!.n), items: rows.map((row, i) => {
    const work = works.find((w) => w.id === others[i])!;
    return { id: row.id, relation: sideOf(row, id), note: row.note, other: { id: work.id, title: work.title, number: work.number, archived: !!work.deletedAt } };
  }) });
});

/** A whole cannot be, directly or further up, a part of its own part. */
async function refuseLoop(tx: Tx, part: number, whole: number) {
  const seen = new Set<number>();
  for (let at: number | undefined = whole; at && !seen.has(at); ) {
    if (at === part) throw relationRefused(409, "RELATION_LOOP", "An object cannot be a part of itself, directly or through its parts.");
    seen.add(at);
    const [up]: { relatedId: number }[] = await tx.select({ relatedId: artworkRelationsTable.relatedId }).from(artworkRelationsTable)
      .where(and(eq(artworkRelationsTable.artworkId, at), eq(artworkRelationsTable.kind, "part_of")));
    at = up?.relatedId;
  }
}

const events = async (req: Parameters<typeof recordAuditEvent>[0]["req"], tx: Tx, action: string, summary: string, row: { id: number; artworkId: number; relatedId: number; kind: string }) => {
  for (const artworkId of [row.artworkId, row.relatedId])
    await recordAuditEvent({ req, tx, procedure: "Linked records", action, entityType: "artwork", entityId: artworkId, summary, details: { relationId: row.id, kind: row.kind, artworkId: row.artworkId, relatedId: row.relatedId } });
};

router.post("/artworks/:id/relations", requirePermission("canMutateCatalogue"), async (req, res) => {
  const id = identifier(req.params["id"]);
  const body = (req.body ?? {}) as Record<string, unknown>;
  const side = body["relation"] as Side;
  const other = Number(body["otherId"]);
  if (!SIDES.includes(side) || !Number.isInteger(other) || other <= 0) throw relationRefused(400, "VALIDATION_ERROR", "Choose how the objects belong together.");
  if (other === id) throw relationRefused(400, "VALIDATION_ERROR", "Choose a different object.");
  if (body["note"] != null && (typeof body["note"] !== "string" || body["note"].length > 500)) throw relationRefused(400, "VALIDATION_ERROR", "A field is too long or is not text.");
  const note = typeof body["note"] === "string" ? body["note"].trim() || null : null;
  const kind = side === "has_part" ? "part_of" : side;
  const symmetric = kind !== "part_of";
  const [artworkId, relatedId] = side === "has_part" || (symmetric && other < id) ? [other, id] : [id, other];
  await db.transaction(async (tx) => {
    // One writer at a time: the rules below span several rows.
    await tx.execute(sql`SELECT pg_advisory_xact_lock(743127612)`);
    const works = await tx.select({ id: artworksTable.id, number: numberOf }).from(artworksTable)
      .where(and(inArray(artworksTable.id, [id, other]), isNull(artworksTable.deletedAt))).orderBy(asc(artworksTable.id)).for("share");
    if (works.length !== 2) throw relationRefused(404, "NOT_FOUND", "Artwork record not found.");
    const [same] = await tx.select().from(artworkRelationsTable)
      .where(and(eq(artworkRelationsTable.artworkId, artworkId), eq(artworkRelationsTable.relatedId, relatedId), eq(artworkRelationsTable.kind, kind)));
    if (same) return;
    if (kind === "part_of") {
      const [whole] = await tx.select({ id: artworkRelationsTable.id }).from(artworkRelationsTable)
        .where(and(eq(artworkRelationsTable.artworkId, artworkId), eq(artworkRelationsTable.kind, "part_of")));
      if (whole) throw relationRefused(409, "RELATION_HAS_WHOLE", "That part already belongs to another whole.");
      await refuseLoop(tx, artworkId, relatedId);
    }
    if (kind === "pair") {
      const [taken] = await tx.select({ id: artworkRelationsTable.id }).from(artworkRelationsTable)
        .where(and(eq(artworkRelationsTable.kind, "pair"), or(touching(artworkId), touching(relatedId)))).limit(1);
      if (taken) throw relationRefused(409, "RELATION_PAIRED", "One of these objects is already in a pair.");
    }
    const [row] = await tx.insert(artworkRelationsTable).values({ artworkId, relatedId, kind, note }).returning();
    const name = (workId: number) => works.find((w) => w.id === workId)!.number;
    const summary = kind === "part_of" ? `Recorded ${name(artworkId)} as a part of ${name(relatedId)}.`
      : kind === "pair" ? `Recorded ${name(artworkId)} and ${name(relatedId)} as a pair.`
      : `Recorded ${name(artworkId)} and ${name(relatedId)} as related.`;
    await events(req, tx, "LINK_OBJECTS", summary, row!);
  });
  res.status(204).end();
});

router.delete("/artworks/:id/relations/:relationId", requirePermission("canMutateCatalogue"), async (req, res) => {
  const id = identifier(req.params["id"]);
  const relationId = identifier(req.params["relationId"]);
  await db.transaction(async (tx) => {
    const [gone] = await tx.delete(artworkRelationsTable).where(and(eq(artworkRelationsTable.id, relationId), touching(id))).returning();
    if (!gone) throw relationRefused(404, "NOT_FOUND", "That link is no longer there.");
    await events(req, tx, "UNLINK_OBJECTS", "Removed the link between two objects.", gone);
  });
  res.status(204).end();
});

export default router;

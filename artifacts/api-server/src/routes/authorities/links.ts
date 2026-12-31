// Links between works and authority records, including matching the artist text
// already on the works. A person chooses every match.
import { Router, type IRouter } from "express";
import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import { db, artworkAuthoritiesTable, artworksTable, authoritiesTable } from "@workspace/db";
import { recordAuditEvent } from "../../lib/audit";
import { requirePermission } from "../../lib/auth";
import { identifier } from "../../lib/receipt-review";
import { lockAuthorities, authorityRefused, usable, view } from "../../lib/authority";
import { AUTHORITY_ROLES, nameKey, type AuthorityKind, type AuthorityRole } from "../../../../../lib/authority-roles.mjs";

const router: IRouter = Router();

const linksOf = (artworkId: number) => db.select({ link: artworkAuthoritiesTable, record: authoritiesTable })
  .from(artworkAuthoritiesTable).innerJoin(authoritiesTable, eq(authoritiesTable.id, artworkAuthoritiesTable.authorityId))
  .where(eq(artworkAuthoritiesTable.artworkId, artworkId)).orderBy(asc(artworkAuthoritiesTable.role), asc(artworkAuthoritiesTable.id));

router.get("/artworks/:id/authorities", async (req, res) => {
  const rows = await linksOf(identifier(req.params["id"]));
  res.json(rows.map(({ link, record }) => ({ id: link.id, role: link.role, record: view(record) })));
});

router.post("/artworks/:id/authorities", requirePermission("canMutateCatalogue"), async (req, res) => {
  const artworkId = identifier(req.params["id"]);
  const role = String((req.body ?? {}).role) as AuthorityRole;
  const authorityId = Number((req.body ?? {}).authorityId);
  await db.transaction(async (tx) => {
    await lockAuthorities(tx);
    const [work] = await tx.select({ id: artworksTable.id }).from(artworksTable).where(and(eq(artworksTable.id, artworkId), isNull(artworksTable.deletedAt)));
    if (!work) throw authorityRefused(404, "NOT_FOUND", "Artwork record not found.");
    const record = await usable(tx, authorityId || 0);
    if (!AUTHORITY_ROLES[role]?.includes(record.kind as AuthorityKind)) throw authorityRefused(400, "VALIDATION_ERROR", "This role does not fit this kind of record.");
    const added = await tx.insert(artworkAuthoritiesTable).values({ artworkId, authorityId, role }).onConflictDoNothing().returning();
    if (!added.length) return;
    await recordAuditEvent({ req, tx, procedure: "Authorities", action: "LINK_AUTHORITY", entityType: "artwork", entityId: artworkId, summary: `Linked ${record.label} as ${role}.`, details: { authorityId, role } });
  });
  res.status(204).end();
});

router.delete("/artworks/:id/authorities/:linkId", requirePermission("canMutateCatalogue"), async (req, res) => {
  const artworkId = identifier(req.params["id"]);
  const linkId = identifier(req.params["linkId"]);
  await db.transaction(async (tx) => {
    const [gone] = await tx.delete(artworkAuthoritiesTable).where(and(eq(artworkAuthoritiesTable.id, linkId), eq(artworkAuthoritiesTable.artworkId, artworkId))).returning();
    if (!gone) throw authorityRefused(404, "NOT_FOUND", "That link is no longer there.");
    const [record] = await tx.select().from(authoritiesTable).where(eq(authoritiesTable.id, gone.authorityId));
    await recordAuditEvent({ req, tx, procedure: "Authorities", action: "UNLINK_AUTHORITY", entityType: "artwork", entityId: artworkId, summary: `Removed the link to ${record!.label} as ${gone.role}.`, details: { authorityId: gone.authorityId, role: gone.role } });
  });
  res.status(204).end();
});

// Artist text on works that have no maker record yet.
const unmatched = and(isNull(artworksTable.deletedAt), sql`btrim(${artworksTable.artistMaker}) <> ''`,
  sql`NOT EXISTS (SELECT 1 FROM artwork_authorities l WHERE l.artwork_id = ${artworksTable.id} AND l.role = 'maker')`);

router.get("/authority-review", async (req, res) => {
  const offset = Math.max(0, Math.trunc(Number(req.query["offset"])) || 0);
  const [count] = await db.select({ n: sql<number>`count(DISTINCT ${artworksTable.artistMaker})` }).from(artworksTable).where(unmatched);
  const texts = await db.select({ text: artworksTable.artistMaker, works: sql<number>`count(*)` }).from(artworksTable)
    .where(unmatched).groupBy(artworksTable.artistMaker).orderBy(asc(artworksTable.artistMaker)).limit(20).offset(offset);
  const makers = await db.select().from(authoritiesTable)
    .where(and(isNull(authoritiesTable.deletedAt), inArray(authoritiesTable.kind, ["person", "organisation"])));
  res.json({ total: Number(count!.n), items: texts.map(({ text, works }) => ({
    text, works: Number(works),
    // Suggestions only: the same spelling does not prove the same maker.
    suggestions: makers.filter((row) => [row.label, ...row.otherNames].some((name) => nameKey(name) === nameKey(text))).map(view),
  })) });
});

router.get("/authority-review/works", async (req, res) => {
  res.json(await db.select({
    id: artworksTable.id, title: artworksTable.title, date: artworksTable.creationDate,
    number: sql<string>`coalesce(${artworksTable.accessionNumber}, ${artworksTable.objectNumber})`,
  }).from(artworksTable).where(and(unmatched, eq(artworksTable.artistMaker, String(req.query["text"] ?? "")))).orderBy(asc(artworksTable.id)).limit(500));
});

router.post("/authority-review/link", requirePermission("canMutateCatalogue"), async (req, res) => {
  const { text, authorityId, artworkIds } = (req.body ?? {}) as Record<string, unknown>;
  if (typeof text !== "string" || !Array.isArray(artworkIds) || !artworkIds.length || artworkIds.length > 500 || !artworkIds.every((id) => Number.isInteger(id) && id > 0))
    throw authorityRefused(400, "VALIDATION_ERROR", "Choose the works to link.");
  const linked = await db.transaction(async (tx) => {
    await lockAuthorities(tx);
    const record = await usable(tx, Number(authorityId) || 0);
    if (!AUTHORITY_ROLES.maker.includes(record.kind as AuthorityKind)) throw authorityRefused(400, "VALIDATION_ERROR", "A maker is a person or an organisation.");
    const works = await tx.select({ id: artworksTable.id }).from(artworksTable)
      .where(and(unmatched, eq(artworksTable.artistMaker, text), inArray(artworksTable.id, artworkIds as number[])));
    if (works.length !== new Set(artworkIds).size) throw authorityRefused(409, "STALE_REVIEW", "These works changed while you were reviewing. Load them again.");
    await tx.insert(artworkAuthoritiesTable).values(works.map((work) => ({ artworkId: work.id, authorityId: record.id, role: "maker" }))).onConflictDoNothing();
    for (const work of works)
      await recordAuditEvent({ req, tx, procedure: "Authorities", action: "LINK_AUTHORITY", entityType: "artwork", entityId: work.id, summary: `Linked ${record.label} as maker, matching "${text}".`, details: { authorityId: record.id, role: "maker" } });
    return works.length;
  });
  res.json({ linked });
});

export default router;

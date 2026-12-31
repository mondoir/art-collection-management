// People, organisations, places and terms: find, record, correct, archive and merge.
import { Router, type IRouter } from "express";
import { and, asc, eq, inArray, isNull, or, sql } from "drizzle-orm";
import { db, artworkAuthoritiesTable, artworksTable, authoritiesTable, provenanceEntriesTable } from "@workspace/db";
import { recordAuditEvent } from "../../lib/audit";
import { requirePermission } from "../../lib/auth";
import { requireVersion } from "../../lib/counterparty";
import { identifier } from "../../lib/receipt-review";
import { checkBroader, checkNamesakes, fields, linkCount, lockAuthorities, authorityRefused, uniqueNames, view } from "../../lib/authority";
import { AUTHORITY_KINDS, type AuthorityKind } from "../../../../../lib/authority-roles.mjs";

const router: IRouter = Router();
const PAGE = 100;

router.get("/authorities", async (req, res) => {
  // One kind, or several separated by commas.
  const kinds = String(req.query["kind"] ?? "").split(",").filter((k): k is AuthorityKind => AUTHORITY_KINDS.includes(k as AuthorityKind));
  const search = String(req.query["search"] ?? "").trim().slice(0, 200);
  const offset = Math.max(0, Math.trunc(Number(req.query["offset"])) || 0);
  const limit = Math.min(PAGE, Math.max(1, Math.trunc(Number(req.query["limit"])) || 20));
  const like = `%${search.replace(/[\\%_]/g, "\\$&")}%`;
  const where = and(
    req.query["archived"] === "1" ? undefined : isNull(authoritiesTable.deletedAt),
    kinds.length ? inArray(authoritiesTable.kind, kinds) : undefined,
    search ? or(sql`${authoritiesTable.label} ILIKE ${like}`, sql`array_to_string(${authoritiesTable.otherNames}, ' | ') ILIKE ${like}`) : undefined,
  );
  const [count] = await db.select({ n: sql<number>`count(*)` }).from(authoritiesTable).where(where);
  const rows = await db.select().from(authoritiesTable).where(where)
    .orderBy(asc(authoritiesTable.label), asc(authoritiesTable.id)).limit(limit).offset(offset);
  res.json({ total: Number(count!.n), items: rows.map(view) });
});

router.get("/authorities/:id", async (req, res) => {
  const id = identifier(req.params["id"]);
  const [row] = await db.select().from(authoritiesTable).where(eq(authoritiesTable.id, id));
  if (!row) throw authorityRefused(404, "AUTHORITY_NOT_FOUND", "Choose a record from the list.");
  const [broader] = row.broaderId ? await db.select().from(authoritiesTable).where(eq(authoritiesTable.id, row.broaderId)) : [];
  const offset = Math.max(0, Math.trunc(Number(req.query["offset"])) || 0);
  const linked = and(eq(artworkAuthoritiesTable.authorityId, id), isNull(artworksTable.deletedAt));
  const [total] = await db.select({ n: sql<number>`count(*)` }).from(artworkAuthoritiesTable)
    .innerJoin(artworksTable, eq(artworksTable.id, artworkAuthoritiesTable.artworkId)).where(linked);
  const works = await db.select({
    id: artworksTable.id, title: artworksTable.title, role: artworkAuthoritiesTable.role,
    number: sql<string>`coalesce(${artworksTable.accessionNumber}, ${artworksTable.objectNumber})`,
  }).from(artworkAuthoritiesTable).innerJoin(artworksTable, eq(artworksTable.id, artworkAuthoritiesTable.artworkId))
    .where(linked).orderBy(asc(artworksTable.id), asc(artworkAuthoritiesTable.id)).limit(PAGE).offset(offset);
  res.json({ ...view(row), broader: broader ? view(broader) : null, works, worksTotal: Number(total!.n), links: await db.transaction((tx) => linkCount(tx, id)) });
});

router.post("/authorities", requirePermission("canMutateCatalogue"), async (req, res) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const next = fields(body);
  const made = await db.transaction(async (tx) => {
    await lockAuthorities(tx);
    await checkNamesakes(tx, next, body["separate"]);
    await checkBroader(tx, next);
    const [row] = await tx.insert(authoritiesTable).values(next).returning();
    await recordAuditEvent({ req, tx, procedure: "Authorities", action: "CREATE_AUTHORITY", entityType: "authority", entityId: row!.id, summary: `Recorded ${next.kind} ${next.label}.` });
    return row!;
  });
  res.status(201).json(view(made));
});

router.patch("/authorities/:id", requirePermission("canMutateCatalogue"), async (req, res) => {
  const id = identifier(req.params["id"]);
  const body = (req.body ?? {}) as Record<string, unknown>;
  const updated = await db.transaction(async (tx) => {
    await lockAuthorities(tx);
    const [before] = await tx.select().from(authoritiesTable).where(eq(authoritiesTable.id, id)).for("update");
    if (!before) throw authorityRefused(404, "AUTHORITY_NOT_FOUND", "Choose a record from the list.");
    requireVersion(body["expectedUpdatedAt"], before.updatedAt);
    if (before.mergedIntoId) throw authorityRefused(409, "AUTHORITY_MERGED", "This record was merged into another. Edit that one.");
    const next = fields(body, before);
    const archived = typeof body["archived"] === "boolean" ? body["archived"] : !!before.deletedAt;
    if (!archived) await checkNamesakes(tx, next, body["separate"], id);
    await checkBroader(tx, next, id);
    if (archived && !before.deletedAt) {
      const [narrower] = await tx.select({ id: authoritiesTable.id }).from(authoritiesTable).where(and(eq(authoritiesTable.broaderId, id), isNull(authoritiesTable.deletedAt))).limit(1);
      if (narrower || await linkCount(tx, id)) throw authorityRefused(409, "AUTHORITY_IN_USE", "This record is still linked to objects or narrower records.");
    }
    const [row] = await tx.update(authoritiesTable)
      .set({ ...next, deletedAt: archived ? (before.deletedAt ?? new Date()) : null, updatedAt: new Date() })
      .where(eq(authoritiesTable.id, id)).returning();
    await recordAuditEvent({ req, tx, procedure: "Authorities", action: "UPDATE_AUTHORITY", entityType: "authority", entityId: id, summary: `Updated ${next.kind} ${next.label}.`, details: { before: view(before), after: view(row!) } });
    return row!;
  });
  res.json(view(updated));
});

// Two records a person has judged to be the same. The one merged away stays on file.
router.post("/authorities/:id/merge", requirePermission("canMutateCatalogue"), async (req, res) => {
  const id = identifier(req.params["id"]);
  const into = Number((req.body ?? {}).intoId);
  const merged = await db.transaction(async (tx) => {
    await lockAuthorities(tx);
    const rows = await tx.select().from(authoritiesTable).where(or(eq(authoritiesTable.id, id), eq(authoritiesTable.id, into || 0))).for("update");
    const from = rows.find((row) => row.id === id), to = rows.find((row) => row.id === into);
    if (!from || !to || from === to || from.deletedAt || to.deletedAt || from.kind !== to.kind)
      throw authorityRefused(400, "VALIDATION_ERROR", "Choose another record of the same kind.");
    requireVersion((req.body ?? {}).expectedUpdatedAt, from.updatedAt);
    const works = await tx.select().from(artworkAuthoritiesTable).where(eq(artworkAuthoritiesTable.authorityId, id));
    if (works.length) await tx.insert(artworkAuthoritiesTable).values(works.map((link) => ({ artworkId: link.artworkId, authorityId: into, role: link.role, createdAt: link.createdAt }))).onConflictDoNothing();
    await tx.delete(artworkAuthoritiesTable).where(eq(artworkAuthoritiesTable.authorityId, id));
    // The owner keeps the name written in each entry and now points at the record kept.
    await tx.update(provenanceEntriesTable).set({ authorityId: into, updatedAt: new Date() }).where(eq(provenanceEntriesTable.authorityId, id));
    // A record under the merged one moves with it; the target never sits under itself.
    if (to.broaderId === id) await tx.update(authoritiesTable).set({ broaderId: from.broaderId }).where(eq(authoritiesTable.id, into));
    await tx.update(authoritiesTable).set({ broaderId: into }).where(and(eq(authoritiesTable.broaderId, id), sql`${authoritiesTable.id} <> ${into}`));
    await checkBroader(tx, fields({}, { ...to, broaderId: to.broaderId === id ? from.broaderId : to.broaderId }), into);
    const [row] = await tx.update(authoritiesTable)
      .set({ otherNames: uniqueNames([...to.otherNames, from.label, ...from.otherNames], to.label), updatedAt: new Date() })
      .where(eq(authoritiesTable.id, into)).returning();
    await tx.update(authoritiesTable).set({ mergedIntoId: into, broaderId: null, deletedAt: new Date(), updatedAt: new Date() }).where(eq(authoritiesTable.id, id));
    for (const artworkId of new Set(works.map((link) => link.artworkId)))
      await recordAuditEvent({ req, tx, procedure: "Authorities", action: "RELINK_AUTHORITY", entityType: "artwork", entityId: artworkId, summary: `Link moved from ${from.label} to ${to.label}.`, details: { from: id, to: into } });
    await recordAuditEvent({ req, tx, procedure: "Authorities", action: "MERGE_AUTHORITY", entityType: "authority", entityId: id, summary: `Merged ${from.label} into ${to.label}.`, details: { from: view(from), into, links: works } });
    return row!;
  });
  res.json(view(merged));
});

export default router;

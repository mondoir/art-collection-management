// Exhibitions and their venues.
import { Router, type IRouter } from "express";
import { and, desc, eq, isNull, sql } from "drizzle-orm";
import { db, exhibitionsTable, exhibitionVenuesTable } from "@workspace/db";
import { recordAuditEvent } from "../../lib/audit";
import { requirePermission } from "../../lib/auth";
import { requireVersion } from "../../lib/counterparty";
import { identifier } from "../../lib/receipt-review";
import { changeable, exhibitionFields, exhibitionRefused, lockExhibition, venueFields, venuesOf, view } from "../../lib/exhibition";

const router: IRouter = Router();
const PAGE = 100;

router.get("/exhibitions", async (req, res) => {
  const search = String(req.query["search"] ?? "").trim().slice(0, 200);
  const offset = Math.max(0, Math.trunc(Number(req.query["offset"])) || 0);
  const limit = Math.min(PAGE, Math.max(1, Math.trunc(Number(req.query["limit"])) || 20));
  const like = `%${search.replace(/[\\%_]/g, "\\$&")}%`;
  const where = and(
    req.query["archived"] === "1" ? undefined : isNull(exhibitionsTable.deletedAt),
    search ? sql`(${exhibitionsTable.title} ILIKE ${like} OR ${exhibitionsTable.organiser} ILIKE ${like})` : undefined,
  );
  const [count] = await db.select({ n: sql<number>`count(*)` }).from(exhibitionsTable).where(where);
  const rows = await db.select().from(exhibitionsTable).where(where).orderBy(desc(exhibitionsTable.id)).limit(limit).offset(offset);
  const venues = await venuesOf(rows.map((row) => row.id));
  res.json({ total: Number(count!.n), items: rows.map((row) => view(row, venues)) });
});

router.get("/exhibitions/:id", async (req, res) => {
  const [row] = await db.select().from(exhibitionsTable).where(eq(exhibitionsTable.id, identifier(req.params["id"])));
  if (!row) throw exhibitionRefused(404, "EXHIBITION_NOT_FOUND", "Choose an exhibition from the list.");
  res.json(view(row, await venuesOf([row.id])));
});

router.post("/exhibitions", requirePermission("canMutateCatalogue"), async (req, res) => {
  const next = exhibitionFields((req.body ?? {}) as Record<string, unknown>);
  const made = await db.transaction(async (tx) => {
    const [row] = await tx.insert(exhibitionsTable).values(next).returning();
    await recordAuditEvent({ req, tx, procedure: "Exhibitions", action: "CREATE_EXHIBITION", entityType: "exhibition", entityId: row!.id, summary: `Recorded exhibition ${row!.title}.` });
    return row!;
  });
  res.status(201).json(view(made, []));
});

router.patch("/exhibitions/:id", requirePermission("canMutateCatalogue"), async (req, res) => {
  const id = identifier(req.params["id"]);
  const body = (req.body ?? {}) as Record<string, unknown>;
  const updated = await db.transaction(async (tx) => {
    const before = await lockExhibition(tx, id);
    requireVersion(body["expectedUpdatedAt"], before.updatedAt);
    const next = exhibitionFields(body, before);
    const archived = typeof body["archived"] === "boolean" ? body["archived"] : !!before.deletedAt;
    const [row] = await tx.update(exhibitionsTable)
      .set({ ...next, deletedAt: archived ? (before.deletedAt ?? new Date()) : null, updatedAt: new Date() })
      .where(eq(exhibitionsTable.id, id)).returning();
    await recordAuditEvent({ req, tx, procedure: "Exhibitions", action: "UPDATE_EXHIBITION", entityType: "exhibition", entityId: id, summary: `Updated exhibition ${row!.title}.`, details: { before, after: row } });
    return row!;
  });
  res.json(view(updated, await venuesOf([id])));
});

router.post("/exhibitions/:id/venues", requirePermission("canMutateCatalogue"), async (req, res) => {
  const id = identifier(req.params["id"]);
  await db.transaction(async (tx) => {
    const exhibition = await changeable(tx, id);
    const [row] = await tx.insert(exhibitionVenuesTable).values({ exhibitionId: id, ...(await venueFields(tx, (req.body ?? {}) as Record<string, unknown>)) }).returning();
    await recordAuditEvent({ req, tx, procedure: "Exhibitions", action: "ADD_VENUE", entityType: "exhibition", entityId: id, summary: `Added venue ${row!.name} to ${exhibition.title}.`, details: { venue: row } });
  });
  res.status(204).end();
});

router.put("/exhibitions/:id/venues/:venueId", requirePermission("canMutateCatalogue"), async (req, res) => {
  const id = identifier(req.params["id"]), venueId = identifier(req.params["venueId"]);
  await db.transaction(async (tx) => {
    const exhibition = await changeable(tx, id);
    const [before] = await tx.select().from(exhibitionVenuesTable).where(and(eq(exhibitionVenuesTable.id, venueId), eq(exhibitionVenuesTable.exhibitionId, id)));
    if (!before) throw exhibitionRefused(404, "NOT_FOUND", "That venue is no longer there.");
    const [row] = await tx.update(exhibitionVenuesTable).set(await venueFields(tx, (req.body ?? {}) as Record<string, unknown>)).where(eq(exhibitionVenuesTable.id, venueId)).returning();
    await recordAuditEvent({ req, tx, procedure: "Exhibitions", action: "UPDATE_VENUE", entityType: "exhibition", entityId: id, summary: `Updated venue ${row!.name} of ${exhibition.title}.`, details: { before, after: row } });
  });
  res.status(204).end();
});

router.delete("/exhibitions/:id/venues/:venueId", requirePermission("canMutateCatalogue"), async (req, res) => {
  const id = identifier(req.params["id"]), venueId = identifier(req.params["venueId"]);
  await db.transaction(async (tx) => {
    const exhibition = await changeable(tx, id);
    const [gone] = await tx.delete(exhibitionVenuesTable).where(and(eq(exhibitionVenuesTable.id, venueId), eq(exhibitionVenuesTable.exhibitionId, id))).returning();
    if (!gone) throw exhibitionRefused(404, "NOT_FOUND", "That venue is no longer there.");
    await recordAuditEvent({ req, tx, procedure: "Exhibitions", action: "REMOVE_VENUE", entityType: "exhibition", entityId: id, summary: `Removed venue ${gone.name} from ${exhibition.title}.`, details: { venue: gone } });
  });
  res.status(204).end();
});

export default router;

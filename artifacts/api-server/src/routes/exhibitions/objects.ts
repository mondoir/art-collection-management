// The object list, the loans, movements and condition reports tied to each
// object, and the exhibitions one object has been in.
import { Router, type IRouter } from "express";
import { and, asc, desc, eq, inArray, isNull, or, sql } from "drizzle-orm";
import { db, artworksTable, conditionReportsTable, exhibitionObjectsTable, exhibitionRecordsTable, exhibitionsTable, loanObjectsTable, loansTable, locationsTable, movementsTable } from "@workspace/db";
import { recordAuditEvent } from "../../lib/audit";
import { requirePermission } from "../../lib/auth";
import { identifier } from "../../lib/receipt-review";
import { changeable, exhibitionRefused, text, venuesOf, view } from "../../lib/exhibition";
import type { Tx } from "../../lib/publication-policy";

const router: IRouter = Router();
const PAGE = 100;
const KINDS = ["loan", "movement", "condition"] as const;
type Kind = (typeof KINDS)[number];
export type ExhibitionRecordView = { id: number; kind: Kind; refId: number; label: string; date: string; status: string };
const numberOf = sql<string>`coalesce(${artworksTable.accessionNumber}, ${artworksTable.objectNumber})`;

/** The loans, movements and condition reports of one object: what may be tied to it. */
async function choices(tx: Tx | typeof db, artworkId: number) {
  const loans = await tx.select().from(loansTable).where(or(eq(loansTable.artworkId, artworkId),
    inArray(loansTable.id, tx.select({ id: loanObjectsTable.loanId }).from(loanObjectsTable).where(eq(loanObjectsTable.artworkId, artworkId))))).orderBy(desc(loansTable.startDate), desc(loansTable.id)).limit(PAGE);
  const movements = await tx.select({ id: movementsTable.id, movedAt: movementsTable.movedAt, reason: movementsTable.reason, to: locationsTable.name })
    .from(movementsTable).innerJoin(locationsTable, eq(locationsTable.id, movementsTable.toLocationId))
    .where(eq(movementsTable.artworkId, artworkId)).orderBy(desc(movementsTable.movedAt), desc(movementsTable.id)).limit(PAGE);
  const reports = await tx.select().from(conditionReportsTable).where(eq(conditionReportsTable.artworkId, artworkId))
    .orderBy(desc(conditionReportsTable.inspectionDate), desc(conditionReportsTable.id)).limit(PAGE);
  return {
    loan: loans.map((l) => ({ refId: l.id, label: `${l.loanNumber} · ${l.institutionName}`, date: l.startDate, status: l.status })),
    movement: movements.map((m) => ({ refId: m.id, label: `${m.to} · ${m.reason}`, date: m.movedAt.slice(0, 10), status: "" })),
    condition: reports.map((c) => ({ refId: c.id, label: `${c.inspectorName} · ${c.summary}`.slice(0, 200), date: c.inspectionDate.slice(0, 10), status: c.conditionGrade })),
  };
}

/** Every tie of the given objects, described from the records themselves. */
async function recordsOf(objectIds: number[]) {
  if (!objectIds.length) return [];
  const rows = await db.select({
    link: exhibitionRecordsTable, loan: loansTable, movement: movementsTable, to: locationsTable.name, report: conditionReportsTable,
  }).from(exhibitionRecordsTable)
    .leftJoin(loansTable, eq(loansTable.id, exhibitionRecordsTable.loanId))
    .leftJoin(movementsTable, eq(movementsTable.id, exhibitionRecordsTable.movementId))
    .leftJoin(locationsTable, eq(locationsTable.id, movementsTable.toLocationId))
    .leftJoin(conditionReportsTable, eq(conditionReportsTable.id, exhibitionRecordsTable.conditionReportId))
    .where(inArray(exhibitionRecordsTable.exhibitionObjectId, objectIds)).orderBy(asc(exhibitionRecordsTable.id));
  return rows.map(({ link, loan, movement, to, report }) => {
    const found: Omit<ExhibitionRecordView, "id"> = loan
      ? { kind: "loan", refId: loan.id, label: `${loan.loanNumber} · ${loan.institutionName}`, date: loan.startDate, status: loan.status }
      : movement
        ? { kind: "movement", refId: movement.id, label: `${to} · ${movement.reason}`, date: movement.movedAt.slice(0, 10), status: "" }
        : { kind: "condition", refId: report!.id, label: `${report!.inspectorName} · ${report!.summary}`.slice(0, 200), date: report!.inspectionDate.slice(0, 10), status: report!.conditionGrade };
    return { objectId: link.exhibitionObjectId, id: link.id, ...found };
  });
}

router.get("/exhibitions/:id/objects", async (req, res) => {
  const id = identifier(req.params["id"]);
  const offset = Math.max(0, Math.trunc(Number(req.query["offset"])) || 0);
  const [count] = await db.select({ n: sql<number>`count(*)` }).from(exhibitionObjectsTable).where(eq(exhibitionObjectsTable.exhibitionId, id));
  const rows = await db.select({ entry: exhibitionObjectsTable, title: artworksTable.title, number: numberOf, maker: artworksTable.artistMaker, deletedAt: artworksTable.deletedAt })
    .from(exhibitionObjectsTable).innerJoin(artworksTable, eq(artworksTable.id, exhibitionObjectsTable.artworkId))
    .where(eq(exhibitionObjectsTable.exhibitionId, id)).orderBy(asc(exhibitionObjectsTable.id)).limit(PAGE).offset(offset);
  const records = await recordsOf(rows.map((row) => row.entry.id));
  res.json({ total: Number(count!.n), items: rows.map(({ entry, title, number, maker, deletedAt }) => ({
    id: entry.id, artworkId: entry.artworkId, title, number, maker, archived: !!deletedAt, catalogueNumber: entry.catalogueNumber, note: entry.note,
    records: records.filter((r) => r.objectId === entry.id).map(({ objectId: _, ...record }) => record),
  })) });
});

router.post("/exhibitions/:id/objects", requirePermission("canMutateCatalogue"), async (req, res) => {
  const id = identifier(req.params["id"]);
  const body = (req.body ?? {}) as Record<string, unknown>;
  const artworkId = Number(body["artworkId"]);
  const values = { catalogueNumber: text(body["catalogueNumber"], 50), note: text(body["note"], 1000) };
  await db.transaction(async (tx) => {
    const exhibition = await changeable(tx, id);
    const [work] = Number.isInteger(artworkId) && artworkId > 0
      ? await tx.select({ id: artworksTable.id, number: numberOf }).from(artworksTable).where(and(eq(artworksTable.id, artworkId), isNull(artworksTable.deletedAt))).for("share")
      : [];
    if (!work) throw exhibitionRefused(404, "NOT_FOUND", "Artwork record not found.");
    const [row] = await tx.insert(exhibitionObjectsTable).values({ exhibitionId: id, artworkId, ...values }).onConflictDoNothing().returning();
    if (!row) throw exhibitionRefused(409, "ALREADY_LISTED", "This object is already on the list.");
    for (const [entityType, entityId] of [["exhibition", id], ["artwork", artworkId]] as const)
      await recordAuditEvent({ req, tx, procedure: "Exhibitions", action: "ADD_EXHIBITION_OBJECT", entityType, entityId, summary: `Added ${work.number} to ${exhibition.title}.`, details: { exhibitionId: id, artworkId } });
  });
  res.status(204).end();
});

/** The object entry, within an exhibition that may still be changed. */
async function entryOf(tx: Tx, exhibitionId: number, entryId: number) {
  const exhibition = await changeable(tx, exhibitionId);
  const [entry] = await tx.select().from(exhibitionObjectsTable).where(and(eq(exhibitionObjectsTable.id, entryId), eq(exhibitionObjectsTable.exhibitionId, exhibitionId)));
  if (!entry) throw exhibitionRefused(404, "NOT_FOUND", "That object is no longer on the list.");
  return { exhibition, entry };
}

router.patch("/exhibitions/:id/objects/:entryId", requirePermission("canMutateCatalogue"), async (req, res) => {
  const id = identifier(req.params["id"]), entryId = identifier(req.params["entryId"]);
  const body = (req.body ?? {}) as Record<string, unknown>;
  await db.transaction(async (tx) => {
    const { exhibition, entry } = await entryOf(tx, id, entryId);
    const next = {
      catalogueNumber: body["catalogueNumber"] === undefined ? entry.catalogueNumber : text(body["catalogueNumber"], 50),
      note: body["note"] === undefined ? entry.note : text(body["note"], 1000),
    };
    await tx.update(exhibitionObjectsTable).set(next).where(eq(exhibitionObjectsTable.id, entryId));
    await recordAuditEvent({ req, tx, procedure: "Exhibitions", action: "UPDATE_EXHIBITION_OBJECT", entityType: "exhibition", entityId: id, summary: `Updated an entry on the list of ${exhibition.title}.`, details: { before: entry, after: next } });
  });
  res.status(204).end();
});

router.delete("/exhibitions/:id/objects/:entryId", requirePermission("canMutateCatalogue"), async (req, res) => {
  const id = identifier(req.params["id"]), entryId = identifier(req.params["entryId"]);
  await db.transaction(async (tx) => {
    const { exhibition, entry } = await entryOf(tx, id, entryId);
    const records = await tx.select().from(exhibitionRecordsTable).where(eq(exhibitionRecordsTable.exhibitionObjectId, entryId));
    await tx.delete(exhibitionObjectsTable).where(eq(exhibitionObjectsTable.id, entryId));
    for (const [entityType, entityId] of [["exhibition", id], ["artwork", entry.artworkId]] as const)
      await recordAuditEvent({ req, tx, procedure: "Exhibitions", action: "REMOVE_EXHIBITION_OBJECT", entityType, entityId, summary: `Removed an object from ${exhibition.title}.`, details: { entry, records } });
  });
  res.status(204).end();
});

router.get("/exhibitions/:id/objects/:entryId/choices", requirePermission("canMutateCatalogue"), async (req, res) => {
  const [entry] = await db.select().from(exhibitionObjectsTable).where(and(
    eq(exhibitionObjectsTable.id, identifier(req.params["entryId"])), eq(exhibitionObjectsTable.exhibitionId, identifier(req.params["id"]))));
  if (!entry) throw exhibitionRefused(404, "NOT_FOUND", "That object is no longer on the list.");
  res.json(await choices(db, entry.artworkId));
});

router.post("/exhibitions/:id/objects/:entryId/records", requirePermission("canMutateCatalogue"), async (req, res) => {
  const id = identifier(req.params["id"]), entryId = identifier(req.params["entryId"]);
  const kind = (req.body ?? {}).kind as Kind;
  const refId = Number((req.body ?? {}).refId);
  if (!KINDS.includes(kind) || !Number.isInteger(refId) || refId <= 0) throw exhibitionRefused(400, "VALIDATION_ERROR", "Choose a record from the list.");
  await db.transaction(async (tx) => {
    const { exhibition, entry } = await entryOf(tx, id, entryId);
    const column = { loan: "loanId", movement: "movementId", condition: "conditionReportId" }[kind];
    const table = { loan: loansTable, movement: movementsTable, condition: conditionReportsTable }[kind];
    const owns = kind === "loan"
      ? or(eq(loansTable.artworkId, entry.artworkId), inArray(loansTable.id, tx.select({ id: loanObjectsTable.loanId }).from(loanObjectsTable).where(eq(loanObjectsTable.artworkId, entry.artworkId))))
      : eq((table as typeof movementsTable).artworkId, entry.artworkId);
    const [own] = await tx.select({ id: table.id }).from(table).where(and(eq(table.id, refId), owns)).for("share");
    if (!own) throw exhibitionRefused(400, "VALIDATION_ERROR", "That record belongs to another object.");
    const [row] = await tx.insert(exhibitionRecordsTable).values({ exhibitionObjectId: entryId, [column]: refId }).onConflictDoNothing().returning();
    if (!row) return;
    await recordAuditEvent({ req, tx, procedure: "Exhibitions", action: "LINK_EXHIBITION_RECORD", entityType: "exhibition", entityId: id, summary: `Tied a record to an object in ${exhibition.title}.`, details: { artworkId: entry.artworkId, kind, refId } });
  });
  res.status(204).end();
});

router.delete("/exhibitions/:id/objects/:entryId/records/:recordId", requirePermission("canMutateCatalogue"), async (req, res) => {
  const id = identifier(req.params["id"]), entryId = identifier(req.params["entryId"]), recordId = identifier(req.params["recordId"]);
  await db.transaction(async (tx) => {
    const { exhibition } = await entryOf(tx, id, entryId);
    const [gone] = await tx.delete(exhibitionRecordsTable).where(and(eq(exhibitionRecordsTable.id, recordId), eq(exhibitionRecordsTable.exhibitionObjectId, entryId))).returning();
    if (!gone) throw exhibitionRefused(404, "NOT_FOUND", "That link is no longer there.");
    await recordAuditEvent({ req, tx, procedure: "Exhibitions", action: "UNLINK_EXHIBITION_RECORD", entityType: "exhibition", entityId: id, summary: `Removed a record from an object in ${exhibition.title}.`, details: { record: gone } });
  });
  res.status(204).end();
});

// The exhibition history of one object.
router.get("/artworks/:id/exhibitions", async (req, res) => {
  const artworkId = identifier(req.params["id"]);
  const rows = await db.select({ exhibition: exhibitionsTable, catalogueNumber: exhibitionObjectsTable.catalogueNumber })
    .from(exhibitionObjectsTable).innerJoin(exhibitionsTable, eq(exhibitionsTable.id, exhibitionObjectsTable.exhibitionId))
    .where(eq(exhibitionObjectsTable.artworkId, artworkId)).orderBy(desc(exhibitionsTable.id)).limit(PAGE);
  const venues = await venuesOf(rows.map((row) => row.exhibition.id));
  res.json(rows.map(({ exhibition, catalogueNumber }) => ({ ...view(exhibition, venues), catalogueNumber })));
});

export default router;

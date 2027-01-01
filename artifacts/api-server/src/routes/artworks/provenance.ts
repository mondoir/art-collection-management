// The ownership history of one work: who held it, when, how it passed and on
// what evidence. The order is the order of ownership, as the registrar sets it.
import { Router, type IRouter, type Request } from "express";
import { and, asc, eq, isNull, sql } from "drizzle-orm";
import { db, artworksTable, authoritiesTable, provenanceEntriesTable as entries } from "@workspace/db";
import { recordAuditEvent } from "../../lib/audit";
import { requirePermission } from "../../lib/auth";
import { requireVersion } from "../../lib/counterparty";
import { invalidateReview, refuse, type Tx } from "../../lib/publication-policy";
import { identifier } from "../../lib/receipt-review";
import { isAfter, isPartialDate, PROVENANCE_CERTAINTY, PROVENANCE_METHODS, type ProvenanceCertainty, type ProvenanceMethod } from "../../../../../lib/provenance.mjs";

const router: IRouter = Router();
type Row = typeof entries.$inferSelect;
const view = ({ createdAt: _created, updatedAt, ...row }: Row) => ({ ...row, updatedAt: updatedAt.toISOString() });
const ordered = (tx: Pick<Tx, "select">, artworkId: number) =>
  tx.select().from(entries).where(eq(entries.artworkId, artworkId)).orderBy(asc(entries.position), asc(entries.id));

function text(value: unknown, limit: number): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== "string" || value.length > limit) refuse("A field is too long or is not text.", 400, "VALIDATION_ERROR");
  return value.normalize("NFC").trim() || null;
}

function date(value: unknown): string | null {
  const written = text(value, 10);
  if (written !== null && !isPartialDate(written)) refuse("Write a date as a year, a year and month, or a full date: 1931, 1931-05 or 1931-05-17.", 400, "VALIDATION_ERROR");
  return written;
}

async function fields(tx: Tx, body: Record<string, unknown>) {
  const method = body["method"] as ProvenanceMethod;
  const certainty = body["certainty"] as ProvenanceCertainty;
  if (!PROVENANCE_METHODS.includes(method) || !PROVENANCE_CERTAINTY.includes(certainty)) refuse("Choose how the object passed and how certain this is.", 400, "VALIDATION_ERROR");
  const authorityId = body["authorityId"] == null ? null : Number(body["authorityId"]);
  let ownerName = text(body["ownerName"], 300) ?? "";
  if (authorityId !== null) {
    const [party] = Number.isInteger(authorityId) && authorityId > 0
      ? await tx.select().from(authoritiesTable).where(and(eq(authoritiesTable.id, authorityId), isNull(authoritiesTable.deletedAt))).for("share")
      : [];
    if (!party || (party.kind !== "person" && party.kind !== "organisation")) refuse("Choose a person or organisation from the list.", 400, "VALIDATION_ERROR");
    ownerName ||= party.label;
  }
  if (!ownerName && method !== "unknown") refuse("Name the owner, or record the period as unknown.", 400, "VALIDATION_ERROR");
  const dateFrom = date(body["dateFrom"]), dateTo = date(body["dateTo"]);
  if (dateFrom && dateTo && isAfter(dateFrom, dateTo)) refuse("The end date is before the start date.", 400, "VALIDATION_ERROR");
  return {
    ownerName, authorityId, method, certainty, dateFrom, dateTo, place: text(body["place"], 300),
    source: text(body["source"], 2000), note: text(body["note"], 2000), isPublic: body["isPublic"] === true,
  };
}

/** The work is locked first, as every change to a work does. */
async function lockWork(tx: Tx, artworkId: number) {
  const [work] = await tx.select({ id: artworksTable.id }).from(artworksTable).where(and(eq(artworksTable.id, artworkId), isNull(artworksTable.deletedAt))).for("update");
  if (!work) refuse("Artwork record not found.", 404, "NOT_FOUND");
}

async function entryOf(tx: Tx, artworkId: number, id: number): Promise<Row> {
  const [row] = await tx.select().from(entries).where(and(eq(entries.id, id), eq(entries.artworkId, artworkId))).for("update");
  if (!row) refuse("That entry is no longer there.", 404, "NOT_FOUND");
  return row;
}

/** An entry that exports may carry is public content, so publication is reviewed again. */
async function changed(req: Request, tx: Tx, artworkId: number, action: string, summary: string, before: Row | null, after: Row | null) {
  if (before?.isPublic || after?.isPublic) {
    await invalidateReview(tx, [artworkId], req, "record_changed");
    await tx.update(artworksTable).set({ isPublished: false, updatedAt: new Date() }).where(and(eq(artworksTable.id, artworkId), sql`${artworksTable.isPublished}`));
  }
  await recordAuditEvent({ req, tx, procedure: "Provenance", action, entityType: "artwork", entityId: artworkId, summary, details: { before: before && view(before), after: after && view(after) } });
}

router.get("/artworks/:id/provenance", async (req, res) => {
  const rows = await ordered(db, identifier(req.params["id"]));
  // Viewers see who held the work, but not the evidence for entries kept private.
  const viewer = req.operator?.user.role === "viewer";
  res.json(rows.map((row) => (viewer && !row.isPublic ? { ...view(row), source: null, note: null, restricted: true } : view(row))));
});

router.post("/artworks/:id/provenance", requirePermission("canMutateCatalogue"), async (req, res) => {
  const artworkId = identifier(req.params["id"]);
  const made = await db.transaction(async (tx) => {
    await lockWork(tx, artworkId);
    const next = await fields(tx, (req.body ?? {}) as Record<string, unknown>);
    const last = (await ordered(tx, artworkId)).at(-1);
    const [row] = await tx.insert(entries).values({ ...next, artworkId, position: (last?.position ?? 0) + 1 }).returning();
    await changed(req, tx, artworkId, "ADD_PROVENANCE", "Added an entry to the ownership history.", null, row!);
    return row!;
  });
  res.status(201).json(view(made));
});

router.patch("/artworks/:id/provenance/:entryId", requirePermission("canMutateCatalogue"), async (req, res) => {
  const artworkId = identifier(req.params["id"]);
  const body = (req.body ?? {}) as Record<string, unknown>;
  const saved = await db.transaction(async (tx) => {
    await lockWork(tx, artworkId);
    const before = await entryOf(tx, artworkId, identifier(req.params["entryId"]));
    requireVersion(body["expectedUpdatedAt"], before.updatedAt);
    const [row] = await tx.update(entries).set({ ...(await fields(tx, body)), updatedAt: new Date() }).where(eq(entries.id, before.id)).returning();
    await changed(req, tx, artworkId, "UPDATE_PROVENANCE", "Changed an entry of the ownership history.", before, row!);
    return row!;
  });
  res.json(view(saved));
});

router.post("/artworks/:id/provenance/:entryId/move", requirePermission("canMutateCatalogue"), async (req, res) => {
  const artworkId = identifier(req.params["id"]);
  const direction = (req.body ?? {}).direction;
  if (direction !== "earlier" && direction !== "later") refuse("Choose earlier or later.", 400, "VALIDATION_ERROR");
  await db.transaction(async (tx) => {
    await lockWork(tx, artworkId);
    const before = await entryOf(tx, artworkId, identifier(req.params["entryId"]));
    const rows = await ordered(tx, artworkId);
    const at = rows.findIndex((row) => row.id === before.id);
    const to = direction === "earlier" ? at - 1 : at + 1;
    if (!rows[to]) return;
    [rows[at], rows[to]] = [rows[to]!, rows[at]!];
    // Numbered afresh, so equal positions can never make the order ambiguous.
    for (const [index, row] of rows.entries()) await tx.update(entries).set({ position: index + 1 }).where(eq(entries.id, row.id));
    await changed(req, tx, artworkId, "REORDER_PROVENANCE", "Changed the order of the ownership history.", before, { ...before, position: to + 1 });
  });
  res.status(204).end();
});

router.delete("/artworks/:id/provenance/:entryId", requirePermission("canMutateCatalogue"), async (req, res) => {
  const artworkId = identifier(req.params["id"]);
  await db.transaction(async (tx) => {
    await lockWork(tx, artworkId);
    const before = await entryOf(tx, artworkId, identifier(req.params["entryId"]));
    await tx.delete(entries).where(eq(entries.id, before.id));
    await changed(req, tx, artworkId, "REMOVE_PROVENANCE", "Removed an entry from the ownership history.", before, null);
  });
  res.status(204).end();
});

export default router;

// Intake progress is read from the records themselves. A step is done when its
// record exists, never because a form was opened and closed.
import { Router, type IRouter } from "express";
import { and, desc, eq, isNull, lte, ne } from "drizzle-orm";
import { arrivalOf, openWork } from "../lib/intake-progress";
import { evidenceToReview, reviewEvidence } from "../lib/evidence-review";
import { requirePermission } from "../lib/auth";
import {
  db,
  acquisitionsTable,
  artworksTable,
  checklistProgressTable,
  conditionReportsTable,
  locationsTable,
  mediaAssetsTable,
  movementsTable,
  valuationsTable,
} from "@workspace/db";

const router: IRouter = Router();
const MEMBERS = 50;

router.get("/intake/items/:id", async (req, res, next) => {
  try {
    const id = Number(req.params["id"]);
    const [work] = Number.isInteger(id) && id > 0 && id <= 2147483647 ? await db.select().from(artworksTable).where(and(eq(artworksTable.id, id), isNull(artworksTable.deletedAt))).limit(1) : [];
    if (!work) {
      res.status(404).json({ error: "Object not found.", code: "NOT_FOUND" });
      return;
    }
    const first = async <T>(rows: Promise<T[]>) => (await rows)[0] ?? null;
    const seesValuations = Boolean(req.operator?.permissions.canViewValuations);
    // Evidence counts for one arrival: the one asked for, else the current one.
    const positive = (value: unknown) => Math.min(Math.max(Math.floor(Number(value)) || 0, 0), 2147483647);
    const requested = positive(req.query["receipt"]);
    const arrival = req.query["track"] === "backlog" ? null : await arrivalOf(id, requested);
    if (requested && !arrival && req.query["track"] !== "backlog") {
      res.status(404).json({ error: "That entry receipt does not list this object.", code: "RECEIPT_NOT_FOR_OBJECT" });
      return;
    }
    // Every member of the receipt is reachable, a page at a time.
    const members = arrival ? await openWork({ receiptId: arrival.id, includeDone: true, offset: (Math.max(1, Math.min(positive(req.query["members"]), 100_000)) - 1) * MEMBERS, limit: MEMBERS }) : { total: 0, items: [] };
    const [acquisition, condition, movement, image, valuation, ticks] = await Promise.all([
      first(db.select({ reference: acquisitionsTable.proposalNumber, status: acquisitionsTable.status }).from(acquisitionsTable).where(eq(acquisitionsTable.artworkId, id)).orderBy(desc(acquisitionsTable.id)).limit(1)),
      first(db.select({ date: conditionReportsTable.inspectionDate }).from(conditionReportsTable).where(and(eq(conditionReportsTable.artworkId, id), arrival ? eq(conditionReportsTable.receiptId, arrival.id) : undefined)).orderBy(desc(conditionReportsTable.id)).limit(1)),
      // The place it was put for this arrival. Transit is on the way, not a place.
      arrival && !arrival.placed ? null : first(db.select({ date: movementsTable.movedAt, location: locationsTable.name }).from(movementsTable).innerJoin(locationsTable, eq(locationsTable.id, movementsTable.toLocationId)).where(and(eq(movementsTable.artworkId, id), arrival ? and(eq(movementsTable.receiptId, arrival.id), ne(locationsTable.locationType, "transit")) : undefined)).orderBy(desc(movementsTable.id)).limit(1)),
      first(db.select({ id: mediaAssetsTable.id }).from(mediaAssetsTable).where(eq(mediaAssetsTable.artworkId, id)).limit(1)),
      seesValuations
        ? first(db.select({ date: valuationsTable.valuationDate }).from(valuationsTable).where(eq(valuationsTable.artworkId, id)).orderBy(desc(valuationsTable.id)).limit(1))
        : null,
      // Ticks stored by earlier versions. They are not evidence.
      db.select({ step: checklistProgressTable.stepKey }).from(checklistProgressTable).where(eq(checklistProgressTable.artworkId, id)).limit(50),
    ]);
    const [location] = work.currentLocationId ? await db.select({ name: locationsTable.name }).from(locationsTable).where(eq(locationsTable.id, work.currentLocationId)).limit(1) : [];
    res.json({
      item: { id: work.id, title: work.title, number: work.accessionNumber ?? work.objectNumber, accessionNumber: work.accessionNumber, location: location?.name ?? null },
      entry: arrival && { id: arrival.id, reference: arrival.reference, date: arrival.date, status: arrival.status, open: arrival.open },
      receiptItems: members.items,
      receiptTotal: members.total,
      // Shown so that an old report is not mistaken for this arrival's.
      // For an ended arrival, a report made after its date is not an earlier one.
      earlierCondition: arrival && !condition ? await first(db.select({ date: conditionReportsTable.inspectionDate }).from(conditionReportsTable).where(and(eq(conditionReportsTable.artworkId, id), arrival.open ? undefined : lte(conditionReportsTable.inspectionDate, arrival.date))).orderBy(desc(conditionReportsTable.id)).limit(1)) : null,
      acquisition,
      condition,
      movement,
      hasImage: Boolean(image || work.imageUrl),
      valuation,
      valuationRestricted: !seesValuations,
      earlierTicks: [...new Set(ticks.map((t) => t.step))],
    });
  } catch (err) {
    next(err);
  }
});

// Work to come back to: items of open arrivals, or stored items, with the steps still missing.
router.get("/intake/open", async (req, res, next) => {
  try {
    const q = typeof req.query["q"] === "string" ? req.query["q"].trim().slice(0, 100) : "";
    const page = Math.min(Math.max(Number(req.query["page"]) || 1, 1), 100_000);
    res.json(await openWork({ backlog: req.query["track"] === "backlog", q, offset: (Math.floor(page) - 1) * 10, limit: 10 }));
  } catch (err) {
    next(err);
  }
});

// Records whose arrival could not be told (migration 0049).
router.get("/intake/evidence-review", requirePermission("canManageLoans"), async (req, res, next) => {
  try {
    const page = Math.min(Math.max(Math.floor(Number(req.query["page"])) || 1, 1), 100_000);
    res.json(await evidenceToReview((page - 1) * 10, 10));
  } catch (err) {
    next(err);
  }
});
router.post("/intake/evidence-review", requirePermission("canManageLoans"), async (req, res, next) => {
  try {
    await reviewEvidence(req);
    res.json({ reviewed: true });
  } catch (err) {
    next(err);
  }
});

export default router;

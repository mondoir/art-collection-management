// How a loan or an exit travels: carrier, courier, crates, papers, dates and the
// condition at packing and unpacking. Movement details are not for Viewers.
import { Router, type IRouter, type NextFunction, type Request, type Response } from "express";
import { eq, inArray } from "drizzle-orm";
import { z } from "@workspace/api-zod";
import { db, entryExitsTable, loansTable, shipmentsTable as shipments } from "@workspace/db";
import { requirePermission } from "../../lib/auth";
import { recordAuditEvent } from "../../lib/audit";
import { inputIssue } from "../../lib/input-issue";
import { listPage } from "../../lib/page-window";
import { requireRevision } from "../../lib/revision";
import { isoDateField } from "./shared";

const router: IRouter = Router();
const line = z.string().trim().max(300).nullable().optional();
const long = z.string().trim().max(4000).nullable().optional();
const day = isoDateField.nullable().optional();
const fields = {
  carrier: z.string().trim().min(2).max(300),
  courierName: line, crates: long, waybill: line, customsReference: line, fromPlace: line, toPlace: line,
  dispatchDate: day, arrivalDate: day, packingCondition: long, unpackingCondition: long, notes: long,
};
const created = z.object({ reference: z.string().trim().min(1).max(100), ...fields });
const changed = z.object({ ...fields, carrier: fields.carrier.optional(), cancel: z.boolean().optional(), revision: z.number().int() });
type Row = typeof shipments.$inferSelect;

const refuse = (message: string, statusCode = 400, code = "VALIDATION_ERROR"): never => {
  throw Object.assign(new Error(message), { statusCode, code });
};
const statusOf = (row: Row) => (row.cancelledAt ? "cancelled" : row.arrivalDate ? "arrived" : row.dispatchDate ? "in_transit" : "planned");
function checkDates(row: { dispatchDate?: string | null; arrivalDate?: string | null }) {
  if (row.arrivalDate && !row.dispatchDate) refuse("Record when the shipment left before recording that it arrived.");
  if (row.arrivalDate && row.dispatchDate && row.arrivalDate < row.dispatchDate) refuse("A shipment cannot arrive before it leaves.");
}
const notForViewers = (req: Request, res: Response, next: NextFunction) =>
  req.operator?.user.role === "viewer" ? void res.status(403).json({ error: "Your role does not include this information.", code: "FORBIDDEN" }) : next();

/** Each shipment with the number of the loan or the exit it belongs to. */
async function withReferences(rows: Row[]) {
  const loanIds = rows.flatMap((r) => (r.loanId ? [r.loanId] : []));
  const exitIds = rows.flatMap((r) => (r.entryExitId ? [r.entryExitId] : []));
  const loans = loanIds.length ? await db.select({ id: loansTable.id, ref: loansTable.loanNumber }).from(loansTable).where(inArray(loansTable.id, loanIds)) : [];
  const exits = exitIds.length ? await db.select({ id: entryExitsTable.id, ref: entryExitsTable.referenceNumber }).from(entryExitsTable).where(inArray(entryExitsTable.id, exitIds)) : [];
  return rows.map((row) => ({
    ...row,
    reference: loans.find((l) => l.id === row.loanId)?.ref ?? exits.find((e) => e.id === row.entryExitId)?.ref ?? "",
    status: statusOf(row),
    cancelledAt: row.cancelledAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  }));
}

router.get("/shipments", notForViewers, async (req, res) => {
  res.json(await withReferences(await listPage(req, res, shipments, shipments.createdAt)));
});

router.post("/shipments", requirePermission("canManageLoans"), async (req, res) => {
  const parsed = created.safeParse(req.body);
  if (!parsed.success) refuse(inputIssue(parsed.error, "Invalid shipment."));
  const { reference, ...values } = parsed.data!;
  checkDates(values);
  const row = await db.transaction(async (tx) => {
    const [loan] = await tx.select({ id: loansTable.id }).from(loansTable).where(eq(loansTable.loanNumber, reference)).for("share");
    const [exit] = loan ? [] : await tx.select({ id: entryExitsTable.id, type: entryExitsTable.recordType }).from(entryExitsTable).where(eq(entryExitsTable.referenceNumber, reference)).for("share");
    if (!loan && exit?.type !== "exit") refuse("No loan or exit has that number.");
    const [made] = await tx.insert(shipments).values({ ...values, loanId: loan?.id ?? null, entryExitId: loan ? null : exit!.id }).returning();
    await recordAuditEvent({ req, tx, procedure: "Transport", action: "CREATE_SHIPMENT", entityType: "shipment", entityId: made!.id, summary: `Recorded a shipment for ${reference} with ${values.carrier}.` });
    return made!;
  });
  res.status(201).json((await withReferences([row]))[0]);
});

router.patch("/shipments/:id", requirePermission("canManageLoans"), async (req, res) => {
  const parsed = changed.safeParse(req.body);
  if (!parsed.success) refuse(inputIssue(parsed.error, "Invalid shipment."));
  const { revision: _revision, cancel, ...values } = parsed.data!;
  const row = await db.transaction(async (tx) => {
    const [before] = await tx.select().from(shipments).where(eq(shipments.id, Number(req.params["id"]) || 0)).for("update");
    if (!before) refuse("Shipment not found.", 404, "NOT_FOUND");
    requireRevision(req.body, before!.revision);
    if (before!.cancelledAt) refuse("A cancelled shipment cannot be changed.", 409, "TERMINAL_RECORD_IMMUTABLE");
    if (cancel && before!.arrivalDate) refuse("A shipment that has arrived cannot be cancelled.", 409, "TERMINAL_RECORD_IMMUTABLE");
    checkDates({ ...before!, ...values });
    const [after] = await tx.update(shipments).set({ ...values, ...(cancel ? { cancelledAt: new Date() } : {}), revision: before!.revision + 1, updatedAt: new Date() }).where(eq(shipments.id, before!.id)).returning();
    await recordAuditEvent({ req, tx, procedure: "Transport", action: cancel ? "CANCEL_SHIPMENT" : "UPDATE_SHIPMENT", entityType: "shipment", entityId: after!.id, summary: `${cancel ? "Cancelled" : "Updated"} a shipment with ${after!.carrier}.`, details: { before, after } });
    return after!;
  });
  res.json((await withReferences([row]))[0]);
});

export default router;

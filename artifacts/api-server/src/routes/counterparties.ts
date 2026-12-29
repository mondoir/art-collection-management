// The parties a collection lends to and borrows from, and saying which party a
// loan is with. Nothing here moves a work.
import { Router, type IRouter } from "express";
import { and, asc, eq, inArray, ne, isNull } from "drizzle-orm";
import { db, counterpartiesTable, loansTable, type CounterpartyRow } from "@workspace/db";
import { recordAuditEvent } from "../lib/audit";
import { requirePermission } from "../lib/auth";
import { chosenParty, createParty, directory, lockDirectory, optionalText, partyId, partyKey, partyLabel, partyRefused, requireVersion } from "../lib/counterparty";
import { arrivalDoubt, DOUBT_TEXT, linkedArrivals } from "../lib/arrivals";
import { identifier, loanWorks, reasonOf } from "../lib/receipt-review";
import { unassignedLocations } from "../lib/borrower-location";

const router: IRouter = Router();
const view = (party: CounterpartyRow) => ({ id: party.id, name: party.name, locality: party.locality, reference: party.reference, archived: !!party.deletedAt, updatedAt: party.updatedAt.toISOString() });
router.get("/counterparties", async (_req, res) => {
  const rows = await db.select().from(counterpartiesTable).orderBy(asc(counterpartiesTable.name), asc(counterpartiesTable.id));
  res.json(rows.map(view));
});

router.post("/counterparties", requirePermission("canManageLoans"), async (req, res) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const made = await db.transaction(async (tx) => {
    const party = await createParty(tx, { name: typeof body.name === "string" ? body.name : "", locality: body.locality, reference: body.reference, separate: body.separate });
    await recordAuditEvent({ req, tx, procedure: "Counterparties", action: "CREATE_COUNTERPARTY", entityType: "counterparty", entityId: party.id, summary: `Recorded ${partyLabel(party)}.` });
    return party;
  });
  res.status(201).json(view(made));
});

router.patch("/counterparties/:id", requirePermission("canManageLoans"), async (req, res) => {
  const id = identifier(req.params["id"]);
  const body = (req.body ?? {}) as Record<string, unknown>;
  if (Object.keys(body).some((key) => !["name", "locality", "reference", "archived", "expectedUpdatedAt"].includes(key))) throw partyRefused(400, "UNKNOWN_FIELD", "This field cannot be changed here.");
  const updated = await db.transaction(async (tx) => {
    await lockDirectory(tx);
    const [before] = await tx.select().from(counterpartiesTable).where(eq(counterpartiesTable.id, id)).for("update");
    if (!before) throw partyRefused(404, "COUNTERPARTY_NOT_FOUND", "Choose a party from the list.");
    const rewritten = ["name", "locality", "reference"].some((key) => body[key] !== undefined);
    if (rewritten || body.expectedUpdatedAt !== undefined) requireVersion(body.expectedUpdatedAt, before.updatedAt);
    const name = typeof body.name === "string" ? body.name.normalize("NFC").trim() : before.name;
    if (partyKey(name).length < 2 || name.length > 200) throw partyRefused(400, "VALIDATION_ERROR", "Enter the name of the party.");
    const locality = body.locality === undefined ? before.locality : optionalText(body.locality);
    const reference = body.reference === undefined ? before.reference : optionalText(body.reference);
    const archived = typeof body.archived === "boolean" ? body.archived : !!before.deletedAt;
    const others = await tx.select().from(counterpartiesTable).where(and(ne(counterpartiesTable.id, id), isNull(counterpartiesTable.deletedAt)));
    const detail = (p: { name: string; locality: string | null; reference: string | null }) => [p.name, p.locality ?? "", p.reference ?? ""].map(partyKey).join("\n");
    if (!archived && others.some((other) => detail(other) === detail({ name, locality, reference })))
      throw partyRefused(400, "COUNTERPARTY_DETAIL_REQUIRED", "Give a locality or reference that tells this party apart from the others of the same name.");
    if (archived && !before.deletedAt) {
      const [used] = await tx.select({ number: loansTable.loanNumber }).from(loansTable)
        .where(and(eq(loansTable.counterpartyId, id), inArray(loansTable.status, ["requested", "approved", "active", "overdue"]))).limit(1);
      if (used) throw partyRefused(409, "COUNTERPARTY_IN_USE", "This party has a loan that is still open.");
    }
    const [row] = await tx.update(counterpartiesTable)
      .set({ name, locality, reference, deletedAt: archived ? (before.deletedAt ?? new Date()) : null, updatedAt: new Date() })
      .where(eq(counterpartiesTable.id, id)).returning();
    // Loans and receipts keep the name they were recorded with.
    await recordAuditEvent({ req, tx, procedure: "Counterparties", action: "UPDATE_COUNTERPARTY", entityType: "counterparty", entityId: id, summary: `Updated ${partyLabel(row!)}.`, details: { before: view(before), after: view(row!) } });
    return row!;
  });
  res.json(view(updated));
});

router.post("/loans/:id/counterparty", requirePermission("canManageLoans"), async (req, res) => {
  const id = identifier(req.params["id"]);
  const body = (req.body ?? {}) as Record<string, unknown>;
  const reason = reasonOf(body);
  const result = await db.transaction(async (tx) => {
    const [loan] = await tx.select().from(loansTable).where(eq(loansTable.id, id)).for("update");
    if (!loan) throw partyRefused(404, "NOT_FOUND", "Loan agreement not found.");
    const chosen = partyId(body.counterpartyId);
    const party = chosen !== null
      ? await chosenParty(tx, chosen)
      : await createParty(tx, { name: typeof body.name === "string" ? body.name : loan.institutionName, locality: body.locality, reference: body.reference, separate: body.separate });
    // An identified loan changes party only when another record is chosen: a
    // renamed party keeps the name the loan recorded.
    const differs = loan.counterpartyId !== null ? loan.counterpartyId !== party.id : partyKey(party.name) !== partyKey(loan.institutionName);
    // Where the works are to be is as much a term of custody as who has them.
    const site = body.site === undefined ? loan.counterpartySite : optionalText(body.site);
    const moved = partyKey(site ?? "") !== partyKey(loan.counterpartySite ?? "");
    // Once works have moved, who they are with is a matter of custody, not of a label.
    if ((differs || moved) && loan.status !== "requested" && loan.status !== "approved")
      throw partyRefused(409, "COUNTERPARTY_LOCKED", "The party or site of a dispatched or closed loan cannot be replaced. Return the works and record a new loan.");
    if (body.expectedUpdatedAt !== undefined || (loan.counterpartyId !== null && (differs || moved))) requireVersion(body.expectedUpdatedAt, loan.updatedAt);
    const renewApproval = (differs || moved) && loan.status === "approved";
    const [row] = await tx.update(loansTable).set({
      counterpartyId: party.id,
      counterpartySite: moved ? site : loan.counterpartySite,
      ...(differs ? { institutionName: party.name } : {}),
      ...(renewApproval ? { status: "requested", approvedBy: null, approvedAt: null } : {}),
      updatedAt: new Date(),
    }).where(eq(loansTable.id, id)).returning();
    // Receipts keep the identity they were recorded with. Those that the records
    // do not prove are named, for a person to decide one at a time.
    const works = await loanWorks(tx, row!);
    const parties = await directory(tx);
    const review: string[] = [];
    for (const receipt of await linkedArrivals(tx, id)) {
      const doubt = arrivalDoubt(parties, receipt, row!, works);
      if (!doubt) continue;
      review.push(receipt.reference);
      await recordAuditEvent({ req, tx, procedure: "Object Entry", action: "RECEIPT_PARTY_UNCONFIRMED", entityType: "entry_exit", entityId: receipt.id, summary: `${receipt.reference} is linked to loan ${loan.loanNumber} but ${DOUBT_TEXT[doubt]}. Confirm its party or unlink it.` });
    }
    const unassigned = await unassignedLocations(tx, [row!]);
    const places = unassigned.get(id) ?? [];
    await recordAuditEvent({ req, tx, procedure: loan.loanType === "loan_in" ? "Loans In" : "Loans Out", action: "LOAN_COUNTERPARTY_IDENTIFIED", entityType: "loan", entityId: id, summary: `Loan ${loan.loanNumber} is with ${partyLabel(party)}. ${reason}`,
      details: { reason, previous: { counterpartyId: loan.counterpartyId, institutionName: loan.institutionName, counterpartySite: loan.counterpartySite }, counterpartyId: party.id, counterpartySite: row!.counterpartySite, receiptsToReview: review, unassignedLocations: places } });
    return { row: row!, review, places };
  });
  const { row, review, places } = result;
  res.json({ id: row.id, counterpartyId: row.counterpartyId, institutionName: row.institutionName, status: row.status, updatedAt: row.updatedAt.toISOString(), receiptsToReview: review, unassignedLocations: places });
});

export default router;

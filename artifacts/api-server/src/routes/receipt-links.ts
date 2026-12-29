// The deliberate decisions about an open arrival and a loan: confirm who it is
// with, take it off the loan, or link it to the loan it is the arrival of. Each
// takes a reason. Nothing here moves a work or rewrites what a receipt says.
//
// A decision is about what its author reviewed: it names the loan and the
// versions of the receipt and of that loan, and applies to nothing newer.
import { Router, type IRouter } from "express";
import { eq } from "drizzle-orm";
import { db, entryExitsTable, loansTable } from "@workspace/db";
import { recordAuditEvent } from "../lib/audit";
import { requirePermission } from "../lib/auth";
import { partyRefused, requireVersion, stale } from "../lib/counterparty";
import { identifier, loanSummaries, reasonOf, receiptPairs } from "../lib/receipt-review";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
const router: IRouter = Router();
const OPEN = ["received", "open"];

/** What the author of a decision had in front of them. */
function reviewed(body: Record<string, unknown>) {
  const { loanId, expectedUpdatedAt, expectedLoanUpdatedAt } = body;
  if (loanId === undefined || expectedUpdatedAt === undefined || expectedLoanUpdatedAt === undefined)
    throw partyRefused(428, "REVISION_REQUIRED", "Send the version of the record you are editing.");
  return { loanId: identifier(loanId), expectedUpdatedAt, expectedLoanUpdatedAt };
}

/**
 * Locks the reviewed loan before the receipt, as a return does, and refuses the
 * decision if either has changed since it was read.
 */
async function lockReviewed(tx: Tx, id: number, seen: ReturnType<typeof reviewed>) {
  const [loan] = await tx.select().from(loansTable).where(eq(loansTable.id, seen.loanId)).for("update");
  const [receipt] = await tx.select().from(entryExitsTable).where(eq(entryExitsTable.id, id)).for("update");
  if (!receipt) throw partyRefused(404, "NOT_FOUND", "Entry/exit record not found.");
  if (!loan) throw partyRefused(404, "NOT_FOUND", "Loan agreement not found.");
  requireVersion(seen.expectedUpdatedAt, receipt.updatedAt);
  requireVersion(seen.expectedLoanUpdatedAt, loan.updatedAt);
  return { loan, receipt };
}
router.post("/entry-exits/:id/confirm-party", requirePermission("canManageLoans"), async (req, res) => {
  const id = identifier(req.params["id"]);
  const body = (req.body ?? {}) as Record<string, unknown>;
  const reason = reasonOf(body);
  const seen = reviewed(body);
  await db.transaction(async (tx) => {
    const { loan, receipt } = await lockReviewed(tx, id, seen);
    if (receipt.sourceLoanId !== null && receipt.sourceLoanId !== loan.id) throw stale();
    if (receipt.sourceLoanId !== loan.id || receipt.recordType !== "entry" || !OPEN.includes(receipt.status))
      throw partyRefused(409, "RECEIPT_NOT_LINKED", "Only an open entry receipt that is linked to a loan can be confirmed.");
    if (loan.counterpartyId === null) throw partyRefused(409, "COUNTERPARTY_REQUIRED", "Say which party the loan is with first.");
    const [pair] = await receiptPairs(tx, { receipts: [id], loans: [loan.id] });
    // Confirming settles who an unidentified receipt is with. It cannot overrule what the receipt records.
    if (!pair || (pair.doubt !== null && pair.doubt !== "unconfirmed"))
      throw partyRefused(409, "RECEIPT_MISMATCH", "This receipt records another purpose, party or objects. Unlink it instead.");
    await tx.update(entryExitsTable).set({ counterpartyId: loan.counterpartyId, counterpartyBasis: "confirmed", updatedAt: new Date() }).where(eq(entryExitsTable.id, id));
    await recordAuditEvent({ req, tx, procedure: "Object Entry", action: "RECEIPT_PARTY_CONFIRMED", entityType: "entry_exit", entityId: id, summary: `${receipt.referenceNumber} is the arrival of loan ${loan.loanNumber}, recorded as ${receipt.counterpartyName}. ${reason}`,
      details: { reason, loanId: loan.id, counterpartyId: loan.counterpartyId, previousCounterpartyId: receipt.counterpartyId } });
  });
  res.json({ id });
});

router.post("/entry-exits/:id/unlink-loan", requirePermission("canManageLoans"), async (req, res) => {
  const id = identifier(req.params["id"]);
  const body = (req.body ?? {}) as Record<string, unknown>;
  const reason = reasonOf(body);
  const seen = reviewed(body);
  await db.transaction(async (tx) => {
    const { loan, receipt } = await lockReviewed(tx, id, seen);
    if (receipt.sourceLoanId !== null && receipt.sourceLoanId !== loan.id) throw stale();
    if (receipt.recordType !== "entry" || receipt.sourceLoanId === null || !OPEN.includes(receipt.status))
      throw partyRefused(409, "RECEIPT_NOT_LINKED", "Only an open entry receipt that is linked to a loan can be unlinked.");
    await tx.update(entryExitsTable).set({ sourceLoanId: null, updatedAt: new Date() }).where(eq(entryExitsTable.id, id));
    await recordAuditEvent({ req, tx, procedure: "Object Entry", action: "RECEIPT_UNLINKED_FOR_REVIEW", entityType: "entry_exit", entityId: id, summary: `${receipt.referenceNumber} was unlinked from its loan and stays open. ${reason}`,
      details: { reason, previousLoanId: receipt.sourceLoanId } });
  });
  res.json({ id });
});

/** The loans an unlinked arrival could be linked to. */
router.get("/entry-exits/:id/loan-candidates", requirePermission("canManageLoans"), async (req, res) => {
  const pairs = await receiptPairs(db, { receipts: [identifier(req.params["id"])] });
  const linkable = pairs.filter((pair) => pair.linkable);
  const versions = await loanSummaries(db, linkable.map((pair) => pair.loan));
  res.json(linkable.map((pair) => ({ ...versions.get(pair.loan)!, status: pair.status })));
});

router.post("/entry-exits/:id/link-loan", requirePermission("canManageLoans"), async (req, res) => {
  const id = identifier(req.params["id"]);
  const body = (req.body ?? {}) as Record<string, unknown>;
  const reason = reasonOf(body);
  const seen = reviewed(body);
  await db.transaction(async (tx) => {
    const { loan, receipt } = await lockReviewed(tx, id, seen);
    if (receipt.recordType !== "entry" || receipt.sourceLoanId !== null || !OPEN.includes(receipt.status))
      throw partyRefused(409, "RECEIPT_NOT_LINKABLE", "Only an open entry receipt that is on no loan can be linked.");
    const [pair] = await receiptPairs(tx, { receipts: [id], loans: [loan.id] });
    if (!pair?.linkable)
      throw partyRefused(409, "RECEIPT_MISMATCH", "This receipt is not the arrival of that loan: its purpose, party, objects or date differ.");
    // The works have gone back already: the receipt closes on the date of that return.
    const closed = loan.status === "returned" ? { status: "returned", returnDate: pair.returned } : {};
    await tx.update(entryExitsTable).set({ sourceLoanId: loan.id, counterpartyId: receipt.counterpartyId ?? loan.counterpartyId, counterpartyBasis: receipt.counterpartyBasis ?? "confirmed", ...closed, updatedAt: new Date() }).where(eq(entryExitsTable.id, id));
    await recordAuditEvent({ req, tx, procedure: "Object Entry", action: "RECEIPT_LINKED_TO_LOAN", entityType: "entry_exit", entityId: id, summary: `${receipt.referenceNumber} was linked to loan ${loan.loanNumber} as its arrival. ${reason}`,
      details: { reason, loanId: loan.id, loanStatus: loan.status, closedOn: pair.returned } });
  });
  res.json({ id });
});

export default router;

// Open arrivals: one object is on at most one, whichever procedure records it
// (the database refuses a second, migration 0049). Listing the same object does
// not make a receipt the arrival of a loan: the receipt has to say it arrived on
// loan, from the same party, and a registrar has to name it.
import { sql } from "drizzle-orm";
import { db } from "@workspace/db";
import { directory, partyEvidence, type Directory } from "./counterparty";

type Tx = Pick<typeof db, "execute" | "select">;
type Open = { id: number; reference: string; loan: number | null; party: string; partyId: number | null; basis: string | null; reason: string; recorded: string; members: number[] };
export type LoanParty = { id: number; institutionName: string; counterpartyId: number | null };
export type Claim = { id: number; reference: string; recordedDate: string };

const refuse = (message: string, code: string, statusCode = 409, receipts?: Claim[]) => Object.assign(new Error(message), { statusCode, code, receipts });
/** A receipt recorded as arriving on loan, by hand or by the loan itself. */
export const loanArrival = (reason: string) => reason === "loan_in" || /^loan in\b/i.test(reason);

/** The receipt ids a request names, or a refusal when they are not ids. */
export function chosenReceipts(value: unknown): number[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value) || value.length > 100 || !value.every((id) => Number.isInteger(id) && id > 0))
    throw refuse("A chosen receipt is not an open arrival of these objects.", "RECEIPT_CHOICE_INVALID", 400);
  return value as number[];
}

/** Takes over the chosen receipts of an incoming loan. Returns the receipt of each work. */
export async function claimArrivals(tx: Tx, loan: LoanParty, artworkIds: number[], chosen: number[]) {
  const ids = sql.join(artworkIds.map((id) => sql`${id}`), sql`, `);
  const { rows } = await tx.execute<Open>(sql`
    SELECT e.id, e.reference_number AS reference, e.source_loan_id AS loan, e.counterparty_name AS party, e.counterparty_id AS "partyId", e.counterparty_basis AS basis, e.reason, e.recorded_date AS recorded,
      ARRAY(SELECT artwork_id FROM entry_exit_objects WHERE entry_exit_id = e.id) AS members
    FROM entry_exits e WHERE e.record_type = 'entry' AND e.status IN ('received', 'open')
      AND EXISTS (SELECT 1 FROM entry_exit_objects j WHERE j.entry_exit_id = e.id AND j.artwork_id IN (${ids}))
    ORDER BY e.id FOR UPDATE`);
  if (chosen.some((id) => !rows.some((receipt) => receipt.id === id)))
    throw refuse("A chosen receipt is not an open arrival of these objects.", "RECEIPT_CHOICE_INVALID", 400);
  const parties = await directory(tx);
  const covered = new Map<number, number>();
  const adopted: Claim[] = [];
  const undecided: Claim[] = [];
  for (const receipt of rows) {
    if (receipt.loan !== null && receipt.loan !== loan.id)
      throw refuse(`An object is still on the open entry receipt ${receipt.reference} of another loan. Complete that loan first.`, "RECEIPT_OVERLAP");
    if (receipt.members.some((id) => !artworkIds.includes(id)))
      throw refuse(`The open entry receipt ${receipt.reference} also lists objects outside this loan. If it is the same party, choose that party on the loan; otherwise complete that receipt first.`, "RECEIPT_OVERLAP");
    for (const id of receipt.members) {
      if (covered.has(id)) throw refuse("An object is on two open entry receipts. Complete one of them first.", "RECEIPT_OVERLAP");
      covered.set(id, receipt.id);
    }
    if (receipt.loan === loan.id) {
      // A link made by an earlier build is not proof of an arrival.
      if (arrivalDoubt(parties, receipt, loan, artworkIds))
        throw refuse(`The open entry receipt ${receipt.reference} is linked to this loan but is not proven to be its arrival. Confirm its party or unlink it first.`, "RECEIPT_MISMATCH");
      continue;
    }
    // Naming the receipt settles a shared name; nothing settles a conflict.
    if (!loanArrival(receipt.reason) || partyEvidence(parties, receipt, loan) === "different")
      throw refuse(`The open entry receipt ${receipt.reference} was recorded for a different purpose or party than this loan. Complete that receipt first.`, "RECEIPT_MISMATCH");
    const claim = { id: receipt.id, reference: receipt.reference, recordedDate: receipt.recorded };
    (chosen.includes(receipt.id) ? adopted : undecided).push(claim);
  }
  if (undecided.length)
    throw refuse(`Confirm that the open entry receipt ${undecided[0]!.reference} is the arrival of this loan, or complete it first.`, "RECEIPT_CHOICE_REQUIRED", 409, undecided);
  for (const { id } of adopted)
    await tx.execute(sql`UPDATE entry_exits SET source_loan_id = ${loan.id}, counterparty_id = COALESCE(counterparty_id, ${loan.counterpartyId}::integer),
      counterparty_basis = COALESCE(counterparty_basis, CASE WHEN COALESCE(counterparty_id, ${loan.counterpartyId}::integer) IS NOT NULL THEN 'confirmed' END), updated_at = now() WHERE id = ${id}`);
  return { covered, adopted };
}

type Linked = { id: number; reference: string; party: string; partyId: number | null; basis: string | null; reason: string; members: number[] };
export type Doubt = "purpose" | "objects" | "party" | "unconfirmed";

/** Why a receipt is not shown to be the arrival of this loan, or null. */
export function arrivalDoubt(parties: Directory, receipt: Pick<Linked, "party" | "partyId" | "basis" | "reason" | "members">, loan: LoanParty, works: number[]): Doubt | null {
  if (!loanArrival(receipt.reason)) return "purpose";
  if (receipt.members.some((id) => !works.includes(id))) return "objects";
  const evidence = partyEvidence(parties, receipt, loan);
  return evidence === "different" ? "party" : evidence === "unconfirmed" ? "unconfirmed" : null;
}

/** The doubts in words, for the audit trail. */
export const DOUBT_TEXT: Record<Doubt, string> = {
  purpose: "it was recorded for another purpose",
  objects: "it also lists objects outside the loan",
  party: "it names another party than the loan",
  unconfirmed: "more than one party on file has the name it records",
};

/** The open entry receipts linked to a loan, locked. */
export async function linkedArrivals(tx: Tx, loanId: number) {
  const { rows } = await tx.execute<Linked>(sql`
    SELECT e.id, e.reference_number AS reference, e.counterparty_name AS party, e.counterparty_id AS "partyId", e.counterparty_basis AS basis, e.reason,
      ARRAY(SELECT artwork_id FROM entry_exit_objects WHERE entry_exit_id = e.id) AS members
    FROM entry_exits e WHERE e.source_loan_id = ${loanId} AND e.record_type = 'entry' AND e.status IN ('received', 'open') ORDER BY e.id FOR UPDATE`);
  return rows;
}

/**
 * When a borrowed work goes back, only receipts proven to be of that arrival
 * close with the loan. Any other is unlinked and left open for a registrar to
 * complete.
 */
export async function releaseForeignReceipts(tx: Tx, loan: LoanParty, works: number[]) {
  const foreign: (Linked & { doubt: string })[] = [];
  const parties = await directory(tx);
  for (const receipt of await linkedArrivals(tx, loan.id)) {
    const doubt = arrivalDoubt(parties, receipt, loan, works);
    if (!doubt) continue;
    await tx.execute(sql`UPDATE entry_exits SET source_loan_id = NULL, updated_at = now() WHERE id = ${receipt.id}`);
    foreign.push({ ...receipt, doubt: DOUBT_TEXT[doubt] });
  }
  return foreign;
}

// Which open entry receipts need a person: linked ones not shown to be the
// loan's arrival, and unlinked ones that look like the arrival of a loan that is
// out or has already gone back.
import { sql, type SQL } from "drizzle-orm";
import { db, loanObjectsTable, loansTable } from "@workspace/db";
import { eq, inArray } from "drizzle-orm";
import { arrivalDoubt, type Doubt } from "./arrivals";
import { directory, partyRefused } from "./counterparty";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Read = Pick<typeof db, "execute" | "select">;

export const identifier = (value: unknown) => {
  const id = Number(value);
  if (!Number.isInteger(id) || id <= 0) throw partyRefused(404, "NOT_FOUND", "Record not found.");
  return id;
};
export function reasonOf(body: Record<string, unknown>) {
  const reason = typeof body.reason === "string" ? body.reason.trim() : "";
  if (reason.length < 10 || reason.length > 500) throw partyRefused(400, "REASON_REQUIRED", "Give the evidence or reason for this change (at least 10 characters).");
  return reason;
}
export async function loanWorks(tx: Tx, loan: { id: number; artworkId: number }) {
  const joined = await tx.select({ id: loanObjectsTable.artworkId }).from(loanObjectsTable).where(eq(loanObjectsTable.loanId, loan.id));
  return [...new Set([loan.artworkId, ...joined.map((row) => row.id)])];
}

type Pair = {
  receipt: number; reference: string; linked: boolean; party: string; partyId: number | null; basis: string | null; reason: string; members: number[];
  loan: number; loanNumber: string; status: string; institutionName: string; counterpartyId: number | null; works: number[]; returned: string | null;
};
export type Review = Pair & { doubt: Doubt | "unlinked" | null; linkable: boolean };

/** Each open entry receipt with the loans it is, or could be, the arrival of. */
export async function receiptPairs(tx: Read, only: { receipts?: number[]; loans?: number[] }): Promise<Review[]> {
  const filters: SQL[] = [];
  for (const [ids, column] of [[only.receipts, sql`e.id`], [only.loans, sql`l.id`]] as const)
    if (ids) filters.push(ids.length ? sql`${column} IN (${sql.join(ids.map((id) => sql`${id}`), sql`, `)})` : sql`false`);
  // A returned loan is a candidate only for a receipt that existed when the works went back.
  const { rows } = await tx.execute<Pair>(sql`
    WITH members AS (SELECT entry_exit_id AS id, array_agg(artwork_id) AS works FROM entry_exit_objects GROUP BY entry_exit_id)
    SELECT e.id AS receipt, e.reference_number AS reference, e.source_loan_id IS NOT NULL AS linked, e.counterparty_name AS party,
      e.counterparty_id AS "partyId", e.counterparty_basis AS basis, e.reason, m.works AS members,
      l.id AS loan, l.loan_number AS "loanNumber", l.status, l.institution_name AS "institutionName", l.counterparty_id AS "counterpartyId",
      ARRAY(SELECT l.artwork_id UNION SELECT artwork_id FROM loan_objects WHERE loan_id = l.id) AS works,
      (SELECT max(x.recorded_date) FROM entry_exits x WHERE x.source_loan_id = l.id AND x.record_type = 'exit' AND x.created_at > e.created_at) AS returned
    FROM entry_exits e
      JOIN members m ON m.id = e.id
      JOIN loans l ON l.loan_type = 'loan_in' AND (l.id = e.source_loan_id OR (e.source_loan_id IS NULL AND l.status IN ('active', 'overdue', 'returned')
        AND m.works && ARRAY(SELECT l.artwork_id UNION SELECT artwork_id FROM loan_objects WHERE loan_id = l.id)))
    WHERE e.record_type = 'entry' AND e.status IN ('received', 'open') ${filters.length ? sql`AND ${sql.join(filters, sql` AND `)}` : sql``}
    ORDER BY e.id, l.id`);
  if (!rows.length) return [];
  const parties = await directory(tx);
  return rows.filter((row) => row.linked || row.status !== "returned" || row.returned !== null).map((row) => {
    const doubt = arrivalDoubt(parties, row, { id: row.loan, institutionName: row.institutionName, counterpartyId: row.counterpartyId }, row.works);
    const linkable = !row.linked && row.counterpartyId !== null && (doubt === null || doubt === "unconfirmed");
    return { ...row, linkable, doubt: row.linked ? doubt : doubt === null || doubt === "unconfirmed" ? "unlinked" as const : null };
  });
}
export const receiptReview = async (tx: Read, only: { receipts?: number[]; loans?: number[] }) =>
  (await receiptPairs(tx, only)).filter((row) => row.doubt !== null);

/** What a person is shown of a loan before deciding about it, with its version. */
export async function loanSummaries(tx: Pick<typeof db, "select">, ids: number[]) {
  const rows = ids.length ? await tx.select({ id: loansTable.id, loanNumber: loansTable.loanNumber, institutionName: loansTable.institutionName, updatedAt: loansTable.updatedAt }).from(loansTable).where(inArray(loansTable.id, ids)) : [];
  return new Map(rows.map((loan) => [loan.id, { ...loan, updatedAt: loan.updatedAt.toISOString() }]));
}

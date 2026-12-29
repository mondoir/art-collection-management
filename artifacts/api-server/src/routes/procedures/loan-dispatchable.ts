// A work can only leave under a loan if it is physically free to go.
import { and, eq, inArray } from "drizzle-orm";
import { db, artworksTable, loansTable, loanObjectsTable, collectionUsesTable } from "@workspace/db";

export async function requireDispatchable(
  tx: Parameters<Parameters<typeof db.transaction>[0]>[0],
  existingLoan: typeof loansTable.$inferSelect,
  lockedArts: Pick<typeof artworksTable.$inferSelect, "id" | "status" | "deletedAt">[],
  allLoanArtIds: number[],
): Promise<void> {
  for (const a of lockedArts) {
    if (a.deletedAt || a.status === "deaccessioned") {
      throw Object.assign(new Error(`Artwork #${a.id} is archived or deaccessioned and cannot be dispatched.`), {
        statusCode: 409,
        code: "CUSTODY_LOCKED",
      });
    }
    if (existingLoan.loanType === "loan_out" && ["returned_to_lender","returned_to_owner"].includes(a.status)) {
      throw Object.assign(new Error(`Artwork #${a.id} has been returned to its lender and cannot be dispatched.`), {
        statusCode: 409,
        code: "CUSTODY_LOCKED",
      });
    }
    // R4-02: Actual physical custody check at dispatch, independent of scheduled calendar dates
    if (existingLoan.loanType === "loan_out" && a.status === "on_loan_out") {
      throw Object.assign(
        new Error(`Artwork #${a.id} is currently physically out on another loan and must be returned before dispatch.`),
        { statusCode: 409, code: "ACTUAL_CUSTODY_CONFLICT" },
      );
    }
  }
  // R4-02: Verify no OTHER loan is currently 'active' or 'overdue' for any linked artwork (even if scheduled endDate passed)
  const activeDirect = await tx
    .select({ id: loansTable.id, loanNumber: loansTable.loanNumber, status: loansTable.status })
    .from(loansTable)
    .where(inArray(loansTable.artworkId, allLoanArtIds));
  const activeJoinedIds = await tx
    .select({ loanId: loanObjectsTable.loanId })
    .from(loanObjectsTable)
    .where(inArray(loanObjectsTable.artworkId, allLoanArtIds));
  const activeLoanMap = new Map<number, { id: number; loanNumber: string; status: string }>();
  for (const l of activeDirect) activeLoanMap.set(l.id, l);
  const extraActiveIds = Array.from(new Set(activeJoinedIds.map((r) => r.loanId))).filter((lid) => !activeLoanMap.has(lid));
  if (extraActiveIds.length > 0) {
    const extraRows = await tx
      .select({ id: loansTable.id, loanNumber: loansTable.loanNumber, status: loansTable.status })
      .from(loansTable)
      .where(inArray(loansTable.id, extraActiveIds));
    for (const l of extraRows) activeLoanMap.set(l.id, l);
  }
  for (const l of activeLoanMap.values()) {
    if (l.id !== existingLoan.id && (l.status === "active" || l.status === "overdue")) {
      throw Object.assign(
        new Error(`Cannot activate loan: artwork is still held under active/overdue loan ${l.loanNumber}. Record its physical return first.`),
        { statusCode: 409, code: "ACTUAL_CUSTODY_CONFLICT" },
      );
    }
  }
  // R4-02: Also block dispatch if any linked artwork is currently in an active Collection Use session
  const activeUses = await tx
    .select({ useNumber: collectionUsesTable.useNumber, status: collectionUsesTable.status })
    .from(collectionUsesTable)
    .where(and(inArray(collectionUsesTable.artworkId, allLoanArtIds), eq(collectionUsesTable.status, "active")));
  if (activeUses.length > 0) {
    throw Object.assign(
      new Error(`Cannot activate loan: artwork is currently in active collection use (${activeUses[0]!.useNumber}).`),
      { statusCode: 409, code: "ACTUAL_CUSTODY_CONFLICT" },
    );
  }
}

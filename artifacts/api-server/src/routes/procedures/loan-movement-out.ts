import { and, desc, eq, isNull, ne } from "drizzle-orm";
import { artworksTable, locationsTable, movementsTable, entryExitsTable, entryExitObjectsTable } from "@workspace/db";
import { generateNextEntryExitRef } from "./shared";
import { borrowerLocation } from "../../lib/borrower-location";

import type { LoanMovement } from "./loan-movement";

export async function dispatchLoanOut({ tx, row, targetArtIds, targetArts, todayDate, actorName }: LoanMovement): Promise<void> {
  const borrowerId = await borrowerLocation(tx, row);
  for (const a of targetArts) {
    await tx.insert(movementsTable).values({
      artworkId: a.id,
      fromLocationId: a.currentLocationId ?? null,
      toLocationId: borrowerId,
      movedAt: todayDate,
      reason: `Loan Out dispatch (${row.loanNumber}) to ${row.institutionName}`,
      authorizedBy: actorName,
      plannedReturnDate: row.endDate,
    });
    await tx
      .update(artworksTable)
      .set({ status: "on_loan_out", currentLocationId: borrowerId, updatedAt: new Date() })
      .where(eq(artworksTable.id, a.id));
  }
  const exitRef = await generateNextEntryExitRef("exit");
  const [exitRec] = await tx
    .insert(entryExitsTable)
    .values({
      recordType: "exit",
      referenceNumber: exitRef,
      sourceLoanId:row.id,
      artworkId: row.artworkId,
      artworkIdsJson: targetArtIds.length > 1 ? JSON.stringify(targetArtIds) : null,
      objectSummary: `Loan Out dispatch (${row.loanNumber}, ${targetArtIds.length} object${targetArtIds.length > 1 ? "s" : ""})`,
      counterpartyName: row.institutionName,
      counterpartyId: row.counterpartyId,
      counterpartyBasis: row.counterpartyId === null ? null : "recorded",
      reason: `Loan Out: ${row.exhibitionTitle || row.loanNumber}`,
      recordedDate: todayDate,
      returnDate: row.endDate>=todayDate?row.endDate:null,
      authorizedBy: actorName,
      status: "dispatched",
    })
    .returning({ id: entryExitsTable.id });
  await tx
    .insert(entryExitObjectsTable)
    .values(targetArtIds.map((artId) => ({ entryExitId: exitRec!.id, artworkId: artId })))
    .onConflictDoNothing();
}

export async function returnLoanOut({ tx, raw, row, targetArtIds, targetArts, todayDate, actorName }: LoanMovement): Promise<void> {
  const explicitReturnLocId =
    typeof raw["returnLocationId"] === "number" && Number.isInteger(raw["returnLocationId"]) && raw["returnLocationId"] > 0
      ? raw["returnLocationId"]
      : null;
  const entryRef = await generateNextEntryExitRef("entry");
  const [entryRec] = await tx
    .insert(entryExitsTable)
    .values({
      recordType: "entry",
      referenceNumber: entryRef,
      sourceLoanId:row.id,
      artworkId: row.artworkId,
      artworkIdsJson: targetArtIds.length > 1 ? JSON.stringify(targetArtIds) : null,
      objectSummary: `Loan Out return (${row.loanNumber}, ${targetArtIds.length} object${targetArtIds.length > 1 ? "s" : ""})`,
      counterpartyName: row.institutionName,
      counterpartyId: row.counterpartyId,
      counterpartyBasis: row.counterpartyId === null ? null : "recorded",
      reason: `Return from loan: ${row.exhibitionTitle || row.loanNumber}`,
      recordedDate: todayDate,
      authorizedBy: actorName,
      status: "returned",
    })
    .returning({ id: entryExitsTable.id });
  await tx
    .insert(entryExitObjectsTable)
    .values(targetArtIds.map((artId) => ({ entryExitId: entryRec!.id, artworkId: artId })))
    .onConflictDoNothing();
  for (const a of targetArts) {
    let fallbackFromLocId: number | null = null;
    if (!explicitReturnLocId && !a.normalLocationId) {
      // The last place of our own it left from, never another borrower's.
      const [dispatchMv] = await tx
        .select({ fromLocationId: movementsTable.fromLocationId })
        .from(movementsTable)
        .innerJoin(locationsTable, eq(locationsTable.id, movementsTable.fromLocationId))
        .where(and(eq(movementsTable.artworkId, a.id), ne(locationsTable.locationType, "external_loan"), isNull(locationsTable.deletedAt)))
        .orderBy(desc(movementsTable.createdAt))
        .limit(1);
      fallbackFromLocId = dispatchMv?.fromLocationId ?? null;
    }
    const returnLocId = explicitReturnLocId ?? a.normalLocationId ?? fallbackFromLocId;
    if (!returnLocId) {
      throw Object.assign(
        new Error(
          "Artwork has no normal location on file. Provide returnLocationId when recording the loan return so it is not left at the external borrower location.",
        ),
        { statusCode: 400, code: "RETURN_LOCATION_REQUIRED" },
      );
    }
    // R4-02 & R6-09: Validate return destination is an active (non-deleted) internal institutional location
    const [retLoc] = await tx
      .select({ id: locationsTable.id, locationType: locationsTable.locationType })
      .from(locationsTable)
      .where(and(eq(locationsTable.id, returnLocId), isNull(locationsTable.deletedAt)))
      .limit(1);
    if (!retLoc || retLoc.locationType === "external_loan") {
      throw Object.assign(
        new Error("Loan return destination must be an active internal institutional location (not archived or external_loan)."),
        { statusCode: 400, code: "INVALID_RETURN_LOCATION" },
      );
    }
    const derivedReturnStatus =
      retLoc.locationType === "gallery"
        ? "on_display"
        : retLoc.locationType === "conservation_lab"
          ? "in_conservation"
          : "in_storage";
    await tx.insert(movementsTable).values({
      artworkId: a.id,
      fromLocationId: a.currentLocationId ?? null,
      toLocationId: returnLocId,
      movedAt: todayDate,
      reason: `Loan Out return (${row.loanNumber}) from ${row.institutionName}`,
      authorizedBy: actorName,
      receiptId: entryRec!.id,
    });
    await tx
      .update(artworksTable)
      .set({ status: derivedReturnStatus, currentLocationId: returnLocId, updatedAt: new Date() })
      .where(eq(artworksTable.id, a.id));
  }
}


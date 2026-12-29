import { chosenReceipts, claimArrivals } from "../../lib/arrivals";
import { invalidateReview } from "../../lib/publication-policy";
import { and, eq, inArray, isNull } from "drizzle-orm";
import { artworksTable, locationsTable, movementsTable, entryExitsTable, entryExitObjectsTable } from "@workspace/db";
import { recordAuditEvent } from "../../lib/audit";
import { generateNextEntryExitRef } from "./shared";

import type { LoanMovement } from "./loan-movement";

export async function receiveLoanIn({ tx, req, raw, row, targetArtIds, todayDate, actorName }: LoanMovement): Promise<void> {
  // R4-02: Require a verified internal arrival location for Loan In (explicit arrivalLocationId/locationId, or existing internal location)
  const explicitArrivalLocId =
    Number.isInteger(Number(raw["arrivalLocationId"] ?? raw["locationId"])) &&
    Number(raw["arrivalLocationId"] ?? raw["locationId"]) > 0
      ? Number(raw["arrivalLocationId"] ?? raw["locationId"])
      : null;
  if (explicitArrivalLocId) {
    const [arrLoc] = await tx
      .select({ id: locationsTable.id, locationType: locationsTable.locationType })
      .from(locationsTable)
      .where(and(eq(locationsTable.id, explicitArrivalLocId), isNull(locationsTable.deletedAt)))
      .limit(1);
    if (!arrLoc || arrLoc.locationType === "external_loan") {
      throw Object.assign(
        new Error("Loan In arrivalLocationId must reference an active internal institutional location."),
        { statusCode: 400, code: "INVALID_ARRIVAL_LOCATION" },
      );
    }
  }
  const arrivalArts = await tx
    .select({ id: artworksTable.id, currentLocationId: artworksTable.currentLocationId })
    .from(artworksTable)
    .where(inArray(artworksTable.id, targetArtIds));
  // R5-02 & R6-09: Validate every resolved arrival location (both explicit AND fallback currentLocationId) is an active internal location
  const resolvedLocIds = Array.from(
    new Set(arrivalArts.map((a) => explicitArrivalLocId ?? a.currentLocationId).filter((v): v is number => v != null)),
  );
  const validLocMap = new Map<number, string>();
  if (resolvedLocIds.length > 0) {
    const locs = await tx
      .select({ id: locationsTable.id, locationType: locationsTable.locationType })
      .from(locationsTable)
      .where(and(inArray(locationsTable.id, resolvedLocIds), isNull(locationsTable.deletedAt)));
    for (const l of locs) validLocMap.set(l.id, l.locationType);
  }
  const { covered, adopted } = await claimArrivals(tx, row, targetArtIds, chosenReceipts(raw["adoptReceiptIds"]));
  const uncovered = targetArtIds.filter((id) => !covered.has(id));
  if (uncovered.length) {
    const entryRef = await generateNextEntryExitRef("entry");
    const [entryRec] = await tx
      .insert(entryExitsTable)
      .values({
        recordType: "entry",
        referenceNumber: entryRef,
        sourceLoanId:row.id,
        artworkId: uncovered.includes(row.artworkId!) ? row.artworkId : uncovered[0],
        artworkIdsJson: uncovered.length > 1 ? JSON.stringify(uncovered) : null,
        objectSummary: `Loan In arrival (${row.loanNumber}, ${uncovered.length} object${uncovered.length > 1 ? "s" : ""})`,
        counterpartyName: row.institutionName,
        counterpartyId: row.counterpartyId,
        counterpartyBasis: row.counterpartyId === null ? null : "recorded",
        reason: `Loan In: ${row.exhibitionTitle || row.loanNumber}`,
        recordedDate: todayDate,
        returnDate: row.endDate>=todayDate?row.endDate:null,
        authorizedBy: actorName,
        status: "received",
      })
      .returning({ id: entryExitsTable.id });
    await tx.insert(entryExitObjectsTable).values(uncovered.map((artworkId) => ({ entryExitId: entryRec!.id, artworkId })));
    for (const id of uncovered) covered.set(id, entryRec!.id);
  }
  for (const receipt of adopted)
    await recordAuditEvent({ req, tx, procedure: "Object Entry", action: "ENTRY_RECEIPT_LINKED_TO_LOAN", entityType: "entry_exit", entityId: receipt.id, summary: `${receipt.reference} is now the arrival of loan ${row.loanNumber}.` });
  for (const a of arrivalArts) {
    const resolvedLocId = explicitArrivalLocId ?? a.currentLocationId;
    if (!resolvedLocId) {
      throw Object.assign(
        new Error(`Artwork #${a.id} has no assigned location. Provide arrivalLocationId when activating Loan In.`),
        { statusCode: 400, code: "ARRIVAL_LOCATION_REQUIRED" },
      );
    }
    const locType = validLocMap.get(resolvedLocId);
    if (!locType || locType === "external_loan") {
      throw Object.assign(
        new Error(`Artwork #${a.id} resolved arrival location (#${resolvedLocId}) is external or missing. Provide a valid internal arrivalLocationId.`),
        { statusCode: 400, code: "INVALID_ARRIVAL_LOCATION" },
      );
    }
    await tx
      .update(artworksTable)
      .set({ status: "on_loan_in", currentLocationId: resolvedLocId, updatedAt: new Date() })
      .where(eq(artworksTable.id, a.id));
    await tx.insert(movementsTable).values({
      artworkId: a.id,
      fromLocationId: a.currentLocationId ?? null,
      toLocationId: resolvedLocId,
      movedAt: todayDate,
      reason: `Loan In arrival (${row.loanNumber}) from ${row.institutionName}`,
      authorizedBy: actorName,
      receiptId: covered.get(a.id),
    });
  }
}

export async function returnLoanIn({ tx, req, row, targetArtIds, todayDate, actorName }: LoanMovement): Promise<void> {
  // R04 + F03: Returning a borrowed Loan In object removes it from institutional care as 'returned_to_lender'
  // (never 'deaccessioned', which is reserved exclusively for permanent collection disposals).
  await invalidateReview(tx, targetArtIds, req, "returned");
  await tx
    .update(artworksTable)
    .set({ status: "returned_to_lender", currentLocationId: null, isPublished: false, updatedAt: new Date() })
    .where(inArray(artworksTable.id, targetArtIds));
  const exitRef = await generateNextEntryExitRef("exit");
  const [exitRec] = await tx
    .insert(entryExitsTable)
    .values({
      recordType: "exit",
      referenceNumber: exitRef,
      sourceLoanId:row.id,
      artworkId: row.artworkId,
      artworkIdsJson: targetArtIds.length > 1 ? JSON.stringify(targetArtIds) : null,
      objectSummary: `Loan In return (${row.loanNumber}, ${targetArtIds.length} object${targetArtIds.length > 1 ? "s" : ""})`,
      counterpartyName: row.institutionName,
      counterpartyId: row.counterpartyId,
      counterpartyBasis: row.counterpartyId === null ? null : "recorded",
      reason: `Return of borrowed work (${row.loanNumber})`,
      recordedDate: todayDate,
      authorizedBy: actorName,
      status: "returned",
    })
    .returning({ id: entryExitsTable.id });
  await tx
    .insert(entryExitObjectsTable)
    .values(targetArtIds.map((artId) => ({ entryExitId: exitRec!.id, artworkId: artId })))
    .onConflictDoNothing();
}


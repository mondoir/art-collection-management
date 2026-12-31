import { Router, type IRouter } from "express";
import { nameRightsActor } from "../../lib/publication-policy";
import { and, asc, desc, eq, gt, inArray, isNull, lte, notInArray, or, sql } from "drizzle-orm";
import { db, provenanceEntriesTable, artworkDescriptionsTable, artworkRelationsTable, exhibitionObjectsTable, artworksTable, locationsTable, valuationsTable, loansTable, loanObjectsTable, movementsTable, conditionReportsTable, collectionUsesTable, collectionReviewsTable, conservationTreatmentsTable, reproductionRecordsTable, entryExitsTable, entryExitObjectsTable, acquisitionsTable, incidentsTable, locationAuditsTable, mediaAssetsTable, documentAssetsTable, migrationBatchesTable } from "@workspace/db";
import { recordAuditEvent } from "../../lib/audit";
import { normalizeDecimalMoney } from "../../lib/money";
import { today } from "../../lib/calendar-date";
import { parseBatchSnapshotStrict, requireMigrationRole } from "./shared";

const router: IRouter = Router();

// 6. Guarded Batch Rollback (only when imported records are genuinely untouched staging rows)
router.post("/migrations/batches/:id/rollback", async (req, res, next) => {
  try {
    if (!requireMigrationRole(req, res)) return;
    const id = Number(req.params["id"]);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: "Invalid migration batch ID.", code: "VALIDATION_ERROR" });
      return;
    }
    const actorName = req.operator?.user.fullName ?? "Registrar";

    const rolled = await db.transaction(async (tx) => {
      // R8-02: Serialize rollback with commit on the exact same transaction advisory lock
      // BEFORE reading batch state, querying later valuation batches, or taking row locks.
      await tx.execute(sql`SELECT pg_advisory_xact_lock(8842201)`);

      const [batch] = await tx
        .select()
        .from(migrationBatchesTable)
        .where(eq(migrationBatchesTable.id, id))
        .for("update")
        .limit(1);
      if (!batch) {
        throw Object.assign(new Error("Migration batch not found."), { statusCode: 404, code: "NOT_FOUND" });
      }
      if (batch.entityType === "valuations" && !req.operator?.permissions.canViewValuations) {
        throw Object.assign(new Error("Valuations permission is required to roll back valuation migration batches."), {
          statusCode: 403,
          code: "VALUATION_PERMISSION_REQUIRED",
        });
      }
      if (batch.status !== "committed") {
        throw Object.assign(new Error(`Migration batch ${batch.batchCode} has already been rolled back.`), {
          statusCode: 409,
          code: "ALREADY_ROLLED_BACK",
        });
      }

      const snapshot = parseBatchSnapshotStrict(batch.importedIdsJson, batch.createdCount);
      const ids = [...snapshot.ids].sort((a, b) => a - b);
      const committedAtMs = snapshot.committedAtMs ?? batch.createdAt.getTime();
      const recordVersions = snapshot.recordVersions ?? {};

      if (ids.length > 0) {
        if (batch.entityType === "artworks") {
          // R6-04 & R7-03: Deterministically lock all imported artworks in ID order, reject permanent accessions, and compare exact updatedAt with ZERO grace period
          const lockedArts = await tx
            .select({
              id: artworksTable.id,
              updatedAt: artworksTable.updatedAt,
              isPublished: artworksTable.isPublished,
              inventoryVerified: artworksTable.inventoryVerified,
              numberType: artworksTable.numberType,
            })
            .from(artworksTable)
            .where(inArray(artworksTable.id, ids))
            .orderBy(asc(artworksTable.id))
            .for("update");

          for (const a of lockedArts) {
            if (a.numberType === "accession") {
              throw Object.assign(
                new Error(
                  `Cannot hard-delete permanent accession artwork #${a.id} via batch rollback. Use the governed deaccession or correction workflow.`,
                ),
                { statusCode: 409, code: "ROLLBACK_BLOCKED_PERMANENT_ACCESSION" },
              );
            }
            const expectedVersionMs = recordVersions[String(a.id)];
            const wasEdited =
              expectedVersionMs != null
                ? a.updatedAt.getTime() !== expectedVersionMs
                : a.updatedAt.getTime() > committedAtMs;
            if (a.isPublished || a.inventoryVerified || wasEdited) {
              throw Object.assign(
                new Error(
                  `Cannot roll back ${batch.batchCode}: artwork #${a.id} has been edited, inventory-verified, or published since import. Use non-destructive catalog correction instead.`,
                ),
                { statusCode: 409, code: "ROLLBACK_BLOCKED_MODIFIED_RECORD" },
              );
            }
          }

          // R6-04: Check location_audits JSON columns for any imported artwork reference
          const idSet = new Set(ids);
          const allAudits = await tx
            .select({
              id: locationAuditsTable.id,
              foundArtworkIdsJson: locationAuditsTable.foundArtworkIdsJson,
              missingArtworkIdsJson: locationAuditsTable.missingArtworkIdsJson,
              unexpectedArtworkIdsJson: locationAuditsTable.unexpectedArtworkIdsJson,
            })
            .from(locationAuditsTable);
          for (const audit of allAudits) {
            const jsonCols = [
              audit.foundArtworkIdsJson,
              audit.missingArtworkIdsJson,
              audit.unexpectedArtworkIdsJson,
            ];
            for (const col of jsonCols) {
              try {
                const parsedIds = JSON.parse(col || "[]") as unknown;
                if (Array.isArray(parsedIds) && parsedIds.some((x) => typeof x === "number" && idSet.has(x))) {
                  throw Object.assign(
                    new Error(
                      `Cannot roll back ${batch.batchCode}: one or more imported artworks appear in physical inventory audit #${audit.id}.`,
                    ),
                    { statusCode: 409, code: "ROLLBACK_BLOCKED_DOWNSTREAM_ACTIVITY" },
                  );
                }
              } catch (err) {
                if ((err as { statusCode?: number } | null)?.statusCode === 409) throw err;
              }
            }
          }

          const batchInitMovIds = snapshot.initialMovementIds ?? [];
          const batchInitValIds = snapshot.initialValuationIds ?? [];
          const refChecks = [
            () => tx.select({ id: artworkRelationsTable.id }).from(artworkRelationsTable).where(or(inArray(artworkRelationsTable.artworkId, ids), inArray(artworkRelationsTable.relatedId, ids))).limit(1),
            () => tx.select({ id: exhibitionObjectsTable.id }).from(exhibitionObjectsTable).where(inArray(exhibitionObjectsTable.artworkId, ids)).limit(1),
            () => tx.select({ id: provenanceEntriesTable.id }).from(provenanceEntriesTable).where(inArray(provenanceEntriesTable.artworkId, ids)).limit(1),
            () => tx.select({ id: artworkDescriptionsTable.artworkId }).from(artworkDescriptionsTable).where(inArray(artworkDescriptionsTable.artworkId, ids)).limit(1),
            () => tx.select({ id: loansTable.id }).from(loansTable).where(inArray(loansTable.artworkId, ids)).limit(1),
            () => tx.select({ id: loanObjectsTable.loanId }).from(loanObjectsTable).where(inArray(loanObjectsTable.artworkId, ids)).limit(1),
            () =>
              tx
                .select({ id: movementsTable.id })
                .from(movementsTable)
                .where(
                  batchInitMovIds.length > 0
                    ? and(inArray(movementsTable.artworkId, ids), notInArray(movementsTable.id, batchInitMovIds))
                    : inArray(movementsTable.artworkId, ids),
                )
                .limit(1),
            () => tx.select({ id: conditionReportsTable.id }).from(conditionReportsTable).where(inArray(conditionReportsTable.artworkId, ids)).limit(1),
            () => tx.select({ id: collectionUsesTable.id }).from(collectionUsesTable).where(inArray(collectionUsesTable.artworkId, ids)).limit(1),
            () =>
              tx
                .select({ id: valuationsTable.id })
                .from(valuationsTable)
                .where(
                  batchInitValIds.length > 0
                    ? and(inArray(valuationsTable.artworkId, ids), notInArray(valuationsTable.id, batchInitValIds))
                    : inArray(valuationsTable.artworkId, ids),
                )
                .limit(1),
            () => tx.select({ id: mediaAssetsTable.id }).from(mediaAssetsTable).where(inArray(mediaAssetsTable.artworkId, ids)).limit(1),
            () => tx.select({ id: documentAssetsTable.id }).from(documentAssetsTable).where(inArray(documentAssetsTable.artworkId, ids)).limit(1),
            () => tx.select({ id: entryExitsTable.id }).from(entryExitsTable).where(inArray(entryExitsTable.artworkId, ids)).limit(1),
            () => tx.select({ id: entryExitObjectsTable.entryExitId }).from(entryExitObjectsTable).where(inArray(entryExitObjectsTable.artworkId, ids)).limit(1),
            () => tx.select({ id: acquisitionsTable.id }).from(acquisitionsTable).where(inArray(acquisitionsTable.artworkId, ids)).limit(1),
            () => tx.select({ id: incidentsTable.id }).from(incidentsTable).where(inArray(incidentsTable.artworkId, ids)).limit(1),
            () => tx.select({ id: conservationTreatmentsTable.id }).from(conservationTreatmentsTable).where(inArray(conservationTreatmentsTable.artworkId, ids)).limit(1),
            () => tx.select({ id: collectionReviewsTable.id }).from(collectionReviewsTable).where(inArray(collectionReviewsTable.artworkId, ids)).limit(1),
            () => tx.select({ id: reproductionRecordsTable.id }).from(reproductionRecordsTable).where(inArray(reproductionRecordsTable.artworkId, ids)).limit(1),
          ];
          for (const runCheck of refChecks) {
            if ((await runCheck()).length > 0) {
              throw Object.assign(
                new Error(`Cannot roll back ${batch.batchCode}: one or more imported artworks already have linked loans, movements, incidents, media/documents, conservation, reviews, uses, or valuations.`),
                { statusCode: 409, code: "ROLLBACK_BLOCKED_DOWNSTREAM_ACTIVITY" },
              );
            }
          }
          // Clean up baseline movement/valuation rows created by this exact batch before soft-deleting the staging artworks
          if (batchInitMovIds.length > 0) {
            await tx.delete(movementsTable).where(inArray(movementsTable.id, batchInitMovIds));
          }
          if (batchInitValIds.length > 0) {
            await tx.delete(valuationsTable).where(inArray(valuationsTable.id, batchInitValIds));
          }
          // K13: Soft-delete imported artworks on rollback (consistent with the rest of the app)
          await nameRightsActor(tx, req, "archived");
          await tx.update(artworksTable).set({ deletedAt: new Date(), updatedAt: new Date() }).where(inArray(artworksTable.id, ids));
        } else if (batch.entityType === "locations") {
          // R6-04 & R7-03: Lock locations in deterministic ID order and verify exact updatedAt with ZERO grace period
          const lockedLocs = await tx
            .select({ id: locationsTable.id, updatedAt: locationsTable.updatedAt })
            .from(locationsTable)
            .where(inArray(locationsTable.id, ids))
            .orderBy(asc(locationsTable.id))
            .for("update");
          for (const loc of lockedLocs) {
            const expectedVersionMs = recordVersions[String(loc.id)];
            const wasEdited =
              expectedVersionMs != null
                ? loc.updatedAt.getTime() !== expectedVersionMs
                : loc.updatedAt.getTime() > committedAtMs;
            if (wasEdited) {
              throw Object.assign(
                new Error(
                  `Cannot roll back ${batch.batchCode}: location #${loc.id} has been modified by staff since import.`,
                ),
                { statusCode: 409, code: "ROLLBACK_BLOCKED_MODIFIED_RECORD" },
              );
            }
          }

          const locRefChecks = [
            () =>
              tx
                .select({ id: artworksTable.id })
                .from(artworksTable)
                .where(and(inArray(artworksTable.currentLocationId, ids), isNull(artworksTable.deletedAt)))
                .limit(1),
            () =>
              tx
                .select({ id: artworksTable.id })
                .from(artworksTable)
                .where(and(inArray(artworksTable.normalLocationId, ids), isNull(artworksTable.deletedAt)))
                .limit(1),
            () => tx.select({ id: movementsTable.id }).from(movementsTable).where(inArray(movementsTable.toLocationId, ids)).limit(1),
            () => tx.select({ id: movementsTable.id }).from(movementsTable).where(inArray(movementsTable.fromLocationId, ids)).limit(1),
            () => tx.select({ id: locationAuditsTable.id }).from(locationAuditsTable).where(inArray(locationAuditsTable.locationId, ids)).limit(1),
          ];
          for (const runCheck of locRefChecks) {
            if ((await runCheck()).length > 0) {
              throw Object.assign(
                new Error(`Cannot roll back ${batch.batchCode}: one or more imported locations are already assigned to artworks, movements, or location audits.`),
                { statusCode: 409, code: "ROLLBACK_BLOCKED_DOWNSTREAM_ACTIVITY" },
              );
            }
          }
          // K13: Soft-delete imported locations on rollback
          await tx.update(locationsTable).set({ deletedAt: new Date(), updatedAt: new Date() }).where(inArray(locationsTable.id, ids));
        } else if (batch.entityType === "valuations") {
          const toDelete = await tx
            .select({ id: valuationsTable.id, artworkId: valuationsTable.artworkId })
            .from(valuationsTable)
            .where(inArray(valuationsTable.id, ids))
            .orderBy(asc(valuationsTable.id))
            .for("update");
          const affectedArtIds = Array.from(new Set(toDelete.map((r) => r.artworkId))).sort((a, b) => a - b);

          // R7-03: Enforce LIFO valuation rollback order across overlapping artworks so an out-of-order reversal can never resurrect a rolled-back value
          if (affectedArtIds.length > 0) {
            const laterValBatches = await tx
              .select({
                id: migrationBatchesTable.id,
                batchCode: migrationBatchesTable.batchCode,
                importedIdsJson: migrationBatchesTable.importedIdsJson,
                createdCount: migrationBatchesTable.createdCount,
              })
              .from(migrationBatchesTable)
              .where(
                and(
                  eq(migrationBatchesTable.entityType, "valuations"),
                  eq(migrationBatchesTable.status, "committed"),
                  gt(migrationBatchesTable.id, batch.id),
                ),
              )
              .orderBy(asc(migrationBatchesTable.id))
              .for("update");
            for (const later of laterValBatches) {
              const laterSnap = parseBatchSnapshotStrict(later.importedIdsJson, later.createdCount);
              const laterArts = Object.keys(laterSnap.preImportValuations ?? {}).map(Number);
              if (laterArts.some((artId) => affectedArtIds.includes(artId))) {
                throw Object.assign(
                  new Error(
                    `Cannot roll back ${batch.batchCode} out of order: roll back newer valuation batch ${later.batchCode} first to preserve baseline valuation integrity.`,
                  ),
                  { statusCode: 409, code: "ROLLBACK_OUT_OF_ORDER" },
                );
              }
            }
            await tx
              .select({ id: artworksTable.id })
              .from(artworksTable)
              .where(inArray(artworksTable.id, affectedArtIds))
              .orderBy(asc(artworksTable.id))
              .for("update");
          }
          await tx.delete(valuationsTable).where(inArray(valuationsTable.id, ids));
          const todayIso = today();
          for (const artId of affectedArtIds) {
            const [latestVal] = await tx
              .select({
                amountAed: valuationsTable.amountAed,
                currency: valuationsTable.currency,
                valuationType: valuationsTable.valuationType,
              })
              .from(valuationsTable)
              .where(and(eq(valuationsTable.artworkId, artId), lte(valuationsTable.valuationDate, todayIso)))
              .orderBy(desc(valuationsTable.valuationDate), desc(valuationsTable.id))
              .limit(1);
            // R6-04 & R8-02: Fail closed if preImportValuations baseline is missing rather than silently zeroing/nulling valuationAed
            if (!latestVal && (!snapshot.preImportValuations || !Object.prototype.hasOwnProperty.call(snapshot.preImportValuations, String(artId)))) {
              throw Object.assign(
                new Error(
                  `Cannot roll back ${batch.batchCode}: pre-import valuation baseline for artwork #${artId} is missing from batch snapshot.`,
                ),
                { statusCode: 409, code: "SNAPSHOT_BASELINE_MISSING" },
              );
            }
            const rawBaseline = snapshot.preImportValuations?.[String(artId)] ?? null;
            const restoredBaseline = rawBaseline == null ? null : normalizeDecimalMoney(String(rawBaseline));
            const hasSavedCurrency = Boolean(
              snapshot.preImportValuationCurrencies &&
                Object.prototype.hasOwnProperty.call(snapshot.preImportValuationCurrencies, String(artId)),
            );
            if (!latestVal && restoredBaseline != null && !hasSavedCurrency) {
              throw Object.assign(
                new Error(
                  `Cannot roll back ${batch.batchCode}: pre-import valuation currency for artwork #${artId} is missing from legacy batch snapshot.`,
                ),
                { statusCode: 409, code: "SNAPSHOT_CURRENCY_MISSING" },
              );
            }
            const restoredCurrency = hasSavedCurrency ? (snapshot.preImportValuationCurrencies![String(artId)] ?? null) : null;
            const projectedAmount = latestVal
              ? (latestVal.valuationType === "valuation_withdrawn" ? null : latestVal.amountAed)
              : restoredBaseline;
            await tx
              .update(artworksTable)
              .set({
                valuationAed: projectedAmount,
                ...(latestVal?.currency || restoredCurrency ? { valuationCurrency: (latestVal?.currency ?? restoredCurrency)! } : {}),
                updatedAt: new Date(),
              })
              .where(eq(artworksTable.id, artId));
          }
        }
      }

      const [updated] = await tx
        .update(migrationBatchesTable)
        .set({
          status: "rolled_back",
          rolledBackBy: actorName,
          rolledBackAt: new Date(),
        })
        .where(eq(migrationBatchesTable.id, id))
        .returning();

      await recordAuditEvent({
        req,
        tx,
        procedure: "Data Migration & Import",
        action: "LEGACY_MIGRATION_ROLLBACK",
        entityType: "migration_batch",
        entityId: id,
        summary: `Rolled back migration batch ${batch.batchCode} (${ids.length} ${batch.entityType} record(s) removed).`,
      });

      return updated!;
    });

    res.json({
      ...rolled,
      createdAt: rolled.createdAt.toISOString(),
      rolledBackAt: rolled.rolledBackAt ? rolled.rolledBackAt.toISOString() : null,
    });
  } catch (err) {
    next(err);
  }
});

export default router;

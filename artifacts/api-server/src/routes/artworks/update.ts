import { classificationTerm } from "../../../../../lib/catalogue-vocabulary.mjs";
import { refuseControlledChanges } from "../../lib/controlled-fields";
import { Router, type IRouter } from "express";
import { formatArtworkRow, locationNames } from "../../lib/artwork-row";
import { and, eq, isNull } from "drizzle-orm";
import { db, artworksTable } from "@workspace/db";
import { UpdateArtworkBody, GetArtworkParams } from "@workspace/api-zod";
import { recordAuditEvent } from "../../lib/audit";
import { isNonNegativeFinite, isSafeHttpOrMediaUrl } from "../../lib/validators";
import { requirePermission } from "../../lib/auth";
import { parseCurrencyCodeOrNull, parseOptionalDecimalMoney, requireCurrencyScale, requireRestatedAmount } from "../../lib/money";
import { lockArtworkRows, recordCatalogueValuationHistory, recordCatalogueValuationWithdrawal, syncArtworkValuationProjection } from "../../lib/valuation-service";
import { catalogueColumns, invalidateReview, mayReview, refuse } from "../../lib/publication-policy";
import { requireRevision } from "../../lib/revision";
import { isPgUniqueViolation } from "./shared";

const router: IRouter = Router();

router.patch("/artworks/:id", requirePermission("canMutateCatalogue"), async (req, res, next) => {
  try {
    const params = GetArtworkParams.safeParse(req.params);
    const parsedBody = UpdateArtworkBody.safeParse(req.body);
    if (!params.success || !parsedBody.success) {
      res.status(400).json({ error: "Invalid update payload." });
      return;
    }

    const [before] = await db
      .select()
      .from(artworksTable)
      .where(and(eq(artworksTable.id, params.data.id), isNull(artworksTable.deletedAt)))
      .limit(1);

    if (!before) {
      res.status(404).json({ error: "Artwork record not found." });
      return;
    }

    // F08 & MCM-072-01: Treat valuationAed, valuationCurrency, and insurancePolicyRef as one protected financial field group
    const rawUpdate = (req.body ?? {}) as Record<string, unknown>;
    if (
      (rawUpdate["valuationAed"] !== undefined ||
        rawUpdate["valuationCurrency"] !== undefined ||
        rawUpdate["insurancePolicyRef"] !== undefined) &&
      !req.operator?.permissions.canViewValuations
    ) {
      res.status(403).json({
        error: "You do not have financial permission to modify valuation, currency, or insurance fields.",
        code: "FORBIDDEN",
      });
      return;
    }
    if (rawUpdate["conditionGrade"] !== undefined && !req.operator?.permissions.canLogCondition) {
      res.status(403).json({
        error: "You do not have condition-checking permission to modify conditionGrade.",
        code: "FORBIDDEN",
      });
      return;
    }
    let normalizedValuationPatch: string | null | undefined = undefined;
    if (parsedBody.data.valuationAed !== undefined) {
      try {
        normalizedValuationPatch = parseOptionalDecimalMoney(parsedBody.data.valuationAed);
      } catch (e) {
        res.status(400).json({
          error: e instanceof Error ? e.message : "Valuation must be a non-negative decimal amount.",
          code: "VALIDATION_ERROR",
        });
        return;
      }
    }
    let normalizedCurrencyPatch: string | undefined = undefined;
    if (parsedBody.data.valuationCurrency !== undefined && parsedBody.data.valuationCurrency !== null && parsedBody.data.valuationCurrency !== "") {
      const parsedCurr = parseCurrencyCodeOrNull(parsedBody.data.valuationCurrency);
      if (!parsedCurr) {
        res.status(400).json({
          error: "valuationCurrency must be a valid ISO 4217 currency code.",
          code: "VALIDATION_ERROR",
        });
        return;
      }
      normalizedCurrencyPatch = parsedCurr;
    }
    if (!isNonNegativeFinite(parsedBody.data.weightKg)) {
      res.status(400).json({
        error: "Weight must be a non-negative number.",
        code: "VALIDATION_ERROR",
      });
      return;
    }
    // A path already on the record (sample data, imports) must not block other edits.
    if (typeof parsedBody.data.imageUrl === "string" && parsedBody.data.imageUrl !== before.imageUrl && !isSafeHttpOrMediaUrl(parsedBody.data.imageUrl)) {
      res.status(400).json({
        error: "Image URL must use http://, https://, or an internal /api/media/ path.",
        code: "INVALID_URL",
      });
      return;
    }

    // F3: Controlled fields change only through their own procedures. A request that
    // would change one is refused below, never accepted and quietly ignored.
    const {
      currentLocationId: _currentLocation,
      accessionNumber: _accessionNumber,
      status: _status,
      legalStatus: _legalStatus,
      inventoryVerified: _inventoryVerified,
      lastInventoryDate: _lastInventoryDate,
      valuationAed: _rawValuation,
      valuationCurrency: _rawValuationCurrency,
      confirmSameAmounts: _confirmation,
      ...restPatch
    } = parsedBody.data;
    if (restPatch.classification !== undefined) restPatch.classification = classificationTerm(restPatch.classification);

    const safePatch: Record<string, unknown> = {
      ...restPatch,
      ...(normalizedValuationPatch !== undefined ? { valuationAed: normalizedValuationPatch } : {}),
      ...(normalizedCurrencyPatch !== undefined ? { valuationCurrency: normalizedCurrencyPatch } : {}),
    };

    const updated = await db.transaction(async (tx) => {
      // MCM-074-03: Lock the artwork row FIRST and read authoritative before-state inside the transaction
      await lockArtworkRows(tx, [params.data.id]);
      const [lockedBefore] = await tx
        .select(catalogueColumns)
        .from(artworksTable)
        .where(and(eq(artworksTable.id, params.data.id), isNull(artworksTable.deletedAt)))
        .limit(1);
      if (!lockedBefore) return null;
      requireRevision(req.body, lockedBefore.revision);
      refuseControlledChanges(parsedBody.data, lockedBefore);

      if(restPatch.isPublished===true){
        if(!mayReview(req.operator?.user.role))refuse('Publication reviewer required.',403,'FORBIDDEN');
        refuse('Use the publication review with supporting evidence.');
      }
      const material=['rightsStatement','rightsHolder','rightsExpiryDate','imageUrl','publicCaption','publicSlug'] as const;
      if(restPatch.isPublished===false||material.some(key=>safePatch[key]!==undefined&&safePatch[key]!==lockedBefore[key])){
        safePatch.isPublished=false;
        await invalidateReview(tx,[lockedBefore.id],req,restPatch.isPublished===false?"unpublished":"record_changed");
      }

      if (normalizedCurrencyPatch !== undefined && normalizedCurrencyPatch !== lockedBefore.valuationCurrency)
        requireRestatedAmount(lockedBefore.valuationAed, normalizedValuationPatch, req.body?.confirmSameAmounts);
      const valuationChanged =
        normalizedValuationPatch !== undefined || normalizedCurrencyPatch !== undefined;

      const [row] = await tx
        .update(artworksTable)
        .set({
          valuationAed:lockedBefore.valuationAed, valuationCurrency:lockedBefore.valuationCurrency,
          ...safePatch,
          updatedAt: new Date(),
        })
        .where(and(eq(artworksTable.id, params.data.id), isNull(artworksTable.deletedAt)))
        .returning();

      if (!row) return null;
      // Throwing rolls the change back. An unchanged earlier value is left alone.
      if (row.valuationAed !== lockedBefore.valuationAed || row.valuationCurrency !== lockedBefore.valuationCurrency)
        requireCurrencyScale(row.valuationAed, row.valuationCurrency);

      // MCM-073-06 & MCM-074-03: Keep valuationsTable history synchronized on BOTH value updates AND explicit null withdrawals
      if (valuationChanged) {
        const beforeVal = lockedBefore.valuationAed ?? null;
        const beforeCurr = lockedBefore.valuationCurrency ?? null;
        const operatorName = req.operator?.user.fullName ?? "Authorized Operator";
        if (row.valuationAed !== null && row.valuationAed !== undefined) {
          if (row.valuationAed !== beforeVal || row.valuationCurrency !== beforeCurr) {
            await recordCatalogueValuationHistory(tx, {
              artworkId: row.id,
              amountAed: row.valuationAed,
              currency: row.valuationCurrency,
              operatorName,
            });
            await syncArtworkValuationProjection(tx, row.id);
          }
        } else if (beforeVal !== null) {
          await recordCatalogueValuationWithdrawal(tx, {
            artworkId: row.id,
            currency: row.valuationCurrency,
            operatorName,
          });
          await syncArtworkValuationProjection(tx, row.id);
        }
      }

      // Record both previous and updated values so earlier catalogue wording is never erased (F3)
      const previousValues: Record<string, unknown> = {};
      for (const key of Object.keys(safePatch)) {
        previousValues[key] = (lockedBefore as Record<string, unknown>)[key] ?? null;
      }

      await recordAuditEvent({
        req,
        tx,
        procedure: "Cataloguing",
        action: "UPDATE",
        entityType: "artwork",
        entityId: row.id,
        summary: `Updated catalogue dossier for ${row.accessionNumber ?? row.objectNumber} (${row.title}).`,
        details: { previousValues, updatedValues: safePatch },
      });

      const [result]=await tx.select(catalogueColumns).from(artworksTable).where(eq(artworksTable.id,row.id));
      return result;
    });

    if (!updated) {
      res.status(404).json({ error: "Artwork record not found." });
      return;
    }

    const locMap = await locationNames([updated.normalLocationId, updated.currentLocationId]);
    res.json(formatArtworkRow(updated, locMap, Boolean(req.operator?.permissions.canViewValuations)));
  } catch (err) {
    if (isPgUniqueViolation(err)) {
      res.status(409).json({
        error: "An artwork with this accession number or public slug already exists.",
        code: "DUPLICATE_CONFLICT",
      });
      return;
    }
    next(err);
  }
});

export default router;

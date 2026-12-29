import { Router, type IRouter } from "express";
import { formatArtworkRow, locationNames } from "../../lib/artwork-row";
import { organisationCurrency } from "../../lib/organisation-currency";
import { generateNextAccessionNumber } from "../../lib/register-number";
import { eq, sql } from "drizzle-orm";
import { db, artworksTable } from "@workspace/db";
import { CreateArtworkBody } from "@workspace/api-zod";
import { recordAuditEvent } from "../../lib/audit";
import { isNonNegativeFinite, isSafeHttpOrMediaUrl } from "../../lib/validators";
import { requirePermission } from "../../lib/auth";
import { parseCurrencyCodeOrNull, parseOptionalDecimalMoney, requireCurrencyScale } from "../../lib/money";
import { recordInitialCatalogueValuation } from "../../lib/valuation-service";
import { mayReview, refuse } from "../../lib/publication-policy";
import { today } from "../../lib/calendar-date";
import { isPgUniqueViolation } from "./shared";

const router: IRouter = Router();

router.post("/artworks", requirePermission("canMutateCatalogue"), async (req, res, next) => {
  try {
    const parsed = CreateArtworkBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid artwork catalogue fields.", code: "VALIDATION_ERROR" });
      return;
    }

    const data = parsed.data;
    const canViewValuations = Boolean(req.operator?.permissions.canViewValuations);
    const hasValuationField = data.valuationAed !== undefined && data.valuationAed !== null;
    const hasValuationCurrencyField =
      data.valuationCurrency !== undefined &&
      data.valuationCurrency !== null &&
      String(data.valuationCurrency).trim().length > 0;
    const hasInsuranceField =
      data.insurancePolicyRef !== undefined &&
      data.insurancePolicyRef !== null &&
      data.insurancePolicyRef.trim().length > 0;
    if ((hasValuationField || hasValuationCurrencyField || hasInsuranceField) && !canViewValuations) {
      res.status(403).json({
        error: "You do not have financial permission to set valuation, currency, or insurance fields.",
        code: "FORBIDDEN",
      });
      return;
    }

    const accessionNumber =
      data.accessionNumber && data.accessionNumber.trim().length >= 2
        ? data.accessionNumber.trim()
        : await generateNextAccessionNumber();

    const [existing] = await db
      .select({ id: artworksTable.id })
      .from(artworksTable)
      .where(eq(artworksTable.accessionNumber, accessionNumber))
      .limit(1);

    if (existing) {
      res.status(400).json({
        error: `Accession number ${accessionNumber} is already registered.`,
        code: "DUPLICATE_ACCESSION",
      });
      return;
    }

    const ALLOWED_LEGAL_STATUS = new Set(["permanent_collection", "loan_in", "temporary_deposit"]);
    const ALLOWED_STATUS = new Set(["in_storage", "on_display", "on_loan_out", "on_loan_in", "in_conservation"]);
    const ALLOWED_NUMBER_TYPE = new Set(["accession", "loan", "entry", "temporary"]);
    const rawBody = (req.body ?? {}) as Record<string, unknown>;
    const legalStatus = data.legalStatus ?? "permanent_collection";
    const status = data.status ?? "in_storage";
    if (!ALLOWED_LEGAL_STATUS.has(legalStatus) || !ALLOWED_STATUS.has(status)) {
      res.status(400).json({
        error: "Invalid legalStatus or status value.",
        code: "VALIDATION_ERROR",
      });
      return;
    }
    let normalizedValuation: string | null = null;
    try {
      normalizedValuation = parseOptionalDecimalMoney(data.valuationAed);
    } catch (e) {
      res.status(400).json({
        error: e instanceof Error ? e.message : "Valuation must be a non-negative decimal amount.",
        code: "VALIDATION_ERROR",
      });
      return;
    }
    let requestedValuationCurrency: string | null = null;
    if (data.valuationCurrency !== undefined && data.valuationCurrency !== null && data.valuationCurrency !== "") {
      requestedValuationCurrency = parseCurrencyCodeOrNull(data.valuationCurrency);
      if (!requestedValuationCurrency) {
        res.status(400).json({
          error: "valuationCurrency must be a valid ISO 4217 currency code.",
          code: "VALIDATION_ERROR",
        });
        return;
      }
    }
    if (!isNonNegativeFinite(data.weightKg)) {
      res.status(400).json({
        error: "Weight must be a non-negative number.",
        code: "VALIDATION_ERROR",
      });
      return;
    }
    if (data.itemCount !== undefined && data.itemCount !== null && (!Number.isInteger(data.itemCount) || data.itemCount < 1)) {
      res.status(400).json({
        error: "Item count must be a positive whole number.",
        code: "VALIDATION_ERROR",
      });
      return;
    }
    if (typeof data.imageUrl === "string" && !isSafeHttpOrMediaUrl(data.imageUrl)) {
      res.status(400).json({
        error: "Image URL must use http://, https://, or an internal /api/media/ path.",
        code: "INVALID_URL",
      });
      return;
    }

    // G5 & G11: Direct accessioning via POST /artworks is blocked unless Super Admin provides an explicit retrospectiveReason.
    // All standard permanent acquisitions must go through POST /api/acquisitions/:id/accession with approval + title evidence.
    const retrospectiveReason =
      typeof data.retrospectiveReason === "string" ? data.retrospectiveReason.trim() : "";
    const requestedNumberType = typeof data.numberType === "string" ? data.numberType.trim() : "";
    // F02: A permanent_collection object cannot be created with a non-accession temporary/loan/entry number
    if (legalStatus === "permanent_collection" && requestedNumberType && requestedNumberType !== "accession") {
      res.status(400).json({
        error: "Permanent collection works cannot be assigned a non-accession (loan, entry, or temporary) number type.",
        code: "INVALID_LEGAL_NUMBER_COMBINATION",
      });
      return;
    }

    const wantsAccession =
      (requestedNumberType === "accession" || (!requestedNumberType && legalStatus === "permanent_collection"));

    if (wantsAccession && !retrospectiveReason) {
      res.status(400).json({
        error:
          "Direct accessioning is disabled. Create an acquisition proposal with approval and proof of title under Governance & Acquisitions, or create a non-accessioned temporary/loan/entry record. Super Admins may perform retrospective backlog accessioning by providing a retrospective reason.",
        code: "ACQUISITION_GATE_REQUIRED",
      });
      return;
    }
    if (wantsAccession && retrospectiveReason && req.operator?.user.role !== "super_admin") {
      res.status(403).json({
        error: "Only Super Admin may perform retrospective direct accessioning.",
        code: "FORBIDDEN",
      });
      return;
    }

    const numberType = wantsAccession
      ? "accession"
      : ALLOWED_NUMBER_TYPE.has(requestedNumberType) && requestedNumberType !== "accession"
        ? requestedNumberType
        : legalStatus === "loan_in"
          ? "loan"
          : legalStatus === "temporary_deposit"
            ? "entry"
            : "temporary";

    const year = new Date().getFullYear();
    const isAccession = numberType === "accession";
    const finalAccessionNumber = isAccession ? accessionNumber : null;
    const seqMap: Record<string, { seq: string; prefix: string }> = {
      loan: { seq: "seq_obj_loan", prefix: `L-${year}-` },
      entry: { seq: "seq_obj_entry", prefix: `E-${year}-` },
      temporary: { seq: "seq_obj_temp", prefix: `T-${year}-` },
    };
    let finalObjectNumber = accessionNumber;
    if (!isAccession) {
      if (typeof data.objectNumber === "string" && data.objectNumber.trim()) {
        finalObjectNumber = data.objectNumber.trim().toUpperCase();
      } else {
        const cfg = seqMap[numberType] ?? seqMap["temporary"]!;
        const seqRes = await db.execute<{ nextval: string }>(sql.raw(`SELECT nextval('${cfg.seq}') AS nextval`));
        const n = Number((seqRes.rows[0] as { nextval?: string } | undefined)?.nextval ?? 1);
        finalObjectNumber = `${cfg.prefix}${n}`;
      }
    }

    // R13-03: Share transactional lock with org_settings and write audit log atomically in the same transaction
    if(data.isPublished){
      if(!mayReview(req.operator?.user.role))refuse('Publication reviewer required.',403,'FORBIDDEN');
      refuse('Save a private record first, then approve publication with evidence.');
    }

    const created = await db.transaction(async (tx) => {
      const effectiveCurrency = await organisationCurrency(tx,requestedValuationCurrency);
      requireCurrencyScale(normalizedValuation, effectiveCurrency);

      const [row] = await tx
        .insert(artworksTable)
        .values({
          accessionNumber: finalAccessionNumber,
          objectNumber: finalObjectNumber,
          numberType,
          collectionType: data.collectionType ?? legalStatus,
          itemCount: data.itemCount ?? 1,
          title: data.title.trim(),
          artistMaker: data.artistMaker.trim(),
          creationDate: data.creationDate ?? null,
          productionPlace: data.productionPlace ?? null,
          periodCulture: data.periodCulture ?? null,
          otherNumbers: data.otherNumbers ?? null,
          classification: data.classification,
          mediumMaterials: data.mediumMaterials,
          dimensions: data.dimensions ?? null,
          weightKg: data.weightKg ?? null,
          inscriptionsMarks: data.inscriptionsMarks ?? null,
          briefDescription: data.briefDescription ?? null,
          curatorialNotes: data.curatorialNotes ?? null,
          provenance: data.provenance ?? null,
          creditLine: data.creditLine ?? null,
          acquisitionMethod: data.acquisitionMethod ?? "purchase",
          acquisitionDate: data.acquisitionDate ?? today(),
          acquisitionSource: data.acquisitionSource ?? null,
          legalStatus,
          status,
          conditionGrade: data.conditionGrade ?? "good",
          normalLocationId: data.normalLocationId ?? null,
          currentLocationId: data.currentLocationId ?? data.normalLocationId ?? null,
          valuationAed: canViewValuations ? normalizedValuation : null,
          valuationCurrency: effectiveCurrency,
          insurancePolicyRef: canViewValuations ? (data.insurancePolicyRef ?? null) : null,
          imageUrl: data.imageUrl ?? null,
          inventoryVerified: data.inventoryVerified ?? false,
          lastInventoryDate: data.inventoryVerified ? today() : null,
          rightsHolder: data.rightsHolder ?? null,
          rightsExpiryDate: data.rightsExpiryDate ?? null,
          salvagePriority: data.salvagePriority ?? "normal",
          isPublished: false,
          publicSlug:
            data.publicSlug ??
            data.title
              .toLowerCase()
              .replace(/[^a-z0-9]+/g, "-")
              .replace(/^-|-$/g, ""),
          rightsStatement: data.rightsStatement ?? null,
          publicCaption: data.publicCaption ?? null,
        })
        .returning();

      if (!row) {
        throw new Error("Failed to create artwork.");
      }

      // MCM-075-02: Bind initial catalogue valuation to valuationsTable atomically inside the creation transaction
      if (canViewValuations && normalizedValuation !== null) {
        await recordInitialCatalogueValuation(tx, {
          artworkId: row.id,
          amountAed: normalizedValuation,
          currency: effectiveCurrency,
          operatorName: req.operator?.user.fullName ?? "Authorized Operator",
        });
      }

      await recordAuditEvent({
        req,
        tx,
        procedure: isAccession ? "Retrospective Accessioning" : "Object Entry",
        action: "CREATE",
        entityType: "artwork",
        entityId: row.id,
        summary: isAccession
          ? `Retrospectively accessioned ${row.accessionNumber} (${row.title}) by ${row.artistMaker}. Reason: ${retrospectiveReason}`
          : `Registered non-accessioned object ${row.objectNumber} (${row.title}) by ${row.artistMaker}.`,
        details: {
          accessionNumber: row.accessionNumber,
          objectNumber: row.objectNumber,
          numberType: row.numberType,
          retrospectiveReason: retrospectiveReason || null,
          classification: row.classification,
          valuationCurrency: row.valuationCurrency,
        },
      });

      return row;
    });

    const locMap = await locationNames([created.normalLocationId, created.currentLocationId]);
    res.status(201).json(formatArtworkRow(created, locMap, Boolean(req.operator?.permissions.canViewValuations)));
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

import { Router, type IRouter } from "express";
import { documentPath, requireLink } from "../../lib/document-policy";
import { organisationCurrency } from "../../lib/organisation-currency";
import { lockArtworkRows, syncArtworkValuationProjection } from "../../lib/valuation-service";
import { db, valuationsTable } from "@workspace/db";
import { CreateValuationBody } from "@workspace/api-zod";
import { recordAuditEvent } from "../../lib/audit";
import { requirePermission } from "../../lib/auth";
import { normalizeDecimalMoney, requireCurrencyScale, parseCurrencyCodeOrNull } from "../../lib/money";
import { isSafeHttpOrMediaUrl } from "../../lib/validators";
import { isCalendarDate, today } from "../../lib/calendar-date";
import { getArtworkLookupMap } from "./shared";

const router: IRouter = Router();

// --- Valuations (UAE AED) ---
// F11 + F10: Require financial permission (canViewValuations) to write valuations & derive current value from latest effective date
router.post("/valuations", requirePermission("canViewValuations"), async (req, res, next) => {
  try {
    const parsed = CreateValuationBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid valuation record fields." });
      return;
    }

    const data = parsed.data;
    await requireLink(req,data.documentUrl,"valuation",data.artworkId);
    let normalizedAmount: string;
    try {
      normalizedAmount = normalizeDecimalMoney(data.amountAed);
    } catch (e) {
      res.status(400).json({
        error: e instanceof Error ? e.message : "Valuation amount must be a non-negative decimal amount.",
        code: "VALIDATION_ERROR",
      });
      return;
    }
    let requestedValuationCurrency: string | null = null;
    if (data.currency !== undefined && data.currency !== null && data.currency !== "") {
      requestedValuationCurrency = parseCurrencyCodeOrNull(data.currency);
      if (!requestedValuationCurrency) {
        res.status(400).json({ error: "Valuation currency must be a valid ISO 4217 currency code.", code: "VALIDATION_ERROR" });
        return;
      }
    }
    if (typeof data.documentUrl === "string" && !documentPath.test(data.documentUrl)&&!isSafeHttpOrMediaUrl(data.documentUrl)) {
      res.status(400).json({
        error: "Document URL must use http://, https://, or an internal /api/media/ path.",
        code: "INVALID_URL",
      });
      return;
    }
    if (!isCalendarDate(data.valuationDate)) {
      res.status(400).json({ error: "Valuation date must be a valid YYYY-MM-DD calendar date.", code: "INVALID_DATE" });
      return;
    }
    if (data.valuationDate > today()) {
      res.status(400).json({ error: "Valuation date cannot be in the future.", code: "FUTURE_DATE_NOT_ALLOWED" });
      return;
    }
    const created = await db.transaction(async (tx) => {
      // MCM-073-06: Lock artwork row FIRST so concurrent valuation writes serialize their latest-valuation projection.
      await lockArtworkRows(tx, [data.artworkId]);

      const effectiveCurrency = await organisationCurrency(tx,requestedValuationCurrency);
      requireCurrencyScale(normalizedAmount, effectiveCurrency);

      const [row] = await tx
        .insert(valuationsTable)
        .values({
          artworkId: data.artworkId,
          valuationType: data.valuationType,
          amountAed: normalizedAmount,
          currency: effectiveCurrency,
          valuerName: data.valuerName.trim(),
          valuerOrganization: data.valuerOrganization ?? null,
          valuationDate: data.valuationDate,
          renewalDueDate: data.renewalDueDate ?? null,
          vatTreatment: data.vatTreatment ?? null,
          notes: data.notes ?? null,
          documentUrl: data.documentUrl ?? null,
          documentFilename: data.documentFilename ?? null,
        })
        .returning();

      await syncArtworkValuationProjection(tx, data.artworkId);

      await recordAuditEvent({
        req,
        tx,
        procedure: "Valuation",
        action: "RECORD_VALUATION",
        entityType: "valuation",
        entityId: row!.id,
        summary: `Recorded ${effectiveCurrency} ${normalizedAmount} (${data.valuationType}, ${data.valuationDate}) valuation for artwork #${data.artworkId}.`,
        actorName: data.valuerName.trim(),
        details: {
          amount: normalizedAmount,
          currency: effectiveCurrency,
          valuationType: data.valuationType,
          valuationDate: data.valuationDate,
        },
      });

      return row!;
    });

    const artMap = await getArtworkLookupMap([data.artworkId]);
    const art = artMap.get(data.artworkId);

    res.status(201).json({
      ...created,
      artworkTitle: art?.title ?? null,
      accessionNumber: art?.accessionNumber ?? null,
      createdAt: created!.createdAt.toISOString(),
    });
  } catch (err) {
    next(err);
  }
});

export default router;

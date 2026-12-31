import { classificationTerm } from "../../../../../lib/catalogue-vocabulary.mjs";
import { organisationCurrency } from "../../lib/organisation-currency";
import crypto from "node:crypto";
import { db, artworksTable, locationsTable, valuationsTable } from "@workspace/db";
import { compareDecimalStrings, currencyScaleError, normalizeDecimalMoney } from "../../lib/money";
import { NORMALIZERS, parseExactDecimalAmount, resolveImportRowCurrency, normalizeIsoDate, parseNumericAmount, type MigrationEntityType } from "../../lib/migration-mapper";
import { ValidationOptions, ValidatedRow } from "./shared";

export async function validateMappedRows(
  entityType: MigrationEntityType,
  rawRows: Array<Record<string, string>>,
  mapping: Record<string, string>,
  queryRunner: Pick<typeof db, "select"> = db,
  opts: ValidationOptions = {},
): Promise<{
  rows: ValidatedRow[];
  baseCurrency: string;
  summary: { total: number; ready: number; warnings: number; duplicates: number; errors: number };
}> {
  const baseCurrency=await organisationCurrency(queryRunner);
  const dateOpts = { dateOrder: opts.dateOrder ?? "DMY", dateSystem: opts.dateSystem ?? 1900 };
  const numOpts = { decimalLocale: opts.decimalLocale ?? "standard", allowAedPrefix: true, baseCurrencyCode: baseCurrency };
  const plainNumOpts = { decimalLocale: opts.decimalLocale ?? "standard", allowAedPrefix: false, baseCurrencyCode: baseCurrency };
  // L9: Use 16 hex chars (64-bit) of SHA-256 for collision-resistant import file tagging
  const fileTag = (opts.fileSha256 ?? "BATCH00000000000").slice(0, 16).toUpperCase();
  const attestLegacyAccession = Boolean(opts.attestLegacyAccession);

  const getVal = (raw: Record<string, string>, fieldKey: string): string => {
    const col = mapping[fieldKey];
    return col ? (raw[col] ?? "").trim() : "";
  };

  // Load lookup caches across ALL rows (including soft-deleted rows) so Postgres UNIQUE constraints never surprise commit
  const existingLocations = await queryRunner
    .select({
      id: locationsTable.id,
      code: locationsTable.code,
      name: locationsTable.name,
      locationType: locationsTable.locationType,
      deletedAt: locationsTable.deletedAt,
    })
    .from(locationsTable);
  const allLocCodes = new Set(existingLocations.map((l) => l.code.toLowerCase()));
  const activeLocByCode = new Map(
    existingLocations.filter((l) => !l.deletedAt).map((l) => [l.code.toLowerCase(), l]),
  );
  // K13: Detect ambiguous duplicate location names instead of silently picking the last one
  const activeLocByName = new Map<string, (typeof existingLocations)[number]>();
  const ambiguousLocNames = new Set<string>();
  for (const loc of existingLocations) {
    if (loc.deletedAt) continue;
    const key = loc.name.toLowerCase();
    if (activeLocByName.has(key)) {
      ambiguousLocNames.add(key);
    } else {
      activeLocByName.set(key, loc);
    }
  }

  const existingArtworks =
    entityType === "artworks" || entityType === "valuations"
      ? await queryRunner
          .select({
            id: artworksTable.id,
            accessionNumber: artworksTable.accessionNumber,
            objectNumber: artworksTable.objectNumber,
            title: artworksTable.title,
            artistMaker: artworksTable.artistMaker,
            creationDate: artworksTable.creationDate,
            deletedAt: artworksTable.deletedAt,
          })
          .from(artworksTable)
      : [];
  const allArtAcc = new Set<string>();
  const allArtObj = new Set<string>();
  const activeArtByAcc = new Map<string, number>();
  const activeArtByObj = new Map<string, number>();
  // L9: Natural-key lookup (title + artist + creationDate) for duplicate warnings on unnumbered rows
  const activeArtBySignature = new Set<string>();
  for (const a of existingArtworks) {
    if (a.accessionNumber) {
      allArtAcc.add(a.accessionNumber.toLowerCase());
      if (!a.deletedAt) activeArtByAcc.set(a.accessionNumber.toLowerCase(), a.id);
    }
    if (a.objectNumber) {
      allArtObj.add(a.objectNumber.toLowerCase());
      if (!a.deletedAt) activeArtByObj.set(a.objectNumber.toLowerCase(), a.id);
    }
    if (!a.deletedAt && a.title && a.artistMaker) {
      activeArtBySignature.add(
        `${a.title.trim().toLowerCase()}|${a.artistMaker.trim().toLowerCase()}|${(a.creationDate ?? "").trim().toLowerCase()}`,
      );
    }
  }

  const existingValuationKeys = new Set<string>();
  if (entityType === "valuations") {
    const existingVals = await queryRunner
      .select({
        artworkId: valuationsTable.artworkId,
        valuationDate: valuationsTable.valuationDate,
        valuationType: valuationsTable.valuationType,
        amountAed: valuationsTable.amountAed,
        currency: valuationsTable.currency,
      })
      .from(valuationsTable);
    for (const v of existingVals) {
      const curr = (v.currency || baseCurrency).toUpperCase();
      existingValuationKeys.add(`${v.artworkId}|${v.valuationDate}|${v.valuationType}|${curr}|${normalizeDecimalMoney(v.amountAed)}`);
    }
  }

  const seenCodesInFile = new Set<string>();
  const seenAccInFile = new Set<string>();
  const seenObjInFile = new Set<string>();
  const seenValInFile = new Set<string>();

  const validated: ValidatedRow[] = [];

  for (let i = 0; i < rawRows.length; i++) {
    const raw = rawRows[i]!;
    const rowIndex = opts.sourceRowNumbers?.[i] ?? i + 2; // Preserve original 1-based workbook/CSV row number (R6-02)
    const errors: string[] = [];
    const warnings: string[] = [];
    let isDuplicate = false;
    let normalized: Record<string, unknown> | undefined;

    if (entityType === "locations") {
      const code = getVal(raw, "code").toUpperCase();
      const name = getVal(raw, "name");
      const building = getVal(raw, "building");
      if (!code) errors.push("Location Code is required.");
      if (!name) errors.push("Location Name is required.");
      if (!building) errors.push("Building / Facility is required.");

      const lt = NORMALIZERS.locationType(getVal(raw, "locationType"));
      if (lt.error) errors.push(lt.error);
      if (lt.warning) warnings.push(lt.warning);

      const temp = parseNumericAmount(getVal(raw, "temperatureTargetC"), plainNumOpts);
      if (temp.error) errors.push(`Temp: ${temp.error}`);
      else if (temp.value != null && (temp.value < -40 || temp.value > 60)) {
        errors.push("Target Temp (C) must be between -40 and 60.");
      }
      const rh = parseNumericAmount(getVal(raw, "humidityTargetPct"), plainNumOpts);
      if (rh.error) errors.push(`Humidity: ${rh.error}`);
      else if (rh.value != null && (rh.value < 0 || rh.value > 100)) {
        errors.push("Target RH (%) must be between 0 and 100.");
      }

      if (code) {
        if (seenCodesInFile.has(code.toLowerCase())) {
          errors.push(`Duplicate location code '${code}' appears multiple times in this file.`);
        } else {
          seenCodesInFile.add(code.toLowerCase());
        }
        if (allLocCodes.has(code.toLowerCase())) {
          isDuplicate = true;
          warnings.push(`Location code '${code}' already exists in database.`);
        }
      }

      if (errors.length === 0) {
        normalized = {
          code,
          name,
          locationType: lt.value!,
          building,
          floor: getVal(raw, "floor") || null,
          room: getVal(raw, "room") || null,
          storageUnit: getVal(raw, "storageUnit") || null,
          temperatureTargetC: temp.value,
          humidityTargetPct: rh.value,
          securityTier: getVal(raw, "securityTier") || "tier_2_restricted",
          notes: getVal(raw, "notes") || null,
        };
      }
    } else if (entityType === "artworks") {
      const accessionNumber = getVal(raw, "accessionNumber") || null;
      const explicitObjNum = getVal(raw, "objectNumber");
      // R6-08: Globally unique per-file generated fallback ID (never collides across batches)
      const objectNumber = explicitObjNum || accessionNumber || `MIG-OBJ-${fileTag}-${rowIndex}`;
      const title = getVal(raw, "title");
      const artistMaker = getVal(raw, "artistMaker");
      const classification = classificationTerm(getVal(raw, "classification")) || "Artwork";
      const mediumMaterials = getVal(raw, "mediumMaterials") || "Unspecified";

      if (!title) errors.push("Title is required.");
      if (!artistMaker) errors.push("Artist / Maker is required.");
      if (!getVal(raw, "classification")) warnings.push("Classification blank; defaulted to 'Artwork'.");
      if (!getVal(raw, "mediumMaterials")) warnings.push("Medium & Materials blank; defaulted to 'Unspecified'.");

      const st = NORMALIZERS.artworkStatus(getVal(raw, "status"));
      if (st.error) errors.push(st.error);
      if (st.warning) warnings.push(st.warning);

      // K7: Require actual counterparty/lender/borrower evidence in Acquisition Source (not arbitrary Provenance)
      if ((st.value === "on_loan_out" || st.value === "on_loan_in") && !getVal(raw, "acquisitionSource")) {
        errors.push(`Status '${st.value}' requires counterparty/lender/borrower evidence in Acquisition Source.`);
      }
      // K7: Reject accession numbers on borrowed or deaccessioned rows
      if (accessionNumber && (st.value === "on_loan_in" || st.value === "deaccessioned")) {
        errors.push(`Status '${st.value}' cannot carry a permanent accession number ('${accessionNumber}').`);
      }

      const cond = NORMALIZERS.conditionGrade(getVal(raw, "conditionGrade"));
      if (cond.error) errors.push(cond.error);
      if (cond.warning) warnings.push(cond.warning);
      if (!getVal(raw, "conditionGrade")) warnings.push("Condition grade blank; recorded as 'unassessed'.");

      const acqDate = normalizeIsoDate(getVal(raw, "acquisitionDate"), dateOpts);
      if (acqDate.error) errors.push(`Acquisition Date: ${acqDate.error}`);
      if (acqDate.warning) warnings.push(acqDate.warning);

      // MCM-073-08: Centralized currency resolution (explicit row -> unambiguous header -> org base)
      const valHeader = mapping["valuationAed"];
      const valRaw = getVal(raw, "valuationAed");
      const rawValCurrency = getVal(raw, "valuationCurrency");
      const currRes = resolveImportRowCurrency({
        rowCurrencyRaw: rawValCurrency,
        headerLabel: valHeader,
        baseCurrency,
        fieldLabel: "Valuation",
      });
      if ((rawValCurrency || valRaw) && currRes.error) errors.push(currRes.error);
      const resolvedValCurrency = currRes.currency;
      const valAed = parseExactDecimalAmount(valRaw, {
        ...numOpts,
        baseCurrencyCode: resolvedValCurrency,
        headerExplicitCurrency: currRes.explicitCurrency,
      });
      if (valAed.error) errors.push(`Valuation (${resolvedValCurrency}): ${valAed.error}`);
      const valScale = valAed.value != null && resolvedValCurrency ? currencyScaleError(normalizeDecimalMoney(valAed.value), resolvedValCurrency) : null;
      if (valScale) errors.push(valScale);

      const weight = parseNumericAmount(getVal(raw, "weightKg"), plainNumOpts);
      if (weight.error) errors.push(`Weight (kg): ${weight.error}`);
      else if (weight.value != null && weight.value < 0) errors.push("Weight (kg) cannot be negative.");

      let resolvedLocationId: number | null = null;
      const locRef = getVal(raw, "locationCode");
      if (locRef) {
        const locKey = locRef.toLowerCase();
        const byCode = activeLocByCode.get(locKey);
        if (!byCode && ambiguousLocNames.has(locKey)) {
          // K13: Treat ambiguous duplicate location name as a blocking validation error
          errors.push(`Location name '${locRef}' matches multiple active locations. Specify the unique location code instead.`);
        } else {
          const matchedLoc = byCode ?? activeLocByName.get(locKey) ?? null;
          if (!matchedLoc) {
            warnings.push(`Location '${locRef}' not found; artwork will import unassigned (import Locations first to auto-link).`);
          } else if (matchedLoc.locationType === "external_loan" && st.value !== "on_loan_out") {
            warnings.push(`Location '${locRef}' is an external loan site and cannot hold an '${st.value}' work; imported unassigned.`);
          } else {
            resolvedLocationId = matchedLoc.id;
          }
        }
      }

      if (accessionNumber) {
        if (seenAccInFile.has(accessionNumber.toLowerCase())) {
          errors.push(`Duplicate accession number '${accessionNumber}' appears multiple times in this file.`);
        } else {
          seenAccInFile.add(accessionNumber.toLowerCase());
        }
        if (allArtAcc.has(accessionNumber.toLowerCase())) {
          isDuplicate = true;
          warnings.push(`Accession number '${accessionNumber}' already exists in database.`);
        }
        if (!attestLegacyAccession) {
          warnings.push("Accession number staged as unconfirmed legacy custody until registrar attests legal ownership.");
        }
      }
      if (seenObjInFile.has(objectNumber.toLowerCase())) {
        errors.push(`Duplicate object number '${objectNumber}' appears multiple times in this file.`);
      } else {
        seenObjInFile.add(objectNumber.toLowerCase());
      }
      if (!isDuplicate && allArtObj.has(objectNumber.toLowerCase())) {
        isDuplicate = true;
        warnings.push(`Object number '${objectNumber}' already exists in database.`);
      }

      // L9: 64-bit content-derived tag for unnumbered rows + warn on (title, artist, creationDate) match
      const contentTag64 = crypto
        .createHash("sha256")
        .update(`${title.toLowerCase()}|${artistMaker.toLowerCase()}|${(getVal(raw, "creationDate") || "").toLowerCase()}|${rowIndex}`)
        .digest("hex")
        .slice(0, 16)
        .toUpperCase();
      if (!accessionNumber && !explicitObjNum && title && artistMaker) {
        const sigKey = `${title.toLowerCase()}|${artistMaker.toLowerCase()}|${(getVal(raw, "creationDate") || "").toLowerCase()}`;
        if (activeArtBySignature.has(sigKey)) {
          warnings.push(`Possible duplicate: an active artwork with title '${title}', artist '${artistMaker}', and the same creation date already exists.`);
        }
      }

      // K7: Map statuses & numberType strictly to canonical app values (never temporary_custody or numberType="object")
      const isLoanIn = st.value === "on_loan_in";
      const isDeaccessioned = st.value === "deaccessioned";
      const isAttestedPermanent = Boolean(accessionNumber && attestLegacyAccession && !isLoanIn && !isDeaccessioned);
      const effectiveAccessionNumber = isAttestedPermanent ? accessionNumber : null;
      const effectiveObjectNumber = isAttestedPermanent
        ? objectNumber
        : explicitObjNum || accessionNumber || `${isLoanIn ? "L" : "T"}-MIG-${contentTag64}`;
      const effectiveNumberType = isAttestedPermanent ? "accession" : isLoanIn ? "loan" : "temporary";
      const effectiveCollectionType = isAttestedPermanent
        ? "permanent_collection"
        : isLoanIn
          ? "loan_in"
          : isDeaccessioned
            ? "archive"
            : "temporary_deposit";
      const effectiveLegalStatus = isAttestedPermanent
        ? "permanent_collection"
        : isLoanIn
          ? "loan_in"
          : isDeaccessioned
            ? "deaccessioned"
            : "temporary_deposit";

      if (errors.length === 0) {
        normalized = {
          accessionNumber: effectiveAccessionNumber,
          objectNumber: effectiveObjectNumber,
          numberType: effectiveNumberType,
          collectionType: effectiveCollectionType,
          legalStatus: effectiveLegalStatus,
          title,
          artistMaker,
          classification,
          mediumMaterials,
          creationDate: getVal(raw, "creationDate") || null,
          productionPlace: getVal(raw, "productionPlace") || null,
          periodCulture: getVal(raw, "periodCulture") || null,
          dimensions: getVal(raw, "dimensions") || null,
          weightKg: weight.value,
          provenance: getVal(raw, "provenance") || null,
          creditLine: getVal(raw, "creditLine") || null,
          acquisitionMethod: getVal(raw, "acquisitionMethod") || null,
          acquisitionDate: acqDate.value,
          acquisitionSource: getVal(raw, "acquisitionSource") || null,
          status: st.value!,
          conditionGrade: cond.value!,
          currentLocationId: resolvedLocationId,
          normalLocationId: resolvedLocationId,
          valuationAed: valAed.value,
          valuationCurrency: resolvedValCurrency,
          insurancePolicyRef: getVal(raw, "insurancePolicyRef") || null,
          briefDescription: getVal(raw, "briefDescription") || null,
          rightsStatement: getVal(raw, "rightsStatement") || null,
          inventoryVerified: false,
          isPublished: false,
        };
      }
    } else if (entityType === "valuations") {
      const ref = getVal(raw, "accessionNumber");
      const valuerName = getVal(raw, "valuerName");
      // MCM-073-08: Centralized currency resolution (explicit row -> unambiguous header -> org base)
      const amtHeader = mapping["amountAed"];
      const amtRaw = getVal(raw, "amountAed");
      const rawRowCurrency = getVal(raw, "currency");
      const rowCurrRes = resolveImportRowCurrency({
        rowCurrencyRaw: rawRowCurrency,
        headerLabel: amtHeader,
        baseCurrency,
        fieldLabel: "Amount",
      });
      if ((rawRowCurrency || amtRaw) && rowCurrRes.error) errors.push(rowCurrRes.error);
      const resolvedRowCurrency = rowCurrRes.currency;
      const amount = parseExactDecimalAmount(amtRaw, {
        ...numOpts,
        baseCurrencyCode: resolvedRowCurrency,
        headerExplicitCurrency: rowCurrRes.explicitCurrency,
      });
      const valDate = normalizeIsoDate(getVal(raw, "valuationDate"), dateOpts);
      const renewalDate = normalizeIsoDate(getVal(raw, "renewalDueDate"), dateOpts);
      const vType = NORMALIZERS.valuationType(getVal(raw, "valuationType"));

      if (!ref) errors.push("Artwork Accession / Object No. is required.");
      const artworkId = ref ? (activeArtByAcc.get(ref.toLowerCase()) ?? activeArtByObj.get(ref.toLowerCase()) ?? null) : null;
      if (ref && !artworkId) errors.push(`Artwork '${ref}' not found in database (import Artworks first).`);
      if (!valuerName) errors.push("Valuer / Appraiser Name is required.");
      if (amount.error || amount.value == null || compareDecimalStrings(amount.value, "0") <= 0) {
        errors.push(amount.error ?? `Amount (${resolvedRowCurrency}) must be a positive decimal amount.`);
      }
      if (valDate.error || !valDate.value) errors.push(valDate.error ?? "Valuation Date is required.");
      if (valDate.warning) warnings.push(valDate.warning);
      if (renewalDate.error) errors.push(`Renewal Due Date: ${renewalDate.error}`);
      if (renewalDate.warning) warnings.push(renewalDate.warning);
      if (valDate.value && renewalDate.value && renewalDate.value < valDate.value) {
        errors.push("Renewal Due Date cannot precede Valuation Date.");
      }
      if (vType.error) errors.push(vType.error);
      if (vType.warning) warnings.push(vType.warning);

      // R6-08 & MCM-072-02: Currency-aware, exact-decimal natural-key duplicate detection for valuations
      if (artworkId && valDate.value && vType.value && amount.value != null) {
        const canonicalAmt = normalizeDecimalMoney(amount.value);
        const natKey = `${artworkId}|${valDate.value}|${vType.value}|${resolvedRowCurrency}|${canonicalAmt}`;
        if (seenValInFile.has(natKey)) {
          errors.push(`Duplicate valuation entry for '${ref}' on ${valDate.value} (${vType.value}, ${resolvedRowCurrency} ${canonicalAmt}) appears multiple times in this file.`);
        } else {
          seenValInFile.add(natKey);
        }
        if (existingValuationKeys.has(natKey)) {
          isDuplicate = true;
          warnings.push(`Identical valuation for '${ref}' on ${valDate.value} (${vType.value}, ${resolvedRowCurrency} ${canonicalAmt}) already exists in database.`);
        }
      }

      const scale = amount.value != null && resolvedRowCurrency ? currencyScaleError(normalizeDecimalMoney(amount.value), resolvedRowCurrency) : null;
      if (scale) errors.push(scale);
      if (errors.length === 0 && artworkId) {
        normalized = {
          artworkId,
          valuationType: vType.value!,
          amountAed: amount.value!,
          currency: resolvedRowCurrency,
          valuerName,
          valuerOrganization: getVal(raw, "valuerOrganization") || null,
          valuationDate: valDate.value!,
          renewalDueDate: renewalDate.value,
          // R6-02: Do not fabricate a UAE tax conclusion when source VAT treatment is blank
          vatTreatment: getVal(raw, "vatTreatment") || null,
          notes: getVal(raw, "notes") || null,
        };
      }
    }

    const status: ValidatedRow["status"] =
      errors.length > 0 ? "error" : isDuplicate ? "duplicate" : warnings.length > 0 ? "warning" : "ready";
    validated.push({ rowIndex, status, errors, warnings, raw, normalized });
  }

  return {
    rows: validated,
    baseCurrency,
    summary: {
      total: validated.length,
      ready: validated.filter((r) => r.status === "ready").length,
      warnings: validated.filter((r) => r.status === "warning").length,
      duplicates: validated.filter((r) => r.status === "duplicate").length,
      errors: validated.filter((r) => r.status === "error").length,
    },
  };
}

import { inputIssue } from "../../lib/input-issue";
import { Router, type IRouter } from "express";
import { report, settle, unsettled, type Actor } from "../../lib/import-operations";
import crypto from "node:crypto";
import { type NextFunction, type Request, type Response } from "express";
import { desc } from "drizzle-orm";
import { z } from "@workspace/api-zod";
import { db, migrationBatchesTable } from "@workspace/db";
import { parseSpreadsheetBuffer, toCsvString } from "../../lib/spreadsheet-parser";
import { ENTITY_FIELDS, suggestColumnMapping } from "../../lib/migration-mapper";
import { uploadJsonBody, entitySchema, sourceSystemSchema, duplicatePolicySchema, dateOrderSchema, decimalLocaleSchema, computeValidationToken, requireMigrationPrecheck, requireMigrationRole } from "./shared";
import { validateMappedRows } from "./validate-rows";

const router: IRouter = Router();

// 1. Download official CSV template for an entity type
router.get("/migrations/templates/:entityType", (req, res) => {
  const parsed = entitySchema.safeParse(req.params["entityType"]);
  if (!parsed.success) {
    res.status(400).json({ error: "Entity type must be locations, artworks, or valuations." });
    return;
  }
  if (!requireMigrationRole(req, res, parsed.data)) return;

  const fields = ENTITY_FIELDS[parsed.data];
  const csv = toCsvString(
    fields.map((f) => f.label),
    [fields.map((f) => f.example)],
  );
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="mondoir-import-template-${parsed.data}.csv"`);
  res.setHeader("Cache-Control", "no-store");
  res.send(csv);
});

// 2. List migration batch history
router.get("/migrations/batches", async (req, res, next) => {
  try {
    if (!requireMigrationRole(req, res)) return;
    const rows = await db
      .select()
      .from(migrationBatchesTable)
      .orderBy(desc(migrationBatchesTable.createdAt))
      .limit(100);
    res.json(
      rows.map((r) => ({
        ...r,
        createdAt: r.createdAt.toISOString(),
        rolledBackAt: r.rolledBackAt ? r.rolledBackAt.toISOString() : null,
      })),
    );
  } catch (err) {
    next(err);
  }
});

// 3. Parse uploaded CSV/XLSX and suggest column mapping
router.post("/migrations/parse", requireMigrationPrecheck, uploadJsonBody, (req, res) => {
  try {
    const body = z
      .object({
        entityType: entitySchema,
        sourceSystem: sourceSystemSchema.default("generic_spreadsheet"),
        filename: z.string().trim().min(1).max(200),
        dataBase64: z.string().min(4),
        sheetName: z.string().trim().max(120).optional(),
      })
      .safeParse(req.body);
    if (!body.success) {
      res.status(400).json({ error: inputIssue(body.error, "Invalid upload payload."), code: "VALIDATION_ERROR" });
      return;
    }
    if (!requireMigrationRole(req, res, body.data.entityType)) return;

    const buf = Buffer.from(body.data.dataBase64, "base64");
    const sha256 = crypto.createHash("sha256").update(buf).digest("hex");
    const parsed = parseSpreadsheetBuffer(buf, body.data.filename, { sheetName: body.data.sheetName });
    const suggestedMapping = suggestColumnMapping(body.data.entityType, parsed.headers);

    res.json({
      filename: body.data.filename,
      format: parsed.format,
      sha256,
      headers: parsed.headers,
      totalRows: parsed.rows.length,
      previewRows: parsed.rows.slice(0, 10),
      suggestedMapping,
      fields: ENTITY_FIELDS[body.data.entityType],
      sheetName: parsed.sheetName ?? null,
      availableSheets: parsed.availableSheets ?? [],
      dateSystem: parsed.dateSystem ?? 1900,
    });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : "Could not parse spreadsheet." });
  }
});

// 4. Dry-run validation (zero database writes)
router.post("/migrations/validate", requireMigrationPrecheck, uploadJsonBody, async (req, res, next) => {
  try {
    const body = z
      .object({
        entityType: entitySchema,
        filename: z.string().trim().min(1).max(200),
        dataBase64: z.string().min(4),
        mapping: z.record(z.string(), z.string()),
        duplicatePolicy: duplicatePolicySchema.default("fail"),
        dateOrder: dateOrderSchema,
        decimalLocale: decimalLocaleSchema,
        attestLegacyAccession: z.boolean().default(false),
        attestationReason: z.string().trim().max(500).optional(),
        sheetName: z.string().trim().max(120).optional(),
      })
      .safeParse(req.body);
    if (!body.success) {
      res.status(400).json({ error: inputIssue(body.error, "Invalid validation payload."), code: "VALIDATION_ERROR" });
      return;
    }
    if (
      !requireMigrationRole(
        req,
        res,
        body.data.entityType,
        body.data.attestLegacyAccession,
        body.data.attestationReason,
      )
    )
      return;

    const buf = Buffer.from(body.data.dataBase64, "base64");
    const sha256 = crypto.createHash("sha256").update(buf).digest("hex");
    const parsed = parseSpreadsheetBuffer(buf, body.data.filename, { sheetName: body.data.sheetName });
    const result = await validateMappedRows(body.data.entityType, parsed.rows, body.data.mapping, db, {
      sourceRowNumbers: parsed.sourceRowNumbers,
      fileSha256: sha256,
      dateSystem: parsed.dateSystem,
      dateOrder: body.data.dateOrder,
      decimalLocale: body.data.decimalLocale,
      attestLegacyAccession: body.data.attestLegacyAccession,
    });

    const previewBaseCurrency = result.baseCurrency;
    const blockingDuplicates = body.data.duplicatePolicy === "fail" ? result.summary.duplicates : 0;
    const canCommit = result.summary.errors === 0 && blockingDuplicates === 0 && result.summary.total > 0;
    const validationToken = computeValidationToken({
      sha256,
      entityType: body.data.entityType,
      mapping: body.data.mapping,
      duplicatePolicy: body.data.duplicatePolicy,
      dateOrder: body.data.dateOrder,
      decimalLocale: body.data.decimalLocale,
      attestLegacyAccession: body.data.attestLegacyAccession,
      sheetName: body.data.sheetName ?? parsed.sheetName,
      baseCurrency: previewBaseCurrency,
    });

    // R6-07: Include warning rows as well as errors/duplicates in downloadable reconciliation CSV
    const issueRows = result.rows.filter(
      (r) => r.status === "error" || r.status === "warning" || r.status === "duplicate",
    );
    const errorCsv =
      issueRows.length > 0
        ? toCsvString(
            ["Row #", "Status", "Issues", ...parsed.headers],
            issueRows.map((r) => [
              r.rowIndex,
              r.status,
              [...r.errors, ...r.warnings].join(" | "),
              ...parsed.headers.map((h) => r.raw[h] ?? ""),
            ]),
          )
        : null;

    res.json({
      sha256,
      validationToken,
      canCommit,
      summary: result.summary,
      // R6-07: Include normalized values so operators can inspect exact transformations before commit
      rows: result.rows.slice(0, 200),
      totalRowCount: result.rows.length,
      errorCsv,
    });
  } catch (err) {
    next(err);
  }
});

// 5. Atomic transactional commit + migration batch record + audit log
// What became of an import: see lib/import-operations.ts. Each person sees their own.
function operationRoute(work: (id: string, actor: Actor) => Promise<unknown>) {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      const id = z.string().uuid().safeParse(req.params["id"]);
      if (!id.success) {
        res.status(400).json({ error: "Not an import reference." });
        return;
      }
      res.json(await work(id.data, req.operator!.user));
    } catch (err) {
      next(err);
    }
  };
}

router.get("/migrations/operations", requireMigrationPrecheck, async (req, res, next) => {
  try {
    res.json({ operations: await unsettled(req.operator!.user) });
  } catch (err) {
    next(err);
  }
});

router.get("/migrations/operations/:id", requireMigrationPrecheck, operationRoute(report));

router.post("/migrations/operations/:id/settle", requireMigrationPrecheck, operationRoute(settle));

export default router;

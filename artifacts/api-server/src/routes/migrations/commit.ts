import { inputIssue } from "../../lib/input-issue";
import { Router, type IRouter } from "express";
import { batchOf, claim, claimed, committed, failed, intentOf, ImportRefused } from "../../lib/import-operations";
import { organisationCurrency } from "../../lib/organisation-currency";
import crypto from "node:crypto";
import { asc, inArray, sql } from "drizzle-orm";
import { z } from "@workspace/api-zod";
import { db, artworksTable, locationsTable, valuationsTable, movementsTable, migrationBatchesTable } from "@workspace/db";
import { recordAuditEvent } from "../../lib/audit";
import { lockArtworkRows, syncArtworkValuationProjection } from "../../lib/valuation-service";
import { compareDecimalStrings, normalizeDecimalMoney } from "../../lib/money";
import { parseSpreadsheetBuffer } from "../../lib/spreadsheet-parser";
import { today } from "../../lib/calendar-date";
import { uploadJsonBody, entitySchema, sourceSystemSchema, duplicatePolicySchema, dateOrderSchema, decimalLocaleSchema, BatchSnapshotEnvelope, computeValidationToken, requireMigrationPrecheck, requireMigrationRole } from "./shared";
import { validateMappedRows } from "./validate-rows";

const router: IRouter = Router();

router.post("/migrations/commit", requireMigrationPrecheck, uploadJsonBody, async (req, res, next) => {
  try {
    const body = z
      .object({
        entityType: entitySchema,
        sourceSystem: sourceSystemSchema.default("generic_spreadsheet"),
        filename: z.string().trim().min(1).max(200),
        dataBase64: z.string().min(4),
        mapping: z.record(z.string(), z.string()),
        duplicatePolicy: duplicatePolicySchema.default("fail"),
        dateOrder: dateOrderSchema,
        decimalLocale: decimalLocaleSchema,
        attestLegacyAccession: z.boolean().default(false),
        attestationReason: z.string().trim().max(500).optional(),
        sheetName: z.string().trim().max(120).optional(),
        validationToken: z.string().trim().min(16).max(128),
        notes: z.string().trim().max(500).optional(),
        operationId: z.string().uuid(),
      })
      .safeParse(req.body);
    if (!body.success) {
      res.status(400).json({ error: inputIssue(body.error, "Invalid commit payload (validationToken from dry-run validation is required)."), code: "VALIDATION_ERROR" });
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

    const actorName = req.operator?.user.fullName ?? "Registrar";
    const actorId = req.operator!.user.id;
    const { operationId, dataBase64: _, ...intent } = body.data;
    const fingerprint = intentOf({ ...intent, sha256 });
    const actor = req.operator!.user;
    const operation = await claim(operationId, actor, body.data.filename, fingerprint);
    if (operation.state === "committed") {
      const done = await batchOf(db, operationId);
      if (!done) throw new ImportRefused("That import is no longer in this collection.", "OPERATION_CLOSED");
      res.status(201).json({ ...done, createdAt: done.createdAt.toISOString(), rolledBackAt: done.rolledBackAt?.toISOString() ?? null });
      return;
    }

    const imported = await db.transaction(async (tx) => {
      // Serialize concurrent migration commits so uniqueness validation and insert are atomic (no TOCTOU race)
      await tx.execute(sql.raw("SELECT pg_advisory_xact_lock(8842201)"));
      // It may have been stopped, or finished by the same request, while waiting.
      const current = await claimed(tx, operationId, actor, fingerprint);
      if (current.state === "committed") return (await batchOf(tx, operationId))!;
      // R14-02: Acquire shared org_settings row lock BEFORE reading currency or validating, so PATCH /settings cannot race
      const lockedBaseCurrency=await organisationCurrency(tx);

      // R6-07, R7-05 & R14-02: Verify hash-bound dry-run validationToken INCLUDING locked baseCurrency
      const expectedToken = computeValidationToken({
        sha256,
        entityType: body.data.entityType,
        mapping: body.data.mapping,
        duplicatePolicy: body.data.duplicatePolicy,
        dateOrder: body.data.dateOrder,
        decimalLocale: body.data.decimalLocale,
        attestLegacyAccession: body.data.attestLegacyAccession,
        sheetName: body.data.sheetName ?? parsed.sheetName,
        baseCurrency: lockedBaseCurrency,
      });
      if (body.data.validationToken !== expectedToken) {
        throw Object.assign(
          new Error("Dry-run validation token does not match the current file, mapping, options, or institution currency. Re-run validation before committing."),
          { statusCode: 409, code: "STALE_VALIDATION_TOKEN" },
        );
      }

      const result = await validateMappedRows(body.data.entityType, parsed.rows, body.data.mapping, tx, {
        sourceRowNumbers: parsed.sourceRowNumbers,
        fileSha256: sha256,
        dateSystem: parsed.dateSystem,
        dateOrder: body.data.dateOrder,
        decimalLocale: body.data.decimalLocale,
        attestLegacyAccession: body.data.attestLegacyAccession,
      });

      if (result.summary.total === 0) {
        throw Object.assign(new Error("Spreadsheet contains zero data rows."), { statusCode: 400, code: "EMPTY_IMPORT" });
      }
      if (result.summary.errors > 0) {
        throw Object.assign(
          new Error(`Import aborted: ${result.summary.errors} row(s) have blocking validation errors. Resolve them before committing.`),
          { statusCode: 400, code: "IMPORT_VALIDATION_FAILED" },
        );
      }
      if (body.data.duplicatePolicy === "fail" && result.summary.duplicates > 0) {
        throw Object.assign(
          new Error(`Import aborted: ${result.summary.duplicates} duplicate record(s) already exist in the database. Switch duplicate policy to 'skip' or remove duplicates.`),
          { statusCode: 409, code: "IMPORT_DUPLICATES_FOUND" },
        );
      }

      const year = new Date().getFullYear();
      await tx.execute(sql.raw("CREATE SEQUENCE IF NOT EXISTS seq_migration_batch START 1"));
      const seqRes = await tx.execute<{ nextval: string }>(sql.raw("SELECT nextval('seq_migration_batch') AS nextval"));
      const seqNum = Number((seqRes.rows[0] as { nextval?: string } | undefined)?.nextval ?? 1);
      const batchCode = `MIG-${year}-${String(seqNum).padStart(4, "0")}`;

      const createdIds: number[] = [];
      const initialMovementIds: number[] = [];
      const initialValuationIds: number[] = [];
      const recordVersions: Record<string, number> = {};
      const affectedValuationArtworkIds = new Set<number>();
      const preImportValuations: Record<string, string | null> = {};
      const preImportValuationCurrencies: Record<string, string | null> = {};
      let skippedCount = 0;

      // R6-04: Snapshot exact pre-import valuationAed baseline before inserting valuation rows (deterministic lock order)
      if (body.data.entityType === "valuations") {
        const targetArtIds = Array.from(
          new Set(
            result.rows
              .filter((r) => r.status !== "duplicate" && r.normalized)
              .map((r) => (r.normalized as { artworkId: number }).artworkId),
          ),
        ).sort((a, b) => a - b);
        if (targetArtIds.length > 0) {
          const existingArts = await tx
            .select({ id: artworksTable.id, valuationAed: artworksTable.valuationAed, valuationCurrency: artworksTable.valuationCurrency })
            .from(artworksTable)
            .where(inArray(artworksTable.id, targetArtIds))
            .orderBy(asc(artworksTable.id))
            .for("update");
          for (const a of existingArts) {
            preImportValuations[String(a.id)] = a.valuationAed == null ? null : normalizeDecimalMoney(a.valuationAed);
            preImportValuationCurrencies[String(a.id)] = a.valuationCurrency ?? null;
          }
        }
      }

      for (const row of result.rows) {
        if (row.status === "duplicate") {
          skippedCount += 1;
          continue;
        }
        if (!row.normalized) continue;

        if (body.data.entityType === "locations") {
          const [ins] = await tx
            .insert(locationsTable)
            .values(row.normalized as typeof locationsTable.$inferInsert)
            .returning({ id: locationsTable.id, updatedAt: locationsTable.updatedAt });
          createdIds.push(ins!.id);
          recordVersions[String(ins!.id)] = ins!.updatedAt.getTime();
        } else if (body.data.entityType === "artworks") {
          const artVals = row.normalized as typeof artworksTable.$inferInsert;
          const [ins] = await tx
            .insert(artworksTable)
            .values(artVals)
            .returning({ id: artworksTable.id, updatedAt: artworksTable.updatedAt });
          const artId = ins!.id;
          createdIds.push(artId);
          recordVersions[String(artId)] = ins!.updatedAt.getTime();

          // K13: Write initial movement record when placed in a location, initial valuation when valued,
          // and per-record activity log entry referencing batchCode & source row.
          const todayIso = today();
          if (artVals.currentLocationId) {
            const [mIns] = await tx
              .insert(movementsTable)
              .values({
                artworkId: artId,
                fromLocationId: null,
                toLocationId: artVals.currentLocationId,
                movedAt: todayIso,
                reason: `Initial placement from migration batch ${batchCode} (row ${row.rowIndex})`,
                handlerName: actorName,
                authorizedBy: actorName,
                notes: `Imported from ${body.data.filename}`,
              })
              .returning({ id: movementsTable.id });
            if (mIns) initialMovementIds.push(mIns.id);
          }
          if (artVals.valuationAed != null && compareDecimalStrings(artVals.valuationAed, "0") > 0) {
            const [vIns] = await tx
              .insert(valuationsTable)
              .values({
                artworkId: artId,
                valuationType: "acquisition",
                amountAed: normalizeDecimalMoney(artVals.valuationAed),
                currency: artVals.valuationCurrency || lockedBaseCurrency,
                valuerName: `Legacy Migration (${batchCode})`,
                valuationDate: artVals.acquisitionDate || todayIso,
                notes: `Imported baseline valuation from ${body.data.filename} (row ${row.rowIndex})`,
              })
              .returning({ id: valuationsTable.id });
            if (vIns) initialValuationIds.push(vIns.id);
          }
          await recordAuditEvent({
            req,
            tx,
            procedure: artVals.accessionNumber ? "Acquisition & Accessioning" : "Data Migration & Import",
            action: artVals.accessionNumber ? "MIGRATION_ATTESTED_ACCESSION" : "MIGRATION_IMPORT_ARTWORK",
            entityType: "artwork",
            entityId: artId,
            summary: `Imported artwork #${artId} (${artVals.accessionNumber ?? artVals.objectNumber}) via ${batchCode} row ${row.rowIndex}${body.data.attestationReason ? ` [Attestation: ${body.data.attestationReason}]` : ""}.`,
          });
        } else if (body.data.entityType === "valuations") {
          const vals = row.normalized as typeof valuationsTable.$inferInsert;
          const [ins] = await tx
            .insert(valuationsTable)
            .values(vals)
            .returning({ id: valuationsTable.id });
          createdIds.push(ins!.id);
          affectedValuationArtworkIds.add(vals.artworkId);
        }
      }

      // K12: Advance object-number sequences past any imported L/E/T-YYYY-N numbers so manual creates never collide with 409
      if (body.data.entityType === "artworks" && createdIds.length > 0) {
        for (const [seqName, prefix] of [
          ["seq_obj_loan", "L"],
          ["seq_obj_entry", "E"],
          ["seq_obj_temp", "T"],
        ] as const) {
          await tx.execute(
            sql.raw(
              `DO $$ DECLARE v_max BIGINT; BEGIN ` +
                `SELECT MAX(CAST(SUBSTRING(object_number FROM '${prefix}-[0-9]{4}-([0-9]+)$') AS BIGINT)) INTO v_max ` +
                `FROM artworks WHERE object_number ~ '^${prefix}-[0-9]{4}-[0-9]+$'; ` +
                `IF v_max IS NOT NULL AND v_max > 0 THEN ` +
                `  PERFORM setval('${seqName}', GREATEST(v_max, (SELECT last_value FROM ${seqName})), true); ` +
                `END IF; END $$;`,
            ),
          );
        }
      }

      // MCM-073-06: Deterministically lock affected artwork rows and synchronize via centralized valuation-service
      if (affectedValuationArtworkIds.size > 0) {
        const sortedArtIds = Array.from(affectedValuationArtworkIds).sort((a, b) => a - b);
        await lockArtworkRows(tx, sortedArtIds);
        for (const artId of sortedArtIds) {
          await syncArtworkValuationProjection(tx, artId);
        }
      }

      const snapshotEnvelope: BatchSnapshotEnvelope = {
        ids: createdIds,
        committedAtMs: Date.now(),
        recordVersions,
        validationToken: expectedToken,
        ...(initialMovementIds.length > 0 ? { initialMovementIds } : {}),
        ...(initialValuationIds.length > 0 ? { initialValuationIds } : {}),
        ...(body.data.entityType === "valuations" ? { preImportValuations, preImportValuationCurrencies } : {}),
      };

      const [batch] = await tx
        .insert(migrationBatchesTable)
        .values({
          batchCode,
          entityType: body.data.entityType,
          sourceSystem: body.data.sourceSystem,
          sourceFilename: body.data.filename,
          sourceSha256: sha256,
          operationId,
          duplicatePolicy: body.data.duplicatePolicy,
          totalRows: result.summary.total,
          createdCount: createdIds.length,
          skippedCount,
          importedIdsJson: JSON.stringify(snapshotEnvelope),
          status: "committed",
          importedBy: actorName,
          importedByUserId: actorId,
          notes: body.data.notes || null,
        })
        .returning();

      await recordAuditEvent({
        req,
        tx,
        procedure: "Data Migration & Import",
        action: "LEGACY_MIGRATION_IMPORT",
        entityType: "migration_batch",
        entityId: batch!.id,
        summary: `Imported ${createdIds.length} ${body.data.entityType} record(s) (${skippedCount} skipped) via batch ${batchCode} from ${body.data.filename} (${body.data.sourceSystem}, sha256:${sha256.slice(0, 12)}).`,
      });

      await committed(tx, operationId, batch!.id);
      return batch!;
    }).catch(async (err) => {
      await failed(operationId, actor, (err as { statusCode?: number }).statusCode ? (err as Error).message : "The import could not be completed.");
      throw err;
    });

    res.status(201).json({
      ...imported,
      createdAt: imported.createdAt.toISOString(),
      rolledBackAt: imported.rolledBackAt?.toISOString() ?? null,
    });
  } catch (err) {
    if (err instanceof ImportRefused) {
      res.status(err.statusCode).json({ error: err.message, code: err.code });
      return;
    }
    const pgCode = (err as { code?: string } | null)?.code;
    if (pgCode === "23505") {
      res.status(409).json({
        error: "Import conflicted with an existing unique code, accession number, or object number.",
        code: "IMPORT_UNIQUE_CONFLICT",
      });
      return;
    }
    next(err);
  }
});

export default router;

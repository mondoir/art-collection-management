import crypto from "node:crypto";
import express, { type NextFunction, type Request, type Response } from "express";
import { z } from "@workspace/api-zod";
import { sessionGeneration } from "@workspace/db";
import { type DateOrderOption, type DecimalLocaleOption, type MigrationEntityType } from "../../lib/migration-mapper";

export const uploadJsonBody = express.json({ limit: "20mb" });

export const entitySchema = z.enum(["locations", "artworks", "valuations"]);

export const sourceSystemSchema = z.enum([
  "mondoir_template",
  "artlogic",
  "artwork_archive",
  "tms",
  "filemaker",
  "generic_spreadsheet",
]);

export const duplicatePolicySchema = z.enum(["fail", "skip"]);

export const dateOrderSchema = z.enum(["DMY", "MDY"]).default("DMY");

export const decimalLocaleSchema = z.enum(["standard", "eu"]).default("standard");

export interface ValidationOptions {
  sourceRowNumbers?: number[];
  fileSha256?: string;
  dateSystem?: 1900 | 1904;
  dateOrder?: DateOrderOption;
  decimalLocale?: DecimalLocaleOption;
  attestLegacyAccession?: boolean;
}

export interface BatchSnapshotEnvelope {
  ids: number[];
  committedAtMs?: number;
  recordVersions?: Record<string, number>;
  preImportValuations?: Record<string, string | number | null>;
  preImportValuationCurrencies?: Record<string, string | null>;
  initialMovementIds?: number[];
  initialValuationIds?: number[];
  validationToken?: string;
}

export function parseBatchSnapshotStrict(rawJson: string | null | undefined, expectedCount: number): BatchSnapshotEnvelope {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson || "");
  } catch {
    if (expectedCount === 0) return { ids: [] };
    throw Object.assign(
      new Error("Migration batch snapshot metadata is unreadable or corrupt; refusing destructive rollback."),
      { statusCode: 409, code: "CORRUPT_BATCH_SNAPSHOT" },
    );
  }
  let env: BatchSnapshotEnvelope | null = null;
  if (Array.isArray(parsed) && parsed.every((n) => typeof n === "number" && Number.isInteger(n))) {
    env = { ids: parsed as number[] };
  } else if (
    parsed &&
    typeof parsed === "object" &&
    Array.isArray((parsed as BatchSnapshotEnvelope).ids) &&
    (parsed as BatchSnapshotEnvelope).ids.every((n) => typeof n === "number" && Number.isInteger(n))
  ) {
    env = parsed as BatchSnapshotEnvelope;
  }
  if (!env || env.ids.length !== expectedCount) {
    throw Object.assign(
      new Error(`Migration batch snapshot integrity mismatch (expected ${expectedCount} record IDs). Refusing rollback.`),
      { statusCode: 409, code: "CORRUPT_BATCH_SNAPSHOT" },
    );
  }
  return env;
}

export function computeValidationToken(params: {
  sha256: string;
  entityType: MigrationEntityType;
  mapping: Record<string, string>;
  duplicatePolicy: string;
  dateOrder: DateOrderOption;
  decimalLocale: DecimalLocaleOption;
  attestLegacyAccession: boolean;
  sheetName?: string;
  baseCurrency: string;
}): string {
  // A dry run of an earlier collection does not confirm anything about this one.
  const sortedMapping = Object.keys(params.mapping)
    .sort()
    .map((k) => [k, params.mapping[k] ?? ""]);
  return crypto
    .createHash("sha256")
    .update(
      JSON.stringify({
        v: 3,
        collectionGeneration: sessionGeneration(),
        sha256: params.sha256,
        entityType: params.entityType,
        mapping: sortedMapping,
        duplicatePolicy: params.duplicatePolicy,
        dateOrder: params.dateOrder,
        decimalLocale: params.decimalLocale,
        attestLegacyAccession: params.attestLegacyAccession,
        sheetName: params.sheetName ?? "",
        baseCurrency: params.baseCurrency.trim().toUpperCase(),
      }),
    )
    .digest("hex");
}

export function requireMigrationPrecheck(req: Request, res: Response, next: NextFunction): void {
  const role = req.operator?.user.role;
  if (role !== "super_admin" && role !== "registrar") {
    res.status(403).json({
      error: "Only Super Admin or Registrar roles may run data imports and migrations.",
      code: "MIGRATION_ROLE_REQUIRED",
    });
    return;
  }
  next();
}

export function requireMigrationRole(
  req: Request,
  res: Response,
  entityType?: MigrationEntityType,
  attestLegacyAccession?: boolean,
  attestationReason?: string,
): boolean {
  const role = req.operator?.user.role;
  if (role !== "super_admin" && role !== "registrar") {
    res.status(403).json({
      error: "Only Super Admin or Registrar roles may run data imports and migrations.",
      code: "MIGRATION_ROLE_REQUIRED",
    });
    return false;
  }
  if (entityType === "valuations" && !req.operator?.permissions.canViewValuations) {
    res.status(403).json({
      error: "Valuations permission is required to import valuation schedules.",
      code: "VALUATION_PERMISSION_REQUIRED",
    });
    return false;
  }
  // K7: Legacy accession attestation carries the same controls as POST /artworks retrospectiveReason (Super Admin + reason)
  if (attestLegacyAccession) {
    if (role !== "super_admin") {
      res.status(403).json({
        error: "Only a Super Admin may attest legacy accession numbers during import (K7).",
        code: "ATTESTATION_SUPER_ADMIN_REQUIRED",
      });
      return false;
    }
    if (!attestationReason || attestationReason.trim().length < 8) {
      res.status(400).json({
        error: "attestationReason (at least 8 characters) is required when attestLegacyAccession is enabled.",
        code: "ATTESTATION_REASON_REQUIRED",
      });
      return false;
    }
  }
  return true;
}

export interface ValidatedRow {
  rowIndex: number;
  status: "ready" | "warning" | "duplicate" | "error";
  errors: string[];
  warnings: string[];
  raw: Record<string, string>;
  normalized?: Record<string, unknown>;
}

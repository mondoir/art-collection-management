import { say } from "../../lib/i18n/phrase.ts";
export type EntityType = "locations" | "artworks" | "valuations";
export type SourceSystem = "mondoir_template" | "artlogic" | "artwork_archive" | "tms" | "filemaker" | "generic_spreadsheet";

export interface Options {
  duplicatePolicy: "fail" | "skip";
  dateOrder: "DMY" | "MDY";
  decimalLocale: "standard" | "eu";
}

export interface ParseResponse {
  filename: string;
  format: "csv" | "xlsx";
  sha256: string;
  headers: string[];
  totalRows: number;
  suggestedMapping: Record<string, string>;
  fields: { key: string; label: string; required: boolean }[];
  sheetName?: string;
  availableSheets?: string[];
}

export interface ValidateResponse {
  canCommit: boolean;
  validationToken?: string;
  summary: { total: number; ready: number; warnings: number; duplicates: number; errors: number };
  rows: { rowIndex: number; status: "ready" | "warning" | "duplicate" | "error"; errors: string[]; warnings: string[] }[];
  errorCsv: string | null;
}

export interface MigrationBatch {
  id: number;
  batchCode: string;
  entityType: EntityType;
  sourceFilename: string;
  sourceSha256: string;
  createdCount: number;
  skippedCount: number;
  status: "committed" | "rolled_back";
  importedBy: string;
  rolledBackBy: string | null;
  createdAt: string;
}

export const SOURCE_OPTIONS: { value: SourceSystem; label: string }[] = [
  { value: "mondoir_template", get label() { return say("Mondoir Official Template (CSV / XLSX)"); } },
  { value: "artlogic", get label() { return say("Artlogic Export"); } },
  { value: "artwork_archive", get label() { return say("Artwork Archive Export"); } },
  { value: "tms", get label() { return say("TMS (The Museum System) Flat Export"); } },
  { value: "filemaker", get label() { return say("FileMaker Pro Export"); } },
  { value: "generic_spreadsheet", get label() { return say("Generic Institutional Spreadsheet"); } },
];

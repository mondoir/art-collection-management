export interface ParsedSpreadsheet {
  headers: string[];
  rows: Array<Record<string, string>>;
  sourceRowNumbers: number[];
  format: "csv" | "xlsx";
  dateSystem?: 1900 | 1904;
  sheetName?: string;
  availableSheets?: string[];
}

export const MAX_ROWS = 5000;

export const MAX_COLUMNS = 120;

export const MAX_RAW_FILE_BYTES = 15 * 1024 * 1024;

export  // 15 MB raw upload cap
const MAX_ZIP_ENTRIES = 2000;

export const MAX_UNCOMPRESSED_ENTRY_BYTES = 25 * 1024 * 1024;

export  // 25 MB per-entry guard
const MAX_TOTAL_UNCOMPRESSED_BYTES = 40 * 1024 * 1024;

export function matrixToSpreadsheet(
  matrix: Array<{ rowNum: number; cells: string[] }>,
  format: "csv" | "xlsx",
  meta?: { dateSystem?: 1900 | 1904; sheetName?: string; availableSheets?: string[] },
): ParsedSpreadsheet {
  if (matrix.length === 0) {
    throw new Error("The uploaded spreadsheet is empty.");
  }
  const rawHeaders = matrix[0]!.cells.map((h, idx) => h.trim() || `Column_${idx + 1}`);
  const used = new Set<string>();
  const headers = rawHeaders.map((base) => {
    if (!used.has(base)) {
      used.add(base);
      return base;
    }
    let suffix = 2;
    while (used.has(`${base}_${suffix}`)) suffix++;
    const unique = `${base}_${suffix}`;
    used.add(unique);
    return unique;
  });

  const rows: Array<Record<string, string>> = [];
  const sourceRowNumbers: number[] = [];
  for (let r = 1; r < matrix.length; r++) {
    const { rowNum, cells } = matrix[r]!;
    if (cells.length > headers.length) {
      const extraNonEmpty = cells.slice(headers.length).some((v) => v.trim().length > 0);
      if (extraNonEmpty) {
        throw new Error(
          `Row ${rowNum} contains ${cells.length} columns, exceeding the ${headers.length} header column(s).`,
        );
      }
    }
    const obj: Record<string, string> = Object.create(null);
    let nonEmpty = false;
    for (let c = 0; c < headers.length; c++) {
      const val = (cells[c] ?? "").trim();
      if (val.length > 0) nonEmpty = true;
      Object.defineProperty(obj, headers[c]!, {
        value: val,
        enumerable: true,
        writable: true,
        configurable: true,
      });
    }
    if (nonEmpty) {
      rows.push(obj);
      sourceRowNumbers.push(rowNum);
    }
  }
  return { headers, rows, sourceRowNumbers, format, ...meta };
}

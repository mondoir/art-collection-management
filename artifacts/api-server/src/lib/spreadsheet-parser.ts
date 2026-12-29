import { csvCell as esc } from "../../../../lib/csv-cell.mjs";
import { ParsedSpreadsheet, MAX_ROWS, MAX_COLUMNS, MAX_RAW_FILE_BYTES, matrixToSpreadsheet } from "./spreadsheet/table";
import { parseXlsxBuffer } from "./spreadsheet/xlsx";

 // 40 MB aggregate expanded guard (R6-08)

/** Detects CSV delimiter strictly outside quoted fields on the first logical header line (R6-02). */
function detectCsvDelimiter(text: string): "," | ";" {
  let inQuotes = false;
  let commas = 0;
  let semis = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') i++;
        else inQuotes = false;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === "\r" || ch === "\n") {
      break;
    } else if (ch === ",") {
      commas++;
    } else if (ch === ";") {
      semis++;
    }
  }
  return semis > commas ? ";" : ",";
}

/**
 * RFC 4180 CSV parser supporting UTF-8 BOM, quoted cells, escaped quotes (""),
 * embedded newlines, outside-quote delimiter detection, strict quote termination,
 * original 1-based source row tracking, and extra-column rejection (R6-02).
 */
export function parseCsvText(rawText: string): ParsedSpreadsheet {
  const text = rawText.replace(/^\uFEFF/, "");
  const delimiter = detectCsvDelimiter(text);

  const matrix: Array<{ rowNum: number; cells: string[] }> = [];
  let row: string[] = [];
  let cell = "";
  let inQuotes = false;
  let quoteClosed = false;
  let currentLine = 1;
  let rowStartLine = 1;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          inQuotes = false;
          quoteClosed = true;
        }
      } else {
        if (ch === "\n") currentLine++;
        cell += ch;
      }
    } else if (quoteClosed) {
      if (ch === delimiter) {
        row.push(cell);
        cell = "";
        quoteClosed = false;
        if (row.length > MAX_COLUMNS) {
          throw new Error(`Spreadsheet exceeds the maximum of ${MAX_COLUMNS} columns.`);
        }
      } else if (ch === "\r" || ch === "\n") {
        if (ch === "\r" && text[i + 1] === "\n") i++;
        row.push(cell);
        cell = "";
        quoteClosed = false;
        if (row.some((v) => v.trim().length > 0)) {
          matrix.push({ rowNum: rowStartLine, cells: row });
          if (matrix.length > MAX_ROWS + 1) {
            throw new Error(`Spreadsheet exceeds the maximum of ${MAX_ROWS} rows per import batch.`);
          }
        }
        row = [];
        currentLine++;
        rowStartLine = currentLine;
      } else {
        throw new Error(`Invalid CSV at row ${rowStartLine}: unexpected character '${ch}' after closing quote.`);
      }
    } else if (ch === '"') {
      if (cell.length > 0) {
        throw new Error(`Invalid CSV at row ${rowStartLine}: unescaped quote inside unquoted field.`);
      }
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(cell);
      cell = "";
      if (row.length > MAX_COLUMNS) {
        throw new Error(`Spreadsheet exceeds the maximum of ${MAX_COLUMNS} columns.`);
      }
    } else if (ch === "\r" || ch === "\n") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(cell);
      cell = "";
      if (row.some((v) => v.trim().length > 0)) {
        matrix.push({ rowNum: rowStartLine, cells: row });
        if (matrix.length > MAX_ROWS + 1) {
          throw new Error(`Spreadsheet exceeds the maximum of ${MAX_ROWS} rows per import batch.`);
        }
      }
      row = [];
      currentLine++;
      rowStartLine = currentLine;
    } else {
      cell += ch;
    }
  }
  if (inQuotes) {
    throw new Error(`Invalid CSV: unterminated quoted field starting at row ${rowStartLine}.`);
  }
  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    if (row.some((v) => v.trim().length > 0)) {
      matrix.push({ rowNum: rowStartLine, cells: row });
    }
  }

  return matrixToSpreadsheet(matrix, "csv");
}

export function parseSpreadsheetBuffer(
  buf: Buffer,
  filename: string,
  options?: { sheetName?: string },
): ParsedSpreadsheet {
  if (buf.length > MAX_RAW_FILE_BYTES) {
    throw new Error("Uploaded spreadsheet exceeds the 15 MB file size limit.");
  }
  const isZipMagic = buf.length >= 4 && buf[0] === 0x50 && buf[1] === 0x4b && buf[2] === 0x03 && buf[3] === 0x04;
  if (isZipMagic || filename.toLowerCase().endsWith(".xlsx")) {
    return parseXlsxBuffer(buf, options?.sheetName);
  }
  return parseCsvText(buf.toString("utf8"));
}

/** Neutralizes CSV formula injection (=, +, -, @) while preserving numeric negative values (L10) and quoting per RFC 4180. */
export function toCsvString(headers: string[], rows: Array<Array<string | number | null | undefined>>): string {
  const lines = [headers.map(esc).join(",")];
  for (const r of rows) lines.push(r.map(esc).join(","));
  return lines.join("\r\n") + "\r\n";
}
export { parseXlsxBuffer };

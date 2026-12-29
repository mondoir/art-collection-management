import zlib from "node:zlib";
import { ParsedSpreadsheet, MAX_ROWS, MAX_COLUMNS, MAX_ZIP_ENTRIES, MAX_UNCOMPRESSED_ENTRY_BYTES, MAX_TOTAL_UNCOMPRESSED_BYTES, matrixToSpreadsheet } from "./table";

/**
 * Minimal zero-dependency ZIP central-directory reader for OOXML (.xlsx) files.
 * Enforces strict per-entry AND aggregate uncompressed size limits (R6-08).
 */
function readZipEntries(buf: Buffer): Map<string, Buffer> {
  let eocdOffset = -1;
  const minOffset = Math.max(0, buf.length - 65557);
  for (let i = buf.length - 22; i >= minOffset; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset < 0) {
    throw new Error("Invalid .xlsx archive: missing ZIP end-of-central-directory record.");
  }

  const totalEntries = buf.readUInt16LE(eocdOffset + 10);
  if (totalEntries > MAX_ZIP_ENTRIES) {
    throw new Error(`Invalid .xlsx archive: entry count (${totalEntries}) exceeds safety limit.`);
  }
  const cdOffset = buf.readUInt32LE(eocdOffset + 16);
  if (cdOffset >= buf.length) {
    throw new Error("Invalid .xlsx archive: central directory offset out of bounds.");
  }
  const entries = new Map<string, Buffer>();
  let pos = cdOffset;
  let totalExpandedBytes = 0;

  for (let e = 0; e < totalEntries; e++) {
    if (pos + 46 > buf.length || buf.readUInt32LE(pos) !== 0x02014b50) {
      throw new Error("Invalid .xlsx archive: corrupt ZIP central directory.");
    }
    const method = buf.readUInt16LE(pos + 10);
    const compSize = buf.readUInt32LE(pos + 20);
    const uncompSize = buf.readUInt32LE(pos + 24);
    const nameLen = buf.readUInt16LE(pos + 28);
    const extraLen = buf.readUInt16LE(pos + 30);
    const commentLen = buf.readUInt16LE(pos + 32);
    const localHeaderOffset = buf.readUInt32LE(pos + 42);
    if (pos + 46 + nameLen > buf.length) {
      throw new Error("Invalid .xlsx archive: entry name out of bounds.");
    }
    const entryName = buf.subarray(pos + 46, pos + 46 + nameLen).toString("utf8");
    pos += 46 + nameLen + extraLen + commentLen;

    const needed =
      entryName === "xl/workbook.xml" ||
      entryName === "xl/_rels/workbook.xml.rels" ||
      entryName === "xl/styles.xml" ||
      entryName === "xl/sharedStrings.xml" ||
      entryName.startsWith("xl/worksheets/");
    if (!needed) continue;

    if (uncompSize > MAX_UNCOMPRESSED_ENTRY_BYTES) {
      throw new Error(`XLSX entry '${entryName}' exceeds the 25 MB safety limit.`);
    }
    if (totalExpandedBytes + uncompSize > MAX_TOTAL_UNCOMPRESSED_BYTES) {
      throw new Error("XLSX archive exceeds the 40 MB total decompressed safety limit.");
    }
    if (localHeaderOffset + 30 > buf.length || buf.readUInt32LE(localHeaderOffset) !== 0x04034b50) {
      throw new Error("Invalid .xlsx archive: corrupt local file header.");
    }
    const lhNameLen = buf.readUInt16LE(localHeaderOffset + 26);
    const lhExtraLen = buf.readUInt16LE(localHeaderOffset + 28);
    const dataStart = localHeaderOffset + 30 + lhNameLen + lhExtraLen;
    if (dataStart < 0 || dataStart + compSize > buf.length) {
      throw new Error("Invalid .xlsx archive: compressed payload out of bounds.");
    }
    const compSlice = buf.subarray(dataStart, dataStart + compSize);

    let out: Buffer;
    if (method === 0) {
      out = compSlice;
    } else if (method === 8) {
      out = zlib.inflateRawSync(compSlice, { maxOutputLength: MAX_UNCOMPRESSED_ENTRY_BYTES });
    } else {
      throw new Error(`Unsupported ZIP compression method (${method}) inside .xlsx file.`);
    }
    totalExpandedBytes += out.length;
    if (totalExpandedBytes > MAX_TOTAL_UNCOMPRESSED_BYTES) {
      throw new Error("XLSX archive exceeds the 40 MB total decompressed safety limit.");
    }
    entries.set(entryName, out);
  }
  return entries;
}

function decodeXmlEntities(str: string): string {
  return str
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(Number(dec)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCodePoint(parseInt(hex, 16)));
}

function colRefToIndex(ref: string): number {
  const letters = ref.replace(/[^A-Z]/gi, "").toUpperCase();
  let idx = 0;
  for (let i = 0; i < letters.length; i++) {
    idx = idx * 26 + (letters.charCodeAt(i) - 64);
  }
  return Math.max(0, idx - 1);
}

interface XlsxStyleInfo {
  zeroPadWidth?: number;
  fixedDecimals?: number;
  isDate?: boolean;
  foreignCurrency?: string;
}

const XLSX_PARSE_TIMEOUT_MS = 5000;

/**
 * K6: Linear-time O(n) XML element scanner using indexOf (zero regex backtracking).
 * Handles both paired (<tag ...>...</tag>) and self-closing (<tag .../>) elements accurately,
 * and aborts immediately if an opening tag has no closing tag or exceeds the parse deadline.
 */
function scanXmlElements(
  xml: string,
  tagName: string,
  deadlineMs: number,
): Array<{ attrs: string; body: string | null }> {
  const out: Array<{ attrs: string; body: string | null }> = [];
  const openPrefix = `<${tagName}`;
  const closeTag = `</${tagName}>`;
  const openLen = openPrefix.length;
  const closeLen = closeTag.length;
  let pos = 0;
  let checks = 0;

  while (pos < xml.length) {
    if ((++checks & 0xff) === 0 && Date.now() > deadlineMs) {
      throw new Error("Spreadsheet XML parsing exceeded the time limit.");
    }
    const start = xml.indexOf(openPrefix, pos);
    if (start === -1) break;
    const afterName = xml.charCodeAt(start + openLen);
    if (afterName !== 32 && afterName !== 9 && afterName !== 10 && afterName !== 13 && afterName !== 62 && afterName !== 47) {
      pos = start + openLen;
      continue;
    }
    const tagEnd = xml.indexOf(">", start + openLen);
    if (tagEnd === -1) {
      throw new Error(`Damaged spreadsheet XML: unclosed <${tagName}> opening tag.`);
    }

    const isSelfClosing = xml.charCodeAt(tagEnd - 1) === 47;
    const attrs = xml.slice(start + openLen, isSelfClosing ? tagEnd - 1 : tagEnd);
    if (isSelfClosing) {
      out.push({ attrs, body: null });
      pos = tagEnd + 1;
      continue;
    }
    const closeIdx = xml.indexOf(closeTag, tagEnd + 1);
    if (closeIdx === -1) {
      throw new Error(`Damaged spreadsheet XML: missing closing </${tagName}> tag.`);
    }
    out.push({ attrs, body: xml.slice(tagEnd + 1, closeIdx) });
    pos = closeIdx + closeLen;
  }
  return out;
}

function extractFirstXmlTagText(xml: string, tagName: string, deadlineMs: number): string | null {
  const els = scanXmlElements(xml, tagName, deadlineMs);
  return els.length > 0 && els[0]!.body != null ? els[0]!.body : null;
}

/**
 * R9-01: ECMA-376 Part 1 §18.8.30 standard built-in OOXML number format IDs.
 * Includes built-in locale-dependent currency/accounting IDs 5, 6, 7, 8, 42, 44
 * so Excel workbooks using built-in monetary styles are NEVER silently treated as bare AED.
 */
const BUILTIN_NUM_FMTS: Record<number, string> = {
  0: "General",
  1: "0",
  2: "0.00",
  3: "#,##0",
  4: "#,##0.00",
  5: "$#,##0;($#,##0)",
  6: "$#,##0;[Red]($#,##0)",
  7: "$#,##0.00;($#,##0.00)",
  8: "$#,##0.00;[Red]($#,##0.00)",
  9: "0%",
  10: "0.00%",
  11: "0.00E+00",
  37: "#,##0 ;(#,##0)",
  38: "#,##0 ;[Red](#,##0)",
  39: "#,##0.00;(#,##0.00)",
  40: "#,##0.00;[Red](#,##0.00)",
  41: '_(* #,##0_);_(* (#,##0);_(* "-"_);_(@_)',
  42: '_($* #,##0_);_($* (#,##0);_($* "-"_);_(@_)',
  43: '_(* #,##0.00_);_(* (#,##0.00);_(* "-"??_);_(@_)',
  44: '_($* #,##0.00_);_($* (#,##0.00);_($* "-"??_);_(@_)',
};

function parseStylesXml(stylesXml: string): XlsxStyleInfo[] {
  const customFmts = new Map<number, string>();
  const nfRegex = /<numFmt\b([^>]*)\/?>/g;
  let nfMatch: RegExpExecArray | null;
  while ((nfMatch = nfRegex.exec(stylesXml)) !== null) {
    const attrs = nfMatch[1]!;
    const idStr = /\bnumFmtId="(\d+)"/.exec(attrs)?.[1];
    const codeRaw = /\bformatCode="([^"]*)"/.exec(attrs)?.[1];
    if (idStr && codeRaw != null) {
      customFmts.set(Number(idStr), decodeXmlEntities(codeRaw));
    }
  }

  const deadlineMs = Date.now() + XLSX_PARSE_TIMEOUT_MS;
  const cellXfsEl = scanXmlElements(stylesXml, "cellXfs", deadlineMs)[0];
  if (!cellXfsEl?.body) return [];

  const styles: XlsxStyleInfo[] = [];
  for (const xfEl of scanXmlElements(cellXfsEl.body, "xf", deadlineMs)) {
    const attrs = xfEl.attrs;
    const numFmtId = Number(/\bnumFmtId="(\d+)"/.exec(attrs)?.[1] ?? "0");
    const fmt = customFmts.get(numFmtId) ?? BUILTIN_NUM_FMTS[numFmtId] ?? "";
    const info: XlsxStyleInfo = {};

    // Built-in Excel date numFmtIds (14..22, 45..47) or custom date format codes
    if (
      (numFmtId >= 14 && numFmtId <= 22) ||
      (numFmtId >= 45 && numFmtId <= 47) ||
      (/[yd]/i.test(fmt.replace(/"[^"]*"/g, "").replace(/\[[^\]]*\]/g, "")) &&
        /m/i.test(fmt.replace(/"[^"]*"/g, "").replace(/\[[^\]]*\]/g, "")))
    ) {
      info.isDate = true;
    }

    // Zero-padded identifier format like "000000" or fixed-decimal identifier format like "0.00" (K14)
    const primarySection = fmt.split(";")[0]?.trim() ?? "";
    if (/^0{2,}$/.test(primarySection)) {
      info.zeroPadWidth = primarySection.length;
    } else {
      const decMatch = /^0+\.(0+)$/.exec(primarySection);
      if (decMatch) {
        info.fixedDecimals = decMatch[1]!.length;
      }
    }

    // R8-01: Universal non-AED currency/unit format detector (never rely on a finite currency allowlist)
    if (fmt && !info.isDate && !/\b(?:AED|DHS)\b|د\.إ/i.test(primarySection)) {
      // 1. Bracketed Excel currency tag such as [$PKR], [$CHF-807], [$€-2], [$-409]
      const bracketCurrency = /\[\$([^-\]]*)(?:-[^\]]*)?\]/.exec(primarySection);
      if (bracketCurrency) {
        const sym = bracketCurrency[1]!.trim();
        if (sym && !/^(?:AED|DHS|د\.إ)$/i.test(sym)) {
          info.foreignCurrency = sym;
        } else if (!sym) {
          info.foreignCurrency = "USD";
        }
      }
      // 2. Strip color/condition brackets and inspect any remaining currency symbols or alphabetic currency/unit labels (quoted or bare)
      if (!info.foreignCurrency) {
        const withoutMeta = primarySection
          .replace(/\[(?:Black|Blue|Cyan|Green|Magenta|Red|White|Yellow|Color\d+|[<>=][^[\]]*)\]/gi, "")
          .replace(/\\(.)/g, "$1");
        const symMatch = /([$€£¥₹₩₽₺₪฿₫₴₦₵₡₲₭₮₱﷼])/.exec(withoutMeta);
        if (symMatch) {
          const symMap: Record<string, string> = {
            $: "USD",
            "€": "EUR",
            "£": "GBP",
            "¥": "JPY",
            "₹": "INR",
            "₩": "KRW",
            "₽": "RUB",
            "₺": "TRY",
            "₪": "ILS",
          };
          info.foreignCurrency = symMap[symMatch[1]!] ?? symMatch[1]!;
        } else {
          const cleaned = withoutMeta
            .replace(/\b(?:General|AM\/PM|A\/P)\b/gi, "")
            .replace(/E[+-]0+/gi, "");
          const labelMatch = /([A-Za-z]{2,})/.exec(cleaned);
          if (labelMatch) {
            info.foreignCurrency = labelMatch[1]!.toUpperCase();
          }
        }
      }
    }

    styles.push(info);
  }
  return styles;
}

function excelSerialToIso(serial: number, dateSystem: 1900 | 1904): string | null {
  const days = Math.floor(serial);
  if (!Number.isFinite(days) || days < 0 || days > 100000) return null;
  const epochMs = dateSystem === 1904 ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, 30);
  const d = new Date(epochMs + days * 86400000);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString().slice(0, 10);
}

/**
 * Parses a standard OOXML (.xlsx) workbook with 1900/1904 epoch awareness,
 * workbook sheet resolution, zero-padded identifier preservation, and foreign-currency detection (R6-02).
 */
export function parseXlsxBuffer(buf: Buffer, requestedSheetName?: string): ParsedSpreadsheet {
  const entries = readZipEntries(buf);

  // 1. Parse workbook.xml for date1904 flag and ordered sheets
  let dateSystem: 1900 | 1904 = 1900;
  const relMap = new Map<string, string>();
  const relsBuf = entries.get("xl/_rels/workbook.xml.rels");
  if (relsBuf) {
    const relsXml = relsBuf.toString("utf8");
    const relRegex = /<Relationship\b([^>]*)\/?>/g;
    let rm: RegExpExecArray | null;
    while ((rm = relRegex.exec(relsXml)) !== null) {
      const attrs = rm[1]!;
      const id = /\bId="([^"]+)"/.exec(attrs)?.[1];
      const target = /\bTarget="([^"]+)"/.exec(attrs)?.[1];
      if (id && target) {
        const normalizedTarget = target.startsWith("/") ? target.slice(1) : `xl/${target.replace(/^\.\//, "")}`;
        relMap.set(id, normalizedTarget);
      }
    }
  }

  const sheets: Array<{ name: string; path: string }> = [];
  const wbBuf = entries.get("xl/workbook.xml");
  if (wbBuf) {
    const wbXml = wbBuf.toString("utf8");
    if (/<workbookPr\b[^>]*\bdate1904="(?:1|true)"/i.test(wbXml)) {
      dateSystem = 1904;
    }
    const sheetRegex = /<sheet\b([^>]*)\/?>/g;
    let sm: RegExpExecArray | null;
    while ((sm = sheetRegex.exec(wbXml)) !== null) {
      const attrs = sm[1]!;
      const name = decodeXmlEntities(/\bname="([^"]+)"/.exec(attrs)?.[1] ?? "Sheet1");
      const rId = /\br:id="([^"]+)"/.exec(attrs)?.[1];
      const resolvedPath = (rId ? relMap.get(rId) : null) ?? `xl/worksheets/sheet${sheets.length + 1}.xml`;
      sheets.push({ name, path: resolvedPath });
    }
  }

  // R7-01: Reject explicitly requested nonexistent sheet rather than silently falling back to Sheet1
  if (requestedSheetName && !sheets.some((s) => s.name === requestedSheetName)) {
    throw new Error(
      `Worksheet '${requestedSheetName}' was not found in the workbook. Available sheets: ${sheets.map((s) => s.name).join(", ") || "none"}.`,
    );
  }
  const chosenSheet =
    (requestedSheetName ? sheets.find((s) => s.name === requestedSheetName) : sheets[0]) ?? null;
  const sheetBuf =
    (chosenSheet ? entries.get(chosenSheet.path) : undefined) ??
    entries.get("xl/worksheets/sheet1.xml") ??
    Array.from(entries.entries())
      .filter(([k]) => /^xl\/worksheets\/sheet\d+\.xml$/.test(k))
      .sort(([a], [b]) => a.localeCompare(b))[0]?.[1];
  if (!sheetBuf) {
    throw new Error("Could not locate a worksheet inside the .xlsx file.");
  }

  // 2. Parse styles.xml for number formats (leading zeros, dates, foreign currencies)
  const stylesBuf = entries.get("xl/styles.xml");
  const styles = stylesBuf ? parseStylesXml(stylesBuf.toString("utf8")) : [];

  // 3. Parse sharedStrings.xml using linear-time O(n) XML scanner (K6)
  const deadlineMs = Date.now() + XLSX_PARSE_TIMEOUT_MS;
  const sharedStrings: string[] = [];
  const ssBuf = entries.get("xl/sharedStrings.xml");
  if (ssBuf) {
    const ssXml = ssBuf.toString("utf8");
    for (const si of scanXmlElements(ssXml, "si", deadlineMs)) {
      if (si.body == null) {
        sharedStrings.push("");
        continue;
      }
      const parts: string[] = [];
      for (const t of scanXmlElements(si.body, "t", deadlineMs)) {
        if (t.body != null) parts.push(decodeXmlEntities(t.body));
      }
      sharedStrings.push(parts.join(""));
    }
  }

  // 4. Parse worksheet cells using linear-time O(n) XML scanner (K6: no ReDoS, accurate self-closing <row/>)
  const sheetXml = sheetBuf.toString("utf8");
  const matrix: Array<{ rowNum: number; cells: string[] }> = [];
  let fallbackRowNum = 0;
  for (const rowEl of scanXmlElements(sheetXml, "row", deadlineMs)) {
    fallbackRowNum++;
    const rowNum = Number(/\br="(\d+)"/.exec(rowEl.attrs)?.[1] ?? fallbackRowNum);
    if (rowEl.body == null) continue; // Self-closing empty <row r="5"/>
    const cells: string[] = [];
    for (const cellEl of scanXmlElements(rowEl.body, "c", deadlineMs)) {
      const attrs = cellEl.attrs;
      const body = cellEl.body;
      const rAttr = /\br="([A-Z]+\d+)"/i.exec(attrs)?.[1];
      const tAttr = /\bt="([^"]+)"/i.exec(attrs)?.[1] ?? "";
      const sAttr = /\bs="(\d+)"/i.exec(attrs)?.[1];
      const colIdx = rAttr ? colRefToIndex(rAttr) : cells.length;
      if (colIdx >= MAX_COLUMNS) {
        throw new Error(`Row ${rowNum} exceeds the maximum of ${MAX_COLUMNS} columns.`);
      }

      let value = "";
      if (body == null) {
        value = "";
      } else if (tAttr === "s") {
        const idxStr = extractFirstXmlTagText(body, "v", deadlineMs);
        value = idxStr != null ? (sharedStrings[Number(idxStr)] ?? "") : "";
      } else if (tAttr === "inlineStr") {
        const tParts: string[] = [];
        for (const t of scanXmlElements(body, "t", deadlineMs)) {
          if (t.body != null) tParts.push(decodeXmlEntities(t.body));
        }
        value = tParts.join("");
      } else if (tAttr === "e") {
        const errVal = decodeXmlEntities(extractFirstXmlTagText(body, "v", deadlineMs) ?? "#ERROR!");
        throw new Error(
          `Worksheet cell ${rAttr || `row ${rowNum}`} contains a formula error (${errVal}). Fix all spreadsheet formula errors before importing.`,
        );
      } else {
        const vRaw = extractFirstXmlTagText(body, "v", deadlineMs);
        const hasFormula = body.includes("<f");
        if (hasFormula && (vRaw == null || vRaw.trim() === "")) {
          throw new Error(
            `Worksheet cell ${rAttr || `row ${rowNum}`} contains an uncached formula with no evaluated value. Recalculate and save the workbook before importing.`,
          );
        } else {
          const rawStr = vRaw != null ? decodeXmlEntities(vRaw) : "";
          const styleInfo = sAttr != null ? styles[Number(sAttr)] : undefined;
          if (rawStr && (tAttr === "" || tAttr === "n") && styleInfo) {
            const numVal = Number(rawStr);
            if (styleInfo.isDate && Number.isFinite(numVal)) {
              value = excelSerialToIso(numVal, dateSystem) ?? rawStr;
            } else if (styleInfo.zeroPadWidth && Number.isInteger(numVal) && numVal >= 0) {
              value = String(numVal).padStart(styleInfo.zeroPadWidth, "0");
            } else if (styleInfo.fixedDecimals && Number.isFinite(numVal) && !styleInfo.foreignCurrency) {
              // R19-05 & K14: Preserve trailing zeros (e.g. 1998.1 -> "1998.10") ONLY when fixedDecimals
              // does not truncate raw stored precision (e.g. raw 1234.567 with 0.00 format keeps "1234.567").
              const formatted = numVal.toFixed(styleInfo.fixedDecimals);
              value = Number(formatted) === numVal ? formatted : rawStr;
            } else if (styleInfo.foreignCurrency && Number.isFinite(numVal)) {
              value = `${styleInfo.foreignCurrency} ${rawStr}`;
            } else {
              value = rawStr;
            }
          } else {
            value = rawStr;
          }
        }
      }
      while (cells.length <= colIdx) cells.push("");
      cells[colIdx] = value;
    }
    if (cells.some((c) => c.trim().length > 0)) {
      matrix.push({ rowNum, cells });
      if (matrix.length > MAX_ROWS + 1) {
        throw new Error(`Worksheet exceeds the maximum of ${MAX_ROWS} rows per import batch.`);
      }
    }
  }

  return matrixToSpreadsheet(matrix, "xlsx", {
    dateSystem,
    sheetName: chosenSheet?.name ?? "Sheet1",
    availableSheets: sheets.map((s) => s.name),
  });
}

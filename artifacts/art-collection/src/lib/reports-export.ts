import { headings } from "./report-headings.ts";
import { say } from "./i18n/phrase.ts";
/**
 * Print / Save-as-PDF institutional report generator.
 * All text is strictly HTML-escaped before rendering into print views.
 */
function escapeHtml(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

import { toast } from "@/hooks/use-toast";

export interface PrintableReportInput {
  title: string;
  procedure: string;
  organization: string;
  domain: string;
  subtitle: string;
  summary: Array<{ label: string; value: string }>;
  columns: string[];
  amountColumn?: number;
  rows: Array<Array<unknown>>;
  confidential?: boolean;
}

/** Open while the click is still being handled, or the browser blocks it. */
export function openReportWindow(message: string): Window | null {
  const win = window.open("", "_blank");
  if (!win) {
    toast({
      title: say("Pop-up blocked"),
      description: say("Please allow pop-ups for this site to print or save PDF reports."),
      variant: "destructive",
    });
    return null;
  }
  try {
    win.opener = null;
  } catch {
    // Ignore if browser restricts opener assignment
  }
  win.document.body.textContent = message;
  return win;
}

export function writePrintableReport(win: Window, input: PrintableReportInput): void {
  const generated = new Date().toLocaleString(document.documentElement.lang || "en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

  const summaryHtml = input.summary
    .map(
      (s) =>
        `<div class="kpi"><div class="kpi-label">${escapeHtml(s.label)}</div><div class="kpi-val">${escapeHtml(s.value)}</div></div>`,
    )
    .join("");

  // Reserve the width of one localized amount and its adjacent currency.
  const amount = input.amountColumn;
  const moneyStyle = amount !== undefined && Number.isInteger(amount) && amount >= 0 && amount + 1 < input.columns.length
    ? `td:nth-child(${amount + 1}), th:nth-child(${amount + 2}) { white-space: nowrap; font-variant-numeric: tabular-nums; }`
    : "";
  const headHtml = headings(input.columns).map((c) => `<th>${escapeHtml(c)}</th>`).join("");
  const bodyHtml =
    input.rows.length === 0
      ? `<tr><td colspan="${input.columns.length}" class="empty">${escapeHtml(say("No matching records for this report."))}</td></tr>`
      : input.rows
          .map((row) => `<tr>${row.map((cell) => `<td>${escapeHtml(cell)}</td>`).join("")}</tr>`)
          .join("");

  const docLang = document.documentElement.lang || "en";
  const docDir = document.documentElement.dir === "rtl" ? "rtl" : "ltr";

  const html = `<!doctype html>
<html lang="${escapeHtml(docLang)}" dir="${docDir}">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(input.title)} - ${escapeHtml(input.organization)}</title>
  <style>
    @font-face { font-family: UAEDirhamSign; src: url('${import.meta.env.BASE_URL}fonts/uae-dirham-sign.ttf') format('truetype'); unicode-range: U+20C3; }
    @page { size: A4 landscape; margin: 14mm; }
    * { box-sizing: border-box; }
    body { font-family: UAEDirhamSign, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; color: #161d2e; margin: 0; padding: 24px; background: #fff; font-size: 11px; line-height: 1.45; }
    .top { display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; border-bottom: 2px solid #161d2e; padding-bottom: 12px; margin-bottom: 16px; }
    .eyebrow { font-size: 9px; letter-spacing: 0.14em; text-transform: uppercase; color: #8c6d3f; font-weight: 600; }
    h1 { margin: 4px 0 2px; font-size: 20px; font-weight: 600; color: #161d2e; }
    .sub { color: #525b6d; font-size: 11px; margin: 0; }
    .meta { text-align: end; font-size: 10px; color: #525b6d; }
    .badge { display: inline-block; margin-top: 4px; padding: 2px 6px; border: 1px solid #b45309; color: #92400e; background: #fef3c7; font-size: 9px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.08em; }
    .kpis { display: grid; grid-template-columns: repeat(auto-fit, minmax(140px, 1fr)); gap: 10px; margin-bottom: 16px; }
    .kpi { border: 1px solid #e2e0d8; border-radius: 4px; padding: 8px 10px; background: #faf9f6; }
    .kpi-label { font-size: 9px; text-transform: uppercase; letter-spacing: 0.1em; color: #647082; }
    .kpi-val { overflow-wrap: anywhere; font-size: 15px; font-weight: 600; margin-top: 2px; color: #161d2e; }
    table { width: 100%; border-collapse: collapse; table-layout: auto; }
    th { text-align: start; font-size: 9px; text-transform: uppercase; letter-spacing: 0.08em; color: #475569; background: #f4f2ec; border-top: 1px solid #cbd5e1; border-bottom: 1px solid #94a3b8; padding: 7px 8px; overflow-wrap: anywhere; }
    td { border-bottom: 1px solid #e5e7eb; padding: 6px 8px; vertical-align: top; overflow-wrap: anywhere; word-break: break-word; }
    ${moneyStyle}
    tr:nth-child(even) td { background: #fcfcfa; }
    .empty { text-align: center; padding: 24px; color: #64748b; }
    .foot { margin-top: 18px; padding-top: 8px; border-top: 1px solid #e2e0d8; display: flex; justify-content: space-between; font-size: 9px; color: #64748b; }
    .noprint { margin-bottom: 16px; display: flex; justify-content: flex-end; gap: 8px; }
    .btn { background: #161d2e; color: #fff; border: 0; border-radius: 4px; padding: 7px 14px; font-size: 12px; cursor: pointer; }
    @media print { .noprint { display: none; } body { padding: 0; } }
  </style>
</head>
<body>
  <div class="noprint">
    <button class="btn" id="mcm-print-btn" type="button">${escapeHtml(say("Print / Save as PDF"))}</button>
  </div>
  <div class="top">
    <div>
      <div class="eyebrow">${escapeHtml(input.procedure)}</div>
      <h1>${escapeHtml(input.title)}</h1>
      <p class="sub">${escapeHtml(input.subtitle)}</p>
    </div>
    <div class="meta">
      <div><strong>${escapeHtml(input.organization)}</strong></div>
      <div>${escapeHtml(input.domain)}</div>
      <div>${escapeHtml(say("Generated: {date}", { date: generated }))}</div>
      ${input.confidential ? `<div class="badge">${escapeHtml(say("Confidential Internal Register"))}</div>` : ""}
    </div>
  </div>
  <div class="kpis">${summaryHtml}</div>
  <table>
    <thead><tr>${headHtml}</tr></thead>
    <tbody>${bodyHtml}</tbody>
  </table>
  <div class="foot">
    <span>Mondoir Collection Manager (Mondoir LLC FZ) : ${escapeHtml(say("Institutional Register"))}</span>
    <span>${escapeHtml(say("Total rows: {count}", { count: input.rows.length }))}</span>
  </div>
</body>
</html>`;

  win.document.open();
  win.document.write(html);
  win.document.close();
  // L4: Trigger print from the opener window so strict script-src 'self' CSP never blocks printing
  const printBtn = win.document.getElementById("mcm-print-btn");
  const print = async () => {
    if (win.closed) return;
    try {
      if (html.includes("\u20C3")) {
        const faces = await win.document.fonts.load("11px UAEDirhamSign", "\u20C3");
        if (!faces.length) throw new Error(say("Dirham font unavailable"));
      }
      await win.document.fonts.ready;
      if (!win.closed) {
        win.focus();
        win.print();
      }
    } catch (error) {
      if (!win.closed) {
        console.error("Unable to prepare report for printing", error);
        win.alert("Unable to prepare the report for printing. Check your fonts and retry.");
      }
    }
  };
  printBtn?.addEventListener("click", print);
  win.focus();
  setTimeout(print, 150);
}

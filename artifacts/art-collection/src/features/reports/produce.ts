import { readComplete } from "./complete";
import { csvFile } from "./csv";
import type { OpenReport } from "./report";
import { ReportError } from "./verify";

/** More lines than this do not print reliably. The CSV has no such limit. */
export const PRINT_LIMIT = 5_000;

/** The file is offered only after every ledger in it has been verified. */
export async function saveCsv(
  report: OpenReport,
  name: string,
  signal: AbortSignal,
) {
  const file = csvFile(report.columns);
  for (const { ledger, filters, each, totalsOnly } of report.sources)
    if (!totalsOnly)
      await readComplete(
        ledger,
        filters,
        (record) => {
          const row = each(record, "csv");
          if (row) file.add(row);
        },
        signal,
      );
  signal.throwIfAborted();
  file.save(name);
}
/** Every line for a printed report, or a refusal. Never a part of them. */
export async function printableRows(report: OpenReport, signal: AbortSignal) {
  const width = report.printColumns ?? report.columns.length;
  const rows: unknown[][] = [];
  for (const { ledger, filters, each, totalsOnly } of report.sources)
    await readComplete(
      ledger,
      filters,
      (record) => {
        const row = each(record, "print");
        if (row) rows.push(row.slice(0, width));
      },
      signal,
      (total) => {
        if (!totalsOnly && rows.length + total > PRINT_LIMIT)
          throw new ReportError("tooLong");
      },
    );
  signal.throwIfAborted();
  return { columns: report.columns.slice(0, width), rows };
}

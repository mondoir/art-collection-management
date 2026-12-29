import { say } from "@/lib/i18n/phrase";
import { useQuery } from "@tanstack/react-query";
import { ClipboardList, FileSpreadsheet, Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { openReportWindow, writePrintableReport } from "@/lib/reports-export";
import { useAppRuntime } from "@/lib/settings-context";
import { useToast } from "@/hooks/use-toast";
import { readTotal } from "./complete";
import { printableRows, saveCsv } from "./produce";
import type { Report, ReportContext } from "./report";
import { useReportTask } from "./use-report-task";

export function ReportCard({
  report,
  context,
  organization,
}: {
  report: Report;
  context: ReportContext;
  organization: string;
}) {
  const { t } = useAppRuntime();
  const { busy, run, cancel } = useReportTask();
  const counts = report.counts(context);
  const totals = useQuery({
    queryKey: ["report-totals", report.id, counts],
    queryFn: ({ signal }) =>
      Promise.all(
        counts.map((c) => readTotal(c.ledger, c.filters ?? {}, signal)),
      ),
  });
  const { toast } = useToast();
  const filtered = counts.some((c) => c.filters && "status" in c.filters);
  const download = () =>
    run(async (signal) => {
      await saveCsv(report.open(context), report.file, signal);
      toast({ title: t("repDownloaded", { file: `${report.file}-${new Date().toISOString().slice(0, 10)}.csv` }) });
    });
  function print() {
    const win = openReportWindow(t("loading"));
    if (!win) return;
    void run(async (signal) => {
      try {
        const content = report.open(context);
        const lines = await printableRows(content, signal);
        writePrintableReport(win, {
          ...content,
          ...lines,
          summary: content.summary(),
          organization,
          domain: window.location.host,
          confidential: report.confidential,
        });
      } catch (error) {
        win.close();
        throw error;
      }
    });
  }
  return (
    <div className="flex flex-col justify-between rounded border border-card-border bg-card p-5">
      <div>
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded border border-border bg-muted/40 text-accent">
              <report.icon className="h-4 w-4" />
            </div>
            <div>
              <div className="eyebrow">{report.procedure}</div>
              <h2 className="font-display text-lg text-foreground">
                {report.title}
              </h2>
            </div>
          </div>
          {report.confidential && (
            <span className="shrink-0 rounded border border-accent/40 bg-accent/10 px-2 py-0.5 font-mono text-[10px] uppercase text-accent">{say("Confidential")}</span>
          )}
        </div>
        <p className="mt-3 text-xs leading-relaxed text-muted-foreground">
          {report.desc(context)}
        </p>
        <p className="mt-1 text-[11px] text-muted-foreground">{t(filtered ? "repUsesFilters" : "repAllRecords")}</p>
      </div>

      <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-border/70 pt-4">
        <span
          role="status"
          className="inline-flex items-center gap-1.5 font-mono text-[11px] text-muted-foreground"
        >
          <ClipboardList className="h-3.5 w-3.5 text-accent" />
          {totals.isError
            ? t("repCountFailed")
            : busy || !totals.data
              ? t("loading")
              : counts
                  .map((c, i) => `${totals.data[i]} ${c.label}`)
                  .join(" • ")}
        </span>
        <div className="flex items-center gap-2">
          {busy ? (
            <Button
              variant="outline"
              size="sm"
              onClick={cancel}
              data-testid={`button-cancel-${report.id}`}
            >
              {t("cancel")}
            </Button>
          ) : (
            <Button
              variant="outline"
              size="sm"
              onClick={download}
              disabled={!totals.isSuccess}
              data-testid={`button-csv-${report.id}`}
            >
              <FileSpreadsheet className="me-1.5 h-3.5 w-3.5" />{say("Export CSV")}</Button>
          )}
          <Button
            size="sm"
            onClick={print}
            disabled={busy || !totals.isSuccess}
            data-testid={`button-pdf-${report.id}`}
          >
            <Printer className="me-1.5 h-3.5 w-3.5" />{say("Print / PDF")}</Button>
        </div>
      </div>
    </div>
  );
}

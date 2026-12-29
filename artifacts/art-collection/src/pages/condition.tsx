import { say } from "@/lib/i18n/phrase";
import { useHistoryState } from "@/lib/use-history-state";
import { useState } from "react";
import { Link, useSearch } from "wouter";
import { Plus, Stethoscope, FileText } from "lucide-react";
import { usePages } from "@/features/paging/use-pages";
import { Page, PageHeader, Panel, Pill, SkeletonRows, ErrorState, EmptyState, Seg } from "@/components/kit";
import { Button } from "@/components/ui/button";
import { ConditionForm } from "@/components/forms";
import { TablePaginationFooter, TableSearchBar } from "@/components/table-controls";
import { fmtDate, today } from "@/lib/format";
import { safeHref } from "@/lib/safe-url";
import { useAppRuntime } from "@/lib/settings-context";

export default function Condition() {
  const { t, operator } = useAppRuntime();
  const canLog = Boolean(operator?.permissions?.canLogCondition);
  const [open, setOpen] = useState(false);
  const asked = new URLSearchParams(useSearch()).get("view");
  const [view, setView] = useHistoryState<"all" | "treatment" | "due">("condition.view", asked === "due" || asked === "treatment" ? asked : "all");
  const pg = usePages("condition-reports", { view });
  return (
    <Page>
      <PageHeader
        eyebrow={t("condEyebrow")}
        title={t("condTitle")}
        desc={t("condDesc")}
        actions={canLog && <Button onClick={() => setOpen(true)} data-testid="button-new-condition"><Plus className="me-1.5 h-4 w-4" /> {t("condAddBtn")}</Button>}
      />
      <div className="mb-4"><Seg testid="filter-condition" value={view} onChange={(v) => setView(v as "all" | "treatment" | "due")} options={[{ value: "all", label: t("condAll") }, { value: "treatment", label: t("condTreatmentOpen") }, { value: "due", label: t("condDueSoon") }]} /></div>
      {pg.isLoading ? <Panel><SkeletonRows /></Panel> : pg.isError ? <Panel><ErrorState onRetry={() => pg.refetch()} /></Panel> : !pg.totalItems && !pg.query ? (
        <Panel><EmptyState icon={<Stethoscope className="h-6 w-6" />} title={t("condEmpty")} body="" action={canLog ? <Button onClick={() => setOpen(true)}>{t("condAddBtn")}</Button> : undefined} /></Panel>
      ) : (
        <div className="space-y-3">
          <div className="overflow-hidden rounded-md border border-card-border bg-card">
            <TableSearchBar query={pg.query} onChange={pg.setQuery} placeholder={say("Search condition reports by object, inspector, grade, or notes...")} total={pg.totalItems} />
          </div>
          {pg.pageItems.map((c) => (
            <article key={c.id} data-testid={`card-condition-${c.id}`} className="grid gap-5 rounded-md border border-card-border bg-card p-5 xl:grid-cols-[170px_1fr_220px]">
              <div className="min-w-0">
                <div className="font-mono text-xs text-muted-foreground" dir="ltr">{fmtDate(c.inspectionDate)}</div>
                <div className="mt-2"><Pill value={c.conditionGrade} /></div>
                <div className="mt-2 text-xs text-muted-foreground break-words">{t("condBy")} {c.inspectorName}</div>
              </div>
              <div className="min-w-0">
                <Link href={`/catalogue/${c.artworkId}`} className="inline-flex flex-wrap items-baseline gap-2 hover:underline">
                  <span className="font-mono text-xs text-accent" dir="ltr">{c.accessionNumber}</span>
                  <span className="font-display text-lg">{c.artworkTitle}</span>
                </Link>
                <p className="mt-1.5 text-sm leading-relaxed break-words">{c.summary}</p>
                <dl className="mt-4 grid grid-cols-1 gap-3 border-t border-border/60 pt-3 text-xs sm:grid-cols-2 2xl:grid-cols-3">
                  {[[t("condStructural"), c.structuralNotes], [t("condSurface"), c.surfaceNotes], [t("condEnvironmental"), c.environmentalNotes]].map(([k, v]) => (
                    <div key={k} className="min-w-0">
                      <dt className="eyebrow !tracking-[0.12em] break-words">{k}</dt>
                      <dd className="mt-1 leading-relaxed text-muted-foreground break-words">{v || t("condNoNotes")}</dd>
                    </div>
                  ))}
                </dl>
              </div>
              <div className="min-w-0 space-y-2.5 border-t border-border pt-3 text-xs xl:border-s xl:border-t-0 xl:ps-5 xl:pt-0">
                <div className="flex items-center justify-between gap-3"><span className="eyebrow !tracking-[0.12em]">{t("condPriority")}</span><Pill value={c.priority} /></div>
                <div className="flex items-center justify-between gap-3"><span className="eyebrow !tracking-[0.12em]">{t("condTreatment")}</span><Pill value={c.treatmentRecommended ? c.treatmentStatus : "none"} /></div>
                <div className="flex items-center justify-between gap-3"><span className="eyebrow !tracking-[0.12em]">{t("condNextCheck")}</span><span className="whitespace-nowrap font-mono" dir="ltr">{fmtDate(c.nextCheckDue)}</span></div>
                {c.nextCheckDue && c.nextCheckDue < today() && (c as { isDue?: boolean }).isDue && <div className="text-end text-destructive">{t("dueOverdue")}</div>}
                {safeHref(c.documentUrl) && (
                  <a
                    href={safeHref(c.documentUrl)!}
                    target="_blank"
                    rel="noreferrer"
                    className="mt-2 inline-flex w-full items-center justify-center gap-1.5 rounded border border-border bg-background px-2.5 py-1.5 text-xs font-medium text-foreground transition-colors hover:border-accent"
                  >
                    <FileText className="h-3.5 w-3.5 shrink-0 text-accent" />
                    <span className="truncate">{c.documentFilename || say("View PDF")}</span>
                  </a>
                )}
              </div>
            </article>
          ))}
          <div className="overflow-hidden rounded-md border border-card-border bg-card">
            <TablePaginationFooter page={pg.page} totalPages={pg.totalPages} pageSize={pg.pageSize} totalItems={pg.totalItems} startIndex={pg.startIndex} endIndex={pg.endIndex} onPageChange={pg.setPage} onPageSizeChange={pg.setPageSize} />
          </div>
        </div>
      )}
      {open && <ConditionForm open onOpenChange={setOpen} />}
    </Page>
  );
}

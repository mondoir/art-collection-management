import { say } from "@/lib/i18n/phrase";
import { Link } from "wouter";
import {csvFile} from "@/features/reports/csv";
import {useReportTask} from "@/features/reports/use-report-task";
import {usePages} from "@/features/paging/use-pages";
import { useState } from "react";
import { ScrollText, Lock, Download, Search } from "lucide-react";
import {readComplete} from "@/features/reports/complete";
import { Page, PageHeader, Panel, Pill, SkeletonRows, ErrorState, EmptyState } from "@/components/kit";
import { Button } from "@/components/ui/button";
import { TablePaginationFooter } from "@/components/table-controls";
import { fmtDate } from "@/lib/format";
import { useAppRuntime } from "@/lib/settings-context";

/** Entries should hold no secrets. This keeps one off the screen if an older entry does. */
const hideSecrets = (json: string) => json.replace(/("[^"]*(?:password|token|secret|passphrase|apiKey)[^"]*"\s*:\s*)"[^"]*"/gi, '$1"[hidden]"');

export default function Audit() {
  const { t, tEnum } = useAppRuntime();
  const [procedure, setProcedure] = useState("");
  const [actorEmail, setActorEmail] = useState("");
  const [search, setSearch] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");

  const pg=usePages('audit-logs',{procedure,actorEmail,search,from,to});
  const filtered = Boolean(procedure || actorEmail || search || from || to);
  const {busy,run,cancel}=useReportTask();
  const exportCsv=()=>run(async signal=>{
    const file=csvFile(["ID", "Timestamp", "User", "Email", "Role", "IP", "Procedure", "Action", "Entity", "Summary", "Details", "Event key", "Source installation", "Source ID", "Identity conflict"]);
    await readComplete("audit-logs",pg.params,(r)=>
      file.add([
        r.id,
        r.createdAt,
        r.actorName,
        r.actorEmail,
        r.actorRole,
        r.ipAddress,
        r.procedure,
        r.action,
        `${r.entityType}${r.entityId ? `#${r.entityId}` : ""}`,
        r.summary,
        r.detailsJson,
        r.eventKey,
        r.sourceInstallation,
        r.sourceId,
        r.identityConflict ? "yes" : "no",
      ]),signal);
    signal.throwIfAborted();
    file.save("mondoir-cm-audit-log");
  });
  const {pageItems:data,isLoading,isError,refetch}=pg;
  return (
    <Page>
      <PageHeader
        eyebrow={t("auditEyebrow")}
        title={t("auditTitle")}
        desc={t("auditDesc")}
        actions={
          busy ? <Button variant="outline" onClick={cancel} data-testid="button-cancel-audit-csv">{t("cancel")}</Button> :
          <Button variant="outline" onClick={exportCsv} disabled={!data?.length||pg.waiting} data-testid="button-export-audit-csv">
            <Download className="me-1.5 h-4 w-4" /> {t("auditExportCsv")}
          </Button>
        }
      />
      <div className="mb-4 grid gap-2 md:grid-cols-[1.5fr_1fr_1fr_auto]">
        <div className="relative">
          <Search className="pointer-events-none absolute start-3 top-2.5 h-4 w-4 text-muted-foreground" />
          <input
            className="inp !ps-9"
            placeholder={t("auditSearchPlaceholder")}
            aria-label={t("auditSearchPlaceholder")}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            data-testid="input-audit-search"
          />
        </div>
        <input className="inp" type="search" value={actorEmail} onChange={e=>setActorEmail(e.target.value)} placeholder={t('auditAllUsers')} aria-label={t('auditAllUsers')} data-testid="select-audit-user"/>
        <input className="inp" type="search" value={procedure} onChange={e=>setProcedure(e.target.value)} placeholder={t('auditAllProcedures')} aria-label={t('auditAllProcedures')} data-testid="select-procedure"/>
        <span className="flex items-center gap-1.5 px-2 text-xs text-muted-foreground">
          <Lock className="h-3.5 w-3.5" /> {t("auditImmutable")}
        </span>
      </div>
      <div className="mb-4 flex flex-wrap items-end gap-2 text-xs">
        <label className="flex flex-col gap-1">{t("auditFrom")}<input type="date" className="inp" value={from} onChange={(e) => setFrom(e.target.value)} data-testid="input-audit-from" /></label>
        <label className="flex flex-col gap-1">{t("auditTo")}<input type="date" className="inp" value={to} min={from} onChange={(e) => setTo(e.target.value)} data-testid="input-audit-to" /></label>
        {filtered && <Button variant="outline" size="sm" onClick={() => { setProcedure(""); setActorEmail(""); setSearch(""); setFrom(""); setTo(""); }}>{t("catClearFilters")}</Button>}
      </div>
      <Panel>
        {isLoading ? (
          <SkeletonRows rows={10} />
        ) : isError ? (
          <ErrorState onRetry={() => refetch()} />
        ) : !data?.length ? (
          <EmptyState icon={<ScrollText className="h-6 w-6" />} title={filtered ? t("tableNoMatch") : t("auditEmptyTitle")} body={filtered ? "" : t("auditEmptyBody")} />
        ) : (
          <div>
            <ol className="divide-y divide-border text-xs">
              {pg.pageItems.map((a) => (
              <li key={a.id} className="space-y-2 px-5 py-4" data-testid={`row-audit-${a.id}`}>
                <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <span className="font-mono text-muted-foreground" dir="ltr">#{String(a.id).padStart(5, "0")}</span>
                    <span className="font-mono text-foreground/80" dir="ltr">{fmtDate(a.createdAt, "yyyy-MM-dd HH:mm")}</span>
                    {a.ipAddress && <span className="font-mono text-[10.5px] text-muted-foreground" dir="ltr">{say("IP {ipAddress}", { ipAddress: a.ipAddress })}</span>}
                    <span className="font-medium text-accent">{tEnum(a.procedure)}</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-sans text-xs font-medium text-foreground">{a.actorName}</span>
                    {a.actorEmail && <span className="font-mono text-[10.5px] text-muted-foreground" dir="ltr">{a.actorEmail}</span>}
                    {a.actorRole && <Pill value={a.actorRole} />}
                    {a.sourceId != null && (
                      <span className="text-[11px] text-muted-foreground" data-testid={`audit-origin-${a.id}`}>
                        {t(a.identityConflict ? "historyConflict" : "historyImported")} <span dir="ltr">#{a.sourceId}</span>
                      </span>
                    )}
                  </div>
                </div>
                <div className="min-w-0 font-sans text-sm leading-relaxed text-foreground">
                  <span className="break-words">{a.summary}</span>{" "}
                  <span className="inline-block font-mono text-[10.5px] text-muted-foreground" dir="ltr">
                    [{a.action} {a.entityType}{a.entityId ? ` #${a.entityId}` : ""}]
                  </span>
                  {a.entityType === "artwork" && a.entityId && <Link href={`/catalogue/${a.entityId}`} className="ms-2 text-xs text-accent underline">{t("auditOpenObject")}</Link>}
                </div>
                {a.detailsJson && (
                  <details>
                    <summary className="cursor-pointer text-xs text-muted-foreground">{t("auditDetails")}</summary>
                    <pre className="overflow-x-auto rounded bg-muted/50 px-3 py-2 font-mono text-[10.5px] text-muted-foreground" dir="ltr">
                      {hideSecrets(a.detailsJson)}
                    </pre>
                  </details>
                )}
              </li>
            ))}
            </ol>
            <TablePaginationFooter page={pg.page} totalPages={pg.totalPages} pageSize={pg.pageSize} totalItems={pg.totalItems} startIndex={pg.startIndex} endIndex={pg.endIndex} onPageChange={pg.setPage} onPageSizeChange={pg.setPageSize} />
          </div>
        )}
      </Panel>
    </Page>
  );
}

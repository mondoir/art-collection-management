import { say } from "@/lib/i18n/phrase";
import { usePages } from "@/features/paging/use-pages";
import {Reconcile} from "@/features/receipts/reconcile";
import { useEffect, useState } from "react";
import { Link } from "wouter";
import { ArrowDownLeft, ArrowUpRight, ArrowLeftRight, Printer } from "lucide-react";
import { type EntryExitRecord } from "@workspace/api-client-react";
import { Page, PageHeader, Panel, Pill, ResponsiveTable, SkeletonRows, ErrorState, EmptyState, Seg, Th, Td } from "@/components/kit";
import { Button } from "@/components/ui/button";
import { EntryExitForm } from "@/components/forms";
import { ReceiptDiscrepancy, ReceiptLinkActions } from "@/features/counterparties/unlink-receipt";
import { TablePaginationFooter, TableSearchBar } from "@/components/table-controls";
import { fmtDate, today } from "@/lib/format";
import { useToast } from "@/hooks/use-toast";
import { useAppRuntime } from "@/lib/settings-context";

function printEntryExitReceipt(r: EntryExitRecord): boolean {
  const w = window.open("", "_blank", "width=820,height=920");
  if (!w) return false;
  const esc = (s: string | null | undefined) =>
    String(s ?? "-").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
  w.document.write(`<!doctype html><html><head><title>${esc(r.referenceNumber)} Receipt</title>
    <style>body{font-family:Georgia,serif;padding:40px;color:#111;max-width:720px;margin:0 auto}h1{font-weight:400;margin:0 0 6px}
    .meta{font-family:monospace;font-size:12px;color:#555;margin-bottom:24px}table{width:100%;border-collapse:collapse;margin:20px 0}
    td{padding:8px 10px;border-bottom:1px solid #ddd;font-size:14px}td:first-child{width:34%;color:#555}
    .sigs{display:grid;grid-template-columns:1fr 1fr;gap:40px;margin-top:48px}.sig{border-top:1px solid #111;padding-top:8px;font-size:12px}</style>
    </head><body>
    <h1>Object ${r.recordType === "entry" ? say("Entry") : say("Exit")} Receipt</h1>
    <div class="meta">Reference: ${esc(r.referenceNumber)} · Date: ${esc(r.recordedDate)} · Status: ${esc(r.status)}</div>
    <table>
      <tr><td>Object Summary</td><td>${esc(r.objectSummary)}</td></tr>
      <tr><td>Counterparty</td><td>${esc(r.counterpartyName)} (${esc(r.counterpartyContact)})</td></tr>
      <tr><td>Owner / Depositor</td><td>${esc(r.ownerName)} / ${esc(r.depositorName)}</td></tr>
      <tr><td>Reason</td><td>${esc(r.reason)}</td></tr>
      <tr><td>Return / completion date</td><td>${esc(r.returnDate)}</td></tr>
      <tr><td>Liability &amp; Terms</td><td>${r.termsAccepted ? say("Accepted") : say("Not recorded")} · ${esc(r.liabilityTerms)}</td></tr>
      <tr><td>Risk / Handling Notes</td><td>${esc(r.riskNotes)}</td></tr>
      <tr><td>Authorised By</td><td>${esc(r.authorizedBy)}</td></tr>
    </table>
    <div class="sigs">
      <div class="sig"><strong>Counterparty / Depositor Signature</strong><br/>${esc(r.signedByCounterparty)} · ${esc(r.signedAt)}</div>
      <div class="sig"><strong>Institution Staff Signature</strong><br/>${esc(r.signedByStaff || r.authorizedBy)} · ${esc(r.signedAt)}</div>
    </div>
    </body></html>`);
  w.document.close();
  // L4: Trigger print from opener window so strict script-src 'self' CSP never blocks printing
  w.focus();
  setTimeout(() => {
    try {
      w.print();
    } catch {
      // ignore if user closed popup
    }
  }, 150);
  return true;
}

export default function EntryExit() {
  const { t, tEnum, operator } = useAppRuntime();
  const { toast } = useToast();
  const canRecord = Boolean(operator?.permissions?.canManageLoans);
  const [review,setReview]=useState<EntryExitRecord>();
  const [type, setType] = useState<"" | "entry" | "exit">("");
  const [dlg, setDlg] = useState<null | "entry" | "exit">(null);
  const pg = usePages("entry-exits", { recordType: type });
  // A link from a loan names the receipt that needs a decision.
  const { setQuery } = pg;
  useEffect(() => {
    const named = new URLSearchParams(window.location.search).get("receipt");
    if (named) setQuery(named);
  }, []);
  return (
    <Page>
      <PageHeader
        eyebrow={t("eeEyebrow")}
        title={t("eeTitle")}
        desc={t("eeDesc")}
        actions={canRecord &&
          <>
            <Button variant="outline" onClick={() => setDlg("exit")} data-testid="button-new-exit"><ArrowUpRight className="me-1.5 h-4 w-4" /> {t("eeRecordExit")}</Button>
            <Button onClick={() => setDlg("entry")} data-testid="button-new-entry"><ArrowDownLeft className="me-1.5 h-4 w-4" /> {t("eeRecordEntry")}</Button>
          </>
        }
      />
      <div className="mb-4"><Seg testid="filter-type" value={type} onChange={(v) => setType(v as "" | "entry" | "exit")} options={[{ value: "", label: t("eeAllReceipts") }, { value: "entry", label: t("eeEntries") }, { value: "exit", label: t("eeExits") }]} /></div>
      <Panel>
        {pg.isLoading ? <SkeletonRows /> : pg.isError ? <ErrorState onRetry={() => pg.refetch()} /> : !pg.totalItems && !pg.query ? <EmptyState icon={<ArrowLeftRight className="h-6 w-6" />} title={t("eeEmpty")} body="" action={canRecord ? <Button onClick={() => setDlg(type === "exit" ? "exit" : "entry")}>{t(type === "exit" ? "eeRecordExit" : "eeRecordEntry")}</Button> : undefined} /> : (
          <div>
            <TableSearchBar query={pg.query} onChange={pg.setQuery} placeholder={say("Search receipt number, object, or depositor...")} total={pg.totalItems} />
            <ResponsiveTable><table className="w-full"><thead className="border-b border-border bg-muted/40"><tr><Th></Th><Th>{t("eeColRef")}</Th><Th>{t("object")}</Th><Th>{t("eeColCounterparty")}</Th><Th>{t("eeColReason")}</Th><Th>{t("eeColRecorded")}</Th><Th>{t("eeColReturn")}</Th><Th>{t("status")}</Th><Th>{say("Receipt")}</Th></tr></thead>
              <tbody className="divide-y divide-border">{pg.pageItems.map((r) => (
                <tr key={r.id} className="row-link" data-testid={`row-entry-exit-${r.id}`}>
                  <Td>{r.recordType === "entry" ? <ArrowDownLeft className="h-4 w-4 text-[hsl(168_40%_34%)]" /> : <ArrowUpRight className="h-4 w-4 text-accent" />}</Td>
                  <Td className="whitespace-nowrap font-mono text-xs" dir="ltr">{r.referenceNumber}</Td>
                  <Td className="min-w-[160px]">{r.artworkId ? <Link href={`/catalogue/${r.artworkId}`} className="font-display hover:underline">{r.artworkTitle}</Link> : null}{r.objectSummary !== r.artworkTitle && <div className="text-xs text-muted-foreground">{r.objectSummary}</div>}</Td>
                  <Td className="min-w-[150px] text-sm">{r.counterpartyName}<div className="text-xs text-muted-foreground">{r.counterpartyContact}</div></Td>
                  <Td className="whitespace-nowrap text-xs">{tEnum(r.reason)}<ReceiptDiscrepancy receipt={r} /></Td>
                  <Td className="whitespace-nowrap font-mono text-xs" dir="ltr">{fmtDate(r.recordedDate)}</Td>
                  <Td className="whitespace-nowrap font-mono text-xs" dir="ltr">{r.returnDate ? fmtDate(r.returnDate) : "-"}{r.returnDate && r.returnDate < today() && ["received", "open", "dispatched"].includes(r.status) && <div className="font-sans text-destructive">{t("dueOverdue")}</div>}</Td>
                  <Td className="whitespace-nowrap"><Pill value={r.status} />{canRecord&&["received","dispatched","open"].includes(r.status)&&<Button className="ms-2 min-h-11" variant="outline" onClick={()=>setReview(r)}>{say("Check custody")}</Button>}{canRecord&&<ReceiptLinkActions receipt={r}/>}</Td>
                  <Td className="whitespace-nowrap"><Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => { if (!printEntryExitReceipt(r)) toast({ title: t("eePrintBlocked"), variant: "destructive" }); }}><Printer className="me-1 h-3 w-3" />{say("Print")}</Button></Td>
                </tr>))}</tbody></table></ResponsiveTable>
            <TablePaginationFooter page={pg.page} totalPages={pg.totalPages} pageSize={pg.pageSize} totalItems={pg.totalItems} startIndex={pg.startIndex} endIndex={pg.endIndex} onPageChange={pg.setPage} onPageSizeChange={pg.setPageSize} />
          </div>
        )}
      </Panel>
      {review&&<Reconcile receipt={review} onClose={()=>setReview(undefined)}/>}
      {dlg && <EntryExitForm open defaultType={dlg} onOpenChange={(o) => !o && setDlg(null)} />}
    </Page>
  );
}

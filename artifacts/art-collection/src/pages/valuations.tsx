import { say } from "@/lib/i18n/phrase";
import { useState } from "react";
import { Link } from "wouter";
import { Plus, Coins, FileText } from "lucide-react";
import { usePages } from "@/features/paging/use-pages";
import { useGetValuationTotals } from "@workspace/api-client-react";
import { Page, PageHeader, Panel, ResponsiveTable, SkeletonRows, ErrorState, EmptyState, Seg, Th, Td } from "@/components/kit";
import { Button } from "@/components/ui/button";
import { ValuationForm } from "@/components/forms";
import { TablePaginationFooter, TableSearchBar } from "@/components/table-controls";
import { fmtDate, today, VAL_TYPES } from "@/lib/format";
import { safeHref } from "@/lib/safe-url";
import { useAppRuntime } from "@/lib/settings-context";

export default function Valuations() {
  const { formatMoney, operator, t, tEnum } = useAppRuntime();
  const canView = operator?.permissions.canViewValuations ?? false;
  const canManage = operator?.permissions.canViewValuations ?? false;
  const [open, setOpen] = useState(false);
  const [type, setType] = useState("");
  const pg = usePages("valuations", { valuationType: type }, canView);
  const ledger = useGetValuationTotals({ query: { enabled: canView } });
  const totals = VAL_TYPES.map(
    (vt) => [vt, (ledger.data ?? []).filter((row) => row.valuationType === vt)] as const,
  );
  // Past its date and coming up are different jobs.
  const renewal = (d?: string | null) => {
    if (!d) return null;
    if (d < today()) return "dueOverdue" as const;
    return new Date(d).getTime() - new Date(today()).getTime() <= 90 * 86_400_000 ? ("dueSoon" as const) : null;
  };
  return (
    <Page>
      <PageHeader
        eyebrow={t("valEyebrow")}
        title={t("valTitle")}
        desc={t("valDesc")}
        actions={canManage ? <Button onClick={() => setOpen(true)} data-testid="button-new-valuation"><Plus className="me-1.5 h-4 w-4" /> {t("valAddBtn")}</Button> : undefined}
      />
      {!canView ? (
        <Panel>
          <EmptyState
            icon={<Coins className="h-6 w-6" />}
            title={t("inRestricted")}
            body={t("deniedBody")}
          />
        </Panel>
      ) : (
        <>
      <div className="mb-5 grid grid-cols-2 gap-px overflow-hidden rounded-md border border-card-border bg-card-border md:grid-cols-4">
        {totals.map(([vt, grouped]) => (
          <div key={vt} className="bg-card px-5 py-4">
            <div className="eyebrow">{tEnum(vt)}</div>
            <div className="mt-1 space-y-0.5 break-words font-display text-xl font-light" dir="ltr">
              {ledger.isLoading ? t("loading") : ledger.isError ? <Button variant="outline" size="sm" onClick={() => ledger.refetch()}>{t("retry")}</Button> : grouped.length === 0 ? <span className="text-sm text-muted-foreground">{t("notRecorded")}</span> : grouped.map((g) => <div key={g.currency}>{formatMoney(g.total, g.currency)}</div>)}
            </div>
          </div>
        ))}
      </div>
      <div className="mb-4"><Seg testid="filter-valuation" value={type} onChange={setType} options={[{ value: "", label: t("valAllTypes") }, ...VAL_TYPES.map((vt) => ({ value: vt, label: tEnum(vt) }))]} /></div>
      <Panel>
        {pg.isLoading ? <SkeletonRows /> : pg.isError ? <ErrorState onRetry={() => pg.refetch()} /> : !pg.totalItems && !pg.query ? <EmptyState icon={<Coins className="h-6 w-6" />} title={t("valEmpty")} body="" action={canManage ? <Button onClick={() => setOpen(true)}>{t("valAddBtn")}</Button> : undefined} /> : (
          <div>
            <TableSearchBar query={pg.query} onChange={pg.setQuery} placeholder={say("Search object, valuer, or VAT treatment...")} total={pg.totalItems} />
            <ResponsiveTable><table className="w-full"><thead className="border-b border-border bg-muted/40"><tr><Th>{t("date")}</Th><Th>{t("object")}</Th><Th>{t("type")}</Th><Th className="text-end">{t("valColAmount")}</Th><Th>{t("valColValuer")}</Th><Th>{t("valColVat")}</Th><Th>{t("valColRenewal")}</Th></tr></thead>
              <tbody className="divide-y divide-border">{pg.pageItems.map((v) => (
                <tr key={v.id} className="row-link" data-testid={`row-valuation-${v.id}`}>
                  <Td className="whitespace-nowrap font-mono text-xs" dir="ltr">{fmtDate(v.valuationDate)}</Td>
                  <Td className="min-w-[160px]"><Link href={`/catalogue/${v.artworkId}`} className="font-display hover:underline">{v.artworkTitle}</Link><div className="whitespace-nowrap font-mono text-[11px] text-muted-foreground" dir="ltr">{v.accessionNumber}</div></Td>
                  <Td className="whitespace-nowrap text-xs">{tEnum(v.valuationType)}</Td>
                  <Td className="whitespace-nowrap text-end font-mono" dir="ltr">{v.valuationType === "valuation_withdrawn" ? <span className="font-sans text-xs italic text-muted-foreground">{say("Withdrawn")}</span> : formatMoney(v.amountAed, v.currency)}</Td>
                  <Td className="min-w-[140px] text-xs">{v.valuerName}<div className="text-muted-foreground">{v.valuerOrganization}</div></Td>
                  <Td className="min-w-[140px] max-w-[220px] text-xs text-muted-foreground">{v.vatTreatment ?? t("notRecorded")}</Td>
                  <Td className={`whitespace-nowrap font-mono text-xs ${renewal(v.renewalDueDate) === "dueOverdue" ? "text-destructive" : ""}`} dir="ltr">
                    <div>{fmtDate(v.renewalDueDate)}</div>
                    {renewal(v.renewalDueDate) && <div className="font-sans text-[11px]">{t(renewal(v.renewalDueDate)!)}</div>}
                    {safeHref(v.documentUrl) && (
                      <a
                        href={safeHref(v.documentUrl)!}
                        target="_blank"
                        rel="noreferrer"
                        className="mt-1 inline-flex items-center gap-1 font-sans text-[11px] text-accent hover:underline"
                      >
                        <FileText className="h-3 w-3" />{" "}{say("PDF")}</a>
                    )}
                  </Td>
                </tr>))}</tbody></table></ResponsiveTable>
            <TablePaginationFooter page={pg.page} totalPages={pg.totalPages} pageSize={pg.pageSize} totalItems={pg.totalItems} startIndex={pg.startIndex} endIndex={pg.endIndex} onPageChange={pg.setPage} onPageSizeChange={pg.setPageSize} />
          </div>
        )}
      </Panel>
        </>
      )}
      {canManage && open && <ValuationForm open onOpenChange={setOpen} />}
    </Page>
  );
}

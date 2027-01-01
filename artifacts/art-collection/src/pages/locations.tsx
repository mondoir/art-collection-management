import { locationName } from "@/lib/location-label";
import { say } from "@/lib/i18n/phrase";
import { useState } from "react";
import { Link } from "wouter";
import { Plus, MoveRight, Thermometer, Droplets, Warehouse, QrCode } from "lucide-react";
import { usePages } from "@/features/paging/use-pages";
import { useListLocations } from "@workspace/api-client-react";
import { Page, PageHeader, Panel, Pill, ResponsiveTable, SkeletonRows, ErrorState, EmptyState, Th, Td } from "@/components/kit";
import { Button } from "@/components/ui/button";
import { LocationForm, MovementForm } from "@/components/forms";
import { TablePaginationFooter, TableSearchBar } from "@/components/table-controls";
import { fmtDate } from "@/lib/format";
import { useAppRuntime } from "@/lib/settings-context";

export default function Locations() {
  const { operator, t, tEnum } = useAppRuntime();
  const canMutate = operator?.permissions.canMutateCatalogue ?? false;
  const [dlg, setDlg] = useState<null | "loc" | "move">(null);
  const locs = useListLocations();
  const pg = usePages("movements");
  const [find, setFind] = useState("");
  const places = locs.data ?? [];
  const found = places.filter((l) => `${l.code} ${l.name} ${l.building ?? ""} ${l.room ?? ""}`.toLowerCase().includes(find.trim().toLowerCase()));
  // A routine movement needs somewhere internal to go. Loans have their own procedure.
  const canMove = places.some((l) => l.locationType !== "external_loan");
  return (
    <Page>
      <PageHeader
        eyebrow={t("locEyebrow")}
        title={t("locTitle")}
        desc={t("locDesc")}
        actions={
          <>
            <Link href="/labels?locations=all" className="inline-flex min-h-11 items-center rounded border border-border px-3 text-sm" data-testid="link-location-labels"><QrCode className="me-1.5 h-4 w-4" />{say("Print labels")}</Link>
          {canMutate ? (
            <>
              <Button variant="outline" onClick={() => setDlg("loc")} data-testid="button-new-location"><Plus className="me-1.5 h-4 w-4" /> {t("locAddBtn")}</Button>
              <Button onClick={() => setDlg("move")} disabled={!canMove} data-testid="button-new-movement"><MoveRight className="me-1.5 h-4 w-4" /> {t("locMoveBtn")}</Button>
            </>
          ) : null}
          </>
        }
      />
      {locs.isLoading ? <Panel><SkeletonRows /></Panel> : locs.isError ? <Panel><ErrorState onRetry={() => locs.refetch()} /></Panel> : !locs.data?.length ? (
        <Panel><EmptyState icon={<Warehouse className="h-6 w-6" />} title={t("locNoLocations")} body="" action={canMutate ? <Button onClick={() => setDlg("loc")}>{t("locAddBtn")}</Button> : undefined} /></Panel>
      ) : (
        <>
        <input className="inp mb-3 max-w-sm" type="search" value={find} onChange={(e) => setFind(e.target.value)} placeholder={t("locFind")} aria-label={t("locFind")} data-testid="input-find-location" />
        {!found.length && <p className="text-sm text-muted-foreground" role="status">{t("locNoMatch")}</p>}
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {found.map((l) => (
            <Link key={l.id} href={`/catalogue?location=${l.id}`} data-testid={`card-location-${l.id}`} className="group relative overflow-hidden rounded-md border border-card-border bg-card p-5 transition-all hover:-translate-y-0.5 hover:shadow-[0_18px_40px_-28px_hsl(224_48%_20%/.5)]">
              <div className="flex items-start justify-between"><span className="font-mono text-xs text-accent" dir="ltr">{l.locationType === "external_loan" ? "" : l.code}</span>{l.securityTier && <Pill value={l.securityTier} />}</div>
              <h3 className="mt-2 font-display text-xl leading-tight">{locationName(l.name)}</h3>
              <p className="text-xs text-muted-foreground">{[tEnum(l.locationType), [l.building, l.floor, l.room].filter(Boolean).join(", ")].filter(Boolean).join(" : ")}</p>
              <div className="mt-4 flex items-end justify-between border-t border-border pt-3">
                <div className="flex gap-4 font-mono text-xs text-muted-foreground" dir="ltr">
                  {l.temperatureTargetC != null && <span className="flex items-center gap-1"><Thermometer className="h-3.5 w-3.5" />{l.temperatureTargetC}°C</span>}
                  {l.humidityTargetPct != null && <span className="flex items-center gap-1"><Droplets className="h-3.5 w-3.5" />{l.humidityTargetPct}%</span>}
                </div>
                <div className="text-end"><div className="font-display text-2xl leading-none">{l.objectCount}</div><div className="eyebrow">{t("locObjects")}</div></div>
              </div>
              <span className="sr-only">{t("locShowObjects", { name: l.name, count: l.objectCount })}</span>
            </Link>
          ))}
        </div>
        </>
      )}
      <Panel title={t("locHistoryTitle")} eyebrow={t("locHistoryEyebrow")} className="mt-6">
        {pg.isLoading ? <SkeletonRows /> : pg.isError ? <ErrorState onRetry={() => pg.refetch()} /> : !pg.totalItems && !pg.query ? <EmptyState icon={<MoveRight className="h-6 w-6" />} title={t("locNoMovements")} body="" /> : (
          <div>
            <TableSearchBar query={pg.query} onChange={pg.setQuery} placeholder={say("Search object, route, reason, or authoriser...")} total={pg.totalItems} />
            <ResponsiveTable><table className="w-full"><thead className="border-b border-border bg-muted/40"><tr><Th>{t("date")}</Th><Th>{t("object")}</Th><Th>{t("locColRoute")}</Th><Th>{t("locColReason")}</Th><Th>{t("locColAuth")}</Th><Th>{t("locColReturn")}</Th></tr></thead>
              <tbody className="divide-y divide-border">{pg.pageItems.map((m) => (
                <tr key={m.id} className="row-link" data-testid={`row-movement-${m.id}`}>
                  <Td className="whitespace-nowrap font-mono text-xs" dir="ltr">{fmtDate(m.movedAt)}</Td>
                  <Td className="min-w-[160px]"><Link href={`/catalogue/${m.artworkId}`} className="hover:underline"><span className="whitespace-nowrap font-mono text-xs text-accent" dir="ltr">{m.accessionNumber}</span> <span className="font-display">{m.artworkTitle}</span></Link></Td>
                  <Td className="min-w-[180px] text-xs"><span className="text-muted-foreground">{m.fromLocationName ? locationName(m.fromLocationName) : t("locOrigin")}</span> <MoveRight className="mx-1 inline h-3 w-3 text-accent rtl:rotate-180" /> <b className="font-medium">{locationName(m.toLocationName ?? "")}</b></Td>
                  <Td className="min-w-[140px] text-xs">{m.reason}</Td>
                  <Td className="min-w-[130px] text-xs">{m.authorizedBy}{m.handlerName && <span className="text-muted-foreground"> / {m.handlerName}</span>}</Td>
                  <Td className="whitespace-nowrap font-mono text-xs" dir="ltr">{m.plannedReturnDate ? fmtDate(m.plannedReturnDate) : "-"}</Td>
                </tr>))}</tbody></table></ResponsiveTable>
            <TablePaginationFooter page={pg.page} totalPages={pg.totalPages} pageSize={pg.pageSize} totalItems={pg.totalItems} startIndex={pg.startIndex} endIndex={pg.endIndex} onPageChange={pg.setPage} onPageSizeChange={pg.setPageSize} />
          </div>
        )}
      </Panel>
      {dlg === "loc" && <LocationForm open onOpenChange={(o) => !o && setDlg(null)} />}
      {dlg === "move" && <MovementForm open onOpenChange={(o) => !o && setDlg(null)} />}
    </Page>
  );
}

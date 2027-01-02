import { useClassifications } from "@/lib/use-classifications";
import { locationLabel, locationName } from "@/lib/location-label";
import { useHistoryState } from "@/lib/use-history-state";
import {usePages} from "@/features/paging/use-pages";
import { useMemo, useState } from "react";
import { say } from "@/lib/i18n/phrase";
import { Link, useLocation, useSearch } from "wouter";
import { Plus, Search, Library, ImageOff, QrCode } from "lucide-react";
import {  useListLocations, type ListArtworksParams } from "@workspace/api-client-react";
import { Page, PageHeader, Panel, Pill, ResponsiveTable, SkeletonRows, ErrorState, EmptyState, Options, Th, Td } from "@/components/kit";
import { Button } from "@/components/ui/button";
import { ArtworkForm } from "@/components/forms";
import { TablePaginationFooter } from "@/components/table-controls";
import { ARTWORK_STATUSES, GRADES } from "@/lib/format";
import { useAppRuntime } from "@/lib/settings-context";

const SHOW_LABEL = {
  all: "dashObjects", accessioned: "dashAccessioned", on_display: "dashOnDisplay", in_storage: "catShowStorage", loaned_out: "dashLoanedOut", loaned_in: "dashLoanedIn",
  conservation: "dashInConservation", published: "dashPublishedWeb", unlocated: "catShowUnlocated", unverified: "catShowUnverified", incomplete: "catShowIncomplete",
} as const;

export default function Catalogue() {
  const { formatMoney, t, tEnum, operator } = useAppRuntime();
  const isSuperAdmin = operator?.user.role === "super_admin";
  const canMutate = Boolean(operator?.permissions.canMutateCatalogue);
  const [, nav] = useLocation();
  const [search, setSearch] = useHistoryState("catalogue.search", "");
  const [status, setStatus] = useHistoryState("catalogue.status", "");
  const [classification, setClassification] = useHistoryState("catalogue.classification", "");
  const [grade, setGrade] = useHistoryState("catalogue.grade", "");
  const query = new URLSearchParams(useSearch());
  const [loc, setLoc] = useHistoryState("catalogue.loc", query.get("location") ?? "");
  const [open, setOpen] = useState(false);
  const classifications = useClassifications();
  // A figure on the overview opens here, counted by the same rule.
  const show = (query.get("show") ?? "") as ListArtworksParams["show"] | "";
  const params = useMemo<ListArtworksParams>(() => ({
    ...(show ? { show } : {}),
    ...(search ? { search } : {}), ...(status ? { status } : {}), ...(classification ? { classification } : {}), ...(grade ? { conditionGrade: grade } : {}), ...(loc ? { locationId: Number(loc) } : {}),
  }), [show, search, status, classification, grade, loc]);
  const pg=usePages("artworks",{...params});
  const {pageItems:data,isLoading,isError,refetch}=pg;
  const { data: locations, isError: locationsFailed, refetch: reloadLocations } = useListLocations();
  const createAction = isSuperAdmin ? (
    <Button onClick={() => setOpen(true)} data-testid="button-new-artwork">
      <Plus className="me-1.5 h-4 w-4" /> {t("catAddBtn")}
    </Button>
  ) : canMutate ? (
    <Button onClick={() => nav("/intake")} data-testid="button-goto-intake">
      <Plus className="me-1.5 h-4 w-4" /> {t("navIntake")}
    </Button>
  ) : undefined;
  const clearFilters = () => {
    setSearch(""); setStatus(""); setClassification(""); setGrade(""); setLoc("");
    if (show || query.has("location")) nav("/catalogue");
  };
  const filtered = Object.keys(params).length > 0;

  return (
    <Page>
      <PageHeader
        eyebrow={t("catEyebrow")}
        title={t("catTitle")}
        desc={t("catDesc")}
        actions={
          <>
            <Link href={`/labels?objects=${pg.pageItems.map((a) => a.id).join(",")}`} className="inline-flex min-h-11 items-center rounded border border-border px-3 text-sm" data-testid="link-catalogue-labels"><QrCode className="me-1.5 h-4 w-4" />{say("Print labels")}</Link>
            {createAction}
          </>
        }
      />
      <div className="mb-4 grid gap-2 md:grid-cols-[1.6fr_repeat(4,1fr)]">
        <div className="relative"><Search className="pointer-events-none absolute start-3 top-2.5 h-4 w-4 text-muted-foreground" /><input className="inp !ps-9" placeholder={t("catSearchPlaceholder")} aria-label={t("catSearchPlaceholder")} value={search} onChange={(e) => setSearch(e.target.value)} data-testid="input-search" /></div>
        <select className="inp" value={status} onChange={(e) => setStatus(e.target.value)} data-testid="select-status" aria-label={t("catAllStatuses")}><Options blank={t("catAllStatuses")} list={ARTWORK_STATUSES.filter((s) => s !== "deaccessioned")} /><option value="in_transit">{say("At a transit location")}</option><optgroup label={say("No longer in the collection")}><Options list={["deaccessioned"]} /></optgroup></select>
        <select className="inp" value={classification} onChange={(e) => setClassification(e.target.value)} data-testid="select-classification" aria-label={t("catAllClassifications")}><Options blank={t("catAllClassifications")} list={classifications} /></select>
        <select className="inp" value={grade} onChange={(e) => setGrade(e.target.value)} data-testid="select-grade" aria-label={t("catAnyCondition")}><Options blank={t("catAnyCondition")} list={GRADES} /></select>
        <select className="inp" value={loc} onChange={(e) => setLoc(e.target.value)} data-testid="select-location-filter" aria-label={t("catAnyLocation")}><option value="">{t("catAnyLocation")}</option>{locations?.map((l) => <option key={l.id} value={l.id}>{locationLabel(l)}</option>)}</select>
      </div>
      {filtered && (
        <div className="mb-3 flex flex-wrap items-center gap-3 text-sm" role="status" data-testid="text-active-filter">
          {show && show !== "all" && <span>{t(SHOW_LABEL[show])}</span>}
          {!isLoading && !isError && <span className="text-muted-foreground">{t("catResults", { count: pg.totalItems })}</span>}
          <Button type="button" variant="outline" size="sm" onClick={clearFilters} data-testid="button-reset-filters">{t("catClearFilters")}</Button>
        </div>
      )}
      {locationsFailed && (
        <p role="alert" className="mb-3 text-sm text-destructive">
          {t("catLocationsFailed")} <button type="button" className="underline" onClick={() => void reloadLocations()}>{t("retry")}</button>
        </p>
      )}
      <Panel>
        {isLoading ? <SkeletonRows rows={8} /> : isError ? <ErrorState onRetry={() => refetch()} /> : !data?.length ? (
          <EmptyState icon={<Library className="h-6 w-6" />} title={filtered ? t("catEmptyFiltered") : t("catEmptyAll")} body=""
            action={filtered ? <Button variant="outline" onClick={clearFilters} data-testid="button-clear-filters">{t("catClearFilters")}</Button> : createAction} />
        ) : (
          <div>
          <ResponsiveTable>
            <table className="w-full">
              <thead className="border-b border-border bg-muted/40">
                <tr>
                  <Th>{t("catColAccession")}</Th>
                  <Th>{t("catColObject")}</Th>
                  <Th>{t("catColClassification")}</Th>
                  <Th>{t("catColLocation")}</Th>
                  <Th>{t("catColCondition")}</Th>
                  <Th>{t("catColStatus")}</Th>
                  <Th className="text-end">{t("catColValuation")}</Th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {pg.pageItems.map((a) => (
                  <tr key={a.id} onClick={() => nav(`/catalogue/${a.id}`)} className="row-link cursor-pointer" data-testid={`row-artwork-${a.id}`}>
                    <Td className="whitespace-nowrap font-mono text-xs text-accent" dir="ltr">{a.accessionNumber ?? a.objectNumber}</Td>
                    <Td className="min-w-[200px]">
                      <div className="flex items-center gap-3">
                        <div className="h-10 w-10 shrink-0 overflow-hidden rounded-sm border border-border bg-muted">{a.imageUrl ? <img src={a.imageUrl.replace(/^(\/api\/media\/[^/]+)\/display$/, "$1/thumb")} alt="" loading="lazy" className="h-full w-full object-cover" /> : <ImageOff className="m-3 h-4 w-4 text-muted-foreground" />}</div>
                        <div className="min-w-0"><Link href={`/catalogue/${a.id}`} onClick={(e) => e.stopPropagation()} title={a.title} className="block truncate font-display text-[15px] hover:underline">{a.title}</Link><div className="truncate text-xs text-muted-foreground">{a.artistMaker}{a.creationDate && `, ${a.creationDate}`}</div></div>
                      </div>
                    </Td>
                    <Td className="whitespace-nowrap text-muted-foreground">{tEnum(a.classification)}</Td>
                    <Td className="min-w-[140px] text-xs">{a.currentLocationName ? locationName(a.currentLocationName) : t("catUnlocated")}</Td>
                    <Td className="whitespace-nowrap"><Pill value={a.conditionGrade} /></Td>
                    <Td className="whitespace-nowrap"><Pill value={a.status} /></Td>
                    <Td className="whitespace-nowrap text-end font-mono text-xs" dir="ltr">{operator?.permissions.canViewValuations ? formatMoney(a.valuationAed, a.valuationCurrency) : t("inRestricted")}</Td>
                  </tr>
                ))}
              </tbody>
            </table>
          </ResponsiveTable>
            <TablePaginationFooter
              page={pg.page}
              totalPages={pg.totalPages}
              pageSize={pg.pageSize}
              totalItems={pg.totalItems}
              startIndex={pg.startIndex}
              endIndex={pg.endIndex}
              onPageChange={pg.setPage}
              onPageSizeChange={pg.setPageSize}
            />
          </div>
        )}
      </Panel>
      {open && <ArtworkForm open={open} onOpenChange={setOpen} onCreated={(id) => nav(`/catalogue/${id}`)} />}
    </Page>
  );
}

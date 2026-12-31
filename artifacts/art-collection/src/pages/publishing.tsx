import {usePages} from "@/features/paging/use-pages";
import { DemoPublicApi } from "@/components/demo-public-api";
import { ApiAccess } from "@/features/publication/api-access";
import {PublicationReviewButton} from "@/features/publication/review";
import { useState } from "react";
import { Link } from "wouter";
import { useQueryClient } from "@tanstack/react-query";
import { useUpdateArtwork, getListArtworksQueryKey } from "@workspace/api-client-react";
import { Page, PageHeader, Panel, ResponsiveTable, Th, Td, SkeletonRows } from "@/components/kit";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { TablePaginationFooter, TableSearchBar } from "@/components/table-controls";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { useAppRuntime } from "@/lib/settings-context";
import { RIGHTS_STATEMENTS, errMsg } from "@/lib/format";
import { StandardExports } from "@/features/exports/standards-panel";

export default function Publishing() {
  const { operator, t, tEnum, tError } = useAppRuntime();
  const canManageKeys = operator?.permissions.canManageApiKeys ?? false;
  const canReview = canManageKeys || operator?.user.role === "registrar";
  const pg=usePages("artworks",{},canReview);
  const artLoading=pg.isLoading;
  const [rightsChange, setRightsChange] = useState<{ id: number; title: string; rightsStatement: string; revision?: number } | null>(null);
  const qc = useQueryClient();
  const { toast } = useToast();

  const updateArt = useUpdateArtwork({
    mutation: {
      onSuccess: () => {
        qc.invalidateQueries({ queryKey: getListArtworksQueryKey() });
        toast({ title: t("pubToastUpdated") });
      },
      onError: (e) => {
        // The list may be stale: show what is saved now.
        qc.invalidateQueries({ queryKey: getListArtworksQueryKey() });
        toast({ title: t("pubToastUpdateFailed"), description: tError(e, errMsg(e)), variant: "destructive" });
      },
    },
  });
  const saveRights = (change: { id: number; rightsStatement: string; revision?: number }) =>
    updateArt.mutate({ id: change.id, data: { rightsStatement: change.rightsStatement, revision: change.revision } });

  const publishedCount = pg.published;


  if (!operator) {
    return (
      <Page>
        <SkeletonRows rows={5} />
      </Page>
    );
  }

  if (!canReview) {
    return (
      <Page>
        <PageHeader
          eyebrow={t("pubEyebrow")}
          title={t("settingsAdminBlockedTitle")}
          desc={t("settingsAdminBlockedDesc", { role: tEnum(operator?.user.role) })}
        />
        <div className="max-w-xl rounded border border-destructive/30 bg-destructive/5 p-6 space-y-4">
          <p className="text-sm text-destructive">{t("settingsAdminBlockedDesc", { role: tEnum(operator?.user.role) })}</p>
          <Link href="/">
            <Button variant="outline" size="sm">
              {t("settingsAdminBlockedAction")}
            </Button>
          </Link>
        </div>
      </Page>
    );
  }

  return (
    <Page>
      <PageHeader
        eyebrow={t("pubEyebrow")}
        title={t("pubTitle")}
        desc={t("pubDesc")}
      />

      <div className="mb-5">
        <Panel title={t("pubCollectionTitle")} eyebrow={`${publishedCount} / ${pg.totalItems} ${t("pubPublishedCount")}`}>
              <TableSearchBar query={pg.query} onChange={pg.setQuery} placeholder={t("pubSearchPlaceholder")} total={pg.totalItems} />
          {pg.isError?<Button onClick={()=>pg.refetch()}>{t("retry")}</Button>:artLoading ? (
            <SkeletonRows rows={4} />
          ) : (
            <div>

              <ResponsiveTable>
                <table className="w-full">
                  <thead className="border-b border-border bg-muted/40">
                    <tr>
                      <Th>{t("object")}</Th>
                      <Th>{t("pubColSlug")}</Th>
                      <Th>{t("pubColRights")}</Th>
                      <Th className="text-end">{t("pubColWebApi")}</Th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {pg.pageItems.map((a) => (
                    <tr key={a.id} data-testid={`row-publish-${a.id}`}>
                      <Td>
                        <div className="font-medium">{a.title}</div>
                        <div className="font-mono text-xs text-muted-foreground" dir="ltr">{a.accessionNumber ?? a.objectNumber} : {a.artistMaker}</div>
                      </Td>
                      <Td className="font-mono text-xs text-muted-foreground" dir="ltr">/{a.publicSlug || a.id}</Td>
                      <Td>
                        <select
                          className="inp min-h-11 !py-1 text-xs"
                          disabled={updateArt.isPending} aria-label={`${t("pubColRights")}: ${a.title}`}
                          value={a.rightsStatement ?? ""}
                          onChange={(e) => {
                            const change = { id: a.id, title: a.title, rightsStatement: e.target.value, revision: a.revision };
                            // Changing rights withdraws a published object, so that is said first.
                            if (a.isPublished) setRightsChange(change);
                            else saveRights(change);
                          }}
                        >
                          <option value="">{t("clearMissing")}</option>
                          {a.rightsStatement&&!RIGHTS_STATEMENTS.some(r=>r===a.rightsStatement)&&<option value={a.rightsStatement}>{a.rightsStatement}</option>}
                          {RIGHTS_STATEMENTS.map((r) => (
                            <option key={r} value={r}>{r}</option>
                          ))}
                        </select>
                      </Td>
                      <Td className="text-end">
                        <PublicationReviewButton key={a.rightsStatement} id={a.id} title={a.title} published={Boolean(a.isPublished)} />
                      </Td>
                    </tr>
                  ))}
                  </tbody>
                </table>
              </ResponsiveTable>
              <TablePaginationFooter page={pg.page} totalPages={pg.totalPages} pageSize={pg.pageSize} totalItems={pg.totalItems} startIndex={pg.startIndex} endIndex={pg.endIndex} onPageChange={pg.setPage} onPageSizeChange={pg.setPageSize} />
            </div>
          )}
        </Panel>

      </div>

      <div className="mb-5"><StandardExports /></div>
      {canManageKeys && <ApiAccess />}
      {canManageKeys && <DemoPublicApi />}
      <ConfirmDialog
        open={Boolean(rightsChange)}
        onOpenChange={(open) => !open && setRightsChange(null)}
        title={t("pubRightsConfirmTitle")}
        description={rightsChange ? t("pubRightsConfirmBody", { title: rightsChange.title }) : ""}
        confirmLabel={t("pubRightsConfirmDo")}
        variant="destructive"
        pending={updateArt.isPending}
        onConfirm={() => {
          if (rightsChange) saveRights(rightsChange);
          setRightsChange(null);
        }}
      />
    </Page>
  );
}

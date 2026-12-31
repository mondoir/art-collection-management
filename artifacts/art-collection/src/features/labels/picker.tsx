import { Panel, SkeletonRows, ErrorState } from "@/components/kit";
import { Button } from "@/components/ui/button";
import { TablePaginationFooter } from "@/components/table-controls";
import { usePages } from "@/features/paging/use-pages";
import { say } from "@/lib/i18n/phrase";
import { useAppRuntime } from "@/lib/settings-context";

/** Ticks stay while the list is searched and paged. */
export function ObjectPicker({ chosen, limit, onChange }: { chosen: number[]; limit: number; onChange: (ids: number[]) => void }) {
  const { t } = useAppRuntime();
  const pg = usePages("artworks", {});
  const picked = new Set(chosen);
  const set = (ids: number[], on: boolean) => {
    for (const id of ids) on ? picked.add(id) : picked.delete(id);
    onChange([...picked].slice(0, limit));
  };
  return (
    <Panel title={say("Objects")}>
      <div className="space-y-3 p-5">
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" size="sm" onClick={() => set(pg.pageItems.map((a) => a.id), true)} data-testid="button-pick-page">{say("Select this page")}</Button>
        <Button type="button" variant="outline" size="sm" disabled={!chosen.length} onClick={() => onChange([])}>{say("Clear selection")}</Button>
      </div>
        <input type="search" className="inp max-w-sm" aria-label={t("search")} placeholder={t("search")} value={pg.query} onChange={(e) => pg.setQuery(e.target.value)} />
        <p role="status" className="text-sm text-muted-foreground">{say("{count} selected, at most {limit}.", { count: chosen.length, limit })}</p>
        {pg.isLoading ? <SkeletonRows /> : pg.isError ? <ErrorState onRetry={() => pg.refetch()} /> : (
          <ul className="divide-y divide-border">
            {pg.pageItems.map((a) => (
              <li key={a.id}>
                <label className="flex min-h-11 items-center gap-3 text-sm">
                  <input type="checkbox" checked={picked.has(a.id)} onChange={(e) => set([a.id], e.target.checked)} data-testid={`check-label-${a.id}`} />
                  <bdi className="font-mono text-xs">{a.accessionNumber ?? a.objectNumber}</bdi> <span className="min-w-0 truncate">{a.title}</span>
                </label>
              </li>
            ))}
          </ul>
        )}
        <TablePaginationFooter page={pg.page} totalPages={pg.totalPages} pageSize={pg.pageSize} totalItems={pg.totalItems} startIndex={pg.startIndex} endIndex={pg.endIndex} onPageChange={pg.setPage} onPageSizeChange={pg.setPageSize} />
      </div>
    </Panel>
  );
}

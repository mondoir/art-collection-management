import { useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { apiJson } from "@/components/system-ops/types";
import { Button } from "@/components/ui/button";
import { OUTSTANDING, type OpenItem, type Track } from "./steps";
import { errMsg } from "@/lib/format";
import { say } from "@/lib/i18n/phrase";
import { useKeepInRange } from "@/features/paging/keep-in-range";
import { useAppRuntime } from "@/lib/settings-context";

const PAGE = 10;

export function Outstanding({ steps }: { steps: OpenItem["outstanding"] }) {
  const { t } = useAppRuntime();
  return (
    <span className="text-xs text-muted-foreground">
      {steps.length ? `${t("inMissing")}: ${steps.map((step) => t(OUTSTANDING[step])).join(" · ")}` : t("sysStepDone")}
    </span>
  );
}

/** Everything still to be finished, searchable and paged. */
export function OpenList({ track, onChoose }: { track: Track; onChoose: (id: number, track?: Track, receipt?: number | null) => void }) {
  const { t } = useAppRuntime();
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const list = useQuery({
    queryKey: ["intake-open", track, q, page],
    queryFn: () => apiJson<{ total: number; items: OpenItem[] }>(`/intake/open?${new URLSearchParams({ track, q, page: String(page) })}`),
    placeholderData: keepPreviousData,
    staleTime: 0,
    gcTime: 0,
  });
  const pages = list.data ? Math.max(1, Math.ceil(list.data.total / PAGE)) : null;
  useKeepInRange(page, list.isPlaceholderData ? null : pages, setPage);
  if (list.isError)
    return (
      <div role="alert" className="space-y-2">
        <p>{errMsg(list.error)}</p>
        <Button type="button" variant="outline" className="min-h-11" onClick={() => void list.refetch()}>{t("retry")}</Button>
      </div>
    );
  if (!list.data || (!list.data.total && !q && page === 1)) return null;

  return (
    <div className="space-y-2">
      <p className="font-medium">{t("inContinue")} ({list.data.total})</p>
      <input
        type="search"
        className="inp max-w-sm"
        aria-label={t("inSearchOpen")}
        placeholder={t("inSearchOpen")}
        value={q}
        onChange={(e) => {
          setQ(e.target.value);
          setPage(1);
        }}
        data-testid="input-intake-search"
      />
      {q && !list.data.total && !list.isPlaceholderData && <p role="status">{say("Nothing matches this search.")}</p>}
      <ul className="divide-y divide-border">
        {list.data.items.map((row) => (
          <li key={`${row.receiptId}-${row.id}`} className="flex flex-wrap items-center justify-between gap-2 py-2">
            <Button type="button" variant="outline" className="h-auto min-h-11 max-w-full whitespace-normal" onClick={() => onChoose(row.id, track, row.receiptId)} data-testid={`button-resume-${row.id}`}>
              <span className="font-mono text-xs" dir="ltr">{row.number}</span>
              <span className="ms-2 min-w-0 break-words text-start">{row.title}</span>
            </Button>
            <Outstanding steps={row.outstanding} />
          </li>
        ))}
      </ul>
      {pages! > 1 && (
        <div className="flex items-center gap-2">
          <Button type="button" variant="outline" className="min-h-11" disabled={page <= 1} onClick={() => setPage(page - 1)}>{t("previousPage")}</Button>
          <span dir="ltr">{page} / {pages}</span>
          <Button type="button" variant="outline" className="min-h-11" disabled={page >= pages!} onClick={() => setPage(page + 1)}>{t("nextPage")}</Button>
        </div>
      )}
    </div>
  );
}

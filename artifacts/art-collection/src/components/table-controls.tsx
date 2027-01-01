import { useEffect, useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight, Search, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { say } from "@/lib/i18n/phrase";
import { useAppRuntime } from "@/lib/settings-context";

export const PAGE_SIZE_OPTIONS = [10, 25, 50, 100] as const;

export function useTablePagination<T>(
  items: readonly T[] | undefined,
  getSearchText?: (item: T) => string,
  defaultPageSize = 10,
) {
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(defaultPageSize);

  const filtered = useMemo(() => {
    const list = items ?? [];
    const q = query.trim().toLowerCase();
    if (!q || !getSearchText) return list;
    return list.filter((item) => getSearchText(item).toLowerCase().includes(q));
  }, [items, query, getSearchText]);

  const totalItems = filtered.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  const safePage = Math.min(page, totalPages);

  useEffect(() => {
    setPage(1);
  }, [query, pageSize]);

  useEffect(() => {
    if (page > totalPages) setPage(totalPages);
  }, [page, totalPages]);

  const startIndex = totalItems === 0 ? 0 : (safePage - 1) * pageSize + 1;
  const endIndex = Math.min(safePage * pageSize, totalItems);
  const pageItems = useMemo(
    () => filtered.slice((safePage - 1) * pageSize, safePage * pageSize),
    [filtered, safePage, pageSize],
  );

  return {
    query,
    setQuery,
    page: safePage,
    setPage,
    pageSize,
    setPageSize,
    totalItems,
    totalPages,
    startIndex,
    endIndex,
    pageItems,
  };
}

export function TableSearchBar({
  query,
  onChange,
  placeholder,
  total,
}: {
  query: string;
  onChange: (value: string) => void;
  placeholder?: string;
  total: number;
}) {
  const { t } = useAppRuntime();
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-muted/20 px-4 py-2.5">
      <div className="relative w-full max-w-lg">
        <Search className="pointer-events-none absolute start-2.5 top-2.5 h-3.5 w-3.5 text-muted-foreground" />
        <input
          type="text"
          value={query}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder ?? `${t("search")}...`}
          aria-label={placeholder ?? t("search")}
          className="inp !h-8 !py-1 !ps-8 !pe-7 text-xs"
          data-testid="input-table-search"
        />
        {query && (
          <button
            type="button"
            onClick={() => onChange("")}
            aria-label={t("catClearFilters")}
            className="absolute end-2 top-2 text-muted-foreground hover:text-foreground"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}
      </div>
      <span className="font-mono text-[11px] text-muted-foreground">
        {total}
      </span>
      {query && total === 0 && <p role="status" className="w-full text-sm text-muted-foreground" data-testid="text-no-matches">{t("tableNoMatch")}</p>}
    </div>
  );
}

export function TablePaginationFooter({
  page,
  totalPages,
  pageSize,
  totalItems,
  startIndex,
  endIndex,
  onPageChange,
  onPageSizeChange,
}: {
  page: number;
  totalPages: number;
  pageSize: number;
  totalItems: number;
  startIndex: number;
  endIndex: number;
  onPageChange: (page: number) => void;
  onPageSizeChange: (size: number) => void;
}) {
  const { t } = useAppRuntime();
  if (totalItems === 0) return null;

  return (
    <div
      className="flex flex-wrap items-center justify-between gap-3 border-t border-border bg-muted/15 px-4 py-2.5 text-xs text-muted-foreground"
      data-testid="table-pagination"
    >
      <div>
        {t("showingRange", { from: startIndex, to: endIndex, total: totalItems })}
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <label className="flex items-center gap-1.5">
          <span>{t("rowsPerPage")}</span>
          <select
            className="inp !h-7 !w-auto !min-w-[68px] !py-0.5 !ps-2 !pe-6 font-mono text-xs"
            value={pageSize}
            onChange={(e) => onPageSizeChange(Number(e.target.value))}
            data-testid="select-page-size"
          >
            {PAGE_SIZE_OPTIONS.map((sz) => (
              <option key={sz} value={sz}>
                {sz}
              </option>
            ))}
          </select>
        </label>

        {totalPages > 1 && (
          <div className="flex items-center gap-1">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-9 w-9 p-0"
              disabled={page <= 1}
              onClick={() => onPageChange(1)}
              aria-label={say("First page")}
            >
              <ChevronsLeft className="h-3.5 w-3.5 rtl:rotate-180" />
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-9 w-9 p-0"
              disabled={page <= 1}
              onClick={() => onPageChange(page - 1)}
              aria-label={t("previousPage")}
            >
              <ChevronLeft className="h-3.5 w-3.5 rtl:rotate-180" />
            </Button>
            <span className="px-2 font-mono text-[11px] text-foreground">
              {page} / {totalPages}
            </span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-9 w-9 p-0"
              disabled={page >= totalPages}
              onClick={() => onPageChange(page + 1)}
              aria-label={t("nextPage")}
            >
              <ChevronRight className="h-3.5 w-3.5 rtl:rotate-180" />
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-9 w-9 p-0"
              disabled={page >= totalPages}
              onClick={() => onPageChange(totalPages)}
              aria-label={say("Last page")}
            >
              <ChevronsRight className="h-3.5 w-3.5 rtl:rotate-180" />
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}

/** Pages of a server-side list, or a retry when it could not be read. */
export function ListFooter({
  list,
}: {
  list: Omit<
    Parameters<typeof TablePaginationFooter>[0],
    "onPageChange" | "onPageSizeChange"
  > & {
    isError: boolean;
    refetch: () => unknown;
    setPage: (page: number) => void;
    setPageSize: (size: number) => void;
  };
}) {
  const { t } = useAppRuntime();
  if (list.isError)
    return (
      <div role="alert" className="flex items-center gap-3 p-4 text-sm">
        {t("serverNoResponse")}
        <Button variant="outline" onClick={() => list.refetch()}>
          {t("retry")}
        </Button>
      </div>
    );
  return (
    <TablePaginationFooter
      {...list}
      onPageChange={list.setPage}
      onPageSizeChange={list.setPageSize}
    />
  );
}

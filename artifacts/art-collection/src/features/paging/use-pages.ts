import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { readPage, type Filters, type Lists } from "./pages";
import { useHistoryState } from "@/lib/use-history-state";
const delay = 250;
export function usePages<K extends keyof Lists>(
  resource: K,
  filters: Filters = {},
  enabled = true,
) {
  const [query, setQuery] = useHistoryState(`${resource}.query`, "");
  const text = String(filters.search ?? query).trim();
  const [search, setSearch] = useState(text);
  useEffect(() => {
    const handle = setTimeout(() => setSearch(text), delay);
    return () => clearTimeout(handle);
  }, [text]);
  const [pageSize, size] = useHistoryState(`${resource}.size`, 10);
  const params = { ...filters, search };
  const signature = JSON.stringify(params);
  const [cursor, move] = useHistoryState(`${resource}.page`, { signature, number: 1 });
  const page = cursor.signature === signature ? cursor.number : 1;
  // A changed filter starts again at the first page. A restored page stays.
  useEffect(() => {
    if (cursor.signature !== signature) move({ signature, number: 1 });
  }, [signature]);
  const offset = (page - 1) * pageSize;
  const result = useQuery({
    queryKey: [`/api/${resource}`, "paged", params, pageSize, offset],
    enabled,
    queryFn: ({ signal }) =>
      readPage(resource, params, offset, pageSize, signal),
  });
  const pageItems = result.data?.items ?? [];
  const totalItems = result.data?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  useEffect(() => {
    if (result.data && page > totalPages)
      move({ signature, number: totalPages });
  }, [result.data, page, totalPages, signature]);
  const setPage = (number: number) => move({ signature, number });
  return {
    pageItems,
    totalItems,
    totalPages,
    page,
    pageSize,
    query,
    setQuery,
    setPage,
    setPageSize: (n: number) => {
      size(n);
      setPage(1);
    },
    startIndex: totalItems ? offset + 1 : 0,
    endIndex: offset + pageItems.length,
    published: result.data?.published ?? 0,
    isLoading: result.isLoading,
    isError: result.isError,
    refetch: result.refetch,
    params,
    waiting: text !== search,
  };
}

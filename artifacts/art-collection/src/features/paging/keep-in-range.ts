import { useEffect } from "react";

/** A list can shrink while a later page is open. Show the last page that exists. */
export function useKeepInRange(page: number, pages: number | null, show: (page: number) => void) {
  useEffect(() => {
    if (pages !== null && page > Math.max(1, pages)) show(Math.max(1, pages));
  }, [page, pages, show]);
}

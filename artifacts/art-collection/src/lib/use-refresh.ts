import { useQueryClient } from "@tanstack/react-query";

/** Invalidates every collection query after a mutation so all registers stay consistent. */
export function useRefresh() {
  const qc = useQueryClient();
  return () => qc.invalidateQueries();
}

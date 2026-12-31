import { useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { apiJson } from "@/components/system-ops/types";
import { say } from "@/lib/i18n/phrase";
import type { ReleaseNote } from "../../../../../lib/release-notes.mjs";
import { ReleaseList } from "./list";

/** What this installation would gain, every skipped version included. */
export function PendingNotes({ from, to, fallback }: { from: string; to: string; fallback: ReactNode }) {
  const notes = useQuery({
    queryKey: ["release-notes", from, to],
    queryFn: () => apiJson<{ releases: ReleaseNote[] | null }>("/system/updates/notes"),
    staleTime: 10 * 60_000,
  });
  if (notes.isLoading) return <p role="status" className="text-muted-foreground">{say("Loading release notes...")}</p>;
  if (!notes.data?.releases?.length) return <>{fallback}</>;
  return (
    <div className="space-y-2 text-muted-foreground" data-testid="pending-release-notes">
      <p className="font-semibold text-foreground">{say("Changes from {from} to {to}", { from, to })}</p>
      <ReleaseList releases={notes.data.releases} />
    </div>
  );
}

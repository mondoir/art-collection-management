import { useEffect, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { apiJson } from "@/features/registers/api";
import { useAppRuntime } from "@/lib/settings-context";
import { errMsg } from "@/lib/format";

/** The newest entries arrive with the record. Older ones are read a page at a time. */
export function History<T extends { id: number }>({
  artworkId,
  kind,
  first,
  total = first.length,
  children,
}: {
  artworkId: number;
  kind: "movements" | "conditionReports" | "valuations" | "loans" | "entryExits";
  first: readonly T[];
  total?: number;
  children: (rows: T[]) => ReactNode;
}) {
  const { t } = useAppRuntime();
  const [older, setOlder] = useState<T[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // A reloaded record starts again from its newest page.
  useEffect(() => setOlder([]), [first]);
  const known = new Set(first.map((row) => row.id));
  const rows = [...first, ...older.filter((row) => !known.has(row.id))];

  async function loadOlder() {
    setBusy(true);
    setError(null);
    try {
      const page = await apiJson<T[]>(`/artworks/${artworkId}/history/${kind}?offset=${rows.length}&limit=50`);
      setOlder((old) => [...old, ...page]);
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3">
      {children(rows)}
      {rows.length < total && (
        <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
          <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => void loadOlder()} data-testid={`button-older-${kind}`}>
            {t("historyOlder")}
          </Button>
          <span dir="ltr">{rows.length} / {total}</span>
          {error && <span role="alert" className="text-destructive">{error}</span>}
        </div>
      )}
    </div>
  );
}

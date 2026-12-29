import { useQuery } from "@tanstack/react-query";
import { Panel } from "@/components/kit";
import { Button } from "@/components/ui/button";
import { apiJson } from "@/features/registers/api";
import { useAppRuntime } from "@/lib/settings-context";

interface Found {
  rows: { table: string; id: number; column: string; value: string }[];
  more: boolean;
}

/** Stored values that are not real dates. Hidden while there is nothing to correct. */
export function InvalidDates() {
  const { t } = useAppRuntime();
  const query = useQuery({ queryKey: ["invalid-dates"], queryFn: () => apiJson<Found>("/system/invalid-dates"), retry: false });
  const rows = query.data?.rows ?? [];
  if (!rows.length) return null;
  const base = (import.meta.env.BASE_URL || "/").replace(/\/$/, "");
  return (
    <Panel title={t("datesTitle")}>
      <div className="space-y-3 p-4 text-sm">
        <p className="text-muted-foreground">{t("datesDesc")}</p>
        <ul className="max-h-60 space-y-1 overflow-auto font-mono text-xs" dir="ltr" tabIndex={0}>
          {rows.map((row) => (
            <li key={`${row.table}-${row.id}-${row.column}`}>
              {row.table} #{row.id} {row.column}: {row.value}
            </li>
          ))}
        </ul>
        {query.data?.more && <p className="text-xs text-muted-foreground">{t("datesMore")}</p>}
        <Button asChild variant="outline" size="sm">
          <a href={`${base}/api/system/invalid-dates?format=csv`} download>
            {t("datesDownload")}
          </a>
        </Button>
      </div>
    </Panel>
  );
}

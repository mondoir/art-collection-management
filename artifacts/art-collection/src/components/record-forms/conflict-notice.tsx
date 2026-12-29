import { useAppRuntime } from "@/lib/settings-context";
import type { Conflict } from "@/lib/rebase-draft";

// "valuationCurrency" reads as "Valuation currency".
const readable = (field: string) => field.replace(/Aed$/, "").replace(/([A-Z])/g, " $1").toLowerCase().replace(/^./, (c) => c.toUpperCase());

export function ConflictNotice({ conflicts }: { conflicts: Conflict[] }) {
  const { t } = useAppRuntime();
  return (
    <div role="alert" className="space-y-2 rounded border border-destructive/40 bg-destructive/5 p-3 text-sm" data-testid="notice-conflict">
      <p className="font-medium">{t("conflictTitle")}</p>
      <p className="text-muted-foreground">{conflicts.length ? t("conflictBody") : t("conflictNone")}</p>
      {conflicts.length > 0 && (
        <ul className="list-disc ps-5">
          {conflicts.map((c) => (
            <li key={c.field}>
              <span className="font-medium">{readable(c.field)}</span>: <bdi>{c.theirs || "-"}</bdi>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

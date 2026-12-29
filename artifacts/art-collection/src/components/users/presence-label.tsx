import { useAppRuntime } from "@/lib/settings-context";
import type { PresenceSummary } from "@/lib/session-api";

/** Presence means recent input. A valid session alone is not presence. */
export function PresenceLabel({ summary }: { summary: PresenceSummary | undefined }) {
  const { t } = useAppRuntime();
  if (!summary) return <span className="text-muted-foreground">·</span>;
  if (!summary.sessions) return <span className="text-muted-foreground">{t("sesNone")}</span>;
  return (
    <span className="flex items-center gap-1.5">
      <span className={`h-2 w-2 shrink-0 rounded-full ${summary.present ? "bg-[hsl(150_45%_45%)]" : "border border-muted-foreground"}`} />
      {summary.present ? t("sesPresent") : t("sesIdle")} ({summary.sessions})
    </span>
  );
}

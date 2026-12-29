import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useAppRuntime } from "@/lib/settings-context";
import { sessionApi } from "@/lib/session-api";
import { errMsg } from "@/lib/format";

interface Choices {
  emailAvailable: boolean;
  allowed: ("security" | "backup" | "expiry")[];
  chosen: string[];
}
const LABELS = { security: "mailSecurity", backup: "mailBackup", expiry: "mailExpiry" } as const;

/** A person's own opt-in. Nothing is emailed without it. */
export function AlertChoices() {
  const { t } = useAppRuntime();
  const qc = useQueryClient();
  const { data } = useQuery({ queryKey: ["alert-choices"], queryFn: () => sessionApi<Choices>("/auth/notifications") });
  const [error, setError] = useState<string | null>(null);
  if (!data?.emailAvailable || !data.allowed.length) return null;
  const toggle = async (kind: string, on: boolean) => {
    setError(null);
    try {
      await sessionApi("/auth/notifications", "PUT", { chosen: on ? [...data.chosen, kind] : data.chosen.filter((k) => k !== kind) });
      await qc.invalidateQueries({ queryKey: ["alert-choices"] });
    } catch (e) {
      setError(errMsg(e));
    }
  };
  return (
    <fieldset className="space-y-1 border-t border-border pt-3 text-xs">
      <legend className="font-medium">{t("mailAlerts")}</legend>
      {data.allowed.map((kind) => (
        <label key={kind} className="flex min-h-8 items-center gap-2">
          <input type="checkbox" checked={data.chosen.includes(kind)} onChange={(e) => void toggle(kind, e.target.checked)} data-testid={`checkbox-alert-${kind}`} />
          {t(LABELS[kind])}
        </label>
      ))}
      {error && <div role="alert" className="text-destructive">{error}</div>}
    </fieldset>
  );
}

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { DemoPasswordHint } from "@/components/demo-server-notice";
import { useState } from "react";
import { Panel, Field, SkeletonRows, ErrorState } from "@/components/kit";
import { Button } from "@/components/ui/button";
import { useAppRuntime } from "@/lib/settings-context";
import { useToast } from "@/hooks/use-toast";
import { errMsg } from "@/lib/format";
import { sessionApi, type SessionPolicy } from "@/lib/session-api";

const FIELDS = [
  ["maxSessions", "sesMax", 1, 100, true],
  ["idleMinutes", "sesIdleMinutes", 5, 43200, false],
  ["absoluteHours", "sesAbsoluteHours", 1, 8760, false],
  ["adminMaxSessions", "sesAdminMax", 1, 100, true],
  ["adminIdleMinutes", "sesAdminIdle", 5, 43200, true],
  ["adminAbsoluteHours", "sesAdminAbsolute", 1, 8760, true],
  ["presenceSeconds", "sesPresenceSeconds", 60, 900, false],
] as const;

export function SessionPolicyPanel() {
  const { t } = useAppRuntime();
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["session-policy"],
    queryFn: () => sessionApi<SessionPolicy>("/system/session-policy"),
  });
  return (
    <Panel title={t("sesPolicyTitle")} eyebrow={t("usrMatrixEyebrow")}>
      {isLoading ? <SkeletonRows rows={4} /> : isError || !data ? <ErrorState onRetry={() => void refetch()} /> : <PolicyForm key={JSON.stringify(data)} saved={data} />}
    </Panel>
  );
}

function PolicyForm({ saved }: { saved: SessionPolicy }) {
  const { t } = useAppRuntime();
  const qc = useQueryClient();
  const { toast } = useToast();
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(FIELDS.map(([name]) => [name, saved[name] === null ? "" : String(saved[name])])),
  );
  const [overflow, setOverflow] = useState(saved.overflow);
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      const numbers = Object.fromEntries(FIELDS.map(([name]) => [name, values[name] === "" ? null : Number(values[name])]));
      await sessionApi("/system/session-policy", "PUT", { ...numbers, overflow, currentPassword: password });
      setPassword("");
      toast({ title: t("sesSaved") });
      await qc.invalidateQueries({ queryKey: ["session-policy"] });
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <form
      className="p-5"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      {/* The saved values rebuild this form: nothing typed before then would survive. */}
      <fieldset disabled={busy} className="space-y-3">
        <p className="text-xs text-muted-foreground">{t("sesPolicyHelp")}</p>
        {FIELDS.map(([name, label, min, max, optional]) => (
          <Field key={name} label={t(label)}>
            <input
              className="inp"
              type="number"
              min={min}
              max={max}
              step={1}
              required={!optional}
              value={values[name]}
              onChange={(e) => setValues((old) => ({ ...old, [name]: e.target.value }))}
              data-testid={`input-policy-${name}`}
            />
          </Field>
        ))}
        <Field label={t("sesOverflow")}>
          <select className="inp" value={overflow} onChange={(e) => setOverflow(e.target.value as SessionPolicy["overflow"])}>
            <option value="replace_oldest">{t("sesReplace")}</option>
            <option value="deny">{t("sesDeny")}</option>
          </select>
        </Field>
        {overflow === "deny" && <p className="text-xs text-amber-800 dark:text-amber-300">{t("sesDenyWarn")}</p>}
        <Field label={t("usrYourPassword")}>
          <input className="inp" type="password" autoComplete="current-password" required maxLength={200} value={password} onChange={(e) => setPassword(e.target.value)} data-testid="input-policy-password" />
        </Field>
        <DemoPasswordHint />
        {error && <div role="alert" className="text-xs text-destructive">{error}</div>}
        <Button type="submit" className="w-full" disabled={busy || !password} data-testid="button-save-policy">{t("sesSave")}</Button>
      </fieldset>
    </form>
  );
}

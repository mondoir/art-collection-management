import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Panel, Field, SkeletonRows, ErrorState } from "@/components/kit";
import { Button } from "@/components/ui/button";
import { useAppRuntime } from "@/lib/settings-context";
import { useToast } from "@/hooks/use-toast";
import { errMsg } from "@/lib/format";
import { sessionApi } from "@/lib/session-api";

interface NetworkPolicy {
  mode: "any" | "private" | "listed";
  allowed: string;
  scope: "everyone" | "administrators";
  yourAddress: string;
  proxyDependable: boolean;
}

export function NetworkPolicyPanel() {
  const { t } = useAppRuntime();
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["network-policy"],
    queryFn: () => sessionApi<NetworkPolicy>("/system/network-policy"),
  });
  return (
    <Panel title={t("netTitle")} eyebrow={t("usrMatrixEyebrow")}>
      {isLoading ? <SkeletonRows rows={4} /> : isError || !data ? <ErrorState onRetry={() => void refetch()} /> : <NetworkForm key={JSON.stringify(data)} saved={data} />}
    </Panel>
  );
}

function NetworkForm({ saved }: { saved: NetworkPolicy }) {
  const { t } = useAppRuntime();
  const qc = useQueryClient();
  const { toast } = useToast();
  const [mode, setMode] = useState(saved.mode);
  const [scope, setScope] = useState(saved.scope);
  const [allowed, setAllowed] = useState(saved.allowed);
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await sessionApi("/system/network-policy", "PUT", { mode, scope, allowed, currentPassword: password });
      setPassword("");
      toast({ title: t("netSaved") });
      await qc.invalidateQueries({ queryKey: ["network-policy"] });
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
        <p className="text-xs text-muted-foreground">{t("netHelp")}</p>
        <p className="text-xs">
          {t("netYourAddress")}: <span className="font-mono" dir="ltr" data-testid="text-your-address">{saved.yourAddress}</span>
        </p>
        {!saved.proxyDependable && <p className="text-xs text-amber-800 dark:text-amber-300">{t("netProxyWarn")}</p>}
        <Field label={t("netMode")}>
          <select className="inp" value={mode} onChange={(e) => setMode(e.target.value as NetworkPolicy["mode"])} data-testid="select-network-mode">
            <option value="any">{t("netAny")}</option>
            <option value="private">{t("netPrivate")}</option>
            <option value="listed">{t("netListed")}</option>
          </select>
        </Field>
        {mode === "listed" && (
          <Field label={t("netAllowed")}>
            <textarea className="inp font-mono text-xs" dir="ltr" rows={4} maxLength={5000} required value={allowed} onChange={(e) => setAllowed(e.target.value)} />
          </Field>
        )}
        {mode !== "any" && (
          <Field label={t("netScope")}>
            <select className="inp" value={scope} onChange={(e) => setScope(e.target.value as NetworkPolicy["scope"])}>
              <option value="everyone">{t("netEveryone")}</option>
              <option value="administrators">{t("netAdmins")}</option>
            </select>
          </Field>
        )}
        <Field label={t("usrYourPassword")}>
          <input className="inp" type="password" autoComplete="current-password" required maxLength={200} value={password} onChange={(e) => setPassword(e.target.value)} />
        </Field>
        {error && <div role="alert" className="text-xs text-destructive">{error}</div>}
        <Button type="submit" className="w-full" disabled={busy || !password} data-testid="button-save-network">{t("netSave")}</Button>
      </fieldset>
    </form>
  );
}

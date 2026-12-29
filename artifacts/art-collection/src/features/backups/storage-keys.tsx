import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Field, Panel } from "@/components/kit";
import { Button } from "@/components/ui/button";
import { errMsg } from "@/lib/format";
import { sessionApi } from "@/lib/session-api";
import { useAppRuntime } from "@/lib/settings-context";

interface Keys {
  name: string;
  source: "app" | "server" | "none";
  revision: number;
  secret: "set" | "unreadable" | "none";
}

/** Access keys for the saved destination. They can be replaced, never read back. */
export function StorageKeys({ provider, endpoint, waiting }: { provider: string; endpoint: string | null; waiting: boolean }) {
  const { t } = useAppRuntime();
  const qc = useQueryClient();
  const saved = useQuery({
    queryKey: ["storage-keys"],
    queryFn: async () => (await sessionApi<{ integrations: Keys[] }>("/system/integrations")).integrations.find((i) => i.name === "s3")!,
  });
  const [form, setForm] = useState({ accessKeyId: "", secretAccessKey: "", currentPassword: "" });
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ text: string; failed: boolean } | null>(null);
  const keys = saved.data;

  const run = async (method: "PUT" | "DELETE") => {
    setBusy(true);
    setResult(null);
    try {
      await sessionApi("/system/integrations/s3", method, {
        ...form,
        provider,
        endpoint: endpoint ?? "",
        expectedRevision: keys!.revision,
      });
      setForm({ accessKeyId: "", secretAccessKey: "", currentPassword: "" });
      setResult({ text: t(method === "PUT" ? "mailSavedOk" : "mailRemovedOk"), failed: false });
    } catch (e) {
      setResult({ text: errMsg(e), failed: true });
    } finally {
      setBusy(false);
      await Promise.all(["storage-keys", "system-backup-status", "system-backup-settings"].map((key) => qc.invalidateQueries({ queryKey: [key] })));
    }
  };
  const input = (name: keyof typeof form, type: string, autoComplete: string) => (
    <input className="inp" dir="ltr" type={type} autoComplete={autoComplete} required value={form[name]} onChange={(e) => setForm({ ...form, [name]: e.target.value })} data-testid={`input-storage-${name}`} />
  );

  return (
    <Panel title={t("sysKeysTitle")}>
      <form
        className="space-y-4 p-5"
        onSubmit={(e) => {
          e.preventDefault();
          void run("PUT");
        }}
      >
        <p role="status" data-testid="text-storage-state" className={`text-sm ${keys?.secret === "unreadable" || keys?.source === "none" ? "text-destructive" : ""}`}>
          {keys ? t(keys.secret === "unreadable" ? "mailPasswordLost" : keys.source === "app" ? "sysKeysApp" : keys.source === "server" ? "sysCredsOk" : "sysCredsMissing") : saved.isError ? errMsg(saved.error) : "…"}
        </p>
        <p className="text-xs text-muted-foreground">{t("sysKeysHelp")}</p>
        <div className="grid gap-4 md:grid-cols-3">
          <Field label={t("sysKeyId")}>{input("accessKeyId", "text", "off")}</Field>
          <Field label={t("sysKeySecret")}>{input("secretAccessKey", "password", "new-password")}</Field>
          <Field label={t("mailOwnPassword")}>{input("currentPassword", "password", "current-password")}</Field>
        </div>
        {waiting && <p className="text-xs text-muted-foreground">{t("sysSaveFirst")}</p>}
        <div className="flex flex-wrap gap-2">
          <Button type="submit" className="min-h-11" disabled={busy || waiting || !keys} data-testid="button-storage-save">{t("sysKeysSave")}</Button>
          {keys?.source === "app" && (
            <Button type="button" variant="outline" className="min-h-11" disabled={busy || !form.currentPassword} onClick={() => void run("DELETE")}>{t("mailRemove")}</Button>
          )}
        </div>
        {result && <p role={result.failed ? "alert" : "status"} className={`text-sm ${result.failed ? "text-destructive" : ""}`}>{result.text}</p>}
      </form>
    </Panel>
  );
}

import { say } from "@/lib/i18n/phrase";
import { useState } from "react";
import { RecoveryKey } from "@/features/backups/recovery-key";
import { StorageKeys } from "@/features/backups/storage-keys";
import { CloudUpload, Loader2, Save } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { Field, Panel } from "@/components/kit";
import { Button } from "@/components/ui/button";
import type { Policy } from "@/features/system/use-policy";
import { errMsg } from "@/lib/format";
import { useAppRuntime } from "@/lib/settings-context";
import { apiJson, type BackupStatus } from "./types";

// Read when drawn, so it follows the language.
const PROVIDERS = () => [["s3", say("AWS S3 / S3 compatible")], ["r2", "Cloudflare R2"], ["b2", "Backblaze B2"], ["wasabi", "Wasabi"]] as const;

export function PolicyPanel({ policy, status }: { policy: Policy; status: BackupStatus | undefined }) {
  const { t } = useAppRuntime();
  const qc = useQueryClient();
  const [testing, setTesting] = useState(false);
  const [outcome, setResult] = useState<{ ok: boolean; text: string; identity: string | null } | null>(null);
  const { values, saved, edit } = policy;
  // An answer counts only for the destination and keys it was made with.
  const result = !policy.dirty && outcome && outcome.identity === (status?.offsiteIdentity ?? null) ? outcome : null;
  if (!values || !saved) return null;

  const [hour, zone] = [new Date(new Date().setUTCHours(values.scheduleHourUtc, 0, 0, 0)), Intl.DateTimeFormat().resolvedOptions().timeZone];
  const provider = (next: string) => {
    // Another provider has another address. Going back brings the saved one with it.
    const same = next === saved.offsiteProvider;
    edit({
      offsiteProvider: next,
      offsiteEndpoint: same ? saved.offsiteEndpoint : null,
      offsiteRegion: same ? saved.offsiteRegion : next === "r2" ? "auto" : "us-east-1",
    });
  };
  const test = async () => {
    setTesting(true);
    setResult(null);
    const tested = status?.offsiteIdentity ?? null;
    try {
      const { identity } = await apiJson<{ identity: string }>("/system/backups/test-offsite", { method: "POST" });
      setResult({ ok: true, text: t("sysTestOk"), identity });
    } catch (e) {
      setResult({ ok: false, text: `${t("sysTestFailed")}: ${errMsg(e)}`, identity: tested });
    } finally {
      setTesting(false);
      await qc.invalidateQueries({ queryKey: ["system-backup-status"] });
    }
  };
  const text = (key: "offsiteBucket" | "offsiteRegion" | "offsiteEndpoint" | "offsitePrefix" | "encryptionKeyHint", blank: string | null = null) => ({
    className: "inp",
    value: values[key] ?? "",
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => edit({ [key]: e.target.value || blank }),
  });

  return (
    <div className="space-y-5">
    <section id="sys-key" tabIndex={-1}>
      <RecoveryKey status={status} />
    </section>
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void policy.save();
      }}
      className="space-y-5"
    >
      <section>
        <Panel title={t("sysEncryption")}>
          <div className="space-y-4 p-5">
            <div className="grid gap-4 md:grid-cols-2">
              <Field label={t("sysEncryption")}>
                <select className="inp" value={values.encryptionEnabled ? "yes" : "no"} onChange={(e) => edit({ encryptionEnabled: e.target.value === "yes" })}>
                  <option value="yes">{t("sysEncryptRequired")}</option>
                  <option value="no" disabled={values.offsiteEnabled}>{t("sysEncryptOptional")}</option>
                </select>
              </Field>
              <Field label={t("sysKeyHint")}>
                <input {...text("encryptionKeyHint")} />
              </Field>
            </div>
          </div>
        </Panel>
      </section>

      <section id="sys-schedule" tabIndex={-1}>
        <Panel title={t("sysScheduleTitle")}>
          <div className="grid gap-4 p-5 md:grid-cols-3">
            <Field label={t("sysDaily")}>
              <select className="inp" value={values.autoBackupEnabled ? "yes" : "no"} onChange={(e) => edit({ autoBackupEnabled: e.target.value === "yes" })}>
                <option value="yes">{t("sysOn")}</option>
                <option value="no">{t("sysOff")}</option>
              </select>
            </Field>
            <Field label={t("sysHour")} hint={t("sysLocalTime", { time: hour.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }), zone })}>
              <input type="number" min={0} max={23} required className="inp" value={values.scheduleHourUtc} onChange={(e) => edit({ scheduleHourUtc: Number(e.target.value) })} />
            </Field>
            <Field label={t("sysKeepDays")} hint={t("sysKeepHelp")}>
              <input type="number" min={1} max={365} required className="inp" value={values.localRetentionDays} onChange={(e) => edit({ localRetentionDays: Number(e.target.value) })} />
            </Field>
          </div>
        </Panel>
      </section>

      <section id="sys-destination" tabIndex={-1}>
        <Panel title={t("sysDestTitle")}>
          <div className="space-y-4 p-5">
            <p className="text-sm text-muted-foreground">{t("sysDestSame")}</p>
            <label className="flex min-h-11 items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={values.offsiteEnabled}
                disabled={!values.encryptionEnabled}
                onChange={(e) => edit({ offsiteEnabled: e.target.checked })}
                data-testid="checkbox-offsite-enabled"
              />
              {t("sysOffsiteSwitch")}
            </label>
              <p className="text-xs leading-relaxed text-muted-foreground">{t("sysRemoteRule")}</p>
              <div className="grid gap-4 md:grid-cols-3">
                <Field label={t("sysProvider")}>
                  <select className="inp" value={values.offsiteProvider} onChange={(e) => provider(e.target.value)}>
                    {PROVIDERS().map(([value, name]) => <option key={value} value={value}>{name}</option>)}
                  </select>
                </Field>
                <Field label={t("sysBucket")}>
                  <input required={values.offsiteEnabled} {...text("offsiteBucket")} />
                </Field>
                <Field label={t("sysRegion")}>
                  <input required={values.offsiteEnabled} minLength={2} {...text("offsiteRegion", "")} />
                </Field>
                <Field label={t("sysEndpoint")} hint={t("sysEndpointHelp")}>
                  <input type="url" required={values.offsiteEnabled && values.offsiteProvider !== "s3"} placeholder="https://" {...text("offsiteEndpoint")} />
                </Field>
                <Field label={t("sysPrefix")}>
                  <input required={values.offsiteEnabled} {...text("offsitePrefix", "")} />
                </Field>
                <Field label={t("sysRemoteDays")}>
                  <input type="number" min={1} max={730} required className="inp" value={values.offsiteRetentionDays} onChange={(e) => edit({ offsiteRetentionDays: Number(e.target.value) })} />
                </Field>
              </div>
              <div className="space-y-2">
                <Button type="button" variant="outline" className="min-h-11" disabled={testing || policy.dirty || !values.offsiteEnabled} onClick={() => void test()} data-testid="button-test-offsite">
                  {testing ? <Loader2 className="me-2 h-4 w-4 animate-spin" /> : <CloudUpload className="me-2 h-4 w-4" />}
                  {t("sysTest")}
                </Button>
                <p className="text-xs text-muted-foreground">{t(policy.dirty ? "sysSaveFirst" : "sysTestHelp")}</p>
                {result && <p role="status" className={`text-sm ${result.ok ? "" : "text-destructive"}`}>{result.text}</p>}
                {!result && status?.lastOffsiteTestAt && (
                  <p className="text-xs text-muted-foreground">
                    {status.offsiteTest === "unavailable" ? say("The destination cannot be used now, so the earlier test does not count") : t(status.offsiteTest === "outdated" ? "sysTestOutdated" : status.offsiteTest === "failed" ? "sysTestFailed" : "sysTestOk")} · {new Date(status.lastOffsiteTestAt).toLocaleString()}
                  </p>
                )}
              </div>
          </div>
        </Panel>
      </section>

      {policy.conflict && (
        <div role="alert" className="space-y-2 rounded border border-destructive/40 p-4 text-sm">
          <p>{t("sysConflict")}</p>
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" onClick={policy.discard}>{t("sysUseSaved")}</Button>
            <Button type="button" onClick={policy.saveAnyway}>{t("sysKeepMine")}</Button>
          </div>
        </div>
      )}
      <div className="flex flex-wrap items-center justify-end gap-3">
        {policy.dirty && <span role="status" className="text-sm text-muted-foreground">{t("sysUnsaved")}</span>}
        <Button type="button" variant="outline" className="min-h-11" disabled={!policy.dirty || policy.saving} onClick={policy.discard}>{t("sysDiscard")}</Button>
        <Button type="submit" className="min-h-11" disabled={!policy.dirty || policy.saving} data-testid="button-save-backup-policy">
          {policy.saving ? <Loader2 className="me-2 h-4 w-4 animate-spin" /> : <Save className="me-2 h-4 w-4" />}
          {t("sysSavePolicy")}
        </Button>
      </div>
    </form>
    <StorageKeys endpoint={saved.offsiteEndpoint} provider={saved.offsiteProvider} waiting={policy.dirty} />
    </div>
  );
}

import { say } from "@/lib/i18n/phrase";
import { useRef, useState, type ReactNode } from "react";
import { CheckCircle2, KeyRound, Loader2, Upload } from "lucide-react";
import { Field, Panel } from "@/components/kit";
import { Button } from "@/components/ui/button";
import { useAppRuntime } from "@/lib/settings-context";
import { fmtBytes, fmtDate } from "@/lib/format";
import type { RestoreFlow } from "@/features/backups/use-restore";

function Step({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="space-y-2 border-t border-border pt-4 first:border-t-0 first:pt-0">
      <h3 className="text-sm font-medium">{title}</h3>
      {children}
    </div>
  );
}

export function RestorePanel({ flow, currentVersion, hasServerKey }: { flow: RestoreFlow; currentVersion: string | undefined; hasServerKey: boolean | undefined }) {
  const { file, passphrase, verified, importHour, confirmed, damaged, busy, progress } = flow;
  const { t } = useAppRuntime();
  const input = useRef<HTMLInputElement>(null);
  const [password, setPassword] = useState("");

  return (
    <section id="sys-restore" tabIndex={-1} className="max-w-3xl">
      <Panel title={t("sysRestoreTitle")}>
        <div className="space-y-4 p-5">
          {hasServerKey === false && <p role="alert" className="text-sm text-destructive">{t("sysNoKeyRestore")}</p>}
          <Step title={t("sysChoose")}>
            <input ref={input} type="file" accept=".tar,.gz,.enc,.json" className="hidden" onChange={(e) => flow.select(e.target.files?.[0])} />
            <div className="flex flex-wrap items-center gap-2">
              <Button type="button" variant="outline" className="min-h-11" disabled={busy !== null} onClick={() => input.current?.click()}>
                <Upload className="me-1.5 h-3.5 w-3.5 shrink-0" />
                {t("sysChooseFile")}
              </Button>
              {file && <span className="min-w-0 break-all font-mono text-xs" data-testid="text-restore-file">{file.name} · {fmtBytes(file.size)}</span>}
            </div>
            <p className="text-xs text-muted-foreground">{t("sysChooseListed")}</p>
          </Step>
          <Step title={t("sysUnlock")}>
            <Field label={t("sysPassphrase")} hint={t("sysPassphraseServer")}>
              <input type="password" autoComplete="off" className="inp" value={passphrase} disabled={busy !== null} onChange={(e) => flow.setPassphrase(e.target.value)} data-testid="input-restore-passphrase" />
            </Field>
          </Step>
          <Step title={t("sysCheck")}>
            <Button type="button" variant="outline" className="min-h-11" onClick={() => void flow.verify()} disabled={!file || busy !== null} data-testid="button-verify-archive">
              {busy === "verify" ? <Loader2 className="me-1.5 h-4 w-4 animate-spin" /> : <KeyRound className="me-1.5 h-4 w-4" />}
              {t("sysCheckBtn")}
            </Button>
            {progress && <p role="status" className="text-xs text-muted-foreground" data-testid="text-restore-progress">{progress}</p>}
            {verified && (
              <div className="space-y-2 rounded border border-border bg-muted/30 p-3 text-xs">
                <p role="status" className="font-medium">{t("sysIntegrityOnly")}</p>
                <p>{fmtDate(verified.createdAt)} · {verified.installationId}</p>
                {currentVersion && <p>{t("sysBackupVersion", { version: verified.appVersion, current: currentVersion })}</p>}
                <dl className="grid grid-cols-2 gap-1">
                  {([[t("navCatalogue"), "artworks"], [t("navLocations"), "locations"], ["JPEG / PNG", "mediaAssets"], ["PDF", "documentAssets"]] as const).map(([label, key]) => (
                    <div key={key} className="flex gap-1"><dt>{label}:</dt><dd className="font-semibold">{verified.counts[key] ?? 0}</dd></div>
                  ))}
                </dl>
              </div>
            )}
          </Step>
          {verified && (
            <>
              <Step title={t("sysReview")}>
                <p className="text-sm">{t("sysReviewText")}</p>
                <p className="text-xs text-muted-foreground">{t("sysRecoveryExclusions")}</p>
                <p className="text-xs font-medium">{t(verified.sameInstallation ? "sysRecoveryLocal" : "sysRecoveryForeign")}</p>
                {verified.scheduleHourUtc != null && (
                  <label className="flex min-h-11 items-center gap-2 text-xs">
                    <input type="checkbox" checked={importHour} disabled={busy !== null} onChange={(e) => { flow.setImportHour(e.target.checked); flow.setConfirmed(false); }} />
                    {t("sysRecoveryHour")} ({String(verified.scheduleHourUtc).padStart(2, "0")}{say(":00 UTC)")}</label>
                )}
                <label className="flex min-h-11 items-center gap-2 text-sm">
                  <input type="checkbox" checked={confirmed} disabled={busy !== null} onChange={(e) => flow.setConfirmed(e.target.checked)} data-testid="checkbox-confirm-restore" />
                  {t("sysRestoreConfirm")}
                </label>
              </Step>
              <Step title={t("sysDoRestore")}>
                <Button type="button" variant="destructive" className="min-h-11" onClick={() => void flow.restore()} disabled={!confirmed || busy !== null || flow.uncertain} data-testid="button-restore-archive">
                  {busy === "restore" ? <Loader2 className="me-1.5 h-4 w-4 animate-spin" /> : <CheckCircle2 className="me-1.5 h-4 w-4" />}
                  {t("sysRestoreTitle")}
                </Button>
              </Step>
              {damaged && (
                <form
                  className="space-y-3 rounded border border-destructive/50 p-4"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void flow.restore(password);
                    setPassword("");
                  }}
                >
                  <h3 className="text-sm font-semibold text-destructive">{t("sysExceptional")}</h3>
                  <p className="text-sm">{t("sysExceptionalText")}</p>
                  <Field label={t("usrYourPassword")}>
                    <input type="password" autoComplete="current-password" required className="inp" value={password} onChange={(e) => setPassword(e.target.value)} />
                  </Field>
                  <Button type="submit" variant="destructive" className="min-h-11" disabled={!confirmed || busy !== null || flow.uncertain}>{t("sysExceptionalBtn")}</Button>
                </form>
              )}
            </>
          )}
        </div>
      </Panel>
    </section>
  );
}

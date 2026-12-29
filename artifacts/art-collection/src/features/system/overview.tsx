import { serverText } from "@/lib/i18n/phrase";
import { AlertTriangle, CheckCircle2, Circle } from "lucide-react";
import { Panel } from "@/components/kit";
import { Button } from "@/components/ui/button";
import type { BackupSettings, BackupStatus } from "@/components/system-ops/types";
import { fmtBytes } from "@/lib/format";
import { say } from "@/lib/i18n/phrase";
import { useAppRuntime } from "@/lib/settings-context";

export type Target = "sys-key" | "sys-schedule" | "sys-destination" | "sys-now" | "sys-restore";
const HOUR = 3_600_000;
const ISSUES = { passphrase: "sysRunPassphrase", space: "sysRunSpace", files: "sysRunFiles", failed: "sysRunFailed" } as const;
export const when = (value: string | null | undefined) => (value ? new Date(value).toLocaleString() : null);

/** What protects the collection now, and what is still to be done. */
export function Overview({ settings, status, go }: { settings: BackupSettings; status: BackupStatus; go: (target: Target) => void }) {
  const { t } = useAppRuntime();
  const age = status.latest ? Date.now() - Date.parse(status.latest.createdAt) : 0;
  const stale = age > (settings.autoBackupEnabled ? 36 : 8 * 24) * HOUR;
  const facts = [
    ["sysDestination", settings.offsiteEnabled && settings.offsiteBucket ? `${settings.offsiteProvider.toUpperCase()} · ${settings.offsiteBucket}/${settings.offsitePrefix}` : t("sysOff")],
    ["sysProtected", t("sysProtectedWhat")],
    ["sysLatestLocal", status.latest ? `${when(status.latest.createdAt)} · ${fmtBytes(status.latest.byteSize)}` : t("sysNone")],
    ["sysLatestOffsite", when(status.latestOffsite?.createdAt) ?? t("sysNone")],
    ["sysNextRun", when(status.nextRunAt) ?? t("sysOff")],
    ["sysLastRun", status.lastScheduledAt ? `${when(status.lastScheduledAt)} · ${t(status.lastScheduledIssue ? ISSUES[status.lastScheduledIssue] : "sysRunOk")}` : t("sysNone")],
    ["sysLastCheck", status.lastFileCheck ? `${when(status.lastFileCheckAt)} · ${t("sysCheckedFile", { time: when(status.lastFileCheck.createdAt) ?? "", id: status.lastFileCheck.digest.slice(0, 12) })}` : (when(status.lastFileCheckAt) ?? t("sysNone"))],
    ["sysFreeSpace", fmtBytes(status.freeBytes)],
  ] as const;
  const history = status.lastVerifiedOffsite && status.lastVerifiedOffsite.id !== status.latestOffsite?.id ? status.lastVerifiedOffsite : null;
  const steps = [
    ["sysStepKey", status.passphraseOnServer, "sys-key"],
    ["sysStepSchedule", settings.autoBackupEnabled, "sys-schedule"],
    ["sysStepOffsite", settings.offsiteEnabled && status.offsiteTest === "passed", "sys-destination"],
    ["sysStepCopy", settings.offsiteEnabled && Boolean(status.latestOffsite), "sys-now"],
    ["sysStepBackup", Boolean(status.latest), "sys-now"],
    ["sysStepCheck", Boolean(status.lastFileCheckAt), "sys-restore"],
  ] as const;
  const warnings = [
    status.lastScheduledIssue && `${t("sysLastRun")}: ${t(ISSUES[status.lastScheduledIssue])}`,
    stale && t("sysStale"),
    status.pendingCopies > 0 && `${t("sysPending", { count: status.pendingCopies })}${status.pendingIssue ? ` ${serverText(status.pendingIssue)}` : ""}`,
    status.recoveryKey.problem && serverText(status.recoveryKey.problem),
    settings.offsiteEnabled && status.offsiteTest === "outdated" && t("sysTestOutdated"),
    status.offsiteProblem && serverText(status.offsiteProblem),
    history && say("Last confirmed off-site copy, made under earlier settings or keys: {time}", { time: when(history.createdAt) ?? "" }),
    !settings.offsiteEnabled && t("sysOffsiteAdvice"),
  ].filter(Boolean) as string[];

  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <Panel title={t("sysStatusTitle")}>
        <div className="space-y-4 p-5">
          {warnings.map((text) => (
            <p key={text} role="alert" className="flex items-start gap-2 text-sm">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-destructive" aria-hidden="true" />
              {text}
            </p>
          ))}
          <dl className="divide-y divide-border text-sm">
            {facts.map(([label, value]) => (
              <div key={label} className="flex flex-wrap justify-between gap-x-4 gap-y-1 py-2">
                <dt className="text-muted-foreground">{t(label)}</dt>
                <dd className="font-medium">{value}</dd>
              </div>
            ))}
          </dl>
        </div>
      </Panel>
      <Panel title={t("sysSetupTitle")}>
        <ol className="divide-y divide-border px-5 py-2 text-sm">
          {steps.map(([label, done, target]) => (
            <li key={label} className="flex items-center justify-between gap-3 py-2" data-testid={`step-${target}`} data-done={done}>
              <span className="flex items-center gap-2">
                {done ? <CheckCircle2 className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" /> : <Circle className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />}
                <span>{t(label)}</span>
                <span className="sr-only">{t(done ? "sysStepDone" : "sysStepOpen")}</span>
              </span>
              <Button type="button" variant="outline" size="sm" className="min-h-11" onClick={() => go(target)} aria-label={`${t("sysStepGo")}: ${t(label)}`}>
                {t("sysStepGo")}
              </Button>
            </li>
          ))}
        </ol>
        <p className="px-5 pb-4 text-xs text-muted-foreground">{t("sysCheckNotRestore")}</p>
      </Panel>
    </div>
  );
}

import { say } from "@/lib/i18n/phrase";
import { useAppRuntime } from "@/lib/settings-context";

type Key = "polNumber" | "polInsurer" | "polAmount" | "polStart" | "polEnd" | "emCode" | "emTitle" | "emRisk" | "emSalvage";
type Setters = { [K in Key as `set${Capitalize<K>}`]: (value: string) => void };

/** Optional insurance and emergency details. Either may be left empty, but not half filled. */
export function ReadinessStep({ values, set, currencyCode }: { values: Record<Key, string>; set: Setters; currencyCode: string }) {
  const { t } = useAppRuntime();
  const { polNumber, polInsurer, polAmount, polStart, polEnd, emCode, emTitle, emRisk, emSalvage } = values;
  const { setPolNumber, setPolInsurer, setPolAmount, setPolStart, setPolEnd, setEmCode, setEmTitle, setEmRisk, setEmSalvage } = set;
  return (
                <div className="space-y-6">
              <div>
                <h2 className="font-serif text-xl font-medium">{t("wizStep4Title")}</h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  {t("regDesc")}
                </p>
                <p className="mt-2 text-sm" data-testid="text-backup-note">{t("wizBackupNote")}</p>
              </div>
              <div className="space-y-3 rounded border border-border p-4">
                <div className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">{t("wizInsurancePolicyNo")} ({t("optional")})</div>
                <div className="grid gap-3 sm:grid-cols-3">
                  <input className="inp" placeholder={t("wizInsurancePolicyNo")} aria-label={t("wizInsurancePolicyNo")} value={polNumber} onChange={(e) => setPolNumber(e.target.value)} />
                  <input className="inp" placeholder={t("wizInsurerName")} aria-label={t("wizInsurerName")} value={polInsurer} onChange={(e) => setPolInsurer(e.target.value)} />
                  <input className="inp font-mono" dir="ltr" type="text" inputMode="decimal" pattern="[0-9]+(\.[0-9]{1,4})?" placeholder={`${t("wizCoverageAmount")} (${currencyCode})`} aria-label={`${t("wizCoverageAmount")} (${currencyCode})`} value={polAmount} onChange={(e) => setPolAmount(e.target.value)} />
                  <input className="inp" dir="ltr" type="date" aria-label={t("wizPolicyStart")} title={t("wizPolicyStart")} value={polStart} onChange={(e) => setPolStart(e.target.value)} />
                  <input className="inp" dir="ltr" type="date" aria-label={t("wizPolicyEnd")} title={t("wizPolicyEnd")} value={polEnd} onChange={(e) => setPolEnd(e.target.value)} />
                </div>
              </div>
              <div className="space-y-3 rounded border border-border p-4">
                <div className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">{t("wizEmergencyTitle")} ({t("optional")})</div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <input className="inp font-mono text-xs" dir="ltr" placeholder={say("EMP-MAIN-01")} aria-label={say("EMP-MAIN-01")} value={emCode} onChange={(e) => setEmCode(e.target.value)} />
                  <input className="inp" placeholder={t("wizEmergencyTitle")} aria-label={t("wizEmergencyTitle")} value={emTitle} onChange={(e) => setEmTitle(e.target.value)} />
                  <input className="inp" placeholder={t("summary")} aria-label={t("summary")} value={emRisk} onChange={(e) => setEmRisk(e.target.value)} />
                  <input className="inp" placeholder={t("details")} aria-label={t("details")} value={emSalvage} onChange={(e) => setEmSalvage(e.target.value)} />
                </div>
              </div>
            </div>
  );
}

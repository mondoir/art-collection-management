import { serverText } from "@/lib/i18n/phrase";
import { Panel } from "@/components/kit";
import { useAppRuntime } from "@/lib/settings-context";
import { fmtDate } from "@/lib/format";
import type { EmailStatus } from "./use-mail-settings";

const STATUS = { sending: "mailSending", sent: "mailDelivered", failed: "mailFailed" } as const;

export function MailHistory({ history }: { history: EmailStatus["history"] }) {
  const { t } = useAppRuntime();
  return (
    <Panel title={t("mailHistory")}>
      <div className="space-y-2 p-5 text-sm">
        {history.length ? (
          <ul className="max-h-72 divide-y divide-border overflow-auto" tabIndex={0} aria-label={t("mailHistory")}>
            {history.map((row) => (
              <li key={row.id} className="py-2">
                <span dir="ltr">{row.email}</span> · {t(STATUS[row.status])} · {fmtDate(row.at, "d MMM, HH:mm")}
                {row.issue && <div className="text-destructive">{serverText(row.issue)}</div>}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-muted-foreground">{t("mailNone")}</p>
        )}
        <p className="text-xs text-muted-foreground">{t("mailAcceptedNote")}</p>
        <p className="text-xs text-muted-foreground">{t("mailAlertsNote")}</p>
        <p className="text-xs text-muted-foreground">{t("mailOfflineNote")}</p>
      </div>
    </Panel>
  );
}

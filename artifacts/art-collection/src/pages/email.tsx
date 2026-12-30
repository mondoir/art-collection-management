import { say, serverText } from "@/lib/i18n/phrase";
import type { FormEvent } from "react";
import { ServerOnly } from "@/components/demo-server-notice";
import { ErrorState, Field, Page, PageHeader, Panel, SkeletonRows } from "@/components/kit";
import { Button } from "@/components/ui/button";
import { MailHistory } from "@/features/email/mail-history";
import { useMailSettings, type Draft } from "@/features/email/use-mail-settings";
import { useAppRuntime } from "@/lib/settings-context";

export default function EmailSettings() {
  const { t } = useAppRuntime();
  const mail = useMailSettings();
  const { status, saved, values } = mail;
  const header = <PageHeader eyebrow={t("administration")} title={t("mailNav")} desc={t("mailDesc")} />;
  if (status.isError || saved.isError) return <Page>{header}<ErrorState onRetry={() => void Promise.all([status.refetch(), saved.refetch()])} /></Page>;
  if (!status.data || !saved.data) return <Page>{header}<SkeletonRows rows={6} /></Page>;

  const { smtp, origin } = saved.data;
  const state = status.data.problem ? "problem" : !status.data.configured ? "off" : smtp.source === "app" ? "app" : "server";
  const field = (name: keyof Draft) => ({
    className: "inp",
    dir: "ltr" as const,
    value: values[name],
    onChange: (event: { target: { value: string } }) => mail.edit({ [name]: event.target.value }),
    "data-testid": `input-mail-${name}`,
  });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    void mail.save();
  };
  // Test uses the same required fields as save.
  const test = (form: HTMLFormElement | null) => {
    if (form?.reportValidity()) void mail.test();
  };

  return (
    <Page>
      {header}
      <p role="status" data-testid="text-mail-state" className={`mb-4 rounded border p-4 text-sm ${state === "problem" ? "border-destructive/40 text-destructive" : "border-border"}`}>
        {state === "problem" ? `${t("mailStateProblem")}: ${serverText(status.data.problem ?? "")}` : t(state === "off" ? "mailStateOff" : state === "app" ? "mailStateApp" : "mailStateServer")}
        {state === "server" && <span className="mt-1 block text-muted-foreground" dir="ltr">{status.data.from} · {status.data.publicUrl}</span>}
      </p>

      <ServerOnly>
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <Panel title={t("mailServerTitle")}>
          <form className="space-y-4 p-5" onSubmit={submit}>
            <Field label={t("mailAddress")} hint={t(origin.locked ? "mailAddressFixed" : "mailAddressHelp")}>
              <input type="url" required={!origin.locked} disabled={origin.locked} placeholder="https://collection.example.org" {...field("publicUrl")} />
            </Field>
            <div className="grid gap-4 md:grid-cols-2">
              <Field label={t("mailHost")} hint={t("mailHostHelp")}>
                <input required {...field("host")} />
              </Field>
              <Field label={t("mailPort")}>
                <input type="number" required min={1} max={65535} step={1} {...field("port")} />
              </Field>
              <Field label={t("mailEncryption")}>
                <select {...field("security")} onChange={(e) => mail.edit({ security: e.target.value, port: e.target.value === "tls" ? "465" : "587" })}>
                  <option value="starttls">{t("mailStartTls")}</option>
                  <option value="tls">{t("mailTlsMode")}</option>
                </select>
              </Field>
              <Field label={t("mailFrom")}>
                <input type="email" required placeholder={say("collection@example.org")} {...field("from")} />
              </Field>
              <Field label={t("mailUser")} hint={t("mailUserHelp")}>
                <input autoComplete="off" {...field("user")} />
              </Field>
              <Field label={t("mailPasswordLabel")} hint={smtp.secret === "set" ? t("mailPasswordKeep") : smtp.secret === "unreadable" ? t("mailPasswordLost") : undefined}>
                <input type="password" autoComplete="new-password" disabled={!values.user} {...field("password")} />
              </Field>
            </div>
            <Field label={t("mailOwnPassword")} hint={t("mailOwnPasswordHelp")}>
              <input type="password" autoComplete="current-password" className="inp" required value={mail.own} onChange={(e) => mail.setOwn(e.target.value)} data-testid="input-mail-own-password" />
            </Field>
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="outline" className="min-h-11" disabled={mail.busy} onClick={(e) => test(e.currentTarget.form)} data-testid="button-mail-test">{t("mailTestDraft")}</Button>
              <Button type="submit" className="min-h-11" disabled={mail.busy} data-testid="button-mail-save">{t("mailSaveOn")}</Button>
              {status.data.configured && <Button type="button" variant="outline" className="min-h-11" disabled={mail.busy || !mail.own} onClick={() => void mail.turnOff()} data-testid="button-mail-off">{t("mailTurnOff")}</Button>}
              {smtp.source === "app" && <Button type="button" variant="outline" className="min-h-11" disabled={mail.busy || !mail.own} onClick={() => void mail.remove()} data-testid="button-mail-remove">{t("mailRemove")}</Button>}
              {status.data.configured && <Button type="button" variant="outline" className="min-h-11" disabled={mail.busy} onClick={() => void mail.testSaved()} data-testid="button-test-email">{t("mailTest")}</Button>}
            </div>
            {mail.result && <p role={mail.result.failed ? "alert" : "status"} data-testid="text-mail-result" className={`text-sm ${mail.result.failed ? "text-destructive" : ""}`}>{mail.result.text}</p>}
          </form>
        </Panel>
        <MailHistory history={status.data.history} />
      </div>
      </ServerOnly>
    </Page>
  );
}

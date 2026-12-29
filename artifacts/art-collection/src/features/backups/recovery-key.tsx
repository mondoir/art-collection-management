import { serverText } from "@/lib/i18n/phrase";
import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Field, Panel } from "@/components/kit";
import { Button } from "@/components/ui/button";
import type { BackupStatus } from "@/components/system-ops/types";
import { errMsg } from "@/lib/format";
import { sessionApi } from "@/lib/session-api";
import { useAppRuntime } from "@/lib/settings-context";

const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"; // no look-alike characters
/** 30 random characters in groups of five, about 148 bits. */
function newKey() {
  let text = "";
  while (text.length < 30) {
    const [byte] = crypto.getRandomValues(new Uint8Array(1));
    // Discard the top of the range so every character is equally likely.
    if (byte! < 256 - (256 % ALPHABET.length)) text += ALPHABET[byte! % ALPHABET.length];
  }
  return text.match(/.{5}/g)!.join("-");
}

/** Set up or replace the recovery key. It is shown once, before it is saved. */
export function RecoveryKey({ status }: { status: BackupStatus | undefined }) {
  const { t } = useAppRuntime();
  const qc = useQueryClient();
  const [key, setKey] = useState<string | null>(null);
  const [typed, setTyped] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const info = status?.recoveryKey;
  if (!info) return null;

  const close = () => {
    setKey(null);
    setTyped("");
    setPassword("");
    setError(null);
  };
  const download = () => {
    const url = URL.createObjectURL(new Blob([`Mondoir Collection Manager backup recovery key\n\n${key}\n`], { type: "text/plain" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "backup-recovery-key.txt";
    link.click();
    URL.revokeObjectURL(url);
  };
  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await sessionApi("/system/backups/recovery-key", "PUT", { passphrase: key, replace: info.source === "app", expectedRevision: info.revision, currentPassword: password });
      close();
      await Promise.all(["system-backup-status", "system-backup-settings"].map((name) => qc.invalidateQueries({ queryKey: [name] })));
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setBusy(false);
    }
  };
  const confirmed = Boolean(key) && typed.trim().toUpperCase() === key!.slice(-5);

  return (
    <Panel title={t("sysKeyTitle")}>
      <div className="space-y-4 p-5">
        <p role="status" data-testid="text-key-state" className={`text-sm ${info.configured ? "" : "text-destructive"}`}>
          {(info.problem && serverText(info.problem)) ?? t(!info.configured ? "sysKeyMissing" : info.source === "server" ? "sysKeyServer" : "sysKeyPresent")}
        </p>
        {info.source !== "server" && !key && (
          <Button type="button" variant="outline" className="min-h-11" onClick={() => setKey(newKey())} data-testid="button-key-new">
            {t(info.source === "app" ? "sysKeyReplace" : "sysKeySetUp")}
          </Button>
        )}
        {key && (
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              void save();
            }}
          >
            {info.source === "app" && <p role="alert" className="text-sm text-destructive">{t("sysKeyOldNeeded")}</p>}
            <p className="text-sm">{t("sysKeyOnce")}</p>
            <output className="block break-all rounded border border-border bg-muted p-3 font-mono text-base" dir="ltr" data-testid="text-new-key">{key}</output>
            <Button type="button" variant="outline" className="min-h-11" onClick={download}>{t("sysKeyDownload")}</Button>
            <div className="grid gap-4 md:grid-cols-2">
              <Field label={t("sysKeyConfirm")}>
                <input className="inp" dir="ltr" autoComplete="off" required value={typed} onChange={(e) => setTyped(e.target.value)} data-testid="input-key-confirm" />
              </Field>
              <Field label={t("mailOwnPassword")}>
                <input className="inp" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} data-testid="input-key-password" />
              </Field>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button type="submit" className="min-h-11" disabled={busy || !confirmed} data-testid="button-key-save">{t("sysKeyUse")}</Button>
              <Button type="button" variant="outline" className="min-h-11" onClick={close}>{t("sysDiscard")}</Button>
            </div>
            {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          </form>
        )}
      </div>
    </Panel>
  );
}

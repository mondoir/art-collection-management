import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/kit";
import { useAppRuntime } from "@/lib/settings-context";
import { sessionApi } from "@/lib/session-api";
import { errMsg } from "@/lib/format";

/** The token from an emailed link. It stays in the fragment, which is never sent to a server. */
export const resetTokenFromLocation = () => /^#reset=([A-Za-z0-9_-]{20,100})$/.exec(window.location.hash)?.[1] ?? null;
const clearFragment = () => window.history.replaceState(null, "", window.location.pathname + window.location.search);

function Message({ error, done }: { error: string | null; done: string | null }) {
  if (error) return <div role="alert" className="text-sm text-destructive">{error}</div>;
  if (done) return <div role="status" className="text-sm text-foreground">{done}</div>;
  return null;
}

export function ForgotPassword({ initialEmail }: { initialEmail: string }) {
  const { t } = useAppRuntime();
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState(initialEmail);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (!open)
    return (
      <Button type="button" variant="link" className="min-h-11 px-0" onClick={() => { setEmail(initialEmail); setOpen(true); }}>
        {t("mailForgot")}
      </Button>
    );
  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await sessionApi("/auth/forgot-password", "POST", { email: email.trim() });
      setDone(t("mailSent"));
    } catch (err) {
      setError(errMsg(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <form className="space-y-3 rounded border border-border/80 bg-muted/30 p-3.5" onSubmit={send}>
      <Field label={t("authEmailLabel")}>
        <input className="min-h-11 inp" dir="ltr" type="email" required autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} />
      </Field>
      <Message error={error} done={done} />
      <Button type="submit" variant="outline" className="w-full min-h-11" disabled={busy || Boolean(done)}>{t("mailSendLink")}</Button>
    </form>
  );
}

export function ResetPasswordScreen({ token, onDone }: { token: string; onDone: () => void }) {
  const { t } = useAppRuntime();
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (password.length < 12) return setError(t("authPasswordTooShort"));
    if (password !== confirm) return setError(t("authPasswordMismatch"));
    setBusy(true);
    try {
      await sessionApi("/auth/reset-password", "POST", { token, newPassword: password });
      clearFragment();
      setDone(t("mailResetDone"));
    } catch (err) {
      setError(errMsg(err));
    } finally {
      setBusy(false);
    }
  };
  const leave = () => {
    clearFragment();
    onDone();
  };
  return (
    <div className="grid min-h-[100dvh] place-items-center bg-background p-6">
      <form className="w-full max-w-md space-y-4 rounded-lg border border-border bg-card p-8 shadow-sm" onSubmit={save}>
        <h1 className="font-serif text-2xl font-medium">{t("mailNewPassword")}</h1>
        {!done && (
          <>
            <Field label={t("authNewPasswordLabel")}>
              <input className="min-h-11 inp" dir="ltr" type="password" required minLength={12} maxLength={200} autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
            </Field>
            <Field label={t("authConfirmPasswordLabel")}>
              <input className="min-h-11 inp" dir="ltr" type="password" required minLength={12} maxLength={200} autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
            </Field>
          </>
        )}
        <Message error={error} done={done} />
        {!done && <Button type="submit" className="w-full min-h-11" disabled={busy}>{t("mailSetPassword")}</Button>}
        <Button type="button" variant="outline" className="w-full min-h-11" onClick={leave}>{t("mailBackToSignIn")}</Button>
      </form>
    </div>
  );
}

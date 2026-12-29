import { say } from "@/lib/i18n/phrase";
import { endSession } from "@/lib/sign-out";
import { RestoreReceipt } from "@/features/backups/restore-receipt";
import { useEffect, useState } from "react";
import { ForgotPassword, ResetPasswordScreen, resetTokenFromLocation } from "@/components/auth/email-recovery";
import { KeyRound, Loader2, ShieldAlert, UserPlus } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/kit";
import { Mark } from "@/components/brand-mark";
import { TermsAgreementBox } from "@/components/terms-agreement-box";
import { useAppRuntime } from "@/lib/settings-context";

interface SetupStatus {
  needsBootstrap: boolean;
  authenticated: boolean;
  recoveryAvailable?: boolean;
  defaultLanguage?: string;
}

export function getCsrfToken(): string {
  if (typeof document === "undefined") return "";
  const match = document.cookie.match(/(?:^|;\s*)mcm_csrf=([^;]+)/);
  return match?.[1] ? decodeURIComponent(match[1]) : "";
}

export function AuthGate({ onAuthenticated }: { onAuthenticated: () => void }) {
  const { t, tError, setLang } = useAppRuntime();
  const [setup, setSetup] = useState<SetupStatus | null>(null);
  const [email, setEmail] = useState("");
  const [fullName, setFullName] = useState("");
  const [password, setPassword] = useState("");
  const [setupToken, setSetupToken] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [resetToken, setResetToken] = useState(resetTokenFromLocation);
  const qc = useQueryClient();

  const [statusFailed, setStatusFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    setStatusFailed(false);
    fetch(`${import.meta.env.BASE_URL}api/auth/setup-status`, { credentials: "include" })
      .then((r) => {
        if (!r.ok) throw new Error(say("HTTP {status}", { status: r.status }));
        return r.json();
      })
      .then((d: SetupStatus) => {
        setSetup(d);
        if (d.defaultLanguage) setLang(d.defaultLanguage);
      })
      // Guessing would show sign-in on an installation that has no account yet.
      .catch(() => setStatusFailed(true));
  }, [setLang, attempt]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (setup?.needsBootstrap && !termsAccepted) {
      setError(say("Please review and accept the Elastic License 2.0 and Terms & Disclaimer to continue."));
      return;
    }
    setSubmitting(true);
    try {
      const endpoint = setup?.needsBootstrap
        ? `${import.meta.env.BASE_URL}api/auth/bootstrap`
        : `${import.meta.env.BASE_URL}api/auth/login`;
      const payload = setup?.needsBootstrap
        ? { email: email.trim(), fullName: fullName.trim(), password, setupToken: setupToken.trim() }
        : { email: email.trim(), password };

      const res = await fetch(endpoint, {
        method: "POST",
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
          ...(getCsrfToken() ? { "X-CSRF-Token": getCsrfToken() } : {}),
        },
        body: JSON.stringify(payload),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string; code?: string };
      if (!res.ok) {
        setError(tError(json, json.error || t("serverNoResponse")));
        return;
      }
      await qc.invalidateQueries();
      onAuthenticated();
    } catch {
      setError(t("serverNoResponse"));
    } finally {
      setSubmitting(false);
    }
  }

  const isBootstrap = Boolean(setup?.needsBootstrap);

  if (resetToken) return <ResetPasswordScreen token={resetToken} onDone={() => setResetToken(null)} />;

  return (
    <div className="grid min-h-[100dvh] lg:grid-cols-[1.1fr_1fr]">
      <div className="relative hidden overflow-hidden bg-sidebar p-12 text-sidebar-foreground lg:flex lg:flex-col lg:justify-between">
        <div className="flex items-center gap-3">
          <Mark className="h-9 w-9" />
          <div>
            <div className="text-sm font-semibold tracking-wide">{t("brandName")} {t("brandSub")}</div>
            <div className="text-[11px] uppercase tracking-[0.14em] text-sidebar-foreground/60">
              {t("topStandard")}
            </div>
          </div>
        </div>
        <div className="max-w-md space-y-4">
          <h1 className="font-serif text-4xl leading-tight">
            {isBootstrap ? t("authBootstrapTitle") : t("authSignInTitle")}
          </h1>
          <p className="text-sm leading-relaxed text-sidebar-foreground/75">
            {isBootstrap ? t("authBootstrapDesc") : t("authSignInDesc")}
          </p>
        </div>
        <div className="text-xs text-sidebar-foreground/70">
          {t("topStandard")}</div>
      </div>

      <main className="flex items-center justify-center p-6 sm:p-12">
        <div className="w-full max-w-md space-y-6">
          <div className="space-y-1.5">
            <div className="eyebrow">{t("authEyebrow")}</div>
            <h2 className="font-serif text-2xl font-medium">
              {isBootstrap ? t("authBootstrapTitle") : t("authSignInTitle")}
            </h2>
          </div>

          <RestoreReceipt />

          {statusFailed && (
            <div role="alert" className="space-y-2 rounded border border-destructive/30 bg-destructive/5 p-3 text-sm">
              <p>{t("authStatusFailed")}</p>
              <Button type="button" variant="outline" size="sm" onClick={() => setAttempt((n) => n + 1)}>{t("retry")}</Button>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            {isBootstrap && (
              <>
                <Field label={t("authSetupTokenLabel")} hint={t("authSetupTokenHint")}>
                  <input
                    className="min-h-11 inp font-mono text-xs"
                    dir="ltr"
                    type="text"
                    required
                    value={setupToken}
                    onChange={(e) => setSetupToken(e.target.value)}
                    placeholder="MONDOIR_CM_SETUP_TOKEN"
                  />
                </Field>
                <Field label={t("authFullNameLabel")}>
                  <input
                    className="min-h-11 inp"
                    type="text"
                    required
                    minLength={2}
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    autoComplete="name"
                  />
                </Field>
              </>
            )}

            <Field label={t("authEmailLabel")}>
              <input
                className="min-h-11 inp"
                dir="ltr"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder={say("name@example.org")}
                autoComplete="username"
              />
            </Field>

            <Field label={isBootstrap ? t("authNewPasswordLabel") : t("authPasswordLabel")}>
              <input
                className="min-h-11 inp"
                dir="ltr"
                type="password"
                required
                minLength={isBootstrap ? 12 : 1}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete={isBootstrap ? "new-password" : "current-password"}
              />
            </Field>

            {isBootstrap && (
              <TermsAgreementBox
                id="bootstrap-accept-elv2-terms"
                accepted={termsAccepted}
                onAcceptedChange={setTermsAccepted}
              />
            )}

            {error && (
              <div role="alert" className="flex gap-2.5 rounded border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">
                <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            <Button type="submit" className="w-full min-h-11" disabled={submitting || (isBootstrap && !termsAccepted)}>
              {submitting ? (
                <Loader2 className="me-2 h-4 w-4 animate-spin" />
              ) : isBootstrap ? (
                <UserPlus className="me-2 h-4 w-4" />
              ) : (
                <KeyRound className="me-2 h-4 w-4" />
              )}
              {isBootstrap ? t("authBootstrapBtn") : t("authSignInBtn")}
            </Button>

          </form>

          {/* Outside the sign-in form: it has a form of its own, and forms must not nest. */}
          <div className="mt-4 space-y-4">
            {!isBootstrap && setup?.recoveryAvailable && <ForgotPassword initialEmail={email} />}

            {!isBootstrap && (
              <details className="rounded border border-border/80 bg-muted/30 px-3.5 text-sm">
                <summary className="min-h-11 cursor-pointer py-3 font-medium text-foreground focus-visible:outline-2 focus-visible:outline-ring">
                  {t("authRecoveryHelp")}
                </summary>
                <div className="space-y-2 pb-3 leading-relaxed">
                  <p>{t("authStaffReset")}</p>
                  <p>{t("authHostReset")}</p>
                </div>
              </details>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}

export function ChangePasswordGate({
  email,
  onChanged,
}: {
  email: string;
  onChanged: () => void;
}) {
  const { t, tError } = useAppRuntime();
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const qc = useQueryClient();

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (newPassword.length < 12) {
      setError(t("authPasswordTooShort"));
      return;
    }
    if (newPassword !== confirmPassword) {
      setError(t("authPasswordMismatch"));
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch(`${import.meta.env.BASE_URL}api/auth/change-password`, {
        method: "POST",
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
          ...(getCsrfToken() ? { "X-CSRF-Token": getCsrfToken() } : {}),
        },
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string; code?: string };
      if (!res.ok) {
        setError(tError(json, json.error || t("serverNoResponse")));
        return;
      }
      await qc.invalidateQueries();
      onChanged();
    } catch {
      setError(t("serverNoResponse"));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="grid min-h-[100dvh] place-items-center bg-background p-6">
      <div className="w-full max-w-md rounded-lg border border-border bg-card p-8 shadow-sm space-y-6">
        <div className="space-y-1.5">
          <div className="eyebrow">{t("authForceChangeTitle")}</div>
          <h2 className="font-serif text-2xl font-medium">{t("authForceChangeTitle")}</h2>
          <p className="text-xs text-muted-foreground">
            {t("authForceChangeDesc")} (<span className="font-mono break-all" dir="ltr">{email}</span>)
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <Field label={t("authCurrentPasswordLabel")}>
            <input
              className="min-h-11 inp"
              dir="ltr"
              type="password"
              required
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              autoComplete="current-password"
            />
          </Field>
          <Field label={t("authNewPasswordLabel")}>
            <input
              className="min-h-11 inp"
              dir="ltr"
              type="password"
              required
              minLength={12}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              autoComplete="new-password"
            />
          </Field>
          <Field label={t("authConfirmPasswordLabel")}>
            <input
              className="min-h-11 inp"
              dir="ltr"
              type="password"
              required
              minLength={12}
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              autoComplete="new-password"
            />
          </Field>
          {error && (
            <div role="alert" className="flex gap-2.5 rounded border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}
          <Button type="submit" className="w-full min-h-11" disabled={submitting}>
            {submitting ? <Loader2 className="me-2 h-4 w-4 animate-spin" /> : <KeyRound className="me-2 h-4 w-4" />}{say("Update Password & Continue")}</Button>
        </form>
        <Button type="button" variant="ghost" className="w-full min-h-11" onClick={() => void endSession(() => qc.clear()).catch(() => setError(t("serverNoResponse")))} data-testid="button-gate-sign-out">
          {t("authSignOutBtn")}
        </Button>
      </div>
    </div>
  );
}

import { say } from "@/lib/i18n/phrase";
import { useState } from "react";
import { Check, Copy, KeyRound, X } from "lucide-react";
import { Button } from "@/components/ui/button";

export interface IssuedCredentials {
  fullName: string;
  email: string;
  temporaryPassword: string;
  reason: "created" | "reset";
}

/** A one-time password, shown once to the administrator who issued it. */
export function IssuedCredentialsPanel({ issuedCreds, onDismiss }: { issuedCreds: IssuedCredentials; onDismiss: () => void }) {
  const [copied, setCopied] = useState(false);
  const [refused, setRefused] = useState(false);
  return (

        <div
          role="status"
          data-testid="panel-issued-credentials"
          className="mb-5 rounded-md border-2 border-amber-500/70 border-s-4 border-s-amber-600 bg-amber-50/95 p-5 shadow-sm space-y-3.5 text-amber-950 dark:bg-amber-950/35 dark:text-amber-50 dark:border-amber-500/50"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-amber-500/20 text-amber-800 dark:text-amber-300">
                <KeyRound className="h-4 w-4" />
              </div>
              <div>
                <div className="eyebrow text-amber-800 dark:text-amber-300 font-semibold">
                  {issuedCreds.reason === "created" ? say("New User One-Time Password") : say("Password Reset Issued")}
                </div>
                <p className="mt-1 text-sm text-amber-950 dark:text-amber-100">{say("Share these credentials directly with")}{" "}<strong>{issuedCreds.fullName}</strong>{" "}{say("(no email is sent from this local server). They will be forced to choose a private password on sign-in.")}</p>
              </div>
            </div>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="text-amber-900 hover:bg-amber-500/15 dark:text-amber-200"
              onClick={onDismiss}
              aria-label={say("Dismiss temporary password")}
            >
              <X className="h-4 w-4" />
            </Button>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3 rounded border border-amber-400/60 bg-white/95 dark:bg-card px-4 py-3 font-mono text-xs" dir="ltr">
            <div className="space-y-1.5">
              <div>
                <span className="text-muted-foreground">{say("Email:")}</span>{" "}
                <span className="font-medium text-foreground">{issuedCreds.email}</span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-muted-foreground">{say("Temporary Password:")}</span>
                <strong
                  className="rounded bg-amber-100 px-2 py-0.5 text-sm font-semibold tracking-wide text-amber-950 ring-1 ring-amber-400/70 select-all dark:bg-amber-900/60 dark:text-amber-100"
                  data-testid="text-temporary-password"
                >
                  {issuedCreds.temporaryPassword}
                </strong>
              </div>
            </div>
            <Button
              type="button"
              size="sm"
              className="bg-amber-700 text-white hover:bg-amber-800 dark:bg-amber-600 dark:hover:bg-amber-500"
              onClick={() => {
                const text = say("Email: {email}\nTemporary Password: {temporaryPassword}\n(You will be prompted to set a new password upon signing in.)", { email: issuedCreds.email, temporaryPassword: issuedCreds.temporaryPassword });
                // Plain HTTP often has no clipboard at all, so both a throw and a refusal are reported.
                void (async () => navigator.clipboard.writeText(text))().then(
                  () => { setCopied(true); setRefused(false); },
                  () => setRefused(true),
                );
              }}
              data-testid="button-copy-credentials"
            >
              {copied ? <Check className="me-1.5 h-3.5 w-3.5" /> : <Copy className="me-1.5 h-3.5 w-3.5" />}
              {copied ? say("Copied") : say("Copy Credentials")}
            </Button>
          </div>
          {refused && <p role="alert" className="text-sm font-medium">{say("The browser did not allow copying. Select the password above and copy it by hand.")}</p>}
          <p className="text-[11px] font-medium text-amber-900/90 dark:text-amber-200/80">{say("This password is displayed once and cannot be retrieved after dismissing. Use Reset Password if the user loses it.")}</p>
        </div>
  );
}

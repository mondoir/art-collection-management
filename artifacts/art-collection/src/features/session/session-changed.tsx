import { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { say } from "@/lib/i18n/phrase";

/** Replaces the whole application, so nothing shown to the earlier sign-in stays. */
export function SessionChanged() {
  const queries = useQueryClient();
  useEffect(() => queries.clear(), [queries]);
  return (
    <main className="grid min-h-[100dvh] place-items-center bg-background p-6">
      <div role="alertdialog" aria-labelledby="session-title" aria-describedby="session-text" className="w-full max-w-md space-y-4 rounded-lg border border-border bg-card p-8">
        <h1 id="session-title" className="font-serif text-2xl font-medium">{say("The sign-in changed")}</h1>
        <p id="session-text" className="text-sm text-muted-foreground">{say("This browser was signed out, signed in again or given a different role since this page was opened. Nothing more is sent from it. Reload, check who is signed in and repeat your change.")}</p>
        <Button autoFocus className="min-h-11 w-full" onClick={() => window.location.reload()} data-testid="button-session-reload">{say("Reload")}</Button>
      </div>
    </main>
  );
}

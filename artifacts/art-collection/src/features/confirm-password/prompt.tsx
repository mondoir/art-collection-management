import { useEffect, useRef, useState, type FormEvent } from "react";
import { say } from "@/lib/i18n/phrase";
import { sessionApi } from "@/lib/session-api";
import { errMsg } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field } from "@/components/kit";
import { registerPasswordPrompt } from "./ensure";

/** One dialog for the whole application. */
export function PasswordPrompt() {
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const answer = useRef<((allowed: boolean) => void) | null>(null);

  const finish = (allowed: boolean) => {
    setOpen(false);
    setPassword("");
    setError("");
    answer.current?.(allowed);
    answer.current = null;
  };
  useEffect(() => {
    registerPasswordPrompt(() => new Promise<boolean>((resolve) => {
      answer.current?.(false);
      answer.current = resolve;
      setOpen(true);
    }));
    return () => registerPasswordPrompt(null);
  }, []);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    try {
      await sessionApi("/auth/confirm-password", "POST", { currentPassword: password });
      finish(true);
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) finish(false); }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{say("Enter your password to continue.")}</DialogTitle>
          <DialogDescription>{say("This is asked before exports, backups, restores and updates, unless you signed in or entered it in the last 15 minutes.")}</DialogDescription>
        </DialogHeader>
        <form onSubmit={(e) => void submit(e)} className="space-y-4">
          <Field label={say("Password")}>
            <Input type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} data-testid="input-confirm-password" />
          </Field>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => finish(false)}>{say("Cancel")}</Button>
            <Button type="submit" disabled={busy || !password} data-testid="button-confirm-password">{say("Continue")}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

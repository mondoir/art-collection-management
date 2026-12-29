// Shown while the outcome of a restore is unknown, also after signing in again.
import { useCallback, useEffect, useState } from "react";
import { apiFetch } from "@/components/system-ops/types";
import { Button } from "@/components/ui/button";
import { say, serverText } from "@/lib/i18n/phrase";
import { PENDING_CHANGED, readPending, clearPending } from "./restore-pending";
import { saveReceipt } from "./restore-receipt";

export interface RestoreAnswer {
  state: "running" | "committed" | "unchanged";
  message: string | null;
}
export type Check = RestoreAnswer | "sign-in" | "busy" | "unreachable";

/** Asks the server. A final answer is returned once and the reference is forgotten by the caller. */
export async function askRestore(id: string): Promise<Check> {
  try {
    const res = await apiFetch(`/system/backups/restore-operations/${id}/settle`, { method: "POST" });
    if (res.ok) return (await res.json()) as RestoreAnswer;
    return res.status === 401 || res.status === 403 ? "sign-in" : res.status === 503 ? "busy" : "unreachable";
  } catch {
    return "unreachable";
  }
}

export function usePendingRestore() {
  const [id, setId] = useState(readPending);
  useEffect(() => {
    const update = () => setId(readPending());
    window.addEventListener(PENDING_CHANGED, update);
    window.addEventListener("storage", update);
    return () => {
      window.removeEventListener(PENDING_CHANGED, update);
      window.removeEventListener("storage", update);
    };
  }, []);
  return id;
}

export function RestoreOutcome({ onSettled }: { onSettled: () => void }) {
  const id = usePendingRestore();
  const [status, setStatus] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [unchanged, setUnchanged] = useState<string | null>(null);
  const check = useCallback(async (reference: string) => {
    setChecking(true);
    const answer = await askRestore(reference);
    setChecking(false);
    if (answer === "sign-in") setStatus(say("Sign in as an administrator to learn what happened."));
    else if (answer === "busy") setStatus(say("The server is still replacing the collection or recovering. Check again shortly. If this does not change, restart the application."));
    else if (answer === "unreachable") setStatus(say("The server cannot be reached. Check again shortly."));
    else if (answer.state === "running") setStatus(say("The restore is still running. Check again shortly."));
    else {
      if (answer.state === "committed") {
        saveReceipt(serverText(answer.message ?? ""));
        onSettled();
      } else setUnchanged(serverText(answer.message ?? ""));
      setStatus(null);
      clearPending();
    }
  }, [onSettled]);
  // Once, when the page opens. A restore started on this page reports by itself.
  const [opened] = useState(readPending);
  useEffect(() => {
    if (opened) void check(opened);
  }, [opened, check]);

  if (unchanged !== null)
    return (
      <div role="status" className="mb-4 space-y-2 rounded border border-border p-4 text-sm" data-testid="restore-unchanged">
        <p className="font-medium">{say("The restore did not replace anything.")}</p>
        <p className="break-words">{unchanged}</p>
        <Button type="button" size="sm" variant="outline" onClick={() => setUnchanged(null)}>{say("Dismiss")}</Button>
      </div>
    );
  if (!id) return null;
  return (
    <div role="alert" className="mb-4 space-y-2 rounded border border-destructive/40 p-4 text-sm text-foreground" data-testid="restore-unknown">
      <p className="font-medium">{say("The outcome of a restore is not known yet.")}</p>
      <p>{status ?? say("Do not start another restore until this is answered.")}</p>
      <Button type="button" size="sm" variant="outline" className="min-h-11" disabled={checking} onClick={() => void check(id)}>{say("Check again")}</Button>
    </div>
  );
}

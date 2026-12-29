import { say } from "./i18n/phrase.ts";
import { getCsrfToken } from "@/components/auth-gate";
import { purgeDrafts } from "@/lib/drafts";
import { confirmLeave } from "@/lib/use-leave-guard";

/** Ends the session on the server, then reloads so nothing of it stays in memory. */
export async function endSession(clear: () => void): Promise<void> {
  // Asked before the session ends, not by the reload after it.
  if (!confirmLeave()) return;
  const token = getCsrfToken();
  const res = await fetch(`${import.meta.env.BASE_URL}api/auth/logout`, {
    method: "POST",
    credentials: "include",
    headers: token ? { "X-CSRF-Token": token } : {},
  });
  // 401 means there is no session left to end.
  if (!res.ok && res.status !== 401) throw new Error(say("Sign-out failed"));
  purgeDrafts();
  clear();
  window.location.reload();
}

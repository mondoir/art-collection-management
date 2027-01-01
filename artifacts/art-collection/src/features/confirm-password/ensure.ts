// The server asks for a recent password before the most sensitive actions. The
// screens ask first, so that nothing is begun and then refused.
import { sessionApi } from "@/lib/session-api";

let ask: (() => Promise<boolean>) | null = null;
export function registerPasswordPrompt(prompt: (() => Promise<boolean>) | null) {
  ask = prompt;
}

/** True when the action may go ahead. A failed check is left to the action to report. */
export async function ensureRecentPassword(): Promise<boolean> {
  const status = await sessionApi<{ recent: boolean }>("/auth/confirm-password").catch(() => ({ recent: true }));
  return status.recent || !ask || ask();
}

/** For a download link: ask if needed, then follow the link. */
export function confirmThenDownload(event: { preventDefault(): void; currentTarget: HTMLAnchorElement }) {
  event.preventDefault();
  const href = event.currentTarget.href;
  void ensureRecentPassword().then((allowed) => {
    if (!allowed) return;
    const link = Object.assign(document.createElement("a"), { href, download: "" });
    document.body.append(link);
    link.click();
    link.remove();
  });
}

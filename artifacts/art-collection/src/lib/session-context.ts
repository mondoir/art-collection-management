// Browser tabs share one sign-in cookie. A page belongs to the sign-in it was
// loaded with: it sends that sign-in's request token, never whatever the cookie
// holds now, so the server refuses its changes once another sign-in replaced it.
// The page is then taken down, with what it showed and what was typed into it.
const COOKIE = /(?:^|;\s*)mcm_csrf=([^;]+)/;
// Requests after which this page's own cookie differs on purpose.
const OWN = /\/api\/auth\/(login|bootstrap|change-password|logout)$/;
const CHECK_MS = 3_000;

let pinned: { token: string; role: string } | null = null;
let changed = false;
let own = 0;
let channel: BroadcastChannel | null = null;
const listeners = new Set<() => void>();

const cookie = () => {
  const found = document.cookie.match(COOKIE)?.[1];
  return found ? decodeURIComponent(found) : "";
};
export const replacedSession = (page: string | null, now: string) => page !== null && now !== page;

export const sessionChanged = () => changed;
export function watchSession(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}
function end() {
  if (changed) return;
  changed = true;
  listeners.forEach((listener) => listener());
}
export function checkSession() {
  if (!own && replacedSession(pinned?.token ?? null, cookie())) end();
}

export function bindSession(token: string | undefined, role: string | undefined) {
  if (!token || !role || own) return;
  if (pinned && (pinned.token !== token || pinned.role !== role)) return end();
  if (pinned) return;
  const current = cookie();
  // Without the cookie there is no sign-in shared between tabs (the demonstration).
  if (!current) return;
  if (current !== token) return end();
  pinned = { token, role };
  if (typeof BroadcastChannel !== "undefined") {
    channel = new BroadcastChannel("mondoir-session");
    channel.onmessage = checkSession;
  }
  window.addEventListener("focus", checkSession);
  document.addEventListener("visibilitychange", checkSession);
  window.setInterval(checkSession, CHECK_MS);
}

/** Sends one request of this page as the sign-in the page was loaded with. */
export async function sendInSession(path: string, headers: Headers, changes: boolean, send: () => Promise<Response>): Promise<Response> {
  if (!pinned) return send();
  const ownRequest = changes && OWN.test(path);
  if (!ownRequest) checkSession();
  if (changes) headers.set("x-csrf-token", pinned.token);
  if (!ownRequest) {
    const response = await send();
    if (changes && response.status === 403) checkSession();
    return response;
  }
  own++;
  let ended = false;
  try {
    const response = await send();
    if (!response.ok) return response;
    if (path.endsWith("/logout")) ended = true;
    else if (path.endsWith("/change-password")) {
      const body = (await response.clone().json()) as { csrfToken?: string };
      if (body.csrfToken) pinned = { ...pinned, token: body.csrfToken };
    } else {
      // Another sign-in in this tab starts from an empty page.
      window.location.reload();
    }
    channel?.postMessage("changed");
    return response;
  } finally {
    // After signing out the page reloads; until then nothing is compared.
    if (!ended) own--;
  }
}

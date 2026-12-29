import { useEffect, useRef } from "react";

// Pages with unsaved work or an operation under way. Links and programmatic
// navigation both end in history.pushState, the back button in popstate, and
// everything else in beforeunload.
const guards = new Set<{ current: string }>();
const message = () => [...guards].at(-1)?.current;
let installed = false;

/** True when nothing is unsaved, or the person agrees to leave it. */
export function confirmLeave(): boolean {
  const ask = message();
  if (!ask) return true;
  if (!window.confirm(ask)) return false;
  guards.clear();
  return true;
}

function install() {
  if (installed) return;
  installed = true;
  const push = window.history.pushState.bind(window.history);
  window.history.pushState = (state, unused, url) => {
    if (url && new URL(url, window.location.href).pathname !== window.location.pathname && !confirmLeave()) return;
    push(state, unused, url);
  };
  window.addEventListener("beforeunload", (event) => {
    if (guards.size) event.preventDefault();
  });
  // Back from the extra entry added below lands on the same address, so the
  // page is still there while we ask.
  window.addEventListener("popstate", () => {
    if (!guards.size || window.history.state?.guarded) return;
    if (confirmLeave()) window.history.back();
    else push({ guarded: true }, "", window.location.href);
  });
}

/** Asks before unsaved work is left behind. */
export function useLeaveGuard(active: boolean, text: string) {
  const entry = useRef(text);
  entry.current = text;
  useEffect(() => {
    if (!active) return;
    install();
    if (!window.history.state?.guarded) window.history.pushState({ guarded: true }, "", window.location.href);
    guards.add(entry);
    return () => void guards.delete(entry);
  }, [active]);
}

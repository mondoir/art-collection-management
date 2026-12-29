import { useEffect } from "react";
import { sessionApi } from "@/lib/session-api";

const INPUT = ["pointerdown", "pointermove", "keydown", "scroll", "touchstart", "wheel"] as const;
const BEAT_MS = 30_000;

/**
 * Tell the server somebody is using this tab. Only real input in a visible tab
 * counts, so an unattended or background tab neither shows as active nor keeps
 * its session alive.
 */
export function usePresence(enabled: boolean) {
  useEffect(() => {
    if (!enabled) return;
    let used = true;
    let lastBeat = 0;
    let stopped = false;
    const beat = () => {
      if (stopped || !used || document.visibilityState !== "visible") return;
      used = false;
      lastBeat = Date.now();
      sessionApi("/auth/presence", "POST").catch((error: { status?: number }) => {
        // The session expired or was ended elsewhere. Show the sign-in screen.
        if ((error.status === 401 || error.status === 403) && !stopped) window.location.reload();
        else used = true;
      });
    };
    const input = () => {
      if (document.visibilityState !== "visible") return;
      used = true;
      if (Date.now() - lastBeat >= BEAT_MS) beat();
    };
    for (const event of INPUT) window.addEventListener(event, input, { capture: true, passive: true });
    const timer = window.setInterval(beat, BEAT_MS);
    beat();
    return () => {
      stopped = true;
      window.clearInterval(timer);
      for (const event of INPUT) window.removeEventListener(event, input, { capture: true });
    };
  }, [enabled]);
}

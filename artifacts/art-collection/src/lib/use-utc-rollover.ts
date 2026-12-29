import { useEffect } from "react";
import type { QueryClient } from "@tanstack/react-query";
const dayMs = 86400000;
// Dates are authoritative on the server. Refresh visible data after a day boundary or resumed tab.
export function useUtcRollover(client: QueryClient) {
  useEffect(() => {
    let day = Math.floor(Date.now() / dayMs),
      timer: number;
    const refresh = () => {
      window.clearTimeout(timer);
      const now = Date.now(),
        current = Math.floor(now / dayMs);
      if (current !== day) {
        day = current;
        void client.invalidateQueries();
      }
      timer = window.setTimeout(refresh, (current + 1) * dayMs - now + 1000);
    };
    refresh();
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [client]);
}

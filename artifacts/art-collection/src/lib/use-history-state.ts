import { useState } from "react";

/**
 * State kept on the current history entry, so that going back to a list finds its
 * search and page again while a fresh visit starts clean.
 */
export function useHistoryState<T>(key: string, initial: T) {
  const [value, set] = useState<T>(() => ((window.history.state as Record<string, T> | null)?.[key] ?? initial) as T);
  const update = (next: T) => {
    set(next);
    window.history.replaceState({ ...(window.history.state ?? {}), [key]: next }, "");
  };
  return [value, update] as const;
}

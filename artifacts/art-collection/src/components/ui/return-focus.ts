import { useRef } from "react";

/**
 * Dialogs opened by code have no trigger to go back to. Remember what had the
 * focus when one opened and give it back on close, for keyboard and screen
 * reader users.
 */
export function useReturnFocus() {
  const opener = useRef<HTMLElement | null>(null);
  return {
    remember() {
      opener.current = document.activeElement as HTMLElement | null;
    },
    restore(event: Event) {
      const target = opener.current;
      if (!target?.isConnected || target === document.body) return;
      event.preventDefault();
      target.focus({ preventScroll: true });
    },
  };
}

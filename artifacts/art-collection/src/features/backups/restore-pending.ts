// The reference of a restore whose outcome this browser has not learned yet. It
// survives a closed tab; the server keeps the answer.
const KEY = "mcm.restorePending";
export const PENDING_CHANGED = "mcm:restore-pending";

/** crypto.randomUUID is missing on plain http, as on a local network. */
export const newRestoreId = () => "10000000-1000-4000-8000-100000000000".replace(/[018]/g, (c) => (Number(c) ^ (crypto.getRandomValues(new Uint8Array(1))[0]! & (15 >> (Number(c) / 4)))).toString(16));

export const readPending = () => localStorage.getItem(KEY);
/** Kept without a warning: the page that sends the restore shows its own progress. */
export const keepPending = (id: string) => localStorage.setItem(KEY, id);
/** Tells the page that the outcome has to be asked for. */
export const announcePending = () => window.dispatchEvent(new Event(PENDING_CHANGED));
export function clearPending() {
  localStorage.removeItem(KEY);
  announcePending();
}

// Unfinished work kept in this tab. Each entry belongs to one signed-in person in
// one collection (the storage is already per origin): a restore reuses user
// numbers, so the scope comes from the server and none outlives a sign-out,
// another person or a restore.
const PREFIX = "draft:";
const key = (scope: string, name: string) => `${PREFIX}${scope}:${name}`;

export function readDraft<T>(scope: string, name: string): T | null {
  try {
    return JSON.parse(sessionStorage.getItem(key(scope, name)) ?? "null") as T | null;
  } catch {
    return null;
  }
}
export function writeDraft(scope: string, name: string, value: unknown) {
  if (value === null) sessionStorage.removeItem(key(scope, name));
  else sessionStorage.setItem(key(scope, name), JSON.stringify(value));
}
/** Removes every draft, or every draft outside this scope. */
export function purgeDrafts(keepScope?: string) {
  const keep = keepScope === undefined ? null : `${PREFIX}${keepScope}:`;
  for (const name of Object.keys(sessionStorage)) {
    // The unscoped count draft of earlier versions is removed too.
    if (name === "location-audit-draft" || (name.startsWith(PREFIX) && !(keep && name.startsWith(keep)))) sessionStorage.removeItem(name);
  }
}

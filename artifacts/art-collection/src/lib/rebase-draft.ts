export interface Conflict {
  field: string;
  theirs: string;
}

/**
 * Move an unsaved draft from the record it began on to the newer record.
 * Untouched fields take the newer value. Typed fields stay, and each one that
 * someone else also changed is reported so it is never merged silently.
 */
export function rebaseDraft<T extends Record<string, string>>(base: T, mine: T, theirs: T): { draft: T; conflicts: Conflict[] } {
  const draft = { ...mine };
  const conflicts: Conflict[] = [];
  for (const key of Object.keys(mine) as (keyof T & string)[]) {
    if (mine[key] === base[key]) draft[key] = theirs[key];
    else if (theirs[key] !== base[key] && theirs[key] !== mine[key]) conflicts.push({ field: key, theirs: theirs[key] });
  }
  return { draft, conflicts };
}

export const isStale = (error: unknown) => (error as { data?: { code?: string } } | null)?.data?.code === "STALE_REVISION";

// What an installation remembers about update checks. An attempt is not a
// verification, and a failed one takes nothing away.
import { CHECK_MESSAGES, type Release } from "./release-discovery";
import { compareSemver } from "./update-diagnostics";

export interface CheckState {
  lastUpdateCheckAt: Date | null;
  lastVerifiedCheckAt: Date | null;
  lastCheckFailure: string | null;
  lastKnownVersion: string | null;
  lastKnownReleaseDate: string | null;
  lastKnownReleaseNotes: string | null;
  lastKnownSecurity: boolean;
}
export type CheckOutcome = { release: Release | null } | { failure: string };

/** A channel that stops offering what it offered is not evidence of anything. */
export const withdrawn = (state: Pick<CheckState, "lastKnownVersion">, release: Release | null) =>
  state.lastKnownVersion !== null && (release === null || compareSemver(release.version, state.lastKnownVersion) < 0);
export const WITHDRAWN = { code: "GITHUB_RELEASE_WITHDRAWN", message: CHECK_MESSAGES.withdrawn } as const;

export function recordCheck(state: CheckState, outcome: CheckOutcome, installed: string, now: Date): Partial<CheckState> {
  if ("failure" in outcome) return { lastUpdateCheckAt: now, lastCheckFailure: outcome.failure };
  const { release } = outcome;
  if (withdrawn(state, release)) return { lastUpdateCheckAt: now, lastCheckFailure: WITHDRAWN.code };
  const verified = { lastUpdateCheckAt: now, lastVerifiedCheckAt: now, lastCheckFailure: null };
  if (!release) return verified;
  const pending = state.lastKnownSecurity && state.lastKnownVersion !== null && compareSemver(state.lastKnownVersion, installed) > 0;
  return {
    ...verified,
    lastKnownVersion: release.version,
    lastKnownReleaseDate: release.releaseDate,
    lastKnownReleaseNotes: release.notes.slice(0, 4000),
    lastKnownSecurity: release.security || pending,
  };
}

/** "current" only after a check that succeeded, and whose successor did not fail. */
export function updateStatus(state: CheckState, installed: string): "available" | "current" | "unknown" {
  if (state.lastKnownVersion && compareSemver(state.lastKnownVersion, installed) > 0) return "available";
  return state.lastVerifiedCheckAt && !state.lastCheckFailure ? "current" : "unknown";
}

const minute = 60_000;
const hour = 60 * minute;
/** Expired and revoked rows are kept a day for diagnosis, then removed. */
export const revokeCutoffAt = (now: Date) => new Date(now.getTime() - 24 * hour);

export interface SessionLimits {
  /** Null places no limit on concurrent sessions. */
  maxSessions: number | null;
  idleMinutes: number;
  absoluteHours: number;
}
export interface SessionTimes {
  createdAt: Date;
  lastSeenAt: Date;
  expiresAt: Date;
  revokedAt: Date | null;
}
/** The earlier of the idle deadline and the absolute lifetime. */
export const deadline = (createdAt: Date, lastActive: Date, limits: SessionLimits) =>
  new Date(Math.min(lastActive.getTime() + limits.idleMinutes * minute, createdAt.getTime() + limits.absoluteHours * hour));

/** Judged against the policy in force now, so tightening it applies to existing sessions. */
export const isLive = (session: SessionTimes, limits: SessionLimits, now: Date) =>
  !session.revokedAt && session.expiresAt > now && deadline(session.createdAt, session.lastSeenAt, limits) > now;

/** Coalesce activity so that many requests cost one write. */
export const RENEW_AFTER_MS = 20_000;
export const renewDue = (session: SessionTimes, now: Date) =>
  now.getTime() - session.lastSeenAt.getTime() >= RENEW_AFTER_MS;

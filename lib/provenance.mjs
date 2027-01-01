// Ownership history: the words used and the one rule for showing a gap.

/** How an object passed to an owner. "unknown" records a period nobody can account for. */
export const PROVENANCE_METHODS = Object.freeze(["created", "commission", "purchase", "auction", "gift", "bequest", "inheritance", "exchange", "transfer", "unknown"]);
export const PROVENANCE_CERTAINTY = Object.freeze(["certain", "probable", "uncertain"]);

/** A year, a month or a day: as much as the source says, never more. */
export function isPartialDate(value) {
  const match = /^(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?$/.exec(value);
  if (!match || match[1] === "0000") return false;
  const [, year, month = "01", day = "01"] = match;
  const date = new Date(`${year}-${month}-${day}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(`${year}-${month}-${day}`);
}

/** True when the first period certainly ends after the second begins. */
export const isAfter = (first, second) => {
  const length = Math.min(first.length, second.length);
  return first.slice(0, length) > second.slice(0, length);
};

/**
 * The whole years nobody accounts for between two owners listed one after the
 * other, or null. Without both dates nothing is claimed either way.
 */
export function gapYears(earlier, later) {
  const end = earlier.dateTo ?? earlier.dateFrom;
  const start = later.dateFrom ?? later.dateTo;
  if (!end || !start) return null;
  const from = Number(end.slice(0, 4)) + 1, to = Number(start.slice(0, 4)) - 1;
  return from <= to ? { from, to } : null;
}

/** True when the earlier owner is recorded as still holding the object after the later one had it. */
export const overlaps = (earlier, later) => Boolean(earlier.dateTo && later.dateFrom) && isAfter(earlier.dateTo, later.dateFrom);

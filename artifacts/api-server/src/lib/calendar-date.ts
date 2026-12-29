import { AsyncLocalStorage } from "node:async_hooks";

// A date is a day that exists, written YYYY-MM-DD. It carries no time zone.
export function isCalendarDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

/** Today where the organisation is, so a local date is not refused as "future" near midnight. */
export function todayIn(timeZone: string, now = new Date()): string {
  try {
    return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  } catch {
    return now.toISOString().slice(0, 10);
  }
}

const organisationZone = new AsyncLocalStorage<string>();

/** Run the rest of a request with the organisation's time zone. */
export const inZone = <T>(timeZone: string, work: () => T): T => organisationZone.run(timeZone, work);

/** Today for the organisation making this request, or in UTC outside a request. */
export const today = () => todayIn(organisationZone.getStore() ?? "UTC");

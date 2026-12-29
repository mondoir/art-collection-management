// The one rule for what an insurance record may hold, used by every path that
// writes a policy or restores it. Two kinds of fault are told apart:
// - unreadable: not something this application writes. Refused on restore and
//   never written over.
// - exceptions: data an earlier fault could have produced. Kept and shown, and no
//   write may add one.
import { z } from "@workspace/api-zod";
import { storedCurrency } from "../../../../lib/currency-catalogue.mjs";
import { isCalendarDate } from "./calendar-date";
import { currencyScaleError } from "./money";

const date = z.string().refine(isCalendarDate);
const amount = z.string().regex(/^\d+(\.\d{1,4})?$/);
const text = z.string().nullish();
const stamp = { reason: z.string().nullish(), replacedBy: z.string().min(1), replacedAt: z.string().refine((s) => !Number.isNaN(Date.parse(s))) };
const replaced = z.record(z.string(), z.unknown());
const entry = z
  .object({
    kind: z.enum(["renewal", "correction"]),
    startDate: date,
    endDate: date,
    coverageType: z.string().min(1),
    coverageAmount: amount,
    // A code that was ever a currency, so that a withdrawn one stays readable.
    currency: z.string().refine((code) => storedCurrency(code) === code),
    deductibleAmount: amount.nullish(),
    territory: text,
    exclusions: text,
    documentUrl: text,
    amendments: z.array(z.object({ before: replaced, ...stamp })).optional(),
    before: replaced.optional(),
    ...stamp,
  })
  .refine((e) => e.endDate >= e.startDate);

interface Period {
  startDate: string;
  endDate: string;
  coverageAmount: string;
  currency: string;
  deductibleAmount?: string | null;
}
export interface PolicyRecord extends Period {
  periodHistory?: string | null;
}
export type Problem = "order" | "precision" | "zero";

/** The history as recorded, or null when it cannot be read. */
export function readHistory(value: string | null | undefined): z.infer<typeof entry>[] | null {
  try {
    const parsed = z.array(entry).safeParse(JSON.parse(value ?? "[]"));
    // The parsed text itself is returned, so that no unknown field is dropped.
    return parsed.success ? (JSON.parse(value ?? "[]") as z.infer<typeof entry>[]) : null;
  } catch {
    return null;
  }
}
export const unreadable = (record: PolicyRecord) =>
  !isCalendarDate(record.startDate) || !isCalendarDate(record.endDate) || record.endDate < record.startDate || readHistory(record.periodHistory) === null;

/** Exceptions in a readable record, keyed by the values that cause them. */
export function exceptions(record: PolicyRecord): { key: string; problem: Problem }[] {
  // Ended periods and the current one. Corrections are evidence of what was
  // recorded before and are not judged.
  const periods: Period[] = [...(readHistory(record.periodHistory) ?? []).filter((e) => e.kind === "renewal"), record];
  const found: { key: string; problem: Problem }[] = [];
  periods.forEach((period, index) => {
    const before = periods[index - 1];
    // A renewal may overlap the period before it, but it starts after it did.
    if (before && period.startDate <= before.startDate) found.push({ key: `order ${before.startDate} ${period.startDate}`, problem: "order" });
    for (const value of [period.coverageAmount, period.deductibleAmount])
      if (value != null && currencyScaleError(value, period.currency)) found.push({ key: `precision ${value} ${period.currency}`, problem: "precision" });
    if (Number(period.coverageAmount) === 0) found.push({ key: `zero ${period.startDate}`, problem: "zero" });
  });
  return found;
}

const MESSAGES: Record<Problem, [string, string]> = {
  order: ["A period starts after the one before it and before the one that replaced it.", "INVALID_DATE_RANGE"],
  precision: ["An amount has more decimal places than its currency allows.", "CURRENCY_PRECISION"],
  zero: ["Must be greater than zero", "VALIDATION_ERROR"],
};
export const refusal = (statusCode: number, code: string, message: string) => Object.assign(new Error(message), { statusCode, status: statusCode, code });
export function requireReadable(record: PolicyRecord) {
  if (unreadable(record)) throw refusal(409, "HISTORY_UNREADABLE", "The recorded history of this policy cannot be read. It was left unchanged.");
}
/** Refuses a write that would add a fault. Faults already there may remain or go. */
export function requireSound(after: PolicyRecord, before?: PolicyRecord) {
  const known = new Set(before ? exceptions(before).map((e) => e.key) : []);
  const added = exceptions(after).find((e) => !known.has(e.key));
  if (added) throw refusal(400, MESSAGES[added.problem][1], MESSAGES[added.problem][0]);
}
/** A new currency is never applied to figures recorded in the old one unasked. */
export function requireAmountsFor(before: Period, currency: string, given: { coverageAmount?: unknown; deductibleAmount?: unknown }, confirmed: boolean) {
  if (currency === before.currency) return;
  const same = (next: unknown, old: string | null | undefined) => old != null && (next === undefined || (next !== "" && next !== null && Number(next) === Number(old)));
  if (given.coverageAmount === undefined) throw refusal(400, "VALIDATION_ERROR", "Enter the cover amount in the new currency.");
  if (!confirmed && (same(given.coverageAmount, before.coverageAmount) || same(given.deductibleAmount, before.deductibleAmount)))
    throw refusal(400, "AMOUNTS_NOT_CONFIRMED", "The currency changes but an amount does not. Enter both amounts in the new currency, clear the deductible, or confirm that the same figures apply.");
}

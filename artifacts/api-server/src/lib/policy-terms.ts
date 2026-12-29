// How the terms of an insurance policy change. A renewal is a new period with
// later dates. Anything else that changes terms is a correction with a reason.
// Either way the terms that applied before are kept.
import { insurancePoliciesTable } from "@workspace/db";
import { today } from "./calendar-date";
import { normalizeDecimalMoney, requireCurrencyScale } from "./money";
import { exceptions, readHistory, requireAmountsFor, requireReadable, requireSound, unreadable } from "./policy-invariant";

type Policy = typeof insurancePoliciesTable.$inferSelect;
export const TERMS = ["startDate", "endDate", "coverageType", "coverageAmount", "currency", "deductibleAmount", "territory", "exclusions", "documentUrl"] as const;
type Term = (typeof TERMS)[number];
export type PolicyChange = Partial<Record<Term, string | number | null | undefined>> & { status?: string; reason?: string | null; confirmSameAmounts?: string | boolean };
export interface EarlierTerms extends Pick<Policy, Term> {
  kind: "renewal" | "correction";
  reason: string | null;
  replacedBy: string;
  replacedAt: string;
  /** Corrections of this ended period, each with what it replaced. */
  amendments?: { before: Record<string, unknown>; reason: string; replacedBy: string; replacedAt: string }[];
  /** What a correction of the current record replaced. */
  before?: Record<string, unknown>;
}

export function earlierTerms(policy: Pick<Policy, "periodHistory">): EarlierTerms[] {
  return (readHistory(policy.periodHistory) ?? []) as EarlierTerms[];
}
/**
 * The terms in force on a day. Each renewal starts a new period, which applies
 * from its start date and replaces whatever remained of the one before. Until
 * then the earlier period is the cover, with its own amount and currency.
 */
export function termsOn(policy: Policy, day: string): Pick<Policy, Term> | null {
  // Where the record cannot say which period applied, no cover is asserted.
  if (unreadable(policy) || exceptions(policy).some((e) => e.problem === "order")) return null;
  const periods: Pick<Policy, Term>[] = [...earlierTerms(policy).filter((entry) => entry.kind === "renewal"), policy];
  const latest = periods.filter((period) => period.startDate <= day).at(-1);
  return latest && latest.endDate >= day ? Object.fromEntries(TERMS.map((key) => [key, latest[key]])) as Pick<Policy, Term> : null;
}
export const policyBody = (row: Policy) => {
  const { periodHistory: _, ...rest } = row;
  const cancelled = row.status === "cancelled" || row.status === "expired";
  const historyProblems = unreadable(row) ? ["unreadable"] : [...new Set(exceptions(row).map((e) => e.problem))];
  return { ...rest, inForce: cancelled ? null : termsOn(row, today()), earlierTerms: earlierTerms(row), historyProblems, createdAt: row.createdAt.toISOString(), updatedAt: row.updatedAt.toISOString() };
};

const refuse = (message: string, code: string): never => {
  throw Object.assign(new Error(message), { statusCode: 400, status: 400, code });
};
const money = (value: string | number | null) => (value === null ? null : normalizeDecimalMoney(value));
const dayAfter = (day: string) => new Date(Date.parse(`${day}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);

export function nextTerms(existing: Policy, change: PolicyChange, actor: string) {
  requireReadable(existing);
  const nextStatus = change.status ?? existing.status;
  // Asking to renew is a renewal even when the policy was renewed before.
  const renewal = change.status === "renewed";
  const next = Object.fromEntries(TERMS.map((key) => [key, change[key] === undefined ? existing[key] : change[key] === "" ? null : change[key]])) as Pick<Policy, Term>;
  next.coverageAmount = money(next.coverageAmount)!;
  next.deductibleAmount = money(next.deductibleAmount);
  if (renewal) {
    if (exceptions(existing).some((e) => e.problem === "order")) refuse("A period starts after the one before it and before the one that replaced it.", "INVALID_DATE_RANGE");
    if (!change.endDate || next.endDate <= existing.endDate) refuse("A renewal needs a new expiry date later than the current one.", "RENEWAL_DATE_REQUIRED");
    next.startDate = change.startDate ? String(change.startDate) : dayAfter(existing.endDate);
    if (next.startDate <= existing.startDate) refuse("A renewal period starts after the current period started.", "INVALID_DATE_RANGE");
    if (next.startDate <= existing.endDate && (change.reason ?? "").length < 3)
      refuse("This period starts before the current one ends. Say why it replaces the rest of that period.", "REASON_REQUIRED");
  }
  if (next.endDate < next.startDate) refuse("Policy endDate must be on or after startDate.", "INVALID_DATE_RANGE");

  const same = (key: Term) =>
    key === "coverageAmount" || key === "deductibleAmount" ? money(next[key]) === money(existing[key]) : (next[key] ?? null) === (existing[key] ?? null);
  const changed = !TERMS.every(same);
  requireAmountsFor(existing, next.currency, change, change.confirmSameAmounts === true || change.confirmSameAmounts === "yes");
  if (!same("coverageAmount") || !same("currency")) requireCurrencyScale(next.coverageAmount, next.currency);
  if (!same("deductibleAmount") || !same("currency")) requireCurrencyScale(next.deductibleAmount, next.currency);
  const kind = renewal ? ("renewal" as const) : changed ? ("correction" as const) : null;
  if (kind === "correction" && (change.reason ?? "").length < 3) refuse("Say why the recorded terms are being corrected.", "REASON_REQUIRED");

  const history = earlierTerms(existing);
  if (kind) {
    const before = Object.fromEntries(TERMS.map((key) => [key, existing[key]])) as Pick<Policy, Term>;
    history.push({ ...before, kind, reason: change.reason || null, replacedBy: actor, replacedAt: new Date().toISOString() });
  }
  const values = { ...next, status: nextStatus, periodHistory: JSON.stringify(history) };
  requireSound({ ...existing, ...values }, existing);
  return { nextStatus, kind, values };
}

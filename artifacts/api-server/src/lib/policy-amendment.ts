// Correcting what was entered, for any period of a policy, including ones that
// have ended. The values that were recorded before stay on the record.
import { insurancePoliciesTable } from "@workspace/db";
import { z } from "@workspace/api-zod";
import { isCalendarDate } from "./calendar-date";
import { isValidIsoCurrency, normalizeDecimalMoney, requireCurrencyScale } from "./money";
import { requireAmountsFor, requireReadable, requireSound } from "./policy-invariant";
import { earlierTerms, TERMS, type EarlierTerms } from "./policy-terms";

type Policy = typeof insurancePoliciesTable.$inferSelect;
const DETAILS = ["policyNumber", "insurerName", "insuredParty"] as const;

const date = z.string().trim().refine(isCalendarDate, "Must be a valid calendar date (YYYY-MM-DD)");
const amount = z.union([z.number(), z.string().trim().min(1)]);
const text = z.string().trim().max(5000).nullable();
export const amendmentSchema = z.object({
  revision: z.number().int(),
  // An ended period by its place in the history, or null for the current record.
  period: z.number().int().min(0).nullable(),
  reason: z.string().trim().min(3, "Say why the recorded terms are being corrected.").max(1000),
  confirmSameAmounts: z.boolean().optional(),
  changes: z.object({
    policyNumber: z.string().trim().min(1).max(200),
    insurerName: z.string().trim().min(1).max(200),
    insuredParty: z.string().trim().min(1).max(200),
    startDate: date,
    endDate: date,
    coverageType: z.enum(["all_risks", "government_indemnity", "transit", "named_perils"]),
    coverageAmount: amount,
    currency: z.string().trim().transform((s) => s.toUpperCase()).refine(isValidIsoCurrency, "Currency must be a valid 3-letter ISO 4217 code"),
    deductibleAmount: amount.or(z.literal("")).nullable(),
    territory: text,
    exclusions: text,
    documentUrl: text,
  }).partial().strict(),
});
export type Amendment = z.infer<typeof amendmentSchema>;

const refuse = (statusCode: number, code: string, message: string): never => {
  throw Object.assign(new Error(message), { statusCode, status: statusCode, code });
};
const invalid = (message: string, code = "VALIDATION_ERROR") => refuse(400, code, message);

function normalized(key: string, value: unknown) {
  if (value === "" || value === null || value === undefined) return null;
  if (key !== "coverageAmount" && key !== "deductibleAmount") return value;
  try {
    return normalizeDecimalMoney(value as string | number, { maxFractionDigits: 4 });
  } catch (error) {
    return invalid((error as Error).message);
  }
}

/** The columns to write, and which recorded values the correction replaces. */
export function amendPolicy(policy: Policy, { period, changes, reason, confirmSameAmounts }: Amendment, actor: string) {
  requireReadable(policy);
  const history = earlierTerms(policy);
  const target = period === null ? undefined : history[period];
  if (period !== null && target?.kind !== "renewal") refuse(404, "NOT_FOUND", "That insurance period is not on record.");
  const from = (target ?? policy) as unknown as Record<string, unknown>;

  const next: Record<string, unknown> = {};
  const replaced: Record<string, unknown> = {};
  for (const [key, raw] of Object.entries(changes)) {
    if (target && (DETAILS as readonly string[]).includes(key)) invalid("The policy's own details are corrected on the current record.");
    const value = normalized(key, raw);
    const old = from[key] ?? null;
    const amountKey = key === "coverageAmount" || key === "deductibleAmount";
    if (amountKey && value !== null && old !== null ? normalizeDecimalMoney(value as string) === normalizeDecimalMoney(old as string) : value === old) continue;
    next[key] = value;
    replaced[key] = old;
  }
  const changed = Object.keys(next);
  if (!changed.length) invalid("Nothing differs from what is recorded.");

  const terms = { ...from, ...next } as unknown as EarlierTerms;
  requireAmountsFor(from as never, terms.currency, changes, !!confirmSameAmounts);
  if ("coverageAmount" in next || "currency" in next) {
    if (!terms.coverageAmount || /^0+(\.0+)?$/.test(terms.coverageAmount)) invalid("Must be greater than zero");
    requireCurrencyScale(terms.coverageAmount, terms.currency);
  }
  if ("deductibleAmount" in next || "currency" in next) requireCurrencyScale(terms.deductibleAmount, terms.currency);
  if (terms.endDate < terms.startDate) invalid("Policy endDate must be on or after startDate.", "INVALID_DATE_RANGE");

  const record = { reason, replacedBy: actor, replacedAt: new Date().toISOString() };
  if (target) history[period!] = { ...target, ...next, amendments: [...(target.amendments ?? []), { before: replaced, ...record }] };
  else history.push({ ...(Object.fromEntries(TERMS.map((key) => [key, policy[key]])) as unknown as EarlierTerms), kind: "correction", before: replaced, ...record });

  const values = { ...(target ? {} : next), periodHistory: JSON.stringify(history) };
  requireSound({ ...policy, ...values } as never, policy);
  const period_ = target ?? policy;
  return {
    values,
    summary: `Corrected insurance policy ${policy.policyNumber}, period ${period_.startDate} to ${period_.endDate}: ${changed.join(", ")}. Reason: ${reason}`,
  };
}

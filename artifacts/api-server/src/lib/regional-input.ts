// Country, time zone, number format, tax and currency are independent choices.
// Each is validated on its own and none is inferred from another.
import { z } from "@workspace/api-zod";

export function isTimezone(value: string): boolean {
  try {
    new Intl.DateTimeFormat("en", { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

export function isLocale(value: string): boolean {
  try {
    return Intl.NumberFormat.supportedLocalesOf(value).length > 0;
  } catch {
    return false;
  }
}

export const regionalFields = {
  /** Empty means not specified. */
  regionCountry: z.string().trim().max(100),
  timezone: z.string().trim().max(100).refine(isTimezone, "Choose a valid time zone, for example UTC or Europe/Madrid."),
  locale: z.string().trim().max(35).refine(isLocale, "Choose a valid number format."),
  taxLabel: z.string().trim().min(1).max(100),
  taxRatePct: z.coerce.number().min(0).max(100),
};

/** Problem with any regional value present in a partial update, else null. */
export function regionalProblem(input: Record<string, unknown>): string | null {
  const result = z.object(regionalFields).partial().safeParse(input);
  return result.success ? null : (result.error.issues[0]?.message ?? "Invalid regional setting.");
}

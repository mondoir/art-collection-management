import { and, eq, isNull } from "drizzle-orm";
import { z } from "@workspace/api-zod";
import { db, artworksTable, locationsTable } from "@workspace/db";
import { normalizeDecimalMoney } from "../../lib/money";
import { isCalendarDate } from "../../lib/calendar-date";

export const isoDateField = z.string().trim().refine(isCalendarDate, "Must be a valid calendar date (YYYY-MM-DD)");

export const optTrimmed = z.string().trim().optional().nullable();

export const finiteNumberOpt = z
  .union([z.number(), z.string().trim().min(1)])
  .transform((v, ctx) => {
    try {
      // MCM-073-03: Preserve up to 4 fractional digits (supporting 3-decimal currencies like KWD/BHD/OMR and exact decimals)
      return normalizeDecimalMoney(v, { maxFractionDigits: 4 });
    } catch (err) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: err instanceof Error ? err.message : "Must be a valid non-negative decimal amount",
      });
      return z.NEVER;
    }
  })
  .optional()
  .nullable();

// J1 & J2: Explicit allowed state transitions for every institutional register
export const USE_TRANSITIONS: Record<string, string[]> = {
  requested: ["approved", "cancelled"],
  approved: ["in_progress", "cancelled"],
  in_progress: ["completed", "cancelled"],
  completed: [],
  cancelled: [],
};

export const TREATMENT_TRANSITIONS: Record<string, string[]> = {
  proposed: ["authorized", "cancelled"],
  authorized: ["in_progress", "cancelled"],
  in_progress: ["completed", "cancelled"],
  completed: [],
  cancelled: [],
};

export const REVIEW_TRANSITIONS: Record<string, string[]> = {
  planned: ["in_progress", "completed", "cancelled"],
  in_progress: ["completed", "cancelled"],
  completed: [],
  cancelled: [],
};

export const POLICY_TRANSITIONS: Record<string, string[]> = {
  active: ["renewed", "expired", "cancelled"],
  renewed: ["active", "expired", "cancelled"],
  expired: ["renewed"],
  cancelled: [],
};

export const EMERGENCY_TRANSITIONS: Record<string, string[]> = {
  active: ["under_review", "superseded", "archived"],
  under_review: ["active", "superseded", "archived"],
  superseded: ["archived"],
  archived: [],
};

export const REPRODUCTION_TRANSITIONS: Record<string, string[]> = {
  master_archived: ["licensed", "restricted", "archived"],
  licensed: ["restricted", "expired", "archived"],
  restricted: ["master_archived", "licensed", "archived"],
  expired: ["licensed", "archived"],
  archived: [],
};

export function validateTransition(
  transitions: Record<string, string[]>,
  current: string,
  next: string,
): boolean {
  if (next === current) return true;
  return (transitions[current] ?? []).includes(next);
}

export async function getArtworkStatus(artworkId: number): Promise<{ id: number; status: string } | null> {
  const [row] = await db
    .select({ id: artworksTable.id, status: artworksTable.status })
    .from(artworksTable)
    .where(and(eq(artworksTable.id, artworkId), isNull(artworksTable.deletedAt)))
    .limit(1);
  return row ?? null;
}

export const TERMINAL_STATES = new Set(["completed", "cancelled", "archived"]);

export async function locationExists(locationId: number): Promise<boolean> {
  const [row] = await db
    .select({ id: locationsTable.id })
    .from(locationsTable)
    .where(eq(locationsTable.id, locationId))
    .limit(1);
  return Boolean(row);
}

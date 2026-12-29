// One definition of each collection figure. The overview counts with these and the
// catalogue filters with them, so a figure always opens exactly the records it counted.
import { sql, type SQL } from "drizzle-orm";
import { active } from "./effective-records";
import { published } from "./publication-policy";

const within = (condition: SQL) => sql<boolean>`(${active} AND ${condition})`;
export const METRICS = {
  all: active,
  accessioned: within(sql`"artworks".legal_status = 'permanent_collection'`),
  on_display: within(sql`"artworks".status = 'on_display'`),
  in_storage: within(sql`"artworks".status = 'in_storage'`),
  loaned_out: within(sql`"artworks".status = 'on_loan_out'`),
  loaned_in: within(sql`"artworks".status = 'on_loan_in'`),
  conservation: within(sql`"artworks".status = 'in_conservation'`),
  published,
  unlocated: within(sql`"artworks".current_location_id IS NULL`),
  unverified: within(sql`"artworks".inventory_verified IS NOT TRUE`),
  incomplete: within(sql`(NULLIF(TRIM("artworks".provenance), '') IS NULL OR NULLIF(TRIM("artworks".dimensions), '') IS NULL OR NULLIF(TRIM("artworks".brief_description), '') IS NULL)`),
};
export type Metric = keyof typeof METRICS;
export const isMetric = (value: unknown): value is Metric => typeof value === "string" && Object.hasOwn(METRICS, value);
/** An agreement that should have ended and has not. */
export const overdueLoan = (today: SQL | string) => sql<boolean>`("loans".status IN ('active', 'overdue') AND "loans".end_date < ${today})`;

import { sql, getTableColumns } from "drizzle-orm";
import { conditionReportsTable } from "@workspace/db";
// Use the transaction's UTC date throughout a snapshot, including across midnight.
export const utcDate = sql`(transaction_timestamp() AT TIME ZONE 'UTC')::date`;
export const asOf = sql`to_char(${utcDate},'YYYY-MM-DD')`;
export const active = sql<boolean>`("artworks".deleted_at IS NULL AND "artworks".legal_status <> 'deaccessioned' AND "artworks".status NOT IN ('returned','returned_to_owner','returned_to_lender','disposed','deaccessioned'))`;
export const inCare = sql<boolean>`(${active} OR ("artworks".deleted_at IS NULL AND "artworks".status='deaccessioned' AND "artworks".custody_record IS NOT NULL AND "artworks".custody_record::jsonb->'handover' IS NULL))`;
const latest = sql`FROM valuations v WHERE v.artwork_id="artworks".id AND v.valuation_date BETWEEN '0001-01-01' AND ${asOf} ORDER BY v.valuation_date DESC,v.id DESC LIMIT 1`;
// Distinguish explicit withdrawal from the absence of effective history on legacy objects.
export const value = sql<
  string | null
>`(CASE WHEN EXISTS(SELECT 1 ${latest}) THEN (SELECT CASE WHEN v.valuation_type='valuation_withdrawn' THEN NULL ELSE v.amount_aed END ${latest}) ELSE "artworks".valuation_aed END)`;
export const currency = sql<string>`coalesce((SELECT v.currency ${latest}),"artworks".valuation_currency)`;
const lastInspection = sql`FROM condition_reports c WHERE c.artwork_id="artworks".id AND c.inspection_date BETWEEN '0001-01-01' AND ${asOf} ORDER BY c.inspection_date DESC,c.id DESC LIMIT 1`;
export const grade = sql<string>`coalesce((SELECT c.condition_grade ${lastInspection}),"artworks".condition_grade)`;
// For totals over the whole collection: the same rules, reading the newest row of
// every work in one pass instead of looking each work up.
export const latestValuations = sql`(SELECT DISTINCT ON (v.artwork_id) v.artwork_id, v.valuation_type, v.amount_aed, v.currency
  FROM valuations v WHERE v.valuation_date BETWEEN '0001-01-01' AND ${asOf}
  ORDER BY v.artwork_id, v.valuation_date DESC, v.id DESC) AS newest_value`;
export const valueOfNewest = sql<string | null>`(CASE WHEN newest_value.artwork_id IS NULL THEN "artworks".valuation_aed WHEN newest_value.valuation_type='valuation_withdrawn' THEN NULL ELSE newest_value.amount_aed END)`;
export const currencyOfNewest = sql<string>`coalesce(newest_value.currency,"artworks".valuation_currency)`;
export const latestInspections = sql`(SELECT DISTINCT ON (c.artwork_id) c.artwork_id, c.condition_grade
  FROM condition_reports c WHERE c.inspection_date BETWEEN '0001-01-01' AND ${asOf}
  ORDER BY c.artwork_id, c.inspection_date DESC, c.id DESC) AS newest_grade`;
export const gradeOfNewest = sql<string>`coalesce(newest_grade.condition_grade,"artworks".condition_grade)`;
export const projections = {
  valuationAed: value.as("current_amount"),
  valuationCurrency: currency.as("current_currency"),
  conditionGrade: grade.as("current_grade"),
};
export const due = sql<boolean>`("condition_reports".next_check_due IS NOT NULL AND "condition_reports".next_check_due BETWEEN '0001-01-01' AND to_char(${utcDate}+60,'YYYY-MM-DD') AND EXISTS(SELECT 1 FROM artworks WHERE "artworks".id="condition_reports".artwork_id AND ${active} AND "condition_reports".id=(SELECT c.id ${lastInspection})))`;
export const conditionColumns = {
  ...getTableColumns(conditionReportsTable),
  isDue: due.as("is_due"),
};

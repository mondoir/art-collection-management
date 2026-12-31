import { pgTable, serial, text, real, boolean, timestamp, jsonb, integer } from "drizzle-orm/pg-core";

export const orgSettingsTable = pgTable("org_settings", {
  id: serial("id").primaryKey(),
  // Raised by migration 0039 when an editable value changes.
  revision: integer("revision").notNull().default(1),
  organizationName: text("organization_name").notNull().default("My Collection"),
  institutionType: text("institution_type").notNull().default("museum"),
  language: text("language").notNull().default("en"),
  currencyCode: text("currency_code").notNull().default(""),
  currencySymbol: text("currency_symbol").notNull().default(""),
  regionCountry: text("region_country").notNull().default(""),
  locale: text("locale").notNull().default("en"),
  timezone: text("timezone").notNull().default("UTC"),
  dateFormat: text("date_format").notNull().default("d MMM yyyy"),
  taxLabel: text("tax_label").notNull().default("Tax"),
  taxRatePct: real("tax_rate_pct").notNull().default(0),
  publicPortalTitle: text("public_portal_title").notNull().default("Public Collection"),
  vocabularyLookup: boolean("vocabulary_lookup").notNull().default(false),
  publicPortalDescription: text("public_portal_description").notNull().default("Published artworks and archival metadata served from our local collection register."),
  publicBaseUrl: text("public_base_url"),
  harvestEnabled: boolean("harvest_enabled").notNull().default(false),
  harvestEmail: text("harvest_email"),
  translationOverrides: jsonb("translation_overrides").$type<Record<string, Record<string, string>>>().notNull().default({}),
  onboardingCompleted: boolean("onboarding_completed").notNull().default(false),
  onboardingCompletedAt: timestamp("onboarding_completed_at", { withTimezone: true }),
  onboardingCompletedBy: text("onboarding_completed_by"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export type OrgSettingsRow = typeof orgSettingsTable.$inferSelect;
export type InsertOrgSettingsRow = typeof orgSettingsTable.$inferInsert;

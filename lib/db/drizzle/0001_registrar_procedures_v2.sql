-- Registrar procedure v2 schema migration (F1, F2, F7, F8, F9, F10, F11, F12, F13, N16)

ALTER TABLE "artworks" ALTER COLUMN "accession_number" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "artworks" ADD COLUMN IF NOT EXISTS "object_number" text;--> statement-breakpoint
UPDATE "artworks" SET "object_number" = COALESCE("accession_number", 'OBJ-' || "id"::text) WHERE "object_number" IS NULL;--> statement-breakpoint
ALTER TABLE "artworks" ALTER COLUMN "object_number" SET NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "artworks_object_number_unique" ON "artworks" USING btree ("object_number");--> statement-breakpoint
ALTER TABLE "artworks" ADD COLUMN IF NOT EXISTS "number_type" text DEFAULT 'accession' NOT NULL;--> statement-breakpoint
ALTER TABLE "artworks" ADD COLUMN IF NOT EXISTS "collection_type" text DEFAULT 'permanent_collection' NOT NULL;--> statement-breakpoint
ALTER TABLE "artworks" ADD COLUMN IF NOT EXISTS "item_count" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "artworks" ADD COLUMN IF NOT EXISTS "production_place" text;--> statement-breakpoint
ALTER TABLE "artworks" ADD COLUMN IF NOT EXISTS "other_numbers" text;--> statement-breakpoint
ALTER TABLE "artworks" ADD COLUMN IF NOT EXISTS "rights_holder" text;--> statement-breakpoint
ALTER TABLE "artworks" ADD COLUMN IF NOT EXISTS "rights_expiry_date" text;--> statement-breakpoint
ALTER TABLE "artworks" ADD COLUMN IF NOT EXISTS "salvage_priority" text DEFAULT 'normal' NOT NULL;--> statement-breakpoint
UPDATE "artworks" SET "legal_status" = 'permanent_collection' WHERE "legal_status" = 'owned';--> statement-breakpoint
UPDATE "artworks" SET "status" = 'in_storage' WHERE "status" = 'accessioned';--> statement-breakpoint

ALTER TABLE "entry_exits" ADD COLUMN IF NOT EXISTS "owner_name" text;--> statement-breakpoint
ALTER TABLE "entry_exits" ADD COLUMN IF NOT EXISTS "depositor_name" text;--> statement-breakpoint
ALTER TABLE "entry_exits" ADD COLUMN IF NOT EXISTS "terms_accepted" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "entry_exits" ADD COLUMN IF NOT EXISTS "liability_terms" text;--> statement-breakpoint
ALTER TABLE "entry_exits" ADD COLUMN IF NOT EXISTS "risk_notes" text;--> statement-breakpoint
ALTER TABLE "entry_exits" ADD COLUMN IF NOT EXISTS "signed_by_counterparty" text;--> statement-breakpoint
ALTER TABLE "entry_exits" ADD COLUMN IF NOT EXISTS "signed_by_staff" text;--> statement-breakpoint
ALTER TABLE "entry_exits" ADD COLUMN IF NOT EXISTS "signed_at" text;--> statement-breakpoint
ALTER TABLE "entry_exits" ADD COLUMN IF NOT EXISTS "document_url" text;--> statement-breakpoint
ALTER TABLE "entry_exits" ADD COLUMN IF NOT EXISTS "artwork_ids_json" text;--> statement-breakpoint

ALTER TABLE "loans" ADD COLUMN IF NOT EXISTS "purpose" text;--> statement-breakpoint
ALTER TABLE "loans" ADD COLUMN IF NOT EXISTS "approved_by" text;--> statement-breakpoint
ALTER TABLE "loans" ADD COLUMN IF NOT EXISTS "approved_at" text;--> statement-breakpoint
ALTER TABLE "loans" ADD COLUMN IF NOT EXISTS "agreement_signed_by_staff" text;--> statement-breakpoint
ALTER TABLE "loans" ADD COLUMN IF NOT EXISTS "agreement_signed_by_counterparty" text;--> statement-breakpoint
ALTER TABLE "loans" ADD COLUMN IF NOT EXISTS "agreement_signed_at" text;--> statement-breakpoint
ALTER TABLE "loans" ADD COLUMN IF NOT EXISTS "agreement_document_url" text;--> statement-breakpoint
ALTER TABLE "loans" ADD COLUMN IF NOT EXISTS "insurance_certificate_url" text;--> statement-breakpoint
ALTER TABLE "loans" ADD COLUMN IF NOT EXISTS "facility_report_url" text;--> statement-breakpoint
ALTER TABLE "loans" ADD COLUMN IF NOT EXISTS "artwork_ids_json" text;--> statement-breakpoint

ALTER TABLE "condition_reports" ADD COLUMN IF NOT EXISTS "check_reason" text DEFAULT 'routine' NOT NULL;--> statement-breakpoint
ALTER TABLE "document_assets" ADD COLUMN IF NOT EXISTS "document_type" text DEFAULT 'general' NOT NULL;--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "acquisitions" (
  "id" serial PRIMARY KEY NOT NULL,
  "proposal_number" text NOT NULL UNIQUE,
  "entry_exit_id" integer REFERENCES "public"."entry_exits"("id"),
  "artwork_id" integer REFERENCES "public"."artworks"("id"),
  "object_summary" text NOT NULL,
  "proposed_by" text NOT NULL,
  "acquisition_method" text DEFAULT 'purchase' NOT NULL,
  "policy_fit_notes" text,
  "due_diligence_notes" text,
  "status" text DEFAULT 'proposed' NOT NULL,
  "approved_by" text,
  "approval_date" text,
  "title_document_type" text,
  "title_document_url" text,
  "title_transfer_date" text,
  "donor_terms" text,
  "funding_source" text,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_acquisitions_status" ON "acquisitions" USING btree ("status");--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "location_audits" (
  "id" serial PRIMARY KEY NOT NULL,
  "audit_number" text NOT NULL UNIQUE,
  "location_id" integer NOT NULL REFERENCES "public"."locations"("id"),
  "conducted_by" text NOT NULL,
  "verified_by" text,
  "audit_date" text NOT NULL,
  "expected_count" integer DEFAULT 0 NOT NULL,
  "found_count" integer DEFAULT 0 NOT NULL,
  "missing_artwork_ids_json" text,
  "unexpected_notes" text,
  "discrepancy_status" text DEFAULT 'none' NOT NULL,
  "resolution_notes" text,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_location_audits_location_id" ON "location_audits" USING btree ("location_id");--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "documentation_plans" (
  "id" serial PRIMARY KEY NOT NULL,
  "title" text NOT NULL,
  "objective" text NOT NULL,
  "target_procedure" text NOT NULL,
  "target_date" text,
  "owner_name" text NOT NULL,
  "status" text DEFAULT 'planned' NOT NULL,
  "progress_percent" integer DEFAULT 0 NOT NULL,
  "last_review_date" text,
  "review_notes" text,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "incidents" (
  "id" serial PRIMARY KEY NOT NULL,
  "incident_number" text NOT NULL UNIQUE,
  "artwork_id" integer REFERENCES "public"."artworks"("id"),
  "incident_type" text NOT NULL,
  "discovered_date" text NOT NULL,
  "discovered_by" text NOT NULL,
  "circumstances" text NOT NULL,
  "immediate_action" text,
  "owner_notified_at" text,
  "police_ref" text,
  "insurance_claim_ref" text,
  "status" text DEFAULT 'open' NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_incidents_status" ON "incidents" USING btree ("status");--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "checklist_progress" (
  "id" serial PRIMARY KEY NOT NULL,
  "workflow_key" text NOT NULL,
  "artwork_id" integer REFERENCES "public"."artworks"("id"),
  "step_key" text NOT NULL,
  "completed_by" text NOT NULL,
  "completed_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_checklist_workflow_artwork" ON "checklist_progress" USING btree ("workflow_key", "artwork_id");--> statement-breakpoint

-- F11: Enforce append-only tamper-proof audit_logs at the PostgreSQL engine level
CREATE OR REPLACE FUNCTION prevent_audit_log_mutation() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'audit_logs is append-only and cannot be modified or deleted';
END;
$$ LANGUAGE plpgsql;--> statement-breakpoint
DROP TRIGGER IF EXISTS trg_audit_logs_immutable ON "audit_logs";--> statement-breakpoint
CREATE TRIGGER trg_audit_logs_immutable
  BEFORE UPDATE OR DELETE ON "audit_logs"
  FOR EACH ROW EXECUTE FUNCTION prevent_audit_log_mutation();

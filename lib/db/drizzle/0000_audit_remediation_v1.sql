CREATE TABLE "org_settings" (
	"id" serial PRIMARY KEY NOT NULL,
	"organization_name" text DEFAULT 'Mondoir Art Foundation' NOT NULL,
	"language" text DEFAULT 'en' NOT NULL,
	"currency_code" text DEFAULT 'AED' NOT NULL,
	"currency_symbol" text DEFAULT 'AED' NOT NULL,
	"region_country" text DEFAULT 'United Arab Emirates' NOT NULL,
	"locale" text DEFAULT 'en-AE' NOT NULL,
	"timezone" text DEFAULT 'Asia/Dubai' NOT NULL,
	"date_format" text DEFAULT 'd MMM yyyy' NOT NULL,
	"tax_label" text DEFAULT 'UAE VAT' NOT NULL,
	"tax_rate_pct" real DEFAULT 5 NOT NULL,
	"public_portal_title" text DEFAULT 'Mondoir Public Collection' NOT NULL,
	"public_portal_description" text DEFAULT 'Published artworks and archival metadata served from our local Spectrum 5.1 register.' NOT NULL,
	"public_base_url" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "org_users" (
	"id" serial PRIMARY KEY NOT NULL,
	"email" text NOT NULL,
	"full_name" text NOT NULL,
	"role" text DEFAULT 'registrar' NOT NULL,
	"department" text,
	"status" text DEFAULT 'active' NOT NULL,
	"password_hash" text,
	"failed_login_attempts" integer DEFAULT 0 NOT NULL,
	"locked_until" timestamp with time zone,
	"must_change_password" boolean DEFAULT false NOT NULL,
	"last_login_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "org_users_email_unique" UNIQUE("email")
);
--> statement-breakpoint
CREATE TABLE "user_sessions" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" integer NOT NULL,
	"csrf_token" text NOT NULL,
	"ip_address" text,
	"user_agent" text,
	"expires_at" timestamp with time zone NOT NULL,
	"revoked_at" timestamp with time zone,
	"last_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "api_keys" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"key_prefix" text NOT NULL,
	"key_hash" text NOT NULL,
	"scopes" text DEFAULT 'read:published' NOT NULL,
	"created_by_user_id" integer,
	"created_by_email" text,
	"expires_at" timestamp with time zone,
	"last_used_at" timestamp with time zone,
	"request_count" integer DEFAULT 0 NOT NULL,
	"is_revoked" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "api_keys_key_hash_unique" UNIQUE("key_hash")
);
--> statement-breakpoint
CREATE TABLE "document_assets" (
	"id" serial PRIMARY KEY NOT NULL,
	"public_id" text,
	"artwork_id" integer,
	"filename" text NOT NULL,
	"mime_type" text DEFAULT 'application/pdf' NOT NULL,
	"byte_size" integer NOT NULL,
	"checksum_sha256" text NOT NULL,
	"storage_path" text,
	"data_base64" text DEFAULT '' NOT NULL,
	"uploaded_by_email" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "document_assets_public_id_unique" UNIQUE("public_id")
);
--> statement-breakpoint
CREATE TABLE "media_assets" (
	"id" serial PRIMARY KEY NOT NULL,
	"public_id" text,
	"artwork_id" integer,
	"filename" text NOT NULL,
	"mime_type" text NOT NULL,
	"width" integer NOT NULL,
	"height" integer NOT NULL,
	"original_bytes" integer NOT NULL,
	"display_bytes" integer NOT NULL,
	"thumb_bytes" integer NOT NULL,
	"checksum_sha256" text NOT NULL,
	"display_path" text,
	"thumb_path" text,
	"display_data_base64" text DEFAULT '' NOT NULL,
	"thumb_data_base64" text DEFAULT '' NOT NULL,
	"uploaded_by_email" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "media_assets_public_id_unique" UNIQUE("public_id")
);
--> statement-breakpoint
CREATE TABLE "locations" (
	"id" serial PRIMARY KEY NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"location_type" text NOT NULL,
	"building" text NOT NULL,
	"floor" text,
	"room" text,
	"storage_unit" text,
	"temperature_target_c" real,
	"humidity_target_pct" real,
	"security_tier" text DEFAULT 'tier_2_restricted' NOT NULL,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "locations_code_unique" UNIQUE("code")
);
--> statement-breakpoint
CREATE TABLE "artworks" (
	"id" serial PRIMARY KEY NOT NULL,
	"accession_number" text NOT NULL,
	"title" text NOT NULL,
	"artist_maker" text NOT NULL,
	"creation_date" text,
	"period_culture" text,
	"classification" text NOT NULL,
	"medium_materials" text NOT NULL,
	"dimensions" text,
	"weight_kg" real,
	"inscriptions_marks" text,
	"brief_description" text,
	"curatorial_notes" text,
	"provenance" text,
	"credit_line" text,
	"acquisition_method" text,
	"acquisition_date" text,
	"acquisition_source" text,
	"legal_status" text DEFAULT 'permanent_collection' NOT NULL,
	"status" text DEFAULT 'in_storage' NOT NULL,
	"condition_grade" text DEFAULT 'good' NOT NULL,
	"normal_location_id" integer,
	"current_location_id" integer,
	"valuation_aed" real,
	"insurance_policy_ref" text,
	"image_url" text,
	"last_inventory_date" text,
	"inventory_verified" boolean DEFAULT false NOT NULL,
	"is_published" boolean DEFAULT false NOT NULL,
	"public_slug" text,
	"rights_statement" text,
	"public_caption" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "artworks_accession_number_unique" UNIQUE("accession_number"),
	CONSTRAINT "artworks_public_slug_unique" UNIQUE("public_slug")
);
--> statement-breakpoint
CREATE TABLE "movements" (
	"id" serial PRIMARY KEY NOT NULL,
	"artwork_id" integer NOT NULL,
	"from_location_id" integer,
	"to_location_id" integer NOT NULL,
	"moved_at" text NOT NULL,
	"reason" text NOT NULL,
	"authorized_by" text NOT NULL,
	"handler_name" text,
	"planned_return_date" text,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "entry_exits" (
	"id" serial PRIMARY KEY NOT NULL,
	"record_type" text NOT NULL,
	"reference_number" text NOT NULL,
	"artwork_id" integer,
	"object_summary" text NOT NULL,
	"counterparty_name" text NOT NULL,
	"counterparty_contact" text,
	"reason" text NOT NULL,
	"recorded_date" text NOT NULL,
	"return_date" text,
	"authorized_by" text NOT NULL,
	"status" text DEFAULT 'completed' NOT NULL,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "entry_exits_reference_number_unique" UNIQUE("reference_number")
);
--> statement-breakpoint
CREATE TABLE "condition_reports" (
	"id" serial PRIMARY KEY NOT NULL,
	"artwork_id" integer NOT NULL,
	"inspection_date" text NOT NULL,
	"inspector_name" text NOT NULL,
	"condition_grade" text NOT NULL,
	"summary" text NOT NULL,
	"structural_notes" text,
	"surface_notes" text,
	"environmental_notes" text,
	"treatment_recommended" boolean DEFAULT false NOT NULL,
	"treatment_status" text DEFAULT 'none' NOT NULL,
	"next_check_due" text,
	"priority" text DEFAULT 'routine' NOT NULL,
	"document_url" text,
	"document_filename" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "loans" (
	"id" serial PRIMARY KEY NOT NULL,
	"loan_number" text NOT NULL,
	"loan_type" text NOT NULL,
	"artwork_id" integer NOT NULL,
	"institution_name" text NOT NULL,
	"contact_name" text,
	"contact_email" text,
	"exhibition_title" text,
	"start_date" text NOT NULL,
	"end_date" text NOT NULL,
	"status" text DEFAULT 'requested' NOT NULL,
	"insurance_value_aed" real,
	"courier_required" boolean DEFAULT true NOT NULL,
	"special_conditions" text,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "loans_loan_number_unique" UNIQUE("loan_number")
);
--> statement-breakpoint
CREATE TABLE "valuations" (
	"id" serial PRIMARY KEY NOT NULL,
	"artwork_id" integer NOT NULL,
	"valuation_type" text NOT NULL,
	"amount_aed" real NOT NULL,
	"valuer_name" text NOT NULL,
	"valuer_organization" text,
	"valuation_date" text NOT NULL,
	"renewal_due_date" text,
	"vat_treatment" text,
	"notes" text,
	"document_url" text,
	"document_filename" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "audit_logs" (
	"id" serial PRIMARY KEY NOT NULL,
	"procedure" text NOT NULL,
	"action" text NOT NULL,
	"entity_type" text NOT NULL,
	"entity_id" integer,
	"summary" text NOT NULL,
	"actor_user_id" integer,
	"actor_name" text DEFAULT 'System' NOT NULL,
	"actor_email" text,
	"actor_role" text,
	"details_json" text,
	"ip_address" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "backup_settings" (
	"id" serial PRIMARY KEY NOT NULL,
	"auto_backup_enabled" boolean DEFAULT true NOT NULL,
	"schedule_hour_utc" integer DEFAULT 2 NOT NULL,
	"local_retention_days" integer DEFAULT 14 NOT NULL,
	"offsite_enabled" boolean DEFAULT false NOT NULL,
	"offsite_provider" text DEFAULT 's3' NOT NULL,
	"offsite_endpoint" text,
	"offsite_bucket" text,
	"offsite_region" text DEFAULT 'me-central-1' NOT NULL,
	"offsite_prefix" text DEFAULT 'athar-backups/' NOT NULL,
	"offsite_retention_days" integer DEFAULT 30 NOT NULL,
	"encryption_enabled" boolean DEFAULT true NOT NULL,
	"encryption_key_hint" text,
	"update_manifest_url" text DEFAULT 'https://releases.athar.app/stable.json' NOT NULL,
	"auto_check_updates" boolean DEFAULT true NOT NULL,
	"last_update_check_at" timestamp with time zone,
	"last_known_version" text,
	"last_known_release_date" text,
	"last_known_release_notes" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "backup_snapshots" (
	"id" serial PRIMARY KEY NOT NULL,
	"filename" text NOT NULL,
	"trigger_type" text DEFAULT 'manual' NOT NULL,
	"encrypted" boolean DEFAULT false NOT NULL,
	"byte_size" integer DEFAULT 0 NOT NULL,
	"checksum_sha256" text NOT NULL,
	"app_version" text DEFAULT '1.0.0' NOT NULL,
	"record_counts_json" text DEFAULT '{}' NOT NULL,
	"storage_target" text DEFAULT 'local' NOT NULL,
	"offsite_synced_at" timestamp with time zone,
	"status" text DEFAULT 'completed' NOT NULL,
	"created_by" text DEFAULT 'System' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "user_sessions" ADD CONSTRAINT "user_sessions_user_id_org_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."org_users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "document_assets" ADD CONSTRAINT "document_assets_artwork_id_artworks_id_fk" FOREIGN KEY ("artwork_id") REFERENCES "public"."artworks"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "media_assets" ADD CONSTRAINT "media_assets_artwork_id_artworks_id_fk" FOREIGN KEY ("artwork_id") REFERENCES "public"."artworks"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "artworks" ADD CONSTRAINT "artworks_normal_location_id_locations_id_fk" FOREIGN KEY ("normal_location_id") REFERENCES "public"."locations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "artworks" ADD CONSTRAINT "artworks_current_location_id_locations_id_fk" FOREIGN KEY ("current_location_id") REFERENCES "public"."locations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "movements" ADD CONSTRAINT "movements_artwork_id_artworks_id_fk" FOREIGN KEY ("artwork_id") REFERENCES "public"."artworks"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "movements" ADD CONSTRAINT "movements_from_location_id_locations_id_fk" FOREIGN KEY ("from_location_id") REFERENCES "public"."locations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "movements" ADD CONSTRAINT "movements_to_location_id_locations_id_fk" FOREIGN KEY ("to_location_id") REFERENCES "public"."locations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "entry_exits" ADD CONSTRAINT "entry_exits_artwork_id_artworks_id_fk" FOREIGN KEY ("artwork_id") REFERENCES "public"."artworks"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "condition_reports" ADD CONSTRAINT "condition_reports_artwork_id_artworks_id_fk" FOREIGN KEY ("artwork_id") REFERENCES "public"."artworks"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "loans" ADD CONSTRAINT "loans_artwork_id_artworks_id_fk" FOREIGN KEY ("artwork_id") REFERENCES "public"."artworks"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "valuations" ADD CONSTRAINT "valuations_artwork_id_artworks_id_fk" FOREIGN KEY ("artwork_id") REFERENCES "public"."artworks"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_user_sessions_user_id" ON "user_sessions" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "idx_user_sessions_expires_at" ON "user_sessions" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "idx_document_assets_artwork_id" ON "document_assets" USING btree ("artwork_id");--> statement-breakpoint
CREATE INDEX "idx_media_assets_artwork_id" ON "media_assets" USING btree ("artwork_id");--> statement-breakpoint
CREATE INDEX "idx_artworks_deleted_status" ON "artworks" USING btree ("deleted_at","status");--> statement-breakpoint
CREATE INDEX "idx_artworks_is_published" ON "artworks" USING btree ("is_published");--> statement-breakpoint
CREATE INDEX "idx_artworks_current_location" ON "artworks" USING btree ("current_location_id");--> statement-breakpoint
CREATE INDEX "idx_movements_artwork_id" ON "movements" USING btree ("artwork_id");--> statement-breakpoint
CREATE INDEX "idx_condition_reports_artwork_id" ON "condition_reports" USING btree ("artwork_id");--> statement-breakpoint
CREATE INDEX "idx_loans_artwork_id" ON "loans" USING btree ("artwork_id");--> statement-breakpoint
CREATE INDEX "idx_loans_status" ON "loans" USING btree ("status");--> statement-breakpoint
CREATE INDEX "idx_valuations_artwork_id" ON "valuations" USING btree ("artwork_id");--> statement-breakpoint
CREATE INDEX "idx_audit_logs_created_at" ON "audit_logs" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "idx_audit_logs_procedure" ON "audit_logs" USING btree ("procedure");
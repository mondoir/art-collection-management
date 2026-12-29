-- Registrar hardening v3 migration (G9, G11, G12)

-- G9: Block TRUNCATE on audit_logs at the PostgreSQL statement level
DROP TRIGGER IF EXISTS trg_audit_logs_no_truncate ON "audit_logs";--> statement-breakpoint
CREATE TRIGGER trg_audit_logs_no_truncate
  BEFORE TRUNCATE ON "audit_logs"
  FOR EACH STATEMENT EXECUTE FUNCTION prevent_audit_log_mutation();--> statement-breakpoint

-- G11: Atomic monotonic PostgreSQL sequences for generated reference numbers
CREATE SEQUENCE IF NOT EXISTS "seq_obj_loan" START 1;--> statement-breakpoint
CREATE SEQUENCE IF NOT EXISTS "seq_obj_entry" START 1;--> statement-breakpoint
CREATE SEQUENCE IF NOT EXISTS "seq_obj_temp" START 1;--> statement-breakpoint
CREATE SEQUENCE IF NOT EXISTS "seq_acq_proposal" START 1;--> statement-breakpoint
CREATE SEQUENCE IF NOT EXISTS "seq_loc_audit" START 1;--> statement-breakpoint
CREATE SEQUENCE IF NOT EXISTS "seq_incident" START 1;--> statement-breakpoint

-- G12: Relational join tables for multi-object loans and entry/exit receipts
CREATE TABLE IF NOT EXISTS "loan_objects" (
  "loan_id" integer NOT NULL REFERENCES "public"."loans"("id") ON DELETE CASCADE,
  "artwork_id" integer NOT NULL REFERENCES "public"."artworks"("id") ON DELETE CASCADE,
  PRIMARY KEY ("loan_id", "artwork_id")
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_loan_objects_artwork_id" ON "loan_objects" USING btree ("artwork_id");--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "entry_exit_objects" (
  "entry_exit_id" integer NOT NULL REFERENCES "public"."entry_exits"("id") ON DELETE CASCADE,
  "artwork_id" integer NOT NULL REFERENCES "public"."artworks"("id") ON DELETE CASCADE,
  PRIMARY KEY ("entry_exit_id", "artwork_id")
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_entry_exit_objects_artwork_id" ON "entry_exit_objects" USING btree ("artwork_id");

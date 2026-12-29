ALTER TABLE org_users ADD COLUMN IF NOT EXISTS security_revision integer NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE user_sessions ADD COLUMN IF NOT EXISTS sign_out_audit_pending_at timestamptz;

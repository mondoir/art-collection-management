-- Lets aggregators collect published records. Off until an administrator
-- turns it on, which also needs a public address and a contact address.
ALTER TABLE org_settings ADD COLUMN IF NOT EXISTS harvest_enabled boolean NOT NULL DEFAULT false;
--> statement-breakpoint
ALTER TABLE org_settings ADD COLUMN IF NOT EXISTS harvest_email text;

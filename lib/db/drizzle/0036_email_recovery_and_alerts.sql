CREATE TABLE IF NOT EXISTS password_reset_tokens (
  token_hash text PRIMARY KEY,
  user_id integer NOT NULL REFERENCES org_users(id) ON DELETE CASCADE,
  generation integer NOT NULL,
  security_revision integer NOT NULL,
  -- Fingerprint of the password at issue, so any later change voids the link.
  password_mark text NOT NULL,
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS idx_password_reset_tokens_user ON password_reset_tokens (user_id);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS notification_preferences (
  user_id integer PRIMARY KEY REFERENCES org_users(id) ON DELETE CASCADE,
  kinds text NOT NULL DEFAULT ''
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS notification_deliveries (
  id serial PRIMARY KEY,
  user_id integer NOT NULL REFERENCES org_users(id) ON DELETE CASCADE,
  kind text NOT NULL,
  event_key text NOT NULL,
  status text NOT NULL CHECK (status IN ('sending','sent','failed')),
  attempts integer NOT NULL DEFAULT 1,
  issue text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, event_key)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS idx_notification_deliveries_updated ON notification_deliveries (updated_at DESC);

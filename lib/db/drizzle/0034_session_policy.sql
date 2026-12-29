-- One row per installation. A restore keeps the destination's own policy.
CREATE TABLE IF NOT EXISTS session_policy (
  id integer PRIMARY KEY CHECK (id = 1),
  max_sessions integer CHECK (max_sessions BETWEEN 1 AND 100),
  overflow text NOT NULL DEFAULT 'replace_oldest' CHECK (overflow IN ('replace_oldest','deny')),
  idle_minutes integer NOT NULL DEFAULT 10080 CHECK (idle_minutes BETWEEN 5 AND 43200),
  absolute_hours integer NOT NULL DEFAULT 720 CHECK (absolute_hours BETWEEN 1 AND 8760),
  admin_max_sessions integer CHECK (admin_max_sessions BETWEEN 1 AND 100),
  admin_idle_minutes integer CHECK (admin_idle_minutes BETWEEN 5 AND 43200),
  admin_absolute_hours integer CHECK (admin_absolute_hours BETWEEN 1 AND 8760),
  presence_seconds integer NOT NULL DEFAULT 120 CHECK (presence_seconds BETWEEN 60 AND 900),
  updated_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
INSERT INTO session_policy (id) VALUES (1) ON CONFLICT DO NOTHING;

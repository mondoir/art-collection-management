-- One row per installation. A restore keeps the destination's own policy.
CREATE TABLE IF NOT EXISTS network_policy (
  id integer PRIMARY KEY CHECK (id = 1),
  mode text NOT NULL DEFAULT 'any' CHECK (mode IN ('any','private','listed')),
  allowed text NOT NULL DEFAULT '',
  scope text NOT NULL DEFAULT 'everyone' CHECK (scope IN ('everyone','administrators')),
  updated_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
INSERT INTO network_policy (id) VALUES (1) ON CONFLICT DO NOTHING;

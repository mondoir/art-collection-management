CREATE TABLE IF NOT EXISTS collection_maintenance (
  id integer PRIMARY KEY CHECK (id = 1),
  generation integer NOT NULL DEFAULT 0 CHECK (generation >= 0),
  phase text NOT NULL DEFAULT 'idle' CHECK (phase IN ('idle','draining','restoring','committed','upgrade')),
  owner text,
  files jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz,
  CHECK ((phase = 'idle') = (owner IS NULL))
);
--> statement-breakpoint
INSERT INTO collection_maintenance(id) VALUES (1) ON CONFLICT DO NOTHING;
--> statement-breakpoint
ALTER TABLE user_sessions ADD COLUMN IF NOT EXISTS generation integer NOT NULL DEFAULT 0;

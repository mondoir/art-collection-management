-- People, organisations, places and terms recorded once and linked to works.
-- Nothing is derived from existing text: a person matches it.
CREATE TABLE IF NOT EXISTS authorities (
  id serial PRIMARY KEY,
  kind text NOT NULL CHECK (kind IN ('person','organisation','place','term')),
  label text NOT NULL,
  detail text,
  other_names text[] NOT NULL DEFAULT '{}',
  broader_id integer REFERENCES authorities(id) DEFERRABLE INITIALLY DEFERRED,
  external_uri text,
  note text,
  merged_into_id integer REFERENCES authorities(id) DEFERRABLE INITIALLY DEFERRED,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS artwork_authorities (
  id serial PRIMARY KEY,
  artwork_id integer NOT NULL REFERENCES artworks(id) ON DELETE CASCADE,
  authority_id integer NOT NULL REFERENCES authorities(id),
  role text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (artwork_id, authority_id, role)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS idx_artwork_authorities_authority ON artwork_authorities (authority_id);
--> statement-breakpoint
-- Looking a name up sends it to the Getty Research Institute, so it starts off.
ALTER TABLE org_settings ADD COLUMN IF NOT EXISTS vocabulary_lookup boolean NOT NULL DEFAULT false;

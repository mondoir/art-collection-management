-- The ownership history of a work, one entry for each owner or unaccounted
-- period. The provenance text of the catalogue record is left exactly as it is:
-- a person enters each entry, nothing is read out of the text.
CREATE TABLE IF NOT EXISTS provenance_entries (
  id serial PRIMARY KEY,
  artwork_id integer NOT NULL REFERENCES artworks(id) ON DELETE CASCADE,
  position integer NOT NULL,
  owner_name text NOT NULL DEFAULT '',
  authority_id integer REFERENCES authorities(id),
  method text NOT NULL CHECK (method IN ('created','commission','purchase','auction','gift','bequest','inheritance','exchange','transfer','unknown')),
  certainty text NOT NULL CHECK (certainty IN ('certain','probable','uncertain')),
  date_from text,
  date_to text,
  place text,
  source text,
  note text,
  is_public boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (method = 'unknown' OR owner_name <> '')
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS idx_provenance_entries_work ON provenance_entries (artwork_id, position, id);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS idx_provenance_entries_authority ON provenance_entries (authority_id);

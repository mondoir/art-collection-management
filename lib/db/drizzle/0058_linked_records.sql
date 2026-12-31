-- How one work belongs with another: a part of a whole, one of a pair, or
-- otherwise related. A series is a named record that works are linked to.
CREATE TABLE IF NOT EXISTS artwork_relations (
  id serial PRIMARY KEY,
  artwork_id integer NOT NULL REFERENCES artworks(id) ON DELETE CASCADE,
  related_id integer NOT NULL REFERENCES artworks(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('part_of','pair','related')),
  note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (artwork_id <> related_id),
  UNIQUE (artwork_id, related_id, kind)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS idx_artwork_relations_related ON artwork_relations (related_id);
--> statement-breakpoint
-- A part belongs to one whole.
CREATE UNIQUE INDEX IF NOT EXISTS uq_artwork_relations_whole ON artwork_relations (artwork_id) WHERE kind = 'part_of';
--> statement-breakpoint
ALTER TABLE authorities DROP CONSTRAINT IF EXISTS authorities_kind_check;
--> statement-breakpoint
ALTER TABLE authorities ADD CONSTRAINT authorities_kind_check CHECK (kind IN ('person','organisation','place','term','series'));

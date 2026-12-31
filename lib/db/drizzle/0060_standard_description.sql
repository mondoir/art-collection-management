-- Fields museum standards ask for that the catalogue record did not have.
-- Nothing is derived from existing text: a person enters each value.
CREATE TABLE IF NOT EXISTS artwork_descriptions (
  artwork_id integer PRIMARY KEY REFERENCES artworks(id) ON DELETE CASCADE,
  rights_uri text,
  alternative_titles text[] NOT NULL DEFAULT '{}',
  edition_state text,
  height_cm numeric(10,2) CHECK (height_cm > 0),
  width_cm numeric(10,2) CHECK (width_cm > 0),
  depth_cm numeric(10,2) CHECK (depth_cm > 0),
  updated_at timestamptz NOT NULL DEFAULT now()
);

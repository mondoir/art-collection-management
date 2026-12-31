-- Exhibitions: where and when, which works, and which loans, movements and
-- condition reports belong to each work's part in them.
CREATE TABLE IF NOT EXISTS exhibitions (
  id serial PRIMARY KEY,
  title text NOT NULL,
  organiser text,
  summary text,
  cancelled boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS exhibition_venues (
  id serial PRIMARY KEY,
  exhibition_id integer NOT NULL REFERENCES exhibitions(id) ON DELETE CASCADE,
  name text NOT NULL,
  city text,
  location_id integer REFERENCES locations(id),
  opens_on text,
  closes_on text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (opens_on IS NULL OR closes_on IS NULL OR closes_on >= opens_on)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS idx_exhibition_venues_exhibition ON exhibition_venues (exhibition_id);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS exhibition_objects (
  id serial PRIMARY KEY,
  exhibition_id integer NOT NULL REFERENCES exhibitions(id) ON DELETE CASCADE,
  artwork_id integer NOT NULL REFERENCES artworks(id) ON DELETE CASCADE,
  catalogue_number text,
  note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (exhibition_id, artwork_id)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS idx_exhibition_objects_artwork ON exhibition_objects (artwork_id);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS exhibition_records (
  id serial PRIMARY KEY,
  exhibition_object_id integer NOT NULL REFERENCES exhibition_objects(id) ON DELETE CASCADE,
  loan_id integer REFERENCES loans(id) ON DELETE CASCADE,
  movement_id integer REFERENCES movements(id) ON DELETE CASCADE,
  condition_report_id integer REFERENCES condition_reports(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (num_nonnulls(loan_id, movement_id, condition_report_id) = 1),
  UNIQUE (exhibition_object_id, loan_id),
  UNIQUE (exhibition_object_id, movement_id),
  UNIQUE (exhibition_object_id, condition_report_id)
);

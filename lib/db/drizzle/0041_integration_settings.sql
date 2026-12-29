-- Integration settings entered in the application. Secrets are stored only as
-- authenticated ciphertext; the key is a file outside the database.
CREATE TABLE IF NOT EXISTS integration_settings (
  name text PRIMARY KEY CHECK (name IN ('smtp', 's3', 'origin')),
  revision integer NOT NULL CHECK (revision > 0),
  active boolean NOT NULL,
  settings jsonb NOT NULL,
  secret jsonb,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by text NOT NULL
);

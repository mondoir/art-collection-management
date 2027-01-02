-- Shipments, insurance claims, and a second person's approval of a disposal.
CREATE TABLE IF NOT EXISTS shipments (
  id serial PRIMARY KEY,
  loan_id integer REFERENCES loans(id),
  entry_exit_id integer REFERENCES entry_exits(id),
  carrier text NOT NULL,
  courier_name text, crates text, waybill text, customs_reference text,
  from_place text, to_place text, dispatch_date text, arrival_date text,
  packing_condition text, unpacking_condition text, notes text,
  cancelled_at timestamptz,
  revision integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (num_nonnulls(loan_id, entry_exit_id) = 1)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS idx_shipments_created ON shipments (created_at DESC, id DESC);
--> statement-breakpoint
CREATE SEQUENCE IF NOT EXISTS seq_insurance_claim START 1;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS insurance_claims (
  id serial PRIMARY KEY,
  claim_number text NOT NULL UNIQUE,
  policy_id integer NOT NULL REFERENCES insurance_policies(id),
  incident_id integer REFERENCES incidents(id),
  notified_date text NOT NULL,
  status text NOT NULL DEFAULT 'notified' CHECK (status IN ('notified','assessing','agreed','settled','declined','withdrawn')),
  currency text NOT NULL,
  claimed_amount numeric(18,4), excess_amount numeric(18,4), settled_amount numeric(18,4),
  settlement_date text, document_reference text, notes text,
  revision integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS idx_insurance_claims_created ON insurance_claims (created_at DESC, id DESC);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS insurance_claim_objects (
  id serial PRIMARY KEY,
  claim_id integer NOT NULL REFERENCES insurance_claims(id) ON DELETE CASCADE,
  artwork_id integer NOT NULL REFERENCES artworks(id),
  CONSTRAINT insurance_claim_objects_once UNIQUE (claim_id, artwork_id)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS idx_insurance_claim_objects_artwork ON insurance_claim_objects (artwork_id);
--> statement-breakpoint
ALTER TABLE artworks ADD COLUMN IF NOT EXISTS disposal_request text;

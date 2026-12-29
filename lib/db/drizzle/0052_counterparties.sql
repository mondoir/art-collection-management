-- Borrowers and lenders have records of their own. Nothing is filled in for
-- existing loans, receipts or locations: a shared name does not say who was
-- meant, so a registrar identifies them.
CREATE TABLE IF NOT EXISTS counterparties (
  id serial PRIMARY KEY,
  name text NOT NULL,
  locality text,
  reference text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz
);
ALTER TABLE loans ADD COLUMN IF NOT EXISTS counterparty_id integer REFERENCES counterparties(id);
ALTER TABLE loans ADD COLUMN IF NOT EXISTS counterparty_site text;
ALTER TABLE entry_exits ADD COLUMN IF NOT EXISTS counterparty_id integer REFERENCES counterparties(id);
ALTER TABLE locations ADD COLUMN IF NOT EXISTS counterparty_id integer REFERENCES counterparties(id);
ALTER TABLE locations ADD COLUMN IF NOT EXISTS counterparty_site text;

-- Who a receipt is with is an identification added beside it, not part of what
-- was signed. Sealed receipts and their recorded history stay comparable.
CREATE OR REPLACE FUNCTION receipt_document(r entry_exits) RETURNS jsonb LANGUAGE sql IMMUTABLE AS $$
 SELECT to_jsonb(r)-'updated_at'-'created_at'-'counterparty_id'
$$;

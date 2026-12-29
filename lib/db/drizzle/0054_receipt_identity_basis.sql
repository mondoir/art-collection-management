-- How a receipt got its party: 'recorded' when it was chosen as the receipt was
-- written, 'confirmed' when a registrar said so later. A party without either is
-- of unknown origin and is checked against the recorded name. Nothing is filled
-- in for existing receipts.
ALTER TABLE entry_exits ADD COLUMN IF NOT EXISTS counterparty_basis text;
ALTER TABLE entry_exits DROP CONSTRAINT IF EXISTS entry_exits_counterparty_basis;
ALTER TABLE entry_exits ADD CONSTRAINT entry_exits_counterparty_basis
  CHECK (counterparty_basis IS NULL OR (counterparty_id IS NOT NULL AND counterparty_basis IN ('recorded', 'confirmed')));

CREATE OR REPLACE FUNCTION receipt_document(r entry_exits) RETURNS jsonb LANGUAGE sql IMMUTABLE AS $$
 SELECT to_jsonb(r)-'updated_at'-'created_at'-'counterparty_id'-'counterparty_basis'
$$;

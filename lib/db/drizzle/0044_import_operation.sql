-- The browser names each confirmed import, so a repeat returns the first
-- result and a lost answer can be looked up.
ALTER TABLE migration_batches ADD COLUMN IF NOT EXISTS operation_id uuid;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS migration_batches_operation_id ON migration_batches (operation_id);

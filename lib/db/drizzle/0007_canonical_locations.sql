-- Migration 0007: Canonicalize location_type 'storage' -> 'storage_vault' (R09)

UPDATE "locations"
SET "location_type" = 'storage_vault'
WHERE "location_type" = 'storage';

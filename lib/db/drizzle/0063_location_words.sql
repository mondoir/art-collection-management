-- The location form and the spreadsheet import stored words the server did not
-- recognise ("vault", "storage", "tier_1"), so moving a work there left it marked
-- as on display or in conservation. Only such places and works are corrected.
UPDATE artworks SET status = 'in_storage', updated_at = now()
FROM locations
WHERE artworks.current_location_id = locations.id
  AND artworks.deleted_at IS NULL
  AND artworks.status IN ('on_display', 'in_conservation')
  AND locations.location_type IN ('vault', 'storage', 'quarantine', 'transit', 'offsite', 'office');

UPDATE locations SET location_type = 'storage_vault' WHERE location_type IN ('vault', 'storage');
UPDATE locations SET security_tier = 'tier_1_high_security' WHERE security_tier IN ('tier_1', 'tier_1_vault');

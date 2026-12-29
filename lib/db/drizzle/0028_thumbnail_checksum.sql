-- Earlier thumbnails recorded a length and no digest. A digest computed now would
-- certify whatever is stored now, so existing rows stay NULL: length-only.
ALTER TABLE media_assets ADD COLUMN thumb_checksum_sha256 text
 CONSTRAINT thumb_checksum_format CHECK(thumb_checksum_sha256 ~ '^[0-9a-f]{64}$');

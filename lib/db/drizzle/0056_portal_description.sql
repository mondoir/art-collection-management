-- The first default named an external standard. Give new and unchanged rows the neutral wording.
ALTER TABLE "org_settings" ALTER COLUMN "public_portal_description" SET DEFAULT 'Published artworks and archival metadata served from our local collection register.';
--> statement-breakpoint
UPDATE "org_settings" SET "public_portal_description" = 'Published artworks and archival metadata served from our local collection register.'
WHERE "public_portal_description" = 'Published artworks and archival metadata served from our local Spectrum 5.1 register.';

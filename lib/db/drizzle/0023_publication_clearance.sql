-- Destination decisions are not transferable via catalogue recovery.
CREATE TABLE publication_clearance (
 artwork_id integer PRIMARY KEY REFERENCES artworks(id) ON DELETE CASCADE,
 status text NOT NULL CHECK(status IN ('approved','revoked','review')),
 channel text NOT NULL CHECK(channel IN ('catalogue','catalogue_and_image')),
 purpose text NOT NULL CHECK(purpose='public_display'),
 reviewer_id integer NOT NULL, reviewer text NOT NULL, holder text NOT NULL, evidence text NOT NULL,
 begins date NOT NULL, expires date NOT NULL CHECK(expires>=begins),
 media_id integer, reviewed_at timestamptz NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), deleted_at timestamptz
);
UPDATE artworks SET is_published=false WHERE is_published;

-- Serial numbers identify rows inside one database only. History that travels
-- between installations needs its own identity and its own origin.
CREATE FUNCTION local_installation() RETURNS uuid LANGUAGE sql STABLE AS $$
 SELECT installation_id FROM collection_maintenance WHERE id=1
$$;
--> statement-breakpoint
-- The same rule gives the same key to a row here and in an archive of that row
-- written before this migration. Restore repeats it in portable-history.ts.
CREATE FUNCTION legacy_event_key(origin text,kind text,row_id text) RETURNS uuid LANGUAGE sql IMMUTABLE AS $$
 SELECT md5(origin||':'||kind||':'||row_id)::uuid
$$;
--> statement-breakpoint
ALTER TABLE audit_logs ADD COLUMN event_key uuid, ADD COLUMN source_installation uuid,
 ADD COLUMN source_id integer, ADD COLUMN identity_conflict boolean NOT NULL DEFAULT false;
--> statement-breakpoint
-- Only the new identity columns are filled. No recorded value changes.
ALTER TABLE audit_logs DISABLE TRIGGER trg_audit_logs_immutable;
--> statement-breakpoint
UPDATE audit_logs SET source_installation=local_installation(),
 event_key=legacy_event_key(local_installation()::text,'audit',id::text);
--> statement-breakpoint
ALTER TABLE audit_logs ENABLE TRIGGER trg_audit_logs_immutable;
--> statement-breakpoint
ALTER TABLE audit_logs ALTER COLUMN event_key SET DEFAULT gen_random_uuid(), ALTER COLUMN event_key SET NOT NULL,
 ALTER COLUMN source_installation SET DEFAULT local_installation(), ADD CONSTRAINT audit_event_key UNIQUE(event_key);
--> statement-breakpoint
-- No foreign keys: replacing the catalogue must not erase a decision.
CREATE TABLE rights_history (
 id serial PRIMARY KEY,
 event_key uuid NOT NULL UNIQUE DEFAULT gen_random_uuid(),
 source_installation uuid DEFAULT local_installation(),
 source_id integer,
 identity_conflict boolean NOT NULL DEFAULT false,
 register_id uuid NOT NULL,
 artwork_id integer NOT NULL,
 object_number text NOT NULL,
 title text NOT NULL,
 decision text NOT NULL CHECK(decision IN ('recorded','approved','revoked','invalidated','withdrawn')),
 channel text NOT NULL, purpose text NOT NULL,
 reviewer_id integer NOT NULL, reviewer text NOT NULL,
 holder text NOT NULL, evidence text NOT NULL,
 begins date NOT NULL, expires date NOT NULL,
 media_id integer, media_checksum text,
 reviewed_at timestamptz NOT NULL,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
--> statement-breakpoint
CREATE INDEX rights_history_work ON rights_history(register_id,created_at);
--> statement-breakpoint
CREATE FUNCTION immutable_rights_history() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 RAISE EXCEPTION 'Rights history cannot be changed or erased' USING ERRCODE='MR001';
END $$;
--> statement-breakpoint
CREATE TRIGGER immutable_rights_history BEFORE UPDATE OR DELETE OR TRUNCATE ON rights_history FOR EACH STATEMENT EXECUTE FUNCTION immutable_rights_history();
--> statement-breakpoint
CREATE FUNCTION append_rights_history(c publication_clearance,outcome text) RETURNS void LANGUAGE sql AS $$
 INSERT INTO rights_history(register_id,artwork_id,object_number,title,decision,channel,purpose,reviewer_id,reviewer,holder,evidence,begins,expires,media_id,media_checksum,reviewed_at)
 SELECT a.register_id,a.id,a.object_number,a.title,outcome,c.channel,c.purpose,c.reviewer_id,c.reviewer,c.holder,c.evidence,c.begins,c.expires,
  -- A recovery removes the image first. Keep the checksum recorded with the decision.
  c.media_id,coalesce((SELECT checksum_sha256 FROM media_assets WHERE id=c.media_id),
   (SELECT h.media_checksum FROM rights_history h WHERE h.register_id=a.register_id AND h.media_id=c.media_id ORDER BY h.id DESC LIMIT 1)),c.reviewed_at
 FROM artworks a WHERE a.id=c.artwork_id
$$;
--> statement-breakpoint
-- Decisions made before this migration survive as the last recorded state.
INSERT INTO rights_history(event_key,register_id,artwork_id,object_number,title,decision,channel,purpose,reviewer_id,reviewer,holder,evidence,begins,expires,media_id,media_checksum,reviewed_at)
 SELECT legacy_event_key(local_installation()::text,'rights',c.artwork_id||':'||c.status||':'||extract(epoch from c.reviewed_at)),
  a.register_id,a.id,a.object_number,a.title,CASE c.status WHEN 'approved' THEN 'approved' WHEN 'revoked' THEN 'revoked' ELSE 'recorded' END,
  c.channel,c.purpose,c.reviewer_id,c.reviewer,c.holder,c.evidence,c.begins,c.expires,c.media_id,
  (SELECT checksum_sha256 FROM media_assets WHERE id=c.media_id),c.reviewed_at
 FROM publication_clearance c JOIN artworks a ON a.id=c.artwork_id;
--> statement-breakpoint
-- The database records every path that changes a decision, not only the review screen.
CREATE FUNCTION record_rights_decision() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='INSERT' OR NEW.status='approved' THEN
  PERFORM append_rights_history(NEW,CASE NEW.status WHEN 'approved' THEN 'approved' WHEN 'revoked' THEN 'revoked' ELSE 'recorded' END);
 ELSIF NEW.status IS DISTINCT FROM OLD.status THEN
  PERFORM append_rights_history(NEW,CASE NEW.status WHEN 'revoked' THEN 'revoked' ELSE 'invalidated' END);
 END IF;
 RETURN NULL;
END $$;
--> statement-breakpoint
CREATE TRIGGER record_rights_decision AFTER INSERT OR UPDATE ON publication_clearance FOR EACH ROW EXECUTE FUNCTION record_rights_decision();
--> statement-breakpoint
-- Before the row disappears with its artwork, during a restore or otherwise.
CREATE FUNCTION withdraw_rights_decision() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE c publication_clearance%ROWTYPE;
BEGIN
 SELECT * INTO c FROM publication_clearance WHERE artwork_id=OLD.id;
 IF FOUND THEN PERFORM append_rights_history(c,'withdrawn'); END IF;
 RETURN OLD;
END $$;
--> statement-breakpoint
CREATE TRIGGER withdraw_rights_decision BEFORE DELETE ON artworks FOR EACH ROW EXECUTE FUNCTION withdraw_rights_decision();
--> statement-breakpoint
CREATE FUNCTION invalidate_rights_decision() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE c publication_clearance%ROWTYPE;
BEGIN
 IF OLD.is_published AND NOT NEW.is_published THEN
  SELECT * INTO c FROM publication_clearance WHERE artwork_id=NEW.id AND status='approved';
  IF FOUND THEN PERFORM append_rights_history(c,'invalidated'); END IF;
 END IF;
 RETURN NULL;
END $$;
--> statement-breakpoint
CREATE TRIGGER invalidate_rights_decision AFTER UPDATE OF is_published ON artworks FOR EACH ROW EXECUTE FUNCTION invalidate_rights_decision();

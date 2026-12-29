-- The reviewer of a permission is not always the person who ended it. These
-- columns name who caused each event. "unknown" is stated, never guessed.
ALTER TABLE rights_history
 ADD COLUMN actor_kind text NOT NULL DEFAULT 'unknown' CHECK(actor_kind IN ('user','system','unknown')),
 ADD COLUMN actor_id integer,
 ADD COLUMN actor text,
 ADD COLUMN reason text,
 -- The audit event that identified the actor of an event older than this migration.
 ADD COLUMN actor_evidence uuid,
 ADD CONSTRAINT rights_actor_named CHECK((actor_kind='user')=(actor_id IS NOT NULL AND actor IS NOT NULL)
  AND (actor_kind='user' OR (actor_id IS NULL AND actor IS NULL)));
--> statement-breakpoint
-- Only the new columns are filled, and only when one audit event and one
-- decision identify each other. Everything else stays unknown.
ALTER TABLE rights_history DISABLE TRIGGER immutable_rights_history;
--> statement-breakpoint
WITH seen AS MATERIALIZED (
 SELECT id,event_key,source_installation,entity_id,action,actor_user_id,actor_name,created_at,details_json
 FROM audit_logs WHERE action IN ('APPROVE_PUBLICATION','REVOKE_PUBLICATION') AND entity_type='artwork'
  AND source_id IS NULL AND NOT identity_conflict AND details_json IS NOT NULL
), pairs AS (
 SELECT h.id,s.event_key,s.actor_user_id,s.actor_name,h.decision,h.reviewer_id,h.reviewer,
  count(*) OVER (PARTITION BY h.id) AS events, count(*) OVER (PARTITION BY s.id) AS decisions
 FROM rights_history h JOIN seen s ON s.entity_id=h.artwork_id
  AND s.source_installation IS NOT DISTINCT FROM h.source_installation
  AND s.action=CASE h.decision WHEN 'approved' THEN 'APPROVE_PUBLICATION' WHEN 'revoked' THEN 'REVOKE_PUBLICATION' END
  -- Both clocks are the database. The audit event carries the start of the shared transaction.
  AND s.created_at BETWEEN h.created_at-interval '1 minute' AND h.created_at
  AND s.details_json::jsonb->>'channel'=h.channel
  AND s.details_json::jsonb->>'begins'=to_char(h.begins,'YYYY-MM-DD')
  AND s.details_json::jsonb->>'expires'=to_char(h.expires,'YYYY-MM-DD')
 WHERE h.source_id IS NULL AND NOT h.identity_conflict
)
UPDATE rights_history h SET actor_kind='user',actor_id=p.actor_user_id,actor=p.actor_name,actor_evidence=p.event_key
FROM pairs p WHERE p.id=h.id AND p.events=1 AND p.decisions=1
 AND p.actor_user_id IS NOT NULL AND btrim(p.actor_name)<>''
 AND (p.decision='revoked' OR (p.actor_user_id=p.reviewer_id AND p.actor_name=p.reviewer));
--> statement-breakpoint
ALTER TABLE rights_history ENABLE TRIGGER immutable_rights_history;
--> statement-breakpoint
-- The application names the actor for the current transaction only. A change
-- that names nobody is recorded as unknown.
CREATE OR REPLACE FUNCTION append_rights_history(c publication_clearance,outcome text) RETURNS void LANGUAGE sql AS $$
 INSERT INTO rights_history(register_id,artwork_id,object_number,title,decision,channel,purpose,reviewer_id,reviewer,holder,evidence,begins,expires,media_id,media_checksum,reviewed_at,
  actor_kind,actor_id,actor,reason)
 SELECT a.register_id,a.id,a.object_number,a.title,outcome,c.channel,c.purpose,c.reviewer_id,c.reviewer,c.holder,c.evidence,c.begins,c.expires,
  -- A recovery removes the image first. Keep the checksum recorded with the decision.
  c.media_id,coalesce((SELECT checksum_sha256 FROM media_assets WHERE id=c.media_id),
   (SELECT h.media_checksum FROM rights_history h WHERE h.register_id=a.register_id AND h.media_id=c.media_id ORDER BY h.id DESC LIMIT 1)),c.reviewed_at,
  coalesce(e.who->>'kind','unknown'),(e.who->>'id')::integer,e.who->>'name',e.who->>'reason'
 FROM artworks a, (SELECT nullif(current_setting('mondoir.rights_actor',true),'')::jsonb AS who) e WHERE a.id=c.artwork_id
$$;
--> statement-breakpoint
-- Archiving a work ends its display as well. Its later removal is not a second event.
CREATE OR REPLACE FUNCTION withdraw_rights_decision() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE c publication_clearance%ROWTYPE;
BEGIN
 SELECT * INTO c FROM publication_clearance WHERE artwork_id=OLD.id;
 IF FOUND AND (SELECT h.decision FROM rights_history h WHERE h.register_id=OLD.register_id AND h.source_id IS NULL ORDER BY h.id DESC LIMIT 1) IS DISTINCT FROM 'withdrawn' THEN
  PERFORM append_rights_history(c,'withdrawn');
 END IF;
 RETURN CASE WHEN TG_OP='DELETE' THEN OLD ELSE NEW END;
END $$;
--> statement-breakpoint
CREATE TRIGGER withdraw_archived_work BEFORE UPDATE OF deleted_at ON artworks FOR EACH ROW
 WHEN (OLD.deleted_at IS NULL AND NEW.deleted_at IS NOT NULL) EXECUTE FUNCTION withdraw_rights_decision();

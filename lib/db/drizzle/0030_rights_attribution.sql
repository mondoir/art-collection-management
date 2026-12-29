-- An archive can name who caused an event that is recorded here without a name,
-- or name somebody else. The recorded event is never rewritten: what each
-- archive says is added beside it, for the same event key.
CREATE TABLE rights_attributions (
 id serial PRIMARY KEY,
 event_key uuid NOT NULL,
 actor_kind text NOT NULL CHECK(actor_kind IN ('user','system')),
 actor_id integer, actor text, reason text,
 -- The audit event that identified this actor, when one did.
 actor_evidence uuid,
 -- The installation whose archive said it.
 source_installation uuid,
 created_at timestamptz NOT NULL DEFAULT now(),
 CONSTRAINT rights_attribution_named CHECK((actor_kind='user')=(actor_id IS NOT NULL AND actor IS NOT NULL)
  AND (actor_kind='user' OR (actor_id IS NULL AND actor IS NULL)))
);
--> statement-breakpoint
CREATE INDEX rights_attributions_event ON rights_attributions(event_key);
--> statement-breakpoint
CREATE TRIGGER immutable_rights_attributions BEFORE UPDATE OR DELETE OR TRUNCATE ON rights_attributions FOR EACH STATEMENT EXECUTE FUNCTION immutable_rights_history();

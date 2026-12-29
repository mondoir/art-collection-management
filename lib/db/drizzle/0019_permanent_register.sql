-- Numeric catalogue IDs can be reused after a restore. History has its own identity.
ALTER TABLE artworks ADD COLUMN register_id uuid NOT NULL DEFAULT gen_random_uuid() UNIQUE;
--> statement-breakpoint
CREATE TABLE permanent_register (
 id serial PRIMARY KEY,
 register_id uuid NOT NULL,
 revision integer NOT NULL CHECK(revision>0),
 object_number text NOT NULL,
 accession_number text,
 previous_number text,
 other_numbers text,
 title text NOT NULL,
 artist_maker text NOT NULL,
 legal_status text NOT NULL,
 deaccessioned boolean NOT NULL,
 annotation text,
 event text NOT NULL CHECK(event IN ('baseline','registered','renumbered','deaccessioned','annotated','recovered')),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 UNIQUE(register_id,revision)
);
--> statement-breakpoint
CREATE INDEX permanent_number ON permanent_register(lower(btrim(object_number)));
--> statement-breakpoint
CREATE INDEX permanent_accession ON permanent_register(lower(btrim(accession_number)));
--> statement-breakpoint
CREATE FUNCTION register_is_protected(a artworks) RETURNS boolean LANGUAGE sql IMMUTABLE AS $$
 SELECT a.accession_number IS NOT NULL OR a.number_type='accession' OR a.legal_status IN ('permanent_collection','deaccessioned') OR a.status='deaccessioned' OR a.collection_type='permanent_collection'
$$;
--> statement-breakpoint
CREATE FUNCTION register_matches(a artworks,r permanent_register) RETURNS boolean LANGUAGE sql IMMUTABLE AS $$
 SELECT a.deleted_at IS NULL AND a.title=r.title AND a.artist_maker=r.artist_maker AND a.accession_number IS NOT DISTINCT FROM r.accession_number
 AND a.object_number=r.object_number AND a.legal_status=r.legal_status
 AND (a.status='deaccessioned' OR a.legal_status='deaccessioned')=r.deaccessioned
 AND a.other_numbers IS NOT DISTINCT FROM r.other_numbers
$$;
--> statement-breakpoint
-- Preserve ambiguous historical rows rather than changing or reviving them.
INSERT INTO permanent_register(register_id,revision,object_number,accession_number,other_numbers,title,artist_maker,legal_status,deaccessioned,annotation,event)
 SELECT register_id,1,object_number,accession_number,other_numbers,title,artist_maker,legal_status,
 status='deaccessioned' OR legal_status='deaccessioned',CASE WHEN status='deaccessioned' OR legal_status='deaccessioned' THEN curatorial_notes END,'baseline'
 FROM artworks a WHERE register_is_protected(a);
--> statement-breakpoint
CREATE FUNCTION immutable_register() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 RAISE EXCEPTION 'Permanent register cannot be erased' USING ERRCODE='MR001';
END $$;
--> statement-breakpoint
CREATE TRIGGER immutable_register BEFORE UPDATE OR DELETE OR TRUNCATE ON permanent_register FOR EACH STATEMENT EXECUTE FUNCTION immutable_register();
--> statement-breakpoint
CREATE TRIGGER preserve_catalogue BEFORE TRUNCATE ON artworks FOR EACH STATEMENT EXECUTE FUNCTION immutable_register();
--> statement-breakpoint
-- The replacement transaction owns the maintenance row AND the exclusive work lock.
CREATE FUNCTION replacing_catalogue() RETURNS boolean LANGUAGE sql AS $$
 SELECT EXISTS (SELECT 1 FROM collection_maintenance WHERE id=1 AND phase='committed' AND owner IS NOT NULL AND xmin::text=pg_current_xact_id()::text)
 AND EXISTS (SELECT 1 FROM pg_locks WHERE pid=pg_backend_pid() AND locktype='advisory' AND classid=0 AND objid=8842301 AND objsubid=1 AND mode='ExclusiveLock' AND granted)
$$;
--> statement-breakpoint
CREATE FUNCTION check_register_number(identity_id uuid,object_no text,accession_no text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
   -- Serialize number claims, including case variants and historic numbers.
   PERFORM pg_advisory_xact_lock(8842303);
   IF EXISTS (SELECT FROM permanent_register p WHERE p.register_id<>identity_id AND
      (lower(btrim(p.object_number)) IN (lower(btrim(object_no)),lower(btrim(accession_no))) OR
       lower(btrim(p.accession_number)) IN (lower(btrim(object_no)),lower(btrim(accession_no))))) THEN
     RAISE EXCEPTION 'Historical number belongs to another identity' USING ERRCODE='MR003';
   END IF;
END $$;
--> statement-breakpoint
-- A merge imports entries even when the original work is absent from the snapshot.
CREATE FUNCTION check_register_append() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE head permanent_register%ROWTYPE;
BEGIN
 PERFORM check_register_number(NEW.register_id,NEW.object_number,NEW.accession_number);
 SELECT * INTO head FROM permanent_register WHERE register_id=NEW.register_id ORDER BY revision DESC LIMIT 1;
 IF NEW.revision<>coalesce(head.revision,0)+1 OR (head.deaccessioned AND NOT NEW.deaccessioned) OR (head.accession_number IS NOT NULL AND NEW.accession_number IS NULL) THEN
   RAISE EXCEPTION 'Conflicting register history' USING ERRCODE='MR002';
 END IF;
 RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER validate_revision BEFORE INSERT ON permanent_register FOR EACH ROW EXECUTE FUNCTION check_register_append();
--> statement-breakpoint
CREATE FUNCTION enforce_register() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
 head permanent_register%ROWTYPE;
 action_name text;
 previous text;
 disposed boolean;
 recovery boolean;
BEGIN
 IF TG_OP='DELETE' THEN
   IF (register_is_protected(OLD) OR EXISTS(SELECT FROM permanent_register WHERE register_id=OLD.register_id)) AND NOT replacing_catalogue() THEN
     RAISE EXCEPTION 'Cannot delete a permanent record' USING ERRCODE='MR001';
   END IF;
   RETURN OLD;
 END IF;
 IF TG_OP='UPDATE' AND (NEW.register_id<>OLD.register_id OR NEW.id<>OLD.id) THEN
   RAISE EXCEPTION 'Cannot replace catalogue identity' USING ERRCODE='MR001';
 END IF;
 SELECT * INTO head FROM permanent_register WHERE register_id=NEW.register_id ORDER BY revision DESC LIMIT 1;
 recovery:=TG_OP='INSERT' AND replacing_catalogue();
 IF NEW.deleted_at IS NOT NULL AND (register_is_protected(NEW) OR head.id IS NOT NULL) THEN
   RAISE EXCEPTION 'Cannot archive a permanent record' USING ERRCODE='MR001';
 END IF;
 IF TG_OP='INSERT' OR OLD.object_number<>NEW.object_number OR OLD.accession_number IS DISTINCT FROM NEW.accession_number THEN
   PERFORM check_register_number(NEW.register_id,NEW.object_number,NEW.accession_number);
 END IF;
 IF head.id IS NOT NULL THEN
   IF recovery THEN
     -- Never replace or append a downgraded version of a known accession.
     IF NOT register_matches(NEW,head) OR NOT register_is_protected(NEW) THEN NEW.is_published:=false; END IF;
     RETURN NEW;
   END IF;
   IF TG_OP='INSERT' OR NOT register_matches(OLD,head) THEN
     RAISE EXCEPTION 'Reconcile the catalogue with the register first' USING ERRCODE='MR002';
   END IF;
   IF NOT register_is_protected(NEW) OR NOT register_is_protected(OLD) OR (head.accession_number IS NOT NULL AND NEW.accession_number IS NULL)
     OR (OLD.collection_type='permanent_collection' AND NEW.collection_type<>'permanent_collection' AND NEW.legal_status<>'deaccessioned')
     OR (OLD.number_type='accession' AND NEW.number_type<>'accession')
     OR (OLD.legal_status='permanent_collection' AND NEW.legal_status NOT IN ('permanent_collection','deaccessioned'))
     OR (head.deaccessioned AND (NEW.legal_status<>OLD.legal_status OR NEW.status<>OLD.status)) THEN
     RAISE EXCEPTION 'Cannot downgrade a permanent record' USING ERRCODE='MR001';
   END IF;
 END IF;
 IF TG_OP='UPDATE' THEN
   IF OLD.deleted_at IS NOT NULL AND register_is_protected(NEW) THEN
     RAISE EXCEPTION 'Cannot accession an archived work' USING ERRCODE='MR001';
   END IF;
   IF OLD.other_numbers IS NOT NULL AND NOT starts_with(coalesce(NEW.other_numbers,''),OLD.other_numbers) THEN
     NEW.other_numbers:=concat_ws('; ',OLD.other_numbers,nullif(NEW.other_numbers,''));
   END IF;
   IF OLD.object_number<>NEW.object_number OR OLD.accession_number IS DISTINCT FROM NEW.accession_number THEN
     previous:=coalesce(OLD.accession_number,OLD.object_number);
     IF NEW.object_number=OLD.object_number OR NEW.accession_number IS NOT NULL AND NEW.object_number<>NEW.accession_number THEN
       RAISE EXCEPTION 'Inconsistent renumber' USING ERRCODE='MR001';
     END IF;
     IF NOT (previous=ANY(string_to_array(coalesce(NEW.other_numbers,''),'; ')) OR ('Previous: '||previous)=ANY(string_to_array(coalesce(NEW.other_numbers,''),'; '))) THEN
       NEW.other_numbers:=concat_ws('; ',nullif(NEW.other_numbers,''),'Previous: '||previous);
     END IF;
   END IF;
 END IF;
 IF NOT register_is_protected(NEW) THEN RETURN NEW; END IF;
 disposed:=NEW.legal_status='deaccessioned' OR NEW.status='deaccessioned';
 IF head.id IS NULL THEN action_name:=CASE WHEN recovery THEN 'recovered' ELSE 'registered' END;
 ELSIF disposed AND NOT head.deaccessioned THEN action_name:='deaccessioned';
 ELSIF previous IS NOT NULL THEN action_name:='renumbered';
 ELSIF NOT register_matches(NEW,head) OR NEW.title<>head.title OR NEW.artist_maker<>head.artist_maker THEN action_name:='annotated';
 ELSE RETURN NEW;
 END IF;
 INSERT INTO permanent_register(register_id,revision,object_number,accession_number,previous_number,other_numbers,title,artist_maker,legal_status,deaccessioned,annotation,event)
 VALUES(NEW.register_id,coalesce(head.revision,0)+1,NEW.object_number,NEW.accession_number,previous,NEW.other_numbers,NEW.title,NEW.artist_maker,NEW.legal_status,disposed,CASE WHEN disposed THEN NEW.curatorial_notes END,action_name);
 RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER protect_register BEFORE INSERT OR UPDATE OR DELETE ON artworks FOR EACH ROW EXECUTE FUNCTION enforce_register();

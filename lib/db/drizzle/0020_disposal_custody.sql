-- A NULL record on a legacy disposal is unknown, not proof of transfer.
ALTER TABLE artworks ADD COLUMN custody_record text;
--> statement-breakpoint
ALTER TABLE permanent_register ADD COLUMN custody_record text;
--> statement-breakpoint
CREATE FUNCTION require_available_work() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
 ids int[];
 locked artworks%ROWTYPE;
 open_state boolean:=true;
BEGIN
 IF TG_TABLE_NAME='movements' THEN
   IF replacing_catalogue() THEN RETURN NEW; END IF;
 ELSIF TG_TABLE_NAME='loans' OR TG_TABLE_NAME='entry_exits' THEN
   open_state:=CASE WHEN TG_TABLE_NAME='loans' THEN NEW.status NOT IN ('returned','cancelled') ELSE NEW.status NOT IN ('completed','returned','closed','acquired','cancelled') END;
   SELECT array_agg(value::int) INTO ids FROM jsonb_array_elements_text(coalesce(NEW.artwork_ids_json,'[]')::jsonb);
   IF TG_TABLE_NAME='loans' THEN
     ids:=ids||ARRAY(SELECT artwork_id FROM loan_objects WHERE loan_id=NEW.id);
   ELSE
     ids:=ids||ARRAY(SELECT artwork_id FROM entry_exit_objects WHERE entry_exit_id=NEW.id);
   END IF;
 ELSIF TG_TABLE_NAME='loan_objects' THEN
   SELECT status NOT IN ('returned','cancelled') INTO open_state FROM loans WHERE id=NEW.loan_id;
 ELSIF TG_TABLE_NAME='entry_exit_objects' THEN
   SELECT status NOT IN ('completed','returned','closed','acquired','cancelled') INTO open_state FROM entry_exits WHERE id=NEW.entry_exit_id;
 ELSE
   open_state:=NEW.status NOT IN ('completed','cancelled');
 END IF;
 IF NOT open_state THEN RETURN NEW; END IF;
 -- Every writer checks membership against the latest locked version, not a pre-lock read.
 FOR locked IN SELECT * FROM artworks WHERE id=ANY(array_append(ids,NEW.artwork_id)) ORDER BY id FOR UPDATE LOOP
   IF locked.deleted_at IS NOT NULL OR locked.status='deaccessioned' OR locked.legal_status='deaccessioned' OR
      EXISTS(SELECT 1 FROM permanent_register WHERE register_id=locked.register_id AND deaccessioned) THEN
      RAISE EXCEPTION 'Custody is locked' USING ERRCODE='MC002';
   END IF;
 END LOOP;
 RETURN NEW;
END $$;
--> statement-breakpoint
DO $$ DECLARE t text;
BEGIN
 FOREACH t IN ARRAY ARRAY['loans','loan_objects','entry_exits','entry_exit_objects','movements','collection_uses','conservation_treatments'] LOOP
   EXECUTE format('CREATE TRIGGER require_available_work BEFORE INSERT OR UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION require_available_work()',t);
 END LOOP;
END $$;
--> statement-breakpoint
CREATE FUNCTION guard_disposal() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE doc jsonb:=NEW.custody_record::jsonb;
BEGIN
 IF TG_OP='UPDATE' AND OLD.custody_record IS NOT NULL THEN
   IF NEW.custody_record IS NOT DISTINCT FROM OLD.custody_record THEN
     IF OLD.current_location_id IS DISTINCT FROM NEW.current_location_id THEN RAISE EXCEPTION 'Physical custody locked' USING ERRCODE='MC002'; END IF;
   ELSIF OLD.custody_record::jsonb ? 'handover' OR doc IS NULL OR NOT(doc ? 'handover') OR (doc-'handover')<>OLD.custody_record::jsonb THEN
     RAISE EXCEPTION 'Immutable custody decision' USING ERRCODE='MC002';
   END IF;
 ELSIF TG_OP='UPDATE' AND (NEW.status='deaccessioned' OR NEW.legal_status='deaccessioned') THEN
   IF OLD.current_location_id IS DISTINCT FROM NEW.current_location_id OR
    ((OLD.status='deaccessioned' OR OLD.legal_status='deaccessioned') AND doc IS NOT NULL) OR
    (OLD.status<>'deaccessioned' AND OLD.legal_status<>'deaccessioned' AND (doc IS NULL OR doc ? 'handover' OR OLD.legal_status<>'permanent_collection' OR OLD.number_type<>'accession' OR OLD.accession_number IS NULL)) THEN
     RAISE EXCEPTION 'Approval cannot transfer custody' USING ERRCODE='MC002';
   END IF;
 END IF;
 IF doc IS NOT NULL AND (NEW.status<>'deaccessioned' OR NEW.legal_status<>'deaccessioned' OR NEW.is_published OR
   NOT (doc ?& ARRAY['approvalDate','method','minuteReference','approvedBy','reason']) OR doc->>'method' NOT IN ('sale','transfer','return','destruction') OR
   (doc->>'approvalDate')::date>CURRENT_DATE OR (doc ? 'handover' AND (NEW.current_location_id IS NOT NULL OR
   NOT ((doc->'handover') ?& ARRAY['reference','verifiedBy','date','registerId']) OR
   doc#>>'{handover,registerId}' IS DISTINCT FROM NEW.register_id::text OR
   length(btrim(coalesce(doc#>>'{handover,reference}','')))<2 OR length(btrim(coalesce(doc#>>'{handover,verifiedBy}','')))<2 OR
   (doc#>>'{handover,date}')::date NOT BETWEEN (doc->>'approvalDate')::date AND CURRENT_DATE))) THEN
   RAISE EXCEPTION 'Invalid disposition evidence' USING ERRCODE='MC002';
 END IF;
 RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER guard_disposal BEFORE INSERT OR UPDATE ON artworks FOR EACH ROW EXECUTE FUNCTION guard_disposal();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION register_matches(a artworks,r permanent_register) RETURNS boolean LANGUAGE sql IMMUTABLE AS $$
 SELECT a.custody_record IS NOT DISTINCT FROM r.custody_record AND a.deleted_at IS NULL AND a.title=r.title AND a.artist_maker=r.artist_maker AND a.accession_number IS NOT DISTINCT FROM r.accession_number
 AND a.object_number=r.object_number AND a.legal_status=r.legal_status
 AND (a.status='deaccessioned' OR a.legal_status='deaccessioned')=r.deaccessioned
 AND a.other_numbers IS NOT DISTINCT FROM r.other_numbers
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION enforce_register() RETURNS trigger LANGUAGE plpgsql AS $$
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
 INSERT INTO permanent_register(custody_record,register_id,revision,object_number,accession_number,previous_number,other_numbers,title,artist_maker,legal_status,deaccessioned,annotation,event)
 VALUES(NEW.custody_record,NEW.register_id,coalesce(head.revision,0)+1,NEW.object_number,NEW.accession_number,previous,NEW.other_numbers,NEW.title,NEW.artist_maker,NEW.legal_status,disposed,CASE WHEN disposed THEN NEW.curatorial_notes END,action_name);
 RETURN NEW;
END $$;

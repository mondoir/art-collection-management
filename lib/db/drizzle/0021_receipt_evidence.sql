ALTER TABLE entry_exits ADD COLUMN receipt_key uuid NOT NULL DEFAULT gen_random_uuid() UNIQUE,
 ADD COLUMN source_loan_id integer, ADD COLUMN procedure_evidence text;
--> statement-breakpoint
ALTER TABLE artworks ADD COLUMN owner_return text;
--> statement-breakpoint
CREATE TABLE receipt_history(receipt_key uuid PRIMARY KEY, document text NOT NULL);
--> statement-breakpoint
CREATE FUNCTION receipt_document(r entry_exits) RETURNS jsonb LANGUAGE sql IMMUTABLE AS $$
 SELECT to_jsonb(r)-'updated_at'-'created_at'
$$;
--> statement-breakpoint
INSERT INTO receipt_history SELECT receipt_key,receipt_document(e)::text FROM entry_exits e WHERE status NOT IN ('open','received','dispatched');
--> statement-breakpoint
CREATE TRIGGER immutable_receipts BEFORE UPDATE OR DELETE OR TRUNCATE ON receipt_history FOR EACH STATEMENT EXECUTE FUNCTION immutable_register();
--> statement-breakpoint
CREATE FUNCTION protect_receipt() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE saved jsonb;
BEGIN
 IF TG_OP='DELETE' AND replacing_catalogue() THEN RETURN OLD; END IF;
 IF TG_OP<>'INSERT' AND (OLD.status NOT IN ('received','dispatched','open') OR TG_OP='DELETE' OR NEW.receipt_key<>OLD.receipt_key) THEN
  RAISE EXCEPTION 'Immutable receipt' USING ERRCODE='MC003';
 END IF;
 SELECT document::jsonb INTO saved FROM receipt_history WHERE receipt_key=NEW.receipt_key;
 IF saved IS NOT NULL AND saved<>receipt_document(NEW) THEN
  RAISE EXCEPTION 'Receipt conflicts with sealed history' USING ERRCODE='MC003';
 END IF;
 IF saved IS NULL AND NEW.status NOT IN ('received','dispatched','open') THEN
  INSERT INTO receipt_history VALUES(NEW.receipt_key,receipt_document(NEW)::text);
 END IF;
 RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER protect_receipt BEFORE INSERT OR UPDATE OR DELETE ON entry_exits FOR EACH ROW EXECUTE FUNCTION protect_receipt();
--> statement-breakpoint
CREATE TRIGGER no_receipt_truncate BEFORE TRUNCATE ON entry_exits FOR EACH STATEMENT EXECUTE FUNCTION immutable_register();
--> statement-breakpoint
CREATE TRIGGER no_link_truncate BEFORE TRUNCATE ON entry_exit_objects FOR EACH STATEMENT EXECUTE FUNCTION immutable_register();
--> statement-breakpoint
CREATE FUNCTION protect_receipt_links() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE receipt entry_exits%ROWTYPE;
BEGIN
 IF replacing_catalogue() THEN RETURN coalesce(NEW,OLD); END IF;
 IF TG_OP<>'INSERT' THEN RAISE EXCEPTION 'Immutable receipt link' USING ERRCODE='MC003'; END IF;
 SELECT * INTO receipt FROM entry_exits WHERE id=NEW.entry_exit_id FOR UPDATE;
 IF receipt.status NOT IN ('received','dispatched','open') AND receipt.artwork_id IS DISTINCT FROM NEW.artwork_id AND NOT coalesce(receipt.artwork_ids_json::jsonb @> jsonb_build_array(NEW.artwork_id),false) THEN
  RAISE EXCEPTION 'Undeclared receipt link' USING ERRCODE='MC003';
 END IF;
 RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER protect_receipt_links BEFORE INSERT OR DELETE OR UPDATE ON entry_exit_objects FOR EACH ROW EXECUTE FUNCTION protect_receipt_links();
--> statement-breakpoint
CREATE FUNCTION guard_deposit_return() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='INSERT' AND replacing_catalogue() AND NEW.owner_return IS NULL AND EXISTS (
   SELECT FROM receipt_history WHERE document::jsonb->>'reason'='return_to_owner' AND document::jsonb->>'procedure_evidence' IS NOT NULL AND (document::jsonb->>'procedure_evidence')::jsonb @> jsonb_build_array(jsonb_build_object('registerId',NEW.register_id::text))) THEN
   RAISE EXCEPTION 'Cannot revert verified owner release' USING ERRCODE='MC003';
 END IF;
 IF TG_OP='UPDATE' AND OLD.owner_return IS NOT NULL AND OLD.owner_return IS DISTINCT FROM NEW.owner_return THEN
   RAISE EXCEPTION 'Return already recorded' USING ERRCODE='MC003';
 END IF;
 IF (NEW.owner_return IS NULL)<>(NEW.status<>'returned_to_owner') OR (NEW.owner_return IS NOT NULL AND
  (NEW.current_location_id IS NOT NULL OR NEW.legal_status<>'temporary_deposit' OR NEW.accession_number IS NOT NULL OR NEW.is_published OR NEW.owner_return::jsonb->>'registerId' IS DISTINCT FROM NEW.register_id::text)) THEN
   RAISE EXCEPTION 'Owner return conflicts with custody' USING ERRCODE='MC003';
 END IF;
 RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER guard_deposit_return BEFORE INSERT OR UPDATE ON artworks FOR EACH ROW EXECUTE FUNCTION guard_deposit_return();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION require_available_work() RETURNS trigger LANGUAGE plpgsql AS $$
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
   IF (locked.owner_return IS NOT NULL AND NOT (replacing_catalogue() AND TG_TABLE_NAME IN ('entry_exits','entry_exit_objects') AND (locked.owner_return::jsonb->>'receiptKey')=CASE WHEN TG_TABLE_NAME='entry_exits' THEN to_jsonb(NEW)->>'receipt_key' ELSE (SELECT receipt_key::text FROM entry_exits WHERE id=(to_jsonb(NEW)->>'entry_exit_id')::int) END)) OR locked.deleted_at IS NOT NULL OR locked.status='deaccessioned' OR locked.legal_status='deaccessioned' OR
      EXISTS(SELECT 1 FROM permanent_register WHERE register_id=locked.register_id AND deaccessioned) THEN
      RAISE EXCEPTION 'Custody is locked' USING ERRCODE='MC002';
   END IF;
 END LOOP;
 RETURN NEW;
END $$;

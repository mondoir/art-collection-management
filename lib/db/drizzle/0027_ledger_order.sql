-- The order of every paged register, so a page does not sort the whole table.
CREATE INDEX idx_artworks_created ON artworks(created_at DESC, id DESC);
CREATE INDEX idx_loans_created ON loans(created_at DESC, id DESC);
CREATE INDEX idx_loans_start ON loans(start_date DESC, id DESC);
CREATE INDEX idx_audit_logs_created ON audit_logs(created_at DESC, id DESC);
CREATE INDEX idx_valuations_dated ON valuations(valuation_date DESC, id DESC);
CREATE INDEX idx_condition_reports_dated ON condition_reports(inspection_date DESC, id DESC);
CREATE INDEX idx_entry_exits_recorded ON entry_exits(recorded_date DESC, id DESC);
CREATE INDEX idx_movements_moved ON movements(moved_at DESC, id DESC);
-- Every new or changed object checks its numbers against the whole register.
CREATE INDEX idx_register_object_number ON permanent_register(lower(btrim(object_number)));
CREATE INDEX idx_register_accession_number ON permanent_register(lower(btrim(accession_number)));
-- A restore fills an empty register in one transaction. Without this the plan of
-- the empty table, a full scan, would be kept for every object restored.
ALTER FUNCTION check_register_number(uuid,text,text) SET enable_seqscan=off;

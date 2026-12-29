-- This installation-local decision must survive catalogue restore and lockout.
ALTER TABLE collection_maintenance ADD COLUMN bootstrap_closed boolean NOT NULL DEFAULT false;
UPDATE collection_maintenance SET bootstrap_closed=true WHERE id=1 AND (EXISTS (SELECT 1 FROM org_users) OR EXISTS (SELECT 1 FROM audit_logs WHERE action='BOOTSTRAP_SUPER_ADMIN'));

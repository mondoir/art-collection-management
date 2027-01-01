-- Sensitive actions ask for the password again once the sign-in is no longer recent.
ALTER TABLE user_sessions ADD COLUMN IF NOT EXISTS confirmed_at timestamptz;

-- Administrators get shorter sessions: 12 hours idle, 7 days at most.
-- A limit someone has already chosen is kept.
ALTER TABLE session_policy ALTER COLUMN admin_idle_minutes SET DEFAULT 720;
ALTER TABLE session_policy ALTER COLUMN admin_absolute_hours SET DEFAULT 168;
UPDATE session_policy SET admin_idle_minutes = 720 WHERE admin_idle_minutes IS NULL;
UPDATE session_policy SET admin_absolute_hours = 168 WHERE admin_absolute_hours IS NULL;

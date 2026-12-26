-- SMAS: explicit demo-account flags and a durable moderation audit trail.
-- Existing demo IDs are backfilled; real Firebase accounts are never changed.
BEGIN;

ALTER TABLE fc_social.profiles ADD COLUMN IF NOT EXISTS is_demo boolean NOT NULL DEFAULT false;
ALTER TABLE fc_social.profiles ADD COLUMN IF NOT EXISTS verified boolean NOT NULL DEFAULT false;
UPDATE fc_social.profiles SET is_demo = true WHERE firebase_uid ~ '^(demo|pseudo)-';
CREATE INDEX IF NOT EXISTS fc_social_profiles_demo_idx ON fc_social.profiles (is_demo) WHERE is_demo = true;

CREATE TABLE IF NOT EXISTS fc_social.audit_logs (
  id text PRIMARY KEY,
  data jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS fc_social_audit_updated_idx ON fc_social.audit_logs (updated_at DESC);

INSERT INTO schema_migrations (name) VALUES ('028_social_administration_suite') ON CONFLICT (name) DO NOTHING;
COMMIT;

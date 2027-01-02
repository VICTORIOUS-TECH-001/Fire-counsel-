-- Migration 035: cloud-backed student accounts.
--
-- Student registration lives in Neon (app_users + institution_memberships) and
-- sign-in is authenticated by Firebase Auth (Google or email/password). A
-- browser installation marker is never required or used to deny access: a
-- student who changes phone, browser, or clears site data simply signs in
-- again with their email/password (or Google account).
--
-- student_account_installations is retained only as last-seen connection
-- metadata (hash, IP and timestamp), so its hash and policy_version check are
-- relaxed for accounts created without a browser marker.
BEGIN;

ALTER TABLE student_account_installations ALTER COLUMN installation_hash DROP NOT NULL;

DO $$
DECLARE constraint_name text;
BEGIN
  SELECT conname INTO constraint_name
    FROM pg_constraint
   WHERE conrelid = 'student_account_installations'::regclass
     AND contype = 'c'
     AND pg_get_constraintdef(oid) LIKE '%policy_version%'
   LIMIT 1;
  IF constraint_name IS NOT NULL THEN
    EXECUTE format('ALTER TABLE student_account_installations DROP CONSTRAINT %I', constraint_name);
  END IF;
END $$;

UPDATE student_account_installations
   SET policy_version = 'cloud-account-v1'
 WHERE policy_version IS DISTINCT FROM 'cloud-account-v1';

COMMENT ON TABLE student_account_installations IS
  'Last-seen connection metadata for cloud-backed student accounts; never an access-control binding.';
COMMENT ON COLUMN student_account_installations.last_observed_ip IS
  'Most recent observed connection address only; may identify a proxy, not a person/device. No IP history or geolocation.';

INSERT INTO schema_migrations (name) VALUES ('035_cloud_student_accounts')
ON CONFLICT (name) DO NOTHING;

COMMIT;

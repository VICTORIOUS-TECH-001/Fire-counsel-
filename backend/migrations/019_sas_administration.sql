-- FIRE COUNSEL Ai SAS: institutional administration, student registration and
-- premium management. Additive and idempotent; existing rows are never deleted,
-- truncated or overwritten. Safe to retry.
--
-- What this adds, mapped onto the tables that already exist:
--   * universities  → the Nigerian law-institution directory (a listing is a
--     directory entry, NOT a partnership) gains the researched fields, source
--     verification and an inactive state that keeps history.
--   * institution_sources → the evidence behind each important claim.
--   * app_users     → the registration fields (username, state of origin, LGA,
--     profile completion). Existing accounts keep their rows and simply show
--     "registration incomplete" until they complete the form.
--   * ai_user_limits → premium gains an expiry (premium_until); the boolean
--     stays the flag the paywall reads, so existing premium rows keep working.
--   * premium_admin_actions → append-only history of every grant, extension,
--     revocation and suspension.
--   * sas_audit_logs → append-only audit trail of SAS administration.
--   * roles/permissions/user_roles → seeded with SUPER_ADMIN, INSTITUTION_ADMIN
--     and STUDENT plus the granular sas.* permissions. The API still recognises
--     the platform administrator by the verified Firebase claim admin: true;
--     the database roles are used for institution-scoped administration.
-- Run it from: Actions -> "Neon database migration (AI, website, uploads,
-- examiner)" -> Run workflow (or `npm run db:migrate` where DATABASE_URL is set).
BEGIN;

-- 1. Institution directory ----------------------------------------------------
ALTER TABLE universities ADD COLUMN IF NOT EXISTS common_name varchar(255);
ALTER TABLE universities ADD COLUMN IF NOT EXISTS abbreviation varchar(50);
ALTER TABLE universities ADD COLUMN IF NOT EXISTS institution_type varchar(50)
  NOT NULL DEFAULT 'university';
ALTER TABLE universities ADD COLUMN IF NOT EXISTS ownership_type varchar(30)
  NOT NULL DEFAULT 'unknown';
ALTER TABLE universities ADD COLUMN IF NOT EXISTS state varchar(100);
ALTER TABLE universities ADD COLUMN IF NOT EXISTS city varchar(100);
ALTER TABLE universities ADD COLUMN IF NOT EXISTS physical_address text;
ALTER TABLE universities ADD COLUMN IF NOT EXISTS latitude double precision;
ALTER TABLE universities ADD COLUMN IF NOT EXISTS longitude double precision;
ALTER TABLE universities ADD COLUMN IF NOT EXISTS law_faculty_url text;
ALTER TABLE universities ADD COLUMN IF NOT EXISTS logo_url text;
ALTER TABLE universities ADD COLUMN IF NOT EXISTS logo_source_url text;
ALTER TABLE universities ADD COLUMN IF NOT EXISTS law_programme_name varchar(255);
ALTER TABLE universities ADD COLUMN IF NOT EXISTS law_programme_status varchar(30)
  NOT NULL DEFAULT 'confirmed';
ALTER TABLE universities ADD COLUMN IF NOT EXISTS verification_status varchar(20)
  NOT NULL DEFAULT 'pending';
ALTER TABLE universities ADD COLUMN IF NOT EXISTS verification_source text;
ALTER TABLE universities ADD COLUMN IF NOT EXISTS last_verified_at timestamptz;
ALTER TABLE universities ADD COLUMN IF NOT EXISTS normalised_name varchar(255);

ALTER TABLE universities DROP CONSTRAINT IF EXISTS universities_institution_type_check;
ALTER TABLE universities ADD CONSTRAINT universities_institution_type_check
  CHECK (institution_type IN ('university', 'college', 'polytechnic', 'other'));
ALTER TABLE universities DROP CONSTRAINT IF EXISTS universities_ownership_type_check;
ALTER TABLE universities ADD CONSTRAINT universities_ownership_type_check
  CHECK (ownership_type IN ('federal', 'state', 'private', 'other', 'unknown'));
ALTER TABLE universities DROP CONSTRAINT IF EXISTS universities_law_programme_status_check;
ALTER TABLE universities ADD CONSTRAINT universities_law_programme_status_check
  CHECK (law_programme_status IN ('confirmed', 'proposed', 'suspended', 'postgraduate_only', 'unconfirmed'));
ALTER TABLE universities DROP CONSTRAINT IF EXISTS universities_verification_status_check;
ALTER TABLE universities ADD CONSTRAINT universities_verification_status_check
  CHECK (verification_status IN ('verified', 'pending', 'rejected'));

CREATE INDEX IF NOT EXISTS universities_normalised_name_idx
  ON universities (normalised_name);
CREATE INDEX IF NOT EXISTS universities_directory_idx
  ON universities (is_active, verification_status, state);

-- 2. Evidence behind each institution claim -----------------------------------
CREATE TABLE IF NOT EXISTS institution_sources (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  university_id uuid NOT NULL REFERENCES universities(id) ON DELETE CASCADE,
  claim varchar(30) NOT NULL CHECK (claim IN (
    'name', 'law_programme', 'logo', 'address', 'website', 'ownership', 'location', 'other'
  )),
  source_url text NOT NULL CHECK (char_length(source_url) BETWEEN 1 AND 2000),
  source_title varchar(255),
  retrieved_at timestamptz NOT NULL DEFAULT NOW(),
  verification_status varchar(20) NOT NULL DEFAULT 'pending'
    CHECK (verification_status IN ('verified', 'pending', 'rejected')),
  notes text CHECK (notes IS NULL OR char_length(notes) <= 1000),
  created_at timestamptz NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS institution_sources_university_idx
  ON institution_sources (university_id, created_at DESC);

-- 3. Student registration fields ---------------------------------------------
ALTER TABLE app_users ADD COLUMN IF NOT EXISTS username varchar(50);
ALTER TABLE app_users ADD COLUMN IF NOT EXISTS normalised_username varchar(50);
ALTER TABLE app_users ADD COLUMN IF NOT EXISTS state_of_origin varchar(100);
ALTER TABLE app_users ADD COLUMN IF NOT EXISTS local_government_area varchar(100);
ALTER TABLE app_users ADD COLUMN IF NOT EXISTS lga_request text
  CHECK (lga_request IS NULL OR char_length(lga_request) <= 200);
ALTER TABLE app_users ADD COLUMN IF NOT EXISTS institution_request text
  CHECK (institution_request IS NULL OR char_length(institution_request) <= 200);
ALTER TABLE app_users ADD COLUMN IF NOT EXISTS academic_level varchar(20)
  CHECK (academic_level IS NULL OR academic_level IN
    ('100 Level', '200 Level', '300 Level', '400 Level', '500 Level', '600 Level', 'Other'));
ALTER TABLE app_users ADD COLUMN IF NOT EXISTS profile_completed boolean
  NOT NULL DEFAULT false;
ALTER TABLE app_users ADD COLUMN IF NOT EXISTS profile_completed_at timestamptz;

CREATE UNIQUE INDEX IF NOT EXISTS app_users_normalised_username_key
  ON app_users (normalised_username) WHERE normalised_username IS NOT NULL;
CREATE INDEX IF NOT EXISTS app_users_profile_completed_idx
  ON app_users (profile_completed, created_at DESC);
CREATE INDEX IF NOT EXISTS institution_memberships_university_idx
  ON institution_memberships (university_id, academic_level);

-- 4. Premium with an expiry, and its history ---------------------------------
ALTER TABLE ai_user_limits ADD COLUMN IF NOT EXISTS premium_until timestamptz;
ALTER TABLE ai_user_limits ADD COLUMN IF NOT EXISTS premium_source varchar(20)
  NOT NULL DEFAULT 'admin_grant';
ALTER TABLE ai_user_limits ADD COLUMN IF NOT EXISTS premium_granted_by varchar(255);
ALTER TABLE ai_user_limits DROP CONSTRAINT IF EXISTS ai_user_limits_premium_source_check;
ALTER TABLE ai_user_limits ADD CONSTRAINT ai_user_limits_premium_source_check
  CHECK (premium_source IN ('admin_grant', 'payment', 'legacy', 'trial'));

-- Append-only: the API inserts rows and never updates or deletes them.
CREATE TABLE IF NOT EXISTS premium_admin_actions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  firebase_uid text NOT NULL CHECK (char_length(firebase_uid) BETWEEN 1 AND 128),
  app_user_id uuid REFERENCES app_users(id) ON DELETE SET NULL,
  action varchar(20) NOT NULL CHECK (action IN ('grant', 'extend', 'revoke', 'suspend')),
  previous_until timestamptz,
  new_until timestamptz,
  duration_days integer CHECK (duration_days IS NULL OR duration_days > 0),
  reason varchar(40) NOT NULL CHECK (char_length(reason) BETWEEN 1 AND 40),
  note text CHECK (note IS NULL OR char_length(note) <= 500),
  actor_uid text NOT NULL CHECK (char_length(actor_uid) BETWEEN 1 AND 255),
  actor_email varchar(255),
  created_at timestamptz NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS premium_admin_actions_user_idx
  ON premium_admin_actions (firebase_uid, created_at DESC);
CREATE INDEX IF NOT EXISTS premium_admin_actions_actor_idx
  ON premium_admin_actions (actor_uid, created_at DESC);

-- 5. SAS audit log ------------------------------------------------------------
-- Append-only: the API inserts rows and never updates or deletes them. No
-- passwords, tokens or secret keys are ever written here.
CREATE TABLE IF NOT EXISTS sas_audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_uid text NOT NULL CHECK (char_length(actor_uid) BETWEEN 1 AND 255),
  actor_email varchar(255),
  actor_role varchar(30) NOT NULL DEFAULT 'super_admin',
  action varchar(60) NOT NULL CHECK (char_length(action) BETWEEN 1 AND 60),
  entity_type varchar(40) NOT NULL CHECK (char_length(entity_type) BETWEEN 1 AND 40),
  entity_id text CHECK (entity_id IS NULL OR char_length(entity_id) <= 255),
  reason text CHECK (reason IS NULL OR char_length(reason) <= 500),
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS sas_audit_logs_actor_idx
  ON sas_audit_logs (actor_uid, created_at DESC);
CREATE INDEX IF NOT EXISTS sas_audit_logs_entity_idx
  ON sas_audit_logs (entity_type, entity_id, created_at DESC);

-- 6. Roles and granular permissions ------------------------------------------
INSERT INTO roles (name, description) VALUES
  ('super_admin', 'Platform-wide SAS administration. The API also recognises the verified Firebase claim admin: true for this role.'),
  ('institution_admin', 'SAS access limited to the one assigned institution.'),
  ('student', 'Ordinary student account; no SAS administration.')
ON CONFLICT (name) DO NOTHING;

INSERT INTO permissions (permission_key, description) VALUES
  ('sas.view', 'Open the SAS portal overview.'),
  ('sas.manage_institutions', 'Create, edit, approve and deactivate institutions.'),
  ('sas.view_students', 'Search and view student records within scope.'),
  ('sas.manage_student_profiles', 'Edit permitted student profile fields.'),
  ('sas.manage_premium', 'Grant, extend, revoke and suspend premium access.'),
  ('sas.manage_institution_admins', 'Assign and remove institutional administrators.'),
  ('sas.view_analytics', 'View SAS analytics and reports.'),
  ('sas.view_audit_logs', 'View the SAS audit trail.'),
  ('sas.manage_settings', 'Change SAS settings.')
ON CONFLICT (permission_key) DO NOTHING;

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r JOIN permissions p ON p.permission_key LIKE 'sas.%'
WHERE r.name = 'super_admin'
ON CONFLICT DO NOTHING;

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r
JOIN permissions p ON p.permission_key IN ('sas.view', 'sas.view_students', 'sas.view_analytics')
WHERE r.name = 'institution_admin'
ON CONFLICT DO NOTHING;

-- 7. SAS settings (key/value; the SAS Settings section edits these) -----------
CREATE TABLE IF NOT EXISTS sas_settings (
  key varchar(60) PRIMARY KEY CHECK (char_length(key) BETWEEN 1 AND 60),
  value text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT NOW(),
  updated_by varchar(255)
);
INSERT INTO sas_settings (key, value) VALUES
  ('registration_open', 'true'),
  ('directory_disclaimer', 'This directory lists institutions whose students use FIRE COUNSEL Ai. A listing is not a partnership or endorsement by the institution.')
ON CONFLICT (key) DO NOTHING;

INSERT INTO schema_migrations (name) VALUES ('019_sas_administration') ON CONFLICT (name) DO NOTHING;

COMMIT;

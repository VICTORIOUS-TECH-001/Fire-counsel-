-- 024_student_profile_completion.sql — the full student registration block.
-- REVIEW against the actual Neon schema and run only on disposable staging
-- first. backend/scripts/migrate.js applies this file (including Render's main
-- start command). Additive only: new nullable columns on app_users, a widened
-- academic_level check (adds "Postgraduate") and one partial unique index for
-- the generated Fire Counsel Student ID. Existing rows keep profile_completed
-- as-is; students are asked to finish the new fields through /complete-profile.
BEGIN;

ALTER TABLE app_users ADD COLUMN IF NOT EXISTS preferred_name varchar(120);
ALTER TABLE app_users ADD COLUMN IF NOT EXISTS gender varchar(20)
  CHECK (gender IS NULL OR gender IN ('Male', 'Female', 'Other'));
ALTER TABLE app_users ADD COLUMN IF NOT EXISTS faculty varchar(120)
  CHECK (faculty IS NULL OR char_length(faculty) BETWEEN 1 AND 120);
ALTER TABLE app_users ADD COLUMN IF NOT EXISTS department varchar(160)
  CHECK (department IS NULL OR char_length(department) BETWEEN 1 AND 160);
ALTER TABLE app_users ADD COLUMN IF NOT EXISTS programme varchar(160)
  CHECK (programme IS NULL OR char_length(programme) BETWEEN 1 AND 160);
ALTER TABLE app_users ADD COLUMN IF NOT EXISTS academic_session varchar(20)
  CHECK (academic_session IS NULL OR academic_session ~ '^[0-9]{4}/[0-9]{4}$');
ALTER TABLE app_users ADD COLUMN IF NOT EXISTS matric_number varchar(100)
  CHECK (matric_number IS NULL OR char_length(matric_number) BETWEEN 1 AND 100);
ALTER TABLE app_users ADD COLUMN IF NOT EXISTS state_of_residence varchar(100);
ALTER TABLE app_users ADD COLUMN IF NOT EXISTS learning_purpose varchar(30)
  CHECK (learning_purpose IS NULL OR learning_purpose IN
    ('academic_study', 'exam_preparation', 'legal_research', 'all'));
ALTER TABLE app_users ADD COLUMN IF NOT EXISTS preferred_learning_mode varchar(30)
  CHECK (preferred_learning_mode IS NULL OR preferred_learning_mode IN
    ('reading', 'ai_tutoring', 'audio', 'practice_exams', 'all'));
ALTER TABLE app_users ADD COLUMN IF NOT EXISTS terms_consent_at timestamptz;
ALTER TABLE app_users ADD COLUMN IF NOT EXISTS fire_counsel_student_id varchar(30);

-- The level list gains Postgraduate (spec: 100–600, Postgraduate, Other).
ALTER TABLE app_users DROP CONSTRAINT IF EXISTS app_users_academic_level_check;
ALTER TABLE app_users ADD CONSTRAINT app_users_academic_level_check
  CHECK (academic_level IS NULL OR academic_level IN
    ('100 Level', '200 Level', '300 Level', '400 Level', '500 Level', '600 Level',
     'Postgraduate', 'Other'));

-- Generated once at completion: FC-<year>-<8 characters>, unique across students.
CREATE UNIQUE INDEX IF NOT EXISTS app_users_fire_counsel_student_id_key
  ON app_users (fire_counsel_student_id) WHERE fire_counsel_student_id IS NOT NULL;

COMMENT ON COLUMN app_users.fire_counsel_student_id IS
  'Public-facing student identifier issued once when registration completes; never reused or reissued.';
COMMENT ON COLUMN app_users.terms_consent_at IS
  'When the student accepted the terms of service and privacy policy during registration.';

COMMIT;

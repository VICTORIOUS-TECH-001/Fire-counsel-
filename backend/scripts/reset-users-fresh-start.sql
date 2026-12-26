-- FIRE COUNSEL Ai — Fresh-start user reset (run in the Neon SQL editor)
-- ============================================================================
-- Purpose: after deleting Firebase Auth users (admin kept), clear every
-- previous student record from Neon so everybody registers again from zero.
--
-- Why this is needed: deleting a Firebase user destroys their UID forever.
-- When the same person signs in with Google again, Firebase issues a NEW UID.
-- The old app_users row still holds their UNIQUE email, so re-registration
-- fails with 409 PROFILE_IDENTITY_CONFLICT ("This Firebase identity conflicts
-- with an existing profile"). Deleting the old rows frees the emails and
-- usernames for a clean re-registration.
--
-- Safety:
--   * The admin row (hillarymmaka@gmail.com) is preserved. Change the email
--     below if your admin uses a different address.
--   * Everything runs in ONE transaction: if any statement fails, nothing
--     is deleted. Read the final counts before COMMIT.
--   * Universities, faculties, departments, courses, materials, publications
--     and other platform content are NOT touched.
--
-- Before running: sign in as the admin once (so the admin has an app_users
-- row for step 1), or the materials reassignment is skipped and the delete
-- will fail safely on the materials foreign key.
-- ============================================================================

BEGIN;

-- 0. The admin rows to preserve (by email).
CREATE TEMP TABLE keep_users ON COMMIT DROP AS
SELECT id, firebase_uid, email
  FROM app_users
 WHERE lower(email) = 'hillarymmaka@gmail.com';

-- Show what is being preserved (expect exactly 1 row).
SELECT 'PRESERVED ADMIN ROW' AS step, email, firebase_uid::text AS uid
  FROM keep_users;

-- 1. materials.uploaded_by is NOT NULL with no ON DELETE action, so a student
--    who uploaded materials would block the app_users delete. Reassign those
--    uploads to the admin first (only when an admin row exists).
UPDATE materials
   SET uploaded_by = (SELECT id FROM keep_users LIMIT 1)
 WHERE uploaded_by NOT IN (SELECT id FROM keep_users)
   AND EXISTS (SELECT 1 FROM keep_users);

-- 2. Delete every UID-keyed record belonging to non-admin users. These are
--    keyed by the OLD Firebase UID, which no longer exists, so this data is
--    permanently orphaned and unreachable.
DELETE FROM ai_user_limits          WHERE firebase_uid NOT IN (SELECT firebase_uid FROM keep_users);
DELETE FROM ai_usage                WHERE firebase_uid NOT IN (SELECT firebase_uid FROM keep_users);
DELETE FROM user_presence           WHERE firebase_uid NOT IN (SELECT firebase_uid FROM keep_users);
DELETE FROM ai_conversations        WHERE firebase_uid NOT IN (SELECT firebase_uid FROM keep_users);
DELETE FROM ai_learner_memory       WHERE firebase_uid NOT IN (SELECT firebase_uid FROM keep_users);
DELETE FROM ai_wisdom               WHERE firebase_uid NOT IN (SELECT firebase_uid FROM keep_users);
DELETE FROM student_feedback        WHERE firebase_uid NOT IN (SELECT firebase_uid FROM keep_users);
DELETE FROM learning_sessions       WHERE firebase_uid NOT IN (SELECT firebase_uid FROM keep_users);
DELETE FROM learning_events         WHERE firebase_uid NOT IN (SELECT firebase_uid FROM keep_users);
DELETE FROM topic_mastery           WHERE firebase_uid NOT IN (SELECT firebase_uid FROM keep_users);
DELETE FROM student_flashcard_decks WHERE firebase_uid NOT IN (SELECT firebase_uid FROM keep_users);
DELETE FROM student_flashcards      WHERE firebase_uid NOT IN (SELECT firebase_uid FROM keep_users);
DELETE FROM fc_social.profiles      WHERE firebase_uid NOT IN (SELECT firebase_uid FROM keep_users);

-- student_workspace tables are keyed by owner_id (the Firebase UID).
DELETE FROM student_workspace.knowledge_sources       WHERE owner_id NOT IN (SELECT firebase_uid FROM keep_users);
DELETE FROM student_workspace.shared_materials_direct WHERE owner_id NOT IN (SELECT firebase_uid FROM keep_users);
DELETE FROM student_workspace.exams                   WHERE owner_id NOT IN (SELECT firebase_uid FROM keep_users);
DELETE FROM student_workspace.legal_author_drafts     WHERE owner_id NOT IN (SELECT firebase_uid FROM keep_users);
DELETE FROM student_workspace.reading_groups          WHERE owner_id NOT IN (SELECT firebase_uid FROM keep_users);
DELETE FROM student_workspace.notifications           WHERE user_id NOT IN (SELECT firebase_uid FROM keep_users);
DELETE FROM student_workspace.notification_preferences WHERE user_id NOT IN (SELECT firebase_uid FROM keep_users);
DELETE FROM student_workspace.study_tasks             WHERE user_id NOT IN (SELECT firebase_uid FROM keep_users);

-- 3. Delete the student accounts themselves. Foreign keys cascade:
--    institution_memberships, course_enrollments, user_roles,
--    student_flash_cases and student_account_installations are removed with
--    their user; audit columns (created_by, approved_by, ...) become NULL.
DELETE FROM app_users WHERE id NOT IN (SELECT id FROM keep_users);

-- 4. Verify: only the admin should remain.
SELECT 'REMAINING APP_USERS' AS step, COUNT(*)::int AS rows FROM app_users;
SELECT email, firebase_uid FROM app_users;

COMMIT;

-- After COMMIT: every student who signs in with Google gets a fresh UID,
-- lands on /complete-profile, and registers from zero. The admin is
-- unaffected (their Firebase user and admin claim were never deleted).

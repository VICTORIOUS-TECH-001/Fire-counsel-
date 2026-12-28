-- 030_zero_dummy_exams.sql — owner-requested one-time reset of examination
-- records to zero (28 December 2026).
--
-- The staging database accumulated dummy/test examinations from development
-- and QA. The owner asked for every dummy exam to be removed so that all
-- exam counters and history start from zero, and so that from now on an
-- exam record exists only when a student actually starts writing an exam
-- or schedules one with friends (invitations / synchronized host start).
--
-- This migration therefore deletes, once:
--   * every Exam Hall examination (public.exams) — questions, sessions,
--     selections, answers, uploads, submissions, results, invitations,
--     events and audit rows all cascade with it;
--   * every Student Workspace examination (student_workspace.exams) —
--     source selections, questions, rubrics, attempts, answers, answer
--     files and grading rows cascade with it;
--   * the learning evidence and derived mastery that those dummy exams
--     fed (learning_events of type 'exam', topic_mastery, skill_mastery),
--     so scores and mastery also return to zero instead of pointing at
--     examinations that no longer exist.
--
-- Reference data is preserved: exam_formats, subjects, knowledge sources,
-- users and profiles are untouched. Mastery is a derived cache and rebuilds
-- from future exam, flashcard and study activity.
--
-- The migration runs exactly once: the schema_migrations marker check makes
-- a manual re-run a no-op, so examinations recorded after this reset are
-- never wiped by accident. Additive and idempotent. Safe to re-run.
BEGIN;

DO $$
BEGIN
  IF to_regclass('public.schema_migrations') IS NOT NULL
     AND EXISTS (SELECT 1 FROM schema_migrations WHERE name = '030_zero_dummy_exams') THEN
    RETURN;
  END IF;
  DELETE FROM exams;
  DELETE FROM student_workspace.exams;
  DELETE FROM learning_events WHERE event_type = 'exam';
  DELETE FROM topic_mastery;
  DELETE FROM skill_mastery;
END $$;

INSERT INTO schema_migrations (name) VALUES ('030_zero_dummy_exams')
ON CONFLICT (name) DO NOTHING;

COMMIT;

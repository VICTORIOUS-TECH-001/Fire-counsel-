-- Migration 031: purge derived rows left behind by the migration-030 zero
-- reset. 030 deleted exam papers, exam learning events, and mastery rows,
-- but two kinds of derived data referenced those deleted exams and were
-- left orphaned:
--   1. "latest score" exam-focus memory facts (ai_learner_memory) pointing
--      at exams that no longer exist — the tutor would keep quoting stale
--      scores for deleted dummy exams.
--   2. Exam review items whose source_event_id was SET NULL when their
--      learning event was deleted — spaced-repetition cards for exams that
--      were never sat. Identified by the exact prompt
--      recordExamResultEvidence creates, so genuine revision/flashcard
--      cards are untouched.
-- (Exam misconceptions from before the reset carry no exam linkage in their
-- stored evidence, so they cannot be attributed reliably; the runtime
-- cleanup added alongside this migration removes misconception evidence
-- correctly for takes deleted from now on.)
-- Guarded: runs once only. The runner records a marker in schema_migrations;
-- re-runs are no-ops. Reference data (exam formats, subjects, knowledge
-- sources, users) is preserved, same as 030.

BEGIN;

DELETE FROM ai_learner_memory
 WHERE key = 'exam_focus' AND value LIKE '%(latest score %';

DELETE FROM review_items
 WHERE source_event_id IS NULL
   AND prompt LIKE 'Recall the key rules and authorities for %';

INSERT INTO schema_migrations (name) VALUES ('031_purge_stale_exam_derived')
ON CONFLICT (name) DO NOTHING;

COMMIT;

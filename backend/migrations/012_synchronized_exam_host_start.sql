-- Host-started synchronized examinations. Existing exams keep synchronized = false
-- and their own per-participant timer, so no active exam changes behaviour.
-- Additive, idempotent and safe to re-run. No row is rewritten.
BEGIN;

ALTER TABLE exams ADD COLUMN IF NOT EXISTS synchronized boolean NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS exam_audit_log (
  id bigserial PRIMARY KEY,
  exam_id uuid NOT NULL REFERENCES exams(id) ON DELETE CASCADE,
  actor_uid text NOT NULL,
  action text NOT NULL CHECK (action IN ('SYNCHRONIZED_ENABLED', 'HOST_STARTED_EXAM')),
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS exam_audit_log_exam_time ON exam_audit_log (exam_id, created_at);

COMMIT;

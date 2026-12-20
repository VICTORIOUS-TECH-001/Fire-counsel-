-- Student feedback for the administrator. One student can leave one feedback
-- per examination (so a reload does not duplicate it) and any number of
-- general notes. Administrators triage the saved rows; nothing is published.
BEGIN;

CREATE TABLE IF NOT EXISTS student_feedback (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  firebase_uid text NOT NULL,
  email text,
  exam_id uuid REFERENCES exams(id) ON DELETE SET NULL,
  source text NOT NULL DEFAULT 'general' CHECK (source IN ('exam_result', 'chat', 'general')),
  rating integer CHECK (rating BETWEEN 1 AND 5),
  comment text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'reviewing', 'planned', 'done')),
  admin_note text,
  created_at timestamptz NOT NULL DEFAULT NOW(),
  updated_at timestamptz NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS student_feedback_one_per_exam
  ON student_feedback (firebase_uid, exam_id)
  WHERE exam_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS student_feedback_status_time
  ON student_feedback (status, created_at DESC);

COMMIT;

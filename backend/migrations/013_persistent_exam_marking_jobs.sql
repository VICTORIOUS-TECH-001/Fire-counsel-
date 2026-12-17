BEGIN;

-- One durable marking job per existing result row. Keep the legacy result
-- status contract intact while exposing finer-grained persisted progress.
ALTER TABLE exam_results
  ADD COLUMN IF NOT EXISTS job_id uuid NOT NULL DEFAULT gen_random_uuid(),
  ADD COLUMN IF NOT EXISTS job_state text NOT NULL DEFAULT 'SUBMITTED',
  ADD COLUMN IF NOT EXISTS current_stage text NOT NULL DEFAULT 'Submission received',
  ADD COLUMN IF NOT EXISTS attempt_count integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS safe_error text,
  ADD COLUMN IF NOT EXISTS stage_updated_at timestamptz NOT NULL DEFAULT NOW(),
  ADD COLUMN IF NOT EXISTS submission_id uuid REFERENCES exam_submissions(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS rubric_version text;

UPDATE exam_results SET job_state = CASE status
  WHEN 'processing' THEN 'MARKING'
  WHEN 'marked' THEN 'COMPLETED'
  WHEN 'needs_review' THEN 'NEEDS_MANUAL_REVIEW'
  WHEN 'failed' THEN 'FAILED'
  ELSE 'SUBMITTED'
END,
current_stage = CASE status
  WHEN 'processing' THEN 'Marking submitted answers'
  WHEN 'marked' THEN 'Report completed'
  WHEN 'needs_review' THEN 'Examiner review required'
  WHEN 'failed' THEN 'Marking failed'
  ELSE 'Submission received'
END
WHERE job_state = 'SUBMITTED';

ALTER TABLE exam_results DROP CONSTRAINT IF EXISTS exam_results_job_state_check;
ALTER TABLE exam_results ADD CONSTRAINT exam_results_job_state_check CHECK (job_state IN (
  'SUBMITTED','QUEUED','EXTRACTING','VISUAL_CHECK','RETRIEVING_MATERIALS',
  'MARKING','VALIDATING','SAVING','COMPLETED','NEEDS_MANUAL_REVIEW','FAILED'
));
ALTER TABLE exam_results DROP CONSTRAINT IF EXISTS exam_results_attempt_count_check;
ALTER TABLE exam_results ADD CONSTRAINT exam_results_attempt_count_check CHECK (attempt_count >= 0);
CREATE UNIQUE INDEX IF NOT EXISTS exam_results_job_id_unique ON exam_results(job_id);
CREATE INDEX IF NOT EXISTS exam_results_student_time ON exam_results(student_uid, marked_at DESC, session_id);

UPDATE exam_results r SET submission_id = s.id
FROM exam_submissions s WHERE s.session_id = r.session_id AND r.submission_id IS NULL;

INSERT INTO schema_migrations (name) VALUES ('013_persistent_exam_marking_jobs')
ON CONFLICT (name) DO NOTHING;

COMMIT;

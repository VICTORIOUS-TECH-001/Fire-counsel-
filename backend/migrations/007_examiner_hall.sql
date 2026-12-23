-- FIRE COUNSEL Ai Examiner Hall: production exam records, student sessions,
-- selection, autosaved answers, immutable submissions, uploads and results.
-- Additive only. Deploy through the existing Neon migration workflow.
BEGIN;

CREATE TABLE IF NOT EXISTS exam_formats (
  format_key text PRIMARY KEY CHECK (format_key ~ '^[a-z0-9_-]{1,80}$'),
  institution_name text NOT NULL CHECK (char_length(institution_name) BETWEEN 1 AND 160),
  institution_match text NOT NULL CHECK (char_length(institution_match) BETWEEN 1 AND 200),
  question_count integer NOT NULL CHECK (question_count BETWEEN 2 AND 30),
  answer_count integer NOT NULL CHECK (answer_count BETWEEN 1 AND question_count),
  duration_seconds integer NOT NULL CHECK (duration_seconds BETWEEN 120 AND 64800),
  required_question_number integer CHECK (required_question_number BETWEEN 1 AND question_count),
  required_question_marks integer NOT NULL CHECK (required_question_marks BETWEEN 1 AND 100),
  other_question_marks integer NOT NULL CHECK (other_question_marks BETWEEN 1 AND 100),
  instructions text NOT NULL DEFAULT 'Answer the required question and the stated number of additional questions.',
  enabled boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT NOW(),
  updated_by text,
  CHECK (required_question_number IS NULL OR required_question_number <= question_count)
);

-- The owner's approved UNN default: Q1 is mandatory at 24 marks, plus any
-- two of Q2–Q5 at 23 marks each (70 marks total).
INSERT INTO exam_formats (
  format_key, institution_name, institution_match, question_count, answer_count,
  duration_seconds, required_question_number, required_question_marks,
  other_question_marks, instructions
) VALUES (
  'unn', 'University of Nigeria, Nsukka (UNN)', 'university of nigeria|(^|[^a-z])unn([^a-z]|$)',
  5, 3, 7200, 1, 24, 23,
  'Answer Question 1 and any TWO other questions. Each of Questions 2–5 carries 23 marks; Question 1 carries 24 marks. The examination lasts two hours.'
) ON CONFLICT (format_key) DO NOTHING;
INSERT INTO exam_formats (
  format_key, institution_name, institution_match, question_count, answer_count,
  duration_seconds, required_question_number, required_question_marks,
  other_question_marks, instructions
) VALUES (
  'default', 'Fire Counsel Ai examination', '.*', 5, 3, 7200, 1, 24, 23,
  'Answer Question 1 and any TWO other questions. Each of Questions 2–5 carries 23 marks; Question 1 carries 24 marks. The examination lasts two hours.'
) ON CONFLICT (format_key) DO NOTHING;

CREATE TABLE IF NOT EXISTS exams (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_uid text NOT NULL CHECK (char_length(owner_uid) BETWEEN 1 AND 128),
  source_ai_message_id bigint NOT NULL UNIQUE REFERENCES ai_messages(id) ON DELETE RESTRICT,
  course_id uuid,
  course_name text NOT NULL CHECK (char_length(course_name) BETWEEN 1 AND 200),
  institution text NOT NULL CHECK (char_length(institution) BETWEEN 1 AND 200),
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 200),
  examination_type text NOT NULL DEFAULT 'Theory' CHECK (examination_type IN ('Theory', 'Objective', 'Mixed')),
  format_key text NOT NULL REFERENCES exam_formats(format_key),
  format_snapshot jsonb NOT NULL,
  instructions text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'ready' CHECK (status IN ('ready', 'in_progress', 'submitted', 'marking', 'marked', 'expired', 'cancelled')),
  created_at timestamptz NOT NULL DEFAULT NOW(),
  expires_at timestamptz NOT NULL DEFAULT (NOW() + interval '90 days'),
  updated_at timestamptz NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS exams_owner_created ON exams (owner_uid, created_at DESC);
CREATE INDEX IF NOT EXISTS exams_expiry ON exams (expires_at);

-- Single-use, email-bound invitations. Only the SHA-256 token digest is stored;
-- a recipient must sign in with the invited, verified Firebase email to accept.
CREATE TABLE IF NOT EXISTS exam_invitations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  exam_id uuid NOT NULL REFERENCES exams(id) ON DELETE CASCADE,
  invitee_email text NOT NULL CHECK (char_length(invitee_email) BETWEEN 3 AND 254),
  invite_code_hash text NOT NULL UNIQUE CHECK (char_length(invite_code_hash) = 64),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'cancelled', 'expired')),
  accepted_uid text,
  created_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT NOW(),
  accepted_at timestamptz,
  expires_at timestamptz NOT NULL DEFAULT (NOW() + interval '90 days'),
  UNIQUE (exam_id, invitee_email)
);
CREATE INDEX IF NOT EXISTS exam_invitations_expiry ON exam_invitations (expires_at) WHERE status = 'pending';

CREATE TABLE IF NOT EXISTS exam_questions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  exam_id uuid NOT NULL REFERENCES exams(id) ON DELETE CASCADE,
  question_number integer NOT NULL CHECK (question_number BETWEEN 1 AND 30),
  content text NOT NULL CHECK (char_length(content) BETWEEN 1 AND 12000),
  marks integer NOT NULL CHECK (marks BETWEEN 1 AND 100),
  question_type text NOT NULL DEFAULT 'essay' CHECK (question_type IN ('essay', 'mcq')),
  options jsonb NOT NULL DEFAULT '[]'::jsonb,
  answer_key jsonb,
  marking_guide text NOT NULL DEFAULT '',
  source_references jsonb NOT NULL DEFAULT '[]'::jsonb,
  UNIQUE (exam_id, question_number),
  UNIQUE (id, exam_id)
);

CREATE TABLE IF NOT EXISTS exam_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  exam_id uuid NOT NULL REFERENCES exams(id) ON DELETE CASCADE,
  student_uid text NOT NULL CHECK (char_length(student_uid) BETWEEN 1 AND 128),
  status text NOT NULL DEFAULT 'instructions' CHECK (status IN ('instructions', 'selecting', 'in_progress', 'submitted', 'marking', 'marked', 'expired')),
  instructions_acknowledged_at timestamptz,
  started_at timestamptz,
  deadline_at timestamptz,
  selection_locked_at timestamptz,
  submitted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT NOW(),
  updated_at timestamptz NOT NULL DEFAULT NOW(),
  UNIQUE (exam_id, student_uid)
);
CREATE INDEX IF NOT EXISTS exam_sessions_student_time ON exam_sessions (student_uid, created_at DESC);
CREATE INDEX IF NOT EXISTS exam_sessions_deadline ON exam_sessions (deadline_at) WHERE status IN ('selecting', 'in_progress');

CREATE TABLE IF NOT EXISTS exam_selections (
  session_id uuid NOT NULL REFERENCES exam_sessions(id) ON DELETE CASCADE,
  question_id uuid NOT NULL,
  exam_id uuid NOT NULL,
  selected_at timestamptz NOT NULL DEFAULT NOW(),
  PRIMARY KEY (session_id, question_id),
  FOREIGN KEY (question_id, exam_id) REFERENCES exam_questions(id, exam_id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS exam_selections_exam_question ON exam_selections (exam_id, question_id);

CREATE TABLE IF NOT EXISTS exam_answers (
  session_id uuid NOT NULL REFERENCES exam_sessions(id) ON DELETE CASCADE,
  question_id uuid NOT NULL,
  exam_id uuid NOT NULL,
  answer_text text NOT NULL DEFAULT '' CHECK (char_length(answer_text) <= 60000),
  selected_option integer,
  last_saved_at timestamptz NOT NULL DEFAULT NOW(),
  submitted_at timestamptz,
  PRIMARY KEY (session_id, question_id),
  FOREIGN KEY (question_id, exam_id) REFERENCES exam_questions(id, exam_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS exam_uploads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  exam_id uuid NOT NULL REFERENCES exams(id) ON DELETE CASCADE,
  session_id uuid NOT NULL REFERENCES exam_sessions(id) ON DELETE CASCADE,
  question_id uuid,
  file_name text NOT NULL CHECK (char_length(file_name) BETWEEN 1 AND 200),
  mime_type text NOT NULL CHECK (mime_type IN ('image/jpeg', 'image/png', 'image/webp', 'application/pdf')),
  size_bytes integer NOT NULL CHECK (size_bytes BETWEEN 1 AND 10485760),
  sha256 text NOT NULL CHECK (char_length(sha256) = 64),
  data bytea NOT NULL,
  created_at timestamptz NOT NULL DEFAULT NOW(),
  expires_at timestamptz NOT NULL DEFAULT (NOW() + interval '90 days'),
  FOREIGN KEY (question_id, exam_id) REFERENCES exam_questions(id, exam_id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS exam_uploads_session ON exam_uploads (session_id, created_at);
CREATE INDEX IF NOT EXISTS exam_uploads_expiry ON exam_uploads (expires_at);

CREATE TABLE IF NOT EXISTS exam_submissions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  exam_id uuid NOT NULL REFERENCES exams(id) ON DELETE CASCADE,
  session_id uuid NOT NULL UNIQUE REFERENCES exam_sessions(id) ON DELETE CASCADE,
  student_uid text NOT NULL CHECK (char_length(student_uid) BETWEEN 1 AND 128),
  answers_snapshot jsonb NOT NULL,
  upload_ids uuid[] NOT NULL DEFAULT '{}',
  submitted_at timestamptz NOT NULL DEFAULT NOW(),
  receipt_code text NOT NULL UNIQUE DEFAULT upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 16)),
  expires_at timestamptz NOT NULL DEFAULT (NOW() + interval '90 days')
);
CREATE INDEX IF NOT EXISTS exam_submissions_student_time ON exam_submissions (student_uid, submitted_at DESC);
CREATE INDEX IF NOT EXISTS exam_submissions_expiry ON exam_submissions (expires_at);

CREATE TABLE IF NOT EXISTS exam_events (
  id bigserial PRIMARY KEY,
  exam_id uuid NOT NULL REFERENCES exams(id) ON DELETE CASCADE,
  session_id uuid NOT NULL REFERENCES exam_sessions(id) ON DELETE CASCADE,
  student_uid text NOT NULL,
  event_type text NOT NULL CHECK (event_type IN ('instructions_acknowledged', 'invitation_accepted', 'session_started', 'selection_saved', 'answer_saved', 'upload_saved', 'submitted', 'expired', 'marked')),
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS exam_events_session_time ON exam_events (session_id, created_at);

CREATE TABLE IF NOT EXISTS exam_results (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  exam_id uuid NOT NULL REFERENCES exams(id) ON DELETE CASCADE,
  session_id uuid NOT NULL UNIQUE REFERENCES exam_sessions(id) ON DELETE CASCADE,
  student_uid text NOT NULL,
  score numeric(7,2) CHECK (score IS NULL OR score >= 0),
  total_marks integer NOT NULL CHECK (total_marks > 0),
  report text NOT NULL DEFAULT '',
  result_data jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'processing', 'marked', 'failed', 'needs_review')),
  provider text,
  model text,
  marked_at timestamptz,
  processing_started_at timestamptz,
  expires_at timestamptz NOT NULL DEFAULT (NOW() + interval '90 days')
);

ALTER TABLE exam_results ADD COLUMN IF NOT EXISTS processing_started_at timestamptz;

CREATE TABLE IF NOT EXISTS schema_migrations (
  name text PRIMARY KEY,
  applied_at timestamptz NOT NULL DEFAULT NOW()
);
INSERT INTO schema_migrations (name) VALUES ('007_examiner_hall') ON CONFLICT (name) DO NOTHING;

COMMIT;

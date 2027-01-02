-- 034_coach_tutor_community.sql
-- Metadata for the Fire Counsel Study Coach / Tutor community inside the
-- student workplace. NEON = application metadata and relationships;
-- R2 = uploaded images, CVs, transcripts and study attachments
-- (via /api/v1/storage/upload-url -> storage_objects).
-- Additive and idempotent: never alters or drops existing tables or rows.

BEGIN;

CREATE TABLE IF NOT EXISTS coach_users (
  uid text PRIMARY KEY,
  email text NOT NULL DEFAULT '',
  display_name text NOT NULL DEFAULT 'Member',
  photo_url text NOT NULL DEFAULT '',
  role text NOT NULL DEFAULT 'student' CHECK (role IN ('student', 'tutor')),
  institution text NOT NULL DEFAULT '',
  bio text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS coach_tutors (
  tutor_id text PRIMARY KEY,
  display_name text NOT NULL DEFAULT '',
  photo_url text NOT NULL DEFAULT '',
  headline text NOT NULL DEFAULT '',
  bio text NOT NULL DEFAULT '',
  location text NOT NULL DEFAULT '',
  university text NOT NULL DEFAULT '',
  degree_summary text NOT NULL DEFAULT '',
  topics text[] NOT NULL DEFAULT '{}'::text[],
  base_rate numeric(10,2) NOT NULL DEFAULT 0,
  subscription_fee numeric(10,2) NOT NULL DEFAULT 0,
  currency text NOT NULL DEFAULT 'USD',
  online_status text NOT NULL DEFAULT 'offline' CHECK (online_status IN ('online', 'in_call', 'offline')),
  verification_status text NOT NULL DEFAULT 'pending' CHECK (verification_status IN ('pending', 'approved', 'rejected')),
  students_attending integer NOT NULL DEFAULT 0,
  subscribers_count integer NOT NULL DEFAULT 0,
  materials_count integer NOT NULL DEFAULT 0,
  rating_sum numeric(10,2) NOT NULL DEFAULT 0,
  rating_count integer NOT NULL DEFAULT 0,
  completed_sessions integer NOT NULL DEFAULT 0,
  total_payouts numeric(12,2) NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS coach_tutor_applications (
  tutor_id text PRIMARY KEY,
  applicant_name text NOT NULL DEFAULT '',
  applicant_email text NOT NULL DEFAULT '',
  applicant_photo text NOT NULL DEFAULT '',
  headline text NOT NULL DEFAULT '',
  bio text NOT NULL DEFAULT '',
  location text NOT NULL DEFAULT '',
  university text NOT NULL DEFAULT '',
  degree_summary text NOT NULL DEFAULT '',
  gpa_or_class text NOT NULL DEFAULT '',
  bar_or_license text NOT NULL DEFAULT '',
  topics text[] NOT NULL DEFAULT '{}'::text[],
  subscription_fee numeric(10,2) NOT NULL DEFAULT 0,
  cv_url text NOT NULL DEFAULT '',
  cv_file_name text NOT NULL DEFAULT '',
  transcript_url text NOT NULL DEFAULT '',
  transcript_file_name text NOT NULL DEFAULT '',
  qualification_doc_url text NOT NULL DEFAULT '',
  qualification_doc_name text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  admin_notes text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS coach_questions (
  id text PRIMARY KEY,
  author_id text NOT NULL,
  author_name text NOT NULL DEFAULT '',
  author_photo text NOT NULL DEFAULT '',
  topic text NOT NULL DEFAULT 'General law knowledge',
  title text NOT NULL DEFAULT '',
  body text NOT NULL DEFAULT '',
  tags text[] NOT NULL DEFAULT '{}'::text[],
  image_url text NOT NULL DEFAULT '',
  repost_count integer NOT NULL DEFAULT 0,
  vote_count integer NOT NULL DEFAULT 0,
  answer_count integer NOT NULL DEFAULT 0,
  accepted_answer_id text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'answered', 'resolved')),
  is_featured_starter boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS coach_answers (
  id text PRIMARY KEY,
  question_id text NOT NULL REFERENCES coach_questions(id) ON DELETE CASCADE,
  author_id text NOT NULL,
  author_name text NOT NULL DEFAULT '',
  author_photo text NOT NULL DEFAULT '',
  author_role text NOT NULL DEFAULT 'student' CHECK (author_role IN ('student', 'tutor')),
  body text NOT NULL DEFAULT '',
  vote_count integer NOT NULL DEFAULT 0,
  is_accepted boolean NOT NULL DEFAULT false,
  parent_answer_id text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS coach_votes (
  id text PRIMARY KEY,
  user_id text NOT NULL,
  target_type text NOT NULL CHECK (target_type IN ('question', 'answer')),
  target_id text NOT NULL,
  question_id text NOT NULL DEFAULT '',
  value integer NOT NULL CHECK (value IN (-1, 1)),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, target_type, target_id)
);

CREATE TABLE IF NOT EXISTS coach_study_materials (
  id text PRIMARY KEY,
  tutor_id text NOT NULL,
  tutor_name text NOT NULL DEFAULT '',
  topic text NOT NULL DEFAULT 'General law knowledge',
  title text NOT NULL DEFAULT '',
  summary text NOT NULL DEFAULT '',
  is_subscriber_only boolean NOT NULL DEFAULT false,
  has_attachment boolean NOT NULL DEFAULT false,
  content text NOT NULL DEFAULT '',
  attachment_url text NOT NULL DEFAULT '',
  attachment_name text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS coach_subscriptions (
  id text PRIMARY KEY,
  student_id text NOT NULL,
  student_name text NOT NULL DEFAULT '',
  tutor_id text NOT NULL,
  tutor_name text NOT NULL DEFAULT '',
  amount numeric(10,2) NOT NULL DEFAULT 0,
  currency text NOT NULL DEFAULT 'USD',
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'cancelled')),
  payment_mode text NOT NULL DEFAULT 'free' CHECK (payment_mode IN ('free', 'stripe', 'escrow_test')),
  receipt_ref text NOT NULL DEFAULT '',
  signature text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (student_id, tutor_id)
);

CREATE TABLE IF NOT EXISTS coach_sessions (
  id text PRIMARY KEY,
  student_id text NOT NULL,
  student_name text NOT NULL DEFAULT '',
  student_photo text NOT NULL DEFAULT '',
  tutor_id text NOT NULL,
  tutor_name text NOT NULL DEFAULT '',
  tutor_photo text NOT NULL DEFAULT '',
  topic text NOT NULL DEFAULT '',
  question_id text NOT NULL DEFAULT '',
  question_title text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'bargaining', 'agreed', 'paid', 'completed', 'cancelled')),
  call_type text NOT NULL DEFAULT 'chat' CHECK (call_type IN ('chat', 'voice', 'video')),
  call_active boolean NOT NULL DEFAULT false,
  bargain_amount numeric(10,2) NOT NULL DEFAULT 0,
  bargain_currency text NOT NULL DEFAULT 'USD',
  bargain_proposed_by text NOT NULL DEFAULT '',
  agreed_amount numeric(10,2) NOT NULL DEFAULT 0,
  payment_status text NOT NULL DEFAULT 'unpaid' CHECK (payment_status IN ('unpaid', 'paid')),
  payment_ref text NOT NULL DEFAULT '',
  payment_mode text NOT NULL DEFAULT 'none' CHECK (payment_mode IN ('none', 'stripe', 'escrow_test')),
  student_comment text NOT NULL DEFAULT '',
  tutor_feedback text NOT NULL DEFAULT '',
  student_rating integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS coach_session_messages (
  id text PRIMARY KEY,
  session_id text NOT NULL REFERENCES coach_sessions(id) ON DELETE CASCADE,
  sender_id text NOT NULL,
  sender_name text NOT NULL DEFAULT '',
  sender_role text NOT NULL DEFAULT 'student' CHECK (sender_role IN ('student', 'tutor')),
  type text NOT NULL DEFAULT 'text',
  body text NOT NULL DEFAULT '',
  amount numeric(10,2) NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS coach_payments (
  id text PRIMARY KEY,
  session_id text NOT NULL,
  student_id text NOT NULL,
  tutor_id text NOT NULL,
  amount numeric(10,2) NOT NULL DEFAULT 0,
  currency text NOT NULL DEFAULT 'USD',
  status text NOT NULL DEFAULT 'completed',
  payment_mode text NOT NULL DEFAULT 'escrow_test' CHECK (payment_mode IN ('stripe', 'escrow_test')),
  receipt_ref text NOT NULL DEFAULT '',
  signature text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS coach_payouts (
  id text PRIMARY KEY,
  tutor_id text NOT NULL,
  tutor_name text NOT NULL DEFAULT '',
  admin_email text NOT NULL DEFAULT '',
  amount numeric(10,2) NOT NULL DEFAULT 0,
  currency text NOT NULL DEFAULT 'USD',
  progress_summary text NOT NULL DEFAULT '',
  note text NOT NULL DEFAULT '',
  payout_ref text NOT NULL DEFAULT '',
  signature text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'paid',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS coach_checkout_tokens (
  token text PRIMARY KEY,
  session_id text NOT NULL,
  student_id text NOT NULL,
  tutor_id text NOT NULL,
  amount numeric(10,2) NOT NULL,
  purpose text NOT NULL DEFAULT 'session',
  used boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL
);

CREATE INDEX IF NOT EXISTS coach_questions_created_idx
  ON coach_questions (created_at DESC, topic);
CREATE INDEX IF NOT EXISTS coach_answers_question_idx
  ON coach_answers (question_id, created_at ASC);
CREATE INDEX IF NOT EXISTS coach_votes_user_idx
  ON coach_votes (user_id);
CREATE INDEX IF NOT EXISTS coach_materials_tutor_idx
  ON coach_study_materials (tutor_id, created_at DESC);
CREATE INDEX IF NOT EXISTS coach_subscriptions_student_idx
  ON coach_subscriptions (student_id);
CREATE INDEX IF NOT EXISTS coach_sessions_participants_idx
  ON coach_sessions (student_id, tutor_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS coach_messages_session_idx
  ON coach_session_messages (session_id, created_at ASC);
CREATE INDEX IF NOT EXISTS coach_payments_user_idx
  ON coach_payments (student_id, tutor_id, created_at DESC);
CREATE INDEX IF NOT EXISTS coach_payouts_tutor_idx
  ON coach_payouts (tutor_id, created_at DESC);

COMMIT;

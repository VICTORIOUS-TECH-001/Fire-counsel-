-- 025_unified_student_social_workspace.sql — Unified Neon database for Fire Counsel:
-- ONE database and ONE Firebase UID across main Fire Counsel, Student Workspace,
-- AI Flashcards, Legal Author Studio, Fire Counsel Social, Site Pages & Footer.
--
-- Additive and idempotent. Runs cleanly on both a fresh database (after 000, 002-024)
-- and an existing production Neon database. Launches Fire Counsel Social with
-- clean real-content-only tables (no fake seeded demo users or posts).
BEGIN;

-- 1. Unified user profile fields directly on app_users (single user record in Neon).
ALTER TABLE app_users ADD COLUMN IF NOT EXISTS username varchar(100);
ALTER TABLE app_users ADD COLUMN IF NOT EXISTS headline varchar(200);
ALTER TABLE app_users ADD COLUMN IF NOT EXISTS bio text;
ALTER TABLE app_users ADD COLUMN IF NOT EXISTS avatar_url text;
ALTER TABLE app_users ADD COLUMN IF NOT EXISTS interests jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE app_users ADD COLUMN IF NOT EXISTS social_profile jsonb NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE app_users ADD COLUMN IF NOT EXISTS workspace_profile jsonb NOT NULL DEFAULT '{}'::jsonb;
CREATE INDEX IF NOT EXISTS app_users_username_idx ON app_users (lower(username)) WHERE username IS NOT NULL;

-- 2. Widen ai_learner_memory allowed keys so Victorious AI remembers learning,
--    exam, flashcard, author/writing and social context in one Neon table.
DO $$
BEGIN
  IF to_regclass('public.ai_learner_memory') IS NOT NULL THEN
    ALTER TABLE ai_learner_memory DROP CONSTRAINT IF EXISTS ai_learner_memory_key_check;
    ALTER TABLE ai_learner_memory ADD CONSTRAINT ai_learner_memory_key_check CHECK (key IN (
      'preferred_name', 'level', 'jurisdiction', 'school', 'focus_course',
      'exam_date', 'learning_style', 'struggling_topic', 'goal',
      'learning_goals', 'preferred_study_time', 'social_interests',
      'writing_style', 'exam_focus', 'weak_skill', 'flashcard_pace'
    ));
  END IF;
END $$;

-- 3. AI Flashcards & Decks (unified with review_items and learning_events by Firebase UID).
CREATE TABLE IF NOT EXISTS student_flashcard_decks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  firebase_uid text NOT NULL CHECK (char_length(firebase_uid) BETWEEN 1 AND 128),
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 200),
  topic text NOT NULL DEFAULT '',
  course_name text NOT NULL DEFAULT '',
  description text NOT NULL DEFAULT '',
  created_by_ai boolean NOT NULL DEFAULT false,
  ai_prompt text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS student_flashcard_decks_owner_idx ON student_flashcard_decks (firebase_uid, updated_at DESC);

CREATE TABLE IF NOT EXISTS student_flashcards (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  firebase_uid text NOT NULL CHECK (char_length(firebase_uid) BETWEEN 1 AND 128),
  deck_id uuid REFERENCES student_flashcard_decks(id) ON DELETE CASCADE,
  front text NOT NULL CHECK (char_length(front) BETWEEN 1 AND 1000),
  back text NOT NULL CHECK (char_length(back) BETWEEN 1 AND 4000),
  topic text NOT NULL DEFAULT '',
  course_name text NOT NULL DEFAULT '',
  source_label text NOT NULL DEFAULT '',
  citation text NOT NULL DEFAULT '',
  difficulty numeric(4,2) NOT NULL DEFAULT 5.0 CHECK (difficulty >= 1 AND difficulty <= 10),
  ease_factor numeric(4,2) NOT NULL DEFAULT 2.50 CHECK (ease_factor >= 1.30 AND ease_factor <= 3.00),
  interval_days integer NOT NULL DEFAULT 1 CHECK (interval_days >= 0),
  repetitions integer NOT NULL DEFAULT 0 CHECK (repetitions >= 0),
  lapses integer NOT NULL DEFAULT 0 CHECK (lapses >= 0),
  next_review_at timestamptz NOT NULL DEFAULT now(),
  last_reviewed_at timestamptz,
  created_by_ai boolean NOT NULL DEFAULT false,
  ai_prompt text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS student_flashcards_owner_due_idx ON student_flashcards (firebase_uid, next_review_at);
CREATE INDEX IF NOT EXISTS student_flashcards_deck_idx ON student_flashcards (deck_id);

-- 4. Student Workspace schema (same Neon database, keyed by the same Firebase UID).
CREATE SCHEMA IF NOT EXISTS student_workspace;

CREATE TABLE IF NOT EXISTS student_workspace.subjects (
  id text PRIMARY KEY,
  code text NOT NULL,
  name text NOT NULL,
  jurisdiction text NOT NULL DEFAULT 'Nigeria',
  description text NOT NULL DEFAULT '',
  is_active boolean NOT NULL DEFAULT true
);

CREATE TABLE IF NOT EXISTS student_workspace.knowledge_sources (
  id text PRIMARY KEY,
  subject_id text NOT NULL REFERENCES student_workspace.subjects(id) ON DELETE CASCADE,
  parent_id text,
  source_type text NOT NULL,
  title text NOT NULL,
  citation text,
  court text,
  year integer,
  jurisdiction text NOT NULL DEFAULT 'Nigeria',
  content_full text NOT NULL,
  content_summary text NOT NULL,
  coverage_completeness text NOT NULL DEFAULT 'full',
  verification_status text NOT NULL DEFAULT 'verified',
  visibility text NOT NULL DEFAULT 'public',
  owner_id text,
  keywords text[] NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS sw_sources_owner_idx ON student_workspace.knowledge_sources (owner_id, created_at DESC);

CREATE TABLE IF NOT EXISTS student_workspace.shared_materials_direct (
  id text PRIMARY KEY,
  source_id text NOT NULL REFERENCES student_workspace.knowledge_sources(id) ON DELETE CASCADE,
  owner_id text NOT NULL,
  recipient_user_id text NOT NULL,
  permission text NOT NULL DEFAULT 'read',
  note text,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS sw_shares_recipient_idx ON student_workspace.shared_materials_direct (recipient_user_id);

CREATE TABLE IF NOT EXISTS student_workspace.exams (
  id text PRIMARY KEY,
  owner_id text NOT NULL,
  title text NOT NULL,
  subject_id text NOT NULL REFERENCES student_workspace.subjects(id),
  academic_level text NOT NULL DEFAULT '200 Level',
  jurisdiction text NOT NULL DEFAULT 'Nigeria',
  description text NOT NULL DEFAULT '',
  instructions text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'draft',
  duration_minutes integer NOT NULL,
  total_marks numeric(8,2) NOT NULL,
  pass_mark numeric(8,2) NOT NULL DEFAULT 50,
  difficulty text NOT NULL DEFAULT 'mixed',
  question_formats jsonb NOT NULL DEFAULT '["essay","problem"]'::jsonb,
  marking_mode text NOT NULL DEFAULT 'database',
  custom_rubric_text text,
  custom_rubric_filename text,
  ai_provider_preference text NOT NULL DEFAULT 'firecounsel',
  allow_hints boolean NOT NULL DEFAULT false,
  randomize_questions boolean NOT NULL DEFAULT false,
  free_navigation boolean NOT NULL DEFAULT true,
  scheduled_start timestamptz,
  availability_end timestamptz,
  frozen_snapshot jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS sw_exams_owner_idx ON student_workspace.exams (owner_id, created_at DESC);

CREATE TABLE IF NOT EXISTS student_workspace.exam_source_selections (
  id text PRIMARY KEY,
  exam_id text NOT NULL REFERENCES student_workspace.exams(id) ON DELETE CASCADE,
  source_id text NOT NULL,
  source_type text NOT NULL,
  label text NOT NULL,
  assessment_focus text,
  content_hash text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS sw_selections_exam_idx ON student_workspace.exam_source_selections (exam_id);

CREATE TABLE IF NOT EXISTS student_workspace.exam_questions (
  id text PRIMARY KEY,
  exam_id text NOT NULL REFERENCES student_workspace.exams(id) ON DELETE CASCADE,
  question_order integer NOT NULL,
  question_type text NOT NULL,
  question_text text NOT NULL,
  marks numeric(8,2) NOT NULL,
  expected_outcomes jsonb NOT NULL DEFAULT '[]'::jsonb,
  source_references jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS sw_questions_exam_idx ON student_workspace.exam_questions (exam_id, question_order);

CREATE TABLE IF NOT EXISTS student_workspace.exam_rubrics (
  id text PRIMARY KEY,
  exam_id text NOT NULL REFERENCES student_workspace.exams(id) ON DELETE CASCADE,
  question_id text NOT NULL REFERENCES student_workspace.exam_questions(id) ON DELETE CASCADE,
  version integer NOT NULL DEFAULT 1,
  rubric_json jsonb NOT NULL,
  source_references jsonb NOT NULL DEFAULT '[]'::jsonb,
  status text NOT NULL DEFAULT 'draft',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS sw_rubrics_exam_idx ON student_workspace.exam_rubrics (exam_id);

CREATE TABLE IF NOT EXISTS student_workspace.exam_attempts (
  id text PRIMARY KEY,
  exam_id text NOT NULL REFERENCES student_workspace.exams(id) ON DELETE CASCADE,
  student_id text NOT NULL,
  status text NOT NULL DEFAULT 'not_started',
  started_at timestamptz,
  deadline_at timestamptz,
  submitted_at timestamptz,
  submitted_snapshot jsonb,
  total_awarded_marks numeric(8,2),
  percentage numeric(5,2),
  grade_label text,
  passed boolean,
  grading_error text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS sw_attempts_student_idx ON student_workspace.exam_attempts (student_id, created_at DESC);

CREATE TABLE IF NOT EXISTS student_workspace.exam_answers (
  id text PRIMARY KEY,
  attempt_id text NOT NULL REFERENCES student_workspace.exam_attempts(id) ON DELETE CASCADE,
  question_id text NOT NULL REFERENCES student_workspace.exam_questions(id) ON DELETE CASCADE,
  answer_text text NOT NULL DEFAULT '',
  flagged_for_review boolean NOT NULL DEFAULT false,
  answer_revision integer NOT NULL DEFAULT 1,
  saved_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (attempt_id, question_id)
);

CREATE TABLE IF NOT EXISTS student_workspace.exam_answer_files (
  id text PRIMARY KEY,
  attempt_id text NOT NULL REFERENCES student_workspace.exam_attempts(id) ON DELETE CASCADE,
  question_id text NOT NULL REFERENCES student_workspace.exam_questions(id) ON DELETE CASCADE,
  filename text NOT NULL,
  mime_type text NOT NULL,
  size_bytes integer NOT NULL,
  data_url text NOT NULL,
  transcription_text text,
  transcription_confidence numeric(5,2),
  low_confidence_flagged boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS sw_answer_files_attempt_idx ON student_workspace.exam_answer_files (attempt_id);

CREATE TABLE IF NOT EXISTS student_workspace.exam_grading_jobs (
  id text PRIMARY KEY,
  attempt_id text NOT NULL REFERENCES student_workspace.exam_attempts(id) ON DELETE CASCADE,
  idempotency_key text NOT NULL UNIQUE,
  status text NOT NULL DEFAULT 'queued',
  attempts_count integer NOT NULL DEFAULT 0,
  last_error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS student_workspace.exam_grading_results (
  id text PRIMARY KEY,
  attempt_id text NOT NULL REFERENCES student_workspace.exam_attempts(id) ON DELETE CASCADE,
  question_id text NOT NULL REFERENCES student_workspace.exam_questions(id) ON DELETE CASCADE,
  awarded_marks numeric(8,2) NOT NULL,
  maximum_marks numeric(8,2) NOT NULL,
  feedback_json jsonb NOT NULL,
  confidence numeric(5,2) NOT NULL,
  review_required boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS sw_results_attempt_idx ON student_workspace.exam_grading_results (attempt_id);

CREATE TABLE IF NOT EXISTS student_workspace.reading_groups (
  id text PRIMARY KEY,
  owner_id text NOT NULL,
  name text NOT NULL,
  description text NOT NULL DEFAULT '',
  subject_id text,
  topics jsonb NOT NULL DEFAULT '[]'::jsonb,
  institution text NOT NULL DEFAULT '',
  academic_level text NOT NULL DEFAULT '',
  privacy text NOT NULL DEFAULT 'private',
  join_policy text NOT NULL DEFAULT 'invitation_only',
  rules text NOT NULL DEFAULT '',
  cover_image text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS student_workspace.reading_group_members (
  group_id text NOT NULL REFERENCES student_workspace.reading_groups(id) ON DELETE CASCADE,
  user_id text NOT NULL,
  role text NOT NULL DEFAULT 'member',
  muted boolean NOT NULL DEFAULT false,
  joined_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (group_id, user_id)
);
CREATE INDEX IF NOT EXISTS sw_members_user_idx ON student_workspace.reading_group_members (user_id);

CREATE TABLE IF NOT EXISTS student_workspace.reading_group_invitations (
  id text PRIMARY KEY,
  group_id text NOT NULL REFERENCES student_workspace.reading_groups(id) ON DELETE CASCADE,
  invited_by text NOT NULL,
  invitee_email text,
  invitee_user_id text,
  token text NOT NULL UNIQUE,
  max_uses integer NOT NULL DEFAULT 10,
  uses_count integer NOT NULL DEFAULT 0,
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS student_workspace.reading_group_join_requests (
  id text PRIMARY KEY,
  group_id text NOT NULL REFERENCES student_workspace.reading_groups(id) ON DELETE CASCADE,
  user_id text NOT NULL,
  message text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'pending',
  reviewed_by text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS student_workspace.reading_group_posts (
  id text PRIMARY KEY,
  group_id text NOT NULL REFERENCES student_workspace.reading_groups(id) ON DELETE CASCADE,
  author_id text NOT NULL,
  title text NOT NULL,
  body text NOT NULL,
  pinned boolean NOT NULL DEFAULT false,
  source_id text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS student_workspace.reading_group_post_replies (
  id text PRIMARY KEY,
  post_id text NOT NULL REFERENCES student_workspace.reading_group_posts(id) ON DELETE CASCADE,
  author_id text NOT NULL,
  body text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS student_workspace.reading_group_chat_files (
  id text PRIMARY KEY,
  group_id text NOT NULL REFERENCES student_workspace.reading_groups(id) ON DELETE CASCADE,
  uploaded_by text NOT NULL,
  filename text NOT NULL,
  mime_type text NOT NULL,
  size_bytes integer NOT NULL CHECK (size_bytes > 0 AND size_bytes <= 10485760),
  file_data bytea NOT NULL,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_group_chat_files_group_exp ON student_workspace.reading_group_chat_files (group_id, expires_at);

CREATE TABLE IF NOT EXISTS student_workspace.reading_group_messages (
  id text PRIMARY KEY,
  group_id text NOT NULL REFERENCES student_workspace.reading_groups(id) ON DELETE CASCADE,
  sender_id text NOT NULL,
  body text NOT NULL,
  reply_to_id text,
  attachment_source_id text,
  attachment_file_id text,
  attachment_file_name text,
  attachment_file_mime_type text,
  attachment_file_size_bytes integer,
  attachment_file_expires_at timestamptz,
  is_ai_assistant boolean NOT NULL DEFAULT false,
  edited_at timestamptz,
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS sw_messages_group_idx ON student_workspace.reading_group_messages (group_id, created_at DESC);

CREATE TABLE IF NOT EXISTS student_workspace.reading_group_shared_materials (
  id text PRIMARY KEY,
  group_id text NOT NULL REFERENCES student_workspace.reading_groups(id) ON DELETE CASCADE,
  source_id text NOT NULL REFERENCES student_workspace.knowledge_sources(id) ON DELETE CASCADE,
  shared_by text NOT NULL,
  description text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS student_workspace.reading_group_topics (
  id text PRIMARY KEY,
  group_id text NOT NULL REFERENCES student_workspace.reading_groups(id) ON DELETE CASCADE,
  title text NOT NULL,
  target_date timestamptz,
  completed_by_users jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS student_workspace.reading_group_events (
  id text PRIMARY KEY,
  group_id text NOT NULL REFERENCES student_workspace.reading_groups(id) ON DELETE CASCADE,
  title text NOT NULL,
  description text NOT NULL DEFAULT '',
  event_type text NOT NULL DEFAULT 'reading_session',
  starts_at timestamptz NOT NULL,
  exam_id text,
  created_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS student_workspace.reading_group_reports (
  id text PRIMARY KEY,
  group_id text NOT NULL REFERENCES student_workspace.reading_groups(id) ON DELETE CASCADE,
  reporter_id text NOT NULL,
  target_type text NOT NULL,
  target_id text NOT NULL,
  reason text NOT NULL,
  status text NOT NULL DEFAULT 'open',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS student_workspace.notifications (
  id text PRIMARY KEY,
  user_id text NOT NULL,
  type text NOT NULL,
  title text NOT NULL,
  body text NOT NULL,
  target_type text,
  target_id text,
  read_at timestamptz,
  idempotency_key text UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS sw_notifications_user_idx ON student_workspace.notifications (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS student_workspace.notification_preferences (
  user_id text PRIMARY KEY,
  email_enabled boolean NOT NULL DEFAULT true,
  exam_reminders boolean NOT NULL DEFAULT true,
  results_ready boolean NOT NULL DEFAULT true,
  group_chat_mode text NOT NULL DEFAULT 'digest',
  group_discussions boolean NOT NULL DEFAULT true,
  shared_materials boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS student_workspace.study_tasks (
  id text PRIMARY KEY,
  user_id text NOT NULL,
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 300),
  due_on date,
  done_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS sw_tasks_user_idx ON student_workspace.study_tasks (user_id, due_on);

-- AI Legal Author / Writing Studio drafts (essays, case briefs, IRAC answers,
-- legal notes, moot arguments, publication drafts — created with Victorious AI).
CREATE TABLE IF NOT EXISTS student_workspace.legal_author_drafts (
  id text PRIMARY KEY,
  owner_id text NOT NULL,
  doc_type text NOT NULL DEFAULT 'case_brief',
  author_style text NOT NULL DEFAULT 'Nigerian Law Academic',
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 240),
  course_name text NOT NULL DEFAULT '',
  topic text NOT NULL DEFAULT '',
  citations jsonb NOT NULL DEFAULT '[]'::jsonb,
  content text NOT NULL DEFAULT '',
  ai_prompt text,
  ai_assisted boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS sw_author_drafts_owner_idx ON student_workspace.legal_author_drafts (owner_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS student_workspace.workspace_config (
  id text PRIMARY KEY DEFAULT 'global',
  version integer NOT NULL DEFAULT 1,
  draft_config jsonb NOT NULL DEFAULT '{}'::jsonb,
  published_config jsonb NOT NULL DEFAULT '{}'::jsonb,
  published_at timestamptz,
  updated_by text,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Seed real law subjects ready for Nigerian law students.
INSERT INTO student_workspace.subjects (id, code, name, jurisdiction, description) VALUES
  ('law-library','LIB','Fire Counsel Law Library','Nigeria','Cases, statutes and study materials from the Fire Counsel legal library.'),
  ('contract-law','LAW 201','Contract Law','Nigeria','Formation of contracts, offer and acceptance, consideration, intention to create legal relations, capacity, terms, vitiating factors, and remedies.'),
  ('constitutional-law','LAW 203','Constitutional Law','Nigeria','Supremacy of the Constitution, federalism, separation of powers, rule of law, and fundamental rights under Chapter IV of the 1999 Constitution.'),
  ('criminal-law','LAW 205','Criminal Law','Nigeria','Elements of criminal liability (actus reus and mens rea), Criminal Code and Penal Code principles, parties to offences, and general defences.'),
  ('tort-law','LAW 202','Law of Tort','Nigeria','Negligence, duty of care, defamation, trespass, nuisance, and general principles of civil liability.'),
  ('land-law','LAW 204','Nigerian Land Law','Nigeria','Land tenure under the Land Use Act 1978, interests in land, deeds, mortgages, and conveyancing.'),
  ('commercial-law','LAW 301','Commercial Law','Nigeria','Sale of goods, agency, partnership, bills of exchange, and commercial transactions in Nigeria.'),
  ('evidence-law','LAW 401','Law of Evidence','Nigeria','Relevance and admissibility, burden and standard of proof, documentary and electronically generated evidence under the Evidence Act 2011.'),
  ('jurisprudence','LAW 206','Jurisprudence and Legal Theory','Nigeria','Schools of legal thought, sources of law, justice, rights, and judicial reasoning.')
ON CONFLICT (id) DO NOTHING;

-- 5. Fire Counsel Social schema (SAME Neon database, clean real-student launch only).
CREATE SCHEMA IF NOT EXISTS fc_social;

CREATE TABLE IF NOT EXISTS fc_social.profiles (
  firebase_uid text PRIMARY KEY,
  username text NOT NULL,
  display_name text NOT NULL,
  headline text NOT NULL DEFAULT '',
  bio text NOT NULL DEFAULT '',
  institution text NOT NULL DEFAULT '',
  academic_level text NOT NULL DEFAULT '',
  avatar_url text,
  role text NOT NULL DEFAULT 'student',
  interests jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS fc_social_profiles_username_idx ON fc_social.profiles (lower(username));

CREATE TABLE IF NOT EXISTS fc_social.posts           (id text PRIMARY KEY, data jsonb NOT NULL, updated_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS fc_social.comments        (id text PRIMARY KEY, data jsonb NOT NULL, updated_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS fc_social.follows         (id text PRIMARY KEY, data jsonb NOT NULL, updated_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS fc_social.friend_requests (id text PRIMARY KEY, data jsonb NOT NULL, updated_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS fc_social.friendships     (id text PRIMARY KEY, data jsonb NOT NULL, updated_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS fc_social.blocks          (id text PRIMARY KEY, data jsonb NOT NULL, updated_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS fc_social.bookmarks       (id text PRIMARY KEY, data jsonb NOT NULL, updated_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS fc_social."groups"        (id text PRIMARY KEY, data jsonb NOT NULL, updated_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS fc_social.events          (id text PRIMARY KEY, data jsonb NOT NULL, updated_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS fc_social.stories         (id text PRIMARY KEY, data jsonb NOT NULL, updated_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS fc_social.conversations   (id text PRIMARY KEY, data jsonb NOT NULL, updated_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS fc_social.messages        (id text PRIMARY KEY, data jsonb NOT NULL, updated_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS fc_social.notifications   (id text PRIMARY KEY, data jsonb NOT NULL, updated_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS fc_social.reports         (id text PRIMARY KEY, data jsonb NOT NULL, updated_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS fc_social.settings        (key text PRIMARY KEY, data jsonb NOT NULL, updated_at timestamptz NOT NULL DEFAULT now());

CREATE INDEX IF NOT EXISTS fc_social_posts_author_idx   ON fc_social.posts ((data->>'authorId'));
CREATE INDEX IF NOT EXISTS fc_social_posts_type_idx     ON fc_social.posts ((data->>'type'));
CREATE INDEX IF NOT EXISTS fc_social_posts_status_idx   ON fc_social.posts ((data->>'status'));
CREATE INDEX IF NOT EXISTS fc_social_posts_created_idx  ON fc_social.posts ((data->>'createdAt'));
CREATE INDEX IF NOT EXISTS fc_social_comments_post_idx  ON fc_social.comments ((data->>'postId'));
CREATE INDEX IF NOT EXISTS fc_social_notif_user_idx     ON fc_social.notifications ((data->>'userId'));
CREATE INDEX IF NOT EXISTS fc_social_msgs_conv_idx      ON fc_social.messages ((data->>'conversationId'));
CREATE INDEX IF NOT EXISTS fc_social_reports_status_idx ON fc_social.reports ((data->>'status'));

-- 6. Editable Site Pages & Shared Footer (admin edits update EVERY page of the site).
CREATE TABLE IF NOT EXISTS site_pages (
  page_key text PRIMARY KEY CHECK (char_length(page_key) BETWEEN 2 AND 64),
  title text NOT NULL,
  subtitle text NOT NULL DEFAULT '',
  hero_heading text NOT NULL DEFAULT '',
  hero_body text NOT NULL DEFAULT '',
  sections jsonb NOT NULL DEFAULT '{}'::jsonb,
  is_published boolean NOT NULL DEFAULT true,
  updated_by text,
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO site_pages (page_key, title, subtitle, hero_heading, hero_body, sections) VALUES
  ('home', 'Home', 'FIRE COUNSEL Ai — Ignite your legal intelligence', 'Fire Counsel Ai', 'Master the law with Victorious Tech AI, your student workspace, legal library, and Fire Counsel Social.', '{"eyebrow":"FIRE COUNSEL Ai"}'::jsonb),
  ('about', 'About', 'About FIRE COUNSEL Ai', 'Built for law students, powered by Victorious AI.', 'Fire Counsel Ai brings AI legal study, examinations, library, student workspace and Fire Counsel Social together in one platform.', '{"mission":"Empower every law student to study with clarity, integrity, and confidence."}'::jsonb),
  ('features', 'Features', 'Features of FIRE COUNSEL Ai', 'Everything you need to master law in one place.', 'Explore Fire Counsel Ai chat, AI Examiner, Legal Library, Student Workspace, Flashcards, Legal Author Studio, and Fire Counsel Social.', '{"highlights":["Victorious AI Tutor","AI Examiner & Marking Centre","Student Workspace & Dashboard","AI Flashcards & Legal Author Studio","Fire Counsel Social & Study Circles","Legal Library & Publications"]}'::jsonb),
  ('ai', 'Fire Counsel Ai', 'AI Legal Study Companion', 'Fire Counsel Ai — Legal Study Studio', 'Grounded legal study assistant powered by Victorious Tech AI with personal Neon memory that remembers your courses, level, and study progress.', '{"cta":"Start studying"}'::jsonb),
  ('examiner', 'AI Examiner', 'Timed Law Theory Examinations', 'Fire Counsel Ai Examiner', 'Practise timed legal theory examinations and receive detailed rubric-based marking and feedback powered by Victorious AI.', '{"cta":"Open Examiner"}'::jsonb),
  ('library', 'Legal Library', 'Fire Counsel Legal Library', 'Your private & shared legal reading room.', 'Read cases, statutes, lecture notes and PDFs with built-in AI study tools and audio reading.', '{"cta":"Open Library"}'::jsonb),
  ('student_workspace', 'Student Workspace', 'Fire Counsel Student Dashboard', 'Your Fire Counsel Student Workspace', 'Create grounded practice exams, generate AI flashcards, draft legal notes in Author Studio, join reading groups, and connect on Fire Counsel Social.', '{"cta":"Open Student Workspace"}'::jsonb),
  ('social', 'Fire Counsel Social', 'Fire Counsel Social — Law Students Community', 'Fire Counsel Social', 'Connect with real law students across Nigerian universities. Share legal insights, join Study Circles, read announcements, and write with Victorious AI.', '{"cta":"Join Fire Counsel Social"}'::jsonb),
  ('auth', 'Sign In', 'Sign in to FIRE COUNSEL Ai', 'Welcome to FIRE COUNSEL Ai', 'Sign in once with Google to access your Student Dashboard, Fire Counsel Ai, Legal Library, and Fire Counsel Social.', '{"cta":"Continue with Google"}'::jsonb),
  ('complete_profile', 'Student Profile', 'Complete your FIRE COUNSEL Ai student profile', 'Complete your student profile', 'Your student profile lives in one unified Fire Counsel account across learning, exams, flashcards, and Fire Counsel Social.', '{"cta":"Save profile"}'::jsonb),
  ('footer_shared', 'Shared Site Footer', 'One shared footer across every Fire Counsel page', 'FIRE COUNSEL Ai', 'Ignite your legal intelligence', '{"summary":"A focused legal-learning space for clearer study, stronger recall and confident practice.","columns":[{"title":"Learn","items":[{"label":"Student Workspace","href":"./student-workspace"},{"label":"Fire Counsel Ai","href":"./ai.html"},{"label":"AI Examiner","href":"./examiner.html"},{"label":"Legal Library","href":"./library.html"}]},{"title":"Community & Read","items":[{"label":"Fire Counsel Social","href":"./social.html"},{"label":"Publications","href":"./publications"},{"label":"About","href":"./about.html"},{"label":"Features","href":"./features.html"}]},{"title":"Account","items":[{"label":"Student Portal","href":"./auth.html"},{"label":"Student Profile","href":"./complete-profile.html"}]}],"disclaimer":"FIRE COUNSEL Ai is a study aid, not a law firm or a substitute for legal advice. Verify legal materials against their authoritative sources.","copyright":"© 2026 FIRE COUNSEL Ai · powered by Victorious Tech Institute. All rights reserved."}'::jsonb)
ON CONFLICT (page_key) DO NOTHING;

INSERT INTO schema_migrations (name) VALUES ('025_unified_student_social_workspace') ON CONFLICT (name) DO NOTHING;

COMMIT;

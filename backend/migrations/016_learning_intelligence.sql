-- FIRE COUNSEL Ai LEARNING INTELLIGENCE ENGINE (additive, idempotent).
--
-- Private learner evidence and shared legal knowledge are deliberately separate:
--   * learning_* / topic_mastery / skill_mastery / misconceptions / review_* /
--     learning_recommendations are owned by one Firebase UID and are never
--     returned to another student.
--   * legal_authorities is shared, but only through the administrator-approved
--     candidate queue. A student cannot publish into it directly.
--
-- The existing student profile, ai_conversations / ai_messages, exams and
-- ai_learner_memory tables remain authoritative. No duplicate account or
-- conversation store is created here.
BEGIN;

-- ---------------------------------------------------------------- sessions
CREATE TABLE IF NOT EXISTS learning_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  firebase_uid text NOT NULL CHECK (char_length(firebase_uid) BETWEEN 1 AND 128),
  conversation_id uuid REFERENCES ai_conversations(id) ON DELETE SET NULL,
  course_id text,
  course_name text NOT NULL DEFAULT '',
  topic text NOT NULL DEFAULT '',
  summary text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'completed')),
  event_count integer NOT NULL DEFAULT 0 CHECK (event_count >= 0),
  started_at timestamptz NOT NULL DEFAULT NOW(),
  last_activity_at timestamptz NOT NULL DEFAULT NOW(),
  ended_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT NOW(),
  updated_at timestamptz NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS learning_sessions_conversation
  ON learning_sessions (firebase_uid, conversation_id)
  WHERE conversation_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS learning_sessions_owner_time
  ON learning_sessions (firebase_uid, last_activity_at DESC);

-- ---------------------------------------------------------------- events
CREATE TABLE IF NOT EXISTS learning_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  firebase_uid text NOT NULL CHECK (char_length(firebase_uid) BETWEEN 1 AND 128),
  session_id uuid REFERENCES learning_sessions(id) ON DELETE SET NULL,
  event_key text NOT NULL CHECK (char_length(event_key) BETWEEN 3 AND 240),
  event_type text NOT NULL CHECK (event_type IN (
    'exam', 'quiz', 'tutor_answer', 'tutor_exchange', 'flashcard',
    'revision', 'study_session', 'authority_mention'
  )),
  source_type text NOT NULL DEFAULT '' CHECK (char_length(source_type) <= 40),
  source_id text NOT NULL DEFAULT '' CHECK (char_length(source_id) <= 200),
  course_id text,
  course_name text NOT NULL DEFAULT '',
  topic text NOT NULL DEFAULT '',
  subtopic text NOT NULL DEFAULT '',
  question text NOT NULL DEFAULT '',
  answer text NOT NULL DEFAULT '',
  score numeric(10,2),
  max_score numeric(10,2),
  percentage numeric(6,2) CHECK (percentage IS NULL OR (percentage >= 0 AND percentage <= 100)),
  skills jsonb NOT NULL DEFAULT '{}'::jsonb,
  evidence jsonb NOT NULL DEFAULT '{}'::jsonb,
  evidence_status text NOT NULL DEFAULT 'assessed' CHECK (evidence_status IN ('assessed', 'unassessed', 'rejected')),
  occurred_at timestamptz NOT NULL DEFAULT NOW(),
  created_at timestamptz NOT NULL DEFAULT NOW(),
  UNIQUE (event_key)
);
CREATE INDEX IF NOT EXISTS learning_events_owner_time
  ON learning_events (firebase_uid, occurred_at DESC);
CREATE INDEX IF NOT EXISTS learning_events_owner_topic
  ON learning_events (firebase_uid, topic, occurred_at DESC);
CREATE INDEX IF NOT EXISTS learning_events_owner_type
  ON learning_events (firebase_uid, event_type, occurred_at DESC);

-- ---------------------------------------------------------------- mastery
CREATE TABLE IF NOT EXISTS topic_mastery (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  firebase_uid text NOT NULL CHECK (char_length(firebase_uid) BETWEEN 1 AND 128),
  scope_key text NOT NULL CHECK (char_length(scope_key) BETWEEN 1 AND 300),
  course_id text,
  course_name text NOT NULL DEFAULT '',
  topic text NOT NULL,
  topic_key text NOT NULL,
  raw_score numeric(6,2) NOT NULL DEFAULT 0 CHECK (raw_score >= 0 AND raw_score <= 100),
  score numeric(6,2) NOT NULL DEFAULT 0 CHECK (score >= 0 AND score <= 100),
  confidence numeric(4,3) NOT NULL DEFAULT 0.25 CHECK (confidence >= 0 AND confidence <= 1),
  sample_count integer NOT NULL DEFAULT 0 CHECK (sample_count >= 0),
  evidence_weight numeric(8,3) NOT NULL DEFAULT 0 CHECK (evidence_weight >= 0),
  level text NOT NULL DEFAULT 'not_established',
  last_evidence_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT NOW(),
  updated_at timestamptz NOT NULL DEFAULT NOW(),
  UNIQUE (firebase_uid, scope_key)
);
CREATE INDEX IF NOT EXISTS topic_mastery_owner_score
  ON topic_mastery (firebase_uid, score, last_evidence_at DESC);

CREATE TABLE IF NOT EXISTS skill_mastery (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  firebase_uid text NOT NULL CHECK (char_length(firebase_uid) BETWEEN 1 AND 128),
  scope_key text NOT NULL CHECK (char_length(scope_key) BETWEEN 1 AND 300),
  course_id text,
  topic text NOT NULL DEFAULT '',
  skill text NOT NULL CHECK (skill IN ('recall', 'understanding', 'application', 'analysis', 'authority', 'retention', 'writing')),
  raw_score numeric(6,2) NOT NULL DEFAULT 0 CHECK (raw_score >= 0 AND raw_score <= 100),
  score numeric(6,2) NOT NULL DEFAULT 0 CHECK (score >= 0 AND score <= 100),
  confidence numeric(4,3) NOT NULL DEFAULT 0.25 CHECK (confidence >= 0 AND confidence <= 1),
  sample_count integer NOT NULL DEFAULT 0 CHECK (sample_count >= 0),
  last_evidence_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT NOW(),
  updated_at timestamptz NOT NULL DEFAULT NOW(),
  UNIQUE (firebase_uid, scope_key)
);
CREATE INDEX IF NOT EXISTS skill_mastery_owner_skill
  ON skill_mastery (firebase_uid, skill, score);

-- ---------------------------------------------------------------- misconceptions
-- A private misconception record. It is never included in shared knowledge.
CREATE TABLE IF NOT EXISTS misconceptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_uid text NOT NULL CHECK (char_length(owner_uid) BETWEEN 1 AND 128),
  code text NOT NULL CHECK (char_length(code) BETWEEN 3 AND 120),
  topic text NOT NULL DEFAULT '',
  description text NOT NULL,
  incorrect_reasoning text NOT NULL DEFAULT '',
  correction text NOT NULL DEFAULT '',
  authority text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'improving', 'resolved')),
  occurrences integer NOT NULL DEFAULT 1 CHECK (occurrences >= 1),
  first_seen timestamptz NOT NULL DEFAULT NOW(),
  last_seen timestamptz NOT NULL DEFAULT NOW(),
  correction_attempts integer NOT NULL DEFAULT 0 CHECK (correction_attempts >= 0),
  recovered_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT NOW(),
  updated_at timestamptz NOT NULL DEFAULT NOW(),
  UNIQUE (owner_uid, code)
);
CREATE INDEX IF NOT EXISTS misconceptions_owner_status
  ON misconceptions (owner_uid, status, last_seen DESC);

CREATE TABLE IF NOT EXISTS learner_misconceptions (
  learner_uid text NOT NULL CHECK (char_length(learner_uid) BETWEEN 1 AND 128),
  misconception_id uuid NOT NULL REFERENCES misconceptions(id) ON DELETE CASCADE,
  occurrences integer NOT NULL DEFAULT 1 CHECK (occurrences >= 1),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'improving', 'resolved')),
  first_seen timestamptz NOT NULL DEFAULT NOW(),
  last_seen timestamptz NOT NULL DEFAULT NOW(),
  correction_attempts integer NOT NULL DEFAULT 0 CHECK (correction_attempts >= 0),
  recovered_at timestamptz,
  evidence jsonb NOT NULL DEFAULT '{}'::jsonb,
  PRIMARY KEY (learner_uid, misconception_id)
);

-- ---------------------------------------------------------------- reviews
CREATE TABLE IF NOT EXISTS review_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  firebase_uid text NOT NULL CHECK (char_length(firebase_uid) BETWEEN 1 AND 128),
  item_key text NOT NULL CHECK (char_length(item_key) BETWEEN 3 AND 240),
  course_id text,
  topic text NOT NULL DEFAULT '',
  skill text NOT NULL DEFAULT '',
  prompt text NOT NULL DEFAULT '',
  answer text NOT NULL DEFAULT '',
  source_event_id uuid REFERENCES learning_events(id) ON DELETE SET NULL,
  state text NOT NULL DEFAULT 'new' CHECK (state IN ('new', 'learning', 'review', 'relearning', 'suspended')),
  stability numeric(8,3) NOT NULL DEFAULT 1 CHECK (stability > 0),
  difficulty numeric(4,2) NOT NULL DEFAULT 5 CHECK (difficulty >= 1 AND difficulty <= 10),
  reps integer NOT NULL DEFAULT 0 CHECK (reps >= 0),
  lapses integer NOT NULL DEFAULT 0 CHECK (lapses >= 0),
  due_at timestamptz NOT NULL DEFAULT NOW(),
  last_reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT NOW(),
  updated_at timestamptz NOT NULL DEFAULT NOW(),
  UNIQUE (firebase_uid, item_key)
);
CREATE INDEX IF NOT EXISTS review_items_due
  ON review_items (firebase_uid, due_at);

CREATE TABLE IF NOT EXISTS review_schedule (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  item_id uuid NOT NULL REFERENCES review_items(id) ON DELETE CASCADE,
  firebase_uid text NOT NULL CHECK (char_length(firebase_uid) BETWEEN 1 AND 128),
  rating text NOT NULL CHECK (rating IN ('again', 'hard', 'good', 'easy')),
  reviewed_at timestamptz NOT NULL DEFAULT NOW(),
  next_due_at timestamptz NOT NULL,
  interval_days numeric(8,3) NOT NULL CHECK (interval_days >= 0),
  stability numeric(8,3) NOT NULL,
  difficulty numeric(4,2) NOT NULL
);
CREATE INDEX IF NOT EXISTS review_schedule_owner_time
  ON review_schedule (firebase_uid, reviewed_at DESC);

-- ---------------------------------------------------------------- recommendations
CREATE TABLE IF NOT EXISTS learning_recommendations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  firebase_uid text NOT NULL CHECK (char_length(firebase_uid) BETWEEN 1 AND 128),
  recommendation_key text NOT NULL CHECK (char_length(recommendation_key) BETWEEN 3 AND 240),
  kind text NOT NULL CHECK (kind IN ('review', 'reteach', 'practice', 'diagnostic', 'stretch', 'authority')),
  course_id text,
  topic text NOT NULL DEFAULT '',
  title text NOT NULL,
  reason text NOT NULL DEFAULT '',
  priority integer NOT NULL DEFAULT 50 CHECK (priority >= 0 AND priority <= 100),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'done', 'dismissed')),
  due_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT NOW(),
  completed_at timestamptz,
  UNIQUE (firebase_uid, recommendation_key)
);
CREATE INDEX IF NOT EXISTS learning_recommendations_owner_status
  ON learning_recommendations (firebase_uid, status, priority DESC);

-- ---------------------------------------------------------------- shared authorities
CREATE TABLE IF NOT EXISTS legal_authorities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  canonical_key text NOT NULL UNIQUE CHECK (char_length(canonical_key) BETWEEN 3 AND 300),
  case_name text NOT NULL,
  canonical_name text NOT NULL,
  alternative_names jsonb NOT NULL DEFAULT '[]'::jsonb,
  citation text NOT NULL DEFAULT '',
  court text NOT NULL DEFAULT '',
  jurisdiction text NOT NULL DEFAULT 'Nigeria',
  decision_year integer,
  legal_topic text NOT NULL DEFAULT '',
  legal_principle text NOT NULL DEFAULT '',
  ratio text NOT NULL DEFAULT '',
  statutory_references jsonb NOT NULL DEFAULT '[]'::jsonb,
  source_references jsonb NOT NULL DEFAULT '[]'::jsonb,
  verification_status text NOT NULL DEFAULT 'requires_review' CHECK (verification_status IN (
    'verified', 'verified_with_corrections', 'partially_verified', 'conflicting',
    'unverified', 'rejected', 'requires_review'
  )),
  verification_method text NOT NULL DEFAULT 'administrator_review',
  verified_by text,
  verified_at timestamptz,
  last_reviewed_at timestamptz,
  version integer NOT NULL DEFAULT 1 CHECK (version >= 1),
  created_at timestamptz NOT NULL DEFAULT NOW(),
  updated_at timestamptz NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS legal_authorities_topic
  ON legal_authorities (legal_topic, canonical_name);
CREATE INDEX IF NOT EXISTS legal_authorities_verified
  ON legal_authorities (verification_status, updated_at DESC);

CREATE TABLE IF NOT EXISTS legal_authority_sources (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  authority_id uuid NOT NULL REFERENCES legal_authorities(id) ON DELETE CASCADE,
  source_type text NOT NULL CHECK (source_type IN ('case_report', 'statute', 'textbook', 'court_record', 'official_website', 'other')),
  title text NOT NULL,
  citation text NOT NULL DEFAULT '',
  url text NOT NULL DEFAULT '',
  locator text NOT NULL DEFAULT '',
  quote text NOT NULL DEFAULT '',
  verified boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS legal_authority_sources_authority
  ON legal_authority_sources (authority_id);

CREATE TABLE IF NOT EXISTS legal_authority_candidates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  firebase_uid text NOT NULL CHECK (char_length(firebase_uid) BETWEEN 1 AND 128),
  source_type text NOT NULL DEFAULT 'student' CHECK (source_type IN ('student', 'admin', 'import')),
  source_id text NOT NULL DEFAULT '',
  supplied_case_name text NOT NULL,
  supplied_citation text NOT NULL DEFAULT '',
  supplied_principle text NOT NULL DEFAULT '',
  normalized_case_name text NOT NULL,
  normalized_citation text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'pending' CHECK (status IN (
    'pending', 'requires_review', 'verified_match', 'approved', 'rejected', 'duplicate', 'conflict'
  )),
  match_authority_id uuid REFERENCES legal_authorities(id) ON DELETE SET NULL,
  confidence numeric(4,3) NOT NULL DEFAULT 0 CHECK (confidence >= 0 AND confidence <= 1),
  verification_notes text NOT NULL DEFAULT '',
  provenance jsonb NOT NULL DEFAULT '{}'::jsonb,
  reviewed_by text,
  reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT NOW(),
  updated_at timestamptz NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS legal_authority_candidates_status
  ON legal_authority_candidates (status, created_at DESC);
CREATE INDEX IF NOT EXISTS legal_authority_candidates_owner
  ON legal_authority_candidates (firebase_uid, created_at DESC);

CREATE TABLE IF NOT EXISTS authority_verification_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  candidate_id uuid REFERENCES legal_authority_candidates(id) ON DELETE CASCADE,
  authority_id uuid REFERENCES legal_authorities(id) ON DELETE SET NULL,
  status text NOT NULL,
  method text NOT NULL DEFAULT 'system_rule',
  evidence jsonb NOT NULL DEFAULT '{}'::jsonb,
  actor_uid text,
  created_at timestamptz NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS authority_history_candidate
  ON authority_verification_history (candidate_id, created_at DESC);

CREATE TABLE IF NOT EXISTS knowledge_approval_queue (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  candidate_id uuid NOT NULL UNIQUE REFERENCES legal_authority_candidates(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  assigned_to text,
  decision_note text NOT NULL DEFAULT '',
  decided_by text,
  decided_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS knowledge_approval_queue_status
  ON knowledge_approval_queue (status, created_at);

-- Privacy-preserving aggregate snapshots only: no UID, answer or question text.
CREATE TABLE IF NOT EXISTS shared_learning_insights (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  topic text NOT NULL,
  insight_type text NOT NULL CHECK (insight_type IN ('mastery', 'misconception', 'review_load')),
  value numeric(10,2) NOT NULL DEFAULT 0,
  sample_size integer NOT NULL DEFAULT 0 CHECK (sample_size >= 0),
  period_start timestamptz NOT NULL,
  period_end timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT NOW(),
  UNIQUE (topic, insight_type, period_start, period_end)
);

-- Minimal, content-free audit trail for privacy and authority decisions.
-- It deliberately stores no question, answer, score or free-text note.
CREATE TABLE IF NOT EXISTS learning_audit_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  firebase_uid text NOT NULL CHECK (char_length(firebase_uid) BETWEEN 1 AND 128),
  actor_uid text NOT NULL DEFAULT '',
  action text NOT NULL CHECK (char_length(action) BETWEEN 3 AND 80),
  resource_type text NOT NULL DEFAULT '',
  resource_id text NOT NULL DEFAULT '',
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS learning_audit_owner_time
  ON learning_audit_log (firebase_uid, created_at DESC);

-- Personal academic memory stays in the existing ai_learner_memory table.
-- These additions give every fact a stable public id, an explicit verification
-- state (never "verified" merely because a model inferred it) and a review /
-- expiry policy. Existing rows are backfilled by the defaults.
DO $memory_columns$
BEGIN
  IF to_regclass('public.ai_learner_memory') IS NOT NULL THEN
    ALTER TABLE ai_learner_memory ADD COLUMN IF NOT EXISTS memory_id uuid NOT NULL DEFAULT gen_random_uuid();
    ALTER TABLE ai_learner_memory ADD COLUMN IF NOT EXISTS verification_status text NOT NULL DEFAULT 'student_reported';
    ALTER TABLE ai_learner_memory ADD COLUMN IF NOT EXISTS expires_at timestamptz NOT NULL DEFAULT (NOW() + interval '365 days');
    ALTER TABLE ai_learner_memory ADD COLUMN IF NOT EXISTS review_at timestamptz NOT NULL DEFAULT (NOW() + interval '90 days');
    CREATE UNIQUE INDEX IF NOT EXISTS ai_learner_memory_memory_id ON ai_learner_memory (memory_id);
  END IF;
END
$memory_columns$;

COMMIT;

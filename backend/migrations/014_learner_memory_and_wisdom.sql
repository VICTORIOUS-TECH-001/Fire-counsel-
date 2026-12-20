-- FIRE COUNSEL AI: learner memory + saved wisdom. Additive and idempotent.
--
-- ai_learner_memory is the small, human-readable set of durable facts a student
-- has shared with the tutor (preferred name, level, jurisdiction, topics they
-- find hard). It is keyed by Firebase UID, never by IP or device, and the
-- student can list and delete every row through the AI API.
--
-- ai_wisdom is the "learned ideas" store: study insights a student chooses to
-- save (a mnemonic, an exam tip, a case distinction). A row is private to the
-- student by default. Sharing it with other students requires an administrator
-- to approve it (review_status = 'approved' and visibility = 'shared'), so
-- nothing written by a student silently becomes teaching material for others.
BEGIN;

CREATE TABLE IF NOT EXISTS ai_learner_memory (
  firebase_uid text NOT NULL CHECK (char_length(firebase_uid) BETWEEN 1 AND 128),
  key text NOT NULL CHECK (key IN (
    'preferred_name', 'level', 'jurisdiction', 'school', 'focus_course',
    'exam_date', 'learning_style', 'struggling_topic', 'goal'
  )),
  value text NOT NULL CHECK (char_length(value) BETWEEN 1 AND 400),
  confidence numeric(3,2) NOT NULL DEFAULT 0.60 CHECK (confidence >= 0 AND confidence <= 1),
  times_seen integer NOT NULL DEFAULT 1 CHECK (times_seen > 0),
  source text NOT NULL DEFAULT 'message' CHECK (source IN ('message', 'profile', 'course', 'admin')),
  created_at timestamptz NOT NULL DEFAULT NOW(),
  updated_at timestamptz NOT NULL DEFAULT NOW(),
  PRIMARY KEY (firebase_uid, key)
);
CREATE INDEX IF NOT EXISTS ai_learner_memory_user_time
  ON ai_learner_memory (firebase_uid, updated_at DESC);

COMMENT ON TABLE ai_learner_memory IS
  'Durable, student-visible facts the AI may use to personalise teaching. One value per allow-listed key. No IP, device or inferred sensitive data.';

CREATE TABLE IF NOT EXISTS ai_wisdom (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  firebase_uid text NOT NULL CHECK (char_length(firebase_uid) BETWEEN 1 AND 128),
  topic text NOT NULL CHECK (char_length(topic) BETWEEN 3 AND 200),
  insight text NOT NULL CHECK (char_length(insight) BETWEEN 20 AND 6000),
  kind text NOT NULL DEFAULT 'insight' CHECK (kind IN ('insight', 'mnemonic', 'exam_tip', 'distinction', 'answer_skill')),
  course_id uuid,
  source_message_id bigint REFERENCES ai_messages(id) ON DELETE SET NULL,
  visibility text NOT NULL DEFAULT 'private' CHECK (visibility IN ('private', 'shared')),
  review_status text NOT NULL DEFAULT 'pending' CHECK (review_status IN ('pending', 'approved', 'rejected')),
  times_used integer NOT NULL DEFAULT 0 CHECK (times_used >= 0),
  created_at timestamptz NOT NULL DEFAULT NOW(),
  updated_at timestamptz NOT NULL DEFAULT NOW(),
  CHECK (visibility = 'private' OR review_status <> 'rejected')
);
CREATE INDEX IF NOT EXISTS ai_wisdom_owner_time
  ON ai_wisdom (firebase_uid, created_at DESC);
-- Only approved, shared rows are readable by other students.
CREATE INDEX IF NOT EXISTS ai_wisdom_shared
  ON ai_wisdom (review_status, visibility)
  WHERE review_status = 'approved' AND visibility = 'shared';
CREATE INDEX IF NOT EXISTS ai_wisdom_search
  ON ai_wisdom USING gin (to_tsvector('english', topic || ' ' || insight));

COMMENT ON TABLE ai_wisdom IS
  'Study insights saved by students. Private by default; shared rows need administrator review before another student can retrieve them.';

INSERT INTO schema_migrations (name) VALUES ('014_learner_memory_and_wisdom') ON CONFLICT (name) DO NOTHING;

COMMIT;

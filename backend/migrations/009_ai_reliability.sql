-- FIRE COUNSEL AI reliability: administrator incident log, frequently-asked
-- answer cache and idempotency keys for duplicate submissions.
-- Additive and idempotent so it is safe to re-run against Neon.
BEGIN;

-- 1. Every failed AI request is classified (provider engine / router / database)
--    and stored here for the administrator panel and alert email. Students
--    never see these details.
CREATE TABLE IF NOT EXISTS ai_incidents (
  id bigserial PRIMARY KEY,
  request_id text,
  firebase_uid text,
  mode text,
  stage text,
  origin text NOT NULL CHECK (origin IN ('provider', 'router', 'database', 'queue', 'validation', 'unknown')),
  code text,
  provider text,
  http_status integer,
  message text,
  detail jsonb NOT NULL DEFAULT '{}'::jsonb,
  notified boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS ai_incidents_created_at ON ai_incidents (created_at DESC);
CREATE INDEX IF NOT EXISTS ai_incidents_origin_code ON ai_incidents (origin, code, created_at DESC);

-- 2. Frequently asked questions: a short, text-only chat question is answered
--    once and the finished answer is reused while it is fresh. Personal
--    material (attachments, long answers, exam papers) is never cached.
CREATE TABLE IF NOT EXISTS ai_answer_cache (
  cache_key text PRIMARY KEY CHECK (char_length(cache_key) = 64),
  mode text NOT NULL,
  question text NOT NULL CHECK (char_length(question) <= 500),
  content text NOT NULL,
  sources jsonb NOT NULL DEFAULT '[]'::jsonb,
  meta jsonb NOT NULL DEFAULT '{}'::jsonb,
  provider text,
  model text,
  hits integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT NOW(),
  last_used_at timestamptz NOT NULL DEFAULT NOW(),
  expires_at timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS ai_answer_cache_expiry ON ai_answer_cache (expires_at);

-- 3. Idempotency: a browser-generated request id can create at most one
--    assistant reply, so double taps / retries after a network error cannot
--    spend the daily allowance twice.
ALTER TABLE ai_messages ADD COLUMN IF NOT EXISTS request_id text;
CREATE UNIQUE INDEX IF NOT EXISTS ai_messages_request_id
  ON ai_messages (request_id)
  WHERE request_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS schema_migrations (
  name text PRIMARY KEY,
  applied_at timestamptz NOT NULL DEFAULT NOW()
);
INSERT INTO schema_migrations (name) VALUES ('009_ai_reliability') ON CONFLICT (name) DO NOTHING;

COMMIT;

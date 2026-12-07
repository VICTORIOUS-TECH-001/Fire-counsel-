-- Additive performance indexes and single-pending-reply guard.
-- Idempotent and safe to re-run against existing Neon databases.
BEGIN;

-- Speeds up duplicate upload detection (sha256 + purpose).
CREATE INDEX IF NOT EXISTS uploaded_files_sha256_purpose
  ON uploaded_files (sha256, purpose);

-- Speeds up admin daily usage summaries across all accounts.
CREATE INDEX IF NOT EXISTS ai_usage_created_at
  ON ai_usage (created_at DESC);

-- Mark any older duplicate pending assistant replies as failed before creating
-- the unique partial index so existing databases migrate cleanly.
WITH ranked AS (
  SELECT id,
         row_number() OVER (PARTITION BY conversation_id ORDER BY id DESC) AS rn
    FROM ai_messages
   WHERE role = 'assistant' AND status = 'pending'
)
UPDATE ai_messages
   SET status = 'failed',
       content = 'This duplicate pending request was cleared during migration. Please resend if needed.',
       updated_at = NOW()
 WHERE id IN (SELECT id FROM ranked WHERE rn > 1);

-- Guarantees at most one in-flight assistant reply per conversation even across
-- concurrent requests or multiple API instances.
CREATE UNIQUE INDEX IF NOT EXISTS ai_messages_one_pending_per_conversation
  ON ai_messages (conversation_id)
  WHERE role = 'assistant' AND status = 'pending';

CREATE TABLE IF NOT EXISTS schema_migrations (
  name text PRIMARY KEY,
  applied_at timestamptz NOT NULL DEFAULT NOW()
);
INSERT INTO schema_migrations (name) VALUES ('004_ai_instructions') ON CONFLICT (name) DO NOTHING;
INSERT INTO schema_migrations (name) VALUES ('005_premium') ON CONFLICT (name) DO NOTHING;
INSERT INTO schema_migrations (name) VALUES ('006_indexes_and_constraints') ON CONFLICT (name) DO NOTHING;

COMMIT;

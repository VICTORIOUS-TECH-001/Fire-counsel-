-- A student may delete a chat that produced an examination. The examination, its
-- answers and its results are records of their own and stay; only the link back
-- to the chat message is cleared. Until now the database refused the deletion.
BEGIN;

ALTER TABLE exams ALTER COLUMN source_ai_message_id DROP NOT NULL;

ALTER TABLE exams DROP CONSTRAINT IF EXISTS exams_source_ai_message_id_fkey;

-- The new constraint checks existing rows. Clear a link to a message that is
-- already gone, so that one damaged row cannot stop the server from starting.
UPDATE exams SET source_ai_message_id = NULL
 WHERE source_ai_message_id IS NOT NULL
   AND NOT EXISTS (SELECT 1 FROM ai_messages m WHERE m.id = exams.source_ai_message_id);

ALTER TABLE exams ADD CONSTRAINT exams_source_ai_message_id_fkey
  FOREIGN KEY (source_ai_message_id) REFERENCES ai_messages(id) ON DELETE SET NULL;

INSERT INTO schema_migrations (name) VALUES ('018_delete_exam_chats') ON CONFLICT (name) DO NOTHING;

COMMIT;

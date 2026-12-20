-- Allow authorities detected in an AI answer to enter the same administrator
-- review queue as student submissions. This is a label only: an AI-detected
-- candidate is never trusted and never published automatically.
BEGIN;

ALTER TABLE legal_authority_candidates
  DROP CONSTRAINT IF EXISTS legal_authority_candidates_source_type_check;

ALTER TABLE legal_authority_candidates
  ADD CONSTRAINT legal_authority_candidates_source_type_check
  CHECK (source_type IN ('student', 'admin', 'import', 'ai'));

INSERT INTO schema_migrations (name) VALUES ('017_ai_authority_candidates') ON CONFLICT (name) DO NOTHING;

COMMIT;

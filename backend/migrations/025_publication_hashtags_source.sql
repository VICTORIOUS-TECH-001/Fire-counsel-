-- 025_publication_hashtags_source.sql — hashtags + source-file tracking for
-- Publications. Hashtags (stored without "#", e.g. "NigerianLaw") are shown
-- on the article page, linked as /publications?tag=..., and included in the
-- meta keywords / JSON-LD so search engines and AI bots connect related
-- articles faster. source_file_name/source_format remember whether an
-- article was typed, or read from an uploaded PDF (/docx) file in Admin
-- Studio. Idempotent: safe to re-run. The same change was applied to the
-- Supabase project, whose sample article was also unpublished to match 023.

BEGIN;

ALTER TABLE publications ADD COLUMN IF NOT EXISTS hashtags text[] NOT NULL DEFAULT '{}';
ALTER TABLE publications ADD COLUMN IF NOT EXISTS source_file_name text;
ALTER TABLE publications ADD COLUMN IF NOT EXISTS source_format text
  CHECK (source_format IS NULL OR source_format IN ('pdf', 'docx', 'text', 'manual'));

CREATE INDEX IF NOT EXISTS publications_hashtags_idx ON publications USING GIN (hashtags);

COMMIT;

-- 033_publications_r2_content.sql — Publications content leaves Neon and lives in R2.
-- Neon keeps the metadata (title, slug, category, author, SEO, dates, views,
-- indexable, status, …); the article body lives in R2 under articles/content/
-- and the featured image stays in R2 under articles/covers/.
-- Existing rows keep their content_markdown/content_html in Neon (untouched,
-- read as the legacy fallback); new and updated rows store content in R2.
BEGIN;

ALTER TABLE publications
  ADD COLUMN IF NOT EXISTS content_key text;

CREATE UNIQUE INDEX IF NOT EXISTS publications_content_key_idx
  ON publications (content_key)
  WHERE content_key IS NOT NULL;

COMMIT;

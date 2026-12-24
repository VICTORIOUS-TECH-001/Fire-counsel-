-- 023_unpublish_sample_publication.sql — 022 published "Sample Article — Delete
-- Me" to the live site, where search engines can list it. Move it to draft. It
-- stays in the Publications admin tab, where it can be opened, edited, published
-- again or deleted. An article that was renamed or rewritten is left alone.
UPDATE publications
SET status = 'draft', indexable = false, updated_at = NOW()
WHERE slug = 'sample-article-delete-me'
  AND title = 'Sample Article — Delete Me'
  AND status = 'published';

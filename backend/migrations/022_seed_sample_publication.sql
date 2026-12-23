-- 022_seed_sample_publication.sql — one simple, deletable sample article so
-- the public Publications portal has something to show on first deploy.
-- Idempotent: ON CONFLICT DO NOTHING never overwrites an article the admin
-- has since edited. Delete it from the admin panel (Publications tab) once
-- real articles are published.
BEGIN;

INSERT INTO publications (
  slug, title, excerpt, content_markdown, content_html, category,
  author_name, author_role, status, featured, reading_minutes,
  primary_keyword, secondary_keywords, related_phrases, jurisdiction,
  legal_subject, search_intent, authorities, indexable, published_at
) VALUES (
  'sample-article-delete-me',
  'Sample Article — Delete Me',
  'A simple sample article so you can see how a published Fire Counsel article looks. Delete this from the Publications admin tab once real articles are ready.',
  '## Welcome to Fire Counsel Publications

This is a **sample article**. It exists only so you can preview what a published article looks like on the public portal — its own URL, share buttons, related articles and search listing.

## What happens next

1. Open the **Publications** tab in the admin panel.
2. Write your first real article and set its status to **Published**.
3. Delete this sample article when you are ready.

## A note on the law

Fire Counsel AI is a study aid, not a law firm. Always verify legal materials against authoritative sources before relying on them.',
  '<h2>Welcome to Fire Counsel Publications</h2><p>This is a <strong>sample article</strong>. It exists only so you can preview what a published article looks like on the public portal — its own URL, share buttons, related articles and search listing.</p><h2>What happens next</h2><ol><li>Open the <strong>Publications</strong> tab in the admin panel.</li><li>Write your first real article and set its status to <strong>Published</strong>.</li><li>Delete this sample article when you are ready.</li></ol><h2>A note on the law</h2><p>Fire Counsel AI is a study aid, not a law firm. Always verify legal materials against authoritative sources before relying on them.</p>',
  'General',
  'Fire Counsel AI',
  'Publications Team',
  'published',
  false,
  1,
  'sample article',
  '{}',
  '{}',
  'Nigeria',
  'General',
  'informational',
  '{}',
  true,
  NOW()
) ON CONFLICT (slug) DO NOTHING;

COMMIT;

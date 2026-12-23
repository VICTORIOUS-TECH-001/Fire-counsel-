-- 021_publications.sql — Fire Counsel AI Publications (public legal articles).
-- The same DDL was applied to the Supabase project (migration
-- "create_publications") where the public "publication-images" Storage bucket
-- and row-level security live. Neon remains the live source of truth used by
-- the Express API (Firebase admin auth, transactional slug handling); the
-- backend uploads featured images to Supabase Storage when SUPABASE_URL and a
-- service key are configured, and falls back to the existing /media storage
-- otherwise. Idempotent: safe to re-run on staging or production.
BEGIN;

CREATE TABLE IF NOT EXISTS publications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL UNIQUE,
  title text NOT NULL,
  excerpt text NOT NULL DEFAULT '',
  content_markdown text NOT NULL DEFAULT '',
  content_html text NOT NULL DEFAULT '',
  category text NOT NULL DEFAULT 'General',
  author_name text NOT NULL DEFAULT 'Fire Counsel AI',
  author_role text NOT NULL DEFAULT '',
  featured_image_url text,
  featured_image_alt text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','published','archived')),
  featured boolean NOT NULL DEFAULT false,
  reading_minutes integer NOT NULL DEFAULT 1 CHECK (reading_minutes >= 1),
  views bigint NOT NULL DEFAULT 0,
  seo_title text,
  meta_description text,
  primary_keyword text NOT NULL DEFAULT '',
  secondary_keywords text[] NOT NULL DEFAULT '{}',
  related_phrases text[] NOT NULL DEFAULT '{}',
  jurisdiction text NOT NULL DEFAULT 'Nigeria',
  legal_subject text NOT NULL DEFAULT '',
  search_intent text NOT NULL DEFAULT '',
  authorities text[] NOT NULL DEFAULT '{}',
  indexable boolean NOT NULL DEFAULT true,
  created_by text,
  published_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS publications_slug_idx ON publications (slug);
CREATE INDEX IF NOT EXISTS publications_status_published_idx ON publications (status, published_at DESC);
CREATE INDEX IF NOT EXISTS publications_category_idx ON publications (category);

-- Permanent 301 targets: when an article's slug changes, the old slug is
-- remembered here and the public route redirects to the current canonical URL.
CREATE TABLE IF NOT EXISTS publication_redirects (
  old_slug text PRIMARY KEY,
  article_id uuid NOT NULL REFERENCES publications(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Privacy-conscious engagement: no IP addresses, no user IDs. Only the
-- referring host and optional UTM parameters are kept.
CREATE TABLE IF NOT EXISTS publication_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  article_id uuid NOT NULL REFERENCES publications(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('view','share','copy')),
  platform text NOT NULL DEFAULT '',
  referrer_host text NOT NULL DEFAULT '',
  utm_source text NOT NULL DEFAULT '',
  utm_medium text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS publication_events_article_idx ON publication_events (article_id, created_at DESC);

COMMIT;

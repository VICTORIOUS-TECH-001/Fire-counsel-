-- 025_case_portal.sql — the public Case Portal.
--
-- The case library already lives in legal_cases (case name, citation, court,
-- facts, issues, decision, ratio, obiter). This migration adds only what the
-- public portal needs on top of that table, plus one table for a PDF that has
-- no Supabase Storage bucket available:
--
--   * a permanent, human-readable slug so every published case has its own
--     indexable URL (/cases/<slug>);
--   * publishing state, SEO fields, topics/keywords and a headnote;
--   * the extracted judgment text, so search engines and the AI can read the
--     case without downloading the file;
--   * file metadata, and a Neon fallback store for the PDF bytes.
--
-- Additive and idempotent: every statement is safe to re-run, and no existing
-- row is changed (existing cases stay 'draft' until an administrator publishes
-- them). No seed data is inserted.

BEGIN;

-- ---------------------------------------------------------------- legal_cases
ALTER TABLE legal_cases ADD COLUMN IF NOT EXISTS slug text;
ALTER TABLE legal_cases ADD COLUMN IF NOT EXISTS portal_status text NOT NULL DEFAULT 'draft'
  CHECK (portal_status IN ('draft', 'published', 'archived'));
ALTER TABLE legal_cases ADD COLUMN IF NOT EXISTS indexable boolean NOT NULL DEFAULT true;
ALTER TABLE legal_cases ADD COLUMN IF NOT EXISTS summary text;
ALTER TABLE legal_cases ADD COLUMN IF NOT EXISTS topics text[] NOT NULL DEFAULT '{}';
ALTER TABLE legal_cases ADD COLUMN IF NOT EXISTS keywords text[] NOT NULL DEFAULT '{}';
ALTER TABLE legal_cases ADD COLUMN IF NOT EXISTS seo_title text;
ALTER TABLE legal_cases ADD COLUMN IF NOT EXISTS meta_description text;
ALTER TABLE legal_cases ADD COLUMN IF NOT EXISTS judgment_date date;
ALTER TABLE legal_cases ADD COLUMN IF NOT EXISTS bench text;
ALTER TABLE legal_cases ADD COLUMN IF NOT EXISTS counsel text;
ALTER TABLE legal_cases ADD COLUMN IF NOT EXISTS full_text text;
ALTER TABLE legal_cases ADD COLUMN IF NOT EXISTS pdf_file_name text;
ALTER TABLE legal_cases ADD COLUMN IF NOT EXISTS pdf_mime_type text;
ALTER TABLE legal_cases ADD COLUMN IF NOT EXISTS pdf_size_bytes bigint;
ALTER TABLE legal_cases ADD COLUMN IF NOT EXISTS pdf_pages integer;
-- 'supabase' (public bucket URL in pdf_url) or 'neon' (bytes in case_portal_files)
ALTER TABLE legal_cases ADD COLUMN IF NOT EXISTS pdf_storage text;
ALTER TABLE legal_cases ADD COLUMN IF NOT EXISTS pdf_url text;
ALTER TABLE legal_cases ADD COLUMN IF NOT EXISTS published_at timestamptz;
ALTER TABLE legal_cases ADD COLUMN IF NOT EXISTS views bigint NOT NULL DEFAULT 0;

-- One case per public URL. A NULL slug is allowed: imported cases that the
-- administrator has not published yet do not occupy an address.
CREATE UNIQUE INDEX IF NOT EXISTS legal_cases_slug_unique
  ON legal_cases (slug) WHERE slug IS NOT NULL;
CREATE INDEX IF NOT EXISTS legal_cases_portal_published
  ON legal_cases (portal_status, published_at DESC);
CREATE INDEX IF NOT EXISTS legal_cases_portal_court
  ON legal_cases (court) WHERE portal_status = 'published';
CREATE INDEX IF NOT EXISTS legal_cases_portal_topics
  ON legal_cases USING gin (topics);

-- ------------------------------------------------------- PDF bytes fallback
-- Used only when SUPABASE_URL + a service key are not configured. Bytes are
-- capped by the API (see services/cases/storage.js), never by this table.
CREATE TABLE IF NOT EXISTS case_portal_files (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  case_id uuid NOT NULL REFERENCES legal_cases(id) ON DELETE CASCADE,
  file_name text NOT NULL DEFAULT 'judgment.pdf',
  mime_type text NOT NULL DEFAULT 'application/pdf',
  size_bytes bigint,
  page_count integer,
  data bytea NOT NULL,
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS case_portal_files_case_idx ON case_portal_files (case_id);

-- ------------------------------------------------------------- full text
-- Immutable wrapper over every searchable column, including the headnote and
-- the extracted judgment. concat_ws() is not IMMUTABLE, so it cannot be used
-- in an index expression directly; this function is the indexable form.
CREATE OR REPLACE FUNCTION fc_case_portal_doc(
  case_name text, citation text, summary text, material_facts text,
  legal_issues text, decision text, ratio_decidendi text, obiter_dicta text,
  full_text text
) RETURNS tsvector LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT to_tsvector('english'::regconfig,
    concat_ws(' ', case_name, citation, summary, material_facts, legal_issues,
              decision, ratio_decidendi, obiter_dicta, full_text))
$$;

DO $$
BEGIN
  BEGIN
    CREATE INDEX IF NOT EXISTS legal_cases_portal_search ON legal_cases
      USING gin (fc_case_portal_doc(case_name, citation, summary, material_facts,
        legal_issues, decision, ratio_decidendi, obiter_dicta, full_text));
  EXCEPTION WHEN undefined_column THEN
    RAISE NOTICE 'case portal search index skipped: a search column is missing';
  END;
END
$$;

COMMIT;

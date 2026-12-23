-- FIRE COUNSEL Ai library search: indexes for the verified case and past-question
-- search. Additive and idempotent. Every index is created only when its table
-- and columns exist, so this is safe on a database that lacks the library tables.
--
-- concat_ws() is not IMMUTABLE in PostgreSQL, so an index cannot use it directly.
-- The wrappers below return exactly the tsvector the case search computed before,
-- and the search query now calls them, so results do not change.
BEGIN;

CREATE OR REPLACE FUNCTION fc_case_search_doc_full(case_name text, citation text, material_facts text, legal_issues text, decision text, ratio_decidendi text, obiter_dicta text)
RETURNS tsvector LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT to_tsvector('english'::regconfig, concat_ws(' ', case_name, citation, material_facts, legal_issues, decision, ratio_decidendi, obiter_dicta))
$$;

CREATE OR REPLACE FUNCTION fc_case_search_doc_short(case_name text, citation text, material_facts text, legal_issues text, ratio_decidendi text)
RETURNS tsvector LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT to_tsvector('english'::regconfig, concat_ws(' ', case_name, citation, material_facts, legal_issues, ratio_decidendi))
$$;

DO $$
BEGIN
  IF to_regclass('public.legal_cases') IS NOT NULL THEN
    BEGIN
      CREATE INDEX IF NOT EXISTS legal_cases_search_full ON legal_cases USING gin (fc_case_search_doc_full(case_name, citation, material_facts, legal_issues, decision, ratio_decidendi, obiter_dicta));
      CREATE INDEX IF NOT EXISTS legal_cases_search_short ON legal_cases USING gin (fc_case_search_doc_short(case_name, citation, material_facts, legal_issues, ratio_decidendi));
    EXCEPTION WHEN undefined_column THEN
      RAISE NOTICE 'legal_cases search indexes skipped: a search column is missing';
    END;
  END IF;

  IF to_regclass('public.past_questions') IS NOT NULL THEN
    BEGIN
      CREATE INDEX IF NOT EXISTS past_questions_search ON past_questions USING gin (to_tsvector('english', question_text));
    EXCEPTION WHEN undefined_column THEN
      RAISE NOTICE 'past_questions search index skipped: question_text is missing';
    END;
  END IF;

  IF to_regclass('public.materials') IS NOT NULL THEN
    BEGIN
      CREATE INDEX IF NOT EXISTS materials_title_search ON materials USING gin (to_tsvector('english', COALESCE(title, '')));
    EXCEPTION WHEN undefined_column THEN
      RAISE NOTICE 'materials title index skipped: title is missing';
    END;
  END IF;
END
$$;

COMMIT;

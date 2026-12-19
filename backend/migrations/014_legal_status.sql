-- Store the editor's assessment of a case's current legal standing separately
-- from citation/content verification. This adds no new authority tables and is
-- safe when the supplied legal_cases table is absent from a fresh database.
DO $$
BEGIN
  IF to_regclass('public.legal_cases') IS NOT NULL THEN
    ALTER TABLE public.legal_cases ADD COLUMN IF NOT EXISTS legal_status text;

    UPDATE public.legal_cases
       SET legal_status = 'unverified'
     WHERE legal_status IS NULL
        OR legal_status NOT IN ('good_law', 'overruled', 'distinguished', 'uncertain', 'unverified');

    ALTER TABLE public.legal_cases ALTER COLUMN legal_status SET DEFAULT 'unverified';
    ALTER TABLE public.legal_cases ALTER COLUMN legal_status SET NOT NULL;
    ALTER TABLE public.legal_cases DROP CONSTRAINT IF EXISTS legal_cases_legal_status_check;
    ALTER TABLE public.legal_cases
      ADD CONSTRAINT legal_cases_legal_status_check
      CHECK (legal_status IN ('good_law', 'overruled', 'distinguished', 'uncertain', 'unverified'));
  END IF;
END
$$;

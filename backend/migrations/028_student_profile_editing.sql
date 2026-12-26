-- Student profile editing, end to end.
--
-- 1. Fire Counsel Social "My profile" editor writes more than a headline and a
--    bio: faculty, a role label, a website, skills, achievements and the privacy
--    switches. They were being silently dropped on save, so the reload showed
--    "Nothing added yet" again. Additive and idempotent.
--
-- 2. A student's profile photo lives in Neon next to the rest of their profile
--    and is served from this server (/media/avatar/<id>.<ext>). One row per
--    student, replaced in place, so photos never fill the document storage
--    budget and nothing depends on a third-party upload host being configured.
ALTER TABLE fc_social.profiles ADD COLUMN IF NOT EXISTS faculty text NOT NULL DEFAULT '';
ALTER TABLE fc_social.profiles ADD COLUMN IF NOT EXISTS role_label text NOT NULL DEFAULT '';
ALTER TABLE fc_social.profiles ADD COLUMN IF NOT EXISTS website text NOT NULL DEFAULT '';
ALTER TABLE fc_social.profiles ADD COLUMN IF NOT EXISTS skills jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE fc_social.profiles ADD COLUMN IF NOT EXISTS achievements jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE fc_social.profiles ADD COLUMN IF NOT EXISTS privacy jsonb NOT NULL DEFAULT '{}'::jsonb;

CREATE TABLE IF NOT EXISTS student_avatars (
  firebase_uid text PRIMARY KEY,
  id uuid NOT NULL DEFAULT gen_random_uuid() UNIQUE,
  mime_type text NOT NULL CHECK (mime_type IN ('image/jpeg', 'image/png', 'image/webp')),
  size_bytes integer NOT NULL CHECK (size_bytes BETWEEN 1 AND 2097152),
  data bytea NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

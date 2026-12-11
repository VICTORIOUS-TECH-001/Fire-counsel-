-- Synchronized examination schedule: the host starts one exam for everyone and
-- the server derives the writing and closing deadlines from that start time.
-- Additive and nullable, so existing exams keep working until they are wired
-- to the new schedule. Safe to re-run.
BEGIN;

ALTER TABLE exams ADD COLUMN IF NOT EXISTS host_started_at timestamptz;
ALTER TABLE exams ADD COLUMN IF NOT EXISTS writing_ends_at timestamptz;
ALTER TABLE exams ADD COLUMN IF NOT EXISTS closes_at timestamptz;

COMMIT;

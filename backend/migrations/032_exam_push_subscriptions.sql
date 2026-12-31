-- Browser Web Push subscriptions for examination invitations.
-- One row per browser/device endpoint; keyed by the Firebase uid so the
-- Examiner can notify the student's phone when an invitation is issued.
-- Sending stays best-effort in code (services/exams/pushNotify.js): a
-- missing table, missing VAPID keys or an expired subscription never fails
-- the invitation itself.
CREATE TABLE IF NOT EXISTS exam_push_subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_uid varchar(255) NOT NULL,
  endpoint text NOT NULL UNIQUE,
  subscription jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT NOW(),
  updated_at timestamptz NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS exam_push_subscriptions_user_idx
  ON exam_push_subscriptions (user_uid);

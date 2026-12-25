# Deploy FIRE COUNSEL Ai to Render (website + API, Free plan)

One Render web service serves both the public website and the `/api/` routes,
because the website only calls the API on its own address.

1. Open the Blueprint link:
   https://render.com/deploy?repo=https://github.com/VICTORIOUS-TECH-001/Fire-counsel-
   Sign in with GitHub and allow access to `Fire-counsel-`. Pick the branch that
   contains this `render.yaml` (`main` once the pull request is merged).
2. Fill the secret boxes Render asks for:
   - `DATABASE_URL` — full Neon pooled connection string (password visible).
   - `FIREBASE_SERVICE_ACCOUNT_JSON` — Firebase console → Project settings →
     Service accounts → Generate new private key; paste the whole file content.
3. Click **Deploy Blueprint**. When it is live, open
   `https://<service>.onrender.com/api/health` — it should say
   `"database":"connected"`.
4. Firebase console → Authentication → Settings → Authorized domains → add
   `<service>.onrender.com` so sign-in works on the new address.

Render deploys a commit on `main` only after all of its GitHub checks passed
(`autoDeployTrigger: checksPass` in `render.yaml`). A service that was created in
the dashboard does not read that file: choose **Settings → Auto-Deploy → After CI
Checks Pass** there. **Manual Deploy** still works at any time.

Notes: Render Free sleeps after 15 minutes idle (first visit can take ~1
minute). Student profiles are enabled (`STUDENT_PROFILES_ENABLED=true`), and
`npm --prefix backend run db:migrate` applies `001_student_profiles.sql` through
`025_unified_student_social_workspace.sql` automatically on `main`.

## Run Neon migrations (required for AI/Examiner features)

On the reviewed `main` branch, the supplied Render `startCommand` runs
`npm --prefix backend run db:migrate` before `npm --prefix backend start`, using
the same private `DATABASE_URL` as the API. Preview branches skip this step so a
feature deploy cannot change a shared production database. A service that was
created in the dashboard keeps whatever Start Command it was given: if that
command does not contain `npm --prefix backend run db:migrate`, new migrations
are **never** applied when the service restarts (this is how the tables of
`014`–`018` stayed missing in December 2026). Copy the command above into the
service settings, or run the GitHub migration workflow / the CLI command for
each production migration. The runner applies
pending additive migrations and checks the actual exam tables and columns: if
a migration name was recorded but its schema is incomplete, it safely re-runs
the affected idempotent exam migration, including the `007` base migration when
a dependent table is absent. A PostgreSQL advisory lock and one transaction
keep inspection, repair and migration records consistent across concurrent runs.

For a dashboard-managed service that does not use `render.yaml`, either use the
same start command or run this before starting the API:

- **CLI:** `cd backend && npm run db:migrate` (with `DATABASE_URL` set to the target Neon connection string).
- **GitHub Actions (reviewed main-only production change):** Actions → “Neon database migration (AI, website, uploads, examiner)” → Run workflow. Confirm its `DATABASE_URL` secret points to the same Neon DB as the Render service.

The migrations are additive/idempotent and do not reset saved exam data. The
Examiner Hall needs `007_examiner_hall.sql`, `008_exam_upload_review.sql`,
`011_synchronized_exam_schedule.sql`, `012_synchronized_exam_host_start.sql`, and
`013_persistent_exam_marking_jobs.sql` (all are in `backend/scripts/migrate.js`);
`018_delete_exam_chats.sql` lets a student delete a chat that produced an exam.
If a migration fails, the Render start command stops rather than serving exam
routes against a known-incomplete schema; inspect the migration log and target
the correct database/branch. If the Examiner shows “database schema is out of
date / tables are not installed”, check that the service actually started with
this migration step and that its `DATABASE_URL` is the intended database.

## Enable AI answers and reliable online retrieval

This is not required to serve the static shell. On the **actual API service**,
privately set `AI_API_KEY` (or `VICTORIOUS_API_KEY`): Victorious Tech AI is the
only writer for students and exams, and no Groq, DeepSeek, Gemini or OpenRouter
key replaces it. For online search add `TAVILY_API_KEY`, `BRAVE_SEARCH_API_KEY`
and/or `SERPAPI_API_KEY`; they are tried in this order. Unused ones may stay blank.

Use **Save and deploy**, confirm the successful **Live** commit, then inspect
`/api/v1/admin/health` diagnostic version **2** (administrator sign-in required). Presence flags do not validate keys.
Sign in as the existing Google admin → **AI studio settings → Test AI
connection**, with **also test web search** selected, to spend provider quota
on writer and source-result checks. API access/model availability/pricing are
account-specific; no credits or billing activation are included. Existing AI
tables and Premium/admin authorization remain required for student jobs.

For exact variables, group/override troubleshooting, error codes and the
limits of synthetic tests, follow [DEPLOYMENT.md section 5](../DEPLOYMENT.md#5-the-ai-does-not-answer-or-a-key-still-shows-false).

See [the connector guide](AI_CONNECTORS.md) before activation.

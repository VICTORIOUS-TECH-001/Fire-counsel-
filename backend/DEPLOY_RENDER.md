# Deploy FIRE COUNSEL to Render (website + API, Free plan)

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

Notes: Render Free sleeps after 15 minutes idle (first visit can take ~1
minute). Student profiles stay off (`STUDENT_PROFILES_ENABLED=false`) until the
migration is applied. Staging only — not for real student data yet.

## Run Neon migrations (required for AI/Examiner features)

The Render build/start does **not** run database migrations. After the service is
connected to the correct Neon `DATABASE_URL`, run the reviewed migrations once
(and again after new migration files land):

- **GitHub Actions (recommended):** Actions → “Neon database migration (AI, website, uploads, examiner)” → Run workflow (uses the `DATABASE_URL` repo secret; confirm that secret points to the same Neon DB as this Render service).
- **CLI:** `cd backend && npm run db:migrate` (with `DATABASE_URL` set to the target Neon connection string).

The migrations are additive/idempotent. The Examiner Hall specifically needs
`007_examiner_hall.sql` and `008_exam_upload_review.sql` (`002`–`008` are applied
by `backend/scripts/migrate.js`). If the Examiner shows “database schema is out of
date / tables are not installed”, the target DB is missing those migrations.

## Enable AI answers and reliable online retrieval

This is not required to serve the static shell. On the **actual API service**,
privately configure a writer key (`GROQ_API_KEY`, `DEEPSEEK_API_KEY`, `GEMINI_API_KEY` or
`OPENROUTER_API_KEY`) and search (`TAVILY_API_KEY`, `BRAVE_SEARCH_API_KEY`
and/or `SERPAPI_API_KEY`). Groq/DeepSeek + a search connector works for text without Gemini;
a text writer alone does not enable online retrieval in this app. The Blueprint prefers Groq and independent
Tavily → Brave → SerpAPI → Gemini retrieval. Unused providers may remain blank.

Use **Save and deploy**, confirm the successful **Live** commit, then inspect
`/api/v1/admin/health` diagnostic version **2** (administrator sign-in required). Presence flags do not validate keys.
Sign in as the existing Google admin → **AI studio settings → Test AI
connection**, with **also test web search** selected, to spend provider quota
on writer and source-result checks. API access/model availability/pricing are
account-specific; no credits or billing activation are included. Existing AI
tables and Premium/admin authorization remain required for student jobs.

For exact variables, group/override troubleshooting, error codes and the
limits of synthetic tests, follow [DEPLOYMENT.md section 5](../DEPLOYMENT.md#5-groqtavily-still-show-false-after-saving-keys).

DeepSeek uses `DEEPSEEK_MODELS=deepseek-flash` by default and is a usage-billed text connector here. Total writer time is `AI_TIMEOUT_MS=240000`; `AI_WRITER_PROVIDER_TIMEOUT_MS=60000` caps each provider, with fair shares for fallbacks. Free plans have limits; any configured fallback may spend credit. See [the connector guide](AI_CONNECTORS.md) before activation.

# Google sign-in, admin usage and Neon setup

These are owner-operated deployment steps, not actions performed by the local tests. Keep keys, service-account JSON and database URLs out of chat and Git. Review the existing project, back up the target database and test in disposable staging first.

## 1. Google and email/password account access

- `/ai.html`, `/examiner.html`, `/library.html`, `/exam-results.html`, `/sas.html` and `/admin.html` require a signed-in session. There is no anonymous-continue option. Signing out locks private pages.
- The API independently verifies the Firebase token (including revocation) and requires `firebase.sign_in_provider` to be `google.com` or `password`; custom/anonymous sessions receive `403 SIGN_IN_PROVIDER_NOT_ALLOWED`. Enable both Google and Email/Password in Firebase Authentication → Sign-in method. Administrators still need their existing `admin: true` claim. Student records live in Neon, not in the browser: clearing site data or changing phone only requires signing in again. An administrator can email a password reset (`POST /api/v1/sas/students/:uid/password-reset`) or wipe a student account (`DELETE /api/v1/sas/students/:uid`, email confirmation required) from Admin Studio / SAS.
- Firestore/Storage rules apply the same Google-session requirement to private access and writes. Public homepage content, slide-image reads and published student pages remain public. Review and deploy the updated rules after the emulator gate passes; tests do not deploy them.

Owner checklist:

1. Firebase Console → **Authentication → Sign-in method**: enable **Google** and **Email/Password**, and select a support email. Run migration `035_cloud_student_accounts.sql` (included in `db:migrate`) so accounts created without a browser marker are stored correctly.
2. Under **Authentication → Settings → Authorized domains**, add the actual website hostname (no scheme/path/port).
3. Supply the public Web `apiKey` in `firebase/firebase-config.mjs`; never put a service-account/private key there. Configure the backend's matching `FIREBASE_PROJECT_ID` and `FIREBASE_SERVICE_ACCOUNT_JSON` privately.
4. Before disabling other providers or rolling out the enforcement, confirm that the administrator can sign in with Google using the **existing Firebase UID/admin claim**. Recover/link any password-only legacy account through a trusted owner-controlled process; do not delete/recreate accounts or grant admin based only on a matching email.
5. Keep **Google** and **Email/Password** enabled in Firebase. Disable any other unused sign-in providers (anonymous, custom, phone) in Firebase Console; changing providers in code does not change the Console settings.
6. Set **one** mail transport so password-reset and exam-invitation emails actually arrive: either `RESEND_API_KEY` (recommended) with `FIRE_COUNSEL_FROM` set to a sender on a **verified Resend domain** — without a verified domain Resend only delivers to the account owner's own address — or the `SMTP_HOST`/`SMTP_PORT`/`SMTP_USER`/`SMTP_PASS`/`SMTP_FROM` set. With neither configured, invitations and admin password resets still work, but the links are only shown in the Examiner/Admin Studio for the examiner or administrator to pass on manually.

For the full provider/domain/MFA guide, see [firebase/README.md](firebase/README.md).

## 2. Fix “Create Neon Branch” HTTP 401

This check authenticates to the **Neon management API**. It does not use Firebase or the PostgreSQL connection password. A 401 means its Neon API credential is missing, invalid, expired or not usable for that request; the workflow output alone does not identify which one.

1. In the Neon Console, select the existing project. Copy its **Project ID** from the project settings; this is not the display name or a connection string.
2. Open Neon account/organization settings → **API keys**. Create or replace a key authorized to manage branches in that project. Copy it directly into GitHub's secret form; do not paste it into chat or a source file.
3. Open this repository on GitHub → **Settings → Secrets and variables → Actions**.
4. On the **Secrets** tab, choose **New repository secret** (or update the existing secret):
   - Name: `NEON_API_KEY`
   - Value: the Neon API key.
5. On the **Variables** tab, choose **New repository variable** (or update it):
   - Name: `NEON_PROJECT_ID`
   - Value: the existing Neon project ID.
6. Open **Actions → Create/Delete Branch for Pull Request → the failed run → Re-run failed jobs**.

Use repository Actions settings, not Dependabot/Codespaces secrets or an unattached environment. If 401 persists, replace the key and verify its account/organization/project permissions. Do not log credentials or weaken pull-request secret protections to debug it.

## 3. Run the database migration after merge

This is separate from the preview-branch check. It uses a PostgreSQL connection URL, **not** `NEON_API_KEY`.

1. After merging the reviewed PR, open the target database in Neon and copy its connection string for the correct database/role/branch. Use the same target as the backend service's `DATABASE_URL`. Confirm it is the intended staging or approved deployment database before running anything.
2. GitHub repository → **Settings → Environments → New environment**, named `neon-production`. Add **Required reviewers** (at least yourself) and limit **Deployment branches** to `main`. Then add the secret inside that environment (**Environment secrets → Add**):
   - Name: `DATABASE_URL`
   - Value: the complete Neon PostgreSQL connection string. Preserve the SSL options. Do not share the URL; it includes a database password.
   - Keep `DATABASE_URL` **only** in this environment and delete a repository-level secret of the same name (**Settings → Secrets and variables → Actions**). Any workflow on any branch can read a repository-level secret, whatever the reviewers of the environment decide. The read-only **Neon table check** (`neon-tables.yml`) uses the same environment, starts only by hand from `main`, and reports only what is missing.
3. Go to **Actions → Neon database migration (AI, website, uploads, examiner)**.
4. Choose **Run workflow → Use workflow from: main → Run workflow**. If the button/workflow is absent, confirm the PR containing `.github/workflows/neon-migrate.yml` has been merged into the default branch and that your repository role can run Actions.
5. Open the new run and its **migrate** job. The runner applies the reviewed migrations listed in `backend/scripts/migrate.js` (every numbered file, including `001_student_profiles.sql`). `000_original_tables.sql` creates the 27 original tables when they are missing and leaves tables that already exist, and their rows, untouched. It is additive and idempotent, not a database reset. It checks actual tables and columns for recorded exam migrations, re-runs affected additive repairs (including the `007` base tables when a dependent table is absent), and validates the result; a PostgreSQL advisory lock serializes concurrent runs. The job reports applied/repaired/skipped files and expected tables.
6. Deploy/redeploy the matching app/backend code. On `main`, the supplied Render `startCommand` runs this migration step before starting the API, so the Exam Hall and Results Centre use the same repaired schema; preview branches skip it to protect a shared production database. For a dashboard-managed service or an approved staging repair, configure the same main-only command or run `npm --prefix backend run db:migrate` first. Then sign in as the administrator with Google and check **Users & AI limits**. The premium checkbox requires migration `005`; the Examiner Hall requires migrations `007`, `008`, `011`, `012` and `013`; the feedback inbox requires `015`, on the same Neon database the API serves.

**Student registration:** `001_student_profiles.sql` creates `student_account_installations`, `024_student_profile_completion.sql` adds the registration columns and `025_unified_student_social_workspace.sql` the unified workspace tables; all three are in `APPLY` and `EXPECTED_TABLES` in `backend/scripts/migrate.js`, and `STUDENT_PROFILES_ENABLED=true` in `render.yaml` and `backend/.env.example` switches the profile API on. Until that variable is `true` on the running service, every `/api/v1/profile` request answers `503 STUDENT_PROFILES_DISABLED`, no student can register, and nobody is sent to `/complete-profile`, check `/api/v1/admin/health` and the Render environment, not just the blueprint.

The automatic PR workflow creates a temporary preview branch; the migration workflow instead changes whichever database `DATABASE_URL` identifies. It does not automatically choose that PR branch.

### A new, empty database needs only the migrations

`000_original_tables.sql` creates the 27 tables of the original Neon schema (`app_users`, `courses`, `materials`, `legal_cases` and the others in [backend/DATABASE_SCHEMA.md](backend/DATABASE_SCHEMA.md)), verified statement by statement against a full export of the live database on 22 December 2026. On an empty database the complete list in `backend/scripts/migrate.js` therefore builds every table the site uses (73 in total, `001` aside). Where tables already exist the migration changes nothing and keeps their rows, so the same workflow is safe on the live database. Migration files add no rows; a new installation starts empty of content and the administrator fills it in.

To copy the **content** of an existing database as well, restore a backup or use a Neon branch/restore; the migrations only build structure.

## 4. Where the administrator sees students and usage

Open `/admin.html`, sign in with the Google account carrying the server-issued admin claim, then select **Users & AI limits**:

- Accounts are listed from Firebase Authentication, including students who have not made an AI request. The current list is capped at 5,000 and reports when truncated.
- Each row shows the name/email, Active/Offline status and last seen time, and today's **Chats / Cases / Notes / Questions** used versus the effective limits.
- Counts come from server-side `ai_usage`, include in-progress reservations and exclude failed requests and earlier days. Day boundaries follow `AI_TIMEZONE` (default `Africa/Lagos`).
- **Change limits** lets the admin grant/revoke Premium, pause AI and set per-account daily overrides. Signing in never grants premium or administrator rights automatically.
- Use **Refresh** to reload the list. Signing out clears it; a delayed response cannot restore another session's account data.

Live prerequisites: matching Firebase Admin credentials with user-list access, the correct Neon `DATABASE_URL`, and the reviewed Neon migrations applied by `backend/scripts/migrate.js` (`000` for the original tables on a new installation, at minimum `002`-`005` for AI limits, `007`-`008` and `011`-`013` for the Examiner Hall/results, `009` for the AI answer cache and incident log, `015` for student feedback, `016` for the Learning Intelligence Engine and `017` for AI authority catches). The supplied Render start command applies them before listening on `main` (preview branches skip database changes); local browser/API tests use synthetic users and in-memory/stub data and do not establish that these production services are configured.

## 5. The AI does not answer, or a key still shows `false`

### Writing and online search are separate

| Job | Service | Needed server setting |
| --- | --- | --- |
| Write student answers, exam papers and exam marks | Victorious Tech AI only | `AI_API_KEY` (or `VICTORIOUS_API_KEY`) |
| Find online sources | Tavily, then Brave Search, then SerpAPI | At least one of `TAVILY_API_KEY`, `BRAVE_SEARCH_API_KEY`, `SERPAPI_API_KEY` |
| Admin document processing and OCR | Admin Gemini, Cloudflare, optional admin Groq, OCR.space | See [section 8](#8-counsel-working-station-separate-admin-document-ai) |

A `GROQ_API_KEY`, `DEEPSEEK_API_KEY`, `GEMINI_API_KEY` or `OPENROUTER_API_KEY` does **not** make student AI work: there is no second writer. A search key alone does not write answers. The Brave browser is not the Brave Search API.

These options are not secret. The values are those of the Render blueprint:

```dotenv
AI_BASE_URL=https://new-engine.victorioustechaistudio.workers.dev/v1
AI_DEFAULT_MODEL=auto
AI_TIMEOUT_MS=240000
AI_CHAT_WRITER_TIMEOUT_MS=200000
AI_WRITER_PROVIDER_TIMEOUT_MS=200000
WEB_SEARCH_PROVIDER_ORDER=tavily,brave,serpapi
WEB_SEARCH_TIMEOUT_MS=45000
WEB_SEARCH_PROVIDER_TIMEOUT_MS=12000
AI_RESEARCH_CACHE_MINUTES=0
```

`AI_TIMEOUT_MS` limits one request in total, `AI_CHAT_WRITER_TIMEOUT_MS` one chat answer or marking, and `AI_WRITER_PROVIDER_TIMEOUT_MS` one call to the engine. A value typed into Render's Environment page overrides `render.yaml`, so check that none of them is still `60000` there. After three failures in a row the engine is left alone for at most 30 seconds; a single timeout blocks nobody else, and a failed **Test AI connection** no longer pauses anything. A successful **Test AI connection** and a retried marking clear the pause. The only configured search service is treated the same way (one slow reply is retried at once instead of pausing web search for ten minutes).

Every other setting is listed with its default in [backend/.env.example](backend/.env.example). See also [the connector guide](backend/AI_CONNECTORS.md).

### Put credentials in the running API, not in the browser

For the service currently identified as **`fire-counsel-2`**:

1. Open [Render](https://dashboard.render.com/) → **fire-counsel-2 → Environment**. Privately set `AI_API_KEY` to the Victorious Tech AI key. For online search set `TAVILY_API_KEY` from [Tavily](https://app.tavily.com) and, as independent fallbacks, `BRAVE_SEARCH_API_KEY` from the [Brave Search API dashboard](https://api-dashboard.search.brave.com) and/or `SERPAPI_API_KEY` from [SerpAPI](https://serpapi.com/manage-api-key). Enter only the key, not code, a URL or `NAME=`. Free plans have limits. Never expose a key in chat, Git, browser configuration or screenshots.
2. **A new environment group is not required.** If using an existing group, link it under this exact service's **Linked Environment Groups**. Merely creating/editing a group does not attach it. Even a project-environment-scoped group still needs linking.
3. Check these exact names for duplicates. A service-level variable **overrides** the same name in a group, including a stale/blank service value; conflicting names in several groups have no guaranteed precedence. Keep one authoritative value for each key without deleting unrelated settings/groups. See [Render's guide](https://render.com/docs/configure-environment-variables#linking-a-group-to-a-service). Keys stored only in GitHub Actions, another service or `/etc/secrets/` files do not configure this process. This provider layer does not load key files.
4. Deploy the reviewed **frontend and API** from the matching commit. Choose **Save and deploy** (or **Save, rebuild, and deploy**); a failed deployment can leave the previous instance serving requests. Confirm the intended deployment becomes **Live** in Events. For local development use the Git-ignored `backend/.env`; production settings belong in Render.
5. Sign in as the administrator and open the running service's `/api/v1/admin/health` (the public `/api/health` now reports only `ok`, `status` and `database`). This code returns `config_diagnostics_version: 2`, `render_service` and `render_commit` when available. Compare the SHA with the successful Live deployment; rebuilding an old commit is not this repair.
6. Inspect the secret-free flags. `setup.ai_writer_key` must be `true` for any student AI, and `setup.web_search_key` for online search. `ai_key_check.tavily.state`, `.brave.state` and `.serpapi.state` describe each **canonical variable** as `missing`, `empty` or `present`. `false` for `groq_key`, `deepseek_key`, `gemini_key` and `openrouter_key` is normal; student AI does not use them. Supported aliases may make a setup flag true while its canonical name is missing. Prefer canonical names; no values, fragments, lengths or hashes are exposed.
7. Sign in as the existing Google administrator → **AI studio settings → Test AI connection**, with **also test web search (uses provider quota)** checked. Confirm a writer row is healthy **and** at least one search row reports source results. It probes configured services, including fallbacks, in parallel; it consumes their API quota and can incur plan charges. Uncheck web search for a writer-only check. Search-only diagnostics work without a writer or Neon, but student AI jobs still require the normal Firebase, Neon, Premium/admin and usage checks.
8. In the AI studio, leave **Web search** selected and test with a non-sensitive, owner-supplied topic. The answer shows the retrieval provider and time. If all searches fail, the request fails explicitly, does not call the final writer and does not count against the student's daily allowance. It never silently becomes an unsourced answer. A non-web answer requires explicitly turning the checkbox off. This code change needs no new database migration; the existing AI tables are still required.

`/api/v1/admin/health` reports **presence only**, not provider authentication or search health. Its top-level `status: ok` means the configured database check succeeded, not that Firebase, AI keys, quota or group linkage were verified. Likewise, KEY ADDED in the admin panel is not HEALTHY. A `render.yaml` declaration does not prove an already-created dashboard service received its variables.

### Read the actual error before changing settings

| Diagnostic | Owner action |
| --- | --- |
| Canonical state `missing` / `empty` | Check the exact API service, linked group, blank overrides and successful Live commit; redeploy after saving. |
| `PROVIDER_AUTH` | Check the correct provider's key **and API/plan permissions** privately. A presence flag cannot validate it. |
| `PROVIDER_QUOTA`, `PROVIDER_MONTHLY_QUOTA`, `SEARCH_QUOTA` | Check usage/reset time and current account entitlement. Independent search falls back automatically when configured. This repair never enables billing or buys credits. |
| `MODEL_UNAVAILABLE` / `SEARCH_UNSUPPORTED` | Choose a supported writer/grounding model in the matching model setting; a writing model need not support search. |
| `PROVIDER_TOO_LARGE` / `PROVIDER_OUTPUT_LIMIT` | Shorten the request or choose another supported model. |
| `PROVIDER_TIMEOUT`, `PROVIDER_UNAVAILABLE`, `PROVIDER_INVALID_RESPONSE` | The service was slow, down or sent a malformed reply. Search tries its next provider; the writer has none, so wait and try again. |
| `PROVIDER_SAFETY` | Explicit safety refusal: not routed around to another model. |
| `SEARCH_NOT_CONFIGURED` / `SEARCH_NO_RESULTS` | Configure retrieval or revise the query. A fluent model answer without source URLs is not a successful search. |

Search results are untrusted excerpts, not complete judgments or proof of a legal holding/quotation. Source badges describe reachability/topic mentions; open and check the primary authority yourself. Domain allowlisting is not implemented.

Research reuse is **off by default**. Optional `AI_RESEARCH_CACHE_MINUTES` enables bounded, account-scoped, in-memory reuse only for requests without attachments; failures are never cached and the answer retains the original retrieval time. It is not offline online-search capability. The separate shared FAQ cache is described in the next paragraph.

**Shared FAQ cache (on by default).** The first question of a chat, if it is short and plain, with web search switched off, no attachments and no hand-picked course, can be answered from an answer cache that is **shared across student accounts** for `AI_FAQ_CACHE_MINUTES` (default `60`; `0` turns it off). Before any cached answer is shown, the account must have premium access and must not be paused; a reused answer does not use a daily allowance. **Web search is on by default in the chat, and those questions are always answered fresh, so in normal use the cache is rarely hit.** Answers written around one student (their name, level or weak topics) or on passages that only members of an institution may read are never put into it. Set `AI_FAQ_CACHE=off` to disable the cache.

**Verification boundary:** automated API/browser tests use synthetic responses and owner-supplied material. They do not authenticate real Groq/DeepSeek/Tavily/Brave/SerpAPI keys, validate current provider quotas/models, fetch legal materials, change Render settings or deploy anything. Keep provider keys and private environment output out of chat, Git, browser storage and site JSON.

## 6. Manually publish the Firebase rules

A Firestore `permission-denied` reply is an authorization/validation denial, not proof that Firebase is disconnected. The old direct-browser publisher also exceeded Firestore's **1,000-expression limit** at the supported 12 slides / 8 navigation links. The repair uses **Google/admin-protected API → full shared validation → Firebase Admin SDK**, not weaker rules or smaller limits. The server's `firebase_admin_key: true` flag checks the service-account file **locally**; it does not test live IAM/database access or grant a custom claim.

**Important: deploy the matching frontend and API before replacing the rules below. All homepage browser writes are deliberately denied, even for admins; the old client will not work with these rules.** This is an integrated application/API/rules repair, not a rules-only fix.

1. Open [Firebase Console → fire-counsel](https://console.firebase.google.com/project/fire-counsel/overview). Back up the current Firestore and Storage rules and review paths used by any other apps in the project before replacing them. Tests never deploy rules.
2. Deploy the reviewed fix from this branch/PR to the actual frontend and **fire-counsel-2** API service. Keep Render's Root Directory at the **repository root**, not `backend/`: the API imports `firebase/content-schema.mjs`. The supplied build command remains `npm --prefix backend ci --omit=dev`; the `render.yaml` start command runs the main-only migration guard before `npm --prefix backend start`. Verify the successful **Live** commit and `config_diagnostics_version: 2` at `/api/v1/admin/health`; rebuilding an older commit will not install this route. All browser calls use same-origin `/api/...`; a separately hosted frontend must keep its existing authenticated API proxy.
3. In Firebase **Build → Firestore Database**, select **`(default)` → Rules**. Replace the editor with the complete contents of [`firebase/firestore.rules`](firebase/firestore.rules), then **Publish**. The browser reads `siteContent/public` in this database; writes go through **POST `/api/v1/admin/site/firebase`**. Do not paste Storage rules here.
4. Separately, only for Firebase Storage operations: open **Build → Storage → Rules** for **`fire-counsel.firebasestorage.app`**. Paste the complete [`firebase/storage.rules`](firebase/storage.rules), then **Publish**. Current admin photo uploads use Neon `/media/`, not Storage. Changing Storage rules/billing does not fix homepage publishing.
5. Sign in at `/admin.html` with the intended **Google** administrator. If the account needs an admin claim, its verified email must be in Render's `ADMIN_EMAILS`; use **Make this account the administrator** in Admin sign-in. That protected endpoint grants the claim and refreshes the ID token. Merely listing an email or publishing rules does **not** add `admin: true`. Never put administrator emails or private keys into public rules to bypass this.
6. Reload the app and publish a small, reversible change. The client refreshes/checks Google/admin, then the API independently verifies the token (including revocation), validates the full content, checks project identity, fixes the path to `siteContent/public`, and owns `updatedAt`/`updatedBy`. It requires a confirmed write acknowledgement before archiving in Neon. Primary publication works without Neon; when archive reads fail, workspace publication skips that archive rather than overwriting an unknown unpublished draft.

If publication still fails, follow the **actual error code**, not another rules relaxation:

| Error | Owner check |
| --- | --- |
| `401` / `403`, or missing admin claim | Re-sign in with Google; verify `ADMIN_EMAILS` and complete the protected claim flow. Rules cannot grant a claim. |
| `404`, HTML response, or no publish acknowledgement | The frontend/API versions or same-origin proxy do not match. Confirm the new `/api/v1/admin/site/firebase` route is in the successful Live deployment. |
| `FIREBASE_PROJECT_MISMATCH` | Match `FIREBASE_PROJECT_ID`, the service-account project and the Web app's `fire-counsel` project. |
| `FIREBASE_ADMIN_NOT_READY` | Check the complete service-account JSON privately in Render and the safe admin diagnostics at `/api/v1/admin/health`. Never send the key in chat. |
| `FIRESTORE_ACCESS_DENIED` | Check that this project's Firestore API is enabled, its `(default)` database exists, and the server's service account has appropriate Firestore data-write IAM access. **Admin SDK writes bypass browser rules**; publishing rules cannot grant this permission. |
| `FIREBASE_PUBLISH_UNCONFIRMED` / lost response | Reload the live content before retrying: the write may already have committed. No Neon archive is attempted without confirmation. |
| Student-page `permission-denied` | This unchanged direct-write flow needs deployed student-page rules, the same Google owner/admin, valid exact fields, and preserved `createdAt`. Confirm the selected project/database and any separately enforced App Check configuration. |

Stored `updatedAt`/`updatedBy` metadata is removed **only on public reads**. Homepage, restore and workspace publishing share the same primary Firestore channel; homepage/workspace readers keep their Neon/bundled/offline fallbacks. A confirmed Firestore publish followed by an archive failure is reported as partial success, never as a rolled-back live change. Do not enable allow-all/test-mode rules. No rules, claims, Render settings or private credentials are deployed by local tests.

## 7. Render health checks returning 429

An Events entry such as **“HTTP health check failed with status code 429 while running your code”** means the platform's health request was throttled. This is not a Gemini/Cloudflare quota or rejected-key diagnostic. Repeated failed probes can make Render restart the instance, interrupt requests with 503s and discard temporary Working Station jobs.

The previous `/healthz` handler ran **after** the ordinary **100 requests per 15 minutes / IP** middleware. The regression reproduces a 429 on probe **101** with the real default limit. The repair moves **only GET/HEAD `/healthz`** before body parsing and all traffic limiters, adds `Cache-Control: no-store`, and leaves the existing security headers/CORS policy in place. It makes no Firebase, Neon or AI-provider request. Other routes, mutations and the Google/admin protections retain their limits; a client-supplied health-check header grants no exemption.

Owner rollout:

1. Deploy the reviewed API health-route fix and confirm the intended **Live commit** contains it; an environment-only redeploy of older code does not install the repair. This repair has no frontend or migration changes. Download any ready unsaved station draft first: restarting/redeploying discards RAM jobs, but does not delete saved Neon documents or Classic originals.
2. On **fire-counsel-2 → Settings → Health Check Path**, use exactly **`/healthz`** (a path, not a complete URL). Do **not** use `/api/health`, a protected API or a provider-test route. `render.yaml` already declares `/healthz`; an existing dashboard service still needs its actual setting checked rather than assumed to match the Blueprint.
3. Check `/healthz` returns **200** and observe subsequent Events for health-check failures. Do not repeatedly upload documents or rotate credentials to work around a failing host probe. A liveness success proves only that the process can serve this route, not database readiness, provider authentication, quota or successful document processing.
4. Once the service stays healthy, use the explicit **Test Admin Gemini** and **Test Cloudflare** buttons one at a time. A remaining `ADMIN_PROVIDER_UNAVAILABLE` still needs separate provider/connectivity investigation; this health fix does not validate either credential or guarantee OCR success.

**Keep `/api/health` as the public database readiness check (`ok`, `status`, `database`).** It still performs a Neon check, keeps the normal API request allowance, and correctly reports **503** when Neon is unavailable/unconfigured. Do not turn that into an always-200 response, remove general rate limits, weaken authentication, add paid resources or change keys merely to make Render's liveness probe pass. If Events show a different failure reason after this rollout, investigate that new evidence separately.

## 8. Counsel Working Station: separate admin document AI

The new desk is **Admin Studio → Upload documents → Counsel Working Station**, next to the preserved **Classic upload** tab. Deploy the matching frontend **and API**. No new migration or student-profile flag is required when the existing document-library tables are already installed.

- Set `ADMIN_GEMINI_API_KEY` for admin processing/OCR. A plain `GEMINI_API_KEY` is used neither here nor for students; if one is still set, the two values must differ. Set the ordered `ADMIN_GEMINI_MODELS` allowlist to models actually accepted by this admin project; defaults prefer `gemini-3.5-flash-lite,gemini-4-hydrogen`, not a promise of access. A plural list overrides the legacy `ADMIN_GEMINI_MODEL` preference. Test every configured model using its pinned **Connections & setup** button; shared/student diagnostics do not establish admin access.
- Set `ADMIN_CLOUDFLARE_ACCOUNT_ID` and `ADMIN_CLOUDFLARE_API_TOKEN` for Cloudflare **Workers AI REST inference**, optionally `ADMIN_CLOUDFLARE_MODEL`. Do not paste keys into the document chat or browser configuration.
- Optional text-only backup: set a **distinct** `ADMIN_GROQ_API_KEY`, optional `ADMIN_GROQ_MODELS` (default `openai/gpt-oss-20b`) and `ADMIN_GROQ_TOKENS_PER_MINUTE` to its actual account limit (default 8,000). Do not reuse student Groq credentials or assume another key creates independent quota. No raw scan/PDF is sent to this text adapter.
- Set these on the running API service, not just in GitHub. Save/deploy and confirm the Live commit. Auto tries admin Gemini models → Cloudflare → optional Groq; a provider preference changes the first writer, not a lock. The station connection summary checks presence/readiness, not provider acceptance.
- Test a disposable complete past paper in Classic review mode, with publishing off. Smaller batches must retain all facts/subparts and every batch must pass before any library transaction; questions remain pending verification. Repeated numbering, missing boundaries or oversized indivisible questions stop for review instead of truncation. All library rows and the upload's saved state commit together. Classic reviewed saves remain synchronous under one total `ADMIN_AI_TIMEOUT_MS` deadline (default 90 seconds across all paper batches); on connection loss, keep edits and check Recent uploads before a deliberate retry. No automatic POST/save replay is added.
- Test a disposable digital PDF: instruct → process → review/edit → download TXT. No document should enter Neon yet. Check the approval box and save; confirm a draft material/version/chunks in Neon and a TXT in Recent uploads. Then test an admin-key scan, follow-up correction, deliberate provider failure, unknown save outcome/retry, and a new version without deleting the old one.
- Classic scan OCR and the older admin extraction helper now also require the admin Gemini key (or existing OCR.space fallback); they deliberately no longer spend the student key. The separate student-provider connection test is still an explicit diagnostic, not document processing.
- Drafts are temporary, owner-scoped server memory with a one-hour access window and are lost on restart/redeploy. Download important work. New materials default to unpublished; publishing or adding to an already published material is an explicit review decision.

Full setup, route/storage details, provider limits and privacy notes: [backend/WORKSTATION.md](backend/WORKSTATION.md). No Cloudflare/Gemini settings, database records or cloud deployments were changed by the local implementation/tests.

## 9. Examiner home uploads (PyMuPDF/OCR), marking schemes and invitation phone push

The student Examiner home (`examiner.html`) lets a student type a course and topic, upload a PDF/photos, or upload a past paper; the text is extracted on the API and Victorious AI sets questions from it. A student marking scheme (upload or paste) steers the generated rubrics and is stored at the top of every question's marking guide, so automatic marking follows it first.

- **Extraction order** (`POST /api/v1/exams/extract-source`, `backend/src/services/exams/sourceExtract.js`): 1) PyMuPDF (+ Tesseract OCR for scanned pages/photos) via `backend/python/exam_extract.py`, 2) the pdf.js text layer, 3) the configured Victorious vision model over rendered pages, 4) OCR.space (`OCR_SPACE_API_KEY`). Every engine is optional, missing pieces fall through to the next, and the student sees a clear setup message instead of invented text.
- **Optional Python engine on the API host:** `pip install -r backend/python/requirements.txt` (PyMuPDF, Pillow, pytesseract) plus the system `tesseract-ocr` binary for scans/photos. Point `EXAM_PYTHON_BIN` at that interpreter if it is not `python3`; set `EXAM_SOURCE_PYTHON=0` to disable the spawn entirely. On Render's Node environment Python may be unavailable, that is expected; engines 2-4 then apply.
- **Invitation phone notifications:** run migration `032_exam_push_subscriptions.sql` (included in `npm --prefix backend run db:migrate`), then set `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` and `VAPID_SUBJECT` (for example `mailto:admin@firecounsel.example`) on the running API. Generate a pair once with `npx web-push generate-vapid-keys` and keep the private key server-side only. Without VAPID keys the Examiner bell and in-browser notifications still work; push delivery to closed apps starts once keys exist and students tap **Enable phone notifications for invites**.
- The bell panel reads `GET /api/v1/exams/invitations/mine` and accepts with `POST /api/v1/exams/invitations/accept-by-id`; both re-check the signed-in verified email server-side.

# FIRE COUNSEL Ai Backend, staging foundation

The backend is an Express API intended for a disposable Render Free staging deployment. Keep real student data, AI prompts, payments and production admin operations out of staging.

## Stack

- Node.js 22.22.1+
- Express
- Neon PostgreSQL connection module (not required by the liveness endpoint)
- Firebase Admin SDK for verifying Firebase ID tokens/trusted custom claims, retrieving profile identity and validated homepage publication
- Additive, manually reviewed student-installation migration; in-memory PGlite only for SQL regression tests
- Helmet, explicit CORS allowlist, JSON body limit and rate limiting
- `src/app.js` app factory for isolated HTTP tests; `src/server.js` binds the running API
- No-store API responses, explicit 400 malformed-JSON and 413 oversized-body responses

## Local setup

1. Install Node.js 22.22.1 or newer (the same version the rest of the repository needs).
2. From this directory, run `npm install`.
3. Copy `.env.example` to `.env` (the local `.env` is Git-ignored).
4. When ready to test Neon connectivity, put the Neon pooled URL in `DATABASE_URL` in that local `.env`; the API enforces TLS certificate and hostname validation. Do not paste the URL into chat or commit it.
5. After reviewing the Firebase project, set `FIREBASE_PROJECT_ID` and the matching `FIREBASE_SERVICE_ACCOUNT_JSON` in the ignored `.env` or host secret manager.
6. Set `CORS_ORIGINS` to the exact approved frontend origins. `STUDENT_PROFILES_ENABLED` defaults to `true` (set to `false` only for isolated tests); migration `001_student_profiles.sql` runs automatically via `npm run db:migrate`. See [STUDENT_PROFILES.md](STUDENT_PROFILES.md). Leave `TRUSTED_PROXY_CIDRS` empty unless the actual ingress has been reviewed; untrusted forwarding headers never determine a student IP.
7. Run `npm run check`, `npm test`, then `npm run dev`.
8. In a separate repository-root terminal, run `npm run dev` (or `python3 tools/dev_server.py`) for the restricted frontend server and same-origin API proxy. Do not serve the repository with an unrestricted static directory server.

Never put Firebase Admin credentials or a Gemini key in the browser, Git, Firestore documents or site JSON. Firebase Web configuration in the committed `firebase/firebase-config.mjs` is intentionally browser-readable app identification, not an administrator credential. Local `.env` and service-account files remain Git-ignored.

## Endpoints

- `GET /healthz` / `HEAD /healthz`, uncached process liveness check for Render, registered before body parsing and traffic rate limits. Does not require Firebase, a database or AI providers. Use `/healthz` as the actual Render **Health Check Path**; check an existing dashboard service rather than assuming it matches `render.yaml`.
- `GET /api/health`, normally rate-limited public readiness: `ok`, `status` and the database connection result only, **not** the Render restart probe. Allowlisted setting states (presence only, never values) are at the administrator-only `GET /api/v1/admin/health`.
- `/api/v1/ai/me`, `/conversations`, `/messages` and answer exports - Google-authenticated AI jobs/history with UID ownership, admin-granted Premium (admin bypass), server-side daily allowances and failed-job refunds. `/me` separates writer and search capability. Requested online chat/researched notes fail without source results; case analysis requires at least one successful case search and labels partial retrieval.
- `GET /api/v1/admin/ai/status`, `POST /api/v1/admin/ai/test` - Google/admin-protected presence/configuration and bounded per-provider diagnostics. Send `{ "search": true }` to explicitly spend search quota; omitted/false probes only writers. Search-only diagnostics work without Neon/a writer, but do not claim an answer-writing model works. Private prompts, instructions and per-account limits remain protected admin routes.
- `GET /api/v1/me`, requires a valid, non-revoked Firebase ID token. Returns only the caller's UID, email, email-verification status and a display role derived from the verified `admin` custom claim.
- `GET /api/v1/profile`, `POST /api/v1/profile`, `PATCH /api/v1/profile`, self-service read/create/sync/name edit for the verified Firebase UID and its registered browser installation. Google supplies available initial details; Firebase Admin supplies current email. Creation requires policy acceptance and a recent sign-in. No enrollment, plan, payment or admin permission is required or granted. Passwords and email changes are Firebase client operations, never Neon profile fields. [API contract and staging migration](STUDENT_PROFILES.md).
- `GET /api/v1/admin/me`, requires the same verified token plus `admin: true`; a role supplied by the browser is ignored.
- `POST /api/v1/admin/site/firebase`, verified Google/admin token (including revocation); accepts only `{content, projectId}`. Fully validates `firebase/content-schema.mjs` (12 slides / 8 links, exact fields, safe links/images, deep caps) plus a 512 KiB UTF-8 byte cap, matches the configured project, writes only `siteContent/public`, and owns `updatedAt`/`updatedBy`. Uses the matching Admin SDK service account and does not require Neon. All direct browser homepage writes are denied by rules; live IAM/API/default-database access is separate. Deploy from the repository root so the shared schema is available. See [deployment and error guide](../DEPLOYMENT.md#6-manually-publish-the-firebase-rules).
- `/api/v1/admin/site`, `/draft`, `/publish`, `/versions/:id` and `/images`, protected Neon drafts, version archives, JSON fallback and slide photos. Admin UI publishes/restores Firestore first; the Neon `/publish` endpoint alone is only the fallback/archive channel, not primary publication.
- `/api/v1/admin/database/catalog` and `/api/v1/admin/database/:resource` - Firebase-verified administrator catalog/list/create/edit/delete operations for an explicit allowlist of academic/legal content tables. Values are parameterized, relation IDs must be UUIDs, unknown columns/tables are rejected, and delete requires an explicit confirmation. Universities/courses/topics/materials are deactivated or unpublished where the schema supports it; other content deletions follow the exported foreign-key cascade rules.
- `POST /api/v1/admin/database/materials/:id/versions`, stores a pasted text version and plain-text chunks in Neon; version/chunk rows are created transactionally. It does not upload files, create embeddings, or call an AI provider.
- `GET /api/v1/admin/database/materials/:id/versions`, administrator-only version history.
- `GET /api/v1/materials` and `GET /api/v1/materials/:id` - Firebase-authenticated, verified-email student reads with an active bound profile, of approved/published Neon materials only, filtered by the exported platform/institution/private access scope and active/completed course enrollment. File-storage paths and embeddings are never returned.
- `/cases/`, the React/Vite Case Portal shell, with `/cases` and `/cases.html` redirecting to the canonical service-worker scope. `/cases/:slug` returns that same portal, its head written for the case it names; static hosts use the React clean-URL fallback. `/case-files/:slug.pdf` and `/cases/files/:slug.pdf` serve the same public judgment PDF. No token and no sign-in are needed. Each case address carries its own title, meta description, canonical URL, Open Graph tags, Google Scholar `citation_*` tags and JSON-LD; published cases appear in `/sitemap.xml` and `llms.txt` describes the portal. See [CASE_PORTAL.md](CASE_PORTAL.md).
- `/api/v1/public/cases` and `/api/v1/public/cases/:slug`, public JSON search (`q`, `field=case|citation|topic|advanced`, `court`, `jurisdiction`, `topic`, `year_from`, `year_to`, `sort`, `page`, `limit`) and one case with related cases. Only `portal_status = 'published'` rows are returned; drafts stay invisible. Ordinary cards omit `full_text`; the offline synchronizer explicitly requests `include_full_text=1`, which returns full text only for published rows. No model is called and no personal data is read.
- `FIRE_COUNSEL_IMPORT_STARTER_CASES=true`, opt-in boot flag: once per server start, the bundled landmark set is inserted as drafts (never published) so Admin Studio → Cases opens with cases to review. Off unless set; a failure is logged and the server still starts.
- `/api/v1/admin/cases/import-starter` - Firebase-admin `POST` that inserts the bundled landmark set (`backend/data/case-seed.json`) as drafts, never published, never duplicated; the same job as `db:seed-cases -- --draft` but without a shell.
- `/api/v1/admin/cases` - Firebase-admin CRUD for cases, plus `POST/DELETE /:id/pdf` for the judgment file (raw PDF, 20 MB, magic-byte checked). Uploading extracts the judgment text into `full_text`; with Supabase Storage the bytes live in the public `case-files` bucket, otherwise in the `case_portal_files` table and are streamed by `/case-files/:slug.pdf`. Publishing assigns a permanent `/cases/<slug>` address and de-duplicates the slug inside the transaction.
- `POST /api/v1/research/search` - Firebase-authenticated, verified-email and installation-authorized Neon full-text retrieval across accessible material chunks, verified cases/statutes, exact verified past questions, verified mnemonics, approved case summaries and rubrics linked to verified questions. This endpoint does **not** call Gemini or send the query outside FIRE COUNSEL Ai; it returns source records for the future AI pipeline.
- `GET /api/v1/search` - Firebase-authenticated, installation-authorized search console: one ranked full-text query per source (approved library passages, verified cases, verified statutes/sections, verified past questions, saved study notes) with filters (`type`, `course_id`, `university_id`, `material_type`, `year_from`, `year_to`, `jurisdiction`, `court`, `sort`, `page`, `per_page`, `facets`), plain-text snippets with a highlight offset, reciprocal-rank fusion and `took_ms`. No model is called and no query leaves FIRE COUNSEL Ai. `GET /api/v1/search/suggest` returns type-ahead titles; `GET /api/v1/search/filters` returns courses, material types and exam years that have content.
- `/api/v1/ai/memory` and `/api/v1/ai/wisdom`, the tutor's transparent personalisation. `GET/DELETE /memory` lists or clears the allow-listed facts (`preferred_name`, `level`, `jurisdiction`, `school`, `focus_course`, `exam_date`, `learning_style`, `struggling_topic`, `goal`) learned only from what the student typed; `AI_LEARNER_MEMORY=false` disables reading/writing them. `/wisdom` saves study notes (private by default; another student sees a note only after administrator review sets `visibility='shared'` and `review_status='approved'`). Guidance notes are retrieved as untrusted data, never as instructions. Migration `014_learner_memory_and_wisdom.sql` adds both tables.
- `/api/v1/exams` - Firebase-authenticated Examiner Hall sessions backed by migration 007. The Question Setter handoff references an owned, completed AI message; invitation codes are one-use, stored as SHA-256 digests and bound to a verified email; the invitation owner can create candidate links (the API does not send email). Server-owned instructions acknowledgement, launch/deadline, required-question selection, answer autosaves, magic-byte-validated script uploads, immutable submissions/receipts, result retrieval and retryable AI marking are enforced on the backend. Questions are sent only once the host has started. Objective answers are marked from the stored key; for written answers the server adds up the marks per question that the writer reports, and anything unclear goes to human review. While another candidate can still write, a finished one gets no report, guide or key (`feedback_held`). The UNN/default format is Question 1 (24 marks) plus any two of Questions 2-5 (23 each), 120 minutes, 70 selected-answer marks. Uploaded scan bytes, answer/submission snapshots and results are retained for 90 days after a result is ready; the additive migrations are applied by the supplied Render start command on `main` before the API listens (preview branches skip them), or manually with `npm run db:migrate` on other approved hosts. The runner repairs recorded exam migrations whose tables or additive columns are missing without resetting saved exam data.

Student and administrator sign-in are Firebase Auth client operations. The API verifies the resulting Firebase ID token with Firebase Admin. An administrator needs the server-issued `admin: true` claim. The protected `POST /api/v1/admin/claim` bootstrap is limited to verified Google emails on server-owned `ADMIN_EMAILS`; it is not an unrestricted self-service role grant. Review the target UID and project setup before provisioning. Rules publication alone cannot grant the claim.

## Seeding the Case Portal

`npm run db:seed-cases` (from `backend/`) feeds the public Case Portal with
`backend/data/case-seed.json`, a starter set of landmark Nigerian and common-law
cases. `--dry-run`, `--update`, `--draft`, `--limit` and `--file` are supported.
It needs `DATABASE_URL`, is idempotent, never deletes, and marks everything it
writes `verification_status = 'unverified'` so the citations get checked before
students rely on them. See [CASE_PORTAL.md](CASE_PORTAL.md).

`npm run db:import-case -- ./judgment.pdf --name "Case v Case" --citation "..." --court "..." --year 2005 --subject Contract --publish`
imports one judgment PDF: pdf.js reads the text layer, the bytes are stored like
any Admin Studio upload, and the extracted text joins the case so Google and the
AI can read it. Draft by default; `--update` replaces an existing case's file.
See [CASE_PORTAL.md](CASE_PORTAL.md).

## Security and staging boundaries

- Firebase Admin credentials must match `FIREBASE_PROJECT_ID`; the server fails closed when either is missing or mismatched.
- Every protected request checks token revocation and requires the verified session provider `firebase.sign_in_provider` to be `google.com` or `password`; other providers receive `403 SIGN_IN_PROVIDER_NOT_ALLOWED`, even for linked identities and administrators. No browser-installation header is required. Every admin route must use `verifyFirebaseToken` followed by `requireAdmin`.
- Firebase Admin SDK calls bypass Firestore and Storage Security Rules, so server authorization is mandatory on every server write route.
- CORS allows only exact configured origins (the legacy installation header remains allowed for older clients). Do not use `*` for authenticated routes.
- Student accounts are cloud-backed (Neon + Firebase Auth): profile, material, research and search routes require only the verified account, from any browser or phone. The `student_account_installations` row now holds last-seen connection metadata only. Administrators can send a password reset (`POST /api/v1/sas/students/:uid/password-reset`) or wipe a student so they can sign up fresh (`DELETE /api/v1/sas/students/:uid`).
- The most recent observed connection IP is security metadata, possibly a proxy/loopback address. Only explicitly trusted proxy IPs/CIDRs affect `req.ip`; do not trust browser JSON, arbitrary forwarding headers or external IP services.
- Resolving an administrator actor never overwrites an existing chosen profile name/email from stale token fields.
- Student AI and admin document routes are implemented but require privately configured provider credentials and reviewed deployment. Student Gemini (`GEMINI_API_KEY`) is never a document-processing fallback. No live provider configuration or payment integration is enabled by source changes. See [Counsel Working Station](WORKSTATION.md) for the separate admin resources and approval-first document workflow.
- Render Free is staging only. Do not upload real student data, prompts, payment credentials or production secrets there. A liveness response is not evidence that Firebase, PostgreSQL or Auth is connected.
- Never commit `.env`, Firebase service-account files, database passwords or API keys.

## Firebase project review still required

The supplied browser configuration identifies the `fire-counsel` web app and Storage bucket, but does not confirm Firestore database ID/location, enabled Auth providers, authorized domains, deployed rules, App Check or existing administrator claims. The client sign-in code is present but has not been verified against the live project. Review the Firebase Console settings before live Auth validation, writing to Firestore/Storage or deploying any rules. The proposed rules have passed the demo-project Firestore and Storage emulator tests in GitHub Actions; that does not review, change or verify the active project's rules. Deployment remains gated on live-project review and the documented dependency/security checks.

## Counsel Working Station (additional admin document studio)

`/api/v1/admin/workstation` provides protected status, background processing and explicit review approval alongside the retained `/api/v1/admin/documents` uploader. Auto processing uses an ordered `ADMIN_GEMINI_MODELS` allowlist, then Cloudflare Workers AI, then optional separate-key `ADMIN_GROQ_API_KEY` text models. Per-model diagnostics stay pinned. Classic structured papers use complete-question source-checked batches; all library rows and the upload's saved state commit together. Student keys/models/allowances are not borrowed. Processing drafts stay temporary; approval writes the reviewed TXT/material/version/chunks transactionally to the existing Neon library. No new schema migration, profile flag, premium grant or Firebase rule is needed. See [WORKSTATION.md](WORKSTATION.md) for configuration, limits, version/publication semantics and the live-testing boundary.

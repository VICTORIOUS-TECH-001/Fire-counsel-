# Counsel Working Station, admin document desk

Open **Admin Studio → Upload documents → Counsel Working Station**. The adjacent **Classic upload** tab keeps the existing uploader, recent uploads, original-file downloads, review editor and structured case/past-question imports. No existing material or version is deleted by this addition.

## Workflow

1. Sign in with the existing Google administrator account. Every station API request independently verifies the revoked-token/provider checks and the `admin: true` claim; a browser state or role field cannot authorize it.
2. Attach one **PDF, TXT, JPG, PNG or WEBP** document, or paste source text. Choose **Extract only**, **Clean & correct**, **Format document**, or **My instructions**. Enter the requested processing instructions in the chat-style composer.
3. Processing runs as a background job. Digital PDF/TXT extraction is local and makes no AI call. Scan OCR uses the **admin** Gemini key (or the existing optional OCR.space fallback for eligible small scans). Correction/formatting uses the ordered **admin Gemini models → Cloudflare Workers AI → optional admin Groq** in Auto mode. A provider preference changes the first text provider, not a lock: an unavailable model/provider automatically fails over to the next configured compatible admin writer. Results show the actual writer and a fallback warning; the student key is never used.
4. Read and edit the resulting text, compare it with the source text, and give follow-up instructions. Follow-ups send the current edited text rather than uploading/OCR-reading the PDF again. Missing-page/truncation warnings carry forward to follow-up drafts. Long documents are processed in numbered sections, not one global reasoning pass; check transitions and use smaller sections for instructions requiring whole-document context.
5. **Download .txt** at any time after processing. No document, original PDF, chat history, or library text is persisted to Neon by the processing step.
6. Choose the title, optional course and material type, or choose **New version of a material**. Check the explicit review approval. An incomplete result needs an additional acknowledgment. Editing the text/destination revokes prior approval.
7. Click **Approve & save to Neon**. The API saves the reviewed UTF-8 TXT, material/version and page-numbered searchable chunks together in **one transaction**. New materials default to **draft/pending**, not published. The separate publication checkbox is an explicit choice. A new version preserves earlier versions and follows the existing material's visibility; if that material is already published, the new version can be used immediately by student AI.

The station imports reviewed documents as materials (including case-judgment or past-question *text*) or material versions. It deliberately does not run another model to invent structured case/exam fields after approval. Use the retained Classic uploader for structured `legal_cases` / `past_questions` imports and verify those records separately.

## Configure separate resources privately

Set these in the environment of the **API service that serves this website**, not in browser JavaScript, site JSON, prompts, Neon rows or GitHub-only secrets. In Render, use that service's **Environment → Save and deploy** and confirm the deployment is Live. Existing linked environment groups work; avoid conflicting blank/stale service-level overrides.

| Setting | Purpose |
| --- | --- |
| `AI_API_KEY` | Victorious Tech AI key for **student chat and Examiner**. Set this only on the API server; `VICTORIOUS_API_KEY` is accepted as an alias. The default engine URL is `https://new-engine.victorioustechaistudio.workers.dev/v1` and the default model is `auto`. |
| `AI_BASE_URL` / `AI_DEFAULT_MODEL` | Optional Victorious-compatible API base and model; defaults are the URL and `auto` above. Legacy `AI_WRITER_PROVIDER_ORDER` settings are ignored: student chat and Examiner do not fail over to Gemini, Groq, DeepSeek or OpenRouter. |
| `ADMIN_GEMINI_API_KEY` | Separate admin-only Gemini key for Admin Studio document processing, scan OCR and retained admin extraction/import helpers. Student credentials are not used. |
| `ADMIN_GEMINI_MODELS` | Exact ordered allowlist of up to four admin Gemini model IDs, comma-separated, with duplicates removed. Default preferences: `gemini-3.5-flash-lite,gemini-4-hydrogen`. These IDs were observed in shared diagnostics, **not accepted by the admin project here**; test each with the admin key. Independent of student `GEMINI_MODELS`. Invalid lists fail closed; URLs/keys are not models. |
| `ADMIN_GEMINI_MODEL` | Legacy singular preference. If no nonempty plural list is set, this model is tried first, followed by the default models (deduplicated). A nonempty plural list overrides it exactly; set a one-item list to allow only one Gemini model. |
| `ADMIN_CLOUDFLARE_ACCOUNT_ID` | Cloudflare account ID, 32 hexadecimal characters. Not a token, Worker URL or database URL. |
| `ADMIN_CLOUDFLARE_API_TOKEN` | Secret API token authorized to run Workers AI for that account. |
| `ADMIN_CLOUDFLARE_MODEL` | Optional Workers AI text model; default `@cf/meta/llama-3.3-70b-instruct-fp8-fast`. Choose a model actually available to the account. |
| `ADMIN_GROQ_API_KEY` | Optional **distinct admin-only** Groq text credential. Student keys/aliases are never borrowed and an identical credential is refused. A separate account/project is needed where the provider scopes quota to an account/project. |
| `ADMIN_GROQ_MODELS` | Exact ordered list of up to four Groq text model IDs. Default `openai/gpt-oss-20b`; `openai/gpt-oss-120b` can be added only after an admin-key acceptance test. No shared `GROQ_MODELS` inheritance. |
| `ADMIN_GROQ_TOKENS_PER_MINUTE` | Admin input-plus-output reservation, default 8,000, bounded 2,048-1,000,000. Set only to the actual admin account limit. Oversized prompts fail locally without removing source text; output still must pass completeness checks. Student token settings are not inherited. |
| `ADMIN_AI_TIMEOUT_MS` | One total deadline per station text section/Gemini OCR batch, and **one total across all batches of a Classic past-paper import**; default 90 seconds, clamped to 5-240 seconds. Remaining time is fairly shared across compatible models/providers, never restarted per attempt. Existing OCR.space fallback retains its separate 120-second transport deadline. |
| `DATABASE_URL` | Existing Neon PostgreSQL connection string for approved saves. This is not the management `NEON_API_KEY` used by the PR-preview workflow. |
| `OCR_SPACE_API_KEY` | Server-side OCR.space key. The optional fallback supports small admin scans; Examiner Hall uses it for uploaded answer scans (OCR.space receives each original scan). The current OCR.space helper limits requests to 1 MB, so larger pages remain preserved but are flagged for human review. Never put this key in frontend code or chat. |

**A new key is not a new quota.** Gemini quotas/billing can be project-scoped, so use a **separate Google AI Studio/Cloud project** for independent admin quota. Two keys from one project may still compete for the same allowance. Cloudflare quota/billing similarly belongs to the configured Cloudflare account. This change separates workload routing; it does not promise free usage or reduce the number of calls required for a scanned document.

### Gemini

1. In Google AI Studio, select/create the intended **separate admin project** and create its API key.
2. Set `ADMIN_GEMINI_API_KEY` privately in the running API service. Student Gemini is not used by chat or Examiner.
3. Set `ADMIN_GEMINI_MODELS` to models actually available to that project, in priority order. The legacy singular setting still works as described above. Do not assume a model's availability or quota from another project; review provider billing, quotas, document handling and regional availability.
4. Deploy the updated API and frontend. Open **Connections & setup → Test Admin Gemini** for the first configured model and the named additional-model buttons for every backup. Each is one pinned text acceptance check; then process a disposable small scan. Status is only a presence check; even a successful text probe does not prove OCR or a large document fits the project's limits.

### Cloudflare Workers AI

This implementation uses the **Cloudflare Workers AI REST API**, not an arbitrary custom Worker endpoint. No custom Worker deployment or browser-visible Cloudflare token is required.

1. In the Cloudflare dashboard, select the intended account and open **Workers AI → Use REST API**. Follow the [official REST setup](https://developers.cloudflare.com/workers-ai/get-started/rest-api/).
2. Use **Create a Workers AI API Token**, keep it private, and copy the **Account ID**. If creating a custom scoped token instead, the documented permissions are **Workers AI - Read AND Edit** for the intended account. Do not use or share a global API key.
3. Set `ADMIN_CLOUDFLARE_ACCOUNT_ID` and `ADMIN_CLOUDFLARE_API_TOKEN` in the API service. Optionally select an available text model with `ADMIN_CLOUDFLARE_MODEL`.
4. Deploy the updated API and frontend, open **Connections & setup → Test Cloudflare**, then process a disposable digital PDF/TXT with **Cloudflare Workers AI** selected. The server calls only `https://api.cloudflare.com/client/v4/accounts/<id>/ai/run/<model>`; upstream redirects are refused and credentials are sent in a header, not the URL.

Cloudflare processes **extracted text**, not raw PDF bytes in this adapter. A scan/photo first needs admin Gemini or the optional OCR.space fallback. The UI explains this extra OCR step and shows the extraction method and writing provider. The existing **AI studio & prompts** provider test remains an explicit diagnostic of the *student* service; it is not the admin document provider and only makes calls when requested.

### Optional admin Groq

Set `ADMIN_GROQ_API_KEY` privately as a distinct Admin Studio credential. Optionally set `ADMIN_GROQ_MODELS` and the actual admin token allowance. Test each configured model under **Connections & setup** before using disposable extracted text with **Prefer Admin Groq**. The adapter calls only `https://api.groq.com/openai/v1/chat/completions`, refuses redirects and uses a header credential. It performs no model discovery or web search and cannot read raw scans/PDFs. New settings are included in `.env.example` and Render's template; nothing edits the running service automatically.

Student chat and Examiner now call only Victorious Tech AI, using `AI_API_KEY`/`VICTORIOUS_API_KEY`, `AI_BASE_URL` and `AI_DEFAULT_MODEL`. Student Gemini/Groq/DeepSeek/OpenRouter credentials and legacy writer-order settings cannot enable or be used as student writers. Admin Studio keeps its own separate Gemini, Cloudflare and optional Groq configuration; never point those settings at student credentials.

## Automatic processing failover

- Auto text order is **configured admin Gemini models in order → Cloudflare → optional admin Groq models in order**. A selected provider is tried first, then the remaining providers in that same order. Each compatible configured model is attempted at most once per generation, with the **same complete source and instructions**. Explicit lists are exact; no unlisted model is appended. Missing preferences do not disable another configured writer.
- Outages, network/deadline failures, auth/model/quota errors and empty/unusable replies can move to the next model/provider. Complete-object, nontruncated JSON and server-owned case/paper validators run **inside** the chain, before acceptance or library transactions. Source-incomplete paper output can therefore try another model too. The actual accepted provider/model and every failed/skipped candidate's safe code/HTTP status are disclosed; no student registry or key is used.
- Every model/provider shares one bounded generation deadline, including stalled error/success bodies and transports ignoring cancellation. It is not a fresh 90 seconds per model. A paper passes only its **remaining whole-paper budget** to each batch. Ordinary station text truncation still requires incomplete-result review. Recognised safety refusals are terminal, never routed around (including Groq).
- Availability/timeouts cool down for **30 seconds**; auth/model/quota/eligibility failures for **60 seconds**. Circuits are process-local, bounded to 64 entries, isolated by credential/model/account and text/OCR capability. Rotation is immediately eligible. Account/project restrictions skip sibling models; model-specific quota/outage/missing-model errors can try siblings. Invalid document JSON/size is not a global outage. A restart clears circuits; a cooldown is not a quota-reset guarantee.
- Raw scans/photos use **admin Gemini models only**, followed by eligible existing OCR.space fallback when configured. They never go to text-only Cloudflare/Groq. OCR.space free-plan limits remain 1 MB / 3 PDF pages. No shared/student Gemini, Groq, DeepSeek or OpenRouter credential is borrowed.
- Exhaustion reports `ADMIN_PROVIDERS_EXHAUSTED` with safe per-model categories and HTTP statuses; a sole candidate keeps its classified error. Source text/original files and earlier station drafts remain available. Structured questions stay **pending** and cases **unverified**. Optional case-metadata failure still saves judgment text with a manual-entry warning, not invented fields. No upload, job, approval or database save is automatically replayed. Multiple models on one project can still share eligibility/quota; failover cannot create capacity or repair credentials and actual attempts may be billed.
- Connection tests are **pinned to one configured model**, bypass processing cooldowns and never substitute a healthy sibling/provider. Status remains a no-inference presence/readiness check, not live provider health.

## Complete-question paper batches (Classic upload)

The old single request of the first 120,000 characters and silent 60-question / 30,000-character question truncation are removed from structured paper imports.

1. The planner preserves the complete supplied text in order. It recognises new-line top-level numbers (`1.`, `1)`, `(1)`, `Question 1`, `1(a)` / `1 (a)`), not alphabetic subparts or page breaks. A leading `4(b)` continuation keeps all following facts until the next top-level question. The normal batch target is **6,000 characters**; a single complete question can exceed that target up to **24,000**. It is never split at a paragraph/page inside its problem.
2. Repeated/reset numbering, a long unnumbered source or a question over the explicit limit stops for manual review **before inference**, not a guessed partial import. Separate complete papers/sections, retain shared problem facts, or save an unusually long indivisible question as complete library text. Limits: **2,000,000 source characters**, **400 batches**, **24,000 characters per indivisible question including any lead-in**. Numbered facts and unusual layouts still need human review; this is conservative boundary recognition, not a guarantee that every exam layout is understood.
3. Each response must preserve all question facts, punctuation, numbers, subparts and initial instructions in source order, without omissions, duplicates or invented text. Only whitespace/layout, top-level labels and page-marker formatting may differ. Accepted question bodies/header text are recovered from the **original source**, not a paraphrased AI transcription. An unrecognised narrative lead-in cannot be moved into metadata instead of its question. Metadata conflicts between batches are left blank with a warning. Questions remain pending verification.
4. All batches finish and pass validation **before any library transaction**. A later missing subpart, exhausted provider chain or total deadline failure creates no partial material/version/chunks/questions. The original Classic file and ready review source stay available; browser edits are retained on failed saves. A deliberate retry processes the complete reviewed paper, not an automatic save replay.
5. The library rows **and upload's saved status/result/reviewed text** commit in one transaction. A final status-update failure rolls everything back. A row lock after inference prevents concurrent deliberate saves of one ready upload from creating duplicate library rows; AI is never called under the lock. This is not a distributed AI-job deduplicator: concurrent requests may still spend inference quota before only one save succeeds.

Initial Classic extraction/auto-import remains background work. **Classic's reviewed Save to library remains a synchronous request**, bounded by the single paper deadline; it has not become a durable asynchronous processing system. Proxy/connection loss can still leave a save outcome unconfirmed while the server finishes. Keep the edited source, check **Recent uploads** before deliberately retrying, and do not upload another copy. Start with a disposable small complete paper before testing a long paper; station correction/formatting still uses its existing page/text sections and is not this structured-import batching flow.

## Connection tests and upload recovery

**Deploy both the API and the frontend** to use the repair. A configured label does not prove credentials, model availability or quota. Public `/api/health` and the retained **AI studio & prompts** test describe the student service; they are not the admin inference test.

Inside the station, expand **Connections & setup**:

- **Refresh status** checks admin setting presence and Neon library-table readiness. It never calls an AI provider. Canonical setting states explain missing/blank values, invalid formatting and an identical refused student/admin key, without returning any credential, account ID, hash or key fragment.
- **Test Admin Gemini**, **Test Cloudflare**, **Test Admin Groq**, and the additional named-model buttons each send **one small request only to that selected configured model**. There is no sibling-model/provider fallback, student key, document upload or Neon access. It may use provider quota/billing. The server enforces six test requests per verified administrator per 15 minutes and a 5-20 second deadline (at most 20 seconds, using a shorter configured admin deadline where valid).
- The protected endpoint is `POST /api/v1/admin/workstation/providers/test` with `provider` (`gemini`, `cloudflare` or `groq`) and optional `model`, for example `{"provider":"gemini","model":"gemini-3.5-flash-lite"}`. Omit `model` to pin the first configured model. Unconfigured model IDs, URLs, unknown fields and client-supplied keys are rejected. Google sign-in, revoked-token checks and the administrator claim are required before the test or its UID allowance.
- Success confirms a small text response, **not** scan/image support, complete transcription, remaining quota for a large PDF, or Neon write permission. Provider errors preserve safe HTTP status categories: auth/permissions (`ADMIN_PROVIDER_AUTH`), model access (`ADMIN_MODEL_UNAVAILABLE`), quota/allowance (`ADMIN_PROVIDER_QUOTA`), timeouts (including upstream HTTP 504), or availability/network failures. Explicit Google eligibility/verification signals become `ADMIN_FREE_TIER_UNAVAILABLE`, `ADMIN_VERIFICATION_REQUIRED` or `ADMIN_PROJECT_RESTRICTED`, with fixed guidance; a generic 400/403/503 is **not** labelled a definite free-tier block or a requirement to buy credits. Raw provider messages, quota resource names, request IDs, keys and account identifiers are never returned. Two keys in one Google project do not bypass project restrictions.

### When progress shows 429 or 503

- **Do not upload another copy of a Classic file already marked Reading.** A failed list/status request does not establish that processing stopped. API throttles now include a JSON error code, `Retry-After` and `retry_after_seconds`; a bare 429 is not evidence of Gemini quota.
- Station checks reuse the **same job ID**. Classic refreshes the **existing upload list**. Transient network failures and HTTP **429/502/503/504** get at most five scheduled recovery checks with 2/5/10/20/30 second backoff, never earlier than `Retry-After`. Holds longer than 15 minutes pause for manual follow-up rather than being shortened.
- Hidden document tabs/admin panels stop recurring checks. Returning resumes the existing read after any remaining wait; it does not reset an exhausted retry budget. After exhaustion, choose **Check progress** (station) or **Refresh** (Classic). Only a successful status response or an explicit manual check resets that recovery budget.
- Job creation, raw uploads, provider tests, retries that launch AI, approvals and saves are **never automatically replayed** by this recovery. An uncertain station save retains the exact frozen approval for a manual idempotent retry. A lost RAM job returns `DRAFT_NOT_FOUND` with restart/expiry guidance; it is not silently recreated. Source/previous draft text still in the page is retained.
- A job returned as `failed` is terminal, not a status-transport error. Admin provider errors also survive scan OCR so a provider quota/auth/model failure is distinguishable from an API ingress failure. Review the code/message before deliberately retrying that document.
- If Render Events explicitly show **HTTP health check failed with status code 429**, the host probe, not necessarily any AI provider, was throttled. Deploy the liveness-routing repair and confirm the service's **Health Check Path is `/healthz`**, not `/api/health`. GET/HEAD `/healthz` bypass traffic limiters and dependencies; `/api/health` keeps its database/readiness checks and ordinary rate limit. See the [health-check rollout guide](../DEPLOYMENT.md#7-render-health-checks-returning-429). This fix does not validate admin Gemini/Cloudflare credentials or explain every 503.
- Persistent **503** still requires the API service's Render events/runtime logs. An ingress outage, instance restart/sleep, Firebase Admin availability or resource problem cannot be repaired by adding an AI key. A redeploy/restart discards station RAM drafts; Classic originals remain in Neon and interrupted imports can be retried explicitly after their status is checked. Use one API instance for the current in-memory station; it is not a durable, distributed job system.

### Separate API allowances

All protected admin routers share one verified-UID read/write limiter **after** Firebase verification and `requireAdmin`. The existing bootstrap-claim exception first checks the verified Google email against server `ADMIN_EMAILS`; request-body/header identity assertions never qualify. Students have their own allowances and cannot spend an admin UID's.

| Allowance | Default per 15 minutes |
| --- | --- |
| Admin GET/HEAD reads, shared across admin routes | 3,600 per verified UID |
| Admin changes (including document creation/approval), separate from reads | 300 per verified UID |
| Explicit admin-provider tests (also count as changes) | 6 per verified UID |
| Pre-auth denied/unknown admin requests | 300 per connection IP |
| Signed-in students | 600 per account; examination requests separately 900 |
| Requests without a sign-in | 100 per connection IP; the public course list 600 |
| Requests with an invalid sign-in | 300 per connection IP |

Ordinary authorized polling and UID-throttled replies do not spend the failed-auth IP budget. The IP guard remains in front of authentication to protect token verification from anonymous/forged traffic; it is not bypassed merely by supplying an Authorization header. These process-local API limits do not change provider quotas, database budgets, student Premium or Google/admin authorization.

## Neon and version compatibility

The approval flow reuses the existing `uploaded_files`, `materials`, `material_versions`, `material_chunks`, `site_images`, `courses` and administrator-actor tables. **No new migration, database reset, student-profile flag, Firebase rule or role grant is introduced.** If existing document-library schema is missing, review/apply the existing migrations (including `003_site_and_documents.sql`) through the owner deployment guide. Do not enable `STUDENT_PROFILES_ENABLED` merely to display identity or use this admin desk.

Saving respects `FILE_STORAGE_LIMIT_MB`. A short transaction serializes upload-budget checks/approvals, inserts a TXT upload, writes the library/version/chunks and marks the upload saved. A failure rolls back all of these writes. A stable job UUID is the approval identity, so double clicks and retries of the same save do not create extra versions, even if the acknowledgement was lost. The UI freezes the exact approval on uncertain transport/5xx replies and offers **Retry the same save**; check **Classic upload → Recent uploads** before creating a different job if a restart lost its temporary state.

The TXT appears in Recent uploads with method **Reviewed in Counsel Working Station**. Its download is the approved text, **not the original PDF**. Original-file retention/download remains a Classic upload feature. Existing student visibility, Premium, Google-only access, installation checks and quota enforcement are unchanged.

## Temporary drafts and limits

- Draft jobs are **owner-scoped server memory**: not Neon, browser localStorage/sessionStorage/IndexedDB, or a service-worker cache. They have a one-hour access window after processing, are periodically pruned, and disappear on restart/redeploy/Render sleep. Download important results before leaving.
- Limits: one file up to **8 MB**, at most **80 PDF pages**, **180,000 source characters**, **6,000 instruction characters**, and **360,000 edited-result characters**. Split larger documents or use Classic upload where appropriate.
- One document job processes at a time, at most two active jobs per administrator, with a bounded global queue/draft reservation. This protects the small API instance; it is not a provider quota increase.
- Changing admin accounts or signing out clears the browser editor, attachment, chat, options and statuses immediately. Late status/save replies cannot repopulate another account. Cancelling/new work deletes only the temporary draft, never saved materials or earlier versions. A provider request already in flight may finish/bill even after cancellation; later processing sections are stopped.
- Names, source/output text, provider messages and instructions are rendered as text, never executable HTML. The model has no database tools or arbitrary URL fetch capability. Its output cannot authorize a save or publication.
- Missing pages, OCR errors or provider length limits are surfaced for review. AI correction is not a guarantee of a faithful legal transcription: compare citations, figures, page markers and every substantive passage with the source.

## Local verification and live boundary

Backend tests use stubbed provider HTTP responses and local PGlite SQL. Browser tests use synthetic accounts and stubbed API boundaries with external requests blocked. They exercise credential isolation, explicit provider probes and deadlines, verified-UID/read-write budgets, JSON throttles, same-job/list 429/503 recovery and retry exhaustion, no mutation replay, source validation, ownership, cancellation/expiry, incomplete-result approval, atomic saves/rollback/budget/idempotency, preserved versions, mobile layout, TXT downloads, follow-ups and account-change races. Backoff tests advance a fake clock at exact production deadlines; they do not sleep or rerun whole tests. They also exercise per-model failover/pinned tests, two-way admin Groq isolation, a >120k/70-question import, exact source/subpart restoration, late-batch failure with zero partial writes, final-status rollback and concurrent Classic approvals. They do **not** validate live Cloudflare/Gemini/Groq credentials, real Neon permissions or a production deployment. Configure/review those privately and test disposable documents first.

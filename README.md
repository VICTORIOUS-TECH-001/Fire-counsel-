# FIRE COUNSEL Ai, legal learning PWA

“Ignite your legal intelligence.” An AI-powered Nigerian law-student platform with a public homepage, AI legal studio, voice-guided examinations, legal library, Google and email/password Firebase sign-in, student profiles, and a server-authorized Neon content editor.

**Local tests are not live-project approval.** The browser's public Firebase settings are in `firebase/firebase-config.mjs`; the server's credentials (Firebase Admin, Neon, AI keys) are never in this repository. Read [STATUS.md](STATUS.md) for the latest test results, integration limits, and remaining release gates. Render Free remains **disposable staging only**, never a place for real student data, prompts or payments.

**Owner setup:** [Account access, admin usage and Neon steps](DEPLOYMENT.md), plus [AI and search setup and diagnostics](DEPLOYMENT.md#5-the-ai-does-not-answer-or-a-key-still-shows-false).

**AI intelligence upgrade:** [AI_UPGRADE.md](AI_UPGRADE.md) covers the tutor that remembers the student, one-question clarification, saved study wisdom, the filterable search console (`/api/v1/search`) and the straight answer on whether LangGraph or pgvector is needed (it is not, for this release). The **Learning Intelligence Engine** adds evidence-based mastery, misconception tracking, revision scheduling, safe authority approval, AI-detected authorities that wait in the admin review queue, and bounded tutor awareness; see [docs/learning-intelligence.md](docs/learning-intelligence.md).

## Run the app safely

Requirements: Node.js **22.22.3+**, npm, and Python 3. Install each package's locked dependencies:

```bash
npm ci
npm --prefix backend ci
npm --prefix firebase ci
```

Start the API in one terminal:

```bash
npm --prefix backend start
```

Start the website in another:

```bash
npm run dev
```

The website listens on `0.0.0.0:8080`; the API listens on `0.0.0.0:4000`. On your own machine, open `http://localhost:8080/`. In a hosted workspace, use the website's live-preview URL, not `localhost` in your browser.

| Page | Path | Purpose |
| --- | --- | --- |
| Public homepage | `/` | JSON-driven content, slideshow, articles, legal-links directory |
| AI studio | `/ai.html` | Google sign-in required; AI use additionally requires admin-granted Premium (admins bypass the paywall) |
| Examiner | `/examiner.html` | Google sign-in required; set up a paper, invite candidates, and sit the timed examination |
| Results Centre | `/exam-results.html` | Google sign-in required; receipts, marks and examiner reports of your own examinations |
| Account access | `/auth.html` | Google or email/password sign-in, account creation and password reset; records stored online (Firebase + Neon), never browser-bound |
| Student profile | `/complete-profile.html` | Self-service student registration, Fire Counsel Student ID, name edits and installation status; no courses/payments required |
| Admin studio | `/admin.html` | Website draft → preview → publish, document uploads (PDF/Word/photos), Database data, AI settings, all server-protected |
| API and environment health | `/api/health` | Public readiness: `ok`, `status` and the Neon connection status. Allowlisted setting states (presence only) are admin-only at `/api/v1/admin/health` |

An admin-first preview is available with `npm run dev:admin` on port 8093. Both preview servers use the same restricted file server and loopback-only API proxy. Optional port overrides:

```bash
python3 tools/dev_server.py --port 8082 --api-port 4002
```

**Do not use `python3 -m http.server` from this repository.** It can expose `.env`, Git metadata, backend source and installed dependencies. The supplied helpers serve only frontend files/assets and proxy `/api/*`. They are development tools, not production servers. Production hosting must publish only frontend assets and provide an authenticated, same-origin API proxy.

## AI answers and online search

- **Student writer:** Victorious Tech AI only, shared by chat and Examiner. Configure `AI_API_KEY` (or `VICTORIOUS_API_KEY`), `AI_BASE_URL=https://new-engine.victorioustechaistudio.workers.dev/v1`, and `AI_DEFAULT_MODEL=auto` privately on the API service. Legacy Gemini/Groq/DeepSeek/OpenRouter writer settings cannot enable student fallbacks.
- **Optional student retrieval:** Tavily → Brave Search → SerpAPI. Gemini grounding is not used by student requests. Retrieval credentials are separate from the Victorious writer key.
- **Admin Studio:** separate admin Gemini, Cloudflare, optional admin Groq and OCR.space credentials. Student and admin keys are not reused; Admin Gemini remains available for document/OCR workflows.
- `/api/health` reports only `ok`, `status` and the actual database connection status, and does not make AI-provider calls. The allowlisted environment-setting states (presence only, never values) are at `/api/v1/admin/health`, which stays administrator-protected.
- Selected online search must produce source URLs; if all retrieval fails, the request fails clearly instead of silently writing from memory. Failed jobs do not count against the student's daily allowance. Students can explicitly turn off Web search for a non-web answer. Answers show retrieval provider/time and label optional reuse (off by default).
- Automated tests use fixtures, not live provider keys or fetched legal materials. See [the connector and provider-separation notes](backend/AI_CONNECTORS.md) and [deployment guidance](backend/WORKSTATION.md).

## Repeatable checks

```bash
npm test                    # syntax + lint + frontend/SW + proxy + backend + study compatibility
npm run lint                # ESLint only: undefined and unused names, certain mistakes
npm run test:browser         # headless Chromium UI/offline regression tests
npm run test:rules           # Firestore + Storage emulators, requires Java 25+
npm run test:all             # all of the above; fails if any gate cannot run
```

The browser suite starts isolated servers on ports 8081/4001 with backend cloud credentials blank. External browser requests are blocked; authenticated UI scenarios use synthetic users and stubbed replies. It never signs into Firebase, sends email, calls Neon, invokes AI, or reads real browser study data. Profile SQL/migration tests use in-memory PGlite with a synthetic model of known identity columns; no Neon schema is automatically migrated. Linux uses a pinned Chromium binary and supporting libraries supplied through npm; other platforms can install Playwright Chromium or set `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH`.

The GitHub Actions workflow runs local/browser checks and a **separate Java-enabled rules gate**. Both jobs have passed remotely; see [STATUS.md](STATUS.md) for the verified run and remaining release gates. Rules tests use only demo-project emulators, not the live Firebase project. `main` is published only after these checks pass: GitHub Pages waits for them (`pages.yml`), and so does Render (`render.yaml`; for a service created in its dashboard see [the Render guide](backend/DEPLOY_RENDER.md)). Failed browser/rules commands preserve their exit status and publish bounded diagnostics in the check annotations and step summary.

Dependency audits can be checked separately:

```bash
npm audit
npm --prefix backend audit
npm --prefix firebase audit
```

The Firebase development toolchain requires Node.js 22.22.3+ and still has known moderate `glob`/`minimatch`/archiver advisories; see [STATUS.md](STATUS.md). Do not force an untested dependency downgrade or override just to hide audit warnings.

## What is implemented

- `index.html`, `site.js`, `site.css`, `data/site-content.json`: responsive public site, locally stored photographs, accessible slideshow controls, articles and approved-link placeholders.
- `auth.html`, `auth-gate.mjs`, `firebase/auth-client.mjs`: Google or email/password sign-in, sign-up and password reset, with a shared lock screen on private Fire Counsel pages. The browser, API and Firebase rules check the session token provider, not merely a linked Google identity. Google supplies available name/email/photo, **not its password**. Student records are cloud-backed (Firebase Auth + Neon), so clearing browser data or changing phone only requires signing in again; administrators can reset a student's password or wipe the account from Admin Studio/SAS.
- `complete-profile.html`, `complete-profile.mjs`, `/api/v1/profile`: students can create and edit their own Neon profile independently of courses, membership, plans, payments or admin approval. First creation needs no browser registration and no recent-sign-in window — the account is stored online. UID/email/status/IP/roles cannot be supplied or changed through profile JSON. See [the profile setup/policy guide](backend/STUDENT_PROFILES.md).
- `admin.html`, `admin-auth.mjs`, `admin-database.mjs`, `admin-ai.mjs`: server-verified administrator status, allowlisted Neon content forms, and a Firebase account list with per-student AI usage, presence, Premium grants and limits. The HTML itself is not an authorization boundary; every protected API route independently verifies the token and `admin: true` claim.
- Homepage/slide publication and version restores call the Google/admin-protected `POST /api/v1/admin/site/firebase`. The API fully validates the shared 12-slide/8-link schema and writes the primary Firestore document with server-owned metadata. **All direct homepage browser writes are denied**. Matching frontend/API deployment, service-account IAM and owner-published rules are required. Neon keeps drafts, archives, photos and fallback JSON; an archive failure never claims a confirmed live publish was rolled back. [Manual deployment and diagnostics](DEPLOYMENT.md#6-manually-publish-the-firebase-rules).
- `research-search.mjs`: authenticated verified-source retrieval. Verified email, an active profile, its registered browser installation, institution/private/platform scopes and course eligibility are enforced by the backend. Profile creation grants no content entitlement. This is **database search, not Gemini, an AI answer or external web search**.
- Text material versions and searchable plain-text chunks are stored transactionally by the API. Administrator academic-material uploads are available through the protected Upload documents workflows.
- `sw.js`: versioned, explicit public app-shell caching; network-first page/content refresh. API replies, Authorization requests, admin pages, runtime Firebase config and arbitrary responses are not cached.
- Session/request guards clear authenticated content and ignore delayed replies when accounts change or sign out. These UI protections supplement, never replace, server authorization.

## Private setup and release boundaries

No live credentials are needed for automated tests; first-time app access requires configured Google sign-in. Before any live integration, review the existing Firebase project and Neon schema; use disposable staging fixtures, never real student work.

1. Copy `backend/.env.example` to the ignored `backend/.env`. Supply `DATABASE_URL`, `FIREBASE_PROJECT_ID`, and matching `FIREBASE_SERVICE_ACCOUNT_JSON` privately. Do not paste values in chat or commit them. Database connections enforce TLS certificate/hostname validation.
2. Put the Firebase **Web** `apiKey` in `firebase/firebase-config.mjs` (Project settings → Your apps → Config). That file is what the sign-in page loads, including on the published site. The other `fire-counsel` fields are already filled in. A Web API key is public app identification, not an admin credential. Never put a service-account key, OAuth client secret, or AI/search provider key there. Google sign-in is already implemented on `/auth.html`; it stays hidden until this key is real. Add the site hostname under Authentication → Settings → Authorized domains, keep the Google provider enabled with a support email, and if the Google Cloud OAuth consent screen is in Testing, add the Google account as a test user.
3. Enable Google and disable other sign-in providers after checking existing administrator account linking/UID continuity. Verify authorized domains, App Check, deployed rules and the intended administrator UID/claim in the actual Firebase project. A Google account, an email address or a browser-supplied role does not grant administrator permission.
4. Pass local Firestore/Storage emulator tests and review existing deployed rules before considering any deployment. Proposed rules are not deployed by this repository's tests.
5. Student registration is **on**: `STUDENT_PROFILES_ENABLED=true` in the supplied `render.yaml` and `backend/.env.example`, and `001_student_profiles.sql` (the browser-installation binding) plus `024_student_profile_completion.sql` (the registration fields) and `025_unified_student_social_workspace.sql` are all in `APPLY` and `EXPECTED_TABLES` in `backend/scripts/migrate.js`, which Render runs automatically on `main` before the API starts. Run `npm --prefix backend run db:migrate` once against the target database (or the `Neon database migration` workflow) so the tables exist, then confirm `GET /api/v1/profile` answers for a signed-in student instead of `503 STUDENT_PROFILES_DISABLED`. Set the variable to `false` only to pause registration deliberately. Optional trusted proxy IPs/CIDRs require a separate ingress/header review; the default ignores forwarded IPs.
6. Test real staging Google sign-in (including legacy password-session denial), account-security changes, second-installation denial, admin authorization, Neon CRUD, access scopes and retrieval end to end. Mocks and PGlite do not verify these live services. Review the lockout/recovery policy before real-user rollout.

Backend endpoint/security details are in [backend/README.md](backend/README.md); the reviewed schema reference is [backend/DATABASE_SCHEMA.md](backend/DATABASE_SCHEMA.md). Firebase setup and proposed rules are documented in [firebase/README.md](firebase/README.md).

## Account installation and storage settings

The independent `fire-counsel-installation-v1` marker persists across sign-out; clearing it can lock the student profile to a lost installation. Clearing browser site data can delete the account installation marker, so keep independent backups.

## Website publishing, uploads and the PDF reader

- **Website edits** (admin → Pages & JSON): *Save draft* stores the draft in Neon (`site_content`), *Preview* opens `index.html?preview=1`, which receives the unsaved draft from the admin tab (same origin only, never stored), and *Publish* makes it live. The public `/data/site-content.json` is then served from Neon, with the bundled file as the fallback. Every publish is kept in `site_content_versions` and can be restored. Slide photos are stored in `site_images` and served at `/media/<id>.<ext>`. No Firebase Storage (Blaze plan) is needed.
- **Counsel Working Station** (admin → Upload documents): an additional chat-style document desk. Attach a PDF/TXT/photo or paste text, give processing/correction instructions, refine the editable result, compare the source and download a TXT. Only **Approve & save to Neon** writes the reviewed TXT, material/version and searchable page-numbered parts. New materials default to drafts; earlier versions are preserved. Auto processing tries ordered **admin Gemini models → Cloudflare Workers AI → optional admin Groq**, never student credentials. Configure `ADMIN_GEMINI_MODELS` and, optionally, a separate `ADMIN_GROQ_API_KEY`; each model has a pinned acceptance test. Independent quota needs a separate provider project/account where applicable. See the [flow, limits, privacy and private setup guide](backend/WORKSTATION.md).
- **Classic upload** (the adjacent Upload documents tab) preserves raw PDF/Word/photo/TXT uploads to `/api/v1/admin/documents`, original-file storage/downloads, background extraction, review and structured case/past-question import. Digital PDFs use pdf.js without AI; scans now use **`ADMIN_GEMINI_API_KEY`** in page batches, with optional `OCR_SPACE_API_KEY` fallback. Structured past papers use complete-question batches with source/subpart validation before any transaction; all library rows and the upload's saved state commit together. Ambiguous/oversized questions stop for review, never silent truncation. The library text is quoted by student AI as `[Library: title, p. N]`. Optional limits: `FILE_STORAGE_LIMIT_MB` (default 350), `DOCUMENT_MAX_FILE_MB` (25), `DOCUMENT_OCR_MAX_PAGES`, `DOCUMENT_OCR_BATCH_PAGES`.
- **Student reader** (`pdf-reader.mjs`): personal library files and published materials' original PDFs open in an in-page reader (pdf.js served from `backend/node_modules/pdfjs-dist` at `/vendor/pdfjs/`, allowlisted). Static copies of the site without the backend fall back to the phone's PDF viewer.
- Run **Neon database migration (AI, website, uploads, examiner)** after merge, before using the new schema-dependent controls (every migration except `001`). See [the step-by-step owner guide](DEPLOYMENT.md#3-run-the-database-migration-after-merge).

Never paste provider keys into a static page, localStorage, site JSON, Firestore documents or chat.

## The Library, and where a saved case or book goes

- **One library.** `library.html` (`/library`) is the Fire Counsel Library: the shelf, the reader, the Kokoro voices, highlights, notes and flashcards. Everything it holds is kept in this browser (`library-store.mjs`, IndexedDB database `fire-counsel-library`) and nothing is uploaded. It opens offline: `sw.js` caches the library page, its modules and the engines it needs.
- **The student workspace Library tab is that library.** `student-workspace/src/components/LibraryPage.tsx` embeds `/library?embed=1` instead of showing a second list of materials; the old workspace library (backend topics/cases/legislation search, Upload Study Material, sharing) is removed. In `embed` mode the library keeps its shelf, search, Add a Document, reader and voices, and drops its own drawer and menu button because the workspace already has navigation. The workspace search box hands its words to the library's own search (`?q=`), and the full page is one tap away.
- **Saved cases and saved books land in the library.** `library-bridge.mjs` is the one module every page saves through. The Case Portal's *Save case* stores the whole judgment as readable markdown (facts, issues, held, ratio, dicta, statutes, exam focus, full text) under a stable id, so saving again keeps the student's place, notes and highlights; un-saving moves it to Recently Deleted rather than destroying it. The Publications reader's *Save to Library* stores a written article as text and a PDF edition as the file itself. Both appear on the shelf, open in the reader, can be read aloud and work with no connection. The store name, version and object stores are pinned to `library-store.mjs` by `tests/frontend/library-bridge.test.mjs`.
- **The way in works offline too.** `sw.js` keeps the workspace shell (`/student-workspace/`, `/assets/student-workspace/…`) so a phone with no connection can still open the workspace and read documents already saved in its library.

## How a case, a book and a flashcard are read aloud

- **One voice for everything, on the device.** `library-voice-worker.mjs` runs Kokoro-82M in the browser; nothing is uploaded and no account or key is needed. The Library and the flashcards use the same worker, the same model cache (`fire-counsel-kokoro-v1`) and the same reading rules, so a citation sounds the same in a judgment and on the back of a card. A student who has listened in the Library hears a card immediately; a first read without the files starts the one-time download and is read by the device's own voice meanwhile.
- **The words are prepared before any voice sees them** (`library-kokoro.mjs`, `library-pronounce.mjs`). Case names say "versus"; `[1975] 1 NWLR (Pt 23) 45` is said as a report, volume, part and page; `CA/E/132/90` becomes letters and numbers, never slashes; `s. 5(1)(a)`, `Cap.`, `Sched.`, `Ors.`, `Anor.`, `Ltd`, `SAN`, `CFRN`, `JCA` all read as a lawyer says them; `₦`, `£`, `$`, `€`, `%`, `&` and years become words; Latin and French maxims are respelled (`force majeure`, `quantum meruit`, `ejusdem generis`); Nigerian names, towns and justices are respelled; and markdown, tables, footnote markers, links and HTML are removed from speech only — the page, the highlights and the notes keep every original character. `splitForSpeech` cuts a long card where a voice can breathe.
- **Nigerian English is approximated, not available.** No on-device voice is Nigerian English. The British voices are listed first and Emma is heard before a student chooses, because the non-rhotic British voices are the nearest to a Nigerian reading, and the Nigerian names and places are respelled for them. Changing the default is one line: `DEFAULT_VOICE_ID` in `library-kokoro.mjs`.
- **The flashcards no longer call a server.** The old `/api/flashcards/tts` route (and the client `synthesizeSpeech`) returned 501, so every card fell back to the phone's robotic voice; both are removed. `student-workspace/src/flashcards/voice/kokoro.ts` speaks the Library worker's own protocol, and the Device voice remains an explicit choice and a silent fallback.

## Product decisions retained

- Adults-only (18+) audience and Gemini were selected, but age verification and provider/privacy approval are not active. Do not use Gemini Free for student work.
- Firebase supplies Google sign-in and the Firestore homepage channel. Current website photos and uploaded documents are stored in Neon, not Firebase Storage. The separate Storage rules remain available for owner review; this workstation does not enable Storage uploads.
- AI access is admin-granted Premium, with server-enforced per-feature daily quotas and per-account overrides. There is no payment checkout or automatic paid-plan activation.
- Archived questions must be exact verified questions, not generated variants. New practice scenarios must be separately labelled and grounded in approved material.
- Nigeria remains the default research context. Online research is now an explicit AI-studio feature; school-approved domain allowlisting and additional jurisdiction controls are not implemented. Approved-library search stays separate from external search. Automated legal-material tests still use only supplied/synthetic evidence, report missing support and never fetch public legal materials. See [Testing materials](#testing-materials--owner-supplied-only).
- Paystack and the supplied ₦2,000 price remain future choices; paid-plan duration and activation are unresolved and disabled.
- Student accounts are **not** bound to a browser installation: the same Neon/Firebase-backed account can be used from any phone or browser, and clearing site data never deletes the record — signing in again restores access. Administrators can email a password reset or wipe a student account (SAS/Admin Studio, audited) so they can start a fresh sign-up when troubleshooting.

Brand artwork, photograph credits and source links are in [assets/images/README.md](assets/images/README.md). No live Firebase/Neon writes, rule deployment, account creation, admin-claim change, AI call, cloud upload/delete, payment, billing change or deployment was performed during the local status check.

## Testing materials, owner supplied only

This rule governs test evidence, including the new online-search regressions: use synthetic provider replies or owner-supplied material, never real student work or fetched legal content. The provider adapters do not authorize copying files from other repositories or changing the existing IndexedDB/installation policies. Live provider authentication and quota checks are separate owner-operated deployment steps.

- Do not fetch, scrape, or search the public web for notes, cases, statutes, or past questions while this app is being tested.
- The owner will give each test item, with its course name and type: note, case, statute, exact past question, or rubric.
- If that supplied material does not support an answer, say it was not found. Do not invent a citation and do not fill the gap online.
- All student records, course materials, and profiles are stored in Fire Counsel's shared Neon database.

These other repositories are separate products. Do not merge their auth, tables, or pages into FIRE COUNSEL Ai to avoid a schema conflict:

| Repository | What it already is | Leave it alone because |
| --- | --- | --- |
| [legalhub](https://github.com/VICTORIOUS-TECH-001/legalhub) | Supabase login, `users.reg_number`, `is_admin`, a `materials` approval table, Cloudflare R2 | FIRE COUNSEL Ai uses Firebase Auth and Neon, not Supabase or R2 |
| [articles](https://github.com/VICTORIOUS-TECH-001/articles) | Static HTML question pages for 2019, 2020, 2021, 2023 and 2025 | Copy a page only after the owner marks that exact page as a supplied past question |
| [past_questions](https://github.com/VICTORIOUS-TECH-001/past_questions) | Placeholder README | Nothing to import |
| [Cases-package](https://github.com/VICTORIOUS-TECH-001/Cases-package) | Empty repository | Nothing to import |
| [legal-aid](https://github.com/VICTORIOUS-TECH-001/legal-aid) | Short README and a submodule pointer | Not this app's database |


# Learning intelligence — implementation audit

**Branch:** `arena/9741b29a-fire-counsel`  
**Base:** synced to `8bffc33` (`main`; the session opened at `a18bec8`, and PR #99/#100 were already merged upstream)  
**Scope:** additive backend engine, two routers, migration, AI/exam hooks, a small self-inspection panel in AI Studio and the documentation in `docs/learning-intelligence.md`.

## 1. What existed before

| Area | Existing authority | Why it was not duplicated |
| --- | --- | --- |
| Student identity | Firebase ID token → `verifyFirebaseToken` | Every new route resolves `req.user.uid`; no body-supplied UID. |
| Personal memory | `ai_learner_memory` + `/api/v1/ai/memory` | Kept as the personal academic memory; new code reads it through `loadLearnerProfile`. |
| Conversations | `ai_conversations` / `ai_messages` | Kept; learning sessions only link to them. |
| AI transport | `studio.js`, `providers.js`, Gemini/Victorious router | Kept; the engine adds one bounded context string to `composeSystem`, not a second provider path. |
| Exam marking | `routes/exams.js`, `routes/examResults.js`, `exam_results` | Kept; the hook reads a validated result and writes learning evidence only. |
| Shared wisdom | `ai_wisdom`, admin approval | Kept; legal authorities use a separate, verified store and approval queue. |
| Admin security | `requireAdmin`, `adminRequestGate` | Reused on the admin router. |

## 2. Design decisions and deliberate limits

- **Personal memory is extended, not duplicated.** `ai_learner_memory` gains a stable `memory_id`, explicit `verification_status`, and expiry/review dates in migration 016; it remains the one personal-memory store.
- **No duplicate learner profile/conversation tables.** `ai_learner_memory`, `ai_conversations` and `ai_messages` remain authoritative. The four requested memory categories are mapped onto those stores plus the new performance/knowledge tables (see the main document).
- **No model scoring.** Mastery uses stored percentages and deterministic weights. Recommendations and review dates are arithmetic. The only model call in the tutor path is the existing answer call.
- **One evidence event per key.** `learning_events.event_key` is unique; exam lazy import and the marking hook produce the same keys, so opening a result does not double-count.
- **Unassessed is not a mark.** `tutor_exchange` has weight 0 and `evidenceStatus = 'unassessed'`; it informs continuity but not mastery. Individual exam questions are stored as unassessed until a future semantic evaluator supplies question-level skills.
- **Evidence-adjusted mastery.** A single 100% produces at most 64% after the evidence factor, not “demonstrated mastery”. This is intentional and tested.
- **Authorities are never auto-published.** Student submissions create a candidate and a queue row. Approval requires at least one administrator-supplied/confirmed source. Name matching is a duplicate/conflict signal only.
- **Aggregation threshold.** `shared_learning_insights` requires `COUNT(DISTINCT uid) >= 2` and selects topic/aggregate/count only. There is no model training on student answers.
- **Erasure boundary.** Student erasure removes learning evidence, not exam results, AI transcripts or approved shared wisdom. The UI confirmation says so.
- **Fail-open hooks, fail-loud writes.** Context reads return empty arrays/null on a missing schema; learner-initiated event writes and authority submissions return an error rather than pretending to save.
- **Course IDs are stored as text.** The migration must run on databases where the `courses` table is created by a separate profile/seed path; a foreign key to it would make migration 016 fail on a clean schema. Ownership is still enforced by UID.

## 3. Schema audit

Migration `016_learning_intelligence.sql` was executed in PGlite with all prior migrations and appended to:

- `backend/scripts/migrate.js` `APPLY`;
- `EXPECTED_TABLES`;
- the exact applied-array assertion in `backend/test/regressions.test.js`.

Tables created: `learning_sessions`, `learning_events`, `topic_mastery`, `skill_mastery`, `misconceptions`, `learner_misconceptions`, `review_items`, `review_schedule`, `learning_recommendations`, `legal_authorities`, `legal_authority_sources`, `legal_authority_candidates`, `authority_verification_history`, `knowledge_approval_queue`, `shared_learning_insights`, `learning_audit_log`.

The first schema run exposed a real defect: `course_id uuid REFERENCES courses(id)` failed on the clean regression schema because `courses` is not created by migrations 001–016. It was corrected to `course_id text`; the regression suite then passed.

## 4. Integration audit

- `backend/src/app.js` mounts the student and admin routers after the existing auth/middleware setup.
- `backend/src/services/ai/studio.js` accepts an optional `awareness` argument and includes `awarenessBrief(awareness)` beside the existing learner brief for chat, case analysis and notes. Question/exam generation deliberately keeps its existing learner brief only, so the Exam Hall contract is not changed.
- `backend/src/routes/ai.js` assembles awareness for the current message and records a successful chat exchange as unassessed evidence. It does not record clarifications, blocked answers, failed calls or exams.
- `backend/src/routes/exams.js` imports exam evidence after a validated mark is saved. `backend/src/routes/examResults.js` repeats the idempotent import when a result is opened, which repairs results marked before this release.
- `ai.html` / `ai-studio.mjs` add a read-only “Learning intelligence” drawer card and an explicit “Erase my learning data” action. No new public file was required; the service-worker shell version was bumped.
- `sw.js` shell cache: `v54` → `v55`; `ai.html` and `ai-studio.mjs` were already in `public-files.json` and `APP_SHELL`, so no allow-list entry was added.
- `admin.html` adds an **Authority review** panel and `admin-authorities.mjs` uses only the authenticated `/api/v1/admin/intelligence/candidates` routes. Admin pages remain outside the app-shell cache; `public-files.json` carries the new module.

## 5. Security test evidence

`backend/test/learning.test.js` (15 PGlite tests) asserts:

1. mastery bands and FSRS transitions;
2. authority extraction (cases, citations, statutes) without a write;
3. assessed event idempotency, evidence discounting and case-insensitive topics;
4. tutor exchanges are unassessed and session-linked; foreign session ids are dropped;
5. misconceptions recur, resolve and stay private;
6. reviews are owner-scoped and completion writes history;
7. recommendations/awareness do not include a second learner's evidence;
8. marked exams import once and create a weak-topic review card;
9. authority candidates stay pending; approval without a source is rejected; approval with a source publishes; a conflicting principle is flagged; a student can inspect only their own submissions, with no contributor UID;
10. an AI answer is captured into the admin queue as `source_type = 'ai'`, is not visible as shared law, and publishes only after administrator approval;
11. the admin HTTP queue filters AI catches and approves one into shared law; a student cannot spoof the AI label;
12. aggregate insights need two learners and contain no UID/answer/question columns;
13. unauthenticated API calls return 401 and invalid review IDs return 400;
14. the admin authority route is blocked by the request gate;
15. erasure removes evidence and leaves a content-free audit row.

The test fixture executes migrations 016 and 017 directly and uses an in-memory PGlite database. It does not prove a live Firebase/Neon deployment.

## 6. Verification results

| Check | Result |
| --- | --- |
| `node --test backend/test/learning.test.js` | **15/15 pass** |
| `node --test backend/test/regressions.test.js` | **8/8 pass** |
| `npm --prefix backend test` | **442/442 pass** (427 pre-existing + 15 new) |
| `npm run check` | see the final run in `STATUS.md` |
| frontend tests | see the final run in `STATUS.md` |

## 7. Remaining risks / manual checks

- Migration 016 has not been run against the live Neon database; deployment must use the main-only migration workflow.
- No live provider call, Firebase project, admin credential or Neon write was performed here.
- The AI Studio panel was not exercised against a live signed-in account; its API path is the same same-origin proxy used by the existing memory panel.
- Authority extraction is regex-based and deliberately conservative. It can miss unusual citation formats; the administrator review remains the source of truth.
- The shared aggregate table is an insight snapshot, not an analytics warehouse. It is recomputed on demand and retains daily periods.
- No browser/accessibility suite was run for the new drawer card in this environment.

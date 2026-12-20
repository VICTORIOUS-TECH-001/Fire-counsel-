# Fire Counsel AI — intelligence upgrade (review + what is now built)

This document answers three things: what the repository already does well, what
was improved in this branch so the tutor feels intelligent, personal and
companion-like, and what you need to do (configuration, dependencies, keys) to
put it live. It also gives a straight answer on **LangGraph** and on learning
from student data.

---

## 0. Learning Intelligence Engine (December 2026)

This branch adds an **additive** learning-intelligence layer on top of the existing tutor. It does not replace the Gemini/Victorious router, exam generation or marking. The complete API, data model, formulas and deployment notes are in [docs/learning-intelligence.md](docs/learning-intelligence.md); the implementation audit is in [docs/learning-intelligence-audit.md](docs/learning-intelligence-audit.md).

- **Migrations 016 and 017** create private learning sessions/events, topic and skill mastery, misconceptions, FSRS review items, recommendations, verified legal authorities and a candidate approval queue, plus aggregate-only shared insights and a content-free audit log. Migration 017 labels AI-detected authorities as `source_type = 'ai'` in that queue.
- **Exams feed mastery** once, idempotently: the validated mark is imported after saving, and opening an older marked result repairs it. A weak mark creates a due revision card. The exam result itself is never changed.
- **Tutor exchanges are continuity, not marks.** A successful chat answer is stored as unassessed session evidence; the awareness block gives the next answer the current topic, weak areas, misconceptions and last session without sending the whole history.
- **Authorities stay honest.** A student submission is only a candidate. Approval requires an administrator-confirmed source; AI/name matching is a duplicate/conflict signal. Approved authorities are shared; contributors are not exposed.
- **Cross-user insights are aggregates only** (`COUNT(DISTINCT uid) >= 2`), never answers, questions, UIDs or training data.
- **Student control:** the AI Studio drawer shows the evidence profile and has an explicit “Erase my learning data” action. Exam results and conversations are outside that erasure and are called out in the confirmation.

**Verification at implementation time:** `npm --prefix backend test` passed **442/442**, including 15 new PGlite learning tests; the pre-existing frontend/syntax suites are rerun in the final PR check.

---

## 1. What the review found

**Already strong**

- `services/intelligence/promptIntent.js` + `orchestrator.js`: deterministic,
  server-side routing (exam vs. practice vs. explanation) with no model call.
- `services/ai/prompts.js`: accuracy rules that outrank everything — no invented
  citations, sources only from supplied URLs, web text treated as untrusted
  evidence.
- `services/ai/linkCheck.js`, `evidence.js`: URL checking and a citation audit.
- Per-user daily quotas, a job queue with concurrency limits, deadlines,
  idempotent request IDs, failure refunds, cached FAQ answers.
- Verified-only retrieval routes (`/api/v1/research/search`) and a library with
  weighted full-text indexes.

**Gaps against your goals**

| Goal you stated | Gap before this branch |
| --- | --- |
| Remember the student | Conversations persisted, but nothing durable about the *learner* (name, level, weak topics) ever reached the prompt |
| Ask when unclear | Clarification existed only for exam requests; vague chat ("help me", "explain this") got a guess or a long answer |
| Talk simply, use "you" | Prompt was accurate but formal; no tone contract, no personalisation |
| Interactive follow-up | One answer and stop — no suggested next steps |
| Learn from students / store wisdom | Nothing stored, nothing reusable |
| Fast retrieval + advanced filters | One search endpoint, no filters, no ranking fusion, no cross-source console, no type-ahead |
| Search engine | Keyword SQL per source, no weighted ranking, no snippets, no pagination |

---

## 2. What this branch adds

### 2.1 The tutor feels personal (`tutorDialogue.js`, `learnerMemory.js`)

- **One question instead of a guess.** `assessClarity()` catches a genuinely
  vague message ("help me", "I'm confused", "explain this" with nothing to point
  at, "make notes" without a topic) and returns a single warm question plus up
  to four tappable starting points. It costs **no model call and no daily use**.
  Real questions, greetings and follow-ups inside a conversation are never
  interrupted.
- **Tone contract.** `TUTOR_STYLE` is appended to every system prompt in every
  feature: speak to the student as "you", use their first name naturally, plain
  words with a one-line gloss for each legal term, encourage instead of judge,
  ask one question when unclear, end with one clear next step. The accuracy
  rules still come first.
- **Next steps.** Every chat answer carries up to four follow-up chips
  ("Test my understanding", "Simplify it further", "Leading cases", "Take
  exam"). The first three send an ordinary message in the same conversation;
  "Take exam" opens a short chooser for the paper's time.
- **One question at a time.** The practice chip now asks the tutor to put ONE
  question, wait for the student's answer, mark it, and decide whether to
  reteach, simplify or continue. The tone contract states the same rule, so a
  quiz is never dumped with its answers in one turn.

### 2.2 It remembers the student (`learnerMemory.js`, migration 014)

- Durable facts under a **strict allow-list**: preferred name, level,
  jurisdiction, school, focus course, exam date, learning style, a topic they
  find hard, and a goal. Extraction is deterministic — nothing is inferred that
  the student did not type, and no sensitive categories exist.
- Facts are injected as short **background** ("never list these back") so answers
  stay natural.
- The student can see and delete everything: `GET /api/v1/ai/memory`,
  `DELETE /api/v1/ai/memory/:key`, `DELETE /api/v1/ai/memory`, and a "What Fire
  remembers" panel in the AI drawer with a Forget button per fact.
- Administrators can switch the whole feature off with `AI_LEARNER_MEMORY=false`.
- A first name also personalises the AI home greeting ("Hi Ada! I'm Fire Counsel").

### 2.3 It stores and reuses wisdom (`wisdom.js`, migration 014)

- Students save an insight, mnemonic, exam technique, case distinction or answer
  skill: `POST /api/v1/ai/wisdom`, `GET /api/v1/ai/wisdom`,
  `DELETE /api/v1/ai/wisdom/:id`.
- **Private by default.** A note is only visible to another student after an
  administrator sets `visibility='shared'` and `review_status='approved'`.
- Relevant notes are retrieved by full-text rank plus a "times it helped"
  counter, and inserted into the chat prompt as untrusted study notes — the
  model is told to correct them if they conflict with verified law.
- This is deliberate "learning from student data" **without training on private
  conversations**: only explicit saves are stored, and nothing leaves the
  platform.

### 2.4 Search engine + advanced filters (`services/search/`, `/api/v1/search`)

`GET /api/v1/search` searches, in parallel and in one statement per source:

1. approved course-library passages, 2. verified cases, 3. verified statutes and
sections, 4. verified past questions, 5. saved wisdom.

- **Weighted full-text ranking** (title A, heading B, body C) over the existing
  GIN indexes; reciprocal-rank fusion keeps a stable mixed order.
- **Filters:** `type` (materials, cases, statutes, past_questions, wisdom),
  `course_id`, `university_id`, `material_type`, `year_from`, `year_to`,
  `jurisdiction`, `court`, `sort=relevance|newest`, `page`, `per_page`, `facets`.
- **Snippets** are plain text plus a highlight offset — rendered with
  `textContent`, never HTML, so no source can inject markup.
- **Access rules stay in SQL** (the same `materialAccessSql` used elsewhere):
  unapproved, private, unpublished and unenrolled material never appears.
- `GET /api/v1/search/suggest?q=` gives type-ahead titles; `GET
  /api/v1/search/filters` returns the courses, material types and exam years that
  actually have content.
- UI: "Advanced filters" panel on the AI page and the study page (source type,
  course, year range, order) plus a suggestions datalist. The original verified
  source search is untouched and remains the default button.

### 2.5 What changed in the pipeline

- `studio.chat()` now receives the learner brief and retrieved wisdom and adds
  them to the prompt; `meta` reports `memory_used` and `wisdom_used`.
- `/api/v1/ai/me` returns only `{ first_name, name, memory_count }` for the
  greeting.
- New tests: `backend/test/tutorDialogue.test.js`, `learnerMemory.test.js`,
  `searchEngine.test.js`, `aiTutor.test.js`. Full backend suite: **421 passing**.

---

### 2.6 Take exam from chat, and student feedback (migration 015)

- **Take exam** turns the current conversation into a timed paper. The sheet
  offers the default 120 minutes (100 writing + 20 upload), 60, 90, or a custom
  15–180 minutes, and pre-fills the topic from the student's last message. The
  request still goes through the protected exam planner and Question Setter; the
  chosen total is stored in the immutable format snapshot.
- **One clock for invited friends.** Host start now derives the writing/upload
  deadlines from that snapshot (five-to-one split, at least one minute each)
  instead of assuming 120 minutes. The host's single server start time still
  drives every participant, so an invitation cannot give a friend a different
  timer. `examPhase` accepts the same total for every phase check.
- **Feedback to the administrator.** After a marked result the Results Centre
  asks for a 1–5 rating and an optional comment. It is stored in
  `student_feedback` (one row per student per examination; general notes are
  repeatable), and the new Admin →
  Student feedback inbox lists it with a private status/note. Students never see
  admin notes. Feedback is read with the same authenticated admin API.

### 2.7 Exam Hall request reliability (follow-up)

- **Ask before a thin paper.** A one-word exam topic with no matching catalogue course (for example, “Set exam in acceptance”) now returns one direct question asking for the format (essay/problem, MCQ or mixed), number of questions and time. The student is asked to resend the complete request; the clarification costs no model call or daily use. A request with format, count, duration, notes, or explicit Examiner-hall/default wording goes straight to the planner.
- **Normalise model labels.** `problem`, `theory`, `long/short answer` are stored as `essay`; `multiple-choice`, `objective` and `mcq` are stored as `mcq`; numeric-string answer indexes are converted. This directly fixes a complete paper being rejected because the model called a problem question `type: "problem"` while the schema only accepted `essay`/`mcq`. The prompt now states the exact allowed values and the correction pass repeats it.
- **Timeout is not the failure.** The Exam Hall job has a **10-minute** budget. The observed admin incident took **12.219 seconds** and failed with `EXAM_PAPER_INVALID` (`retryable: false`), not `AI_DEADLINE` or `PROVIDER_TIMEOUT`. A regression assertion protects the two-attempt budget.
- **Useful fallback copy.** If validation still fails, the student is told to send the topic, format, question count and time together; the detailed validation reason stays in Admin → AI incident log.

## 3. What you need to do (no new npm package is required)

1. **Run the migrations** — `014_learner_memory_and_wisdom.sql` and
   `015_student_feedback.sql` are already in `backend/scripts/migrate.js`:
   ```bash
   cd backend && npm run db:migrate
   ```
   Or run the GitHub "neon-migrate" workflow. Until it runs, the app still works:
   memory reads/writes fail silently, saved notes return 503 with a clear
   message, and the feedback inbox reports that storage is not configured.
2. **Student search gate** — `/api/v1/search` (like materials and verified-source
   search) requires `STUDENT_PROFILES_ENABLED=true` and the browser-installation
   header. That is already how the library behaves, so no extra setup if the
   study pages work today.
3. **Optional environment variables**
   - `AI_LEARNER_MEMORY=false` — disable durable memory (clarifications, search
     and saved notes keep working).
   - Existing `AI_CHAT_RESEARCH_TIMEOUT_MS`, `AI_CHAT_WRITER_TIMEOUT_MS`,
     `AI_MAX_CONCURRENT_JOBS`, `AI_MAX_QUEUED_JOBS` are unchanged.
4. **No new dependencies.** Everything runs on the existing Express + `pg` +
   Neon full-text stack. Nothing to install, no extra service to host.

---

## 4. Do you need LangGraph?

**Recommendation: no, not now.** Reasons, specific to this codebase:

- Routing here is deliberately **deterministic and server-owned**
  (`promptIntent.js` + `orchestrator.js`). That is a feature: the model never
  decides whether a timed exam is created, and tests pin the behaviour.
  LangGraph would move that control into a model-driven graph, which adds risk
  without adding accuracy.
- The app is Node/Express; LangGraph is Python/JS but shines with a separate
  long-running agent service, a checkpointer store, and streaming orchestration.
  That is new infrastructure (service, health checks, memory store, latency
  budget) on a Render plan that already runs a queue and a database.
- The intelligence gaps you asked about — memory, clarification, tone, wisdom,
  retrieval, filters — are **solved by data and prompt design**, not by a graph
  runtime. That is what this branch implements.

**When LangGraph would be worth it:** if you later want multi-step, tool-using
agents that plan, retry and branch across many retrievals per answer (for
example an autonomous "citator" that checks every case in a 40-page submission
against several databases, with human approval gates). At that point, budget:
a separate Python service, LangGraph + a checkpointer (Postgres), an embeddings
provider, and someone to own it. It still would not fix hallucinations —
verified-only retrieval and citation checks do that, and Fire Counsel already
has them.

**A middle path already available:** `orchestrator.js` is a small explicit state
machine. New steps (clarify → retrieve → draft → cite-check → save) can be added
there with tests, at zero dependency cost.

### Optional phase 2: semantic search (pgvector)

Full-text search is fast and exact for case names, sections and phrases, which is
what law students search most. If students start writing long natural-language
questions with synonyms, add **pgvector**:

- enable the `vector` extension on Neon,
- add `material_chunks.embedding` (e.g. `vector(768)`),
- backfill with an embeddings model, then rank `0.7 * text + 0.3 * cosine`,
- keep the current SQL as the fallback when no embedding exists.

Needs: an embeddings key, a backfill job, and extra storage. Not needed to launch
this upgrade.

---

## 5. Learning from student data — what is stored, and what is not

**Stored**

- `ai_learner_memory`: one value per allow-listed key per Firebase UID.
- `ai_wisdom`: notes a student explicitly saved, private until reviewed.
- `ai_wisdom.times_used`: a coarse "this helped" counter.

**Not stored / not done**

- No training or fine-tuning on private conversations.
- No IP, device, health, religion, ethnicity, political or financial inference.
- No model sees another student's private note; SQL enforces the split.
- Nothing is remembered unless the student typed it, and they can delete it.

**Administrator workflow for wisdom**

- A student saves a note with `"visibility": "shared"` (default remains private).
- An administrator reviews it and sets `review_status='approved'` (SQL or a future
  admin screen). Until then it is invisible to everyone else.
- A rejected shared note (`review_status='rejected'`) is blocked by a CHECK
  constraint from staying shared.

---

## 6. Suggested next steps (ranked by impact for a "No. 1" research platform)

1. **Admin screen for reviewing shared wisdom** — the table and rules exist; an
   approval list in the Admin Studio closes the loop (≈1 day).
2. **Study analytics from outcomes** — aggregate exam results per topic
   (`exam_results`, `exam_answers`) into "your weakest topics", then feed the
   top two into the learner brief. This is real personalisation from data the
   platform already owns (≈2 days).
3. **Spaced repetition from saved wisdom** — schedule flashcards for notes with a
   low `times_used` or a recent wrong answer (≈2 days).
4. **Citator view** — show later treatment of a case from `legal_cases` fields
   already present, with "verified" labels (≈3 days).
5. **Semantic search (pgvector)** — only after measuring recall complaints
   (≈2–3 days plus embedding cost).
6. **Multi-step agent orchestration (LangGraph)** — only if a concrete workflow
   needs branching tools; otherwise extend `orchestrator.js`.

**Metrics to watch:** clarification → answered follow-through rate, follow-up chip
clicks, answers with at least one verified citation, search zero-result rate,
time-to-first-result (`took_ms` is already returned), and memory deletions
(a spike means something feels intrusive).

---

## 7. Running the checks

```bash
npm run check                 # syntax (root + backend)
npm run test:frontend         # 184 frontend tests
npm --prefix backend test     # 427 backend tests
npm run test:browser          # Playwright (needs browsers installed)
```

The new tests use PGlite, so they run with no database and no API keys.

---

## 8. Files added or changed

**Added**

- `backend/migrations/014_learner_memory_and_wisdom.sql`
- `backend/src/services/intelligence/learnerMemory.js`
- `backend/src/services/intelligence/tutorDialogue.js`
- `backend/src/services/intelligence/wisdom.js`
- `backend/src/services/search/engine.js`
- `backend/src/routes/search.js`
- `backend/test/{tutorDialogue,learnerMemory,searchEngine,aiTutor}.test.js`
- `backend/migrations/015_student_feedback.sql`
- `backend/src/routes/feedback.js`
- `backend/test/feedback.test.js`
- `admin-feedback.mjs`
- `tests/browser/{ai-take-exam,exam-feedback}.spec.mjs`

**Changed**

- `backend/src/routes/ai.js` — learner context, clarification replies, memory and
  wisdom endpoints, suggestion metadata, `/me` first name.
- `backend/src/services/ai/studio.js` — learner brief + saved wisdom in prompts.
- `backend/src/services/ai/prompts.js` — tone contract + learner block.
- `backend/src/app.js` — mounts `/api/v1/search`.
- `backend/scripts/migrate.js` — applies migration 014.
- `installation.mjs` — installation header for `/api/v1/search`.
- `ai.html`, `study.html`, `research-search.mjs`, `integrations.css` — advanced
  filters, suggestions, safe snippet rendering.
- `ai-studio.mjs`, `ai.html`, `ai-page.css` — personalised greeting, follow-up
  chips, "What Fire remembers" panel, Take exam time chooser.
- `exam-results.{html,mjs,css}` — post-exam feedback to the administrator.
- `admin.html`, `admin.css` — Student feedback inbox.
- `backend/src/services/{examFormat.js,exams/draftFromMessage.js,intelligence/examPhases.js}`,
  `backend/src/routes/exams.js` — the chosen exam time, server-owned synchronized
  schedule and five-to-one writing/upload split.

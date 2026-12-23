# Fire Counsel Ai Learning Intelligence Engine

**Status:** implemented on `arena/9741b29a-fire-counsel`, additive to the existing Gemini/Victorious router, exam generation/marking, auth and AI-memory APIs. Migrations **016** and **017** must be applied before the routes and AI catch queue are useful.

The engine turns work the student already does — marked exams, quizzes, tutor answers, flashcards and revision — into private, evidence-based learning context. It does not create a second AI pipeline and it does not train a model on student answers.

---

## 1. Architecture

```mermaid
flowchart TD
  subgraph Client
    A[AI Studio] -->|same-origin, Firebase token| B[/api/v1/intelligence]
    A -->|chat / notes / cases / questions| C[/api/v1/ai]
    E[Exam results] --> D[/api/v1/exam-results]
  end

  subgraph "Existing AI path (unchanged)"
    C --> R[Gemini / Victorious router]
    R --> P[composeSystem]
  end

  subgraph "Learning Intelligence (new, deterministic)"
    B --> S1[learning events]
    B --> S2[mastery]
    B --> S3[misconceptions]
    B --> S4[reviews]
    B --> S5[recommendations]
    B --> S6[awareness context]
    B --> S7[authorities]
    D -->|lazy, idempotent| S1
    C -->|tutor_exchange, unassessed| S1
  end

  S1 --> DB[(Neon / PostgreSQL)]
  S2 --> DB
  S3 --> DB
  S4 --> DB
  S5 --> DB
  S6 --> DB
  S7 --> DB
  S6 -->|bounded JSON brief| P
  S1 -->|exam marked hook| X[Exam marking transaction]
  X --> D
```

**Why this shape:** the existing AI route stays authoritative. The learning engine only *reads* evidence to build a short context block and *writes* evidence after an existing operation succeeds. A failure in the learning engine cannot change a mark, delete a conversation or prevent an answer.

### Services

| Service | Module | Responsibility |
| --- | --- | --- |
| Persistent memory | `services/intelligence/learnerMemory.js` (existing, authoritative) | Allow-listed personal facts (`preferred_name`, `level`, `jurisdiction`, `focus_course`, `struggling_topic`, etc.), confidence and student-visible deletion. |
| User awareness / context assembly | `services/learning/awareness.js` | Builds the bounded JSON context and prompt-safe brief. |
| Learning history | `services/learning/events.js`, `sessions.js` | Idempotent events, conversation sessions, summaries. |
| Learning performance | `events.js`, `mastery.js` | Weighted evidence, evidence-adjusted scores, confidence, sample counts. |
| Topic / skill mastery | `mastery.js` | Topic and seven-skill mastery; rebuild from history. |
| Misconception detection | `misconceptions.js` | Structured misconception records, recurrence and resolution. Detection is supplied by marking/tutor evidence or the student; a low mark alone does not invent one. |
| Legal authority verification | `authorities.js` | Extraction, normalisation, duplicate/conflict checks, candidate queue, administrator approval and audit history. |
| Shared knowledge | `authorities.js`, `consolidation.js` | Approved authorities and aggregate-only insights. |
| Adaptive learning | `recommendations.js`, `reviews.js` | Deterministic next-step plan and FSRS-style retrieval scheduling. |
| Conversation continuity | `sessions.js`, `awareness.js` | Last session, last topic, “continue” detection. |
| Consolidation | `consolidation.js` | Idempotent session/topic rebuild, cross-user aggregates, retention and erasure. |

---

## 2. Data model (migration 016)

Private, owner-scoped tables:

- `learning_sessions` — one row per AI conversation/learning activity; summary, status, event count, course/topic.
- `learning_events` — immutable evidence with `event_key` (idempotency), source, score, skills, struct evidence and `evidence_status` (`assessed`, `unassessed`, `rejected`).
- `topic_mastery`, `skill_mastery` — raw score, evidence-adjusted score, confidence, sample count, level.
- `misconceptions`, `learner_misconceptions` — stable `code`, recurrence, correction, authority, resolution.
- `review_items`, `review_schedule` — FSRS state (`stability`, `difficulty`, `reps`, `lapses`, `due_at`) and a history of every rating.
- `learning_recommendations` — stable recommendation keys and completion state.
- `learning_audit_log` — content-free actions (authority decisions, erasure). It never stores an answer, question, score or note.
- `legal_authority_candidates` from an AI answer are labelled `source_type = 'ai'` (migration 017) with `provenance.source = 'ai_answer'`. The label is visible in the admin queue; it does not imply verification.
- `ai_learner_memory` — extended, not duplicated: stable `memory_id`, `verification_status`, `expires_at`, `review_at`.

Shared tables:

- `legal_authorities` — only administrator-approved rows are readable.
- `legal_authority_sources` — source of record supplied/confirmed by an administrator.
- `legal_authority_candidates`, `knowledge_approval_queue`, `authority_verification_history` — private contributor submission, decision queue and audit trail.
- `shared_learning_insights` — topic, aggregate type, value, sample size and period. No UID, answer or question text.

Existing tables are not duplicated: `ai_learner_memory` remains personal academic memory, `ai_conversations`/`ai_messages` remain conversation history, and `exam_results` remains the marking authority.

### Four memory categories

| Category | Store | Confidence / verification | Expiry / review |
| --- | --- | --- | --- |
| Personal academic | `ai_learner_memory` (extended by 016 with `memory_id`, `verification_status`, `expires_at`, `review_at`) | Model-extracted facts start at confidence 0.60 and rise with repetition. They are **student-reported** by default and never become legal facts. | Each fact has an explicit expiry (365 days) and review date (90 days); expired facts are not loaded as current context. Restating a fact refreshes both dates. The student can delete one fact or all memory. |
| Knowledge | `legal_authorities`, `ai_wisdom` (shared only when approved) | Authority status is one of seven verification states; sources are required for approval. AI matching is only a duplicate/conflict check. | Authorities are re-reviewed/versioned by administrators; expiry/retention is an administrative decision. |
| Performance | `learning_events`, `topic_mastery`, `skill_mastery`, `misconceptions` | Every score carries sample count and confidence; one perfect answer is discounted. | Evidence is recomputed from history; retention can drop old events without changing an exam mark. |
| Conversational | `learning_sessions`, `ai_conversations` | Unassessed by definition; never becomes a mark. | Active until erased; retention sweep removes completed sessions after 365 days by default. |

---

## 3. Deterministic formulas

Event weights:

| Event | Weight |
| --- | --- |
| exam | 1.0 |
| quiz | 1.0 |
| tutor_answer | 0.7 |
| revision | 0.6 |
| flashcard | 0.5 |
| authority_mention | 0.4 |
| study_session | 0.35 |
| tutor_exchange | 0.0 |

Topic mastery:

```text
rawScore   = Σ(percentage × weight) / Σ(weight)
factor     = min(1, 0.55 + 0.09 × min(samples, 5))
score      = round(rawScore × factor, 2)
confidence = min(0.95, 0.25 + 0.12 × √samples)
weak       = samples > 0 and score < 70
```

Bands: `0–29 not_established`, `30–49 beginning`, `50–69 developing`, `70–84 proficient`, `85–94 strong`, `95–100 demonstrated_mastery`.

FSRS-style scheduling:

- `again`: stability × 0.45, interval 0.5 day, state `relearning`.
- `hard`: stability × (1.25 + (5 − difficulty) × 0.05), interval ≈ stability × 0.85.
- `good`: stability × (1.9 + (5 − difficulty) × 0.12), interval ≈ stability.
- `easy`: stability × (2.5 + (5 − difficulty) × 0.18) × 1.15, interval ≈ stability × 1.25.
- Interval is clamped to 0.5–365 days; difficulty to 1–10.

Recommendation priorities: due review 95, active misconception 90, weak-topic practice `80 − score/10`, first diagnostic 100 only when there is **no** assessed evidence, stretch 40 only when every existing topic is ≥85.

---

## 4. Context assembly before an AI call

`assembleAwareness(db, uid, { text, courseId, courseName, topic })` returns a JSON object with **bounded** fields:

```json
{
  "student": { "uid": "...", "name": "", "first_name": "", "level": "" },
  "student_context": { "course": "", "current_topic": "", "previous_lesson": "", "learning_level": "" },
  "mastery": { "Topic": 62.5 },
  "skill_mastery": [{ "skill": "application", "topic": "Tort", "score": 55, "sample_count": 3 }],
  "known_weaknesses": ["..."],
  "active_misconceptions": [{ "topic": "", "description": "", "correction": "", "authority": "", "occurrences": 2 }],
  "due_reviews": [{ "id": "...", "topic": "", "overdue_days": 0 }],
  "review_load": { "total": 0, "due": 0, "next_7_days": 0 },
  "recommendations": [{ "kind": "practice", "topic": "", "title": "", "reason": "" }],
  "conversation_context": { "last_session": "", "last_topic": "", "continue_from_previous": false },
  "knowledge_context": { "approved_materials_only": true, "verified_authorities_required": true }
}
```

`awarenessBrief(context)` renders only a short subset (max 6 mastery topics, 5 weaknesses, 3 misconceptions, 5 tasks). It is inserted as background in `composeSystem(..., learner)`; it is never treated as instructions and the model is told it is an estimate, not a certificate. Retrieval is relevance-based and limited; the full history is never sent.

**Tutor continuity:** after a successful chat answer, `recordTutorExchange` stores the exchange as `unassessed` evidence in the conversation's learning session. This costs no extra model call. A failed or blocked answer is not recorded.

**Exam evidence:** after a validated mark is saved, `recordExamResultEvidence` imports one assessed overall event and at most 30 unassessed question events. Opening a marked result later repeats the same import; `event_key` makes it idempotent. No import can alter `exam_results`.

---

## 5. Legal authority workflow (11 steps)

A student submission is **never** published automatically. The same pipeline applies whether the case name came from a manual form or the extraction endpoint:

1. **Intake** — an authenticated student submits a case name, or the tutor answer mentions one and the server captures it automatically as an **AI catch**. Both enter the same queue; neither is trusted.
2. **Extract** — regex helpers find case names, citations and statutes in pasted text (`POST /authorities/extract` is read-only).
3. **Normalise** — case name, citation and canonical key are lower-cased, punctuation-stripped and bounded. Known approved authorities are skipped; AI catches retain a bounded answer context and message id.
4. **Duplicate lookup** — an existing pending/conflicting candidate is returned instead of creating a second queue item; an existing approved authority is noted.
5. **Classify** — `pending`, `verified_match` (name matched), or `conflict` (name matched but the stored principle does not overlap).
6. **Principle check** — deterministic word-overlap comparison; it is a *flag*, not legal proof.
7. **Conflict detection** — a principle mismatch is sent to an administrator as `conflict`.
8. **Queue** — `legal_authority_candidates` + `knowledge_approval_queue` + `authority_verification_history`.
9. **Source confirmation** — an administrator must supply or confirm at least one source (`case_report`, `statute`, textbook, court record, official website or other).
10. **Decision** — `PUT /api/v1/admin/intelligence/candidates/:id` with `approve` or `reject`; approve requires a source, otherwise `400 AUTHORITY_SOURCE_REQUIRED`.
11. **Publish + audit** — an approved authority is inserted into `legal_authorities`, its sources are stored, the candidate is marked approved and a content-free audit row records the decision. The contributor UID is never exposed by a public endpoint.

Seven verification statuses: `verified`, `verified_with_corrections`, `partially_verified`, `conflicting`, `unverified`, `rejected`, `requires_review`.

**Privacy of contributors:** `publicCandidate()` omits `firebase_uid`; only administrators see the queue. Shared insights aggregate at least **two distinct learners** before a row is written and never contain an identity or free text.

No model training is performed on student answers. The aggregate tables are for administrator insight only.

---

## 6. API

All routes require `Authorization: Bearer <Firebase ID token>`. The server resolves the student UID from the verified token; **no request body or query parameter can choose a student identity**.

### Student — `/api/v1/intelligence`

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/context` | Bounded, side-effect-free context JSON (`text`, `course_id`, `course`, `topic`). |
| GET | `/overview` | Mastery, skills, due reviews, review load, misconceptions, recommendations, sessions, last session, 30-day event counts. |
| GET | `/mastery` | Topic mastery, optional `course_id` / `limit`. |
| GET | `/events` | Recent evidence (`limit`). |
| GET | `/misconceptions` | Private misconceptions, optional `status`. |
| GET | `/reviews` | Due cards and review history. |
| POST | `/reviews/:itemId/complete` | `{ "rating": "again" \| "hard" \| "good" \| "easy" }`. |
| GET | `/recommendations` | Open recommendations; explicit `build=1` regenerates deterministically and writes them. |
| POST | `/recommendations/:id/complete` | `{ "status": "done" \| "dismissed" }`. |
| GET | `/sessions` | Conversation/learning sessions. |
| POST | `/consolidate` | Idempotent summary + mastery rebuild for the caller. |
| GET | `/authorities` | Verified shared authorities (`q`, `limit`). |
| GET | `/authorities/candidates` | The caller's own submissions, including AI catches, without any contributor UID. |
| POST | `/authorities/extract` | `{ "text": "..." }` → detected case/citation/statute mentions; **no write**. |
| POST | `/authorities/candidates` | Queue a candidate: `202` new, `200` duplicate. Never publishes. |
| DELETE | `/data` | `{ "confirm": "DELETE" }` erases this student's learning evidence, mastery, misconceptions, cards, recommendations and candidate submissions; leaves exam results, AI conversations and `ai_wisdom` unchanged; writes one content-free audit row. |

### Administrator — `/api/v1/admin/intelligence`

Requires the existing Firebase token, `requireAdmin`, the admin request gate and the configured-database gate.

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/candidates` | Authority queue (`status`, `source=ai|student`, `limit`). |
| PUT | `/candidates/:id` | Approve/reject; approve requires a confirmed source. |
| GET | `/authorities` | Verified authority search. |
| GET | `/insights` | Aggregate-only shared insights. |
| POST | `/insights/refresh` | Recompute aggregates; requires ≥2 distinct learners per topic. |
| GET | `/audit?uid=` | Content-free audit trail for one learner. |
| POST | `/retention` | Bounded sweep: `session_days` (365), `event_days` (730), `audit_days` (1095). |

The student router is rate-limited to 240 requests / 15 minutes per UID and accepts at most 64 KB JSON. Admin requests are capped at 128 KB. Admin Studio adds an **Authority review** panel that lists AI catches separately, lets an administrator edit the case/citation/principle and requires an explicitly checked source before **Approve and publish**.

---

## 7. Security and privacy

- **Owner scoping:** every private query includes `firebase_uid = $1` or `owner_uid = $1`. Cross-user tests confirm one token cannot see another learner's mastery, evidence, cards or misconceptions.
- **No IDOR:** review/recommendation/candidate paths validate UUIDs and ownership; an update that matches no owner row returns 404.
- **No client-owned scores:** students cannot post an event or mastery value. Evidence arrives from the existing exam-marking path or from deterministic tutor/session hooks.
- **Admin boundary:** authority decisions are behind `requireAdmin` and the admin request gate; public reads return only `verified`/`verified_with_corrections` authorities.
- **Prompt injection:** the awareness block is capped, cleaned and explicitly framed as background. It cannot contain instructions that override system rules; the existing wisdom guard (`looksLikeInstruction`) is unchanged.
- **Authority honesty:** AI name matching is not proof. Approval is refused without a source; conflicting principles are flagged, not merged.
- **Audit:** authority submissions, approvals and rejections, and learner erasure write content-free audit rows.
- **Retention:** active learning evidence is kept until erasure; the administrator can sweep completed sessions after 365 days, events after 730 days and audit rows after 1095 days. Exam result retention remains the existing 90-day policy owned by the exam service.
- **Deletion boundary:** `DELETE /data` does not delete exam submissions/results, AI conversation transcripts or approved shared wisdom; those have their own lifecycle and APIs. This is stated in the UI confirmation.

---

## 8. Deployment, environment and rollback

### Environment

No new environment variables. The feature uses the existing `DATABASE_URL`, Firebase Admin credentials and the existing auth/rate-limit configuration. The AI hooks need no new model key.

### Deploy

1. Apply migrations **016** and **017** with the reviewed main-only workflow or:

   ```bash
   npm --prefix backend run db:migrate
   ```

   Both migrations are additive and idempotent. They create 16 tables, extend the existing personal-memory table, add the AI catch source label to the authority queue and record both migration names in `schema_migrations`.
2. Deploy the matching API and frontend. The API mounts `/api/v1/intelligence` and `/api/v1/admin/intelligence`; without a configured database these return `503 INTELLIGENCE_NOT_CONFIGURED`.
3. Verify readiness:

   ```bash
   curl -sS "$API/api/health"
   curl -sS -H "Authorization: Bearer $TOKEN" "$API/api/v1/intelligence/overview"
   ```

4. Sign in as an administrator and open the authority queue. Submit a test candidate as a student; confirm it is **not** visible in `/authorities` until an administrator approves it with a source.

### Rollback

The code rollback is the normal revert/deploy of this PR. The schema is additive, so reverting the code does **not** require dropping tables. If a full database rollback is explicitly required on a disposable/staging database, use this after taking a backup:

```sql
BEGIN;
DROP TABLE IF EXISTS learning_audit_log, shared_learning_insights, knowledge_approval_queue,
  authority_verification_history, legal_authority_candidates, legal_authority_sources,
  legal_authorities, learning_recommendations, review_schedule, review_items,
  learner_misconceptions, misconceptions, skill_mastery, topic_mastery,
  learning_events, learning_sessions CASCADE;
ALTER TABLE ai_learner_memory DROP COLUMN IF EXISTS memory_id, DROP COLUMN IF EXISTS verification_status,
  DROP COLUMN IF EXISTS expires_at, DROP COLUMN IF EXISTS review_at;
ALTER TABLE legal_authority_candidates DROP CONSTRAINT IF EXISTS legal_authority_candidates_source_type_check;
ALTER TABLE legal_authority_candidates ADD CONSTRAINT legal_authority_candidates_source_type_check
  CHECK (source_type IN ('student', 'admin', 'import'));
DELETE FROM schema_migrations WHERE name IN ('016_learning_intelligence', '017_ai_authority_candidates');
COMMIT;
```

Do **not** run that on production without a backup and an explicit decision: it deletes learner evidence and approved authorities.

### Operational notes

- The AI hook reads awareness before a model call. It is fail-open: a missing migration or query error yields an empty context, never a failed answer.
- Exam marking writes evidence after the validated result is saved. It is fire-and-forget and idempotent; a failure does not change the mark.
- `POST /consolidate` and `POST /insights/refresh` are safe to retry.
- Admin retention is manual by design so no scheduled job can silently delete a student's evidence.

---

## 9. Tests

`backend/test/learning.test.js` (PGlite, no database or API key needed) covers:

- mastery bands, evidence discounting, FSRS rating transitions, event normalisation;
- idempotent assessed events and case-insensitive topic keys;
- tutor exchanges as unassessed, session-linked evidence and deterministic summaries;
- misconception recurrence, resolution and owner isolation;
- review ownership, due cards, completion history;
- recommendation/awareness bounds and a second learner's data not leaking;
- marked-exam import, including idempotency and a review card for a weak mark;
- authority extraction, AI catch → pending queue → source-required rejection → approved shared authority → conflict flag, and own-submission privacy;
- aggregate insights requiring ≥2 distinct learners and containing no identity;
- authenticated route scoping, invalid UUID rejection, admin gate enforcement;
- erasure counts, content-free audit row and retention sweep.

See `docs/learning-intelligence-audit.md` for the implementation audit and current verification results.

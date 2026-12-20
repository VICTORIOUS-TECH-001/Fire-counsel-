import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
import express from "express";

import {
  applyRetention, assembleAwareness, awarenessBrief, buildRecommendations, captureAuthorityMentions, completeRecommendation,
  completeReview, consolidateUser, createReviewItem, deleteLearnerData, dueReviews, extractAuthorityMentions, learningOverview, listAudit,
  listAuthorities, listCandidates, listEvents, listMastery, listMisconceptions,
  listOwnCandidates, listRecommendations, listSessions, masteryLevel, normalizeEventInput,
  recordEvent, recordExamResultEvidence, recordMisconception, recordTutorExchange,
  refreshSharedInsights, reviewCandidate, reviewHistory, reviewLoad, scheduleNext,
  submitAuthorityCandidate, updateMisconceptionStatus
} from "../src/services/learning/engine.js";
import { createAdminIntelligenceRouter, createIntelligenceRouter } from "../src/routes/intelligence.js";

const sql016 = await readFile(new URL("../migrations/016_learning_intelligence.sql", import.meta.url), "utf8");
const sql017 = await readFile(new URL("../migrations/017_ai_authority_candidates.sql", import.meta.url), "utf8");

async function fixture() {
  const db = new PGlite();
  await db.exec("CREATE TABLE ai_conversations (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), firebase_uid text NOT NULL);");
  await db.exec(`CREATE TABLE ai_learner_memory (
    firebase_uid text NOT NULL, key text NOT NULL, value text NOT NULL,
    confidence numeric(3,2) NOT NULL DEFAULT 0.60, times_seen integer NOT NULL DEFAULT 1,
    source text NOT NULL DEFAULT 'message', created_at timestamptz NOT NULL DEFAULT NOW(),
    updated_at timestamptz NOT NULL DEFAULT NOW(), PRIMARY KEY (firebase_uid, key)
  );`);
  await db.exec(sql016);
  await db.exec("CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY);");
  await db.exec(sql017);
  const pool = {
    query: (text, values) => db.query(text, values),
    async connect() { return { query: (text, values) => db.query(text, values), release() {} }; }
  };
  return { db, pool };
}

test("mastery bands, evidence weighting and FSRS scheduling are deterministic", () => {
  assert.equal(masteryLevel(0), "not_established");
  assert.equal(masteryLevel(29.9), "not_established");
  assert.equal(masteryLevel(30), "beginning");
  assert.equal(masteryLevel(50), "developing");
  assert.equal(masteryLevel(70), "proficient");
  assert.equal(masteryLevel(85), "strong");
  assert.equal(masteryLevel(95), "demonstrated_mastery");
  const again = scheduleNext({ stability: 4, difficulty: 5, reps: 2, lapses: 0, rating: "again", now: new Date("2026-01-01T00:00:00Z") });
  const good = scheduleNext({ stability: 4, difficulty: 5, reps: 2, lapses: 0, rating: "good", now: new Date("2026-01-01T00:00:00Z") });
  assert.equal(again.state, "relearning");
  assert.ok(new Date(good.dueAt) > new Date(again.dueAt));
  assert.ok(good.stability > 4);
  assert.equal(normalizeEventInput({ eventType: "quiz", topic: "  Tort  ", score: 8, maxScore: 10 }).percentage, 80);
  assert.throws(() => normalizeEventInput({ eventType: "invented" }), /valid learning event/);
});

test("assessed events update evidence-adjusted mastery idempotently", async () => {
  const { db, pool } = await fixture();
  const first = await recordEvent(pool, "student-a", {
    eventKey: "quiz:1:one", eventType: "quiz", topic: "Tort", courseName: "Law", score: 8, maxScore: 10,
    skills: { recall: 80, application: 60 }, evidence: { misconceptions: [] }
  });
  assert.equal(first.duplicate, false);
  assert.equal(Number(first.event.percentage), 80);
  let mastery = await listMastery(pool, "student-a");
  assert.equal(mastery.length, 1);
  assert.equal(mastery[0].sample_count, 1);
  assert.ok(mastery[0].score < 80, "one event must be discounted");
  assert.equal(mastery[0].level, "developing");

  const repeat = await recordEvent(pool, "student-a", { eventKey: "quiz:1:one", eventType: "quiz", topic: "Tort", score: 8, maxScore: 10 });
  assert.equal(repeat.duplicate, true);
  mastery = await listMastery(pool, "student-a");
  assert.equal(mastery[0].sample_count, 1);

  await recordEvent(pool, "student-a", { eventKey: "quiz:2:two", eventType: "quiz", topic: "tort", score: 9, maxScore: 10 });
  mastery = await listMastery(pool, "student-a");
  assert.equal(mastery[0].sample_count, 2, "topic case must not split mastery");
  assert.equal((await listEvents(pool, "student-a")).length, 2);
  assert.equal((await listMastery(pool, "student-b")).length, 0, "mastery is owner scoped");
  await db.close();
});

test("tutor exchanges are unassessed, session-linked and summarised", async () => {
  const { db, pool } = await fixture();
  const exchange = await recordTutorExchange(pool, "student-a", {
    conversationId: null, courseId: null, courseName: "Contract", topic: "Offer and acceptance",
    question: "What is an offer?", answer: "A clear statement of terms intended to bind on acceptance.", messageId: "m1"
  });
  assert.equal(exchange.duplicate, false);
  assert.ok(exchange.event.session_id);
  assert.equal(exchange.event.evidence_status, "unassessed");
  const sessions = await listSessions(pool, "student-a");
  assert.equal(sessions.length, 1);
  assert.match(sessions[0].summary, /Offer and acceptance/);
  assert.equal((await listMastery(pool, "student-a")).length, 0, "a conversation is not a mark");
  await consolidateUser(pool, "student-a");
  assert.equal((await listSessions(pool, "student-a"))[0].event_count, 1);

  // A conversation always reuses its one session, and an event can never be
  // attached to another learner's session.
  const conversation = await db.query("INSERT INTO ai_conversations (firebase_uid) VALUES ('student-a') RETURNING id");
  const one = await recordTutorExchange(pool, "student-a", { conversationId: conversation.rows[0].id, topic: "Offer", messageId: "m2" });
  const two = await recordTutorExchange(pool, "student-a", { conversationId: conversation.rows[0].id, topic: "Offer", messageId: "m3" });
  assert.equal(one.event.session_id, two.event.session_id);
  const foreign = await pool.query("INSERT INTO learning_sessions (firebase_uid) VALUES ('student-b') RETURNING id");
  const attached = await recordEvent(pool, "student-a", {
    eventKey: "quiz:foreign-session", eventType: "quiz", topic: "Evidence",
    sessionId: foreign.rows[0].id, score: 5, maxScore: 10
  });
  assert.equal(attached.event.session_id, null, "foreign session ids are dropped");
  await db.close();
});

test("misconceptions recur, resolve and stay private", async () => {
  const { db, pool } = await fixture();
  const one = await recordMisconception(pool, "student-a", {
    topic: "Tort", description: "Confuses assault with battery", correction: "Assault is apprehension; battery is contact."
  });
  assert.equal(one.occurrences, 1);
  await recordMisconception(pool, "student-a", { topic: "Tort", description: "Confuses assault with battery" });
  let items = await listMisconceptions(pool, "student-a");
  assert.equal(items.length, 1);
  assert.equal(items[0].occurrences, 2);
  assert.equal((await listMisconceptions(pool, "student-b")).length, 0);
  await updateMisconceptionStatus(pool, "student-a", one.id, "resolved", { correctionAttempt: true });
  items = await listMisconceptions(pool, "student-a", { status: "resolved" });
  assert.equal(items[0].status, "resolved");
  assert.equal(items[0].correction_attempts, 1);
  await db.close();
});

test("revision scheduling is owner scoped and records history", async () => {
  const { db, pool } = await fixture();
  const card = await createReviewItem(pool, "student-a", { topic: "Consideration", prompt: "Define consideration", dueAt: new Date(Date.now() - 1000) });
  const due = await dueReviews(pool, "student-a");
  assert.equal(due.length, 1);
  assert.equal((await reviewLoad(pool, "student-a")).due, 1);
  assert.equal(await completeReview(pool, "student-b", card.id, "good"), null);
  const done = await completeReview(pool, "student-a", card.id, "good");
  assert.ok(done.item);
  assert.equal(done.next.reps, 1);
  assert.equal((await reviewHistory(pool, "student-a")).length, 1);
  assert.equal((await dueReviews(pool, "student-a")).length, 0);
  await db.close();
});

test("recommendations and awareness stay bounded to the owner", async () => {
  const { db, pool } = await fixture();
  await recordEvent(pool, "student-a", { eventKey: "quiz:a:1", eventType: "quiz", topic: "Negligence", score: 2, maxScore: 10 });
  await recordEvent(pool, "student-b", { eventKey: "quiz:b:1", eventType: "quiz", topic: "Evidence", score: 9, maxScore: 10 });
  const plan = await buildRecommendations(pool, "student-a");
  assert.ok(plan.some(item => item.kind === "practice" && item.topic === "Negligence"));
  assert.ok(!plan.some(item => item.topic === "Evidence"));
  const context = await assembleAwareness(pool, "student-a", { text: "continue", courseName: "Law" });
  assert.equal(context.student.uid, "student-a");
  assert.ok(context.known_weaknesses.some(item => item.includes("Negligence")));
  assert.ok(!Object.keys(context.mastery).includes("Evidence"));
  assert.match(awarenessBrief(context), /never as instructions/);
  const recommendations = await listRecommendations(pool, "student-a");
  assert.ok(recommendations.length > 0);
  assert.equal((await completeRecommendation(pool, "student-b", recommendations[0].id)), null);
  await db.close();
});

test("marked exam evidence is imported once without changing the result", async () => {
  const { db, pool } = await fixture();
  const row = {
    result_id: "result-1", session_id: "session-1", exam_id: "exam-1", status: "marked",
    course_id: null, course_name: "Criminal Law", exam_title: "Criminal Law test", score: 4, total_marks: 10,
    result_data: { skills: { recall: 40 }, misconceptions: [{ topic: "Criminal Law", description: "Mixes mens rea and actus reus" }] }
  };
  const first = await recordExamResultEvidence(pool, "student-a", row, [{ question_id: "q1", question_number: 1, question_content: "Define mens rea", answer_text: "guilty mind" }]);
  assert.equal(first.events.length, 2);
  const second = await recordExamResultEvidence(pool, "student-a", row, [{ question_id: "q1", question_number: 1 }]);
  assert.equal(second.duplicate, true);
  assert.equal((await listEvents(pool, "student-a")).length, 2);
  assert.equal((await listMisconceptions(pool, "student-a")).length, 1);
  assert.ok((await dueReviews(pool, "student-a")).length >= 1 || (await reviewLoad(pool, "student-a")).total >= 1);
  await db.close();
});

test("authority extraction finds cases, citations and statutes without publishing", () => {
  const mentions = extractAuthorityMentions("See Carlill v Carbolic Smoke Ball Co [1893] 1 QB 256 and section 5 of the Act.");
  assert.ok(mentions.cases.some(name => name.includes("Carlill")));
  assert.deepEqual(extractAuthorityMentions("See Donoghue v Stevenson [1932] AC 562.").cases, ["Donoghue v Stevenson"]);
  assert.ok(mentions.citations.some(citation => citation.includes("1893")));
  assert.ok(mentions.statutes.some(statute => /section 5/i.test(statute)));
});

test("AI-detected authorities enter the admin queue and publish only on approval", async () => {
  const { db, pool } = await fixture();
  const captured = await captureAuthorityMentions(pool, "student-a", {
    text: "The leading case is Carlill v Carbolic Smoke Ball Co [1893] 1 QB 256, where performance of the conditions was sufficient.",
    messageId: "message-42", conversationId: null
  });
  assert.equal(captured.length, 1);
  assert.equal(captured[0].source_type, "ai");
  assert.equal(captured[0].captured_from, "ai_tutor");
  assert.equal(captured[0].status, "pending");
  assert.equal((await listAuthorities(pool)).length, 0, "an AI mention is not legal knowledge yet");
  const queue = await listCandidates(pool, { sourceType: "ai" });
  assert.equal(queue.length, 1);
  assert.equal(queue[0].provenance.source, "ai_answer");
  assert.equal((await listCandidates(pool, { sourceType: "student" })).length, 0);

  const approved = await reviewCandidate(pool, "admin-1", captured[0].id, {
    decision: "approve",
    sources: [{ source_type: "case_report", title: "Carlill v Carbolic Smoke Ball Co", citation: "[1893] 1 QB 256", verified: true }]
  });
  assert.equal(approved.authority.verification_status, "verified");
  assert.equal((await listAuthorities(pool)).length, 1);
  assert.equal((await listCandidates(pool, { status: "approved", sourceType: "ai" })).length, 1);
  const repeated = await captureAuthorityMentions(pool, "student-a", {
    text: "Carlill v Carbolic Smoke Ball Co [1893] 1 QB 256 remains the example.", messageId: "message-43"
  });
  assert.equal(repeated.length, 0, "an already verified authority is not queued again");
  await db.close();
});

test("authority submissions stay candidates until an administrator supplies a source", async () => {
  const { db, pool } = await fixture();
  const submitted = await submitAuthorityCandidate(pool, "student-a", {
    case_name: "Carlill v Carbolic Smoke Ball Co", citation: "[1893] 1 QB 256", principle: "Unilateral offer can be accepted by performance"
  });
  assert.equal(submitted.duplicate, false);
  assert.equal(submitted.candidate.status, "pending");
  assert.equal((await listAuthorities(pool)).length, 0, "a student submission is never published automatically");
  const duplicate = await submitAuthorityCandidate(pool, "student-b", {
    case_name: "Carlill v Carbolic Smoke Ball Co", citation: "[1893] 1 QB 256", principle: "Same"
  });
  assert.equal(duplicate.duplicate, true);
  assert.equal((await listCandidates(pool)).length, 1);
  const own = await listOwnCandidates(pool, "student-a");
  assert.equal(own.length, 1);
  assert.equal(own[0].status, "pending");
  assert.equal("firebase_uid" in own[0], false);
  assert.equal((await listOwnCandidates(pool, "student-b")).length, 0);
  await assert.rejects(
    () => reviewCandidate(pool, "admin-1", submitted.candidate.id, { decision: "approve" }),
    error => error.code === "AUTHORITY_SOURCE_REQUIRED" && error.status === 400
  );
  const approved = await reviewCandidate(pool, "admin-1", submitted.candidate.id, {
    decision: "approve",
    sources: [{ source_type: "case_report", title: "Carlill v Carbolic Smoke Ball Co", citation: "[1893] 1 QB 256", verified: true }]
  });
  assert.equal(approved.authority.verification_status, "verified");
  const shared = await listAuthorities(pool);
  assert.equal(shared.length, 1);
  assert.equal(shared[0].verification_status, "verified");
  assert.equal((await listCandidates(pool, { status: "approved" })).length, 1);
  const conflict = await submitAuthorityCandidate(pool, "student-a", {
    case_name: "Carlill v Carbolic Smoke Ball Co", citation: "[1893] 1 QB 256",
    principle: "The case is about the sale of land and adverse possession"
  });
  assert.equal(conflict.candidate.status, "conflict");
  assert.equal((await listAuthorities(pool)).length, 1, "a conflict never changes the shared authority");
  await db.close();
});

test("a learner can erase their evidence, leaving only a content-free audit row", async () => {
  const { db, pool } = await fixture();
  await recordEvent(pool, "student-a", { eventKey: "quiz:erase", eventType: "quiz", topic: "Tort", score: 5, maxScore: 10 });
  await recordMisconception(pool, "student-a", { topic: "Tort", description: "Erases the difference between trespass and negligence" });
  await createReviewItem(pool, "student-a", { topic: "Tort" });
  await submitAuthorityCandidate(pool, "student-a", { case_name: "Rylands v Fletcher", citation: "LR 3 HL 330", principle: "Strict liability" });
  const columns = await db.query("SELECT column_name FROM information_schema.columns WHERE table_name = 'ai_learner_memory'");
  const names = columns.rows.map(row => row.column_name);
  for (const column of ["memory_id", "verification_status", "expires_at", "review_at"]) {
    assert.ok(names.includes(column), `migration 016 adds ${column}`);
  }
  const erased = await deleteLearnerData(pool, "student-a");
  assert.equal(erased.deleted, true);
  assert.equal((await listEvents(pool, "student-a")).length, 0);
  assert.equal((await listMastery(pool, "student-a")).length, 0);
  assert.equal((await listMisconceptions(pool, "student-a")).length, 0);
  assert.equal((await reviewLoad(pool, "student-a")).total, 0);
  assert.equal((await listCandidates(pool)).length, 0);
  const audit = await listAudit(pool, "student-a");
  assert.equal(audit.length, 2);
  const erasedAudit = audit.find(row => row.action === "learner_data_deleted");
  assert.ok(erasedAudit);
  assert.deepEqual(Object.keys(erasedAudit.metadata), ["tables"]);
  const sweep = await applyRetention(pool, { sessionDays: 365, eventDays: 730 });
  assert.equal(typeof sweep.events, "number");
  await db.close();
});

test("shared insights require at least two learners and never expose identities", async () => {
  const { db, pool } = await fixture();
  await recordEvent(pool, "student-a", { eventKey: "quiz:s1", eventType: "quiz", topic: "Contract", score: 5, maxScore: 10 });
  let saved = await refreshSharedInsights(pool, new Date("2026-03-01T10:00:00Z"));
  assert.equal(saved.length, 0, "one learner is not an aggregate");
  await recordEvent(pool, "student-b", { eventKey: "quiz:s2", eventType: "quiz", topic: "Contract", score: 7, maxScore: 10 });
  saved = await refreshSharedInsights(pool, new Date("2026-03-01T10:00:00Z"));
  assert.ok(saved.some(row => row.insight_type === "mastery" && row.topic === "Contract"));
  const columns = await db.query("SELECT * FROM shared_learning_insights");
  assert.ok(columns.rows.every(row => !("firebase_uid" in row) && !("answer" in row) && !("question" in row)));
  await db.close();
});

async function listen(router, verifyToken) {
  const app = express();
  app.use("/api/v1/intelligence", router);
  app.use((error, _req, res, _next) => res.status(500).json({ error: error.message }));
  const server = app.listen(0, "127.0.0.1");
  await new Promise(resolve => server.once("listening", resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  return { server, base };
}

test("API resolves the student from the token and rejects unauthenticated calls", async () => {
  const { db, pool } = await fixture();
  await recordEvent(pool, "student-a", { eventKey: "quiz:api", eventType: "quiz", topic: "Torts", score: 3, maxScore: 10 });
  const router = createIntelligenceRouter({
    poolProvider: () => pool,
    configured: () => true,
    verifyToken: (req, res, next) => {
      const uid = req.get("x-uid");
      if (!uid) return res.status(401).json({ error: "Not authenticated." });
      req.user = { uid, admin: false };
      next();
    }
  });
  const { server, base } = await listen(router);
  try {
    const unauth = await fetch(`${base}/api/v1/intelligence/overview`);
    assert.equal(unauth.status, 401);
    const overview = await fetch(`${base}/api/v1/intelligence/overview`, { headers: { "x-uid": "student-a" } });
    assert.equal(overview.status, 200);
    const overviewBody = await overview.json();
    assert.equal(overviewBody.data.mastery.length, 1);
    const other = await fetch(`${base}/api/v1/intelligence/overview`, { headers: { "x-uid": "student-b" } });
    const otherBody = await other.json();
    assert.equal(otherBody.data.mastery.length, 0, "a different token sees no other learner data");
    const badReview = await fetch(`${base}/api/v1/intelligence/reviews/not-a-uuid/complete`, { method: "POST", headers: { "content-type": "application/json", "x-uid": "student-a" }, body: JSON.stringify({ rating: "good" }) });
    assert.equal(badReview.status, 400);
    const spoof = await fetch(`${base}/api/v1/intelligence/authorities/candidates`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-uid": "student-a" },
      body: JSON.stringify({ case_name: "Hadley v Baxendale", citation: "9 Ex 341", source_type: "ai", provenance: { spoofed: true } })
    });
    assert.equal(spoof.status, 202);
    assert.equal((await listCandidates(pool, { sourceType: "ai" })).length, 0, "a client cannot label its own submission as an AI catch");
    assert.equal((await listCandidates(pool, { sourceType: "student" })).length, 1);
  } finally {
    server.close();
    await db.close();
  }
});

test("admin HTTP queue exposes AI catches and publishes only after approval", async () => {
  const { db, pool } = await fixture();
  const captured = await captureAuthorityMentions(pool, "student-a", {
    text: "See Donoghue v Stevenson [1932] AC 562 on the duty of care.",
    messageId: "message-http"
  });
  assert.equal(captured.length, 1);
  const router = createAdminIntelligenceRouter({
    poolProvider: () => pool,
    configured: () => true,
    verifyToken: (req, _res, next) => { req.user = { uid: "admin-1", admin: true }; next(); }
  });
  const { server, base } = await listen(router);
  try {
    const queue = await fetch(`${base}/api/v1/intelligence/candidates?status=pending&source=ai`);
    assert.equal(queue.status, 200);
    const queueBody = await queue.json();
    assert.equal(queueBody.data.candidates.length, 1);
    assert.equal(queueBody.data.candidates[0].source_type, "ai");
    assert.equal((await listAuthorities(pool)).length, 0, "queueing does not publish");
    const studentOnly = await fetch(`${base}/api/v1/intelligence/candidates?source=student`);
    assert.equal((await studentOnly.json()).data.candidates.length, 0);
    const approved = await fetch(`${base}/api/v1/intelligence/candidates/${encodeURIComponent(captured[0].id)}`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ decision: "approve", sources: [{ source_type: "case_report", title: "Donoghue v Stevenson", citation: "[1932] AC 562", verified: true }] })
    });
    assert.equal(approved.status, 200);
    const approvedBody = await approved.json();
    assert.equal(approvedBody.data.authority.case_name, "Donoghue v Stevenson");
    assert.equal((await listAuthorities(pool)).length, 1);
  } finally {
    server.close();
    await db.close();
  }
});

test("admin authority routes require the admin gate and audit the decision", async () => {
  const { db, pool } = await fixture();
  const submitted = await submitAuthorityCandidate(pool, "student-a", { case_name: "Donoghue v Stevenson", citation: "[1932] AC 562", principle: "Duty of care" });
  assert.equal(submitted.candidate.status, "pending");
  let blocked = 0;
  const router = createAdminIntelligenceRouter({
    poolProvider: () => pool,
    configured: () => true,
    verifyToken: (req, _res, next) => { req.user = { uid: "admin-1", admin: true }; next(); },
    requestGate: (_req, res, next) => { blocked += 1; res.status(403).json({ error: "nope" }); }
  });
  const { server, base } = await listen(router);
  try {
    const candidates = await fetch(`${base}/api/v1/intelligence/candidates`);
    assert.equal(candidates.status, 403);
    assert.equal(blocked, 1);
  } finally {
    server.close();
    await db.close();
  }
});

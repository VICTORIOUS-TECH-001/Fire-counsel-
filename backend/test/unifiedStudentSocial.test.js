import assert from "node:assert/strict";
import { once } from "node:events";
import { readFileSync } from "node:fs";
import { after, before, test } from "node:test";
import express from "express";
import { PGlite } from "@electric-sql/pglite";
import { createUnifiedStudentRouter } from "../src/routes/unifiedStudent.js";
import { createStudentWorkspaceRouter } from "../src/routes/studentWorkspace.js";
import { createSocialRouter } from "../src/routes/social.js";
import { createSitePagesRouter } from "../src/routes/sitePages.js";
import { generateAdmin } from "../src/services/documents/adminProviders.js";
import { runSocialAiWithVictorious, isVictoriousConfigured } from "../src/services/ai/victorious.js";

let db;
let pool;

before(async () => {
  db = new PGlite();
  await db.exec("CREATE DOMAIN vector AS text; CREATE TABLE schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now());");
  const migDir = new URL("../migrations/", import.meta.url);
  for (const file of [
    "000_original_tables.sql",
    "001_student_profiles.sql",
    "002_ai_studio.sql",
    "003_site_and_documents.sql",
    "005_premium.sql",
    "006_indexes_and_constraints.sql",
    "007_examiner_hall.sql",
    "008_exam_upload_review.sql",
    "009_ai_reliability.sql",
    "011_synchronized_exam_schedule.sql",
    "012_synchronized_exam_host_start.sql",
    "013_persistent_exam_marking_jobs.sql",
    "014_learner_memory_and_wisdom.sql",
    "015_student_feedback.sql",
    "016_learning_intelligence.sql",
    "019_sas_administration.sql",
    "024_student_profile_completion.sql",
    "026_unified_student_social_workspace.sql",
    "028_student_profile_editing.sql",
    "029_social_administration_suite.sql"
  ]) {
    const sql = readFileSync(new URL(file, migDir), "utf8").replace(/CREATE EXTENSION IF NOT EXISTS vector;/gi, "");
    await db.exec(sql);
  }
  await db.exec(`
    INSERT INTO legal_cases (case_name, citation, court, year, ratio_decidendi, verification_status)
    VALUES ('Carlill v Carbolic Smoke Ball Co', '[1893] 1 QB 256', 'Court of Appeal', 1893, 'Unilateral contract offer accepted by performance.', 'verified');
  `);

  await db.query("INSERT INTO legal_cases (case_name, citation, court, year, ratio_decidendi) VALUES ($1,$2,$3,$4,$5)",
    ["Carlill v Carbolic Smoke Ball Co", "[1893] 1 QB 256", "Court of Appeal", 1893, "Unilateral contract offer accepted by performance."]);

  pool = {
    query: (text, values = []) => db.query(text, values),
    connect: async () => ({ query: (text, values = []) => db.query(text, values), release() {} })
  };
});

after(async () => { await db?.close(); });

async function startHarness(t) {
  const app = express();
  app.use(express.json({ limit: "2mb" }));
  app.use(express.raw({ type: "image/*", limit: "4mb" }));
  const users = {
    "student-1": { uid: "student-1", email: "ada@law.example", name: "Ada Nwosu", picture: "https://lh3.googleusercontent.com/a/ada-google", admin: false },
    "student-2": { uid: "student-2", email: "tunde@law.example", name: "Tunde Bello", picture: "https://lh3.googleusercontent.com/a/tunde-google", admin: false },
    "complete-1": { uid: "complete-1", email: "complete@law.example", name: "Complete Student", admin: false },
    "photo-1": { uid: "photo-1", email: "photo@law.example", name: "Photo Student", picture: "https://lh3.googleusercontent.com/a/photo-google", admin: false },
    "admin-1": { uid: "admin-1", email: "admin@firecounsel.example", name: "Fire Admin", admin: true }
  };
  const verifyToken = (req, res, next) => {
    const key = req.get("Authorization")?.replace("Bearer ", "");
    if (!users[key]) return res.status(401).json({ error: "Unauthorized" });
    req.user = { ...users[key], ...(req.get("X-Test-Email") ? { email: req.get("X-Test-Email") } : {}) };
    next();
  };
  const env = { DATABASE_URL: "postgres://mock", AI_API_KEY: "victorious-single-render-key", AI_BASE_URL: "https://new-engine.victorioustechaistudio.workers.dev/v1", AI_DEFAULT_MODEL: "auto", AI_LEARNER_MEMORY: "true" };
  const configured = () => true;
  const adminGate = (req, res, next) => (req.user?.admin ? next() : res.status(403).json({ error: "Admin required" }));
  const noopGate = (_req, _res, next) => next();

  app.use("/api/v1/student", createUnifiedStudentRouter({ env, poolProvider: () => pool, verifyToken, configured }));
  app.use("/api/v1/workspace", createStudentWorkspaceRouter({ env, poolProvider: () => pool, verifyToken, configured }));
  app.use("/api/v1/social", createSocialRouter({ env, poolProvider: () => pool, verifyToken, adminGate, requestGate: noopGate, configured }));
  app.use("/api/v1/site-pages", createSitePagesRouter({ env, poolProvider: () => pool, verifyToken, adminGate, requestGate: noopGate, configured }));

  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise((resolve) => server.close(resolve)));

  return async (path, { method = "GET", user = "student-1", body, raw, email } = {}) => {
    const res = await fetch(`http://127.0.0.1:${server.address().port}${path}`, {
      method,
      headers: {
        ...(user ? { Authorization: `Bearer ${user}` } : {}),
        ...(email ? { "X-Test-Email": email } : {}),
        ...(raw !== undefined ? { "Content-Type": "image/jpeg" } : {}),
        ...(body !== undefined ? { "Content-Type": "application/json" } : {})
      },
      body: raw !== undefined ? raw : (body === undefined ? undefined : JSON.stringify(body))
    });
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : null };
  };
}

test("Unified student profile and Neon memory store everything about a user in one Neon DB", async (t) => {
  const call = await startHarness(t);
  const p1 = await call("/api/v1/student/profile");
  assert.equal(p1.status, 200);
  assert.equal(p1.body.data.profile.full_name, "Ada Nwosu");
  assert.equal(p1.body.data.user.firebaseUid, "student-1");
  assert.equal(p1.body.data.user.fullName, "Ada Nwosu");
  assert.equal(p1.body.data.user.role, "student");
  assert.equal(p1.body.data.registration.completed, false);
  assert.ok(p1.body.data.registration.missing.includes("phone_number"));
  assert.equal(p1.body.data.ai.provider, "victorious");
  assert.equal(p1.body.data.ai.configured, true);

  const patched = await call("/api/v1/student/profile", {
    method: "PATCH",
    body: { preferredName: "Ada", username: "adanwosu", academicLevel: "300 Level", headline: "Aspiring Barrister", bio: "Nigerian law student studying contract law.", interests: ["Contract Law", "Moot Court"] }
  });
  assert.equal(patched.status, 200);
  assert.equal(patched.body.data.profile.preferred_name, "Ada");
  assert.equal(patched.body.data.profile.username, "adanwosu");
  assert.equal(patched.body.data.user.fullName, "Ada");
  assert.equal(patched.body.data.user.academicLevel, "300 Level");
  assert.equal(patched.body.data.registration.missing.includes("phone_number"), true);
  assert.equal(patched.body.data.memory.some((m) => m.key === "preferred_name" && m.value === "Ada"), true);

  // The dashboard profile card edits the photo, phone, origin and faculty on
  // the same unified row; a bad origin pair or photo URL is refused.
  const cardPatched = await call("/api/v1/student/profile", {
    method: "PATCH",
    body: {
      phone: "0803 123 4567",
      avatarUrl: "https://firebasestorage.googleapis.com/v0/b/bucket/o/users/student-1%2Fprofile-photo.jpg",
      faculty: "Law"
    }
  });
  assert.equal(cardPatched.status, 200);
  assert.equal(cardPatched.body.data.user.phone, "+2348031234567");
  assert.equal(cardPatched.body.data.user.avatarUrl, "https://firebasestorage.googleapis.com/v0/b/bucket/o/users/student-1%2Fprofile-photo.jpg");
  assert.equal(cardPatched.body.data.user.faculty, "Law");

  const rejectedOrigin = await call("/api/v1/student/profile", {
    method: "PATCH",
    body: { stateOfOrigin: "Enugu", localGovernmentArea: "Not a real LGA" }
  });
  assert.equal(rejectedOrigin.status, 400);

  const acceptedOrigin = await call("/api/v1/student/profile", {
    method: "PATCH",
    body: { stateOfOrigin: "Enugu", localGovernmentArea: "Enugu East" }
  });
  assert.equal(acceptedOrigin.status, 200);
  assert.equal(acceptedOrigin.body.data.user.stateOfOrigin, "Enugu");
  assert.equal(acceptedOrigin.body.data.user.localGovernmentArea, "Enugu East");

  const rejectedPhoto = await call("/api/v1/student/profile", {
    method: "PATCH",
    body: { avatarUrl: "http://insecure.example/photo.jpg" }
  });
  assert.equal(rejectedPhoto.status, 400);

  // Clearing the phone is allowed; the registration requirement returns.
  const clearedPhone = await call("/api/v1/student/profile", {
    method: "PATCH",
    body: { phone: null }
  });
  assert.equal(clearedPhone.status, 200);
  assert.equal(clearedPhone.body.data.user.phone, null);

  const addedMem = await call("/api/v1/student/memory", { method: "POST", body: { key: "struggling_topic", value: "Consideration and privity in Contract Law" } });
  assert.equal(addedMem.status, 201);
  const memList = await call("/api/v1/student/memory");
  assert.equal(memList.body.data.items.some((i) => i.key === "struggling_topic"), true);

  // Unified student dashboard endpoint aggregates live counts from Neon
  const dash = await call("/api/v1/student/dashboard");
  assert.equal(dash.status, 200);
  assert.equal(dash.body.data.user.firebaseUid, "student-1");
  assert.equal(dash.body.data.user.role, "student");
  assert.equal(dash.body.data.registration.completed, false);
  assert.equal(dash.body.data.flashcardsDue, 0);
  assert.equal(dash.body.data.aiProvider, "victorious");
  assert.ok(Array.isArray(dash.body.data.announcements));

  // The flag alone is not proof of registration: the same required-field
  // calculation used by Complete Profile must still keep the dashboard closed.
  await db.query("UPDATE app_users SET profile_completed = true WHERE firebase_uid = $1", ["student-1"]);
  try {
    const flagged = await call("/api/v1/student/profile");
    assert.equal(flagged.status, 200);
    assert.equal(flagged.body.data.registration.completed, false);
    assert.ok(flagged.body.data.registration.missing.includes("phone_number"));
  } finally {
    await db.query("UPDATE app_users SET profile_completed = false WHERE firebase_uid = $1", ["student-1"]);
  }
});

test("Unified registration completes only with every required field and the membership level", async (t) => {
  const call = await startHarness(t);
  const created = await call("/api/v1/student/profile", { user: "complete-1" });
  assert.equal(created.status, 200);
  assert.equal(created.body.data.registration.completed, false);

  const university = await db.query(
    "INSERT INTO universities (name, slug) VALUES ('Complete Test University', 'complete-test') RETURNING id"
  );
  const account = await db.query("SELECT id FROM app_users WHERE firebase_uid = $1", ["complete-1"]);
  await db.query(
    "INSERT INTO institution_memberships (user_id, university_id, academic_level) VALUES ($1, $2, '400 Level')",
    [account.rows[0].id, university.rows[0].id]
  );
  await db.query(
    `UPDATE app_users SET phone_number = '+2348031234567', state_of_origin = 'Delta',
            local_government_area = 'Warri South', faculty = 'Law', department = 'Private Law',
            programme = 'LL.B', academic_session = '2026/2027', learning_purpose = 'all',
            preferred_learning_mode = 'reading', terms_consent_at = now(), profile_completed = true,
            fire_counsel_student_id = 'FC-2026-COMPLETE'
      WHERE id = $1`, [account.rows[0].id]
  );

  const complete = await call("/api/v1/student/profile", { user: "complete-1" });
  assert.equal(complete.status, 200);
  assert.equal(complete.body.data.registration.completed, true);
  assert.deepEqual(complete.body.data.registration.missing, []);
  assert.equal(complete.body.data.registration.institutionName, "Complete Test University");
  assert.equal(complete.body.data.registration.academicLevel, "400 Level");
  assert.equal(complete.body.data.user.institution, "Complete Test University");
  assert.equal(complete.body.data.user.studentId, "FC-2026-COMPLETE");
});

test("Student workspace creates exams, runs Victorious AI exam generation & marking, flashcards, legal author studio, tutor memory & reading groups", async (t) => {
  const call = await startHarness(t);
  const health = await call("/api/v1/workspace/health", { user: null });
  assert.equal(health.status, 200);
  assert.equal(health.body.data.providers.victorious, true);
  assert.equal(health.body.data.providers.gemini, false);

  // Create exam & generate with Victorious AI (mock fetch via globalThis during test)
  const created = await call("/api/v1/workspace/exams", {
    method: "POST",
    body: { title: "Contract Law Practice Exam", subjectId: "contract-law", difficulty: "intermediate", totalMarks: 40, durationMinutes: 45, selections: [{ sourceId: "topic-consideration", sourceType: "topic", label: "Consideration" }] }
  });
  assert.equal(created.status, 201);
  const examId = created.body.data.id;

  const origFetch = globalThis.fetch;
  try {
    globalThis.fetch = async (url, init) => {
      if (String(url).includes("/chat/completions")) {
        const joined = `${init?.body || ""}`;
        if (joined.includes("senior legal educator")) {
          return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ title: "Consideration Flashcards", course: "Contract Law", summary: "Core rules of consideration", cards: [{ cardType: "Principle", front: "Define valid consideration under Nigerian law.", back: "An act or forbearance at the desire of the promisee (Currie v Misa).", authority: "Currie v Misa (1875)", hint: "Act or forbearance", takeaway: "Consideration = price for the promise" }] }) } }] }), { status: 200, headers: { "Content-Type": "application/json" } });
        }
        if (joined.includes("senior legal tutor")) {
          return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ cardType: "Principle", front: "Define valid consideration (simplified).", back: "An act or forbearance at the promisee's desire.", authority: "Currie v Misa (1875)", hint: "Act or forbearance", takeaway: "Consideration = price for the promise" }) } }] }), { status: 200, headers: { "Content-Type": "application/json" } });
        }
        if (joined.includes("oral examiner")) {
          return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ correct: true, score: 85, feedback: "Core rule captured accurately.", missedPoints: [], matchedKeywords: ["consideration", "Currie v Misa"] }) } }] }), { status: 200, headers: { "Content-Type": "application/json" } });
        }
        if (joined.includes("AI Legal Author Studio")) {
          return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ title: "IRAC Answer: Consideration", summary: "Structured IRAC answer", citations: ["Currie v Misa (1875) LR 10 Ex 153"], content: "ISSUE: Whether consideration exists.\nRULE: Currie v Misa." }) } }] }), { status: 200, headers: { "Content-Type": "application/json" } });
        }
        if (joined.includes("Examination Evaluator")) {
          return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ awardedMarks: 16, confidence: 0.92, reviewRequired: false, criteriaScores: [{ criterion: "IRAC", awarded: 16, maxMarks: 20, comment: "Strong structure" }], strengths: ["Clear rule"], missingPoints: ["Add Nigerian citation"], errors: [], explanation: "Strong legal analysis.", suggestedModelAnswer: "See Currie v Misa.", citedAuthorities: ["Currie v Misa"], flaggedCitations: [] }) } }] }), { status: 200, headers: { "Content-Type": "application/json" } });
        }
        if (joined.includes("REMEMBER:")) {
          return new Response(JSON.stringify({ choices: [{ message: { content: "Great question, Ada! Under Nigerian contract law, consideration must be sufficient but need not be adequate.\nREMEMBER: school=University of Lagos" } }] }), { status: 200, headers: { "Content-Type": "application/json" } });
        }
        return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ examTitle: "Contract Law Practice Exam", coverageWarnings: [], questions: [{ questionType: "problem", questionText: "Discuss valid consideration under Nigerian law.", marks: 20, expectedOutcomes: ["Define consideration"], sourceReferences: ["Currie v Misa"], rubric: { criteria: [{ criterion: "Legal rule", maxMarks: 20, expectedPoints: ["Accurate definition"], sourceReferences: ["Currie v Misa"] }], modelAnswerOutline: "Apply Currie v Misa." } }] }) } }] }), { status: 200, headers: { "Content-Type": "application/json" } });
      }
      return origFetch(url, init);
    };

    const genExam = await call(`/api/v1/workspace/exams/${examId}/generate`, { method: "POST", body: { questionCount: 2, customStudyNotes: "Currie v Misa" } });
    assert.equal(genExam.status, 200);
    assert.equal(genExam.body.data.questions.length, 1);

    const attempt = await call(`/api/v1/workspace/exams/${examId}/attempts`, { method: "POST" });
    assert.equal(attempt.status, 201);
    const qid = genExam.body.data.questions[0].id;
    const attId = attempt.body.data.id;
    const saveAns = await call(`/api/v1/workspace/exam-attempts/${attId}/answers/${qid}`, { method: "PUT", body: { answerText: "Consideration is the price for the promise (Currie v Misa)." } });
    assert.equal(saveAns.status, 200);
    const submitted = await call(`/api/v1/workspace/exam-attempts/${attId}/submit`, { method: "POST" });
    assert.equal(submitted.status, 200);
    assert.equal(submitted.body.data.status, "results_ready");
    assert.equal(submitted.body.data.totalAwardedMarks, 16);

    // Flashcards AI generation (Victorious) + refine + grade
    const deck = await call("/api/v1/workspace/flashcards/generate", { method: "POST", body: { mode: "topic", prompt: "Consideration", course: "Contract Law", count: 5 } });
    assert.equal(deck.status, 201);
    assert.equal(deck.body.data.cards.length, 1);
    assert.equal(deck.body.data.cards[0].cardType, "Principle");
    const refined = await call("/api/v1/workspace/flashcards/refine", { method: "POST", body: { action: "simplify", course: "Contract Law", jurisdiction: "Nigerian Law", card: deck.body.data.cards[0] } });
    assert.equal(refined.status, 200);
    assert.equal(refined.body.data.front, "Define valid consideration (simplified).");
    const graded = await call("/api/v1/workspace/flashcards/grade", { method: "POST", body: { spoken: "Consideration is the price for the promise (Currie v Misa).", front: deck.body.data.cards[0].front, back: deck.body.data.cards[0].back, authority: deck.body.data.cards[0].authority, takeaway: deck.body.data.cards[0].takeaway } });
    assert.equal(graded.status, 200);
    assert.equal(graded.body.data.correct, true);
    assert.equal(graded.body.data.score, 85);

    // Legal Author Studio ("many authors")
    const opts = await call("/api/v1/workspace/authors/options");
    assert.equal(opts.status, 200);
    assert.ok(opts.body.data.types.length >= 5);
    const draftRes = await call("/api/v1/workspace/authors/generate", { method: "POST", body: { docType: "irac_answer", authorStyle: "Nigerian Law Academic", topic: "Consideration" } });
    assert.equal(draftRes.status, 201);
    assert.equal(draftRes.body.data.draft.title, "IRAC Answer: Consideration");

    // Study Coach Tutor + automatic Neon memory extraction
    const tutor = await call("/api/v1/workspace/study/tutor", { method: "POST", body: { question: "Explain consideration" } });
    assert.equal(tutor.status, 200);
    assert.equal(tutor.body.data.remembered.some((r) => r.startsWith("school:")), true);
    const memAfter = await call("/api/v1/student/memory");
    assert.equal(memAfter.body.data.items.some((m) => m.key === "school" && m.value === "University of Lagos"), true);

    // Reading group + Group AI Assistant
    const grp = await call("/api/v1/workspace/groups", { method: "POST", body: { name: "Lagos Contract Study Circle", description: "Weekly IRAC drills" } });
    assert.equal(grp.status, 201);
    const grpAi = await call(`/api/v1/workspace/groups/${grp.body.data.id}/ai-assistant`, { method: "POST", body: { prompt: "Summarise shared authorities" } });
    assert.equal(grpAi.status, 200);
    assert.ok(grpAi.body.data.reply.length > 10);
  } finally {
    globalThis.fetch = origFetch;
  }
});

test("Fire Counsel Social launches with marked demo students, public real student interaction, and Victorious AI writing desk", async (t) => {
  const call = await startHarness(t);
  const pub = await call("/api/v1/social/public", { user: null });
  assert.equal(pub.status, 200);
  assert.equal(pub.body.data.settings.feedMode, "public_with_demo");
  assert.equal(pub.body.data.announcements.length, 0);
  assert.equal(pub.body.data.circles.length, 0);
  assert.equal(pub.body.data.profiles.filter((p) => p.isDemo).length, 14);
  assert.equal(pub.body.data.posts.length, 5);

  const boot = await call("/api/v1/social/bootstrap");
  assert.equal(boot.status, 200);
  assert.equal(boot.body.data.mode, "public_with_demo");
  assert.equal(boot.body.data.meId, "student-1");
  assert.equal(boot.body.data.posts.length, 5);
  assert.ok(boot.body.data.me.displayName);

  const dir = await call("/api/v1/workspace/students", { user: "student-1" });
  assert.equal(dir.status, 200);
  assert.ok(dir.body.data.students.length >= 1);

  // Admin posts official announcement & creates official Study Circle
  const ann = await call("/api/v1/social/admin/announcements", { method: "POST", user: "admin-1", body: { title: "Welcome to Fire Counsel Social", body: "Share real study notes and join Study Circles." } });
  assert.equal(ann.status, 201);
  const circle = await call("/api/v1/social/admin/circles", { method: "POST", user: "admin-1", body: { name: "Nigerian Law Moot Circle", topic: "Constitutional Law" } });
  assert.equal(circle.status, 201);

  // Student creates real post, comments, reacts, joins circle, messages another student
  const post = await call("/api/v1/social/posts", { method: "POST", user: "student-1", body: { title: "Offer & Acceptance Note", body: "Reviewing Carlill v Carbolic Smoke Ball Co tonight.", tags: ["Contract Law"] } });
  assert.equal(post.status, 201);
  assert.equal(post.body.data.status, 'published');
  assert.equal(post.body.data.audience, 'public');
  const publicPost = await call(`/api/v1/social/public/posts/${post.body.data.id}`, { user: null });
  assert.equal(publicPost.status, 200);
  assert.equal(publicPost.body.data.id, post.body.data.id);
  const react = await call(`/api/v1/social/posts/${post.body.data.id}/react`, { method: "POST", user: "student-2" });
  assert.equal(react.status, 200);
  assert.equal(react.body.data.likeCount, 1);
  const cmt = await call(`/api/v1/social/posts/${post.body.data.id}/comments`, { method: "POST", user: "student-2", body: { body: "Great case to review!" } });
  assert.equal(cmt.status, 201);
  const joined = await call(`/api/v1/social/groups/${circle.body.data.id}/join`, { method: "POST", user: "student-1" });
  assert.equal(joined.status, 200);
  assert.equal(joined.body.data.memberCount, 2);

  const conv = await call("/api/v1/social/conversations", { method: "POST", user: "student-1", body: { targetUserId: "student-2" } });
  const dm = await call(`/api/v1/social/conversations/${conv.body.data.id}/messages`, { method: "POST", user: "student-1", body: { body: "Ready for moot practice?" } });
  assert.equal(dm.status, 201);

  // Social AI writing desk works even when offline (graceful local fallback) & uses Victorious AI when configured
  const aiFallback = await runSocialAiWithVictorious({ env: {}, db: pool, userId: "student-1", action: "draft", topic: "Nigerian Legal Education", text: "" });
  assert.equal(aiFallback.provider, "local");
  assert.ok(aiFallback.text.includes("Nigerian Legal Education"));
  const aiRoute = await call("/api/v1/social/ai", { method: "POST", user: "student-1", body: { action: "draft", topic: "Constitutional Law" } });
  assert.equal(aiRoute.status, 200);
  assert.ok(aiRoute.body.data.text.length > 20);
});

test("Site pages & shared footer API exposes public pages and lets Admin Studio edit any page using Victorious AI", async (t) => {
  const call = await startHarness(t);
  const pubPages = await call("/api/v1/site-pages", { user: null });
  assert.equal(pubPages.status, 200);
  assert.ok(pubPages.body.data.pages.length >= 10);
  assert.ok(pubPages.body.data.footer.copyright);

  const forbidden = await call("/api/v1/site-pages/admin/footer_shared", { method: "PUT", user: "student-1", body: { content: {} } });
  assert.equal(forbidden.status, 403);

  const savedFooter = await call("/api/v1/site-pages/admin/footer_shared", {
    method: "PUT", user: "admin-1",
    body: { title: "Shared Site Footer", content: { description: "Unified Fire Counsel across Learn, Library and Social.", copyright: "© 2026 FIRE COUNSEL Ai. All rights reserved." } }
  });
  assert.equal(savedFooter.status, 200);
  const refreshed = await call("/api/v1/site-pages/footer_shared", { user: null });
  assert.equal(refreshed.body.data.content.copyright, "© 2026 FIRE COUNSEL Ai. All rights reserved.");

  const origFetch = globalThis.fetch;
  try {
    globalThis.fetch = async (url, init) => {
      if (String(url).includes("/chat/completions")) {
        return new Response(JSON.stringify({ choices: [{ message: { content: "Empowering Nigerian law students with grounded legal research, exams, flashcards and community." } }] }), { status: 200, headers: { "Content-Type": "application/json" } });
      }
      return origFetch(url, init);
    };
    const assist = await call("/api/v1/site-pages/admin/ai-assist", { method: "POST", user: "admin-1", body: { mode: "site_page", target: "about", prompt: "Write a concise intro paragraph" } });
    assert.equal(assist.status, 200);
    assert.equal(assist.body.data.provider, "victorious");
    assert.ok(assist.body.data.text.includes("Nigerian law students"));
  } finally {
    globalThis.fetch = origFetch;
  }
});

test("Admin document AI automatically uses Render's single Victorious AI key when no separate ADMIN_* keys are set", async () => {
  const env = { AI_API_KEY: "victorious-render-key", AI_BASE_URL: "https://new-engine.victorioustechaistudio.workers.dev/v1", AI_DEFAULT_MODEL: "auto" };
  assert.equal(isVictoriousConfigured(env), true);
  let seenAuth = "";
  const mockFetch = async (_url, init) => {
    seenAuth = init.headers.Authorization || "";
    return new Response(JSON.stringify({ choices: [{ message: { content: "READY" } }] }), { status: 200, headers: { "Content-Type": "application/json" } });
  };
  const reply = await generateAdmin({
    system: "Test",
    messages: [{ role: "user", text: "Reply READY" }]
  }, { env, fetchImpl: mockFetch });
  assert.equal(reply.provider, "victorious");
  assert.equal(reply.text, "READY");
  assert.equal(seenAuth, "Bearer victorious-render-key");
});

test("Social bootstrap serves the rich post/comment/message shapes the workspace renders (and heals legacy thin rows)", async (t) => {
  const call = await startHarness(t);

  // Student posts and reacts with a named reaction kind.
  const created = await call("/api/v1/social/posts", { method: "POST", user: "student-1", body: { title: "Reactions contract", body: "reactionsByUser must survive the round trip.", tags: ["Contract Law"] } });
  assert.equal(created.status, 201);
  const postId = created.body.data.id;
  assert.deepEqual(created.body.data.reactionsByUser, {});
  assert.deepEqual(created.body.data.repostUserIds, []);
  assert.deepEqual(created.body.data.mediaUrls, []);
  assert.equal(created.body.data.views, 0);
  assert.equal(typeof created.body.data.updatedAt, "string");

  const react = await call(`/api/v1/social/posts/${postId}/react`, { method: "POST", user: "student-2", body: { kind: "insightful" } });
  assert.equal(react.status, 200);
  assert.equal(react.body.data.reactionsByUser["student-2"], "insightful");
  assert.equal(react.body.data.likeCount, 1);
  assert.deepEqual(react.body.data.likes, ["student-2"]);

  const cmt = await call(`/api/v1/social/posts/${postId}/comments`, { method: "POST", user: "student-2", body: { body: "Shape check." } });
  assert.equal(cmt.status, 201);
  assert.deepEqual(cmt.body.data.reactionsByUser, {});
  assert.deepEqual(cmt.body.data.likes, []);

  const conv = await call("/api/v1/social/conversations", { method: "POST", user: "student-1", body: { targetUserId: "student-2" } });
  assert.equal(conv.status === 201 || conv.status === 200, true);
  assert.equal(conv.body.data.isGroup, false);
  assert.deepEqual(conv.body.data.mutedBy, []);
  const dm = await call(`/api/v1/social/conversations/${conv.body.data.id}/messages`, { method: "POST", user: "student-1", body: { body: "Shape check on messages." } });
  assert.equal(dm.status, 201);
  assert.deepEqual(dm.body.data.readBy, ["student-1"]);
  assert.deepEqual(dm.body.data.reactionsByUser, {});

  // Simulate a pre-fix legacy row: strip every rich field the workspace needs.
  await db.query(
    "UPDATE fc_social.posts SET data = (data - 'reactionsByUser' - 'repostUserIds' - 'views' - 'mediaUrls' - 'updatedAt') WHERE id = $1",
    [postId]
  );

  const boot = await call("/api/v1/social/bootstrap");
  assert.equal(boot.status, 200);
  const post = boot.body.data.posts.find((p) => p.id === postId);
  assert.ok(post, "the posted row is in the bootstrap");
  assert.deepEqual(post.reactionsByUser, { "student-2": "like" }, "likes array is upgraded to reactionsByUser (the kind lived only in reactionsByUser, which legacy rows lack)");
  assert.deepEqual(post.repostUserIds, []);
  assert.deepEqual(post.mediaUrls, []);
  assert.equal(post.views, 0);
  assert.equal(typeof post.updatedAt, "string");
  assert.deepEqual(post.likes, ["student-2"]);
  assert.equal(post.likeCount, 1);

  const comment = boot.body.data.comments.find((c) => c.postId === postId);
  assert.ok(comment, "the comment is in the bootstrap");
  assert.deepEqual(comment.reactionsByUser, {});
  assert.deepEqual(comment.likes, []);

  const conversation = boot.body.data.conversations.find((c) => c.id === conv.body.data.id);
  assert.ok(conversation, "the conversation is in the bootstrap");
  assert.equal(conversation.isGroup, false);
  assert.deepEqual(conversation.mutedBy, []);

  const message = boot.body.data.messages.find((m) => m.conversationId === conversation.id);
  assert.ok(message, "the message is in the bootstrap");
  assert.deepEqual(message.readBy, ["student-1"]);
  assert.deepEqual(message.reactionsByUser, {});

  // Repost toggles repostUserIds on the original and undoes cleanly.
  const reposted = await call(`/api/v1/social/posts/${postId}/repost`, { method: "POST", user: "student-2" });
  assert.equal(reposted.status, 201);
  const bootAfterRepost = await call("/api/v1/social/bootstrap");
  const repostSource = bootAfterRepost.body.data.posts.find((p) => p.id === postId);
  assert.deepEqual(repostSource.repostUserIds, ["student-2"]);
  const unposted = await call(`/api/v1/social/posts/${postId}/repost`, { method: "POST", user: "student-2" });
  assert.equal(unposted.status, 200);
  const bootAfterUnrepost = await call("/api/v1/social/bootstrap");
  const repostSourceAfter = bootAfterUnrepost.body.data.posts.find((p) => p.id === postId);
  assert.deepEqual(repostSourceAfter.repostUserIds, []);
  assert.equal(bootAfterUnrepost.body.data.posts.filter((p) => p.repostOf?.id === postId && p.authorId === "student-2").length, 0);
});

test("Social polls round trip: composer pollOptions survive create, vote and bootstrap", async (t) => {
  const call = await startHarness(t);
  const created = await call("/api/v1/social/posts", {
    method: "POST",
    user: "student-1",
    body: { type: "poll", body: "Moot prep session this weekend?", pollOptions: ["Saturday 10am", "Sunday 4pm"] }
  });
  assert.equal(created.status, 201);
  assert.equal(created.body.data.type, "poll");
  assert.equal(created.body.data.pollOptions.length, 2);
  assert.deepEqual(created.body.data.pollOptions.map((o) => o.voterIds), [[], []]);

  const postId = created.body.data.id;
  const optionId = created.body.data.pollOptions[0].id;
  const vote = await call(`/api/v1/social/posts/${postId}/vote`, { method: "POST", user: "student-2", body: { optionId } });
  assert.equal(vote.status, 200);
  assert.deepEqual(vote.body.data.pollOptions[0].voterIds, ["student-2"]);

  const boot = await call("/api/v1/social/bootstrap");
  const poll = boot.body.data.posts.find((p) => p.id === postId);
  assert.ok(poll, "the poll is in the bootstrap");
  assert.deepEqual(poll.pollOptions[0].voterIds, ["student-2"]);
  assert.deepEqual(poll.pollOptions[1].voterIds, []);
});

test("SMAS sees all accounts, student articles publish publicly, drafts stay private, and bulk demo deletion never reseeds", async (t) => {
  const call = await startHarness(t);
  await call('/api/v1/student/profile', { user: 'student-1' });
  const appOnly = 'account-without-social';
  await db.query("INSERT INTO app_users (firebase_uid, email, full_name, username) VALUES ($1,$2,$3,$4) ON CONFLICT (firebase_uid) DO NOTHING", [appOnly, 'app-only@example.invalid', 'App Only Student', 'app_only_student']);
  const forbidden = await call('/api/v1/social/admin/overview', { user: 'student-1' });
  assert.equal(forbidden.status, 403);
  const overview = await call('/api/v1/social/admin/overview', { user: 'admin-1' });
  assert.equal(overview.status, 200);
  assert.ok(overview.body.data.profiles.some((p) => p.id === appOnly && p.email === 'app-only@example.invalid'));
  assert.ok(overview.body.data.profiles.some((p) => p.id === 'student-1' && !p.isDemo), JSON.stringify(overview.body.data.profiles.map((p) => ({ id: p.id, demo: p.isDemo }))));
  assert.ok(overview.body.data.profiles.some((p) => p.id === 'demo-mmaka' && p.isDemo));

  const draft = await call('/api/v1/social/posts', { method: 'POST', user: 'student-1', body: { type: 'article', title: 'Private draft', body: 'Only the author should see this.', status: 'draft' } });
  assert.equal(draft.status, 201);
  const hidden = await call(`/api/v1/social/public/posts/${draft.body.data.id}`, { user: null });
  assert.equal(hidden.status, 404);
  const other = await call('/api/v1/social/bootstrap', { user: 'student-2' });
  assert.equal(other.body.data.posts.some((p) => p.id === draft.body.data.id), false);
  const own = await call('/api/v1/social/bootstrap', { user: 'student-1' });
  assert.equal(own.body.data.posts.some((p) => p.id === draft.body.data.id), true);
  const published = await call(`/api/v1/social/posts/${draft.body.data.id}`, { method: 'PATCH', user: 'student-1', body: { status: 'published', references: '1999 Constitution' } });
  assert.equal(published.status, 200);
  assert.equal(published.body.data.audience, 'public');
  const publicArticle = await call(`/api/v1/social/public/posts/${draft.body.data.id}`, { user: null });
  assert.equal(publicArticle.status, 200);
  assert.equal(publicArticle.body.data.references, '1999 Constitution');
  const notOwner = await call(`/api/v1/social/posts/${draft.body.data.id}`, { method: 'PATCH', user: 'student-2', body: { title: 'No' } });
  assert.equal(notOwner.status, 403);

  const privateChat = await call('/api/v1/social/conversations', { method: 'POST', user: 'student-1', body: { targetUserId: 'student-2' } });
  const chat = await call(`/api/v1/social/conversations/${privateChat.body.data.id}/messages`, { user: 'complete-1' });
  assert.equal(chat.status, 403);

  const generated = await call('/api/v1/social/admin/demo-people', { method: 'POST', user: 'admin-1', body: { count: 2, withPosts: true } });
  assert.equal(generated.status, 201);
  assert.equal(generated.body.data.count, 2);
  assert.ok(generated.body.data.created.every((p) => p.isDemo));
  const removed = await call('/api/v1/social/admin/demo-people', { method: 'DELETE', user: 'admin-1' });
  assert.equal(removed.status, 200);
  assert.equal(removed.body.data.deleted, 16);
  const after = await call('/api/v1/social/admin/overview', { user: 'admin-1' });
  assert.equal(after.body.data.counts.demoProfiles, 0);
  assert.ok(after.body.data.profiles.some((p) => p.id === 'student-1' && !p.isDemo));
  assert.equal(after.body.data.posts.some((p) => p.id === 'demo-post-mmaka'), false);
  assert.ok(after.body.data.auditLogs.some((a) => a.action === 'demo.delete_all'));
  const again = await call('/api/v1/social/public', { user: null });
  assert.equal(again.body.data.demoMode, false);
  assert.equal(again.body.data.settings.feedMode, 'clean_real_only');
  assert.equal(again.body.data.profiles.some((p) => p.isDemo), false);
});

test("Account photo and email changes reach the dashboard, Social and Neon together", async (t) => {
  const call = await startHarness(t);
  const as = (path, opts = {}) => call(path, { user: "photo-1", ...opts });
  // A student who has never uploaded a photo still sees their Google photo
  // everywhere, profile response, unified bundle and Social bootstrap.
  const profile = await as("/api/v1/student/profile");
  assert.equal(profile.body.data.user.avatarUrl, "https://lh3.googleusercontent.com/a/photo-google");
  const boot = await as("/api/v1/social/bootstrap");
  assert.equal(boot.body.data.me.avatarUrl, "https://lh3.googleusercontent.com/a/photo-google");

  // An uploaded avatar is authoritative on both tables and wins over Google.
  const uploaded = await as("/api/v1/student/photo", {
    method: "POST",
    raw: Buffer.from([
      0xFF, 0xD8, 0xFF, 0xE0, 0x00, 0x10, 0x4A, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01,
      0x00, 0x01, 0x00, 0x00, 0xFF, 0xD9
    ])
  });
  assert.ok([200, 201].includes(uploaded.status));
  const url = uploaded.body.data.avatarUrl || uploaded.body.data.url || uploaded.body.data.user?.avatarUrl;
  assert.match(String(url), /^\/media\/avatar\/[a-f0-9-]+\.jpg$/);
  const afterUpload = await as("/api/v1/social/bootstrap");
  assert.equal(afterUpload.body.data.me.avatarUrl, url);
  const stored = await pool.query("SELECT avatar_url FROM fc_social.profiles WHERE firebase_uid = 'photo-1'");
  assert.equal(stored.rows[0].avatar_url, url);
  const refreshedProfile = await as("/api/v1/student/profile");
  assert.equal(refreshedProfile.body.data.user.avatarUrl, url);

  // An email change confirmed in Firebase is mirrored into Neon on the next
  // identity sync (the explicit refresh-account route does that too).
  const sync = await as("/api/v1/student/refresh-account", { method: "POST", email: "ada.new@law.example" });
  assert.equal(sync.status, 200);
  assert.equal(sync.body.data.user.email, "ada.new@law.example");
  const row = await pool.query("SELECT email, avatar_url FROM app_users WHERE firebase_uid = 'photo-1'");
  assert.equal(row.rows[0].email, "ada.new@law.example");
  assert.equal(row.rows[0].avatar_url, url);
});

import assert from "node:assert/strict";
import { once } from "node:events";
import { readFileSync } from "node:fs";
import { after, before, test } from "node:test";
import express from "express";
import { PGlite } from "@electric-sql/pglite";
import { aiConfig } from "../src/services/ai/providers.js";
import { describeUnifiedAi } from "../src/services/ai/victorious.js";
import { generateAdmin } from "../src/services/documents/adminProviders.js";
import { loadLearnerProfile } from "../src/services/intelligence/learnerMemory.js";
import { createStudentWorkspaceRouter } from "../src/routes/studentWorkspace.js";
import { createSocialRouter } from "../src/routes/social.js";
import { createAdminAiRouter } from "../src/routes/adminAi.js";
import { createSitePagesRouter } from "../src/routes/sitePages.js";

const ROOT = new URL("../../", import.meta.url);
const readRoot = (rel) => readFileSync(new URL(rel, ROOT), "utf8");

let db;
let pool;

before(async () => {
  db = new PGlite();
  await db.exec("CREATE DOMAIN vector AS text; CREATE TABLE schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now());");
  const migDir = new URL("../migrations/", import.meta.url);
  for (const file of [
    "000_original_tables.sql",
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
    "026_unified_student_social_workspace.sql"
  ]) {
    const sql = readFileSync(new URL(file, migDir), "utf8").replace(/CREATE EXTENSION IF NOT EXISTS vector;/gi, "");
    await db.exec(sql);
  }
  await db.exec(`
    INSERT INTO universities (name, slug, short_name, state, is_active) VALUES ('University of Lagos', 'unilag', 'UNILAG', 'Lagos', true);
  `);
  pool = {
    query: (text, values = []) => db.query(text, values),
    connect: async () => ({ query: (text, values = []) => db.query(text, values), release() {} })
  };
});

after(async () => { await db?.close(); });

async function startHarness(t) {
  const app = express();
  app.use(express.json({ limit: "2mb" }));
  const users = {
    "student-1": { uid: "student-1", email: "ada@law.example", name: "Ada Nwosu", emailVerified: true, admin: false },
    "student-2": { uid: "student-2", email: "tunde@law.example", name: "Tunde Bello", emailVerified: true, admin: false },
    "admin-1": { uid: "admin-1", email: "admin@firecounsel.example", name: "Fire Admin", emailVerified: true, admin: true }
  };
  const verifyToken = (req, res, next) => {
    const key = req.get("Authorization")?.replace("Bearer ", "");
    if (!users[key]) return res.status(401).json({ error: "Unauthorized" });
    req.user = users[key];
    next();
  };
  const env = {
    DATABASE_URL: "postgres://mock",
    AI_API_KEY: "victorious-single-render-key",
    AI_BASE_URL: "https://new-engine.victorioustechaistudio.workers.dev/v1/chat/completions",
    AI_DEFAULT_MODEL: "auto",
    AI_LEARNER_MEMORY: "true"
  };
  const configured = () => true;
  const adminGate = (req, res, next) => (req.user?.admin ? next() : res.status(403).json({ error: "Admin required" }));
  const noopGate = (_req, _res, next) => next();

  app.use("/api/v1/workspace", createStudentWorkspaceRouter({ env, poolProvider: () => pool, verifyToken, configured }));
  app.use("/api/v1/social", createSocialRouter({ env, poolProvider: () => pool, verifyToken, adminGate, requestGate: noopGate, configured }));
  app.use("/api/v1/admin/ai", createAdminAiRouter({ env, poolProvider: () => pool, verifyToken, requestGate: noopGate, providerTestGate: noopGate, configured }));
  app.use("/api/v1/site-pages", createSitePagesRouter({ env, poolProvider: () => pool, verifyToken, adminGate, requestGate: noopGate, configured }));

  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise((resolve) => server.close(resolve)));

  return async (path, { method = "GET", user = "student-1", body } = {}) => {
    const res = await fetch(`http://127.0.0.1:${server.address().port}${path}`, {
      method,
      headers: {
        ...(user ? { Authorization: `Bearer ${user}` } : {}),
        ...(body !== undefined ? { "Content-Type": "application/json" } : {})
      },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : null };
  };
}

test("Single Victorious AI key aliases, base URL normalization, and unified route map work cleanly", () => {
  const cfg1 = aiConfig({
    VICTORIOUS_AI_KEY: "vic-alias-ai-key",
    AI_BASE_URL: "https://new-engine.victorioustechaistudio.workers.dev/v1/chat/completions"
  });
  assert.equal(cfg1.victorious.configured, true);
  assert.equal(cfg1.victorious.keyName, "VICTORIOUS_AI_KEY");
  assert.equal(cfg1.victorious.baseUrl, "https://new-engine.victorioustechaistudio.workers.dev/v1");

  const cfg2 = aiConfig({ VICTORIOUS_KEY: "vic-alias-key-2" });
  assert.equal(cfg2.victorious.configured, true);
  assert.equal(cfg2.victorious.keyName, "VICTORIOUS_KEY");
  assert.equal(cfg2.victorious.baseUrl, "https://new-engine.victorioustechaistudio.workers.dev/v1");

  const unified = describeUnifiedAi({ AI_API_KEY: "super-secret-value-never-leak" });
  assert.equal(unified.configured, true);
  assert.equal(unified.single_key_unified, true);
  assert.equal(unified.routes.length, 11);
  assert.ok(unified.routes.every((r) => r.connected === true && r.endpoint.startsWith("/api/v1/")));
  assert.doesNotMatch(JSON.stringify(unified), /super-secret-value-never-leak/);
});

test("Reading Group AI Assistant handles all ReadingGroupsPage actions and returns message object without crashing", async (t) => {
  const call = await startHarness(t);
  const grp = await call("/api/v1/workspace/groups", { method: "POST", body: { name: "Nigerian Evidence Circle", description: "Evidence Act study" } });
  assert.equal(grp.status, 201);
  const groupId = grp.body.data.id;

  const seenBodies = [];
  const origFetch = globalThis.fetch;
  try {
    globalThis.fetch = async (url, init) => {
      if (String(url).endsWith("/v1/chat/completions")) {
        seenBodies.push(String(init?.body || ""));
        return new Response(JSON.stringify({ choices: [{ message: { content: "1. What is hearsay under Section 1 of the Evidence Act 2011?\n2. When does res gestae apply?" } }] }), { status: 200, headers: { "Content-Type": "application/json" } });
      }
      return origFetch(url, init);
    };
    const res = await call(`/api/v1/workspace/groups/${groupId}/ai-assistant`, {
      method: "POST",
      body: { action: "discussion_questions", prompt: "Generate questions on hearsay" }
    });
    assert.equal(res.status, 200);
    assert.equal(res.body.data.action, "discussion_questions");
    assert.equal(res.body.data.message.senderId, "ai-assistant");
    assert.equal(res.body.data.message.isAiAssistant, true);
    assert.ok(res.body.data.message.id.startsWith("gmsg-"));
    assert.ok(res.body.data.message.body.includes("hearsay"));
    assert.equal(res.body.data.reply, res.body.data.message.body);
    assert.ok(seenBodies[0].includes("socratic legal discussion questions"));
  } finally {
    globalThis.fetch = origFetch;
  }
});

test("Exam wizard custom strings, handwritten answer AI transcription, and Fire Counsel Examiner results are fully connected", async (t) => {
  const call = await startHarness(t);
  const origFetch = globalThis.fetch;
  let lastExamPrompt = "";
  try {
    globalThis.fetch = async (url, init) => {
      if (String(url).endsWith("/v1/chat/completions")) {
        const joined = String(init?.body || "");
        if (joined.includes("handwritten exam answer transcription")) {
          return new Response(JSON.stringify({ choices: [{ message: { content: "Section 134 of the Evidence Act 2011 governs proof beyond reasonable doubt in criminal trials." } }] }), { status: 200, headers: { "Content-Type": "application/json" } });
        }
        lastExamPrompt = joined;
        return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ examTitle: "Custom Constitutional Exam", coverageWarnings: [], questions: [{ questionType: "essay", questionText: "Analyse fair hearing under S.36.", marks: 40, expectedOutcomes: ["Cite S.36"], sourceReferences: ["1999 Constitution"], rubric: { criteria: [{ criterion: "IRAC", maxMarks: 40, expectedPoints: ["Fair hearing"] }], modelAnswerOutline: "Apply S.36." } }] }) } }] }), { status: 200, headers: { "Content-Type": "application/json" } });
      }
      return origFetch(url, init);
    };

    // Exam Centre wizard sends comma/newline strings for customTopics & customAuthorities, then only { questionCount, assessmentFocus } on /generate
    const created = await call("/api/v1/workspace/exams", {
      method: "POST",
      body: {
        title: "Constitutional Law Mock",
        subjectId: "constitutional-law",
        customCourseName: "Nigerian Constitutional Law II",
        customTopics: "Fundamental Rights, Fair Hearing",
        customAuthorities: "1999 Constitution S.36, Bello v AG Oyo",
        customStudyNotes: "Focus on fair hearing and audi alteram partem.",
        totalMarks: 40,
        durationMinutes: 45
      }
    });
    assert.equal(created.status, 201);
    const examId = created.body.data.id;

    const gen = await call(`/api/v1/workspace/exams/${examId}/generate`, {
      method: "POST",
      body: { questionCount: 1, assessmentFocus: "case_principle_application" }
    });
    assert.equal(gen.status, 200);
    assert.ok(lastExamPrompt.includes("Fundamental Rights"));
    assert.ok(lastExamPrompt.includes("Bello v AG Oyo"));
    assert.ok(lastExamPrompt.includes("audi alteram partem"));
    assert.ok(lastExamPrompt.includes("case_principle_application"));

    // Start attempt & upload a handwritten answer image with blank transcriptionText -> auto-transcribed by Victorious AI
    const attempt = await call(`/api/v1/workspace/exams/${examId}/attempts`, { method: "POST" });
    assert.equal(attempt.status, 201);
    const attId = attempt.body.data.id;
    const qid = gen.body.data.questions[0].id;
    const uploaded = await call(`/api/v1/workspace/exam-attempts/${attId}/files`, {
      method: "POST",
      body: { questionId: qid, filename: "answer-q1.png", mimeType: "image/png", dataUrl: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=" }
    });
    assert.equal(uploaded.status, 201);
    assert.equal(uploaded.body.data.transcribedByAi, true);
    assert.ok(uploaded.body.data.transcriptionText.includes("Section 134"));

    // Fire Counsel Examiner results saved in Neon appear in GET /api/v1/workspace/study
    await pool.query(
      "INSERT INTO exam_formats (format_key, institution_name, institution_match, question_count, answer_count, duration_seconds, required_question_marks, other_question_marks) VALUES ('theory', 'University of Lagos', 'University of Lagos', 4, 2, 3600, 30, 15) ON CONFLICT DO NOTHING"
    );
    const { rows: convRows } = await pool.query(
      "INSERT INTO ai_conversations (firebase_uid, mode, title) VALUES ($1,'questions','Criminal Law') RETURNING id",
      ["student-1"]
    );
    const { rows: msgRows } = await pool.query(
      "INSERT INTO ai_messages (conversation_id, role, content, status) VALUES ($1,'assistant','Exam paper','done') RETURNING id",
      [convRows[0].id]
    );
    const { rows: examRows } = await pool.query(
      "INSERT INTO exams (owner_uid, source_ai_message_id, course_name, institution, title, format_key, format_snapshot, status) VALUES ($1,$2,$3,$4,$5,'theory','{}'::jsonb,'marked') RETURNING id",
      ["student-1", msgRows[0].id, "Criminal Law", "University of Lagos", "Fire Counsel Criminal Law Exam"]
    );
    const { rows: sessRows } = await pool.query(
      "INSERT INTO exam_sessions (exam_id, student_uid, status, started_at, submitted_at) VALUES ($1,$2,'marked',now(),now()) RETURNING id",
      [examRows[0].id, "student-1"]
    );
    await pool.query(
      "INSERT INTO exam_results (exam_id, session_id, student_uid, score, total_marks, status, marked_at) VALUES ($1,$2,$3,48,60,'marked',now())",
      [examRows[0].id, sessRows[0].id, "student-1"]
    );

    const study = await call("/api/v1/workspace/study");
    assert.equal(study.status, 200);
    assert.equal(study.body.data.fireCounselResults.length, 1);
    assert.equal(study.body.data.fireCounselResults[0].title, "Fire Counsel Criminal Law Exam");
    assert.equal(study.body.data.fireCounselResults[0].score, 48);
    assert.equal(study.body.data.ai.configured, true);
  } finally {
    globalThis.fetch = origFetch;
  }
});

test("Fire Counsel Social AI status and social interaction routes are wired with zero 404s", async (t) => {
  const call = await startHarness(t);
  const aiStatus = await call("/api/v1/social/ai/status", { user: null });
  assert.equal(aiStatus.status, 200);
  assert.equal(aiStatus.body.data.configured, true);
  assert.ok(aiStatus.body.data.actions.includes("draft"));

  const post = await call("/api/v1/social/posts", { method: "POST", body: { title: "Torts Note", body: "Negligence elements under Nigerian law." } });
  assert.equal(post.status, 201);
  const pid = post.body.data.id;

  assert.equal((await call(`/api/v1/social/posts/${pid}/view`, { method: "POST", user: "student-2" })).status, 200);
  const repost = await call(`/api/v1/social/posts/${pid}/repost`, { method: "POST", user: "student-2", body: { comment: "Worth revising!" } });
  assert.equal(repost.status, 201);
  const cmt = await call(`/api/v1/social/posts/${pid}/comments`, { method: "POST", user: "student-2", body: { body: "Donoghue v Stevenson!" } });
  assert.equal(cmt.status, 201);
  assert.equal((await call(`/api/v1/social/comments/${cmt.body.data.id}/react`, { method: "POST", user: "student-1" })).status, 200);
  assert.equal((await call("/api/v1/social/search?q=Negligence")).status, 200);
  assert.equal((await call("/api/v1/social/friend-request", { method: "POST", body: { targetUserId: "student-2" } })).status, 201);
  assert.equal((await call("/api/v1/social/friend-respond", { method: "POST", user: "student-2", body: { targetUserId: "student-1", accept: true } })).status, 200);
  assert.equal((await call("/api/v1/social/notifications/read-all", { method: "POST" })).status, 200);
  assert.equal((await call(`/api/v1/social/comments/${cmt.body.data.id}`, { method: "DELETE", user: "student-2" })).status, 204);
});

test("Admin AI author, Site Pages AI assist, Admin OCR via single Victorious key, and unified Neon learner memory work end to end", async (t) => {
  const call = await startHarness(t);
  const origFetch = globalThis.fetch;
  try {
    globalThis.fetch = async (url, init) => {
      if (String(url).endsWith("/v1/chat/completions")) {
        return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ text: "Grounded AI-authored Fire Counsel copy.", notes: "Reviewed for Nigerian law accuracy." }) } }] }), { status: 200, headers: { "Content-Type": "application/json" } });
      }
      return origFetch(url, init);
    };

    const adminStatus = await call("/api/v1/admin/ai/status", { user: "admin-1" });
    assert.equal(adminStatus.status, 200);
    assert.equal(adminStatus.body.data.unified_ai.configured, true);
    assert.equal(adminStatus.body.data.unified_ai.routes.length, 11);

    const authored = await call("/api/v1/admin/ai/author", { method: "POST", user: "admin-1", body: { task: "publication_article", title: "Rule of Law in Nigeria", instructions: "Write 2 concise paragraphs." } });
    assert.equal(authored.status, 200);
    assert.equal(authored.body.data.provider, "victorious");
    assert.ok(authored.body.data.text.includes("Grounded AI-authored"));

    const siteAssist = await call("/api/v1/site-pages/admin/ai-assist", { method: "POST", user: "admin-1", body: { mode: "site_page", target: "footer.description", prompt: "Refine footer", text: "Old footer copy" } });
    assert.equal(siteAssist.status, 200);
    assert.equal(siteAssist.body.data.provider, "victorious");
    assert.equal(siteAssist.body.data.text, "Grounded AI-authored Fire Counsel copy.");

    // Admin vision OCR succeeds using ONLY Render's single Victorious AI key (no ADMIN_GEMINI_API_KEY needed)
    const ocrRes = await generateAdmin(
      { system: "Transcribe legal page", messages: [{ role: "user", text: "Read this page", attachments: [{ name: "scan.jpg", mimeType: "image/jpeg", data: "AA==" }] }] },
      { env: { AI_API_KEY: "victorious-single-render-key" }, fetchImpl: globalThis.fetch }
    );
    assert.equal(ocrRes.provider, "victorious");
    assert.ok(ocrRes.text.length > 5);

    // Unified Neon profile (preferred_name, academic_level, institution_name) flows automatically into learnerProfile for Fire Counsel Ai & Examiner
    await pool.query(
      "INSERT INTO app_users (firebase_uid, email, full_name, preferred_name, academic_level) VALUES ($1,$2,$3,$4,$5) ON CONFLICT (firebase_uid) DO UPDATE SET preferred_name = EXCLUDED.preferred_name, academic_level = EXCLUDED.academic_level",
      ["student-1", "ada@law.example", "Ada Nwosu", "Ada", "300 Level"]
    );
    await pool.query(
      "INSERT INTO institution_memberships (user_id, university_id, academic_level) SELECT u.id, un.id, '300 Level' FROM app_users u, universities un WHERE u.firebase_uid = $1 LIMIT 1 ON CONFLICT DO NOTHING",
      ["student-1"]
    );
    const lp = await loadLearnerProfile(pool, "student-1");
    assert.equal(lp.firstName, "Ada");
    assert.equal(lp.memories.level, "300 Level");
    assert.equal(lp.memories.school, "University of Lagos");
  } finally {
    globalThis.fetch = origFetch;
  }
});

// Node 22.22.1 cannot require() the ESM-only "jose" package that
// firebase-admin loads through jwks-rsa, so the API the browser step starts
// died with "request for './jwe/compact/decrypt.js' is from a module not been
// linked" and no browser test ever ran. Every pin is therefore 22.22.3, which
// loads it correctly, and this test keeps all of them together.
test("Repository Node.js version pins are 22.22.3 across packages, Render and GitHub workflows", () => {
  assert.equal(JSON.parse(readRoot("package.json")).engines.node, ">=22.22.3");
  assert.equal(JSON.parse(readRoot("backend/package.json")).engines.node, ">=22.22.3");
  assert.equal(JSON.parse(readRoot("firebase/package.json")).engines.node, ">=22.22.3");
  assert.match(readRoot("render.yaml"), /NODE_VERSION[\s\S]{0,40}"22\.22\.3"/);
  for (const wf of ["checks.yml", "neon-migrate.yml", "neon-tables.yml", "pages.yml"]) {
    const content = readRoot(`.github/workflows/${wf}`);
    assert.match(content, /node-version:\s*["']?22\.22\.3["']?/, `${wf} pins Node 22.22.3`);
    assert.doesNotMatch(content, /node-version:\s*["']?22\.22\.1["']?/, `${wf} does not pin the release that cannot start the API`);
  }
});

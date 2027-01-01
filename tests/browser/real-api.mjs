// Runs the real Examination Hall, chat, student administration and student profile APIs on an in-memory PostgreSQL. The
// pages are then tested against the rules they meet in production, not against a
// copy of them: the page and the server must agree on when answers close, when
// pages open, what can still be submitted, and what "Try again" does.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { runMigrations } from "../../backend/scripts/migrate.js";
import { createAiRouter } from "../../backend/src/routes/ai.js";
import { createExamResultsRouter } from "../../backend/src/routes/examResults.js";
import { createExamRouter } from "../../backend/src/routes/exams.js";
import { createSasRouter } from "../../backend/src/routes/sas.js";
import { createStudentProfileRouter } from "../../backend/src/routes/studentProfile.js";
import { createAdminRegistrationsRouter } from "../../backend/src/routes/adminRegistrations.js";
import { student } from "./fixtures.mjs";

const fromBackend = createRequire(new URL("../../backend/package.json", import.meta.url));
const express = fromBackend("express");
const { PGlite } = fromBackend("@electric-sql/pglite");
const { vector } = fromBackend("@electric-sql/pglite-pgvector");

const ESSAYS = [1, 2, 3, 4, 5].map(number => ({
  type: "essay", marks: number === 1 ? 24 : 23, guide: `Guide ${number}: state the rule and apply it.`,
  question: `Explain legal principle ${number} with authority and application.`
}));

/** One connection, so a transaction keeps it until it is released. */
function poolOver(db) {
  let last = Promise.resolve();
  const turn = async () => {
    const before = last;
    let done;
    last = new Promise(resolve => { done = resolve; });
    await before;
    return done;
  };
  const run = (sql, params) => params?.length ? db.query(sql, params) : db.exec(sql).then(results => results.at(-1) || { rows: [] });
  return {
    async query(sql, params) { const done = await turn(); try { return await run(sql, params); } finally { done(); } },
    async connect() { const done = await turn(); return { query: run, release: done }; }
  };
}

/** A complete examiner's reply, with the marks record the server asks for. */
function markedReport(request, awarded) {
  const token = /MARKS-([0-9A-F]{16}) /.exec(request.text)[1];
  const numbers = [...request.text.matchAll(/^QUESTION (\d+) \(/gm)].map(match => Number(match[1]));
  return `MARKS-${token} ${JSON.stringify({ marks: numbers.map(question => ({ question, awarded })) })}\n\n**Score: ${awarded * numbers.length} / 70**\n\n### What you did well\nClear analysis.`;
}

async function newDatabase() {
  const db = new PGlite({ extensions: { vector } });
  const pool = poolOver(db);
  const { log } = console;
  console.log = () => {}; // one "Applied …" line per migration for every test
  try { await runMigrations({ pool }); } finally { console.log = log; }
  return { db, pool };
}

const signedInAs = user => (req, _res, next) => { req.user = { uid: student.uid, email: student.email, emailVerified: true, admin: false, ...user }; next(); };

async function serve(routes) {
  const app = express();
  app.use(express.json({ limit: "26mb" }));
  for (const [path, router] of Object.entries(routes)) app.use(path, router);
  const server = app.listen(0, "127.0.0.1");
  await new Promise(resolve => server.once("listening", resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const pages = new Set();
  const answer = async route => {
    const url = new URL(route.request().url());
    return route.fulfill({ response: await route.fetch({ url: `${origin}${url.pathname}${url.search}` }) });
  };
  return {
    origin, answer,
    /** Sends the page's requests for `pattern` to this server. */
    route(page, pattern, handler = answer) {
      pages.add(page);
      return page.route(pattern, handler);
    },
    async close() {
      // A page may still be loading something when its test ends — or may
      // already be closed, as when a test opens a second page itself.
      for (const page of pages) {
        try { await page.unrouteAll({ behavior: "wait" }); } catch { /* the test already closed this page */ }
      }
      await new Promise(resolve => server.close(resolve));
    }
  };
}

// The runner already applies 001. Reapply it idempotently here so the SAS
// harness can also expose its explicit browser-binding setup helper.
const applyStudentProfiles = pool => pool.query(readFileSync(new URL("../../backend/migrations/001_student_profiles.sql", import.meta.url), "utf8"));

/** The real Student Administration Suite API, used by a platform administrator. */
export async function startSasApi() {
  const { db, pool } = await newDatabase();
  const server = await serve({ "/api/v1/sas": createSasRouter({
    poolProvider: () => pool, configured: () => true, verifyToken: signedInAs({ admin: true })
  }) });
  return {
    pool,
    applyStudentProfiles: () => applyStudentProfiles(pool),
    connect: page => server.route(page, "**/api/v1/sas/**"),
    async close() {
      await server.close();
      await db.close();
    }
  };
}

/** The real student profile and registration API, for the signed-in test student. */
export async function startProfileApi() {
  const { db, pool } = await newDatabase();
  await applyStudentProfiles(pool);
  let signedInAt = null;
  const server = await serve({ "/api/v1/profile": createStudentProfileRouter({
    poolProvider: () => pool, configured: () => true, enabled: () => true,
    verifyToken: (req, res, next) => signedInAs({ authTime: Math.floor((signedInAt ?? Date.now()) / 1000) })(req, res, next),
    identityProvider: async uid => ({ uid, email: student.email, name: student.displayName, emailVerified: true, photoUrl: null })
  }) });
  return {
    pool,
    signedInAgo(minutes) { signedInAt = minutes ? Date.now() - minutes * 60_000 : null; },
    connect: page => server.route(page, /\/api\/v1\/profile(?:\/|\?|$)/),
    async close() {
      await server.close();
      await db.close();
    }
  };
}

/** The real administrator view of the student registrations stored in Neon. */
export async function startRegistrationAdminApi() {
  const { db, pool } = await newDatabase();
  const server = await serve({ "/api/v1/admin/registrations": createAdminRegistrationsRouter({
    poolProvider: () => pool, configured: () => true,
    // The studio is opened by the synthetic administrator, so the bearer token
    // the browser stub sends is verified as an administrator here.
    verifyToken: signedInAs({ admin: true })
  }) });
  return {
    pool,
    /** A complete student record, exactly as /complete-profile writes it. */
    async seedStudent({ uid = "ada", email = "ada@example.invalid", fullName = "Ada Obi", complete = true, studentId = "FC-2026-AB12CD34" } = {}) {
      const row = await pool.query(
        "INSERT INTO app_users (firebase_uid, email, full_name, account_status) VALUES ($1, $2, $3, 'active') RETURNING id",
        [uid, email, fullName]);
      if (!complete) return row.rows[0].id;
      const university = await pool.query("SELECT id, name FROM universities ORDER BY name LIMIT 1");
      await pool.query("INSERT INTO institution_memberships (user_id, university_id, academic_level) VALUES ($1, $2, '300 Level')",
        [row.rows[0].id, university.rows[0].id]);
      await pool.query(
        `UPDATE app_users SET phone_number = '+2348031234567', state_of_origin = 'Enugu', local_government_area = 'Nsukka',
                faculty = 'Law', department = 'Public Law', programme = 'LL.B', academic_session = '2026/2027',
                learning_purpose = 'all', preferred_learning_mode = 'reading', terms_consent_at = NOW(),
                profile_completed = true, profile_completed_at = NOW(), fire_counsel_student_id = $2
          WHERE id = $1`, [row.rows[0].id, studentId]);
      return row.rows[0].id;
    },
    connect: page => server.route(page, "**/api/v1/admin/registrations**"),
    async close() {
      await server.close();
      await db.close();
    }
  };
}

/** The real chat API. `write(request)` stands in for the AI engine. */
export async function startChatApi(write) {
  const { db, pool } = await newDatabase();
  const router = createAiRouter({
    poolProvider: () => pool, configured: () => true, verifyToken: signedInAs({ admin: true }), env: { AI_API_KEY: "synthetic" },
    studioFactory: () => ({ listCourses: async () => [], run: async (_mode, request) => ({ content: await write(request), sources: [], provider: "test-provider", model: "test-model", meta: {} }) })
  });
  const server = await serve({ "/api/v1/ai": router });
  return {
    pool,
    connect: page => server.route(page, "**/api/v1/ai/**"),
    async close() {
      await router.onClose();
      await server.close();
      await db.close();
    }
  };
}

export async function startExamApi({ awarded = 15 } = {}) {
  const { db, pool } = await newDatabase();
  let marking = Promise.resolve();
  const verifyToken = signedInAs({});
  const router = createExamRouter({
    poolProvider: () => pool, configured: () => true, verifyToken, env: { DATABASE_URL: "test" },
    studioFactory: () => ({
      run: async (_mode, request) => {
        await marking;
        return { content: markedReport(request, awarded), provider: "test-provider", model: "test-model", meta: {} };
      }
    })
  });
  const server = await serve({
    "/api/v1/exams": router,
    "/api/v1/exam-results": createExamResultsRouter({ poolProvider: () => pool, env: { DATABASE_URL: "test" }, verifyToken })
  });
  const { origin } = server;

  async function call(path, method = "GET", body) {
    const response = await fetch(`${origin}/api/v1/exams${path}`, {
      method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body)
    });
    const payload = await response.json();
    if (!response.ok) throw new Error(`${method} ${path}: ${response.status} ${payload.code} ${payload.error}`);
    return payload.data;
  }

  return {
    pool, call,

    /** Sends the page's examination requests here. `intercept(request)` may answer first. */
    async connect(page, intercept = () => null) {
      await server.route(page, /\/api\/v1\/exam(?:s|-results)(?:\/|\?|$)/, async route => {
        const request = route.request();
        const url = new URL(request.url());
        const answer = await intercept({ method: request.method(), path: url.pathname, body: request.postData() });
        if (answer) return route.fulfill({ status: answer.status, contentType: "application/json", body: JSON.stringify(answer.body) });
        return server.answer(route);
      });
    },

    /** A paper as Fire Counsel Ai saves it: a chat message with a structured quiz. */
    async paper({ quiz = { title: "Contract law paper", questions: ESSAYS }, meta = { exam_hall: true } } = {}) {
      const conversation = await pool.query("INSERT INTO ai_conversations (firebase_uid, mode, title) VALUES ($1, 'chat', 'Paper') RETURNING id", [student.uid]);
      const message = await pool.query("INSERT INTO ai_messages (conversation_id, role, status, content, meta) VALUES ($1, 'assistant', 'done', '', $2::jsonb) RETURNING id",
        [conversation.rows[0].id, JSON.stringify({ ...meta, quiz, course: { label: "LAW 201 - Contract Law" } })]);
      return String(message.rows[0].id);
    },

    /** An examination in progress, with its first questions selected. */
    async writing(options) {
      const { exam } = await call("/from-ai-message", "POST", { message_id: await this.paper(options) });
      await call(`/${exam.id}/host-start`, "POST", {});
      await call(`/${exam.id}/acknowledge`, "POST", {});
      const launched = (await call(`/${exam.id}/launch`, "POST", {})).exam;
      const selected = launched.questions.slice(0, launched.format.answer_count).map(question => question.id);
      await call(`/${exam.id}/selection`, "PUT", { question_ids: selected });
      return { examId: exam.id, sessionId: launched.session.id, selected };
    },

    /** Moves the whole schedule earlier, so that `moment` comes `ms` from now. */
    async bringForward(examId, moment, ms) {
      const { rows } = await pool.query("SELECT writing_ends_at, closes_at FROM exams WHERE id = $1", [examId]);
      const target = new Date(rows[0][moment]).getTime();
      const shift = target - (Date.now() + ms);
      await pool.query(`UPDATE exams SET host_started_at = host_started_at - $2 * interval '1 millisecond',
        writing_ends_at = writing_ends_at - $2 * interval '1 millisecond', closes_at = closes_at - $2 * interval '1 millisecond' WHERE id = $1`, [examId, shift]);
      await pool.query("UPDATE exam_sessions SET deadline_at = deadline_at - $2 * interval '1 millisecond' WHERE exam_id = $1", [examId, shift]);
    },

    async savedAnswer(sessionId, questionId) {
      const { rows } = await pool.query("SELECT answer_text, selected_option FROM exam_answers WHERE session_id = $1 AND question_id = $2", [sessionId, questionId]);
      return rows[0] || null;
    },

    /** Holds every marking job until the returned function is called. */
    holdMarking() {
      let release;
      marking = new Promise(resolve => { release = resolve; });
      return release;
    },

    async close() {
      await router.onClose();
      await server.close();
      await db.close();
    }
  };
}

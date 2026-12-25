// Admin Studio → Student registrations. The administrator reads back the
// registrations students completed at /complete-profile: who registered, what
// is still missing, and the Fire Counsel Student ID the server issued. The
// route is administrator-only and read-only, and it agrees with the student's
// own /api/v1/profile answer about what "complete" means.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { once } from "node:events";
import { after, before, beforeEach, test } from "node:test";
import express from "express";
import { PGlite } from "@electric-sql/pglite";
import { vector } from "@electric-sql/pglite-pgvector";
import { createAdminRegistrationsRouter } from "../src/routes/adminRegistrations.js";
import { APPLY, EXPECTED_TABLES, runMigrations } from "../scripts/migrate.js";

let db;
let pool;

before(async () => {
  db = new PGlite({ extensions: { vector } });
  let tail = Promise.resolve();
  async function acquire() {
    let release;
    const previous = tail;
    tail = new Promise((resolve) => { release = resolve; });
    await previous;
    return release;
  }
  const query = (text, values) => (values?.length ? db.query(text, values) : db.exec(text).then(res => res.at(-1) || { rows: [] }));
  pool = {
    async query(text, values) { const release = await acquire(); try { return await query(text, values); } finally { release(); } },
    async connect() { const release = await acquire(); return { query, release }; }
  };
  // The real reviewed migrations, including 001 (browser binding) and 024
  // (the registration columns), so the SQL is the SQL production runs.
  const migrated = await runMigrations({ pool, files: APPLY, expectedTables: EXPECTED_TABLES });
  assert.deepEqual(migrated.missing, []);
});
after(async () => { await db?.close(); });

beforeEach(async () => {
  await db.exec("TRUNCATE app_users, institution_memberships, student_account_installations CASCADE");
});

const verify = (req, res, next) => {
  const token = req.get("Authorization")?.replace("Bearer ", "");
  if (token === "admin") { req.user = { uid: "admin-1", email: "admin@example.invalid", admin: true }; return next(); }
  if (token === "student") { req.user = { uid: "student-1", email: "student@example.invalid", admin: false }; return next(); }
  return res.status(401).json({ error: "Authentication required." });
};

async function serve(t, { configured = () => true } = {}) {
  const app = express();
  app.use(express.json({ limit: "1mb" }));
  app.use("/api/v1/admin/registrations", createAdminRegistrationsRouter({ poolProvider: () => pool, verifyToken: verify, requestGate: null, configured }));
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise((resolve) => server.close(resolve)));
  return `http://127.0.0.1:${server.address().port}`;
}

async function get(base, path, token = "admin") {
  const response = await fetch(`${base}${path}`, { headers: { Authorization: `Bearer ${token}` } });
  const text = await response.text();
  let body = {};
  try { body = JSON.parse(text); } catch { body = {}; }
  return { status: response.status, body, text, headers: response.headers };
}

async function seedStudent({ uid, email, fullName, complete }) {
  const row = await db.query(
    `INSERT INTO app_users (firebase_uid, email, full_name, account_status) VALUES ($1, $2, $3, 'active') RETURNING id`,
    [uid, email, fullName]);
  const id = row.rows[0].id;
  if (!complete) return id;
  const university = await db.query("SELECT id FROM universities ORDER BY name LIMIT 1");
  await db.query(
    `INSERT INTO institution_memberships (user_id, university_id, academic_level) VALUES ($1, $2, '300 Level')`,
    [id, university.rows[0].id]);
  await db.query(
    `UPDATE app_users SET phone_number = '+2348031234567', state_of_origin = 'Enugu', local_government_area = 'Nsukka',
            faculty = 'Law', department = 'Public Law', programme = 'LL.B', academic_session = '2026/2027',
            learning_purpose = 'all', preferred_learning_mode = 'reading', terms_consent_at = NOW(),
            profile_completed = true, profile_completed_at = NOW(), fire_counsel_student_id = $2
      WHERE id = $1`, [id, `FC-2026-${uid.toUpperCase().slice(0, 4)}2345`]);
  return id;
}

test("only a server-verified administrator can read student registrations", async (t) => {
  const base = await serve(t);
  assert.equal((await get(base, "/api/v1/admin/registrations", "")).status, 401);
  assert.equal((await get(base, "/api/v1/admin/registrations", "student")).status, 403);
  assert.equal((await get(base, "/api/v1/admin/registrations", "admin")).status, 200);
});

test("a completed registration reaches the administrator with every field and its student ID", async (t) => {
  const base = await serve(t);
  await seedStudent({ uid: "ada", email: "ada@example.invalid", fullName: "Ada Obi", complete: true });
  await seedStudent({ uid: "bola", email: "bola@example.invalid", fullName: "Bola Ade", complete: false });

  const { body } = await get(base, "/api/v1/admin/registrations");
  assert.equal(body.data.total, 2);
  assert.deepEqual({ total: body.data.summary.total, completed: body.data.summary.completed, incomplete: body.data.summary.incomplete },
    { total: 2, completed: 1, incomplete: 1 });

  const ada = body.data.students.find(student => student.firebase_uid === "ada");
  assert.equal(ada.completed, true);
  assert.deepEqual(ada.missing, []);
  assert.equal(ada.full_name, "Ada Obi");
  assert.equal(ada.phone_number, "+2348031234567");
  assert.equal(ada.state_of_origin, "Enugu");
  assert.equal(ada.local_government_area, "Nsukka");
  assert.equal(ada.faculty, "Law");
  assert.equal(ada.department, "Public Law");
  assert.equal(ada.programme, "LL.B");
  assert.equal(ada.level, "300 Level");
  assert.equal(ada.academic_session, "2026/2027");
  assert.equal(ada.terms_accepted, true);
  assert.match(ada.fire_counsel_student_id, /^FC-2026-/);
  assert.ok(ada.institution_name, "the institution directory name travels with the record");

  const bola = body.data.students.find(student => student.firebase_uid === "bola");
  assert.equal(bola.completed, false);
  assert.ok(bola.missing.includes("phone_number") && bola.missing.includes("terms_consent"), "an unfinished registration says what is missing");
  assert.equal(bola.fire_counsel_student_id, null);
});

test("the administrator can separate finished and unfinished registrations and search them", async (t) => {
  const base = await serve(t);
  await seedStudent({ uid: "ada", email: "ada@example.invalid", fullName: "Ada Obi", complete: true });
  await seedStudent({ uid: "bola", email: "bola@example.invalid", fullName: "Bola Ade", complete: false });

  const complete = await get(base, "/api/v1/admin/registrations?status=complete");
  assert.equal(complete.body.data.total, 1);
  assert.equal(complete.body.data.students[0].firebase_uid, "ada");

  const incomplete = await get(base, "/api/v1/admin/registrations?status=incomplete");
  assert.equal(incomplete.body.data.total, 1);
  assert.equal(incomplete.body.data.students[0].firebase_uid, "bola");

  const search = await get(base, "/api/v1/admin/registrations?q=Bola");
  assert.equal(search.body.data.total, 1);
  assert.equal(search.body.data.students[0].full_name, "Bola Ade");

  const byId = await get(base, "/api/v1/admin/registrations?q=FC-2026-ADA");
  assert.equal(byId.body.data.total, 1);
});

test("registrations export as a CSV file with formula-safe cells", async (t) => {
  const base = await serve(t);
  await db.query("INSERT INTO app_users (firebase_uid, email, full_name, account_status) VALUES ($1, $2, $3, 'active')",
    ["evil", "evil@example.invalid", "=CMD|' /C calc'!A0"]);
  const { status, text, headers } = await get(base, "/api/v1/admin/registrations/export");
  assert.equal(status, 200);
  assert.match(headers.get("content-type"), /text\/csv/);
  assert.match(headers.get("content-disposition"), /fire-counsel-student-registrations-\d{4}-\d{2}-\d{2}\.csv/);
  assert.match(text, /Student ID,Full name/);
  assert.ok(text.includes("'=CMD"), "a cell that would run as a formula is quoted as text");
});

test("the registration route never answers without a database", async (t) => {
  const base = await serve(t, { configured: () => false });
  const { status, body } = await get(base, "/api/v1/admin/registrations");
  assert.equal(status, 503);
  assert.equal(body.code, "DATABASE_NOT_CONFIGURED");
});

test("the route is mounted, and the deployment switches student registration on", () => {
  const app = readFileSync(new URL("../src/app.js", import.meta.url), "utf8");
  assert.match(app, /app\.use\("\/api\/v1\/admin\/registrations", createAdminRegistrationsRouter/);
  const blueprint = readFileSync(new URL("../../render.yaml", import.meta.url), "utf8");
  assert.match(blueprint, /STUDENT_PROFILES_ENABLED\s*\n\s*value: "true"/, "student registration is enabled in the deployment blueprint");
  const example = readFileSync(new URL("../.env.example", import.meta.url), "utf8");
  assert.match(example, /^STUDENT_PROFILES_ENABLED=true$/m);
});

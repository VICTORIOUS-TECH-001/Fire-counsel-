// Production readiness tests for enabled Fire Counsel student profiles:
// - STUDENT_PROFILES_ENABLED defaults to enabled everywhere and disables only on explicit false/0/no/off
// - Migration 001_student_profiles.sql is applied automatically and student_account_installations is expected
// - Platform course materials with a course_id are readable by active bound students without manual course_enrollments
// - Completing registration syncs confirmed profile fields into unified Neon learner memory & social profile
// - Real Terms of Service and Privacy Policy pages are served cleanly by the Express website handler
import assert from "node:assert/strict";
import { once } from "node:events";
import { test } from "node:test";
import express from "express";
import { PGlite } from "@electric-sql/pglite";
import { vector } from "@electric-sql/pglite-pgvector";

import { APPLY, EXPECTED_TABLES } from "../scripts/migrate.js";
import { createApp } from "../src/app.js";
import { createWebsiteHandler } from "../src/website.js";
import { createStudentProfileRouter } from "../src/routes/studentProfile.js";
import { createStudentMaterialsRouter } from "../src/routes/studentMaterials.js";
import { createStudentInstallationGate } from "../src/middleware/requireStudentInstallation.js";
import { materialAccessSql } from "../src/services/materialAccess.js";
import { INSTALLATION_POLICY, isStudentProfilesEnabled } from "../src/services/studentAccounts.js";

const INSTALL_ID = "a".repeat(43);

test("isStudentProfilesEnabled defaults to enabled unless explicitly disabled", () => {
  for (const env of [{}, { STUDENT_PROFILES_ENABLED: "" }, { STUDENT_PROFILES_ENABLED: "true" }, { STUDENT_PROFILES_ENABLED: "TRUE" }, { STUDENT_PROFILES_ENABLED: '"true"' }, { STUDENT_PROFILES_ENABLED: "1" }, { STUDENT_PROFILES_ENABLED: "yes" }]) {
    assert.equal(isStudentProfilesEnabled(env), true, JSON.stringify(env));
  }
  for (const env of [{ STUDENT_PROFILES_ENABLED: "false" }, { STUDENT_PROFILES_ENABLED: " FALSE " }, { STUDENT_PROFILES_ENABLED: "0" }, { STUDENT_PROFILES_ENABLED: "no" }, { STUDENT_PROFILES_ENABLED: "off" }, { STUDENT_PROFILES_ENABLED: '"false"' }]) {
    assert.equal(isStudentProfilesEnabled(env), false, JSON.stringify(env));
  }
});

test("Express app reports student_profiles readiness and serves /terms and /privacy", async (t) => {
  const app = createApp({
    env: { SERVE_WEBSITE: "true", STUDENT_PROFILES_ENABLED: "true", DATABASE_URL: "" },
    verifyToken: (req, _res, next) => { req.user = { uid: "adm", email: "adm@fire.invalid", emailVerified: true, admin: true }; next(); }
  });
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}`;

  const health = await (await fetch(`${base}/api/v1/admin/health`)).json();
  assert.equal(health.student_profiles?.enabled, true);
  assert.equal(health.student_profiles?.installation_table, "student_account_installations");
  assert.equal(health.environment?.STUDENT_PROFILES_ENABLED?.state, "enabled");

  const termsRes = await fetch(`${base}/terms`);
  assert.equal(termsRes.status, 200);
  const termsHtml = await termsRes.text();
  assert.match(termsHtml, /Terms of Service/);
  assert.match(termsHtml, /Victorious Tech Institute/);

  const privacyRes = await fetch(`${base}/privacy`);
  assert.equal(privacyRes.status, 200);
  const privacyHtml = await privacyRes.text();
  assert.match(privacyHtml, /Privacy Policy/);
  assert.match(privacyHtml, /Neon PostgreSQL/);
});

test("student profile router defaults to enabled when env flag is unset and disables only when false", async (t) => {
  const prevFlag = process.env.STUDENT_PROFILES_ENABLED;
  const prevDb = process.env.DATABASE_URL;
  process.env.DATABASE_URL = "postgres://synthetic-local";
  delete process.env.STUDENT_PROFILES_ENABLED;
  t.after(() => {
    if (prevFlag === undefined) delete process.env.STUDENT_PROFILES_ENABLED;
    else process.env.STUDENT_PROFILES_ENABLED = prevFlag;
    if (prevDb === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = prevDb;
  });

  const app = express();
  app.use("/profile", createStudentProfileRouter({
    poolProvider: () => ({ query: async () => ({ rows: [] }) }),
    configured: () => true,
    verifyToken: (req, _res, next) => { req.user = { uid: "u1", email: "u1@fire.invalid", emailVerified: true }; next(); },
    identityProvider: async (uid) => ({ uid, email: "u1@fire.invalid", name: "Test Student", emailVerified: true })
  }));
  app.use("/profile-off", createStudentProfileRouter({
    poolProvider: () => ({ query: async () => ({ rows: [] }) }),
    configured: () => true,
    enabled: () => false,
    verifyToken: (req, _res, next) => { req.user = { uid: "u1", email: "u1@fire.invalid", emailVerified: true }; next(); }
  }));
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}`;

  const geo = await fetch(`${base}/profile/geo`);
  assert.equal(geo.status, 200, "enabled by default when STUDENT_PROFILES_ENABLED is unset");
  const geoBody = await geo.json();
  assert.equal(geoBody.data.states.length, 37);

  const disabled = await fetch(`${base}/profile-off/geo`);
  assert.equal(disabled.status, 503);
  assert.equal((await disabled.json()).code, "STUDENT_PROFILES_DISABLED");
});

test("fresh migrated schema supports enabled student profiles, unified sync, and platform course materials without manual enrollment", async (t) => {
  const db = new PGlite({ extensions: { vector } });
  t.after(() => db.close());
  await db.exec("CREATE DOMAIN vector AS text");
  await db.exec("CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT NOW());");

  for (const file of APPLY) {
    const sql = (await import("node:fs")).readFileSync(new URL(`../migrations/${file}`, import.meta.url), "utf8");
    await db.exec(sql.replace(/CREATE EXTENSION IF NOT EXISTS (?:vector|pgcrypto);/gi, ""));
  }

  assert.ok(EXPECTED_TABLES.includes("student_account_installations"));
  const installExists = await db.query("SELECT to_regclass('public.student_account_installations') IS NOT NULL AS present");
  assert.equal(installExists.rows[0].present, true);

  // Seed one platform-scoped course material linked to a course_id AND one institution-scoped course material.
  const unilag = (await db.query("SELECT id FROM universities WHERE slug = 'university-of-lagos'")).rows[0].id;
  const course = (await db.query(
    "INSERT INTO courses (university_id, course_code, title, is_published) VALUES ($1, 'LAW 301', 'Nigerian Law of Contract', true) RETURNING id",
    [unilag]
  )).rows[0].id;
  const admin = (await db.query(
    "INSERT INTO app_users (firebase_uid, email, full_name) VALUES ('adm-pub', 'adm@fire.invalid', 'Publisher Admin') RETURNING id"
  )).rows[0].id;
  await db.query(
    `INSERT INTO materials (title, material_type, course_id, university_id, access_scope, approval_status, publication_status, uploaded_by)
     VALUES ('Platform Contract Casebook', 'textbook', $1, $2, 'platform', 'approved', 'published', $3),
            ('UNILAG Restricted Course Notes', 'lecture_note', $1, $2, 'institution', 'approved', 'published', $3)`,
    [course, unilag, admin]
  );

  let tail = Promise.resolve();
  async function acquire() {
    let release;
    const prev = tail;
    tail = new Promise((resolve) => { release = resolve; });
    await prev;
    return release;
  }
  const query = (text, values = []) => (values?.length ? db.query(text, values) : db.exec(text).then((r) => r.at(-1) || { rows: [] }));
  const pool = {
    async query(text, values) { const r = await acquire(); try { return await query(text, values); } finally { r(); } },
    async connect() { const r = await acquire(); return { query, release: r }; }
  };

  const app = express();
  app.use(express.json({ limit: "2mb" }));
  const verifyToken = (req, _res, next) => {
    const uid = req.get("Authorization")?.replace("Bearer ", "");
    req.user = { uid, email: `${uid}@fire.invalid`, emailVerified: true, authTime: Math.floor(Date.now() / 1000), admin: false };
    next();
  };
  const common = {
    poolProvider: () => pool,
    verifyToken,
    configured: () => true,
    identityProvider: async (uid) => ({ uid, email: `${uid}@fire.invalid`, name: "Chidi Law Student", emailVerified: true })
  };
  app.use("/api/v1/profile", createStudentProfileRouter(common));
  app.use("/api/v1/materials", createStudentMaterialsRouter(common));
  app.use("/api/v1/gate", verifyToken, createStudentInstallationGate(common), (_req, res) => res.json({ ok: true }));

  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}`;
  const headers = { Authorization: "Bearer stu-live", "Content-Type": "application/json", "X-Fire-Counsel-Installation": INSTALL_ID };

  // 1. Fresh student has no profile yet -> 404 PROFILE_NOT_CREATED
  assert.equal((await fetch(`${base}/api/v1/profile`, { headers })).status, 404);

  // 2. Register browser installation + complete full Fire Counsel registration
  const created = await fetch(`${base}/api/v1/profile`, {
    method: "POST", headers, body: JSON.stringify({ installation_policy: INSTALLATION_POLICY })
  });
  assert.equal(created.status, 201);

  const registered = await fetch(`${base}/api/v1/profile/registration`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      full_name: "Chidi Law Student",
      preferred_name: "Chidi",
      username: "chidi_law",
      phone_number: "08031234567",
      institution_id: unilag,
      level: "300 Level",
      faculty: "Faculty of Law",
      department: "Public Law",
      programme: "LL.B",
      academic_session: "2025/2026",
      state_of_origin: "Anambra",
      local_government_area: "Awka South",
      learning_purpose: "exam_preparation",
      preferred_learning_mode: "ai_tutoring",
      terms_accepted: true
    })
  });
  assert.equal(registered.status, 200);
  const regBody = await registered.json();
  assert.equal(regBody.data.completed, true);
  assert.match(regBody.data.fire_counsel_student_id, /^FC-\d{4}-[A-Z2-9]{8}$/);

  // 3. Completing registration synced unified Neon learner memory & social profile in the same DB
  const memRows = (await db.query("SELECT key, value, source FROM ai_learner_memory WHERE firebase_uid = 'stu-live' ORDER BY key")).rows;
  const memMap = Object.fromEntries(memRows.map((r) => [r.key, r.value]));
  assert.equal(memMap.preferred_name, "Chidi");
  assert.equal(memMap.level, "300 Level");
  assert.equal(memMap.school, "University of Lagos");
  assert.equal(memMap.goal, "exam preparation");
  assert.equal(memMap.learning_style, "ai tutoring");

  const socialRow = (await db.query("SELECT display_name, institution, academic_level FROM fc_social.profiles WHERE firebase_uid = 'stu-live'")).rows[0];
  assert.equal(socialRow.display_name, "Chidi");
  assert.equal(socialRow.institution, "University of Lagos");
  assert.equal(socialRow.academic_level, "300 Level");

  // 4. Student can read platform-scoped course material with a course_id without a manual course_enrollments row,
  //    while institution-scoped material remains protected until an admin activates membership!
  const materialsRes = await fetch(`${base}/api/v1/materials`, { headers });
  assert.equal(materialsRes.status, 200);
  const materialsBody = await materialsRes.json();
  assert.deepEqual(materialsBody.data.map((m) => m.title), ["Platform Contract Casebook"]);

  // Confirming UNILAG membership unlocks the institution-scoped course material too
  await db.query("UPDATE institution_memberships SET membership_status = 'active' WHERE user_id = (SELECT id FROM app_users WHERE firebase_uid = 'stu-live')");
  const afterConfirm = await fetch(`${base}/api/v1/materials`, { headers });
  const afterBody = await afterConfirm.json();
  assert.deepEqual(
    afterBody.data.map((m) => m.title).sort(),
    ["Platform Contract Casebook", "UNILAG Restricted Course Notes"]
  );

  // Verify materialAccessSql directly matches the same rule
  const directTitles = (await db.query(
    `SELECT m.title FROM materials m JOIN app_users account ON account.firebase_uid = 'stu-live' WHERE ${materialAccessSql()} ORDER BY m.title`
  )).rows.map((r) => r.title);
  assert.deepEqual(directTitles, ["Platform Contract Casebook", "UNILAG Restricted Course Notes"]);

  // Verify website handler serves terms.html and privacy.html with 200
  const siteApp = express();
  siteApp.use(createWebsiteHandler());
  const siteServer = siteApp.listen(0, "127.0.0.1");
  await once(siteServer, "listening");
  t.after(() => new Promise((resolve) => siteServer.close(resolve)));
  const siteBase = `http://127.0.0.1:${siteServer.address().port}`;
  assert.equal((await fetch(`${siteBase}/terms.html`)).status, 200);
  assert.equal((await fetch(`${siteBase}/privacy.html`)).status, 200);
});

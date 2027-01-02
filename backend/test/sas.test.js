import assert from "node:assert/strict";
import { once } from "node:events";
import { readFileSync } from "node:fs";
import { after, before, beforeEach, test } from "node:test";
import express from "express";
import { PGlite } from "@electric-sql/pglite";
import { vector } from "@electric-sql/pglite-pgvector";
import { APPLY, EXPECTED_TABLES, runMigrations } from "../scripts/migrate.js";
import { createSasRouter } from "../src/routes/sas.js";
import { createStudentProfileRouter } from "../src/routes/studentProfile.js";
import {
  extendPremium, grantPremium, premiumCounts, premiumHistory, premiumState, revokePremium
} from "../src/services/sas/premium.js";
import { listInstitutions, updateInstitution } from "../src/services/sas/institutions.js";
import { normaliseUsername, validateOrigin, validatePhone, validateUsername } from "../src/services/sas/students.js";
import { getAllowance } from "../src/services/ai/quota.js";
import { materialAccessSql } from "../src/services/materialAccess.js";
import { INSTALLATION_POLICY } from "../src/services/studentAccounts.js";

const INSTALL = "a".repeat(43);
let db;
let pool;

before(async () => {
  // Full real schema including the SAS migrations 019 and 020. PGlite gives
  // PostgreSQL semantics without a network; migrations are the code under test.
  db = new PGlite({ extensions: { vector } });
  await db.exec("CREATE TABLE material_chunks (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), content text NOT NULL DEFAULT '');");
  let tail = Promise.resolve();
  async function acquire() {
    let release;
    const previous = tail;
    tail = new Promise(resolve => { release = resolve; });
    await previous;
    return release;
  }
  const query = (text, values) => (values?.length ? db.query(text, values) : db.exec(text).then(res => res.at(-1) || { rows: [] }));
  pool = {
    async query(text, values) { const release = await acquire(); try { return await query(text, values); } finally { release(); } },
    async connect() { const release = await acquire(); return { query, release }; }
  };
  const migrated = await runMigrations({ pool, files: APPLY, expectedTables: EXPECTED_TABLES });
  assert.deepEqual(migrated.missing, []);
  assert.ok(EXPECTED_TABLES.includes("student_account_installations"), "001_student_profiles.sql is included in APPLY and EXPECTED_TABLES");
});
after(async () => { await db?.close(); });

beforeEach(async () => {
  await db.exec(`
    TRUNCATE app_users, institution_memberships, user_roles, ai_user_limits, premium_admin_actions,
             sas_audit_logs, student_account_installations, ai_usage, universities, institution_sources
    CASCADE`);
  // Restore the seeded starter directory that the TRUNCATE removed by running
  // the idempotent seed file directly (schema_migrations already recorded it).
  await db.exec(readFileSync(new URL("../migrations/020_seed_institutions.sql", import.meta.url), "utf8"));
  await db.exec(`
    INSERT INTO app_users (firebase_uid, email, full_name) VALUES
      ('super-1', 'super@fire.invalid', 'Super Admin'),
      ('inst-1', 'inst@fire.invalid', 'Institution Admin'),
      ('stu-1', 's1@fire.invalid', 'Student One'),
      ('stu-2', 's2@fire.invalid', 'Student Two')`);
  await db.exec(`
    INSERT INTO user_roles (user_id, role_id, university_id, assigned_by)
    SELECT u.id, r.id, w.id, (SELECT id FROM app_users WHERE firebase_uid = 'super-1')
      FROM app_users u, roles r, universities w
     WHERE u.firebase_uid = 'inst-1' AND r.name = 'institution_admin' AND w.slug = 'university-of-lagos'`);
  await db.exec(`
    INSERT INTO institution_memberships (user_id, university_id, academic_level)
    SELECT u.id, w.id, '300 Level' FROM app_users u, universities w
     WHERE u.firebase_uid = 'stu-1' AND w.slug = 'university-of-lagos'`);
  await db.exec(`
    INSERT INTO institution_memberships (user_id, university_id, academic_level)
    SELECT u.id, w.id, '100 Level' FROM app_users u, universities w
     WHERE u.firebase_uid = 'stu-2' AND w.slug = 'university-of-nigeria-nsukka'`);
});

const USERS = {
  super: { uid: "super-1", email: "super@fire.invalid", admin: true },
  inst: { uid: "inst-1", email: "inst@fire.invalid", admin: false },
  "stu-1": { uid: "stu-1", email: "s1@fire.invalid", admin: false },
  "stu-2": { uid: "stu-2", email: "s2@fire.invalid", admin: false }
};

async function serve(t, { authTime, firebaseAuth } = {}) {
  const app = express();
  app.use(express.json({ limit: "1mb" }));
  const verifyToken = (req, res, next) => {
    const key = req.get("Authorization")?.replace("Bearer ", "");
    if (!USERS[key]) return res.status(401).json({ error: "Synthetic authentication required." });
    req.user = { ...USERS[key], authTime: authTime ?? Math.floor(Date.now() / 1000) };
    next();
  };
  app.use("/sas", createSasRouter({
    poolProvider: () => pool, verifyToken, configured: () => true, mailEnv: () => ({}),
    firebaseAuthProvider: firebaseAuth ? () => firebaseAuth : () => { throw new Error("Firebase Admin not configured in test"); }
  }));
  app.use("/profile", createStudentProfileRouter({
    poolProvider: () => pool, verifyToken, configured: () => true,
    enabled: () => true, identityProvider: async uid => ({ uid, email: USERS[uid].email, name: "Google Name", emailVerified: true })
  }));
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise(resolve => server.close(resolve)));
  return async (path, { method = "GET", user = "super", body, installation = INSTALL } = {}) => {
    const response = await fetch(`http://127.0.0.1:${server.address().port}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${user}`,
        ...(installation ? { "X-Fire-Counsel-Installation": installation } : {}),
        ...(body ? { "Content-Type": "application/json" } : {})
      },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    const text = await response.text();
    return { status: response.status, body: response.headers.get("content-type")?.startsWith("text/csv") ? text : JSON.parse(text) };
  };
}

test("migrations 019 and 020 seed roles, permissions, settings and a real, sourced starter directory", async () => {
  const roles = await db.query("SELECT name FROM roles ORDER BY name");
  assert.deepEqual(roles.rows.map(r => r.name), ["institution_admin", "student", "super_admin"]);
  const permissions = await db.query("SELECT permission_key FROM permissions WHERE permission_key LIKE 'sas.%' ORDER BY permission_key");
  assert.equal(permissions.rows.length, 9);
  const instPerms = await db.query(
    `SELECT p.permission_key FROM role_permissions rp JOIN roles r ON r.id = rp.role_id
       JOIN permissions p ON p.id = rp.permission_id
      WHERE r.name = 'institution_admin' ORDER BY p.permission_key`);
  assert.deepEqual(instPerms.rows.map(r => r.permission_key), ["sas.view", "sas.view_analytics", "sas.view_students"]);
  const settings = await db.query("SELECT value FROM sas_settings WHERE key = 'registration_open'");
  assert.equal(settings.rows[0].value, "true");

  const count = await db.query("SELECT COUNT(*)::int AS n FROM universities");
  assert.equal(count.rows[0].n, 36);
  const sources = await db.query("SELECT COUNT(*)::int AS n FROM institution_sources");
  assert.equal(sources.rows[0].n, 37); // one listing source per institution + the UNILAG official page
  const unilag = await db.query("SELECT * FROM universities WHERE slug = 'university-of-lagos'");
  assert.equal(unilag.rows[0].law_programme_status, "confirmed");
  assert.equal(unilag.rows[0].law_faculty_url, "https://law.unilag.edu.ng/");
  assert.equal(unilag.rows[0].verification_status, "verified");
  const others = await db.query("SELECT COUNT(*)::int AS n FROM universities WHERE law_programme_status = 'confirmed' AND slug <> 'university-of-lagos'");
  assert.equal(others.rows[0].n, 0, "no law programme is marked confirmed without a source");
  const unsourced = await db.query(
    "SELECT COUNT(*)::int AS n FROM universities w WHERE NOT EXISTS (SELECT 1 FROM institution_sources s WHERE s.university_id = w.id)");
  assert.equal(unsourced.rows[0].n, 0);
});

test("SAS endpoints enforce permissions: a student sees nothing, an admin sees real aggregates", async t => {
  const request = await serve(t);
  const denied = await request("/sas/overview", { user: "stu-1" });
  assert.equal(denied.status, 403);
  const overview = await request("/sas/overview");
  assert.equal(overview.status, 200);
  assert.equal(overview.body.data.students.total, 4);
  assert.equal(overview.body.data.institutions.total, 36);
  assert.equal(overview.body.data.students.profile_completion_rate, 0);
  assert.equal(overview.body.data.registration_growth.length, 1, "one month of real registrations");
  assert.equal(overview.body.data.registration_growth[0].students, 4);
});

test("institution administrators are scoped to their own institution and cannot grant premium", async t => {
  const request = await serve(t);
  const students = await request("/sas/students", { user: "inst" });
  assert.equal(students.status, 200);
  assert.equal(students.body.data.total, 1);
  assert.equal(students.body.data.students[0].full_name, "Student One");
  const scopedDetail = await request("/sas/students/stu-2", { user: "inst" });
  assert.equal(scopedDetail.status, 404);
  const grant = await request("/sas/premium/grant", { method: "POST", user: "inst", body: { firebase_uid: "stu-1", duration_days: 30, reason: "promotion" } });
  assert.equal(grant.status, 403);
  const outside = await request("/sas/institutions", { user: "inst" });
  assert.equal(outside.status, 200, "the shared directory is readable");
});

test("institution administrators see premium history, requests and totals for their own students only", async t => {
  const request = await serve(t);
  const actor = { uid: "super-1", email: "super@fire.invalid", role: "super_admin" };
  for (const firebaseUid of ["stu-1", "stu-2"]) await grantPremium(pool, { firebaseUid, days: 30, reason: "support_resolution", note: `Private note about ${firebaseUid}`, actor });
  await db.query("UPDATE app_users SET lga_request = 'Requested by ' || firebase_uid WHERE firebase_uid LIKE 'stu-%'");

  const own = await request("/sas/premium/history?firebase_uid=stu-1", { user: "inst" });
  assert.equal(own.body.data[0].note, "Private note about stu-1");
  for (const uid of ["stu-2", "nobody", ""]) {
    const other = await request(`/sas/premium/history?firebase_uid=${uid}`, { user: "inst" });
    assert.deepEqual([other.status, other.body.code], [404, "NOT_FOUND"], uid);
  }
  const requests = await request("/sas/registrations/requests", { user: "inst" });
  assert.deepEqual(requests.body.data.map(row => row.firebase_uid), ["stu-1"]);
  const counts = { total_students: 1, free_students: 0, active_premium: 1, expired_premium: 0, admin_granted: 1, paid: 0 };
  assert.deepEqual((await request("/sas/premium/stats", { user: "inst" })).body.data, counts);
  assert.deepEqual((await request("/sas/overview", { user: "inst" })).body.data.premium, counts);

  // The platform administrator still sees everyone.
  assert.equal((await request("/sas/premium/history?firebase_uid=stu-2")).body.data.length, 1);
  assert.equal((await request("/sas/registrations/requests")).body.data.length, 2);
  assert.equal((await request("/sas/premium/stats")).body.data.total_students, 4);
});

test("the CSV exports hold every match, follow the filters and cannot run formulas", async t => {
  const request = await serve(t);
  await db.exec(`
    INSERT INTO app_users (firebase_uid, email, full_name) SELECT 'bulk-' || n, 'bulk' || n || '@fire.invalid', 'Bulk ' || n FROM generate_series(1, 130) n;
    UPDATE app_users SET full_name = '=HYPERLINK("https://evil.invalid","Click, me")' WHERE firebase_uid = 'bulk-1';
    UPDATE app_users SET full_name = '@SUM(1)' WHERE firebase_uid = 'bulk-2';
    INSERT INTO universities (name, slug) SELECT 'Extra University ' || n, 'extra-' || n FROM generate_series(1, 90) n;`);
  const all = (await request("/sas/students/export")).body.split("\n");
  assert.equal(all.length, 1 + 134);
  const row = email => all.find(line => line.includes(`,${email},`));
  assert.ok(row("bulk1@fire.invalid").startsWith(`"'=HYPERLINK(""https://evil.invalid"",""Click, me"")",`));
  assert.ok(row("bulk2@fire.invalid").startsWith("'@SUM(1),"));
  assert.match(row("s1@fire.invalid"), /,\d{4}-\d\d-\d\dT[\d:.]+Z$/, "dates sort in a spreadsheet");
  assert.equal((await request("/sas/institutions/export")).body.split("\n").length, 1 + 36 + 90);
  const filtered = (await request(`/sas/students/export?level=${encodeURIComponent("300 Level")}`)).body.split("\n");
  assert.deepEqual(filtered.slice(1).map(line => line.split(",")[0]), ["Student One"]);
  assert.equal((await request("/sas/students/export", { user: "inst" })).body.split("\n").length, 2);
  assert.equal((await request("/sas/students?limit=1000")).body.data.students.length, 100, "the list itself stays paged");
});

test("naming an institution opens nothing until an administrator confirms the membership", async t => {
  const request = await serve(t);
  const lagos = (await db.query("SELECT id FROM universities WHERE slug = 'university-of-lagos'")).rows[0].id;
  await db.query(`INSERT INTO materials (title, material_type, university_id, access_scope, approval_status, publication_status, uploaded_by)
                  SELECT 'Lagos only', 'lecture_note', $1, 'institution', 'approved', 'published', id FROM app_users WHERE firebase_uid = 'super-1'`, [lagos]);
  t.after(() => db.query("DELETE FROM materials"));
  const readable = async () => (await db.query(`SELECT m.title FROM materials m JOIN app_users account ON account.firebase_uid = 'stu-2' WHERE ${materialAccessSql()}`)).rows.map(row => row.title);
  const register = () => request("/profile/registration", { method: "POST", user: "stu-2", body: { institution_id: lagos, level: "200 Level" } });
  await request("/profile", { method: "POST", user: "stu-2", body: { installation_policy: INSTALLATION_POLICY } });

  const saved = await register();
  assert.equal(saved.status, 200);
  assert.equal(saved.body.data.institution_name, "University of Lagos", "the student still sees their own choice");
  assert.deepEqual(await readable(), []);

  const waiting = await request("/sas/registrations/memberships", { user: "inst" });
  assert.deepEqual(waiting.body.data.map(row => [row.firebase_uid, row.institution_name]), [["stu-2", "University of Lagos"]]);
  const decide = (status, user = "super", university_id = lagos) => request("/sas/students/stu-2/membership", { method: "POST", user, body: { university_id, status } });
  assert.equal((await decide("active", "stu-2")).status, 403, "a student cannot confirm themselves");
  assert.equal((await decide("active", "inst")).status, 403, "an institution administrator only reads");
  assert.equal((await decide("graduated")).status, 400);
  assert.equal((await decide("active", "super", "00000000-0000-4000-8000-000000000000")).status, 404);
  assert.deepEqual(await readable(), []);

  assert.equal((await decide("active")).status, 200);
  assert.deepEqual(await readable(), ["Lagos only"]);
  assert.deepEqual((await request("/sas/registrations/memberships")).body.data, []);

  // Refusing sticks: registering again must not reopen it.
  assert.equal((await decide("suspended")).status, 200);
  await register();
  assert.deepEqual(await readable(), []);
  const log = await db.query("SELECT action, entity_id FROM sas_audit_logs WHERE action LIKE 'membership%' ORDER BY created_at");
  assert.deepEqual(log.rows, [{ action: "membership_confirmed", entity_id: "stu-2" }, { action: "membership_refused", entity_id: "stu-2" }]);
});

test("an administrator edits a student's record; an empty value is refused, not reported as saved", async t => {
  const request = await serve(t);
  const patch = (body, user = "super", uid = "stu-1") => request(`/sas/students/${uid}`, { method: "PATCH", user, body });
  const geo = await request("/sas/geo");
  assert.equal(geo.body.data.states.length, 37);
  assert.ok(geo.body.data.states.find(entry => entry.state === "Delta").lgas.includes("Warri South"));
  assert.ok(geo.body.data.levels.includes("300 Level"));
  assert.equal((await request("/sas/geo", { user: "stu-1" })).status, 403);
  assert.equal((await patch({ full_name: "Mine" }, "inst")).status, 403, "an institution administrator only reads");

  for (const body of [{ full_name: " " }, { full_name: "x".repeat(121) }, { phone_number: "" }, { level: "" },
    { state_of_origin: "", local_government_area: "", lga_request: "" }]) {
    assert.equal((await patch(body)).status, 400, JSON.stringify(body));
  }
  assert.equal((await db.query("SELECT full_name FROM app_users WHERE firebase_uid = 'stu-1'")).rows[0].full_name, "Student One");
  assert.equal((await db.query("SELECT 1 FROM sas_audit_logs")).rows.length, 0, "a refused edit is not logged as an edit");

  // The level goes to the profile and the latest institution, not to earlier ones.
  await db.exec(`INSERT INTO institution_memberships (user_id, university_id, academic_level, joined_at)
    SELECT u.id, w.id, '100 Level', NOW() - INTERVAL '2 years' FROM app_users u, universities w
     WHERE u.firebase_uid = 'stu-1' AND w.slug = 'university-of-nigeria-nsukka'`);
  const saved = await patch({ level: "400 Level" });
  assert.deepEqual(saved.body.data.memberships.map(row => row.academic_level), ["400 Level", "100 Level"]);
  assert.equal((await db.query("SELECT academic_level FROM app_users WHERE firebase_uid = 'stu-1'")).rows[0].academic_level, "400 Level");

  // Without an institution the profile alone keeps it, and the directory finds it there.
  await db.exec("INSERT INTO app_users (firebase_uid, email, full_name) VALUES ('stu-3', 's3@fire.invalid', 'Student Three')");
  assert.equal((await patch({ level: "500 Level" }, "super", "stu-3")).body.data.student.academic_level, "500 Level");
  const found = await request(`/sas/students?level=${encodeURIComponent("500 Level")}`);
  assert.deepEqual(found.body.data.students.map(row => [row.full_name, row.academic_level]), [["Student Three", "500 Level"]]);
  assert.equal(found.body.data.total, 1);
  const log = await db.query("SELECT action, entity_id FROM sas_audit_logs ORDER BY created_at");
  assert.deepEqual(log.rows, ["stu-1", "stu-3"].map(entity_id => ({ action: "student_profile_edited", entity_id })));
});

test("an administrator resets a student's browser metadata: only that row goes, and the reason is kept", async t => {
  const request = await serve(t);
  const reset = (body, { user = "super", uid = "stu-1" } = {}) => request(`/sas/students/${uid}/browser-reset`, { method: "POST", user, body });
  const register = (user, installation) => request("/profile", { method: "POST", user, installation, body: { installation_policy: "cloud-account-v1" } });
  const NEW_PHONE = "B".repeat(42) + "A";
  const reason = "Called the phone number on the record";

  assert.equal((await register("stu-1")).status, 201);
  assert.equal((await register("stu-2")).status, 201);
  const name = await request("/sas/students/stu-1", { method: "PATCH", body: { full_name: "Ada Obi" } });
  assert.ok(name.body.data.browser.bound_at);
  assert.deepEqual(Object.keys(name.body.data.browser).sort(), ["bound_at", "last_seen_at"], "neither the hash nor the address is shown");
  // Cloud accounts are not bound to a browser: the new phone just works.
  const moved = await register("stu-1", NEW_PHONE);
  assert.equal(moved.status, 200);
  assert.equal(moved.body.data.full_name, "Ada Obi", "an edited name survives");

  for (const body of [undefined, {}, { reason: "  " }, { reason: "ok" }, { reason: "x".repeat(501) }]) {
    assert.equal((await reset(body)).status, 400, JSON.stringify(body)?.slice(0, 40));
  }
  for (const user of ["inst", "stu-1"]) assert.equal((await reset({ reason }, { user })).status, 403, user);
  assert.equal((await reset({ reason }, { uid: "nobody" })).status, 404);
  const bindings = async () => (await db.query(`SELECT u.firebase_uid FROM student_account_installations b JOIN app_users u ON u.id = b.user_id ORDER BY 1`)).rows.map(row => row.firebase_uid);
  assert.deepEqual(await bindings(), ["stu-1", "stu-2"], "a refused reset changes nothing");

  const done = await reset({ reason: ` ${reason} ` });
  assert.equal(done.status, 200);
  assert.equal(done.body.data.browser, null);
  assert.deepEqual(await bindings(), ["stu-2"]);
  // Idempotent: clearing already-cleared metadata is fine, and the account
  // keeps working from every browser (it is stored in Neon, not the browser).
  assert.equal((await reset({ reason })).status, 200);
  const log = await db.query("SELECT actor_uid, entity_type, entity_id, reason FROM sas_audit_logs WHERE action = 'student_browser_reset' ORDER BY created_at");
  assert.deepEqual(log.rows.map(row => row.entity_id), ["stu-1", "stu-1"]);
  assert.equal(log.rows[0].reason, reason);
  assert.equal((await register("stu-1", NEW_PHONE)).status, 201);
  assert.equal((await register("stu-1")).status, 200, "the old phone also keeps working");
  assert.equal((await request("/sas/students/stu-1")).body.data.memberships[0].academic_level, "300 Level");
});

test("without migration 001 a student's record still opens, and a metadata reset is a no-op", async t => {
  const request = await serve(t);
  await db.exec("ALTER TABLE student_account_installations RENAME TO set_aside");
  t.after(() => db.exec("ALTER TABLE set_aside RENAME TO student_account_installations"));
  assert.equal((await request("/sas/students/stu-1")).body.data.browser, null);
  const reset = await request("/sas/students/stu-1/browser-reset", { method: "POST", body: { reason: "Called the student" } });
  assert.equal(reset.status, 200);
  assert.equal(reset.body.data.browser, null);
});

function fakeFirebaseAuth(users) {
  return {
    users, deleted: [], revoked: [],
    async getUser(uid) {
      const user = users[uid];
      if (!user) throw Object.assign(new Error("No such user"), { code: "auth/user-not-found" });
      return user;
    },
    async generatePasswordResetLink(email) { return `https://reset.example.invalid/${encodeURIComponent(email)}`; },
    async revokeRefreshTokens(uid) { this.revoked.push(uid); },
    async deleteUser(uid) { this.deleted.push(uid); delete users[uid]; }
  };
}

test("an administrator sends a password reset to a password student, and Google-only students are explained", async t => {
  const auth = fakeFirebaseAuth({
    "stu-1": { uid: "stu-1", email: "s1@fire.invalid", providerData: [{ providerId: "password" }] },
    "stu-2": { uid: "stu-2", email: "s2@fire.invalid", providerData: [{ providerId: "google.com" }] }
  });
  const request = await serve(t, { firebaseAuth: auth });
  const reset = (uid, body, user = "super") => request(`/sas/students/${uid}/password-reset`, { method: "POST", user, body });
  const reason = "Called the phone number on the record";

  assert.equal((await reset("stu-1", { reason: "ok" })).status, 400);
  assert.equal((await reset("stu-1", { reason }, "inst")).status, 403);
  const sent = await reset("stu-1", { reason });
  assert.equal(sent.status, 200);
  assert.equal(sent.body.data.email, "s1@fire.invalid");
  assert.equal(sent.body.data.delivered, false, "no mail transport in tests, so the link is handed to the admin");
  assert.match(sent.body.data.reset_link, /reset\.example\.invalid/);
  const googleOnly = await reset("stu-2", { reason });
  assert.deepEqual([googleOnly.status, googleOnly.body.code], [409, "GOOGLE_ONLY_ACCOUNT"]);
  const log = await db.query("SELECT action, entity_id, reason FROM sas_audit_logs WHERE action = 'student_password_reset'");
  assert.deepEqual(log.rows, [{ action: "student_password_reset", entity_id: "stu-1", reason }]);
});

test("an administrator wipes a student account so they can sign up fresh, with email confirmation", async t => {
  const auth = fakeFirebaseAuth({
    "stu-1": { uid: "stu-1", email: "s1@fire.invalid", providerData: [{ providerId: "google.com" }] }
  });
  const request = await serve(t, { firebaseAuth: auth });
  await request("/profile", { method: "POST", user: "stu-1", body: { installation_policy: "cloud-account-v1" } });
  const wipe = (uid, body, user = "super") => request(`/sas/students/${uid}`, { method: "DELETE", user, body });
  const reason = "Student asked for a fresh start after a clash";

  assert.equal((await wipe("stu-1", { reason, confirm_email: "wrong@fire.invalid" })).status, 400);
  assert.equal((await wipe("stu-1", { reason: "ok", confirm_email: "s1@fire.invalid" })).status, 400);
  assert.equal((await wipe("stu-1", { reason, confirm_email: "s1@fire.invalid" }, "inst")).status, 403);
  assert.equal((await wipe("super-1", { reason, confirm_email: "super@fire.invalid" })).body.code, "CANNOT_DELETE_SELF");

  const done = await wipe("stu-1", { reason, confirm_email: " S1@fire.invalid " });
  assert.equal(done.status, 200);
  assert.equal(done.body.data.firebase_deleted, true);
  assert.deepEqual(auth.deleted, ["stu-1"]);
  assert.equal((await db.query("SELECT COUNT(*) AS n FROM app_users WHERE firebase_uid = 'stu-1'")).rows[0].n, 0);
  assert.equal((await db.query("SELECT COUNT(*) AS n FROM institution_memberships m JOIN app_users u ON u.id = m.user_id WHERE u.firebase_uid = 'stu-1'")).rows[0].n, 0);
  assert.equal((await request("/sas/students/stu-1")).status, 404);
  const log = await db.query("SELECT action, entity_id, reason FROM sas_audit_logs WHERE action = 'student_deleted'");
  assert.deepEqual(log.rows, [{ action: "student_deleted", entity_id: "stu-1", reason }]);

  // A fresh sign-up works immediately afterwards.
  const fresh = await request("/profile", { method: "POST", user: "stu-1", body: { installation_policy: "cloud-account-v1" } });
  assert.equal(fresh.status, 201);
  assert.equal((await db.query("SELECT COUNT(*) AS n FROM app_users WHERE firebase_uid = 'stu-1'")).rows[0].n, 1);
});

test("premium grant, extend and revoke record reasons, expiry and append-only history", async () => {
  const actor = { uid: "super-1", email: "super@fire.invalid", role: "super_admin" };
  const granted = await grantPremium(pool, { firebaseUid: "stu-1", days: 30, reason: "promotion", note: "Welcome", actor });
  assert.equal(granted.plan, "premium");
  const until = new Date(granted.until).getTime();
  assert.ok(Math.abs(until - (Date.now() + 30 * 86400e3)) < 60e3, "30-day grant expires in ~30 days");

  const state = premiumState((await db.query("SELECT premium, premium_until FROM ai_user_limits WHERE firebase_uid = 'stu-1'")).rows[0]);
  assert.equal(state.plan, "premium");
  const allowance = await getAllowance(pool, "stu-1", { env: {} });
  assert.equal(allowance.premium, true);

  const extended = await extendPremium(pool, { firebaseUid: "stu-1", days: 30, reason: "other", actor });
  assert.ok(new Date(extended.until).getTime() >= until + 29 * 86400e3, "extension adds to the current expiry, not to today");

  const revoked = await revokePremium(pool, { firebaseUid: "stu-1", action: "revoke", reason: "correction", note: "Granted in error", actor });
  assert.equal(revoked.action, "revoke");
  const after = premiumState((await db.query("SELECT premium, premium_until FROM ai_user_limits WHERE firebase_uid = 'stu-1'")).rows[0]);
  assert.equal(after.plan, "free");

  const history = await premiumHistory(pool, "stu-1");
  assert.equal(history.length, 3);
  assert.deepEqual(history.map(a => a.action), ["revoke", "extend", "grant"]);
  assert.equal(history[2].reason, "promotion");

  // A premium row whose expiry has passed is not active, and the UI-facing
  // allowance agrees, expiry is enforced at the source of truth.
  await db.query(
    `INSERT INTO ai_user_limits (firebase_uid, premium, premium_until, premium_source) VALUES ('stu-2', true, NOW() - INTERVAL '1 day', 'legacy')
     ON CONFLICT (firebase_uid) DO UPDATE SET premium = true, premium_until = NOW() - INTERVAL '1 day', premium_source = 'legacy'`);
  const expired = await getAllowance(pool, "stu-2", { env: {} });
  assert.equal(expired.premium, false);
  const counts = await premiumCounts(pool);
  assert.equal(counts.active_premium, 0);
  assert.equal(counts.expired_premium, 1);
});

test("premium paid for outside the platform cannot be revoked as if it were admin-granted", async () => {
  await db.query(
    "INSERT INTO ai_user_limits (firebase_uid, premium, premium_until, premium_source) VALUES ('stu-2', true, NOW() + INTERVAL '30 days', 'payment')");
  await assert.rejects(
    () => revokePremium(pool, { firebaseUid: "stu-2", action: "revoke", reason: "other", actor: { uid: "super-1", role: "super_admin" } }),
    error => error.status === 409 && error.code === "PAYMENT_ENTITLEMENT");
});

test("registration writes the six fields and the membership in one transaction, and enforces username rules", async t => {
  const request = await serve(t);
  await request("/profile", { method: "POST", user: "stu-1", body: { installation_policy: INSTALLATION_POLICY } });
  const registration = await request("/profile/registration", {
    method: "POST", user: "stu-1",
    body: {
      username: "Student.One", phone_number: "08031234567",
      state_of_origin: "Enugu", local_government_area: "Enugu North",
      institution_id: (await db.query("SELECT id FROM universities WHERE slug = 'university-of-lagos'")).rows[0].id,
      level: "300 Level",
      full_name: "Student One", faculty: "Faculty of Law", department: "Department of Law",
      programme: "LL.B", academic_session: "2026/2027",
      learning_purpose: "all", preferred_learning_mode: "all", terms_accepted: true
    }
  });
  assert.equal(registration.status, 200);
  assert.equal(registration.body.data.completed, true);
  assert.deepEqual(registration.body.data.missing, []);
  assert.equal(registration.body.data.username, "Student.One");
  assert.equal(registration.body.data.phone_number, "+2348031234567", "Nigerian numbers normalise to E.164");
  const account = (await db.query("SELECT * FROM app_users WHERE firebase_uid = 'stu-1'")).rows[0];
  assert.equal(account.normalised_username, "STUDENT ONE");
  assert.equal(account.profile_completed, true);
  assert.match(account.fire_counsel_student_id, /^FC-\d{4}-[A-Z2-9]{8}$/, "completion issues a unique student ID");
  assert.ok(account.terms_consent_at, "the consent timestamp is recorded server-side");
  assert.equal(account.academic_session, "2026/2027");
  assert.equal(account.faculty, "Faculty of Law");
  const membership = (await db.query("SELECT academic_level FROM institution_memberships WHERE user_id = $1", [account.id])).rows[0];
  assert.equal(membership.academic_level, "300 Level");

  // The profile read now reports completion state without exposing internals.
  const profile = await request("/profile", { user: "stu-1" });
  assert.equal(profile.body.data.registration.completed, true);
  assert.equal(profile.body.data.registration.terms_accepted, true);
  assert.equal(profile.body.data.registration.fire_counsel_student_id, account.fire_counsel_student_id);
  assert.doesNotMatch(JSON.stringify(profile.body), /installation_hash|password|firebase_uid/);

  // Validation: reserved and taken usernames, bad states, LGAs, levels, phones.
  await request("/profile", { method: "POST", user: "stu-2", body: { installation_policy: INSTALLATION_POLICY } });
  const reserved = await request("/profile/registration", { method: "POST", user: "stu-2", body: { username: "admin" } });
  assert.equal(reserved.status, 400);
  const taken = await request("/profile/registration", { method: "POST", user: "stu-2", body: { username: "student_one" } });
  assert.equal(taken.status, 409);
  const badState = await request("/profile/registration", { method: "POST", user: "stu-2", body: { state_of_origin: "Atlantis" } });
  assert.equal(badState.status, 400);
  const badLevel = await request("/profile/registration", {
    method: "POST", user: "stu-2",
    body: { state_of_origin: "Lagos", local_government_area: "Ikeja", level: "101 Level" }
  });
  assert.equal(badLevel.status, 400);
  const badPhone = await request("/profile/registration", { method: "POST", user: "stu-2", body: { phone_number: "call me" } });
  assert.equal(badPhone.status, 400);
  const badField = await request("/profile/registration", { method: "POST", user: "stu-2", body: { account_status: "active" } });
  assert.equal(badField.status, 400, "no other field may ride along the registration endpoint");

  // The "Other / Not listed" routes are captured as reviewable requests.
  const otherLga = await request("/profile/registration", {
    method: "POST", user: "stu-2",
    body: {
      username: "Student.Two", phone_number: "+2348031234568",
      state_of_origin: "Abia", local_government_area: "Other / Not listed",
      lga_request: "A new LGA carved out recently", institution_request: "Atlantic Coast University", level: "100 Level",
      full_name: "Student Two", faculty: "Faculty of Law", department: "Public Law",
      programme: "LL.B", academic_session: "2025/2026",
      learning_purpose: "exam_preparation", preferred_learning_mode: "practice_exams", terms_accepted: true
    }
  });
  assert.equal(otherLga.status, 200);
  assert.equal(otherLga.body.data.completed, true);
  const flagged = (await db.query("SELECT institution_request, lga_request FROM app_users WHERE firebase_uid = 'stu-2'")).rows[0];
  assert.equal(flagged.institution_request, "Atlantic Coast University");
  assert.equal(flagged.lga_request, "A new LGA carved out recently");
});

test("institutions can be created, reviewed and edited with source-backed verification", async t => {
  const request = await serve(t);
  const created = await request("/sas/institutions", {
    method: "POST",
    body: {
      official_name: "University of Testing Sciences", city: "Enugu",
      state: "Enugu", ownership: "state", institution_type: "university",
      website_url: "https://example.invalid/uni"
    }
  });
  assert.equal(created.status, 201);
  assert.equal(created.body.data.verification_status, "pending");
  const duplicate = await request("/sas/institutions", {
    method: "POST", body: { official_name: "University of Testing Sciences", state: "Enugu", ownership: "state" }
  });
  assert.equal(duplicate.status, 409);
  const approved = await request(`/sas/institutions/${created.body.data.id}/review`, { method: "POST", body: { decision: "verified" } });
  assert.equal(approved.status, 200);
  assert.equal(approved.body.data.verification_status, "verified");
  const audit = await db.query("SELECT action, entity_type FROM sas_audit_logs ORDER BY created_at");
  assert.deepEqual(audit.rows.map(r => r.action), ["institution_created", "institution_approved"]);
  const changed = await updateInstitution(pool, created.body.data.id, { official_name: "University of Testing Sciences", city: "Nsukka", ownership: "state", institution_type: "university" }, { uid: "super-1", role: "super_admin" });
  assert.deepEqual(changed.changed_fields, ["city"]);
  const listed = await listInstitutions(pool, { q: "Testing", state: "Enugu" });
  assert.equal(listed.total, 1);
});

test("student registration validation helpers match the form rules", () => {
  assert.equal(normaliseUsername("John.Doe"), "JOHN DOE");
  assert.equal(validatePhone("0803 123 4567"), "+2348031234567");
  assert.equal(validatePhone("+44 7700 900123"), "+447700900123");
  assert.throws(() => validateUsername("ad"), error => error.status === 400);
  assert.throws(() => validateUsername("admin"), error => error.code === "USERNAME_RESERVED");
  assert.throws(() => validateOrigin({ state_of_origin: "Enugu", local_government_area: "Fake LGA" }), error => error.status === 400);
  const other = validateOrigin({ state_of_origin: "Enugu", local_government_area: "Other / Not listed", lga_request: "New LGA" });
  assert.equal(other.lga_request, "New LGA");
  assert.equal(other.local_government_area, null);
});

test("profile completion resumes from partial saves, validates every new field, and survives duplicate submits", async t => {
  const request = await serve(t);
  await request("/profile", { method: "POST", user: "stu-2", body: { installation_policy: INSTALLATION_POLICY } });

  // A partial draft saves and stays incomplete, so registration resumes later.
  const draft = await request("/profile/registration", {
    method: "POST", user: "stu-2",
    body: { full_name: "Mmaka Hillary", phone_number: "08055501001", faculty: "Faculty of Law" }
  });
  assert.equal(draft.status, 200);
  assert.equal(draft.body.data.completed, false);
  assert.ok(draft.body.data.missing.includes("academic_session"));
  assert.equal(draft.body.data.faculty, "Faculty of Law");

  // Server-side validation of the completion fields, beside-field error codes.
  for (const body of [
    { gender: "Robot" },
    { academic_session: "2026/2028" },
    { learning_purpose: "cheating" },
    { preferred_learning_mode: "telepathy" },
    { state_of_residence: "Atlantis" },
    { terms_accepted: false },
    { preferred_name: "x".repeat(121) }
  ]) {
    const bad = await request("/profile/registration", { method: "POST", user: "stu-2", body });
    assert.equal(bad.status, 400, JSON.stringify(body));
  }

  // Failed attempts never mark the profile complete or issue a student ID.
  const mid = await request("/profile", { user: "stu-2" });
  assert.equal(mid.body.data.registration.completed, false);
  assert.equal(mid.body.data.registration.fire_counsel_student_id, null);

  // Everything except consent: still incomplete.
  const almost = await request("/profile/registration", {
    method: "POST", user: "stu-2",
    body: {
      phone_number: "08055501001", state_of_origin: "Enugu", local_government_area: "Nsukka",
      institution_request: "Atlantic Coast University", level: "200 Level",
      faculty: "Faculty of Law", department: "Department of Law", programme: "LL.B",
      academic_session: "2026/2027", learning_purpose: "academic_study",
      preferred_learning_mode: "ai_tutoring"
    }
  });
  assert.equal(almost.status, 200);
  assert.deepEqual(almost.body.data.missing, ["terms_consent"]);

  // Consent completes the profile and issues one student ID; a duplicate
  // submission changes nothing and never creates a second profile row.
  const done = await request("/profile/registration", {
    method: "POST", user: "stu-2", body: { terms_accepted: true }
  });
  assert.equal(done.status, 200);
  assert.equal(done.body.data.completed, true);
  const studentId = done.body.data.fire_counsel_student_id;
  assert.match(studentId, /^FC-\d{4}-[A-Z2-9]{8}$/);

  const again = await request("/profile/registration", {
    method: "POST", user: "stu-2", body: { terms_accepted: true, phone_number: "08055501001" }
  });
  assert.equal(again.status, 200);
  assert.equal(again.body.data.fire_counsel_student_id, studentId);
  const rows = await db.query("SELECT count(*)::int AS n FROM app_users WHERE firebase_uid = 'stu-2'");
  assert.equal(rows.rows[0].n, 1, "no duplicate profile row");
});

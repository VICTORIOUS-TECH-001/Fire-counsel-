// A student edits their own profile — on the dashboard Student Profile card and
// on the Fire Counsel Social "My profile" page — and the edit is still there
// after the reload.
//
// Each of these failed in production:
//   * an empty Faculty box sent "" for a column that accepts 1..120 characters,
//     and the whole save died with a database check violation;
//   * a renamed student kept showing an older preferred name, so it looked as if
//     the name box ignored every edit;
//   * a new academic level or institution was routed through the browser-
//     installation-bound registration endpoint, which refuses a student who is
//     on a different phone or browser;
//   * skills, interests, achievements, website, faculty, role label and the
//     privacy switches were never stored, so the social profile reset to
//     "Nothing added yet" on the next load;
//   * the photo upload depended on a third-party host reachable from the phone.
import assert from "node:assert/strict";
import { once } from "node:events";
import { readFileSync } from "node:fs";
import { after, before, test } from "node:test";
import express from "express";
import { PGlite } from "@electric-sql/pglite";
import { createUnifiedStudentRouter } from "../src/routes/unifiedStudent.js";
import { createSocialRouter } from "../src/routes/social.js";
import { createStudentPhotoHandlers } from "../src/services/studentPhotos.js";

const users = {
  "student-1": { uid: "student-1", email: "hillary@law.example", name: "Hillary Google", admin: false }
};

let db;
let pool;
let server;
let base;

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
    "019_sas_administration.sql",
    "024_student_profile_completion.sql",
    "026_unified_student_social_workspace.sql",
    "028_student_profile_editing.sql"
  ]) {
    const sql = readFileSync(new URL(file, migDir), "utf8").replace(/CREATE EXTENSION IF NOT EXISTS vector;/gi, "");
    await db.exec(sql);
  }
  pool = {
    query: (text, values = []) => db.query(text, values),
    connect: async () => ({ query: (text, values = []) => db.query(text, values), release() {} })
  };
  await db.query("INSERT INTO universities (name, slug) VALUES ('University of Nigeria Enugu Campus', 'unec')");

  const app = express();
  app.use(express.json({ limit: "2mb" }));
  const verifyToken = (req, res, next) => {
    const key = req.get("Authorization")?.replace("Bearer ", "");
    if (!users[key]) return res.status(401).json({ error: "Unauthorized" });
    req.user = users[key];
    next();
  };
  const configured = () => true;
  const noopGate = (_req, _res, next) => next();
  const env = { DATABASE_URL: "postgres://mock" };
  app.use("/api/v1/student", createUnifiedStudentRouter({ env, poolProvider: () => pool, verifyToken, configured }));
  app.use("/api/v1/social", createSocialRouter({ env, poolProvider: () => pool, verifyToken, adminGate: noopGate, requestGate: noopGate, configured }));
  const photos = createStudentPhotoHandlers({ poolProvider: () => pool, configured });
  app.get("/media/avatar/:file", photos.avatar);

  server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
  await db?.close();
});

async function call(path, { method = "GET", body, raw, headers = {} } = {}) {
  const res = await fetch(`${base}${path}`, {
    method,
    headers: {
      Authorization: "Bearer student-1",
      ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
      ...(raw ? { "Content-Type": "image/jpeg" } : {}),
      ...headers
    },
    body: body !== undefined ? JSON.stringify(body) : raw
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}

/** A 1x1 JPEG, enough to prove the sniffing, the store and the reader. */
const TINY_JPEG = Buffer.from(
  "/9j/4AAQSkZJRgABAQEAYABgAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////2wBDAf//////////////////////////////////////////////////////////////////////////////////////wAARCAABAAEDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAb/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFAEBAAAAAAAAAAAAAAAAAAAAAP/EABQRAQAAAAAAAAAAAAAAAAAAAAD/2gAMAwEAAhEDEQA/AJQA/9k=",
  "base64"
);

test("the dashboard Profile card saves a rename even when the preferred name is older", async () => {
  await call("/api/v1/student/profile");
  await db.query("UPDATE app_users SET preferred_name = 'Old Preference' WHERE firebase_uid = 'student-1'");

  const before = await call("/api/v1/student/profile");
  assert.equal(before.body.data.user.fullName, "Old Preference");

  const saved = await call("/api/v1/student/profile", { method: "PATCH", body: { fullName: "Hillary Ovie" } });
  assert.equal(saved.status, 200);
  assert.equal(saved.body.data.user.fullName, "Hillary Ovie", "the typed name wins over the old preferred name");
  assert.equal(saved.body.data.profile.preferred_name, null, "the stale preferred name is cleared");

  const reloaded = await call("/api/v1/student/profile");
  assert.equal(reloaded.body.data.user.fullName, "Hillary Ovie", "the name survives the reload");
});

test("a save with an empty Faculty box succeeds and stores no empty string", async () => {
  const saved = await call("/api/v1/student/profile", {
    method: "PATCH",
    body: { fullName: "Hillary Ovie", faculty: "", phone: "08031234567", academicLevel: "200 Level" }
  });
  assert.equal(saved.status, 200, JSON.stringify(saved.body));
  assert.equal(saved.body.data.user.phone, "+2348031234567");
  const { rows } = await db.query("SELECT faculty FROM app_users WHERE firebase_uid = 'student-1'");
  assert.equal(rows[0].faculty, null, "an empty faculty is stored as NULL, not ''");
});

test("the level and the institution are saved without a browser-installation binding", async () => {
  const { rows: uni } = await db.query("SELECT id FROM universities WHERE slug = 'unec'");
  const saved = await call("/api/v1/student/profile", {
    method: "PATCH",
    body: { academicLevel: "300 Level", institutionId: uni[0].id }
  });
  assert.equal(saved.status, 200, JSON.stringify(saved.body));
  assert.equal(saved.body.data.user.academicLevel, "300 Level");
  assert.equal(saved.body.data.user.institution, "University of Nigeria Enugu Campus");
  assert.equal(saved.body.data.registration.institutionName, "University of Nigeria Enugu Campus");

  // A level on its own moves the membership too, so the card never re-shows the old one.
  const levelled = await call("/api/v1/student/profile", { method: "PATCH", body: { academicLevel: "400 Level" } });
  assert.equal(levelled.status, 200);
  assert.equal(levelled.body.data.user.academicLevel, "400 Level");

  const badLevel = await call("/api/v1/student/profile", { method: "PATCH", body: { academicLevel: "Year Three" } });
  assert.equal(badLevel.status, 400);
  assert.match(badLevel.body.error, /Level must be one of/);
});

test("state and LGA are validated and saved through the same profile save", async () => {
  const saved = await call("/api/v1/student/profile", {
    method: "PATCH",
    body: { stateOfOrigin: "Delta", localGovernmentArea: "Warri South" }
  });
  assert.equal(saved.status, 200, JSON.stringify(saved.body));
  assert.equal(saved.body.data.user.stateOfOrigin, "Delta");
  assert.equal(saved.body.data.user.localGovernmentArea, "Warri South");

  const rejected = await call("/api/v1/student/profile", {
    method: "PATCH",
    body: { stateOfOrigin: "Delta", localGovernmentArea: "Not An LGA" }
  });
  assert.equal(rejected.status, 400);
});

test("the social profile editor stores every field it shows", async () => {
  const saved = await call("/api/v1/social/profile", {
    method: "PATCH",
    body: {
      displayName: "Hillary Ovie",
      headline: "Law Student · Moot Oralist",
      bio: "200 level law student at UNEC. I teach legal research.",
      faculty: "Law",
      roleLabel: "Law Student",
      website: "hillary.dev",
      academicLevel: "200 Level",
      skills: ["Legal Research", "Moot Advocacy", " Legal Drafting ", ""],
      interests: ["Constitutional Law", "AI Governance"],
      achievements: ["Dean's List 2024/25", "Best Oralist, UNEC Moot"],
      privacy: { profileVisibility: "connections", allowMessagesFrom: "friends", showInstitution: false }
    }
  });
  assert.equal(saved.status, 200, JSON.stringify(saved.body));
  assert.deepEqual(saved.body.data.skills, ["Legal Research", "Moot Advocacy", "Legal Drafting"]);
  assert.deepEqual(saved.body.data.interests, ["Constitutional Law", "AI Governance"]);
  assert.deepEqual(saved.body.data.achievements, ["Dean's List 2024/25", "Best Oralist, UNEC Moot"]);
  assert.equal(saved.body.data.faculty, "Law");
  assert.equal(saved.body.data.roleLabel, "Law Student");
  assert.equal(saved.body.data.website, "hillary.dev");
  assert.equal(saved.body.data.privacy.profileVisibility, "connections");
  assert.equal(saved.body.data.privacy.allowMessagesFrom, "friends");
  assert.equal(saved.body.data.privacy.showInstitution, false);
  assert.ok(saved.body.data.createdAt, "the profile carries its joined date");

  // The reload is the real test: the profile comes back from the bootstrap.
  const boot = await call("/api/v1/social/bootstrap");
  const me = boot.body.data.me;
  assert.equal(me.displayName, "Hillary Ovie");
  assert.deepEqual(me.skills, ["Legal Research", "Moot Advocacy", "Legal Drafting"]);
  assert.deepEqual(me.achievements, ["Dean's List 2024/25", "Best Oralist, UNEC Moot"]);
  assert.equal(me.faculty, "Law");
  assert.equal(me.website, "hillary.dev");
  assert.equal(me.privacy.profileVisibility, "connections");

  // A partial save keeps what it does not mention.
  const partial = await call("/api/v1/social/profile", { method: "PATCH", body: { bio: "New bio only." } });
  assert.equal(partial.status, 200);
  assert.equal(partial.body.data.bio, "New bio only.");
  assert.deepEqual(partial.body.data.skills, ["Legal Research", "Moot Advocacy", "Legal Drafting"], "a partial save does not wipe skills");
  assert.equal(partial.body.data.website, "hillary.dev");
});

test("a social profile institution and level reach the student profile too", async () => {
  const saved = await call("/api/v1/social/profile", {
    method: "PATCH",
    body: { institution: "University of Nigeria Enugu Campus", academicLevel: "300 Level" }
  });
  assert.equal(saved.status, 200, JSON.stringify(saved.body));
  assert.equal(saved.body.data.institution, "University of Nigeria Enugu Campus");
  assert.equal(saved.body.data.academicLevel, "300 Level");

  const profile = await call("/api/v1/student/profile");
  assert.equal(profile.body.data.user.institution, "University of Nigeria Enugu Campus");
  assert.equal(profile.body.data.user.academicLevel, "300 Level");

  // An institution that is not in the directory is recorded as a request an
  // administrator confirms; the confirmed membership keeps showing meanwhile.
  const unknown = await call("/api/v1/social/profile", { method: "PATCH", body: { institution: "Somewhere Else Law School" } });
  assert.equal(unknown.status, 200, "an institution that is not listed is a request, not an error");
  const { rows } = await db.query("SELECT institution_request FROM app_users WHERE firebase_uid = 'student-1'");
  assert.equal(rows[0].institution_request, "Somewhere Else Law School");
  const after1 = await call("/api/v1/student/profile");
  assert.equal(after1.body.data.user.institution, "University of Nigeria Enugu Campus", "the confirmed membership is what the profile shows");
});

test("the photo is uploaded to this server and served back from /media/avatar", async () => {
  const uploaded = await call("/api/v1/student/photo", { method: "POST", raw: TINY_JPEG });
  assert.equal(uploaded.status, 201, JSON.stringify(uploaded.body));
  const url = uploaded.body.data.url;
  assert.match(url, /^\/media\/avatar\/[0-9a-f-]{36}\.jpg$/);
  assert.equal(uploaded.body.data.user.avatarUrl, url, "the profile carries the new photo");

  const image = await fetch(`${base}${url}`);
  assert.equal(image.status, 200);
  assert.equal(image.headers.get("content-type"), "image/jpeg");
  assert.deepEqual(Buffer.from(await image.arrayBuffer()), TINY_JPEG);

  // The same face on the social profile.
  const boot = await call("/api/v1/social/bootstrap");
  assert.equal(boot.body.data.me.avatarUrl, url);

  // A second upload replaces the first one; the old link stops working.
  const again = await call("/api/v1/student/photo", { method: "POST", raw: TINY_JPEG });
  assert.notEqual(again.body.data.url, url);
  assert.equal((await fetch(`${base}${url}`)).status, 404, "the replaced photo is no longer served");

  // Only real images get through.
  const notAnImage = await call("/api/v1/student/photo", { method: "POST", raw: Buffer.from("just text, not a photo") });
  assert.equal(notAnImage.status, 415);
});

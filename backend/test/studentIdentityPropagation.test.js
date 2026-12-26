// The student profile is ONE identity everywhere.
// - Until the student sets a name in Fire Counsel, their Google account is their
//   profile, and it keeps following Google (it is not frozen at first sign-in).
// - A profile the student (or an administrator) sets overrides Google, is saved in
//   Neon, and reaches every surface that needs a profile: the unified student
//   profile API, the workspace dashboard, Fire Counsel Social and the student
//   directory.
// - Editing the name from the social profile page writes the same student profile.
import assert from "node:assert/strict";
import { once } from "node:events";
import { readFileSync } from "node:fs";
import { after, before, test } from "node:test";
import express from "express";
import { PGlite } from "@electric-sql/pglite";
import { createUnifiedStudentRouter } from "../src/routes/unifiedStudent.js";
import { createStudentWorkspaceRouter } from "../src/routes/studentWorkspace.js";
import { createSocialRouter } from "../src/routes/social.js";
import { nameSourceOf, resolveStudentName } from "../src/services/studentIdentity.js";

const GOOGLE_NAME = "Ada Googlename";
const users = {
  "student-1": { uid: "student-1", email: "ada@law.example", name: GOOGLE_NAME, admin: false },
  "student-2": { uid: "student-2", email: "tunde@law.example", name: "Tunde Bello", admin: false }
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
    "016_learning_intelligence.sql",
    "019_sas_administration.sql",
    "024_student_profile_completion.sql",
    "026_unified_student_social_workspace.sql"
  ]) {
    const sql = readFileSync(new URL(file, migDir), "utf8").replace(/CREATE EXTENSION IF NOT EXISTS vector;/gi, "");
    await db.exec(sql);
  }
  pool = {
    query: (text, values = []) => db.query(text, values),
    connect: async () => ({ query: (text, values = []) => db.query(text, values), release() {} })
  };

  const app = express();
  app.use(express.json({ limit: "1mb" }));
  const verifyToken = (req, res, next) => {
    const key = req.get("Authorization")?.replace("Bearer ", "");
    if (!users[key]) return res.status(401).json({ error: "Unauthorized" });
    req.user = users[key];
    next();
  };
  const env = { DATABASE_URL: "postgres://mock", AI_API_KEY: "", AI_LEARNER_MEMORY: "true" };
  const configured = () => true;
  const noopGate = (_req, _res, next) => next();
  app.use("/api/v1/student", createUnifiedStudentRouter({ env, poolProvider: () => pool, verifyToken, configured }));
  app.use("/api/v1/workspace", createStudentWorkspaceRouter({ env, poolProvider: () => pool, verifyToken, configured }));
  app.use("/api/v1/social", createSocialRouter({ env, poolProvider: () => pool, verifyToken, adminGate: noopGate, requestGate: noopGate, configured }));
  server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  await new Promise((resolve) => server?.close(resolve));
  await db?.close();
});

async function call(path, { method = "GET", user = "student-1", body } = {}) {
  const res = await fetch(`${base}${path}`, {
    method,
    headers: {
      ...(user ? { Authorization: `Bearer ${user}` } : {}),
      ...(body !== undefined ? { "Content-Type": "application/json" } : {})
    },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}

const storedRow = async () => (await db.query(
  "SELECT full_name, preferred_name, avatar_url, workspace_profile FROM app_users WHERE firebase_uid = 'student-1'"
)).rows[0];
const socialRow = async () => (await db.query(
  "SELECT display_name, institution, academic_level, avatar_url FROM fc_social.profiles WHERE firebase_uid = 'student-1'"
)).rows[0];

test("name resolution: a profile the student set overrides Google, Google stands in otherwise", () => {
  assert.equal(resolveStudentName({ appUser: { full_name: "Hillary Mmaka", workspace_profile: { nameSource: "student" } }, googleName: "Some Google Name" }), "Hillary Mmaka");
  assert.equal(resolveStudentName({ appUser: { full_name: "Copied Google Name", workspace_profile: { nameSource: "google" } }, googleName: "Renamed On Google" }), "Renamed On Google");
  assert.equal(resolveStudentName({ appUser: { preferred_name: "Ada", full_name: "Ada Nwosu", workspace_profile: {} } }), "Ada");
  assert.equal(resolveStudentName({ appUser: null, googleName: "Only Google", email: "x@y.z" }), "Only Google");
  assert.equal(resolveStudentName({ appUser: null, googleName: "", email: "ada.nwosu@law.example" }), "ada.nwosu");
  assert.equal(nameSourceOf({ workspace_profile: { nameSource: "google" } }), "google");
  assert.equal(nameSourceOf({ workspace_profile: "{}" }), "student", "rows written before this rule keep their stored name");
});

test("an unset profile follows the Google account across the dashboard and social", async () => {
  const profile = await call("/api/v1/student/profile");
  assert.equal(profile.status, 200);
  assert.equal(profile.body.data.user.fullName, GOOGLE_NAME);

  const row = await storedRow();
  assert.equal(row.full_name, GOOGLE_NAME);
  assert.equal(nameSourceOf(row), "google", "copied from Google, not chosen by the student");

  const boot = await call("/api/v1/social/bootstrap");
  assert.equal(boot.status, 200);
  assert.equal(boot.body.data.me.displayName, GOOGLE_NAME);
  assert.equal((await socialRow()).display_name, GOOGLE_NAME);

  // The owner renames themselves on Google before ever editing Fire Counsel.
  users["student-1"].name = "Ada Renamed";
  const after = await call("/api/v1/student/profile");
  assert.equal(after.body.data.user.fullName, "Ada Renamed");
  assert.equal((await storedRow()).full_name, "Ada Renamed", "the Google profile is retained live, not frozen");
  const bootAfter = await call("/api/v1/social/bootstrap");
  assert.equal(bootAfter.body.data.me.displayName, "Ada Renamed", "socials follow the same identity");
  users["student-1"].name = GOOGLE_NAME;
});

test("a profile name set in the workspace overrides Google and reaches every surface", async () => {
  const patched = await call("/api/v1/student/profile", { method: "PATCH", body: { fullName: "Hillary Okafor", academicLevel: "200 Level" } });
  assert.equal(patched.status, 200);
  assert.equal(patched.body.data.user.fullName, "Hillary Okafor");

  const row = await storedRow();
  assert.equal(row.full_name, "Hillary Okafor", "saved in Neon");
  assert.equal(nameSourceOf(row), "student", "the student chose it, so Google no longer wins");
  assert.equal((await socialRow()).display_name, "Hillary Okafor", "Fire Counsel Social shows the same name");

  // A later Google rename must not undo the profile the student set.
  users["student-1"].name = "Someone Else On Google";
  const profile = await call("/api/v1/student/profile");
  assert.equal(profile.body.data.user.fullName, "Hillary Okafor");
  const boot = await call("/api/v1/social/bootstrap");
  assert.equal(boot.body.data.me.displayName, "Hillary Okafor");
  const directory = await call("/api/v1/workspace/students");
  assert.equal(directory.status, 200);
  const listed = directory.body.data.students.find((s) => s.id === "student-1");
  assert.equal(listed?.fullName, "Hillary Okafor", "the student directory shows the same profile");
  users["student-1"].name = GOOGLE_NAME;
});

test("a photo saved on the student profile reaches Fire Counsel Social too", async () => {
  const photo = "https://firebasestorage.googleapis.com/v0/b/fire-counsel-1a29f.appspot.com/o/users%2Fstudent-1%2Fprofile-photo.jpg?alt=media&token=abc";
  const saved = await call("/api/v1/student/profile", { method: "PATCH", body: { avatarUrl: photo } });
  assert.equal(saved.status, 200);
  assert.equal((await storedRow()).avatar_url, photo, "the photo is saved on the student profile");
  assert.equal((await socialRow()).avatar_url, photo, "the social profile shows the same photo");
  assert.equal(nameSourceOf(await storedRow()), "student", "a photo save does not hand the name back to Google");
});

test("editing the name on the social profile page updates the same student profile", async () => {
  const edited = await call("/api/v1/social/profile", { method: "PATCH", body: { displayName: "Ada Social Edit" } });
  assert.equal(edited.status, 200);
  assert.equal(edited.body.data.displayName, "Ada Social Edit");
  const row = await storedRow();
  assert.equal(row.full_name, "Ada Social Edit", "one profile: the edit is saved to app_users too");
  assert.equal(nameSourceOf(row), "student");
  const profile = await call("/api/v1/student/profile");
  assert.equal(profile.body.data.user.fullName, "Ada Social Edit", "the dashboard greeting reads the same name");
});

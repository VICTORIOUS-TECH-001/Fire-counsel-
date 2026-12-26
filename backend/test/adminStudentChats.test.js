// Administrators can read a student's chats only with the admin claim, a reason,
// and an audit record for each read.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import express from "express";
import { PGlite } from "@electric-sql/pglite";
import { createAdminStudentChatsRouter } from "../src/routes/adminStudentChats.js";

async function fixture(identity) {
  const db = new PGlite();
  await db.exec(await readFile(new URL("../migrations/002_ai_studio.sql", import.meta.url), "utf8"));
  await db.exec(`CREATE TABLE sas_audit_logs (id bigserial, actor_uid text, actor_email text, actor_role text,
    action text, entity_type text, entity_id text, reason text, metadata jsonb DEFAULT '{}'::jsonb);`);
  await db.query("INSERT INTO ai_conversations (id, firebase_uid, mode, title) VALUES ('33333333-3333-4333-8333-333333333333','student-1','chat','Contract help')");
  await db.query("INSERT INTO ai_messages (conversation_id, role, content) VALUES ('33333333-3333-4333-8333-333333333333','user','What is consideration?')");
  const app = express();
  app.use(express.json());
  app.use("/admin/student-chats", createAdminStudentChatsRouter({
    poolProvider: () => ({ query: (sql, params) => db.query(sql, params) }),
    configured: () => true,
    verifyToken: (req, res, next) => {
      if (!identity) return res.status(401).json({ error: "Authentication required." });
      req.user = identity; next();
    }
  }));
  const server = app.listen(0, "127.0.0.1");
  await new Promise(resolve => server.once("listening", resolve));
  const base = `http://127.0.0.1:${server.address().port}/admin/student-chats`;
  return { db, base, close: () => new Promise(resolve => server.close(resolve)) };
}

const ADMIN = { uid: "admin-1", email: "admin@example.test", admin: true };
const REASON = "Support ticket about a lost answer";

test("a non-administrator cannot read chats", async () => {
  const f = await fixture({ uid: "student-1", email: "s@example.test", admin: false });
  try {
    const r = await fetch(`${f.base}/student-1?reason=${encodeURIComponent(REASON)}`);
    assert.equal(r.status, 403);
  } finally { await f.close(); }
});

test("an administrator reads the chats and the read is audited", async () => {
  const f = await fixture(ADMIN);
  try {
    const r = await fetch(`${f.base}/student-1?reason=${encodeURIComponent(REASON)}`);
    assert.equal(r.status, 200);
    const body = await r.json();
    assert.equal(body.data.conversations[0].title, "Contract help");
    assert.equal(body.data.conversations[0].messages[0].content, "What is consideration?");
    const audit = (await f.db.query("SELECT action, actor_uid, entity_id, reason FROM sas_audit_logs")).rows;
    assert.equal(audit.length, 1);
    assert.deepEqual(audit[0], { action: "student_chats_read", actor_uid: "admin-1", entity_id: "student-1", reason: REASON });
  } finally { await f.close(); }
});

test("a read without a reason is refused and nothing is returned", async () => {
  const f = await fixture(ADMIN);
  try {
    const r = await fetch(`${f.base}/student-1`);
    assert.equal(r.status, 400);
    assert.equal((await r.json()).code, "REASON_REQUIRED");
    const audit = (await f.db.query("SELECT count(*)::int AS n FROM sas_audit_logs")).rows[0].n;
    assert.equal(audit, 0);
  } finally { await f.close(); }
});

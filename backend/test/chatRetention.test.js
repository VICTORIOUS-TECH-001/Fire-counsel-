// Student chats are deleted after the retention period; learner memory is kept.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { chatRetentionDays, purgeExpiredChats } from "../src/services/ai/retention.js";

async function fixture() {
  const db = new PGlite();
  await db.exec(await readFile(new URL("../migrations/002_ai_studio.sql", import.meta.url), "utf8"));
  await db.exec(`CREATE TABLE IF NOT EXISTS ai_learner_memory (firebase_uid text, key text, value text, PRIMARY KEY (firebase_uid, key));`);
  return db;
}

const DAY = 24 * 60 * 60 * 1000;

test("retention defaults to 30 days and stays within 1 to 365", () => {
  assert.equal(chatRetentionDays({}), 30);
  assert.equal(chatRetentionDays({ AI_CHAT_RETENTION_DAYS: "7" }), 7);
  assert.equal(chatRetentionDays({ AI_CHAT_RETENTION_DAYS: "0" }), 1);
  assert.equal(chatRetentionDays({ AI_CHAT_RETENTION_DAYS: "9999" }), 365);
  assert.equal(chatRetentionDays({ AI_CHAT_RETENTION_DAYS: "soon" }), 30);
});

test("conversations inactive for 30 days are deleted with their messages; recent ones stay", async () => {
  const db = await fixture();
  const now = new Date("2026-12-26T12:00:00Z");
  const old = new Date(now.getTime() - 31 * DAY).toISOString();
  const recent = new Date(now.getTime() - 2 * DAY).toISOString();
  await db.query("INSERT INTO ai_conversations (id, firebase_uid, mode, title, updated_at) VALUES ($1,'s1','chat','Old',$2), ($3,'s1','chat','Recent',$4)",
    ["11111111-1111-4111-8111-111111111111", old, "22222222-2222-4222-8222-222222222222", recent]);
  await db.query("INSERT INTO ai_messages (conversation_id, role, content) VALUES ($1,'user','old question'), ($2,'user','recent question')",
    ["11111111-1111-4111-8111-111111111111", "22222222-2222-4222-8222-222222222222"]);
  await db.query("INSERT INTO ai_learner_memory VALUES ('s1','preferred_name','Ada')");

  const removed = await purgeExpiredChats(db, { days: 30, now });
  assert.equal(removed, 1);
  const titles = (await db.query("SELECT title FROM ai_conversations")).rows.map(r => r.title);
  assert.deepEqual(titles, ["Recent"]);
  const messages = (await db.query("SELECT content FROM ai_messages")).rows.map(r => r.content);
  assert.deepEqual(messages, ["recent question"], "messages of the deleted chat are removed by cascade");
  const memory = (await db.query("SELECT value FROM ai_learner_memory")).rows;
  assert.equal(memory.length, 1, "learner memory is kept");
});

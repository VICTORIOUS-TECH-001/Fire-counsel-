import assert from "node:assert/strict";
import { once } from "node:events";
import { readFileSync } from "node:fs";
import { after, before, test } from "node:test";
import express from "express";
import { PGlite } from "@electric-sql/pglite";
import { createStudentWorkspaceRouter } from "../src/routes/studentWorkspace.js";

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
    "026_unified_student_social_workspace.sql"
  ]) {
    const sql = readFileSync(new URL(file, migDir), "utf8").replace(/CREATE EXTENSION IF NOT EXISTS vector;/gi, "");
    await db.exec(sql);
  }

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
    "student-1": { uid: "student-1", email: "ada@law.example", name: "Ada Nwosu", admin: false },
    "student-2": { uid: "student-2", email: "tunde@law.example", name: "Tunde Bello", admin: false },
    "student-3": { uid: "student-3", email: "chinwe@law.example", name: "Chinwe Okafor", admin: false }
  };
  const verifyToken = (req, res, next) => {
    const key = req.get("Authorization")?.replace("Bearer ", "");
    if (!users[key]) return res.status(401).json({ error: "Unauthorized" });
    req.user = users[key];
    next();
  };
  const env = { DATABASE_URL: "postgres://mock" };
  const configured = () => true;

  app.use("/api/v1/workspace", createStudentWorkspaceRouter({ env, poolProvider: () => pool, verifyToken, configured }));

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

test("Open/private reading groups: policy gates joining, owner controls invitations & join requests, and everything lands in Neon", async (t) => {
  const call = await startHarness(t);

  // --- 1. Open group: discoverable, anyone joins freely ---
  const openGroup = await call("/api/v1/workspace/groups", {
    method: "POST",
    body: { name: "Open Nigerian Law Circle", description: "Open IRAC drills", privacy: "discoverable", joinPolicy: "open" }
  });
  assert.equal(openGroup.status, 201);
  assert.equal(openGroup.body.data.privacy, "discoverable");
  assert.equal(openGroup.body.data.joinPolicy, "open");
  assert.equal(openGroup.body.data.myRole, "owner");
  assert.equal(openGroup.body.data.memberCount, 1);

  const joined = await call(`/api/v1/workspace/groups/${openGroup.body.data.id}/join`, { method: "POST", user: "student-2" });
  assert.equal(joined.status, 200);
  assert.equal(joined.body.data.joined, true);

  const openDetail = await call(`/api/v1/workspace/groups/${openGroup.body.data.id}`, { user: "student-2" });
  assert.equal(openDetail.body.data.myRole, "member");
  assert.equal(openDetail.body.data.group.memberCount, 2);
  assert.equal(openDetail.body.data.invitations.length, 0);
  assert.equal(openDetail.body.data.joinRequests.length, 0);

  // Invalid privacy/joinPolicy values fall back to safe private defaults and never persist garbage.
  const normalized = await call("/api/v1/workspace/groups", {
    method: "POST",
    body: { name: "Normalize Me", privacy: "banana", joinPolicy: "whatever" }
  });
  assert.equal(normalized.status, 201);
  assert.equal(normalized.body.data.privacy, "private");
  assert.equal(normalized.body.data.joinPolicy, "invitation_only");

  // --- 2. Request-policy group: join request flow with owner approval ---
  const requestGroup = await call("/api/v1/workspace/groups", {
    method: "POST",
    body: { name: "Private Moot Circle", description: "Approval required", privacy: "private", joinPolicy: "request" }
  });
  assert.equal(requestGroup.status, 201);
  assert.equal(requestGroup.body.data.joinPolicy, "request");

  const directJoin = await call(`/api/v1/workspace/groups/${requestGroup.body.data.id}/join`, { method: "POST", user: "student-2" });
  assert.equal(directJoin.status, 200);
  assert.equal(directJoin.body.data.requested, true);

  const duplicateRequest = await call(`/api/v1/workspace/groups/${requestGroup.body.data.id}/join-requests`, { method: "POST", user: "student-2", body: { message: "Again please" } });
  assert.equal(duplicateRequest.status, 200);
  assert.equal(duplicateRequest.body.data.requested, true);

  const detailAsOwner = await call(`/api/v1/workspace/groups/${requestGroup.body.data.id}`, { user: "student-1" });
  assert.equal(detailAsOwner.body.data.joinRequests.length, 1);
  assert.ok(Array.isArray(detailAsOwner.body.data.sharedMaterials));
  const request = detailAsOwner.body.data.joinRequests[0];
  assert.equal(request.userId, "student-2");
  assert.equal(request.status, "pending");
  assert.equal(request.userName, "Tunde Bello");

  const detailAsMember = await call(`/api/v1/workspace/groups/${requestGroup.body.data.id}`, { user: "student-2" });
  assert.equal(detailAsMember.body.data.invitations.length, 0);
  assert.equal(detailAsMember.body.data.joinRequests.length, 0);

  const approve = await call(`/api/v1/workspace/groups/${requestGroup.body.data.id}/join-requests/${request.id}`, {
    method: "POST", user: "student-1", body: { decision: "approved" }
  });
  assert.equal(approve.status, 200);
  assert.equal(approve.body.data.status, "approved");

  const afterApprove = await call(`/api/v1/workspace/groups/${requestGroup.body.data.id}`, { user: "student-2" });
  assert.equal(afterApprove.body.data.myRole, "member");

  const replay = await call(`/api/v1/workspace/groups/${requestGroup.body.data.id}/join-requests/${request.id}`, {
    method: "POST", user: "student-1", body: { decision: "approved" }
  });
  assert.equal(replay.status, 409);

  const declinedRequest = await call(`/api/v1/workspace/groups/${requestGroup.body.data.id}/join-requests`, {
    method: "POST", user: "student-3", body: { message: "May I join for revision?" }
  });
  assert.equal(declinedRequest.status, 200);
  const pendingForDecline = await call(`/api/v1/workspace/groups/${requestGroup.body.data.id}`, { user: "student-1" });
  const declineTarget = pendingForDecline.body.data.joinRequests.find((r) => r.userId === "student-3");
  assert.ok(declineTarget);
  const declined = await call(`/api/v1/workspace/groups/${requestGroup.body.data.id}/join-requests/${declineTarget.id}`, {
    method: "POST", user: "student-1", body: { decision: "declined" }
  });
  assert.equal(declined.status, 200);
  assert.equal(declined.body.data.status, "declined");
  const afterDecline = await call(`/api/v1/workspace/groups/${requestGroup.body.data.id}`, { user: "student-1" });
  assert.equal(afterDecline.body.data.joinRequests.some((r) => r.id === declineTarget.id), false);

  const ownerMessage = await call(`/api/v1/workspace/groups/${requestGroup.body.data.id}/messages`, {
    method: "POST", user: "student-1", body: { body: "Welcome to the reading room." }
  });
  assert.equal(ownerMessage.status, 201);
  assert.ok(ownerMessage.body.data.id);
  const detailWithMessage = await call(`/api/v1/workspace/groups/${requestGroup.body.data.id}`, { user: "student-1" });
  assert.equal(detailWithMessage.body.data.messages.at(-1).body, "Welcome to the reading room.");

  // --- 3. Invitation-only group: join blocked, invitations created & redeemed via token ---
  const inviteGroup = await call("/api/v1/workspace/groups", {
    method: "POST",
    body: { name: "Invitation-Only Library circle", description: "Token required", privacy: "private", joinPolicy: "invitation_only" }
  });
  assert.equal(inviteGroup.status, 201);
  const inviteGroupId = inviteGroup.body.data.id;

  const blocked = await call(`/api/v1/workspace/groups/${inviteGroupId}/join`, { method: "POST", user: "student-2", body: {} });
  assert.equal(blocked.status, 403);

  const blockedRequest = await call(`/api/v1/workspace/groups/${inviteGroupId}/join-requests`, { method: "POST", user: "student-2", body: { message: "Please add me" } });
  assert.equal(blockedRequest.status, 403);

  const notAllowed = await call(`/api/v1/workspace/groups/${inviteGroupId}/invitations`, { method: "POST", user: "student-2", body: { maxUses: 5 } });
  assert.equal(notAllowed.status, 403);

  const invite = await call(`/api/v1/workspace/groups/${inviteGroupId}/invitations`, {
    method: "POST", user: "student-1", body: { maxUses: 2, expiresInDays: 7 }
  });
  assert.equal(invite.status, 201);
  assert.equal(invite.body.data.maxUses, 2);
  const token = invite.body.data.token;
  assert.ok(token && token.length >= 12);

  const tokenJoin = await call("/api/v1/workspace/groups/join-by-token", { method: "POST", user: "student-2", body: { token } });
  assert.equal(tokenJoin.status, 200);
  assert.equal(tokenJoin.body.data.group.id, inviteGroupId);

  const detailAfterToken = await call(`/api/v1/workspace/groups/${inviteGroupId}`, { user: "student-1" });
  const provToken = detailAfterToken.body.data.invitations.find((i) => i.token === token);
  assert.ok(provToken);
  assert.equal(provToken.usesCount, 1);

  const badToken = await call("/api/v1/workspace/groups/join-by-token", { method: "POST", user: "student-3", body: { token: "not-a-real-code" } });
  assert.equal(badToken.status, 404);

  const revoke = await call(`/api/v1/workspace/groups/${inviteGroupId}/invitations/${invite.body.data.id}`, { method: "DELETE", user: "student-1" });
  assert.equal(revoke.status, 200);

  const afterRevoke = await call("/api/v1/workspace/groups/join-by-token", { method: "POST", user: "student-3", body: { token } });
  assert.equal(afterRevoke.status, 404);

  // --- 4. Reports + member removal (owner removes the student, not the owner) ---
  const report = await call(`/api/v1/workspace/groups/${inviteGroupId}/reports`, {
    method: "POST", user: "student-2", body: { targetType: "message", targetId: "msg-x", reason: "Flagged by member for moderator review" }
  });
  assert.equal(report.status, 201);
  assert.equal(report.body.data.status, "open");

  const remove = await call(`/api/v1/workspace/groups/${inviteGroupId}/members/student-2`, { method: "DELETE", user: "student-1" });
  assert.equal(remove.status, 200);

  const detailAfterRemove = await call(`/api/v1/workspace/groups/${inviteGroupId}`, { user: "student-2" });
  assert.equal(detailAfterRemove.body.data.myRole, null);
  assert.equal(detailAfterRemove.body.data.group.memberCount, 1);

  const removeOwner = await call(`/api/v1/workspace/groups/${inviteGroupId}/members/student-1`, { method: "DELETE", user: "student-1" });
  assert.equal(removeOwner.status, 400);

  const removeByMember = await call(`/api/v1/workspace/groups/${inviteGroupId}/members/student-1`, { method: "DELETE", user: "student-3" });
  assert.equal(removeByMember.status, 403);

  // --- 5. Messages are gated by membership for non-open groups ---
  const requestGroupId2 = requestGroup.body.data.id;
  const prematureMessage = await call(`/api/v1/workspace/groups/${requestGroupId2}/messages`, { method: "POST", user: "student-3", body: { body: "Hello?" } });
  assert.equal(prematureMessage.status, 403);
});

// Request limits: a whole class writes an examination from one address, so the
// allowance belongs to the signed-in account, never to the shared address.
import assert from "node:assert/strict";
import { once } from "node:events";
import test from "node:test";
import express from "express";
import { createApp } from "../src/app.js";
import { clientAddress, createFailedSignInGate } from "../src/middleware/requestLimits.js";
import { createExamRouter } from "../src/routes/exams.js";

const verifyToken = (req, res, next) => {
  const token = String(req.headers.authorization || "").replace(/^Bearer /, "");
  if (!token.startsWith("student-")) return res.status(401).json({ error: "Authentication required." });
  req.user = { uid: token, email: `${token}@example.invalid`, emailVerified: true, admin: false };
  return next();
};

async function listen(t, app) {
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise(resolve => server.close(resolve)));
  return async (path, { token, method = "GET", body, headers = {} } = {}) => {
    const response = await fetch(`http://127.0.0.1:${server.address().port}${path}`, {
      method, body, headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers }
    });
    const text = await response.text();
    return { status: response.status, headers: response.headers, body: text ? JSON.parse(text) : null };
  };
}

test("150 students behind one school address are not limited by each other", async t => {
  const request = await listen(t, createApp({ env: {}, verifyToken }));
  for (let index = 0; index < 150; index += 1) {
    assert.equal((await request("/api/v1/me", { token: `student-${index}` })).status, 200, `student ${index + 1} of 150`);
  }
});

test("one account that sends too many requests is stopped alone", async t => {
  const request = await listen(t, createApp({ env: {}, verifyToken }));
  for (let index = 0; index < 600; index += 1) assert.equal((await request("/api/v1/me", { token: "student-busy" })).status, 200);
  const limited = await request("/api/v1/me", { token: "student-busy" });
  assert.equal(limited.status, 429);
  assert.equal(limited.body.code, "API_RATE_LIMIT");
  assert.ok(Number(limited.headers.get("retry-after")) > 0);
  assert.equal((await request("/api/v1/me", { token: "student-other" })).status, 200);
});

test("an examination has room for two hours of autosaving", async t => {
  const router = createExamRouter({ poolProvider: () => ({ query: async () => ({ rows: [], rowCount: 0 }) }), configured: () => true, verifyToken, env: {}, scheduleMarking: () => {} });
  t.after(() => router.onClose());
  const request = await listen(t, express().use("/exams", router));
  for (let index = 0; index < 900; index += 1) assert.equal((await request("/exams/formats", { token: "student-writer" })).status, 200);
  const limited = await request("/exams/formats", { token: "student-writer" });
  assert.equal(limited.status, 429);
  assert.equal(limited.body.code, "EXAM_RATE_LIMIT");
  assert.equal((await request("/exams/formats", { token: "student-neighbour" })).status, 200);
});

test("invented tokens are limited by address, but an outage of the sign-in service is not held against anyone", async t => {
  const app = express();
  let outage = false;
  app.use(createFailedSignInGate({ env: {}, limit: 3 }));
  app.get("/api/v1/me", (req, res, next) => (outage ? res.status(503).json({ error: "Sign-in service unavailable." }) : verifyToken(req, res, next)), (_req, res) => res.json({ ok: true }));
  const request = await listen(t, app);

  outage = true;
  for (let index = 0; index < 10; index += 1) assert.equal((await request("/api/v1/me", { token: `student-${index}` })).status, 503);
  outage = false;
  assert.equal((await request("/api/v1/me", { token: "student-1" })).status, 200, "the class can go on as soon as the service is back");

  for (let index = 0; index < 3; index += 1) assert.equal((await request("/api/v1/me", { token: `invented-${index}` })).status, 401);
  assert.equal((await request("/api/v1/me", { token: "invented-again" })).status, 429);
});

test("a large upload is not read before the sender is known", async t => {
  const request = await listen(t, createApp({ env: {}, verifyToken }));
  const body = JSON.stringify({ data: "x".repeat(3 * 1024 * 1024) });
  const headers = { "Content-Type": "application/json" };
  for (const path of ["/api/v1/ai/messages", "/api/v1/exams/123e4567-e89b-42d3-a456-426614174000/uploads"]) {
    const broken = await request(path, { method: "POST", token: "invented", headers, body: "{not json" });
    assert.equal(broken.status, 401, `${path} answers before it parses the body`);
    const signedIn = await request(path, { method: "POST", token: "student-1", headers, body });
    assert.notEqual(signedIn.status, 413, `${path} still accepts files above the ordinary 2 MB`);
  }
});

test("on Render the visitor's own address counts, and only Cloudflare can state it", () => {
  const request = headers => ({ headers, ip: "172.70.1.1" });
  const fromCloudflare = request({ "cf-ray": "8f0-LOS", "cf-connecting-ip": "102.89.1.7" });
  assert.equal(clientAddress(fromCloudflare, { RENDER: "true" }), "102.89.1.7");
  assert.equal(clientAddress(fromCloudflare, {}), "172.70.1.1", "elsewhere a visitor could write this header");
  assert.equal(clientAddress(fromCloudflare, { RENDER: "true", TRUSTED_PROXY_CIDRS: "10.0.0.0/8" }), "172.70.1.1", "an explicit proxy list wins");
  assert.equal(clientAddress(request({ "cf-ray": "8f0-LOS", "cf-connecting-ip": "not-an-address" }), { RENDER: "true" }), "172.70.1.1");
});

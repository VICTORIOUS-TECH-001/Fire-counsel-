import assert from "node:assert/strict";
import { once } from "node:events";
import { tmpdir } from "node:os";
import test from "node:test";
import { createApp } from "../src/app.js";

async function serve(t, options = {}) {
  const server = createApp({ env: {}, ...options }).listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise(resolve => server.close(resolve)));
  return `http://127.0.0.1:${server.address().port}`;
}

test("liveness is independent of Firebase and Neon configuration", async t => {
  const base = await serve(t, { databaseCheck: () => { throw new Error("must not be called"); } });
  const response = await fetch(`${base}/healthz`);
  assert.equal(response.status, 200);
  assert.equal((await response.json()).status, "ok");
  assert.equal(response.headers.get("x-powered-by"), null);
});

test("the exam results page is served from the repository, whatever the API working directory", async t => {
  const base = await serve(t);
  const original = process.cwd();
  // Hosts start the API from different directories (repo root, backend/, or elsewhere).
  process.chdir(tmpdir());
  t.after(() => process.chdir(original));
  const response = await fetch(`${base}/exam-results/attempt-1`);
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type") || "", /text\/html/);
  const page = await response.text();
  assert.match(page, /<!DOCTYPE html>/i);
  assert.match(page, /<script type="module" src="\/exam-results\.mjs"><\/script>/);
  assert.doesNotMatch(page, /<script type="module">/);
  assert.match(response.headers.get("content-security-policy") || "", /script-src 'self'/);
  assert.match(response.headers.get("content-security-policy") || "", /https:\/\/www\.gstatic\.com/);
});

const ADMIN_VERIFY = (req, res, next) => {
  const token = (req.headers.authorization || "").replace(/^Bearer /, "");
  if (token === "admin") { req.user = { uid: "admin-1", email: "admin@example.invalid", admin: true, provider: "google.com" }; return next(); }
  if (token === "student") { req.user = { uid: "student-1", email: "student@example.invalid", admin: false, provider: "google.com" }; return next(); }
  return res.status(401).json({ error: "Authentication required." });
};
const ADMIN_HEADERS = { Authorization: "Bearer admin" };

test("public readiness reports database and allowlisted environment states without revealing values", async t => {
  const base = await serve(t, { verifyToken: ADMIN_VERIFY });
  const pub = await fetch(`${base}/api/health`);
  assert.equal(pub.status, 503);
  const publicBody = await pub.json();
  assert.equal(publicBody.ok, false);
  assert.equal(publicBody.status, "degraded");
  assert.equal(publicBody.database, "not_configured");
  // Configuration detail is served to administrators only.
  const detail = await (await fetch(`${base}/api/v1/admin/health`, { headers: ADMIN_HEADERS })).json();
  assert.equal(detail.environment.DATABASE_URL.state, "missing");
  assert.equal(detail.environment.AI_API_KEY.state, "missing");
  assert.equal(detail.environment.ADMIN_GEMINI_API_KEY.state, "missing");
  assert.doesNotMatch(JSON.stringify(publicBody), /private_key|secret|postgresql:\/\//);
  assert.equal(pub.headers.get("cache-control"), "no-store");
  assert.equal((await fetch(`${base}/api/v1/admin/health`)).status, 401);
  assert.equal((await fetch(`${base}/api/v1/admin/health`, { headers: { Authorization: "Bearer student" } })).status, 403);
  const adm = await fetch(`${base}/api/v1/admin/health`, { headers: ADMIN_HEADERS });
  assert.equal(adm.status, 503);
  assert.equal((await adm.json()).database, "not_configured");
  assert.equal(adm.headers.get("cache-control"), "no-store");
});

test("readiness reports success only when a configured database check succeeds", async t => {
  const base = await serve(t, { env: { DATABASE_URL: "synthetic-not-used" }, databaseCheck: async () => true, verifyToken: ADMIN_VERIFY });
  const pub = await fetch(`${base}/api/health`);
  assert.equal(pub.status, 200);
  const publicBody = await pub.json();
  assert.equal(publicBody.ok, true);
  assert.equal(publicBody.status, "ok");
  assert.equal(publicBody.database, "connected");
  assert.equal((await (await fetch(`${base}/api/v1/admin/health`, { headers: ADMIN_HEADERS })).json()).environment.DATABASE_URL.state, "connected");
  const adm = await fetch(`${base}/api/v1/admin/health`, { headers: ADMIN_HEADERS });
  assert.equal(adm.status, 200);
  assert.equal((await adm.json()).database, "connected");
});

test("public health lists required and optional setting states but never returns secret values", async t => {
  const env = {
    DATABASE_URL: "postgresql://secret-db-value.invalid/db",
    FIREBASE_SERVICE_ACCOUNT_JSON: JSON.stringify({ apiKey: "synthetic-firebase-web-key", authDomain: "example.invalid" }),
    AI_API_KEY: "synthetic-student-secret",
    AI_BASE_URL: "https://new-engine.victorioustechaistudio.workers.dev/v1",
    ADMIN_GEMINI_API_KEY: "synthetic-admin-gemini-secret",
    ADMIN_GROQ_API_KEY: "synthetic-admin-groq-secret",
    ADMIN_CLOUDFLARE_API_TOKEN: "synthetic-cloudflare-secret",
    ADMIN_CLOUDFLARE_ACCOUNT_ID: "a".repeat(32),
    TAVILY_API_KEY: "synthetic-tavily-secret",
    OCR_SPACE_API_KEY: "synthetic-ocr-secret"
  };
  const base = await serve(t, { env, databaseCheck: async () => true, verifyToken: ADMIN_VERIFY });
  const response = await fetch(`${base}/api/v1/admin/health`, { headers: ADMIN_HEADERS });
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.database, "connected");
  assert.equal(body.environment.DATABASE_URL.state, "connected");
  assert.equal(body.environment.FIREBASE_SERVICE_ACCOUNT_JSON.state, "web_config_not_admin_key");
  assert.equal(body.environment.AI_API_KEY.state, "present");
  assert.equal(body.environment.AI_API_KEY.effective, "configured");
  assert.equal(body.environment.ADMIN_GEMINI_API_KEY.configured, true);
  assert.equal(body.environment.ADMIN_GROQ_API_KEY.configured, true);
  assert.equal(body.environment.ADMIN_CLOUDFLARE_API_TOKEN.configured, true);
  assert.equal(body.environment.TAVILY_API_KEY.state, "present");
  assert.equal(body.environment.TAVILY_API_KEY.configured, true);
  assert.equal(body.environment.OCR_SPACE_API_KEY.state, "present");
  assert.equal(body.student_ai.provider, "victorious");
  assert.equal(body.admin_ai.configured, true);
  assert.doesNotMatch(JSON.stringify(body), /secret-db-value|synthetic-(?:private-key|student-secret|admin-gemini-secret|admin-groq-secret|cloudflare-secret|tavily-secret|ocr-secret)/);
});

for (const outcome of [false, new Error("synthetic database outage")]) {
  test(`readiness reports unavailable for ${outcome === false ? "a failed query" : "a connection error"}`, async t => {
    const base = await serve(t, { env: { DATABASE_URL: "synthetic-not-used" }, verifyToken: ADMIN_VERIFY, databaseCheck: async () => {
      if (outcome instanceof Error) throw outcome;
      return outcome;
    } });
    const pub = await fetch(`${base}/api/health`);
    assert.equal(pub.status, 503);
    const publicBody = await pub.json();
    assert.equal(publicBody.ok, false);
    assert.equal(publicBody.status, "degraded");
    assert.equal(publicBody.database, "unavailable");
    assert.equal(publicBody.database_error, undefined, "database error reasons are admin-only");
    const adm = await fetch(`${base}/api/v1/admin/health`, { headers: ADMIN_HEADERS });
    assert.equal(adm.status, 503);
    assert.equal((await adm.json()).database, "unavailable");
  });
}

test("public health reports readiness only; configuration detail is administrator-only", async t => {
  const base = await serve(t, { env: { DATABASE_URL: "synthetic-not-used", ADMIN_GEMINI_API_KEY: "synthetic-gemini-secret" }, databaseCheck: async () => true, verifyToken: ADMIN_VERIFY });
  const pub = await fetch(`${base}/api/health`);
  assert.equal(pub.status, 200);
  const publicBody = await pub.json();
  assert.deepEqual(Object.keys(publicBody).sort(), ["database", "ok", "status"]);
  assert.equal(publicBody.database, "connected");
  assert.doesNotMatch(JSON.stringify(publicBody), /synthetic-gemini-secret|GEMINI|admin_ai|environment|student_ai/);
  assert.equal((await fetch(`${base}/api/v1/admin/health`)).status, 401, "anonymous readers get no configuration detail");
  const admin = await (await fetch(`${base}/api/v1/admin/health`, { headers: ADMIN_HEADERS })).json();
  assert.equal(admin.environment.DATABASE_URL.state, "connected");
  assert.equal(admin.admin_ai.gemini.configured, true);
  assert.doesNotMatch(JSON.stringify(admin), /synthetic-gemini-secret/);
});

test("CORS uses exact approved origins, not wildcard or suffix matches", async t => {
  const base = await serve(t, { env: { CORS_ORIGINS: "https://study.example, https://admin.example" } });
  for (const path of ["/api/health", "/healthz"]) {
    const good = await fetch(`${base}${path}`, { headers: { Origin: "https://study.example" } });
    assert.equal(good.headers.get("access-control-allow-origin"), "https://study.example");
    for (const origin of ["https://study.example.attacker.invalid", "https://other.example", "null"]) {
      const response = await fetch(`${base}${path}`, { headers: { Origin: origin } });
      assert.equal(response.status, 403);
      assert.equal(response.headers.get("access-control-allow-origin"), null);
    }
  }
});

test("every protected route rejects anonymous requests before database access", async t => {
  const base = await serve(t);
  for (const path of ["/api/v1/me", "/api/v1/admin/me", "/api/v1/admin/database/catalog", "/api/v1/admin/database/materials", "/api/v1/admin/site/versions/123e4567-e89b-42d3-a456-426614174000", "/api/v1/materials", "/api/v1/profile"]) {
    const response = await fetch(`${base}${path}`);
    assert.equal(response.status, 401, path);
    assert.equal(response.headers.get("cache-control"), "no-store");
  }
  const response = await fetch(`${base}/api/v1/research/search`, { method: "POST", headers: { "Content-Type": "application/json" }, body: '{"query":"synthetic"}' });
  assert.equal(response.status, 401);
});

test("malformed JSON returns 400 instead of a misleading internal server error", async t => {
  const base = await serve(t);
  const response = await fetch(`${base}/api/v1/research/search`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{invalid" });
  assert.equal(response.status, 400);
  assert.equal((await response.json()).code, "INVALID_JSON");
});

test("oversized JSON returns 413 and never reaches a protected route", async t => {
  const base = await serve(t);
  const response = await fetch(`${base}/api/v1/research/search`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ query: "x".repeat(2 * 1024 * 1024) }) });
  assert.equal(response.status, 413);
  assert.equal((await response.json()).code, "BODY_TOO_LARGE");
});

test("unimplemented uploads, account changes and payment routes stay absent", async t => {
  const base = await serve(t);
  for (const path of ["/api/v1/uploads", "/api/v1/admin/accounts", "/api/v1/payments"]) {
    const response = await fetch(`${base}${path}`, { method: "POST" });
    assert.equal(response.status, 404, path);
  }
});

test("AI, presence and admin AI routes require a Firebase sign-in", async t => {
  const base = await serve(t);
  for (const [method, path] of [["POST", "/api/v1/ai/messages"], ["GET", "/api/v1/ai/me"], ["POST", "/api/v1/presence"], ["GET", "/api/v1/admin/ai/status"], ["POST", "/api/v1/admin/claim"], ["POST", "/api/v1/admin/site/firebase"]]) {
    const response = await fetch(`${base}${path}`, { method });
    assert.equal(response.status, 401, path);
  }
});

test("AI message uploads may exceed the normal 2 MiB body limit but stay capped", async t => {
  const base = await serve(t);
  const big = JSON.stringify({ text: "x".repeat(3 * 1024 * 1024) });
  const ai = await fetch(`${base}/api/v1/ai/messages`, { method: "POST", headers: { "Content-Type": "application/json" }, body: big });
  assert.equal(ai.status, 401, "large AI body reaches authentication");
  const other = await fetch(`${base}/api/v1/profile`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: big });
  assert.equal(other.status, 413);
});

test("approved cross-origin student API calls may send the installation header", async t => {
  const base = await serve(t, { env: { CORS_ORIGINS: "https://study.example" } });
  const response = await fetch(`${base}/api/v1/profile`, { method: "OPTIONS", headers: {
    Origin: "https://study.example", "Access-Control-Request-Method": "PATCH",
    "Access-Control-Request-Headers": "authorization,content-type,x-fire-counsel-installation"
  } });
  assert.equal(response.status, 204);
  assert.match(response.headers.get("access-control-allow-headers"), /X-Fire-Counsel-Installation/);
});

test("pasted database URLs are cleaned and failures get a secret-free reason", async t => {
  const { normalizeDatabaseUrl, databaseErrorCode } = await import("../src/config/database.js");
  const clean = "postgresql://u:p@ep-x-pooler.us-east-2.aws.neon.tech/neondb?sslmode=require&channel_binding=require";
  for (const pasted of [clean, ` ${clean} `, `"${clean}"`, `'${clean}'`, `psql '${clean}'`, `DATABASE_URL=${clean}`, `DATABASE_URL="${clean}"`]) {
    assert.equal(normalizeDatabaseUrl(pasted), clean, pasted);
  }
  assert.equal(databaseErrorCode(new Error("DATABASE_URL must be a valid PostgreSQL URL.")), "invalid_url");
  assert.equal(databaseErrorCode(Object.assign(new Error("password authentication failed for user \"u\""), { code: "28P01" })), "wrong_password_or_user");
  assert.equal(databaseErrorCode(Object.assign(new Error("getaddrinfo ENOTFOUND ep-x"), { code: "ENOTFOUND" })), "host_not_found");
  assert.equal(databaseErrorCode(new Error("Connection terminated due to connection timeout")), "timeout");
  assert.equal(databaseErrorCode(Object.assign(new Error("database \"x\" does not exist"), { code: "3D000" })), "database_not_found");
  assert.equal(databaseErrorCode(new Error("something else")), "connection_failed");
  const { getPool } = await import("../src/config/database.js");
  const saved = process.env.DATABASE_URL;
  process.env.DATABASE_URL = "postgresql://neondb_owner:****@ep-x.neon.tech/neondb?sslmode=require";
  try {
    assert.throws(() => getPool(), error => databaseErrorCode(error) === "password_hidden_copy_again");
  } finally {
    if (saved === undefined) delete process.env.DATABASE_URL; else process.env.DATABASE_URL = saved;
  }

  const base = await serve(t, { verifyToken: ADMIN_VERIFY, env: { DATABASE_URL: "x", SERVE_WEBSITE: "\"true\"", GEMINI_API_KEY: "k", FIREBASE_SERVICE_ACCOUNT_JSON: "{\"apiKey\":\"AIza-hidden\",\"authDomain\":\"x\"}" }, databaseCheck: async () => {
    throw Object.assign(new Error("password authentication failed for user \"neondb_owner\" secret-detail"), { code: "28P01" });
  } });
  const pub = await (await fetch(`${base}/api/health`)).json();
  assert.equal(pub.ok, false);
  assert.equal(pub.database, "unavailable");
  assert.equal(pub.database_error, undefined);
  assert.equal(pub.environment, undefined);
  assert.doesNotMatch(JSON.stringify(pub), /neondb_owner|secret-detail|AIza-hidden/);
  const response = await fetch(`${base}/api/v1/admin/health`, { headers: ADMIN_HEADERS });
  const body = await response.json();
  assert.equal(response.status, 503);
  assert.equal(body.database, "unavailable");
  assert.equal(body.database_error, "wrong_password_or_user");
  assert.equal(body.environment.FIREBASE_SERVICE_ACCOUNT_JSON.state, "web_config_not_admin_key");
  assert.deepEqual(body.setup, { website: true, firebase_admin_key: false, gemini_key: true, openrouter_key: false, groq_key: false, deepseek_key: false, serpapi_key: false, tavily_key: false, brave_search_key: false, ai_writer_key: false, web_search_key: false, admin_emails: false });
  assert.equal(body.firebase_admin_error, "web_config_not_admin_key");
  assert.doesNotMatch(JSON.stringify(body), /neondb_owner|secret-detail|AIza-hidden/);
});

test("SERVE_WEBSITE accepts true however it was typed, and nothing else", async t => {
  for (const [value, served] of [["true", true], [" TRUE ", true], ["'true'", true], ["\"true\"", true], ["1", true], ["false", false], ["", false], ["truthy", false]]) {
    const base = await serve(t, { env: { SERVE_WEBSITE: value } });
    const response = await fetch(`${base}/`);
    assert.equal(response.status === 200, served, `SERVE_WEBSITE=${JSON.stringify(value)}`);
  }
});

test("health diagnostics distinguish absent/blank runtime settings from credentials rejected by a provider", async t => {
  const commit = "0123456789abcdef0123456789abcdef01234567";
  const env = { DATABASE_URL: "synthetic-db", RENDER_GIT_COMMIT: commit };
  const base = await serve(t, { env, verifyToken: ADMIN_VERIFY, databaseCheck: async () => true });
  let body = await (await fetch(`${base}/api/v1/admin/health`, { headers: ADMIN_HEADERS })).json();
  assert.equal(body.config_diagnostics_version, 2);
  assert.equal(body.render_commit, commit);
  assert.deepEqual(body.ai_key_check, {
    kind: "presence_only",
    groq: { name: "GROQ_API_KEY", state: "missing" },
    tavily: { name: "TAVILY_API_KEY", state: "missing" },
    brave: { name: "BRAVE_SEARCH_API_KEY", state: "missing" },
    deepseek: { name: "DEEPSEEK_API_KEY", state: "missing" },
    serpapi: { name: "SERPAPI_API_KEY", state: "missing" }
  });
  env.GROQ_API_KEY = " \"\" ";
  env.TAVILY_API_KEY = "\u200B  ";
  body = await (await fetch(`${base}/api/v1/admin/health`, { headers: ADMIN_HEADERS })).json();
  assert.equal(body.ai_key_check.groq.state, "empty");
  assert.equal(body.ai_key_check.tavily.state, "empty");
  assert.equal(body.setup.groq_key, false);
  assert.equal(body.setup.tavily_key, false);
  // A bare Tavily key is detected: a prefix warning must not mark it absent.
  env.GROQ_API_KEY = "gsk_synthetic-private-groq";
  env.TAVILY_API_KEY = "synthetic-private-tavily-without-prefix";
  body = await (await fetch(`${base}/api/v1/admin/health`, { headers: ADMIN_HEADERS })).json();
  assert.equal(body.ai_key_check.groq.state, "present");
  assert.equal(body.ai_key_check.tavily.state, "present");
  assert.equal(body.setup.groq_key, true);
  assert.equal(body.setup.tavily_key, true);
  assert.doesNotMatch(JSON.stringify(body), /synthetic-private|synthetic-db/);
  env.RENDER_GIT_COMMIT = "not-a-commit-possibly-private";
  body = await (await fetch(`${base}/api/v1/admin/health`, { headers: ADMIN_HEADERS })).json();
  assert.equal(body.render_commit, undefined);
  assert.doesNotMatch(JSON.stringify(body), /possibly-private/);
});

test("health page shows whether the Groq and Tavily keys are set, under any common name, without showing them", async t => {
  const base = await serve(t, { verifyToken: ADMIN_VERIFY, env: { DATABASE_URL: "x", GROK_API_KEY: "gsk_secret-groq", TRIVILY_API_KEY: "secret-tavily", RENDER_SERVICE_NAME: "fire-counsel-2" }, databaseCheck: async () => true });
  const body = await (await fetch(`${base}/api/v1/admin/health`, { headers: ADMIN_HEADERS })).json();
  assert.equal(body.render_service, "fire-counsel-2");
  assert.equal(body.setup.groq_key, true);
  assert.equal(body.setup.tavily_key, true);
  assert.deepEqual(body.ai_key_notes.map((n) => [n.provider, n.setting_name, Boolean(n.problem)]), [["groq", "GROK_API_KEY", false], ["tavily", "TRIVILY_API_KEY", true]]);
  assert.match(body.ai_key_notes[1].problem, /tvly-/);
  assert.doesNotMatch(JSON.stringify(body), /secret-groq|secret-tavily/);
  const clean = await serve(t, { verifyToken: ADMIN_VERIFY, env: { DATABASE_URL: "x", GROQ_API_KEY: "gsk_a", TAVILY_API_KEY: "tvly-a" }, databaseCheck: async () => true });
  const ok = await (await fetch(`${clean}/api/v1/admin/health`, { headers: ADMIN_HEADERS })).json();
  assert.deepEqual([ok.setup.groq_key, ok.setup.tavily_key, ok.ai_key_notes], [true, true, undefined]);
  const xai = await serve(t, { verifyToken: ADMIN_VERIFY, env: { DATABASE_URL: "x", GROK_API_KEY: "xai-abc" }, databaseCheck: async () => true });
  const wrong = await (await fetch(`${xai}/api/v1/admin/health`, { headers: ADMIN_HEADERS })).json();
  assert.equal(wrong.setup.groq_key, false);
  assert.match(wrong.ai_key_notes[0].problem, /xAI Grok key/);
});

test("health separates Brave/search presence from writer presence without probing providers", async t => {
  const env = { BRAVE_API_KEY: "synthetic-private-brave", DATABASE_URL: "synthetic-db" };
  const base = await serve(t, { env, verifyToken: ADMIN_VERIFY, databaseCheck: async () => true });
  const response = await (await fetch(`${base}/api/v1/admin/health`, { headers: ADMIN_HEADERS })).json();
  assert.equal(response.config_diagnostics_version, 2);
  assert.equal(response.setup.brave_search_key, true);
  assert.equal(response.setup.web_search_key, true);
  assert.equal(response.setup.ai_writer_key, false);
  assert.equal(response.ai_key_check.brave.state, "missing", "canonical name is separate from a supported alias");
  assert.deepEqual(response.web_search, { check: "presence_only", configured: true, provider_order: ["brave"] });
  assert.doesNotMatch(JSON.stringify(response), /synthetic-private-brave|synthetic-db/);
});

test("DeepSeek/SerpAPI health is presence-only, alias-aware and never includes credentials", async t => {
  const env = { DATABASE_URL: "synthetic-db", DEEPSEEK_KEY: "sk-synthetic-private-deepseek", SERPAPI_KEY: "synthetic-private-serpapi" };
  const base = await serve(t, { env, verifyToken: ADMIN_VERIFY, databaseCheck: async () => true });
  const body = await (await fetch(`${base}/api/v1/admin/health`, { headers: ADMIN_HEADERS })).json();
  assert.equal(body.setup.deepseek_key, true);
  assert.equal(body.setup.serpapi_key, true);
  assert.equal(body.setup.ai_writer_key, false, "DeepSeek is not a student writer");
  assert.equal(body.setup.web_search_key, true);
  assert.equal(body.ai_key_check.deepseek.state, "missing");
  assert.equal(body.ai_key_check.serpapi.state, "missing");
  assert.deepEqual(body.web_search.provider_order, ["serpapi"]);
  assert.doesNotMatch(JSON.stringify(body), /synthetic-private|synthetic-db/);
});

test("repeated GET/HEAD liveness probes cannot consume the ordinary API request allowance", async t => {
  let databaseChecks = 0;
  const base = await serve(t, { env: { RENDER: "true", SERVE_WEBSITE: "true", DATABASE_URL: "synthetic-not-used" },
    databaseCheck: () => { databaseChecks++; assert.fail("liveness must not contact Neon"); } });
  // Exercise the real 100/15-minute production limiter, without sleeps or a
  // reduced test-only limit. A five-second probe cadence exceeds 100 per window.
  let response;
  for (let index = 0; index < 200; index++) {
    const method = index % 2 === 0 ? "GET" : "HEAD";
    const path = index % 4 < 2 ? "/healthz" : "/healthz/";
    response = await fetch(`${base}${path}?probe=${index}`, { method });
    const text = await response.text();
    assert.equal(response.status, 200, `liveness probe ${index + 1} must never be throttled`);
    if (method === "GET") assert.deepEqual(JSON.parse(text), { service: "FIRE COUNSEL Ai API", status: "ok" });
    else assert.equal(text, "");
  }
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.equal(response.headers.get("ratelimit"), null);
  assert.equal(response.headers.get("retry-after"), null);
  assert.equal(response.headers.get("x-content-type-options"), "nosniff");
  assert.equal(response.headers.get("x-powered-by"), null);
  assert.equal(databaseChecks, 0);
  for (let index = 0; index < 100; index++) {
    const response = await fetch(`${base}/api/v1/me`);
    await response.text();
    assert.equal(response.status, 401, `all 100 ordinary requests remain available after probes; request ${index + 1} still requires sign-in`);
  }
});

test("liveness stays healthy after the API IP allowance is exhausted without exempting other routes or methods", async t => {
  const base = await serve(t, { databaseCheck: () => assert.fail("liveness must not contact Neon") });
  for (let index = 0; index < 100; index++) {
    const response = await fetch(`${base}/api/v1/me`);
    await response.text();
    assert.equal(response.status, 401, `ordinary request ${index + 1} still requires authentication`);
  }
  const limited = await fetch(`${base}/api/v1/me`);
  assert.equal(limited.status, 429);
  assert.equal((await limited.json()).code, "API_RATE_LIMIT");
  assert.ok(Number(limited.headers.get("retry-after")) > 0);

  for (const method of ["GET", "HEAD"]) {
    const response = await fetch(`${base}/healthz`, { method });
    await response.text();
    assert.equal(response.status, 200, `${method} /healthz must remain reachable during API throttling`);
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.equal(response.headers.get("ratelimit"), null);
  }
  for (const [method, path] of [["GET", "/api/v1/me"], ["GET", "/healthz/private"], ["POST", "/healthz"], ["GET", "/api/health"]]) {
    const response = await fetch(`${base}${path}`, { method, headers: { "X-Health-Check": "true" } });
    assert.equal(response.status, 429, `${method} ${path} must not inherit a health-probe exemption`);
    assert.equal((await response.json()).code, "API_RATE_LIMIT");
  }
});

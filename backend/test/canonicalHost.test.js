import assert from "node:assert/strict";
import { once } from "node:events";
import http from "node:http";
import test from "node:test";
import { createApp } from "../src/app.js";

const LEGACY_HOST = "fire-counsel-2.onrender.com";
const CANONICAL_ORIGIN = "https://firecounselai.com.ng";

async function serve(t) {
  const server = createApp({ env: { SERVE_WEBSITE: "true" } }).listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise(resolve => server.close(resolve)));
  return server;
}

// Use a raw HTTP request: fetch normalizes/ignores a caller-supplied Host in
// this sandbox, which would not exercise the middleware's actual input.
function request(server, path, host) {
  return new Promise((resolve, reject) => {
    const req = http.request({
      hostname: "127.0.0.1",
      port: server.address().port,
      path,
      method: "GET",
      agent: false,
      headers: { Host: host, Connection: "close" }
    }, res => {
      res.resume();
      res.on("end", () => resolve({
        status: res.statusCode,
        location: res.headers.location || null,
        xPoweredBy: res.headers["x-powered-by"] || null
      }));
    });
    req.on("error", reject);
    req.end();
  });
}

test("legacy Render Host redirects preserve the complete path and query", async t => {
  const server = await serve(t);
  const cases = [
    ["/about?x=1&next=%2Fcases%2F", "/about?x=1&next=%2Fcases%2F"],
    ["/smas?from=legacy", "/smas?from=legacy"],
    ["/student-workspace/?tab=profile", "/student-workspace/?tab=profile"]
  ];
  for (const [path, expectedPath] of cases) {
    const response = await request(server, path, LEGACY_HOST);
    assert.equal(response.status, 301, path);
    assert.equal(response.location, `${CANONICAL_ORIGIN}${expectedPath}`, path);
    assert.equal(response.xPoweredBy, null, path);
  }
});

test("legacy Host matching handles case, ports, a final DNS dot and prefixed Host values", async t => {
  const server = await serve(t);
  for (const host of [`${LEGACY_HOST}:443`, LEGACY_HOST.toUpperCase(), `${LEGACY_HOST}.`, `${LEGACY_HOST}.example`]) {
    const response = await request(server, "/smas", host);
    assert.equal(response.status, 301, host);
    assert.equal(response.location, `${CANONICAL_ORIGIN}/smas`, host);
  }
  const unrelated = await request(server, "/not-a-page", "example.com");
  assert.equal(unrelated.status, 404);
  assert.equal(unrelated.location, null);
});

test("the owned Host serves pages and health checks while legacy health redirects remain valid", async t => {
  const server = await serve(t);
  const home = await request(server, "/", "firecounselai.com.ng");
  assert.equal(home.status, 200);
  assert.equal(home.location, null);
  const health = await request(server, "/healthz", "firecounselai.com.ng");
  assert.equal(health.status, 200);
  assert.equal(health.location, null);

  // Render accepts 2xx and 3xx health responses and uses a verified custom
  // domain Host when one exists. The legacy alias still cannot serve content.
  const legacyHealth = await request(server, "/healthz", LEGACY_HOST);
  assert.equal(legacyHealth.status, 301);
  assert.equal(legacyHealth.location, `${CANONICAL_ORIGIN}/healthz`);
});

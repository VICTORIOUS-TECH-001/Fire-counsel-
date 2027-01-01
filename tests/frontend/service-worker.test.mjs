import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import test from "node:test";
import vm from "node:vm";

const source = readFileSync(new URL("../../sw.js", import.meta.url), "utf8");
const origin = "https://fire-counsel.example";
function worker({ network = async () => ({ status: 200, type: "basic", clone() { return this; } }) } = {}) {
  const events = {};
  const stored = new Map();
  const removed = [];
  const writes = [];
  let shell;
  const context = {
    URL, Set,
    self: { location: { origin, href: `${origin}/sw.js` },
      addEventListener(name, fn) { events[name] = fn; },
      skipWaiting() {}, clients: { claim() {} } },
    caches: {
      async open() { return {
        async addAll(paths) { shell = paths; },
        async put(key, value) { writes.push(key); stored.set(key, value); }
      }; },
      async keys() { return ["another-app-cache", "fire-counsel-shell-v1", vm.runInContext("CACHE_NAME", sandbox)]; },
      async delete(name) { removed.push(name); },
      async match(key) { return stored.get(key); }
    },
    fetch: network
  };
  const sandbox = vm.createContext(context);
  vm.runInContext(source, sandbox);
  function get(path, options = {}) {
    let response;
    const request = { url: new URL(path, origin).href, method: "GET", mode: "cors", cache: "default", headers: new Headers(), ...options };
    events.fetch({ request, respondWith(value) { response = value; } });
    return response;
  }
  async function lifecycle(name) {
    let work;
    events[name]({ waitUntil(value) { work = value; } });
    await work;
  }
  return { get, lifecycle, stored, removed, writes, get shell() { return shell; } };
}

test("the complete offline shell exists and includes the mounted student integration assets", async () => {
  const sw = worker();
  await sw.lifecycle("install");
  for (const file of sw.shell) { const disk = file === "./" ? "index.html" : (/\.[a-z0-9]+$/i.test(file) ? file.slice(2) : `${file.slice(2)}.html`); assert.ok(existsSync(resolve(import.meta.dirname, "../..", disk)), `${file} exists`); }
  assert.ok(sw.shell.includes("./ai"));
  assert.ok(sw.shell.includes("./auth"));
  assert.ok(sw.shell.includes("./complete-profile"));
  for (const module of ["./research-search.mjs", "./installation.mjs", "./request-scope.mjs", "./integrations.css", "./branding.css", "./ai-studio.css", "./ai-page.css", "./ai-studio.mjs", "./ai-markdown.mjs", "./admin-escape.mjs", "./presence.mjs", "./preloader.css", "./preloader.js"]) {
    assert.ok(sw.shell.includes(module));
  }
  assert.ok(!sw.shell.some(path => path.includes("study.html") || path.includes("workspace")), "retired local-study files stay out of the service-worker shell");
  assert.ok(!sw.shell.some(path => path.includes("config.local") || path.includes("admin.html")));
});

test("activation deletes only older FIRE COUNSEL Ai shell caches", async () => {
  const sw = worker();
  await sw.lifecycle("activate");
  assert.deepEqual(sw.removed, ["fire-counsel-shell-v1"]);
});

test("API, authorization, Firebase config, admin and external requests bypass the cache", () => {
  const sw = worker();
  for (const path of ["/api", "/api/health", "/api/v1/me", "/admin.html", "/firebase/firebase-config.local.mjs", "/backend/.env", "https://other.example/site.js"]) {
    assert.equal(sw.get(path), undefined, path);
  }
  assert.equal(sw.get("/ai", { headers: new Headers({ authorization: "Bearer synthetic-token" }) }), undefined);
  assert.equal(sw.get("/ai", { method: "POST" }), undefined);
  assert.equal(sw.get("/ai", { cache: "no-store" }), undefined);
});

test("offline navigation returns the requested cached page, not the homepage", async () => {
  const sw = worker({ network: async () => { throw new Error("offline"); } });
  sw.stored.set("/ai", "ai-page");
  sw.stored.set("/", "home-page");
  assert.equal(await sw.get("/ai?from=shortcut", { mode: "navigate" }), "ai-page");
});

test("missing offline scripts fail instead of receiving HTML", async () => {
  const sw = worker({ network: async () => { throw new Error("offline"); } });
  sw.stored.set("/index.html", "home-page");
  await assert.rejects(sw.get("/ai-studio.mjs"), /offline/);
});

test("online navigation refreshes cached HTML and normalizes query-string cache keys", async () => {
  const sw = worker();
  sw.stored.set("/ai", "old-page");
  const response = await sw.get("/ai?shortcut=1", { mode: "navigate" });
  assert.equal(response.status, 200);
  assert.deepEqual(sw.writes, ["/ai"]);
});

test("shell styles revalidate online, still fall back to the cache offline, and never store errors", async () => {
  const sw = worker({ network: async () => ({ status: 404 }) });
  sw.stored.set("/home-hero.css", "cached-styles");
  assert.equal((await sw.get("/home-hero.css")).status, 404, "a stale stylesheet is not painted after a redeploy");
  assert.equal((await sw.get("/home-learning.css")).status, 404);
  assert.equal(sw.writes.length, 0, "error responses are never cached");

  const offline = worker({ network: async () => { throw new TypeError("offline"); } });
  offline.stored.set("/home-hero.css", "cached-styles");
  assert.equal(await offline.get("/home-hero.css"), "cached-styles", "offline still uses the saved styles");
});

test("the Library's styles are fetched with its page, and kept for offline use", async () => {
  const online = worker({ network: async () => new Response("new-styles") });
  online.stored.set("/library.css", "old-styles");
  assert.equal(await (await online.get("/library.css")).text(), "new-styles");
  const offline = worker({ network: async () => { throw new TypeError("offline"); } });
  offline.stored.set("/library.css", "old-styles");
  assert.equal(await offline.get("/library.css"), "old-styles");
});

test("stylesheets revalidate so a redeployed design is never served from cache", () => {
  assert.match(source, /url\.pathname\.endsWith\("\.css"\)/);
});

test("the shell cache version is bumped beyond the retired local-study shell", () => {
  assert.match(source, /const CACHE_NAME = "fire-counsel-shell-v81";/);
  assert.doesNotMatch(source, /fire-counsel-shell-v(?:75|76|77|78|79|80)/);});

test("the shell carries the registration and student dashboard modules", () => {
  for (const path of ["./registration-gate.mjs", "./auth-gate.mjs", "./complete-profile", "./auth"]) {
    assert.ok(source.includes(`"${path}"`), `${path} is cached for offline use`);
  }
});

test("examiner module revalidates online and replaces the stale exam-ID handoff", async () => {
  const requests = [];
  const sw = worker({ network: async (request, options) => {
    requests.push({ request, options });
    return { status: 200, type: "basic", fresh: "session-attempt-handoff", clone() { return this; } };
  } });
  sw.stored.set("/examiner.mjs", "old-exam-id-handoff");
  const response = await sw.get("/examiner.mjs");
  assert.equal(response.fresh, "session-attempt-handoff");
  assert.equal(requests.length, 1);
  assert.equal(requests[0].options.cache, "no-store");
  assert.deepEqual(sw.writes, ["/examiner.mjs"]);
  assert.equal(sw.stored.get("/examiner.mjs").fresh, "session-attempt-handoff");
});

test("examiner module keeps its cached copy only as offline fallback", async () => {
  const sw = worker({ network: async () => { throw new Error("offline"); } });
  sw.stored.set("/examiner.mjs", "cached-examiner");
  assert.equal(await sw.get("/examiner.mjs"), "cached-examiner");
});

test("the engines for PDF, speech and text recognition remain cache-first", async () => {
  const sw = worker({ network: async () => ({ status: 404 }) });
  sw.stored.set("/vendor/pdfjs/build/pdf.min.mjs", "cached-pdf-engine");
  assert.equal(await sw.get("/vendor/pdfjs/build/pdf.min.mjs"), "cached-pdf-engine");
  assert.equal(sw.writes.length, 0);
});

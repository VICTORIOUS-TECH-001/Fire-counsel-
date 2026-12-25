import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";

const root = new URL("../../", import.meta.url);
const serviceWorkerSource = readFileSync(new URL("sw.js", root), "utf8");

test("retired blue-background local-study files remain deleted from the repository", () => {
  const removed = [
    "study.html",
    "workspace.css",
    "styles.css",
    "app.js",
    "workspace.mjs",
    "workspace-config.mjs",
    "admin-workspace.mjs",
    "study-materials.mjs",
    "student-profile.mjs",
    "assets/images/workspace-hero.jpg",
    "assets/images/workspace-quote.jpg"
  ];
  for (const rel of removed) {
    assert.equal(existsSync(new URL(rel, root)), false, `${rel} must stay removed`);
  }
});

test("active frontend pages and scripts contain no local-study wording, legacy storage keys, or Cloudflare student workspace links", () => {
  const htmlAndCodeFiles = readdirSync(root).filter(name => /\.(html|mjs|css)$/.test(name));
  for (const name of htmlAndCodeFiles) {
    const src = readFileSync(new URL(name, root), "utf8");
    assert.doesNotMatch(src, /local\s+study/i, `${name} must not mention local study`);
    assert.doesNotMatch(src, /lexmaster-ai-stage1|lexmaster-sessions/i, `${name} must not reference legacy local-study storage`);
    assert.doesNotMatch(src, /student\.fire-counsel-student-workspace\.workers\.dev/i, `${name} must not link to legacy Cloudflare student workspace`);
  }
  const siteJson = readFileSync(new URL("data/site-content.json", root), "utf8");
  assert.doesNotMatch(siteJson, /local\s+study/i, "data/site-content.json must not mention local study");
  assert.doesNotMatch(siteJson, /study\.html/i, "data/site-content.json must not link to study.html");
  assert.doesNotMatch(siteJson, /student\.fire-counsel-student-workspace\.workers\.dev/i, "data/site-content.json must not reference legacy Cloudflare student workspace");
});

test("service-worker cleanup only removes old FIRE COUNSEL Ai app-shell caches", () => {
  assert.match(serviceWorkerSource, /const CACHE_NAME = "fire-counsel-shell-v\d+";/);
  assert.match(serviceWorkerSource, /key\.startsWith\(APP_CACHE_PREFIX\) && key !== CACHE_NAME/);
  assert.doesNotMatch(serviceWorkerSource, /indexedDB\.deleteDatabase|localStorage\.clear\s*\(/);
});

test("service worker bypasses authenticated API responses to prevent cross-account cache leaks", () => {
  assert.match(serviceWorkerSource, /url\.pathname === "\/api" \|\| url\.pathname\.startsWith\("\/api\/"\)/);
  assert.match(serviceWorkerSource, /request\.headers\.has\("authorization"\)/);
});

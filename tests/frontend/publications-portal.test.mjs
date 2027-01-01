import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import test from "node:test";

const root = resolve(import.meta.dirname, "../..");
const read = (path) => readFileSync(resolve(root, path), "utf8");
const manifest = JSON.parse(read("public-files.json"));
const SITE = "https://firecounselai.com.ng";

test("the publications portal and its static bundle are publicly allowlisted", () => {
  for (const file of [
    "publications/index.html",
    "publications/assets/publications.js",
    "publications/assets/index.css",
    "admin-publications.mjs",
  ]) {
    assert.ok(manifest.files.includes(file), `${file} is served publicly`);
    assert.ok(existsSync(resolve(root, file)), `${file} exists`);
  }
  for (const retired of ["publications.css", "publications.mjs"]) {
    assert.ok(!manifest.files.includes(retired), `${retired} is retired`);
    assert.ok(!existsSync(resolve(root, retired)), `${retired} is deleted`);
  }
  assert.equal(manifest.redirects["/publications"], "/publications/");
  assert.equal(manifest.redirects["/publications/"], "/publications/index.html");
  assert.equal(manifest.redirects["/publications.html"], "/publications/");
  const staticRedirects = read("_redirects");
  for (const rule of [
    "/publications /publications/ 301",
    "/publications.html /publications/ 301",
    "/publications/ /publications/index.html 200",
    "/publications/* /publications/index.html 200"
  ]) {
    assert.ok(staticRedirects.includes(rule), `_redirects includes ${rule}`);
  }
});

test("the portal shell loads the built bundle and declares the production canonical", () => {
  const html = read("publications/index.html");
  assert.match(html, /<title>Fire Counsel — Legal Article Publication Portal<\/title>/);
  assert.ok(html.includes('/publications/assets/publications.js'));
  assert.ok(html.includes('/publications/assets/index.css'));
  assert.ok(html.includes('/publications/assets/'), "bundle URLs are scope-relative");
  assert.ok(!html.includes('/publications/publications/'), "public assets never receive a double publications prefix");
  assert.match(html, new RegExp(`<link rel="canonical" href="${SITE}/publications/" />`));
  assert.match(html, /<meta name="robots" content="index, follow/);
});

test("the portal reads the public API and never localStorage", () => {
  const source = [
    "publications-app/src/App.tsx",
    "publications-app/src/lib/publications.ts",
    "publications-app/src/components/HomeView.tsx",
    "publications-app/src/components/ArticleReaderView.tsx",
    "publications-app/src/components/Header.tsx",
    "publications-app/src/components/BottomNav.tsx",
    "publications-app/src/components/AuthorsView.tsx",
    "publications-app/src/components/ShareModal.tsx",
  ].map(read).join("\n");
  assert.match(source, /\/api\/v1\/publications/, "the portal reads the public API");
  assert.doesNotMatch(source, /localStorage/, "no localStorage in the portal");
  assert.doesNotMatch(source, /fc_publications_bookmarks_v1/, "no bookmark storage keys remain");
  assert.doesNotMatch(source, /saveToLibrary|bookmarks/, "the old saved-library feature is gone");
  const built = read("publications/assets/publications.js");
  assert.doesNotMatch(built, /localStorage/, "the built bundle never touches localStorage");
});

test("the portal opens each article at its own address", () => {
  const app = read("publications-app/src/App.tsx");
  const links = read("publications-app/src/lib/publications.ts");
  assert.match(links, /export function portalRouteFromPath\(/);
  assert.match(links, /export function pageUrlFor\(/);
  assert.match(links, /export function buildDeepLink\(/);
  assert.match(links, /slugFromLocation/);
  assert.match(app, /history\.pushState\(/, "opening an article pushes its own address");
  assert.match(app, /portalRouteFromPath/, "the portal reads the address on entry and on back");
  assert.match(app, /applyArticleSeo\(/, "the document head follows the open article");
});

test("the admin panel remains the control surface for the publications", () => {
  const html = read("admin.html");
  const admin = read("admin-publications.mjs");
  assert.ok(html.includes('data-panel="publications"'), "the admin studio has the Publications panel");
  assert.ok(html.includes('id="panel-publications"'));
  assert.ok(admin.includes('/api/v1/admin/publications'), "the panel drives the admin API");
  assert.ok(admin.includes('authClient.apiRequest'), "requests carry the verified session");
});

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

test("the portal ships the exact Fire Counsel Publications app and no admin or library", () => {
  // The app ships exactly as provided: every public-facing component present.
  const files = [
    "publications-app/src/main.tsx",
    "publications-app/src/index.css",
    "publications-app/src/types.ts",
    "publications-app/src/utils/storage.ts",
    "publications-app/src/utils/share.ts",
    "publications-app/src/utils/citations.ts",
    "publications-app/src/utils/pdfStore.ts",
    "publications-app/src/data/seedData.ts",
    "publications-app/src/components/ArticleCover.tsx",
    "publications-app/src/components/ArticleReaderView.tsx",
    "publications-app/src/components/AuthorsView.tsx",
    "publications-app/src/components/BottomNav.tsx",
    "publications-app/src/components/BrandMark.tsx",
    "publications-app/src/components/Footer.tsx",
    "publications-app/src/components/Header.tsx",
    "publications-app/src/components/HomeView.tsx",
    "publications-app/src/components/IssuesView.tsx",
    "publications-app/src/components/ShareModal.tsx",
  ];
  for (const file of files) {
    assert.ok(existsSync(resolve(root, file)), `${file} exists`);
  }
  // The admin moved to the Fire Counsel admin and the Saved Library is gone:
  // no in-portal admin view or library view may exist.
  for (const retired of [
    "publications-app/src/components/AdminPortalView.tsx",
    "publications-app/src/components/LibraryView.tsx",
    "publications-app/src/lib/publications.ts",
  ]) {
    assert.ok(!existsSync(resolve(root, retired)), `${retired} is retired`);
  }
  const source = files.map(read).join("\n");
  assert.doesNotMatch(source, /localStorage\./, "no localStorage calls in the portal");
  assert.doesNotMatch(source, /indexedDB/, "no browser-local stores in the portal");
  assert.doesNotMatch(source, /fc_publications_bookmarks_v1/, "no bookmark storage keys remain");
  assert.doesNotMatch(source, /saveToLibrary|saveBookmarks|loadBookmarks/, "the old saved-library feature is gone");
  assert.doesNotMatch(source, /AdminPortalView/, "no in-portal admin component");
  const built = read("publications/assets/publications.js");
  assert.doesNotMatch(built, /localStorage\./, "the built bundle never touches localStorage");
  // Saving a publication is the one browser-local action here, and it goes
  // through the shared Fire Counsel Library bridge (library-bridge.mjs), which
  // is the same store the Library page owns. There is no portal-local store.
  assert.doesNotMatch(built, /fc_publications_bookmarks_v1|sessionStorage/);
  assert.match(built, /fire-counsel-library/, "saves go to the Fire Counsel Library, not a portal store");
});

test("the portal reads the public API and never localStorage", () => {
  const storage = read("publications-app/src/utils/storage.ts");
  const app = read("publications-app/src/App.tsx");
  const share = read("publications-app/src/utils/share.ts");
  assert.match(storage, /\/api\/v1\/publications/, "the portal reads the public API");
  assert.match(app, /loadArticles|loadArticleBySlug/, "the app loads the store through the API");
  assert.doesNotMatch(`${storage}\n${app}`, /localStorage\.|indexedDB|sessionStorage/, "no browser-local storage in the portal");
  assert.match(share, /buildArticleDeepLink/, "a deep link builder exists");
});

test("the portal opens each article at its own address", () => {
  const app = read("publications-app/src/App.tsx");
  const share = read("publications-app/src/utils/share.ts");
  assert.match(share, /export function parseDeepLinkSlug\(/, "the address parser exists");
  assert.match(share, /export function buildArticleDeepLink\(/, "the deep link builder exists");
  assert.match(share, /\/publications\//, "deep links live under /publications/");
  assert.match(app, /history\.pushState\(/, "opening an article pushes its own address");
  assert.match(app, /getRouteFromLocation\(/, "the portal reads the address on entry and on back");
});

test("the admin panel remains the control surface for the publications", () => {
  const html = read("admin.html");
  const admin = read("admin-publications.mjs");
  assert.ok(html.includes('data-panel="publications"'), "the admin studio has the Publications panel");
  assert.ok(html.includes('id="panel-publications"'));
  assert.ok(admin.includes('/api/v1/admin/publications'), "the panel drives the admin API");
  assert.ok(admin.includes('authClient.apiRequest'), "requests carry the verified session");
  // The portal points at that same admin, not at a portal of its own.
  const header = read("publications-app/src/components/Header.tsx");
  const bottomNav = read("publications-app/src/components/BottomNav.tsx");
  assert.match(header, /\/admin\.html#publications/, "the header links to the Fire Counsel admin");
  assert.match(bottomNav, /\/admin\.html#publications/, "the bottom navigation links to the Fire Counsel admin");
});

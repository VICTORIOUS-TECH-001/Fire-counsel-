import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import test from "node:test";

const root = resolve(import.meta.dirname, "../..");
const read = (path) => readFileSync(resolve(root, path), "utf8");
const manifest = JSON.parse(read("public-files.json"));
const SITE = "https://firecounselai.com.ng";

test("the replacement portal and its static offline bundle are publicly allowlisted", () => {
  for (const file of [
    "cases.html",
    "cases-detail.css",
    "cases/index.html",
    "cases/assets/case-portal.js",
    "cases/assets/index.css",
    "cases/manifest.webmanifest",
    "cases/sw.js",
    "cases/case-placeholder.svg",
    "data/case-samples.json",
  ]) {
    assert.ok(manifest.files.includes(file), `${file} is served publicly`);
    assert.ok(existsSync(resolve(root, file)), `${file} exists`);
  }
  for (const retired of ["cases.css", "cases.mjs"]) {
    assert.ok(!manifest.files.includes(retired), `${retired} is retired`);
    assert.ok(!existsSync(resolve(root, retired)), `${retired} is deleted`);
  }
  assert.ok(manifest.files.includes("admin-cases.mjs"), "the database admin module remains publicly loadable");
  assert.ok(existsSync(resolve(root, "admin-cases.mjs")));
  assert.equal(manifest.redirects["/cases"], "/cases/");
  assert.equal(manifest.redirects["/cases/"], "/cases/index.html");
  assert.equal(manifest.redirects["/cases.html"], "/cases/");
});

test("the legacy alias keeps absolute portal asset URLs", () => {
  const html = read("cases.html");
  assert.ok(html.includes('content="0; url=/cases/"'));
  assert.doesNotMatch(html, /Case Studio|case pack/i);
  assert.match(html, /published Fire Counsel legal cases/i);
  for (const url of [
    "/cases/manifest.webmanifest",
    "/cases/apple-touch-icon.png",
    "/cases/pwa-install.css",
    "/cases/pwa-install.mjs",
  ]) {
    assert.ok(html.includes(url), `${url} works from /cases.html`);
  }
  assert.doesNotMatch(html, /(?:href|src)="\.\/cases\//);
});

test("the React shell loads the Drive portal and its installable offline worker", () => {
  const html = read("cases/index.html");
  assert.match(html, /<title>Fire Counsel Case Portal<\/title>/);
  assert.ok(html.includes('<div id="root"></div>'));
  assert.ok(html.includes('/cases/assets/case-portal.js'));
  assert.ok(html.includes('/cases/assets/index.css'));
  assert.ok(html.includes('manifest.webmanifest'));
  assert.ok(html.includes('/cases/manifest.webmanifest'), "manifest URL works on /cases and /cases.html");
  assert.ok(html.includes('/cases/pwa-install.css'));
  assert.ok(html.includes('/cases/pwa-install.mjs'));
  assert.ok(!html.includes('/cases/cases/'), "public assets never receive a double cases prefix");
  const installModule = read("cases/pwa-install.mjs");
  assert.ok(installModule.includes('new URL("./", import.meta.url).pathname'), "install module derives its scoped worker path from its own URL");
  assert.ok(installModule.includes("{ scope }"), "install module registers an explicit scope");
  const worker = read("cases/sw.js");
  assert.ok(worker.includes("./assets/case-portal.js"));
  assert.ok(worker.includes("./assets/index.css"));
  assert.ok(worker.includes("caches.match"));
  assert.ok(worker.includes("index.html"));
  const store = read("case-portal/src/lib/caseStore.ts");
  assert.match(store, /indexedDB\.open/);
  assert.doesNotMatch(store, /saveLocalCase|downloadLibraryForOfflineUse|importCasePack/, "student authoring and case-pack APIs are removed");
  assert.doesNotMatch(store, /SAMPLE_CASES|bundledCases|mergeAvailableCases/, "bundled or imported records are not merged into student snapshots");
  assert.match(store, /fetchPublishedCases/, "published API records join the offline loader");
  assert.match(store, /syncPublishedCases/, "opening or reconnecting refreshes the saved offline set");
  assert.match(store, /cacheCasePdfs/, "judgment PDFs are cached for offline reading");
  const publishedAdapter = read("case-portal/src/lib/publishedCases.ts");
  assert.match(publishedAdapter, /\/api\/v1\/public\/cases/);
  assert.match(publishedAdapter, /include_full_text=1/);
  assert.match(publishedAdapter, /offline_pdf_url/);
  assert.match(publishedAdapter, /obiterDicta/);
  assert.match(publishedAdapter, /fullText/);
  assert.match(publishedAdapter, /pdfUrl/);
  assert.ok(existsSync(resolve(root, "case-portal/src/components/CaseCard.tsx")));
  assert.ok(existsSync(resolve(root, "case-portal/src/components/CaseViewerModal.tsx")));
  assert.ok(!existsSync(resolve(root, "case-portal/src/components/CaseStudio.tsx")), "the student Case Studio is removed");
});

test("students see only published cases and automatic offline status, not authoring controls", () => {
  const app = read("case-portal/src/App.tsx");
  const panel = read("case-portal/src/components/OfflineLibrary.tsx");
  assert.doesNotMatch(app, /CaseStudio|Case Studio|studioOpen|SAMPLE_CASES/);
  assert.doesNotMatch(panel, /Update offline library|Download for offline|Import case pack|Export case pack|Case Studio/);
  assert.match(panel, /automatically/i);
  assert.match(app, /syncPublishedCases\(\)/);
  assert.match(app, /addEventListener\('online'/);
  assert.match(app, /addEventListener\('pageshow'/);
});

test("the generated bundle keeps the Drive case images inside the cases path", () => {
  const bundle = read("cases/assets/case-portal.js");
  assert.ok(bundle.includes("/cases/src/assets/images/"));
  assert.ok(!bundle.includes("image:`/src/assets/images/"));
  assert.ok(!bundle.includes("/cases/cases/src/assets/"));
});

test("the portal does not load the sign-in client", () => {
  const html = read("cases/index.html");
  const app = read("case-portal/src/App.tsx");
  assert.doesNotMatch(html, /firebase\/auth-client|firebase\/client|auth-gate/i);
  assert.doesNotMatch(app, /firebase\/auth-client|getIdToken|Authorization/);
});

test("the existing Admin Studio publishes database cases and links to the React portal", () => {
  const admin = read("admin.html");
  assert.ok(admin.includes('data-panel="cases"'));
  assert.ok(admin.includes('id="panel-cases"'));
  assert.ok(admin.includes('href="./cases/"'));
  assert.ok(admin.includes("admin-cases.mjs"));
  assert.ok(admin.includes('id="cc-name"'));
  assert.ok(admin.includes('id="case-form"'));
  const module = read("admin-cases.mjs");
  assert.ok(module.includes('/api/v1/admin/cases'));
  assert.ok(module.includes('authClient.apiRequest'));
});

test("sitemap and llms.txt announce the case portal", () => {
  assert.ok(read("sitemap.xml").includes(`<loc>${SITE}/cases/</loc>`));
  assert.ok(read("llms.txt").includes(`${SITE}/cases`));
  assert.match(read("llms.txt"), /Case Portal/);
});

test("the homepage and features page link to the public case portal", () => {
  assert.ok(read("index.html").includes('href="./cases"'));
  assert.ok(read("features.html").includes('href="./cases"'));
  assert.ok(read("ai.html").includes('href="./cases"'));
});

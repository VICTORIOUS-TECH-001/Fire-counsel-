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
  for (const retired of ["cases.css", "cases.mjs", "cases-detail.css"]) {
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

test("students see only published cases and automatic offline updates, not authoring controls", () => {
  const app = read("case-portal/src/App.tsx");
  assert.doesNotMatch(app, /CaseStudio|Case Studio|studioOpen|SAMPLE_CASES/);
  assert.doesNotMatch(app, /Update offline library|Download for offline|Import case pack|Export case pack/);
  assert.match(app, /syncPublishedCases\(\)/);
  assert.match(app, /addEventListener\('online'/);
  assert.match(app, /addEventListener\('pageshow'/);
});

test("the portal opens with the search field and drops the intro and offline card", () => {
  const app = read("case-portal/src/App.tsx");
  const html = read("cases/index.html");
  assert.doesNotMatch(app, /Landmark Case Portal/, "the old page title block is gone");
  assert.doesNotMatch(app, /Search leading Nigerian and common law decisions/, "the intro paragraph is gone");
  assert.doesNotMatch(app, /Offline case library|OfflineLibrary|Downloaded/, "the offline library card is gone");
  assert.ok(!existsSync(resolve(root, "case-portal/src/components/OfflineLibrary.tsx")), "the offline card component is deleted");
  const main = app.slice(app.indexOf('<main id="top"'));
  assert.match(main.slice(0, 900), /case-search-input/, "the search field is the first thing in the page body");
  assert.ok(main.indexOf("case-search-input") < main.indexOf("Filter cases by subject"), "the search field comes first");
  assert.ok(main.indexOf("Filter cases by subject") < main.indexOf("Quick access cases"), "the subject filters sit between the search field and the cases");
  assert.ok(main.indexOf("Filter cases by subject") < main.indexOf("Case feed"), "the subject filters sit above the case feed");
  assert.ok(!html.includes("Offline case library"), "the built portal has no offline card");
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

test("every case owns one deep link, shared and indexed", () => {
  const app = read("case-portal/src/App.tsx");
  const links = read("case-portal/src/lib/caseLinks.ts");
  const card = read("case-portal/src/components/CaseCard.tsx");
  const modal = read("case-portal/src/components/CaseViewerModal.tsx");
  assert.match(links, /export function caseDeepLinkPath\(/, "the portal builds /cases/<slug> addresses");
  assert.match(links, /export function caseDeepLink\(/, "the portal builds absolute share links");
  assert.match(links, /export function slugFromLocation\(/, "a shared link opens its case");
  assert.match(links, /link\[rel="canonical"\]/, "the canonical link follows the open case");
  assert.match(links, /@type': 'Article'/, "case JSON-LD is written for crawlers");
  assert.match(app, /history\.pushState\(/, "opening a case pushes its own address");
  assert.match(app, /slugFromLocation\(window\.location\.pathname\)/, "the portal reads the address on entry and on back");
  assert.match(app, /applyCaseSeo\(selectedCase\)/, "the document head follows the open case");
  assert.match(app, /navigator\.share\(\{ title, text, url \}\)/, "the share sheet receives the link");
  assert.match(app, /caseDeepLink\(item\.id\)/, "the copied link is the case deep link");
  assert.match(card, /href=\{caseDeepLinkPath\(legalCase\.id\)\}/, "each card is a real link to its case page");
  assert.match(modal, /onShare\(legalCase\)/, "the viewer share buttons share the deep link");
  const html = read("cases/index.html");
  assert.ok(html.includes('<link rel="canonical" href="https://firecounselai.com.ng/cases/" />'), "the portal declares its canonical address");
  assert.ok(html.includes('<meta name="robots" content="index, follow, max-image-preview:large" />'), "the portal is indexable");
});

test("a search lifts the best match to the top of the feed", () => {
  const app = read("case-portal/src/App.tsx");
  assert.match(app, /function searchRelevance\(/, "relevance scoring exists");
  assert.match(app, /\.sort\(\(a, b\) => b\.score - a\.score\)/, "results are ordered by relevance");
  assert.match(app, /tokens\.every\(\(token\) => haystack\.includes\(token\)\)/, "every typed word narrows the result list");
  assert.match(app, /scrollIntoView\(\{ behavior: 'smooth', block: 'start' \}\)/, "the results are brought into view");
});

test("the public case portal never names or links the admin studio", () => {
  const sources = [
    ["the portal shell", "case-portal/index.html"],
    ["the built shell", "cases/index.html"],
    ["the built bundle", "cases/assets/case-portal.js"],
    ["the portal app", "case-portal/src/App.tsx"],
  ];
  for (const [label, path] of sources) {
    assert.doesNotMatch(read(path), /admin/i, `${label} never mentions the admin studio`);
  }
});

test("the portal footer carries the home screen footer", () => {
  const built = read("cases/index.html");
  for (const href of ["/publications", "/cases/", "/library", "/social", "/examiner", "/terms", "/privacy", "/about", "/features", "/ai"]) {
    assert.ok(built.includes(`href="${href}"`), `the portal footer links ${href}`);
  }
  assert.match(built, /Ignite your legal intelligence/);
  assert.match(built, /Victorious Tech Institute/);
  assert.match(built, /not a law firm or a substitute for legal advice/);
});

test("the retired server-rendered case page is gone and the deep link opens the portal", () => {
  const route = read("backend/src/routes/cases.js");
  const portalPage = read("backend/src/services/cases/portalPage.js");
  assert.ok(!existsSync(resolve(root, "backend/src/services/cases/render.js")), "the old case page renderer is deleted");
  assert.ok(!existsSync(resolve(root, "cases-detail.css")), "the old case page stylesheet is deleted");
  assert.ok(!read("public-files.json").includes("cases-detail.css"), "the old stylesheet is no longer served");
  assert.match(route, /from "\.\.\/services\/cases\/portalPage\.js"/, "the detail route renders the portal");
  assert.doesNotMatch(route, /services\/cases\/render\.js/, "nothing imports the deleted renderer");
  assert.match(route, /renderCasePage\(\{ record, env \}\)/, "the detail route renders the portal for that case");
  assert.match(portalPage, /cases\/index\.html/, "the portal shell is the page");
  assert.match(portalPage, /setTitle\(html, title\)/, "the case title is written into the head");
  assert.match(portalPage, /setCanonical\(html, canonical\)/, "the case address is the canonical link");
  assert.match(portalPage, /"@type": "BreadcrumbList"/, "case structured data survives");
  assert.match(portalPage, /citation_title/, "Google Scholar tags survive");
});

test("the case seed file stays server-side and every seeded address is clean", () => {
  const manifest = JSON.parse(read("public-files.json"));
  for (const file of ["backend/data/case-seed.json", "backend/scripts/seed-cases.js", "backend/src/services/cases/seed.js"]) {
    assert.ok(!manifest.files.includes(file), `${file} is not served publicly`);
  }
  const seed = JSON.parse(read("backend/data/case-seed.json"));
  assert.ok(Array.isArray(seed.cases) && seed.cases.length >= 25, "the starter set is substantial");
  for (const record of seed.cases) {
    assert.ok(record.case_name && record.citation, `${record.case_name} has a name and a citation`);
    assert.ok(record.summary && record.ratio_decidendi, `${record.case_name} has a headnote and a ratio`);
    assert.match(record.citation, /\b(?:1[6-9]\d{2}|20\d{2})\b/, `${record.case_name} is dated, so its address gets the year`);
  }
});

test("Admin Studio loads the landmark set and publishes from the list", () => {
  const html = read("admin.html");
  const panel = read("admin-cases.mjs");
  assert.match(html, /id="case-import-starter"/, "the Cases panel has the import button");
  assert.match(html, /Load landmark set \(drafts\)/, "the button says what it does");
  assert.match(panel, /\/api\/v1\/admin\/cases\/import-starter/, "it calls the import route");
  assert.match(panel, /case-import-starter/, "the button is enabled once the admin is verified");
  assert.match(panel, /case-status-filter"\)\.value = "draft"/, "the panel switches to the drafts after importing");
  assert.match(panel, /data-publish-case/, "each draft row offers a Publish action");
  assert.match(panel, /portal_status: "published"/, "publishing sets the status the server expects");
  assert.doesNotMatch(panel, /portal_status: "published"[^}]*import-starter/s, "the import never publishes by itself");
  const route = read("backend/src/routes/cases.js");
  const starter = read("backend/src/services/cases/starterImport.js");
  assert.match(route, /router\.post\("\/import-starter"/, "the route exists behind the admin gate");
  assert.match(route, /importStarterCases\b/, "the route uses the shared import");
  assert.match(starter, /status: "draft"/, "the server imports drafts only");
  assert.match(starter, /update: false/, "the import never overwrites an existing case");
  assert.match(starter, /FIRE_COUNSEL_IMPORT_STARTER_CASES/, "the boot import is opt-in");
  assert.match(read("backend/src/server.js"), /importStarterCasesOnStartup\(\)/, "the server runs it once on boot");
});

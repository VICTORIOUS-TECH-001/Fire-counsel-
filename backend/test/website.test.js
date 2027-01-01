import assert from "node:assert/strict";
import { once } from "node:events";
import test from "node:test";
import { createApp } from "../src/app.js";
import { resolvePdfjsFile, resolvePublicFile } from "../src/website.js";

async function serve(t, env) {
  const server = createApp({ env }).listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise(resolve => server.close(resolve)));
  return `http://127.0.0.1:${server.address().port}`;
}

test("website is not served unless SERVE_WEBSITE=true", async t => {
  const base = await serve(t, {});
  const response = await fetch(`${base}/`);
  assert.equal(response.status, 404);
  assert.match(response.headers.get("content-type"), /json/);
});

test("website serves allowlisted pages, scripts and assets with popup-safe headers", async t => {
  const base = await serve(t, { SERVE_WEBSITE: "true" });
  const home = await fetch(`${base}/`);
  assert.equal(home.status, 200);
  assert.match(home.headers.get("content-type"), /text\/html/);
  assert.match(await home.text(), /FIRE COUNSEL Ai/i);
  assert.equal(home.headers.get("cross-origin-opener-policy"), "same-origin-allow-popups");
  assert.equal(home.headers.get("cache-control"), "no-cache");

  for (const [path, type] of [["/home-learning-video.mjs", /javascript/], ["/home-ending.css", /css/], ["/home-ending.mjs", /javascript/], ["/home-case-video.css", /css/], ["/home-case-video.mjs", /javascript/], ["/homepage-media.mjs", /javascript/], ["/home-hero.css", /css/], ["/home-learning.css", /css/], ["/home-ai.css", /css/], ["/home-ai.mjs", /javascript/], ["/home-ai-access.mjs", /javascript/], ["/home-hero.mjs", /javascript/], ["/homepage-copy.mjs", /javascript/], ["/admin-homepage.mjs", /javascript/], ["/branding.css", /css/], ["/auth.html", /html/], ["/complete-profile.html", /html/], ["/auth-page.mjs", /javascript/], ["/firebase/client.mjs", /javascript/], ["/data/site-content.json", /json/], ["/assets/fire-counsel-192.png", /png/], ["/sw.js", /javascript/]]) {
    const response = await fetch(`${base}${path}`);
    assert.equal(response.status, 200, path);
    assert.match(response.headers.get("content-type"), type, path);
  }
  assert.equal((await fetch(`${base}/study.html`)).status, 404, "removed legacy local-study page stays gone");
});

test("website never exposes backend, secrets, git metadata, packages or traversal paths", async t => {
  const base = await serve(t, { SERVE_WEBSITE: "true" });
  for (const path of ["/backend/src/app.js", "/backend/.env", "/.env", "/.git/config", "/package.json", "/backend/package.json", "/render.yaml", "/firebase/firestore.rules", "/tools/dev_server.py", "/assets/images/README.md", "/%2e%2e/etc/passwd", "/assets/../backend/.env.example", "/tests/browser/app.spec.mjs"]) {
    const response = await fetch(`${base}${path}`);
    assert.equal(response.status, 404, path);
  }
  assert.equal(resolvePublicFile("/..%2fbackend/.env"), null);
  assert.equal(resolvePublicFile("/%E0%A4%A"), null);
});

test("website mode keeps API routes, strict API headers and CORS for the service's own origin", async t => {
  const origin = "https://fire-counsel.example.onrender.com";
  const base = await serve(t, { SERVE_WEBSITE: "true", RENDER_EXTERNAL_URL: `${origin}/` });
  const health = await fetch(`${base}/api/health`, { headers: { Origin: origin } });
  assert.equal(health.status, 503);
  const healthBody = await health.json();
  assert.equal(healthBody.ok, false);
  assert.equal(healthBody.status, "degraded");
  assert.equal(healthBody.database, "not_configured");
  assert.deepEqual(Object.keys(healthBody).sort(), ["database", "ok", "status"], "public health returns readiness only");
  assert.equal(health.headers.get("access-control-allow-origin"), origin);
  assert.equal(health.headers.get("cache-control"), "no-store");
  assert.equal(health.headers.get("cross-origin-opener-policy"), "same-origin");

  const foreign = await fetch(`${base}/api/health`, { headers: { Origin: "https://evil.example" } });
  assert.equal(foreign.status, 403);
  assert.equal((await fetch(`${base}/healthz`)).status, 200);
});

test("website serves public SEO/GEO pages, llms.txt and friendly redirects", async t => {
  const base = await serve(t, { SERVE_WEBSITE: "true" });
  for (const [path, type] of [["/about.html", /html/], ["/features.html", /html/], ["/public-pages.css", /css/], ["/llms.txt", /text\/plain/]]) {
    const response = await fetch(`${base}${path}`);
    assert.equal(response.status, 200, path);
    assert.match(response.headers.get("content-type"), type, path);
  }
  // Clean addresses serve their page in place (no redirect to .html), and
  // the .html addresses keep working for old links and bookmarks.
  for (const path of ["/about", "/about/", "/features", "/features/", "/library", "/library/", "/ai", "/examiner", "/social", "/login", "/login/", "/signin", "/sign-in", "/sign-in/", "/about.html", "/library.html", "/ai.html"]) {
    const response = await fetch(`${base}${path}`, { redirect: "manual" });
    assert.equal(response.status, 200, path);
    assert.match(response.headers.get("content-type"), /html/, path);
  }
  for (const path of ["/cases", "/cases.html"]) {
    const response = await fetch(`${base}${path}`, { redirect: "manual" });
    assert.equal(response.status, 301, path);
    assert.equal(response.headers.get("location"), "/cases/", path);
  }
  assert.equal((await fetch(`${base}/reference`, { redirect: "manual" })).status, 404);
});

test("publications aliases redirect to the canonical slash without losing the query", async t => {
  const base = await serve(t, { SERVE_WEBSITE: "true" });
  for (const path of ["/publications", "/publications.html"]) {
    const response = await fetch(`${base}${path}?tag=ContractLaw`, { redirect: "manual" });
    assert.equal(response.status, 301, path);
    assert.equal(response.headers.get("location"), "/publications/?tag=ContractLaw", path);
  }
  const canonical = await fetch(`${base}/publications/?tag=ContractLaw`, { redirect: "manual" });
  assert.equal(canonical.status, 200);
  assert.equal(canonical.headers.get("location"), null);
  assert.match(await canonical.text(), /<link rel="canonical" href="https:\/\/firecounselai\.com\.ng\/publications\/"/);
});

test("the case portal serves its canonical React entry with the case's head metadata", async t => {
  const base = await serve(t, { SERVE_WEBSITE: "true" });
  const alias = await fetch(`${base}/cases`, { redirect: "manual" });
  assert.equal(alias.status, 301);
  assert.equal(alias.headers.get("location"), "/cases/");
  const searchAlias = await fetch(`${base}/cases?q=snail`, { redirect: "manual" });
  assert.equal(searchAlias.status, 301);
  assert.equal(searchAlias.headers.get("location"), "/cases/?q=snail");
  const shell = await fetch(`${base}/cases/`, { redirect: "manual" });
  assert.equal(shell.status, 200);
  assert.match(await shell.text(), /<div id="root"><\/div>/);
  const detail = await fetch(`${base}/cases/donoghue-v-stevenson-1932-ac-562`);
  assert.equal(detail.status, 200);
  const html = await detail.text();
  assert.match(html, /Donoghue v Stevenson/);
  assert.match(html, /<title>Donoghue v Stevenson[^<]*<\/title>/);
  assert.match(html, /<link rel="canonical" href="https:\/\/firecounselai\.com\.ng\/cases\/donoghue-v-stevenson-1932-ac-562">/);
  assert.match(html, /"@type":"Article"/);
  assert.match(html, /citation_title" content="Donoghue v Stevenson/);
  // One React portal page is canonical now (see services/cases/portalPage.js):
  // the case opens from its URL, its head carries the case data, and the
  // sections render in the browser.
  assert.match(html, /<div id="root"><\/div>/);
});

test("public R2 media is allowed only from the configured domain, and an unconfigured deployment allows none", async t => {
  const policy = async env => (await fetch(`${await serve(t, { SERVE_WEBSITE: "true", ...env })}/publications`)).headers.get("content-security-policy");
  const images = csp => /img-src ([^;]+)/.exec(csp)[1].split(" ");
  const media = csp => /media-src ([^;]+)/.exec(csp)[1].split(" ");
  const base = images(await policy({}));
  assert.ok(!base.includes("https://pub-8f421f9b11d64c18bb8a952d99a77e62.r2.dev"), "no bucket host is hard-coded into the CSP");
  assert.deepEqual(media(await policy({})), ["'self'", "blob:"]);

  const configured = images(await policy({ R2_PUBLIC_MEDIA_DOMAIN: "https://media.firecounselai.com.ng" }));
  assert.deepEqual(configured, [...base, "https://media.firecounselai.com.ng"]);
  assert.deepEqual(media(await policy({ R2_PUBLIC_MEDIA_DOMAIN: "https://media.firecounselai.com.ng" })), ["'self'", "blob:", "https://media.firecounselai.com.ng"]);

  // A malformed value is ignored rather than aborting the response.
  assert.deepEqual(images(await policy({ R2_PUBLIC_MEDIA_DOMAIN: "not a url" })), base);
});

test("article photos in this project's Supabase Storage are allowed, and no other host is", async t => {
  const policy = async env => (await fetch(`${await serve(t, { SERVE_WEBSITE: "true", ...env })}/publications`)).headers.get("content-security-policy");
  const images = csp => /img-src ([^;]+)/.exec(csp)[1].split(" ");
  const base = images(await policy({}));
  assert.deepEqual(new Set(images(await policy({ SUPABASE_URL: "https://proj.supabase.co/" }))), new Set([...base, "https://proj.supabase.co"]));
  for (const SUPABASE_URL of ["", "not a url", "http://proj.supabase.co", "javascript:alert(1)"]) assert.deepEqual(images(await policy({ SUPABASE_URL })), base, SUPABASE_URL);
});

test("a Library reader link opens the document in the reader, and nothing else is redirected", async t => {
  const base = await serve(t, { SERVE_WEBSITE: "true" });
  for (const path of ["/reader/mfx1k2-ab12cd3", "/reader/mfx1k2-ab12cd3/"]) {
    const response = await fetch(`${base}${path}`, { redirect: "manual" });
    assert.equal(response.status, 301, path);
    assert.equal(response.headers.get("location"), "/library?view=reader&doc=mfx1k2-ab12cd3", path);
  }
  for (const path of ["/reader/a/b", "/reader/a%26view=x", "/reader/%0d%0aX:1", `/reader/${"a".repeat(81)}`]) {
    assert.equal((await fetch(`${base}${path}`, { redirect: "manual" })).status, 404, path);
  }
});

test("the ZIP engine for EPUB and Word files is served from this site", async t => {
  const base = await serve(t, { SERVE_WEBSITE: "true" });
  const response = await fetch(`${base}/vendor/jszip/jszip.min.js`);
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type"), /javascript/);
  for (const path of ["/vendor/jszip/package.json", "/vendor/jszip/dist/jszip.min.js", "/vendor/jszip/../pdfjs/package.json"]) {
    assert.equal((await fetch(`${base}${path}`)).status, 404, path);
  }
});

test("the Library's own engines are served, and its pages may use several threads", async t => {
  const base = await serve(t, { SERVE_WEBSITE: "true" });
  const engines = {
    "/vendor/mammoth/mammoth.browser.min.js": /javascript/, "/vendor/phonemizer/phonemizer.js": /javascript/,
    "/vendor/ort/ort.wasm.min.mjs": /javascript/, "/vendor/ort/ort-wasm-simd-threaded.wasm": /wasm/,
    "/vendor/tesseract/tesseract.esm.min.js": /javascript/, "/vendor/tesseract/worker.min.js": /javascript/,
    "/vendor/tesseract/core/tesseract-core-simd-lstm.wasm.js": /javascript/, "/vendor/tesseract/lang/eng.traineddata.gz": /./,
  };
  for (const [path, type] of Object.entries(engines)) {
    const response = await fetch(`${base}${path}`, { method: "HEAD" });
    assert.equal(response.status, 200, path);
    assert.match(response.headers.get("content-type"), type, path);
    assert.equal(response.headers.get("content-encoding"), null, `${path} must arrive as it is stored`);
  }
  // The voice download refuses a file of another size, so the two must agree.
  const { KOKORO_FILES } = await import("../../library-kokoro.mjs");
  const wasm = await fetch(`${base}/vendor/ort/ort-wasm-simd-threaded.wasm`);
  assert.equal((await wasm.arrayBuffer()).byteLength, KOKORO_FILES.engine.bytes);
  assert.equal((await fetch(`${base}/assets/fonts/figtree.woff2`)).headers.get("content-type"), "font/woff2");
  for (const path of ["/vendor/ort/package.json", "/vendor/tesseract/core/../package.json", "/vendor/tesseract/lang/deu.traineddata.gz"]) {
    assert.equal((await fetch(`${base}${path}`)).status, 404, path);
  }
  // Isolation is needed for threads, but it would break sign-in windows elsewhere.
  for (const [path, policy] of [["/library.html", "same-origin"], ["/library-voice-worker.mjs", "same-origin"], ["/auth.html", null]]) {
    const { headers } = await fetch(`${base}${path}`);
    assert.equal(headers.get("cross-origin-embedder-policy"), policy && "require-corp", path);
    if (policy) assert.equal(headers.get("cross-origin-opener-policy"), policy, path);
  }
  const policy = (await fetch(`${base}/library.html`)).headers.get("content-security-policy");
  assert.match(policy, /connect-src[^;]*https:\/\/cdn\.jsdelivr\.net[^;]*https:\/\/huggingface\.co/);
  assert.doesNotMatch(policy, /script-src[^;]*(jsdelivr|'unsafe-eval'|'unsafe-inline')/);
});

test("the PDF reader engine is served from pdfjs-dist with a strict allowlist", async t => {
  const base = await serve(t, { SERVE_WEBSITE: "true" });
  for (const [path, type] of [["/vendor/pdfjs/build/pdf.min.mjs", /javascript/], ["/vendor/pdfjs/build/pdf.worker.min.mjs", /javascript/], ["/vendor/pdfjs/wasm/jbig2.wasm", /wasm/], ["/pdf-reader.mjs", /javascript/], ["/admin-site.mjs", /javascript/], ["/admin-uploads.mjs", /javascript/], ["/admin-courses.mjs", /javascript/]]) {
    const response = await fetch(`${base}${path}`);
    assert.equal(response.status, 200, path);
    assert.match(response.headers.get("content-type"), type, path);
  }
  for (const path of ["/vendor/pdfjs/package.json", "/vendor/pdfjs/build/pdf.mjs.map", "/vendor/pdfjs/build/../package.json", "/vendor/pdfjs/web/viewer.html", "/vendor/pdfjs/cmaps/..%2f..%2fpackage.json"]) {
    const response = await fetch(`${base}${path}`);
    assert.equal(response.status, 404, path);
  }
  assert.equal(resolvePdfjsFile("/vendor/pdfjs/build/pdf.min.mjs"), "legacy/build/pdf.min.mjs");
  assert.equal(resolvePdfjsFile("/vendor/pdfjs/cmaps/78-H.bcmap"), "cmaps/78-H.bcmap");
  assert.equal(resolvePdfjsFile("/vendor/pdfjs/cmaps/../x.bcmap"), null);
});

test("student workspace is served from its built bundle while source and package files stay private", async t => {
  const base = await serve(t, { SERVE_WEBSITE: "true" });
  const dashRedirect = await fetch(`${base}/dashboard`, { redirect: "manual" });
  assert.equal(dashRedirect.status, 301);
  assert.equal(dashRedirect.headers.get("location"), "/student-workspace");
  for (const path of ["/student-workspace", "/student-workspace/", "/student-workspace/index.html"]) {
    const response = await fetch(`${base}${path}`);
    assert.equal(response.status, 200, path);
    assert.match(response.headers.get("content-type"), /text\/html/, path);
    assert.match(await response.text(), /Fire Counsel Ai - Student Dashboard/, path);
  }
  const asset = await fetch(`${base}/student-workspace/src/assets/images/fire-counsel-justice-bg.png`);
  assert.equal(asset.status, 200);
  assert.match(asset.headers.get("content-type"), /png/);
  assert.match(asset.headers.get("content-security-policy"), /fonts\.googleapis\.com/);
  for (const path of ["/student-workspace/package.json", "/student-workspace/vite.config.ts", "/student-workspace/src/App.tsx", "/student-workspace/src/server/app.ts", "/student-workspace/../backend/.env"]) {
    assert.equal((await fetch(`${base}${path}`)).status, 404, path);
    assert.equal(resolvePublicFile(path), null, path);
  }
});

import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import test from "node:test";

const root = resolve(import.meta.dirname, "../..");
const read = path => readFileSync(resolve(root, path), "utf8");
const SITE = "https://firecounselai.com.ng";

test("robots.txt keeps the public site open to search and AI crawlers, keeps data areas out, and points at the sitemap", () => {
  const robots = read("robots.txt");
  // A single catch-all group: crawlers (incl. Google's Inspection Tool and
  // AI bots) follow only their most specific group, so per-bot groups risk
  // a matcher mismatch reporting "blocked by robots.txt" wrongly.
  assert.equal((robots.match(/User-agent:/g) || []).length, 1, "robots.txt has exactly one User-agent group");
  assert.ok(robots.includes("User-agent: *"), "robots.txt declares the catch-all group");
  assert.match(robots, /Allow: \//);
  for (const path of ["/api/", "/media/", "/vendor/", "/admin", "/auth", "/login", "/signin", "/sign-in", "/complete-profile", "/ai", "/examiner", "/exam-results", "/sas", "/smas", "/splash-preview", "/student-workspace", "/dashboard"]) {
    assert.ok(robots.includes(`Disallow: ${path}`), `robots.txt disallows ${path}`);
  }
  assert.ok(!robots.includes("/study.html"), "robots.txt no longer references retired study.html");
  assert.ok(robots.includes(`Sitemap: ${SITE}/sitemap.xml`), "robots.txt names the sitemap");
});

test("llms.txt gives AI assistants a clear, factual summary and brand disambiguation", () => {
  const llms = read("llms.txt");
  assert.match(llms, /^# Fire Counsel Ai/m);
  assert.match(llms, /Victorious Tech Institute/);
  assert.match(llms, /Nigerian/);
  assert.match(llms, /independent of wildfire litigation practices and the Foundation for Individual Rights and Expression \(FIRE/i);
  assert.ok(llms.includes(`${SITE}/about`), "llms.txt links to About page");
  assert.ok(llms.includes(`${SITE}/features`), "llms.txt links to Features page");
  assert.ok(llms.includes(`${SITE}/publications/`), "llms.txt links to the canonical Publications portal");
  for (const path of ["/social", "/privacy", "/terms"]) {
    assert.ok(llms.includes(`${SITE}${path}`), `llms.txt links to ${path}`);
  }
});

test("sitemap.xml lists only canonical, indexable public pages on the primary host", () => {
  const sitemap = read("sitemap.xml");
  assert.match(sitemap, /<\?xml version="1\.0" encoding="UTF-8"\?>/);
  const locs = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map(match => match[1]);
  assert.ok(locs.length >= 4, "sitemap lists the public pages");
  for (const loc of locs) {
    assert.ok(loc.startsWith(`${SITE}/`), `${loc} is on the primary host`);
  }
  for (const required of [`${SITE}/`, `${SITE}/about`, `${SITE}/features`, `${SITE}/publications/`, `${SITE}/cases/`, `${SITE}/library`, `${SITE}/social`, `${SITE}/privacy`, `${SITE}/terms`]) {
    assert.ok(locs.includes(required), `sitemap lists ${required}`);
  }
  for (const page of ["admin.html", "sas.html", "smas.html", "auth.html", "complete-profile.html", "ai.html", "examiner.html", "exam-results.html", "splash-preview.html"]) {
    assert.ok(!locs.some(loc => loc.includes(page)), `sitemap never lists ${page}`);
  }
  for (const path of ["/admin", "/auth", "/complete-profile", "/ai", "/examiner", "/exam-results", "/sas", "/smas", "/splash-preview", "/student-workspace", "/dashboard"]) {
    assert.ok(!locs.some(loc => new URL(loc).pathname.startsWith(path)), `sitemap never lists ${path}`);
  }
});

test("index.html carries strong SEO tags, brand disambiguation, structured data and visible FAQ for Google and AI search", () => {
  const html = read("index.html");
  assert.ok(html.includes(`<link rel="canonical" href="${SITE}/">`), "canonical link");
  assert.ok(html.includes(`<meta name="robots" content="index, follow">`), "explicit index,follow");
  assert.ok(html.includes(`<meta property="og:type" content="website">`), "og:type");
  assert.ok(html.includes(`<meta property="og:url" content="${SITE}/">`), "og:url");
  assert.ok(html.includes(`<meta property="og:image" content="${SITE}/assets/images/law-bg-dark.jpg">`), "og:image on the primary host");
  assert.ok(html.includes(`<meta name="twitter:card" content="summary_large_image">`), "twitter card");
  assert.ok(html.includes(`<meta name="google-site-verification" content="8dNP0LSOve9jkbBq5GEAJjQC7475fgqn6Y0K5FQn-jg">`),
    "the Google Search Console verification tag stays in place");
  assert.match(html, /<title>Fire Counsel Ai - AI Legal Study Companion for Law Students<\/title>/, "descriptive brand-first title");
  const description = "Fire Counsel Ai is an AI legal study platform built by Victorious Tech Institute for Nigerian law students, case analysis, exam-ready notes, mock exams and a legal library.";
  assert.ok(html.includes(`<meta name="description" content="${description}">`), "descriptive meta description");
  assert.ok(html.includes(`<meta property="og:description" content="${description}">`), "og description matches the snippet");
  assert.ok(html.includes(`<meta name="twitter:description" content="${description}">`), "twitter description matches the snippet");
  const head = html.slice(0, html.indexOf("</head>"));
  for (const match of head.matchAll(/(?:href|content)="(https:\/\/[^"]+)"/g)) {
    assert.ok(match[1].startsWith(`${SITE}/`) || match[1].startsWith("https://schema.org"),
      `${match[1]} is either canonical-host or schema.org`);
  }
  const blocks = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map(match => JSON.parse(match[1]));
  assert.ok(blocks.length >= 2, "WebSite and entity @graph JSON-LD blocks present");
  const websiteData = blocks[0];
  assert.equal(websiteData["@type"], "WebSite");
  assert.equal(websiteData.name, "FIRE COUNSEL Ai");
  assert.equal(websiteData.url, `${SITE}/`);
  assert.ok(Array.isArray(websiteData.alternateName) && websiteData.alternateName.includes("Fire Counsel"), "alternateName includes Fire Counsel");
  assert.equal(websiteData.description, "It is your personal AI legal study companion. Understand complex legal principles, simplify difficult cases, test your knowledge, discover relevant authorities, and prepare confidently for your law theory examinations. Learn faster, think critically, and study with the intelligence you need to succeed.");
  const graphTypes = new Set((blocks[1]["@graph"] || []).map(node => node["@type"]));
  for (const type of ["Organization", "SoftwareApplication", "FAQPage"]) {
    assert.ok(graphTypes.has(type), `structured data includes ${type}`);
  }
  assert.match(html, /id="about-fire-counsel"/, "visible about section present");
  assert.match(html, /id="faq"/, "visible FAQ section present");
  assert.match(html, /Victorious Tech Institute/, "names creator Victorious Tech Institute");
  assert.match(html, /Foundation for Individual Rights and Expression \(FIRE\)/, "disambiguates from FIRE (fire.org)");
});

test("about.html and features.html are ungated, indexable public pages with canonical links and structured data", () => {
  for (const [page, titlePattern, schemaPattern] of [
    ["about.html", /About Fire Counsel Ai/, /AboutPage/],
    ["features.html", /Fire Counsel Ai Features/, /CollectionPage/]
  ]) {
    const html = read(page);
    assert.ok(html.includes(`<link rel="canonical" href="${SITE}/${page.replace(/\.html$/, "")}">`), `${page}: canonical link`);
    assert.ok(html.includes(`<meta name="robots" content="index, follow">`), `${page}: indexable`);
    assert.ok(html.includes(`<meta name="author" content="Victorious Tech Institute">`), `${page}: author`);
    assert.match(html, titlePattern, `${page}: descriptive title`);
    assert.ok(!html.includes('id="auth-gate"'), `${page}: no auth gate`);
    assert.ok(!html.includes("noindex"), `${page}: never noindexed`);
    const ld = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
    assert.ok(ld, `${page}: JSON-LD present`);
    const data = JSON.parse(ld[1]);
    assert.ok((data["@graph"] || []).some(node => node["@type"] === schemaPattern.source || node["@type"] === titlePattern.source || node["@type"] === (page === "about.html" ? "AboutPage" : "CollectionPage")), `${page}: expected structured data type`);
  }
});

test("public informational pages share canonical custom-domain social metadata", () => {
  for (const [page, path] of [
    ["index.html", "/"], ["about.html", "/about"], ["features.html", "/features"],
    ["library.html", "/library"], ["privacy.html", "/privacy"], ["terms.html", "/terms"],
    ["social.html", "/social"], ["cases.html", "/cases/"]
  ]) {
    const html = read(page);
    assert.ok(html.includes(`<link rel="canonical" href="${SITE}${path}">`), `${page}: canonical`);
    assert.ok(html.includes(`<meta property="og:url" content="${SITE}${path}">`), `${page}: og:url`);
    assert.ok(html.includes('<meta property="og:type" content="website">'), `${page}: og:type`);
    assert.ok(html.includes('<meta property="og:title"'), `${page}: og:title`);
    assert.ok(html.includes('<meta property="og:description"'), `${page}: og:description`);
    assert.match(html, /<meta property="og:image" content="https:\/\/firecounselai\.com\.ng\//, `${page}: og:image`);
    assert.ok(html.includes('<meta name="twitter:card" content="summary_large_image">'), `${page}: twitter card`);
    assert.match(html, /<meta name="twitter:image" content="https:\/\/firecounselai\.com\.ng\//, `${page}: twitter:image`);
  }
});

test("app screens stay out of search results with noindex meta tags", () => {
  for (const page of ["admin.html", "sas.html", "smas.html", "auth.html", "complete-profile.html", "ai.html", "examiner.html", "exam-results.html", "splash-preview.html", "student-workspace/index.html", "student-workspace/preview-profile.html", "assets/student-workspace/index.html"]) {
    assert.match(read(page), /<meta[^>]+name="robots"[^>]+content="noindex,nofollow"|<meta[^>]+content="noindex,nofollow"[^>]+name="robots"/,
      `${page} carries noindex,nofollow`);
  }
  assert.doesNotMatch(read("index.html"), /noindex/, "the home page is always indexable");
});

test("the public-files allowlist serves robots.txt, sitemap.xml, llms.txt, public pages and the IndexNow key", () => {
  const manifest = JSON.parse(read("public-files.json"));
  for (const file of ["robots.txt", "sitemap.xml", "llms.txt", "about.html", "features.html", "public-pages.css"]) {
    assert.ok(manifest.files.includes(file), `public-files.json: ${file}`);
  }
  const keyFile = manifest.files.find(file => /^[0-9a-f]{8,128}\.txt$/.test(file));
  assert.ok(keyFile, "public-files.json lists the IndexNow key file");
  const key = keyFile.replace(/\.txt$/, "");
  assert.equal(read(keyFile).trim(), key, "the key file body is exactly the key");
});

test("the root favicon Google shows in search results exists, is served, and is declared on every page", () => {
  // Google's favicon crawler looks for /favicon.ico plus a square <link rel="icon">
  // of at least 48px (48 or a multiple of 48). Without the root files the result
  // keeps Google's generic globe even though the browser tab shows the flame.
  const manifest = JSON.parse(read("public-files.json"));
  for (const file of ["favicon.ico", "favicon-48.png"]) {
    assert.ok(existsSync(resolve(root, file)), `${file} exists`);
    assert.ok(manifest.files.includes(file), `public-files.json serves ${file}`);
  }
  const ico = readFileSync(resolve(root, "favicon.ico"));
  assert.deepEqual([...ico.subarray(0, 4)], [0, 0, 1, 0], "favicon.ico is an ICON file");
  assert.ok(ico.readUInt16LE(4) >= 1, "favicon.ico embeds at least one image");
  const png = readFileSync(resolve(root, "favicon-48.png"));
  assert.deepEqual([...png.subarray(1, 4)], [0x50, 0x4e, 0x47], "favicon-48.png is a PNG");
  assert.equal(png.readUInt32BE(16), 48, "favicon-48.png is 48px wide");
  assert.equal(png.readUInt32BE(20), 48, "favicon-48.png is 48px tall");

  const pages = readdirSync(root).filter(file => file.endsWith(".html"));
  assert.ok(pages.length > 0, "root pages were found");
  for (const page of pages) {
    const html = read(page);
    assert.ok(html.includes('<link rel="icon" href="/favicon.ico"'), `${page}: declares /favicon.ico`);
    assert.ok(html.includes('sizes="48x48" href="/favicon-48.png"'), `${page}: declares the 48px PNG icon`);
    assert.ok(html.includes('sizes="192x192"'), `${page}: declares the 192px PNG icon`);
  }
  for (const shell of ["publications/index.html", "publications-app/index.html", "cases/index.html"]) {
    assert.ok(read(shell).includes('<link rel="icon" href="/favicon.ico"'), `${shell}: declares /favicon.ico`);
  }
});

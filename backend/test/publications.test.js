import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { once } from "node:events";
import { after, before, test } from "node:test";
import express from "express";
import { PGlite } from "@electric-sql/pglite";
import { createPublicationsRouter, createAdminPublicationsRouter, createPublicationPageHandlers } from "../src/routes/publications.js";
import { cardImage, renderPublicationsPage } from "../src/services/publications/render.js";
import { resolvePublicFile } from "../src/website.js";
import { PUBLICATION_CATEGORIES, slugify, shareUrls, seoDefaults, sanitizeHtml, renderMarkdown } from "../src/services/publications/core.js";
import { uploadToSupabaseStorage, supabaseStorageConfig } from "../src/services/publications/storage.js";

const migration = (file) => readFileSync(new URL(`../migrations/${file}`, import.meta.url), "utf8");
let db;
let pool;

before(async () => {
  db = new PGlite();
  for (const file of ["021_publications.sql", "022_seed_sample_publication.sql", "023_unpublish_sample_publication.sql"]) await db.exec(migration(file));
  await db.exec("CREATE TABLE IF NOT EXISTS site_images (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), file_name text, mime_type text, size_bytes bigint, data bytea, uploaded_by text)");
  let tail = Promise.resolve();
  async function acquire() {
    let release;
    const previous = tail;
    tail = new Promise((resolve) => { release = resolve; });
    await previous;
    return release;
  }
  async function query(text, values = []) { return db.query(text, values); }
  pool = {
    async query(text, values) { const release = await acquire(); try { return await query(text, values); } finally { release(); } },
    async connect() { const release = await acquire(); return { query, release }; }
  };
});
after(async () => { await db?.close(); });

const ENV = { PUBLIC_BASE_URL: "https://example.test" };
const verify = (req, res, next) => {
  const token = req.get("Authorization")?.replace("Bearer ", "");
  if (token === "admin") { req.user = { uid: "admin-1", email: "admin@example.invalid", admin: true }; return next(); }
  return res.status(401).json({ error: "Authentication required." });
};

async function serve(t) {
  const app = express();
  app.use(express.json({ limit: "2mb" }));
  app.use("/api/v1/publications", createPublicationsRouter({ poolProvider: () => pool, configured: () => true, env: ENV }));
  app.use("/api/v1/admin/publications", createAdminPublicationsRouter({ poolProvider: () => pool, verifyToken: verify, configured: () => true, env: ENV }));
  const pages = createPublicationPageHandlers({ poolProvider: () => pool, configured: () => true, env: ENV });
  app.get("/publications", pages.listing);
  app.get("/publications/:slug", pages.article);
  app.get("/sitemap.xml", pages.sitemap);
  app.get("/robots.txt", pages.robots);
  app.get("/llms.txt", pages.llms);
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise((resolve) => server.close(resolve)));
  return `http://127.0.0.1:${server.address().port}`;
}

const article = (title = "Understanding the Doctrine of Judicial Precedent in Nigerian Law") => ({
  title, category: "Constitution", author_name: "Fire Counsel AI",
  excerpt: "What precedent means for Nigerian courts.", content_markdown: "## Precedent\n\nCourts follow binding decisions of higher courts.",
  primary_keyword: "judicial precedent Nigeria", status: "published"
});

test("slugify makes readable SEO slugs", () => {
  assert.equal(slugify("Understanding the Doctrine of Judicial Precedent in Nigerian Law!"), "understanding-the-doctrine-of-judicial-precedent-in-nigerian-law");
  assert.equal(slugify("  "), "article");
});

test("share URLs carry the canonical article URL", () => {
  const links = shareUrls({ title: "T", excerpt: "E", url: "https://example.test/publications/t" });
  assert.match(links.whatsapp, /wa\.me\/\?text=/);
  assert.match(decodeURIComponent(links.whatsapp), /Read here: https:\/\/example\.test\/publications\/t/);
  assert.match(links.x, /twitter\.com\/intent\/tweet/);
  assert.match(links.linkedin, /linkedin\.com\/sharing\/share-offsite/);
  assert.match(links.telegram, /t\.me\/share\/url/);
  assert.match(links.email, /^mailto:/);
});

test("sanitised Markdown strips scripts and event handlers", () => {
  const html = renderMarkdown("# Hello\n\n<script>alert(1)</script>\n\n[click](javascript:alert(1))");
  assert.doesNotMatch(html, /<script|javascript:/i);
  assert.match(html, /<h1>Hello<\/h1>/);
  assert.doesNotMatch(sanitizeHtml('<p onclick="x()">hi</p>'), /onclick/);
});

test("SEO defaults generate title and description from content", () => {
  const { seoTitle, metaDescription } = seoDefaults({ title: "Valid Contract", excerpt: "", content_markdown: "Contracts need offer and acceptance." });
  assert.equal(seoTitle, "Valid Contract | Fire Counsel AI Publications");
  assert.match(metaDescription, /offer and acceptance/);
});

test("admin creates an article with a unique slug and the public API serves it", async (t) => {
  const base = await serve(t);
  const headers = { Authorization: "Bearer admin", "Content-Type": "application/json" };
  const first = await (await fetch(`${base}/api/v1/admin/publications`, { method: "POST", headers, body: JSON.stringify(article()) })).json();
  assert.equal(first.data.slug, "understanding-the-doctrine-of-judicial-precedent-in-nigerian-law");
  assert.equal(first.canonical_url, "https://example.test/publications/understanding-the-doctrine-of-judicial-precedent-in-nigerian-law");
  const second = await (await fetch(`${base}/api/v1/admin/publications`, { method: "POST", headers, body: JSON.stringify(article()) })).json();
  assert.equal(second.data.slug, "understanding-the-doctrine-of-judicial-precedent-in-nigerian-law-2");
  const publicArticle = await fetch(`${base}/api/v1/publications/${first.data.slug}`);
  assert.equal(publicArticle.status, 200);
  const list = await (await fetch(`${base}/api/v1/publications`)).json();
  assert.equal(list.data.total, 2); // the seeded sample article is a draft
});

test("changing a slug creates a permanent 301 and drafts stay private", async (t) => {
  const base = await serve(t);
  const headers = { Authorization: "Bearer admin", "Content-Type": "application/json" };
  const created = (await (await fetch(`${base}/api/v1/admin/publications`, { method: "POST", headers, body: JSON.stringify(article("Old Title Here")) })).json()).data;
  const draft = await fetch(`${base}/api/v1/admin/publications`, { method: "POST", headers, body: JSON.stringify({ ...article("Secret Draft"), status: "draft" }) });
  assert.equal((await draft.json()).data.status, "draft");
  await fetch(`${base}/api/v1/publications/secret-draft`).then((r) => assert.equal(r.status, 404));
  await fetch(`${base}/api/v1/admin/publications/${created.id}`, { method: "PUT", headers, body: JSON.stringify({ ...article("New Title Here"), slug: "new-title-here" }) });
  const moved = await fetch(`${base}/api/v1/publications/old-title-here`, { redirect: "manual" });
  assert.equal(moved.status, 301);
  assert.equal(moved.headers.get("location"), "https://example.test/publications/new-title-here");
  const page = await fetch(`${base}/publications/new-title-here`);
  assert.equal(page.status, 200);
  const html = await page.text();
  assert.match(html, /<title>New Title Here/);
  assert.match(html, /og:type" content="article"/);
  assert.match(html, /BlogPosting/);
  assert.match(html, /data-share/);
  assert.equal((await fetch(`${base}/publications/does-not-exist`)).status, 404);
  const sitemap = await (await fetch(`${base}/sitemap.xml`)).text();
  assert.match(sitemap, /\/publications\/new-title-here/);
  assert.match(sitemap, /<loc>https:\/\/example\.test\/about\.html<\/loc>/);
  assert.match(sitemap, /<loc>https:\/\/example\.test\/features\.html<\/loc>/);
  assert.match(sitemap, /<loc>https:\/\/example\.test\/library\.html<\/loc>/);
  assert.doesNotMatch(sitemap, /secret-draft/);
  const robots = await (await fetch(`${base}/robots.txt`)).text();
  assert.match(robots, /Sitemap: https:\/\/example\.test\/sitemap\.xml/);
  assert.match(robots, /User-agent: Google-Extended/);
  assert.match(robots, /User-agent: OAI-SearchBot/);
  assert.doesNotMatch(robots, /Disallow: \/publications/);
  const llms = await (await fetch(`${base}/llms.txt`)).text();
  assert.match(llms, /^# Fire Counsel Ai/m);
  assert.match(llms, /https:\/\/example\.test\/about\.html/);
});

test("share recording and delete remove the article everywhere", async (t) => {
  const base = await serve(t);
  const headers = { Authorization: "Bearer admin", "Content-Type": "application/json" };
  const created = (await (await fetch(`${base}/api/v1/admin/publications`, { method: "POST", headers, body: JSON.stringify(article("Delete Me")) })).json()).data;
  const share = await fetch(`${base}/api/v1/publications/delete-me/share`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ platform: "whatsapp" }) });
  assert.equal(share.status, 200);
  const analytics = await (await fetch(`${base}/api/v1/admin/publications/analytics`, { headers })).json();
  assert.ok(analytics.data.by_platform.some((row) => row.platform === "whatsapp"));
  await fetch(`${base}/api/v1/admin/publications/${created.id}`, { method: "DELETE", headers });
  assert.equal((await fetch(`${base}/api/v1/publications/delete-me`)).status, 404);
  assert.equal((await fetch(`${base}/publications/delete-me`)).status, 404);
});

test("non-admins cannot manage publications", async (t) => {
  const base = await serve(t);
  assert.equal((await fetch(`${base}/api/v1/admin/publications`)).status, 401);
  assert.equal((await fetch(`${base}/api/v1/admin/publications`, { headers: { Authorization: "Bearer student" } })).status, 401);
});

test("the seeded sample article is a draft: private, but still in the admin list", async (t) => {
  const base = await serve(t);
  assert.equal((await fetch(`${base}/publications/sample-article-delete-me`)).status, 404);
  assert.doesNotMatch(await (await fetch(`${base}/sitemap.xml`)).text(), /sample-article/);
  const headers = { Authorization: "Bearer admin" };
  const listed = await (await fetch(`${base}/api/v1/admin/publications?q=sample-article`, { headers })).json();
  assert.deepEqual(listed.data.articles.map((row) => row.status), ["draft"]);
  await fetch(`${base}/api/v1/admin/publications/${listed.data.articles[0].id}`, { method: "DELETE", headers });
  assert.equal((await (await fetch(`${base}/api/v1/admin/publications?q=sample-article`, { headers })).json()).data.articles.length, 0);
});

test("the sample is only unpublished while it is still the sample", async (t) => {
  const sample = new PGlite();
  t.after(() => sample.close());
  await sample.exec(migration("021_publications.sql"));
  await sample.exec(migration("022_seed_sample_publication.sql"));
  await sample.query("UPDATE publications SET title = 'My first real article'");
  await sample.exec(migration("023_unpublish_sample_publication.sql"));
  const { rows } = await sample.query("SELECT status, indexable FROM publications");
  assert.deepEqual(rows, [{ status: "published", indexable: true }]);
});

const attribute = (html, pattern) => new RegExp(pattern).exec(html)?.[1].replaceAll("&amp;", "&");

test("the listing names its own address and real files in every tag", async (t) => {
  const base = await serve(t);
  const html = await (await fetch(`${base}/publications`)).text();
  assert.equal(attribute(html, 'rel="canonical" href="([^"]+)"'), "https://example.test/publications");
  assert.match(html, /name="robots" content="index, follow"/, "non-empty listing is indexable");
  const emptyHtml = renderPublicationsPage({ articles: [], total: 0, env: {} });
  assert.match(emptyHtml, /name="robots" content="noindex, follow"/, "empty listing stays out of Google until articles are published");
  assert.match(emptyHtml, /href="\/about\.html"/);
  assert.match(emptyHtml, /href="\/features\.html"/);
  assert.equal(attribute(html, 'og:url" content="([^"]+)"'), "https://example.test/publications");
  assert.equal(attribute(html, 'og:image" content="([^"]+)"'), "https://example.test/assets/images/law-bg-dark.jpg");
  const data = [...html.matchAll(/ld\+json">(.*?)<\/script>/g)].map(([, json]) => JSON.parse(json));
  assert.deepEqual(data.map((item) => item.url), ["https://example.test/", "https://example.test/"]);
  assert.equal(data[1].logo, "https://example.test/assets/fire-counsel-192.png");
  const missing = await (await fetch(`${base}/publications/no-such-article`)).text();
  assert.equal(attribute(missing, 'rel="canonical" href="([^"]+)"'), "https://example.test/publications");
  // Without PUBLIC_BASE_URL the address must not come from the machine's own settings.
  assert.equal(attribute(renderPublicationsPage({ articles: [], total: 0, env: {} }), 'rel="canonical" href="([^"]+)"'), "https://fire-counsel-2.onrender.com/publications");
});

test("every category shows a card photo that exists in the site", () => {
  for (const category of [...PUBLICATION_CATEGORIES, "Anything else", undefined]) {
    const src = cardImage({ category }, ENV);
    assert.ok(resolvePublicFile(src), `${category}: ${src} is public`);
    assert.ok(existsSync(new URL(`../..${src}`, import.meta.url)), `${category}: ${src} exists`);
  }
  assert.equal(cardImage({ category: "Land", featured_image_url: "/media/a.png" }, ENV), "https://example.test/media/a.png");
});

test("an article kept out of search engines says so in its page", async (t) => {
  const base = await serve(t);
  const headers = { Authorization: "Bearer admin", "Content-Type": "application/json" };
  const create = (body) => fetch(`${base}/api/v1/admin/publications`, { method: "POST", headers, body: JSON.stringify(body) }).then((r) => r.json());
  const hidden = await create({ ...article("Not For Search"), indexable: false });
  const shown = await create(article("For Search"));
  assert.equal(hidden.data.created_by, "admin@example.invalid");
  assert.match(await (await fetch(`${base}/publications/${hidden.data.slug}`)).text(), /name="robots" content="noindex/);
  assert.match(await (await fetch(`${base}/publications/${shown.data.slug}`)).text(), /name="robots" content="index, follow"/);
});

test("older articles stay reachable through page links", async (t) => {
  const base = await serve(t);
  await pool.query(`INSERT INTO publications (slug, title, category, status, published_at)
    SELECT 'land-' || n, 'Land article ' || n, 'Land', 'published', '2026-01-01'::timestamptz FROM generate_series(1, 50) n`);
  const read = async (path) => { const response = await fetch(`${base}${path}`); return { status: response.status, html: await response.text() }; };
  const seen = new Set();
  let path = "/publications?category=Land";
  const visited = [];
  while (path) {
    visited.push(path);
    const { status, html } = await read(path);
    assert.equal(status, 200, path);
    assert.equal(attribute(html, 'rel="canonical" href="([^"]+)"'), `https://example.test${path}`);
    for (const [, slug] of html.matchAll(/pub-card-thumb" href="\/publications\/([^"]+)"/g)) seen.add(slug);
    path = attribute(html, 'rel="next" href="([^"]+)"');
  }
  assert.deepEqual(visited, ["/publications?category=Land", "/publications?category=Land&page=2", "/publications?category=Land&page=3"]);
  assert.equal(seen.size, 50, "every article is listed exactly once");
  assert.equal((await read("/publications?category=Land&page=4")).status, 404);
  for (const page of ["0", "-1", "abc", "1e400", "2&page=3"]) assert.equal((await read(`/publications?category=Land&page=${page}`)).status, 200, page);
  const search = (await read("/publications?q=Land+article&page=2")).html;
  assert.equal(attribute(search, 'rel="prev" href="([^"]+)"'), "/publications?q=Land+article");
  const api = await (await fetch(`${base}/api/v1/publications?category=Land&page=5`)).json();
  assert.deepEqual([api.data.page, api.data.total, api.data.articles.length], [5, 50, 2]);
});

test("Supabase Storage upload builds a public URL from the service key", async () => {
  assert.equal(supabaseStorageConfig({ SUPABASE_URL: "", SUPABASE_SERVICE_ROLE_KEY: "" }), null);
  let request;
  const url = await uploadToSupabaseStorage(Buffer.from("img"), "image/png", {
    env: { SUPABASE_URL: "https://proj.supabase.co/", SUPABASE_SERVICE_ROLE_KEY: "secret" },
    fetchImpl: async (u, opts) => { request = { u, opts }; return { ok: true }; }
  });
  assert.match(url, /https:\/\/proj\.supabase\.co\/storage\/v1\/object\/public\/publication-images\/.+\.png/);
  assert.equal(request.opts.headers.Authorization, "Bearer secret");
});

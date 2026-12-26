import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import test from "node:test";

const root = resolve(import.meta.dirname, "../..");
const read = path => readFileSync(resolve(root, path), "utf8");
const pages = ["index.html", "admin.html", "auth.html", "ai.html", "examiner.html", "complete-profile.html", "library.html", "exam-results.html", "sas.html"];
const integrations = [
  ["ai.html", ["ai-studio.mjs", "research-search.mjs", "presence.mjs", "auth-gate.mjs"]],
  ["examiner.html", ["examiner.mjs", "auth-gate.mjs"]],
  ["admin.html", ["auth-gate.mjs", "admin-auth.mjs", "admin-database.mjs", "admin-ai.mjs", "admin-courses.mjs", "admin-registrations.mjs", "admin-site.mjs", "admin-uploads.mjs", "admin-workstation.mjs", "admin-feedback.mjs", "admin-authorities.mjs", "presence.mjs"]],
  ["library.html", ["auth-gate.mjs", "library.mjs"]],
  ["exam-results.html", ["auth-gate.mjs"]],
  ["sas.html", ["auth-gate.mjs"]],
  ["auth.html", ["auth-page.mjs"]],
  ["complete-profile.html", ["complete-profile.mjs"]],
];

// Every private page wears the same lock screen as the AI studio. The public
// landing and sign-in pages must never be gated, or nobody could get in.
const gatedPages = ["ai.html", "examiner.html", "library.html", "exam-results.html", "sas.html", "admin.html"];
const publicPages = ["index.html", "auth.html", "complete-profile.html"];

// The Results Centre is also served at /exam-results/dashboard and
// /exam-results/<attempt id>, where the host keeps the browser URL and "./"
// would mean /exam-results/ — the gate would 404, leaving a private result page
// with no sign-in and no registration check. It therefore loads the gate from
// the site root, like every other URL in that file. An inline script is not an
// option: the API serves the page with a CSP of script-src 'self'.
const resultsGateStylesheet = '<link rel="stylesheet" href="/auth-gate.css">';
const resultsGateModule = '<script type="module" src="/auth-gate.mjs"></script>';

for (const page of gatedPages) {
  test(`${page} carries the shared sign-in gate`, () => {
    const html = read(page);
    for (const token of [
      'data-auth-gate="pending"',
      'id="auth-gate"',
      'id="auth-gate-status"',
      'id="auth-gate-message"',
      'id="auth-gate-signin"'
    ]) assert.ok(html.includes(token), `${page} includes ${token}`);
    if (page === "exam-results.html") {
      assert.ok(html.includes(resultsGateStylesheet), "the gate stylesheet is loaded from the site root");
      assert.ok(html.includes(resultsGateModule), "the gate module is loaded from the site root");
      assert.doesNotMatch(html, /type="module" src="\.\/auth-gate\.mjs"/, "a relative gate script would 404 on the pretty URL");
      assert.doesNotMatch(html, /href="\.\/auth-gate\.css"/, "a relative gate stylesheet would 404 on the pretty URL");
      assert.doesNotMatch(html, /<script>/, "the API serves this page with script-src 'self', so no inline script");
    } else {
      assert.ok(html.includes('<link rel="stylesheet" href="./auth-gate.css">'), `${page} includes the gate stylesheet`);
      assert.ok(html.includes('type="module" src="./auth-gate.mjs"'), `${page} includes the gate module`);
    }
  });
}

for (const page of publicPages) {
  test(`${page} is reachable without a sign-in`, () => {
    const html = read(page);
    assert.ok(!html.includes('id="auth-gate"'), `${page} has no gate markup`);
    assert.ok(!html.includes("data-auth-gate"), `${page} has no gate flag`);
  });
}

for (const [page, modules] of integrations) {
  test(`${page} loads its integration modules with every required DOM target`, () => {
    const html = read(page);
    const ids = new Set([...html.matchAll(/\bid="([^"]+)"/g)].map(match => match[1]));
    for (const module of modules) {
      const mounted = html.includes(`type="module" src="./${module}"`) || html.includes(`type="module" src="/${module}"`);
      assert.ok(mounted, `${module} is mounted`);
      for (const match of read(module).matchAll(/["']#([a-z][a-z-]+)["']/g)) {
        assert.ok(ids.has(match[1]), `${module}: #${match[1]} exists in ${page}`);
      }
    }
  });
}

for (const page of pages) {
  test(`${page} has unique IDs and all local script/style/image assets`, () => {
    const html = read(page);
    const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map(match => match[1]);
    assert.equal(new Set(ids).size, ids.length, "no duplicate IDs");
    for (const match of html.matchAll(/<(?:script|link|img)\b[^>]*(?:src|href)="([^"#]+)"/g)) {
      const url = match[1].split(/[?#]/)[0];
      if (/^https?:/.test(url)) continue;
      const normalized = url.replace(/^\.\//, "").replace(/^\//, "");
      assert.ok(existsSync(resolve(root, normalized)), `${url} exists`);
    }
  });
}

test("all core pages load shared side-aligned branding after their page styles, including static and dynamic footers", () => {
  for (const page of ["index.html", "admin.html", "auth.html", "ai.html", "examiner.html", "complete-profile.html", "sas.html"]) {
    const head = read(page).split("</head>")[0];
    const styles = [...head.matchAll(/<link\b[^>]*\brel="stylesheet"[^>]*>/g)].map(match => match[0]);
    assert.match(styles.at(-1), /href="\.\/branding\.css"/, `${page}: branding rules are loaded last`);
    assert.match(read(page), /fc-brand-lockup/, `${page}: the shared lockup is mounted`);
  }
  assert.match(read("site.js"), /footer-mark fc-brand-lockup/, "published JSON/footer rendering keeps the shared lockup");
  assert.match(read("public-files.json"), /"branding\.css"/, "public-files.json serves the shared stylesheet");
  for (const server of ["backend/src/website.js", "tools/dev_server.py", ".github/workflows/pages.yml"]) {
    assert.ok(read(server).includes("public-files.json"), `${server} loads the shared public-files.json manifest`);
  }
});

test("all page logos and PWA icons use the supplied flame instead of the retired gavel", () => {
  const image = "./assets/images/fire-counsel-flame.png";
  assert.ok(existsSync(resolve(root, image)));
  assert.ok(!existsSync(resolve(root, "assets/images/fire-counsel-brand.jpg")), "the old artwork is removed");
  for (const page of pages) {
    const html = read(page);
    // The Results Centre is also served from /exam-results/<attempt id>, where
    // "./" would mean /exam-results/, so its URLs are root-absolute.
    const mounted = html.includes(`src="${image}"`) || html.includes(`src="/${image.slice(2)}"`);
    assert.ok(mounted, `${page}: the supplied logo is mounted`);
    assert.doesNotMatch(html, /fire-counsel-brand\.jpg/);
  }
  for (const size of [192, 512]) {
    const icon = readFileSync(resolve(root, `assets/fire-counsel-${size}.png`));
    assert.equal(icon.readUInt32BE(16), size);
    assert.equal(icon.readUInt32BE(20), size);
  }
  assert.ok(read("sw.js").includes(image), "the new logo is included offline");
  assert.doesNotMatch(read("sw.js"), /fire-counsel-brand\.jpg/, "no removed asset breaks shell installation");
  assert.equal(JSON.parse(read("data/site-content.json")).brand.markImage, image);
});

test("retired local-study files and admin workspace tab remain permanently removed", () => {
  for (const removed of ["study.html", "workspace.css", "styles.css", "app.js", "workspace.mjs", "workspace-config.mjs", "admin-workspace.mjs", "study-materials.mjs", "student-profile.mjs"]) {
    assert.equal(existsSync(resolve(root, removed)), false, `${removed} stays deleted`);
  }
  const adminHtml = read("admin.html");
  assert.doesNotMatch(adminHtml, /data-panel="workspace"|id="panel-workspace"|admin-workspace\.mjs/);
});

test("AI welcome restores the original layout/animation without the requested status banners", () => {
  const html = read("ai.html");
  assert.doesNotMatch(html, /id="ai-search-status"/);
  assert.doesNotMatch(read("ai-studio.mjs"), /Ready\. Choose a tool|Web search selected|search results are not legal verification/);
  assert.match(html, /id="ai-status"[^>]*role="status"/, "actual API/auth/validation errors still have their live status region");
  assert.match(html, /id="ai-web-search"[^>]*checked/, "removing the banner never disables source-required search");
  assert.match(read("ai-page.css"), /fcLogoFlicker/);
  assert.match(read("ai-page.css"), /prefers-reduced-motion:reduce/);
  assert.match(read("ai.html"), /id="ai-workspace"/);
});

test("AI chat composer defaults to the normal chat box before any script runs", () => {
  // setMode() in ai-studio.mjs reveals the options a mode/task needs, but
  // the static markup must already be the normal chat: only "Search web"
  // visible, every case/notes/questions/mock-exam control hidden. When the
  // studio module failed to load (a missing allowlisted import), all of
  // those controls rendered over the chat box instead.
  const html = read("ai.html");
  const options = [...html.matchAll(/<label class="ai-option[^"]*"[^>]*data-for="([^"]+)"[^>]*>(.*?)<\/label>/gs)];
  assert.ok(options.length >= 9, "all composer options are present");
  for (const [whole, modes, body] of options) {
    const tag = whole.slice(0, whole.indexOf(">") + 1);
    // The one option plain chat (mode=chat, no task) shows is Search web:
    // data-for includes chat, it carries no data-task, and its
    // data-not-task only hides it for the mock-exam task.
    const isPlainChat = modes.split(" ").includes("chat") && !/\bdata-task=/.test(tag) && /\bdata-not-task="/.test(tag);
    assert.equal(/\bhidden\b/.test(tag), !isPlainChat,
      `option for "${modes}" (${body.slice(0, 40)}) starts ${isPlainChat ? "visible" : "hidden"}: ${tag}`);
  }
  assert.match(html, /id="ai-web-search"[^>]*checked/, "normal chat keeps web search on by default");
});

test("every admin navigation item has exactly one panel, with one initially visible", () => {
  const html = read("admin.html");
  const panels = [...html.matchAll(/<section\b[^>]*id="panel-([^"]+)"[^>]*>/g)];
  const tabs = [...html.matchAll(/data-panel="([^"]+)"/g)].map(match => match[1]);
  assert.deepEqual(panels.map(match => match[1]).sort(), tabs.sort());
  assert.equal(panels.filter(match => !/\bhidden\b/.test(match[0])).length, 1);
  assert.ok(tabs.includes("database"));
});

test("AI incident log has its own admin navigation, refresh/filter controls, and a confirmed per-record delete", () => {
  const html = read("admin.html");
  const source = read("admin-ai.mjs");
  assert.match(html, /data-panel="ai-incidents"[^>]*>.*?AI incident log/s);
  assert.match(html, /id="panel-ai-incidents"/);
  assert.match(html, /id="ai-incidents-refresh"/);
  assert.match(html, /id="ai-incident-origin"/);
  assert.match(source, /\/api\/v1\/admin\/ai\/incidents\/\$\{encodeURIComponent\(id\)\}/);
  assert.match(source, /Delete incident \$\{id\}\? This cannot be undone\./);
});

test("admin authority review reads only the authenticated queue and requires a checked source", () => {
  const html = read("admin.html");
  const source = read("admin-authorities.mjs");
  assert.ok(html.includes('type="module" src="./admin-authorities.mjs"'));
  assert.match(html, /id="panel-authorities"/);
  assert.match(html, /id="authority-source-filter"/);
  assert.match(source, /\/api\/v1\/admin\/intelligence\/candidates/);
  assert.match(source, /authClient\.apiRequest/);
  assert.match(source, /data-authority-source-verified/);
  assert.match(source, /I checked this source/);
  assert.match(source, /Approve and publish/);
  assert.doesNotMatch(source, /legal_authorities/);
  assert.doesNotMatch(source, /localStorage/);
});

test("admin feedback inbox uses the authenticated feedback admin API and cannot cross into student paths", () => {
  const html = read("admin.html");
  const source = read("admin-feedback.mjs");
  assert.ok(html.includes('type="module" src="./admin-feedback.mjs"'));
  assert.match(source, /\/api\/v1\/feedback\/admin\$\{/);
  assert.match(source, /\/api\/v1\/feedback\/admin\/\$\{encodeURIComponent\(id\)\}/);
  assert.doesNotMatch(source, /\/api\/v1\/admin\/feedback/);
  assert.match(source, /authClient\.apiRequest/);
  assert.doesNotMatch(source, /localStorage/);
});

test("admin AI panels never collect API keys and no longer show sample accounts or local quota drafts", () => {
  const html = read("admin.html");
  const admin = read("admin.js");
  assert.match(html, /<[^>]*id="publish-site"[^>]*\bdisabled\b/);
  assert.doesNotMatch(html, /id="provider-key"|type="password"/, "keys are set in Render, never typed into the page");
  assert.match(html, /AI_API_KEY/);
  assert.match(html, /VICTORIOUS_API_KEY/);
  assert.match(html, /Victorious Tech AI student key/);
  assert.match(html, /does not create student fallback/);
  assert.doesNotMatch(html, /SAMPLE ACCOUNTS|LOCAL DRAFT · NOT ENFORCED/);
  assert.doesNotMatch(admin, /DEMO_USERS|quota-preview/);
  const module = read("admin-ai.mjs");
  assert.doesNotMatch(module, /localStorage|sessionStorage/);
  assert.match(module, /\/api\/v1\/admin\/ai\/users/);
});

test("student AI studio talks only to the same-origin AI API and renders answers safely", async () => {
  const source = read("ai-studio.mjs");
  assert.doesNotMatch(source, /generativelanguage|openrouter\.ai\/api|localhost|AIza[0-9A-Za-z_-]{20}|sk-or-/i);
  assert.match(source, /\/api\/v1\/ai\/messages/);
  assert.match(source, /Fire Counsel Ai library:.*excerpt/);
  assert.match(source, /Fire Counsel Ai library lookup unavailable/);
  assert.match(source, /CHAT_LOADER_STEPS/);
  assert.match(source, /EXAM_LOADER_STEPS/);
  assert.match(source, /Your answer is on the way/);
  assert.match(source, /Your exam is on the way/);
  assert.match(source, /Analysing your question/);
  assert.match(source, /Weighing opposing arguments and applying the law to your facts/);
  assert.match(source, /Contract Law/);
  assert.match(source, /Constitutional Law/);
  assert.doesNotMatch(source, /Fire is coming/);
  assert.doesNotMatch(source, /you can leave this page; the answer is saved/);
  assert.match(source, /fc-thinking-dots/);
  const loaderCss = read("ai-page.css");
  assert.match(loaderCss, /\.fc-thinking-dots/);
  assert.match(loaderCss, /prefers-reduced-motion:reduce[^}]*fc-thinking-dots/);
  const { renderMarkdown, safeHref } = await import(resolve(root, "ai-markdown.mjs"));
  const html = renderMarkdown("**b** <script>alert(1)</script> [x](javascript:alert(1)) [ok](https://example.org/a)\n\n| a |\n|---|\n| <img src=x onerror=alert(1)> |");
  assert.doesNotMatch(html, /<script|<img|javascript:/i);
  assert.match(html, /<a href="https:\/\/example\.org\/a" target="_blank" rel="noopener noreferrer">ok<\/a>/);
  assert.match(html, /<table>/);
  assert.equal(safeHref("data:text/html,x"), null);
});

test("browser API helper enforces same-origin calls and does not embed a backend localhost URL", () => {
  const source = read("firebase/auth-client.mjs");
  assert.match(source, /url\.origin !== window\.location\.origin/);
  assert.match(source, /url\.pathname\.startsWith\("\/api\/"\)/);
  assert.doesNotMatch(source, /https?:\/\/(?:localhost|127\.0\.0\.1)/);
});

test("the AI page lists every function and links back from Fire Counsel pages", () => {
  const html = read("ai.html");
  for (const task of ["mnemonics", "flashcards", "summary", "irac", "explain", "library", "compare", "statute", "essay", "mock", "marker"]) {
    assert.match(html, new RegExp(`data-ai-task="${task}"`), `${task} is listed`);
  }
  for (const mode of ["chat", "case", "notes", "questions"]) assert.match(html, new RegExp(`data-ai-mode="${mode}"`));
  for (const tab of ["Must-Try", "What's New", "Advanced"]) assert.ok(html.includes(tab), tab);
  assert.match(html, /data-toggle-read="true"/, "read-aloud toggle is offered");
  assert.match(html, /id="fc-exam-timer"/, "mock exams have a countdown");
  assert.match(html, /auth\.html\?next=ai\.html/);
  assert.match(read("index.html"), /href="\.\/ai\.html"/);
  // Every chat task offered in the page is accepted by the server.
  const studio = read("backend/src/services/ai/studio.js");
  for (const match of html.matchAll(/data-ai-task="([a-z]+)"/g)) assert.match(studio, new RegExp(`\\b${match[1]}: \\{ label:`), `${match[1]} exists on the server`);
});

test("every core page shows the FIRE COUNSEL Ai fire preloader first, and the public manifest excludes retired files", () => {
  for (const page of ["index.html", "admin.html", "auth.html", "ai.html", "examiner.html", "complete-profile.html", "sas.html"]) {
    const html = read(page);
    const head = html.slice(0, html.indexOf("</head>"));
    assert.match(head, /<link[^>]*href="\.\/preloader\.css"/, `${page} loads the preloader styles in <head>`);
    const body = html.slice(html.indexOf("<body"));
    assert.ok(body.indexOf('id="fc-preloader"') < 300, `${page}: the preloader is the first thing in <body>`);
    assert.match(body, /class="fc-pre-mark"[^>]*fire-counsel-flame\.png/, `${page}: the brand flame from the AI chat is shown`);
    const wordmark = body.slice(body.indexOf('class="fc-pre-name">'), body.indexOf('<div class="fc-pre-tag">')).replace(/^[^>]*>|<[^>]*>/g, " ");
    assert.equal(wordmark.trim().split(/\s+/).join(" "), "FIRE COUNSEL Ai", `${page}: the loading screen says the name once`);
    assert.match(body, /<script src="\.\/preloader\.js"><\/script>/, `${page}: the preloader script runs`);
  }
  const css = read("preloader.css");
  assert.match(css, /fcPreFailsafe[^}]*10s|10s forwards/, "the preloader hides itself even without JavaScript");
  assert.match(css, /prefers-reduced-motion/);
  const manifest = JSON.parse(read("public-files.json"));
  for (const file of ["preloader.css", "preloader.js", "complete-profile.html", "complete-profile.mjs", "installation.mjs", "auth-gate.mjs", "auth-page.mjs"]) {
    assert.ok(manifest.files.includes(file), `${file} is listed in public-files.json`);
  }
  for (const retired of ["study.html", "workspace.css", "styles.css", "app.js", "workspace.mjs", "workspace-config.mjs", "admin-workspace.mjs", "student-profile.mjs"]) {
    assert.equal(manifest.files.includes(retired), false, `${retired} must not be in public-files.json`);
  }
  assert.equal(manifest.files.includes("firebase/firebase-config.example.mjs"), false, "example Firebase config stays excluded");
  assert.equal(manifest.files.includes("public-files.json"), false, "manifest file itself stays private");
});

test("Counsel Working Station is mounted next to the preserved uploader, uses same-origin APIs and never caches admin documents", () => {
  const html = read("admin.html"), source = read("admin-workstation.mjs");
  const manifest = JSON.parse(read("public-files.json"));
  for (const file of ["admin-workstation.mjs", "admin-workstation.css"]) {
    assert.ok(html.includes(`./${file}`));
    assert.ok(manifest.files.includes(file), `${file} is in public-files.json`);
  }
  for (const id of ["station-form", "station-output", "station-save-form", "station-approval", "station-incomplete", "classic-upload-panel", "upload-form", "upload-rows", "upload-viewer"]) assert.ok(html.includes(`id="${id}"`));
  assert.ok(manifest.files.includes("admin-network.mjs"), "admin-network.mjs is in public-files.json");
  assert.ok(source.includes('"./admin-network.mjs"'));
  assert.ok(read("admin-uploads.mjs").includes('"./admin-network.mjs"'));
  assert.match(source, /\/api\/v1\/admin\/workstation/);
  assert.doesNotMatch(source, /generativelanguage\.googleapis|api\.cloudflare\.com|localStorage|sessionStorage|indexedDB|localhost|127\.0\.0\.1/);
  assert.doesNotMatch(source, /innerHTML|insertAdjacentHTML/);
  assert.match(html, /ADMIN_GEMINI_API_KEY/); assert.match(html, /ADMIN_CLOUDFLARE_API_TOKEN/);
  assert.match(html, /different Gemini key from a separate Google project/);
  assert.ok(html.includes("Preferred admin AI provider — automatic fallback enabled"));
  assert.ok(html.includes("Prefer Admin Gemini") && html.includes("Prefer Cloudflare") && html.includes("Prefer Admin Groq"));
  for (const setting of ["ADMIN_GEMINI_MODELS", "ADMIN_GROQ_API_KEY", "ADMIN_GROQ_MODELS", "ADMIN_GROQ_TOKENS_PER_MINUTE"]) assert.ok(html.includes(setting));
  assert.ok(html.includes('id="station-model-tests"')); assert.match(source, /stationModel/);
  assert.match(html, /Case and past-question text processing automatically tries the next configured admin AI/);
  assert.doesNotMatch(html, /id="(?:admin-gemini-key|cloudflare-token)"|type="password"/);
});

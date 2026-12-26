import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "../..");
const read = (path) => readFileSync(resolve(root, path), "utf8");
const socialHref = "/student-workspace?tab=social";

test("Fire Counsel Social footer URL opens the real Student Workspace Social tab", () => {
  const app = read("student-workspace/src/App.tsx");
  assert.match(app, /'social'/, "Social is an accepted workspace tab");
  assert.match(app, /activeTab === 'social' && <SocialErrorBoundary><SocialPage/, "the Social tab renders the in-app community inside an error boundary");
  assert.match(app, /const VALID_TABS = new Set<WorkspaceTab>/, "the deep link is parsed by the workspace router");
  assert.match(read("student-workspace/src/lib/api.ts"), /student-workspace\?tab=\$\{encodeURIComponent\(tab\)\}/, "auth/registration return URLs preserve the Social tab");
});

test("homepage and shared footer data use the canonical Social deep link", () => {
  const content = JSON.parse(read("data/site-content.json"));
  const footerLink = content.footer.columns.flatMap((column) => column.items)
    .find((item) => item.label === "Fire Counsel Social");
  assert.deepEqual(footerLink, { label: "Fire Counsel Social", href: socialHref });
  assert.ok(read("index.html").includes(`href="${socialHref}">Fire Counsel Social</a>`), "homepage static footer fallback includes Social");

  const defaults = read("backend/src/routes/sitePages.js");
  assert.ok(defaults.includes(`{ label: "Fire Counsel Social", href: "${socialHref}" }`), "shared site footer default targets the Social tab");
  assert.doesNotMatch(defaults, /href: ["']\.\/social\.html/, "no default shared footer points to the retired, unserved page");
});

test("every navigational site footer includes Fire Counsel Social", () => {
  const pages = [
    "about.html",
    "features.html",
    "terms.html",
    "privacy.html",
    "ai.html",
    "examiner.html",
    "exam-results.html",
    "cases.html",
    "complete-profile.html",
    "complete-profile-preview.html",
    "admin.html",
    "sas.html",
  ];
  for (const page of pages) {
    const html = read(page);
    assert.ok(html.includes(`href="${socialHref}"`), `${page} footer points to Social`);
    assert.ok(html.includes("Fire Counsel Social"), `${page} footer labels the destination`);
  }
});

test("old published homepage footer entries are repaired and missing Social links are restored", () => {
  const source = read("site.js");
  assert.match(source, /const FIRE_COUNSEL_SOCIAL_HREF = "\/student-workspace\?tab=social"/);
  assert.match(source, /function ensureSocialLink\(items\)/);
  assert.match(source, /socialColumn\.items = ensureSocialLink\(socialColumn\.items\)/);
  assert.match(source, /communityColumn\.items = ensureSocialLink\(communityColumn\.items\)/);
});

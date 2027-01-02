import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import test from "node:test";

const root = resolve(import.meta.dirname, "../..");
const read = path => readFileSync(resolve(root, path), "utf8");
const mjs = read("admin-registrations.mjs");
const html = read("admin.html");

test("the Admin Studio shows the registrations students completed, and stores nothing itself", () => {
  assert.ok(html.includes('data-panel="registrations"'), "the studio has a Student registrations tab");
  assert.ok(html.includes('id="panel-registrations"'), "the panel exists");
  assert.ok(html.includes('type="module" src="./admin-registrations.mjs"'), "the module is mounted");
  assert.match(mjs, /\/api\/v1\/admin\/registrations/, "records are read from the server");
  assert.match(mjs, /\/api\/v1\/admin\/registrations\/export/, "the export comes from the server");
  // The only writes are the audited SAS password-reset and account wipe.
  assert.ok(!mjs.includes('method: "PATCH"'), "profile corrections stay in the audited Student Administration Suite");
  assert.match(mjs, /\/password-reset/, "the panel can send a password-reset email through SAS");
  assert.match(mjs, /method: "DELETE"[\s\S]{0,200}confirm_email/, "wiping requires typing the student's email");
  assert.match(html, /id="registrations-wipe"/, "the wipe control exists");
  assert.match(html, /id="registrations-reset-password"/, "the password-reset control exists");
  assert.match(html, /Student Administration Suite<\/a>/, "corrections still point at the audited suite");
});

test("the panel is locked until the server verifies the administrator", () => {
  assert.match(mjs, /verified = state === "verified" && Boolean\(authClient\)/);
  assert.match(mjs, /if \(!verified\) return;/, "no request leaves the browser before the admin claim is verified");
  assert.match(mjs, /setEnabled\(false\)/);
  const route = read("backend/src/routes/adminRegistrations.js");
  assert.match(route, /router\.use\(verifyToken, requireAdmin\)/, "the server requires the Firebase admin claim");
  assert.match(route, /Cache-Control", "no-store"/);
});

test("every rendered registration value is escaped", () => {
  assert.match(mjs, /import \{ escapeHTML \} from \"\.\/admin-escape\.mjs\"/, "escaping comes from the shared module");
  assert.ok(!/\$\{student\.[a-z_]+\}/.test(mjs.replace(/escapeHTML\([^)]*\)/g, "")), "no raw student value reaches innerHTML");
});

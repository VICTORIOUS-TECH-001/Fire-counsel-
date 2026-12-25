import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = path => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");

test("Log In sends existing accounts in and new accounts to their registration", () => {
  const page = read("auth-page.mjs");
  assert.match(page, /const loginMode = authMode === "login"/);
  assert.match(page, /const signupMode = authMode === "signup"/);
  // A confirmed, finished profile in Log In mode continues without a second click.
  assert.match(page, /if \(result\.redirect \|\| \(loginMode && result\.verified\)\)/);
  // No account yet: Log In says so and opens the registration form, which is
  // what creates the student record. There is no separate sign-up detour.
  assert.match(page, /loginMode && body\.code === "PROFILE_NOT_CREATED"/);
  assert.match(page, /No FIRE COUNSEL Ai account was found for \$\{userLabel\}/);
  assert.doesNotMatch(page, /auth\.html\?mode=signup&notice=no-account/);
  assert.doesNotMatch(read("index.html"), /hero-login"[^>]*href="\.\/auth\.html"/);
});

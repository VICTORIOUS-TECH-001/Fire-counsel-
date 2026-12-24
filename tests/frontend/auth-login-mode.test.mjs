import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = path => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");

test("Log In sends existing accounts in and missing accounts to sign-up", () => {
  const page = read("auth-page.mjs");
  assert.match(page, /const loginMode = authMode === "login"/);
  assert.match(page, /const signupMode = authMode === "signup"/);
  // A confirmed profile in Log In mode continues without a second click.
  assert.match(page, /if \(loginMode && result\.verified\)/);
  // No account yet: Log In redirects to sign-up with a notice; sign-up never redirects back.
  assert.match(page, /body\.code === "PROFILE_NOT_CREATED" && loginMode/);
  assert.match(page, /\.\/auth\.html\?mode=signup&notice=no-account/);
  assert.doesNotMatch(read("index.html"), /hero-login"[^>]*href="\.\/auth\.html"/);
});

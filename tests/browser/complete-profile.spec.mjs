import { test, expect, expectNoHorizontalOverflow, json, stubAuth, student } from "./fixtures.mjs";
import { startProfileApi } from "./real-api.mjs";

// The page and the server must agree on every field name and every answer, so
// these tests use the real profile API and not a copy of it.
const DRAFT_KEY = "fire-counsel-profile-draft-v1";
let api;
test.beforeEach(async ({ page }) => {
  api = await startProfileApi();
  await api.pool.query("INSERT INTO universities (name, slug, state) VALUES ('Delta Test University', 'delta-test', 'Delta')");
  await stubAuth(page, { user: student });
  await api.connect(page);
});
test.afterEach(() => api.close());

const stored = async () => (await api.pool.query("SELECT * FROM app_users WHERE firebase_uid = $1", [student.uid])).rows[0];
const status = page => page.locator("#cp-status");
const fieldError = (page, name) => page.locator(`[data-error-for="${name}"]`);

async function registerBrowser(page) {
  await page.goto("/complete-profile.html");
  await page.locator("#cp-install-accept").check();
  await page.locator("#cp-install-save").click();
  await expect(page.locator("#cp-form")).toBeVisible();
}

async function fillForm(page) {
  await page.locator("#cp-phone").fill("0803 123 4567");
  await page.locator("#cp-institution").fill("delta test");
  await page.locator("#cp-institution-pick").selectOption({ label: "Delta Test University — Delta" });
  await page.locator("#cp-faculty").fill("Law");
  await page.locator("#cp-department").fill("Private Law");
  await page.locator("#cp-programme").fill("LL.B");
  await page.locator("#cp-level").selectOption("Postgraduate");
  await page.locator("#cp-session").selectOption({ index: 1 });
  await page.locator("#cp-state").selectOption("Delta");
  await page.locator("#cp-lga").selectOption("Warri South");
  await page.locator("#cp-purpose").selectOption("all");
  await page.locator("#cp-mode").selectOption("reading");
  await page.locator("#cp-accuracy").check();
  await page.locator("#cp-terms").check();
}

test("a new student registers from the dashboard to a student ID", async ({ page }) => {
  await page.goto("/complete-profile.html");
  await expect(page).toHaveURL(/\/complete-profile\.html$/);
  // The button the student is left with points at their own dashboard.
  await expect(page.locator("#cp-dashboard")).toHaveAttribute("href", "./student-workspace");

  // Nothing is created before the student accepts what binds the account.
  await expect(page.locator("#cp-install")).toBeVisible();
  await expect(page.locator("#cp-form")).toBeHidden();
  await page.locator("#cp-install-save").click();
  await expect(page.locator("#cp-form")).toBeHidden();
  expect(await stored()).toBeUndefined();

  await page.locator("#cp-install-accept").check();
  await page.locator("#cp-install-save").click();
  await expect(page.locator("#cp-full-name")).toHaveValue(student.displayName);
  await expect(page.locator("#cp-install")).toBeHidden();
  for (const box of ["#cp-institution-request-wrap", "#cp-lga-request-wrap"]) await expect(page.locator(box), "only for what is not listed").toBeHidden();
  await fillForm(page);
  await expect(page.locator("#cp-progress-text")).toHaveText("100% Complete");
  await page.locator("#cp-submit").click();

  await expect(page.locator("#cp-done-id")).toHaveText(/^FC-\d{4}-[A-Z2-9]{8}$/);
  const account = await stored();
  expect(account).toMatchObject({
    full_name: student.displayName, phone_number: "+2348031234567", state_of_origin: "Delta", local_government_area: "Warri South",
    faculty: "Law", department: "Private Law", programme: "LL.B", academic_level: "Postgraduate",
    learning_purpose: "all", preferred_learning_mode: "reading", profile_completed: true
  });
  await expect(page.locator("#cp-done-id")).toHaveText(account.fire_counsel_student_id);
  expect(await page.evaluate(key => localStorage.getItem(key), DRAFT_KEY), "no personal details stay behind").toBeNull();

  // The dashboard is open from now on, and the page says so.
  await page.goto("/complete-profile.html");
  await expect(status(page)).toHaveText("Your profile is already complete.");
  await expect(page.locator("#cp-form")).toBeHidden();
});

test("an unfinished registration comes back from the server, and from the draft when the server missed it", async ({ page }) => {
  await registerBrowser(page);
  const saved = page.waitForResponse(response => response.url().endsWith("/registration") && response.ok());
  await fillForm(page);
  await saved;
  await expect.poll(async () => (await stored()).preferred_learning_mode).toBe("reading");

  await page.evaluate(key => localStorage.removeItem(key), DRAFT_KEY);
  await page.reload();
  await expect(page.locator("#cp-phone")).toHaveValue("+2348031234567");
  await expect(page.locator("#cp-institution")).toHaveValue("Delta Test University");
  await expect(page.locator("#cp-level")).toHaveValue("Postgraduate");
  await expect(page.locator("#cp-state")).toHaveValue("Delta");
  await expect(page.locator("#cp-lga")).toHaveValue("Warri South");
  await expect(page.locator("#cp-terms"), "consent is never assumed").not.toBeChecked();

  // The connection drops: what is typed now is only in this browser.
  await page.route("**/api/v1/profile/registration", route => route.abort());
  await page.locator("#cp-state").selectOption("Federal Capital Territory");
  await page.locator("#cp-lga").selectOption("__other__");
  await page.locator("#cp-lga-request").fill("New Council");
  await page.locator("#cp-institution").fill("Coast");
  await expect(page.locator("#cp-institution-request-wrap")).toBeVisible();
  await page.locator("#cp-institution-request").fill("Coast University");
  await page.reload();
  await expect(page.locator("#cp-state")).toHaveValue("Federal Capital Territory");
  await expect(page.locator("#cp-lga")).toHaveValue("__other__");
  await expect(page.locator("#cp-lga-request")).toHaveValue("New Council");
  await expect(page.locator("#cp-institution")).toHaveValue("Coast");
  await expect(page.locator("#cp-institution-request")).toHaveValue("Coast University");
});

test("a refused value is explained beside its field, and a refused registration in full", async ({ page }) => {
  await registerBrowser(page);
  await fillForm(page);
  await page.locator("#cp-phone").fill("12");
  await page.locator("#cp-submit").click();
  await expect(fieldError(page, "phone_number")).toContainText("valid Nigerian phone number");
  await expect(status(page)).toHaveText("Please fix the highlighted fields before continuing.");

  // Only the server knows that the institution has been taken off the list.
  await api.pool.query("UPDATE universities SET is_active = false");
  await page.locator("#cp-phone").fill("08031234567");
  await page.locator("#cp-submit").click();
  await expect(fieldError(page, "institution")).toContainText("That institution is not currently listed.");

  await api.pool.query("UPDATE universities SET is_active = true");
  await api.pool.query("INSERT INTO sas_settings (key, value) VALUES ('registration_open', 'false') ON CONFLICT (key) DO UPDATE SET value = 'false'");
  await page.locator("#cp-submit").click();
  await expect(page.locator("#cp-submit-error")).toContainText("registration is currently paused");
  await expect(status(page)).toHaveText("Save failed — you are not registered yet.");
  expect((await stored()).profile_completed).toBe(false);
});

test("a student with a new browser is told what to do, and after a reset gets the same profile back", async ({ page, context }) => {
  await registerBrowser(page);
  await fillForm(page);
  await page.locator("#cp-submit").click();
  await expect(page.locator("#cp-done-id")).toHaveText(/^FC-/);
  const id = (await stored()).fire_counsel_student_id;
  await api.pool.query("UPDATE app_users SET full_name = 'Ada Obi'");

  // The dashboard reads the main site's real Firebase session — this test
  // drives the registration API, not Google — so its page always resolves to
  // signed-out and replaces itself to sign-in whenever it wins that race.
  // Clearing its storage and navigating this page instead would sometimes be
  // superseded. Continue in a fresh page of the same browser, as if the
  // student had reopened the app after clearing its data.
  await page.waitForURL(/\/student-workspace$/);
  await page.evaluate(() => localStorage.clear());
  await page.close();
  page = await context.newPage();
  await stubAuth(page, { user: student });
  await api.connect(page);
  await page.goto("/complete-profile.html");
  await expect(status(page)).toContainText("ask a FIRE COUNSEL Ai administrator to reset it");
  await expect(page.locator("#cp-install")).toBeHidden();

  await api.pool.query("DELETE FROM student_account_installations"); // the administrator's reset
  api.signedInAgo(60);
  await page.reload();
  await page.locator("#cp-install-accept").check();
  await page.locator("#cp-install-save").click();
  await expect(status(page)).toContainText("Sign in again with the same Google account");
  await page.locator("#cp-install-save").click();
  await page.waitForURL(/\/auth\?next=complete-profile$/);

  api.signedInAgo(0);
  await page.goto("/complete-profile.html");
  await page.locator("#cp-install-accept").check();
  await page.locator("#cp-install-save").click();
  await expect(status(page)).toHaveText("Your profile is already complete.");
  await expect(page.locator("#cp-done-id")).toHaveText(id);
  expect((await stored()).full_name).toBe("Ada Obi");
});

test("only the profile service sends a student to the registration", async ({ page }) => {
  // The website without its API answers 404 to everything.
  await page.route("**/api/v1/profile", route => json(route, { error: "Not found" }, 404));
  let asked = page.waitForResponse("**/api/v1/profile");
  await page.goto("/complete-profile.html");
  await (await asked).finished();
  // Without a profile service there is nothing that can be saved. Stay on the
  // page with an explanation, but never offer an unsavable form.
  await expect(page).toHaveURL(/\/complete-profile\.html$/);
  await expect(page.locator("#cp-form")).toBeHidden();
  await expect(page.locator("#cp-install")).toBeHidden();
  await expect(status(page)).toContainText("could not reach your profile service");

  // Registration is switched off on the server: say so, and offer no form that cannot be saved.
  await page.route("**/api/v1/profile", route => json(route, { error: "Not enabled", code: "STUDENT_PROFILES_DISABLED" }, 503));
  await page.goto("/complete-profile.html");
  await expect(status(page)).toContainText("not open yet");
  await expect(page.locator("#cp-form")).toBeHidden();
  await expect(page.locator("#cp-install")).toBeHidden();

  // A missing/partial Neon schema is also unavailable, never a reason to show
  // a form whose registration request would fail.
  await page.route("**/api/v1/profile", route => json(route, { error: "Migration required", code: "SCHEMA_NOT_READY" }, 503));
  await page.goto("/complete-profile.html");
  await expect(status(page)).toContainText("could not reach your profile service");
  await expect(status(page)).toHaveAttribute("data-code", "SCHEMA_NOT_READY");
  await expect(page.locator("#cp-form")).toBeHidden();
  await expect(page.locator("#cp-install")).toBeHidden();
});

test("a visitor who is not signed in goes to the sign-in page and back", async ({ page }) => {
  await stubAuth(page);
  await page.goto("/complete-profile.html");
  await expect(page).toHaveURL(/\/auth\?next=complete-profile$/);
});

test("the registration fits small and large screens", async ({ page }) => {
  await page.goto("/complete-profile.html");
  await expect(page.locator("#cp-install")).toBeVisible();
  for (const step of ["#cp-install", "#cp-form"]) {
    await expect(page.locator(step)).toBeVisible();
    for (const width of [320, 390, 768, 1440]) {
      await page.setViewportSize({ width, height: 844 });
      await expectNoHorizontalOverflow(page);
      await expect(page.locator(".cp-mobile-brand")).toBeVisible({ visible: width < 960 });
    }
    if (step === "#cp-install") {
      await page.locator("#cp-install-accept").check();
      await page.locator("#cp-install-save").click();
    }
  }
});

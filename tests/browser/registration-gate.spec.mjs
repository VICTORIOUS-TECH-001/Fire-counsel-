import { test, expect, json, stubAuth, student, admin, expectNoHorizontalOverflow } from "./fixtures.mjs";
import { startProfileApi } from "./real-api.mjs";

const incomplete = { data: { full_name: student.displayName, email: student.email, installation: { registered: true }, registration: { completed: false, missing: ["faculty", "terms_consent"] } } };
const complete = { data: { full_name: student.displayName, email: student.email, email_verified: true, installation: { registered: true, bound_at: "2026-02-01T09:00:00Z", last_seen_at: "2026-02-02T09:00:00Z" }, plan: { name: "Standard" }, registration: {
  completed: true, missing: [], fire_counsel_student_id: "FC-2026-AB12CD34", full_name: "Ada Obi", preferred_name: "Ada",
  phone_number: "+2348031234567", institution_name: "University of Nigeria, Nsukka", faculty: "Law", department: "Public Law",
  programme: "LL.B", level: "300 Level", academic_session: "2026/2027", state_of_origin: "Enugu",
  local_government_area: "Nsukka", learning_purpose: "all", preferred_learning_mode: "reading", terms_accepted: true
} } };

const GATED = ["/study.html#dashboard", "/ai.html", "/library.html", "/examiner.html", "/exam-results.html", "/student-dashboard.html"];

test("every private student page sends an unfinished registration back to the form", async ({ page }) => {
  await stubAuth(page, { user: student });
  await page.route("**/api/v1/profile", route => json(route, incomplete));
  for (const target of GATED) {
    await page.goto(target);
    // These are full pages with their own data; the redirect lands after the
    // auth state and the profile answer, so allow for a loaded test run.
    await expect(page, `${target} redirects`).toHaveURL(/\/complete-profile\.html\?next=/, { timeout: 20000 });
  }
});

test("a saved result keeps its own address through the registration detour", async ({ page }) => {
  await stubAuth(page, { user: student });
  await page.route("**/api/v1/profile", route => json(route, incomplete));
  const attempt = "ee3e4567-e89b-42d3-a456-426614174001";
  // The Results Centre is published at /exam-results/<attempt id> but served by
  // exam-results.html, so the gate must still know which page it is on — and
  // must send the student back to the same result afterwards, not to study.html.
  await page.goto(`/exam-results/${attempt}`);
  await expect(page).toHaveURL(new RegExp(`/complete-profile\\.html\\?next=exam-results\\.html%3Fattempt%3D${attempt}$`), { timeout: 20000 });
  await page.goto("/exam-results/dashboard");
  await expect(page).toHaveURL(/\/complete-profile\.html\?next=exam-results\.html%3Fview%3Dlist$/, { timeout: 20000 });
});

test("no fragment keeps an unfinished student out of the registration form", async ({ page }) => {
  await stubAuth(page, { user: student });
  await page.route("**/api/v1/profile", route => json(route, incomplete));
  // The old rule let study.html#profile stay open; the account settings are not
  // a way around an unfinished registration any more.
  await page.goto("/study.html#profile");
  await expect(page).toHaveURL(/\/complete-profile\.html\?next=study\.html%23profile$/);
});

test("a finished registration opens every page", async ({ page }) => {
  await stubAuth(page, { user: student });
  await page.route("**/api/v1/profile", route => json(route, complete));
  for (const target of GATED) {
    await page.goto(target);
    await expect(page.locator("body"), `${target} unlocks`).toHaveAttribute("data-auth-gate", "unlocked");
    await expect(page, `${target} stays open`).toHaveURL(new RegExp(`${target.split("#")[0].replace("/", "\/").replace(".", "\.")}`));
  }
});

test("an administrator is never sent to the student registration form", async ({ page }) => {
  await stubAuth(page, { user: admin });
  await page.route("**/api/v1/profile", route => json(route, incomplete));
  await page.goto("/study.html#dashboard");
  await expect(page.locator("body")).toHaveAttribute("data-auth-gate", "unlocked");
  await expect(page).toHaveURL(/\/study\.html#dashboard$/);
});

test("the student dashboard opens on a finished registration and shows the server's record", async ({ page }) => {
  await stubAuth(page, { user: student });
  await page.route("**/api/v1/profile", route => json(route, complete));
  await page.route("**/api/v1/exam-results**", route => json(route, { data: { summary: { total: 2, completed: 2, average_percentage: 61.5, best_percentage: 70 } } }));
  await page.route("**/api/v1/ai/me", route => json(route, { data: { allowance: { remaining: 12 } } }));
  await page.goto("/student-dashboard.html");

  await expect(page.locator("body")).toHaveAttribute("data-auth-gate", "unlocked");
  await expect(page.locator("#sd-student-id")).toHaveText("FC-2026-AB12CD34");
  await expect(page.locator("#sd-greeting")).toHaveText("Welcome back, Ada");
  await expect(page.locator("#sd-identity-list")).toContainText("University of Nigeria, Nsukka");
  await expect(page.locator("#sd-identity-list")).toContainText("300 Level");
  await expect(page.locator("#sd-registration-state")).toContainText("Complete");
  await expect(page.locator("#sd-progress-track")).toHaveAttribute("aria-valuenow", "100");
  await expect(page.locator("#sd-account-list")).toContainText("student@example.invalid");
  await expect(page.locator("#sd-study-list")).toContainText("Examinations marked");
  await expect(page.locator("#sd-study-list")).toContainText("12");
  await expect(page.locator(".sd-tool-grid .sd-tool")).toHaveCount(6);
});

test("the dashboard is closed to an unfinished registration and points at the form", async ({ page }) => {
  await stubAuth(page, { user: student });
  await page.route("**/api/v1/profile", route => json(route, incomplete));
  await page.goto("/student-dashboard.html");
  await expect(page).toHaveURL(/\/complete-profile\.html\?next=student-dashboard\.html$/);
});

test("a profile service that cannot answer is explained, and the study tools stay reachable", async ({ page }) => {
  await stubAuth(page, { user: student });
  await page.route("**/api/v1/profile", route => json(route, { error: "Student profiles are not enabled.", code: "STUDENT_PROFILES_DISABLED" }, 503));
  await page.goto("/student-dashboard.html");
  await expect(page.locator("#sd-trouble")).toBeVisible();
  await expect(page.locator("#sd-trouble-message")).toContainText("STUDENT_PROFILES_ENABLED");
  await expect(page.locator("#sd-grid")).toBeHidden();
  await expect(page.locator("#sd-trouble")).toContainText("Open study workspace");
  // And the private pages themselves are not trapped by a service that is off.
  await page.goto("/study.html#dashboard");
  await expect(page.locator("body")).toHaveAttribute("data-auth-gate", "unlocked");
});

test("a visitor who is not signed in is sent to sign in and back to the dashboard", async ({ page }) => {
  await stubAuth(page);
  await page.goto("/student-dashboard.html");
  await expect(page).toHaveURL(/\/auth\.html\?next=student-dashboard\.html$/);
});

test("the dashboard fits a phone and a desktop without horizontal overflow", async ({ page }) => {
  await stubAuth(page, { user: student });
  await page.route("**/api/v1/profile", route => json(route, complete));
  await page.goto("/student-dashboard.html");
  await expect(page.locator("#sd-grid")).toBeVisible();
  for (const width of [320, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await expectNoHorizontalOverflow(page);
  }
});

test("a real registration lands the student on their own dashboard", async ({ page }) => {
  const api = await startProfileApi();
  try {
    await api.pool.query("INSERT INTO universities (name, slug, state) VALUES ('Delta Test University', 'delta-test', 'Delta')");
    await stubAuth(page, { user: student });
    await api.connect(page);
    await page.goto("/student-dashboard.html");
    // No record yet: the dashboard sends the student to the form.
    await expect(page).toHaveURL(/\/complete-profile\.html\?next=student-dashboard\.html$/);
    await page.locator("#cp-install-accept").check();
    await page.locator("#cp-install-save").click();
    await expect(page.locator("#cp-form")).toBeVisible();
    await page.locator("#cp-phone").fill("0803 123 4567");
    await page.locator("#cp-institution").fill("delta test");
    await page.locator("#cp-institution-pick").selectOption({ label: "Delta Test University — Delta" });
    await page.locator("#cp-faculty").fill("Law");
    await page.locator("#cp-department").fill("Public Law");
    await page.locator("#cp-programme").fill("LL.B");
    await page.locator("#cp-level").selectOption("Postgraduate");
    await page.locator("#cp-session").selectOption({ index: 1 });
    await page.locator("#cp-state").selectOption("Delta");
    await page.locator("#cp-lga").selectOption("Warri South");
    await page.locator("#cp-purpose").selectOption("all");
    await page.locator("#cp-mode").selectOption("reading");
    await page.locator("#cp-accuracy").check();
    await page.locator("#cp-terms").check();
    await page.locator("#cp-submit").click();
    await expect(page.locator("#cp-done-id")).toHaveText(/^FC-\d{4}-[A-Z2-9]{8}$/);
    await expect(page).toHaveURL(/\/student-dashboard\.html$/);
    await expect(page.locator("#sd-student-id")).toHaveText(/^FC-\d{4}-[A-Z2-9]{8}$/);
    await expect(page.locator("#sd-registration-state")).toContainText("Complete");
    await expect(page.locator("#sd-identity-list")).toContainText("Delta Test University");
  } finally { await api.close(); }
});

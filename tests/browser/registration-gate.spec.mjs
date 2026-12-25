import { test, expect, json, stubAuth, student, admin, expectNoHorizontalOverflow } from "./fixtures.mjs";
import { startProfileApi } from "./real-api.mjs";

const incomplete = { data: { full_name: student.displayName, email: student.email, installation: { registered: true }, registration: { completed: false, missing: ["faculty", "terms_consent"] } } };
const complete = { data: { full_name: student.displayName, email: student.email, email_verified: true, installation: { registered: true, bound_at: "2026-02-01T09:00:00Z", last_seen_at: "2026-02-02T09:00:00Z" }, plan: { name: "Standard" }, registration: {
  completed: true, missing: [], fire_counsel_student_id: "FC-2026-AB12CD34", full_name: "Ada Obi", preferred_name: "Ada",
  phone_number: "+2348031234567", institution_name: "University of Nigeria, Nsukka", faculty: "Law", department: "Public Law",
  programme: "LL.B", level: "300 Level", academic_session: "2026/2027", state_of_origin: "Enugu",
  local_government_area: "Nsukka", learning_purpose: "all", preferred_learning_mode: "reading", terms_accepted: true
} } };

// The private student pages that carry the shared gate. The student dashboard
// is a separate app at /student-workspace and is covered below.
const GATED = ["/ai.html", "/library.html", "/examiner.html", "/exam-results.html"];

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
  // must send the student back to the same result afterwards.
  await page.goto(`/exam-results/${attempt}`);
  await expect(page).toHaveURL(new RegExp(`/complete-profile\\.html\\?next=exam-results\\.html%3Fattempt%3D${attempt}$`), { timeout: 20000 });
  await page.goto("/exam-results/dashboard");
  await expect(page).toHaveURL(/\/complete-profile\.html\?next=exam-results\.html%3Fview%3Dlist$/, { timeout: 20000 });
});

test("an examination invitation survives the registration detour", async ({ page }) => {
  await stubAuth(page, { user: student });
  await page.route("**/api/v1/profile", route => json(route, incomplete));
  const invite = "A".repeat(44);
  await page.goto(`/examiner.html?invite=${invite}`);
  await expect(page).toHaveURL(new RegExp(`/complete-profile\\.html\\?next=examiner\\.html%3Finvite%3D${invite}$`), { timeout: 20000 });
});

test("a finished registration opens every page", async ({ page }) => {
  await stubAuth(page, { user: student });
  await page.route("**/api/v1/profile", route => json(route, complete));
  for (const target of GATED) {
    await page.goto(target);
    await expect(page.locator("body"), `${target} unlocks`).toHaveAttribute("data-auth-gate", "unlocked");
    await expect(page, `${target} stays open`).toHaveURL(new RegExp(target.replace("/", "\\/").replace(".", "\\.")));
  }
});

test("an administrator is never sent to the student registration form", async ({ page }) => {
  await stubAuth(page, { user: admin });
  await page.route("**/api/v1/profile", route => json(route, incomplete));
  await page.goto("/ai.html");
  await expect(page.locator("body")).toHaveAttribute("data-auth-gate", "unlocked");
  await expect(page).toHaveURL(/\/ai\.html$/);
});

test("a profile service that cannot answer leaves the study tools reachable", async ({ page }) => {
  await stubAuth(page, { user: student });
  await page.route("**/api/v1/profile", route => json(route, { error: "Student profiles are not enabled.", code: "STUDENT_PROFILES_DISABLED" }, 503));
  await page.goto("/ai.html");
  await expect(page.locator("body")).toHaveAttribute("data-auth-gate", "unlocked");
  await expect(page).toHaveURL(/\/ai\.html$/);
  // And the registration form itself says so instead of offering a form that
  // could not be saved.
  await page.goto("/complete-profile.html");
  await expect(page.locator("#cp-status")).toContainText("not open yet");
  await expect(page.locator("#cp-form")).toBeHidden();
  await expect(page.locator("#cp-install")).toBeHidden();
});

test("a visitor who is not signed in is sent to sign in and back to the page they asked for", async ({ page }) => {
  await stubAuth(page);
  await page.goto("/examiner.html?invite=BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB");
  await expect(page.locator("#auth-gate")).toBeVisible();
  await expect(page.locator("#auth-gate-signin")).toHaveAttribute("href", "./auth.html?next=examiner.html%3Finvite%3DBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB");
});

test("the sign-in page takes an unfinished Google student straight to the form", async ({ page }) => {
  await stubAuth(page, { user: student });
  await page.route("**/api/v1/profile", route => json(route, incomplete));
  await page.goto("/auth.html?next=ai.html");
  await expect(page).toHaveURL(/\/complete-profile\.html\?next=ai\.html$/, { timeout: 20000 });
  // The unfinished registration opens straight into its own form.
  await expect(page.locator("#cp-form")).toBeVisible();
  await expect(page.locator("#cp-install")).toBeHidden();
  await expect(page.locator("#cp-full-name")).toHaveValue(student.displayName);
});

test("the registration form fits a phone and a desktop without horizontal overflow", async ({ page }) => {
  await stubAuth(page, { user: student });
  await page.route("**/api/v1/profile", route => json(route, incomplete));
  await page.goto("/complete-profile.html");
  await expect(page.locator("#cp-form")).toBeVisible();
  for (const width of [320, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await expectNoHorizontalOverflow(page);
  }
});

test("a real registration through the real profile API ends on the student dashboard", async ({ page }) => {
  const api = await startProfileApi();
  try {
    await api.pool.query("INSERT INTO universities (name, slug, state) VALUES ('Delta Test University', 'delta-test', 'Delta')");
    await stubAuth(page, { user: student });
    await api.connect(page);
    await page.goto("/auth.html");
    // No record yet: the sign-in page sends the student to the form by itself.
    await expect(page).toHaveURL(/\/complete-profile\.html\?next=student-workspace$/, { timeout: 20000 });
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
    // And the dashboard it points at is the one the student lands on.
    await expect(page.locator("#cp-dashboard")).toHaveAttribute("href", /\/student-workspace$/);
    await page.waitForURL(/\/student-workspace$/, { timeout: 20000 });
  } finally { await api.close(); }
});

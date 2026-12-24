import { test, expect, json } from "./fixtures.mjs";
import { startSasApi } from "./real-api.mjs";

const STUDENT = { firebase_uid: "stu-1", full_name: "Ada <b>Obi</b>", email: "ada@example.invalid", institution_request: "Coast University", account_status: "active", created_at: "2026-01-02T00:00:00Z" };
const PENDING = { firebase_uid: "stu/2", full_name: "Bola Ade", email: "bola@example.invalid", university_id: "u-1", institution_name: "University of Lagos", academic_level: "200 Level", joined_at: "2026-01-03T00:00:00Z" };

const signIn = (page) => page.route("**/firebase/auth-client.mjs", (route) => route.fulfill({ contentType: "text/javascript", body: `
  export const firebaseAuth = { currentUser: { uid: "admin" } };
  export const onAuthStateChanged = (_auth, callback) => queueMicrotask(() => callback(firebaseAuth.currentUser));
  export const onIdTokenChanged = onAuthStateChanged;
  export const getRedirectResult = async () => null;
  export const hasGoogleSession = async () => true;
  export const getApiAuthorizationHeader = async () => ({ Authorization: "Bearer synthetic" });` }));

/** The signed-in suite, with every /api/v1/sas reply made here. */
async function openSuite(page, { scope = "platform", replies = {} } = {}) {
  const calls = [];
  await signIn(page);
  await page.route("**/api/v1/sas/**", (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname.replace("/api/v1/sas", "");
    calls.push({ method: route.request().method(), path, query: Object.fromEntries(url.searchParams), body: route.request().postDataJSON() });
    if (replies[path]) return replies[path](route);
    const students = { total: 1, completed_profiles: 0, incomplete_profiles: 1, profile_completion_rate: 0, active_students: 0, suspended_accounts: 0, new_today: 0, new_this_month: 1 };
    return json(route, { data: {
      "/overview": { scope, students, plans: { active_premium: 0, expired_premium: 0, free: 1 }, institutions: { total: 1, active: 1, pending: 0, verified: 1, by_state: [] }, premium: {}, registration_growth: [], by_level: [], by_institution: [] },
      "/students": { students: [STUDENT], total: 1, limit: 25, offset: 0 },
      "/institutions": { institutions: [], total: 0, limit: 25, offset: 0 },
      "/registrations/memberships": [PENDING],
      "/premium/stats": {}
    }[path] ?? [] });
  });
  await page.goto("./sas.html");
  await expect(page.locator("#sas-app")).toBeVisible();
  return calls;
}
const section = (page, name) => page.locator(`[data-sas="${name}"]`).first().evaluate((tab) => tab.click());

test("an administrator confirms who belongs to an institution", async ({ page }) => {
  let waiting = [PENDING];
  const calls = await openSuite(page, { replies: {
    "/registrations/memberships": (route) => json(route, { data: waiting }),
    "/students/stu%2F2/membership": (route) => { waiting = []; return json(route, { data: {} }); }
  } });
  await section(page, "registration");
  const row = page.locator("#sas-member-table tbody tr");
  await expect(row).toContainText("University of Lagos");
  await row.getByRole("button", { name: "Confirm" }).click();
  await expect(row).toHaveText("No memberships are waiting.");
  expect(calls.find((call) => call.method === "POST").body).toEqual({ university_id: "u-1", status: "active" });
});

test("an institution administrator sees who is waiting, without buttons they may not use", async ({ page }) => {
  await openSuite(page, { scope: "institution" });
  await section(page, "registration");
  await expect(page.locator("#sas-member-table tbody tr")).toContainText("Bola Ade");
  await expect(page.locator("#sas-member-table button")).toHaveCount(0);
});

test("the export follows the filters, and a failed export is a message, not a file", async ({ page }) => {
  const downloads = [];
  page.on("download", (download) => downloads.push(download.suggestedFilename()));
  let fail = true;
  const calls = await openSuite(page, { replies: { "/students/export": (route) => fail
    ? json(route, { error: "The server could not complete that request." }, 500)
    : route.fulfill({ contentType: "text/csv", body: "full_name\nAda" }) } });
  await section(page, "students");
  await expect(page.locator("#sas-stu-table tbody tr")).toContainText("Ada <b>Obi</b>");
  await expect(page.locator("#sas-stu-table tbody em")).toHaveText("(requested: Coast University)");
  await page.locator("#sas-stu-plan").selectOption("premium");
  await page.locator("#sas-stu-export").click();
  await expect(page.locator(".sas-toast")).toHaveText("The server could not complete that request.");
  expect(downloads).toEqual([]);
  fail = false;
  await page.locator("#sas-stu-export").click();
  await expect.poll(() => downloads).toEqual(["fire-counsel-students.csv"]);
  expect(calls.filter((call) => call.path === "/students/export").at(-1).query.plan).toBe("premium");
});

test("the Premium section searches with its own search box", async ({ page }) => {
  const calls = await openSuite(page);
  await section(page, "premium");
  await page.locator("#sas-prem-q").fill("ada");
  await expect.poll(() => calls.filter((call) => call.path === "/students").at(-1)?.query.q).toBe("ada");
});

test("an institution administrator reads a student's record, without a form that cannot save", async ({ page }) => {
  const calls = await openSuite(page, { scope: "institution", replies: {
    "/students": (route) => json(route, { data: { students: Array(25).fill(STUDENT), total: 25, limit: 25, offset: 0 } }),
    "/students/stu-1": (route) => json(route, { data: { student: { ...STUDENT, phone_number: "+2348031234567" }, memberships: [{ ...PENDING, membership_status: "pending" }] } })
  } });
  await section(page, "students");
  await page.locator("#sas-stu-table tbody tr").first().click();
  const detail = page.locator("#sas-stu-detail");
  await expect(detail.getByText("ada@example.invalid")).toBeInViewport();
  await expect(detail).toContainText("+2348031234567");
  await expect(detail).toContainText("200 Level");
  await expect(detail).toContainText("Not confirmed");
  await expect(detail.locator("input, select, button")).toHaveCount(0);
  expect(calls.filter((call) => call.path === "/geo")).toEqual([]);
});

test("ending a premium plan asks for no duration", async ({ page }) => {
  await openSuite(page, { replies: { "/students": (route) => json(route, { data: { students: [{ ...STUDENT, premium: true }], total: 1, limit: 25, offset: 0 } }) } });
  await section(page, "premium");
  const duration = page.locator("#sas-premium-days");
  await page.locator("#sas-prem-table [data-prem='extend']").click();
  await expect(duration).toBeVisible();
  await page.keyboard.press("Escape");
  await page.locator("#sas-prem-table [data-prem='revoke']").click();
  await expect(page.locator("#sas-premium-dialog")).toBeVisible();
  await expect(duration).toBeHidden();
});

test.describe("editing a student, with the real server", () => {
  let api;
  test.beforeEach(async () => {
    api = await startSasApi();
    await api.pool.query(`INSERT INTO app_users (firebase_uid, email, full_name, phone_number, state_of_origin, lga_request)
      VALUES ('stu/1', 'ada@example.invalid', 'Ada "A" <b>Obi</b>', '+2348030000000', 'Enugu', 'New Town')`);
  });
  test.afterEach(() => api.close());

  async function openRecord(page) {
    const sent = [];
    page.on("request", (request) => { if (request.method() === "PATCH") sent.push(request.postDataJSON()); });
    await signIn(page);
    await api.connect(page);
    await page.goto("./sas.html");
    await expect(page.locator("#sas-app")).toBeVisible();
    await section(page, "students");
    await page.locator("#sas-stu-table tbody tr").click();
    return { sent, form: page.locator("#sas-stu-form"), status: page.locator("#sas-stu-status"), save: page.locator("#sas-stu-save") };
  }
  const stored = async () => (await api.pool.query(
    "SELECT full_name, phone_number, state_of_origin, local_government_area, lga_request, academic_level FROM app_users WHERE firebase_uid = 'stu/1'")).rows[0];

  test("the form shows what is stored, sends only what changed and shows what was saved", async ({ page }) => {
    const { sent, form, status, save } = await openRecord(page);
    await expect(form.getByLabel("Full name")).toHaveValue('Ada "A" <b>Obi</b>');
    await expect(form.getByLabel("State of origin")).toHaveValue("Enugu");
    await expect(form.getByLabel("State of origin").locator("option")).toHaveCount(1 + 37);
    await expect(form.getByLabel("Local government area")).toHaveValue("Other / Not listed");
    await expect(form.getByLabel("Name of the LGA that is not listed")).toHaveValue("New Town");
    await save.click();
    await expect(status).toHaveText("No changes to save.");
    expect(sent).toEqual([]);

    await form.getByLabel("Full name").fill("Ada Obi");
    await form.getByLabel("Phone number").fill("0803 123 4567");
    await form.getByLabel("Academic level").selectOption("300 Level");
    await form.getByLabel("Phone number").press("Enter");
    await expect(status).toHaveText("Saved.");
    expect(sent).toEqual([{ full_name: "Ada Obi", phone_number: "0803 123 4567", level: "300 Level" }]);
    await expect(form.getByLabel("Phone number")).toHaveValue("+2348031234567");
    // This student has no institution; the level is kept all the same.
    await expect(form.getByLabel("Academic level")).toHaveValue("300 Level");
    await expect(page.locator("#sas-stu-table tbody tr")).toContainText("Ada Obi");
    await expect(page.locator("#sas-stu-table tbody tr")).toContainText("300 Level");

    await form.getByLabel("State of origin").selectOption("Delta");
    await expect(form.getByLabel("Name of the LGA that is not listed")).toBeHidden();
    await form.getByLabel("Local government area").selectOption("Warri South");
    await save.click();
    await expect(status).toHaveText("Saved.");
    expect(sent[1]).toEqual({ state_of_origin: "Delta", local_government_area: "Warri South", lga_request: "" });
    expect(await stored()).toEqual({ full_name: "Ada Obi", phone_number: "+2348031234567", state_of_origin: "Delta", local_government_area: "Warri South", lga_request: null, academic_level: "300 Level" });
  });

  test("a value the server refuses is explained, and nothing is lost or changed", async ({ page }) => {
    const before = await stored();
    const { form, status, save } = await openRecord(page);
    const refused = async (label, message) => {
      await save.click();
      await expect(status).toHaveText(message);
      await expect(save).toBeEnabled();
      await form.locator("#sas-stu-refresh").click();
      await expect(status).toHaveText("");
      await expect(form.getByLabel(label)).not.toHaveValue("");
    };
    await form.getByLabel("Phone number").fill("12");
    await save.click();
    await expect(status).toHaveText(/Enter a valid phone number/);
    await expect(form.getByLabel("Phone number")).toHaveValue("12");
    await form.getByLabel("Full name").fill(" ");
    await refused("Full name", /Enter a name/);
    await form.getByLabel("Phone number").fill("");
    await refused("Phone number", /Phone number is required/);
    await form.getByLabel("State of origin").selectOption("");
    await refused("State of origin", /Choose your state of origin/);
    await form.getByLabel("State of origin").selectOption("Delta");
    await refused("Local government area", /Choose a local government area in Delta/);
    expect(await stored()).toEqual(before);
  });

  test("a student's browser is reset with a reason, and unsaved changes stay in the form", async ({ page }) => {
    await api.applyStudentProfiles();
    await api.pool.query("INSERT INTO student_account_installations (user_id, installation_hash, ip_source) SELECT id, repeat('a', 64), 'unavailable' FROM app_users");
    const bindings = async () => (await api.pool.query("SELECT 1 FROM student_account_installations")).rows.length;
    const { form, status } = await openRecord(page);
    const button = form.getByRole("button", { name: "Reset browser" });
    const dialog = page.locator("#sas-browser-dialog");
    const reason = dialog.getByLabel("How did you confirm that this is the student?");
    await expect(form.locator("#sas-stu-browser")).toHaveText(/^Since /);
    await form.getByLabel("Phone number").fill("0803 123 4567");

    await button.click();
    await expect(dialog).toContainText('Ada "A" <b>Obi</b>');
    await dialog.getByRole("button", { name: "Reset browser" }).click();
    await expect(dialog, "a reason is required").toBeVisible();
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(dialog).toBeHidden();
    expect(await bindings()).toBe(1);

    await button.click();
    await reason.fill("Called the phone number on the record");
    await reason.press("Enter");
    await expect(status).toHaveText("Browser reset. The student can now sign in on the new one.");
    await expect(button).toHaveCount(0);
    await expect(form.locator("#sas-stu-browser")).toHaveText("None");
    await expect(form.getByLabel("Phone number")).toHaveValue("0803 123 4567");
    expect(await bindings()).toBe(0);

    await section(page, "audit");
    await page.locator("#sas-audit-action").selectOption("student_browser_reset");
    await expect(page.locator("#sas-audit-table tbody tr")).toContainText("Called the phone number on the record");
  });
});

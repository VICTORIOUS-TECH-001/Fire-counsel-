import { test, expect, json, stubAuth, admin } from "./fixtures.mjs";

const CASE = {
  id: "11111111-1111-4111-8111-111111111111",
  slug: "storer-v-manchester-city-council-1974",
  case_name: "Storer v Manchester City Council",
  citation: "[1974] 3 All ER 824",
  court: "Court of Appeal",
  jurisdiction: "United Kingdom",
  year: 1974,
  subject_area: "Contract",
  summary: "A signed agreement can conclude a contract without a later exchange.",
  material_facts: "The council sent a simple agreement for sale for signature.",
  legal_issues: "Was a contract concluded by signing and returning the agreement?",
  decision: "The appeal was dismissed.",
  ratio_decidendi: "The parties' outward words and acts determine whether they agreed.",
  obiter_dicta: "A blank administrative date did not defeat this bargain.",
  full_text: "Full judgment text available to students offline.",
  topics: ["Contract", "Offer and acceptance"],
  keywords: ["offer", "acceptance"],
  bench: "Lord Denning MR; Stephenson LJ; Lawton LJ",
  portal_status: "published",
  verification_status: "verified",
  pdf_storage: "neon",
  pdf_file_name: "storer.pdf",
  views: 4,
};

async function expectPortalWorker(page) {
  await expect.poll(() => page.evaluate(async () => {
    const registrations = await navigator.serviceWorker.getRegistrations();
    return registrations.some(registration => registration.scope.endsWith("/cases/") && registration.active?.state === "activated");
  })).toBe(true);
}

function publicRecord(overrides = {}) {
  return {
    ...CASE,
    ...overrides,
    file_path: `/case-files/${CASE.slug}.pdf`,
    offline_pdf_url: `/cases/files/${CASE.slug}.pdf`,
  };
}

async function openDatabaseAdmin(page) {
  const writes = [];
  const updates = [];
  let records = [publicRecord()];
  await stubAuth(page, { user: admin });
  await page.route("**/api/v1/admin/**", route => {
    const url = new URL(route.request().url());
    if (url.pathname === "/api/v1/admin/me") return json(route, { data: { admin: true } });
    if (url.pathname === "/api/v1/admin/cases" && route.request().method() === "GET") {
      return json(route, { data: { cases: records } });
    }
    if (url.pathname === "/api/v1/admin/cases" && route.request().method() === "POST") {
      const body = route.request().postDataJSON();
      writes.push(body);
      records = [{ ...publicRecord(), ...body, id: CASE.id, slug: CASE.slug }];
      return json(route, { data: records[0], canonical_url: `https://example.test/cases/${CASE.slug}` }, 201);
    }
    if (url.pathname === `/api/v1/admin/cases/${CASE.id}` && route.request().method() === "PUT") {
      const body = route.request().postDataJSON();
      updates.push(body);
      records = [{ ...records[0], ...body, id: CASE.id, slug: body.slug || CASE.slug }];
      return json(route, { data: records[0], canonical_url: `https://example.test/cases/${records[0].slug}` });
    }
    if (url.pathname === `/api/v1/admin/cases/${CASE.id}` && route.request().method() === "GET") {
      return json(route, { data: records[0] });
    }
    return json(route, { error: "Not part of this test.", code: "NOT_CONFIGURED" }, 503);
  });
  await page.goto("/admin.html");
  await expect(page.locator("#admin-auth-status")).toHaveAttribute("data-state", "verified");
  await page.locator('[data-panel="cases"]').click();
  await expect(page.locator("#panel-cases")).toBeVisible();
  await expect(page.locator("#case-new")).toBeEnabled();
  await expect(page.locator("#case-rows")).toContainText(CASE.case_name);
  return { writes, updates, get records() { return records; } };
}

test("the admin posts a published case through the authenticated database API", async ({ page }) => {
  const state = await openDatabaseAdmin(page);
  await page.locator("#case-new").click();
  await page.locator("#cc-name").fill("Dahiru v Kamale");
  await page.locator("#cc-citation").fill("[2005] 9 NWLR (Pt 929) 50");
  await page.locator("#cc-court").fill("Supreme Court of Nigeria");
  await page.locator("#cc-year").fill("2005");
  await page.locator("#cc-subject").fill("Contract");
  await page.locator("#cc-summary").fill("An offer must be accepted on its terms.");
  await page.locator("#cc-status").selectOption("published");
  await page.locator("#case-save").click();
  await expect(page.locator("#case-form-status")).toContainText("Saved. Public page:");
  expect(state.writes).toHaveLength(1);
  expect(state.writes[0]).toMatchObject({
    case_name: "Dahiru v Kamale",
    portal_status: "published",
    subject_area: "Contract",
  });
  await expect(page.locator("#case-rows")).toContainText("Dahiru v Kamale");
});

test.describe("student offline publication sync", () => {
  test.use({ serviceWorkers: "allow" });
  test.setTimeout(60_000);

  test("opening and reloading updates the saved set and keeps PDFs available offline", async ({ page, context }) => {
    let records = [publicRecord()];
    const apiCalls = [];
    let pdfRevision = "original";
    await page.route("**/api/v1/public/cases**", route => {
      const url = new URL(route.request().url());
      apiCalls.push(url.pathname + url.search);
      if (url.pathname === "/api/v1/public/cases") {
        return json(route, { data: {
          cases: records, total: records.length, page: 1, limit: 48, sample: false,
          facets: { courts: [], topics: [], years: [] }, filters: {}, base_url: "https://example.test",
        } });
      }
      const slug = url.pathname.split("/").at(-1);
      const record = records.find(item => item.slug === slug);
      return record ? json(route, { data: { case: record, related: [] } }) : json(route, { error: "Not found" }, 404);
    });
    await context.route("**/cases/files/*.pdf", route => route.fulfill({
      status: 200,
      contentType: "application/pdf",
      body: `%PDF-1.4\n% ${pdfRevision} judgment revision\n1 0 obj\n<<>>\nendobj\n%%EOF\n`,
    }));

    await page.goto("/cases?q=Storer");
    await expect(page).toHaveURL(/\/cases\/\?q=Storer$/);
    await expect(page.locator('[aria-label^="Open Storer v Manchester"]')).toBeVisible();
    await expect(page.locator("text=Offline library updated:")).toBeVisible();
    await expect.poll(() => page.evaluate((expected) => {
      const snapshot = JSON.parse(localStorage.getItem("fc_case_portal_offline_library_v1") || "null");
      const record = snapshot?.cases.find(item => item.id === "storer-v-manchester-city-council-1974");
      return record?.fullText === expected.fullText && record?.obiterDicta === expected.obiterDicta;
    }, { fullText: CASE.full_text, obiterDicta: CASE.obiter_dicta })).toBe(true);
    await expect.poll(() => page.evaluate(async () => {
      const cache = await caches.open("fire-counsel-case-pdfs-v1");
      return (await cache.keys()).length;
    })).toBe(1);
    await expect.poll(() => page.evaluate(async () => {
      const cache = await caches.open("fire-counsel-case-images-v1");
      return (await cache.keys()).length;
    })).toBeGreaterThan(0);
    await expect.poll(() => page.evaluate(async () => {
      const cache = await caches.open("fire-counsel-case-pdfs-v1");
      const response = await cache.match("/cases/files/storer-v-manchester-city-council-1974.pdf");
      return response ? (await response.text()).includes("original judgment revision") : false;
    })).toBe(true);
    await expectPortalWorker(page);

    records = [publicRecord({ case_name: "Storer v Manchester City Council — revised", summary: "Revised published headnote." })];
    pdfRevision = "revised";
    await page.reload();
    await expect(page.locator('[aria-label^="Open Storer v Manchester City Council — revised"]')).toBeVisible();
    await expect.poll(() => page.evaluate(() => {
      const snapshot = JSON.parse(localStorage.getItem("fc_case_portal_offline_library_v1") || "null");
      return snapshot?.cases.find(item => item.id === "storer-v-manchester-city-council-1974")?.summaryHook === "Revised published headnote.";
    })).toBe(true);
    await expect.poll(() => page.evaluate(async () => {
      const cache = await caches.open("fire-counsel-case-pdfs-v1");
      const response = await cache.match("/cases/files/storer-v-manchester-city-council-1974.pdf");
      return response ? (await response.text()).includes("revised judgment revision") : false;
    })).toBe(true);

    records = [];
    await page.reload();
    await expect(page.locator('[aria-label^="Open Storer v Manchester"]')).toHaveCount(0);
    await expect.poll(() => page.evaluate(() => {
      const snapshot = JSON.parse(localStorage.getItem("fc_case_portal_offline_library_v1") || "null");
      return !snapshot?.cases.some(item => item.id === "storer-v-manchester-city-council-1974");
    })).toBe(true);

    // Put a known published record back, then prove the service worker and
    // IndexedDB snapshot work with the network disabled.
    records = [publicRecord()];
    await page.reload();
    await expect(page.locator('[aria-label^="Open Storer v Manchester"]')).toBeVisible();
    await expectPortalWorker(page);
    await context.setOffline(true);
    await page.reload();
    await expect(page.locator('[aria-label^="Open Storer v Manchester"]')).toBeVisible();
    const pdf = await page.evaluate(async () => {
      const response = await fetch("/cases/files/storer-v-manchester-city-council-1974.pdf");
      return { ok: response.ok, type: response.headers.get("content-type"), bytes: new TextDecoder().decode(await response.arrayBuffer()) };
    });
    expect(pdf.ok).toBe(true);
    expect(pdf.type).toContain("application/pdf");
    expect(pdf.bytes).toContain("%PDF-");
    expect(pdf.bytes).toContain("revised judgment revision");
    expect(apiCalls.some(call => call.includes("include_full_text=1"))).toBe(true);
  });

  test("an Admin Studio edit reaches an already-open student library on reload", async ({ page, context }) => {
    const adminPage = await context.newPage();
    const state = await openDatabaseAdmin(adminPage);
    await page.route("**/api/v1/public/cases**", route => {
      const url = new URL(route.request().url());
      if (url.pathname === "/api/v1/public/cases") {
        return json(route, { data: {
          cases: state.records, total: state.records.length, page: 1, limit: 48, sample: false,
        } });
      }
      const slug = url.pathname.split("/").at(-1);
      const record = state.records.find(item => item.slug === slug);
      return record ? json(route, { data: { case: record, related: [] } }) : json(route, { error: "Not found" }, 404);
    });

    await page.goto("/cases/");
    await expect(page.locator('[aria-label^="Open Storer v Manchester City Council,"]')).toBeVisible();
    await expect.poll(() => page.evaluate((expected) => {
      const snapshot = JSON.parse(localStorage.getItem("fc_case_portal_offline_library_v1") || "null");
      return snapshot?.cases.find(item => item.id === "storer-v-manchester-city-council-1974")?.summaryHook === expected;
    }, CASE.summary)).toBe(true);

    await adminPage.locator("[data-edit-case]").click();
    await expect(adminPage.locator("#case-form-title")).toHaveText("Edit case");
    const revisedName = "Storer v Manchester City Council — Admin revised";
    await adminPage.locator("#cc-name").fill(revisedName);
    await adminPage.locator("#cc-summary").fill("Revised by Admin Studio.");
    await adminPage.locator("#case-save").click();
    await expect(adminPage.locator("#case-form-status")).toContainText("Saved. Public page:");
    expect(state.updates).toHaveLength(1);
    expect(state.updates[0]).toMatchObject({
      case_name: revisedName,
      summary: "Revised by Admin Studio.",
      portal_status: "published",
    });

    await page.reload();
    await expect(page.locator(`[aria-label^="Open ${revisedName}"]`)).toBeVisible();
    await expect(page.locator("text=Offline library updated:")).toBeVisible();
    await expect(page.getByRole("button", { name: /Case Studio|Import case pack|Update offline library/i })).toHaveCount(0);
    await expect.poll(() => page.evaluate((expected) => {
      const snapshot = JSON.parse(localStorage.getItem("fc_case_portal_offline_library_v1") || "null");
      const record = snapshot?.cases.find(item => item.id === "storer-v-manchester-city-council-1974");
      return record?.title === expected && record?.summaryHook === "Revised by Admin Studio." && record?.source === "published";
    }, revisedName)).toBe(true);
    await adminPage.close();
  });

  test("legacy bundled and imported snapshots stay hidden when sync is unavailable", async ({ page }) => {
    const legacySnapshot = {
      key: "current",
      downloadedAt: "2026-01-01T00:00:00.000Z",
      cases: [
        { id: "bundled-case", title: "Bundled sample must not appear", source: "bundled", published: true },
        { id: "imported-case", title: "Imported case must not appear", source: "imported", published: true },
        { id: "local-admin-case", title: "Local admin draft must not appear", source: "admin", published: true },
        { id: "published-offline", title: "Published offline case", source: "published", published: true, summaryHook: "Last published snapshot" },
      ],
    };
    await page.addInitScript((snapshot) => {
      localStorage.setItem("fc_case_portal_offline_library_v1", JSON.stringify(snapshot));
    }, legacySnapshot);
    await page.route("**/api/v1/public/cases**", route => json(route, { error: "Unavailable" }, 503));

    await page.goto("/cases/");
    await expect(page.locator('[aria-label^="Open Published offline case"]')).toBeVisible();
    for (const title of ["Bundled sample must not appear", "Imported case must not appear", "Local admin draft must not appear"]) {
      await expect(page.locator(`[aria-label^="Open ${title}"]`)).toHaveCount(0);
    }
    await expect(page.getByRole("button", { name: /Case Studio|Import case pack|Update offline library/i })).toHaveCount(0);
    await expect(page.locator("text=Showing the last published library.")).toBeVisible();
  });
});

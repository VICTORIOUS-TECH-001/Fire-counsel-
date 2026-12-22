// The Tutor's Take exam action: the student chooses a time, the question is
// built from the chat, and the selected total reaches the server request.
import { test, expect, expectNoHorizontalOverflow, stubAuth, student, json } from "./fixtures.mjs";

test("Take exam asks for a time and sends the chosen paper request from the chat", async ({ page }) => {
  await stubAuth(page, { user: student });
  const posts = [];
  const conversation = { id: "523e4567-e89b-42d3-a456-426614174000", mode: "chat", title: "Consideration" };
  const allowance = { unlimited: false, paused: false, premium: true, timezone: "Africa/Lagos", features: {
    chat: { label: "AI chat messages", used: 1, limit: 20, remaining: 19 },
    case: { label: "Case analyses", used: 0, limit: 3, remaining: 3 },
    notes: { label: "Exam-ready notes", used: 0, limit: 3, remaining: 3 },
    questions: { label: "Question sets", used: 0, limit: 5, remaining: 5 } } };
  const answer = {
    id: "2", role: "assistant", status: "done",
    content: "## Consideration\n\nConsideration is the price for which a promise is bought.",
    sources: [], meta: {
      library_passages: 2, library_search: "searched", web_search: false,
      suggestions: [
        { label: "Test my understanding", value: "Ask me one question at a time on that, wait for my answer, then tell me what to fix." },
        { label: "Simplify it further", value: "Explain that again in simpler words, with one everyday example." },
        { label: "Leading cases", value: "Give me the leading cases for that, with the point each one proves." },
        { label: "Take exam", value: "Set a timed exam on the topic we just discussed.", action: "take_exam" }
      ]
    }
  };
  await page.route("**/api/**", async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (path === "/api/v1/ai/me") return json(route, { data: { configured: true, web_search: true, email_verified: true, admin: false, allowance } });
    if (path === "/api/v1/ai/courses") return json(route, { data: [] });
    if (path === "/api/v1/ai/conversations") return json(route, { data: [] });
    if (path === "/api/v1/ai/memory") return json(route, { data: { memories: [] } });
    if (path === "/api/v1/ai/messages" && request.method() === "POST") {
      const body = request.postDataJSON();
      posts.push(body);
      const user = { id: "1", role: "user", status: "done", content: body.text, attachments: [], sources: [], meta: {} };
      return json(route, { data: { conversation, messages: [user, answer] } });
    }
    if (path === "/api/v1/presence") return route.fulfill({ status: 204 });
    return json(route, { data: [] });
  });

  await page.goto("/ai.html");
  await page.locator("#ai-input").fill("What is consideration in contract law?");
  await page.locator("#ai-send").click();
  await expect(page.locator("[data-take-exam]")).toHaveText("Take exam");
  await expect(page.locator(".ai-answer")).toContainText("Consideration");

  await page.locator("[data-take-exam]").click();
  const sheet = page.locator("#fc-take-exam");
  await expect(sheet).toBeVisible();
  await expect(page.locator("#fc-take-exam-topic")).toHaveValue("What is consideration in contract law?");
  await expect(page.locator('input[name="fc-take-exam-duration"][value="45"]')).toBeChecked();
  await expect(sheet).toContainText("Suggested");

  await page.locator('input[name="fc-take-exam-duration"][value="60"]').check();
  await page.locator("#fc-take-exam-submit").click();
  await expect(sheet).toBeHidden();
  await expect.poll(() => posts.length).toBe(2);
  expect(posts[1]).toMatchObject({ mode: "chat", options: { webSearch: false }, conversation_id: conversation.id });
  expect(posts[1].text).toContain("Set exam for me in What is consideration in contract law?");
  expect(posts[1].text).toContain("Time it 60 minutes.");
  expect(posts[1].text).toContain("Base every question on the legal topics and cases we discussed");

  // A student can also set their own time (3–120 minutes); an impossible time
  // never leaves the sheet.
  await page.locator("[data-take-exam]").last().click();
  await page.locator("#fc-take-exam-topic").fill("Consideration");
  await page.locator('input[name="fc-take-exam-duration"][value="custom"]').check();
  await page.locator("#fc-take-exam-minutes").fill("2");
  await page.locator("#fc-take-exam-submit").click();
  await expect(sheet).toBeVisible();
  expect(posts.length).toBe(2);
  await page.locator("#fc-take-exam-minutes").fill("75");
  await page.locator("#fc-take-exam-submit").click();
  await expect(sheet).toBeHidden();
  await expect.poll(() => posts.length).toBe(3);
  expect(posts[2].text).toContain("Time it 75 minutes.");

  await page.setViewportSize({ width: 390, height: 844 });
  await expectNoHorizontalOverflow(page);
});

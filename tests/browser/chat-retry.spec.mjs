// The AI page against the real chat API.
import { test, expect, stubAuth, student } from "./fixtures.mjs";
import { startChatApi } from "./real-api.mjs";

test("\"Try again\" answers a failed question in the same chat", async ({ page }) => {
  const received = [];
  const api = await startChatApi(async ({ text, history }) => {
    received.push({ text, history });
    if (received.length === 1) throw Object.assign(new Error("The engine is down."), { status: 503, code: "PROVIDER_UNAVAILABLE" });
    return "Acceptance is the final assent to an offer.";
  });
  try {
    await stubAuth(page, { user: student });
    await api.connect(page);
    await page.goto("/ai.html");
    await page.locator("#ai-input").fill("Explain acceptance in contract law");
    await page.locator("#ai-send").click();
    await page.locator(".ai-failed").getByRole("button", { name: "Try again" }).click({ timeout: 15_000 });
    await expect(page.locator(".ai-answer")).toContainText("final assent to an offer", { timeout: 15_000 });
    await expect(page.locator("#ai-send")).toBeEnabled();
    expect(received).toEqual([1, 2].map(() => ({ text: "Explain acceptance in contract law", history: [] })));
    expect((await api.pool.query("SELECT count(*)::int AS chats FROM ai_conversations")).rows).toEqual([{ chats: 1 }]);
  } finally { await api.close(); }
});

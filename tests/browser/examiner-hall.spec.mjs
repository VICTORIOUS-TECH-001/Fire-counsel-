// The Examiner page against the real Examination Hall API: answers close, pages
// open and scripts are submitted exactly when the server allows it.
import { test, expect, stubAuth, student } from "./fixtures.mjs";
import { startExamApi } from "./real-api.mjs";

const PAGE = { name: "handwritten.png", mimeType: "image/png", buffer: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jWZkAAAAASUVORK5CYII=", "base64") };
const spoken = page => page.evaluate(() => window.__spoken.join(" "));

let api;
test.beforeEach(async ({ page }) => {
  api = await startExamApi();
  await stubAuth(page, { user: student });
  await page.addInitScript(() => {
    window.__spoken = [];
    Object.defineProperty(window, "speechSynthesis", { configurable: true, value: {
      getVoices: () => [{ lang: "en-GB", name: "Test" }], cancel() {}, resume() {}, speaking: false,
      speak(utterance) { window.__spoken.push(utterance.text); setTimeout(() => utterance.onend?.(), 0); }
    } });
    window.SpeechSynthesisUtterance = function (text) { this.text = text; };
  });
});
test.afterEach(async () => { await api.close(); });

async function submit(page) {
  await page.locator("#ex-submit").click();
  await page.locator("#ex-review-submit").click();
  await page.locator("#ex-confirm-go").click();
}

test("when writing closes the last words are saved, camera pages can be added throughout, and the script can still be submitted", async ({ page }) => {
  const { examId, sessionId, selected } = await api.writing();
  await api.connect(page);
  await api.bringForward(examId, "writing_ends_at", 9_000);
  await page.goto(`/examiner.html?exam_id=${examId}`);

  await expect(page.locator("#ex-exam")).toBeVisible();
  await expect(page.locator("#ex-clock-label")).toHaveText("Writing time left");
  await expect(page.locator("#ex-upload-input")).toBeEnabled();
  await expect(page.locator("#ex-camera-input")).toBeEnabled();
  await expect(page.locator("#ex-upload-note")).toContainText("at any time");
  const editor = page.locator("#ex-editor");
  await editor.click();
  await page.keyboard.type("An offer must be communicated.");
  await page.keyboard.press("Enter");
  // A camera photo of a handwritten page can be added while writing is open;
  // the page normalises it to a JPG before it reaches the server.
  await page.locator("#ex-camera-input").setInputFiles(PAGE);
  await expect(page.locator("#ex-uploads")).toContainText("handwritten.jpg");
  // Keep typing until the sheet locks; every word typed before that must arrive.
  while (await editor.getAttribute("contenteditable") === "true") await page.keyboard.type("more ", { delay: 60 });

  await expect(page.locator("#ex-timeup-banner")).toContainText("Writing time has ended");
  await expect(page.locator("#ex-clock-label")).toHaveText("Upload time left");
  await expect(page.locator("#ex-save")).toBeDisabled();
  expect(await spoken(page)).toContain("Writing time has ended");
  const typed = await editor.evaluate(node => node.innerText);
  const saved = (await api.savedAnswer(sessionId, selected[0])).answer_text;
  expect(saved).toContain("An offer must be communicated.\nmore more");
  expect(typed.length - saved.length, "at most the last second of typing can miss the server's deadline").toBeLessThan(25);

  await page.locator("#ex-upload-input").setInputFiles(PAGE);
  await expect(page.locator("#ex-uploads")).toContainText("handwritten.png");
  await submit(page);
  await expect(page).toHaveURL(new RegExp(`/exam-results/${sessionId}$`));
  await expect(page.locator(".score").first()).toHaveText("45 / 70", { timeout: 15_000 });
  await expect(page.locator("[data-panel='1'] summary").first()).toHaveText("Question 1 · 15 / 24 marks");
  await expect(page.locator("[data-panel='1'] summary"), "a question left blank is still listed").toHaveCount(3);
  await expect(page.locator(".paperlist")).toContainText("handwritten.png");
});

test("after the examination closes, submitting opens the receipt of the script the server saved", async ({ page }) => {
  const { examId, sessionId, selected } = await api.writing();
  await api.connect(page);
  await api.call(`/${examId}/answers/${selected[0]}`, "PUT", { answer_text: "First paragraph.\n\nSecond paragraph." });
  await api.bringForward(examId, "closes_at", 4_000);
  await page.goto(`/examiner.html?exam_id=${examId}`);

  await expect(page.locator("#ex-timeup-banner")).toContainText("Writing time has ended");
  await expect(page.locator("#ex-editor")).toHaveText("First paragraph.\n\nSecond paragraph.", { useInnerText: true });
  await expect(page.locator("#ex-timeup-banner")).toContainText("Official time has ended", { timeout: 10_000 });
  await expect(page.locator("#ex-upload-input")).toBeDisabled();
  await submit(page);
  await expect(page).toHaveURL(new RegExp(`/exam-results/${sessionId}$`));
  expect((await api.savedAnswer(sessionId, selected[0])).answer_text, "looking at an answer never changes it").toBe("First paragraph.\n\nSecond paragraph.");
});

test("an answer the server refused is kept, sent again, and never called saved before it is", async ({ page }) => {
  const { examId, sessionId, selected } = await api.writing();
  let failing = true;
  let attempts = 0;
  await api.connect(page, ({ method, path }) => {
    if (!failing || method !== "PUT" || !path.includes("/answers/")) return null;
    attempts += 1;
    return { status: 503, body: { error: "Exam Hall is temporarily unavailable.", code: "EXAM_UNAVAILABLE" } };
  });
  await page.goto(`/examiner.html?exam_id=${examId}`);
  await page.locator("#ex-editor").fill("Consideration must move from the promisee.");
  await page.locator("#ex-save").click();
  await expect(page.locator("#ex-toast")).toContainText("Not saved yet");
  await expect(page.locator("#ex-save-banner")).toContainText("has not reached Fire Counsel Ai yet");

  // Moving on saves another answer; the first must not be forgotten.
  await page.locator("#ex-next").click();
  await page.locator("#ex-editor").fill("Acceptance must mirror the offer.");
  await expect.poll(() => attempts).toBeGreaterThan(1);
  failing = false;
  await expect(page.locator("#ex-save-banner")).toBeHidden({ timeout: 15_000 });
  await expect(page.locator("#ex-autosave-text")).toHaveText("Saved");
  expect((await api.savedAnswer(sessionId, selected[0])).answer_text).toBe("Consideration must move from the promisee.");
  expect((await api.savedAnswer(sessionId, selected[1])).answer_text).toBe("Acceptance must mirror the offer.");
  await page.locator("#ex-save").click();
  await expect(page.locator("#ex-toast")).toHaveText("Answer saved.");
});

test("steady typing autosaves without using up the request allowance", async ({ page }) => {
  const { examId } = await api.writing();
  let saves = 0;
  await api.connect(page, ({ method, path }) => { if (method === "PUT" && path.includes("/answers/")) saves += 1; return null; });
  await page.goto(`/examiner.html?exam_id=${examId}`);
  await page.locator("#ex-editor").click();
  const started = Date.now();
  // Short pauses between words, as in real typing.
  while (Date.now() - started < 8_000) { await page.keyboard.type("word "); await page.waitForTimeout(600); }
  expect(saves, "the text is saved while the student types on").toBeGreaterThan(0);
  expect(saves, "but not after every short pause").toBeLessThanOrEqual(3);
});

test("a mock paper keeps its ten objective questions and is marked from its key", async ({ page }) => {
  const questions = Array.from({ length: 10 }, (_, index) => ({ type: "mcq", marks: 1, question: `Objective question ${index + 1}?`, options: ["First", "Second", "Third", "Fourth"], answer: 1, explanation: `Reason ${index + 1}.` }));
  const messageId = await api.paper({ quiz: { title: "Torts mock", minutes: 15, questions }, meta: { task: "mock" } });
  await api.connect(page);
  await page.goto(`/examiner.html?message_id=${messageId}`);
  await expect(page.locator("#ex-setup-facts")).toContainText("15 minutes");
  await expect(page.locator("#ex-setup-questions li")).toHaveCount(10);
  await page.locator("#ex-setup-start").click();
  await page.locator("#ex-review-instructions").click();
  await page.locator("#ex-start").click();
  await page.locator("#ex-launch-confirm").click();
  await expect(page.locator("#ex-selection-count")).toHaveText("10 of 10 questions selected");
  await expect(page.locator("#ex-selection-instructions")).toContainText("no choice of questions");
  expect(await spoken(page)).toContain("Answer every question on this paper.");
  expect(await spoken(page)).not.toContain("null");
  await page.locator("#ex-selection-confirm").click();
  for (let number = 1; number <= 10; number += 1) {
    await expect(page.locator("#ex-badge")).toHaveText(`Question ${number} of 10`);
    await page.locator("#ex-paper-options input").nth(number <= 7 ? 1 : 2).check();
    if (number < 10) await page.locator("#ex-next").click();
  }
  await submit(page);
  await expect(page.locator(".score").first()).toHaveText("7 / 10", { timeout: 15_000 });
  await page.goto(`${page.url().replace("/exam-results/", "/exam-results.html?view=questions&q=7&attempt=")}`);
  await expect(page.locator(".question-score")).toContainText("0 / 1");
  await expect(page.locator("body")).toContainText("Option B: Second");
});

test("reopening an examination while it is being marked waits for the report", async ({ page }) => {
  const { examId, selected } = await api.writing();
  await api.call(`/${examId}/answers/${selected[0]}`, "PUT", { answer_text: "An answer." });
  const release = api.holdMarking();
  await api.call(`/${examId}/submit`, "POST", { confirm_incomplete: true });
  await api.connect(page);
  await page.goto(`/examiner.html?exam_id=${examId}`);
  await expect(page.locator("#ex-grade-status")).toContainText("preparing the examiner's report");
  release();
  await expect(page.locator("#ex-score")).toHaveText("45 / 70", { timeout: 15_000 });
  await expect(page.locator("#ex-feedback")).toContainText("Clear analysis");
});

test("the report stays closed while another candidate is still writing, and opens afterwards", async ({ page }) => {
  const { examId, sessionId, selected } = await api.writing();
  await api.pool.query(`INSERT INTO exam_sessions (exam_id, student_uid, status, started_at, deadline_at)
    SELECT exam_id, 'another-candidate', 'in_progress', started_at, deadline_at FROM exam_sessions WHERE id = $1`, [sessionId]);
  await api.call(`/${examId}/answers/${selected[0]}`, "PUT", { answer_text: "My own answer." });
  await api.call(`/${examId}/submit`, "POST", { confirm_incomplete: true });
  await expect.poll(async () => (await api.pool.query("SELECT status FROM exam_results WHERE session_id = $1", [sessionId])).rows[0]?.status).toBe("marked");
  await api.connect(page);

  await page.goto(`/exam-results.html?attempt=${sessionId}`);
  const result = page.locator("main");
  await expect(result).toContainText("45 / 70");
  await expect(result).toContainText("It opens when every candidate has finished this examination");
  await expect(result).not.toContainText("Clear analysis");
  await page.goto(`/exam-results.html?attempt=${sessionId}&view=questions`);
  await expect(result).toContainText("My own answer.");
  await expect(result).toContainText("This opens when every candidate has finished the examination.");
  await expect(result).not.toContainText("state the rule and apply it");

  await api.pool.query("UPDATE exam_sessions SET status = 'submitted' WHERE student_uid = 'another-candidate'");
  await page.goto(`/exam-results.html?attempt=${sessionId}&view=report`);
  await expect(result).toContainText("Clear analysis");
  await page.goto(`/exam-results.html?attempt=${sessionId}&view=questions`);
  await expect(result).toContainText("state the rule and apply it");
  await expect(result).toContainText("15 / 24");
});

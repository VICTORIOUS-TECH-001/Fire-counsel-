// FIRE COUNSEL EXAMINER — the voice-guided exam hall end to end:
// waiting state, briefing voice, Start, countdown, answers, time-up,
// AI marking of the script, and closing the section back to the AI.
import { test, expect, expectNoHorizontalOverflow, stubAuth, student, json } from "./fixtures.mjs";

const packet = {
  id: "exam-browser-1",
  createdAt: 1_700_000_000_000,
  course: "Contract Law",
  title: "Contract Law — Theory Examination",
  minutes: 2,
  totalMarks: 21,
  instructions: "Answer all questions. Cite Nigerian authorities.",
  questions: [
    { type: "essay", question: "Discuss the doctrine of consideration.", marks: 20, guide: "definition, requirements, exceptions" },
    { type: "mcq", question: "Privity of contract binds whom?", options: ["Only the parties", "Third parties", "Everyone", "Nobody"], answer: 0, explanation: "Only the parties to the contract.", marks: 1 }
  ]
};

async function seedVoice(page) {
  // Headless Chromium has no speech voices; the Examiner must still run.
  await page.addInitScript(() => {
    Object.defineProperty(window, "speechSynthesis", {
      configurable: true,
      value: {
        getVoices: () => [{ lang: "en-GB", name: "Test" }],
        speak: utterance => {
          window.__spoken = window.__spoken || [];
          window.__spoken.push(utterance.text);
          setTimeout(() => utterance.onend?.(), 0);
        },
        cancel: () => {},
        resume: () => {},
        speaking: false
      }
    });
    window.SpeechSynthesisUtterance = function (text) { this.text = text; };
  });
}

async function seedPacket(page, value = packet) {
  // Seed exactly once: after "Close section" the AI page must load without
  // the packet being restored by this script.
  await page.addInitScript(paper => {
    if (sessionStorage.getItem("examiner-packet-seeded") === "1") return;
    sessionStorage.setItem("examiner-packet-seeded", "1");
    localStorage.setItem("fire-counsel-examiner-packet-v1", JSON.stringify(paper));
  }, value);
}

async function armTimeJump(page) {
  // The Examiner persists the run on unload (correct for real devices), so the
  // test moves the clock instead of editing the saved end time: one reload
  // sees Date.now past the AI-set deadline and enters the time-up state.
  await page.addInitScript(() => {
    if (localStorage.getItem("examiner-time-jump") === "1") {
      localStorage.removeItem("examiner-time-jump");
      const realNow = Date.now.bind(Date);
      Date.now = () => realNow() + 3 * 60 * 1000;
    }
  });
}

const spoken = page => page.evaluate(() => (window.__spoken || []).join(" "));

test("without a paper the Examiner shows the Fire Counsel waiting hall", async ({ page }) => {
  await stubAuth(page, { user: student });
  await seedVoice(page);
  await page.goto("/examiner.html");
  await expect(page.locator("#ex-waiting")).toBeVisible();
  await expect(page.locator("#ex-waiting-note")).toContainText("Open Examiner");
  await expect(page.locator(".ex-brand .fc-brand-copy strong")).toHaveText("FIRE COUNSEL");
  await expect(page.locator(".ex-brand .fc-brand-copy small")).toHaveText("Examiner");
  await page.setViewportSize({ width: 390, height: 844 });
  await expectNoHorizontalOverflow(page);
});

test("voice settings offer the free device voice and on-device Kokoro with fallback", async ({ page }) => {
  await stubAuth(page, { user: student });
  await seedVoice(page);
  await page.goto("/examiner.html");
  await page.locator("#ex-voice-open").click();
  await expect(page.locator("#ex-voice-sheet")).toBeVisible();
  await expect(page.locator("#ex-engine-web")).toBeChecked();
  await expect(page.locator("#ex-voice-status")).toContainText("ready");
  // The Kokoro CDN is blocked in regression runs; selection must survive
  // with a clear status while every utterance falls back to the device voice.
  await page.locator("#ex-engine-kokoro").check();
  await expect(page.locator("#ex-voice-engine-label")).toHaveText("Kokoro voice");
  await expect(page.locator("#ex-voice-status")).toContainText(/Kokoro/i);
  await page.locator("#ex-voice-test").click();
  await expect.poll(() => spoken(page)).toContain("Examiner speaking");
  await page.locator("#ex-voice-mute").check();
  await page.locator("#ex-voice-close").click();
  await expect(page.locator("#ex-voice-engine-label")).toHaveText("Voice muted");
});

test("briefing voice, countdown, time-up, AI marking and closing the section", async ({ page }) => {
  await stubAuth(page, { user: student });
  await seedVoice(page);
  await seedPacket(page);
  await armTimeJump(page);
  const posts = [];
  const conversation = { id: "323e4567-e89b-42d3-a456-426614174000", mode: "chat", title: "Contract Law" };
  const report = "**Score: 15 / 21** — B\n\n### What you did well\nStrong structure and accurate definition.\n\n### Three tips\n1. Cite Nigerian authorities earlier.\n2. Address exceptions.\n3. Conclude crisply.";
  await page.route("**/api/v1/ai/**", async route => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/api/v1/ai/messages" && route.request().method() === "POST") {
      const body = route.request().postDataJSON();
      posts.push(body);
      return json(route, { data: { conversation, messages: [{ id: "u1", role: "user", status: "done", content: body.text, meta: {} }, { id: "p1", role: "assistant", status: "pending", content: "", meta: {} }] } }, 202);
    }
    if (path === `/api/v1/ai/conversations/${conversation.id}`) {
      return json(route, { data: { conversation, messages: [{ id: "u1", role: "user", status: "done", content: "exam", meta: {} }, { id: "a1", role: "assistant", status: "done", content: report, meta: {} }] } });
    }
    return json(route, { data: [] });
  });

  await page.goto("/examiner.html");

  // Briefing: details from the AI packet + the voice reads the instructions.
  await expect(page.locator("#ex-briefing")).toBeVisible();
  await expect(page.locator("#ex-brief-title")).toHaveText("Contract Law — Theory Examination");
  await expect(page.locator("#ex-brief-course")).toHaveText("Contract Law");
  await expect(page.locator("#ex-brief-facts")).toContainText("2 minutes");
  await expect(page.locator("#ex-brief-facts")).toContainText("21");
  await expect.poll(() => spoken(page), { timeout: 7_000 }).toContain("press the start button");
  await expect(page.locator("#ex-brief-voice")).toContainText(/read|start/i);

  // Start begins the AI-set countdown.
  await page.locator("#ex-start").click();
  await expect(page.locator("#ex-exam")).toBeVisible();
  await expect(page.locator("#ex-clock-value")).toHaveText(/\d\d:\d\d/);
  await expect(page.locator("#ex-stat-course")).toHaveText("Contract Law");
  await expect(page.locator("#ex-badge")).toHaveText("Question 1 of 2");
  await expect(page.locator("#ex-stat-time")).toHaveText("2 min");

  // Essay answer autosaves to this device.
  await page.locator("#ex-editor").fill("Consideration is something of value moving from the promisee.");
  await expect.poll(() => page.evaluate(() => {
    const saved = JSON.parse(localStorage.getItem("fire-counsel-examiner-answers-exam-browser-1") || "null");
    return saved && saved[0];
  })).toContain("Consideration is something of value");

  // Next question is the objective one.
  await page.locator("#ex-next").click();
  await expect(page.locator("#ex-paper-options .ex-option")).toHaveCount(4);
  await page.locator("input[name=ex-mcq][value='0']").check();
  await expect.poll(() => page.evaluate(() => document.querySelector("#ex-progress").style.width)).toBe("100%");

  // Jump past the AI-set deadline, then reload: the hall announces time is up.
  await page.evaluate(() => localStorage.setItem("examiner-time-jump", "1"));
  await page.reload();
  await expect(page.locator("#ex-timeup-banner")).toBeVisible();
  await expect(page.locator("#ex-clock-value")).toHaveText("00:00");
  await expect.poll(() => spoken(page), { timeout: 7_000 }).toContain("Time is up");

  // Submit → confirm → the marker receives the paper and the answers.
  await page.locator("#ex-submit").click();
  await expect(page.locator("#ex-confirm")).toBeVisible();
  await expect(page.locator("#ex-confirm-text")).toContainText("Time is up");
  await page.locator("#ex-confirm-go").click();
  await expect(page.locator("#ex-result")).toBeVisible();
  await expect(page.locator("#ex-score")).toHaveText("15 / 21", { timeout: 20_000 });
  await expect(page.locator("#ex-feedback")).toContainText("What you did well");
  await expect(page.locator("#ex-grade-status")).toHaveText("Examiner's report ready");
  expect(posts).toHaveLength(1);
  expect(posts[0].options).toEqual({ task: "marker", webSearch: false });
  expect(posts[0].text).toContain("Discuss the doctrine of consideration.");
  expect(posts[0].text).toContain("Student's answer: Consideration is something of value");
  expect(posts[0].text).toContain("Official answer: A");
  await expect.poll(() => spoken(page), { timeout: 7_000 }).toContain("Score 15 out of 21");

  // Close the section: packet cleared, back to Fire Counsel AI.
  await page.locator("#ex-close").click();
  await expect(page).toHaveURL(/ai\.html$/);
  expect(await page.evaluate(() => localStorage.getItem("fire-counsel-examiner-packet-v1"))).toBe(null);
  expect(await page.evaluate(() => localStorage.getItem("fire-counsel-examiner-run-exam-browser-1"))).toBe(null);
});

// The voice conversation: the page loads, the Discuss button opens the panel
// and the microphone gate engages — all with speech APIs faked so the test
// never touches a real microphone or speaker.
import { test, expect, stubAuth, student } from "./fixtures.mjs";
import { startChatApi } from "./real-api.mjs";

async function stubVoiceApis(page) {
  await page.addInitScript(() => {
    class FakeRecognition {
      constructor() { this.continuous = false; this.interimResults = false; this.maxAlternatives = 1; this.lang = ""; }
      start() { window.__recognition = this; queueMicrotask(() => this.onstart?.()); }
      stop() { queueMicrotask(() => this.onend?.()); }
      abort() { queueMicrotask(() => this.onend?.()); }
    }
    window.SpeechRecognition = FakeRecognition;
    window.webkitSpeechRecognition = FakeRecognition;
    class FakeUtterance { constructor(text) { this.text = text; } }
    window.SpeechSynthesisUtterance = FakeUtterance;
    Object.defineProperty(window, "speechSynthesis", {
      configurable: true,
      value: {
        speaking: false, pending: false,
        getVoices: () => [],
        speak(utterance) { if (utterance.onend) queueMicrotask(() => utterance.onend()); },
        cancel() {},
        pause() {}, resume() {}, addEventListener() {}, removeEventListener() {},
      },
    });
    // A mic whose signal follows window.__voice: near-zero room tone at rest,
    // loud speech-like peaks when the student "speaks".
    const analyser = { getFloatTimeDomainData(array) { array.fill(window.__voice ? 0.4 : 0.0005); } };
    analyser.fftSize = 2048;
    window.AudioContext = class FakeAudioContext {
      createAnalyser() { return analyser; }
      createMediaStreamSource() { return { connect() {} }; }
      async close() {}
    };
    window.webkitAudioContext = window.AudioContext;
    window.__voice = false;
    window.__say = (text) => {
      // The gate needs sustained voice before it opens, so switch the mic on
      // first and let it run briefly before the recogniser produces a result.
      window.__voice = true;
      setTimeout(() => {
        const recognizer = window.__recognition;
        if (recognizer) {
          recognizer.onresult?.({
            resultIndex: 0,
            results: [{ 0: { transcript: text }, isFinal: true, length: 1 }],
          });
        }
        setTimeout(() => { window.__voice = false; }, 800);
      }, 250);
    };
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: {
        getUserMedia: async () => ({ getTracks: () => [{ stop() {} }] }),
      },
    });
  });
}

test("voice gate opens for the student's voice: a spoken question reaches the chat", async ({ page }) => {
  const received = [];
  const api = await startChatApi(async ({ text }) => {
    received.push(text);
    return "Carlill v Carbolic held that a unilateral offer can ripen into a contract.";
  });
  try {
    await stubAuth(page, { user: student });
    await api.connect(page);
    await stubVoiceApis(page);
    await page.goto("/ai.html");
    await page.locator("#fc-mic").click();
    await expect(page.locator("#fcv-status")).toHaveText("Listening", { timeout: 10_000 });
    // The VAD polls every 60ms; give it a moment to register the room, then
    // "speak" and trigger the recogniser.
    await page.waitForTimeout(150);
    await page.evaluate(() => window.__say("What is the rule in Carlill versus Carbolic"));
    // The voice layer buffers the final result, waits out the silence window
    // and submits the question through the composer.
    await expect(page.locator(".ai-answer")).toContainText("Carlill", { timeout: 15_000 });
    expect(received).toEqual(["What is the rule in Carlill versus Carbolic"]);
  } finally { await api.close(); }
});

test("voice conversation opens with voice detection engaged and no page errors", async ({ page }) => {
  await stubAuth(page, { user: student });
  await stubVoiceApis(page);
  await page.goto("/ai.html");
  const mic = page.locator("#fc-mic");
  await expect(mic).toBeVisible({ timeout: 15_000 });
  await mic.click();
  const panel = page.locator("#fcv-panel");
  await expect(panel).toBeVisible();
  await expect(page.locator("#fcv-status")).toHaveText("Listening", { timeout: 10_000 });
  // The echo-cancelled microphone stream engaged, so the note reflects it.
  await expect(page.locator("#fcv-note")).toContainText("only responds to your voice", { timeout: 10_000 });
  // Ending the session closes the panel and hides the bar.
  await page.locator("#fcv-end").click();
  await expect(panel).toBeHidden();
  await expect(page.locator("#fcv-mini")).toBeHidden();
});

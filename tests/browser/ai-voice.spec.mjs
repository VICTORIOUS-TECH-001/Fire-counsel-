// The voice conversation: the page loads, the Discuss button opens the panel
// and the microphone gate engages — all with speech APIs faked so the test
// never touches a real microphone or speaker.
import { test, expect, stubAuth, student } from "./fixtures.mjs";

async function stubVoiceApis(page) {
  await page.addInitScript(() => {
    class FakeRecognition {
      constructor() { this.continuous = false; this.interimResults = false; this.maxAlternatives = 1; this.lang = ""; }
      start() { queueMicrotask(() => this.onstart?.()); }
      stop() { queueMicrotask(() => this.onend?.()); }
      abort() { queueMicrotask(() => this.onend?.()); }
    }
    window.SpeechRecognition = FakeRecognition;
    window.webkitSpeechRecognition = FakeRecognition;
    class FakeUtterance { constructor(text) { this.text = text; } }
    window.SpeechSynthesisUtterance = FakeUtterance;
    window.speechSynthesis = {
      speaking: false, pending: false,
      getVoices: () => [],
      speak(utterance) { if (utterance.onend) queueMicrotask(() => utterance.onend()); },
      cancel() {},
      pause() {}, resume() {}, addEventListener() {}, removeEventListener() {},
    };
    const silent = { getFloatTimeDomainData(array) { array.fill(0); } };
    window.AudioContext = class FakeAudioContext {
      createAnalyser() { return { fftSize: 2048, getFloatTimeDomainData: silent.getFloatTimeDomainData.bind(silent), connect() {} }; }
      createMediaStreamSource() { return { connect() {} }; }
      async close() {}
    };
    window.webkitAudioContext = window.AudioContext;
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: {
        getUserMedia: async () => ({ getTracks: () => [{ stop() {} }] }),
      },
    });
  });
}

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

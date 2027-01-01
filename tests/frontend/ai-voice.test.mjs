import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { spokenText, speechChunks, voiceCommand, wordCount, SILENCE_MS, BARGE_IN_MIN_WORDS, BARGE_IN_GRACE_MS, rms, peak, signalStrength, VoiceGate, echoOverlap, isEcho, shouldBargeIn, contentWords } from "../../ai-voice.mjs";

const read = path => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");

test("answers are read as words: markdown, links and raw URLs are removed", () => {
  const text = spokenText("## Offer\n**Carlill v Carbolic** is at [the report](https://example.com/x) and https://lawlibrary.test/a.\n| a | b |\n|---|---|");
  assert.doesNotMatch(text, /[*#|\[\]]|https?:/);
  assert.match(text, /Carlill versus Carbolic is at the report and/);
  assert.equal(spokenText(""), "");
});

test("long answers are spoken in pieces under the browser's utterance limit", () => {
  const sentence = "The offer must be communicated to the offeree before acceptance can take effect. ";
  const chunks = speechChunks(sentence.repeat(12));
  assert.ok(chunks.length > 1);
  assert.ok(chunks.every(chunk => chunk.length < 260), "no piece is too long for the browser");
  assert.equal(chunks.join(" ").replace(/\s+/g, " ").trim(), sentence.repeat(12).replace(/\s+/g, " ").trim());
  assert.deepEqual(speechChunks("   "), []);
});

test("spoken control words act on the conversation and are never sent as questions", () => {
  assert.equal(voiceCommand("Wait."), "stop");
  assert.equal(voiceCommand("stop!"), "stop");
  assert.equal(voiceCommand("Repeat that"), "repeat");
  assert.equal(voiceCommand("let me finish the question"), "hold");
  assert.equal(voiceCommand("Explain further the doctrine of consideration"), null);
  assert.equal(voiceCommand("Give me a Nigerian case on offer"), null);
  assert.equal(voiceCommand(""), null);
});

test("the conversation waits for the student to finish and ignores a single stray word", () => {
  assert.ok(SILENCE_MS >= 1000, "a pause of about a second marks the end of a question");
  assert.equal(wordCount("  offer  and  acceptance "), 3);
  assert.equal(wordCount(""), 0);
  assert.ok(BARGE_IN_MIN_WORDS >= 2, "one word is not enough to interrupt the AI");
});

test("the Discuss button opens the voice conversation and the page loads its style and module", () => {
  const html = read("ai.html");
  assert.match(html, /<link href="\.\/ai-voice\.css" rel="stylesheet"\/>/);
  assert.match(html, /<script type="module" src="\.\/ai-voice\.mjs"><\/script>/);
  assert.match(html, /id="fc-mic"[^>]*aria-label="Start a voice conversation with Fire Counsel Ai"/);
});

test("the composer reports every submitted question so the voice conversation can follow it", () => {
  const studio = read("ai-studio.mjs");
  assert.match(studio, /announce\(\{ state: "sent" \}\)/);
  assert.match(studio, /announce\(\{ state: "failed"/);
  assert.match(studio, /announce\(\{ state: latest\.status === "failed" \? "failed" : "answer"/);
  assert.doesNotMatch(studio, /Voice typing \(Chrome on Android supports this\)/);
});

test("the new voice files are served and cached with the rest of the chat page", () => {
  const manifest = JSON.parse(read("public-files.json")).files;
  const sw = read("sw.js");
  for (const file of ["ai-voice.mjs", "ai-voice.css"]) {
    assert.ok(manifest.includes(file), `${file} is in the public allowlist`);
    assert.ok(sw.includes(`"./${file}"`), `${file} is in the offline shell`);
  }
});

test("echo overlap detects the AI's own words and lets the student's words through", () => {
  const ai = "The offer must be communicated to the offeree before acceptance takes effect";
  assert.ok(contentWords("The offer of the week").includes("offer"));
  assert.ok(echoOverlap("the offer must be communicated", ai) >= 0.5);
  assert.ok(isEcho("the offer must be communicated", ai));
  assert.ok(!isEcho("Explain promissory estoppel in Nigerian contract law", ai));
  assert.equal(isEcho("", ai), false);
});

test("barge-in requires sustained, confirmed, non-echo user speech after the grace period", () => {
  const base = { heard: "wait a moment", aiSpoken: "Consideration is the price of the promise", speakingMs: 5000, voiceActive: true, echoTail: false };
  assert.equal(shouldBargeIn(base), true, "sustained user voice past the grace period interrupts");
  assert.equal(shouldBargeIn({ ...base, speakingMs: BARGE_IN_GRACE_MS - 1 }), false, "the AI gets the first moments to itself");
  assert.equal(shouldBargeIn({ ...base, voiceActive: false }), false, "no confirmed user voice, no interruption");
  assert.equal(shouldBargeIn({ ...base, echoTail: true }), false, "the echo tail never interrupts");
  assert.equal(shouldBargeIn({ ...base, heard: "wait" }), false, "a cough is not enough words");
  assert.equal(shouldBargeIn({ ...base, heard: "consideration is the price" }), false, "the AI's own words are dropped");
});

test("the voice gate stays closed for noise and the AI, and opens for the student", () => {
  const gate = new VoiceGate({ threshold: 0.025, noiseFactor: 2.5, startMs: 90, hangoverMs: 400, noiseFloor: 0.008 });
  assert.equal(gate.update(0.3, 1000, { inhibited: true }), false, "the echo tail inhibits the gate entirely");
  assert.equal(gate.open, false);
  assert.equal(gate.update(0.001, 1100), false, "a quiet room never opens the gate");
  assert.equal(gate.update(0.2, 1200), false, "voice must be sustained, not a click");
  assert.equal(gate.update(0.2, 1250), false);
  assert.equal(gate.update(0.2, 1400), true, "sustained voice opens the gate");
  assert.equal(gate.update(0.0005, 1450), true, "hangover keeps the gate open through word gaps");
  assert.equal(gate.update(0.0005, 2000), false, "the gate closes after silence");
  const gate2 = new VoiceGate({ threshold: 0.025, noiseFactor: 2.5, startMs: 90, hangoverMs: 400, noiseFloor: 0.008 });
  assert.equal(gate2.update(0.06, 1000, { boost: 5 }), false, "during AI speech the gate needs much more than normal bleed");
  assert.ok(rms(new Float32Array(128).fill(0)) === 0);
  assert.ok(rms(new Float32Array(128).fill(0.5)) > 0.4);
});

test("quiet but real speech still opens the gate: peak energy counts, not just average energy", () => {
  // A near-silent mic with one loud speech peak: RMS stays under the
  // threshold, the peak-weighted score must open the gate.
  const quiet = new Float32Array(2048).fill(0.001);
  quiet[1000] = 0.3;
  assert.ok(rms(quiet) < 0.025, "average energy hides the speech");
  assert.ok(signalStrength(quiet) >= 0.025, "peak energy finds the speech");
  assert.equal(peak(new Float32Array(64).fill(0)), 0);
  const gate = new VoiceGate({ threshold: 0.025, noiseFactor: 2.5, startMs: 90, hangoverMs: 400, noiseFloor: 0.008 });
  assert.equal(gate.update(signalStrength(quiet), 1000), false);
  assert.equal(gate.update(signalStrength(quiet), 1050), false);
  assert.equal(gate.update(signalStrength(quiet), 1120), true, "sustained speech opens the gate");
});

test("the microphone is opened with echo cancellation and questions go through the composer", () => {
  const source = read("ai-voice.mjs");
  assert.match(source, /echoCancellation: true/);
  assert.match(source, /noiseSuppression: true/);
  assert.match(source, /autoGainControl: true/);
  assert.match(source, /getUserMedia/);
  assert.match(source, /requestSubmit\(\)/);
});

test("the chat defers to the voice conversation so two voices never overlap", () => {
  const studio = read("ai-studio.mjs");
  assert.match(studio, /fc:voice-session/);
  assert.match(studio, /voiceSessionActive/);
});

test("the voice conversation keeps the API key and audio out of the page", () => {
  const source = read("ai-voice.mjs");
  assert.doesNotMatch(source, /fetch\(|XMLHttpRequest|GEMINI|api[_-]?key/i);
  assert.doesNotMatch(source, /localStorage|sessionStorage/, "no transcript is kept in browser storage");
});

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { spokenText, speechChunks, voiceCommand, wordCount, SILENCE_MS, BARGE_IN_MIN_WORDS } from "../../ai-voice.mjs";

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

test("the voice conversation keeps the API key and audio out of the page", () => {
  const source = read("ai-voice.mjs");
  assert.doesNotMatch(source, /fetch\(|XMLHttpRequest|GEMINI|api[_-]?key/i);
  assert.doesNotMatch(source, /localStorage|sessionStorage/, "no transcript is kept in browser storage");
});

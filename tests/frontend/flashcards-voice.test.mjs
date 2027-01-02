// The flashcards read with the Library's voice.
//
// One model, one set of reading rules, one cache and no cloud: a card is read
// by the same on-device engine that reads a judgment, so a citation, a Latin
// maxim and a Nigerian name sound the same on both. The device's own voice is
// only what a student hears before the files arrive.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";

import { KOKORO_VOICES } from "../../library-kokoro.mjs";

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");
const voice = read("student-workspace/src/flashcards/voice/kokoro.ts");
const study = read("student-workspace/src/flashcards/components/StudyView.tsx");
const storage = read("student-workspace/src/flashcards/utils/storage.ts");
const api = read("student-workspace/src/flashcards/api/flashcards.ts");

test("flashcards voice: a card is read by the Library's own engine, on the device", () => {
  assert.match(voice, /library-voice-worker\.mjs/, "the Library's worker is the engine");
  assert.match(voice, /new Worker\(WORKER_URL, \{ type: "module" \}\)/);
  assert.match(voice, /from "\.\.\/\.\.\/\.\.\/\.\.\/library-kokoro\.mjs"/, "the Library's words, not a copy of them");
  assert.match(voice, /splitForSpeech/, "a card is cut where a voice breathes");
  assert.match(voice, /wavBytes/, "the samples become a WAV the player can pause and seek");
});

test("flashcards voice: the same voices as the Library, and the Nigerian-English first one", () => {
  assert.match(voice, /KOKORO_VOICES\.map/, "the list is the Library's list");
  assert.match(storage, /DEFAULT_FLASHCARD_VOICE/);
  assert.match(storage, /VOICE_IDS\.has\(p\.aiVoice\)/, "a voice saved before the Library's voices is replaced, not trusted");
  const british = KOKORO_VOICES.filter((entry) => entry.id.startsWith("b")).map((entry) => entry.id);
  assert.ok(british.includes("bf_emma"), "Emma is offered");
  assert.ok(british.includes("bm_george"), "George is offered");
});

test("flashcards voice: nothing is sent to a server, and the device voice is the fallback", () => {
  assert.doesNotMatch(study, /synthesizeSpeech/, "the cloud speech call is gone");
  assert.doesNotMatch(api, /flashcards\/tts/, "its endpoint is no longer called");
  assert.match(study, /flashcardVoice\.ready/, "the natural voice reads when it is here");
  assert.match(study, /await speakDevice\(text, prefs\.rate\)/, "the device voice reads when it is not");
  assert.match(study, /flashcardVoice\.stop\(\)/, "stopping the cards stops the voice");
  assert.match(study, /data-voice-status/, "the download says what it is doing");
});

test("flashcards voice: the worker the page starts is one the site really serves", () => {
  const served = JSON.parse(read("public-files.json")).files;
  assert.ok(served.includes("library-voice-worker.mjs"));
  assert.ok(served.includes("library-kokoro.mjs"));
  assert.ok(served.includes("library-pronounce.mjs"));
});

test("flashcards voice: the shipped bundle starts the Library worker and calls no speech API", () => {
  const bundle = new URL("../../assets/student-workspace/bundle/", import.meta.url);
  const scripts = readdirSync(bundle).filter((name) => name.endsWith(".js"));
  const code = scripts.map((name) => readFileSync(new URL(name, bundle), "utf8")).join("\n");
  assert.match(code, /library-voice-worker\.mjs/, "the built app points at the Library's worker");
  assert.doesNotMatch(code, /flashcards\/tts/, "no speech request leaves the browser");
  assert.match(code, /bf_emma/, "the Nigerian-English-first voice is in the build");
});

// Fire Counsel Library — reads a document aloud, sentence by sentence.
// Kokoro voices are made on this device by library-voice-worker.mjs; the
// device's own voice needs no download and is the fallback.
import { joinWavs, KOKORO_BYTES, KOKORO_CACHE, missingBytes, wavBytes } from "./library-kokoro.mjs";
import { encodeMp3 } from "./library-mp3.mjs";
import { sha256Hex } from "./library-core.mjs";
import { $, el, icon } from "./library-dom.mjs";
import { getSetting, setSetting, SPEECH_CACHE } from "./library-store.mjs";

const AHEAD = 6; // sentences prepared while one is playing
const KEPT = 24; // sentences held in memory
const SAVED = 150; // sentences kept on the device, about 30 MB

// --- Kokoro ---------------------------------------------------------------------------

// `stage` is off, downloading, starting or ready. `missing` is how many bytes are
// not in the browser's cache yet, and null until that has been checked. `first`
// is true from a download until its engine has started.
// `heard` is true once one sentence's audio exists on this page, from the
// cache or the worker, so the player can tell the first wait from a later one.
const kokoro = { worker: null, loading: null, stage: "off", missing: null, loaded: 0, waited: 0, clock: 0, first: false, heard: false, error: "", giveUp: null, jobs: new Map(), lastId: 0, pace: 0 };
const watchers = new Set();
const announce = () => { for (const run of [...watchers]) run(); };
/** Runs `run` whenever the download or the engine moves on. Returns a function that stops it. */
export function watchKokoro(run) { watchers.add(run); return () => watchers.delete(run); }
export const kokoroState = () => ({ stage: kokoro.stage, missing: kokoro.missing, loaded: kokoro.loaded, total: KOKORO_BYTES, waited: kokoro.waited, first: kokoro.first, error: kokoro.error });
export const megabytes = (bytes) => Math.max(1, Math.round(bytes / 1e6));

/** How many bytes a Kokoro voice still has to download: 0 once it is on this device. */
export async function kokoroMissing() {
  try { kokoro.missing = await missingBytes(await caches.open(KOKORO_CACHE)); } catch { kokoro.missing = KOKORO_BYTES; }
  return kokoro.missing;
}
export async function removeKokoro() {
  stopKokoro(new Error("The voices were removed"));
  await Promise.all([caches.delete(KOKORO_CACHE), caches.delete(SPEECH_CACHE)]);
  await kokoroMissing();
}

function stopKokoro(error) {
  clearInterval(kokoro.clock);
  kokoro.worker?.terminate();
  kokoro.giveUp?.(error);
  for (const job of kokoro.jobs.values()) { clearTimeout(job.timer); job.reject(error); }
  kokoro.jobs.clear();
  Object.assign(kokoro, { worker: null, giveUp: null, loading: null, stage: "off", loaded: 0, waited: 0, first: false });
}

// The engine normally starts in seconds. Some phones never finish starting it
// with several threads and say nothing, so it is started again with one.
const PATIENCE = { several: 40, one: 150 };
const threadsHere = () => (globalThis.crossOriginIsolated && !getSetting("voice-one-thread", false) ? Math.min(4, navigator.hardwareConcurrency || 1) : 1);

// The engine's code is kept by the offline worker (sw.js), which is not in charge
// of the page yet when the voices are downloaded on the very first visit.
const ENGINE_CODE = ["./vendor/ort/ort.wasm.min.mjs", "./vendor/ort/ort-wasm-simd-threaded.mjs", "./vendor/phonemizer/phonemizer.js"];
async function keepEngineCode() {
  const workers = navigator.serviceWorker;
  if (!workers) return;
  await workers.ready;
  if (!workers.controller) await new Promise((resolve) => { workers.addEventListener("controllerchange", resolve, { once: true }); });
  await Promise.all(ENGINE_CODE.map((path) => fetch(new URL(path, import.meta.url))));
}

/** Downloads what is missing, keeps it, and starts the engine. */
export function loadKokoro() {
  kokoro.loading ??= new Promise((resolve, reject) => {
    const fail = (message) => {
      kokoro.error = message || "The voice could not start";
      stopKokoro(new Error(kokoro.error));
      announce();
      kokoroMissing().then(announce); // the files may all be here, and only the engine failed
    };
    kokoro.giveUp = reject;
    const launch = (threads, again = false) => {
      kokoro.worker?.terminate();
      const worker = new Worker(new URL("./library-voice-worker.mjs", import.meta.url), { type: "module" });
      const here = (run) => (event) => { if (kokoro.worker === worker) run(event); };
      Object.assign(kokoro, { worker, waited: 0, first: kokoro.first || kokoro.missing > 0, stage: kokoro.missing ? "downloading" : "starting" });
      worker.onerror = here((event) => { event.preventDefault(); fail(event.message); });
      worker.onmessage = here(({ data }) => {
        if (data.type === "progress") {
          kokoro.loaded = data.loaded;
          if (data.starting) kokoro.stage = "starting";
          announce();
        } else if (data.type === "ready") {
          clearInterval(kokoro.clock);
          if (again) setSetting("voice-one-thread", true);
          keepEngineCode().catch(() => {}); // tried again whenever the voices start
          kokoroMissing().then(() => { kokoro.stage = "ready"; kokoro.first = false; announce(); resolve(); });
        } else if (data.type === "failed" && !data.id) {
          fail(data.message);
        } else if (data.type === "working") {
          const job = kokoro.jobs.get(data.id);
          if (job) armStall(data.id, job); // waiting in line is not the worker going quiet
        } else {
          finishClip(data);
        }
      });
      worker.postMessage({ type: "load", threads });
      clearInterval(kokoro.clock);
      kokoro.clock = setInterval(() => {
        if (kokoro.stage !== "starting") return;
        kokoro.waited += 1; // counted, so time asleep in a pocket does not count
        if (kokoro.waited < (threads > 1 ? PATIENCE.several : PATIENCE.one)) announce();
        else if (threads > 1) launch(1, true);
        else fail("The voice did not start");
      }, 1000);
    };
    kokoro.error = "";
    (kokoro.missing === null ? kokoroMissing() : Promise.resolve()).then(() => { launch(threadsHere()); announce(); });
  });
  return kokoro.loading;
}

function finishClip(data) {
  const job = kokoro.jobs.get(data.id);
  kokoro.jobs.delete(data.id);
  clearTimeout(job?.timer);
  if (data.type === "failed") { job?.reject(new Error(data.message)); return; }
  const seconds = data.samples.length / 24000;
  kokoro.pace = kokoro.pace ? kokoro.pace * 0.7 + (data.ms / 1000 / seconds) * 0.3 : data.ms / 1000 / seconds;
  job?.resolve(new Blob([wavBytes(data.samples)], { type: "audio/wav" }));
}

// Sentences that were made are kept, so a document that was opened before speaks
// at once, while the engine is still starting. The newest ones stay.
const speechAddress = async (key) => `https://speech.invalid/${await sha256Hex(new TextEncoder().encode(key))}`;
async function savedSpeech(key) {
  try { return await (await (await caches.open(SPEECH_CACHE)).match(await speechAddress(key)))?.blob(); } catch { return undefined; }
}
async function saveSpeech(key, blob) {
  try {
    const cache = await caches.open(SPEECH_CACHE);
    await cache.put(await speechAddress(key), new Response(blob));
    const all = await cache.keys();
    await Promise.all(all.slice(0, Math.max(0, all.length - SAVED)).map((old) => cache.delete(old)));
  } catch { /* storage is full or not allowed: it is made again next time */ }
}
// A phone can go quiet while a sentence is being made: its threads wedge, or
// the browser takes the worker away. Without an answer the player would wait
// for ever on one sentence, so every sentence has a clock. Several processor
// cores are given less time than one, because several are what wedge.
const STALLS = { several: 45_000, one: 90_000 };

/** Starts (or restarts) the clock that says the worker has gone quiet on a sentence. */
function armStall(id, job) {
  clearTimeout(job.timer);
  job.timer = setTimeout(() => {
    if (kokoro.jobs.get(id) !== job) return; // it arrived after all, or was cancelled
    kokoro.jobs.delete(id);
    console.warn("Kokoro did not answer a sentence", id);
    job.reject(Object.assign(new Error("The voice went quiet"), { stall: true }));
  }, getSetting("voice-one-thread", false) ? STALLS.one : STALLS.several);
}

function makeClip(text, voice, speed) {
  kokoro.lastId += 1;
  const id = kokoro.lastId;
  const promise = new Promise((resolve, reject) => {
    const job = { resolve, reject, timer: 0 };
    kokoro.jobs.set(id, job);
    armStall(id, job);
    kokoro.worker.postMessage({ type: "speak", id, text, voice, speed });
  });
  return { id, promise };
}
/** Forgets the waiting sentences. The one being made is kept: it is work already paid for. */
function cancelWaiting() {
  kokoro.worker?.postMessage({ type: "cancel" });
  const [running, ...waiting] = kokoro.jobs.keys();
  for (const id of waiting) {
    const job = kokoro.jobs.get(id);
    clearTimeout(job?.timer);
    kokoro.jobs.delete(id);
    // Waiting without an answer would hang whoever asked — the player has
    // left those sentences, and an audio file being made learns to stop.
    job?.reject(Object.assign(new Error("No longer needed"), { name: "Cancelled" }));
  }
  return running;
}

let restarting = null;
/**
 * Starts the engine again after it went quiet — with one processor core,
 * because a phone's threads are what wedge. Callers share one restart.
 */
function restartKokoro() {
  restarting ??= (async () => {
    if (!getSetting("voice-one-thread", false)) setSetting("voice-one-thread", true);
    stopKokoro(new Error("The voice went quiet"));
    await loadKokoro();
  })().finally(() => { restarting = null; });
  return restarting;
}

/**
 * One sentence as a WAV blob: the device's cache first, else made by the
 * worker. If the worker goes quiet mid-sentence the engine is started again
 * with one processor core and the sentence is tried once more, so reading
 * carries on instead of stopping for good.
 */
export async function sentenceWav(text, voice, speed, { alive, onjob } = {}) {
  const key = `${voice}|${speed}|${text}`;
  const cached = await savedSpeech(key);
  if (cached) { kokoro.heard = true; return cached; }
  await loadKokoro();
  const isAlive = alive ?? (() => true);
  if (!isAlive()) throw new Error("No longer needed");
  const make = async () => {
    const job = makeClip(text, voice, speed);
    onjob?.(job.id);
    const blob = await job.promise;
    saveSpeech(key, blob);
    kokoro.heard = true;
    return blob;
  };
  try {
    return await make();
  } catch (error) {
    if (!error?.stall || !isAlive()) throw error;
    console.warn("Kokoro went quiet on a sentence; starting again with one processor core");
    await restartKokoro();
    if (!isAlive()) throw new Error("No longer needed");
    return make(); // a second quiet answer fails here and is reported
  }
}

/**
 * The whole `units` document as one MP3 file, sentence by sentence, with the
 * same voice that is heard in the reader — text never leaves the device.
 * `onprogress` runs with (done, total) while the sentences are made and
 * `onencode` with 0..1 while they become the file; `signal` stops it.
 */
export async function documentAudio(units, { voice, speed = 1, onprogress, onencode, signal } = {}) {
  if (voice?.engine !== "kokoro") throw new Error("Choose a Kokoro voice to save the document as audio.");
  await loadKokoro();
  const blobs = [];
  for (let index = 0; index < units.length; index += 1) {
    if (signal?.aborted) throw new DOMException("Stopped", "AbortError");
    blobs.push(await sentenceWav(units[index].text, voice.id, speed));
    onprogress?.(index + 1, units.length);
  }
  const joined = await joinWavs(blobs);
  return encodeMp3(joined, { onprogress: onencode, signal });
}

/**
 * The one download, as a card for a sheet: what it costs, how far it is, and
 * that it is done. `onget` starts it; `more` adds buttons once the voices are here.
 */
export function voiceCard(onget, more = () => []) {
  const box = el("section", { class: "lib-download" });
  const stop = () => { stopKokoro(new Error("Stopped")); kokoroMissing().then(announce); };
  let shown = "";
  const draw = () => {
    const { stage, missing, loaded, total, waited, first, error } = kokoroState();
    const phase = stage === "ready" ? "ready" : stage === "downloading" || first ? stage : missing ? "missing" : "kept";
    if (phase + error + missing !== shown) {
      shown = phase + error + missing;
      const size = megabytes(missing);
      const title = { missing: missing < total ? "Finish the voice download" : "Download the voices once", downloading: "Downloading the voices", starting: "Getting the voices ready", ready: "The voices are ready", kept: "The voices are on this device" }[phase];
      const text = {
        missing: `Ten natural Kokoro voices, made on your device. This takes ${size} MB one time. They stay in this browser and work offline. Use Wi-Fi if your data is limited.`,
        ready: missing ? "This browser did not keep every voice file, perhaps because its storage is full. They work until you close this page." : "They are kept in this browser, work offline and use no more data.",
        kept: "They are kept in this browser, work offline and use no more data.",
      }[phase] || "";
      box.dataset.phase = phase;
      box.replaceChildren(
        el("h3", { html: `${icon(phase === "ready" || phase === "kept" ? "done" : "save")}<span>${title}</span>` }),
        error ? el("p", { class: "lib-warning", role: "alert" }, missing ? "The download stopped. Check your connection and try again. What has arrived is kept." : "The voice engine did not start. Close other tabs and apps and try again, or choose the device voice.") : "",
        el("p", { class: "lib-hint", role: "status" }, text),
        phase === "downloading" || phase === "starting" ? el("div", { class: "lib-meter" }, el("i")) : "",
        el("div", { class: "lib-row" },
          phase === "missing" ? el("button", { class: "lib-btn is-primary", id: "voice-download", type: "button", onclick: onget }, `${error ? "Try again" : "Download"} (${size} MB)`) : "",
          phase === "downloading" ? el("button", { class: "lib-btn is-small", type: "button", onclick: stop }, "Stop") : "",
          ...(phase === "ready" || phase === "kept" ? more() : [])),
      );
    }
    if (phase === "downloading" || phase === "starting") {
      $(".lib-meter i", box).style.width = `${(loaded / total) * 100}%`;
      $(".lib-hint", box).textContent = phase === "downloading" ? `${megabytes(loaded)} of ${megabytes(total)} MB. You can close this and go on reading.` : `Everything has arrived. ${waited > 3 ? `Starting, ${waited} seconds…` : "Starting…"}`;
    }
  };
  draw();
  const unwatch = watchKokoro(() => { if (box.isConnected) draw(); else unwatch(); });
  return box;
}

// --- The device's own voice ---------------------------------------------------------------

export const hasDeviceVoice = () => "speechSynthesis" in window && "SpeechSynthesisUtterance" in window;
export function deviceVoices() {
  if (!hasDeviceVoice()) return [];
  const voices = window.speechSynthesis.getVoices?.() || [];
  const english = voices.filter((voice) => /^en\b/i.test(voice.lang.replace("_", "-")));
  return (english.length ? english : voices).slice(0, 12);
}

// --- Player ----------------------------------------------------------------------------------

/**
 * Plays `units` ({ text, … }) from an index. `onchange(narrator)` runs whenever
 * the sentence or the status changes: idle, loading, buffering, playing, paused
 * or failed.
 */
export class Narrator {
  constructor(onchange) {
    this.onchange = onchange;
    this.units = [];
    this.index = 0;
    this.status = "idle";
    this.message = "";
    this.voice = getSetting("voice", null); // { engine: "kokoro" | "device", id }
    this.speed = getSetting("voice-speed", 1);
    this.audio = new Audio();
    this.clips = new Map();
    this.resumeAt = 0;
    this.run = 0; // a new number stops everything started before it
    watchKokoro(() => { if (this.status === "loading") this.#set(kokoro.stage === "ready" ? "buffering" : "loading"); });
  }

  get active() { return ["loading", "buffering", "playing"].includes(this.status); }
  get unit() { return this.units[this.index]; }
  /** The device makes speech more slowly than it is spoken. */
  get slow() { return this.voice?.engine === "kokoro" && kokoro.pace > 1.25; }
  /** No sentence's audio exists on this page yet, so the wait may be long. */
  get first() { return !kokoro.heard; }

  start(units, index = 0) {
    this.#halt();
    this.units = units;
    this.index = index;
    this.resumeAt = 0;
    this.play();
  }

  /** New text for the same document (a scanned page was just read). */
  replace(units, index) { this.units = units; this.index = index; }

  /** Makes these sentences before anyone asks, so they play at once. */
  prime(units) {
    if (this.status === "idle" && this.voice?.engine === "kokoro") for (const unit of units) this.#clip(unit);
    return loadKokoro();
  }

  play() {
    if (!this.unit) { this.#set("idle"); return; }
    if (this.voice?.engine === "kokoro") this.unlock();
    this.#speak();
  }

  pause() {
    if (!this.active) return;
    const time = this.status === "playing" && this.voice?.engine === "kokoro" ? this.audio.currentTime : 0;
    this.#halt(true);
    this.resumeAt = time;
    this.#set("paused");
  }

  toggle() { if (this.active) this.pause(); else this.play(); }

  step(by) {
    const active = this.active;
    this.#halt();
    this.resumeAt = 0;
    this.index = Math.min(Math.max(this.index + by, 0), this.units.length - 1);
    if (active) this.play(); else this.#set(this.status);
  }

  stop() {
    this.#halt();
    this.resumeAt = 0;
    this.#set("idle");
  }

  choose(voice) { this.voice = voice; setSetting("voice", voice); this.#restart(); }
  /** Another voice for now, without forgetting the chosen one. */
  borrow(voice) { this.voice = voice; this.#restart(); }
  setSpeed(speed) { this.speed = speed; setSetting("voice-speed", speed); this.#restart(); }

  #restart() {
    const active = this.active || this.status === "failed";
    this.#halt();
    this.resumeAt = 0;
    if (active) this.play();
  }

  #set(status, message = "") {
    this.status = status;
    this.message = message;
    this.onchange(this);
  }

  /** `goOn` keeps making the next sentences: a pause lets a slow phone get ahead. */
  #halt(goOn = false) {
    this.run += 1;
    this.audio.pause();
    // Chrome on Android can stay paused after a cancel, so the next sentence
    // is never spoken; resuming here is a no-op where that does not happen.
    if (hasDeviceVoice()) { window.speechSynthesis.cancel(); try { window.speechSynthesis.resume(); } catch { /* not on this browser */ } }
    if (goOn) return;
    const running = cancelWaiting(); // the others are for a place we have left
    for (const [key, clip] of this.clips) if (!clip.url && clip.id !== running) this.clips.delete(key);
  }

  /** Phones only let a page play sound later if it played some during a tap. */
  unlock() {
    if (this.unlocked) return;
    this.unlocked = true;
    this.audio.src = URL.createObjectURL(new Blob([wavBytes(new Float32Array(480))], { type: "audio/wav" }));
    this.audio.play().catch(() => { this.unlocked = false; });
  }

  async #speak() {
    this.run += 1;
    const run = this.run;
    const current = () => run === this.run;
    try {
      while (current() && this.unit) {
        if (this.voice?.engine === "kokoro") await this.#sayKokoro(current); else await this.#sayDevice();
        if (!current()) return;
        this.resumeAt = 0;
        this.index += 1;
      }
      if (current()) { this.index = 0; this.#set("idle", "finished"); }
    } catch (error) {
      if (!current()) return;
      // Nobody has tapped on this page yet, so the browser will not play sound.
      if (/not-?allowed/i.test(`${error.name} ${error.message}`)) { this.#set("paused", "tap"); return; }
      console.warn("Reading aloud stopped", error);
      this.#set("failed", this.voice?.engine === "kokoro" ? `The Kokoro voice could not be used. ${kokoro.missing ? "Check your connection" : "Close other tabs and apps"} and try again, or listen with the device voice.` : "This browser has no voice for reading aloud. Choose a Kokoro voice instead.");
    }
  }

  async #sayKokoro(current) {
    const clip = this.#clip(this.unit);
    if (!clip.url && !await clip.saved && current()) this.#set(kokoro.stage === "ready" ? "buffering" : "loading");
    if (!current()) return;
    this.#prepare();
    const url = await clip.promise;
    if (!current()) return;
    this.#prepare();
    this.audio.src = url;
    if (this.resumeAt) this.audio.currentTime = this.resumeAt;
    const ended = new Promise((resolve, reject) => {
      this.audio.onended = () => { this.audio.onpause = null; resolve(); };
      this.audio.onerror = () => { this.audio.onpause = null; reject(new Error("The sound could not be played")); };
      // A phone can pause the sound for a moment (a call, a headset, another
      // app) without the player being paused; carry on, so that is not where
      // the reading stops. Narrator.pause changes `run`, so it still wins.
      this.audio.onpause = () => { if (current() && this.audio.paused) this.audio.play().catch(() => {}); };
    });
    await this.audio.play();
    if (!current()) return;
    this.#set("playing");
    await ended;
  }

  #clip({ text }) {
    const key = `${this.voice.id}|${this.speed}|${text}`;
    const known = this.clips.get(key);
    if (known) return known;
    const { voice: { id: voice }, speed } = this;
    const saved = savedSpeech(key);
    const clip = { id: 0, url: "", saved: saved.then(Boolean) };
    this.clips.set(key, clip);
    clip.promise = (async () => {
      // sentenceWav shares the cache and the quiet-worker recovery with the
      // audio file saved from the Listen sheet.
      const blob = await sentenceWav(text, voice, speed, {
        alive: () => this.clips.get(key) === clip,
        onjob: (id) => { clip.id = id; },
      });
      clip.url = URL.createObjectURL(blob);
      return clip.url;
    })();
    clip.promise.catch(() => { if (this.clips.get(key) === clip) this.clips.delete(key); });
    for (const [oldKey, old] of this.clips) {
      if (this.clips.size <= KEPT) break;
      if (old.url) { URL.revokeObjectURL(old.url); this.clips.delete(oldKey); }
    }
    return clip;
  }
  #prepare() {
    for (let index = this.index + 1; index <= this.index + AHEAD && index < this.units.length; index += 1) this.#clip(this.units[index]);
  }

  #sayDevice() {
    if (!hasDeviceVoice()) throw new Error("No speech synthesis");
    this.#set("playing");
    return new Promise((resolve, reject) => {
      const utterance = new SpeechSynthesisUtterance(this.unit.text);
      utterance.rate = this.speed;
      const voice = deviceVoices().find((item) => item.voiceURI === this.voice?.id);
      if (voice) { utterance.voice = voice; utterance.lang = voice.lang; } else utterance.lang = "en";
      utterance.onend = resolve;
      utterance.onerror = (event) => (/interrupted|canceled/.test(event?.error) ? resolve() : reject(new Error(event?.error)));
      this.utterance = utterance; // Chrome drops an utterance nobody holds, and its onend with it
      window.speechSynthesis.speak(utterance);
    });
  }
}

/** Play and pause from the lock screen and headphones. */
export function connectMediaKeys(narrator, title) {
  if (!("mediaSession" in navigator)) return;
  if ("MediaMetadata" in window) {
    navigator.mediaSession.metadata = new MediaMetadata({ title, artist: "Fire Counsel Library", artwork: [{ src: "./assets/fire-counsel-512.png", sizes: "512x512", type: "image/png" }] });
  }
  const keys = { play: () => narrator.play(), pause: () => narrator.pause(), nexttrack: () => narrator.step(1), previoustrack: () => narrator.step(-1) };
  for (const [key, run] of Object.entries(keys)) {
    try { navigator.mediaSession.setActionHandler(key, run); } catch { /* not on this browser */ }
  }
}

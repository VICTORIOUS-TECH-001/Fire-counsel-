// Fire Counsel Library, reads a document aloud, sentence by sentence.
// Kokoro voices are made on this device by library-voice-worker.mjs; the
// device's own voice needs no download and is the fallback.
import { DEFAULT_VOICE_ID, joinWavs, KOKORO_BYTES, KOKORO_CACHE, KOKORO_FILES, missingBytes, requiredFiles, wavBytes } from "./library-kokoro.mjs";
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
// `webgpu` is the engine the worker chose: true when the device's GPU makes
// the voices (faster), false when it fell back to the processor, null until
// the worker has said.
const kokoro = { worker: null, loading: null, stage: "off", missing: null, loaded: 0, waited: 0, clock: 0, first: false, heard: false, error: "", giveUp: null, jobs: new Map(), lastId: 0, pace: 0, ep: null, webgpu: null, voiceId: DEFAULT_VOICE_ID, total: KOKORO_BYTES };
const watchers = new Set();
const announce = () => { for (const run of [...watchers]) run(); };
/** Runs `run` whenever the download or the engine moves on. Returns a function that stops it. */
export function watchKokoro(run) { watchers.add(run); return () => watchers.delete(run); }
export const kokoroState = () => ({ stage: kokoro.stage, missing: kokoro.missing, loaded: kokoro.loaded, total: kokoro.total, waited: kokoro.waited, first: kokoro.first, error: kokoro.error, ep: kokoro.ep, webgpu: kokoro.webgpu });
export const megabytes = (bytes) => Math.max(1, Math.round(bytes / 1e6));

/** The voice the download is for: the one chosen, or the one students hear first. */
const chosenVoiceId = () => getSetting("voice", null)?.engine === "kokoro" ? getSetting("voice", null).id || DEFAULT_VOICE_ID : DEFAULT_VOICE_ID;
/** Whether the GPU engine is wanted: asked for, and offered by this browser. */
const wantWebGPU = () => getSetting("voice-webgpu", true) && "gpu" in navigator;

/** How many bytes a Kokoro voice still has to download: 0 once it is on this device. */
export async function kokoroMissing() {
  kokoro.voiceId = chosenVoiceId();
  kokoro.total = requiredFiles(kokoro.voiceId).reduce((sum, { bytes }) => sum + bytes, 0) + (kokoro.webgpu ? KOKORO_FILES.engineWebGPU.bytes : 0);
  try { kokoro.missing = await missingBytes(await caches.open(KOKORO_CACHE), { voiceId: kokoro.voiceId }); } catch { kokoro.missing = KOKORO_BYTES; }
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
  Object.assign(kokoro, { worker: null, giveUp: null, loading: null, stage: "off", loaded: 0, waited: 0, first: false, ep: null });
}

// The engine normally starts in seconds. Some phones never finish starting it
// with several threads and say nothing, so it is started again with one.
const PATIENCE = { several: 40, one: 150 };
// How long a Kokoro voice may leave the reader in silence before the device's
// own voice reads instead. The sentences can be slow; a minute of nothing is
// not slow, it is a voice that is not coming.
const DEVICE_AFTER = 60_000;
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

/** Downloads what is missing, keeps it, and starts the engine. `voiceId` is the voice to fetch. */
export function loadKokoro(voiceId) {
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
        } else if (data.type === "plan") {
          // Which engine this download is really for: the GPU build adds its
          // own size, and the progress shown must be the true one.
          kokoro.webgpu = data.webgpu;
          kokoroMissing().then(announce);
        } else if (data.type === "ready") {
          clearInterval(kokoro.clock);
          kokoro.error = ""; // whatever went wrong before, this engine is working
          if (again) setSetting("voice-one-thread", true);
          kokoro.ep = data.ep || kokoro.ep || "wasm";
          keepEngineCode().catch(() => {}); // tried again whenever the voices start
          kokoroMissing().then(() => { kokoro.stage = "ready"; kokoro.first = false; announce(); resolve(); });
        } else if (data.type === "failed" && !data.id) {
          fail(data.message);
        } else if (data.type === "working") {
          const job = kokoro.jobs.get(data.id);
          if (job) { job.started = true; armStall(data.id, job); } // the clock starts with the sentence itself
        } else {
          finishClip(data);
        }
      });
      kokoro.voiceId = kokoro.voiceId || voiceId || DEFAULT_VOICE_ID;
      worker.postMessage({ type: "load", threads, voice: voiceId || kokoro.voiceId, webgpu: wantWebGPU() });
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
    (kokoro.missing === null ? kokoroMissing() : Promise.resolve()).then(() => { kokoro.voiceId = voiceId || kokoro.voiceId || chosenVoiceId(); launch(threadsHere()); announce(); });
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
// for ever on one sentence, so every sentence has a clock.
//
// The clock starts when the worker says it has begun a sentence, never when it
// was queued: Listen prepares several sentences ahead, and on a phone the ones
// still waiting their turn were called dead the moment they were asked for.
// Kokoro was then restarted with one core and every sentence in the line thrown
// away, including the one the reader was waiting on, which is why a slow phone
// showed "Making the next sentence…" and then stopped. A queued sentence now
// only has the long clock that notices a worker which never takes it at all.
//
// A sentence is also allowed time for its own length: the engine reads a
// sentence a letter at a time, and a long paragraph on a phone takes far longer
// than the flat allowance it used to get.
const STALLS = { perLetter: 700, least: 45_000, most: 180_000, line: 600_000 };

/** How long one sentence may take to make: about 0.7 s a letter, up to 3 minutes. */
const patience = (letters) => Math.min(STALLS.most, Math.max(STALLS.least, letters * STALLS.perLetter));

/** The letters of a sentence, which is what its clock is measured in. */
const lettersIn = (text) => Math.max(1, [...text].filter((letter) => /[\p{L}\p{N}]/u.test(letter)).length);

/** Starts (or restarts) the clock that says the worker has gone quiet on a sentence. */
function armStall(id, job, wait = patience(job.letters)) {
  clearTimeout(job.timer);
  job.timer = setTimeout(() => {
    if (kokoro.jobs.get(id) !== job) return; // it arrived after all, or was cancelled
    kokoro.jobs.delete(id);
    console.warn(job.started ? "Kokoro did not answer a sentence" : "Kokoro never took a sentence", id);
    job.reject(Object.assign(new Error("The voice went quiet"), { stall: true }));
  }, wait);
}

function makeClip(text, voice, speed) {
  kokoro.lastId += 1;
  const id = kokoro.lastId;
  const promise = new Promise((resolve, reject) => {
    const job = { resolve, reject, timer: 0, letters: lettersIn(text), started: false };
    kokoro.jobs.set(id, job);
    armStall(id, job, STALLS.line); // waiting its turn is not the engine going quiet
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
    // Waiting without an answer would hang whoever asked, the player has
    // left those sentences, and an audio file being made learns to stop.
    job?.reject(Object.assign(new Error("No longer needed"), { name: "Cancelled" }));
  }
  return running;
}

let restarting = null;
/**
 * Starts the engine again after it went quiet, with one processor core,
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
 * same voice that is heard in the reader, text never leaves the device.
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
      const engine = kokoro.ep === "webgpu" ? " The graphics chip makes each sentence faster." : "";
      const text = {
        missing: `Natural Kokoro voices, made on your device. This takes ${size} MB once: the voice you choose comes with the engine, and any other voice follows when you pick it, about half a megabyte each. Everything stays in this browser and works offline. Use Wi-Fi if your data is limited.`,
        ready: missing ? "This browser did not keep every voice file, perhaps because its storage is full. They work until you close this page." : `Works offline, nothing more to download, and no more data used.${engine}`,
        kept: `Works offline, nothing more to download, and no more data used.${engine}`,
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

// Coming back to the page picks a book up that the browser's own interruption
// paused (a call, the lock screen): one listener serves whichever player is open.
let latest = null;
document.addEventListener("visibilitychange", () => {
  const narrator = latest;
  if (!narrator || document.visibilityState !== "visible" || !narrator.autoPaused) return;
  narrator.autoPaused = false;
  if (narrator.status === "paused" && narrator.queueAlive) narrator.play();
});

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
    this.decoded = new Map(); // a clip key → its sound, kept only around the sentence being read
    this.sources = new Set(); // the sounds scheduled into the queue
    this.ctx = null; // one AudioContext: the queue that reads without gaps
    this.scheduledEnd = 0; // when the sound already scheduled ends
    this.queueAlive = false; // a run of the queue is between play and its natural end
    this.autoPaused = false; // the browser paused the sound, not the reader
    this.note = ""; // what went wrong that reading carried on after
    this.resumeAt = 0;
    this.keeper = null; // the silent loop that keeps the queue awake between sentences
    this.run = 0; // a new number stops everything started before it
    this.fallback = 0; // the watch on a Kokoro reading that has not made a sound
    this.voiced = false; // this run of the reading has made a sound
    this.autoSwitched = false; // the device voice took over because Kokoro said nothing
    latest = this;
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
    if (this.status === "paused" && this.voice?.engine === "kokoro" && this.queueAlive && this.ctx) {
      // The queue is intact and frozen where it was: start the clock again
      // instead of reading the sentence from its beginning. Nothing repeats,
      // and no word is lost between the pause and the resume.
      this.ctx.resume().then(() => this.#set("playing")).catch(() => this.#set("paused", "tap"));
      return;
    }
    this.#speak();
  }

  pause() {
    if (!this.active) return;
    if (this.voice?.engine === "kokoro" && this.queueAlive && this.ctx) {
      // Freezing the context keeps every scheduled sound exactly where it was,
      // down to the sample. The worker goes on making the sentences ahead, as
      // a pause lets a slow phone get ready.
      this.ctx.suspend().catch(() => {});
      this.#set("paused");
      return;
    }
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
    this.index = this.#paragraphStep(this.index, by);
    if (active) this.play(); else this.#set(this.status);
  }

  stop() {
    this.#halt();
    this.resumeAt = 0;
    this.ctx?.suspend().catch(() => {});
    this.#set("idle");
  }

  choose(voice) { this.voice = voice; setSetting("voice", voice); this.autoSwitched = false; this.#restart(); }
  /** Another voice for now, without forgetting the chosen one. */
  borrow(voice) { this.voice = voice; this.#restart(); }
  setSpeed(speed) { this.speed = speed; setSetting("voice-speed", speed); this.#restart(); }

  #restart() {
    // A Kokoro reading that was handed over to the device voice is restarted
    // for real, whatever status it sat at: while an engine is starting it can
    // stay "idle" the whole time, and a handover that played nothing left the
    // reader waiting for ever.
    const active = this.active || this.status === "failed" || this.autoSwitched;
    this.#halt();
    this.resumeAt = 0;
    this.decoded.clear();
    if (active) this.play();
  }

  #set(status, message = "") {
    this.status = status;
    this.message = message;
    // A voice that says nothing for a minute is not going to read this book:
    // the reader hears it with the device's own voice instead of waiting for
    // ever. Kokoro keeps its download and stays the chosen voice for later.
    // The clock only covers a reading that has not made a sound yet: a slow
    // sentence in the middle of a working voice gets its own, longer, patience.
    if (status === "playing") { this.voiced = true; this.#stopFallback(); }
    else if (status === "loading" || status === "buffering") this.#watchFallback(this.run);
    else this.#stopFallback();
    try { navigator.mediaSession.playbackState = status === "playing" ? "playing" : status === "paused" ? "paused" : "none"; } catch { /* not on this browser */ }
    this.onchange(this);
    // The handover is complete once the other voice is actually playing: the
    // notification has been given and the flag has done its work. Cleared
    // after onchange, so the reader still hears why the voice changed.
    if (status === "playing") this.autoSwitched = false;
  }

  /**
   * Watches one Kokoro reading until it makes its first sound. A one-shot timer
   * is enough only if nothing ever cancels it, and the player cancels things
   * constantly as statuses change, so the reading looks at its own silence
   * instead: every few seconds it asks how long it has been waiting.
   */
  #watchFallback(run = this.run) {
    if (this.fallback || this.voiced || this.voice?.engine !== "kokoro" || !hasDeviceVoice()) return;
    const since = Date.now();
    this.fallback = setInterval(() => {
      // It began reading after all, or this reading was stopped and another one
      // started: the clock belongs to the reading that armed it.
      if (run !== this.run || this.voiced || this.voice?.engine !== "kokoro") { this.#stopFallback(); return; }
      if (Date.now() - since < DEVICE_AFTER) return;
      this.#stopFallback();
      this.autoSwitched = true;
      this.borrow({ engine: "device", id: "" }); // reads on from this sentence
    }, 5_000);
  }

  #stopFallback() {
    clearInterval(this.fallback);
    this.fallback = 0;
  }

  /** `goOn` keeps making the next sentences: a pause lets a slow phone get ahead. */
  #halt(goOn = false) {
    this.run += 1;
    this.queueAlive = false;
    this.autoPaused = false;
    this.scheduledEnd = 0;
    this.#stopFallback(); // a reading that has stopped cannot hand anything over
    this.#sleep();
    for (const source of this.sources) { try { source.stop(); } catch { /* had already ended */ } }
    this.sources.clear();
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
    this.#context()?.resume().catch(() => {});
    this.audio.src = URL.createObjectURL(new Blob([wavBytes(new Float32Array(480))], { type: "audio/wav" }));
    this.audio.play().catch(() => { this.unlocked = false; });
  }

  // --- The queue: one AudioContext, sounds scheduled end to end ---------------

  #context() {
    if (this.ctx) return this.ctx;
    const Context = window.AudioContext || window.webkitAudioContext;
    if (!Context) return null;
    try {
      this.ctx = new Context();
    } catch { return null; } // the older element path still reads
    // A phone can take the sound away (a call, another app, the lock screen)
    // without anyone pausing. The place is kept, and the reader sees a pause;
    // coming back to the page picks the book up where it was left.
    this.ctx.onstatechange = () => {
      if (this.ctx?.state === "interrupted" && this.status === "playing") {
        this.autoPaused = true;
        this.#set("paused", "interrupted");
      }
    };
    return this.ctx;
  }

  // --- Keeping the clock running between sentences ----------------------------

  /**
   * Sentences are scheduled one after another, so the queue is silent while the
   * next one is still being made. A phone can put a silent AudioContext to
   * sleep in that gap, and the sound that was waiting on it then never starts.
   * the reading stops with the next sentence still "being made". A silent loop
   * keeps the clock running for as long as someone is listening, and costs
   * nothing anyone can hear.
   */
  #awake(ctx, run) {
    if (this.keeper || !ctx) return;
    const source = ctx.createBufferSource();
    source.buffer = ctx.createBuffer(1, Math.max(1, Math.round(ctx.sampleRate * 0.25)), ctx.sampleRate); // silence
    source.loop = true;
    const gain = ctx.createGain();
    gain.gain.value = 0.0001; // inaudible, but a graph the browser keeps running
    source.connect(gain).connect(ctx.destination);
    try { source.start(); } catch { return; }
    this.keeper = { source, run };
  }

  /** Stops the silent loop, of one reading only, when `run` is given. */
  #sleep(run) {
    if (!this.keeper) return;
    if (run !== undefined && this.keeper.run !== run) return; // another reading owns it now
    try { this.keeper.source.stop(); } catch { /* had already ended */ }
    this.keeper = null;
  }

  /**
   * The end of a sound, or a little after it, if the phone never says it
   * ended. A clip that never ends must never hold the queue, and so the whole
   * reading, for ever.
   */
  #whenEnded(source, seconds) {
    return new Promise((resolve) => {
      let timer = 0;
      const done = () => { clearTimeout(timer); source.onended = null; resolve(); };
      source.onended = done;
      timer = setTimeout(() => {
        try { source.stop(); } catch { /* had already ended */ }
        done();
      }, Math.max(5_000, (seconds + 5) * 1000));
    });
  }

  /** The sound of one sentence: its clip made away from the page, then decoded. */
  async #bufferFor(unit, current) {
    const clip = this.#clip(unit);
    if (!clip.url && !await clip.saved && current()) this.#set(kokoro.stage === "ready" ? "buffering" : "loading");
    await clip.promise;
    if (!current()) return null;
    const ctx = this.#context();
    if (!ctx) throw new Error("No Web Audio on this browser");
    const key = `${this.voice.id}|${this.speed}|${unit.text}`;
    if (!this.decoded.has(key)) {
      const buffer = await ctx.decodeAudioData(await clip.blob.arrayBuffer());
      this.decoded.set(key, buffer);
      this.#pruneDecoded();
    }
    return this.decoded.get(key);
  }

  #pruneDecoded() {
    const wanted = new Set();
    for (let index = this.index; index <= Math.min(this.index + AHEAD, this.units.length - 1); index += 1) {
      wanted.add(`${this.voice.id}|${this.speed}|${this.units[index]?.text}`);
    }
    for (const key of [...this.decoded.keys()]) if (!wanted.has(key)) this.decoded.delete(key);
  }

  /**
   * Reads with one AudioContext. Each sentence's sound is scheduled to begin
   * the instant the one before it ends, no gap, and no new playback session
   * per sentence, while the next clips are being made and decoded in the
   * background, always a few sentences ahead. A paragraph boundary or a
   * heading opens a short breath (`lead`) before the sound that follows it.
   * A sentence that cannot be made after a retry is never silently dropped:
   * the reader is told, and the book goes on from the next one.
   */
  async #runKokoro(current, run) {
    const ctx = this.#context();
    if (!ctx) return this.#runKokoroElement(current);
    await ctx.resume().catch(() => {});
    this.#awake(ctx, run); // the queue is silent while the next sentence is made
    this.queueAlive = true;
    try {
      while (current() && this.unit) {
        // The clock can be asleep after a long wait for a slow sentence; waking
        // it before the next sound is scheduled is what makes that sound start.
        if (this.status !== "paused" && ctx.state !== "running") await ctx.resume().catch(() => {});
        const unit = this.unit;
        let buffer = null;
        try {
          buffer = await this.#bufferFor(unit, current);
        } catch (error) {
          if (!current()) return;
          if (/not-?allowed/i.test(`${error.name} ${error.message}`)) throw error; // the sound needs the tap that started it
          // An engine that failed to start is not asked again sentence by
          // sentence: that would start it again and hide the reason the reader
          // has to see. The player says what happened, and the sheet offers the
          // device voice or another try.
          if (kokoro.error) throw error;
          console.warn("A sentence could not be made; trying once more", error);
          buffer = await this.#bufferFor(unit, current).catch(() => null);
        }
        if (!current()) return;
        if (!buffer) {
          this.note = "A sentence could not be read and was skipped.";
          this.index += 1;
          continue;
        }
        this.note = "";
        const gap = (unit.lead || 0) / 1000;
        const startAt = this.scheduledEnd ? this.scheduledEnd + gap : ctx.currentTime + 0.06;
        const source = ctx.createBufferSource();
        source.buffer = buffer;
        source.connect(ctx.destination);
        const ended = this.#whenEnded(source, buffer.duration);
        source.start(Math.max(startAt, ctx.currentTime));
        this.sources.add(source);
        this.scheduledEnd = startAt + buffer.duration;
        this.#prepare();
        if (this.status !== "paused") this.#set("playing"); // a pause holds: the sound is queued, not sounding
        await ended;
        this.sources.delete(source);
        if (!current()) return;
        this.resumeAt = 0;
        this.index += 1;
      }
    } finally {
      // A reading that has been replaced by a newer one leaves both alone.
      if (this.run === run) this.queueAlive = false;
      this.#sleep(run);
    }
  }

  /** The older way, for a browser without Web Audio: one <audio> per sentence. */
  async #runKokoroElement(current) {
    while (current() && this.unit) {
      await this.#sayKokoro(current);
      if (!current()) return;
      this.resumeAt = 0;
      this.index += 1;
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
      // A clip that never says it ended would hold this sentence, and so the
      // reading, for ever; the sound's own length is the backstop.
      const timer = setTimeout(() => { this.audio.onpause = null; resolve(); }, Math.max(20_000, lettersIn(this.unit.text) * 400));
      this.audio.onended = () => { clearTimeout(timer); this.audio.onpause = null; resolve(); };
      this.audio.onerror = () => { clearTimeout(timer); this.audio.onpause = null; reject(new Error("The sound could not be played")); };
      // A phone can pause the sound for a moment (a call, a headset, another
      // app) without the player being paused; carry on, so that is not where
      // the reading stops. At a clip's natural end `ended` is true, resuming
      // there would play the same sentence twice.
      this.audio.onpause = () => { if (current() && this.audio.paused && !this.audio.ended) this.audio.play().catch(() => {}); };
    });
    await this.audio.play();
    if (!current()) return;
    this.#set("playing");
    await ended;
  }

  /** Where the previous or next paragraph begins. Without marks, one sentence. */
  #paragraphStep(index, by) {
    const units = this.units;
    const starts = [0];
    for (let i = 1; i < units.length; i += 1) if (units[i].lead > 0) starts.push(i);
    if (starts.length < 2) return Math.min(Math.max(index + by, 0), units.length - 1);
    if (by > 0) return starts.find((start) => start > index) ?? index;
    const before = starts.filter((start) => start <= index);
    const own = before.at(-1) ?? 0;
    return index > own ? own : before.at(-2) ?? 0;
  }

  async #speak() {
    this.run += 1;
    const run = this.run;
    const current = () => run === this.run;
    this.voiced = false; // a new reading starts silent, whatever the last one did
    try {
      if (this.voice?.engine === "kokoro") {
        // Armed here, not only where the status changes: a sentence can be
        // waiting to be made without the player ever leaving its last status,
        // and that wait is exactly the silence this clock exists for.
        this.#watchFallback(run);
        await this.#runKokoro(current, run);
      } else await this.#runDevice(current);
      if (current()) { this.index = 0; this.#set("idle", "finished"); }
    } catch (error) {
      if (!current()) return;
      // Nobody has tapped on this page yet, so the browser will not play sound.
      if (/not-?allowed/i.test(`${error.name} ${error.message}`)) { this.#set("paused", "tap"); return; }
      console.warn("Reading aloud stopped", error);
      // Kokoro never made a single sound: the reader is waiting to hear the
      // book, not to read an explanation of why the voice failed. The device's
      // own voice reads it instead, and Kokoro stays chosen for next time.
      if (this.voice?.engine === "kokoro" && !this.voiced && hasDeviceVoice()) {
        this.autoSwitched = true;
        this.borrow({ engine: "device", id: "" });
        return;
      }
      this.#set("failed", this.voice?.engine === "kokoro" ? `The Kokoro voice could not be used. ${kokoro.missing ? "Check your connection" : "Close other tabs and apps"} and try again, or listen with the device voice.` : "This browser has no voice for reading aloud. Choose a Kokoro voice instead.");
    }
  }

  async #runDevice(current) {
    if (!hasDeviceVoice()) throw new Error("No speech synthesis");
    while (current() && this.unit) {
      await this.#sayDevice();
      if (!current()) return;
      this.resumeAt = 0;
      this.index += 1;
    }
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
      clip.blob = blob;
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
      // A device voice that never reports its end would hold the queue, and so
      // the reading, for ever. What the sentence should take to say is the
      // backstop, with room to spare for a voice that speaks slowly.
      const timer = setTimeout(() => { this.utterance = null; resolve(); }, Math.max(30_000, (lettersIn(this.unit.text) / Math.max(0.5, this.speed)) * 900));
      utterance.onend = () => { clearTimeout(timer); resolve(); };
      utterance.onerror = (event) => {
        clearTimeout(timer);
        return /interrupted|canceled/.test(event?.error) ? resolve() : reject(new Error(event?.error));
      };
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

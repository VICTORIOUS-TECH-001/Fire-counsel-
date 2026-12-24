// Fire Counsel Library — runs the Kokoro voices away from the page, so reading
// and scrolling stay smooth while speech is made. Text never leaves the device:
// only the voice files are downloaded, once, and kept in the browser's cache.
//
// Page → worker: {type:"load", threads, voice, webgpu} · {type:"speak", id, text, voice, speed} · {type:"cancel"}
// Worker → page: plan · progress · ready · audio · failed
import { DEFAULT_VOICE_ID, KOKORO_BYTES, KOKORO_CACHE, KOKORO_FILES, KOKORO_MODEL, splitPhonemes, styleOffset, toPhonemes, toTokens, warmupTokens } from "./library-kokoro.mjs";

// The site serves its own copy of the plain engine; a static copy of the site
// has no /vendor folder. WebGPU needs the build that registers the WebGPU
// execution provider (ort.all, with the JSEP glue), which only the package CDN
// serves.
const RUNTIMES = {
  wasm: [
    { ort: "/vendor/ort/", phonemizer: "/vendor/phonemizer/phonemizer.js", entry: "ort.wasm.min.mjs" },
    { ort: "https://cdn.jsdelivr.net/npm/onnxruntime-web@1.31.1/dist/", phonemizer: "https://cdn.jsdelivr.net/npm/phonemizer@1.2.1/dist/phonemizer.js", entry: "ort.wasm.min.mjs" },
  ],
  webgpu: [
    { ort: "https://cdn.jsdelivr.net/npm/onnxruntime-web@1.31.1/dist/", phonemizer: "https://cdn.jsdelivr.net/npm/phonemizer@1.2.1/dist/phonemizer.js", entry: "ort.all.min.mjs" },
  ],
};
const STALLED = 30_000; // a connection that sends nothing for this long is dropped and tried again
const RUNTIME_LIMIT = 90_000; // 1.4 MB of code; an import cannot be watched, only given up

let engine = null;
let queue = [];
let working = false;
const styles = new Map();

async function loadRuntime(variant = "wasm") {
  let failure;
  for (const source of RUNTIMES[variant]) {
    try {
      const [ort, { phonemize }] = await Promise.race([
        Promise.all([import(`${source.ort}${source.entry}`), import(source.phonemizer)]),
        new Promise((_, reject) => { setTimeout(() => reject(new Error("The connection went quiet")), RUNTIME_LIMIT); }),
      ]);
      ort.env.wasm.wasmPaths = new URL(source.ort, self.location.href).href;
      return { ort, phonemize };
    } catch (error) { failure = error; }
  }
  throw failure;
}

// --- The download -------------------------------------------------------------------------

const openCache = () => caches.open(KOKORO_CACHE).catch(() => null); // private windows may refuse

const arrived = new Map(); // address → bytes
function report(url, bytes) {
  arrived.set(url, bytes);
  const loaded = [...arrived.values()].reduce((sum, value) => sum + value, 0);
  postMessage({ type: "progress", loaded: Math.min(loaded, KOKORO_BYTES) });
}

/** Downloads one file while reporting every piece that arrives. */
async function download(source, onBytes) {
  const connection = new AbortController();
  let timer;
  const listening = () => { clearTimeout(timer); timer = setTimeout(() => connection.abort(new Error("The connection went quiet")), STALLED); };
  try {
    listening();
    const response = await fetch(source, { signal: connection.signal });
    if (!response.ok) throw new Error(`${response.status} from ${response.url}`);
    const reader = response.body.getReader();
    const chunks = [];
    let length = 0;
    for (let part = await reader.read(); !part.done; part = await reader.read()) {
      listening();
      chunks.push(part.value);
      length += part.value.length;
      onBytes(length);
    }
    const bytes = new Uint8Array(length);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
    return bytes;
  } finally { clearTimeout(timer); }
}

/** A file from the cache, or downloaded and then kept. A dropped connection is tried again. */
async function cachedFile(cache, { url, sources, bytes: size }) {
  const saved = await cache?.match(url);
  if (saved) {
    const bytes = new Uint8Array(await saved.arrayBuffer());
    report(url, bytes.length);
    return bytes;
  }
  let failure;
  for (const source of sources) {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        const bytes = await download(source, (loaded) => report(url, loaded));
        if (bytes.length !== size) { failure = new Error(`${source} has the wrong size`); break; }
        await cache?.put(url, new Response(bytes)).catch(() => {}); // storage full: usable now, downloaded again next time
        return bytes;
      } catch (error) {
        failure = error;
        report(url, 0);
        if (/^4\d\d /.test(error.message)) break; // it will not be different next time
        await new Promise((resolve) => { setTimeout(resolve, 1500 * (attempt + 1)); });
      }
    }
  }
  throw failure;
}

async function isGenuine(bytes) {
  if (bytes.length !== KOKORO_MODEL.bytes) return false;
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("") === KOKORO_MODEL.sha256;
}

async function loadModel(cache) {
  const whole = { url: KOKORO_MODEL.whole, sources: [KOKORO_MODEL.whole], bytes: KOKORO_MODEL.bytes };
  let failure;
  for (const files of await cache?.match(whole.url) ? [[whole]] : [KOKORO_FILES.model, [whole]]) {
    try {
      const model = new Uint8Array(KOKORO_MODEL.bytes);
      let offset = 0;
      for (const file of files) {
        const part = await cachedFile(cache, file);
        model.set(part, offset);
        offset += part.length;
      }
      if (await isGenuine(model)) return model;
      await Promise.all(files.map(({ url }) => cache?.delete(url)));
      throw new Error("The voice files did not arrive intact");
    } catch (error) {
      failure = error;
      for (const { url } of files) arrived.delete(url);
    }
  }
  throw failure;
}

/**
 * Only the voice a student listens to comes with the download; any other is
 * fetched on the spot when they pick it, half a megabyte at a time. Nothing is
 * pulled that was not asked for.
 */
async function keepVoice(cache, voiceId) {
  if (!cache) return;
  const file = KOKORO_FILES.voices.find(({ id }) => id === voiceId) || KOKORO_FILES.voices[0];
  if (await cache.match(file.url)) report(file.url, file.bytes);
  else await cachedFile(cache, file);
}

async function styleFor(voice) {
  if (!styles.has(voice)) {
    const bytes = await cachedFile(await openCache(), KOKORO_FILES.voices.find(({ id }) => id === voice));
    styles.set(voice, new Float32Array(bytes.buffer));
  }
  return styles.get(voice);
}

// --- Speech ----------------------------------------------------------------------------------

/**
 * One engine, either on the device's GPU or on its processor. WebGPU is tried
 * first when it is offered and wanted — sentences are then made several times
 * faster — and any failure at all (no adapter, a driver that refuses the
 * model, a broken download) falls back to the plain WASM engine, which every
 * browser can run. The student waits a moment longer; the reading never stops.
 */
async function boot({ variant, providers, threads, voiceId }) {
  const cache = await openCache();
  const runtime = await loadRuntime(variant);
  const { wasm } = runtime.ort.env;
  wasm.wasmBinary = (await cachedFile(cache, variant === "webgpu" ? KOKORO_FILES.engineWebGPU : KOKORO_FILES.engine)).buffer;
  wasm.numThreads = threads;
  const model = await loadModel(cache);
  await keepVoice(cache, voiceId);
  postMessage({ type: "progress", loaded: KOKORO_BYTES, starting: true });
  const session = await runtime.ort.InferenceSession.create(model, { executionProviders: providers });
  // The first sentence is where a device can go quiet: the espeak runtime
  // and the model's first inference are done here, while the page is still
  // watching this start, so a phone that cannot do them fails the start it
  // can report instead of the player waiting on a sentence for ever.
  await runtime.phonemize("Warm up.", "en-us");
  // The chosen voice warms the engine when it can; otherwise any voice that is
  // already on the device does, so a missing default never stops the start.
  let warmStyle = null;
  for (const id of [voiceId, ...KOKORO_FILES.voices.map(({ id }) => id).filter((id) => id !== voiceId)]) {
    try { warmStyle = await styleFor(id); break; } catch { /* the next voice file */ }
  }
  if (!warmStyle) throw new Error("No voice file arrived");
  await session.run({
    input_ids: new runtime.ort.Tensor("int64", warmupTokens(), [1, 3]),
    style: new runtime.ort.Tensor("float32", warmStyle.slice(0, 256), [1, 256]),
    speed: new runtime.ort.Tensor("float32", Float32Array.of(1), [1]),
  });
  postMessage({ type: "ready", ep: providers[0] });
  return { ...runtime, session, ep: providers[0] };
}

function load({ threads, voice = DEFAULT_VOICE_ID, webgpu = false }) {
  engine ??= (async () => {
    // A real adapter decides WebGPU, not a mere `navigator.gpu`. The page is
    // told which engine will be used before the big files are fetched, so the
    // progress it shows is the true size of this download.
    if (webgpu && self.navigator?.gpu) {
      try {
        const adapter = await self.navigator.gpu.requestAdapter();
        if (adapter) {
          postMessage({ type: "plan", webgpu: true });
          return await boot({ variant: "webgpu", providers: ["webgpu", "wasm"], threads, voiceId: voice });
        }
      } catch (error) { console.warn("WebGPU was not usable; using the processor", error); }
    }
    postMessage({ type: "plan", webgpu: false });
    return await boot({ variant: "wasm", providers: ["wasm"], threads, voiceId: voice });
  })();
  engine.catch(() => { engine = null; }); // allow another try
  return engine;
}

async function speak({ id, text, voice, speed }) {
  const [{ ort, phonemize, session }, style] = await Promise.all([engine, styleFor(voice)]);
  const started = performance.now();
  const phonemes = await toPhonemes(text, voice, phonemize);
  // The model takes a sentence of a bounded length. The reader keeps sentences
  // whole, so one piece is usual; a phoneme stream that runs long — a very
  // long sentence, or dense OCR text — is split at word boundaries and the
  // spoken pieces joined, so nothing is ever dropped to fit.
  const pieces = splitPhonemes(phonemes);
  const made = [];
  for (const piece of pieces) {
    const tokens = toTokens(piece);
    const offset = styleOffset(tokens);
    const output = await session.run({
      input_ids: new ort.Tensor("int64", BigInt64Array.from(tokens, BigInt), [1, tokens.length]),
      style: new ort.Tensor("float32", style.slice(offset, offset + 256), [1, 256]),
      speed: new ort.Tensor("float32", Float32Array.of(speed), [1]),
    });
    made.push(Float32Array.from(output[session.outputNames[0]].data));
  }
  const breath = 1200; // 50 ms of silence where a piece was divided
  const total = made.reduce((sum, part) => sum + part.length, 0) + breath * (made.length - 1);
  const spoken = new Float32Array(total);
  let at = 0;
  for (const part of made) { spoken.set(part, at); at += part.length + breath; }
  postMessage({ type: "audio", id, samples: spoken, ms: performance.now() - started }, [spoken.buffer]);
}

async function work() {
  if (working) return;
  working = true;
  while (queue.length) {
    const job = queue.shift();
    // The page's clock for this sentence starts when it is really being
    // made, not when it was asked for: waiting behind other sentences is
    // not the worker going quiet.
    postMessage({ type: "working", id: job.id });
    try {
      await speak(job);
    } catch (error) {
      console.error("Kokoro could not read this sentence", error);
      postMessage({ type: "failed", id: job.id, message: String(error?.message || error) });
    }
  }
  working = false;
}

self.onmessage = ({ data }) => {
  if (data.type === "load") load(data).catch((error) => { console.error("Kokoro could not start", error); postMessage({ type: "failed", message: String(error?.message || error) }); });
  else if (data.type === "speak") { queue.push(data); work(); }
  else if (data.type === "cancel") queue = [];
};

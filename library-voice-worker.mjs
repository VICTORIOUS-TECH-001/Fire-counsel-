// Fire Counsel Library — runs the Kokoro voices away from the page, so reading
// and scrolling stay smooth while speech is made. Text never leaves the device:
// only the voice files are downloaded, once, and kept in the browser's cache.
//
// Page → worker: {type:"load", threads} · {type:"speak", id, text, voice, speed} · {type:"cancel"}
// Worker → page: progress · ready · audio · failed
import { KOKORO_BYTES, KOKORO_CACHE, KOKORO_FILES, KOKORO_MODEL, styleOffset, toPhonemes, toTokens, warmupTokens } from "./library-kokoro.mjs";

// The site serves its own copy; a static copy of the site has no /vendor folder.
const RUNTIMES = [
  { ort: "/vendor/ort/", phonemizer: "/vendor/phonemizer/phonemizer.js" },
  { ort: "https://cdn.jsdelivr.net/npm/onnxruntime-web@1.31.1/dist/", phonemizer: "https://cdn.jsdelivr.net/npm/phonemizer@1.2.1/dist/phonemizer.js" },
];
const STALLED = 30_000; // a connection that sends nothing for this long is dropped and tried again
const RUNTIME_LIMIT = 90_000; // 1.4 MB of code; an import cannot be watched, only given up

let engine = null;
let queue = [];
let working = false;
const styles = new Map();

async function loadRuntime() {
  let failure;
  for (const source of RUNTIMES) {
    try {
      const [ort, { phonemize }] = await Promise.race([
        Promise.all([import(`${source.ort}ort.wasm.min.mjs`), import(source.phonemizer)]),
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

/** All ten voices are small, so they come with the download and can be changed offline. */
async function keepVoices(cache) {
  if (!cache) return;
  for (const file of KOKORO_FILES.voices) {
    if (await cache.match(file.url)) report(file.url, file.bytes);
    else await cachedFile(cache, file).catch(() => {}); // fetched again when it is chosen
  }
}

async function styleFor(voice) {
  if (!styles.has(voice)) {
    const bytes = await cachedFile(await openCache(), KOKORO_FILES.voices.find(({ id }) => id === voice));
    styles.set(voice, new Float32Array(bytes.buffer));
  }
  return styles.get(voice);
}

// --- Speech ----------------------------------------------------------------------------------

function load(threads) {
  engine ??= (async () => {
    const cache = await openCache();
    const runtime = await loadRuntime();
    const { wasm } = runtime.ort.env;
    wasm.wasmBinary = (await cachedFile(cache, KOKORO_FILES.engine)).buffer;
    wasm.numThreads = threads;
    const model = await loadModel(cache);
    await keepVoices(cache);
    postMessage({ type: "progress", loaded: KOKORO_BYTES, starting: true });
    const session = await runtime.ort.InferenceSession.create(model, { executionProviders: ["wasm"] });
    // The first sentence is where a device can go quiet: the espeak runtime
    // and the model's first inference are done here, while the page is still
    // watching this start, so a phone that cannot do them fails the start it
    // can report instead of the player waiting on a sentence for ever.
    await runtime.phonemize("Warm up.", "en-us");
    // Any voice file will do for the warm-up: the one chosen later is fetched
    // when it is chosen, so a missing default must not stop the engine.
    let warmStyle = null;
    for (const file of KOKORO_FILES.voices) {
      try { warmStyle = await styleFor(file.id); break; } catch { /* the next voice file */ }
    }
    if (!warmStyle) throw new Error("No voice file arrived");
    await session.run({
      input_ids: new runtime.ort.Tensor("int64", warmupTokens(), [1, 3]),
      style: new runtime.ort.Tensor("float32", warmStyle.slice(0, 256), [1, 256]),
      speed: new runtime.ort.Tensor("float32", Float32Array.of(1), [1]),
    });
    postMessage({ type: "ready" });
    return { ...runtime, session };
  })();
  engine.catch(() => { engine = null; }); // allow another try
  return engine;
}

async function speak({ id, text, voice, speed }) {
  const [{ ort, phonemize, session }, style] = await Promise.all([engine, styleFor(voice)]);
  const started = performance.now();
  const tokens = toTokens(await toPhonemes(text, voice, phonemize));
  const offset = styleOffset(tokens);
  const output = await session.run({
    input_ids: new ort.Tensor("int64", BigInt64Array.from(tokens, BigInt), [1, tokens.length]),
    style: new ort.Tensor("float32", style.slice(offset, offset + 256), [1, 256]),
    speed: new ort.Tensor("float32", Float32Array.of(speed), [1]),
  });
  const samples = Float32Array.from(output[session.outputNames[0]].data);
  postMessage({ type: "audio", id, samples, ms: performance.now() - started }, [samples.buffer]);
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
  if (data.type === "load") load(data.threads).catch((error) => { console.error("Kokoro could not start", error); postMessage({ type: "failed", message: String(error?.message || error) }); });
  else if (data.type === "speak") { queue.push(data); work(); }
  else if (data.type === "cancel") queue = [];
};

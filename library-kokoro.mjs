// Fire Counsel Library, what the Kokoro voices need to know about text.
//
// Kokoro-82M (Apache-2.0, hexgrad) turns phonemes into speech. This file turns
// a sentence into the numbers the model reads; the text rules follow kokoro-js
// 1.2.1 (Apache-2.0, Joshua Lochner and hexgrad). library-voice-worker.mjs runs
// the model. Pure functions only, so they can be tested outside a browser.
import { applyPronunciation } from "./library-pronounce.mjs";

/**
 * The English voices with the best published quality grades. The British ones
 * are listed first, and Emma is the voice a student hears before choosing: no
 * voice model offers Nigerian English, and the non-rhotic British voices are
 * the closest to how a Nigerian reads a judgment aloud. Every Nigerian name
 * and place in library-pronounce.mjs is respelled for these voices, so the
 * accent on the words that matter is Nigerian even though the voice is not.
 */
export const KOKORO_VOICES = [
  { id: "bf_emma", name: "Emma", detail: "British woman · closest to Nigerian English" },
  { id: "bm_george", name: "George", detail: "British man · closest to Nigerian English" },
  { id: "bf_isabella", name: "Isabella", detail: "British woman, soft" },
  { id: "bm_fable", name: "Fable", detail: "British man, storyteller" },
  { id: "af_heart", name: "Heart", detail: "American woman, warm" },
  { id: "af_bella", name: "Bella", detail: "American woman, lively" },
  { id: "af_nicole", name: "Nicole", detail: "American woman, soft" },
  { id: "am_michael", name: "Michael", detail: "American man" },
  { id: "am_fenrir", name: "Fenrir", detail: "American man, deep" },
  { id: "am_puck", name: "Puck", detail: "American man, light" },
];

const CDN = "https://cdn.jsdelivr.net/npm/";
const VOICE_BYTES = 522240;
const PART_BYTES = 17825792;
/** The voice a student hears first, unless they choose another one. */
export const DEFAULT_VOICE_ID = KOKORO_VOICES[0].id;

// The model is one 92 MB file. jsDelivr serves an identical copy in six parts,
// so a broken connection repeats one part instead of everything; the official
// file on Hugging Face is the fallback. Either way the SHA-256 must match.
export const KOKORO_MODEL = {
  bytes: 92361116,
  sha256: "fbae9257e1e05ffc727e951ef9b9c98418e6d79f1c9b6b13bd59f5c9028a1478",
  whole: "https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX/resolve/main/onnx/model_quantized.onnx",
};
const voiceUrl = (id) => `${CDN}kokoro-js@1.2.1/voices/${id}.bin`;

/**
 * Everything the voices need, so one download is enough. `url` is the name in
 * the cache and holds the version; `sources` are tried in order.
 */
export const KOKORO_FILES = {
  model: Array.from({ length: 6 }, (_, index) => {
    const url = `${CDN}kokoro-q8-shards@1.0.0/kokoro-q8.part${index}.bin`;
    return { url, sources: [url], bytes: Math.min(PART_BYTES, KOKORO_MODEL.bytes - index * PART_BYTES) };
  }),
  // The site serves its own copy of the engine; a static copy of the site cannot.
  engine: {
    url: `${CDN}onnxruntime-web@1.31.1/dist/ort-wasm-simd-threaded.wasm`,
    sources: ["/vendor/ort/ort-wasm-simd-threaded.wasm", `${CDN}onnxruntime-web@1.31.1/dist/ort-wasm-simd-threaded.wasm`],
    bytes: 14848852,
  },
  // The WebGPU engine: the same onnxruntime build with the WebGPU bindings
  // (JSEP) baked in. Only fetched when the device really offers WebGPU, and
  // never needed for reading - WASM alone always works.
  engineWebGPU: {
    url: `${CDN}onnxruntime-web@1.31.1/dist/ort-wasm-simd-threaded.jsep.wasm`,
    sources: [`${CDN}onnxruntime-web@1.31.1/dist/ort-wasm-simd-threaded.jsep.wasm`],
    bytes: 29520971,
  },
  voices: KOKORO_VOICES.map(({ id }) => ({
    id, url: voiceUrl(id), sources: [voiceUrl(id), `https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX/resolve/main/voices/${id}.bin`], bytes: VOICE_BYTES,
  })),
};
const total = (files) => files.reduce((sum, { bytes }) => sum + bytes, 0);

/**
 * The files of the first download: the model, one engine and the voice that
 * was chosen (the first voice when none was). Other voices are fetched later,
 * only when a student picks them, half a megabyte each, never ten at once.
 */
export function requiredFiles(voiceId = DEFAULT_VOICE_ID) {
  const voice = KOKORO_FILES.voices.find(({ id }) => id === voiceId) || KOKORO_FILES.voices[0];
  return [...KOKORO_FILES.model, KOKORO_FILES.engine, voice];
}
export const KOKORO_BYTES = total(requiredFiles());

/** Bytes that are not in the browser's cache yet: 0 once everything was downloaded. */
export async function missingBytes(cache, { voiceId = DEFAULT_VOICE_ID } = {}) {
  const absent = async (files) => {
    const saved = await Promise.all(files.map(({ url }) => cache.match(url)));
    return total(files.filter((_, index) => !saved[index]));
  };
  const model = await cache.match(KOKORO_MODEL.whole) ? 0 : await absent(KOKORO_FILES.model);
  return model + await absent(requiredFiles(voiceId).slice(KOKORO_FILES.model.length));
}
export const KOKORO_CACHE = "fire-counsel-kokoro-v1";
export const KOKORO_SAMPLE_RATE = 24000;

// Letters of the model's alphabet, in the order of its config.json; numbers
// skip where the model has no letter.
const VOCABULARY = new Map(Object.entries({
  ";": 1, ":": 2, ",": 3, ".": 4, "!": 5, "?": 6, "\u2014": 9, "…": 10, '"': 11, "(": 12, ")": 13, "“": 14, "”": 15, " ": 16, "\u0303": 17,
  "ʣ": 18, "ʥ": 19, "ʦ": 20, "ʨ": 21, "ᵝ": 22, "\uab67": 23, A: 24, I: 25, O: 31, Q: 33, S: 35, T: 36, W: 39, Y: 41, "ᵊ": 42,
  a: 43, b: 44, c: 45, d: 46, e: 47, f: 48, h: 50, i: 51, j: 52, k: 53, l: 54, m: 55, n: 56, o: 57, p: 58, q: 59, r: 60, s: 61, t: 62, u: 63, v: 64, w: 65, x: 66, y: 67, z: 68,
  "ɑ": 69, "ɐ": 70, "ɒ": 71, "æ": 72, "β": 75, "ɔ": 76, "ɕ": 77, "ç": 78, "ɖ": 80, "ð": 81, "ʤ": 82, "ə": 83, "ɚ": 85, "ɛ": 86, "ɜ": 87, "ɟ": 90, "ɡ": 92, "ɥ": 99, "ɨ": 101, "ɪ": 102, "ʝ": 103,
  "ɯ": 110, "ɰ": 111, "ŋ": 112, "ɳ": 113, "ɲ": 114, "ɴ": 115, "ø": 116, "ɸ": 118, "θ": 119, "œ": 120, "ɹ": 123, "ɾ": 125, "ɻ": 126, "ʁ": 128, "ɽ": 129, "ʂ": 130, "ʃ": 131, "ʈ": 132, "ʧ": 133,
  "ʊ": 135, "ʋ": 136, "ʌ": 138, "ɣ": 139, "ɤ": 140, "χ": 142, "ʎ": 143, "ʒ": 147, "ʔ": 148, "ˈ": 156, "ˌ": 157, "ː": 158, "ʰ": 162, "ʲ": 164, "↓": 169, "→": 171, "↗": 172, "↘": 173, "ᵻ": 177,
}));
const MAX_TOKENS = 510;

/**
 * How a student reads a citation aloud: "[1975] 1 NWLR (Pt 23) 45 at 47".
 * Ordered, most specific first; every pattern is applied to the whole sentence
 * before the numbers, money and punctuation rules below.
 */
const LEGAL_WORDS = [
  // --- parties: "Storer v Manchester City Council" --------------------------
  [/(?<=\p{L}[)"”]?\s)[Vv]s?\.?(?=\s+["“(]?\p{Lu})/gu, "versus"],
  [/\bOrs\.(?=\s|[,)]|$)/g, "others"], [/\bAnor\.(?=\s|[,)]|$)/g, "another"], [/\bEsq\.(?=\s|,|$)/g, "Esquire"],
  [/\bLtd\.?(?=\s|,|$)/g, "Limited"], [/\bPlc\.?(?=\s|,|$)/g, "P L C"], [/\bCo\.(?=\s+[A-Z])/g, "Company"],

  // --- sections, paragraphs and instruments ---------------------------------
  [/\bsub-?ss\.\s?(?=\d)/g, "subsections "], [/\bsub-?s\.\s?(?=\d)/g, "subsection "],
  [/\bss\.\s?(?=\d)/g, "sections "], [/\bs\.\s?(?=\d)/g, "section "],
  [/\bparas?\.\s?(?=\d)/g, "paragraph "], [/\bpp?\.\s?(?=\d)/g, "page "],
  [/\barts?\.\s?(?=\d)/gi, "article "],
  [/\bRegs\.\s?(?=\d)/g, "Regulations "], [/\bReg\.\s?(?=\d)/g, "Regulation "],
  [/\bCap\.\s?(?=[A-Z0-9])/g, "Chapter "], [/\bSched\.\s?(?=\d|[A-Z])/g, "Schedule "],
  [/\bsch(ed)?\b\.?\s?(?=\d)/gi, "schedule "], [/\bVol\.\s?(?=\d)/g, "Volume "],
  [/\bnos?\b\.?\s?(?=\d)/gi, "number "], [/\bNo\.(?=\s*[A-Z0-9])/g, "number "], [/\bpts?\b\.?\s?(?=\d)/gi, "part "],
  [/§§?\s?(?=\d)/g, "section "], [/¶¶?\s?(?=\d)/g, "paragraph "],
  [/\bcf\.\s/gi, "compare "], [/\be\.g\.,?/gi, "for example,"], [/\bi\.e\.,?/gi, "that is,"],

  // --- citation slip numbers: "CA/E/132/90", "SC/58/2002" -------------------
  [/(?<=\b[A-Z]{1,4})\s*\/\s*(?=[A-Z0-9])/g, " "], [/(?<=\d)\s*\/\s*(?=\d)/g, " "],

  // --- law reports, courts, offices: said as letters, never as a word -------
  [/\bAll\s+NWLR\b/g, "all N W L R"], [/\bNWLR\b/g, "N W L R"], [/\bNLR\b/g, "N L R"],
  [/\bSCC\b/g, "S C C"], [/\bSC\b/g, "S C"], [/\bCA\b/g, "C A"], [/\bFHC\b/g, "F H C"],
  [/\bNICN\b/g, "N I C N"], [/\bACA\b/g, "A C A"], [/\bCFRN\b/g, "C F R N"],
  [/\bCJN\b/g, "C J N"], [/\bCJ\b/g, "C J"], [/\bJSC\b/g, "J S C"], [/\bJCA\b/g, "J C A"],
  [/\bLJ\b/g, "L J"], [/\bSAN\b/g, "S A N"], [/\bDPP\b/g, "D P P"], [/\bAG\b/g, "A G"],
  [/\bNNPC\b/g, "N N P C"], [/\bEFCC\b/g, "E F C C"], [/\bICPC\b/g, "I C P C"],
  [/\bINEC\b/g, "I N E C"], [/\bCBN\b/g, "C B N"], [/\bNERC\b/g, "N E R C"],
  [/\bNBA\b/g, "N B A"], [/\bNANS\b/g, "N A N S"], [/\bNYSC\b/g, "N Y S C"],
  [/\bASUU\b/g, "ah-soo"],

  // --- symbols ---------------------------------------------------------------
  [/\s*&\s*/g, " and "], [/%/g, " per cent"],
  [/₦\s?([\d,.]*\d)/g, "$1 naira"], [/\bN(?=\d{3}|\d{1,3},\d{3})([\d,]+)\b/g, "$1 naira"],
];

/**
 * The words a voice cannot read, taken out before it speaks: markdown that a
 * card or a saved article carries, table pipes, footnote markers, links and
 * the HTML that survives a copy and paste. Only speech is cleaned; the page,
 * the highlights and the search still hold every original character.
 */
export function stripMarkup(text) {
  return String(text || "")
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/`([^`]*)`/g, "$1")
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/<\/?[a-z][^>]*>/gi, " ")
    .replace(/^\s{0,3}#{1,6}\s*/gm, "")
    .replace(/^\s*[-*+•]\s+/gm, "")
    .replace(/^\s*\d{1,2}[.)]\s+/gm, "")
    .replace(/^\s*>\s?/gm, "")
    .replace(/^\s*(?:---+|\*\*\*+|___+)\s*$/gm, " ")
    .replace(/\s*\|\s*/g, ", ")
    .replace(/\*\*|__/g, "")
    .replace(/(^|[\s(])[*_]([^*_\n]+)[*_](?=[\s).,;:!?]|$)/g, "$1$2")
    .replace(/https?:\/\/\S+/gi, " link ")
    .replace(/\[\d{1,2}\]/g, " ") // a footnote marker, never a year: [1975] is kept
    .replace(/[#*~^]/g, " ")
    .replace(/\u00a0/g, " ")
    .replace(/^\s*,\s*/, "")
    .replace(/ {2,}/g, " ");
}

function speakNumber(match) {
  if (match.includes(".")) return match;
  if (match.includes(":")) {
    const [hour, minute] = match.split(":").map(Number);
    return minute === 0 ? `${hour} o'clock` : minute < 10 ? `${hour} oh ${minute}` : `${hour} ${minute}`;
  }
  const year = Number.parseInt(match.slice(0, 4), 10);
  if (year < 1100 || year % 1000 < 10) return match;
  const left = match.slice(0, 2);
  const right = Number.parseInt(match.slice(2, 4), 10);
  const plural = match.endsWith("s") ? "s" : "";
  if (year % 1000 >= 100) {
    if (right === 0) return `${left} hundred${plural}`;
    if (right < 10) return `${left} oh ${right}${plural}`;
  }
  return `${left} ${right}${plural}`;
}
function speakMoney(match) {
  const unit = match[0] === "$" ? "dollar" : match[0] === "€" ? "euro" : "pound";
  const amount = match.slice(1);
  if (Number.isNaN(Number(amount))) return `${amount} ${unit}s`;
  if (!amount.includes(".")) return `${amount} ${unit}${amount === "1" ? "" : "s"}`;
  const [whole, part] = amount.split(".");
  const cents = Number.parseInt(part.padEnd(2, "0"), 10);
  const small = match[0] === "$" ? (cents === 1 ? "cent" : "cents") : cents === 1 ? "penny" : "pence";
  return `${whole} ${unit}${whole === "1" ? "" : "s"} and ${cents} ${small}`;
}
const speakDecimal = (match) => { const [whole, part] = match.split("."); return `${whole} point ${part.split("").join(" ")}`; };

export function normalizeForSpeech(text) {
  // The markup a card or an article carries is taken out first, then the
  // pronunciation dictionary speaks, so its respellings go through every rule
  // below exactly like the words around them. Only how a word is said ever
  // changes, the text on the page, in highlights and in notes keeps every
  // original letter, legal authorities are quoted, never rewritten.
  let out = applyPronunciation(stripMarkup(text).replace(/\s+/g, " "));
  for (const [pattern, words] of LEGAL_WORDS) out = out.replace(pattern, words);
  return out
    .replace(/[‘’]/g, "'").replace(/«/g, "“").replace(/»/g, "”").replace(/[“”]/g, '"').replace(/[([]/g, "«").replace(/[)\]]/g, "»")
    .replace(/\bD[Rr]\.(?= [A-Z])/g, "Doctor").replace(/\b(?:Mr\.|MR\.(?= [A-Z]))/g, "Mister").replace(/\b(?:Ms\.|MS\.(?= [A-Z]))/g, "Miss").replace(/\b(?:Mrs\.|MRS\.(?= [A-Z]))/g, "Mrs")
    .replace(/\betc\.(?! [A-Z])/gi, "etc").replace(/\b(y)eah?\b/gi, "$1e'a")
    .replace(/\d*\.\d+|\b\d{4}s?\b|(?<!:)\b(?:[1-9]|1[0-2]):[0-5]\d\b(?!:)/g, speakNumber)
    .replace(/(?<=\d),(?=\d)/g, "")
    .replace(/[$£€]\d+(?:\.\d+)?(?: hundred| thousand| (?:[bm]|tr)illion)*\b|[$£€]\d+\.\d\d?\b/gi, speakMoney)
    .replace(/\d*\.\d+/g, speakDecimal)
    .replace(/(?<=\d)[-\u2013](?=\d)/g, " to ").replace(/(?<=\d)S/g, " S")
    .replace(/(?<=[BCDFGHJ-NP-TV-Z])'?s\b/g, "'S").replace(/(?<=X')S\b/g, "s")
    .replace(/(?:[A-Za-z]\.){2,} [a-z]/g, (match) => match.replace(/\./g, "-")).replace(/(?<=[A-Z])\.(?=[A-Z])/gi, "-")
    .replace(/ {2,}/g, " ").trim();
}

/**
 * A text cut where a voice should breathe: whole sentences, and a long
 * sentence at its last comma. The flashcard player reads one unit at a time so
 * a card is never a single breathless run, and the reader keeps its own units.
 */
export function splitForSpeech(text, max = 320) {
  const clean = stripMarkup(text).replace(/\s+/g, " ").trim();
  if (!clean) return [];
  const units = [];
  for (const sentence of clean.split(/(?<=[.!?…]["'”’)\]]?)\s+/)) {
    let rest = sentence.trim();
    while (rest.length > max) {
      const room = rest.slice(0, max);
      const cut = Math.max(room.lastIndexOf(", "), room.lastIndexOf("; "), room.lastIndexOf(": "), room.lastIndexOf(" "));
      const at = cut > max * 0.4 ? cut + 1 : max;
      units.push(rest.slice(0, at).trim());
      rest = rest.slice(at).trim();
    }
    if (rest) units.push(rest);
  }
  return units;
}

const PUNCTUATION = /(\s*[;:,.!?¡¿\u2014…"«»“”(){}[\]]+\s*)+/g;
/**
 * Phonemes of a sentence. `phonemize` is espeak-ng: (text, language) → words.
 * Punctuation is kept beside it, because the voice pauses there.
 */
export async function toPhonemes(text, voice, phonemize) {
  const british = voice.startsWith("b");
  const source = normalizeForSpeech(text);
  const speak = async (part) => (part.trim() ? (await phonemize(part, british ? "en" : "en-us")).join(" ") : part);
  let out = "";
  let last = 0;
  for (const match of source.matchAll(PUNCTUATION)) {
    out += await speak(source.slice(last, match.index)) + match[0];
    last = match.index + match[0].length;
  }
  out += await speak(source.slice(last));
  out = out
    .replace(/kəkˈoːɹoʊ/g, "kˈoʊkəɹoʊ").replace(/kəkˈɔːɹəʊ/g, "kˈəʊkəɹəʊ")
    .replace(/ʲ/g, "j").replace(/r/g, "ɹ").replace(/x/g, "k").replace(/ɬ/g, "l")
    .replace(/(?<=[a-zɹː])(?=hˈʌndɹɪd)/g, " ").replace(/ z(?=[;:,.!?¡¿\u2014…"«»“” ]|$)/g, "z")
    .replace(/«/g, "(").replace(/»/g, ")");
  return (british ? out : out.replace(/(?<=nˈaɪn)ti(?!ː)/g, "di")).trim();
}

/** Token numbers of the phonemes, between the start and end marks the model expects. */
export function toTokens(phonemes) {
  const tokens = [...phonemes].map((letter) => VOCABULARY.get(letter)).filter((token) => token !== undefined);
  return [0, ...tokens.slice(0, MAX_TOKENS), 0];
}

/** How many tokens a phoneme string would become, what the voice can say. */
const tokenCount = (phonemes) => [...phonemes].reduce((sum, letter) => sum + (VOCABULARY.has(letter) ? 1 : 0), 0);

/**
 * Splits a phoneme stream into pieces the model can take whole. A sentence the
 * reader has already cut at punctuation is almost always one piece; an
 * unusually long sentence, or dense OCR text that phonemises long, is divided
 * at word boundaries so that every syllable is spoken. Nothing is discarded:
 * the pieces together say the whole sentence, and even a single runaway word
 * is broken rather than dropped. The worker joins the spoken pieces back into
 * one clip, so the reader hears one continuous sentence.
 */
export function splitPhonemes(phonemes, max = MAX_TOKENS) {
  const words = String(phonemes || "").split(/\s+/).filter(Boolean);
  const pieces = [];
  let piece = "";
  let count = 0;
  const flush = () => { if (piece) pieces.push(piece); piece = ""; count = 0; };
  for (const word of words) {
    const size = tokenCount(word);
    if (size > max) {
      // One word longer than the whole input: say as much of it as fits and
      // carry the rest, letter by letter, into the pieces that follow.
      flush();
      for (let at = 0; at < word.length; at += max) pieces.push(word.slice(at, at + max));
      continue;
    }
    if (count && count + size + 1 > max) flush();
    if (count) { piece += " "; count += 1; }
    piece += word;
    count += size;
  }
  flush();
  return pieces;
}
/** Where a voice file keeps the style for a sentence of this many tokens. */
export const styleOffset = (tokens) => 256 * Math.min(Math.max(tokens.length - 2, 0), 509);

/**
 * Tokens of the engine warm-up: pad, "A", pad. Every entry must be a BigInt
 * literal, mixing in a plain number ([0, 24n, 0n]) makes BigInt64Array.from
 * throw "Cannot convert 0 to a BigInt" in V8, which stopped the engine at
 * startup, so no Kokoro voice ever read a sentence.
 */
export const warmupTokens = () => BigInt64Array.from([0n, 24n, 0n]);

/** The 44 bytes every WAV here starts with, counting `samples` samples. */
export function wavHeader(samples, sampleRate = KOKORO_SAMPLE_RATE) {
  const buffer = new ArrayBuffer(44);
  const view = new DataView(buffer);
  const text = (offset, value) => [...value].forEach((char, index) => view.setUint8(offset + index, char.charCodeAt(0)));
  text(0, "RIFF"); view.setUint32(4, 36 + samples * 2, true); text(8, "WAVEfmt ");
  view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true); view.setUint32(28, sampleRate * 2, true); view.setUint16(32, 2, true); view.setUint16(34, 16, true);
  text(36, "data"); view.setUint32(40, samples * 2, true);
  return buffer;
}

/** A mono 16-bit WAV file of the samples, which every browser can play. */
export function wavBytes(samples, sampleRate = KOKORO_SAMPLE_RATE) {
  const buffer = new ArrayBuffer(44 + samples.length * 2);
  new Uint8Array(buffer).set(new Uint8Array(wavHeader(samples.length, sampleRate)));
  const view = new DataView(buffer);
  for (let index = 0; index < samples.length; index += 1) view.setInt16(44 + index * 2, Math.max(-1, Math.min(1, samples[index])) * 0x7fff, true);
  return buffer;
}

/**
 * One WAV file of sentences that are each already WAV files of the same
 * voice: one header for all of them, then their samples joined. The parts
 * are sliced, not copied, so a whole document is not held twice.
 */
export function joinWavs(blobs, sampleRate = KOKORO_SAMPLE_RATE) {
  const samples = blobs.reduce((sum, blob) => sum + (blob.size - 44) / 2, 0);
  return new Blob([wavHeader(samples, sampleRate), ...blobs.map((blob) => blob.slice(44))], { type: "audio/wav" });
}

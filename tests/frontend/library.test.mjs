import assert from "node:assert/strict";
import test from "node:test";
import { readdirSync, readFileSync } from "node:fs";
import {
  compact, defaultSort, epubPackage, expandOffset, exportLibraryPayload, filterDocuments, findPassages, formatFromName, groupDocuments,
  isFinished, looksLikeHeading, makeCloze, makeFlashcardsFromText, occurrences, pageParagraphs, phraseDelay, planLibraryRestore,
  readingTimeMinutes, renderMarkdown, resolveZipPath, saveAsHint, sha256Hex, speechUnits, splitPages, splitParagraphs, splitPhrases, splitSentences, splitWords,
} from "../../library-core.mjs";
import { docToText, parseCsv, rtfToText } from "../../library-formats.mjs";
import { applyPronunciation } from "../../library-pronounce.mjs";
import { joinWavs, KOKORO_BYTES, KOKORO_FILES, KOKORO_MODEL, KOKORO_VOICES, missingBytes, normalizeForSpeech, requiredFiles, splitPhonemes, styleOffset, toPhonemes, toTokens, warmupTokens, wavBytes, wavHeader } from "../../library-kokoro.mjs";

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");

test("library core: file formats, reading time and what counts as finished", () => {
  const formats = { "Case.pdf": "pdf", "Notes.MD": "md", "scan.PNG": "image", "page.jpg": "image", "old.doc": "doc", "essay.docx": "docx", "deck.pptx": "pptx", "marks.xlsx": "xlsx", "book.epub": "epub", "a.odt": "odt", "a.rtf": "rtf", "a.fb2": "fb2", "a.csv": "csv", "page.htm": "html" };
  for (const [name, format] of Object.entries(formats)) assert.equal(formatFromName(name), format, name);
  assert.equal(formatFromName("noextension", "application/pdf"), "pdf");
  assert.equal(formatFromName("setup.exe"), "unknown");
  assert.match(saveAsHint("old.ppt"), /pptx/);
  assert.equal(formatFromName("photo.HEIC", "image/heic"), "unknown");
  assert.equal(saveAsHint("photo.HEIC"), "JPG");
  assert.equal(readingTimeMinutes("word ".repeat(400)), 2);
  assert.equal(isFinished({ progress: 0.4 }), false);
  assert.equal(isFinished({ progress: 0.2, finishedAt: 5 }), true);
  assert.equal(isFinished({ progress: 0.97 }), true, "finished in the first version of the Library");
});

test("library shelf: every card shows the document's entire first page", () => {
  const css = read("library.css");
  assert.match(css, /\.lib-tile \{[^}]*width: 96px; height: 136px/, "the tile is shaped like a page");
  assert.match(css, /\.lib-tile img \{[^}]*object-fit: contain/, "the whole cover is visible, never cropped");
  assert.match(css, /\.lib-tile img \{[^}]*background: #fff/, "the page sits on white");
  const shelf = read("library-shelf.mjs");
  assert.match(shelf, /makeTextThumb/, "a document's words become a page too");
  assert.match(shelf, /if \(doc\.textRead\) await updateDocument\(doc\.id, \{ thumb: "" \}\)/, "an empty document gives up once, not before its words are read");
  assert.match(read("library-extract.mjs"), /export async function makeTextThumb/, "the page renderer exists");
});

test("library core: sections, trash, collections, search and sorting", () => {
  const docs = [
    { id: "a", title: "Alpha", format: "pdf", addedAt: 3, progress: 0, lastOpenedAt: null, deletedAt: null, collectionIds: ["c1"], size: 10, author: "Sagay" },
    { id: "b", title: "Beta", format: "txt", addedAt: 2, progress: 0.5, lastOpenedAt: 5, deletedAt: null, collectionIds: [], size: 20, text: "The snail in the bottle", favoriteAt: 1 },
    { id: "c", title: "Gamma", format: "pdf", addedAt: 1, progress: 1, lastOpenedAt: 4, deletedAt: null, collectionIds: ["c1"], size: 5, author: "Sagay" },
    { id: "d", title: "Delta", format: "md", addedAt: 4, progress: 0, lastOpenedAt: null, deletedAt: 9, collectionIds: [], size: 1, toReadAt: 1 },
  ];
  const ids = (options) => filterDocuments(docs, options).map((doc) => doc.id).join("");
  assert.equal(ids({}), "abc", "the newest document comes first");
  assert.equal(ids({ sort: "recent" }), "bca", "the last used document comes first");
  assert.equal(defaultSort("reading"), "opened");
  assert.equal(ids({ section: "trash" }), "d");
  assert.equal(ids({ section: "reading" }), "b");
  assert.equal(ids({ section: "finished" }), "c");
  assert.equal(ids({ section: "favorites" }), "b");
  assert.equal(ids({ section: "toread" }), "", "a document in the trash is nowhere else");
  assert.equal(ids({ format: "pdf", sort: "title" }), "ac");
  assert.equal(ids({ collection: "c1", sort: "largest" }), "ac");
  assert.equal(ids({ query: "SNAIL" }), "b", "words inside a document are found");
  assert.deepEqual(groupDocuments(docs, "author"), [{ value: "Sagay", count: 2 }]);
  assert.deepEqual(groupDocuments(docs, "format").map(({ value, count }) => value + count), ["pdf2", "txt1"]);
});

test("library core: a page's words become paragraphs and headings", () => {
  const line = (str, y, { x = 50, width = 400, height = 12 } = {}) => ({ str, x, y, width, height });
  const text = (items) => pageParagraphs(items).map((item) => item.text);
  const page = [
    line("Case 1: Storer v Manchester", 700, { height: 18, width: 250 }),
    line("A. VERIFIED CITATION", 660, { width: 150 }),
    line("The finding could not be sus-", 630), line("tained. There was no agreed date,", 614), line("so no contract.", 598, { width: 90 }),
    line("G. RATIO DECIDENDI", 582, { width: 140 }), line("The date is an essential", 566), line("term of the lease.", 550, { width: 120 }),
  ];
  assert.deepEqual(text(page), ["Case 1: Storer v Manchester", "A. VERIFIED CITATION", "The finding could not be sustained. There was no agreed date, so no contract.", "G. RATIO DECIDENDI", "The date is an essential term of the lease."]);
  assert.deepEqual(pageParagraphs(page).map((item) => item.heading), [true, true, false, true, false]);
  // Pieces of one line are joined, with a space only where there is one on the page.
  assert.deepEqual(text([line("con", 700, { width: 20 }), line("tract", 700, { x: 70, width: 30 }), line("law", 700, { x: 104, width: 20 })]), ["contract law"]);
  assert.deepEqual(text([line("The court dismissed the appeal.", 700), line("Costs follow the event.", 670, { width: 300 })]), ["The court dismissed the appeal.", "Costs follow the event."], "two short paragraphs alone on a page");
  assert.deepEqual(pageParagraphs([]), []);
  assert.equal(looksLikeHeading("RATIO DECIDENDI"), true);
  assert.equal(looksLikeHeading("The ratio of the case"), false);
});

test("library core: a place in the text is the same however the spaces are written", () => {
  assert.equal(compact("The  court\n held"), "thecourtheld");
  assert.equal("The  court held".slice(expandOffset("The  court held", 3)).trim(), "court held");
  assert.deepEqual(occurrences("abcabcab", "abc"), [0, 3]);
  assert.deepEqual(splitPages("one\ftwo\f"), ["one", "two", ""]);
  assert.deepEqual(splitParagraphs("One line\nstill one\n\nTwo"), ["One line\nstill one", "Two"]);
  assert.deepEqual(splitParagraphs("One\nTwo"), ["One", "Two"]);
});

test("library core: speed reading shows phrases and loses no word", () => {
  const phrasesOf = (text) => splitPhrases(splitWords(text).map((word) => ({ text: word })));
  const phrases = (text) => phrasesOf(text).map((phrase) => phrase.map((word) => word.text).join(" "));
  assert.deepEqual(phrases("He was convicted by the trial judge on the evidence of a single witness, and he appealed."),
    ["He was convicted", "by the trial judge", "on the evidence", "of a single witness,", "and he appealed."]);
  const text = "The appellant was charged with armed robbery contrary to section 1(2)(a) of the Robbery and Firearms Act. The Court of Appeal held that the identification, which nobody else supported, was poor; the conviction was quashed. Why? Because internationalisation notwithstanding, uncorroborated identification is dangerous.";
  const found = phrases(text);
  assert.equal(found.join(" "), text);
  assert.ok(found.every((phrase) => phrase.split(" ").length <= 5), found.join(" | "));
  assert.ok(found.filter((phrase) => phrase.includes(" ")).length > found.length * 0.7, "a single word is the exception");
  assert.ok(found.every((phrase) => !/ (?:the|a|an|of|to)$/i.test(phrase)), "no phrase stops in the middle of a thought");
  assert.ok(found.every((phrase) => !/[.;?,] /.test(phrase)), "a phrase does not run over the end of a clause");
  assert.deepEqual(phrases(""), []);
  // The chosen speed holds for the words shown together, with a breath at the end of a sentence.
  const [first, last] = phrasesOf("The appeal was allowed by the court.").map((phrase) => phraseDelay(phrase, 300));
  assert.ok(first >= 600 && first <= 1000, String(first));
  assert.ok(last > first * 0.9, "the end of a sentence stays a little longer");
});

test("library core: sentences and answers from the document", () => {
  const blocks = ["The court held that a contract requires consideration.", "A defendant may challenge jurisdiction.", "The judgment sets out the ratio of the decision in full detail."].map((text, index) => ({ text, page: index + 1 }));
  assert.equal(splitSentences(blocks.map((block) => block.text).join(" ")).length, 3);
  assert.deepEqual(splitSentences("In Carlill v. Carbolic Smoke Ball Co. the court held so. It was right."), ["In Carlill v. Carbolic Smoke Ball Co. the court held so.", "It was right."]);
  assert.equal(findPassages(blocks, "what does a contract require")[0].page, 1);
  assert.deepEqual(findPassages(blocks, "quantum physics telescope"), []);
});

test("library core: speech is cut into short pieces and loses no word", () => {
  const long = `The plaintiff, who had relied on the statement, ${"and had acted on it to his detriment, ".repeat(12)}was entitled to damages. It was so ordered.`;
  const units = speechUnits(long);
  assert.equal(compact(units.join("")), compact(long));
  assert.ok(units.length > 3 && units.every((unit) => unit.length <= 210), units.map((unit) => unit.length).join());
  // A complete sentence stays whole: no arbitrary cut in the middle of it.
  const sentence = "The defendant, having been served with the process, did not appear on the return date, and the court heard the claimant's uncontroverted evidence.";
  assert.ok(sentence.length < 200, String(sentence.length));
  assert.deepEqual(speechUnits(sentence), [sentence]);
  // A very long sentence is divided at its punctuation, never mid-thought.
  const unusual = `It was held ${"by the learned trial judge, and affirmed on appeal, ".repeat(8)}that the claim had not been made out.`;
  assert.ok(unusual.length > 200);
  assert.ok(speechUnits(unusual).every((unit) => /[,;:]$/.test(unit) || unit.endsWith("made out.") || unit.endsWith("held")), "the cuts sit at punctuation");
});

test("library core: flashcards and markdown safety", () => {
  const cards = makeFlashcardsFromText("A contract requires offer and acceptance from both parties involved. The court examined the evidence presented at trial.", 5);
  assert.ok(cards.length >= 1);
  assert.match(cards[0].front, /____/);
  const html = renderMarkdown("# Heading\n\nText with **bold** and <script>alert(1)</script> [x](javascript:alert(1))");
  assert.match(html, /<h1>Heading<\/h1>/);
  assert.match(html, /<strong>bold<\/strong>/);
  assert.doesNotMatch(html, /<script>|href="javascript/);
});

test("library formats: RTF, CSV and a damaged Word 97 file", () => {
  assert.equal(rtfToText("{\\rtf1\\ansi{\\fonttbl{\\f0 Times;}}{\\*\\generator X;}First \\b line\\b0 .\\par The client\\'92s \\u8220?claim\\u8221?.\\par}").trim().replace(/\n+/g, "|"), "First line.|The client’s “claim”.");
  assert.deepEqual(parseCsv('Case,Year\r\n"Carlill, ""Smoke Ball""",1893\n').filter((row) => row.length > 1), [["Case", "Year"], ['Carlill, "Smoke Ball"', "1893"]]);
  assert.throws(() => docToText(new Uint8Array(600).buffer));
});

test("Kokoro: text becomes the sounds and numbers the voice was trained on", async () => {
  assert.equal(KOKORO_VOICES.length, 10);
  assert.ok(KOKORO_VOICES.every((voice) => /^[ab][fm]_[a-z]+$/.test(voice.id) && voice.name && voice.detail));
  assert.match(KOKORO_MODEL.sha256, /^[0-9a-f]{64}$/);
  const files = [...KOKORO_FILES.model, KOKORO_FILES.engine, ...KOKORO_FILES.voices];
  assert.equal(KOKORO_FILES.model.reduce((sum, { bytes }) => sum + bytes, 0), KOKORO_MODEL.bytes, "the parts make the whole model");
  for (const url of [KOKORO_FILES.engineWebGPU.url, ...KOKORO_FILES.engineWebGPU.sources, KOKORO_MODEL.whole, ...files.flatMap((file) => [file.url, ...file.sources])]) assert.match(url, /^(\/vendor\/ort\/|https:\/\/(cdn\.jsdelivr\.net|huggingface\.co)\/)/);
  // What the reader is told to download is what is not on the device yet.
  const cache = (urls) => ({ match: async (url) => urls.includes(url) });
  assert.equal(await missingBytes(cache([])), KOKORO_BYTES);
  assert.equal(await missingBytes(cache(files.slice(0, 6).map(({ url }) => url))), KOKORO_BYTES - KOKORO_MODEL.bytes);
  assert.equal(await missingBytes(cache([KOKORO_MODEL.whole, ...files.slice(6).map(({ url }) => url)])), 0, "the file from Hugging Face will do as well");
  // The first download carries one voice, not all ten; a voice is fetched when it is picked.
  assert.equal(requiredFiles().length, KOKORO_FILES.model.length + 2, "the model, one engine and one voice");
  assert.equal(await missingBytes(cache([...files.slice(0, 6).map(({ url }) => url), KOKORO_FILES.engine.url]), { voiceId: "am_michael" }), KOKORO_FILES.voices.find(({ id }) => id === "am_michael").bytes);
  assert.equal(await missingBytes(cache([KOKORO_MODEL.whole, KOKORO_FILES.engine.url, KOKORO_FILES.voices.find(({ id }) => id === "am_michael").url]), { voiceId: "am_michael" }), 0, "a fetched voice is not fetched again");
  assert.match(normalizeForSpeech("Dr. Ade paid $5 in 1974."), /Doctor Ade paid .*dollars?/);
  const asked = [];
  const phonemes = await toPhonemes("Hello, world.", "bf_emma", async (text, language) => { asked.push(language); return [text.toLowerCase()]; });
  assert.deepEqual([...new Set(asked)], ["en"], "a British voice is given British sounds");
  assert.match(phonemes, /,.*\.$/, "the pauses stay");
  const tokens = toTokens("həlˈoʊ");
  assert.equal(tokens[0], 0);
  assert.equal(tokens.at(-1), 0);
  assert.ok(tokens.length > 5 && toTokens("a".repeat(900)).length <= 512);
  assert.equal(styleOffset(tokens), 256 * (tokens.length - 2));
  const wav = new Uint8Array(wavBytes(new Float32Array(100)));
  assert.equal(String.fromCharCode(...wav.slice(0, 4)), "RIFF");
  assert.equal(wav.length, 44 + 200);
});

test("library kokoro: sentences join into one downloadable WAV file", async () => {
  const header = new DataView(wavHeader(1000));
  assert.equal(header.getUint32(4, true), 36 + 2000, "RIFF size counts every byte after it");
  assert.equal(header.getUint32(24, true), 24000, "the voice's own sample rate");
  assert.equal(header.getUint32(40, true), 2000, "the data chunk counts every sample");
  const first = wavBytes(new Float32Array([0, 0.5, -0.5]));
  const second = wavBytes(new Float32Array(10).fill(0.25));
  const joined = joinWavs([new Blob([first]), new Blob([second])]);
  assert.equal(joined.type, "audio/wav");
  assert.equal(joined.size, 44 + (3 + 10) * 2, "one header, then every sample");
  const head = new DataView(await joined.slice(0, 44).arrayBuffer());
  assert.equal(head.getUint32(40, true), 26, "the joined file counts both sentences");
  assert.equal(head.getUint32(4, true), 36 + 26);
  const samples = new DataView(await joined.slice(44).arrayBuffer());
  assert.equal(samples.getInt16(0, true), 0, "the first sentence's samples come first");
  assert.equal(samples.getInt16(2, true), Math.trunc(0.5 * 0x7fff));
  assert.equal(samples.getInt16(6, true), Math.trunc(0.25 * 0x7fff), "the second sentence follows right after the first");
});

test("library kokoro: the warm-up tokens can be built (a mixed number/BigInt list cannot)", () => {
  // BigInt64Array.from([0, 24n, 0n]) throws "Cannot convert 0 to a BigInt" in
  // V8. That was the engine warm-up in library-voice-worker.mjs, so the real
  // engine failed every start while the mocked-worker browser tests passed:
  // no Kokoro voice ever read. Building the tokens here fails loudly instead.
  assert.deepEqual(warmupTokens(), BigInt64Array.from([0n, 24n, 0n]));
  assert.equal(warmupTokens().length, 3);
  assert.match(read("library-voice-worker.mjs"), /warmupTokens\(\)/, "the worker feeds the warm-up from library-kokoro.mjs");
});

test("library voice: the player never waits for ever on a quiet worker", () => {
  const voice = read("library-voice.mjs");
  assert.match(voice, /stall: true/, "a sentence without an answer is rejected");
  assert.match(voice, /restartKokoro/, "the engine is started again");
  assert.match(voice, /voice-one-thread/, "with one processor core, the way the start already recovers");
  assert.match(voice, /documentAudio/, "the document can be saved as audio");
  assert.match(voice, /encodeMp3/, "the file it saves is an MP3, not a WAV");
  assert.match(voice, /sentenceWav\(/, "playback and the file share one sentence maker");
  assert.match(voice, /if \(kokoro\.error\) throw error;/, "an engine that failed to start is not restarted sentence by sentence");
  assert.match(voice, /kokoro\.error = ""; \/\/ whatever went wrong before/, "a working engine clears the last failure");
  assert.match(read("library-voice-worker.mjs"), /Warm up\./, "the first inference happens while the start is watched");
  assert.match(read("library-reader.mjs"), /Make audio file/, "the Listen sheet offers the file");
  assert.match(read("library-reader.mjs"), /fresh tap/, "saving waits for its own tap, as a phone needs");
  assert.match(read("library-reader.mjs"), /\.mp3/, "the download keeps an MP3 name");
});

test("library voice: a sentence is only late once it has begun, and a long one gets longer", () => {
  const voice = read("library-voice.mjs");
  assert.match(voice, /const STALLS = \{ perLetter: 700, least: 45_000, most: 180_000, line: 600_000 \}/, "about 0.7 s a letter, up to 3 minutes");
  assert.match(voice, /const patience = \(letters\) => Math\.min\(STALLS\.most/, "the clock is measured in the sentence's letters");
  assert.match(voice, /armStall\(id, job, STALLS\.line\)/, "a sentence waiting its turn is not called dead");
  assert.match(voice, /job\.started = true; armStall\(data\.id, job\)/, "the clock starts when the worker says it began that sentence");
  assert.match(voice, /#whenEnded\(source, buffer\.duration\)/, "a clip that never reports its end cannot hold the queue");
  assert.match(voice, /#awake\(ctx, run\)/, "the sound is kept awake while the next sentence is made");
  assert.match(voice, /source\.loop = true/, "with a silent loop, so a phone cannot put the queue to sleep");
  assert.match(voice, /ctx\.state !== "running"\) await ctx\.resume\(\)/, "and woken again before the next sound is scheduled");
  assert.match(voice, /timer = setTimeout\(\(\) => \{ this\.utterance = null; resolve\(\); \}/, "the device voice cannot hold the queue either");
  const reader = read("library-reader.mjs");
  assert.match(reader, /buffering: unit\?\.text \|\| waiting/, "the words stay on screen while the next sentence is made");
  assert.match(reader, /function drawWaiting\(waiting\)/, "the wait becomes a line of its own, with its seconds counted");
  assert.match(read("library.html"), /<p class="lib-player-hint" id="player-hint" hidden><\/p>/, "under the words, in the player");
  assert.match(read("library.css"), /\.lib-player p\.lib-player-hint/, "quiet enough to read past");
});

test("library voice: a Kokoro voice that says nothing for a minute hands over to the device voice", () => {
  const voice = read("library-voice.mjs");
  assert.match(voice, /const DEVICE_AFTER = 60_000;/, "one minute of silence is the limit");
  assert.match(voice, /this\.#watchFallback\(run\);\n {8}await this\.#runKokoro\(current, run\);/, "the clock is armed by the reading itself, not only by a status change");
  assert.match(voice, /this\.autoSwitched = true;\n {6}this\.borrow\(\{ engine: "device", id: "" \}\);/, "then the device voice reads on from that sentence");
  assert.match(voice, /if \(run !== this\.run \|\| this\.voiced \|\| this\.voice\?\.engine !== "kokoro"\) \{ this\.#stopFallback\(\); return; \}/, "a voice that started, or a reading that was stopped, is left alone");
  assert.match(voice, /if \(Date\.now\(\) - since < DEVICE_AFTER\) return;/, "the reading counts its own silence, so no cancellation can hide it");
  assert.match(voice, /if \(this\.voice\?\.engine === "kokoro" && !this\.voiced && hasDeviceVoice\(\)\) \{/, "an engine that gives up before it says anything is replaced, not reported");
  assert.match(voice, /if \(status === "playing"\) \{ this\.voiced = true; this\.#stopFallback\(\); \}/, "the clock stops at the first sound");
  assert.match(voice, /this\.#stopFallback\(\); \/\/ a reading that has stopped cannot hand anything over/, "and a stop takes it with it");
  assert.match(voice, /borrow\(voice\) \{ this\.voice = voice; this\.#restart\(\); \}/, "the chosen Kokoro voice is not forgotten, only lent");
  const reader = read("library-reader.mjs");
  assert.match(reader, /if \(narrator\.autoSwitched\)/, "the reader is told why the voice changed");
  assert.match(reader, /Kokoro did not start in a minute, so the device voice is reading now/, "in words, once");
});

test("library reader: holding a word reads the document on from there", () => {
  const reader = read("library-reader.mjs");
  assert.match(reader, /read: \(\) => \{\n {4}const \{ page, at \} = picked;/, "the place is taken while the selection is still there");
  assert.match(reader, /withVoice\(\(\) => narrate\(units, unitAt\(units, \{ page, at \}\), true\)\)/, "the whole document is read on from that word, in the player");
  assert.match(reader, /speak: \(\) => \{\n {4}const \{ text, page, at \} = picked;/, "the selected words can still be spoken alone");
  const html = read("library.html");
  assert.match(html, /data-action="read" class="is-wide"><i data-icon="play"><\/i>Read from here <small id="popup-voice"><\/small>/, "the selection bar offers it first");
  assert.match(html, /data-action="speak"><i data-icon="listen"><\/i>Speak<\/button>/, "beside the selection-only voice");
});

test("library voice: the reader is one continuous queue, not one playback per sentence", () => {
  const voice = read("library-voice.mjs");
  assert.match(voice, /createBufferSource/, "sounds are scheduled with Web Audio");
  assert.match(voice, /decodeAudioData/, "each clip is decoded once");
  assert.match(voice, /scheduledEnd \? this\.scheduledEnd \+ gap : ctx\.currentTime \+ 0\.06/, "a sound starts where the last one ends, or a breath later");
  assert.match(voice, /ctx\.suspend\(\)/, "a pause freezes the queue where it stands");
  assert.match(voice, /this\.sources\.clear\(\)/, "a stop silences every scheduled sound, so none plays twice");
  assert.match(voice, /!this\.audio\.ended/, "a clip's natural end is not mistaken for an interruption");
  assert.match(voice, /A sentence could not be read and was skipped/, "a failed sentence is announced, never silent");
  assert.match(voice, /interrupted/, "a browser that takes the sound away pauses without losing the place");
  assert.match(voice, /#paragraphStep/, "the player steps a paragraph at a time");
  const reader = read("library-reader.mjs");
  assert.match(reader, /lead = heading \? 760 : blockIndex \? 560 : 0/, "headings and paragraphs open with a breath");
  assert.match(read("library.html"), /aria-label="Previous paragraph"/);
});

test("library voice: WebGPU is preferred where offered, and WASM always works", () => {
  const worker = read("library-voice-worker.mjs");
  assert.match(worker, /engineWebGPU/, "the WebGPU engine file exists beside the WASM one");
  assert.match(worker, /requestAdapter/, "a real adapter decides, not a mere feature flag");
  assert.match(worker, /\["webgpu", "wasm"\]/, "the GPU session falls back to the processor on its own");
  assert.match(worker, /plan.*webgpu/, "the page is told which engine this download is for");
  assert.match(worker, /variant === "webgpu" \? KOKORO_FILES\.engineWebGPU : KOKORO_FILES\.engine/, "each engine fetches its own binary");
  assert.match(read("library-voice.mjs"), /voice-webgpu/, "the choice is remembered");
  assert.match(read("library-reader.mjs"), /WebGPU: on/, "the choice is a visible toggle");
});

test("library kokoro: a phoneme stream longer than the model's ear is split, never trimmed", () => {
  const stream = Array.from({ length: 90 }, (_, index) => (index % 2 ? "wˈɜːld" : "həlˈoʊ")).join(" ");
  const pieces = splitPhonemes(stream);
  assert.ok(pieces.length > 1, String(pieces.length));
  assert.equal(pieces.map((piece) => piece.replace(/\s+/g, "")).join(""), stream.replace(/\s+/g, ""), "every phoneme survives, in order");
  for (const piece of pieces) assert.ok(toTokens(piece).length <= 512, "each piece fits the model");
  // One runaway word is broken rather than dropped.
  const piecesOfOne = splitPhonemes("a".repeat(1200));
  assert.equal(piecesOfOne.map((piece) => piece.length).reduce((sum, length) => sum + length, 0), 1200);
  for (const piece of piecesOfOne) assert.ok(toTokens(piece).length <= 512);
  // A normal sentence is one piece.
  assert.deepEqual(splitPhonemes("həlˈoʊ wˈɜːld ."), ["həlˈoʊ wˈɜːld ."]);
});

test("library pronounce: hard words are said properly and the page text is never touched", () => {
  assert.match(applyPronunciation("Ojukwu v. State (NWLR)"), /oh-jook-woo v\. State \(NWLR\)/);
  assert.match(applyPronunciation("per Chief Nwabueze, S.A.N."), /nwah-boo-eh-zeh/);
  assert.match(applyPronunciation("Abeokuta and Ilorin"), /ah-beh-oh-koo-tah and ee-lor-rin/);
  assert.match(applyPronunciation("under stare decisis"), /stah-ray de-sy-sis/);
  assert.match(applyPronunciation("visiting Abeokuta"), /visiting ah-beh-oh-koo-tah/, "a whole word, never a fragment of a longer one");
  assert.equal(applyPronunciation("The quick brown fox"), "The quick brown fox", "plain words pass untouched");
  // The dictionary lives inside the speech pipeline only: sentences reach it
  // through normalizeForSpeech, and nothing else in the reader sees it.
  assert.match(normalizeForSpeech("§ 4 of the Act (see Pt 23)"), /section 4 of the Act «see part 23»/);
  assert.match(normalizeForSpeech("In Abeokuta, per Sagay JCA"), /ah-beh-oh-koo-tah, per shah-guy J C A/, "a title of the bench is said as letters");
  assert.match(read("library-voice-worker.mjs"), /library-pronounce\.mjs|splitPhonemes/, "the worker reads through the same rules");
});

test("library voice: the sentences become an MP3 the browser can keep", async () => {
  const { encodeSamples, pcmOf } = await import("../../library-mp3.mjs");
  const { wavBytes } = await import("../../library-kokoro.mjs");
  const lameSource = readFileSync(new URL("../../backend/node_modules/lamejs/lame.min.js", import.meta.url), "utf8");
  const lame = new Function(`${lameSource}; return lamejs;`)();
  assert.equal(typeof lame.Mp3Encoder, "function", "the shipped encoder defines itself");
  // The WAV the sentences join into reads back to its samples and their rate.
  const joined = await pcmOf(new Blob([wavBytes(new Float32Array(2400).fill(0.25))]));
  assert.equal(joined.sampleRate, 24000);
  assert.equal(joined.samples.length, 2400);
  const samples = new Int16Array(24000 * 10); // ten seconds of a quiet tone
  for (let index = 0; index < samples.length; index += 1) {
    samples[index] = Math.round(Math.sin((index / 24000) * Math.PI * 2 * 440) * 12000);
  }
  const progress = [];
  const parts = await encodeSamples(samples, 24000, lame, { onprogress: (part) => progress.push(part) });
  const mp3 = Buffer.concat(parts.map((part) => Buffer.from(part)));
  assert.ok(mp3.length > 1000, "a second of speech is a real file");
  assert.equal(mp3[0], 0xff, "an MP3 frame starts with the sync byte");
  assert.equal(mp3[1] & 0xe0, 0xe0, "and carries its seven sync bits");
  assert.ok(progress.length > 2, "the meter gets to move while it encodes");
  assert.equal(progress.at(-1), 1, "and reaches the end");
});

test("library core: every flashcard hides a word, whichever one is picked", (t) => {
  const sentence = "It is at the court of law that evidence is examined.";
  const words = sentence.split(" ").length;
  for (let step = 0; step < words; step += 1) {
    t.mock.method(Math, "random", () => step / words);
    assert.equal(makeCloze(sentence).split(" ").filter((word) => word === "____").length, 1, `pick ${step}`);
  }
  assert.equal(makeCloze("It is so."), null);
});

test("library core: SHA-256 duplicate fingerprint", async () => {
  const digest = await sha256Hex(new TextEncoder().encode("fire counsel"));
  assert.equal(digest.length, 64);
  assert.equal(digest, await sha256Hex(new TextEncoder().encode("fire counsel")));
  assert.notEqual(digest, await sha256Hex(new TextEncoder().encode("fire counsel!")));
});

test("library is allowlisted, linked from nav data and every footer", () => {
  const manifest = JSON.parse(read("public-files.json"));
  const modules = readdirSync(new URL("../..", import.meta.url)).filter((file) => /^library[.-]/.test(file));
  assert.ok(modules.length > 10);
  const offline = read("sw.js");
  for (const file of modules) {
    assert.ok(manifest.files.includes(file), `${file} is in public-files.json`);
    assert.ok(offline.includes(file === "library.html" ? '"./library"' : `"./${file}"`), `${file} opens offline`);
  }
  for (const path of offline.match(/\.\/vendor\/[^"]+/g)) {
    assert.ok(path.slice(1) in manifest.vendorFiles || path.startsWith("./vendor/pdfjs/"), `${path} is served`);
  }
  for (const file of manifest.isolatedFiles) assert.ok(manifest.files.includes(file), file);
  assert.equal(manifest.redirects["/library"], "/library.html");
  assert.equal(manifest.redirects["/reader"], "/library.html?view=reader");

  const data = JSON.parse(read("data/site-content.json"));
  assert.equal(data.navigation.find((item) => item.label === "Library").href, "./library");
  const explore = data.footer.columns.find((column) => column.title === "Explore");
  assert.ok(explore.items.some((item) => item.label === "Library" && item.href === "./library"));

  const site = read("site.js");
  assert.match(site, /function ensureLibraryLink/);
  assert.match(site, /ensureLibraryLink\(ensurePublicationsLink\(homepageLinks\(data\.navigation\)\)\)/);

  for (const page of ["index.html", "features.html", "ai.html", "examiner.html", "exam-results.html", "sas.html", "admin.html"]) {
    assert.match(read(page), /href="\.?\/?library"/, `${page} links to the Library`);
  }
  assert.match(read("index.html"), /<a href="\.\/library">Library<\/a>/);
});

test("library page is the reader.to destination and has no Admin link", () => {
  const page = read("library.html");
  assert.match(page, /view=reader/);
  assert.match(page, /reader\.to/);
  assert.match(page, /src="\.\/library\.mjs"/);
  assert.match(page, /library\.css/);
  assert.doesNotMatch(page, /admin\.html/);
  assert.match(page, /fire-counsel-flame\.png/);
  // The shelf top shows the original hexagon logo and the new artwork.
  assert.doesNotMatch(page, /library-flame\.svg/);
  assert.match(page, /library-hero\.jpg" alt="" width="634" height="668"/, "the hero carries the artwork sent for it");
  const css = read("library.css");
  assert.match(css, /--fire: #FF8C1A/, "the root orange is the brand's root colour");
  assert.match(css, /\.lib-hero p \{[^}]*font-size: 12px/, "the hero write-up is set at 12");
  // The same database as the first version: documents already stored stay.
  assert.match(read("library-store.mjs"), /fire-counsel-library/);
  assert.match(read("library-shelf.mjs"), /view=reader&doc=/);
});

test("library core: EPUB chapters follow the spine through the manifest", () => {
  const opf = `<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf"><manifest>
    <item id="nav" href="nav.xhtml" properties="nav"/>
    <item href="text/chapter%202.xhtml" id="two"/><item id='one' href='text/one.xhtml#top'/><item id="up" href="../shared/end.xhtml"/>
  </manifest><spine toc="ncx"><itemref idref="one"/><itemref linear="no" idref="two"/><itemref idref="missing"/><itemref idref="up"/></spine></package>`;
  assert.deepEqual(epubPackage(opf, "OEBPS/content.opf").chapters, ["OEBPS/text/one.xhtml", "OEBPS/text/chapter 2.xhtml", "shared/end.xhtml"]);
  assert.deepEqual(epubPackage('<opf:manifest><opf:item id="a" href="a.xhtml"/></opf:manifest><opf:spine><opf:itemref idref="a"/></opf:spine>', "content.opf").chapters, ["a.xhtml"]);
  assert.deepEqual(epubPackage("", "content.opf").chapters, []);
  assert.equal(resolveZipPath("OEBPS/text/", "../images/a%20b.png"), "OEBPS/images/a b.png");
});

test("library core: a restored backup adds to the library and never removes a file", () => {
  const blob = { size: 10 };
  const local = {
    documents: [
      { id: "same", title: "Kept title", format: "pdf", hash: "h1", text: "local text", blob, progress: 0.2, lastOpenedAt: 50, deletedAt: null, collectionIds: ["c1"] },
      { id: "new-id", title: "Imported again", format: "pdf", hash: "h2", text: "", blob, progress: 0, lastOpenedAt: null, deletedAt: 5, collectionIds: [] },
    ],
    collections: [{ id: "c1", name: "Contract" }], notes: [{ id: "n1", docId: "same", text: "edited here" }], bookmarks: [], highlights: [], flashcards: [],
  };
  const backup = exportLibraryPayload({
    documents: [
      { id: "same", title: "Old title", format: "pdf", hash: "h1", text: "backup text", progress: 0.6, lastOpenedAt: 20, deletedAt: null, collectionIds: ["c2"] },
      { id: "old-id", title: "Re-imported", format: "pdf", hash: "h2", text: "saved text", progress: 0.4, lastOpenedAt: 20, deletedAt: null, collectionIds: [] },
      { id: "gone", title: "Deleted since", format: "txt", hash: "h3", text: "full text", progress: 0.5, lastOpenedAt: 20, deletedAt: null, collectionIds: [] },
      { id: "no-text", title: "Scan", format: "pdf", hash: "h4", text: "", progress: 0, lastOpenedAt: null, deletedAt: null, collectionIds: [] },
    ],
    collections: [{ id: "c1", name: "Contract" }, { id: "c2", name: "Torts" }],
    notes: [{ id: "n1", docId: "same", text: "older" }, { id: "n2", docId: "old-id", text: "follows its document" }, { id: "n3", docId: "no-text", text: "nowhere to go" }],
    bookmarks: [{ id: "b1", docId: "gone", label: "Position 50%" }],
    highlights: [{ id: "h1", docId: "same", quote: "local" }],
    flashcards: [{ id: "f1", docId: "gone", front: "Q", back: "A", again: 1 }],
  });
  const plan = planLibraryRestore(JSON.parse(JSON.stringify(backup)), local);
  const [same, reimported, gone] = plan.documents;
  assert.equal(plan.documents.length, 3);
  assert.equal(same.blob, blob, "the stored original file is kept");
  assert.deepEqual([same.title, same.text, same.progress, same.lastOpenedAt, same.collectionIds], ["Kept title", "local text", 0.6, 50, ["c1", "c2"]]);
  assert.deepEqual([reimported.id, reimported.blob, reimported.text, reimported.deletedAt], ["new-id", blob, "saved text", null]);
  assert.deepEqual([gone.id, gone.text, gone.progress, gone.blob], ["gone", "full text", 0.5, null]);
  assert.deepEqual(plan.collections.map((item) => item.id), ["c2"]);
  assert.deepEqual(plan.notes, [{ id: "n2", docId: "new-id", text: "follows its document" }], "a note edited here is not overwritten");
  assert.deepEqual([plan.bookmarks[0].docId, plan.highlights[0].docId, plan.flashcards[0].again], ["gone", "same", 1]);
  assert.equal(plan.skipped, 1);
});

test("library core: a hostile or foreign backup cannot inject markup through ids", () => {
  assert.throws(() => planLibraryRestore({ app: "something-else" }), /not a Fire Counsel Library backup/i);
  assert.throws(() => planLibraryRestore(null), /backup/i);
  const plan = planLibraryRestore({
    app: "fire-counsel-library",
    documents: [{ id: '"><img src=x onerror=alert(1)>', text: "x" }, null, 7, { id: "ok", text: "body", format: "<b>", progress: 9, collectionIds: ['"><b>'] }],
    collections: [{ id: '"><b>', name: "Bad" }], notes: "nope",
  }, {});
  assert.deepEqual(plan.documents.map(({ id, format, progress, collectionIds }) => ({ id, format, progress, collectionIds })), [{ id: "ok", format: "txt", progress: 1, collectionIds: [] }]);
  assert.deepEqual([plan.collections, plan.notes], [[], []]);
});

test("Cloudflare Pages build assembles a standalone library folder", async () => {
  const { execFileSync } = await import("node:child_process");
  execFileSync(process.execPath, ["tools/build-library-pages.mjs", "dist-library-test"], { stdio: "pipe" });
  try {
    assert.match(read("dist-library-test/_redirects"), /\/reader\/\*.*view=reader&doc=:splat/);
    assert.match(read("dist-library-test/library.html"), /Fire Counsel Library/);
    assert.match(read("dist-library-test/library-voice-worker.mjs"), /Kokoro/);
    assert.match(read("dist-library-test/_headers"), /\/library\.html\n {2}Cross-Origin-Opener-Policy: same-origin/);
  } finally {
    const { rmSync } = await import("node:fs");
    rmSync(new URL("../../dist-library-test", import.meta.url), { recursive: true, force: true });
  }
});

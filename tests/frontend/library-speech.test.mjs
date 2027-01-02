// What the voices are given to read.
//
// The library and the flashcards share one set of rules: a case citation, a
// statute, a Latin maxim and a Nigerian name must be said the same way in a
// judgment and on the back of a card. These tests hold the words that the
// phonemiser mangles without them.
import assert from "node:assert/strict";
import test from "node:test";

import { DEFAULT_VOICE_ID, KOKORO_VOICES, normalizeForSpeech, splitForSpeech, stripMarkup } from "../../library-kokoro.mjs";
import { applyPronunciation } from "../../library-pronounce.mjs";

test("speech: parties, citations and titles of the bench are said in full", () => {
  const said = (text) => normalizeForSpeech(text);
  // The "v" of a case name, never the letter.
  assert.equal(said("Storer v Manchester City Council"), "Storer versus Manchester City Council");
  assert.equal(said("Aoko v. Fagbemi"), "Aoko versus Fagbemi");
  // A law report: volume, report letters, part, page.
  assert.equal(said("[1975] 1 NWLR (Pt 23) 45 at 47"), "«19 75» 1 N W L R «part 23» 45 at 47");
  assert.equal(said("(2005) 12 SC (Pt 1) 9"), "«2005» 12 S C «part 1» 9");
  // Slip numbers: letters, then numbers, never a slash a voice has to invent.
  assert.equal(said("Appeal No. CA/E/132/90"), "Appeal number C A E 132 90");
  assert.equal(said("SC/58/2002"), "S C 58 2002");
  // Sections and instruments.
  assert.equal(said("s. 5(1)(a) of the CFRN"), "section 5«1»«a» of the C F R N");
  assert.equal(said("ss. 4 and 5 of Cap. C23"), "sections 4 and 5 of Chapter C23");
  assert.equal(said("per Sagay JCA and Belgore JSC, SAN"), "per shah-guy J C A and bel-goh-ray J S C, S A N");
  assert.equal(said("Ade v Bello (Ors.) and Anor."), "Ade versus Bel-loh «others» and another");
});

test("speech: money, percentages and years are read as words", () => {
  assert.equal(normalizeForSpeech("50% of ₦2,000,000"), "50 per cent of 2000000 naira");
  assert.match(normalizeForSpeech("paid $5"), /paid 5 dollars?/);
  assert.match(normalizeForSpeech("a fine of £250"), /250 pounds?/);
  assert.match(normalizeForSpeech("€10"), /10 euros?/);
  assert.equal(normalizeForSpeech("fees & costs"), "fees and costs");
});

test("speech: markdown, tables and footnote markers never reach the voice", () => {
  assert.equal(normalizeForSpeech("**Held:** the contract[2] is void"), "Held: the contract is void");
  assert.equal(normalizeForSpeech("# Ratio decidendi"), "rah-shee-oh des-i-den-dee", "a heading keeps only its words");
  assert.equal(normalizeForSpeech("- first point\n- second point"), "first point second point");
  assert.equal(normalizeForSpeech("see [the judgment](https://example.com/a)"), "see the judgment");
  assert.equal(normalizeForSpeech("<b>bold</b> and `code`"), "bold and code");
  assert.equal(stripMarkup("| issue | rule |"), "issue, rule, ");
  // A citation year is not a footnote.
  assert.match(normalizeForSpeech("See [1893] 1 QB 256"), /«18 93» 1 QB 256/);
});

test("speech: Latin maxims and Nigerian names come out as a Nigerian student says them", () => {
  assert.match(applyPronunciation("the doctrine of force majeure"), /fors mah-zhur/);
  assert.match(applyPronunciation("a quantum meruit claim"), /kwon-tum meh-roo-it/);
  assert.match(applyPronunciation("forum non conveniens"), /foh-rum non kon-vee-nee-enz/);
  assert.match(applyPronunciation("per Ariwoola JSC"), /ah-ree-woh-lah/);
  assert.match(applyPronunciation("sitting in Nsukka"), /n-soo-kah/);
  assert.match(applyPronunciation("Ogundare and Musdapher"), /oh-goon-dah-reh and moos-dah-fer/);
});

test("speech: a long card is cut where a voice can breathe", () => {
  const long = `${"The court held that the contract was void. ".repeat(6)}${"word ".repeat(80)}`;
  const units = splitForSpeech(long, 320);
  assert.ok(units.length > 1, "a long passage is read in more than one breath");
  for (const unit of units) assert.ok(unit.length <= 322, `"${unit.slice(0, 20)}…" is short enough for one breath`);
  assert.equal(units.join(" ").replace(/\s+/g, " "), long.replace(/\s+/g, " ").trim(), "no word is dropped");
  // A whole short card is one breath.
  assert.deepEqual(splitForSpeech("A contract needs offer, acceptance and consideration."), [
    "A contract needs offer, acceptance and consideration.",
  ]);
  assert.deepEqual(splitForSpeech("   "), []);
});

test("speech: the voice a student hears first is the British one closest to Nigerian English", () => {
  assert.equal(KOKORO_VOICES.length, 10);
  assert.ok(DEFAULT_VOICE_ID.startsWith("b"), "no on-device voice is Nigerian; the British ones are the nearest");
  for (const voice of KOKORO_VOICES.slice(0, 2)) {
    assert.match(voice.detail, /closest to Nigerian English/, `${voice.name} says what it is`);
  }
  assert.deepEqual(KOKORO_VOICES[0].id, DEFAULT_VOICE_ID, "the first voice on the list is the one heard first");
});

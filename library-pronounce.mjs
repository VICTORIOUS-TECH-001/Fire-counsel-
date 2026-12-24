// Fire Counsel Library — how the voices say difficult words.
//
// A pronunciation dictionary for the reading aloud of legal texts: Nigerian
// names and places, Latin maxims and legal expressions that the espeak
// phonemiser (the mouth of the Kokoro voices) mangles or flattens.
//
// The dictionary never touches the document: it runs inside
// normalizeForSpeech (library-kokoro.mjs), which is only ever used to make
// sound. The text on the page, in highlights, in notes and in searches keeps
// every original letter — legal authorities are quoted, never rewritten.
//
// Respellings are written with hyphens and plain English letters, the way
// espeak-ng reads best: each syllable is said as written, so "ah-beh-oh-koo-tah"
// gives Abeokuta its four beats instead of a mumbled blur.

/**
 * Ordered substitutions, most specific first. Each entry is
 * [pattern, replacement]: the pattern is a regular expression matched against
 * the sentence, the replacement is what the voice is given instead.
 */
export const PRONOUNCE = [
  // --- Latin maxims and legal expressions ---------------------------------
  [/\bprima facie\b/gi, "pry-mah fay-shah"],
  [/\bcertiorari\b/gi, "ser-shee-oh-rah-ree"],
  [/\bnolle prosequi\b/gi, "nol-ay pros-eh-kwee"],
  [/\bnolle\b/gi, "nol-ay"],
  [/\bprosequi\b/gi, "pros-eh-kwee"],
  [/\bstare decisis\b/gi, "stah-ray de-sy-sis"],
  [/\bratio decidendi\b/gi, "rah-shee-oh des-i-den-dee"],
  [/\bobiter dicta\b/gi, "oh-bee-ter dik-tah"],
  [/\bobiter\b/gi, "oh-bee-ter"],
  [/\bres ipsa loquitur\b/gi, "raze ip-sa low-kwi-ter"],
  [/\bres judicata\b/gi, "raze ju-di-kah-tah"],
  [/\bsub judice\b/gi, "sub ju-di-see"],
  [/\binter alia\b/gi, "in-ter ah-lee-ah"],
  [/\bamicus curiae\b/gi, "ah-mee-kus ku-ree-eye"],
  [/\bmens rea\b/gi, "menz ray-ah"],
  [/\bactus reus\b/gi, "ak-tus ray-us"],
  [/\bhabeas corpus\b/gi, "hay-bee-as kor-pus"],
  [/\bvolenti non fit injuria\b/gi, "vo-len-tee non fit in-ju-ree-ah"],
  [/\binjuria\b/gi, "in-ju-ree-ah"],
  [/\baudi alteram partem\b/gi, "ow-dee al-teh-rahm pah-tem"],
  [/\bubi jus ibi remedium\b/gi, "oo-bee joos ee-bee reh-mee-dee-um"],
  [/\bmutatis mutandis\b/gi, "mu-tah-tis mu-tan-dis"],
  [/\bultra vires\b/gi, "ul-trah vy-raze"],
  [/\bex parte\b/gi, "eks pah-tay"],
  [/\bsuo motu\b/gi, "soo-oh moh-too"],
  [/\bparens patriae\b/gi, "pah-renz pah-tree-eye"],
  [/\bvoir dire\b/gi, "vwah dear"],
  [/\bper curiam\b/gi, "per ku-ree-am"],
  [/\bper se\b/gi, "per say"],
  [/\bab initio\b/gi, "ab i-nish-ee-oh"],
  [/\bsine die\b/gi, "sai-nee die-ay"],
  [/\bbona fide\b/gi, "boh-nah fy-day"],
  [/\bde jure\b/gi, "day joo-ray"],
  [/\bvox populi\b/gi, "voks pop-yoo-lye"],

  // --- Nigerian names (as met in judgments and casebooks) ------------------
  [/\bNnamdi\b/g, "Nahm-dee"],
  [/\bAzikiwe\b/g, "ah-zee-kee-weh"],
  [/\bZik\b/g, "Zeek"],
  [/\bAwolowo\b/g, "ah-woh-loh-woh"],
  [/\bNwabueze\b/g, "nwah-boo-eh-zeh"],
  [/\bOjukwu\b/g, "oh-jook-woo"],
  [/\bOkonkwo\b/g, "oh-kon-kwoh"],
  [/\bAchebe\b/g, "ah-chay-beh"],
  [/\bSagay\b/g, "shah-guy"],
  [/\bOsinbajo\b/g, "oh-seen-bah-joh"],
  [/\bGbajabiamila\b/g, "gbah-jah-bee-ah-mee-lah"],
  [/\bObaseki\b/g, "oh-bah-seh-kee"],
  [/\bIdowu\b/g, "ee-doh-woo"],
  [/\bOyelaran\b/g, "oh-yeh-lah-ran"],
  [/\bAdekunle\b/g, "ah-deh-koon-leh"],
  [/\bAdesanya\b/g, "ah-deh-sahn-yah"],
  [/\bOladipo\b/g, "oh-lah-dee-poh"],
  [/\bOyewole\b/g, "oh-yeh-woh-leh"],
  [/\bOlujinmi\b/g, "oh-lu-jee-mee"],
  [/\bAkaluka\b/g, "ah-kah-loo-kah"],
  [/\bIguh\b/g, "ee-goo"],
  [/\bNweze\b/g, "nweh-zeh"],
  [/\bOkoro\b/g, "oh-koh-roh"],
  [/\bEkanem\b/g, "eh-kah-nem"],
  [/\bUwaifo\b/g, "oo-wye-foh"],
  [/\bKutigi\b/g, "koo-tee-gee"],
  [/\bLegbo Kutigi\b/g, "leg-boh koo-tee-gee"],
  [/\bMohammed\b/gi, "Mo-hah-med"],
  [/\bDanjuma\b/g, "dahn-joo-mah"],
  [/\bYar'Adua\b/g, "yah-rah-du-ah"],
  [/\bUwais\b/g, "oo-wyce"],
  [/\b Belgore\b/g, " bel-goh-ray"],

  // --- Nigerian places (states, cities and streets of the cases) -----------
  [/\bAbeokuta\b/g, "ah-beh-oh-koo-tah"],
  [/\bIjebu-Ode\b/g, "ee-jay-boo oh-day"],
  [/\bIjebu\b/g, "ee-jay-boo"],
  [/\bOgbomoso\b/g, "og-boh-moh-soh"],
  [/\bIlorin\b/g, "ee-lor-rin"],
  [/\bOwerri\b/g, "oh-wer-ree"],
  [/\bNnewi\b/g, "nweh-wee"],
  [/\bOnitsha\b/g, "oh-neet-shah"],
  [/\bUmuahia\b/g, "oo-moo-ah-hee-ah"],
  [/\bAwka\b/g, "ahw-kah"],
  [/\bYenagoa\b/g, "yeh-nah-goh-ah"],
  [/\bAsaba\b/g, "ah-sah-bah"],
  [/\bUghelli\b/g, "oo-gel-lee"],
  [/\bWarri\b/g, "wah-ree"],
  [/\bUyo\b/g, "oo-yoh"],
  [/\bIkot Ekpene\b/g, "ee-kot ek-peh-neh"],
  [/\bCalabar\b/g, "kah-lah-bar"],
  [/\bMaiduguri\b/g, "my-doo-goo-ree"],
  [/\bYola\b/g, "yoh-lah"],
  [/\bJalingo\b/g, "jah-ling-go"],
  [/\bBirnin\b/g, "beer-neen"],
  [/\bSokoto\b/g, "soh-koh-toh"],
  [/\bKatsina\b/g, "kaht-see-nah"],
  [/\bZamfara\b/g, "zahm-fah-rah"],
  [/\bNasarawa\b/g, "nah-sah-rah-wah"],
  [/\bLokoja\b/g, "loh-koh-jah"],
  [/\bMakurdi\b/g, "mah-koor-dee"],
  [/\bIseyin\b/g, "ee-say-yin"],
  [/\bOtukpo\b/g, "oh-took-poh"],
  [/\bBadagry\b/g, "bah-dah-gree"],
  [/\bIkorodu\b/g, "ee-ko-roh-doo"],
  [/\bSurulere\b/g, "soo-roo-leh-reh"],
  [/\bIkoyi\b/g, "ee-koy-ee"],
  [/\bLekki\b/g, "lek-kee"],
  [/\bEpe\b/g, "eh-peh"],
  [/\bKetu\b/g, "keh-too"],
  [/\bOshodi\b/g, "oh-shoh-dee"],
  [/\bOkokomaiko\b/g, "oh-koh-koh-my-koh"],
  [/\bOjo\b/g, "oh-joh"],
  [/\bIwo\b/g, "ee-woh"],
  [/\bOndo\b/g, "ohn-doh"],
  [/\bOsun\b/g, "oh-soon"],
  [/\bEkiti\b/g, "eh-kee-tee"],
  [/\bOgun\b/g, "oh-goon"],
  [/\bOshun\b/g, "oh-shoon"],
  [/\bOyinbo\b/g, "oy-in-boh"],
  [/\bOgboni\b/g, "og-boh-nee"],
  [/\bEsusi\b/g, "eh-soo-see"],

  // --- Honorifics and titles of the bar and bench ---------------------------
  [/\bHon\.? Justice\b/gi, "Honourable Justice"],
  [/\bJustice\b/g, "Justice"],
  [/\bMy Lord\b/g, "My Lord"],
  [/\bLearned Silk\b/g, "Learned Silk"],
];

/**
 * Applies the dictionary to a sentence that is about to become sound.
 * Pure: the same text always gives the same result, and every entry is a
 * whole-word match, so "Osun" never bends "OsunState" — word characters
 * around a match exclude it.
 */
export function applyPronunciation(text) {
  let out = String(text || "");
  for (const [pattern, said] of PRONOUNCE) out = out.replace(pattern, said);
  return out;
}

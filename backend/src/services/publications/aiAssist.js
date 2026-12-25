// Admin-only AI assist for Publications: grammar suggestions, a corrected
// draft, better hashtags/keywords and SEO titles. The admin reviews every
// suggestion in Admin Studio before applying it — this service never edits
// or publishes an article by itself.
//
// AI order: the isolated ADMIN providers first (generateAdmin — never the
// student key by accident), then the site's Victorious writer, because an
// admin clicking "AI check" in the studio needs an answer even when only
// the student writer is configured. If every AI path fails, a local checker
// (repeated words, common typos, spacing, keyword-derived hashtags) still
// returns useful suggestions instead of an error.
import { generateAdmin } from "../documents/adminProviders.js";
import { generate, parseJsonReply } from "../ai/providers.js";
import { normalizeHashtags, hashtagsFromKeywords, truncateText } from "./core.js";

const AI_CONTENT_LIMIT = 14_000;

const SYSTEM = `You are a careful editor for Fire Counsel AI Publications, a Nigerian legal-study publisher. You help an administrator improve ONE article draft.

Hard rules:
- Never change the legal meaning, citations, case names, statute names, section numbers, dates or figures. If a correction might change meaning, leave it out.
- Use correct Nigerian/British English spelling.
- grammar_suggestions: up to 20 concrete fixes. Each "original" must be copied EXACTLY from the article text (so the editor can find and replace it). Give the replacement and a short reason.
- corrected_content_markdown: the full article in Markdown with only safe grammar/spelling fixes applied, or null when no safe correction exists. Preserve all headings and structure.
- hashtags: 5 to 10 short searchable hashtags for Google, social sharing and related-article discovery, based only on topics actually in the article. No "#" sign, no spaces (CamelCase is fine, e.g. NigerianLaw).
- primary_keyword: the single search phrase Nigerians would type into Google for this article.
- secondary_keywords: up to 6 close variants. related_phrases: up to 5 natural questions/search phrases the article answers.
- seo_title: clear, under 65 characters where possible. meta_description: honest summary, under 160 characters. excerpt: under 300 characters.
Return ONLY one complete JSON object with exactly these keys:
grammar_suggestions, corrected_content_markdown, hashtags, primary_keyword, secondary_keywords, related_phrases, seo_title, meta_description, excerpt.
No markdown fence, no explanation outside the JSON.`;

const COMMON_TYPOS = new Map(Object.entries({
  teh: "the", recieve: "receive", seperate: "separate", definately: "definitely",
  occured: "occurred", goverment: "government", enviroment: "environment",
  independant: "independent", judical: "judicial", constitusion: "constitution",
  writen: "written", finishing: "finishing", legaly: "legally",
  arguement: "argument", courtsey: "courtesy", neccessary: "necessary"
}));

const REPEATED_SKIP = new Set(["ha", "oh", "ah"]);

function preserveCase(matched, replacement) {
  if (!matched) return replacement;
  if (matched === matched.toUpperCase()) return replacement.toUpperCase();
  if (matched[0] === matched[0]?.toUpperCase()) return replacement.charAt(0).toUpperCase() + replacement.slice(1);
  return replacement;
}

/** Safe mechanical checks that need no AI. Never flags legal spellings. */
export function localGrammarSuggestions(text) {
  const source = String(text || "");
  const suggestions = [];
  const add = (original, suggestion, reason) => {
    if (!original || original === suggestion) return;
    if (suggestions.some((s) => s.original === original && s.suggestion === suggestion)) return;
    if (suggestions.length < 20) suggestions.push({ original, suggestion, reason });
  };
  for (const match of source.matchAll(/\b([A-Za-z]+)\s+\1\b/gi)) {
    if (REPEATED_SKIP.has(match[1].toLowerCase())) continue;
    add(match[0], match[1], "The same word is repeated — keep it once.");
  }
  for (const match of source.matchAll(/\b[a-zA-Z]+\b/g)) {
    const fix = COMMON_TYPOS.get(match[0].toLowerCase());
    if (fix) add(match[0], preserveCase(match[0], fix), `Likely spelling mistake: “${match[0]}” is usually written “${fix}”.`);
  }
  const spacedPunctuation = source.match(/\s[,.!?;:]/);
  if (spacedPunctuation) add(spacedPunctuation[0], spacedPunctuation[0].trim(), "Remove the space before punctuation.");
  if (/ {2,}/.test(source)) add("  ", " ", "Two spaces in a row — keep one.");
  for (const match of source.matchAll(/[.!?]["')\]]?\s+([a-z])/g)) {
    add(match[0], match[0].replace(/([a-z])$/, (ch) => ch.toUpperCase()), "A sentence should start with a capital letter.");
  }
  for (const match of source.matchAll(/\s(i)\s/g)) {
    add(match[0], match[0].replace(/\bi\b/i, "I"), "The pronoun “I” is always capitalised.");
  }
  return suggestions;
}

const STOPWORDS = new Set(("the a an and or of to in on for with without under over from that this these those which who whom whose what when where why how is are was were be been being has have had do does did will would can could should may might must shall not no yes if then than there here it its he she they we you i his her their our your my his hers theirs tell".split(" ")));

export function frequentWords(text, limit = 6) {
  const counts = new Map();
  for (const raw of String(text || "").toLowerCase().match(/[a-z][a-z'-]{3,}/g) || []) {
    const word = raw.replace(/^'+|'+$/g, "");
    if (STOPWORDS.has(word) || word.length < 4) continue;
    counts.set(word, (counts.get(word) || 0) + 1);
  }
  return [...counts.entries()]
    .filter(([, count]) => count >= 2)
    .sort((a, b) => b[1] - a[1] || b[0].localeCompare(a[0]))
    .slice(0, limit)
    .map(([word]) => word);
}

function listValue(value, limit = 20) {
  const items = Array.isArray(value) ? value : String(value || "").split(",");
  return items.map((v) => String(v || "").trim()).filter(Boolean).slice(0, limit);
}

function humaniseKeyword(tag) {
  return String(tag || "").replace(/([a-z])([A-Z])/g, "$1 $2").trim();
}

/** Keyword-derived hashtags + SEO suggestions with no AI call at all. */
export function localAssist(input = {}) {
  const title = String(input.title || "").trim();
  const content = String(input.content_markdown || "");
  const plain = content.replace(/[#>*`_~]/g, " ").replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/\s+/g, " ").trim();
  const hashtags = normalizeHashtags([
    ...hashtagsFromKeywords({ ...input, title }),
    ...frequentWords(`${title} ${plain}`)
  ], 12);
  const firstParagraph = content.split(/\n{2,}/).map((p) => p.trim()).find((p) => p && !p.startsWith("#") && !p.startsWith("-")) || plain;
  const primary = String(input.primary_keyword || "").trim()
    || title.replace(/\s*\|\s*Fire Counsel.*$/i, "").slice(0, 120);
  return {
    mode: "local",
    provider: null,
    model: null,
    grammar_suggestions: localGrammarSuggestions(content),
    corrected_content_markdown: null,
    hashtags,
    suggested_primary_keyword: primary,
    suggested_secondary_keywords: listValue(input.secondary_keywords).length
      ? listValue(input.secondary_keywords)
      : hashtags.slice(0, 6).map(humaniseKeyword),
    suggested_related_phrases: listValue(input.related_phrases).length
      ? listValue(input.related_phrases)
      : (primary ? [`What is ${primary.replace(/^the\s+/i, "")}?`] : []),
    suggested_seo_title: title ? truncateText(`${title.replace(/\s*\|\s*Fire Counsel AI Publications$/i, "")} | Fire Counsel AI Publications`, 200) : "",
    suggested_meta_description: truncateText(String(input.meta_description || input.excerpt || firstParagraph || ""), 160),
    suggested_excerpt: truncateText(String(input.excerpt || firstParagraph || ""), 300),
    warnings: ["The AI writer is unavailable right now, so these are quick local checks (repeated words, common typos, spacing and keyword hashtags). Run AI check again later for a full editorial pass."]
  };
}

function parseAiReply(text, content) {
  const parsed = parseJsonReply(String(text || ""));
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
  const grammar = (Array.isArray(parsed.grammar_suggestions) ? parsed.grammar_suggestions : [])
    .filter((item) => item && typeof item.original === "string" && item.original.trim()
      && typeof item.suggestion === "string")
    .map((item) => ({
      original: item.original.slice(0, 500),
      suggestion: String(item.suggestion).slice(0, 500),
      reason: String(item.reason || "Grammar or clarity fix.").slice(0, 300)
    })).slice(0, 20);
  let corrected = typeof parsed.corrected_content_markdown === "string" && parsed.corrected_content_markdown.trim()
    ? parsed.corrected_content_markdown.slice(0, 200_000) : null;
  if (corrected && corrected.length > content.length * 2 + 1000) corrected = null;
  return {
    grammar_suggestions: grammar,
    corrected_content_markdown: corrected,
    hashtags: normalizeHashtags(parsed.hashtags || [], 12),
    suggested_primary_keyword: String(parsed.primary_keyword || "").trim().slice(0, 120),
    suggested_secondary_keywords: listValue(parsed.secondary_keywords, 6).map((v) => v.slice(0, 120)),
    suggested_related_phrases: listValue(parsed.related_phrases, 5).map((v) => v.slice(0, 160)),
    suggested_seo_title: String(parsed.seo_title || "").trim().slice(0, 200),
    suggested_meta_description: String(parsed.meta_description || "").trim().slice(0, 320),
    suggested_excerpt: String(parsed.excerpt || "").trim().slice(0, 500)
  };
}

export async function publicationAssist(input = {}, {
  env = process.env, fetchImpl = fetch,
  generateAdminFn = generateAdmin, generateStudentFn = generate
} = {}) {
  const title = String(input.title || "").trim().slice(0, 300);
  const content = String(input.content_markdown || "").slice(0, 200_000);
  if (!title && content.trim().length < 20) {
    throw Object.assign(new Error("Write or upload some article text first, then run the AI check."), { status: 400, code: "VALIDATION_ERROR" });
  }
  if (content.trim().length < 20 && !title) {
    throw Object.assign(new Error("Write or upload some article text first, then run the AI check."), { status: 400, code: "VALIDATION_ERROR" });
  }
  const truncated = content.length > AI_CONTENT_LIMIT;
  const sample = content.slice(0, AI_CONTENT_LIMIT);
  const userText = [
    `Title: ${title || "(untitled)"}`,
    input.category ? `Category: ${String(input.category).slice(0, 60)}` : "",
    input.primary_keyword ? `Current primary keyword: ${String(input.primary_keyword).slice(0, 120)}` : "",
    `Article text (Markdown${truncated ? ", first part only" : ""}):`,
    sample
  ].filter(Boolean).join("\n");
  const request = {
    system: SYSTEM,
    messages: [{ role: "user", text: userText }],
    json: true,
    maxTokens: 5000,
    temperature: 0.2
  };
  const warnings = [];
  if (truncated) warnings.push(`This article is long: the AI checked the first ${AI_CONTENT_LIMIT.toLocaleString()} characters. Hashtags also came from the full text.`);
  let aiResult = null;
  let failureCode = null;
  for (const [label, attempt] of [
    ["admin", () => generateAdminFn(request, { env, fetchImpl })],
    ["site AI", () => generateStudentFn(request, { env, fetchImpl })]
  ]) {
    try {
      const result = await attempt();
      const parsed = parseAiReply(result?.text, content);
      if (!parsed) throw Object.assign(new Error("The AI reply was not usable JSON."), { code: "AI_INVALID_REPLY" });
      aiResult = { ...parsed, provider: result.provider || label, model: result.model || null };
      break;
    } catch (error) {
      failureCode = error?.code || failureCode || "AI_UNAVAILABLE";
      // Try the next writer; if none remain we fall back to local checks.
    }
  }
  if (!aiResult) {
    const local = localAssist({ ...input, title, content_markdown: content });
    return { ...local, warnings: [...warnings, ...local.warnings] };
  }
  const local = localAssist({ ...input, title, content_markdown: content });
  const grammar = [...aiResult.grammar_suggestions];
  for (const item of local.grammar_suggestions) {
    if (!grammar.some((g) => g.original === item.original && g.suggestion === item.suggestion)) grammar.push(item);
  }
  return {
    mode: "ai",
    provider: aiResult.provider,
    model: aiResult.model,
    grammar_suggestions: grammar.slice(0, 20),
    corrected_content_markdown: aiResult.corrected_content_markdown,
    hashtags: normalizeHashtags([...aiResult.hashtags, ...local.hashtags], 12),
    suggested_primary_keyword: aiResult.suggested_primary_keyword || local.suggested_primary_keyword,
    suggested_secondary_keywords: aiResult.suggested_secondary_keywords.length ? aiResult.suggested_secondary_keywords : local.suggested_secondary_keywords,
    suggested_related_phrases: aiResult.suggested_related_phrases.length ? aiResult.suggested_related_phrases : local.suggested_related_phrases,
    suggested_seo_title: aiResult.suggested_seo_title || local.suggested_seo_title,
    suggested_meta_description: aiResult.suggested_meta_description || local.suggested_meta_description,
    suggested_excerpt: aiResult.suggested_excerpt || local.suggested_excerpt,
    warnings
  };
}

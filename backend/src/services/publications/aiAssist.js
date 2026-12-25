// Admin-only AI assist for Publications: grammar suggestions, a corrected
// draft, better hashtags/keywords and SEO titles. The admin reviews every
// suggestion in Admin Studio before applying it — this service never edits
// or publishes an article by itself.
//
// AI order (owner decision): Victorious AI FIRST — the engine already
// configured on Render (AI_API_KEY / VICTORIOUS_API_KEY, AI_BASE_URL,
// AI_DEFAULT_MODEL "auto"). generate() is Victorious-only by design
// (writerOrder = ["victorious"]), so this is the same tested writer the
// student chat uses. The isolated admin writers (generateAdmin) are only
// a backup if Victorious does not answer. There is deliberately NO local
// substitute: if every AI writer fails, the caller gets an honest 503
// naming the Victorious settings to check, never fake "AI" suggestions.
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
    // Room for a full corrected draft plus suggestions: 5,000 tokens cut
    // long articles mid-JSON, which the gateway reports only at the end.
    maxTokens: 8000,
    temperature: 0.2
  };
  const warnings = [];
  if (truncated) warnings.push(`This article is long: Victorious AI checked the first ${AI_CONTENT_LIMIT.toLocaleString()} characters.`);
  // Victorious AI first (generate() is Victorious-only: AI_API_KEY /
  // VICTORIOUS_API_KEY + AI_BASE_URL on Render), admin writers as backup.
  // No local substitute is ever returned as if it were AI.
  const attempts = [
    ["victorious", () => generateStudentFn(request, { env, fetchImpl })],
    ["admin", () => generateAdminFn(request, { env, fetchImpl })]
  ];
  let aiResult = null;
  const failures = [];
  for (const [label, attempt] of attempts) {
    try {
      const result = await attempt();
      const parsed = parseAiReply(result?.text, content);
      if (!parsed) throw Object.assign(new Error("The AI reply was not usable JSON."), { code: "AI_INVALID_REPLY" });
      aiResult = { ...parsed, provider: result.provider || label, model: result.model || null, via: label };
      break;
    } catch (error) {
      failures.push(`${label}:${error?.code || "AI_UNAVAILABLE"}`);
    }
  }
  if (!aiResult) {
    throw Object.assign(
      new Error(`Victorious AI did not answer just now (${failures.join(", ") || "AI_UNAVAILABLE"}). Check AI_API_KEY or VICTORIOUS_API_KEY, AI_BASE_URL and AI_DEFAULT_MODEL in the Render dashboard, then try again.`),
      { status: 503, code: "PUBLICATIONS_AI_UNAVAILABLE" }
    );
  }
  if (aiResult.via !== "victorious") {
    warnings.push(`Victorious AI did not answer (${failures[0] || "unavailable"}), so an admin AI writer answered instead.`);
  }
  // Gap-filling only (never grammar): if the AI left a field empty, derive
  // it from the AI's own keywords / the article title so the form still
  // gets a usable hashtag and SEO suggestion.
  const derivedHashtags = hashtagsFromKeywords({
    title,
    category: input.category,
    primary_keyword: aiResult.suggested_primary_keyword,
    secondary_keywords: aiResult.suggested_secondary_keywords
  });
  const firstParagraph = content.split(/\n{2,}/).map((p) => p.trim())
    .find((p) => p && !p.startsWith("#") && !p.startsWith("-")) || "";
  return {
    mode: "ai",
    provider: aiResult.provider,
    model: aiResult.model,
    grammar_suggestions: aiResult.grammar_suggestions.slice(0, 20),
    corrected_content_markdown: aiResult.corrected_content_markdown,
    hashtags: normalizeHashtags(aiResult.hashtags.length ? aiResult.hashtags : derivedHashtags, 12),
    suggested_primary_keyword: aiResult.suggested_primary_keyword || String(input.primary_keyword || title).trim().slice(0, 120),
    suggested_secondary_keywords: aiResult.suggested_secondary_keywords.length ? aiResult.suggested_secondary_keywords : derivedHashtags.slice(0, 6).map((tag) => tag.replace(/([a-z])([A-Z])/g, "$1 $2")),
    suggested_related_phrases: aiResult.suggested_related_phrases,
    suggested_seo_title: aiResult.suggested_seo_title || (title ? truncateText(`${title.replace(/\s*\|\s*Fire Counsel AI Publications$/i, "")} | Fire Counsel AI Publications`, 200) : ""),
    suggested_meta_description: aiResult.suggested_meta_description || truncateText(String(input.meta_description || input.excerpt || firstParagraph), 160),
    suggested_excerpt: aiResult.suggested_excerpt || truncateText(String(input.excerpt || firstParagraph), 300),
    warnings
  };
}

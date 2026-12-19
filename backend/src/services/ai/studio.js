// FIRE COUNSEL AI studio pipelines. Online retrieval and answer generation
// are independent; requested web research must return real source URLs.
// Source/link checks are not proof of a legal holding or citation's accuracy.
import { createHash } from "node:crypto";
import { AiError, generate as defaultGenerate, parseJsonReply } from "./providers.js";
import { extractUrls, termsFrom, verifySources as defaultVerify } from "./linkCheck.js";
import { composeSystem, loadPrompt } from "./prompts.js";
import { backgroundInstructions, detectIntents, loadInstructions as defaultLoadInstructions, researchGuidance } from "./instructions.js";
import { buildEvidenceBundle, checkCitations } from "../intelligence/evidence.js";
import { planOnlineResearch } from "../intelligence/researchPolicy.js";
import { materialAccessSql } from "../materialAccess.js";

// Records what was retrieved and whether printed library citations match it. Never blocks an answer.
function evidenceMeta(rows, text) {
  const bundle = buildEvidenceBundle({ rows });
  const check = checkCitations(text, bundle);
  return { evidence: { status: bundle.evidenceStatus, sources: bundle.allowedSourceIds.length }, citation_check: { cited: check.cited, verified: check.verified.length, unverified: check.unverified.map(({ title, page }) => ({ title, page })), ok: check.ok } };
}
import { resolveExamFormat, examFormatView } from "../examFormat.js";

const RESEARCHER = `You are a meticulous legal research assistant using the configured web-search connector. Search the whole web (court and law-report websites, Nigerian legal databases, university repositories, law-firm notes, blogs and other secondary sources). Run several searches with different wording (party names, citation formats such as NWLR/SC/CA/LPELR, court, year, key phrases).
Return concise research notes:
1. Identity: correct name, full citation(s), court, date, judges if found.
2. Facts, procedural history, issues, decision/holding, ratio, exceptions, later treatment — only what the sources support.
3. For EVERY statement give the source URL you actually used.
4. Put anything from blogs, student notes, news or other secondary sources in a separate "SECONDARY SOURCES (unverified)" list.
5. Say clearly what you could NOT find. Never invent a citation, quotation or URL.`;

const EXTRACTOR = `You read uploaded law textbook pages, notes or photographs and list every case and authority cited, including those only in footnotes, tables or margins. Preserve spelling and citation exactly as printed. Respond with JSON only:
{"subject":"...","topic":"...","cases":[{"name":"as printed","citation":"as printed or empty","page":"page if visible","footnote":"number if any","proposition":"what the text cites it for","uncertain":false}]}`;

const DETECTOR = `You classify study material or an exam question into the correct course from a fixed list. Consider course code, title, level, topics and the legal subject matter (e.g. contract vs. tort vs. constitutional law). Respond with JSON only:
{"course_id":"<id from the list or null>","confidence":0.0,"reason":"one sentence","alternatives":["<id>","<id>"]}
Use confidence below 0.55 when the material could belong to more than one listed course.`;

// Quick study tools that run through the chat allowance. The student's text
// (or uploaded file) is the material; the instruction shapes the answer.
export const CHAT_TASKS = {
  mnemonics: { label: "Mnemonics", instruction: "TASK — MNEMONICS: Create memorable mnemonics (acronyms, rhymes or short stories) for the topic, list of elements or cases given. For each: the mnemonic in bold, what each letter/part stands for, the case or statutory authority for each element, and one line on how to use it in an exam answer. Finish with a 3-question self-test." },
  summary: { label: "Summary", instruction: "TASK — SUMMARY: Summarise the material or judgment for exam revision. For a case use: Citation · Court · Facts · Issues · Holding · Ratio decidendi · Obiter · Significance. For notes use short headed sections with the key rules and authorities. End with 5 key takeaways." },
  irac: { label: "IRAC answer", instruction: "TASK — PROBLEM QUESTION (IRAC): Answer the problem question like a top Nigerian law exam script: identify every Issue, state the Rule with authorities (cases and statutes), Apply them to the facts step by step (consider both sides), and Conclude for each issue. Add a short 'Marks boosters' list." },
  flashcards: { label: "Flashcards", instruction: "TASK — FLASHCARDS: Make 10–20 question-and-answer flashcards from the material. Format each as '**Q:** …' then '**A:** …' (answers short, with the case or section). Mix definitions, elements, case facts → principle, and exceptions." },
  compare: { label: "Compare cases", instruction: "TASK — COMPARE / DISTINGUISH: Compare the cases or doctrines given. Use a Markdown table (facts, issue, decision, ratio, court/year), then explain how they can be reconciled or distinguished and which binds a Nigerian court." },
  statute: { label: "Explain a section", instruction: "TASK — STATUTE EXPLAINER: Explain the statutory or constitutional provision in plain English: what it says (quote it if you are sure of the wording, otherwise say so), its elements, exceptions/limits, leading Nigerian cases interpreting it, and a short exam example." },
  essay: { label: "Essay plan", instruction: "TASK — ESSAY PLAN: Plan an essay answer: thesis, introduction points, 4–6 headed body sections each with the authorities to cite, counter-arguments, and a conclusion. Keep it in outline form the student can expand in the exam." },
  explain: { label: "Explain simply", instruction: "TASK — EXPLAIN SIMPLY: Explain the topic or the uploaded notes/photo step by step in simple language for a law student, with one everyday example, the leading authorities, and a 3-question quick check at the end." },
  marker: { label: "Mark my answer", instruction: "TASK — MARK MY ANSWER: You are a strict but encouraging Nigerian university law lecturer marking an exam script. The student's message (or attached photo of a handwritten script) contains the question and their answer; it may also include marking points. Respond with: 1) **Score: X / Y** — use the marks stated in the question, otherwise mark out of 20 — and the grade band (A–F); 2) **What you did well**; 3) **What was missing or wrong** — issues not spotted, rules misstated, and the cases and statutes that should have been cited; 4) **Structure and technique** (IRAC for problem questions, argument flow for essays, use of authority, time management); 5) **Model answer outline** the student can learn from; 6) **Three specific tips** for the next attempt. Be fair and specific. If no answer is given, say so and ask for it instead of inventing one." },
  mock: { label: "Mock exam", instruction: "TASK — MOCK EXAM (JSON)." },
  library: { label: "Course library", instruction: "TASK — COURSE LIBRARY ANSWER: Answer mainly from the FIRE COUNSEL LIBRARY passages supplied, citing each point as [Library: title, p. N]. If the library does not cover something, say so clearly before adding general knowledge." }
};

const MOCK_SETTER = `You set timed mock examinations for Nigerian law students. Use the student's notes, topic or uploaded pages (and any FIRE COUNSEL LIBRARY passages supplied) to set fair, exam-standard questions. Respond with JSON only:
{"title":"short exam title","instructions":"one or two lines of rubric","questions":[
 {"type":"mcq","question":"...","options":["...","...","...","..."],"answer":0,"explanation":"why this is right, citing the case or section","marks":1},
 {"type":"essay","question":"essay or problem question (with facts for problem questions)","marks":10,"guide":"marking points: issues, rules and authorities a strong answer must cover"}
]}
Rules: "answer" is the 0-based index of the single correct option; give exactly 4 options for MCQs, with plausible distractors; do not repeat questions; never invent case names or citations — use only well-known authorities you are sure of.`;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MATERIAL_ACCESS = materialAccessSql("m", "account");
const escapeLike = (value) => String(value || "").replace(/[\\%_]/g, "\\$&");

function parseStrictNumber(value) {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed || !/^-?\d+(?:\.\d+)?$/.test(trimmed)) return null;
    const parsed = Number(trimmed);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function parseStrictInt(value) {
  const num = parseStrictNumber(value);
  return num != null && Number.isInteger(num) ? num : null;
}

const clampInt = (value, min, max, fallback) => {
  const num = parseStrictNumber(value);
  return num != null ? Math.min(Math.max(Math.round(num), min), max) : fallback;
};

/** Validates an AI-made mock exam so the page can always render it safely. */
export function normalizeQuiz(raw, { type = "mcq", minutes = null, count = 10 } = {}) {
  if (!raw || !Array.isArray(raw.questions)) return null;
  const text = (value, max) => String(value ?? "").replace(/\s+/g, " ").trim().slice(0, max);
  const questions = [];
  for (const item of raw.questions.slice(0, 30)) {
    const question = text(item?.question, 3000);
    if (!question) continue;
    const options = Array.isArray(item?.options) ? item.options.map((o) => text(o, 500)).filter(Boolean).slice(0, 6) : [];
    const parsedAnswer = parseStrictInt(item?.answer);
    const answer = parsedAnswer != null ? parsedAnswer : -1;
    if (item?.type !== "essay" && options.length >= 2 && answer >= 0 && answer < options.length) {
      questions.push({ type: "mcq", question, options, answer, explanation: text(item.explanation, 1500), marks: clampInt(item.marks, 1, 10, 1) });
    } else if (item?.type === "essay" || type !== "mcq") {
      questions.push({ type: "essay", question, marks: clampInt(item?.marks, 1, 50, 10), guide: text(item?.guide, 3000) });
    }
  }
  if (!questions.length) return null;
  const limited = questions.slice(0, Math.max(count, 1));
  const essays = limited.filter((q) => q.type === "essay").length;
  const suggested = Math.round((limited.length - essays) * 1.5) + essays * 20;
  return {
    title: text(raw.title, 160) || "Mock exam",
    instructions: text(raw.instructions, 600) || "Answer all questions.",
    minutes: clampInt(minutes ?? suggested, 2, 180, 15),
    total_marks: limited.reduce((sum, q) => sum + q.marks, 0),
    questions: limited
  };
}

function quizMarkdown(quiz) {
  const letters = "ABCDEF";
  const body = quiz.questions.map((q, i) => q.type === "mcq"
    ? `**${i + 1}.** ${q.question} *(${q.marks} mark${q.marks === 1 ? "" : "s"})*\n\n${q.options.map((o, j) => `- ${letters[j]}. ${o}`).join("\n")}`
    : `**${i + 1}.** ${q.question} *(${q.marks} marks)*`).join("\n\n");
  const key = quiz.questions.map((q, i) => q.type === "mcq"
    ? `${i + 1}. **${letters[q.answer]}** — ${q.explanation || ""}`
    : `${i + 1}. Marking points: ${q.guide || "—"}`).join("\n");
  return `## ${quiz.title}\n\n> ⏱ Time allowed: **${quiz.minutes} minutes** · Total: **${quiz.total_marks} marks**. ${quiz.instructions}\n\nOpen the **Exam Hall** to sit it with a countdown.\n\n${body}\n\n---\n\n### Answer key\n\n${key}`;
}

const MAX_CASES = (env) => Math.min(Math.max(Number(env.AI_MAX_CASES_PER_RUN) || 5, 1), 12);
const truncate = (value, max) => (String(value || "").length > max ? `${String(value).slice(0, max)}…` : String(value || ""));

const STATUS_LABEL = {
  verified: "CHECKED — page opens and mentions the case/topic",
  reachable: "page opens; case name not confirmed on the page",
  restricted: "site blocks automated checks; open manually to confirm"
};

function sourceBlock(sources) {
  const usable = sources.filter((source) => source.status !== "broken");
  if (!usable.length) return "No checked web sources are available for this answer. Do not include any URL; state that verification links could not be obtained.";
  return usable.map((source, index) => `[${index + 1}] ${source.title || "Untitled"} — ${source.url} (${STATUS_LABEL[source.status] || source.status})`).join("\n");
}

function lengthNote(result) {
  return result.truncated ? "\n\n> ⚠ This answer reached the maximum length. Send **continue** in this conversation to get the rest." : "";
}

const STOP_WORDS = new Set("about above after again against also among another because been before being below between both cannot could does doing down during each explain from further have having here hers herself himself into itself just more most myself near once only other ought ourselves over same should some such than that their theirs them themselves then there these they this those through under until upon very what when where which while whom whose with within without would your yours yourself discuss answer question please tell give write case cases make note notes".split(" "));

/** Distinct, safe search words for Postgres to_tsquery (letters/digits only). */
export function librarySearchTerms(query, max = 12) {
  const words = String(query || "").toLowerCase().normalize("NFKD").replace(/[^a-z0-9\s]/g, " ").split(/\s+/);
  const out = [];
  for (const word of words) {
    if (word.length < 4 || STOP_WORDS.has(word) || /^\d+$/.test(word) && word.length !== 4 || out.includes(word)) continue;
    out.push(word);
    if (out.length >= max) break;
  }
  return out;
}

/** Exact phrases worth searching on their own: case names, sections, quotes. */
export function libraryPhrases(query, max = 4) {
  const textValue = String(query || "");
  const phrases = [];
  const add = (value) => {
    const phrase = value.replace(/[^A-Za-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
    if (phrase.split(" ").length >= 2 && phrase.length <= 120 && !phrases.includes(phrase)) phrases.push(phrase);
  };
  const name = "[A-Z][A-Za-z.&'’-]+(?:\\s+(?:[A-Z][A-Za-z.&'’-]+|of|and|&|for))*";
  const filler = /^(explain|discuss|what|whats|analyse|analyze|examine|compare|describe|consider|summarise|summarize|in|the|see|under|per|case|cases|and|of|for|&)$/i;
  for (const match of textValue.matchAll(new RegExp(`(${name})\\s+v\\.?\\s+(${name})`, "g"))) {
    const left = match[1].split(/\s+/).filter((word) => !filler.test(word)).slice(-3);
    const right = match[2].split(/\s+/).filter((word) => !filler.test(word)).slice(0, 3);
    if (left.length && right.length) add(`${left.join(" ")} ${right.join(" ")}`);
  }
  for (const match of textValue.matchAll(/\b(?:section|sections|s\.|article|art\.)\s*(\d+[A-Za-z]?)(?:\s+of\s+the\s+([A-Za-z0-9 ]{3,60}?))?(?=[,.;:)]|$|\s{2})/gi)) add(`section ${match[1]}${match[2] ? ` ${match[2]}` : ""}`);
  for (const match of textValue.matchAll(/["“]([^"”]{6,100})["”]/g)) add(match[1]);
  return phrases.slice(0, max);
}

const LEGAL_EVIDENCE_FILLER = new Set("current latest recent recentness law legal rule rules principle principles explain explainable discuss describe define summarize summarise analyze analyse tell me what which when where who how why case cases authority authorities nigeria nigerian please about from into under during there their have with should could would does did this that these those and the for are was were been being can not good still status treatment later source sources relevant position".split(" "));

function legalEvidenceQuery(query) {
  // Exact case names, sections and quoted legal phrases are safer retrieval
  // keys than generic question wording. For a doctrinal question, use the
  // remaining substantive words after removing instruction/freshness terms.
  const phrases = libraryPhrases(query, 4);
  const phraseTerms = phrases.flatMap((phrase) => phrase.toLowerCase().match(/[a-z0-9]+/g) || []).filter((term) => term.length >= 2);
  const topicTerms = librarySearchTerms(query, 12).filter((term) => !LEGAL_EVIDENCE_FILLER.has(term));
  const terms = [...new Set(phraseTerms.length ? phraseTerms : topicTerms)].slice(0, 6);
  const section = String(query || "").match(/\b(?:sections?|ss?\.|articles?|arts?\.)\s*(\d+[a-z]?)\b/i)?.[1] || null;
  return { terms, tsQuery: terms.map((term) => `${term}:*`).join(" & "), section };
}

/** Runs fn over items with at most `limit` running at the same time. */
async function mapLimit(items, limit, fn) {
  const results = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(Math.max(limit, 1), items.length) }, async () => {
    while (next < items.length) {
      const index = next++;
      results[index] = await fn(items[index], index);
    }
  }));
  return results;
}

// Optional, explicitly labelled short-lived research reuse. Fresh online
// retrieval is the default; failures and attachment requests are never cached.
const RESEARCH_CACHE = new Map();
export function clearResearchCache() { RESEARCH_CACHE.clear(); }

export function createStudio({ db, env = process.env, generate = defaultGenerate, verify = defaultVerify, fetchImpl, signal = undefined, researchCache = generate === defaultGenerate, researchCacheScope = null, researchStudentUid = null, loadInstructions = defaultLoadInstructions } = {}) {
  // The owner's background instructions (Admin Studio → AI instructions).
  // A database problem must never stop an answer: fall back to built-in rules.
  async function instructions() {
    try { return await loadInstructions(db); } catch { return {}; }
  }
  function background(saved, text, routing) {
    return backgroundInstructions(saved, { intents: routing.intents, text });
  }
  const gen = (request) => generate(request, { env, fetchImpl, ...(signal ? { signal } : {}) });
  const cacheMs = clampInt(env.AI_RESEARCH_CACHE_MINUTES, 0, 24 * 60, 0) * 60_000;
  const researchParallel = clampInt(env.AI_RESEARCH_PARALLEL, 1, 6, 3);

  async function research(query, attachments = [], { timeoutMs, searchQuery } = {}) {
    try {
      const guidance = researchGuidance(await instructions());
      // Cache only explicitly opted-in, account-scoped requests. Hash the key
      // so large prompts/guidance strings are not retained in memory as Map keys.
      const key = researchCache && cacheMs && researchCacheScope && !attachments.length
        ? createHash("sha256").update(JSON.stringify([researchCacheScope, query, searchQuery, guidance, env.WEB_SEARCH_PROVIDER_ORDER || ""])).digest("hex") : null;
      const hit = key ? RESEARCH_CACHE.get(key) : null;
      if (hit && hit.until > Date.now()) return { ...hit.value, cached: true };
      const result = await gen({ search: true, searchQuery, system: guidance ? `${RESEARCHER}\n\n${guidance}` : RESEARCHER, messages: [{ role: "user", text: query, attachments }], maxTokens: 6000, temperature: 0.2, timeoutMs });
      if (!result.sources?.length) throw new AiError(404, "Online search returned no source URLs. No web-verified answer can be produced.", "SEARCH_NO_RESULTS");
      const value = { ok: true, notes: result.text, sources: result.sources, queries: result.searchQueries || [], model: result.model,
        provider: result.searchProvider || result.provider, searchedAt: result.searchedAt || new Date().toISOString(), cached: false };
      if (key) {
        if (RESEARCH_CACHE.size >= 300) RESEARCH_CACHE.delete(RESEARCH_CACHE.keys().next().value);
        RESEARCH_CACHE.set(key, { until: Date.now() + cacheMs, value });
      }
      return value;
    } catch (error) {
      return { ok: false, notes: "", sources: [], queries: [], error: error instanceof AiError ? error.message : "Online search is temporarily unavailable.", code: error?.code || "SEARCH_UNAVAILABLE", status: error instanceof AiError ? error.status : 503 };
    }
  }

  function requireResearch(result) {
    if (!result?.ok) throw new AiError(result?.status || 503, `Online search failed: ${result?.error || "no sources were returned"} No unsourced answer was generated. Try again, or explicitly turn off web search for a non-web answer.`, result?.code || "SEARCH_UNAVAILABLE", { retryable: true });
  }

  function searchMeta(results) {
    const requested = results.filter(Boolean);
    const successful = requested.filter((result) => result.ok);
    const providers = [...new Set(successful.map((result) => result.provider).filter(Boolean))];
    return { web_search: successful.length > 0, search_providers: providers,
      search_cached: successful.length > 0 && successful.every((result) => result.cached),
      search_cache_partial: successful.some((result) => result.cached) && successful.some((result) => !result.cached),
      search_partial: successful.length > 0 && successful.length < requested.length,
      searched_at: successful.map((result) => result.searchedAt).sort()[0] || null,
      search_queries: [...new Set(successful.flatMap((result) => result.queries))].slice(0, 30) };
  }

  async function finalSources(answerText, checked, terms) {
    const known = new Set(checked.map((source) => source.url));
    const extra = extractUrls(answerText).filter((url) => !known.has(url)).map((url) => ({ url, origin: "answer" }));
    const checkedExtra = extra.length ? await verify(extra, { terms, limit: 15 }) : [];
    // Only sources actually cited in the answer, plus all checked research sources.
    return [...checked, ...checkedExtra];
  }

  async function findCases(query) {
    const term = termsFrom(query)[0];
    if (!term) return [];
    try {
      const result = await db.query(
        `SELECT * FROM legal_cases
          WHERE verification_status = 'verified'
            AND (case_name ILIKE $1 ESCAPE '\\' OR citation ILIKE $1 ESCAPE '\\')
          ORDER BY (case_name ILIKE $2 ESCAPE '\\') DESC, case_name LIMIT 3`,
        [`%${escapeLike(term)}%`, `%${escapeLike(String(query || "").slice(0, 200))}%`]);
      return result.rows;
    } catch {
      return [];
    }
  }

  function defaultJurisdiction(row) {
    const jurisdiction = String(row?.jurisdiction || "Nigeria").trim().toLowerCase();
    return !jurisdiction || jurisdiction === "all" || jurisdiction === "federal" || jurisdiction.includes("nigeria");
  }

  async function chatLegalEvidence(query) {
    const search = legalEvidenceQuery(query);
    if (!search.tsQuery) return { cases: [], statutes: [] };
    const uid = typeof researchStudentUid === "string" ? researchStudentUid : null;
    const patterns = search.terms.map((term) => `%${escapeLike(term)}%`);
    const caseSearch = async () => {
      const fullTextSql = `
        WITH q AS (SELECT to_tsquery('english', $1) AS term)
        SELECT case_record.*
          FROM legal_cases case_record
          CROSS JOIN q
          LEFT JOIN app_users account ON account.firebase_uid = $2 AND account.account_status = 'active'
         WHERE case_record.verification_status = 'verified'
           AND fc_case_search_doc_short(case_record.case_name, case_record.citation,
                 case_record.material_facts, case_record.legal_issues, case_record.ratio_decidendi) @@ q.term
           AND (case_record.source_material_id IS NULL OR EXISTS (
             SELECT 1 FROM materials m WHERE m.id = case_record.source_material_id AND ${MATERIAL_ACCESS}
           ))
         ORDER BY ts_rank_cd(fc_case_search_doc_short(case_record.case_name, case_record.citation,
                   case_record.material_facts, case_record.legal_issues, case_record.ratio_decidendi), q.term) DESC
         LIMIT 8`;
      try {
        return (await db.query(fullTextSql, [search.tsQuery, uid])).rows.filter(defaultJurisdiction);
      } catch {
        // Older/test schemas may not have the migration-010 search function.
        // The fallback searches only known case columns and remains parameterized.
        try {
          return (await db.query(
            `SELECT case_record.* FROM legal_cases case_record
              LEFT JOIN app_users account ON account.firebase_uid = $2 AND account.account_status = 'active'
             WHERE case_record.verification_status = 'verified'
               AND (case_record.case_name ILIKE ANY($1::text[])
                 OR case_record.citation ILIKE ANY($1::text[])
                 OR case_record.ratio_decidendi ILIKE ANY($1::text[]))
               AND (case_record.source_material_id IS NULL OR EXISTS (
                 SELECT 1 FROM materials m WHERE m.id = case_record.source_material_id AND ${MATERIAL_ACCESS}
               ))
             ORDER BY case_record.case_name LIMIT 8`, [patterns, uid])).rows.filter(defaultJurisdiction);
        } catch { return []; }
      }
    };
    const statuteSearch = async () => {
      const sectionPattern = search.section ? `%${escapeLike(search.section)}%` : null;
      try {
        return (await db.query(
          `WITH q AS (SELECT to_tsquery('english', $1) AS term)
           SELECT statute.id AS statute_id, statute.title, statute.short_title, statute.jurisdiction,
                  statute.statute_number, statute.year,
                  to_jsonb(statute)->>'commencement_date' AS commencement_date,
                  to_jsonb(statute)->>'amendment_status' AS amendment_status,
                  to_jsonb(statute)->>'effective_from' AS effective_from,
                  to_jsonb(statute)->>'effective_to' AS effective_to,
                  statute.source_url, statute.verification_status, section.section_number,
                  section.heading, section.full_text, section.simplified_explanation,
                  section.legal_effect, section.amendment_note
             FROM statutes statute
             JOIN statute_sections section ON section.statute_id = statute.id
             CROSS JOIN q
             LEFT JOIN app_users account ON account.firebase_uid = $2 AND account.account_status = 'active'
            WHERE statute.verification_status = 'verified'
              AND (to_tsvector('english', concat_ws(' ', statute.title, statute.short_title,
                    statute.statute_number, section.section_number, section.heading, section.full_text,
                    section.simplified_explanation, section.legal_effect, section.amendment_note)) @@ q.term
                   OR ($3::text IS NOT NULL AND section.section_number ILIKE $3))
              AND (statute.source_material_id IS NULL OR EXISTS (
                SELECT 1 FROM materials m WHERE m.id = statute.source_material_id AND ${MATERIAL_ACCESS}
              ))
            ORDER BY ts_rank_cd(to_tsvector('english', concat_ws(' ', statute.title,
                    statute.short_title, statute.statute_number, section.section_number, section.heading,
                    section.full_text, section.simplified_explanation, section.legal_effect,
                    section.amendment_note)), q.term) DESC
            LIMIT 8`, [search.tsQuery, uid, sectionPattern])).rows.filter(defaultJurisdiction);
      } catch { return []; }
    };
    const [cases, statutes] = await Promise.all([caseSearch(), statuteSearch()]);
    return { cases, statutes };
  }

  function caseRecordText(row) {
    const skip = new Set(["id", "created_at", "updated_at", "created_by", "updated_by", "verified_by", "verified_at", "uploaded_by", "reviewed_by", "source_material_id", "internal_notes"]);
    return Object.entries(row).filter(([key, value]) => !skip.has(key) && value != null && value !== "")
      .map(([key, value]) => `- ${key}: ${truncate(value, 4000)}`).join("\n");
  }

  function chatAuthorityBlock({ cases = [], statutes = [] } = {}) {
    const caseNotes = cases.filter((row) => row.verification_status === "verified").slice(0, 4).map((row) => {
      const status = row.legal_status || "not_assessed";
      const fields = [
        `#### ${[row.case_name, row.citation].filter(Boolean).join(" — ") || "Verified case record"}`,
        `- Record verification: verified; legal status: ${status}. This status is an editorial assessment, not a live web check.`,
        row.court ? `- Court: ${truncate(row.court, 200)}` : "",
        row.year ? `- Year: ${row.year}` : "",
        row.material_facts ? `- Material facts: ${truncate(row.material_facts, 1_200)}` : "",
        row.legal_issues ? `- Issues: ${truncate(row.legal_issues, 1_000)}` : "",
        row.decision ? `- Decision: ${truncate(row.decision, 1_200)}` : "",
        row.ratio_decidendi ? `- Ratio: ${truncate(row.ratio_decidendi, 1_400)}` : "",
        row.obiter_dicta ? `- Obiter: ${truncate(row.obiter_dicta, 800)}` : ""
      ].filter(Boolean);
      return fields.join("\n");
    });
    const statuteNotes = statutes.filter((row) => row.verification_status === "verified").slice(0, 4).map((row) => [
      `#### ${[row.title, row.section_number ? `section ${row.section_number}` : ""].filter(Boolean).join(" — ") || "Verified statute record"}`,
      `- Record verification: verified; jurisdiction: ${row.jurisdiction || "not specified"}; year: ${row.year || "not specified"}.`,
      row.commencement_date ? `- Commencement date: ${row.commencement_date}.` : "",
      row.effective_from ? `- Effective from: ${row.effective_from}.` : "",
      row.effective_to ? `- Effective to: ${row.effective_to}.` : "",
      row.amendment_status ? `- Amendment status in the record: ${truncate(row.amendment_status, 500)}.` : "- Amendment status is not recorded.",
      row.heading ? `- Heading: ${truncate(row.heading, 300)}` : "",
      row.full_text ? `- Text: ${truncate(row.full_text, 2_400)}` : "",
      row.simplified_explanation ? `- Explanation: ${truncate(row.simplified_explanation, 1_000)}` : "",
      row.legal_effect ? `- Legal effect: ${truncate(row.legal_effect, 800)}` : "",
      row.amendment_note ? `- Amendment note: ${truncate(row.amendment_note, 500)}` : ""
    ].filter(Boolean).join("\n"));
    if (!caseNotes.length && !statuteNotes.length) return "";
    return [
      "VERIFIED FIRE COUNSEL LEGAL AUTHORITY RECORDS (curated Neon records, not web search results):",
      "Use only the case/statute details shown here. A case's legal_status is a separate editor assessment; if it is unverified, uncertain or absent, do not describe it as good law. Do not claim a current online check unless live web research notes are also supplied.",
      ...caseNotes,
      ...statuteNotes
    ].join("\n\n");
  }

  async function listCourses() {
    try {
      const loadCourses = async () => {
        try {
          return await db.query(`SELECT c.id, c.course_code, c.title, c.academic_level, c.semester, u.short_name, u.name AS university
                    FROM courses c LEFT JOIN universities u ON u.id = c.university_id
                   WHERE c.is_published = true AND (u.id IS NULL OR COALESCE(u.is_active, TRUE))
                   ORDER BY c.title LIMIT 300`);
        } catch (err) {
          if (err?.code !== "42703") throw err;
          return db.query(`SELECT c.id, c.course_code, c.title, c.academic_level, c.semester, u.short_name, u.name AS university
                    FROM courses c LEFT JOIN universities u ON u.id = c.university_id
                   WHERE c.is_published = true
                   ORDER BY c.title LIMIT 300`);
        }
      };
      const [courses, topics] = await Promise.all([
        loadCourses(),
        db.query("SELECT course_id, string_agg(title, '; ' ORDER BY topic_order) AS topics FROM course_topics WHERE COALESCE(is_published, false) = true GROUP BY course_id")
      ]);
      const topicMap = new Map(topics.rows.map((row) => [row.course_id, row.topics]));
      return courses.rows.map((row) => ({ ...row, topics: truncate(topicMap.get(row.id), 400) }));
    } catch {
      return [];
    }
  }

  async function pastQuestions(courseId, limit = 30) {
    const result = await db.query(
      `SELECT examination_year, semester, question_number, question_text, marks, examination_duration_minutes
         FROM past_questions
        WHERE course_id = $1 AND verification_status = 'verified'
          AND COALESCE(provenance, 'verified_past_question') IN ('verified_past_question', 'lecturer_created')
        ORDER BY examination_year DESC NULLS LAST, semester, question_number LIMIT $2`, [courseId, limit]);
    return result.rows;
  }

  function formatProfile(questions) {
    if (!questions.length) return null;
    const papers = new Map();
    for (const question of questions) {
      const key = `${question.examination_year || "Unknown year"} ${question.semester || ""}`.trim();
      if (!papers.has(key)) papers.set(key, []);
      papers.get(key).push(question);
    }
    const marks = [...new Set(questions.map((q) => q.marks).filter((m) => m != null).map(Number))];
    const durations = [...new Set(questions.map((q) => q.examination_duration_minutes).filter(Boolean))];
    const perPaper = [...papers.values()].map((list) => list.length);
    return {
      papers: papers.size,
      questionsPerPaper: perPaper.length ? Math.round(perPaper.reduce((a, b) => a + b, 0) / perPaper.length) : null,
      marks, durations, years: [...papers.keys()],
      text: [...papers.entries()].map(([paper, list]) => `### Paper: ${paper}\n${list.map((q) => `Question ${q.question_number || "?"}${q.marks != null ? ` (${q.marks} marks)` : ""}${q.examination_duration_minutes ? ` [${q.examination_duration_minutes} min paper]` : ""}:\n${truncate(q.question_text, 2500)}`).join("\n\n")}`).join("\n\n")
    };
  }

  // ---------------- uploaded library (Neon material_chunks) ----------------

  const TYPE_LABEL = { lecture_note: "lecture note", textbook: "textbook", handout: "handout", case_material: "judgment / case material", statute: "statute", past_question: "past paper", marking_scheme: "marking scheme", course_outline: "course outline", model_answer: "model answer", other: "material" };
  let librarySearchAttempted = false;
  let librarySearchUnavailable = false;
  const librarySearchStatus = () => !librarySearchAttempted ? "not_searched" : librarySearchUnavailable ? "unavailable" : "searched";

  async function librarySearch(fn, value, courseId, limit, boost) {
    librarySearchAttempted = true;
    // Normalize non-UUID selectors such as "auto" to null so Postgres $2::uuid never fails with 22P02.
    const safeCourseId = typeof courseId === "string" && UUID_RE.test(courseId) ? courseId : null;
    try {
      const result = await db.query(
        `SELECT m.id AS material_id, m.title, m.material_type, chunk.page_number, chunk.content,
                ts_rank_cd(to_tsvector('english', chunk.content), q.query) + CASE WHEN $2::uuid IS NOT NULL AND m.course_id = $2::uuid THEN 0.5 ELSE 0 END + $4::float AS score
           FROM material_chunks chunk
           JOIN materials m ON m.id = chunk.material_id
           CROSS JOIN (SELECT ${fn === "plainto_tsquery" ? "plainto_tsquery" : "to_tsquery"}('english', $1) AS query) q
          WHERE m.approval_status = 'approved'
            AND m.publication_status = 'published'
            AND m.access_scope IN ('platform', 'institution')
            AND COALESCE(m.source_category, '') <> 'student_upload'
            AND to_tsvector('english', chunk.content) @@ q.query
            AND chunk.version_id = (SELECT v.id FROM material_versions v WHERE v.material_id = m.id ORDER BY v.version_number DESC LIMIT 1)
          ORDER BY score DESC LIMIT $3`,
        [value, safeCourseId, limit, boost]);
      return result.rows;
    } catch {
      librarySearchUnavailable = true;
      return [];
    }
  }

  // The library is searched several ways at once: all keywords (broad) plus
  // each exact case name / section / quoted phrase (precise, ranked higher).
  async function libraryExcerpts(query, { courseId = null, limit = 6, maxChars = 14_000 } = {}) {
    const terms = librarySearchTerms(query);
    const phrases = libraryPhrases(query);
    if (!terms.length && !phrases.length) return [];
    const runs = [];
    if (terms.length) runs.push(librarySearch("to_tsquery", terms.join(" | "), courseId, limit, 0));
    for (const phrase of phrases) runs.push(librarySearch("plainto_tsquery", phrase, courseId, Math.min(limit, 4), 1));
    const merged = new Map();
    for (const row of (await Promise.all(runs)).flat()) {
      const key = `${row.material_id}|${row.page_number}|${String(row.content).slice(0, 120)}`;
      const previous = merged.get(key);
      if (!previous || Number(row.score) > Number(previous.score)) merged.set(key, row);
    }
    const picked = [];
    let used = 0;
    for (const row of [...merged.values()].sort((a, b) => Number(b.score) - Number(a.score)).slice(0, limit)) {
      const text = truncate(row.content, Math.max(0, Math.min(3_600, maxChars - used)));
      if (!text) break;
      used += text.length;
      picked.push({ ...row, content: text });
    }
    return picked;
  }

  async function materialText(materialId, maxChars = 12_000) {
    if (!materialId || !UUID_RE.test(String(materialId))) return "";
    try {
      const result = await db.query(
        `SELECT chunk.page_number, chunk.content
           FROM material_chunks chunk
           JOIN materials m ON m.id = chunk.material_id
          WHERE chunk.material_id = $1
            AND m.approval_status = 'approved'
            AND m.publication_status = 'published'
            AND m.access_scope IN ('platform', 'institution')
            AND COALESCE(m.source_category, '') <> 'student_upload'
            AND chunk.version_id = (SELECT v.id FROM material_versions v WHERE v.material_id = $1 ORDER BY v.version_number DESC LIMIT 1)
          ORDER BY chunk.chunk_number LIMIT 8`, [materialId]);
      return truncate(result.rows.map((row) => `${row.page_number ? `[p. ${row.page_number}] ` : ""}${row.content}`).join("\n\n"), maxChars);
    } catch {
      return "";
    }
  }

  function libraryCite(row) {
    return `[Library: ${row.title}${row.page_number ? `, p. ${row.page_number}` : ""}]`;
  }

  function libraryBlock(excerpts) {
    if (!excerpts.length) return "";
    return `FIRE COUNSEL LIBRARY (course materials uploaded by the administrators). Use these where relevant and cite them as [Library: title, p. N]:\n${excerpts.map((row) => `#### ${libraryCite(row)} (${TYPE_LABEL[row.material_type] || "material"})\n${row.content}`).join("\n\n")}`;
  }

  function courseLabel(course) {
    return [course.course_code, course.title, course.short_name || course.university].filter(Boolean).join(" · ");
  }

  async function detectCourse(text, attachments, courses) {
    const catalogue = courses.map((c) => `- id=${c.id} | ${courseLabel(c)}${c.academic_level ? ` | level ${c.academic_level}` : ""}${c.semester ? ` | ${c.semester}` : ""}${c.topics ? ` | topics: ${c.topics}` : ""}`).join("\n");
    const result = await gen({ json: true, system: DETECTOR, messages: [{ role: "user", text: `COURSES:\n${catalogue}\n\nMATERIAL / QUESTION:\n${truncate(text, 20000) || "(see attached files)"}`, attachments }], maxTokens: 1024, temperature: 0 });
    const parsed = parseJsonReply(result.text) || {};
    const ids = new Set(courses.map((c) => c.id));
    const confidence = Math.min(Math.max(Number(parsed.confidence) || 0, 0), 1);
    return {
      course_id: ids.has(parsed.course_id) ? parsed.course_id : null,
      confidence,
      reason: truncate(parsed.reason, 300),
      alternatives: (Array.isArray(parsed.alternatives) ? parsed.alternatives : []).filter((id) => ids.has(id)).slice(0, 3)
    };
  }

  // ---------------- modes ----------------

  // Chat must feel quick, but not so quick that a healthy answer is killed.
  // Research and the writer get independent budgets, both inside the 120–180 s
  // window recommended for a mobile connection to a free AI engine. The writer
  // budget is the one to raise if students still see timeouts:
  // AI_CHAT_WRITER_TIMEOUT_MS (or AI_RESPONSE_TIMEOUT_MS) on the API service.
  const CHAT_RESEARCH_MS = Math.min(Math.max(Number(env.AI_CHAT_RESEARCH_TIMEOUT_MS) || 75_000, 10_000), 240_000);
  const CHAT_WRITER_MS = Math.min(Math.max(Number(env.AI_CHAT_WRITER_TIMEOUT_MS) || Number(env.AI_RESPONSE_TIMEOUT_MS) || 180_000, 10_000), 300_000);

  async function mockExam({ text, attachments = [], options = {}, onProgress = () => {} }) {
    const quiz = options.quiz || {};
    const count = clampInt(quiz.count, 1, 30, 10);
    const type = ["mcq", "essay", "mixed"].includes(quiz.type) ? quiz.type : "mcq";
    onProgress("library");
    const library = await libraryExcerpts(text || attachments.map((a) => a.name).join(" "), { courseId: options.courseId || null, limit: 4, maxChars: 8_000 });
    const brief = [
      `SET A MOCK EXAM: ${count} question(s); type: ${type === "mcq" ? "multiple-choice only" : type === "essay" ? "essay and problem questions only" : "a mix of multiple-choice and essay/problem questions"}.`,
      `TOPIC / STUDENT MATERIAL:\n${truncate(text, 40000) || "(see the attached files)"}`,
      library.length ? libraryBlock(library) : ""
    ].filter(Boolean).join("\n\n");
    onProgress("writing");
    const saved = await instructions();
    const mockBackground = backgroundInstructions(saved, { intents: ["exam_generation"], text, json: true });
    const answer = await gen({ json: true, system: mockBackground ? `${mockBackground}\n\nOUTPUT FOR THIS FEATURE (JSON only, exactly this shape — put any practice-question label inside the "instructions" field, not in each question):\n${MOCK_SETTER}` : MOCK_SETTER, messages: [{ role: "user", text: brief, attachments }], maxTokens: 12000, temperature: 0.5, timeoutMs: CHAT_WRITER_MS });
    const parsed = normalizeQuiz(parseJsonReply(answer.text), { type, count, minutes: quiz.minutes ?? null });
    if (!parsed) throw new AiError(502, "Fire Counsel AI could not build the mock exam this time. Please send it again — this was not counted.", "QUIZ_FAILED");
    return {
      content: quizMarkdown(parsed),
      sources: [],
      provider: answer.provider, model: answer.model,
      meta: { task: "mock", quiz: parsed, library_passages: library.length, library_search: librarySearchStatus(), fallback: Boolean(answer.fallback), writer_attempts: answer.attempts || [], ...evidenceMeta(library, JSON.stringify(parsed)) }
    };
  }

  async function chat({ history = [], text, attachments = [], options = {}, onProgress = () => {}, onPartial }) {
    if (options.task === "mock") return mockExam({ text, attachments, options, onProgress });
    const [custom, saved] = await Promise.all([loadPrompt(db, "chat"), instructions()]);
    const task = CHAT_TASKS[options.task] || null;
    const routing = detectIntents(text, { task: options.task, mode: "chat", attachments });
    let researchResult = null;
    let checked = [];
    const terms = termsFrom(text);
    const researchSubject = text || attachments.map((attachment) => attachment.name).join(" ");
    onProgress("library");
    const libraryPromise = libraryExcerpts(researchSubject, { courseId: options.courseId || null });
    // Search the verified legal catalog as well as the student-visible library.
    // Web retrieval starts as soon as this evidence check completes, while the
    // longer course-material search is still allowed to run in parallel.
    const legalEvidence = await chatLegalEvidence(researchSubject);
    const researchPlan = planOnlineResearch(researchSubject, legalEvidence, { allowed: options.webSearch !== false });
    let webResultPromise = Promise.resolve(null);
    if (researchPlan.shouldSearch) {
      onProgress("searching");
      const freshnessHint = researchPlan.freshnessRequested
        ? " Prioritise current validity, amendments and later treatment; verify against primary sources."
        : "";
      const query = `Student question${task ? ` (${task.label})` : ""}: ${text}${freshnessHint}`;
      const freshnessQuery = researchPlan.freshnessRequested
        ? ` current law latest amendments later treatment ${new Date().getUTCFullYear()}`
        : "";
      webResultPromise = research(query, attachments, {
        timeoutMs: CHAT_RESEARCH_MS,
        searchQuery: `${truncate(researchSubject, 300)} Nigeria law${freshnessQuery}`
      });
    }
    const [library, webResult] = await Promise.all([libraryPromise, webResultPromise]);
    if (researchPlan.shouldSearch) requireResearch(webResult);
    if (webResult) {
      researchResult = webResult;
      if (researchResult.ok && researchResult.sources.length) {
        onProgress("checking", `${researchResult.sources.length} sources`);
        checked = await verify(researchResult.sources, { terms, limit: 12 });
      }
    }
    const webContext = researchResult?.ok
      ? `WEB RESEARCH EXCERPTS (${researchResult.provider || "search provider"}${researchResult.cached ? "; reused, originally retrieved " + researchResult.searchedAt : "; retrieved " + researchResult.searchedAt}):\n${truncate(researchResult.notes, 20000)}\n\nCHECKED SOURCES (cite only these, as Markdown links):\n${sourceBlock(checked)}`
      : "";
    const decisionContext = researchPlan.reason === "verified_evidence_sufficient"
      ? `LIVE RESEARCH DECISION: No web search was run because ${researchPlan.evidence.total} verified legal authority records were found. This is not a fresh internet check; do not claim that current law or later treatment was independently checked.`
      : researchPlan.reason === "disabled"
        ? "LIVE RESEARCH DECISION: The student turned web search off. Do not claim online verification; if the question asks about current status, amendments or later treatment, say that it was not checked live."
        : "";
    const authorityContext = chatAuthorityBlock(legalEvidence);
    const libraryContext = library.length ? libraryBlock(library) : "";
    const context = [authorityContext, libraryContext, webContext, decisionContext].filter(Boolean).join("\n\n---\n\n");
    const userText = `${text || "(see the attached files)"}${context ? `\n\n---\n${context}` : ""}`;
    const messages = [...history.slice(-12), { role: "user", text: userText, attachments }];
    onProgress("writing");
    const system = composeSystem("chat", custom, task ? task.instruction : "", background(saved, text, routing));
    const answer = await gen({ system, messages, maxTokens: 8192, timeoutMs: CHAT_WRITER_MS, onText: onPartial });
    onProgress("finishing");
    return {
      content: answer.text + lengthNote(answer),
      sources: await finalSources(answer.text, checked, terms),
      provider: answer.provider, model: answer.model,
      meta: {
        task: task ? options.task : null,
        instructions: Object.keys(saved).length ? routing.intents : [],
        ...searchMeta([researchResult]),
        research_decision: researchPlan.reason,
        research_freshness_requested: researchPlan.freshnessRequested,
        research_evidence: researchPlan.evidence,
        library_passages: library.length,
        library_search: librarySearchStatus(),
        fallback: Boolean(answer.fallback), writer_attempts: answer.attempts || []
      }
    };
  }

  async function caseAnalysis({ history = [], text, attachments = [], options = {}, onProgress = () => {}, onPartial }) {
    const query = String(options.caseQuery || text || "").trim();
    let register = [];
    let subject = "";
    if (attachments.length) {
      onProgress("reading");
      const extraction = await gen({ json: true, system: EXTRACTOR, messages: [{ role: "user", text: `Extract every case and authority from the attached pages.${query ? ` Student note: ${query}` : ""}`, attachments }], maxTokens: 6000, temperature: 0 });
      const parsed = parseJsonReply(extraction.text) || {};
      subject = [parsed.subject, parsed.topic].filter(Boolean).join(" — ");
      register = (Array.isArray(parsed.cases) ? parsed.cases : []).filter((item) => item && typeof item.name === "string" && item.name.trim()).slice(0, 60);
    }
    if (!register.length && query) register = [{ name: query, citation: "", proposition: "" }];
    if (!register.length) throw new AiError(400, "Type a case name or citation, or upload the textbook pages that cite the cases.", "VALIDATION_ERROR");

    const limit = MAX_CASES(env);
    const selected = register.slice(0, limit);
    const remaining = register.slice(limit);
    // Several cases are researched at the same time (database, web, library).
    let finished = 0;
    onProgress("researching_case", selected.length > 1 ? `${Math.min(selected.length, researchParallel)} at the same time` : truncate(selected[0].name, 80));
    const perCase = await mapLimit(selected, researchParallel, async (item) => {
      const [found, r, passages] = await Promise.all([
        findCases(item.name),
        research(`Research this case/authority for a Nigerian law student${subject ? ` (subject: ${subject})` : ""}: ${item.name}${item.citation ? ` — citation as printed: ${item.citation}` : ""}${item.proposition ? `. The textbook cites it for: ${item.proposition}` : ""}.`, [], { searchQuery: `${item.name}${item.citation ? ` ${item.citation}` : ""} case judgment ratio` }),
        libraryExcerpts(item.name, { limit: 3, maxChars: 6_000 })
      ]);
      finished += 1;
      if (selected.length > 1) onProgress("researching_case", `${finished} of ${selected.length} done`);
      return { item, found, research: r, passages };
    });
    const records = [];
    const researched = [];
    const library = [];
    for (const { item, found, research: r, passages } of perCase) {
      records.push(...found.filter((row) => !records.some((existing) => existing.id === row.id)));
      researched.push({ item, research: r });
      for (const row of passages) {
        if (!library.some((existing) => existing.material_id === row.material_id && existing.page_number === row.page_number && existing.content === row.content)) library.push(row);
      }
    }
    if (!researched.some(({ research: result }) => result.ok)) requireResearch(researched[0]?.research);
    const judgments = (await Promise.all(records.filter((r) => r.source_material_id).slice(0, 3)
      .map(async (row) => ({ name: row.case_name, text: await materialText(row.source_material_id, 12_000) })))).filter((j) => j.text);
    const terms = termsFrom(...selected.map((item) => item.name));
    const allSources = researched.flatMap(({ research: r }) => r.sources);
    onProgress("checking", `${allSources.length} sources`);
    const checked = await verify(allSources, { terms, limit: 30 });
    const [custom, saved] = await Promise.all([loadPrompt(db, "case_research"), instructions()]);
    const routing = detectIntents(query, { mode: "case", attachments });
    const brief = [
      `STUDENT REQUEST:\n${query || "Analyse every case and authority in the attached pages."}`,
      subject ? `SUBJECT / TOPIC (from the uploaded material): ${subject}` : "",
      `EXTRACTION REGISTER (${register.length} case(s)/authorities):\n${register.map((item, i) => `${i + 1}. ${item.name}${item.citation ? ` | ${item.citation}` : ""}${item.page ? ` | page ${item.page}` : ""}${item.footnote ? ` | fn ${item.footnote}` : ""}${item.proposition ? ` | cited for: ${item.proposition}` : ""}${item.uncertain ? " | UNCONFIRMED reading" : ""}`).join("\n")}`,
      records.length ? `FIRE COUNSEL DATABASE RECORDS (entered by administrators; respect their verification_status):\n${records.map((row) => `#### ${row.case_name}\n${caseRecordText(row)}`).join("\n\n")}` : "FIRE COUNSEL DATABASE RECORDS: none matched.",
      judgments.length ? `JUDGMENT TEXT FROM THE FIRE COUNSEL LIBRARY (uploaded by administrators; quote it with page numbers as [Library: case name, p. N]):\n${judgments.map((j) => `#### ${j.name}\n${j.text}`).join("\n\n")}` : "",
      library.length ? libraryBlock(library) : "",
      `WEB RESEARCH EXCERPTS PER CASE (provider and original retrieval time recorded below):\n${researched.map(({ item, research: r }) => `#### ${item.name}\n${r.ok ? `Provider: ${r.provider || "search"}; retrieved ${r.searchedAt}${r.cached ? " (reused)" : ""}\n${truncate(r.notes, 12000)}` : `Live web search failed (${r.error}). Mark this case UNVERIFIED and say no web source was obtained in this run.`}`).join("\n\n")}`,
      `CHECKED SOURCE LIST (server opened each link; cite only these):\n${sourceBlock(checked)}`,
      remaining.length ? `NOT PROCESSED IN THIS RUN (daily processing limit of ${limit} cases per run): ${remaining.map((item) => item.name).join("; ")}. Keep them in the register marked "pending — run again" and tell the student to send "continue" to process them.` : ""
    ].filter(Boolean).join("\n\n");
    const messages = [...history.slice(-4), { role: "user", text: brief, attachments }];
    onProgress("writing");
    const answer = await gen({ system: composeSystem("case_research", custom, "", background(saved, query, routing)), messages, maxTokens: 32768, temperature: 0.2, onText: onPartial });
    return {
      content: answer.text + lengthNote(answer),
      sources: await finalSources(answer.text, checked, terms),
      provider: answer.provider, model: answer.model,
      meta: { instructions: Object.keys(saved).length ? routing.intents : [], cases: selected.map((item) => item.name), pending_cases: remaining.map((item) => item.name), database_matches: records.length, library_passages: library.length + judgments.length, library_search: librarySearchStatus(), ...searchMeta(researched.map(({ research: r }) => r)), fallback: Boolean(answer.fallback), writer_attempts: answer.attempts || [] }
    };
  }

  async function notes({ history = [], text, attachments = [], options = {}, onProgress = () => {}, onPartial }) {
    if (!attachments.length && String(text || "").trim().length < 200) {
      throw new AiError(400, "Upload your notes, textbook pages or photos, or paste at least a full paragraph of notes.", "VALIDATION_ERROR");
    }
    const courses = options.courseId ? await listCourses() : [];
    const course = courses.find((c) => c.id === options.courseId) || null;
    const questions = course ? await pastQuestions(course.id, 25) : [];
    let researchResult = null;
    let checked = [];
    const terms = termsFrom(options.topic || text);
    let library = [];
    if (options.allowResearch) {
      onProgress("searching");
      [researchResult, library] = await Promise.all([
        research(`Find authoritative sources for these study notes${options.topic ? ` on ${options.topic}` : ""}: ${truncate(text, 3000)}`, attachments, { searchQuery: `${options.topic || truncate(text, 200)} Nigerian law` }),
        libraryExcerpts(options.topic || text, { courseId: course?.id || null, limit: 6, maxChars: 12_000 })
      ]);
      requireResearch(researchResult);
      checked = await verify(researchResult.sources, { terms, limit: 15 });
    }
    const [custom, saved] = await Promise.all([loadPrompt(db, "exam_note"), instructions()]);
    const routing = detectIntents(options.topic || "", { mode: "notes", attachments });
    const brief = [
      `STUDENT REQUEST: Build exam-ready notes${options.topic ? ` on: ${options.topic}` : ""} from the supplied material.`,
      course ? `COURSE: ${courseLabel(course)}` : "COURSE: not specified (do not invent a course code).",
      `QUESTION BANK REQUESTED: ${options.questionBank ? "YES — include it at the front" : "NO"}`,
      `EXTERNAL RESEARCH AUTHORISED: ${options.allowResearch ? "YES — research notes below; label anything not from the student's material" : "NO — use only the supplied material"}`,
      text ? `STUDENT'S TYPED NOTES / LECTURER MATERIAL:\n${truncate(text, 60000)}` : "",
      questions.length ? `PAST EXAMINATION QUESTIONS SUPPLIED (from the FIRE COUNSEL database for this course):\n${formatProfile(questions).text}` : "PAST EXAMINATION PAPERS: none supplied — say so in that section; do not invent questions.",
      library.length ? libraryBlock(library) : "",
      researchResult?.ok ? `RESEARCH NOTES:\n${truncate(researchResult.notes, 15000)}\n\nCHECKED SOURCES:\n${sourceBlock(checked)}` : ""
    ].filter(Boolean).join("\n\n");
    onProgress("writing");
    const answer = await gen({ system: composeSystem("exam_note", custom, "", background(saved, text, routing)), messages: [...history.slice(-4), { role: "user", text: brief, attachments }], maxTokens: 32768, temperature: 0.2, onText: onPartial });
    return {
      content: answer.text + lengthNote(answer),
      sources: checked.length || extractUrls(answer.text).length ? await finalSources(answer.text, checked, terms) : [],
      provider: answer.provider, model: answer.model,
      meta: { instructions: Object.keys(saved).length ? routing.intents : [], course: course ? { id: course.id, label: courseLabel(course) } : null, past_questions: questions.length, research: Boolean(researchResult?.ok), ...searchMeta([researchResult]), library_passages: library.length, library_search: librarySearchStatus(), fallback: Boolean(answer.fallback), writer_attempts: answer.attempts || [] }
    };
  }

  // "constitutional law" -> "Constitutional Law" for a course label.
  function subjectLabel(subject) {
    return String(subject || "").split(" ").filter(Boolean).map((word) => word.charAt(0).toUpperCase() + word.slice(1)).join(" ").slice(0, 160);
  }

  async function questionSet({ history = [], text, attachments = [], options = {}, onProgress = () => {}, onPartial }) {
    if (!attachments.length && String(text || "").trim().length < 20) {
      throw new AiError(400, "Paste your notes or a sample question, or upload your notes, so the AI knows what to set questions on.", "VALIDATION_ERROR");
    }
    const courses = await listCourses();
    let course = null;
    let detection = null;
    // The routing layer resolves a named subject ("constitutional law …") and
    // passes it here. A named subject is never refused for lack of a catalogue
    // match: it becomes the course label and the paper uses the generic format.
    const subject = typeof options.subject === "string" ? options.subject.replace(/\s+/g, " ").trim().slice(0, 160) : "";
    if (options.courseId && options.courseId !== "auto") {
      course = courses.find((c) => c.id === options.courseId) || null;
      if (!course) throw new AiError(400, "The selected course was not found.", "VALIDATION_ERROR");
    } else if (courses.length && !subject) {
      onProgress("detecting_course");
      detection = await detectCourse(text, attachments, courses);
      course = detection.course_id && detection.confidence >= 0.55 ? courses.find((c) => c.id === detection.course_id) : null;
      if (!course) {
        const candidates = [detection.course_id, ...detection.alternatives].filter(Boolean).map((id) => courses.find((c) => c.id === id)).filter(Boolean).slice(0, 3);
        return {
          needsCourse: true,
          content: `I could not tell for certain which course this material belongs to${detection.reason ? ` (${detection.reason})` : ""}. To avoid copying the wrong exam format, please choose the course and send again.${candidates.length ? `\n\nMost likely:\n${candidates.map((c) => `- ${courseLabel(c)}`).join("\n")}` : ""}`,
          sources: [], provider: null, model: null,
          meta: { needs_course: true, detection, candidates: candidates.map((c) => ({ id: c.id, label: courseLabel(c) })) }
        };
      }
    }
    const [questions, library] = await Promise.all([
      course ? pastQuestions(course.id, 30) : [],
      // Database first: search the library even when no course matched (courseId null searches all courses).
      libraryExcerpts(subject || text, { courseId: course?.id || null, limit: 4, maxChars: 8_000 })
    ]);
    const profile = formatProfile(questions);
    const format = await resolveExamFormat(db, course?.university || "");
    const count = format.question_count;
    const [custom, saved] = await Promise.all([loadPrompt(db, "question_setter"), instructions()]);
    const routing = detectIntents("", { mode: "questions", attachments });
    const brief = [
      course ? `COURSE: ${courseLabel(course)}${detection ? ` (auto-detected, confidence ${Math.round(detection.confidence * 100)}%: ${detection.reason})` : " (chosen by the student)"}` : subject ? `COURSE: not in the catalogue. The student named the subject "${subject}"; set the paper on that subject.` : "COURSE: none in the database yet.",
      profile
        ? `PAST-QUESTION FORMAT PROFILE for this course: ${profile.papers} paper(s) (${profile.years.join(", ")}); about ${profile.questionsPerPaper} question(s) per paper; marks used: ${profile.marks.join(", ") || "not recorded"}; paper duration: ${profile.durations.map((d) => `${d} min`).join(", ") || "not recorded"}.\nCopy this format exactly (rubric/instructions, numbering, marks, time, essay vs problem mix, style and length of facts).\n\nPAST QUESTIONS FOR THIS COURSE (verbatim):\n${profile.text}`
        : "PAST QUESTIONS: none are stored for this course yet. Say so at the top, then use a standard Nigerian university law examination format and label it as a generic format.",
      `REQUIRED EXAM HALL FORMAT — comply exactly: Produce ${format.question_count} numbered questions. Total duration: ${Math.round(format.duration_seconds / 60)} minutes. Question ${format.required_question_number} is mandatory and worth ${format.required_question_marks} marks; each other question is worth ${format.other_question_marks} marks. Students answer exactly ${format.answer_count} questions total${format.required_question_number == null ? "" : `, including Question ${format.required_question_number}`}. Total marks for the selected answers: ${format.required_question_number == null ? format.other_question_marks * format.answer_count : format.required_question_marks + format.other_question_marks * (format.answer_count - 1)}. Include a clear title, time allowed, total marks, explicit instructions, and a separate answer guide after all questions. Exam Hall institution format: ${format.institution_name}. Do not alter this allocation to match source material.`,
      count && count !== format.question_count ? `The student's requested count (${count}) differs from the institution's required Exam Hall count; use ${format.question_count}.` : "",
      `STUDENT'S NOTES / SOURCE MATERIAL TO SET QUESTIONS FROM:\n${truncate(text, 60000) || "(see attached files)"}`,
      library.length ? `${libraryBlock(library)}\n(Use these course passages only to keep the questions within this course's syllabus.)` : ""
    ].filter(Boolean).join("\n\n");
    onProgress("writing");
    const system = composeSystem("question_setter", custom, "", background(saved, text, routing));
    const examHallFormat = `EXAM HALL OUTPUT CONTRACT — return valid JSON only, with this exact shape and no markdown fences or prose outside it:
{"title":"short paper title","instructions":"candidate instructions","questions":[{"type":"essay","question":"complete question wording","marks":${format.required_question_marks},"guide":"marking points and authorities"}]}
Create exactly ${format.question_count} complete questions. Question ${format.required_question_number} is mandatory and worth ${format.required_question_marks} marks; each other question is worth ${format.other_question_marks} marks. Candidates answer exactly ${format.answer_count} questions. Do not add/remove/subdivide numbered questions. Use essay/problem questions unless the course format clearly calls for MCQs; for each MCQ provide exactly four options, a zero-based answer index, and a brief explanation. Include a useful marking guide for essay questions. Never invent a past-question source or case citation. The application enforces the marks, duration, institution and instructions; do not improvise these values.`;
    // Keep the Exam Hall output request within a conservative `auto` engine
    // budget. Larger output limits can be rejected by the provider gateway
    // before generation starts; truncated/nonconforming JSON is rejected below.
    const answer = await gen({ json: true, system: `${system}\n\n${examHallFormat}`, messages: [...history.slice(-4), { role: "user", text: brief, attachments }], maxTokens: 8192, temperature: 0.3 });
    const generated = parseJsonReply(answer.text);
    const questionShapeValid = Array.isArray(generated?.questions)
      && generated.questions.length === format.question_count
      && generated.questions.every(question => {
        if (!question || typeof question.question !== "string" || !question.question.trim()) return false;
        if (question.type === "essay") return typeof question.guide === "string" && Boolean(question.guide.trim());
        return question.type === "mcq"
          && Array.isArray(question.options) && question.options.length === 4 && question.options.every(option => typeof option === "string" && option.trim())
          && Number.isInteger(question.answer) && question.answer >= 0 && question.answer < question.options.length
          && typeof question.explanation === "string" && Boolean(question.explanation.trim());
      });
    const parsed = questionShapeValid
      ? normalizeQuiz(generated, { type: "mixed", count: format.question_count, minutes: Math.round(format.duration_seconds / 60) })
      : null;
    if (!parsed || parsed.questions.length !== format.question_count) {
      throw new AiError(502, "Fire Counsel could not validate a complete examination paper. Please try the request again; no paper was created.", "EXAM_PAPER_INVALID");
    }
    const questionsWithMarks = parsed.questions.map((question, index) => ({
      ...question,
      marks: index + 1 === format.required_question_number ? format.required_question_marks : format.other_question_marks
    }));
    const view = examFormatView(format);
    const quiz = {
      title: parsed.title,
      course: course ? courseLabel(course) : subject ? subjectLabel(subject) : "General law examination",
      institution: format.institution_name,
      minutes: Math.round(format.duration_seconds / 60),
      total_marks: view.total_marks,
      instructions: format.instructions,
      questions: questionsWithMarks
    };
    const examCard = {
      title: quiz.title,
      course: quiz.course,
      institution: quiz.institution,
      duration_minutes: quiz.minutes,
      question_count: format.question_count,
      answer_count: format.answer_count,
      total_marks: view.total_marks,
      mode: "Theory",
      instructions: format.instructions
    };
    return {
      // Do not stream/render the paper as chat prose. The private structured
      // payload is consumed by the authenticated Examiner API on button click.
      content: "Your examination is ready. Open Examiner Hall to review the paper and instructions.",
      sources: [],
      provider: answer.provider, model: answer.model,
      meta: { exam_hall: true, exam_card: examCard, quiz, instructions: Object.keys(saved).length ? routing.intents : [], course: course ? { id: course.id, label: courseLabel(course) } : subject ? { id: null, label: subjectLabel(subject) } : null, detection, past_questions: questions.length, library_passages: library.length, library_search: librarySearchStatus(), fallback: Boolean(answer.fallback), writer_attempts: answer.attempts || [] }
    };
  }

  async function extractText(attachment) {
    const result = await gen({
      system: "Transcribe the attached document faithfully as plain text. Preserve headings, paragraph breaks, footnote numbers and footnote text, case names and citations exactly as printed. Mark illegible parts as [illegible]. Do not summarise or add anything.",
      messages: [{ role: "user", text: "Transcribe this document.", attachments: [attachment] }],
      maxTokens: 32768, temperature: 0
    });
    return { text: result.text, provider: result.provider, model: result.model, truncated: result.truncated };
  }

  const modes = { chat, case: caseAnalysis, notes, questions: questionSet };
  return {
    run(mode, input) {
      const handler = modes[mode];
      if (!handler) throw new AiError(400, "Unknown AI mode.", "VALIDATION_ERROR");
      return handler(input);
    },
    listCourses,
    extractText,
    libraryExcerpts
  };
}

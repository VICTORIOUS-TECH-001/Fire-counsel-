import { createRequestScope } from "./request-scope.mjs";

const form = document.querySelector("#research-search-form");
const input = document.querySelector("#research-query");
const button = document.querySelector("#research-search-button");
const status = document.querySelector("#research-search-status");
const results = document.querySelector("#research-search-results");
// Advanced search console (see ai.html / study.html). Every element is
// optional so the page keeps working if the panel is absent.
const advancedPanel = document.querySelector("#research-filters");
const advancedButton = document.querySelector("#research-advanced-button");
const filterType = document.querySelector("#research-filter-type");
const filterCourse = document.querySelector("#research-filter-course");
const filterYearFrom = document.querySelector("#research-filter-year-from");
const filterYearTo = document.querySelector("#research-filter-year-to");
const filterSort = document.querySelector("#research-filter-sort");
const suggestionList = document.querySelector("#research-suggestions");
let authClient;
let currentUser = null;
let coursesLoaded = false;
const searchScope = createRequestScope();
const caseRecords = new Map();
// Only the case search sheet (ai.html) has tabs to choose from. Any other page
// promises every trusted source, so it shows every group of results.
let caseSearchMode = document.querySelector(".fc-case-tabs") ? "case" : "advanced";
let visibleCases = [];
let activeReaderId = null;
let activeReaderSection = "Overview";

function setStatus(message, state = "") {
  status.textContent = message;
  status.dataset.state = state;
}

function addText(parent, tag, text, className = "") {
  const node = document.createElement(tag);
  node.textContent = text || "";
  if (className) node.className = className;
  parent.append(node);
  return node;
}

function resultCard(type, titleText, description, sourceId, fullText = "") {
  const article = document.createElement("article");
  article.className = "research-result-card";
  const header = document.createElement("header");
  addText(header, "h3", titleText || "Untitled source");
  addText(header, "span", type, "research-result-type");
  article.append(header);
  if (description) addText(article, "p", description);
  if (sourceId) addText(article, "p", `Verified source record: ${sourceId}`, "research-result-source");
  if (fullText) {
    const details = document.createElement("details");
    addText(details, "summary", "View source text");
    addText(details, "pre", fullText);
    article.append(details);
  }
  return article;
}

function caseCard(item) {
  caseRecords.set(String(item.id), item);
  const article = document.createElement("article");
  article.className = "research-result-card fc-case-result";
  const title = document.createElement("h3");
  title.textContent = item.case_name || "Verified case";
  const citation = document.createElement("p");
  citation.className = "fc-case-citation";
  citation.textContent = [item.citation, item.court, item.year].filter(Boolean).join(" · ");
  const tags = document.createElement("div");
  tags.className = "fc-case-tags";
  for (const value of [item.jurisdiction, item.court]) if (value) addText(tags, "span", value);
  const summary = item.decision || item.ratio_decidendi || item.material_facts || "Verified case record in the Fire Counsel Ai library.";
  const excerpt = document.createElement("p");
  excerpt.className = "fc-case-excerpt";
  excerpt.textContent = summary;
  const read = document.createElement("button");
  read.type = "button";
  read.className = "fc-case-read";
  read.dataset.readCase = String(item.id);
  read.textContent = "▤ Read case  →";
  article.append(title, citation, tags, excerpt, read);
  return article;
}

function renderSearchResults(data) {
  results.replaceChildren();
  caseRecords.clear();
  visibleCases = Array.isArray(data.cases) ? data.cases : [];
  const groups = caseSearchMode === "advanced" ? [
    ["Course material", data.materials || [], (item) => resultCard(
      "material",
      item.title,
      [item.course_title, item.section_heading, item.page_number ? `Page ${item.page_number}` : ""].filter(Boolean).join(" · "),
      item.material_id,
      item.content
    )],
    ["Verified cases", data.cases || [], (item) => caseCard(item)],
    ["Statutes", data.statutes || [], (item) => resultCard(
      "statute",
      `${item.title}${item.section_number ? ` · s ${item.section_number}` : ""}`,
      [item.jurisdiction, item.year, item.heading].filter(Boolean).join(" · "),
      item.statute_id || item.id,
      item.full_text
    )],
    ["Exact past questions", data.pastQuestions || [], (item) => resultCard(
      "verified past question",
      [item.question_number, item.examination_year, item.semester].filter(Boolean).join(" · ") || "Past question",
      item.course_title || "Verified archive record",
      item.id,
      item.question_text
    )],
    ["Verified case mnemonics", data.mnemonics || [], (item) => resultCard(
      "mnemonic",
      item.case_name || "Case memory aid",
      item.explanation,
      item.id,
      item.mnemonic
    )],
    ["Approved case memory summaries", data.summaries || [], (item) => resultCard(
      "approved memory summary",
      item.case_name || "Case memory summary",
      [item.citation, item.memory_trigger].filter(Boolean).join(" · "),
      item.id,
      [item.full_summary, item.revision_summary, item.exam_ready_summary, item.key_principle].filter(Boolean).join("\n\n")
    )],
    ["Verified marking rubrics", data.rubrics || [], (item) => resultCard(
      "marking rubric",
      item.title,
      [item.course_title, item.total_marks != null ? `${item.total_marks} marks` : ""].filter(Boolean).join(" · "),
      item.id,
      [item.question_text, item.instructions, ...(Array.isArray(item.criteria) ? item.criteria.map((criterion) => `${criterion.criterion} (${criterion.marks} marks)${criterion.description ? `: ${criterion.description}` : ""}`) : [])].filter(Boolean).join("\n\n")
    )]
  ] : [["Verified cases", data.cases || [], (item) => caseCard(item)]];
  let count = 0;
  for (const [label, entries, makeCard] of groups) {
    if (!entries.length) continue;
    const heading = document.createElement("h3");
    heading.className = "research-results-heading";
    heading.textContent = `${label} · ${entries.length}`;
    results.append(heading);
    for (const item of entries) {
      results.append(makeCard(item));
      count++;
    }
  }
  if (!count) {
    const empty = document.createElement("div");
    empty.className = "server-material-empty";
    empty.textContent = "No verified source matches were found. Try a shorter topic, case citation or legal phrase.";
    results.append(empty);
  }
  return count;
}

const CONSOLE_LABELS = {
  materials: "Course library",
  cases: "Verified cases",
  statutes: "Statutes",
  past_questions: "Past questions",
  wisdom: "Saved notes"
};
const CONSOLE_TYPES = {
  materials: "library passage",
  cases: "case",
  statutes: "statute",
  past_questions: "past question",
  wisdom: "saved note"
};

// A search-console card: title, provenance line, a short safe excerpt, and the
// full source text when the engine returned one. Everything is textContent, so
// no source can inject markup into the page.
function consoleCard(type, item) {
  const article = document.createElement("article");
  article.className = "research-result-card";
  const header = document.createElement("header");
  addText(header, "h3", item.title || "Untitled source");
  addText(header, "span", CONSOLE_TYPES[type] || type, "research-result-type");
  article.append(header);
  if (item.subtitle) addText(article, "p", item.subtitle);
  if (item.snippet?.text) {
    const excerpt = document.createElement("p");
    excerpt.className = "research-result-excerpt";
    const snippet = item.snippet;
    if (Array.isArray(snippet.highlight) && snippet.highlight.length === 2) {
      const [start, end] = snippet.highlight;
      excerpt.append(document.createTextNode(snippet.text.slice(0, start)));
      const mark = document.createElement("mark");
      mark.textContent = snippet.text.slice(start, end);
      excerpt.append(mark, document.createTextNode(snippet.text.slice(end)));
    } else {
      excerpt.textContent = snippet.text;
    }
    article.append(excerpt);
  }
  const full = item.insight || item.question_text || "";
  if (full) {
    const details = document.createElement("details");
    addText(details, "summary", "View source text");
    addText(details, "pre", full);
    article.append(details);
  }
  return article;
}

function renderConsoleResults(data) {
  results.replaceChildren();
  const groups = data.groups || {};
  let count = 0;
  for (const [type, entries] of Object.entries(groups)) {
    if (!Array.isArray(entries) || !entries.length) continue;
    const heading = document.createElement("h3");
    heading.className = "research-results-heading";
    heading.textContent = `${CONSOLE_LABELS[type] || type} · ${entries.length}`;
    results.append(heading);
    for (const item of entries) {
      results.append(consoleCard(type, item));
      count++;
    }
  }
  if (!count) {
    const empty = document.createElement("div");
    empty.className = "server-material-empty";
    empty.textContent = "Nothing matched those filters. Try a broader word, clear a filter, or search a case citation.";
    results.append(empty);
  }
  return count;
}

function activeFilters() {
  const params = new URLSearchParams();
  if (filterType?.value) params.set("type", filterType.value);
  if (filterCourse?.value) params.set("course_id", filterCourse.value);
  if (filterYearFrom?.value) params.set("year_from", filterYearFrom.value);
  if (filterYearTo?.value) params.set("year_to", filterYearTo.value);
  if (filterSort?.value && filterSort.value !== "relevance") params.set("sort", filterSort.value);
  return params;
}

async function loadCourses() {
  if (coursesLoaded || !filterCourse || !authClient) return;
  coursesLoaded = true;
  try {
    const response = await authClient.apiRequest("/api/v1/courses", { auth: false });
    if (!response.ok) return;
    const body = await response.json();
    for (const course of Array.isArray(body.data) ? body.data : []) {
      if (!course?.id) continue;
      const option = document.createElement("option");
      option.value = course.id;
      option.textContent = [course.course_code, course.title].filter(Boolean).join(" — ");
      filterCourse.append(option);
    }
  } catch {
    // Courses are a convenience; the search still works without a filter.
  }
}

async function advanceSearch(event) {
  event.preventDefault();
  const isCurrent = searchScope.begin();
  results.replaceChildren();
  const query = input.value.trim();
  if (query.length < 3) {
    setStatus("Enter at least three characters to search.", "error");
    return;
  }
  if (!currentUser || !authClient) {
    setStatus("Sign in before searching the library.", "error");
    return;
  }
  const params = activeFilters();
  params.set("q", query);
  params.set("facets", "true");
  const submit = advancedButton || button;
  submit.disabled = true;
  setStatus("Searching every source you can read…");
  try {
    const response = await authClient.apiRequest(`/api/v1/search?${params.toString()}`);
    let body = {};
    try { body = await response.json(); } catch { /* safe fallback below */ }
    if (!isCurrent()) return;
    if (!response.ok) throw new Error(body.error || `Search is unavailable (${response.status}).`);
    const count = renderConsoleResults(body.data || {});
    const took = Number(body.data?.took_ms);
    setStatus(`${count} result${count === 1 ? "" : "s"}${Number.isFinite(took) ? ` · ${took} ms` : ""}. Every result comes from the Fire Counsel Ai library; no AI provider was called.`);
  } catch (error) {
    if (!isCurrent()) return;
    setStatus(error.message || "The search console could not be completed.", "error");
  } finally {
    if (isCurrent()) submit.disabled = false;
  }
}

// Type-ahead titles from sources the student can already read. Debounced and
// completely optional: a failure simply leaves the datalist empty.
let suggestTimer = null;
async function suggestTitles() {
  if (!suggestionList || !currentUser || !authClient) return;
  const query = input.value.trim();
  if (query.length < 2) { suggestionList.replaceChildren(); return; }
  try {
    const response = await authClient.apiRequest(`/api/v1/search/suggest?q=${encodeURIComponent(query)}`);
    if (!response.ok) return;
    const body = await response.json();
    suggestionList.replaceChildren();
    for (const value of (Array.isArray(body.data) ? body.data : []).slice(0, 8)) {
      const option = document.createElement("option");
      option.value = String(value).slice(0, 120);
      suggestionList.append(option);
    }
  } catch {
    // Ignore: suggestions never block a search.
  }
}

async function search(event) {
  event.preventDefault();
  const isCurrent = searchScope.begin();
  results.replaceChildren();
  const query = input.value.trim();
  if (query.length < 3) {
    setStatus("Enter at least three characters to search.", "error");
    return;
  }
  if (!currentUser || !authClient) {
    setStatus("Sign in before searching approved Neon sources.", "error");
    return;
  }
  button.disabled = true;
  setStatus("Searching Neon for approved materials and verified legal sources. No AI provider is called.");
  try {
    const response = await authClient.apiRequest("/api/v1/research/search", {
      method: "POST",
      body: JSON.stringify({ query })
    });
    let body = {};
    try { body = await response.json(); } catch { /* use a safe fallback below */ }
    if (!isCurrent()) return;
    if (!response.ok) throw new Error(body.error || `Search is unavailable (${response.status}).`);
    const count = renderSearchResults(body.data || {});
    setStatus(`${count} source result${count === 1 ? "" : "s"}. Search was performed within FIRE COUNSEL Ai; no prompt was sent to Gemini.`);
  } catch (error) {
    if (!isCurrent()) return;
    setStatus(error.message || "Neon source search could not be completed.", "error");
  } finally {
    if (isCurrent()) button.disabled = false;
  }
}

const reader = document.querySelector("#fc-case-reader");
const readerTitle = document.querySelector("#fc-reader-title");
const readerCitation = document.querySelector("#fc-reader-citation");
const readerMeta = document.querySelector("#fc-reader-meta");
const readerTabs = document.querySelector(".fc-reader-tabs");
const readerContent = document.querySelector(".fc-reader-content");
const readerSections = [
  ["Overview", (item) => item.decision || item.ratio_decidendi],
  ["Facts", (item) => item.material_facts],
  ["Issues", (item) => item.legal_issues],
  ["Decision", (item) => item.decision],
  ["Ratio", (item) => item.ratio_decidendi],
  ["Obiter", (item) => item.obiter_dicta]
];
function showCase(id) {
  const item = caseRecords.get(String(id));
  if (!item) return;
  activeReaderId = String(id);
  readerTitle.textContent = item.case_name || "Verified case";
  readerCitation.textContent = item.citation || "Citation not recorded";
  readerMeta.replaceChildren();
  for (const value of [item.court, item.jurisdiction, item.year].filter(Boolean)) addText(readerMeta, "span", value);
  readerTabs.replaceChildren();
  for (const [label] of readerSections) {
    const tab = document.createElement("button");
    tab.type = "button";
    tab.textContent = label;
    tab.setAttribute("aria-selected", String(label === activeReaderSection));
    tab.addEventListener("click", () => { activeReaderSection = label; renderReaderSection(item); });
    readerTabs.append(tab);
  }
  renderReaderSection(item);
  const index = visibleCases.findIndex((entry) => String(entry.id) === activeReaderId);
  document.querySelector("#fc-reader-prev").disabled = index <= 0;
  document.querySelector("#fc-reader-next").disabled = index < 0 || index >= visibleCases.length - 1;
  reader.hidden = false;
}
function renderReaderSection(item) {
  readerTabs.querySelectorAll("button").forEach((button) => button.setAttribute("aria-selected", String(button.textContent === activeReaderSection)));
  readerContent.replaceChildren();
  const [, read] = readerSections.find(([label]) => label === activeReaderSection) || readerSections[0];
  const text = read(item);
  const heading = document.createElement("h3");
  heading.textContent = activeReaderSection === "Overview" ? "Case Overview" : activeReaderSection;
  const paragraph = document.createElement("p");
  paragraph.textContent = text || `No ${activeReaderSection.toLowerCase()} text is available in this verified case record.`;
  readerContent.append(heading, paragraph);
}
results.addEventListener("click", (event) => {
  const button = event.target.closest("[data-read-case]");
  if (button) showCase(button.dataset.readCase);
});
document.querySelector("#fc-reader-back")?.addEventListener("click", () => { reader.hidden = true; });
for (const [id, delta] of [["#fc-reader-prev", -1], ["#fc-reader-next", 1]]) {
  document.querySelector(id)?.addEventListener("click", () => {
    const index = visibleCases.findIndex((item) => String(item.id) === activeReaderId);
    const next = visibleCases[index + delta];
    if (next) showCase(next.id);
  });
}
document.addEventListener("keydown", (event) => { if (event.key === "Escape" && reader && !reader.hidden) reader.hidden = true; });

document.querySelector(".fc-case-tabs")?.addEventListener("click", (event) => {
  const button = event.target.closest("[data-case-search]");
  if (!button) return;
  caseSearchMode = button.dataset.caseSearch;
  document.querySelectorAll("[data-case-search]").forEach((tab) => {
    tab.classList.toggle("is-active", tab === button);
    tab.setAttribute("aria-selected", String(tab === button));
  });
  input.placeholder = caseSearchMode === "citation" ? "e.g. [2005] 18 NWLR (Pt. 954) 480…" : caseSearchMode === "topic" ? "e.g. Offer and acceptance, criminal evidence…" : "e.g. UBA v Mustapha, Contract Law, Consideration…";
  if (caseSearchMode === "advanced") {
    advancedPanel.open = true;
    filterType.value = "cases";
    advancedPanel.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }
});

form.addEventListener("submit", (event) => {
  // The advanced button (or Enter while a filter is focused) opts into the
  // filterable search console; the primary button keeps the verified-source
  // search students already know.
  const inFilters = Boolean(advancedPanel?.open && advancedPanel.contains(document.activeElement));
  if (event.submitter === advancedButton || (!event.submitter && inFilters)) { void advanceSearch(event); return; }
  void search(event);
});

input.addEventListener("input", () => {
  clearTimeout(suggestTimer);
  suggestTimer = setTimeout(() => { void suggestTitles(); }, 250);
});

advancedPanel?.addEventListener("toggle", () => {
  if (advancedPanel.open) void loadCourses();
});

try {
  authClient = await import("./firebase/auth-client.mjs");
  authClient.onAuthStateChanged(authClient.firebaseAuth, (user) => {
    searchScope.invalidate();
    results.replaceChildren();
    button.disabled = false;
    currentUser = user;
    if (!user) setStatus("Sign in to search published and verified Neon sources.");
    else setStatus("Ready to search approved materials, cases, statutes and exact past questions.");
  }, () => {
    searchScope.invalidate();
    currentUser = null;
    results.replaceChildren();
    button.disabled = false;
    setStatus("Firebase Auth could not verify this session.", "error");
  });
} catch (error) {
  setStatus("Firebase client configuration is not available. No search request was sent.", "error");
  console.warn("Legal source search unavailable:", error.message);
}

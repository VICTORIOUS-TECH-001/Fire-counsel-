// The public Case Portal (cases.html).
//
// Reads /api/v1/public/cases — an endpoint that never asks for a token, because
// a case page is public. Nothing here imports the Firebase client: a visitor
// who arrives from Google can read a case without signing in, and the rest of
// the site keeps its own sign-in rules.
//
// Two views share this file:
//   /cases.html            the search portal
//   /cases/<slug>          one case, rendered from the same API
// If the API is unreachable (static preview), the sample notes in
// data/case-samples.json are shown and clearly labelled as samples.

const API = "/api/v1/public/cases";
const SAMPLES_URL = "./data/case-samples.json";
const LIMIT = 12;
const CARD_IMAGES = [
  "./assets/images/pexels-law-judge.jpg",
  "./assets/images/library-hero.jpg",
  "./assets/images/lady-justice.png",
  "./assets/images/law-bg-dark.jpg"
];

const $ = (selector) => document.querySelector(selector);
const state = { field: "case", q: "", court: "", topic: "", jurisdiction: "", sort: "relevance", yearFrom: "", yearTo: "", page: 1, total: 0 };
let samples = null;

const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));

function cardImage(record) {
  const key = String(record.slug || record.case_name || "");
  let sum = 0;
  for (let index = 0; index < key.length; index += 1) sum += key.charCodeAt(index);
  return CARD_IMAGES[sum % CARD_IMAGES.length];
}

const caseHref = (slug) => `/cases/${slug}`;

function citationLine(record) {
  return [record.citation, record.court, record.year].filter(Boolean).join(" · ");
}

function shortSummary(record) {
  const source = record.summary || record.decision || record.ratio_decidendi || record.material_facts || "";
  const clean = String(source).replace(/[#>*_`]/g, " ").replace(/\s+/g, " ").trim();
  return clean.length > 240 ? `${clean.slice(0, 237)}…` : clean;
}

function cardMarkup(record) {
  const tags = [...(Array.isArray(record.topics) ? record.topics : []).slice(0, 3), record.subject_area].filter(Boolean);
  return `<article class="case-card">
    <a class="case-card-thumb" href="${esc(caseHref(record.slug))}" tabindex="-1" aria-hidden="true"><img src="${cardImage(record)}" alt="" width="152" height="152" loading="lazy"></a>
    <a class="case-card-body" href="${esc(caseHref(record.slug))}">
      <h2>${esc(record.case_name)}${record.citation ? ` <span>${esc(record.citation)}</span>` : ""}</h2>
      <div class="case-card-tags">${tags.map((tag) => `<span>${esc(tag)}</span>`).join("")}</div>
      <p class="case-card-summary">${esc(shortSummary(record))}</p>
      <p class="case-card-meta">${esc([record.court, record.year].filter(Boolean).join(" · "))}${record.verification_status === "verified" ? ' <span class="case-verified">✓ Source checked</span>' : ""}</p>
    </a>
    <div class="case-card-actions"><a class="case-view" href="${esc(caseHref(record.slug))}">Read case →</a></div>
  </article>`;
}

function paragraphs(value) {
  return String(value || "")
    .split(/\n{2,}/)
    .map((block) => block.trim())
    .filter(Boolean)
    .map((block) => `<p>${esc(block).replace(/\n/g, "<br>")}</p>`)
    .join("");
}

async function fetchJson(url, options) {
  const response = await fetch(url, { credentials: "same-origin", ...options });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(body.error || `The Case Portal is unavailable (${response.status}).`);
    error.status = response.status;
    throw error;
  }
  return body;
}

async function loadSamples() {
  if (samples) return samples;
  try {
    const response = await fetch(SAMPLES_URL, { cache: "no-store" });
    samples = response.ok ? await response.json() : [];
  } catch {
    samples = [];
  }
  return samples;
}

// ---------------------------------------------------------------- listing
function readUrl() {
  const params = new URLSearchParams(location.search);
  state.field = ["case", "citation", "topic", "advanced"].includes(params.get("field")) ? params.get("field") : "case";
  state.q = params.get("q") || "";
  state.court = params.get("court") || "";
  state.topic = params.get("topic") || "";
  state.jurisdiction = params.get("jurisdiction") || "";
  state.sort = ["relevance", "newest", "oldest", "name"].includes(params.get("sort")) ? params.get("sort") : "relevance";
  state.yearFrom = params.get("year_from") || "";
  state.yearTo = params.get("year_to") || "";
  const page = Number(params.get("page"));
  state.page = Number.isInteger(page) && page > 0 ? page : 1;
}

function writeUrl() {
  const params = new URLSearchParams();
  if (state.q) params.set("q", state.q);
  if (state.field !== "case") params.set("field", state.field);
  if (state.court) params.set("court", state.court);
  if (state.topic) params.set("topic", state.topic);
  if (state.jurisdiction) params.set("jurisdiction", state.jurisdiction);
  if (state.sort !== "relevance") params.set("sort", state.sort);
  if (state.yearFrom) params.set("year_from", state.yearFrom);
  if (state.yearTo) params.set("year_to", state.yearTo);
  if (state.page > 1) params.set("page", String(state.page));
  const url = `${location.pathname}${params.size ? `?${params}` : ""}`;
  history.replaceState(null, "", url);
}

function syncForm() {
  $("#case-q").value = state.q;
  $("#case-field").value = state.field;
  $("#case-court").value = state.court;
  $("#case-topic").value = state.topic;
  $("#case-jurisdiction").value = state.jurisdiction;
  $("#case-sort").value = state.sort;
  $("#case-year-from").value = state.yearFrom;
  $("#case-year-to").value = state.yearTo;
  document.querySelectorAll("[data-case-field]").forEach((tab) => {
    const active = tab.dataset.caseField === state.field;
    tab.classList.toggle("is-active", active);
    tab.setAttribute("aria-selected", String(active));
  });
  const advanced = state.field === "advanced";
  document.querySelectorAll("[data-advanced]").forEach((field) => { field.hidden = !advanced; });
}

function fillFacets(facets = {}) {
  const fill = (select, items, label) => {
    if (!select || select.dataset.filled === "true" || !items?.length) return;
    select.insertAdjacentHTML("beforeend", items.map((item) => `<option value="${esc(item.value)}">${esc(item.value)} (${Number(item.count) || 0})</option>`).join(""));
    select.dataset.filled = "true";
    void label;
  };
  fill($("#case-court"), facets.courts);
  fill($("#case-topic"), facets.topics);
}

function localSampleSearch() {
  const needle = state.q.toLowerCase();
  return samples.filter((item) => {
    if (state.court && !String(item.court || "").toLowerCase().includes(state.court.toLowerCase())) return false;
    if (state.jurisdiction && !String(item.jurisdiction || "").toLowerCase().includes(state.jurisdiction.toLowerCase())) return false;
    if (state.topic && !(item.topics || []).some((tag) => tag.toLowerCase().includes(state.topic.toLowerCase()))) return false;
    if (!needle) return true;
    const haystack = [item.case_name, item.citation, item.summary, item.material_facts, item.subject_area, ...(item.topics || [])].join(" ").toLowerCase();
    return haystack.includes(needle);
  });
}

function renderPager(page, limit, total) {
  const pager = $("#case-pager");
  const pages = Math.max(1, Math.ceil(total / limit));
  if (pages < 2) {
    pager.hidden = true;
    pager.innerHTML = "";
    return;
  }
  pager.hidden = false;
  pager.innerHTML = `
    ${page > 1 ? `<a href="#" data-page="${page - 1}" rel="prev">← Previous</a>` : "<span></span>"}
    <span>Page ${page} of ${pages}</span>
    ${page < pages ? `<a href="#" data-page="${page + 1}" rel="next">Next →</a>` : "<span></span>"}`;
}

function showListing(records, { total, page, limit, sample }) {
  const list = $("#case-list");
  const count = $("#case-count");
  const notice = $("#case-notice");
  list.innerHTML = records.length ? records.map(cardMarkup).join("") : `<div class="case-empty">
      <h3>No case matches that search yet.</h3>
      <p>Try a case name (“Donoghue v Stevenson”), a citation (“[1932] AC 562”) or a topic (“negligence”).</p>
    </div>`;
  count.textContent = sample
    ? "Sample case notes — the live case library is loading from the server."
    : `${Number(total).toLocaleString()} case${Number(total) === 1 ? "" : "s"}${state.q ? ` for “${state.q}”` : " published"}`;
  notice.hidden = !sample;
  if (sample) {
    notice.textContent = "These are sample notes shown while the server is unreachable. Publish real cases in Admin Studio → Cases and they replace these.";
  }
  renderPager(page, limit, total);
}

async function loadListing() {
  const params = new URLSearchParams({ page: String(state.page), limit: String(LIMIT) });
  for (const key of ["q", "court", "topic", "jurisdiction", "year_from", "year_to"]) {
    const value = key === "year_from" ? state.yearFrom : key === "year_to" ? state.yearTo : state[key];
    if (value) params.set(key, value);
  }
  if (state.field !== "case") params.set("field", state.field);
  if (state.sort !== "relevance") params.set("sort", state.sort);
  $("#case-count").textContent = "Loading cases…";
  try {
    const { data } = await fetchJson(`${API}?${params}`);
    fillFacets(data.facets);
    // The filter lists only exist once the facets arrive; show the active
    // filters from the address bar at the same moment.
    syncForm();
    showListing(data.cases || [], { total: data.total || 0, page: data.page || state.page, limit: data.limit || LIMIT, sample: Boolean(data.sample) });
  } catch {
    await loadSamples();
    const found = localSampleSearch();
    const start = (state.page - 1) * LIMIT;
    showListing(found.slice(start, start + LIMIT), { total: found.length, page: state.page, limit: LIMIT, sample: true });
  }
}

// ----------------------------------------------------------------- reader
function aboutRows(record) {
  const rows = [
    ["Citation", record.citation],
    ["Court", record.court],
    ["Jurisdiction", record.jurisdiction],
    ["Year", record.year],
    ["Judgment date", record.judgment_date ? new Date(record.judgment_date).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" }) : ""],
    ["Subject", record.subject_area],
    ["Topics", (record.topics || []).join(", ")],
    ["Bench", record.bench],
    ["Counsel", record.counsel]
  ].filter(([, value]) => String(value ?? "").trim());
  if (!rows.length) return "<div><dt>Citation</dt><dd>Not recorded</dd></div>";
  return rows.map(([label, value]) => `<div><dt>${esc(label)}</dt><dd>${esc(value)}</dd></div>`).join("");
}

const SECTIONS = [
  ["Headnote", "summary"],
  ["Material facts", "material_facts"],
  ["Legal issues", "legal_issues"],
  ["Decision / holding", "decision"],
  ["Ratio decidendi", "ratio_decidendi"],
  ["Obiter dicta", "obiter_dicta"]
];

function showReader(record, related = []) {
  $("#case-search").hidden = true;
  $(".case-hero")?.setAttribute("hidden", "");
  $(".case-results").hidden = true;
  $("#case-reader").hidden = false;

  $("#reader-crumb").textContent = record.case_name;
  $("#reader-title").textContent = record.case_name;
  $("#reader-citation").textContent = citationLine(record);
  $("#reader-chips").innerHTML = [
    ...(record.topics || []).map((topic) => `<a class="case-chip" href="./cases.html?topic=${encodeURIComponent(topic)}">${esc(topic)}</a>`),
    record.verification_status === "verified" ? '<span class="case-verified">✓ Source checked</span>' : "",
    record.sample ? '<span class="case-chip case-chip-sample">Sample note</span>' : ""
  ].filter(Boolean).join("");
  $("#reader-actions").innerHTML = [
    record.pdf_storage ? `<a class="case-btn case-btn-primary" href="/case-files/${esc(record.slug)}.pdf" target="_blank" rel="noopener">⤓ Read the judgment PDF</a>` : "",
    record.full_judgment_url ? `<a class="case-btn" href="${esc(record.full_judgment_url)}" target="_blank" rel="noopener nofollow">Open the official judgment ↗</a>` : "",
    `<a class="case-btn" href="./ai.html?mode=case&amp;topic=${encodeURIComponent(record.case_name)}">Ask the AI Case Desk ↗</a>`
  ].filter(Boolean).join("");
  $("#reader-about-list").innerHTML = aboutRows(record);

  const sections = SECTIONS.filter(([, key]) => String(record[key] || "").trim());
  $("#reader-sections").innerHTML = sections.length
    ? sections.map(([label, key]) => `<section class="case-section"><h2>${esc(label)}</h2>${paragraphs(record[key])}</section>`).join("")
    : `<section class="case-section"><h2>Summary pending</h2><p>The administrator is still writing the headnote for this case.</p></section>`;
  const judgment = $("#reader-judgment");
  if (record.full_text) {
    judgment.hidden = false;
    $("#reader-judgment-summary").textContent = `Read the extracted judgment (${Number(record.full_text.length).toLocaleString()} characters)`;
    $("#reader-judgment-body").innerHTML = paragraphs(record.full_text);
    judgment.querySelector("details").open = record.full_text.length < 6000;
  } else {
    judgment.hidden = true;
  }
  const relatedBox = $("#reader-related");
  if (related.length) {
    relatedBox.hidden = false;
    $("#reader-related-list").innerHTML = related.map(cardMarkup).join("");
  } else {
    relatedBox.hidden = true;
  }

  document.title = `${record.case_name}${record.citation ? ` ${record.citation}` : ""} — Case Summary and Ratio | Fire Counsel Ai`;
  const description = String(record.summary || record.decision || "").replace(/\s+/g, " ").slice(0, 158);
  const meta = document.querySelector('meta[name="description"]');
  if (meta && description) meta.setAttribute("content", description);
  window.scrollTo({ top: 0, behavior: "auto" });
}

async function loadReader(slug) {
  $("#case-count").textContent = "Loading case…";
  try {
    const { data } = await fetchJson(`${API}/${encodeURIComponent(slug)}`);
    showReader(data.case, data.related || []);
    return;
  } catch (error) {
    const rows = await loadSamples();
    const sample = rows.find((item) => item.slug === slug);
    if (sample) return showReader({ ...sample, sample: true }, rows.filter((item) => item.slug !== slug).slice(0, 3));
    $("#case-count").textContent = error.status === 404 ? "That case is not published." : error.message;
    $("#case-list").innerHTML = `<div class="case-empty"><h3>That case is not on the portal</h3>
      <p>The address may be old, or the case has not been published yet.</p>
      <a href="./cases.html">Search every published case →</a></div>`;
  }
}

// ------------------------------------------------------------------ setup
function currentSlug() {
  const fromQuery = new URLSearchParams(location.search).get("case");
  if (fromQuery) return fromQuery;
  const match = /\/cases\/([a-z0-9-]+)\/?$/.exec(location.pathname);
  return match ? match[1] : "";
}

$("#case-search")?.addEventListener("submit", (event) => {
  event.preventDefault();
  state.q = $("#case-q").value.trim();
  state.field = $("#case-field").value || "case";
  state.court = $("#case-court").value;
  state.topic = $("#case-topic").value;
  state.jurisdiction = $("#case-jurisdiction").value;
  state.sort = $("#case-sort").value;
  state.yearFrom = $("#case-year-from").value;
  state.yearTo = $("#case-year-to").value;
  state.page = 1;
  writeUrl();
  loadListing();
});

document.addEventListener("click", (event) => {
  const tab = event.target.closest("[data-case-field]");
  if (tab && !tab.closest(".case-card")) {
    event.preventDefault();
    state.field = tab.dataset.caseField;
    state.page = 1;
    syncForm();
    writeUrl();
    loadListing();
    return;
  }
  const page = event.target.closest("[data-page]");
  if (page) {
    event.preventDefault();
    state.page = Number(page.dataset.page) || 1;
    writeUrl();
    loadListing();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }
});

$("#case-clear")?.addEventListener("click", () => {
  Object.assign(state, { field: "case", q: "", court: "", topic: "", jurisdiction: "", sort: "relevance", yearFrom: "", yearTo: "", page: 1 });
  syncForm();
  writeUrl();
  loadListing();
});

for (const id of ["#case-court", "#case-topic", "#case-jurisdiction", "#case-sort"]) {
  $(id)?.addEventListener("change", () => $("#case-search").requestSubmit());
}

window.addEventListener("popstate", () => {
  readUrl();
  syncForm();
  const slug = currentSlug();
  if (slug) loadReader(slug);
  else loadListing();
});

const initialSlug = currentSlug();
if (initialSlug) {
  syncForm();
  loadReader(initialSlug);
} else {
  readUrl();
  syncForm();
  loadListing();
}

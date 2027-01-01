// Admin Studio → Cases (the public Case Portal).
//
// Post a case with its details and judgment PDF. Every call goes through the
// server, which verifies the Firebase admin claim; a draft is invisible to the
// public, and a published case gets a permanent page at /cases/<slug> that
// Google can index and the AI can search.

const $ = (selector) => document.querySelector(selector);
import { escapeHTML } from "./admin-escape.mjs";

let authClient = null;
let verified = false;
let editingId = null;
let cases = [];
let pendingFile = null;

function slugify(value) {
  return String(value || "").normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 120) || "case";
}

function setEnabled(on) {
  for (const id of ["#case-new", "#case-search", "#case-status-filter", "#case-refresh", "#case-import-starter"]) {
    const node = $(id);
    if (node) node.disabled = !on;
  }
  const status = $("#cases-panel-status");
  if (status) status.textContent = on ? "LIVE · SAVED IN NEON" : "SIGN IN AS ADMIN";
}

async function api(path, options = {}) {
  const response = await authClient.apiRequest(path, options);
  let body = {};
  try { body = await response.json(); } catch { body = {}; }
  if (!response.ok) {
    const error = new Error(body.error || `Request failed (${response.status}).`);
    error.status = response.status;
    throw error;
  }
  return body;
}

function pdfLabel(row) {
  if (!row.pdf_storage) return "—";
  const size = row.pdf_size_bytes ? `${(Number(row.pdf_size_bytes) / (1024 * 1024)).toFixed(1)} MB` : "";
  return `${row.pdf_storage === "supabase" ? "Stored" : "Neon"}${size ? ` · ${size}` : ""}`;
}

function renderList() {
  const tbody = $("#case-rows");
  if (!tbody) return;
  $("#cases-summary").textContent = `${cases.length} case${cases.length === 1 ? "" : "s"} shown.`;
  tbody.innerHTML = cases.length ? cases.map((row) => `<tr>
    <td><strong>${escapeHTML(row.case_name)}</strong><br><small>${escapeHTML(row.citation || "no citation")}${row.slug ? ` · /cases/${escapeHTML(row.slug)}` : ""}</small></td>
    <td>${escapeHTML(row.portal_status)}</td>
    <td>${escapeHTML(row.court || "—")}</td>
    <td>${escapeHTML(row.year || "—")}</td>
    <td>${escapeHTML(pdfLabel(row))}</td>
    <td>${Number(row.views || 0).toLocaleString()}</td>
    <td><button type="button" class="button button-light" data-edit-case="${row.id}">Edit</button>
    ${row.portal_status === "published" ? "" : `<button type="button" class="button button-light" data-publish-case="${row.id}">Publish</button>`}
    ${row.portal_status === "published" && row.slug ? `<a class="button button-light" href="/cases/${escapeHTML(row.slug)}" target="_blank" rel="noopener">View ↗</a>` : ""}</td>
  </tr>`).join("") : `<tr><td colspan="7">No cases yet. Press “Post a case”.</td></tr>`;
}

async function load() {
  if (!verified) return;
  try {
    const params = new URLSearchParams();
    if ($("#case-search")?.value.trim()) params.set("q", $("#case-search").value.trim());
    if ($("#case-status-filter")?.value) params.set("status", $("#case-status-filter").value);
    cases = (await api(`/api/v1/admin/cases?${params}`)).data.cases;
    renderList();
  } catch (error) {
    $("#cases-summary").textContent = error.message;
  }
}

function fillForm(record) {
  editingId = record?.id || null;
  pendingFile = null;
  $("#case-form-eyebrow").textContent = record ? "EDIT CASE" : "NEW CASE";
  $("#case-form-title").textContent = record ? "Edit case" : "Post a case";
  $("#case-delete").hidden = !record;
  $("#case-remove-pdf").hidden = !record?.pdf_storage;
  $("#case-view-public").hidden = !(record?.portal_status === "published" && record?.slug);
  if (record?.slug) $("#case-view-public").href = `/cases/${record.slug}`;
  $("#cc-name").value = record?.case_name || "";
  $("#cc-citation").value = record?.citation || "";
  $("#cc-court").value = record?.court || "";
  $("#cc-jurisdiction").value = record?.jurisdiction || "Nigeria";
  $("#cc-year").value = record?.year ?? "";
  $("#cc-judgment-date").value = record?.judgment_date ? String(record.judgment_date).slice(0, 10) : "";
  $("#cc-subject").value = record?.subject_area || "";
  $("#cc-bench").value = record?.bench || "";
  $("#cc-counsel").value = record?.counsel || "";
  $("#cc-status").value = record?.portal_status || "draft";
  $("#cc-verification").value = record?.verification_status || "unverified";
  $("#cc-slug").value = record?.slug || "";
  $("#cc-slug").dataset.touched = record ? "1" : "";
  $("#cc-topics").value = (record?.topics || []).join(", ");
  $("#cc-keywords").value = (record?.keywords || []).join(", ");
  $("#cc-full-url").value = record?.full_judgment_url || "";
  $("#cc-summary").value = record?.summary || "";
  $("#cc-facts").value = record?.material_facts || "";
  $("#cc-issues").value = record?.legal_issues || "";
  $("#cc-decision").value = record?.decision || "";
  $("#cc-ratio").value = record?.ratio_decidendi || "";
  $("#cc-obiter").value = record?.obiter_dicta || "";
  $("#cc-seo-title").value = record?.seo_title || "";
  $("#cc-meta-description").value = record?.meta_description || "";
  $("#cc-indexable").checked = record ? record.indexable !== false : true;
  $("#cc-pdf").value = "";
  $("#cc-pdf-status").textContent = "";
  $("#cc-file-info").textContent = record?.pdf_storage
    ? `Current file: ${record.pdf_file_name || "judgment.pdf"} (${pdfLabel(record)})${record.pdf_pages ? ` · ${record.pdf_pages} pages` : ""}${record.full_text ? " · text extracted" : " · no text extracted"}`
    : "No PDF attached yet.";
  $("#case-form").hidden = false;
  updatePreview();
  $("#case-form").scrollIntoView({ behavior: "smooth", block: "start" });
}

function payload() {
  return {
    case_name: $("#cc-name").value,
    citation: $("#cc-citation").value,
    court: $("#cc-court").value,
    jurisdiction: $("#cc-jurisdiction").value,
    year: $("#cc-year").value,
    judgment_date: $("#cc-judgment-date").value,
    subject_area: $("#cc-subject").value,
    bench: $("#cc-bench").value,
    counsel: $("#cc-counsel").value,
    portal_status: $("#cc-status").value,
    verification_status: $("#cc-verification").value,
    slug: $("#cc-slug").value,
    topics: $("#cc-topics").value,
    keywords: $("#cc-keywords").value,
    full_judgment_url: $("#cc-full-url").value,
    summary: $("#cc-summary").value,
    material_facts: $("#cc-facts").value,
    legal_issues: $("#cc-issues").value,
    decision: $("#cc-decision").value,
    ratio_decidendi: $("#cc-ratio").value,
    obiter_dicta: $("#cc-obiter").value,
    seo_title: $("#cc-seo-title").value,
    meta_description: $("#cc-meta-description").value,
    indexable: $("#cc-indexable").checked
  };
}

function updatePreview() {
  const slug = $("#cc-slug").value || slugify($("#cc-name").value);
  const name = $("#cc-name").value || "Case name";
  const citation = $("#cc-citation").value;
  const title = $("#cc-seo-title").value || `${name}${citation ? ` ${citation}` : ""} — Case Summary, Facts and Ratio | Fire Counsel Ai`;
  const description = $("#cc-meta-description").value
    || String($("#cc-summary").value || "").replace(/\s+/g, " ").slice(0, 158)
    || `${name}${citation ? ` (${citation})` : ""} — facts, legal issues, decision and ratio decidendi on the Fire Counsel Ai Case Portal.`;
  $("#case-preview-url").textContent = `firecounselai.com.ng › cases › ${slug}`;
  $("#case-preview-title").textContent = title;
  $("#case-preview-description").textContent = description;
  const warnings = [];
  if (!$("#cc-name").value.trim()) warnings.push("a case name is required");
  if (!$("#cc-summary").value.trim()) warnings.push("add a headnote so Google has something to quote");
  if (!$("#cc-court").value.trim()) warnings.push("no court");
  if (!$("#cc-year").value) warnings.push("no year");
  if (!pendingFile && !$("#cc-file-info").textContent.includes("Current file")) warnings.push("no judgment PDF attached");
  $("#case-warnings").textContent = warnings.length ? `Warnings: ${warnings.join("; ")}.` : "Ready to publish.";
}

async function uploadPdf(file) {
  const status = $("#cc-pdf-status");
  status.textContent = "Uploading and reading the judgment text…";
  try {
    const response = await authClient.apiRequest(`/api/v1/admin/cases/${editingId}/pdf`, {
      method: "POST",
      headers: { "Content-Type": "application/pdf", "X-File-Name": file.name || "judgment.pdf" },
      body: file
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(body.error || `Upload failed (${response.status}).`);
    const pages = body.file?.pages ? `, ${body.file.pages} pages` : "";
    status.textContent = `Saved to ${body.file?.storage || "the server"}${pages}. ${Number(body.extracted_characters || 0).toLocaleString()} characters indexed for Google and the AI.`;
    if (body.warning) status.textContent += ` ${body.warning}`;
    $("#cc-file-info").textContent = `Current file: ${body.data?.pdf_file_name || file.name} (${body.file?.storage || "stored"}).`;
    $("#case-remove-pdf").hidden = false;
  } catch (error) {
    status.textContent = error.message;
    throw error;
  }
}

async function handleAdminState(state) {
  if (state === "verified") {
    // The auth module can verify before this deferred module has loaded. Handle
    // both the current status and later events so the Cases tab never stays
    // disabled because its initial event was missed.
    if (!authClient) authClient = await import("./firebase/auth-client.mjs");
    verified = true;
    setEnabled(true);
    await load();
  } else {
    // Checking, claimable, denied, signed-out and offline states must not leave
    // a previously verified Cases panel enabled for a different session.
    verified = false;
    setEnabled(false);
  }
}

document.addEventListener("fire-counsel:admin-state", (event) => {
  void handleAdminState(event.detail?.state);
});
if ($("#admin-auth-status")?.dataset.state === "verified") {
  void handleAdminState("verified");
}

document.addEventListener("fire-counsel:admin-panel", (event) => {
  if (event.detail?.panel === "cases" && verified) load();
});

$("#case-new")?.addEventListener("click", () => fillForm(null));
$("#case-refresh")?.addEventListener("click", load);
$("#case-status-filter")?.addEventListener("change", load);
let searchTimer;
$("#case-search")?.addEventListener("input", () => { clearTimeout(searchTimer); searchTimer = setTimeout(load, 350); });
$("#case-cancel")?.addEventListener("click", () => { $("#case-form").hidden = true; });
$("#case-preview-toggle")?.addEventListener("click", () => {
  const box = $("#case-preview");
  box.hidden = !box.hidden;
  updatePreview();
});
for (const id of ["cc-name", "cc-citation", "cc-slug", "cc-seo-title", "cc-meta-description", "cc-summary"]) {
  $(`#${id}`)?.addEventListener("input", updatePreview);
}
$("#cc-name")?.addEventListener("input", () => {
  const slug = $("#cc-slug");
  if (!editingId && slug.dataset.touched !== "1") slug.value = slugify($("#cc-name").value);
});
$("#cc-slug")?.addEventListener("input", (event) => { event.target.dataset.touched = "1"; updatePreview(); });

$("#cc-pdf")?.addEventListener("change", (event) => {
  const file = event.target.files?.[0] || null;
  pendingFile = file;
  $("#cc-pdf-status").textContent = file
    ? `${file.name} · ${(file.size / (1024 * 1024)).toFixed(1)} MB — saved when you press “Save case”.`
    : "";
  updatePreview();
});

$("#case-form")?.addEventListener("submit", async (event) => {
  event.preventDefault();
  const status = $("#case-form-status");
  status.textContent = "Saving…";
  try {
    const body = editingId
      ? await api(`/api/v1/admin/cases/${editingId}`, { method: "PUT", body: JSON.stringify(payload()) })
      : await api("/api/v1/admin/cases", { method: "POST", body: JSON.stringify(payload()) });
    editingId = body.data.id;
    if (pendingFile) await uploadPdf(pendingFile);
    pendingFile = null;
    $("#cc-pdf").value = "";
    const url = body.data.portal_status === "published" ? `/cases/${body.data.slug}` : "";
    $("#case-view-public").hidden = !url;
    if (url) $("#case-view-public").href = url;
    status.textContent = url ? `Saved. Public page: ${url}` : "Saved as a draft. Set the status to Published to make it public.";
    await load();
  } catch (error) {
    status.textContent = error.message;
  }
});

$("#case-remove-pdf")?.addEventListener("click", async () => {
  if (!editingId || !window.confirm("Remove the judgment PDF from this case? The case page keeps its written sections.")) return;
  try {
    const response = await authClient.apiRequest(`/api/v1/admin/cases/${editingId}/pdf`, { method: "DELETE" });
    if (!response.ok && response.status !== 204) throw new Error(`Remove failed (${response.status}).`);
    $("#cc-pdf-status").textContent = "PDF removed.";
    $("#cc-file-info").textContent = "No PDF attached yet.";
    $("#case-remove-pdf").hidden = true;
    await load();
  } catch (error) {
    $("#cc-pdf-status").textContent = error.message;
  }
});

$("#case-delete")?.addEventListener("click", async () => {
  if (!editingId || !window.confirm("Delete this case permanently? Its public page will stop working.")) return;
  try {
    await api(`/api/v1/admin/cases/${editingId}`, { method: "DELETE" });
    $("#case-form").hidden = true;
    await load();
  } catch (error) {
    $("#case-form-status").textContent = error.message;
  }
});

document.addEventListener("click", async (event) => {
  const button = event.target.closest("[data-edit-case]");
  if (!button) return;
  try {
    const record = (await api(`/api/v1/admin/cases/${button.dataset.editCase}`)).data;
    fillForm(record);
  } catch (error) {
    $("#cases-summary").textContent = error.message;
  }
});

// Publish straight from the list: the case keeps everything already saved and
// just moves from draft to published, so its page goes live at /cases/<slug>.
document.addEventListener("click", async (event) => {
  const button = event.target.closest("[data-publish-case]");
  if (!button) return;
  const id = button.dataset.publishCase;
  const row = cases.find((item) => String(item.id) === String(id));
  if (!window.confirm(`Publish “${row?.case_name || "this case"}”? It becomes public and searchable.`)) return;
  button.disabled = true;
  button.textContent = "Publishing…";
  try {
    const record = (await api(`/api/v1/admin/cases/${id}`)).data;
    const saved = (await api(`/api/v1/admin/cases/${id}`, { method: "PUT", body: JSON.stringify({ ...record, portal_status: "published" }) })).data;
    $("#cases-summary").textContent = `Published: /cases/${saved.slug}`;
    await load();
  } catch (error) {
    button.disabled = false;
    button.textContent = "Publish";
    $("#cases-summary").textContent = error.message;
  }
});

// One click loads the bundled landmark set as drafts for review. Nothing goes
// public here; publishing is still a separate, deliberate click.
$("#case-import-starter")?.addEventListener("click", async (event) => {
  if (!window.confirm("Load the bundled landmark cases as drafts? Cases already in the list are skipped.")) return;
  const button = event.currentTarget;
  const summary = $("#cases-summary");
  button.disabled = true;
  const label = button.textContent;
  button.textContent = "Loading…";
  try {
    const data = (await api("/api/v1/admin/cases/import-starter", { method: "POST" })).data;
    summary.textContent = `${data.inserted} draft${data.inserted === 1 ? "" : "s"} loaded, ${data.skipped} already present. Review each draft, then press Publish.`;
    if ($("#case-status-filter")) $("#case-status-filter").value = "draft";
    await load();
  } catch (error) {
    summary.textContent = error.message;
  } finally {
    button.disabled = false;
    button.textContent = label;
  }
});

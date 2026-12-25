// Admin Studio → Publications. Create, edit, publish, unpublish and delete
// public articles. Every call goes through the server, which verifies the
// Firebase admin claim. Featured images upload to Supabase Storage when the
// server has it configured, otherwise to the existing Neon media store.
const $ = (selector) => document.querySelector(selector);
const escapeHTML = (value) => String(value ?? "").replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]);

let authClient = null;
let verified = false;
let editingId = null;
let articles = [];

async function api(path, options = {}) {
  const response = await authClient.apiRequest(path, options);
  let body = {};
  try { body = await response.json(); } catch { body = {}; }
  if (!response.ok) throw new Error(body.error || `Request failed (${response.status}).`);
  return body;
}

function slugify(title) {
  return String(title || "").normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 120) || "article";
}

function setEnabled(on) {
  for (const id of ["#publication-new", "#publication-search", "#publication-status-filter", "#publication-refresh"]) {
    const node = $(id); if (node) node.disabled = !on;
  }
  const status = $("#publications-panel-status");
  if (status) status.textContent = on ? "LIVE · SAVED IN NEON" : "SIGN IN AS ADMIN";
}

function renderList() {
  const tbody = $("#publication-rows");
  if (!tbody) return;
  $("#publications-summary").textContent = `${articles.length} article${articles.length === 1 ? "" : "s"} shown.`;
  tbody.innerHTML = articles.length ? articles.map((a) => `<tr>
    <td><strong>${escapeHTML(a.title)}</strong><br><small>/publications/${escapeHTML(a.slug)} · ${escapeHTML(a.author_name || "")}</small></td>
    <td>${escapeHTML(a.status)}</td><td>${escapeHTML(a.category)}</td><td>${Number(a.views || 0).toLocaleString()}</td>
    <td>${a.updated_at ? new Date(a.updated_at).toLocaleDateString() : ""}</td>
    <td><button type="button" class="button button-light" data-edit-publication="${a.id}">Edit</button>
    ${a.status === "published" ? `<a class="button button-light" href="/publications/${escapeHTML(a.slug)}" target="_blank" rel="noopener">View ↗</a>` : ""}</td></tr>`).join("")
    : `<tr><td colspan="6">No articles yet. Press “New article”.</td></tr>`;
}

async function load() {
  if (!verified) return;
  try {
    const params = new URLSearchParams();
    if ($("#publication-search")?.value.trim()) params.set("q", $("#publication-search").value.trim());
    if ($("#publication-status-filter")?.value) params.set("status", $("#publication-status-filter").value);
    articles = (await api(`/api/v1/admin/publications?${params}`)).data.articles;
    renderList();
  } catch (error) { $("#publications-summary").textContent = error.message; }
}

async function loadAnalytics() {
  if (!verified) return;
  try {
    const { data } = await api("/api/v1/admin/publications/analytics");
    const box = $("#publication-analytics");
    box.hidden = false;
    $("#publication-analytics-summary").textContent = `${data.totals.total} articles (${data.totals.published} published) · ${Number(data.totals.views).toLocaleString()} recorded views.`;
    const shares = data.by_platform.filter((row) => row.kind !== "view");
    $("#publication-analytics-detail").innerHTML =
      (shares.length ? `<p>Shares (30 days): ${shares.map((row) => `${escapeHTML(row.platform || "other")} × ${row.count}`).join(" · ")}</p>` : "<p>No shares recorded yet.</p>") +
      (data.top_articles.length ? `<p>Most viewed: ${data.top_articles.map((a) => `${escapeHTML(a.title)} (${Number(a.views || 0).toLocaleString()})`).join(" · ")}</p>` : "");
  } catch { /* analytics are best-effort */ }
}

function fillForm(article) {
  editingId = article?.id || null;
  $("#publication-form-eyebrow").textContent = article ? "EDIT ARTICLE" : "NEW ARTICLE";
  $("#publication-form-title").textContent = article ? "Edit article" : "Write an article";
  $("#publication-delete").hidden = !article;
  $("#pub-title").value = article?.title || "";
  $("#pub-slug").value = article?.slug || "";
  $("#pub-category").value = article?.category || "General";
  $("#pub-status").value = article?.status || "draft";
  $("#pub-author").value = article?.author_name || "Fire Counsel AI";
  $("#pub-author-role").value = article?.author_role || "";
  $("#pub-jurisdiction").value = article?.jurisdiction || "Nigeria";
  $("#pub-legal-subject").value = article?.legal_subject || "";
  $("#pub-excerpt").value = article?.excerpt || "";
  $("#pub-content").value = article?.content_markdown || "";
  $("#pub-image-url").value = article?.featured_image_url || "";
  $("#pub-image-alt").value = article?.featured_image_alt || "";
  $("#pub-seo-title").value = article?.seo_title || "";
  $("#pub-meta-description").value = article?.meta_description || "";
  $("#pub-primary-keyword").value = article?.primary_keyword || "";
  $("#pub-search-intent").value = article?.search_intent || "";
  $("#pub-secondary-keywords").value = (article?.secondary_keywords || []).join(", ");
  $("#pub-related-phrases").value = (article?.related_phrases || []).join(", ");
  $("#pub-authorities").value = (article?.authorities || []).join(", ");
  $("#pub-featured").checked = Boolean(article?.featured);
  $("#pub-indexable").checked = article?.indexable !== false;
  $("#publication-form").hidden = false;
  updatePreview();
}

function updatePreview() {
  const title = $("#pub-title").value || "Untitled article";
  const slug = $("#pub-slug").value || slugify(title);
  const description = $("#pub-meta-description").value || $("#pub-excerpt").value || "Legal study article from Fire Counsel AI.";
  $("#preview-url").textContent = `fire-counsel-2.onrender.com/publications/${slug}`;
  $("#preview-url").href = `/publications/${slug}`;
  $("#preview-title").textContent = $("#pub-seo-title").value || `${title} | Fire Counsel AI Publications`;
  $("#preview-description").textContent = description;
  $("#preview-social-title").textContent = title;
  $("#preview-social-description").textContent = description;
  const img = $("#preview-image");
  if ($("#pub-image-url").value) { img.src = $("#pub-image-url").value; img.hidden = false; } else { img.hidden = true; }
  const warnings = [];
  if (!$("#pub-title").value.trim()) warnings.push("title missing");
  if (!$("#pub-content").value.trim()) warnings.push("content missing");
  if (!$("#pub-image-url").value) warnings.push("no featured image (a fallback image will be used)");
  if (!$("#pub-seo-title").value.trim()) warnings.push("SEO title will be auto-generated");
  if (!$("#pub-meta-description").value.trim()) warnings.push("meta description will be auto-generated");
  if (!$("#pub-primary-keyword").value.trim()) warnings.push("no primary keyword");
  $("#publication-warnings").textContent = warnings.length ? `Warnings: ${warnings.join("; ")}.` : "Ready to publish.";
}

function payload() {
  return {
    title: $("#pub-title").value, slug: $("#pub-slug").value, category: $("#pub-category").value,
    status: $("#pub-status").value, author_name: $("#pub-author").value, author_role: $("#pub-author-role").value,
    jurisdiction: $("#pub-jurisdiction").value, legal_subject: $("#pub-legal-subject").value,
    excerpt: $("#pub-excerpt").value, content_markdown: $("#pub-content").value,
    featured_image_url: $("#pub-image-url").value || null, featured_image_alt: $("#pub-image-alt").value,
    seo_title: $("#pub-seo-title").value, meta_description: $("#pub-meta-description").value,
    primary_keyword: $("#pub-primary-keyword").value, search_intent: $("#pub-search-intent").value,
    secondary_keywords: $("#pub-secondary-keywords").value, related_phrases: $("#pub-related-phrases").value,
    authorities: $("#pub-authorities").value, featured: $("#pub-featured").checked, indexable: $("#pub-indexable").checked
  };
}

$("#pub-ai-draft")?.addEventListener("click", async () => {
  if (!verified || !authClient) return;
  const status = $("#pub-ai-status");
  const button = $("#pub-ai-draft");
  const title = $("#pub-title").value.trim();
  const existingContent = $("#pub-content").value.trim();
  if (!title && !existingContent) {
    status.textContent = "Enter an article title first so Victorious AI knows what to write about.";
    return;
  }
  button.disabled = true;
  status.textContent = "Drafting article with Victorious AI…";
  try {
    const { data } = await api("/api/v1/admin/ai/author", {
      method: "POST",
      body: JSON.stringify({
        task: "publication_article",
        title: title || "Nigerian Legal Education Article",
        instructions: existingContent
          ? "Improve and polish this legal article while preserving accuracy and clear markdown headings. Also suggest a concise 2-sentence excerpt."
          : "Write a clear, accurate Nigerian legal education article in Markdown with headings, an engaging introduction, doctrinal analysis (never inventing unverified case citations), and a concise 2-sentence excerpt.",
        text: existingContent,
        context: `Category: ${$("#pub-category").value || "General"} | Jurisdiction: ${$("#pub-jurisdiction").value || "Nigeria"}`
      })
    });
    if (data?.text) {
      $("#pub-content").value = data.text;
      if (!$("#pub-excerpt").value.trim()) {
        $("#pub-excerpt").value = data.text.replace(/^#+\s*/gm, "").split(/\n\n+/).map((s) => s.trim()).filter(Boolean).slice(0, 2).join(" ").slice(0, 280);
      }
      if (!$("#pub-meta-description").value.trim()) {
        $("#pub-meta-description").value = ($("#pub-excerpt").value || data.text).replace(/^#+\s*/gm, "").replace(/\s+/g, " ").trim().slice(0, 160);
      }
      updatePreview();
    }
    status.textContent = `Drafted via ${data?.provider || "victorious"}${data?.notes ? ` · ${data.notes}` : ""}. Review carefully before saving.`;
  } catch (error) {
    status.textContent = error.message;
  } finally {
    button.disabled = !verified;
  }
});

document.addEventListener("fire-counsel:admin-state", async (event) => {
  const state = event.detail?.state;
  if (state === "verified") {
    authClient = await import("./firebase/auth-client.mjs");
    verified = true;
    setEnabled(true);
    await load();
    await loadAnalytics();
  } else if (state === "denied" || state === "offline") {
    verified = false; setEnabled(false);
  }
});

document.addEventListener("fire-counsel:admin-panel", (event) => {
  if (event.detail?.panel === "publications" && verified) { load(); loadAnalytics(); }
});

$("#publication-new")?.addEventListener("click", () => fillForm(null));
$("#publication-refresh")?.addEventListener("click", load);
$("#publication-status-filter")?.addEventListener("change", load);
let searchTimer;
$("#publication-search")?.addEventListener("input", () => { clearTimeout(searchTimer); searchTimer = setTimeout(load, 350); });
$("#publication-cancel")?.addEventListener("click", () => { $("#publication-form").hidden = true; });
$("#publication-preview-toggle")?.addEventListener("click", () => { const box = $("#publication-preview"); box.hidden = !box.hidden; updatePreview(); });
["pub-title", "pub-slug", "pub-seo-title", "pub-meta-description", "pub-excerpt", "pub-image-url"].forEach((id) => {
  $("#" + id)?.addEventListener("input", updatePreview);
});
$("#pub-title")?.addEventListener("input", () => {
  const slug = $("#pub-slug");
  if (!editingId && !slug.dataset.touched) slug.value = slugify($("#pub-title").value);
});
$("#pub-slug")?.addEventListener("input", (event) => { event.target.dataset.touched = "1"; updatePreview(); });

$("#pub-image")?.addEventListener("change", async (event) => {
  const file = event.target.files?.[0];
  if (!file) return;
  const status = $("#pub-image-status");
  status.textContent = "Uploading…";
  try {
    const response = await authClient.apiRequest("/api/v1/admin/publications/images", {
      method: "POST", headers: { "Content-Type": file.type }, body: file
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(body.error || `Upload failed (${response.status}).`);
    $("#pub-image-url").value = body.data.url;
    status.textContent = `Uploaded to ${body.data.storage}.`;
    updatePreview();
  } catch (error) { status.textContent = error.message; }
});

$("#publication-form")?.addEventListener("submit", async (event) => {
  event.preventDefault();
  const status = $("#publication-form-status");
  status.textContent = "Saving…";
  try {
    const body = editingId
      ? await api(`/api/v1/admin/publications/${editingId}`, { method: "PUT", body: JSON.stringify(payload()) })
      : await api("/api/v1/admin/publications", { method: "POST", body: JSON.stringify(payload()) });
    status.textContent = body.canonical_url ? `Saved. Public URL: ${body.canonical_url}` : "Saved.";
    $("#publication-form").hidden = true;
    await load();
    await loadAnalytics();
  } catch (error) { status.textContent = error.message; }
});

$("#publication-delete")?.addEventListener("click", async () => {
  if (!editingId || !window.confirm("Delete this article permanently? Its public URL will stop working.")) return;
  try {
    await api(`/api/v1/admin/publications/${editingId}`, { method: "DELETE" });
    $("#publication-form").hidden = true;
    await load();
  } catch (error) { $("#publication-form-status").textContent = error.message; }
});

document.addEventListener("click", async (event) => {
  const button = event.target.closest("[data-edit-publication]");
  if (!button) return;
  try {
    const article = (await api(`/api/v1/admin/publications/${button.dataset.editPublication}`)).data;
    fillForm(article);
  } catch (error) { $("#publications-summary").textContent = error.message; }
});

// Admin Studio → Publications. Create, edit, publish, unpublish and delete
// public articles. Every call goes through the server, which verifies the
// Firebase admin claim. Featured images upload to Supabase Storage when the
// server has it configured, otherwise to the existing Neon media store.
//
// An article can also start from an uploaded file: PDF, Word (.docx) or
// text is read on the server and fills this form (title, excerpt, content,
// suggested category and hashtags) for the admin to check and complete.
// The AI check button asks the server for grammar fixes, a corrected draft
// and better hashtags/SEO — suggestions only, applied on the admin's click.
const $ = (selector) => document.querySelector(selector);
import { escapeHTML } from "./admin-escape.mjs";

let authClient = null;
let verified = false;
let editingId = null;
let articles = [];
let pendingSource = null;
let lastAssist = null;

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

/** “NigerianLaw” → “Nigerian Law” for the hashtags text field. */
function humaniseTag(tag) {
  return String(tag || "").replace(/^#/, "").replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2");
}

/** Mirror of the server hashtag format, for the live “#Chip” preview. */
function toHashtag(phrase) {
  const words = String(phrase || "").normalize("NFKD").replace(/[̀-ͯ]/g, "")
    .replace(/&/g, " and ").replace(/#/g, " ").split(/[^A-Za-z0-9]+/).filter(Boolean)
    .map((w) => {
      if (w.length < 2) return w.toUpperCase();
      if (/[a-z][A-Z]/.test(w)) return w.charAt(0).toUpperCase() + w.slice(1);
      return w.charAt(0).toUpperCase() + w.slice(1).toLowerCase();
    });
  const tag = words.join("").slice(0, 60);
  return /^[A-Za-z0-9]+$/.test(tag) && /[A-Za-z]/.test(tag) ? tag : null;
}

function hashtagPhrasesFromField() {
  return $("#pub-hashtags") ? [...new Set(
    String($("#pub-hashtags").value || "").split(/[,;]+/).map((p) => p.trim()).filter(Boolean)
  )] : [];
}

function updateHashtagPreview() {
  const node = $("#pub-hashtags-preview");
  if (!node) return;
  const tags = hashtagPhrasesFromField().map(toHashtag).filter(Boolean);
  node.textContent = tags.length ? `On the article: ${tags.map((t) => `#${t}`).join(" ")}` : "";
}

function setEnabled(on) {
  for (const id of ["#publication-new", "#publication-upload", "#publication-search", "#publication-status-filter", "#publication-refresh"]) {
    const node = $(id); if (node) node.disabled = !on;
  }
  const status = $("#publications-panel-status");
  if (status) status.textContent = on ? "LIVE · SAVED IN NEON" : "SIGN IN AS ADMIN";
}

function renderList() {
  const tbody = $("#publication-rows");
  if (!tbody) return;
  $("#publications-summary").textContent = `${articles.length} article${articles.length === 1 ? "" : "s"} shown.`;
  tbody.innerHTML = articles.length ? articles.map((a) => {
    const tags = (a.hashtags || []).slice(0, 3).map((t) => `#${escapeHTML(t)}`).join(" ");
    return `<tr>
    <td><strong>${escapeHTML(a.title)}</strong><br><small>/publications/${escapeHTML(a.slug)} · ${escapeHTML(a.author_name || "")}${tags ? `<br>${tags}` : ""}${a.source_file_name ? `<br>From file: ${escapeHTML(a.source_file_name)}` : ""}</small></td>
    <td>${a.status === "published" ? `<strong>${escapeHTML(a.status)}</strong>` : escapeHTML(a.status)}</td><td>${escapeHTML(a.category)}</td><td>${Number(a.views || 0).toLocaleString()}</td>
    <td>${a.updated_at ? new Date(a.updated_at).toLocaleDateString() : ""}</td>
    <td><button type="button" class="button button-light" data-edit-publication="${a.id}">Edit</button>
    ${a.status === "published"
      ? `<a class="button button-light" href="/publications/${escapeHTML(a.slug)}" target="_blank" rel="noopener">View ↗</a> <button type="button" class="button button-light" data-unpublish-publication="${a.id}">Unpublish</button>`
      : `<button type="button" class="button button-primary" data-publish-publication="${a.id}">Publish</button>`}</td></tr>`;
  }).join("")
    : `<tr><td colspan="6">No articles yet. Press “New article” or upload a PDF/Word file.</td></tr>`;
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

function resetAiResults() {
  lastAssist = null;
  const box = $("#publication-ai-results");
  if (box) box.hidden = true;
  const status = $("#publication-ai-status");
  if (status) status.textContent = "";
  for (const id of ["#publication-ai-grammar", "#publication-ai-hashtags"]) {
    const node = $(id); if (node) node.innerHTML = "";
  }
  for (const id of ["#publication-ai-apply-corrected", "#publication-ai-apply-seo"]) {
    const node = $(id); if (node) node.hidden = true;
  }
}

function fillForm(article) {
  editingId = article?.id || null;
  pendingSource = article?.source_file_name
    ? { file_name: article.source_file_name, format: article.source_format || null }
    : null;
  $("#publication-form-eyebrow").textContent = article ? "EDIT ARTICLE" : "NEW ARTICLE";
  $("#publication-form-title").textContent = article ? "Edit article" : "Write an article";
  $("#publication-delete").hidden = !article;
  $("#pub-title").value = article?.title || "";
  $("#pub-slug").value = article?.slug || "";
  if ($("#pub-slug")) $("#pub-slug").dataset.touched = article ? "1" : "";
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
  const previewImage = $("#pub-image-preview");
  if (previewImage) {
    previewImage.hidden = !article?.featured_image_url;
    if (article?.featured_image_url) previewImage.src = article.featured_image_url;
  }
  $("#pub-seo-title").value = article?.seo_title || "";
  $("#pub-meta-description").value = article?.meta_description || "";
  $("#pub-primary-keyword").value = article?.primary_keyword || "";
  $("#pub-search-intent").value = article?.search_intent || "";
  $("#pub-secondary-keywords").value = (article?.secondary_keywords || []).join(", ");
  $("#pub-related-phrases").value = (article?.related_phrases || []).join(", ");
  $("#pub-authorities").value = (article?.authorities || []).join(", ");
  $("#pub-hashtags").value = (article?.hashtags || []).map(humaniseTag).join(", ");
  $("#pub-featured").checked = Boolean(article?.featured);
  $("#pub-indexable").checked = article?.indexable !== false;
  const fileStatus = $("#pub-file-status");
  if (fileStatus) {
    fileStatus.textContent = article?.source_file_name
      ? `This article was started from "${article.source_file_name}". Edit anything below, or upload a new file to replace the text.`
      : "";
  }
  const imageStatus = $("#pub-image-status");
  if (imageStatus) imageStatus.textContent = "";
  resetAiResults();
  $("#publication-form").hidden = false;
  updateHashtagPreview();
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
  if (!$("#pub-content").value.trim()) warnings.push("content missing (upload a PDF/Word file above, or type here)");
  if (!$("#pub-image-url").value) warnings.push("no featured image (a fallback image will be used)");
  if (!$("#pub-seo-title").value.trim()) warnings.push("SEO title will be auto-generated");
  if (!$("#pub-meta-description").value.trim()) warnings.push("meta description will be auto-generated");
  if (!$("#pub-primary-keyword").value.trim()) warnings.push("no primary keyword");
  if (!$("#pub-hashtags")?.value.trim()) warnings.push("no hashtags yet — the AI check can suggest them");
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
    authorities: $("#pub-authorities").value, hashtags: $("#pub-hashtags").value,
    source_file_name: pendingSource?.file_name || null, source_format: pendingSource?.format || null,
    featured: $("#pub-featured").checked, indexable: $("#pub-indexable").checked
  };
}

/** Full update payload built from an already-listed article, for the
 * one-tap Publish/Unpublish row actions (no need to open the edit form
 * just to flip the status — the usual reason a finished article stays
 * an invisible draft). */
function payloadFromArticle(article, status) {
  return {
    title: article.title, slug: article.slug, category: article.category, status,
    author_name: article.author_name, author_role: article.author_role,
    jurisdiction: article.jurisdiction, legal_subject: article.legal_subject,
    excerpt: article.excerpt, content_markdown: article.content_markdown,
    featured_image_url: article.featured_image_url, featured_image_alt: article.featured_image_alt,
    seo_title: article.seo_title, meta_description: article.meta_description,
    primary_keyword: article.primary_keyword, search_intent: article.search_intent,
    secondary_keywords: article.secondary_keywords, related_phrases: article.related_phrases,
    authorities: article.authorities, hashtags: article.hashtags,
    source_file_name: article.source_file_name, source_format: article.source_format,
    featured: article.featured, indexable: article.indexable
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
$("#publication-upload")?.addEventListener("click", () => {
  fillForm(null);
  $("#pub-file")?.click();
});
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
$("#pub-hashtags")?.addEventListener("input", () => { updateHashtagPreview(); updatePreview(); });

// --- Start from an uploaded PDF / Word file ---------------------------------
$("#pub-file")?.addEventListener("change", async (event) => {
  const file = event.target.files?.[0];
  if (!file) return;
  const status = $("#pub-file-status");
  event.target.value = "";
  if (!verified || !authClient) { status.textContent = "Sign in as admin first."; return; }
  if ($("#pub-content").value.trim()
    && !window.confirm("Replace the current article text with the uploaded file? Your other details stay as they are.")) {
    status.textContent = "Upload cancelled — the current text was kept.";
    return;
  }
  status.textContent = `Reading “${file.name}”…`;
  try {
    const response = await authClient.apiRequest("/api/v1/admin/publications/import", {
      method: "POST",
      headers: { "Content-Type": file.type || "application/octet-stream", "X-File-Name": encodeURIComponent(file.name) },
      body: file
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(body.error || `Upload failed (${response.status}).`);
    const draft = body.data;
    pendingSource = { file_name: draft.file_name, format: draft.format };
    if (draft.title_suggestion) {
      $("#pub-title").value = draft.title_suggestion;
      const slug = $("#pub-slug");
      if (!editingId) { slug.value = draft.slug_suggestion || slugify(draft.title_suggestion); slug.dataset.touched = ""; }
    }
    if (draft.excerpt_suggestion) $("#pub-excerpt").value = draft.excerpt_suggestion;
    if (draft.category_suggestion) $("#pub-category").value = draft.category_suggestion;
    $("#pub-content").value = draft.content_markdown || "";
    $("#pub-hashtags").value = (draft.suggested_hashtags || []).map(humaniseTag).join(", ");
    resetAiResults();
    const pages = draft.page_count ? `, ${draft.page_count} page${draft.page_count === 1 ? "" : "s"}` : "";
    status.textContent = `Filled from ${draft.file_name} (${String(draft.format).toUpperCase()}${pages}, ${Number(draft.characters || 0).toLocaleString()} characters). Now check the details below, add a featured image if you like, then Save / Publish.`
      + (draft.warnings?.length ? ` ${draft.warnings.join(" ")}` : "");
    updateHashtagPreview();
    updatePreview();
  } catch (error) { status.textContent = error.message; }
});

// --- Featured image upload (photo file, no typing a URL) --------------------
async function uploadImageFile(file) {
  const response = await authClient.apiRequest("/api/v1/admin/publications/images", {
    method: "POST", headers: { "Content-Type": file.type }, body: file
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.error || `Upload failed (${response.status}).`);
  return body.data;
}

function altFromFileName(name) {
  return String(name || "").replace(/\.[^.]+$/, "").replace(/[-_]+/g, " ").replace(/\s+/g, " ").trim();
}

$("#pub-image")?.addEventListener("change", async (event) => {
  const file = event.target.files?.[0];
  if (!file) return;
  const status = $("#pub-image-status");
  status.textContent = "Uploading…";
  try {
    const data = await uploadImageFile(file);
    $("#pub-image-url").value = data.url;
    if (!$("#pub-image-alt").value.trim()) $("#pub-image-alt").value = altFromFileName(file.name);
    const preview = $("#pub-image-preview");
    if (preview) { preview.src = data.url; preview.hidden = false; }
    status.textContent = `Uploaded to ${data.storage}.`;
    updatePreview();
  } catch (error) { status.textContent = error.message; }
});

// --- Picture inside the article text ----------------------------------------
$("#pub-inline-image")?.addEventListener("change", async (event) => {
  const file = event.target.files?.[0];
  if (!file) return;
  const status = $("#pub-inline-image-status");
  status.textContent = "Uploading picture…";
  try {
    const data = await uploadImageFile(file);
    const alt = altFromFileName(file.name) || "Article image";
    const markdown = `![${alt}](${data.url})`;
    const content = $("#pub-content");
    const start = typeof content.selectionStart === "number" ? content.selectionStart : content.value.length;
    const end = typeof content.selectionEnd === "number" ? content.selectionEnd : start;
    const needsBreaksBefore = start > 0 && !/\n\s*$/.test(content.value.slice(0, start));
    const insertion = `${needsBreaksBefore ? "\n\n" : ""}${markdown}\n\n`;
    content.value = `${content.value.slice(0, start)}${insertion}${content.value.slice(end)}`;
    content.focus();
    content.setSelectionRange(start + insertion.length, start + insertion.length);
    status.textContent = `Picture inserted into the article text (stored in ${data.storage}).`;
    updatePreview();
  } catch (error) { status.textContent = error.message; }
  event.target.value = "";
});

// --- AI check: grammar + hashtags + SEO -------------------------------------
function replaceFirst(text, original, suggestion) {
  const index = text.indexOf(original);
  if (index < 0) return null;
  return `${text.slice(0, index)}${suggestion}${text.slice(index + original.length)}`;
}

function renderAssist(data) {
  lastAssist = data;
  const box = $("#publication-ai-results");
  const summary = $("#publication-ai-summary");
  const grammarBox = $("#publication-ai-grammar");
  const tagsBox = $("#publication-ai-hashtags");
  box.hidden = false;
  const corrections = data.grammar_suggestions?.length || 0;
  const providerLabels = { victorious: "Victorious AI", gemini: "Admin Gemini", cloudflare: "Admin Cloudflare", groq: "Admin Groq" };
  const providerLabel = providerLabels[data.provider] || data.provider || "Victorious AI";
  summary.textContent = `Victorious AI suggestions ready (${providerLabel}${data.model ? ` · ${data.model}` : ""}): ${corrections} grammar fix${corrections === 1 ? "" : "es"}, ${(data.hashtags || []).length} hashtags. Nothing is changed until you apply it.`;
  grammarBox.innerHTML = corrections
    ? `<p><strong>Grammar suggestions</strong></p>` + data.grammar_suggestions.map((fix, index) =>
      `<div class="fc-row"><span>“${escapeHTML(fix.original)}” → “${escapeHTML(fix.suggestion)}” <small>${escapeHTML(fix.reason || "")}</small></span><button type="button" class="button button-light" data-ai-fix="${index}">Apply</button></div>`).join("")
    : `<p class="fc-status">No grammar problems spotted. Nice work.</p>`;
  tagsBox.innerHTML = (data.hashtags || []).length
    ? `<p><strong>Suggested hashtags</strong> <small>(click to add to the Hashtags field)</small></p><p>${
      data.hashtags.map((tag) => `<button type="button" class="button button-light" data-ai-hashtag="${escapeHTML(tag)}">#${escapeHTML(tag)}</button>`).join(" ")
    }</p>`
      + (data.suggested_primary_keyword ? `<p class="fc-status">Suggested primary keyword: ${escapeHTML(data.suggested_primary_keyword)}</p>` : "")
    : "";
  $("#publication-ai-apply-corrected").hidden = !data.corrected_content_markdown;
  $("#publication-ai-apply-seo").hidden = !(
    (data.hashtags || []).length || data.suggested_primary_keyword || data.suggested_seo_title
    || data.suggested_meta_description || data.suggested_secondary_keywords?.length
  );
  if (data.warnings?.length) summary.textContent += ` ${data.warnings.join(" ")}`;
}

$("#publication-ai-check")?.addEventListener("click", async () => {
  const status = $("#publication-ai-status");
  const button = $("#publication-ai-check");
  if (!$("#pub-content").value.trim() && !$("#pub-title").value.trim()) {
    status.textContent = "Write or upload some article text first, then run the AI check.";
    return;
  }
  button.disabled = true;
  status.textContent = "Victorious AI is reading your article… (this can take a minute)";
  try {
    const body = await api("/api/v1/admin/publications/ai-assist", {
      method: "POST",
      body: JSON.stringify({
        title: $("#pub-title").value, content_markdown: $("#pub-content").value,
        excerpt: $("#pub-excerpt").value, category: $("#pub-category").value,
        primary_keyword: $("#pub-primary-keyword").value,
        secondary_keywords: $("#pub-secondary-keywords").value,
        related_phrases: $("#pub-related-phrases").value,
        legal_subject: $("#pub-legal-subject").value,
        meta_description: $("#pub-meta-description").value
      })
    });
    renderAssist(body.data);
    status.textContent = "";
  } catch (error) {
    status.textContent = error.message;
  } finally {
    button.disabled = false;
  }
});

$("#publication-ai-results")?.addEventListener("click", (event) => {
  const fixButton = event.target.closest("[data-ai-fix]");
  if (fixButton && lastAssist) {
    const fix = lastAssist.grammar_suggestions?.[Number(fixButton.dataset.aiFix)];
    const content = $("#pub-content");
    const replaced = fix ? replaceFirst(content.value, fix.original, fix.suggestion) : null;
    if (replaced == null) {
      $("#publication-ai-status").textContent = "That exact wording was not found — the text may have changed. Run AI check again.";
      return;
    }
    content.value = replaced;
    fixButton.closest(".fc-row")?.remove();
    $("#publication-ai-status").textContent = "Fix applied. Run AI check again to refresh the remaining suggestions.";
    updatePreview();
    return;
  }
  const tagButton = event.target.closest("[data-ai-hashtag]");
  if (tagButton) {
    const phrase = humaniseTag(tagButton.dataset.aiHashtag);
    const field = $("#pub-hashtags");
    const existing = hashtagPhrasesFromField().map((p) => p.toLowerCase());
    if (!existing.includes(phrase.toLowerCase())) {
      field.value = [...hashtagPhrasesFromField(), phrase].join(", ");
    }
    updateHashtagPreview();
    updatePreview();
    $("#publication-ai-status").textContent = `#${tagButton.dataset.aiHashtag} added to Hashtags.`;
  }
});

$("#publication-ai-apply-corrected")?.addEventListener("click", () => {
  if (!lastAssist?.corrected_content_markdown) return;
  if (!window.confirm("Replace the article text with the AI-corrected version? Your title, image and other details stay.")) return;
  $("#pub-content").value = lastAssist.corrected_content_markdown;
  $("#publication-ai-status").textContent = "Corrected text applied — check it before saving.";
  updatePreview();
});

$("#publication-ai-apply-seo")?.addEventListener("click", () => {
  if (!lastAssist) return;
  const data = lastAssist;
  if ((data.hashtags || []).length) $("#pub-hashtags").value = data.hashtags.map(humaniseTag).join(", ");
  if (data.suggested_primary_keyword) $("#pub-primary-keyword").value = data.suggested_primary_keyword;
  if (data.suggested_secondary_keywords?.length) $("#pub-secondary-keywords").value = data.suggested_secondary_keywords.join(", ");
  if (data.suggested_related_phrases?.length) $("#pub-related-phrases").value = data.suggested_related_phrases.join(", ");
  if (data.suggested_seo_title) $("#pub-seo-title").value = data.suggested_seo_title;
  if (data.suggested_meta_description) $("#pub-meta-description").value = data.suggested_meta_description;
  if (data.suggested_excerpt && !$("#pub-excerpt").value.trim()) $("#pub-excerpt").value = data.suggested_excerpt;
  updateHashtagPreview();
  updatePreview();
  $("#publication-ai-status").textContent = "Suggested hashtags & SEO applied — edit them if you like, then Save.";
});

// --- Save / delete -----------------------------------------------------------
$("#publication-form")?.addEventListener("submit", async (event) => {
  event.preventDefault();
  const status = $("#publication-form-status");
  status.textContent = "Saving…";
  try {
    const body = editingId
      ? await api(`/api/v1/admin/publications/${editingId}`, { method: "PUT", body: JSON.stringify(payload()) })
      : await api("/api/v1/admin/publications", { method: "POST", body: JSON.stringify(payload()) });
    // Only a published article is visible on the public site; a draft/archived
    // save must not claim a live public URL (that made drafts look published).
    const savedStatus = body.data?.status;
    status.textContent = savedStatus === "published"
      ? `Saved and published. Public URL: ${body.canonical_url}`
      : savedStatus === "archived"
        ? "Saved as archived — hidden from the public site."
        : "Saved as DRAFT — only the admin tab can see it. Set Status to Published and save again to show it on /publications.";
    pendingSource = null;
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

// One-tap Publish / Unpublish straight from the article list: flips only the
// status (the full article is re-sent unchanged) and refreshes the list and
// analytics, so a draft never stays invisible just because the edit form's
// Status dropdown was left on Draft.
document.addEventListener("click", async (event) => {
  const button = event.target.closest("[data-publish-publication], [data-unpublish-publication]");
  if (!button) return;
  const publish = Boolean(button.dataset.publishPublication);
  const article = articles.find((a) => a.id === (publish ? button.dataset.publishPublication : button.dataset.unpublishPublication));
  if (!article) return;
  const message = publish
    ? `Publish "${article.title}"? It will appear publicly at /publications/${article.slug}.`
    : `Unpublish "${article.title}"? It becomes a draft — its public link stops working until you publish it again.`;
  if (!window.confirm(message)) return;
  button.disabled = true;
  try {
    await api(`/api/v1/admin/publications/${article.id}`, {
      method: "PUT",
      body: JSON.stringify(payloadFromArticle(article, publish ? "published" : "draft"))
    });
    $("#publications-summary").textContent = publish
      ? `Published. Public URL: /publications/${article.slug}`
      : "Unpublished — saved as a draft.";
    await load();
    await loadAnalytics();
  } catch (error) {
    $("#publications-summary").textContent = error.message;
    button.disabled = false;
  }
});

// Admin Studio: website draft -> preview -> publish, version history and
// homepage slide photos. The protected API validates and publishes the primary
// Firestore document; Neon holds drafts, version archives and photos. Every
// API write independently enforces Google/admin. The editor uses admin.js.
const $ = (selector) => document.querySelector(selector);
const escapeHTML = (value) => String(value ?? "").replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" })[ch]);
const editor = $("#json-editor");

let authClient = null;
let firestoreClient = null;
let verified = false;
let session = 0;
let publishedContent = null;
let pendingPreview = null;

function setText(selector, text, kind = "") {
  const node = $(selector);
  if (!node) return;
  node.textContent = text;
  node.dataset.kind = kind;
}
const editorStatus = (text, kind = "") => {
  const node = $("#editor-status");
  if (!node) return;
  node.textContent = text;
  node.className = `editor-status ${kind === "error" ? "is-error" : kind === "ok" ? "is-ok" : ""}`;
};
const when = (value) => {
  try { return new Date(value).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }); } catch { return String(value || ""); }
};

async function api(path, options = {}) {
  let response;
  for (let attempt = 0; ; attempt++) {
    response = await authClient.apiRequest(path, options);
    // Render's free plan sleeps; its proxy answers 502/503/504 (not JSON) while waking.
    const waking = [502, 503, 504].includes(response.status) && !(response.headers.get("content-type") || "").includes("json");
    if (!waking || attempt >= 2 || (options.method && options.method !== "GET")) break;
    editorStatus("The server is waking up… retrying");
    await new Promise((resolve) => setTimeout(resolve, 4000 * (attempt + 1)));
  }
  let body = {};
  try { body = await response.json(); } catch { body = {}; }
  if (!response.ok) {
    const waking = [502, 503, 504].includes(response.status) && !body.code;
    const error = new Error(body.error || (waking ? "The server is waking up or restarting (Render free plan). Wait about a minute, then try again." : `Request failed (${response.status}).`));
    error.status = response.status;
    error.code = body.code;
    throw error;
  }
  return body;
}

// An unavailable archive must not hide the primary Firestore document or
// cause an unknown unpublished draft to be overwritten.
async function archivedSite() {
  try {
    const { data } = await api("/api/v1/admin/site");
    if (!data || typeof data !== "object" || Array.isArray(data)) throw new Error("The Neon archive reply could not be read.");
    return { data, error: null };
  } catch (error) { return { data: {}, error }; }
}

function readEditor() {
  let data;
  try { data = JSON.parse(editor.value); } catch { throw new Error("The JSON has a mistake (a missing comma or quote?). Fix it before saving."); }
  if (!data?.brand?.name) throw new Error("Add brand.name before saving.");
  if (!Array.isArray(data.hero?.slides) || !data.hero.slides.length) throw new Error("Keep at least one homepage slide.");
  return data;
}

function writeEditor(data) {
  editor.dataset.source = "server";
  editor.value = JSON.stringify(data, null, 2);
  editor.dispatchEvent(new Event("input"));
}

function setEnabled(on) {
  for (const id of ["#save-draft", "#clear-draft", "#publish-site", "#add-slide-files", "#site-ai-run"]) {
    const node = $(id);
    if (!node) continue;
    node.disabled = !on;
    node.setAttribute("aria-disabled", String(!on));
    node.classList.toggle("button-disabled", !on);
  }
  const note = $("#publish-note");
  if (note) note.disabled = !on;
  for (const id of ["#site-ai-target", "#site-ai-prompt"]) {
    const node = $(id);
    if (node) node.disabled = !on;
  }
  setText("#site-publish-state", on ? "PUBLISH GOES LIVE VIA FIREBASE" : "SIGN IN AS ADMIN TO PUBLISH");
  if (!on) {
    setText("#slide-status", "Sign in as the administrator to upload photos.");
    setText("#site-ai-status", "Sign in as an administrator to draft copy with Victorious AI.");
  }
}

function renderVersions(versions = []) {
  const holder = $("#site-versions");
  if (!holder) return;
  if (!versions.length) { holder.innerHTML = "<p>No versions are archived in Neon yet. Live Firebase content may still exist.</p>"; return; }
  holder.innerHTML = `<ol class="fc-version-list">${versions.map((version, index) => `<li><div><strong>${index === 0 ? "LATEST ARCHIVE · " : ""}${escapeHTML(when(version.created_at))}</strong><small>${escapeHTML(version.note || "No note")} · ${escapeHTML(version.published_by || "")}</small></div><button class="button button-light" type="button" data-restore-version="${escapeHTML(version.id)}">Restore this version</button></li>`).join("")}</ol>`;
}

// after: "publish" refreshes archives without replacing the editor/message.
async function loadSite(mySession = session, after = "") {
  try {
    const [{ data, error: archiveError }, live] = await Promise.all([
      archivedSite(),
      firestoreClient?.loadPublicSiteContent() || null
    ]);
    if (mySession !== session) return;
    publishedContent = live || (after === "publish" && publishedContent) || data.published?.content || null;
    if (archiveError) $("#site-versions").textContent = "Neon version history is unavailable.";
    else renderVersions(data.versions);
    if (after === "publish") return;
    const draft = data.draft;
    const draftIsNewer = draft && (!data.published || new Date(draft.updated_at) > new Date(data.published.updated_at));
    if (draftIsNewer) {
      writeEditor(draft.content);
      editorStatus(`Unpublished draft loaded (saved ${when(draft.updated_at)}). Preview it, then Publish.`, "ok");
    } else if (publishedContent) {
      writeEditor(publishedContent);
      editorStatus(archiveError
        ? `Live content loaded from Firebase; Neon drafts/history are unavailable: ${archiveError.message}`
        : live ? "Live content loaded from Firebase." : `Neon fallback content loaded (archived ${when(data.published.updated_at)}).`, archiveError ? "error" : "ok");
    } else if (archiveError) throw archiveError;
  } catch (error) {
    if (mySession !== session) return;
    if (after !== "publish") editorStatus(error.message, "error");
    if (error.code === "SITE_SCHEMA_NOT_READY") renderVersions([]);
  } finally {
    // Do not expose editable fallback fields while a newer live/draft load is
    // still pending. The existing JSON editor remains the source of truth.
    if (mySession === session && after !== "publish") {
      editor.dataset.homepageReady = "true";
      editor.dispatchEvent(new Event("input"));
    }
  }
}

// ---------------------------------------------------------------- buttons

$("#save-draft")?.addEventListener("click", async () => {
  try {
    const content = readEditor();
    editorStatus("Saving draft…");
    await api("/api/v1/admin/site/draft", { method: "PUT", body: JSON.stringify({ content }) });
    editorStatus("Draft saved in Neon (not live yet). Press Preview to check it, then Publish.", "ok");
  } catch (error) { editorStatus(error.message, "error"); }
});

function openPreview() {
  let content;
  try { content = readEditor(); } catch (error) { editorStatus(error.message, "error"); return; }
  pendingPreview = content;
  // Same site, so the preview tab can ask this page for the draft. It is not
  // saved anywhere by previewing.
  const tab = window.open("./index.html?preview=1", "fire-counsel-preview");
  if (!tab) { editorStatus("Your browser blocked the preview tab. Allow pop-ups for this site and tap Preview again.", "error"); return; }
  editorStatus("Preview opened in a new tab. Come back here to Publish.", "ok");
}
for (const id of ["#preview-site", "#preview-site-top"]) {
  $(id)?.addEventListener("click", (event) => { event.preventDefault(); openPreview(); });
}
window.addEventListener("message", (event) => {
  if (event.origin !== location.origin || event.data?.type !== "fire-counsel-preview-ready" || !event.source) return;
  let content = pendingPreview;
  if (!content) { try { content = JSON.parse(editor.value); } catch { return; } }
  event.source.postMessage({ type: "fire-counsel-preview", content }, location.origin);
});

// Every publish/restore must update the channel the homepage actually reads
// first. Never silently fall back to a Neon-only "success" after Firebase fails.
async function publishLive(content, note, mySession) {
  if (!verified || mySession !== session) throw new Error("Your admin session changed. Sign in again before publishing.");
  if (!firestoreClient) throw new Error("The Firebase publish client could not load. Reload this page online before publishing.");
  await firestoreClient.publishSiteContent(content);
  if (mySession !== session) return new Error("Your session changed before the Neon archive could be saved.");
  publishedContent = content;
  try {
    await api("/api/v1/admin/site/publish", { method: "POST", body: JSON.stringify({ content, note }) });
    return null;
  } catch (error) { return error; } // Firebase is already live; report partial success.
}

$("#publish-site")?.addEventListener("click", async () => {
  const mySession = session;
  let content;
  try { content = readEditor(); } catch (error) { editorStatus(error.message, "error"); return; }
  if (!window.confirm("Publish these changes? Every visitor will see them within a minute.")) return;
  const button = $("#publish-site");
  button.disabled = true;
  try {
    editorStatus("Publishing the live content to Firebase, then archiving in Neon…");
    const note = $("#publish-note")?.value.trim() || "";
    const historyError = await publishLive(content, note, mySession);
    if (mySession !== session) return;
    if (historyError) {
      editorStatus(`Live on Firebase now — but the Neon version history could not be saved: ${historyError.message}`, "error");
    } else {
      if ($("#publish-note")) $("#publish-note").value = "";
      editorStatus("Published! The homepage reads this content live from Firebase, and the version is archived in Neon.", "ok");
    }
    await loadSite(mySession, "publish");
  } catch (error) {
    if (mySession === session) editorStatus(`Firebase publishing was not confirmed; the Neon archive was not changed: ${error.message}`, "error");
  } finally {
    button.disabled = !verified;
  }
});

$("#clear-draft")?.addEventListener("click", () => {
  if (!window.confirm("Throw away the changes in the editor and go back to the live website content?")) return;
  if (publishedContent) {
    writeEditor(publishedContent);
    editorStatus("Editor reset to the live content. Press Save draft if you want to replace the saved draft too.", "ok");
    return;
  }
  fetch("./data/site-content.json", { cache: "no-cache" }).then((r) => r.json()).then((data) => {
    writeEditor(data);
    editorStatus("Editor reset to the live content.", "ok");
  }).catch(() => editorStatus("Could not reload the live content.", "error"));
});

$("#site-versions")?.addEventListener("click", async (event) => {
  const button = event.target.closest("[data-restore-version]");
  if (!button) return;
  if (!window.confirm("Put this older version back on the live website?")) return;
  button.disabled = true;
  const mySession = session;
  try {
    const { data } = await api(`/api/v1/admin/site/versions/${encodeURIComponent(button.dataset.restoreVersion)}`);
    editorStatus("Restoring this version to Firebase, then archiving in Neon…");
    const historyError = await publishLive(data.content, `Restored version from ${when(data.created_at)}`, mySession);
    if (mySession !== session) return;
    writeEditor(data.content);
    editorStatus(historyError
      ? `That version is live on Firebase, but its Neon archive could not be saved: ${historyError.message}`
      : "That version is live again on Firebase and is now in the editor.", historyError ? "error" : "ok");
    await loadSite(mySession, "publish");
  } catch (error) {
    if (mySession === session) editorStatus(`Restore failed: ${error.message}`, "error");
    button.disabled = false;
  }
});

// ---------------------------------------------------------------- slide photos

// Phone photos are large: shrink to at most 1600 px and re-encode as JPEG
// before uploading (keeps Neon storage and page loads small).
async function shrinkPhoto(file) {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type)) throw new Error(`${file.name}: choose a JPG, PNG or WEBP photo.`);
  let bitmap;
  try { bitmap = await createImageBitmap(file); } catch { return file; }
  const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
  if (scale === 1 && file.size <= 900 * 1024) { bitmap.close?.(); return file; }
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close?.();
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.85));
  canvas.width = 0;
  canvas.height = 0;
  return blob || file;
}

const MAX_LEGACY_SLIDES = 12;

$("#add-slide-files")?.addEventListener("click", async () => {
  const picker = $("#slide-files");
  const files = [...(picker.files || [])];
  if (!files.length) { setText("#slide-status", "Choose one or more JPG, PNG or WEBP photos first.", "error"); return; }
  let data;
  try { data = readEditor(); } catch (error) { setText("#slide-status", error.message, "error"); return; }
  const currentSlides = Array.isArray(data?.hero?.slides) ? data.hero.slides : [];
  if (currentSlides.length + files.length > MAX_LEGACY_SLIDES) {
    const remaining = Math.max(0, MAX_LEGACY_SLIDES - currentSlides.length);
    setText("#slide-status", `Maximum ${MAX_LEGACY_SLIDES} homepage slides allowed (${currentSlides.length} present; you can add ${remaining} more). Remove old slides first.`, "error");
    return;
  }
  const mySession = session;
  const button = $("#add-slide-files");
  button.disabled = true;
  let added = 0;
  try {
    for (const [index, file] of files.entries()) {
      if (!verified || mySession !== session) throw new Error("Your admin session changed. Sign in again before uploading.");
      setText("#slide-status", `Uploading photo ${index + 1} of ${files.length}…`);
      const body = await shrinkPhoto(file);
      if (body.size > 8 * 1024 * 1024) throw new Error(`${file.name} is still larger than 8 MB.`);
      const { data: image } = await api(`/api/v1/admin/site/images?name=${encodeURIComponent(file.name)}`, { method: "POST", headers: { "Content-Type": body.type || file.type }, body });
      if (!verified || mySession !== session) return;
      const template = data.hero.slides.at(-1) || {};
      data.hero.slides.push({ ...template, title: "New slide", accent: "Edit this text", image: image.url, imageAlt: file.name.replace(/\.[a-z0-9]+$/i, ""), imageCredit: "" });
      added++;
    }
  } catch (error) {
    if (mySession === session) setText("#slide-status", error.message, "error");
  } finally {
    if (mySession === session) {
      button.disabled = !verified;
      picker.value = "";
      setText("#slide-selection-count", "No photos selected");
    }
  }
  if (added && mySession === session) {
    writeEditor(data);
    setText("#slide-status", `${added} photo${added === 1 ? "" : "s"} uploaded and added as new slide${added === 1 ? "" : "s"}. Edit the slide text in Pages & JSON, then Preview and Publish.`, "ok");
  }
});

// ---------------------------------------------------------------- Victorious AI Copy Assistant
$("#site-ai-run")?.addEventListener("click", async () => {
  if (!verified) return;
  const target = $("#site-ai-target")?.value || "hero.copy.introduction";
  const prompt = $("#site-ai-prompt")?.value.trim() || "";
  const output = $("#site-ai-output");
  const button = $("#site-ai-run");
  if (!prompt) {
    setText("#site-ai-status", "Describe what you want Victorious AI to write or improve.", "error");
    return;
  }
  button.disabled = true;
  setText("#site-ai-status", "Drafting copy with Victorious AI…", "");
  try {
    const existingText = target === "footer.description"
      ? (readEditor().footer?.description || "")
      : "";
    const { data } = await api("/api/v1/site-pages/admin/ai-assist", {
      method: "POST",
      body: JSON.stringify({ mode: "site_page", target, prompt, text: existingText })
    });
    if (output) output.value = data?.text || "";
    setText("#site-ai-status", `Generated via ${data?.provider || "victorious"}${data?.notes ? ` · ${data.notes}` : ""}. Copy into the editor above, then Save draft & Publish.`, "ok");
  } catch (error) {
    setText("#site-ai-status", error.message, "error");
  } finally {
    button.disabled = !verified;
  }
});

// ---------------------------------------------------------------- start
function onAdminState(state) {
  session += 1;
  verified = state === "verified" && Boolean(authClient);
  editor.dataset.homepageReady = "false";
  editor.dispatchEvent(new Event("input"));
  setEnabled(verified);
  if (verified) loadSite(session);
}

document.addEventListener("fire-counsel:admin-state", (event) => onAdminState(event.detail?.state));
setEnabled(false);
try {
  authClient = await import("./firebase/auth-client.mjs");
  // The publishing API uses the same Firebase Google/admin session; without
  // the Web configuration there is no sign-in, so publishing stays disabled.
  firestoreClient = await import("./firebase/firestore-client.mjs");
  onAdminState($("#admin-auth-status")?.dataset.state);
} catch { /* sign-in not configured: publishing stays disabled */ }

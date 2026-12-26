// Admin Studio -> Social media. Manage the whole Fire Counsel Social community:
// posts (edit/delete), people (create demo people + delete), announcements,
// study circles, reports and settings. All calls go through the server's
// /api/v1/social/admin/* routes, which verify the Firebase admin claim.
import { escapeHTML } from "./admin-escape.mjs";

const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => [...document.querySelectorAll(selector)];

let authClient = null;
let verified = false;
let session = 0;

function setText(selector, text, kind = "") {
  const node = $(selector);
  if (!node) return;
  node.textContent = text;
  if (kind) node.dataset.kind = kind;
}

async function api(path, options = {}) {
  const response = await authClient.apiRequest(path, options);
  let body = {};
  try { body = await response.json(); } catch { body = {}; }
  if (!response.ok) {
    const error = new Error(body.error || ([502, 503, 504].includes(response.status) ? "The server is waking up. Wait a minute and try again." : `Request failed (${response.status}).`));
    error.status = response.status;
    throw error;
  }
  return body;
}

function setEnabled(on) {
  setText("#social-panel-status", on ? "LIVE · NEON" : "SIGN IN AS ADMIN", "");
}

function initials(name = "") {
  const parts = String(name).trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function hueFor(id = "") {
  let hash = 0;
  for (let i = 0; i < String(id).length; i++) hash = (hash * 31 + String(id).charCodeAt(i)) % 360;
  return 16 + (hash % 36);
}

function multiline(text = "") {
  return escapeHTML(text).replace(/\n/g, "<br>");
}

function statCard(label, value) {
  return `<div class="social-stat"><span class="social-stat-value">${escapeHTML(String(value))}</span><span class="social-stat-label">${escapeHTML(label)}</span></div>`;
}

function avatar(name, id) {
  return `<div class="social-avatar" style="--h:${hueFor(id)}">${escapeHTML(initials(name))}</div>`;
}

// ---------------- Tab switching ----------------
function activateTab(name) {
  $$(".social-tab").forEach((t) => t.classList.toggle("is-active", t.dataset.socialTab === name));
  $$(".social-pane").forEach((p) => { p.hidden = p.id !== `social-pane-${name}`; });
  if (name === "overview") loadOverview(session);
  else if (name === "posts") loadPosts(session);
  else if (name === "people") loadPeople(session);
  else if (name === "announcements") loadAnnouncements(session);
  else if (name === "circles") loadCircles(session);
  else if (name === "reports") loadReports(session);
  else if (name === "settings") loadSettings(session);
}

// ---------------- Loaders ----------------
async function loadOverview(mySession = session) {
  const grid = $("#social-stat-grid");
  if (!grid) return;
  try {
    const body = await api("/api/v1/social/admin/overview");
    if (mySession !== session) return;
    const c = body.data.counts || {};
    grid.innerHTML = [
      statCard("People", c.profiles ?? 0),
      statCard("Posts", c.posts ?? 0),
      statCard("Circles", c.circles ?? 0),
      statCard("Open reports", c.openReports ?? 0)
    ].join("");
  } catch (error) {
    if (mySession === session) grid.innerHTML = `<div class="social-empty">${escapeHTML(error.message)}</div>`;
  }
}

async function loadPosts(mySession = session) {
  const list = $("#social-posts-list");
  if (!list) return;
  list.innerHTML = `<div class="social-empty">Loading posts…</div>`;
  try {
    const body = await api("/api/v1/social/admin/overview");
    if (mySession !== session) return;
    const posts = (body.data.posts || []).slice();
    const q = $("#social-post-search").value.trim().toLowerCase();
    const filtered = q
      ? posts.filter((p) => `${p.title || ""} ${p.body || ""} ${p.authorName || ""} ${(p.tags || []).join(" ")}`.toLowerCase().includes(q))
      : posts;
    if (!filtered.length) { list.innerHTML = `<div class="social-empty">No posts${q ? " match your search" : " yet"}.</div>`; return; }
    list.innerHTML = filtered.map((p) => {
      const badge = p.isAnnouncement ? `<span class="social-badge social-badge-ann">Announcement</span>` : "";
      const status = p.status && p.status !== "published" ? `<span class="social-badge social-badge-${escapeHTML(p.status)}">${escapeHTML(p.status)}</span>` : "";
      return `<article class="social-post-row">
        ${avatar(p.authorName, p.authorId)}
        <div class="social-post-meta">
          <div class="social-post-head"><strong>${escapeHTML(p.authorName || "Unknown")}</strong> ${badge} ${status} <small>${escapeHTML(p.type || "text")} · ${escapeHTML(new Date(p.createdAt || Date.now()).toLocaleString())}</small></div>
          <p>${multiline(p.title ? `${p.title}\n${p.body || ""}` : (p.body || ""))}</p>
        </div>
        <div class="social-post-actions">
          <button class="button button-light" type="button" data-social-edit-post="${escapeHTML(p.id)}">Edit</button>
          <button class="button button-light" type="button" data-social-delete-post="${escapeHTML(p.id)}">Delete</button>
        </div>
      </article>`;
    }).join("");
  } catch (error) {
    if (mySession === session) list.innerHTML = `<div class="social-empty">${escapeHTML(error.message)}</div>`;
  }
}

async function loadPeople(mySession = session) {
  const list = $("#social-people-list");
  if (!list) return;
  list.innerHTML = `<div class="social-empty">Loading people…</div>`;
  try {
    const q = $("#social-people-search").value.trim();
    const body = await api(`/api/v1/social/admin/profiles${q ? `?q=${encodeURIComponent(q)}` : ""}`);
    if (mySession !== session) return;
    const people = body.data.profiles || [];
    if (!people.length) { list.innerHTML = `<div class="social-empty">No people${q ? " match your search" : " yet"}. Create demo people above.</div>`; return; }
    list.innerHTML = people.map((p) => `<article class="social-person">
      ${avatar(p.displayName, p.id)}
      <div class="social-person-meta">
        <strong>${escapeHTML(p.displayName || p.username || "Unknown")}</strong> ${p.role === "admin" ? `<span class="social-badge social-badge-ann">Admin</span>` : ""}
        <small>@${escapeHTML(p.username || "")} · ${escapeHTML(p.academicLevel || "")} · ${escapeHTML(p.institution || "")}</small>
        <p>${escapeHTML(p.headline || p.bio || "")}</p>
      </div>
      <div class="social-person-actions">
        <button class="button button-light" type="button" data-social-delete-person="${escapeHTML(p.id)}">Delete</button>
      </div>
    </article>`).join("");
  } catch (error) {
    if (mySession === session) list.innerHTML = `<div class="social-empty">${escapeHTML(error.message)}</div>`;
  }
}

async function loadAnnouncements(mySession = session) {
  const list = $("#social-ann-list");
  if (!list) return;
  list.innerHTML = `<div class="social-empty">Loading announcements…</div>`;
  try {
    const body = await api("/api/v1/social/admin/overview");
    if (mySession !== session) return;
    const anns = (body.data.posts || []).filter((p) => p.isAnnouncement).slice(0, 30);
    if (!anns.length) { list.innerHTML = `<div class="social-empty">No announcements yet. Post one above.</div>`; return; }
    list.innerHTML = anns.map((p) => `<article class="social-post-row">
      ${avatar(p.authorName, p.authorId)}
      <div class="social-post-meta">
        <div class="social-post-head"><strong>${escapeHTML(p.authorName || "FIRE COUNSEL")}</strong> <span class="social-badge social-badge-ann">Announcement</span> <small>${escapeHTML(new Date(p.createdAt || Date.now()).toLocaleString())}</small></div>
        <p>${multiline(p.title ? `${p.title}\n${p.body || ""}` : (p.body || ""))}</p>
      </div>
      <div class="social-post-actions">
        <button class="button button-light" type="button" data-social-delete-post="${escapeHTML(p.id)}">Delete</button>
      </div>
    </article>`).join("");
  } catch (error) {
    if (mySession === session) list.innerHTML = `<div class="social-empty">${escapeHTML(error.message)}</div>`;
  }
}

async function loadCircles(mySession = session) {
  const list = $("#social-circle-list");
  if (!list) return;
  list.innerHTML = `<div class="social-empty">Loading circles…</div>`;
  try {
    const body = await api("/api/v1/social/admin/overview");
    if (mySession !== session) return;
    const circles = body.data.circles || [];
    if (!circles.length) { list.innerHTML = `<div class="social-empty">No study circles yet. Create one above.</div>`; return; }
    list.innerHTML = circles.map((g) => `<article class="social-post-row">
      <div class="social-avatar" style="--h:${hueFor(g.id)}">${escapeHTML(initials(g.name))}</div>
      <div class="social-post-meta">
        <div class="social-post-head"><strong>${escapeHTML(g.name || "Circle")}</strong> ${g.official ? `<span class="social-badge social-badge-ann">Official</span>` : ""} <small>${escapeHTML(g.topic || "")} · ${escapeHTML(String(g.memberCount || 0))} members</small></div>
        <p>${multiline(g.description || "")}</p>
      </div>
      <div class="social-post-actions">
        <button class="button button-light" type="button" data-social-delete-circle="${escapeHTML(g.id)}">Delete</button>
      </div>
    </article>`).join("");
  } catch (error) {
    if (mySession === session) list.innerHTML = `<div class="social-empty">${escapeHTML(error.message)}</div>`;
  }
}

async function loadReports(mySession = session) {
  const list = $("#social-reports-list");
  if (!list) return;
  list.innerHTML = `<div class="social-empty">Loading reports…</div>`;
  try {
    const body = await api("/api/v1/social/admin/overview");
    if (mySession !== session) return;
    const reports = (body.data.reports || []).filter((r) => r.status === "open").slice(0, 50);
    if (!reports.length) { list.innerHTML = `<div class="social-empty">No open reports. 🎉</div>`; return; }
    list.innerHTML = reports.map((r) => `<article class="social-post-row">
      ${avatar(r.reporterName || "Reporter", r.id)}
      <div class="social-post-meta">
        <div class="social-post-head"><strong>Report on @${escapeHTML(r.targetUsername || r.targetId || "unknown")}</strong> <small>${escapeHTML(r.reason || "")} · ${escapeHTML(new Date(r.createdAt || Date.now()).toLocaleString())}</small></div>
        <p>${multiline(r.detail || "")}</p>
      </div>
      <div class="social-post-actions">
        <button class="button button-light" type="button" data-social-resolve-report="${escapeHTML(r.id)}">Resolve</button>
      </div>
    </article>`).join("");
  } catch (error) {
    if (mySession === session) list.innerHTML = `<div class="social-empty">${escapeHTML(error.message)}</div>`;
  }
}

async function loadSettings(mySession = session) {
  try {
    const body = await api("/api/v1/social/admin/overview");
    if (mySession !== session) return;
    const s = body.data.settings || {};
    $("#social-set-title").value = s.pageTitle || "";
    $("#social-set-tagline").value = s.tagline || "";
    $("#social-set-guidelines").value = (s.guidelines || []).join("\n");
    $("#social-set-posts").checked = s.allowStudentPosts !== false;
    $("#social-set-circles").checked = s.allowCircleCreation !== false;
    $("#social-set-dms").checked = s.allowDirectMessages !== false;
  } catch (error) {
    setText("#social-set-status", error.message, "error");
  }
}

// ---------------- Actions ----------------
async function createDemoPeople() {
  if (!verified) return;
  const count = parseInt($("#social-demo-count").value, 10) || 10;
  const withPosts = $("#social-demo-posts").checked;
  setText("#social-people-status", "Creating demo people…", "");
  try {
    const body = await api("/api/v1/social/admin/demo-people", { method: "POST", body: JSON.stringify({ count, withPosts }) });
    setText("#social-people-status", `Created ${body.data.count} demo people. Delete them any time from this list.`, "ok");
    loadPeople(session);
    loadOverview(session);
  } catch (error) {
    setText("#social-people-status", error.message, "error");
  }
}

async function deletePerson(id) {
  if (!verified) return;
  if (!confirm("Delete this person and everything they posted? This cannot be undone.")) return;
  try {
    await api(`/api/v1/social/admin/profiles/${encodeURIComponent(id)}`, { method: "DELETE" });
    loadPeople(session);
    loadOverview(session);
  } catch (error) {
    setText("#social-people-status", error.message, "error");
  }
}

async function deletePost(id) {
  if (!verified) return;
  if (!confirm("Delete this post? This cannot be undone.")) return;
  try {
    await api(`/api/v1/social/admin/posts/${encodeURIComponent(id)}`, { method: "DELETE" });
    loadPosts(session);
    loadAnnouncements(session);
    loadOverview(session);
  } catch (error) {
    setText("#social-post-form-status", error.message, "error");
  }
}

function openPostEditor(post) {
  $("#social-post-edit-id").value = post.id;
  $("#social-post-title").value = post.title || "";
  $("#social-post-body").value = post.body || "";
  $("#social-post-type").value = post.type || "text";
  $("#social-post-status").value = post.status || "published";
  $("#social-post-form-status").textContent = "";
  $("#social-post-modal").hidden = false;
}

async function savePostEdit() {
  if (!verified) return;
  const id = $("#social-post-edit-id").value;
  const record = {
    title: $("#social-post-title").value,
    body: $("#social-post-body").value,
    type: $("#social-post-type").value,
    status: $("#social-post-status").value
  };
  setText("#social-post-form-status", "Saving…", "");
  try {
    await api(`/api/v1/social/admin/posts/${encodeURIComponent(id)}`, { method: "PUT", body: JSON.stringify(record) });
    $("#social-post-modal").hidden = true;
    loadPosts(session);
    loadAnnouncements(session);
  } catch (error) {
    setText("#social-post-form-status", error.message, "error");
  }
}

async function postAnnouncement() {
  if (!verified) return;
  const title = $("#social-ann-title").value.trim();
  const bodyText = $("#social-ann-body").value.trim();
  if (!bodyText) { setText("#social-ann-status", "Write the announcement message.", "error"); return; }
  setText("#social-ann-status", "Posting…", "");
  try {
    await api("/api/v1/social/admin/announcements", { method: "POST", body: JSON.stringify({ title, body: bodyText, aiAssisted: $("#social-ann-ai").checked }) });
    $("#social-ann-title").value = "";
    $("#social-ann-body").value = "";
    setText("#social-ann-status", "Announcement posted.", "ok");
    loadAnnouncements(session);
    loadOverview(session);
  } catch (error) {
    setText("#social-ann-status", error.message, "error");
  }
}

async function createCircle() {
  if (!verified) return;
  const name = $("#social-circle-name").value.trim();
  if (!name) { setText("#social-circle-status", "Enter a circle name.", "error"); return; }
  setText("#social-circle-status", "Creating…", "");
  try {
    await api("/api/v1/social/admin/circles", { method: "POST", body: JSON.stringify({
      name, topic: $("#social-circle-topic").value.trim(), institution: $("#social-circle-inst").value.trim(), description: $("#social-circle-desc").value.trim()
    }) });
    $("#social-circle-name").value = "";
    $("#social-circle-topic").value = "";
    $("#social-circle-inst").value = "";
    $("#social-circle-desc").value = "";
    setText("#social-circle-status", "Circle created.", "ok");
    loadCircles(session);
    loadOverview(session);
  } catch (error) {
    setText("#social-circle-status", error.message, "error");
  }
}

async function deleteCircle(id) {
  if (!verified) return;
  if (!confirm("Delete this study circle?")) return;
  try {
    await api(`/api/v1/social/admin/circles/${encodeURIComponent(id)}`, { method: "DELETE" });
    loadCircles(session);
    loadOverview(session);
  } catch (error) {
    setText("#social-circle-status", error.message, "error");
  }
}

async function resolveReport(id) {
  if (!verified) return;
  try {
    await api(`/api/v1/social/admin/reports/${encodeURIComponent(id)}/resolve`, { method: "POST" });
    loadReports(session);
  } catch (error) {
    setText("#social-reports-list", error.message, "error");
  }
}

async function saveSettings() {
  if (!verified) return;
  const record = {
    pageTitle: $("#social-set-title").value.trim(),
    tagline: $("#social-set-tagline").value.trim(),
    guidelines: $("#social-set-guidelines").value.split("\n").map((g) => g.trim()).filter(Boolean),
    allowStudentPosts: $("#social-set-posts").checked,
    allowCircleCreation: $("#social-set-circles").checked,
    allowDirectMessages: $("#social-set-dms").checked
  };
  setText("#social-set-status", "Saving…", "");
  try {
    await api("/api/v1/social/admin/settings", { method: "PUT", body: JSON.stringify(record) });
    setText("#social-set-status", "Settings saved.", "ok");
  } catch (error) {
    setText("#social-set-status", error.message, "error");
  }
}

// ---------------- Wiring ----------------
$$(".social-tab").forEach((t) => t.addEventListener("click", () => activateTab(t.dataset.socialTab)));

$("#social-post-refresh")?.addEventListener("click", () => loadPosts(session));
$("#social-post-search")?.addEventListener("input", () => { clearTimeout(window.__socialPostSearch); window.__socialPostSearch = setTimeout(() => loadPosts(session), 300); });
$("#social-people-search")?.addEventListener("input", () => { clearTimeout(window.__socialPeopleSearch); window.__socialPeopleSearch = setTimeout(() => loadPeople(session), 300); });

$("#social-demo-create")?.addEventListener("click", createDemoPeople);
$("#social-ann-submit")?.addEventListener("click", postAnnouncement);
$("#social-circle-submit")?.addEventListener("click", createCircle);
$("#social-set-save")?.addEventListener("click", saveSettings);
$("#social-post-save")?.addEventListener("click", savePostEdit);
$("#social-post-cancel")?.addEventListener("click", () => { $("#social-post-modal").hidden = true; });

$("#social-posts-list")?.addEventListener("click", (event) => {
  const edit = event.target.closest("[data-social-edit-post]");
  const del = event.target.closest("[data-social-delete-post]");
  if (edit) {
    const id = edit.dataset.socialEditPost;
    api(`/api/v1/social/admin/overview`).then((b) => {
      const post = (b.data.posts || []).find((p) => p.id === id);
      if (post) openPostEditor(post);
    }).catch(() => {});
  } else if (del) {
    deletePost(del.dataset.socialDeletePost);
  }
});

$("#social-people-list")?.addEventListener("click", (event) => {
  const del = event.target.closest("[data-social-delete-person]");
  if (del) deletePerson(del.dataset.socialDeletePerson);
});

$("#social-ann-list")?.addEventListener("click", (event) => {
  const del = event.target.closest("[data-social-delete-post]");
  if (del) deletePost(del.dataset.socialDeletePost);
});

$("#social-circle-list")?.addEventListener("click", (event) => {
  const del = event.target.closest("[data-social-delete-circle]");
  if (del) deleteCircle(del.dataset.socialDeleteCircle);
});

$("#social-reports-list")?.addEventListener("click", (event) => {
  const res = event.target.closest("[data-social-resolve-report]");
  if (res) resolveReport(res.dataset.socialResolveReport);
});

function onAdminState(state) {
  session += 1;
  verified = state === "verified" && Boolean(authClient);
  setEnabled(verified);
  if (!verified) return;
  loadOverview(session);
  loadPeople(session);
}

document.addEventListener("fire-counsel:admin-state", (event) => onAdminState(event.detail?.state));
try {
  authClient = await import("./firebase/auth-client.mjs");
  onAdminState($("#admin-auth-status")?.dataset.state);
} catch { /* sign-in not configured: the panel stays disabled */ }

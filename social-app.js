// Fire Counsel Social — rebuilt public social media app.
// Talks to the same Neon-backed /api/v1/social API the admin studio uses.
// Public announcements/circles load without sign-in; the feed, people and
// posting require a signed-in Google account (Firebase).
let authClient = null;
try {
  authClient = await import("./firebase/auth-client.mjs");
} catch (_) { /* Firebase not configured in this environment */ }

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => [...document.querySelectorAll(sel)];

const state = {
  me: null,
  profiles: new Map(),
  posts: [],
  comments: [],
  groups: [],
  following: new Set(),
  bookmarks: new Set(),
  announcements: [],
  circles: [],
  notifications: [],
  conversations: [],
  settings: null,
  view: "feed",
  auth: "pending",
  activeConversation: null
};

// ---------------- helpers ----------------
function escapeHTML(v) {
  return String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}
function multiline(v) { return escapeHTML(v).replace(/\n/g, "<br>"); }
function initials(name = "") {
  const p = String(name).trim().split(/\s+/).filter(Boolean);
  if (!p.length) return "?";
  return (p.length === 1 ? p[0].slice(0, 2) : p[0][0] + p[p.length - 1][0]).toUpperCase();
}
function hueFor(id = "") {
  let h = 0;
  for (let i = 0; i < String(id).length; i++) h = (h * 31 + String(id).charCodeAt(i)) % 360;
  return 16 + (h % 36);
}
function avatarHTML(name, id, url, size = 46) {
  const inner = url
    ? `<img src="${escapeHTML(url)}" alt="" onerror="this.replaceWith(Object.assign(document.createElement('span'),{textContent:'${escapeHTML(initials(name))}'}))">`
    : escapeHTML(initials(name));
  return `<div class="social-avatar" style="--h:${hueFor(id)};width:${size}px;height:${size}px;font-size:${Math.round(size * 0.36)}px">${inner}</div>`;
}
function timeAgo(iso) {
  const d = new Date(iso);
  if (isNaN(d)) return "";
  const s = Math.floor((Date.now() - d.getTime()) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h`;
  if (s < 604800) return `${Math.floor(s / 86400)}d`;
  return d.toLocaleDateString();
}
function toast(msg) {
  const t = $("#social-toast");
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toast._t);
  toast._t = setTimeout(() => { t.hidden = true; }, 2600);
}
async function publicApi(path) {
  const res = await fetch(path, { headers: { Accept: "application/json" }, credentials: "same-origin" });
  let body = {};
  try { body = await res.json(); } catch {}
  if (!res.ok) { const e = new Error(body.error || `Request failed (${res.status})`); e.status = res.status; throw e; }
  return body;
}
async function api(path, options = {}) {
  if (!authClient) throw new Error("Sign in to continue.");
  const res = await authClient.apiRequest(path, options);
  let body = {};
  try { body = await res.json(); } catch {}
  if (!res.ok) { const e = new Error(body.error || `Request failed (${res.status})`); e.status = res.status; throw e; }
  return body;
}

// ---------------- data loading ----------------
async function loadPublic() {
  try {
    const body = await publicApi("/api/v1/social/public");
    state.announcements = body.data.announcements || [];
    state.circles = body.data.circles || [];
    state.settings = body.data.settings || state.settings;
    renderAnnouncements();
    renderCircles();
  } catch (e) { /* schema not ready — UI shows empty states */ }
}

async function loadBootstrap() {
  try {
    const body = await api("/api/v1/social/bootstrap");
    const d = body.data;
    state.me = d.me;
    state.profiles = new Map((d.profiles || []).map((p) => [p.id, p]));
    if (d.me) state.profiles.set(d.me.id, d.me);
    state.posts = (d.posts || []).filter((p) => p.status !== "deleted");
    state.comments = d.comments || [];
    state.groups = d.groups || [];
    state.following = new Set(d.followingIds || []);
    state.bookmarks = new Set(d.bookmarkedPostIds || []);
    state.notifications = d.notifications || [];
    state.conversations = d.conversations || [];
    state.messages = d.messages || [];
    if (!state.announcements.length && d.posts) {
      state.announcements = d.posts.filter((p) => p.isAnnouncement);
    }
    if (!state.circles.length) state.circles = d.groups || [];
    renderAccount();
    renderProfileCard();
    renderAnnouncements();
    renderSuggested();
    renderCircles();
    renderNotificationsDot();
    renderView();
  } catch (e) {
    toast(e.message);
    showBanner(`Could not load your feed: ${e.message}`);
  }
}

// ---------------- rendering ----------------
function showBanner(msg) {
  let b = $("#social-banner");
  if (!b) {
    b = document.createElement("div");
    b.id = "social-banner";
    b.className = "social-banner";
    $("#social-view").prepend(b);
  }
  b.textContent = msg;
}

function renderAccount() {
  const el = $("#social-account");
  if (state.me) {
    el.innerHTML = `<button class="social-avatar" id="social-signout" title="Sign out" style="cursor:pointer">${initials(state.me.displayName || state.me.username)}</button>`;
    $("#social-signout").onclick = async () => {
      try { await authClient.signOut(authClient.firebaseAuth); } catch {}
    };
    // hide auth gate if open
    $("#social-auth-gate").hidden = true;
  } else {
    el.innerHTML = `<button class="social-btn social-btn-primary social-btn-sm" id="social-signin-top" type="button">Sign in</button>`;
    $("#social-signin-top").onclick = openAuthGate;
  }
}

function renderProfileCard() {
  const el = $("#social-profile-card");
  if (!state.me) { el.innerHTML = ""; return; }
  const m = state.me;
  const following = state.following.size;
  el.innerHTML = `
    ${avatarHTML(m.displayName || m.username, m.id, m.avatarUrl, 72)}
    <div class="sp-name">${escapeHTML(m.displayName || m.username || "You")}</div>
    <div class="sp-handle">@${escapeHTML(m.username || "")}</div>
    <div class="sp-stats">
      <div><b>${escapeHTML(String(m.academicLevel || "—"))}</b><span>Level</span></div>
      <div><b>${following}</b><span>Following</span></div>
      <div><b>${escapeHTML(String(m.institution ? "✓" : "—"))}</b><span>School</span></div>
    </div>`;
}

function renderAnnouncements() {
  const el = $("#social-announcements");
  el.innerHTML = `<h3>Official announcements</h3>` + (state.announcements.length
    ? state.announcements.slice(0, 5).map((a) => `<div class="social-ann-item"><b>${escapeHTML(a.title || "Announcement")}</b><p>${multiline(a.body)}</p><small>${escapeHTML(timeAgo(a.createdAt))}</small></div>`).join("")
    : `<p class="sp-sub" style="color:var(--muted);font-size:13px">No announcements yet.</p>`);
}

function renderSuggested() {
  const el = $("#social-suggested");
  if (!state.me) { el.innerHTML = ""; return; }
  const people = [...state.profiles.values()].filter((p) => p.id !== state.me.id && !state.following.has(p.id)).slice(0, 5);
  el.innerHTML = `<h3>Suggested people</h3>` + (people.length
    ? people.map((p) => personRow(p, false)).join("")
    : `<p class="sp-sub" style="color:var(--muted);font-size:13px">No suggestions yet.</p>`);
}

function personRow(p, isMine) {
  const following = state.following.has(p.id);
  return `<div class="social-person" data-person="${escapeHTML(p.id)}">
    ${avatarHTML(p.displayName || p.username, p.id, p.avatarUrl, 42)}
    <div class="sp-meta">
      <div class="sp-name">${escapeHTML(p.displayName || p.username || "Unknown")} ${p.verified ? '<span style="color:var(--gold)">✔</span>' : ""}</div>
      <div class="sp-sub">@${escapeHTML(p.username || "")} · ${escapeHTML(p.academicLevel || "")} · ${escapeHTML(p.institution || "")}</div>
    </div>
    ${isMine ? "" : `<button class="social-btn social-btn-ghost social-btn-sm" data-follow="${escapeHTML(p.id)}">${following ? "Following" : "Follow"}</button>`}
    ${isMine ? "" : `<button class="social-btn social-btn-ghost social-btn-sm" data-message="${escapeHTML(p.id)}">Message</button>`}
  </div>`;
}

function renderCircles() {
  const right = $("#social-circles-card");
  const mini = $("#social-mini-circles");
  const list = state.circles.slice(0, 6);
  right.innerHTML = `<h3>Study circles</h3>` + (list.length
    ? list.map((g) => circleRow(g)).join("")
    : `<p class="sp-sub" style="color:var(--muted);font-size:13px">No circles yet.</p>`);
  mini.innerHTML = `<h4>My circles</h4>` + (list.length
    ? list.map((g) => `<div class="social-mini-circle">${avatarHTML(g.name, g.id, null, 34)}<div><b>${escapeHTML(g.name)}</b><br><small>${escapeHTML(String(g.memberCount || 0))} members</small></div></div>`).join("")
    : `<p class="sp-sub" style="color:var(--muted);font-size:12px">Join a circle below.</p>`);
  // circles view
  if (state.view === "circles") renderCirclesView();
}

function circleRow(g) {
  const joined = state.me && Array.isArray(g.memberIds) && g.memberIds.includes(state.me.id);
  return `<div class="social-circle" data-circle="${escapeHTML(g.id)}">
    ${avatarHTML(g.name, g.id, null, 42)}
    <div class="sc-meta">
      <div class="sc-name">${escapeHTML(g.name)} ${g.official ? '<span style="color:var(--gold);font-size:11px">OFFICIAL</span>' : ""}</div>
      <div class="sc-sub">${escapeHTML(g.topic || "")} · ${escapeHTML(String(g.memberCount || 0))} members</div>
    </div>
    <button class="social-btn social-btn-ghost social-btn-sm" data-join="${escapeHTML(g.id)}">${joined ? "Joined" : "Join"}</button>
  </div>`;
}

function renderNotificationsDot() {
  const unread = (state.notifications || []).filter((n) => !n.read).length;
  const dot = $("#social-notif-dot");
  if (dot) dot.hidden = unread === 0;
}

// ---------------- views ----------------
function setView(view) {
  state.view = view;
  $$(".social-nav-item").forEach((b) => b.classList.toggle("is-active", b.dataset.view === view));
  renderView();
}
function renderView() {
  const v = state.view;
  if (v === "feed") renderFeed();
  else if (v === "explore") renderExplore();
  else if (v === "circles") renderCirclesView();
  else if (v === "bookmarks") renderBookmarks();
  else if (v === "messages") renderMessages();
  else if (v === "profile") renderProfile();
}

function sortedPosts() {
  return [...state.posts].sort((a, b) => {
    if (!!b.isPinned !== !!a.isPinned) return b.isPinned ? 1 : -1;
    return new Date(b.updatedAt || b.createdAt || 0) - new Date(a.updatedAt || a.createdAt || 0);
  });
}

function renderFeed() {
  const view = $("#social-view");
  if (!state.me) {
    view.innerHTML = `<div class="social-empty"><h3 style="color:#f0d9bf">Your feed is private</h3><p>Sign in with Google to see posts from Nigerian law students, follow peers and join study circles.</p><button class="social-btn social-btn-primary" id="feed-signin" type="button">Sign in to see the feed</button></div>`;
    $("#feed-signin").onclick = openAuthGate;
    return;
  }
  const posts = sortedPosts();
  view.innerHTML = composerHTML() + (posts.length
    ? posts.map((p) => postHTML(p)).join("")
    : `<div class="social-empty">No posts yet. Write the first one above! 🔥</div>`);
}

function composerHTML() {
  return `<section class="social-composer">
    <div class="social-composer-row">
      ${avatarHTML(state.me.displayName || state.me.username, state.me.id, state.me.avatarUrl, 44)}
      <textarea id="composer-body" placeholder="Share an idea, an authority or a question with the community…" maxlength="8000"></textarea>
    </div>
    <div class="social-composer-actions">
      <select id="composer-type"><option value="text">Text</option><option value="article">Article</option><option value="question">Question</option><option value="poll">Poll</option></select>
      <input id="composer-tags" placeholder="tags (comma separated)" style="max-width:200px">
      <button class="social-btn social-btn-primary social-btn-sm" id="composer-post" type="button">Post</button>
    </div>
  </section>`;
}

function postHTML(p) {
  const liked = Array.isArray(p.likes) && p.likes.includes(state.me?.id);
  const bookmarked = state.bookmarks.has(p.id);
  const comments = state.comments.filter((c) => c.postId === p.id);
  const ann = p.isAnnouncement;
  return `<article class="social-post ${ann ? "is-announcement" : ""}" id="post-${escapeHTML(p.id)}">
    <div class="social-post-head">
      ${avatarHTML(p.authorName || "?", p.authorId, null, 46)}
      <div class="sp-meta">
        <div class="sp-name">${escapeHTML(p.authorName || "Unknown")} ${ann ? '<span style="color:var(--gold)">· OFFICIAL</span>' : ""}</div>
        <div class="sp-sub">@${escapeHTML(p.authorUsername || "")} · ${escapeHTML(p.type || "text")} · ${escapeHTML(timeAgo(p.createdAt))}</div>
      </div>
      ${p.isPinned ? '<div class="sp-pin">📌 Pinned</div>' : ""}
    </div>
    <div class="social-post-body">
      ${p.title ? `<div class="social-post-title">${escapeHTML(p.title)}</div>` : ""}
      ${multiline(p.body || "")}
    </div>
    ${(p.tags && p.tags.length) ? `<div class="social-post-tags">${p.tags.map((t) => `<span class="social-tag">#${escapeHTML(t)}</span>`).join("")}</div>` : ""}
    <div class="social-post-actions">
      <button class="social-act ${liked ? "is-active" : ""}" data-react="${escapeHTML(p.id)}">❤️ <span>${p.likeCount || 0}</span></button>
      <button class="social-act" data-comment-toggle="${escapeHTML(p.id)}">💬 <span>${comments.length}</span></button>
      <button class="social-act ${bookmarked ? "is-active" : ""}" data-bookmark="${escapeHTML(p.id)}">🔖 <span>${bookmarked ? "Saved" : "Save"}</span></button>
      <button class="social-act" data-repost="${escapeHTML(p.id)}">🔁 Repost</button>
    </div>
    <div class="social-comments" id="comments-${escapeHTML(p.id)}" hidden>
      ${comments.map(commentHTML).join("")}
      <form class="social-comment-form" data-comment-form="${escapeHTML(p.id)}">
        <input placeholder="Write a comment…" maxlength="2000" aria-label="Write a comment">
        <button class="social-btn social-btn-primary social-btn-sm" type="submit">Send</button>
      </form>
    </div>
  </article>`;
}

function commentHTML(c) {
  return `<div class="social-comment">
    ${avatarHTML(c.authorName || "?", c.authorId, null, 34)}
    <div class="sc-body"><div class="sc-name">${escapeHTML(c.authorName || "Unknown")}</div><div class="sc-text">${multiline(c.body)}</div></div>
  </div>`;
}

function renderExplore() {
  const view = $("#social-view");
  const people = [...state.profiles.values()].filter((p) => p.id !== state.me?.id);
  view.innerHTML = `<div class="social-section-title"><h2>Explore people</h2></div>` + (people.length
    ? people.map((p) => `<section class="social-card">${personRow(p, p.id === state.me?.id)}</section>`).join("")
    : `<div class="social-empty">No people to show yet. ${state.me ? "" : "Sign in to see the community."}</div>`);
}

function renderCirclesView() {
  const view = $("#social-view");
  const list = state.circles;
  view.innerHTML = `<div class="social-section-title"><h2>Study circles</h2></div>` + (list.length
    ? list.map((g) => `<section class="social-card" style="display:flex;gap:14px;align-items:center">${avatarHTML(g.name, g.id, null, 56)}<div style="flex:1"><div class="sp-name" style="font-weight:700;color:#f0d9bf">${escapeHTML(g.name)} ${g.official ? '<span style="color:var(--gold);font-size:11px">OFFICIAL</span>' : ""}</div><div class="sp-sub" style="color:var(--muted);font-size:13px">${escapeHTML(g.topic || "")} · ${escapeHTML(String(g.memberCount || 0))} members · ${escapeHTML(g.institution || "")}</div><p style="color:#d8c4b0;font-size:14px;margin:6px 0 0">${escapeHTML(g.description || "")}</p></div><button class="social-btn social-btn-ghost social-btn-sm" data-join="${escapeHTML(g.id)}">${state.me && Array.isArray(g.memberIds) && g.memberIds.includes(state.me.id) ? "Joined" : "Join"}</button></section>`).join("")
    : `<div class="social-empty">No study circles yet.</div>`);
}

function renderBookmarks() {
  const view = $("#social-view");
  const posts = sortedPosts().filter((p) => state.bookmarks.has(p.id));
  view.innerHTML = `<div class="social-section-title"><h2>Saved posts</h2></div>` + (posts.length
    ? posts.map((p) => postHTML(p)).join("")
    : `<div class="social-empty">You haven't saved any posts yet. Tap 🔖 on a post to keep it here.</div>`);
}

function renderProfile() {
  const view = $("#social-view");
  if (!state.me) { view.innerHTML = `<div class="social-empty">Sign in to view your profile.</div>`; return; }
  const m = state.me;
  const myPosts = sortedPosts().filter((p) => p.authorId === m.id);
  view.innerHTML = `<section class="social-card" style="text-align:center">
    ${avatarHTML(m.displayName || m.username, m.id, m.avatarUrl, 84)}
    <div class="sp-name" style="font-size:18px;font-weight:800;color:#f0d9bf;margin-top:8px">${escapeHTML(m.displayName || m.username || "You")}</div>
    <div class="sp-handle" style="color:var(--muted)">@${escapeHTML(m.username || "")} · ${escapeHTML(m.academicLevel || "")} · ${escapeHTML(m.institution || "")}</div>
    <p style="color:#d8c4b0;margin-top:10px">${escapeHTML(m.bio || "Nigerian law student on Fire Counsel.")}</p>
  </section>
  <div class="social-section-title"><h2>My posts</h2></div>` + (myPosts.length
    ? myPosts.map((p) => postHTML(p)).join("")
    : `<div class="social-empty">You haven't posted yet.</div>`);
}

function renderMessages() {
  const view = $("#social-view");
  const convs = state.conversations;
  view.innerHTML = `<div class="social-section-title"><h2>Messages</h2></div>` + (convs.length
    ? convs.map((c) => {
        const otherId = (c.participantIds || []).find((id) => id !== state.me?.id);
        const other = state.profiles.get(otherId);
        const last = (c.lastMessage?.body) || "";
        return `<section class="social-card social-person" data-open-conv="${escapeHTML(c.id)}" style="cursor:pointer">${avatarHTML(other?.displayName || "?", otherId, null, 42)}<div class="sp-meta"><div class="sp-name">${escapeHTML(other?.displayName || other?.username || "Conversation")}</div><div class="sp-sub">${escapeHTML(last).slice(0, 60)}</div></div></section>`;
      }).join("")
    : `<div class="social-empty">No conversations yet. Open someone's profile and tap <b>Message</b> to start one.</div>`);
  if (state.activeConversation) renderConversation(state.activeConversation);
}

async function renderConversation(id) {
  const conv = state.conversations.find((c) => c.id === id);
  if (!conv) return;
  const otherId = (conv.participantIds || []).find((x) => x !== state.me?.id);
  const other = state.profiles.get(otherId);
  const msgs = state.messages?.filter((m) => m.conversationId === id) || [];
  const view = $("#social-view");
  view.insertAdjacentHTML("beforeend", `<section class="social-card" id="conv-${escapeHTML(id)}">
    <div class="social-section-title"><h2>${escapeHTML(other?.displayName || "Chat")}</h2></div>
    <div class="social-comments" style="max-height:320px;overflow:auto">${msgs.map((m) => `<div class="social-comment">${avatarHTML(m.senderName || "?", m.senderId, null, 34)}<div class="sc-body"><div class="sc-name">${escapeHTML(m.senderName || "")}</div><div class="sc-text">${multiline(m.body)}</div></div></div>`).join("") || '<p style="color:var(--muted)">No messages yet.</p>'}</div>
    <form class="social-comment-form" data-send-msg="${escapeHTML(id)}"><input placeholder="Type a message…" maxlength="2000" aria-label="Message"><button class="social-btn social-btn-primary social-btn-sm" type="submit">Send</button></form>
  </section>`);
}

// ---------------- actions ----------------
async function createPost() {
  if (!state.me) return openAuthGate();
  const body = $("#composer-body").value.trim();
  if (!body) { toast("Write something first."); return; }
  const type = $("#composer-type").value;
  const tags = $("#composer-tags").value.split(",").map((t) => t.trim().replace(/^#/, "")).filter(Boolean).slice(0, 8);
  const btn = $("#composer-post");
  btn.disabled = true;
  try {
    const r = await api("/api/v1/social/posts", { method: "POST", body: JSON.stringify({ body, type, tags }) });
    state.posts.unshift(r.data);
    renderFeed();
    toast("Posted!");
  } catch (e) { toast(e.message); }
  finally { btn.disabled = false; }
}

async function react(id) {
  try {
    const r = await api(`/api/v1/social/posts/${encodeURIComponent(id)}/react`, { method: "POST" });
    const p = state.posts.find((x) => x.id === id);
    if (p) { p.likes = r.data.likes; p.likeCount = r.data.likeCount; }
    refreshPost(id);
  } catch (e) { toast(e.message); }
}
async function bookmark(id) {
  try {
    await api(`/api/v1/social/posts/${encodeURIComponent(id)}/bookmark`, { method: "POST" });
    if (state.bookmarks.has(id)) state.bookmarks.delete(id); else state.bookmarks.add(id);
    refreshPost(id);
  } catch (e) { toast(e.message); }
}
async function repost(id) {
  try { await api(`/api/v1/social/posts/${encodeURIComponent(id)}/repost`, { method: "POST" }); toast("Reposted!"); }
  catch (e) { toast(e.message); }
}
async function addComment(id, text) {
  try {
    const r = await api(`/api/v1/social/posts/${encodeURIComponent(id)}/comments`, { method: "POST", body: JSON.stringify({ body: text }) });
    state.comments.push(r.data);
    refreshPost(id);
  } catch (e) { toast(e.message); }
}
async function follow(id) {
  if (!state.me) return openAuthGate();
  try {
    await api("/api/v1/social/follow", { method: "POST", body: JSON.stringify({ targetUserId: id }) });
    if (state.following.has(id)) state.following.delete(id); else state.following.add(id);
    renderSuggested(); renderExplore(); renderProfileCard();
  } catch (e) { toast(e.message); }
}
async function joinCircle(id) {
  if (!state.me) return openAuthGate();
  try {
    const r = await api(`/api/v1/social/groups/${encodeURIComponent(id)}/join`, { method: "POST" });
    const g = state.circles.find((c) => c.id === id);
    if (g && r.data?.memberIds) g.memberIds = r.data.memberIds;
    renderCircles(); renderCirclesView();
    toast("Joined circle!");
  } catch (e) { toast(e.message); }
}
async function startConversation(targetId) {
  if (!state.me) return openAuthGate();
  try {
    const r = await api("/api/v1/social/conversations", { method: "POST", body: JSON.stringify({ targetUserId: targetId }) });
    if (!state.conversations.some((c) => c.id === r.data.id)) state.conversations.unshift(r.data);
    state.activeConversation = r.data.id;
    setView("messages");
  } catch (e) { toast(e.message); }
}
async function sendMessage(convId, text) {
  try {
    const r = await api(`/api/v1/social/conversations/${encodeURIComponent(convId)}/messages`, { method: "POST", body: JSON.stringify({ body: text }) });
    state.messages = state.messages || [];
    state.messages.push(r.data);
    renderConversation(convId);
  } catch (e) { toast(e.message); }
}

function refreshPost(id) {
  const el = $(`#post-${CSS.escape(id)}`);
  const p = state.posts.find((x) => x.id === id);
  if (el && p) el.outerHTML = postHTML(p);
}

// ---------------- search ----------------
async function runSearch(q) {
  const box = $("#social-search-results");
  if (!q.trim()) { box.hidden = true; return; }
  try {
    const r = await publicApi(`/api/v1/social/search?q=${encodeURIComponent(q)}`);
    const people = (r.data.people || []).slice(0, 5).map((p) => `<div class="sr-item">${avatarHTML(p.displayName || p.username, p.id, p.avatarUrl, 32)}<div><b style="color:#f0d9bf">${escapeHTML(p.displayName || p.username)}</b><br><small style="color:var(--muted)">@${escapeHTML(p.username || "")}</small></div></div>`).join("");
    const posts = (r.data.posts || []).slice(0, 5).map((p) => `<div class="sr-item"><div><b style="color:#f0d9bf">${escapeHTML(p.authorName || "")}</b><br><small style="color:var(--muted)">${escapeHTML((p.body || "").slice(0, 80))}</small></div></div>`).join("");
    const circles = (r.data.circles || []).slice(0, 5).map((g) => `<div class="sr-item"><div><b style="color:#f0d9bf">${escapeHTML(g.name)}</b><br><small style="color:var(--muted)">${escapeHTML(String(g.memberCount || 0))} members</small></div></div>`).join("");
    box.innerHTML = (people || posts || circles) ? people + posts + circles : `<div class="sr-item">No results.</div>`;
    box.hidden = false;
  } catch { box.hidden = true; }
}

// ---------------- auth gate ----------------
function openAuthGate() {
  const gate = $("#social-auth-gate");
  gate.hidden = false;
  $("#social-signin").onclick = async () => {
    const note = $("#social-auth-note");
    note.textContent = "Signing in…";
    try {
      await authClient.signInWithGoogle();
    } catch (e) { note.textContent = e.message || "Sign-in failed."; }
  };
}
function hideAuthGate() { $("#social-auth-gate").hidden = true; }

// ---------------- wiring ----------------
function wire() {
  $$(".social-nav-item").forEach((b) => b.addEventListener("click", () => setView(b.dataset.view)));

  $("#social-view").addEventListener("click", async (e) => {
    const t = e.target;
    const reactBtn = t.closest("[data-react]");
    const bmBtn = t.closest("[data-bookmark]");
    const repBtn = t.closest("[data-repost]");
    const ctBtn = t.closest("[data-comment-toggle]");
    const followBtn = t.closest("[data-follow]");
    const joinBtn = t.closest("[data-join]");
    const msgBtn = t.closest("[data-message]");
    const openConv = t.closest("[data-open-conv]");
    if (reactBtn) return react(reactBtn.dataset.react);
    if (bmBtn) return bookmark(bmBtn.dataset.bookmark);
    if (repBtn) return repost(repBtn.dataset.repost);
    if (ctBtn) { const c = $(`#comments-${CSS.escape(ctBtn.dataset.commentToggle)}`); if (c) c.hidden = !c.hidden; return; }
    if (followBtn) return follow(followBtn.dataset.follow);
    if (joinBtn) return joinCircle(joinBtn.dataset.join);
    if (msgBtn) return startConversation(msgBtn.dataset.message);
    if (openConv) { state.activeConversation = openConv.dataset.openConv; renderMessages(); return; }
  });

  $("#social-view").addEventListener("submit", async (e) => {
    const cf = e.target.closest("[data-comment-form]");
    const sm = e.target.closest("[data-send-msg]");
    if (cf) {
      e.preventDefault();
      const input = cf.querySelector("input");
      const text = input.value.trim();
      if (!text) return;
      input.value = "";
      await addComment(cf.dataset.commentForm, text);
    } else if (sm) {
      e.preventDefault();
      const input = sm.querySelector("input");
      const text = input.value.trim();
      if (!text) return;
      input.value = "";
      await sendMessage(sm.dataset.sendMsg, text);
    }
  });

  $("#social-suggested").addEventListener("click", (e) => {
    const f = e.target.closest("[data-follow]"); const m = e.target.closest("[data-message]");
    if (f) follow(f.dataset.follow); else if (m) startConversation(m.dataset.message);
  });
  $("#social-circles-card").addEventListener("click", (e) => { const j = e.target.closest("[data-join]"); if (j) joinCircle(j.dataset.join); });
  $("#social-mini-circles").addEventListener("click", (e) => { const j = e.target.closest("[data-join]"); if (j) joinCircle(j.dataset.join); });

  $("#social-view").addEventListener("click", (e) => {
    if (e.target.closest("#composer-post")) createPost();
  });

  const search = $("#social-search");
  search.addEventListener("input", () => { clearTimeout(window.__socialSearch); window.__socialSearch = setTimeout(() => runSearch(search.value), 250); });
  search.addEventListener("focus", () => { if (search.value.trim()) runSearch(search.value); });
  document.addEventListener("click", (e) => { if (!e.target.closest(".social-search")) $("#social-search-results").hidden = true; });

  $("#social-notif-btn").addEventListener("click", () => {
    if (!state.notifications.length) { toast("No notifications."); return; }
    toast(`${state.notifications.length} notification(s) — marked read.`);
    state.notifications.forEach((n) => (n.read = true));
    renderNotificationsDot();
    api("/api/v1/social/notifications/read-all", { method: "POST" }).catch(() => {});
  });
}

// ---------------- boot ----------------
async function boot() {
  wire();
  renderAccount();
  renderAnnouncements();
  renderCircles();
  await loadPublic();
  $("#social-preloader").classList.add("hidden");

  if (authClient && authClient.firebaseAuth) {
    authClient.onAuthStateChanged(authClient.firebaseAuth, (user) => {
      state.auth = user ? "signed-in" : "signed-out";
      if (user) { hideAuthGate(); loadBootstrap(); }
      else { state.me = null; renderAccount(); renderProfileCard(); renderView(); }
    });
  } else {
    // No Firebase in this environment — render public-only shell.
    renderView();
  }
}

boot();

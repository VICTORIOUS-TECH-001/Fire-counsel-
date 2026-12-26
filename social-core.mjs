import { demoCommunity, demoNotifications, isDemoId } from './social-demo.mjs';

const paths = {
  home: '<path d="m3 10 9-7 9 7v9a2 2 0 0 1-2 2h-4v-7H9v7H5a2 2 0 0 1-2-2z"/>',
  compass: '<circle cx="12" cy="12" r="9"/><path d="m16 8-2.5 5.5L8 16l2.5-5.5L16 8Z"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  message: '<path d="M21 11.5a8.4 8.4 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.4 8.4 0 0 1-3.8-.9L3 21l1.9-5.7a8.4 8.4 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.4 8.4 0 0 1 3.8-.9h.5a8.5 8.5 0 0 1 8 8z"/><path d="M8 11h.01M12 11h.01M16 11h.01"/>',
  user: '<circle cx="12" cy="8" r="3.5"/><path d="M5 21v-2a7 7 0 0 1 14 0v2"/>',
  users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/><circle cx="9" cy="7" r="4"/>',
  userplus: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M20 8v6M17 11h6"/><circle cx="9" cy="7" r="4"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/>',
  bell: '<path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.2a1.7 1.7 0 0 0-1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.2a1.7 1.7 0 0 0 1.5-1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3h.1a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.2a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8v.1a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.2a1.7 1.7 0 0 0-1.5 1Z"/>',
  image: '<rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="m21 15-5-5L5 21"/>',
  play: '<rect x="3" y="3" width="18" height="18" rx="5"/><path d="m10 8 6 4-6 4V8Z"/>',
  send: '<path d="m22 2-7 20-4-9-9-4 20-7ZM22 2 11 13"/>',
  heart: '<path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8l1.1 1.1L12 21l7.8-7.5 1.1-1.1a5.5 5.5 0 0 0-.1-7.8Z"/>',
  repost: '<path d="m3 7 4-4 4 4M7 3v13a3 3 0 0 0 3 3h3M21 17l-4 4-4-4m4 4V8a3 3 0 0 0-3-3h-3"/>',
  bookmark: '<path d="M6 3h12a1 1 0 0 1 1 1v17l-7-4-7 4V4a1 1 0 0 1 1-1Z"/>',
  more: '<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a15 15 0 0 1 0 18 15 15 0 0 1 0-18Z"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
  verified: '<path d="m12 2 2.5 2 3.2-.1 1 3 2.7 1.7-.8 3.1.8 3.1-2.7 1.7-1 3-3.2-.1-2.5 2-2.5-2-3.2.1-1-3-2.7-1.7.8-3.1-.8-3.1 2.7-1.7 1-3 3.2.1L12 2Z"/><path d="m8 12 2.5 2.5L16 9"/>',
  arrow: '<path d="M5 12h14m-6-6 6 6-6 6"/>',
  back: '<path d="M19 12H5m6 6-6-6 6-6"/>',
  chevron: '<path d="m9 18 6-6-6-6"/>',
  close: '<path d="m18 6-12 12M6 6l12 12"/>',
  article: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M8 13h8M8 17h6"/>',
  sparkles: '<path d="m12 3 1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8L12 3ZM19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8L19 15ZM5 2l.6 1.4L7 4l-1.4.6L5 6l-.6-1.4L3 4l1.4-.6L5 2Z"/>',
  share: '<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="m8.6 10.5 6.8-4M8.6 13.5l6.8 4"/>',
  trash: '<path d="M3 6h18M8 6V4h8v2M5 6l1 15h12l1-15M10 10v7M14 10v7"/>',
  flag: '<path d="M4 22V3m0 0c6-4 10 4 16 0v11c-6 4-10-4-16 0"/>',
  book: '<path d="M12 7C9 4 5 3 2 4v15c3-1 7 0 10 3 3-3 7-4 10-3V4c-3-1-7 0-10 3Zm0 0v15"/>',
  scale: '<path d="M12 3v17m-4 1h8M5 7h14M4 7l-3 7h6L4 7Zm16 0-3 7h6l-3-7Z"/><path d="M1 14c.8 2 4.2 2 6 0m10 0c.8 2 4.2 2 6 0"/><circle cx="12" cy="5" r="2"/>',
  logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4m7 14 5-5-5-5M21 12H9"/>',
  menu: '<path d="M4 6h16M4 12h16M4 18h16"/>'
};
const icon = (name, cls = '', size = 22) => `<svg class="${cls}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name] || ''}</svg>`;
const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const safeUrl = (value) => /^(?:\/assets\/[a-zA-Z0-9_./-]+\.(?:png|jpe?g|webp|gif)|\/media\/avatar\/[a-f0-9-]{36}\.(?:jpg|png|webp)|https:\/\/[^\s"'<>]+|data:image\/(?:png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+)$/i.test(String(value || '')) ? String(value) : '';
const websiteUrl = (value) => { const site = String(value || '').trim(); return /^(?:https?:\/\/)?[a-z0-9.-]+\.[a-z]{2,}(?:[/?#][^\s<>"']*)?$/i.test(site) ? /^https?:\/\//i.test(site) ? site : `https://${site}` : ''; };
const splitList = (value, separator = ',') => String(value || '').split(separator).map((item) => item.trim()).filter(Boolean);
const safeVideo = (value) => /^https:\/\/[^\s"'<>]+$/i.test(String(value || '')) ? String(value) : '';
const initials = (name) => String(name || 'Student').trim().split(/\s+/).filter(Boolean).map((p) => p[0]).slice(0, 2).join('').toUpperCase();
const date = (value) => value ? new Date(value) : new Date();
const timeAgo = (value) => {
  const d = date(value); const sec = Math.max(0, Math.floor((Date.now() - d.getTime()) / 1000));
  if (sec < 60) return 'Just now'; if (sec < 3600) return `${Math.floor(sec / 60)}m ago`; if (sec < 86400) return `${Math.floor(sec / 3600)}h ago`; if (sec < 604800) return `${Math.floor(sec / 86400)}d ago`;
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
};
const number = (value) => Number(value || 0).toLocaleString('en-US');
const nameOf = (p) => p?.displayName || p?.name || p?.authorName || 'Student';
const asset = (name) => `/assets/images/social/${name}.png`;
const text = (value) => esc(value).replace(/\n/g, '<br>');
const rich = (value) => text(value).replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>').replace(/(^|\s)(#[\w]+)/g, '$1<span class="fc-hashtag">$2</span>');

function avatar(profile, size = 42, extra = '') {
  const p = profile || {}; const photo = safeUrl(p.avatarUrl); const name = nameOf(p);
  return `<span class="fc-avatar ${extra}" style="--fc-avatar-size:${size}px;--fc-hue:${Number(p.hue) || 24}" title="${esc(name)}"><span>${esc(initials(name))}</span>${photo ? `<img src="${esc(photo)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : ''}</span>`;
}
const badge = (profile) => profile?.verified ? `<span class="fc-verified" title="${profile.isDemo ? 'Demo profile' : 'Verified'}">${icon('verified', '', 17)}</span>` : '';
const btn = (action, label, ic = '', extra = '') => `<button type="button" class="fc-btn ${extra}" data-action="${action}">${ic ? icon(ic, '', 18) : ''}${label}</button>`;
const empty = (ic, title, body, action = '') => `<div class="fc-empty"><span>${icon(ic, '', 30)}</span><h3>${esc(title)}</h3><p>${esc(body)}</p>${action}</div>`;

export function mountSocial(root, options = {}) {
  if (!root) return () => {};
  const defaultPublic = async () => {
    const res = await fetch('/api/v1/social/public', { headers: { Accept: 'application/json' } });
    if (!res.ok) throw new Error(`Social is unavailable (${res.status}).`);
    return (await res.json()).data;
  };
  const defaultApi = async (path, init = {}) => {
    const res = await fetch(path, { ...init, headers: { 'Content-Type': 'application/json', ...(init.headers || {}) } });
    if (res.status === 204) return null;
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(body.error || `Request failed (${res.status}).`);
    return body.data ?? body;
  };
  const api = options.api || defaultApi;
  const initial = demoCommunity();
  const state = {
    view: 'feed', filter: 'for-you', notifFilter: 'all', search: '', articleFilter: 'all', articleSearch: '', readerSummary: false, replyTo: null, profiles: initial.profiles, posts: initial.posts,
    comments: initial.comments, stories: initial.stories, groups: [], notifications: initial.notifications, conversations: [], messages: [],
    follows: new Set(), bookmarks: new Set(), me: null, user: options.user || null, preview: true, demoMode: true, loaded: false,
    modal: null, activeConversation: null, profileId: null, commentOpen: null, toast: '', toastTimer: null, menu: null,
    draft: { id: '', type: 'post', title: '', subtitle: '', body: '', tags: '', category: 'General', references: '', audience: 'public', cover: '', video: '', options: ['', ''], ai: false },
    notificationRead: new Set(), localLikes: new Set(), localBookmarks: new Set(), localFollows: new Set(), localReposts: new Set(), localComments: {}, storyIndex: 0
  };
  const $ = (selector) => root.querySelector(selector);
  const profile = (id) => state.profiles.find((p) => p.id === id) || (id === state.me?.id ? state.me : undefined);
  const me = () => state.me || (state.user ? { ...state.user, id: state.user.id || state.user.uid, displayName: state.user.displayName || state.user.fullName || 'Student' } : null) || { id: '', displayName: 'You', username: 'you', avatarUrl: asset('mmaka') };
  const signed = () => Boolean(state.user || state.me?.id && !isDemoId(state.me.id));
  const requireSignIn = () => { if (signed()) return true; state.modal = { type: 'signin' }; renderModal(); return false; };
  const call = (path, method = 'POST', body) => api(`/api/v1/social${path}`, { method, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
  const setToast = (message) => { state.toast = message; const el = $('#fc-toast'); if (el) { el.textContent = message; el.hidden = false; } clearTimeout(state.toastTimer); state.toastTimer = setTimeout(() => { if ($('#fc-toast')) $('#fc-toast').hidden = true; }, 3200); };

  function navItem(view, label, ic, badgeCount = 0) {
    return `<button type="button" class="fc-nav-item ${state.view === view ? 'active' : ''}" data-action="view" data-view="${view}" ${state.view === view ? 'aria-current="page"' : ''}>${icon(ic)}<span>${label}</span>${badgeCount ? `<b>${badgeCount}</b>` : ''}</button>`;
  }

  function shell() {
    root.innerHTML = `<div class="fc-social"><header class="fc-top"><div class="fc-top-inner"><button type="button" class="fc-brand" data-action="view" data-view="feed" aria-label="Fire Counsel Social home"><span class="fc-brand-mark"><img src="${asset('logo')}" alt="" width="38" height="41"></span><span><strong>Fire Counsel</strong><small>Social<span>.</span></small></span></button><form class="fc-search" data-form="search"><span>${icon('search', '', 19)}</span><input id="fc-search" type="search" placeholder="Search people, posts and more…" aria-label="Search Fire Counsel Social" autocomplete="off"><div id="fc-search-results" class="fc-search-results" hidden></div></form><div class="fc-top-actions"><button type="button" class="fc-icon fc-mobile-search" data-action="search" aria-label="Search">${icon('search')}</button><button type="button" class="fc-icon fc-top-bell" data-action="view" data-view="notifications" aria-label="Notifications">${icon('bell')}<i id="fc-bell-count" class="fc-dot">2</i></button><button type="button" class="fc-icon fc-top-message" data-action="view" data-view="messages" aria-label="Messages">${icon('message')}</button><button type="button" class="fc-account" data-action="account" aria-label="Account" id="fc-account"></button></div></div></header><div class="fc-layout"><aside class="fc-left" aria-label="Social navigation"><div id="fc-welcome"></div><div class="fc-side-nav" id="fc-side-nav"></div><div class="fc-left-footer"><span>${icon('scale', '', 15)} Part of the Fire Counsel ecosystem</span><a href="/student-workspace/">Student Workspace ${icon('arrow', '', 14)}</a></div></aside><main class="fc-main" id="fc-main" aria-live="polite"></main><aside class="fc-right" aria-label="Community"><section class="fc-card fc-notification-card"><div class="fc-card-heading"><div><h2>Notifications</h2><p id="fc-notice-sub">What’s happening in your network</p></div><button type="button" class="fc-icon fc-small" data-action="notification-settings" aria-label="Notification settings">${icon('settings', '', 21)}</button></div><div id="fc-notification-filters"></div><div id="fc-notification-list"></div><button type="button" class="fc-view-all" data-action="view" data-view="notifications">View all notifications ${icon('arrow', '', 16)}</button></section><section class="fc-card fc-people-card"><div class="fc-card-heading"><div><h2>People to follow</h2><p>Grow your legal network</p></div>${icon('users', 'fc-orange', 22)}</div><div id="fc-suggested"></div><button type="button" class="fc-view-all" data-action="view" data-view="explore">Explore people ${icon('arrow', '', 16)}</button></section><div class="fc-community-note"><span>${icon('scale', '', 19)}</span><p><strong>Better together.</strong><br>Connect with law students across Nigeria.</p></div></aside></div><nav class="fc-bottom" aria-label="Mobile social navigation"><button type="button" data-action="view" data-view="feed" data-bottom="feed" aria-label="Home">${icon('home')}<span>Home</span></button><button type="button" data-action="view" data-view="explore" data-bottom="explore" aria-label="Explore">${icon('compass')}<span>Explore</span></button><button type="button" class="fc-create" data-action="compose" aria-label="Create">${icon('plus', '', 29)}</button><button type="button" data-action="view" data-view="messages" data-bottom="messages" aria-label="Messages">${icon('message')}<span>Messages</span></button><button type="button" data-action="view" data-view="profile" data-bottom="profile" aria-label="Profile">${icon('user')}<span>Profile</span></button></nav><div id="fc-modal"></div><div class="fc-toast" id="fc-toast" role="status" aria-live="polite" hidden></div></div>`;
  }

  function renderAccount() {
    const el = $('#fc-account'); if (!el) return;
    el.innerHTML = signed() ? avatar(me(), 38) : `<span class="fc-signin-small">Sign in</span>${avatar({ displayName: 'You', avatarUrl: asset('mmaka') }, 36)}`;
    const bell = $('#fc-bell-count'); if (bell) { const count = notifications().filter((n) => !n.read).length; bell.textContent = String(Math.min(count, 99)); bell.hidden = !count; }
  }

  function welcomeArt() { return `<div class="fc-welcome-art"><img src="${asset('welcome-art')}" alt="" width="385" height="495"></div>`; }

  function renderWelcome() {
    const el = $('#fc-welcome'); if (!el) return;
    el.innerHTML = `<section class="fc-welcome">${welcomeArt()}<div class="fc-welcome-copy"><h2>Fire Counsel <em>Social<span>.</span></em></h2><strong>Connect · Learn · Share · Grow</strong><p>A vibrant community for law students and future lawyers.</p><button type="button" class="fc-primary" data-action="get-started">${signed() ? 'Share something' : 'Get Started'} ${icon('arrow', '', 18)}</button></div></section>`;
  }

  function renderNav() {
    const el = $('#fc-side-nav'); if (!el) return;
    el.innerHTML = `<p class="fc-side-label">YOUR SPACE</p>${navItem('feed', 'Home feed', 'home')}${navItem('explore', 'Explore people', 'compass')}${navItem('articles', 'Articles', 'article')}${navItem('reels', 'Reels', 'play')}${navItem('groups', 'Study circles', 'users')}${navItem('saved', 'Saved', 'bookmark')}${navItem('messages', 'Messages', 'message', state.messages.filter((m) => !m.readBy?.includes(state.me?.id) && m.senderId !== state.me?.id).length)}${navItem('profile', 'My profile', 'user')}`;
    root.querySelectorAll('[data-bottom]').forEach((el) => { el.classList.toggle('active', el.dataset.bottom === state.view); if (el.dataset.bottom === state.view) el.setAttribute('aria-current', 'page'); else el.removeAttribute('aria-current'); });
  }

  function notifications() {
    if (signed()) return state.notifications || [];
    return (state.demoMode || state.preview ? state.notifications.length ? state.notifications : demoNotifications() : []).map((n) => ({ ...n, read: n.read || state.notificationRead.has(n.id) }));
  }

  function filteredNotifications() {
    const list = notifications();
    return list.filter((n) => state.notifFilter === 'all' || state.notifFilter === 'likes' && n.type === 'reaction' || state.notifFilter === 'comments' && n.type === 'comment' || state.notifFilter === 'follows' && n.type === 'follow');
  }

  function notificationRow(n) {
    const p = profile(n.actorId) || { displayName: n.actorName || 'Student' };
    const type = n.type === 'reaction' ? 'heart' : n.type === 'comment' ? 'message' : n.type === 'follow' ? 'userplus' : 'bell';
    let summary = n.summary || 'sent you a notification';
    if (summary.startsWith(nameOf(p))) summary = summary.slice(nameOf(p).length).trim();
    if (summary.startsWith('liked')) summary = `liked your post`;
    return `<button type="button" class="fc-notice ${n.read ? '' : 'unread'}" data-action="notification" data-id="${esc(n.id)}"><span class="fc-notice-avatar">${avatar(p, 43)}<i class="fc-notice-type ${n.type}">${icon(type, '', 13)}</i></span><span class="fc-notice-copy"><strong>${esc(nameOf(p))}</strong> ${esc(summary)}<small>${esc(timeAgo(n.createdAt))}</small></span><span class="fc-notice-end ${n.type}">${icon(type, '', 22)}</span></button>`;
  }

  function renderNotifications(full = false) {
    const filters = $('#fc-notification-filters');
    if (filters) filters.innerHTML = `<div class="fc-notice-filters">${[['all','All'],['likes','Likes'],['comments','Comments'],['follows','Follows']].map(([id,label]) => `<button type="button" class="${state.notifFilter === id ? 'active' : ''}" data-action="notification-filter" data-filter="${id}">${label}${id === 'all' ? ` <span>(${notifications().length})</span>` : ''}</button>`).join('')}</div>`;
    const list = $('#fc-notification-list'); if (list) list.innerHTML = notificationList(false);
    const sub = $('#fc-notice-sub'); if (sub) sub.textContent = signed() ? 'What’s happening in your network' : state.demoMode || state.preview ? 'Demo activity · sign in for yours' : 'What’s happening in your network';
    if (full && $('#fc-full-notifications')) $('#fc-full-notifications').innerHTML = notificationList(true);
  }

  function notificationList(full) {
    const list = filteredNotifications(); if (!list.length) return empty('bell', 'You’re all caught up', 'Likes, comments and new followers will show up here.');
    const visible = full ? list : list.slice(0, 8); let last = '';
    return visible.map((n, index) => { const days = Math.floor((Date.now() - date(n.createdAt).getTime()) / 86400000); const key = days === 0 ? 'Today' : days === 1 ? 'Yesterday' : 'Earlier'; const heading = key !== last ? `<p class="fc-notice-date">${key}</p>` : ''; last = key; return `${heading}${notificationRow(n)}${!full && index === 7 ? '' : ''}`; }).join('');
  }

  function personRow(p, compact = false) {
    return `<div class="fc-person"><button type="button" class="fc-person-open" data-action="person" data-id="${esc(p.id)}">${avatar(p, compact ? 42 : 54)}<span><strong>${esc(nameOf(p))} ${badge(p)}</strong><small>${esc(p.institution || p.headline || 'Law student')}</small>${!compact && p.isDemo ? '<i>Demo student</i>' : ''}</span></button>${p.id !== state.me?.id ? `<button type="button" class="fc-follow ${state.follows.has(p.id) || state.localFollows.has(p.id) ? 'following' : ''}" data-action="follow" data-id="${esc(p.id)}">${state.follows.has(p.id) || state.localFollows.has(p.id) ? icon('check', '', 16) : icon('plus', '', 16)}<span>${state.follows.has(p.id) || state.localFollows.has(p.id) ? 'Following' : 'Follow'}</span></button>` : ''}</div>`;
  }

  function renderSuggested() {
    const el = $('#fc-suggested'); if (!el) return;
    const preferred = ['demo-chioma', 'demo-victor', 'demo-lawhub'];
    const list = [...state.profiles].filter((p) => p.id !== state.me?.id).sort((a,b) => (preferred.indexOf(a.id) < 0 ? 99 : preferred.indexOf(a.id)) - (preferred.indexOf(b.id) < 0 ? 99 : preferred.indexOf(b.id))).slice(0, 3);
    el.innerHTML = list.length ? list.map((p) => personRow(p, true)).join('') : '<p class="fc-muted">New students will appear here.</p>';
  }

  function heading(title, subtitle = '', action = '') { return `<div class="fc-page-heading"><div><h1>${esc(title)}<span>.</span></h1>${subtitle ? `<p>${esc(subtitle)}</p>` : ''}</div>${action}</div>`; }

  function storyRow() {
    const list = state.stories.slice(0, 6);
    return `<section class="fc-stories" aria-label="Stories"><button type="button" class="fc-story" data-action="story-add">${avatar(me(), 61, 'fc-story-avatar')}<i>${icon('plus', '', 16)}</i><span>Add Story</span></button>${list.map((s) => { const p = profile(s.authorId); return `<button type="button" class="fc-story" data-action="story" data-id="${esc(s.id)}">${avatar(p, 61, `fc-story-avatar ${s.viewedBy?.includes(state.me?.id) ? 'seen' : ''}`)}<span>${esc(p?.id === 'demo-unn-law' ? 'Unn_Law' : p?.id === 'demo-lawhub' ? 'LawHub' : p?.id === 'demo-victor' ? 'Victor' : p?.id === 'demo-chioma' ? 'Chioma' : nameOf(p).split(' ')[0])}</span></button>`; }).join('')}</section>`;
  }

  function composerBar() { return `<section class="fc-composer"><button type="button" class="fc-composer-avatar" data-action="account" aria-label="Account">${avatar(me(), 45)}</button><button type="button" class="fc-composer-prompt" data-action="compose">What’s on your mind?</button><button type="button" class="fc-icon fc-small" data-action="compose-image" aria-label="Add a photo">${icon('image', '', 23)}</button><button type="button" class="fc-icon fc-small" data-action="compose-reel" aria-label="Create a reel">${icon('play', '', 23)}</button><button type="button" class="fc-send" data-action="compose" aria-label="Create a post">${icon('send', '', 23)}</button></section>`; }

  function count(post, kind) {
    if (kind === 'likes') return Object.keys(post.reactionsByUser || {}).length || Number(post.likeCount || 0);
    if (kind === 'comments') return Math.max(Number(post.commentCount || 0), state.comments.filter((c) => c.postId === post.id && !c.deleted).length, (state.localComments[post.id] || []).length);
    if (kind === 'reposts') return (post.repostUserIds || []).length;
    return 0;
  }

  function commentRow(c) {
    const liked = Boolean(c.reactionsByUser?.[state.me?.id]);
    return `<div class="fc-comment ${c.parentId ? 'reply' : ''}">${avatar(profile(c.authorId) || { displayName: c.authorName }, 33)}<div><strong>${esc(c.authorName || nameOf(profile(c.authorId)))}</strong><p>${text(c.body)}</p><div class="fc-comment-tools"><button type="button" data-action="comment-like" data-id="${esc(c.id)}" aria-pressed="${liked}">${liked ? 'Liked' : 'Like'}${c.likeCount ? ` (${number(c.likeCount)})` : ''}</button><button type="button" data-action="comment-reply" data-id="${esc(c.id)}" data-post="${esc(c.postId)}">Reply</button>${c.authorId === state.me?.id ? `<button type="button" data-action="comment-delete" data-id="${esc(c.id)}">Delete</button>` : ''}</div></div></div>`;
  }

  function postCard(p) {
    const author = profile(p.authorId) || { id: p.authorId, displayName: p.authorName || 'Student', username: p.authorUsername || 'student', institution: p.institution };
    const liked = Boolean(p.reactionsByUser?.[state.me?.id]) || state.localLikes.has(p.id); const saved = state.bookmarks.has(p.id) || state.localBookmarks.has(p.id); const reposted = p.repostUserIds?.includes(state.me?.id) || state.localReposts.has(p.id);
    const mine = p.authorId === state.me?.id; const media = p.coverImage || p.videoPoster || p.mediaUrls?.[0]; const comments = [...state.comments, ...(state.localComments[p.id] || [])].filter((c) => c.postId === p.id && !c.deleted);
    return `<article class="fc-post" id="fc-post-${esc(p.id)}"><header class="fc-post-head"><button type="button" data-action="person" data-id="${esc(author.id)}" aria-label="Open ${esc(nameOf(author))}'s profile">${avatar(author, 46)}</button><div><button type="button" class="fc-post-name" data-action="person" data-id="${esc(author.id)}">${esc(nameOf(author))} ${badge(author)}</button><p>${esc(timeAgo(p.createdAt))} <span>·</span> ${esc(author.institution === 'University of Nigeria, Nsukka' ? 'UNN' : author.institution || p.institution || 'Fire Counsel')} <span>·</span> ${icon('globe', '', 13)}</p></div><div class="fc-post-menu"><button type="button" class="fc-icon fc-small" data-action="post-menu" data-id="${esc(p.id)}" aria-label="More options for this post">${icon('more', '', 23)}</button>${state.menu === p.id ? `<div class="fc-menu"><button type="button" data-action="share" data-id="${esc(p.id)}">${icon('share', '', 16)} Share post</button><button type="button" data-action="report" data-id="${esc(p.id)}">${icon('flag', '', 16)} Report post</button>${mine ? `<button type="button" data-action="edit-post" data-id="${esc(p.id)}">${icon('article', '', 16)} Edit post</button><button type="button" data-action="delete-post" data-id="${esc(p.id)}">${icon('trash', '', 16)} Delete post</button>` : `<button type="button" data-action="block" data-id="${esc(p.authorId)}">${icon('flag', '', 16)} Block student</button>`}</div>` : ''}</div></header><div class="fc-post-body">${p.type === 'article' ? `<span class="fc-post-type">${icon('article', '', 15)} Article <i>·</i> ${Math.max(1, Math.ceil((p.body || '').split(/\s+/).length / 200))} min read</span>` : ''}${p.title ? `<h2>${esc(p.title)}</h2>` : ''}${p.subtitle ? `<p class="fc-subtitle">${esc(p.subtitle)}</p>` : ''}<p>${rich(p.type === 'article' ? (p.body || '').split('\n\n').slice(0, 1).join(' ') : p.body)}</p>${p.type === 'article' ? `<button type="button" class="fc-read" data-action="article" data-id="${esc(p.id)}">Continue reading ${icon('arrow', '', 16)}</button>` : ''}${p.tags?.length ? `<div class="fc-tags">${p.tags.slice(0, 3).map((tag) => `<button type="button" data-action="tag" data-tag="${esc(tag)}">#${esc(tag)}</button>`).join('')}</div>` : ''}</div>${p.type === 'reel' && p.videoUrl ? `<video class="fc-post-media" src="${esc(safeVideo(p.videoUrl))}" ${media ? `poster="${esc(safeUrl(media))}"` : ''} controls playsinline preload="metadata"></video>` : media ? `<button type="button" class="fc-media-button" data-action="${p.type === 'article' ? 'article' : p.type === 'reel' ? 'reel' : 'image'}" data-id="${esc(p.id)}" aria-label="${p.type === 'article' ? 'Read article' : 'Open post media'}"><img class="fc-post-media" src="${esc(safeUrl(media))}" alt="${esc(p.title || (p.id === 'demo-post-mmaka' ? 'Lady Justice at the University of Nigeria, Nsukka' : 'Post media'))}" loading="lazy">${p.type === 'reel' ? `<span class="fc-play">${icon('play', '', 42)}</span>` : ''}</button>` : ''}${p.pollOptions?.length ? `<div class="fc-poll">${p.pollOptions.map((o) => `<button type="button" data-action="vote" data-id="${esc(p.id)}" data-option="${esc(o.id)}">${esc(o.text)} <small>${(o.voterIds || []).length}</small></button>`).join('')}</div>` : ''}<footer class="fc-post-actions"><button type="button" class="${liked ? 'liked' : ''}" data-action="like" data-id="${esc(p.id)}" aria-label="Like post" aria-pressed="${liked}">${icon('heart', '', 23)}<span>${number(count(p, 'likes') + (state.localLikes.has(p.id) && !p.reactionsByUser?.[state.me?.id] ? 1 : 0))}</span></button><button type="button" data-action="comments" data-id="${esc(p.id)}" aria-label="Comments">${icon('message', '', 23)}<span>${number(count(p, 'comments'))}</span></button><button type="button" class="${reposted ? 'reposted' : ''}" data-action="repost" data-id="${esc(p.id)}" aria-label="Repost">${icon('repost', '', 23)}<span>${number(count(p, 'reposts') + (state.localReposts.has(p.id) ? 1 : 0))}</span></button><button type="button" class="fc-save ${saved ? 'saved' : ''}" data-action="bookmark" data-id="${esc(p.id)}" aria-label="${saved ? 'Remove from saved' : 'Save post'}" aria-pressed="${saved}">${icon('bookmark', '', 23)}</button></footer>${state.commentOpen === p.id ? `<div class="fc-comments">${comments.slice(0, 12).map(commentRow).join('') || '<p class="fc-muted">Be the first to add something thoughtful.</p>'}<form data-form="comment" data-id="${esc(p.id)}"><input name="body" placeholder="Write a comment…" aria-label="Write a comment" maxlength="2000" required><button type="submit" class="fc-send" aria-label="Send comment">${icon('send', '', 19)}</button></form></div>` : ''}</article>`;
  }

  function feed() {
    const list = state.posts.filter((p) => p.status !== 'draft' && p.status !== 'deleted' && p.status !== 'removed' && p.type !== 'reel').filter((p) => state.filter !== 'following' || p.authorId === state.me?.id || state.follows.has(p.authorId) || state.localFollows.has(p.authorId)).sort((a,b) => state.filter === 'latest' ? date(b.createdAt) - date(a.createdAt) : (b.isPinned ? 1 : 0) - (a.isPinned ? 1 : 0) || date(b.createdAt) - date(a.createdAt));
    return `${heading('Home feed', 'Your community, in one place.', signed() ? '' : btn('welcome', 'Get Started', 'arrow', 'fc-secondary fc-mobile-welcome'))} ${storyRow()}${composerBar()}<div class="fc-feed-filters" role="tablist" aria-label="Feed filter">${[['for-you','For you'],['following','Following'],['latest','Latest']].map(([id,label]) => `<button type="button" role="tab" aria-selected="${state.filter === id}" class="${state.filter === id ? 'active' : ''}" data-action="feed-filter" data-filter="${id}">${label}</button>`).join('')}<span>${icon('globe', '', 15)} Public feed${state.demoMode ? ' · <i class="fc-demo-label">Demo community</i>' : ''}</span></div>${list.length ? list.map(postCard).join('') : empty('home', 'Your feed is quiet for now', 'Follow a few students or share the first idea. The best feeds are built, not found.', btn('explore', 'Find students', 'compass', 'fc-primary'))}`;
  }

  function explore() {
    const q = state.search.trim().toLowerCase().replace(/^#/, '');
    const list = state.profiles.filter((p) => p.id !== state.me?.id && (!q || `${p.displayName} ${p.username} ${p.institution} ${p.headline}`.toLowerCase().includes(q)));
    const posts = q ? state.posts.filter((p) => p.status !== 'draft' && `${p.title || ''} ${p.body || ''} ${(p.tags || []).join(' ')}`.toLowerCase().includes(q)) : [];
    const groups = q ? state.groups.filter((g) => `${g.name} ${g.topic || ''} ${g.description || ''}`.toLowerCase().includes(q)) : [];
    const tags = q ? [...new Set(state.posts.flatMap((p) => p.tags || []).filter((tag) => tag.toLowerCase().includes(q)))].slice(0, 8) : [];
    return `${heading('Explore people', 'Find your people. Build your network.')}<div class="fc-card fc-explore"><div class="fc-explore-search">${icon('search', '', 21)}<input type="search" data-input="explore" placeholder="Search students, posts, groups or #hashtags" aria-label="Search students" value="${esc(state.search)}"></div>${list.length ? list.map((p) => personRow(p)).join('') : !posts.length && !groups.length && !tags.length ? empty('users', 'No students found', 'Try another name, university or topic.') : ''}${q && (posts.length || groups.length || tags.length) ? `<div class="fc-explore-results">${tags.length ? `<h2>Hashtags</h2><div class="fc-tags">${tags.map((tag) => `<button type="button" data-action="tag" data-tag="${esc(tag)}">#${esc(tag)}</button>`).join('')}</div>` : ''}${groups.length ? `<h2>Study circles</h2>${groups.map((g) => `<article class="fc-card fc-group"><span>${icon('users', '', 24)}</span><div><h2>${esc(g.name)}</h2><p>${esc(g.description || g.topic || '')}</p></div><button type="button" class="fc-follow" data-action="join" data-id="${esc(g.id)}">Join</button></article>`).join('')}` : ''}${posts.length ? `<h2>Posts & articles</h2>${posts.map(postCard).join('')}` : ''}</div>` : ''}</div>`;
  }

  function articles() {
    const q = state.articleSearch.trim().toLowerCase();
    const drafts = state.posts.filter((p) => p.type === 'article' && p.status === 'draft' && p.authorId === state.me?.id);
    const list = state.posts.filter((p) => p.type === 'article' && p.status !== 'deleted' && p.status !== 'removed' && (state.articleFilter === 'drafts' ? p.status === 'draft' && p.authorId === state.me?.id : p.status !== 'draft' && (state.articleFilter !== 'mine' || p.authorId === state.me?.id) && (state.articleFilter !== 'saved' || state.bookmarks.has(p.id) || state.localBookmarks.has(p.id)))).filter((p) => !q || `${p.title || ''} ${p.body || ''} ${p.category || ''} ${(p.tags || []).join(' ')}`.toLowerCase().includes(q));
    const featured = list[0];
    return `${heading('Articles', 'Long-form writing by students, for students.', btn('compose-article', 'Write article', 'article', 'fc-primary'))}<div class="fc-card fc-article-tools"><div class="fc-explore-search">${icon('search', '', 20)}<input type="search" data-input="article-search" placeholder="Search articles…" aria-label="Search articles" value="${esc(state.articleSearch)}"></div><div class="fc-feed-filters" role="tablist" aria-label="Article filter">${[['all','All articles'],['mine','Written by me'],['saved','Saved by me'],['drafts',`Drafts${drafts.length ? ` (${drafts.length})` : ''}`]].map(([id,label]) => `<button type="button" role="tab" aria-selected="${state.articleFilter === id}" class="${state.articleFilter === id ? 'active' : ''}" data-action="article-filter" data-filter="${id}">${label}</button>`).join('')}</div></div>${state.articleFilter === 'drafts' ? list.map((p) => `<article class="fc-card fc-draft"><div><strong>${esc(p.title || 'Untitled draft')}</strong><p>${esc(timeAgo(p.createdAt))} · Private draft</p></div>${btn('edit-post', 'Continue writing', 'article', 'fc-secondary').replace('data-action="edit-post"', `data-action="edit-post" data-id="${esc(p.id)}"`)}</article>`).join('') : list.length ? `${featured ? `<div class="fc-featured"><span>FEATURED ARTICLE</span>${postCard(featured)}</div>` : ''}${list.slice(1).map(postCard).join('')}` : ''}${!list.length ? empty('article', state.articleFilter === 'drafts' ? 'No drafts yet' : 'No articles here yet', state.articleFilter === 'drafts' ? 'Save an article draft to keep it private while you write.' : 'Share a clear argument, cite the authority and invite a thoughtful critique.', btn('compose-article', 'Write your first article', 'article', 'fc-primary')) : ''}`;
  }

  function reels() {
    const list = state.posts.filter((p) => p.type === 'reel' && p.status !== 'draft' && p.status !== 'deleted');
    return `${heading('Reels', 'Short lessons. Big ideas.', btn('compose-reel', 'Create reel', 'play', 'fc-primary'))}${list.length ? list.map(postCard).join('') : empty('play', 'No reels yet', 'Share a 60-second lesson, a moot drill or a case in a minute.', btn('compose-reel', 'Create a reel', 'play', 'fc-primary'))}`;
  }

  function groups() {
    return `${heading('Study circles', 'Learn together, across campuses.', btn('group', 'Create circle', 'plus', 'fc-primary'))}${state.groups.length ? state.groups.map((g) => `<article class="fc-card fc-group"><span>${icon('users', '', 28)}</span><div><h2>${esc(g.name)}</h2><p>${esc(g.description || g.topic || 'A space to learn together.')}</p><small>${number(g.memberCount || g.memberIds?.length || 0)} members</small></div><button type="button" class="fc-follow" data-action="join" data-id="${esc(g.id)}">${g.memberIds?.includes(state.me?.id) ? 'Leave' : 'Join'}</button></article>`).join('') : empty('users', 'A circle starts with you', 'Create a study circle for your course, campus or a legal topic you love.', btn('group', 'Create a circle', 'plus', 'fc-primary'))}`;
  }

  function saved() {
    const list = state.posts.filter((p) => state.bookmarks.has(p.id) || state.localBookmarks.has(p.id));
    return `${heading('Saved', 'Your private reading list.')}${list.length ? list.map(postCard).join('') : empty('bookmark', 'Nothing saved yet', 'Tap the bookmark on any post or article to keep it here.')}`;
  }

  function profileDetails(p) {
    const website = websiteUrl(p.website); const showInstitution = p.privacy?.showInstitution !== false;
    const meta = [showInstitution && p.institution, p.faculty, p.academicLevel, p.roleLabel].filter(Boolean);
    const list = (title, items) => items?.length ? `<div><strong>${esc(title)}</strong><p>${items.map((item) => esc(item)).join(' · ')}</p></div>` : '';
    return `${meta.length ? `<p>${meta.map((item) => esc(item)).join(' · ')}</p>` : ''}${website ? `<p><a class="fc-profile-link" href="${esc(website)}" target="_blank" rel="noopener noreferrer">${esc(p.website)}</a></p>` : ''}${p.createdAt || p.joinedAt ? `<p class="fc-muted">Joined ${esc(new Date(p.createdAt || p.joinedAt).toLocaleDateString('en-US', { month: 'short', year: 'numeric' }))}</p>` : ''}<div class="fc-profile-lists">${list('Skills', p.skills)}${list('Interests', p.interests)}${list('Achievements', p.achievements)}</div>`;
  }

  function profileView() {
    const p = state.profileId ? profile(state.profileId) : state.me || null;
    if (!p) return `${heading('My profile', 'Your student identity, across Fire Counsel.')}${empty('user', 'Make it yours', 'Sign in to build your public student profile and connect with other students.', btn('signin', 'Sign in with Google', 'user', 'fc-primary'))}`;
    const mine = p.id === state.me?.id; const posts = state.posts.filter((post) => post.authorId === p.id && post.status !== 'draft');
    return `${heading(mine ? 'My profile' : nameOf(p), p.headline || 'Law student · Fire Counsel', mine ? btn('edit-profile', 'Edit profile', 'user', 'fc-secondary') : '')}<section class="fc-card fc-profile"><div class="fc-profile-cover"></div><div class="fc-profile-details">${avatar(p, 88)}<h2>${esc(nameOf(p))} ${badge(p)}</h2><p>@${esc(p.username || 'student')} ${p.isDemo ? '<i>Demo student</i>' : ''}</p><p>${esc(p.bio || p.headline || '')}</p>${profileDetails(p)}<div>${!mine ? `<button type="button" class="fc-primary" data-action="message-person" data-id="${esc(p.id)}">${icon('message', '', 18)} Message</button><button type="button" class="fc-secondary" data-action="follow" data-id="${esc(p.id)}">${state.follows.has(p.id) || state.localFollows.has(p.id) ? 'Following' : 'Follow'}</button>` : ''}</div></div></section><h2 class="fc-section-title">Posts <span>${posts.length}</span></h2>${posts.length ? posts.map(postCard).join('') : empty('article', 'No posts yet', 'This student hasn’t published anything yet.')}`;
  }

  function messages() {
    if (!signed()) return `${heading('Messages', 'Conversations between students, not with admin.')}${empty('message', 'Your conversations live here', 'Sign in to chat privately with students in your network.', btn('signin', 'Sign in to chat', 'message', 'fc-primary'))}<div class="fc-card fc-explore"><h2 class="fc-section-title">Start a conversation</h2>${state.profiles.slice(0, 4).map((p) => personRow(p, true)).join('')}</div>`;
    const active = state.conversations.find((c) => c.id === state.activeConversation); const recipient = active ? profile(active.participantIds?.find((id) => id !== state.me?.id)) : null;
    return `${heading('Messages', 'Private conversations between students.')}<div class="fc-messages"><aside><h2>Conversations</h2>${state.conversations.length ? state.conversations.map((c) => { const p = profile(c.participantIds?.find((id) => id !== state.me?.id)); return `<button type="button" class="${c.id === state.activeConversation ? 'active' : ''}" data-action="conversation" data-id="${esc(c.id)}">${avatar(p, 40)}<span><strong>${esc(nameOf(p))}</strong><small>${esc(state.messages.filter((m) => m.conversationId === c.id).at(-1)?.body || 'Start a conversation')}</small></span></button>`; }).join('') : '<p class="fc-muted">No conversations yet.</p>'}<button type="button" class="fc-secondary" data-action="explore">${icon('plus', '', 17)} Find students</button></aside><section>${active ? `<header>${avatar(recipient, 40)}<strong>${esc(nameOf(recipient))}</strong></header><div class="fc-chat">${state.messages.filter((m) => m.conversationId === active.id).map((m) => `<p class="${m.senderId === state.me?.id ? 'mine' : ''}">${text(m.body)}<small>${esc(timeAgo(m.createdAt))}</small></p>`).join('')}</div><form data-form="message"><input name="body" placeholder="Write a message…" aria-label="Write a message" maxlength="3000" required><button type="submit" class="fc-send" aria-label="Send message">${icon('send', '', 20)}</button></form>` : empty('message', 'Choose a conversation', 'Open a student profile to send them a message.')}</section></div>`;
  }

  function renderMain() {
    const el = $('#fc-main'); if (!el) return;
    const main = { feed, explore, articles, reels, groups, saved, profile: profileView, messages }[state.view];
    el.innerHTML = state.view === 'notifications' ? `${heading('Notifications', signed() ? 'What’s happening in your network.' : 'Demo activity · sign in for your own notifications.', btn('mark-read', 'Mark all read', 'check', 'fc-secondary'))}<section class="fc-card fc-full-notice"><div>${$('#fc-notification-filters')?.innerHTML || ''}</div><div id="fc-full-notifications">${notificationList(true)}</div></section>` : main ? main() : feed();
  }

  function renderAll() { renderAccount(); renderWelcome(); renderNav(); renderNotifications(); renderSuggested(); renderMain(); }

  function setView(view) { state.view = view; state.profileId = null; renderNav(); renderMain(); if (window.innerWidth < 900) window.scrollTo({ top: 0, behavior: 'smooth' }); }

  async function loadPublic() {
    try {
      const data = await (options.publicApi || defaultPublic)();
      if (!data) throw new Error('No public data');
      state.profiles = Array.isArray(data.profiles) ? data.profiles : initial.profiles; state.posts = Array.isArray(data.posts) ? data.posts : initial.posts;
      state.comments = Array.isArray(data.comments) ? data.comments : initial.comments; state.groups = Array.isArray(data.groups || data.circles) ? (data.groups || data.circles) : [];
      state.stories = Array.isArray(data.stories) ? data.stories : initial.stories; state.preview = Boolean(data.preview); state.demoMode = Boolean(data.demoMode); if (!signed()) state.notifications = data.notifications || (state.demoMode ? demoNotifications() : []);
    } catch { state.preview = true; state.demoMode = true; if (!signed()) state.notifications = demoNotifications(); }
    state.loaded = true; renderAll(); openDeepLink(); if (signed()) await loadBootstrap();
  }

  async function loadBootstrap() {
    if (!signed()) return;
    try {
      const data = await call('/bootstrap', 'GET'); if (!data) return;
      state.me = data.me || state.me; state.profiles = Array.isArray(data.profiles) ? data.profiles : state.profiles;
      if (state.me && !state.profiles.some((p) => p.id === state.me.id)) state.profiles.push(state.me);
      state.posts = Array.isArray(data.posts) ? data.posts : state.posts; state.comments = Array.isArray(data.comments) ? data.comments : state.comments;
      state.groups = data.groups || state.groups; state.stories = data.stories || state.stories; state.notifications = data.notifications || []; state.conversations = data.conversations || []; state.messages = data.messages || [];
      state.follows = new Set(data.followingIds || (data.follows || []).filter((f) => f.followerId === state.me?.id).map((f) => f.followingId)); state.bookmarks = new Set(data.bookmarkedPostIds || (data.bookmarks || []).map((b) => b.postId)); state.preview = false; state.demoMode = Boolean(data.demoMode); renderAll();
    } catch (e) { if (state.loaded) setToast(e.message || 'Could not refresh your social account.'); }
  }

  function setUser(user) {
    state.user = user;
    state.me = user ? { ...user, id: user.id || user.uid, displayName: user.displayName || user.fullName || 'Student', username: user.username || 'student', avatarUrl: user.avatarUrl || user.photoURL || '', headline: user.headline || '', institution: user.institution || '', academicLevel: user.academicLevel || '', hue: user.hue || 24 } : null;
    if (!user) { state.notifications = state.demoMode ? demoNotifications() : []; state.follows.clear(); state.bookmarks.clear(); state.conversations = []; state.messages = []; state.activeConversation = null; state.profileId = null; state.replyTo = null; state.commentOpen = null; if (state.modal) { state.modal = null; renderModal(); } if (state.loaded) void loadPublic(); }
    renderAll(); if (user) void loadBootstrap();
  }

  async function openDeepLink() {
    const params = new URLSearchParams(window.location.search); const view = params.get('view'); if (['feed','explore','articles','reels','groups','saved','profile','messages','notifications'].includes(view)) setView(view);
    const id = params.get('post') || window.location.hash.match(/(?:social\/|post=)([\w-]+)/)?.[1];
    if (id) {
      let p = state.posts.find((item) => item.id === id);
      if (!p) { try { const res = await fetch(`/api/v1/social/public/posts/${encodeURIComponent(id)}`); if (res.ok) { p = (await res.json()).data; if (p) state.posts.unshift(p); } } catch { /* public post may have been removed */ } }
      if (p) { if (p.type === 'article') openArticle(p); else { state.view = 'feed'; renderMain(); setTimeout(() => $(`#fc-post-${CSS.escape(id)}`)?.scrollIntoView({ block: 'center' }), 100); } }
    }
  }

  function openArticle(p) { if (!p) return; state.readerSummary = false; state.modal = { type: 'article', post: p }; renderModal(); if (signed()) void call(`/posts/${encodeURIComponent(p.id)}/view`).catch(() => {}); }
  function summary(body) { return String(body || '').split(/(?:\n\n|(?<=[.!?])\s+)/).map((part) => part.trim()).filter((part) => part && !part.startsWith('##')).slice(0, 3).join(' ').slice(0, 420); }

  function openComposer(type = 'post', image = false, post = null) {
    if (!requireSignIn()) return;
    state.draft = post ? { id: post.id, type: post.type, title: post.title || '', subtitle: post.subtitle || '', body: post.body || '', tags: (post.tags || []).join(', '), category: post.category || 'General', references: post.references || '', audience: 'public', cover: post.coverImage || post.mediaUrls?.[0] || '', video: post.videoUrl || '', options: post.pollOptions?.map((o) => o.text) || ['', ''], ai: Boolean(post.aiAssisted) } : { id: '', type, title: '', subtitle: '', body: '', tags: '', category: 'General', references: '', audience: 'public', cover: '', video: '', options: ['', ''], ai: false };
    state.modal = { type: 'composer', image }; renderModal();
    if (image) setTimeout(() => $('#fc-upload')?.click(), 80);
  }

  function modalFrame(content, wide = false) { return `<div class="fc-modal-backdrop" data-action="modal-backdrop"><section class="fc-modal ${wide ? 'wide' : ''}" role="dialog" aria-modal="true" aria-label="${esc(state.modal?.type || 'Dialog')}"><button type="button" class="fc-modal-close fc-icon" data-action="close-modal" aria-label="Close dialog">${icon('close', '', 23)}</button>${content}</section></div>`; }

  function profileEditor() {
    const p = me(); const privacy = p.privacy || {}; const levels = ['100 Level', '200 Level', '300 Level', '400 Level', '500 Level', '600 Level', 'Postgraduate', 'Other'];
    if (p.academicLevel && !levels.includes(p.academicLevel)) levels.unshift(p.academicLevel);
    const select = (name, value, options) => `<select name="${name}">${options.map(([id, label]) => `<option value="${esc(id)}" ${value === id ? 'selected' : ''}>${esc(label)}</option>`).join('')}</select>`;
    return `<h2>Edit profile<em>.</em></h2><form data-form="profile"><div class="fc-profile-photo">${avatar(p, 65)}<label class="fc-secondary fc-btn" for="fc-profile-photo">${icon('image', '', 17)} Change photo<input id="fc-profile-photo" type="file" accept="image/png,image/jpeg,image/webp" data-input="profile-photo" hidden></label></div><label>Display name<input name="displayName" value="${esc(p.displayName || '')}" maxlength="120" required></label><label>Headline<input name="headline" value="${esc(p.headline || '')}" maxlength="200"></label><label>Role label<input name="roleLabel" value="${esc(p.roleLabel || '')}" maxlength="80" placeholder="Law Student · Moot Oralist"></label><label>Faculty<input name="faculty" value="${esc(p.faculty || '')}" maxlength="120" placeholder="Law"></label><label>Academic level${select('academicLevel', p.academicLevel || '', [['', 'Choose your level'], ...levels.map((level) => [level, level])])}</label><label>Institution<input value="${esc(p.institution || 'Not set yet')}" readonly><small class="fc-muted">Manage your institution on your Student Profile so it stays valid.</small></label><label>Website<input name="website" value="${esc(p.website || '')}" maxlength="200" placeholder="yourname.dev"></label><label>Bio<textarea name="bio" rows="4" maxlength="2000">${esc(p.bio || '')}</textarea></label><button type="button" class="fc-secondary" data-action="profile-ai">${icon('sparkles', '', 17)} AI write my bio</button><label>Skills (comma separated)<input name="skills" value="${esc((p.skills || []).join(', '))}" placeholder="Legal Research, Moot Advocacy"></label><label>Interests (comma separated)<input name="interests" value="${esc((p.interests || []).join(', '))}" placeholder="Constitutional Law, AI Governance"></label><label>Achievements (one per line)<textarea name="achievements" rows="2">${esc((p.achievements || []).join('\n'))}</textarea></label><label>Who can view my profile${select('profileVisibility', privacy.profileVisibility || 'public', [['public','Public'],['connections','Connections & followers'],['private','Only me']])}</label><label>Who can message me${select('allowMessagesFrom', privacy.allowMessagesFrom || 'everyone', [['everyone','Everyone'],['followers','People I follow / followers'],['friends','Friends only']])}</label><div class="fc-profile-checks"><label><input type="checkbox" name="showInstitution" ${privacy.showInstitution !== false ? 'checked' : ''}> Show institution publicly</label><label><input type="checkbox" name="showOnlineStatus" ${privacy.showOnlineStatus ? 'checked' : ''}> Show online status</label></div><button type="submit" class="fc-primary">Save profile ${icon('check', '', 18)}</button></form>`;
  }

  function renderModal() {
    const el = $('#fc-modal'); if (!el) return; if (!state.modal) { el.innerHTML = ''; document.body.classList.remove('fc-modal-open'); return; } document.body.classList.add('fc-modal-open');
    const m = state.modal; const d = state.draft;
    if (m.type === 'welcome') el.innerHTML = modalFrame(`<div class="fc-mobile-welcome-panel">${welcomeArt()}<h2>Fire Counsel <em>Social.</em></h2><strong>Connect · Learn · Share · Grow</strong><p>A vibrant community for law students and future lawyers.</p><button type="button" class="fc-primary" data-action="signin">Get Started ${icon('arrow', '', 18)}</button><button type="button" class="fc-secondary" data-action="close-modal">Explore the public feed</button></div>`);
    if (m.type === 'signin') el.innerHTML = modalFrame(`<div class="fc-modal-brand"><img src="${asset('logo')}" alt="" width="48" height="52"></div><h2>Welcome to <em>Fire Counsel Social.</em></h2><p>Connect with law students, share ideas and publish your articles publicly. Your Fire Counsel account is all you need.</p><button type="button" class="fc-primary" data-action="google">Continue with Google ${icon('arrow', '', 19)}</button><p class="fc-modal-note">You can browse public posts and articles without signing in.</p>`);
    if (m.type === 'composer') el.innerHTML = modalFrame(`<h2>${d.type === 'article' ? 'Write an article' : d.type === 'reel' ? 'Create a reel' : 'Create a post'}<em>.</em></h2><p>Share your ideas with the Fire Counsel community.</p><form data-form="composer"><div class="fc-type-tabs">${[['post','Post','message'],['article','Article','article'],['question','Question','message'],['poll','Poll','users'],['reel','Reel','play'],['achievement','Win','sparkles']].map(([type,label,ic]) => `<button type="button" class="${d.type === type ? 'active' : ''}" data-action="composer-type" data-type="${type}">${icon(ic, '', 16)}${label}</button>`).join('')}</div>${d.type !== 'post' ? `<label>Title<input name="title" placeholder="${d.type === 'article' ? 'Give your article a clear title' : 'Add a title'}" value="${esc(d.title)}" maxlength="240" ${d.type === 'article' ? 'required' : ''}></label>` : ''}${d.type === 'article' ? `<label>Subtitle<input name="subtitle" placeholder="One sentence that invites people to read" value="${esc(d.subtitle)}" maxlength="300"></label>` : ''}<label>${d.type === 'article' ? 'Article body' : 'Your words'}<textarea name="body" rows="${d.type === 'article' ? 8 : 5}" placeholder="${d.type === 'article' ? 'Start with the problem. Make your argument clear. Cite the authority.' : 'What’s on your mind?'}" maxlength="12000" required>${esc(d.body)}</textarea></label><div class="fc-writing-tools"><button type="button" class="fc-secondary" data-action="ai">${icon('sparkles', '', 17)} Improve with AI</button><label class="fc-upload" for="fc-upload">${icon('image', '', 18)} Add photo<input id="fc-upload" type="file" accept="image/png,image/jpeg,image/webp,image/gif" data-input="upload"></label>${d.cover ? '<span class="fc-muted">Photo attached ✓</span>' : ''}</div>${d.type === 'reel' ? `<label>Video URL<input name="video" type="url" placeholder="https://…" value="${esc(d.video)}"></label>` : ''}${d.type === 'poll' ? `<label>Poll options<input name="option0" placeholder="Option 1" value="${esc(d.options[0])}" required><input name="option1" placeholder="Option 2" value="${esc(d.options[1])}" required></label>` : ''}<label>Tags<input name="tags" placeholder="e.g. ContractLaw, MootCourt" value="${esc(d.tags)}"></label><label>Category<input name="category" placeholder="e.g. Legal research" value="${esc(d.category)}" maxlength="80"></label>${d.type === 'article' ? `<label>References & authorities<textarea name="references" rows="2" maxlength="4000" placeholder="Cite the cases, statutes or sources you relied on.">${esc(d.references)}</textarea></label>` : ''}<div class="fc-publish-info">${icon('globe', '', 18)}<span>${d.type === 'article' ? '<strong>Public article.</strong> Published directly to the public feed. No admin approval.' : '<strong>Public post.</strong> Everyone can see it; only you can edit it.'}</span></div><div class="fc-modal-actions">${d.type === 'article' ? '<button type="button" class="fc-secondary" data-action="draft">Save draft</button>' : ''}<button type="submit" class="fc-primary">${d.type === 'article' ? 'Publish article' : 'Post'} ${icon('send', '', 18)}</button></div></form>`, true);
    if (m.type === 'article') {
      const p = m.post; const author = profile(p.authorId) || { displayName: p.authorName };
      const comments = state.comments.filter((c) => c.postId === p.id && !c.deleted);
      const mine = p.authorId === state.me?.id;
      el.innerHTML = modalFrame(`<article class="fc-reader"><div class="fc-reader-progress" aria-label="Reading progress"><span id="fc-reader-progress"></span></div><span class="fc-post-type">${icon('article', '', 17)} Article · ${Math.max(1, Math.ceil((p.body || '').split(/\s+/).length / 200))} min read</span><h2>${esc(p.title || 'Article')}</h2>${p.subtitle ? `<p class="fc-subtitle">${esc(p.subtitle)}</p>` : ''}<div class="fc-reader-author">${avatar(author, 44)}<span><strong>${esc(nameOf(author))} ${badge(author)}</strong><small>${esc(author.institution || 'Fire Counsel')}</small></span>${!mine && author.id ? `<button type="button" class="fc-follow" data-action="follow" data-id="${esc(author.id)}">${state.follows.has(author.id) ? 'Following' : 'Follow'}</button>` : ''}</div>${p.coverImage ? `<img src="${esc(safeUrl(p.coverImage))}" alt="">` : ''}<button type="button" class="fc-secondary" data-action="article-summary">${icon('sparkles', '', 17)} ${state.readerSummary ? 'Hide AI summary' : 'AI TLDR summary'}</button>${state.readerSummary ? `<p class="fc-reader-summary">${esc(summary(p.body))}</p>` : ''}<div class="fc-reader-body">${(p.body || '').split('\n\n').map((block) => block.startsWith('## ') ? `<h3>${esc(block.slice(3))}</h3>` : `<p>${rich(block)}</p>`).join('')}</div>${p.references ? `<div class="fc-references"><strong>References & authorities</strong><p>${text(p.references)}</p></div>` : ''}<div class="fc-reader-reactions">${[['like','Like','heart'],['insightful','Insightful','sparkles'],['applaud','Applaud','check']].map(([kind,label,ic]) => `<button type="button" class="fc-secondary ${p.reactionsByUser?.[state.me?.id] === kind ? 'active' : ''}" data-action="reaction" data-kind="${kind}" data-id="${esc(p.id)}">${icon(ic, '', 16)} ${label} ${Object.values(p.reactionsByUser || {}).filter((v) => v === kind).length}</button>`).join('')}</div><div class="fc-modal-actions"><button type="button" class="fc-secondary" data-action="share" data-id="${esc(p.id)}">${icon('share', '', 17)} Share article</button><button type="button" class="fc-primary" data-action="bookmark" data-id="${esc(p.id)}">${icon('bookmark', '', 17)} ${state.bookmarks.has(p.id) ? 'Saved' : 'Save'}</button></div><div class="fc-comments"><h3>Comments (${comments.length})</h3>${comments.slice(0, 12).map(commentRow).join('') || '<p class="fc-muted">Be the first to add something thoughtful.</p>'}<form data-form="comment" data-id="${esc(p.id)}"><input name="body" placeholder="Write a comment…" aria-label="Write a comment" maxlength="2000" required><button type="submit" class="fc-send" aria-label="Send comment">${icon('send', '', 19)}</button></form></div></article>`, true);
      const modal = el.querySelector('.fc-modal'); if (modal) modal.addEventListener('scroll', () => { const progress = $('#fc-reader-progress'); if (progress) progress.style.width = `${Math.min(100, Math.round(modal.scrollTop / Math.max(1, modal.scrollHeight - modal.clientHeight) * 100))}%`; }, { passive: true });
    }
    if (m.type === 'story') { const s = state.stories.find((story) => story.id === m.id); const p = profile(s?.authorId); el.innerHTML = modalFrame(`<div class="fc-story-view"><div class="fc-story-progress"></div>${avatar(p, 48)}<h2>${esc(nameOf(p))}</h2><p>${text(s?.caption || 'A new day to learn and grow.')}</p><small>${esc(timeAgo(s?.createdAt))}</small></div>`); }
    if (m.type === 'story-add') el.innerHTML = modalFrame(`<h2>Add a story<em>.</em></h2><p>Your story is visible to the community for 24 hours.</p><form data-form="story"><label>Caption<textarea name="caption" rows="4" maxlength="600" required placeholder="Share something worth learning…"></textarea></label><button type="submit" class="fc-primary">Share story ${icon('send', '', 18)}</button></form>`);
    if (m.type === 'image' || m.type === 'reel') { const p = state.posts.find((post) => post.id === m.id); const media = p?.coverImage || p?.videoPoster || p?.mediaUrls?.[0]; el.innerHTML = modalFrame(`<h2>${esc(p?.title || 'Fire Counsel Social')}</h2>${p?.videoUrl ? `<video src="${esc(safeVideo(p.videoUrl))}" controls playsinline class="fc-modal-media"></video>` : media ? `<img src="${esc(safeUrl(media))}" alt="" class="fc-modal-media">` : ''}<p>${text(p?.body)}</p>`, true); }
    if (m.type === 'group') el.innerHTML = modalFrame(`<h2>Create a study circle<em>.</em></h2><p>A space to learn together across campuses.</p><form data-form="group"><label>Name<input name="name" required maxlength="160" placeholder="e.g. Contract Law Study Circle"></label><label>Topic<input name="topic" maxlength="120" placeholder="Contract law"></label><label>Description<textarea name="description" rows="4" maxlength="1200"></textarea></label><button type="submit" class="fc-primary">Create circle ${icon('plus', '', 18)}</button></form>`);
    if (m.type === 'edit-profile') el.innerHTML = modalFrame(profileEditor(), true);
    if (m.type === 'report') el.innerHTML = modalFrame(`<h2>Report this post<em>.</em></h2><p>Tell moderators what is wrong. Reports are private.</p><form data-form="report"><label>Reason<select name="reason" required><option value="">Choose a reason</option><option>Spam or scam</option><option>Harassment or bullying</option><option>Private material shared without permission</option><option>Impersonation</option><option>Other</option></select></label><label>Details<textarea name="details" rows="3" maxlength="600"></textarea></label><button type="submit" class="fc-primary">Send report ${icon('flag', '', 18)}</button></form>`);
    if (m.type === 'settings') el.innerHTML = modalFrame(`<h2>Notification settings<em>.</em></h2><p>Choose what you want to see in your activity list.</p><div class="fc-type-tabs">${[['all','All'],['likes','Likes'],['comments','Comments'],['follows','Follows']].map(([id,label]) => `<button type="button" class="${state.notifFilter === id ? 'active' : ''}" data-action="notification-filter" data-filter="${id}">${label}</button>`).join('')}</div><button type="button" class="fc-primary" data-action="mark-read">${icon('check', '', 18)} Mark all read</button>`);
  }

  async function publish(status = 'published') {
    if (!requireSignIn()) return;
    const d = state.draft; if (!d.body.trim() || d.type === 'article' && !d.title.trim()) { setToast('Add your words and a title for articles.'); return; }
    if (d.type === 'poll' && d.options.filter(Boolean).length < 2) { setToast('Add at least two poll options.'); return; }
    try {
      const payload = { type: d.type, title: d.title, subtitle: d.subtitle, body: d.body, tags: d.tags.split(',').map((t) => t.trim().replace(/^#/, '')).filter(Boolean), category: d.category, references: d.references, audience: 'public', status, coverImage: d.cover || undefined, mediaUrls: d.cover && d.type !== 'article' ? [d.cover] : [], videoUrl: d.video || undefined, videoPoster: d.type === 'reel' ? d.cover : undefined, pollOptions: d.type === 'poll' ? d.options.filter(Boolean) : undefined, aiAssisted: d.ai };
      if (d.id) await call(`/posts/${encodeURIComponent(d.id)}`, 'PATCH', payload); else await call('/posts', 'POST', payload);
      state.modal = null; renderModal(); await loadBootstrap(); setView(d.type === 'article' ? 'articles' : d.type === 'reel' ? 'reels' : 'feed'); if (d.type === 'article') state.articleFilter = status === 'draft' ? 'drafts' : 'all'; renderMain(); setToast(status === 'draft' ? 'Draft saved privately.' : d.type === 'article' ? 'Article published to the public feed.' : 'Posted to Fire Counsel Social.');
    } catch (e) { setToast(e.message || 'Could not publish. Try again.'); }
  }

  async function interact(action, id, option) {
    const p = state.posts.find((item) => item.id === id); if (!p) return;
    if (action === 'like' || action === 'bookmark' || action === 'repost' || action === 'vote') {
      if (!requireSignIn()) return;
      try { await call(`/posts/${encodeURIComponent(id)}/${action === 'like' ? 'react' : action === 'bookmark' ? 'bookmark' : action === 'repost' ? 'repost' : 'vote'}`, 'POST', action === 'like' ? { kind: 'like' } : action === 'vote' ? { optionId: option } : undefined); await loadBootstrap(); setToast(action === 'bookmark' ? 'Saved list updated.' : action === 'repost' ? 'Repost updated.' : ''); }
      catch (e) { setToast(e.message || 'Could not update the post.'); }
    }
  }

  async function follow(id) {
    if (!requireSignIn()) return;
    try { await call('/follow', 'POST', { targetId: id }); await loadBootstrap(); setToast(state.follows.has(id) ? 'You’re now following this student.' : 'Unfollowed.'); } catch (e) { setToast(e.message || 'Could not follow.'); }
  }

  async function startMessage(id) {
    if (!requireSignIn()) return;
    try { const c = await call('/conversations', 'POST', { targetUserId: id }); await loadBootstrap(); state.activeConversation = c.id; setView('messages'); } catch (e) { setToast(e.message || 'Could not open the conversation.'); }
  }

  async function share(id) {
    const url = `${window.location.origin}/social.html?post=${encodeURIComponent(id)}`;
    try { if (navigator.share) await navigator.share({ title: 'Fire Counsel Social', url }); else if (navigator.clipboard) { await navigator.clipboard.writeText(url); setToast('Public link copied.'); } else { state.modal = { type: 'share', id }; setToast(url); } } catch (e) { if (e.name !== 'AbortError') setToast(url); }
  }

  async function click(e) {
    const target = e.target.closest('[data-action]'); if (!target || !root.contains(target)) return;
    const { action, id, view, filter, type, option, tag } = target.dataset;
    if (action === 'modal-backdrop' && e.target !== target) return;
    if (action === 'close-modal' || action === 'modal-backdrop') { state.modal = null; renderModal(); return; }
    if (action === 'view') { if (view === 'explore') state.search = ''; setView(view); return; }
    if (action === 'explore') { state.search = ''; setView('explore'); return; }
    if (action === 'account') { if (signed()) setView('profile'); else requireSignIn(); return; }
    if (action === 'welcome') { state.modal = { type: 'welcome' }; renderModal(); return; }
    if (action === 'signin' || action === 'get-started') { if (signed() && action === 'get-started') openComposer(); else requireSignIn(); return; }
    if (action === 'google') { if (options.signIn) { try { await options.signIn(); } catch (error) { setToast(error.message || 'Could not sign in.'); } } else window.location.href = `/auth.html?next=${encodeURIComponent('social.html')}`; return; }
    if (action === 'compose' || action === 'compose-article' || action === 'compose-reel' || action === 'compose-image') { openComposer(action === 'compose-article' ? 'article' : action === 'compose-reel' ? 'reel' : 'post', action === 'compose-image'); return; }
    if (action === 'composer-type') { state.draft.type = type; renderModal(); return; }
    if (action === 'draft') { await publish('draft'); return; }
    if (action === 'ai') { if (!requireSignIn()) return; const d = state.draft; try { const r = await call('/ai', 'POST', { action: d.body ? 'improve' : 'ideas', text: d.body, topic: d.title || 'Nigerian law', tone: 'academic' }); d.body = r.text || r.items?.[0] || d.body; d.ai = true; renderModal(); } catch (error) { setToast(error.message || 'AI could not answer.'); } return; }
    if (action === 'feed-filter') { state.filter = filter; renderMain(); return; }
    if (action === 'article-filter') { state.articleFilter = filter; renderMain(); return; }
    if (action === 'article-summary') { state.readerSummary = !state.readerSummary; renderModal(); return; }
    if (action === 'edit-post') { const post = state.posts.find((item) => item.id === id); if (post) openComposer(post.type, false, post); return; }
    if (action === 'reaction') { if (!requireSignIn()) return; try { await call(`/posts/${encodeURIComponent(id)}/react`, 'POST', { kind: target.dataset.kind }); await loadBootstrap(); const p = state.posts.find((item) => item.id === id); if (p && state.modal?.type === 'article') { state.modal.post = p; renderModal(); } } catch (error) { setToast(error.message); } return; }
    if (action === 'comment-like' || action === 'comment-delete') { if (!requireSignIn()) return; try { await call(`/comments/${encodeURIComponent(id)}${action === 'comment-like' ? '/react' : ''}`, action === 'comment-like' ? 'POST' : 'DELETE'); await loadBootstrap(); if (state.modal?.type === 'article') renderModal(); } catch (error) { setToast(error.message); } return; }
    if (action === 'comment-reply') { if (!requireSignIn()) return; state.replyTo = id; state.commentOpen = target.dataset.post; renderMain(); const field = (state.modal?.type === 'article' ? $('#fc-modal') : root)?.querySelector(`[data-form="comment"][data-id="${CSS.escape(target.dataset.post)}"] input`); if (field) { field.placeholder = 'Write a reply…'; field.focus(); } return; }
    if (action === 'block') { if (!requireSignIn() || !window.confirm('Block this student? Their posts and messages will be hidden.')) return; try { await call('/block', 'POST', { targetId: id, action: 'block' }); await loadBootstrap(); } catch (error) { setToast(error.message); } return; }
    if (action === 'notification-filter') { state.notifFilter = filter; renderNotifications(state.view === 'notifications'); if (state.view === 'notifications') renderMain(); if (state.modal?.type === 'settings') renderModal(); return; }
    if (action === 'notification-settings') { state.modal = { type: 'settings' }; renderModal(); return; }
    if (action === 'mark-read') { if (signed()) { try { await call('/notifications/read-all'); await loadBootstrap(); } catch (e) { setToast(e.message); } } else { notifications().forEach((n) => state.notificationRead.add(n.id)); renderNotifications(true); renderAccount(); } setToast('All caught up.'); return; }
    if (action === 'notification') { const n = notifications().find((item) => item.id === id); if (signed()) { try { await call(`/notifications/${encodeURIComponent(id)}/read`); await loadBootstrap(); } catch {} } else { state.notificationRead.add(id); renderNotifications(true); renderAccount(); } if (n?.type === 'follow') { state.profileId = n.actorId; state.view = 'profile'; renderMain(); } else if (n?.targetId) { const p = state.posts.find((item) => item.id === n.targetId); if (p) { if (p.type === 'article') openArticle(p); else { setView('feed'); setTimeout(() => $(`#fc-post-${CSS.escape(p.id)}`)?.scrollIntoView({ block: 'center' }), 80); } } } return; }
    if (action === 'person') { state.profileId = id; state.view = 'profile'; renderNav(); renderMain(); return; }
    if (action === 'follow') { await follow(id); return; }
    if (action === 'message-person') { await startMessage(id); return; }
    if (action === 'conversation') { state.activeConversation = id; renderMain(); if (signed()) { try { await call(`/conversations/${encodeURIComponent(id)}/read`); await loadBootstrap(); } catch {} } return; }
    if (action === 'comments') { state.commentOpen = state.commentOpen === id ? null : id; renderMain(); return; }
    if (action === 'post-menu') { state.menu = state.menu === id ? null : id; renderMain(); return; }
    if (action === 'article' || action === 'image' || action === 'reel') { const p = state.posts.find((item) => item.id === id); if (action === 'article') openArticle(p); else { state.modal = { type: action, id }; renderModal(); } return; }
    if (['like','bookmark','repost','vote'].includes(action)) { await interact(action, id, option); return; }
    if (action === 'share') { await share(id); return; }
    if (action === 'report') { if (!requireSignIn()) return; state.modal = { type: 'report', id }; renderModal(); return; }
    if (action === 'delete-post') { if (!signed() || !window.confirm('Delete this post for everyone?')) return; try { await call(`/posts/${encodeURIComponent(id)}`, 'DELETE'); await loadBootstrap(); } catch (e) { setToast(e.message); } return; }
    if (action === 'story-add') { if (!requireSignIn()) return; state.modal = { type: 'story-add' }; renderModal(); return; }
    if (action === 'story') { state.modal = { type: 'story', id }; renderModal(); if (signed()) void call(`/stories/${encodeURIComponent(id)}/view`).catch(() => {}); return; }
    if (action === 'group') { if (!requireSignIn()) return; state.modal = { type: 'group' }; renderModal(); return; }
    if (action === 'join') { if (!requireSignIn()) return; const g = state.groups.find((group) => group.id === id); try { await call(`/groups/${encodeURIComponent(id)}/${g?.memberIds?.includes(state.me?.id) ? 'leave' : 'join'}`); await loadBootstrap(); } catch (e) { setToast(e.message); } return; }
    if (action === 'edit-profile') { if (!requireSignIn()) return; state.modal = { type: 'edit-profile' }; renderModal(); return; }
    if (action === 'profile-ai') { if (!requireSignIn()) return; const field = root.querySelector('[data-form="profile"] [name="bio"]'); const form = root.querySelector('[data-form="profile"]'); const values = form ? Object.fromEntries(new FormData(form)) : {}; try { const result = await call('/ai', 'POST', { action: 'bio', topic: `${values.displayName || me().displayName} | ${values.roleLabel || ''} | ${me().institution || ''} | ${values.interests || ''}` }); if (field && result.text) field.value = result.text; } catch (error) { setToast(error.message); } return; }
    if (action === 'search') { if (window.innerWidth <= 480) { setView('explore'); root.querySelector('[data-input="explore"]')?.focus(); } else $('#fc-search')?.focus(); return; }
    if (action === 'tag') { state.search = tag; setView('explore'); return; }
  }

  function input(e) {
    const el = e.target; if (el.id === 'fc-search' || el.dataset.input === 'explore') { state.search = el.value; if (el.id === 'fc-search') { const box = $('#fc-search-results'); const q = state.search.trim().toLowerCase(); if (!q) { box.hidden = true; return; } const people = state.profiles.filter((p) => `${p.displayName} ${p.username} ${p.institution}`.toLowerCase().includes(q)).slice(0, 4); const posts = state.posts.filter((p) => `${p.title || ''} ${p.body}`.toLowerCase().includes(q)).slice(0, 3); box.innerHTML = `${people.map((p) => `<button type="button" data-action="person" data-id="${esc(p.id)}">${avatar(p, 30)}<span>${esc(nameOf(p))}<small>${esc(p.institution || 'Student')}</small></span></button>`).join('')}${posts.map((p) => `<button type="button" data-action="${p.type === 'article' ? 'article' : 'image'}" data-id="${esc(p.id)}">${icon('article', '', 19)}<span>${esc(p.title || p.body.slice(0, 45))}<small>Post</small></span></button>`).join('')}` || '<p>No matches yet.</p>'; box.hidden = false; } else { const pos = el.selectionStart; renderMain(); const next = root.querySelector('[data-input="explore"]'); next?.focus(); if (pos !== null) next?.setSelectionRange(pos, pos); } }
    if (el.dataset.input === 'article-search') { const pos = el.selectionStart; state.articleSearch = el.value; renderMain(); const next = root.querySelector('[data-input="article-search"]'); next?.focus(); if (pos !== null) next?.setSelectionRange(pos, pos); }
    if (el.closest('[data-form="composer"]') && el.name) { if (el.name.startsWith('option')) state.draft.options[Number(el.name.slice(6))] = el.value; else if (el.name in state.draft) state.draft[el.name] = el.value; }
  }

  async function change(e) {
    const el = e.target; if (!el.files?.[0]) return; const file = el.files[0];
    if (el.dataset.input === 'profile-photo') {
      el.value = ''; if (!requireSignIn()) return;
      if (!/^image\/(png|jpeg|webp)$/.test(file.type) || file.size > 8 * 1024 * 1024) { setToast('Choose a JPG, PNG or WebP photo up to 8 MB.'); return; }
      try {
        let saved;
        if (options.savePhoto) saved = await options.savePhoto(file);
        else {
          let image = file;
          try { const bitmap = await createImageBitmap(file); const side = Math.min(bitmap.width, bitmap.height); const canvas = document.createElement('canvas'); canvas.width = canvas.height = 512; canvas.getContext('2d').drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, 512, 512); bitmap.close?.(); const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.88)); if (blob) image = blob; } catch { /* the original image is still valid */ }
          saved = await api('/api/v1/student/photo', { method: 'POST', headers: { 'Content-Type': image.type || 'image/jpeg' }, body: image });
        }
        const url = saved?.url || saved?.avatarUrl;
        if (url && state.me) state.me = { ...state.me, avatarUrl: url };
        if (url && state.user) state.user = { ...state.user, avatarUrl: url };
        if (url && options.photoUpdated) void Promise.resolve().then(() => options.photoUpdated(url)).catch(() => {});
        const photo = root.querySelector('.fc-profile-photo .fc-avatar'); if (photo) photo.outerHTML = avatar(me(), 65);
        await loadBootstrap(); const refreshed = root.querySelector('.fc-profile-photo .fc-avatar'); if (refreshed) refreshed.outerHTML = avatar(me(), 65); setToast('Profile photo updated.');
      } catch (error) { setToast(error.message || 'Could not save your photo.'); }
      return;
    }
    if (el.dataset.input !== 'upload') return;
    if (!/^image\/(png|jpeg|webp|gif)$/.test(file.type) || file.size > 1_000_000) { setToast('Choose a PNG, JPG, WebP or GIF under 1 MB.'); return; } const reader = new FileReader(); reader.onload = () => { state.draft.cover = String(reader.result); renderModal(); }; reader.readAsDataURL(file);
  }

  async function submit(e) {
    const form = e.target.closest('[data-form]'); if (!form) return; e.preventDefault(); const values = Object.fromEntries(new FormData(form)); const kind = form.dataset.form;
    if (kind === 'search') { setView('explore'); $('#fc-search-results').hidden = true; return; }
    if (kind === 'composer') { state.draft = { ...state.draft, ...values }; await publish(); return; }
    if (kind === 'comment') { if (!requireSignIn()) return; try { await call(`/posts/${encodeURIComponent(form.dataset.id)}/comments`, 'POST', { body: values.body, ...(state.replyTo ? { parentId: state.replyTo } : {}) }); state.replyTo = null; await loadBootstrap(); if (state.modal?.type === 'article') renderModal(); } catch (error) { setToast(error.message); } return; }
    if (kind === 'message') { if (!state.activeConversation) return; try { await call(`/conversations/${encodeURIComponent(state.activeConversation)}/messages`, 'POST', { body: values.body }); await loadBootstrap(); } catch (error) { setToast(error.message); } return; }
    if (kind === 'story') { try { await call('/stories', 'POST', { caption: values.caption, hue: me().hue }); state.modal = null; renderModal(); await loadBootstrap(); setToast('Story shared for 24 hours.'); } catch (error) { setToast(error.message); } return; }
    if (kind === 'group') { try { await call('/groups', 'POST', values); state.modal = null; renderModal(); await loadBootstrap(); setToast('Study circle created.'); } catch (error) { setToast(error.message); } return; }
    if (kind === 'profile') {
      const patch = { ...values, skills: splitList(values.skills).slice(0, 12), interests: splitList(values.interests).slice(0, 12), achievements: splitList(values.achievements, '\n').slice(0, 8), privacy: { ...me().privacy, profileVisibility: values.profileVisibility, allowMessagesFrom: values.allowMessagesFrom, showInstitution: values.showInstitution === 'on', showOnlineStatus: values.showOnlineStatus === 'on' } };
      delete patch.profileVisibility; delete patch.allowMessagesFrom; delete patch.showInstitution; delete patch.showOnlineStatus;
      if (String(patch.displayName || '').trim() === me().displayName) delete patch.displayName;
      if (!patch.academicLevel) delete patch.academicLevel;
      try { await call('/profile', 'PATCH', patch); state.modal = null; renderModal(); await loadBootstrap(); setToast('Profile saved.'); } catch (error) { setToast(error.message); } return;
    }
    if (kind === 'report') { try { await call('/reports', 'POST', { targetId: state.modal.id, targetType: 'post', ...values }); state.modal = null; renderModal(); setToast('Report sent privately to moderators.'); } catch (error) { setToast(error.message); } }
  }

  shell(); renderAll(); if (state.user) setUser(state.user); void loadPublic();
  root.addEventListener('click', click); root.addEventListener('input', input); root.addEventListener('change', change); root.addEventListener('submit', submit);
  const imageError = (e) => { if (e.target.tagName === 'IMG' && e.target.closest('.fc-avatar')) e.target.style.display = 'none'; }; root.addEventListener('error', imageError, true);
  const key = (e) => { if (e.key === 'Escape' && state.modal) { state.modal = null; renderModal(); } }; document.addEventListener('keydown', key);
  const unsubscribe = options.subscribe ? options.subscribe(setUser) : () => {};
  const timer = setInterval(() => { if (signed() && !document.hidden) void loadBootstrap(); }, 45000);
  return () => { clearInterval(timer); clearTimeout(state.toastTimer); root.removeEventListener('click', click); root.removeEventListener('input', input); root.removeEventListener('change', change); root.removeEventListener('submit', submit); root.removeEventListener('error', imageError, true); document.removeEventListener('keydown', key); unsubscribe?.(); root.innerHTML = ''; document.body.classList.remove('fc-modal-open'); };
}

// Fire Counsel Social — defensive boundary between the /api/v1/social backend
// and the Social UI. The UI is written against the rich seed-world shapes in
// socialTypes.ts (reactionsByUser, repostUserIds, readBy, …) while early backend
// rows stored a thinner shape (likes arrays, viewCount, viewer lists). Loading
// a thin row straight into state crashed render (Object.keys of undefined) and
// unmounted the whole workspace to a blank screen.
//
// Everything the UI dereferences is filled in here, once, so no stored row —
// however old — can blank the page. The backend is also being normalised, but
// this layer keeps already-deployed backends and legacy rows safe.
import type {
  AudienceType,
  SocialBootstrap,
  SocialComment,
  SocialGroup,
  SocialMessage,
  SocialNotification,
  SocialPost,
  SocialPostType,
  SocialPrivacy,
  SocialProfile,
  SocialReport,
  Story,
} from './socialTypes.ts';

type Json = Record<string, unknown>;

const isObj = (v: unknown): v is Json => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
const obj = (v: unknown): Json => (isObj(v) ? v : {});
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const strs = (v: unknown): string[] => arr(v).filter((x): x is string => typeof x === 'string' && x.length > 0);
const str = (v: unknown, fallback = ''): string => (typeof v === 'string' && v.length ? v : v == null ? fallback : String(v));
const bool = (v: unknown, fallback = false): boolean => (typeof v === 'boolean' ? v : fallback);
const num = (v: unknown, fallback = 0): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
};
const nowIso = () => new Date().toISOString();

function hueOf(seedRaw: unknown): number {
  const seed = String(seedRaw ?? 'fc');
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) hash = (hash * 31 + seed.charCodeAt(i)) % 360;
  return 16 + (hash % 36);
}

/** likes arrays ("user uid liked the post") -> reactionsByUser map. */
function reactionsFromLikes(likes: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  for (const id of strs(likes)) out[id] = 'like';
  return out;
}

function reactionsRecord(v: unknown, fallbackKind = 'like'): Record<string, string> {
  const source = obj(v);
  const out: Record<string, string> = {};
  for (const [key, kind] of Object.entries(source)) out[key] = typeof kind === 'string' && kind ? kind : fallbackKind;
  return out;
}

function normalizePrivacy(raw: unknown): SocialPrivacy {
  const p = obj(raw);
  const visibility = p.profileVisibility === 'connections' || p.profileVisibility === 'private' ? p.profileVisibility : 'public';
  const messages = p.allowMessagesFrom === 'followers' || p.allowMessagesFrom === 'friends' || p.allowMessagesFrom === 'everyone' ? p.allowMessagesFrom : 'everyone';
  return {
    profileVisibility: visibility,
    showInstitution: bool(p.showInstitution, true),
    showOnlineStatus: bool(p.showOnlineStatus, false),
    allowMessagesFrom: messages,
  };
}

export function normalizeProfile(raw: unknown): SocialProfile {
  const p = obj(raw);
  const id = str(p.id ?? p.firebase_uid ?? p.firebaseUid, 'unknown');
  const username = str(p.username);
  return {
    ...p,
    id,
    username,
    displayName: str(p.displayName ?? p.fullName ?? p.full_name, username || 'Student'),
    headline: str(p.headline),
    bio: str(p.bio),
    avatarUrl: typeof p.avatarUrl === 'string' && p.avatarUrl ? p.avatarUrl : undefined,
    hue: num(p.hue, hueOf(id)),
    institution: str(p.institution),
    faculty: str(p.faculty),
    academicLevel: str(p.academicLevel ?? p.academic_level),
    roleLabel: str(p.roleLabel, str(p.role)),
    skills: strs(p.skills),
    interests: strs(p.interests),
    achievements: strs(p.achievements),
    website: str(p.website),
    verified: bool(p.verified),
    isPseudo: bool(p.isPseudo),
    role: (p.role === 'admin' ? 'admin' : p.role === 'moderator' ? 'moderator' : 'member') as SocialProfile['role'],
    isOnline: bool(p.isOnline),
    privacy: normalizePrivacy(p.privacy),
    createdAt: str(p.createdAt, nowIso()),
  } as SocialProfile;
}

const KNOWN_POST_TYPES = new Set(['post', 'article', 'question', 'discussion', 'poll', 'achievement', 'reel']);

function normalizePollOptions(post: Json): SocialPost['pollOptions'] {
  const fromList = arr(post.pollOptions);
  if (fromList.length) {
    return fromList.map((option, index) => {
      if (typeof option === 'string') return { id: `opt-${index}`, text: option, voterIds: [] };
      const o = obj(option);
      return { id: str(o.id, `opt-${index}`), text: str(o.text ?? o.label ?? o.title, `Option ${index + 1}`), voterIds: strs(o.voterIds) };
    });
  }
  // Thin backend poll shape: post.poll = { options: [...], votes: { uid: index } }
  const poll = obj(post.poll);
  const options = arr(poll.options);
  if (!options.length) return undefined;
  const votes = obj(poll.votes);
  return options.map((option, index) => {
    const o = isObj(option) ? option : { text: String(option ?? '') };
    const id = str(o.id ?? o.label ?? `opt-${index}`, `opt-${index}`);
    const voterIds = Object.entries(votes).filter(([, idx]) => Number(idx) === index).map(([uid]) => uid);
    return { id, text: str(o.text ?? o.label, `Option ${index + 1}`), voterIds };
  });
}

export function normalizePost(raw: unknown): SocialPost {
  const p = obj(raw);
  const id = str(p.id, `post-${Math.random().toString(36).slice(2, 10)}`);
  const createdAt = str(p.createdAt, nowIso());
  const rawType = str(p.type ?? p.post_type, 'post');
  const type = (KNOWN_POST_TYPES.has(rawType) ? rawType : 'post') as SocialPostType;
  const reactionsByUser = p.reactionsByUser && isObj(p.reactionsByUser)
    ? reactionsRecord(p.reactionsByUser)
    : reactionsFromLikes(p.likes);
  const viewCount = p.viewCount ?? p.view_count;
  const status = p.status === 'draft' || p.status === 'archived' || p.status === 'removed' ? p.status : 'published';
  return {
    ...p,
    id,
    authorId: str(p.authorId ?? p.author_id, 'unknown'),
    type,
    title: typeof p.title === 'string' && p.title ? p.title : undefined,
    subtitle: typeof p.subtitle === 'string' && p.subtitle ? p.subtitle : undefined,
    body: str(p.body ?? p.content),
    mediaUrls: strs(p.mediaUrls),
    tags: strs(p.tags),
    category: str(p.category ?? p.topic),
    audience: (['public', 'followers', 'friends', 'group', 'private'].includes(str(p.audience)) ? p.audience : 'public') as AudienceType,
    pollOptions: normalizePollOptions(p),
    status,
    reactionsByUser: reactionsByUser as SocialPost['reactionsByUser'],
    repostUserIds: strs(p.repostUserIds ?? p.repost_user_ids),
    views: num(p.views ?? viewCount, 0),
    aiAssisted: bool(p.aiAssisted) || undefined,
    createdAt,
    updatedAt: str(p.updatedAt, createdAt),
  } as SocialPost;
}

export function normalizeComment(raw: unknown): SocialComment {
  const c = obj(raw);
  const id = str(c.id, `cmt-${Math.random().toString(36).slice(2, 10)}`);
  const reactionsByUser = c.reactionsByUser && isObj(c.reactionsByUser)
    ? Object.fromEntries(Object.entries(c.reactionsByUser).map(([uid, v]) => [uid, Boolean(v)]))
    : Object.fromEntries(strs(c.likes).map((uid) => [uid, true]));
  return {
    ...c,
    id,
    postId: str(c.postId ?? c.post_id),
    parentId: typeof c.parentId === 'string' ? c.parentId : undefined,
    authorId: str(c.authorId ?? c.author_id, 'unknown'),
    body: str(c.body ?? c.content),
    reactionsByUser,
    createdAt: str(c.createdAt, nowIso()),
    deleted: bool(c.deleted) || undefined,
  } as SocialComment;
}

export function normalizeMessage(raw: unknown): SocialMessage {
  const m = obj(raw);
  const id = str(m.id, `msg-${Math.random().toString(36).slice(2, 10)}`);
  const senderId = str(m.senderId ?? m.sender_id ?? m.authorId, 'unknown');
  const readBy = strs(m.readBy);
  return {
    ...m,
    id,
    conversationId: str(m.conversationId ?? m.conversation_id),
    senderId,
    body: str(m.body ?? m.content),
    reactionsByUser: reactionsRecord(m.reactionsByUser) as SocialMessage['reactionsByUser'],
    // The sender has always read their own message; anything else defaults sane.
    readBy: readBy.includes(senderId) || readBy.length ? readBy : [senderId],
    createdAt: str(m.createdAt, nowIso()),
    deleted: bool(m.deleted) || undefined,
  } as SocialMessage;
}

export function normalizeConversation(raw: unknown): SocialBootstrap['conversations'][number] {
  const c = obj(raw);
  return {
    ...c,
    id: str(c.id, `conv-${Math.random().toString(36).slice(2, 10)}`),
    isGroup: bool(c.isGroup),
    title: typeof c.title === 'string' && c.title ? c.title : undefined,
    participantIds: strs(c.participantIds),
    mutedBy: strs(c.mutedBy),
    updatedAt: str(c.updatedAt ?? c.lastMessageAt, nowIso()),
  };
}

export function normalizeGroup(raw: unknown): SocialGroup {
  const g = obj(raw);
  const id = str(g.id, `circle-${Math.random().toString(36).slice(2, 10)}`);
  const createdBy = str(g.createdBy ?? g.creatorId);
  const memberIds = strs(g.memberIds);
  return {
    ...g,
    id,
    name: str(g.name, 'Study circle'),
    description: str(g.description),
    category: str(g.category ?? g.topic, 'General'),
    visibility: g.visibility === 'private' || g.official === false ? (g.visibility === 'private' ? 'private' : 'public') : 'public',
    rules: strs(g.rules),
    memberIds,
    pendingIds: strs(g.pendingIds),
    adminIds: strs(g.adminIds).length ? strs(g.adminIds) : createdBy ? [createdBy] : memberIds.slice(0, 1),
    hue: num(g.hue, hueOf(id)),
    createdAt: str(g.createdAt, nowIso()),
  } as SocialGroup;
}

export function normalizeNotification(raw: unknown): SocialNotification {
  const n = obj(raw);
  return {
    ...n,
    id: str(n.id, `ntf-${Math.random().toString(36).slice(2, 10)}`),
    userId: str(n.userId ?? n.user_id, 'unknown'),
    type: str(n.type, 'mention') as SocialNotification['type'],
    actorId: typeof n.actorId === 'string' ? n.actorId : undefined,
    targetId: typeof n.targetId === 'string' ? n.targetId : undefined,
    summary: str(n.summary ?? n.body, 'Notification'),
    read: bool(n.read),
    createdAt: str(n.createdAt, nowIso()),
  } as SocialNotification;
}

export function normalizeStory(raw: unknown): Story {
  const s = obj(raw);
  const id = str(s.id, `story-${Math.random().toString(36).slice(2, 10)}`);
  return {
    ...s,
    id,
    authorId: str(s.authorId ?? s.author_id, 'unknown'),
    caption: str(s.caption ?? s.body),
    imageUrl: typeof s.imageUrl === 'string' ? s.imageUrl : typeof s.image_url === 'string' ? s.image_url : undefined,
    hue: num(s.hue, hueOf(id)),
    viewedBy: strs(s.viewedBy).length ? strs(s.viewedBy) : strs(s.viewers),
    createdAt: str(s.createdAt, nowIso()),
  } as Story;
}

export function normalizeReport(raw: unknown): SocialReport {
  const r = obj(raw);
  return {
    ...r,
    id: str(r.id, `rpt-${Math.random().toString(36).slice(2, 10)}`),
    reporterId: str(r.reporterId ?? r.reporter_id, 'unknown'),
    targetType: str(r.targetType, 'post') as SocialReport['targetType'],
    targetId: str(r.targetId ?? r.target_id),
    reason: str(r.reason),
    status: r.status === 'resolved' || r.status === 'dismissed' ? r.status : 'open',
    createdAt: str(r.createdAt, nowIso()),
  } as SocialReport;
}

const edge = <T extends Record<string, unknown>>(raw: unknown, keys: Array<keyof T & string>): T => {
  const p = obj(raw);
  const out: Json = {};
  for (const key of keys) out[key] = str(p[key]);
  out.createdAt = str(p.createdAt, nowIso());
  return out as unknown as T;
};

/** Fills every field the Social UI dereferences. Safe on any stored row, however old. */
export function normalizeSocialBootstrap(raw: unknown): SocialBootstrap {
  const source = obj(raw);
  const me = normalizeProfile(source.me ?? { id: str(source.meId, 'unknown'), displayName: 'You' });
  const meId = str(source.meId, me.id);
  const profiles = arr(source.profiles).map(normalizeProfile);
  if (meId && !profiles.some((profile) => profile.id === meId)) profiles.unshift(me);
  return {
    ...source,
    mode: str(source.mode, 'neon_new') as SocialBootstrap['mode'],
    meId,
    me,
    profiles,
    posts: arr(source.posts).map(normalizePost),
    comments: arr(source.comments).map(normalizeComment),
    follows: arr(source.follows).map((f) => edge<{ followerId: string; followingId: string; createdAt: string }>(f, ['followerId', 'followingId'])),
    friendRequests: arr(source.friendRequests).map((r) => {
      const p = obj(r);
      return {
        ...p,
        id: str(p.id, `frq-${Math.random().toString(36).slice(2, 10)}`),
        fromUserId: str(p.fromUserId),
        toUserId: str(p.toUserId),
        status: p.status === 'accepted' || p.status === 'rejected' ? p.status : 'pending',
        createdAt: str(p.createdAt, nowIso()),
      };
    }),
    friendships: arr(source.friendships).map((r) => {
      const p = obj(r);
      return {
        ...p,
        id: str(p.id, `frd-${Math.random().toString(36).slice(2, 10)}`),
        userA: str(p.userA),
        userB: str(p.userB),
        createdAt: str(p.createdAt, nowIso()),
      };
    }),
    blocks: arr(source.blocks).map((b) => edge<{ blockerId: string; blockedId: string; createdAt: string }>(b, ['blockerId', 'blockedId'])),
    bookmarks: arr(source.bookmarks).map((b) => edge<{ userId: string; postId: string; createdAt: string }>(b, ['userId', 'postId'])),
    groups: arr(source.groups).map(normalizeGroup),
    events: arr(source.events) as SocialBootstrap['events'],
    stories: arr(source.stories).map(normalizeStory),
    conversations: arr(source.conversations).map(normalizeConversation),
    messages: arr(source.messages).map(normalizeMessage),
    notifications: arr(source.notifications).map(normalizeNotification),
    reports: arr(source.reports).map(normalizeReport),
    serverTime: str(source.serverTime, nowIso()),
  } as SocialBootstrap;
}

// Pure social rules + the local (offline) AI writing helpers.
// These run identically in the browser and on the server, so the social PWA
// keeps its AI writing help even when no AI provider key is configured: the
// server first tries Fire Counsel AI, then falls back to these helpers.
import type {
  BlockEdge, FollowEdge, Friendship, ReactionKind, SocialComment,
  SocialPost, SocialProfile, SocialState,
} from './socialTypes.ts';

const nowIso = () => new Date().toISOString();

// ---------- relationship predicates ----------

export function isBlockedBetween(blocks: BlockEdge[], a: string, b: string): boolean {
  return blocks.some((x) => (x.blockerId === a && x.blockedId === b) || (x.blockerId === b && x.blockedId === a));
}

export function areFriends(friendships: Friendship[], a: string, b: string): boolean {
  return friendships.some((f) => (f.userA === a && f.userB === b) || (f.userA === b && f.userB === a));
}

export function isFollowing(follows: FollowEdge[], followerId: string, followingId: string): boolean {
  return follows.some((f) => f.followerId === followerId && f.followingId === followingId);
}

export function canViewProfile(state: Pick<SocialState, 'friendships' | 'follows'>, viewerId: string, target: SocialProfile): boolean {
  if (viewerId === target.id) return true;
  const vis = target.privacy.profileVisibility;
  if (vis === 'public') return true;
  if (vis === 'private') return false;
  // 'connections': friends, or people the viewer follows / who follow them.
  return (
    areFriends(state.friendships, viewerId, target.id) ||
    isFollowing(state.follows, viewerId, target.id) ||
    isFollowing(state.follows, target.id, viewerId)
  );
}

export function canViewPost(
  state: Pick<SocialState, 'friendships' | 'follows' | 'blocks' | 'groups'>,
  viewerId: string,
  post: SocialPost,
): boolean {
  if (post.status === 'removed') return false;
  if (post.authorId === viewerId) return true;
  if (isBlockedBetween(state.blocks, viewerId, post.authorId)) return false;
  if (post.audience === 'private') return false;
  if (post.audience === 'followers') return isFollowing(state.follows, viewerId, post.authorId);
  if (post.audience === 'friends') return areFriends(state.friendships, viewerId, post.authorId);
  if (post.audience === 'group' && post.groupId) {
    const group = state.groups.find((g) => g.id === post.groupId);
    if (!group?.memberIds.includes(viewerId)) return false;
    if (group.visibility === 'private') return group.memberIds.includes(viewerId);
  }
  return post.status === 'published';
}

export function canSendMessage(
  state: Pick<SocialState, 'friendships' | 'follows' | 'blocks'>,
  fromId: string,
  to: SocialProfile,
): boolean {
  if (fromId === to.id) return false;
  if (isBlockedBetween(state.blocks, fromId, to.id)) return false;
  switch (to.privacy.allowMessagesFrom) {
    case 'everyone': return true;
    case 'friends': return areFriends(state.friendships, fromId, to.id);
    case 'followers': return isFollowing(state.follows, to.id, fromId) || isFollowing(state.follows, fromId, to.id);
    default: return true;
  }
}

// ---------- feed ranking (transparent, no paid ML) ----------

export function rankFeedPosts(state: Pick<SocialState, 'comments' | 'follows' | 'friendships'>, viewerId: string, posts: SocialPost[]): SocialPost[] {
  const commentCount = new Map<string, number>();
  for (const c of state.comments) if (!c.deleted) commentCount.set(c.postId, (commentCount.get(c.postId) ?? 0) + 1);
  const ageHours = (iso: string) => Math.max(0, (Date.now() - new Date(iso).getTime()) / 3_600_000);
  const score = (p: SocialPost) => {
    const reactions = Object.keys(p.reactionsByUser).length;
    let s = (reactions * 2 + (commentCount.get(p.id) ?? 0) * 3 + p.repostUserIds.length * 4 + Math.min(p.views, 500) / 100) / (1 + ageHours(p.createdAt) / 18);
    if (isFollowing(state.follows, viewerId, p.authorId)) s += 6;
    if (areFriends(state.friendships, viewerId, p.authorId)) s += 4;
    if (p.type === 'article') s += 2;
    if (p.type === 'reel') s += 1.5;
    return s;
  };
  return [...posts].sort((a, b) => score(b) - score(a));
}

export function reactionCounts(post: SocialPost): Record<ReactionKind, number> {
  const out: Record<ReactionKind, number> = { like: 0, insightful: 0, applaud: 0 };
  for (const kind of Object.values(post.reactionsByUser)) out[kind] = (out[kind] ?? 0) + 1;
  return out;
}

export function topComments(comments: SocialComment[], postId: string): SocialComment[] {
  return comments.filter((c) => c.postId === postId && !c.deleted).sort((a, b) => +new Date(a.createdAt) - +new Date(b.createdAt));
}

// ---------- small formatting helpers ----------

export function formatCount(n: number): string {
  if (n < 1000) return String(n);
  if (n < 10_000) return `${(n / 1000).toFixed(1).replace(/\.0$/, '')}k`;
  if (n < 1_000_000) return `${Math.round(n / 1000)}k`;
  return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, '')}m`;
}

export function timeAgo(iso: string): string {
  const mins = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 60_000));
  if (mins < 1) return 'now';
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h`;
  const days = Math.floor(hrs / 24);
  if (days < 7) return `${days}d`;
  return new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export function readingMinutes(text: string): number {
  const words = text.trim().split(/\s+/).filter(Boolean).length;
  return Math.max(1, Math.round(words / 200));
}

export function initials(name: string): string {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase()).join('') || '?';
}

// ---------- hashtags / mentions ----------

const STOP_WORDS = new Set([
  'the','and','for','with','that','this','from','have','what','when','should','about','your','you','are','was','were','will','can','our','into','how','why','who','all','one','two','them','they','been','has','had','not','but','its','it','is','a','an','of','to','in','on','at','as','by','we','i','my','me','do','be','or','if','so','no','up','us','get','got','just','like','about',
]);

function pascal(word: string): string {
  return word.replace(/[^A-Za-z0-9]/g, '').split('-').filter(Boolean)
    .map((w) => w[0].toUpperCase() + w.slice(1).toLowerCase()).join('');
}

export function extractHashtags(text: string): string[] {
  const found = [...text.matchAll(/#([\p{L}\p{N}_]{2,})/gu)].map((m) => m[1]);
  return [...new Set(found)];
}

export function suggestHashtags(text: string, limit = 6): string[] {
  const existing = extractHashtags(text);
  const freq = new Map<string, number>();
  for (const raw of text.toLowerCase().match(/[a-z][a-z'-]{2,}/g) ?? []) {
    const w = raw.replace(/^'|'$/g, '');
    if (STOP_WORDS.has(w) || w.length < 4) continue;
    freq.set(w, (freq.get(w) ?? 0) + 1);
  }
  const topics = [...freq.entries()].sort((a, b) => b[1] - a[1] || b[0].localeCompare(a[0])).map(([w]) => w).slice(0, limit);
  const lawBoost = ['constitutional','contract','criminal','evidence','moot','court','law','rights','statute','case','legal','exam','university'];
  const boosted = topics.filter((t) => lawBoost.includes(t));
  const all = [...new Set([...existing, ...boosted.map(pascal), ...topics.map(pascal)])];
  return all.slice(0, limit).map((t) => (t.startsWith('#') ? t : `#${t}`));
}

export function extractMentions(text: string): string[] {
  return [...new Set([...text.matchAll(/@([\w.]{2,})/g)].map((m) => m[1]))];
}

// ---------- local AI writing helpers (offline fallback) ----------

const GRAMMAR_FIXES: Array<[RegExp, string, string]> = [
  [/\bdont\b/gi, "don't", 'dont → don’t'],
  [/\bcant\b/gi, "can't", 'cant → can’t'],
  [/\bwont\b/gi, "won't", 'wont → won’t'],
  [/\bim\b/gi, "I'm", 'im → I’m'],
  [/\bive\b/gi, "I've", 'ive → I’ve'],
  [/\bid\b/gi, "I'd", 'id → I’d'],
  [/\bthats\b/gi, "that's", 'thats → that’s'],
  [/\bits\b(?=\s+(a|the|important|clear|true)\b)/gi, "it's", 'its → it’s (before adjective/article)'],
  [/\btheir\s+is\b/gi, 'there is', 'their is → there is'],
  [/\byour\s+welcome\b/gi, "you're welcome", 'your welcome → you’re welcome'],
  [/\bmore\s+better\b/gi, 'better', 'more better → better'],
  [/\bmore\s+clear\b/gi, 'clearer', 'more clear → clearer'],
  [/\bshould\s+of\b/gi, 'should have', 'should of → should have'],
  [/\bto\s+much\b/gi, 'too much', 'to much → too much'],
  [/\bthan\s*(i|we|they)\s+was\b/gi, 'than $1 were', 'subject–verb agreement'],
  [/\b(i|we|they|you)\s+was\b/gi, '$1 were', 'was → were after plural subject'],
  [/\b(he|she|it)\s+were\b/gi, '$1 was', 'were → was after singular pronoun'],
  [/\bteh\b/gi, 'the', 'teh → the'],
  [/\badn\b/gi, 'and', 'adn → and'],
  [/\bbecause\s+of\s+the\s+fact\s+that\b/gi, 'because', 'wordiness: “because of the fact that” → “because”'],
  [/\bin\s+order\s+to\b/gi, 'to', 'wordiness: “in order to” → “to”'],
  [/\bvery\s+unique\b/gi, 'unique', '“very unique” is redundant'],
];

export interface GrammarResult { text: string; changes: string[] }

export function fixGrammarLocal(input: string): GrammarResult {
  const changes: string[] = [];
  let text = input.replace(/\r\n/g, '\n');
  for (const [pattern, replacement, label] of GRAMMAR_FIXES) {
    if (pattern.test(text)) { changes.push(label); text = text.replace(pattern, replacement); }
    pattern.lastIndex = 0;
  }
  // standalone "i"
  if (/\bi\b/.test(text)) { changes.push('i → I'); text = text.replace(/\bi\b/g, 'I'); }
  // repeated words: "the the"
  const repeated = text.replace(/\b(\w+)\s+\1\b/gi, '$1');
  if (repeated !== text) { changes.push('removed a repeated word'); text = repeated; }
  // spacing around punctuation, double spaces
  const spaced = text.replace(/\s+([.,!?;:])/g, '$1').replace(/([.,!?;:])([A-Za-z])/g, '$1 $2').replace(/[ \t]{2,}/g, ' ');
  if (spaced !== text) { changes.push('fixed spacing around punctuation'); text = spaced; }
  // capitalise sentence starts
  const capitalised = text.replace(/(^\s*[a-z])|([.!?]\s+[a-z])/g, (m) => m.toUpperCase());
  if (capitalised !== text) { changes.push('capitalised sentence starts'); text = capitalised; }
  // terminal punctuation for single-paragraph drafts
  const trimmed = text.trim();
  if (trimmed && !/[.!?…]"?$/.test(trimmed) && !trimmed.includes('\n\n')) {
    text = `${trimmed}.`;
    changes.push('added ending punctuation');
  } else {
    text = trimmed;
  }
  if (changes.length === 0) changes.push('No obvious grammar issues found — your writing is clean.');
  return { text, changes };
}

export function improveLocal(text: string): string {
  const fixed = fixGrammarLocal(text).text;
  return fixed
    .replace(/\bvery good\b/gi, 'excellent')
    .replace(/\bgood\b/gi, 'strong')
    .replace(/\bbig\b/gi, 'significant')
    .replace(/\bthing(s)?\b/gi, 'point$1')
    .replace(/\bjust\b/gi, '')
    .replace(/\breally\b/gi, '')
    .replace(/\ba lot of\b/gi, 'a great deal of')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

export function shortenLocal(text: string, maxChars = 280): string {
  const clean = fixGrammarLocal(text).text.replace(/\s+/g, ' ').trim();
  if (clean.length <= maxChars) return clean;
  const sentences = clean.match(/[^.!?]+[.!?]+/g) ?? [clean];
  let out = '';
  for (const s of sentences) {
    if ((out + s).trim().length > maxChars) break;
    out += `${s.trim()} `;
  }
  out = out.trim();
  if (out.length < 80) out = clean.slice(0, maxChars - 1).trimEnd();
  if (!/[.!?]$/.test(out)) out += '.';
  return out;
}

export function expandLocal(text: string): string {
  const base = improveLocal(text).replace(/\.$/, '');
  if (base.length > 220) return `${improveLocal(text)}\n\nGoing deeper, the practical lesson is to connect each point to a clear authority — a case, a statutory provision, or a well-structured argument — so a reader can verify the claim and build on it.`;
  return `${base}. Here is why it matters, in simple terms: understanding the rule is only the first step; applying it to facts, spotting the opposing argument, and reaching a defensible conclusion is what examiners and clients actually reward. My next step is to test this against one real case and one problem question, then share the worked answer with the group for critique.`;
}

export function summarizeLocal(text: string): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  const sentences = clean.match(/[^.!?]+[.!?]+/g) ?? [];
  const lead = sentences.slice(0, 2).join(' ').trim();
  const tags = suggestHashtags(clean, 3).join(' ');
  const core = lead.length >= 60 ? lead : clean.slice(0, 220);
  return `TL;DR — ${core}${tags ? `\nKey themes: ${tags}` : ''}`;
}

const LAW_TOPICS = ['consideration','offer and acceptance','mens rea','actus reus','fundamental rights','separation of powers','burden of proof','land use','company law','administrative law','evidence','tort of negligence','constitutional law','criminal procedure','contract remedies','equity and trusts'];

function topicOf(text: string, fallback?: string): string {
  const lower = (text || '').toLowerCase();
  const hit = LAW_TOPICS.find((t) => lower.includes(t.split(' ')[0]));
  if (hit && lower.length > 0) return fallback?.trim() || cleanTopic(text);
  return fallback?.trim() || cleanTopic(text) || 'your topic';
}

function cleanTopic(text: string): string {
  const t = text.replace(/[#@]/g, '').replace(/\s+/g, ' ').trim().slice(0, 80);
  return t ? t.replace(/^./, (c) => c.toLowerCase()) : t;
}

export function generateIdeasLocal(topic: string, audience = 'Nigerian law students'): string[] {
  const t = topicOf(topic);
  return [
    `What most ${audience} get wrong about ${t} — and the one case that fixes it`,
    `Teach ${t} in 60 seconds: the rule, one example, one exam trap`,
    `Moot this: argue both sides of ${t} in a 3-minute debate thread`,
    `“IRAC in public” — walk followers through a mini problem question on ${t}`,
    `Myth vs authority:${' '}common sayings about ${t}, checked against primary sources`,
    `From lecture hall to courtroom: how ${t} shows up in real Nigerian practice`,
    `Ask the community: share your hardest ${t} question and solve it together live`,
    `5-point checklist every student should use before writing on ${t}`,
  ];
}

export function generateTitlesLocal(topic: string): string[] {
  const t = topicOf(topic);
  return [
    `${cap(t)}: A Student's Guide to Getting It Right First Time`,
    `The ${cap(t)} Problem — And How to Argue Your Way Through It`,
    `Why ${cap(t)} Still Decides Exams (and Moot Rankings)`,
    `From Confusion to Clarity: Mastering ${cap(t)}`,
    `${cap(t)} Explained Simply: Rules, Cases and Exam Traps`,
    `What Senior Advocates Wish Students Knew About ${cap(t)}`,
  ];
}

function cap(s: string): string { return s ? s[0].toUpperCase() + s.slice(1) : s; }

export function generateOutlineLocal(topic: string): string {
  const t = topicOf(topic);
  return [
    `Article outline — ${cap(t)}`,
    ``,
    `1. Opening hook`,
    `   • A one-sentence problem every law student recognises.`,
    `   • State your thesis: what this article will prove.`,
    ``,
    `2. The rule in plain English`,
    `   • Define ${t} without jargon first; add the technical definition second.`,
    `   • Cite the leading authority (case or statute section).`,
    ``,
    `3. Why the rule exists (purpose & policy)`,
    `   • The mischief the law is trying to prevent or correct.`,
    ``,
    `4. Worked example / mini-IRAC`,
    `   • Issue → Rule → Application → Conclusion on one short fact pattern.`,
    ``,
    `5. The other side`,
    `   • Strongest counter-argument and how a court would likely answer it.`,
    ``,
    `6. Exam & practice traps`,
    `   • Three mistakes students make; how to avoid each in the exam hall.`,
    ``,
    `7. Conclusion + call to action`,
    `   • One-paragraph takeaway. Invite comments: “What fact pattern should we test next?”`,
    ``,
    `Suggested references: 1999 Constitution (as applicable), leading case law, and your course materials.`,
  ].join('\n');
}

export function writeBioLocal(input: { name?: string; role?: string; institution?: string; interests?: string }): string {
  const interestsList = (input.interests ?? '').split(',').map((s) => s.trim()).filter(Boolean).slice(0, 3);
  const interestText = interestsList.length ? ` Interested in ${interestsList.join(', ')}.` : '';
  const who = input.role?.trim() || 'Law student';
  const where = input.institution?.trim() ? ` at ${input.institution.trim()}` : '';
  return `${who}${where}. Sharing clear notes, case breakdowns and moot ideas so every student can argue with confidence.${interestText} Open to study groups and respectful legal debate.`;
}

export function explainLocal(topic: string): string {
  const t = topicOf(topic);
  return [
    `${cap(t)} — in plain English`,
    ``,
    `Think of it as a three-step test you can run on any fact pattern:`,
    `1) Spot the issue — what exactly is being asked, and who bears the burden of proving it?`,
    `2) State the rule — name the principle and its leading authority (case or statute).`,
    `3) Apply and conclude — connect the rule to the facts, deal with the best opposing point, then give a clear conclusion.`,
    ``,
    `That IRAC habit (Issue, Rule, Application, Conclusion) is what separates a descriptive answer from a first-class one. Try it on one past question today and post your attempt — the community will sharpen it with you.`,
  ].join('\n');
}

export function draftPostLocal(topic: string, tone = 'professional'): string {
  const t = topicOf(topic);
  const opener = tone === 'friendly' ? 'Quick thought for my fellow students' : tone === 'bold' ? 'Unpopular opinion, but the law students need to hear it' : 'A point worth discussing';
  return `${opener}: ${cap(t)} looks simple in the lecture notes, but it decides real cases. My takeaway after working through the authorities is this — learn the rule, test it on facts, and always argue the other side before you conclude. What is your hardest ${t} question right now? Drop it below and let us solve it together.`;
}

export const SOCIAL_CATEGORIES = [
  'Constitutional Law', 'Contract Law', 'Criminal Law', 'Evidence', 'Tort',
  'Administrative Law', 'Company Law', 'Legal Tech & AI', 'Academic Research',
  'Careers & Practice', 'Study Skills', 'Moot & Advocacy', 'General',
] as const;

export const todayIso = nowIso;

// ---------- the student profile is the social profile ----------

/**
 * One Fire Counsel identity: the student profile (name, photo, institution and
 * level set in Fire Counsel, with the Google account standing in until the
 * student sets their own) projected into a social profile. Used whenever the
 * social area needs "me" and the network row is not available yet, so a student
 * never sees a blank or a placeholder person in their own community.
 */
export function studentProfileToSocialProfile(user: {
  id: string;
  username?: string;
  fullName: string;
  email?: string;
  institution?: string;
  faculty?: string;
  academicLevel?: string;
  bio?: string;
  headline?: string;
  avatarUrl?: string | null;
  role?: string;
}): SocialProfile {
  let hash = 0;
  const seed = String(user.id || user.username || user.fullName || 'fc');
  for (let i = 0; i < seed.length; i += 1) hash = (hash * 31 + seed.charCodeAt(i)) % 360;
  const username = String(user.username || (user.email ? user.email.split('@')[0] : '') || 'student')
    .toLowerCase().replace(/[^a-z0-9_]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 28) || 'student';
  return {
    id: user.id,
    username,
    displayName: user.fullName,
    headline: user.headline || '',
    bio: user.bio || '',
    avatarUrl: user.avatarUrl || undefined,
    hue: 16 + (hash % 36),
    institution: user.institution || '',
    faculty: user.faculty || '',
    academicLevel: user.academicLevel || '',
    roleLabel: user.academicLevel || 'Law Student',
    skills: [],
    interests: [],
    achievements: [],
    website: '',
    verified: user.role === 'admin',
    isPseudo: false,
    role: user.role === 'admin' ? 'admin' : 'member',
    isOnline: true,
    privacy: { profileVisibility: 'public', showInstitution: true, showOnlineStatus: true, allowMessagesFrom: 'everyone' },
    createdAt: nowIso(),
  };
}

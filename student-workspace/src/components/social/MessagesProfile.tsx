import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft, Ban, Camera, Flag, GraduationCap, Image as ImageIcon, Link2, MapPin, MessageCircle, Send,
  Sparkles, Trash2, UserCheck, UserPlus, Users, Award, BadgeCheck,
} from 'lucide-react';
import { areFriends, formatCount, isFollowing, timeAgo } from '../../shared/socialLogic.ts';
import type {
  Conversation, SocialMessage, SocialPost, SocialProfile,
} from '../../shared/socialTypes.ts';
import { Avatar, EmptyState, inputCls, labelCls, PseudoBadge, SectionTitle, VerifiedBadge } from './socialUi.tsx';
import type { PostCardActions } from './PostCard.tsx';

// ---------------- Messages ----------------

interface MessagesProps {
  conversations: Conversation[];
  messages: SocialMessage[];
  profiles: SocialProfile[];
  me: SocialProfile;
  profileOf: (id: string) => SocialProfile | undefined;
  onOpenConversation: (targetId: string) => Promise<string | null>;
  onSend: (conversationId: string, body: string) => Promise<void>;
  onRead: (conversationId: string) => void;
  onAiPolish: (text: string) => Promise<string>;
  onOpenProfile: (id: string) => void;
  onReport: (targetType: 'message' | 'user', targetId: string) => void;
}

export const MessagesView: React.FC<MessagesProps> = ({ conversations, messages, profiles, me, profileOf, onOpenConversation, onSend, onRead, onAiPolish, onOpenProfile, onReport }) => {
  const [activeId, setActiveId] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [polishing, setPolishing] = useState(false);
  const [picking, setPicking] = useState(conversations.length === 0);
  const scrollRef = useRef<HTMLDivElement>(null);

  const active = conversations.find((c) => c.id === activeId) ?? null;
  const activeMessages = useMemo(
    () => (active ? messages.filter((m) => m.conversationId === active.id).sort((a, b) => +new Date(a.createdAt) - +new Date(b.createdAt)) : []),
    [messages, active],
  );

  const onReadRef = useRef(onRead);
  onReadRef.current = onRead;
  const activeIdRef = useRef<string | null>(null);
  useEffect(() => {
    if (activeId && activeId !== activeIdRef.current) {
      activeIdRef.current = activeId;
      onReadRef.current(activeId);
    }
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight });
  }, [activeId, activeMessages.length]);

  const unreadOf = (convId: string) => messages.filter((m) => m.conversationId === convId && !m.readBy.includes(me.id) && m.senderId !== me.id).length;
  const otherOf = (conv: Conversation) => profileOf(conv.participantIds.find((id) => id !== me.id) ?? '');

  async function openWith(targetId: string) {
    const id = await onOpenConversation(targetId);
    if (id) { setActiveId(id); setPicking(false); }
  }

  async function send() {
    if (!active || !draft.trim()) return;
    const body = draft.trim();
    setDraft('');
    await onSend(active.id, body);
  }

  async function polish() {
    if (!draft.trim()) return;
    setPolishing(true);
    try { setDraft(await onAiPolish(draft)); } finally { setPolishing(false); }
  }

  const people = profiles.filter((p) => p.id !== me.id);

  return (
    <div className="rounded-2xl border border-neutral-200 dark:border-white/[0.08] bg-white dark:bg-[#101116] overflow-hidden">
      <div className="grid md:grid-cols-[300px_1fr] min-h-[520px]">
        {/* Conversation list */}
        <aside className={`${active && !picking ? 'hidden md:block' : 'block'} border-r border-neutral-100 dark:border-white/[0.06]`}>
          <div className="px-4 py-3.5 border-b border-neutral-100 dark:border-white/[0.06] flex items-center justify-between">
            <h2 className="font-display font-semibold flex items-center gap-2"><MessageCircle className="w-5 h-5 text-[#FF8C1A]" /> Messages</h2>
            <button type="button" onClick={() => setPicking((v) => !v)} className="rounded-full bg-[#FF8C1A]/12 text-[#FF8C1A] px-3 min-h-[32px] text-xs font-bold">New</button>
          </div>
          {picking ? (
            <div className="p-2 space-y-0.5 max-h-[480px] overflow-y-auto">
              <p className="px-2 py-1.5 text-xs font-bold uppercase tracking-wide text-neutral-400">Message a student</p>
              {people.map((p) => (
                <button key={p.id} type="button" onClick={() => void openWith(p.id)} className="w-full flex items-center gap-2.5 rounded-xl px-2 py-2 text-left hover:bg-neutral-50 dark:hover:bg-white/[0.04]">
                  <Avatar profile={p} size={36} />
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-bold truncate flex items-center gap-1.5 flex-wrap">{p.displayName}{p.verified && <VerifiedBadge />}{p.isPseudo && <PseudoBadge />}</span>
                    <span className="block text-xs text-neutral-400 truncate">@{p.username} · {p.headline || p.institution}</span>
                  </span>
                </button>
              ))}
              {people.length === 0 && <p className="text-sm text-neutral-400 px-2 py-3">No other profiles are visible yet.</p>}
            </div>
          ) : (
            <div className="p-2 space-y-0.5">
              {conversations.map((conv) => {
                const other = otherOf(conv);
                const last = [...messages].filter((m) => m.conversationId === conv.id).sort((a, b) => +new Date(b.createdAt) - +new Date(a.createdAt))[0];
                const unread = unreadOf(conv.id);
                return (
                  <button key={conv.id} type="button" onClick={() => setActiveId(conv.id)} className={`w-full flex items-center gap-2.5 rounded-xl px-2.5 py-2.5 text-left ${active?.id === conv.id ? 'bg-[#FF8C1A]/10' : 'hover:bg-neutral-50 dark:hover:bg-white/[0.04]'}`}>
                    <Avatar profile={other} size={40} />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-1.5 font-bold text-sm">{other?.displayName ?? 'Student'}{other?.isPseudo && <PseudoBadge />}{unread > 0 && <span className="ml-auto shrink-0 min-w-[20px] h-5 px-1 rounded-full bg-[#FF8C1A] text-[#171721] text-[11px] font-bold flex items-center justify-center">{unread}</span>}</span>
                      <span className="block text-xs text-neutral-400 truncate mt-0.5">{last ? `${last.senderId === me.id ? 'You: ' : ''}${last.body}` : 'Say hello — cite a case if you can.'}</span>
                    </span>
                  </button>
                );
              })}
              {conversations.length === 0 && (
                <p className="text-sm text-neutral-400 px-3 py-4">No conversations yet. Tap <strong>New</strong> and message a classmate.</p>
              )}
            </div>
          )}
        </aside>

        {/* Active conversation */}
        <section className={`${active && !picking ? 'flex' : 'hidden md:flex'} flex-col min-w-0`}>
          {active ? (
            <>
              <header className="px-4 py-3 border-b border-neutral-100 dark:border-white/[0.06] flex items-center gap-3">
                <button type="button" onClick={() => setActiveId(null)} className="md:hidden min-w-[38px] min-h-[38px] flex items-center justify-center rounded-full hover:bg-neutral-100 dark:hover:bg-white/[0.06]" aria-label="Back to conversations">
                  <ArrowLeft className="w-5 h-5" />
                </button>
                <Avatar profile={otherOf(active)} size={40} onClick={() => otherOf(active) && onOpenProfile(otherOf(active)!.id)} />
                <div className="flex-1 min-w-0">
                  <p className="font-bold text-sm flex items-center gap-1.5 flex-wrap">{otherOf(active)?.displayName}{otherOf(active)?.verified && <VerifiedBadge />}</p>
                  <p className="text-xs text-neutral-400 truncate">@{otherOf(active)?.username} · {otherOf(active)?.isOnline ? 'Online now' : 'Away'}</p>
                </div>
                {otherOf(active) && (
                  <button type="button" onClick={() => onReport('user', otherOf(active)!.id)} className="inline-flex items-center gap-1 rounded-full border border-neutral-200 dark:border-white/12 px-2.5 min-h-[34px] text-xs font-bold text-neutral-500 hover:text-red-500">
                    <Flag className="w-3.5 h-3.5" /> Report
                  </button>
                )}
              </header>
              <div ref={scrollRef} className="flex-1 overflow-y-auto px-4 py-4 space-y-3 bg-neutral-50/50 dark:bg-white/[0.015]" style={{ maxHeight: 520 }}>
                {activeMessages.map((m) => {
                  const mine = m.senderId === me.id;
                  return (
                    <div key={m.id} className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
                      <div className={`max-w-[78%] rounded-2xl px-3.5 py-2.5 ${mine ? 'bg-[#FF8C1A] text-[#171721] rounded-br-md' : 'bg-white dark:bg-[#17181f] border border-neutral-200 dark:border-white/[0.08] rounded-bl-md'}`}>
                        <p className="text-[15px] leading-relaxed whitespace-pre-wrap break-words">{m.body}</p>
                        <p className={`text-[10px] mt-1 ${mine ? 'text-white/70' : 'text-neutral-400'}`}>{timeAgo(m.createdAt)}{mine ? ` · ${m.readBy.length > 1 ? 'Seen' : 'Sent'}` : ''}</p>
                      </div>
                    </div>
                  );
                })}
                {activeMessages.length === 0 && <p className="text-center text-sm text-neutral-400 py-8">No messages yet — open with a question about a topic you are both studying.</p>}
              </div>
              <div className="border-t border-neutral-100 dark:border-white/[0.06] p-3">
                <div className="flex items-end gap-2">
                  <textarea value={draft} onChange={(e) => setDraft(e.target.value)} rows={2} placeholder="Message… (Enter to send)" className="flex-1 rounded-xl border border-neutral-200 dark:border-white/10 bg-neutral-50 dark:bg-white/[0.04] px-3 py-2 text-sm focus:outline-none focus:border-[#FF8C1A] resize-none" onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void send(); } }} aria-label="Message text" />
                  <button type="button" disabled={!draft.trim() || polishing} onClick={() => void polish()} title="AI polish this message" className="shrink-0 min-w-[42px] min-h-[42px] rounded-full border border-violet-500/40 text-violet-500 flex items-center justify-center disabled:opacity-40 hover:bg-violet-500/10">
                    <Sparkles className="w-5 h-5" />
                  </button>
                  <button type="button" disabled={!draft.trim()} onClick={() => void send()} className="shrink-0 min-w-[42px] min-h-[42px] rounded-full bg-[#FF8C1A] hover:bg-[#FF8C1A] text-[#171721] flex items-center justify-center disabled:opacity-40" aria-label="Send message">
                    <Send className="w-5 h-5" />
                  </button>
                </div>
                <p className="text-[11px] text-neutral-400 mt-1.5">Keep it kind and on-topic. Report anything that is not — moderators review reports in Social Admin.</p>
              </div>
            </>
          ) : (
            <div className="flex-1 flex items-center justify-center p-8">
              <EmptyState icon={<MessageCircle className="w-10 h-10" />} title="Your messages" body="Pick a conversation on the left, or tap New to start one with a classmate, study partner or moot teammate." />
            </div>
          )}
        </section>
      </div>
    </div>
  );
};

// ---------------- Profile ----------------

interface ProfileProps {
  profile: SocialProfile;
  me: SocialProfile;
  isMe: boolean;
  posts: SocialPost[];
  followerCount: number;
  followingCount: number;
  friendCount: number;
  isFollowing: boolean;
  isFriend: boolean;
  friendRequestPending: boolean;
  blockedByMe: boolean;
  postCard: (post: SocialPost) => React.ReactNode;
  onBack: () => void;
  onFollowToggle: (id: string) => void;
  onFriendRequest: (id: string) => void;
  onUnfriend: (id: string) => void;
  onMessage: (id: string) => void;
  onBlock: (id: string) => void;
  onReport: (targetType: 'user', targetId: string) => void;
  onSaveProfile: (patch: Partial<SocialProfile>) => Promise<void> | void;
  onAiBio: (payload: string) => Promise<string>;
  /** Saves a new profile photo; the social profile reloads with the new face. */
  onPhotoChange: (file: File) => Promise<void>;
}

export const ProfileView: React.FC<ProfileProps> = ({ profile, me, isMe, posts, followerCount, followingCount, friendCount, isFollowing: following, isFriend, friendRequestPending, blockedByMe, postCard, onBack, onFollowToggle, onFriendRequest, onUnfriend, onMessage, onBlock, onReport, onSaveProfile, onAiBio, onPhotoChange }) => {
  const [editing, setEditing] = useState(false);
  const [displayName, setDisplayName] = useState(profile.displayName);
  const [headline, setHeadline] = useState(profile.headline);
  const [bio, setBio] = useState(profile.bio);
  const [institution, setInstitution] = useState(profile.institution);
  const [faculty, setFaculty] = useState(profile.faculty);
  const [academicLevel, setAcademicLevel] = useState(profile.academicLevel);
  const [roleLabel, setRoleLabel] = useState(profile.roleLabel);
  const [website, setWebsite] = useState(profile.website);
  const [skillsText, setSkillsText] = useState(profile.skills.join(', '));
  const [interestsText, setInterestsText] = useState(profile.interests.join(', '));
  const [achievementsText, setAchievementsText] = useState(profile.achievements.join('\n'));
  const [visibility, setVisibility] = useState(profile.privacy.profileVisibility);
  const [allowMessages, setAllowMessages] = useState(profile.privacy.allowMessagesFrom);
  const [showInstitution, setShowInstitution] = useState(profile.privacy.showInstitution);
  const [bioBusy, setBioBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const photoInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setDisplayName(profile.displayName);
    setHeadline(profile.headline); setBio(profile.bio); setInstitution(profile.institution);
    setFaculty(profile.faculty); setAcademicLevel(profile.academicLevel); setRoleLabel(profile.roleLabel);
    setWebsite(profile.website); setSkillsText(profile.skills.join(', ')); setInterestsText(profile.interests.join(', '));
    setAchievementsText(profile.achievements.join('\n')); setVisibility(profile.privacy.profileVisibility);
    setAllowMessages(profile.privacy.allowMessagesFrom); setShowInstitution(profile.privacy.showInstitution);
  }, [profile.id]);

  async function aiBio() {
    setBioBusy(true);
    try {
      const result = await onAiBio(`${profile.displayName} | ${roleLabel} | ${institution} | ${interestsText}`);
      setBio(result);
    } finally { setBioBusy(false); }
  }

  async function save() {
    setSaving(true);
    setSaveError(null);
    try {
      const nextName = displayName.trim();
      await onSaveProfile({
        // Only an edited name is sent, so re-saving the form never rewrites the
        // student's name from a stale copy.
        ...(nextName && nextName !== profile.displayName ? { displayName: nextName } : {}),
        headline, bio, faculty, academicLevel, roleLabel, website,
        skills: skillsText.split(',').map((s) => s.trim()).filter(Boolean).slice(0, 12),
        interests: interestsText.split(',').map((s) => s.trim()).filter(Boolean).slice(0, 12),
        achievements: achievementsText.split('\n').map((s) => s.trim()).filter(Boolean).slice(0, 8),
        privacy: { ...profile.privacy, profileVisibility: visibility, allowMessagesFrom: allowMessages, showInstitution },
      });
      setEditing(false);
    } catch (err) {
      // A refused or failed save must say so instead of closing the editor.
      setSaveError(err instanceof Error && err.message ? err.message : 'Your profile could not be saved. Try again.');
    } finally { setSaving(false); }
  }

  async function changePhoto(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setPhotoBusy(true);
    setSaveError(null);
    try {
      await onPhotoChange(file);
    } catch (err) {
      setSaveError(err instanceof Error && err.message ? err.message : 'Could not change your photo.');
    } finally { setPhotoBusy(false); }
  }

  const list = (items: string[]) => items.length
    ? <div className="flex flex-wrap gap-1.5">{items.map((x) => <span key={x} className="rounded-full bg-[#FF8C1A]/10 border border-[#FF8C1A]/25 text-[#FF8C1A] px-2.5 py-1 text-xs font-bold">{x}</span>)}</div>
    : <p className="text-sm text-neutral-400">Nothing added yet.</p>;

  return (
    <div className="space-y-4">
      <button type="button" onClick={onBack} className="inline-flex items-center gap-1.5 text-sm font-bold text-[#FF8C1A] hover:underline"><ArrowLeft className="w-4 h-4" /> Back to Social</button>

      <section className="rounded-3xl border border-neutral-200 dark:border-white/[0.08] bg-white dark:bg-[#101116] overflow-hidden">
        <div className="h-32 sm:h-40 relative" style={{ background: `linear-gradient(115deg, hsl(${profile.hue} 82% 40%), hsl(${(profile.hue + 55) % 360} 85% 22%) 60%, #0B0B0D)` }}>
          <div className="absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-black/35 to-transparent" />
          {profile.isPseudo && <span className="absolute top-3 right-3"><PseudoBadge /></span>}
        </div>
        <div className="px-4 sm:px-6 pb-5">
          <div className="flex flex-wrap items-end gap-3 -mt-10 mb-3">
            <span className="relative rounded-full border-4 border-white dark:border-[#101116] overflow-hidden inline-flex">
              <Avatar profile={profile} size={84} />
              {isMe && (
                <button
                  type="button"
                  onClick={() => photoInputRef.current?.click()}
                  disabled={photoBusy}
                  aria-label="Change your profile photo"
                  className="absolute inset-0 flex items-center justify-center bg-black/45 text-white opacity-0 hover:opacity-100 focus-visible:opacity-100 transition-opacity disabled:opacity-60"
                >
                  <Camera className="w-6 h-6" />
                </button>
              )}
            </span>
            {isMe && (
              <input
                ref={photoInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="hidden"
                onChange={changePhoto}
              />
            )}
            <div className="flex flex-wrap gap-2 ml-auto pb-1">
              {isMe ? (
                <button type="button" onClick={() => setEditing((v) => !v)} className="rounded-full bg-[#FF8C1A] hover:bg-[#FF8C1A] text-[#171721] px-4 min-h-[40px] text-sm font-bold">
                  {editing ? 'Cancel editing' : 'Edit profile'}
                </button>
              ) : (
                <>
                  <button type="button" onClick={() => onFollowToggle(profile.id)} className={`inline-flex items-center gap-1.5 rounded-full px-4 min-h-[40px] text-sm font-bold ${following ? 'border border-neutral-300 dark:border-white/15' : 'bg-[#FF8C1A] text-[#171721] hover:bg-[#FF8C1A]'}`}>
                    {following ? <UserCheck className="w-4 h-4" /> : <UserPlus className="w-4 h-4" />} {following ? 'Following' : 'Follow'}
                  </button>
                  {isFriend ? (
                    <button type="button" onClick={() => onUnfriend(profile.id)} className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/40 text-emerald-600 px-4 min-h-[40px] text-sm font-bold"><Users className="w-4 h-4" /> Friends</button>
                  ) : (
                    <button type="button" disabled={friendRequestPending} onClick={() => onFriendRequest(profile.id)} className="inline-flex items-center gap-1.5 rounded-full border border-[#FF8C1A]/50 text-[#FF8C1A] px-4 min-h-[40px] text-sm font-bold disabled:opacity-50">
                      <UserPlus className="w-4 h-4" /> {friendRequestPending ? 'Request sent' : 'Add friend'}
                    </button>
                  )}
                  <button type="button" onClick={() => onMessage(profile.id)} className="inline-flex items-center gap-1.5 rounded-full border border-neutral-300 dark:border-white/15 px-4 min-h-[40px] text-sm font-bold hover:border-[#FF8C1A]/50">
                    <MessageCircle className="w-4 h-4" /> Message
                  </button>
                  <button type="button" onClick={() => onBlock(profile.id)} className="inline-flex items-center gap-1.5 rounded-full border border-neutral-300 dark:border-white/15 px-3.5 min-h-[40px] text-sm font-bold text-neutral-500 hover:text-red-500" aria-label={blockedByMe ? 'Unblock user' : 'Block user'}>
                    <Ban className="w-4 h-4" /> {blockedByMe ? 'Unblock' : 'Block'}
                  </button>
                  <button type="button" onClick={() => onReport('user', profile.id)} className="inline-flex items-center gap-1.5 rounded-full border border-neutral-300 dark:border-white/15 px-3.5 min-h-[40px] text-sm font-bold text-neutral-500 hover:text-red-500">
                    <Flag className="w-4 h-4" /> Report
                  </button>
                </>
              )}
            </div>
          </div>

          {photoBusy && <p className="text-xs font-semibold text-[#FF8C1A] mb-1">Uploading your photo…</p>}
          {saveError && (
            <p className="mb-2 rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs font-semibold text-red-600 dark:text-red-400" role="alert">
              {saveError}
            </p>
          )}
          <h1 className="font-display text-2xl font-semibold flex items-center gap-2 flex-wrap text-neutral-900 dark:text-white">
            {profile.displayName} {profile.verified && <BadgeCheck className="w-6 h-6 text-[#FF8C1A]" />}
          </h1>
          <p className="text-sm text-neutral-500 dark:text-neutral-400">@{profile.username} · {profile.headline}</p>
          <p className="text-[15px] leading-relaxed mt-2.5 whitespace-pre-wrap">{profile.bio || (isMe ? 'Add a bio so classmates know what you study and what you can teach.' : '')}</p>

          <div className="flex flex-wrap gap-x-4 gap-y-1.5 mt-3 text-sm text-neutral-500 dark:text-neutral-400">
            {profile.privacy.showInstitution && profile.institution && <span className="inline-flex items-center gap-1.5"><GraduationCap className="w-4 h-4 text-[#FF8C1A]" />{profile.institution}</span>}
            {profile.faculty && <span>{profile.faculty}</span>}
            {profile.academicLevel && <span>{profile.academicLevel}</span>}
            {profile.website && <a href={profile.website.startsWith('http') ? profile.website : `https://${profile.website}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-[#FF8C1A] hover:underline"><Link2 className="w-4 h-4" />{profile.website.replace(/^https?:\/\//, '')}</a>}
            <span className="inline-flex items-center gap-1"><MapPin className="w-4 h-4" />Joined {new Date(profile.createdAt).toLocaleDateString(undefined, { month: 'short', year: 'numeric' })}</span>
          </div>

          <div className="grid grid-cols-4 gap-2 mt-5 max-w-lg">
            {[[formatCount(posts.length), 'Posts'], [formatCount(followerCount), 'Followers'], [formatCount(followingCount), 'Following'], [formatCount(friendCount), 'Friends']].map(([n, label]) => (
              <div key={label} className="rounded-xl bg-neutral-50 dark:bg-white/[0.04] border border-neutral-100 dark:border-white/[0.06] py-2.5 text-center">
                <p className="font-display text-lg font-semibold font-mono-tabular">{n}</p>
                <p className="text-[11px] font-bold uppercase tracking-wide text-neutral-400">{label}</p>
              </div>
            ))}
          </div>

          {!editing && (
            <div className="grid sm:grid-cols-3 gap-4 mt-6">
              <div><SectionTitle>Skills</SectionTitle>{list(profile.skills)}</div>
              <div><SectionTitle>Interests</SectionTitle>{list(profile.interests)}</div>
              <div><SectionTitle><Award className="w-4 h-4 inline mr-1 text-[#FF8C1A]" />Achievements</SectionTitle>
                {profile.achievements.length ? <ul className="space-y-1.5">{profile.achievements.map((a) => <li key={a} className="text-sm flex gap-2"><BadgeCheck className="w-4 h-4 text-[#FF8C1A] shrink-0 mt-0.5" />{a}</li>)}</ul> : <p className="text-sm text-neutral-400">None listed yet.</p>}
              </div>
            </div>
          )}

          {editing && isMe && (
            <div className="mt-6 rounded-2xl border border-[#FF8C1A]/35 bg-[#FF8C1A]/[0.04] p-4 space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => photoInputRef.current?.click()}
                  disabled={photoBusy}
                  className="inline-flex items-center gap-1.5 rounded-full border border-[#FF8C1A]/50 px-3.5 min-h-[36px] text-xs font-bold text-[#FF8C1A] hover:bg-[#FF8C1A]/10 disabled:opacity-50"
                >
                  <ImageIcon className="w-4 h-4" /> {photoBusy ? 'Uploading…' : 'Change photo'}
                </button>
                <span className="text-xs text-neutral-500 dark:text-neutral-400">
                  Your institution and level are managed on your <strong>Student Profile</strong> so they stay valid.
                </span>
              </div>
              <div className="grid sm:grid-cols-2 gap-3">
                <div><label className={labelCls}>Display name</label><input value={displayName} onChange={(e) => setDisplayName(e.target.value)} className={inputCls} maxLength={120} /></div>
                <div><label className={labelCls}>Headline</label><input value={headline} onChange={(e) => setHeadline(e.target.value)} className={inputCls} maxLength={160} /></div>
                <div><label className={labelCls}>Role label</label><input value={roleLabel} onChange={(e) => setRoleLabel(e.target.value)} className={inputCls} placeholder="Law Student · Moot Oralist" maxLength={80} /></div>
                <div><label className={labelCls}>Faculty</label><input value={faculty} onChange={(e) => setFaculty(e.target.value)} className={inputCls} maxLength={120} placeholder="Law" /></div>
                <div><label className={labelCls}>Academic level</label>
                  <select value={academicLevel} onChange={(e) => setAcademicLevel(e.target.value)} className={inputCls}>
                    <option value="">Choose your level</option>
                    {['100 Level', '200 Level', '300 Level', '400 Level', '500 Level', '600 Level', 'Postgraduate', 'Other'].map((level) => (
                      <option key={level} value={level}>{level}</option>
                    ))}
                  </select>
                </div>
                <div><label className={labelCls}>Website</label><input value={website} onChange={(e) => setWebsite(e.target.value)} className={inputCls} placeholder="yourname.dev" maxLength={200} /></div>
                <div className="sm:col-span-2"><label className={labelCls}>Institution</label><input value={institution || 'Not set yet'} readOnly disabled className={`${inputCls} opacity-70`} /></div>
              </div>
              <div>
                <div className="flex items-center justify-between">
                  <label className={labelCls}>Bio</label>
                  <button type="button" disabled={bioBusy} onClick={() => void aiBio()} className="inline-flex items-center gap-1 text-xs font-bold text-violet-600 dark:text-violet-300 hover:underline">
                    <Sparkles className="w-3.5 h-3.5" /> {bioBusy ? 'Writing…' : 'AI write my bio'}
                  </button>
                </div>
                <textarea value={bio} onChange={(e) => setBio(e.target.value)} rows={3} className={inputCls} maxLength={500} />
              </div>
              <div className="grid sm:grid-cols-2 gap-3">
                <div><label className={labelCls}>Skills (comma separated)</label><input value={skillsText} onChange={(e) => setSkillsText(e.target.value)} className={inputCls} placeholder="Legal Research, Moot Advocacy" /></div>
                <div><label className={labelCls}>Interests (comma separated)</label><input value={interestsText} onChange={(e) => setInterestsText(e.target.value)} className={inputCls} placeholder="Constitutional Law, AI Governance" /></div>
              </div>
              <div><label className={labelCls}>Achievements (one per line)</label><textarea value={achievementsText} onChange={(e) => setAchievementsText(e.target.value)} rows={2} className={inputCls} placeholder="Dean’s List 2024/25" /></div>
              <div className="grid sm:grid-cols-3 gap-3">
                <div><label className={labelCls}>Who can view my profile</label>
                  <select value={visibility} onChange={(e) => setVisibility(e.target.value as typeof visibility)} className={inputCls}>
                    <option value="public">Public</option><option value="connections">Connections & followers</option><option value="private">Only me</option>
                  </select></div>
                <div><label className={labelCls}>Who can message me</label>
                  <select value={allowMessages} onChange={(e) => setAllowMessages(e.target.value as typeof allowMessages)} className={inputCls}>
                    <option value="everyone">Everyone</option><option value="followers">People I follow / followers</option><option value="friends">Friends only</option>
                  </select></div>
                <label className="flex items-center gap-2 text-sm font-semibold pt-6">
                  <input type="checkbox" checked={showInstitution} onChange={(e) => setShowInstitution(e.target.checked)} className="w-4 h-4 accent-[#FF8C1A]" /> Show institution publicly
                </label>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <button type="button" disabled={saving} onClick={() => void save()} className="rounded-xl bg-[#FF8C1A] hover:bg-[#FF8C1A] text-[#171721] px-5 min-h-[44px] text-sm font-bold disabled:opacity-50">{saving ? 'Saving…' : 'Save profile'}</button>
                <button type="button" onClick={() => { setEditing(false); setSaveError(null); }} className="rounded-xl border border-neutral-300 dark:border-white/15 px-4 min-h-[44px] text-sm font-semibold">Close</button>
                {saveError && <span className="text-xs font-semibold text-red-500" role="alert">{saveError}</span>}
              </div>
            </div>
          )}
        </div>
      </section>

      <section>
        <SectionTitle>{profile.displayName.split(' ')[0]}’s posts ({posts.length})</SectionTitle>
        <div className="space-y-4">
          {posts.map((p) => <React.Fragment key={p.id}>{postCard(p)}</React.Fragment>)}
          {posts.length === 0 && <EmptyState icon={<Sparkles className="w-10 h-10" />} title="No posts yet" body={isMe ? 'Your first post could be a case breakdown, a question you are stuck on, or a 60-second reel lesson.' : 'When this student posts, their work will appear here.'} />}
        </div>
      </section>
    </div>
  );
};

// Re-exports used by SocialPage helpers.
export { areFriends, isFollowing };
export type { PostCardActions };

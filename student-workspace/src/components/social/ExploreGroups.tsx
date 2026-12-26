import React, { useEffect, useMemo, useState } from 'react';
import { CalendarDays, Check, Hash, MapPin, Plus, Search, Sparkles, TrendingUp, Users } from 'lucide-react';
import { formatCount, timeAgo } from '../../shared/socialLogic.ts';
import type { SocialEvent, SocialGroup, SocialPost, SocialProfile } from '../../shared/socialTypes.ts';
import { Avatar, EmptyState, inputCls, labelCls, PseudoBadge, SectionTitle, VerifiedBadge } from './socialUi.tsx';

interface ExploreProps {
  profiles: SocialProfile[];
  posts: SocialPost[];
  groups: SocialGroup[];
  events: SocialEvent[];
  meId: string;
  me: SocialProfile;
  isFollowing: (id: string) => boolean;
  profileOf: (id: string) => SocialProfile | undefined;
  onOpenProfile: (id: string) => void;
  onFollowToggle: (id: string) => void;
  onOpenArticle: (post: SocialPost) => void;
  onTag: (tag: string) => void;
  onOpenGroup: (groupId: string) => void;
  onSearch: (q: string) => Promise<{ profiles: SocialProfile[]; posts: SocialPost[]; groups: SocialGroup[]; tags: string[] }>;
}

export const ExploreView: React.FC<ExploreProps> = ({ profiles, posts, groups, events, meId, me, isFollowing, profileOf, onOpenProfile, onFollowToggle, onOpenArticle, onTag, onOpenGroup, onSearch }) => {
  const [q, setQ] = useState('');
  const [results, setResults] = useState<{ profiles: SocialProfile[]; posts: SocialPost[]; groups: SocialGroup[]; tags: string[] } | null>(null);
  const [searching, setSearching] = useState(false);

  useEffect(() => {
    if (!q.trim()) { setResults(null); return; }
    setSearching(true);
    const t = window.setTimeout(() => {
      void onSearch(q.trim()).then((r) => { setResults(r); setSearching(false); }).catch(() => setSearching(false));
    }, 350);
    return () => window.clearTimeout(t);
  }, [q, onSearch]);

  const trending = useMemo(() => {
    const freq = new Map<string, number>();
    for (const p of posts) for (const t of p.tags) freq.set(t, (freq.get(t) ?? 0) + Object.keys(p.reactionsByUser).length + 2);
    return [...freq.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8);
  }, [posts]);

  const suggested = useMemo(
    () => profiles.filter((p) => p.id !== meId).sort((a, b) => {
      const sameInst = (x: SocialProfile) => (me.institution && x.institution === me.institution ? 1 : 0);
      return sameInst(b) - sameInst(a);
    }).slice(0, 6),
    [profiles, meId, me.institution],
  );

  const upcoming = events.filter((e) => +new Date(e.dateTime) >= Date.now() - 86_400_000).sort((a, b) => +new Date(a.dateTime) - +new Date(b.dateTime)).slice(0, 4);

  return (
    <div className="space-y-6">
      <div className="relative">
        <Search className="w-5 h-5 text-neutral-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search students, posts, groups, #hashtags…" className="w-full rounded-2xl border border-neutral-200 dark:border-white/10 bg-white dark:bg-[#101116] pl-11 pr-4 py-3.5 text-[15px] focus:outline-none focus:border-[#FF8C1A]" aria-label="Search Social" />
        {searching && <span className="absolute right-4 top-1/2 -translate-y-1/2 text-xs font-bold text-[#FF8C1A]">Searching…</span>}
      </div>

      {results ? (
        <div className="space-y-6">
          {results.tags.length > 0 && (
            <section>
              <SectionTitle><Hash className="w-4 h-4 inline text-[#FF8C1A] mr-1" />Hashtags</SectionTitle>
              <div className="flex flex-wrap gap-2">
                {results.tags.map((t) => (
                  <button key={t} type="button" onClick={() => onTag(t)} className="rounded-full bg-[#FF8C1A]/12 border border-[#FF8C1A]/30 px-3 py-1.5 text-sm font-bold text-[#FF8C1A]">#{t}</button>
                ))}
              </div>
            </section>
          )}
          {results.profiles.length > 0 && (
            <section>
              <SectionTitle>People</SectionTitle>
              <div className="space-y-2">
                {results.profiles.map((p) => <PersonRow key={p.id} profile={p} following={isFollowing(p.id)} onOpen={() => onOpenProfile(p.id)} onFollow={() => onFollowToggle(p.id)} />)}
              </div>
            </section>
          )}
          {results.groups.length > 0 && (
            <section>
              <SectionTitle>Groups</SectionTitle>
              <div className="grid sm:grid-cols-2 gap-3">
                {results.groups.map((g) => <GroupCard key={g.id} group={g} onOpen={() => onOpenGroup(g.id)} />)}
              </div>
            </section>
          )}
          {results.posts.length > 0 && (
            <section>
              <SectionTitle>Posts & articles</SectionTitle>
              <div className="space-y-2">
                {results.posts.map((p) => {
                  const a = profileOf(p.authorId);
                  return (
                    <button key={p.id} type="button" onClick={() => p.type === 'article' ? onOpenArticle(p) : onTag(p.tags[0] ?? '')} className="w-full text-left flex gap-3 rounded-2xl border border-neutral-200 dark:border-white/[0.08] bg-white dark:bg-[#101116] p-3.5 hover:border-[#FF8C1A]/50">
                      <Avatar profile={a} size={40} />
                      <span className="min-w-0 flex-1">
                        <span className="block font-bold text-sm truncate">{p.title ?? `${a?.displayName ?? 'Student'} · ${p.category}`}</span>
                        <span className="block text-sm text-neutral-500 line-clamp-2 mt-0.5">{p.body.replace(/\*\*/g, '')}</span>
                        <span className="block text-xs text-neutral-400 mt-1">{timeAgo(p.createdAt)} · {formatCount(Object.keys(p.reactionsByUser).length)} reactions · {formatCount(p.views)} views</span>
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>
          )}
          {!results.profiles.length && !results.posts.length && !results.groups.length && !results.tags.length && (
            <EmptyState icon={<Search className="w-10 h-10" />} title={`Nothing found for “${q}”`} body="Try a university name, a topic like “consideration”, or a hashtag without the #." />
          )}
        </div>
      ) : (
        <div className="grid lg:grid-cols-2 gap-6 items-start">
          <section className="rounded-2xl border border-neutral-200 dark:border-white/[0.08] bg-white dark:bg-[#101116] p-4">
            <SectionTitle><TrendingUp className="w-4 h-4 inline text-[#FF8C1A] mr-1" />Trending now</SectionTitle>
            <div className="flex flex-wrap gap-2">
              {trending.map(([tag, score], i) => (
                <button key={tag} type="button" onClick={() => onTag(tag)} className="rounded-full border border-neutral-200 dark:border-white/12 px-3 py-1.5 text-sm font-bold hover:border-[#FF8C1A]/60">
                  <span className="text-[#FF8C1A] font-mono-tabular mr-1">{i + 1}</span>#{tag} <span className="text-neutral-400 font-normal text-xs">{formatCount(score)} buzz</span>
                </button>
              ))}
              {trending.length === 0 && <p className="text-sm text-neutral-400">Trending topics appear as students post.</p>}
            </div>
            <div className="mt-4 rounded-xl bg-violet-500/[0.07] border border-violet-500/25 p-3.5">
              <p className="text-xs font-bold text-violet-600 dark:text-violet-300 flex items-center gap-1.5"><Sparkles className="w-4 h-4" /> Idea of the day</p>
              <p className="text-sm mt-1 text-violet-900 dark:text-violet-200">Teach one doctrine in public today: state the rule, work one example, end with a question your juniors can answer in the comments. Consistency beats virality.</p>
            </div>
          </section>

          <section className="rounded-2xl border border-neutral-200 dark:border-white/[0.08] bg-white dark:bg-[#101116] p-4">
            <SectionTitle>Suggested students</SectionTitle>
            <div className="space-y-1">
              {suggested.map((p) => <PersonRow key={p.id} profile={p} compact following={isFollowing(p.id)} onOpen={() => onOpenProfile(p.id)} onFollow={() => onFollowToggle(p.id)} />)}
              {suggested.length === 0 && <p className="text-sm text-neutral-400">Suggestions appear as profiles become visible.</p>}
            </div>
          </section>

          {upcoming.length > 0 && (
            <section className="rounded-2xl border border-neutral-200 dark:border-white/[0.08] bg-white dark:bg-[#101116] p-4 lg:col-span-2">
              <SectionTitle><CalendarDays className="w-4 h-4 inline text-[#FF8C1A] mr-1" />Coming up</SectionTitle>
              <div className="grid sm:grid-cols-2 gap-3">
                {upcoming.map((e) => (
                  <div key={e.id} className="rounded-xl border border-neutral-100 dark:border-white/[0.07] p-3.5">
                    <p className="font-bold text-sm">{e.title}</p>
                    <p className="text-xs text-neutral-400 mt-1 flex items-center gap-1.5 flex-wrap">
                      <CalendarDays className="w-3.5 h-3.5" />{new Date(e.dateTime).toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}
                      <span>· {e.format}</span><span className="inline-flex items-center gap-1"><MapPin className="w-3.5 h-3.5" />{e.venueOrLink}</span>
                    </p>
                    <p className="text-sm text-neutral-500 mt-1.5 line-clamp-2">{e.description}</p>
                    <p className="text-xs text-neutral-400 mt-2 font-semibold">{e.attendingIds.length} attending · {e.interestedIds.length} interested</p>
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>
      )}
    </div>
  );
};

export function PersonRow({ profile, following, onOpen, onFollow, compact = false }: { profile: SocialProfile; following: boolean; onOpen: () => void; onFollow: () => void; compact?: boolean }) {
  return (
    <div className="flex items-center gap-3 rounded-xl px-2 py-2 hover:bg-neutral-50 dark:hover:bg-white/[0.03]">
      <Avatar profile={profile} size={compact ? 40 : 46} onClick={onOpen} />
      <button type="button" onClick={onOpen} className="flex-1 min-w-0 text-left">
        <span className="flex items-center gap-1.5 font-bold text-sm truncate">{profile.displayName}{profile.verified && <VerifiedBadge />}{profile.isPseudo && <PseudoBadge />}</span>
        <span className="block text-xs text-neutral-500 truncate">@{profile.username} · {profile.headline || profile.institution}</span>
      </button>
      <button type="button" onClick={onFollow} className={`shrink-0 rounded-full px-3.5 min-h-[36px] text-xs font-bold ${following ? 'border border-neutral-300 dark:border-white/15 text-neutral-600 dark:text-neutral-300' : 'bg-[#FF8C1A] text-[#171721] hover:bg-[#FF8C1A]'}`}>
        {following ? 'Following' : 'Follow'}
      </button>
    </div>
  );
}

export function GroupCard({ group, memberCount, isMember, onOpen, onJoin }: { group: SocialGroup; memberCount?: number; isMember?: boolean; onOpen?: () => void; onJoin?: () => void }) {
  return (
    <div className="rounded-2xl border border-neutral-200 dark:border-white/[0.08] bg-white dark:bg-[#101116] overflow-hidden">
      <div className="h-16 relative" style={{ background: `linear-gradient(120deg, hsl(${group.hue} 78% 42%), hsl(${(group.hue + 50) % 360} 82% 26%))` }}>
        <span className="absolute bottom-2 right-3 rounded-full bg-black/35 text-white text-[10px] font-bold px-2 py-0.5">{group.visibility === 'private' ? 'Private' : 'Public'} · {group.category}</span>
      </div>
      <div className="p-4">
        <h3 className="font-display font-semibold leading-snug">{group.name}</h3>
        <p className="text-sm text-neutral-500 dark:text-neutral-400 mt-1 line-clamp-2">{group.description}</p>
        <p className="text-xs text-neutral-400 mt-2 flex items-center gap-1.5"><Users className="w-3.5 h-3.5" />{memberCount ?? group.memberIds.length} members{group.pendingIds.length > 0 ? ` · ${group.pendingIds.length} waiting` : ''}</p>
        <div className="flex gap-2 mt-3">
          {onOpen && <button type="button" onClick={onOpen} className="flex-1 rounded-full border border-[#FF8C1A]/50 text-[#FF8C1A] px-3 min-h-[38px] text-sm font-bold hover:bg-[#FF8C1A]/10">View group</button>}
          {onJoin && (
            <button type="button" onClick={onJoin} className={`flex-1 inline-flex items-center justify-center gap-1 rounded-full px-3 min-h-[38px] text-sm font-bold ${isMember ? 'bg-emerald-500/15 text-emerald-600' : 'bg-[#FF8C1A] text-[#171721] hover:bg-[#FF8C1A]'}`}>
              {isMember ? <><Check className="w-4 h-4" /> Joined</> : group.visibility === 'private' ? 'Request to join' : <><Plus className="w-4 h-4" /> Join</>}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

interface GroupsProps {
  groups: SocialGroup[];
  meId: string;
  posts: SocialPost[];
  profileOf: (id: string) => SocialProfile | undefined;
  onCreate: (draft: { name: string; description: string; category: string; visibility: 'public' | 'private' }) => Promise<void>;
  onJoin: (groupId: string, approveUserId?: string) => void;
  onLeave: (groupId: string) => void;
  onOpenGroup: (groupId: string) => void;
}

export const GroupsView: React.FC<GroupsProps> = ({ groups, meId, posts, profileOf, onCreate, onJoin, onLeave, onOpenGroup }) => {
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState('General');
  const [visibility, setVisibility] = useState<'public' | 'private'>('public');
  const [busy, setBusy] = useState(false);
  const mine = groups.filter((g) => g.memberIds.includes(meId));
  const discover = groups.filter((g) => !g.memberIds.includes(meId));

  async function create() {
    if (!name.trim()) return;
    setBusy(true);
    try { await onCreate({ name: name.trim(), description: description.trim(), category, visibility }); setCreating(false); setName(''); setDescription(''); }
    finally { setBusy(false); }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="font-display text-xl font-semibold flex items-center gap-2"><Users className="w-6 h-6 text-[#FF8C1A]" /> Groups & communities</h2>
        <button type="button" onClick={() => setCreating((v) => !v)} className="ml-auto inline-flex items-center gap-1.5 rounded-full bg-[#FF8C1A] hover:bg-[#FF8C1A] text-[#171721] px-4 min-h-[42px] text-sm font-bold">
          <Plus className="w-4 h-4" /> Create group
        </button>
      </div>

      {creating && (
        <div className="rounded-2xl border border-[#FF8C1A]/35 bg-[#FF8C1A]/[0.05] p-4 space-y-3">
          <div>
            <label className={labelCls}>Group name</label>
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. UNILAG Law 300 Level — Contract Sprint" className={inputCls} maxLength={120} />
          </div>
          <div>
            <label className={labelCls}>What is this group for?</label>
            <textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={2} placeholder="Who it is for, what gets posted, how students help each other…" className={inputCls} maxLength={600} />
          </div>
          <div className="grid sm:grid-cols-2 gap-3">
            <div>
              <label className={labelCls}>Category</label>
              <select value={category} onChange={(e) => setCategory(e.target.value)} className={inputCls}>
                {['General', 'Constitutional Law', 'Contract Law', 'Criminal Law', 'Evidence', 'Legal Tech & AI', 'Moot & Advocacy', 'Careers & Practice', 'Study Skills'].map((c) => <option key={c}>{c}</option>)}
              </select>
            </div>
            <div>
              <label className={labelCls}>Visibility</label>
              <select value={visibility} onChange={(e) => setVisibility(e.target.value as 'public' | 'private')} className={inputCls}>
                <option value="public">Public — anyone can join</option>
                <option value="private">Private — admins approve requests</option>
              </select>
            </div>
          </div>
          <div className="flex gap-2">
            <button type="button" disabled={busy || !name.trim()} onClick={() => void create()} className="rounded-xl bg-[#FF8C1A] hover:bg-[#FF8C1A] text-[#171721] px-4 min-h-[42px] text-sm font-bold disabled:opacity-40">{busy ? 'Creating…' : 'Create group'}</button>
            <button type="button" onClick={() => setCreating(false)} className="rounded-xl border border-neutral-300 dark:border-white/15 px-4 min-h-[42px] text-sm font-bold">Cancel</button>
          </div>
        </div>
      )}

      <section>
        <SectionTitle>My groups ({mine.length})</SectionTitle>
        {mine.length === 0 ? (
          <p className="text-sm text-neutral-400 rounded-2xl border border-dashed border-neutral-300 dark:border-white/10 px-4 py-6 text-center">You have not joined a group yet. University, faculty and course groups are the fastest way to find your people.</p>
        ) : (
          <div className="grid sm:grid-cols-2 gap-4">
            {mine.map((g) => (
              <div key={g.id} className="space-y-2">
                <GroupCard group={g} isMember onOpen={() => onOpenGroup(g.id)} onJoin={() => onLeave(g.id)} />
                {g.adminIds.includes(meId) && g.pendingIds.length > 0 && (
                  <div className="rounded-xl border border-amber-500/30 bg-amber-500/[0.07] px-3.5 py-2.5">
                    <p className="text-xs font-bold text-amber-700 dark:text-amber-300 mb-1.5">Waiting to join ({g.pendingIds.length})</p>
                    {g.pendingIds.map((id) => (
                      <div key={id} className="flex items-center gap-2 py-1">
                        <Avatar profile={profileOf(id)} size={26} />
                        <span className="text-sm font-semibold flex-1 truncate">{profileOf(id)?.displayName ?? 'Student'}</span>
                        <button type="button" onClick={() => onJoin(g.id, id)} className="rounded-full bg-[#FF8C1A] text-[#171721] px-2.5 min-h-[30px] text-xs font-bold">Approve</button>
                      </div>
                    ))}
                  </div>
                )}
                <p className="text-xs text-neutral-400 px-1">{posts.filter((p) => p.groupId === g.id).length} posts in this group feed</p>
              </div>
            ))}
          </div>
        )}
      </section>

      {discover.length > 0 && (
        <section>
          <SectionTitle>Discover groups</SectionTitle>
          <div className="grid sm:grid-cols-2 gap-4">
            {discover.map((g) => <GroupCard key={g.id} group={g} isMember={g.pendingIds.includes(meId)} onOpen={() => onOpenGroup(g.id)} onJoin={() => onJoin(g.id)} />)}
          </div>
        </section>
      )}
    </div>
  );
};

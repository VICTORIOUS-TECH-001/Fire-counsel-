import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bell, Bookmark, Compass, FileText, Flame, Hash, Home, Play, Search,
  ShieldCheck, Sparkles, TrendingUp, Users, MessageCircle, ChevronRight,
} from 'lucide-react';
import { apiFetch } from '../../lib/api.ts';
import { saveProfilePhoto } from '../../lib/profilePhoto.ts';
import { areFriends, isFollowing, rankFeedPosts, studentProfileToSocialProfile } from '../../shared/socialLogic.ts';
import { normalizeSocialBootstrap } from '../../shared/socialNormalize.ts';
import type {
  ReactionKind, SocialAiResponse, SocialBootstrap, SocialGroup, SocialPost, SocialProfile,
} from '../../shared/socialTypes.ts';
import type { UserProfile } from '../../shared/types.ts';
import { AiAssistantPanel } from './AiAssistantPanel.tsx';
import { ArticlesView } from './ArticlesView.tsx';
import { Composer, type ComposerDraft } from './Composer.tsx';
import { ExploreView, GroupsView, PersonRow } from './ExploreGroups.tsx';
import { MessagesView, ProfileView } from './MessagesProfile.tsx';
import { PostCard, type PostCardActions } from './PostCard.tsx';
import { ArticleReader } from './ArticleReader.tsx';
import { ReelsFeed } from './ReelsFeed.tsx';
import { StoriesRow } from './StoriesRow.tsx';
import { Avatar, EmptyState, PseudoBadge, SectionTitle, VerifiedBadge } from './socialUi.tsx';
import { FireCounselLogo } from '../FireCounselLogo.tsx';

type SubTab = 'feed' | 'reels' | 'articles' | 'explore' | 'groups' | 'messages' | 'saved' | 'alerts' | 'profile';
type FeedFilter = 'foryou' | 'following' | 'latest' | `group:${string}` | `tag:${string}`;

const SUBTABS: Array<{ id: SubTab; label: string; icon: React.ReactNode }> = [
  { id: 'feed', label: 'Feed', icon: <Home className="w-4 h-4" /> },
  { id: 'reels', label: 'Reels', icon: <Play className="w-4 h-4" /> },
  { id: 'articles', label: 'Articles', icon: <FileText className="w-4 h-4" /> },
  { id: 'explore', label: 'Explore', icon: <Compass className="w-4 h-4" /> },
  { id: 'groups', label: 'Groups', icon: <Users className="w-4 h-4" /> },
  { id: 'messages', label: 'Messages', icon: <MessageCircle className="w-4 h-4" /> },
  { id: 'saved', label: 'Saved', icon: <Bookmark className="w-4 h-4" /> },
  { id: 'alerts', label: 'Alerts', icon: <Bell className="w-4 h-4" /> },
  { id: 'profile', label: 'My profile', icon: <Sparkles className="w-4 h-4" /> },
];

export const SocialPage: React.FC<{ user: UserProfile }> = ({ user }) => {
  const [boot, setBoot] = useState<SocialBootstrap | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [subTab, setSubTab] = useState<SubTab>('feed');
  const [feedFilter, setFeedFilter] = useState<FeedFilter>('foryou');
  const [selectedProfileId, setSelectedProfileId] = useState<string | null>(null);
  const [readingPost, setReadingPost] = useState<SocialPost | null>(null);
  const [composerSeed, setComposerSeed] = useState<{ text: string; type: ComposerDraft['type']; key: number } | null>(null);
  const [composerType, setComposerType] = useState<ComposerDraft['type'] | undefined>(undefined);
  const [banner, setBanner] = useState<string | null>(null);
  const [reportTarget, setReportTarget] = useState<{ type: string; id: string } | null>(null);
  const [reportReason, setReportReason] = useState('');
  const [globalQ, setGlobalQ] = useState('');
  const reloadTimer = useRef<number | null>(null);

  const load = useCallback(async () => {
    try {
      const data = await apiFetch<unknown>('/api/social/bootstrap');
      setBoot(normalizeSocialBootstrap(data));
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Fire Counsel Social could not be loaded.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  // Gentle polling so messages/alerts feel alive without WebSocket promises.
  useEffect(() => {
    reloadTimer.current = window.setInterval(() => {
      if (!document.hidden) void load();
    }, 45_000);
    return () => { if (reloadTimer.current) window.clearInterval(reloadTimer.current); };
  }, [load]);

  // Deep link /#social/post-id from a shared link.
  useEffect(() => {
    const match = window.location.hash.match(/social\/([\w-]+)/);
    if (match && boot) {
      const found = boot.posts.find((p) => p.id === match[1]);
      if (found) {
        if (found.type === 'article') setReadingPost(found);
        else {
          setSubTab('feed');
          window.setTimeout(() => document.getElementById(`social-${found.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 350);
        }
      }
    }
  }, [boot]);

  const profileOf = useCallback((id: string) => boot?.profiles.find((p) => p.id === id), [boot]);
  const meId = boot?.meId ?? user.id;
  // "Me" in Fire Counsel Social is the student's one Fire Counsel profile: the
  // network row when the server has it (it is synced from Neon on every load),
  // and the signed-in student profile projected into one until it arrives.
  const meProfile: SocialProfile = boot?.me ?? boot?.profiles.find((p) => p.id === user.id) ?? studentProfileToSocialProfile(user);

  const say = useCallback((msg: string) => {
    setBanner(msg);
    window.setTimeout(() => setBanner(null), 3200);
  }, []);

  const post = useCallback(async (path: string, body?: Record<string, unknown>) => {
    await apiFetch(path, { method: 'POST', headers: body ? { 'Content-Type': 'application/json' } : undefined, body: body ? JSON.stringify(body) : undefined });
    await load();
  }, [load]);

  const runAi = useCallback(async (action: string, payload: { text?: string; topic?: string; tone?: string }) => {
    return apiFetch<SocialAiResponse>('/api/social/ai', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, ...payload }),
    });
  }, []);

  const viewStory = useCallback((id: string) => { void apiFetch(`/api/social/stories/${id}/view`, { method: 'POST' }).catch(() => {}); }, []);
  const viewPost = useCallback((pid: string) => { void apiFetch(`/api/social/posts/${pid}/view`, { method: 'POST' }).catch(() => {}); }, []);

  const aiPolish = useCallback(async (text: string) => {
    const res = await runAi('grammar', { text });
    return res.text || text;
  }, [runAi]);

  const isFollowingFn = useCallback((targetId: string) => Boolean(boot && isFollowing(boot.follows, meId, targetId)), [boot, meId]);
  const bookmarkedIds = useMemo(() => new Set((boot?.bookmarks ?? []).map((b) => b.postId)), [boot]);

  const actions: PostCardActions = useMemo(() => ({
    onReact: (postId, kind: ReactionKind) => { void post(`/api/social/posts/${postId}/react`, { kind }).catch((e) => say(e.message)); },
    onRepost: (postId) => { void post(`/api/social/posts/${postId}/repost`).catch((e) => say(e.message)); },
    onBookmark: (postId) => { void post(`/api/social/posts/${postId}/bookmark`).then(() => say(bookmarkedIds.has(postId) ? 'Removed from Saved.' : 'Saved — find it under the Saved tab.')).catch((e) => say(e.message)); },
    onVote: (postId, optionId) => { void post(`/api/social/posts/${postId}/vote`, { optionId }).catch((e) => say(e.message)); },
    onComment: async (postId, body, parentId) => { await post(`/api/social/posts/${postId}/comments`, { body, parentId }); },
    onReactComment: (id) => { void post(`/api/social/comments/${id}/react`).catch((e) => say(e.message)); },
    onDeleteComment: (id) => { void apiFetch(`/api/social/comments/${id}`, { method: 'DELETE' }).then(load).catch((e) => say(e.message)); },
    onDeletePost: (postId) => {
      if (!window.confirm('Delete this post? It will disappear for everyone.')) return;
      void apiFetch(`/api/social/posts/${postId}`, { method: 'DELETE' }).then(() => { say('Post deleted.'); void load(); }).catch((e) => say(e.message));
    },
    onOpenProfile: (id) => { setSelectedProfileId(id); setSubTab('feed'); window.scrollTo({ top: 0, behavior: 'smooth' }); },
    onOpenArticle: (p) => setReadingPost(p),
    onOpenReels: () => { setSubTab('reels'); window.scrollTo({ top: 0, behavior: 'smooth' }); },
    onOpenPost: (postId) => {
      setSelectedProfileId(null);
      setFeedFilter('foryou');
      setSubTab('feed');
      window.setTimeout(() => document.getElementById(`social-${postId}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 400);
    },
    onTag: (tag) => { setFeedFilter(`tag:${tag}`); setSubTab('feed'); window.scrollTo({ top: 0, behavior: 'smooth' }); },
    onReport: (targetType, targetId) => setReportTarget({ type: targetType, id: targetId }),
    onBlock: (targetId) => {
      if (!window.confirm('Block this student? You will no longer see each other’s posts or messages.')) return;
      void post('/api/social/block', { targetId, action: 'block' }).then(() => say('Blocked. You can unblock from their profile.')).catch((e) => say(e.message));
    },
    onFollowToggle: (targetId) => { void post('/api/social/follow', { targetId }).catch((e) => say(e.message)); },
    onAiPolish: aiPolish,
    isFollowing: isFollowingFn,
  }), [post, load, say, bookmarkedIds, aiPolish, isFollowingFn]);

  const submitComposer = useCallback(async (draft: ComposerDraft) => {
    await post('/api/social/posts', draft as unknown as Record<string, unknown>);
    say(draft.status === 'draft' ? 'Draft saved — open it from Articles.' : draft.type === 'article' ? 'Article published. Welcome to the reading table.' : draft.type === 'reel' ? 'Reel posted — find it in Reels.' : 'Posted to Fire Counsel Social.');
    if (draft.type === 'article') setSubTab('articles');
    else if (draft.type === 'reel') setSubTab('reels');
    else setSubTab('feed');
  }, [post, say]);

  const searchSocial = useCallback(async (q: string) => {
    return apiFetch<{ profiles: SocialProfile[]; posts: SocialPost[]; groups: SocialGroup[]; tags: string[] }>(`/api/social/search?q=${encodeURIComponent(q)}`);
  }, []);

  const feedPosts = useMemo(() => {
    if (!boot) return [];
    let posts = boot.posts.filter((p) => p.type !== 'article' || feedFilter === 'foryou');
    // Articles also live in Articles tab; keep published articles out of the busy feed except For You highlights handled by rank (article bonus). Show everything except reels (reels have their own tab).
    posts = boot.posts.filter((p) => p.type !== 'reel');
    if (feedFilter === 'following') posts = posts.filter((p) => p.authorId === meId || isFollowingFn(p.authorId) || areFriends(boot.friendships, meId, p.authorId));
    if (feedFilter === 'latest') posts = [...posts].sort((a, b) => +new Date(b.createdAt) - +new Date(a.createdAt));
    else if (feedFilter !== 'tag:x') posts = rankFeedPosts(boot, meId, posts);
    if (feedFilter.startsWith('group:')) {
      const gid = feedFilter.slice(6);
      posts = posts.filter((p) => p.groupId === gid);
    }
    if (feedFilter.startsWith('tag:')) {
      const tag = feedFilter.slice(4).toLowerCase();
      posts = posts.filter((p) => p.tags.some((t) => t.toLowerCase() === tag) || p.body.toLowerCase().includes(`#${tag}`));
    }
    return posts;
  }, [boot, feedFilter, meId, isFollowingFn]);

  const unreadAlerts = boot?.notifications.filter((n) => !n.read).length ?? 0;
  const unreadMessages = useMemo(() => {
    if (!boot) return 0;
    return boot.messages.filter((m) => !m.readBy.includes(meId) && m.senderId !== meId).length;
  }, [boot, meId]);

  const friendRequestsPending = (boot?.friendRequests ?? []).filter((r) => r.toUserId === meId && r.status === 'pending');

  const openConversation = useCallback(async (targetId: string) => {
    try {
      const res = await apiFetch<{ id: string }>('/api/social/conversations', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ targetUserId: targetId }),
      });
      await load();
      return res.id;
    } catch (e) { say(e instanceof Error ? e.message : 'Could not open that conversation.'); return null; }
  }, [load, say]);

  if (loading && !boot) {
    return (
      <div className="flex flex-col items-center justify-center py-24 gap-3" role="status">
        <span className="w-10 h-10 rounded-full border-2 border-[#FF8C1A] border-t-transparent animate-spin" />
        <p className="text-sm text-neutral-400">Opening Fire Counsel Social…</p>
      </div>
    );
  }
  if (error && !boot) {
    return (
      <div className="rounded-2xl border border-red-500/30 bg-red-500/[0.06] p-6 text-center space-y-3">
        <h2 className="font-display text-lg font-semibold">Fire Counsel Social could not open</h2>
        <p className="text-sm text-neutral-500">{error}</p>
        <button type="button" onClick={() => void load()} className="rounded-full bg-[#FF8C1A] text-[#171721] px-4 min-h-[40px] text-sm font-bold">Try again</button>
      </div>
    );
  }
  if (!boot) return null;

  const selectedProfile = selectedProfileId ? boot.profiles.find((p) => p.id === selectedProfileId) : undefined;
  const viewingProfile = selectedProfileId && selectedProfile ? selectedProfile : subTab === 'profile' ? meProfile : undefined;
  const trendingTags = (() => {
    const freq = new Map<string, number>();
    for (const p of boot.posts) for (const t of p.tags) freq.set(t, (freq.get(t) ?? 0) + Object.keys(p.reactionsByUser).length + 2);
    return [...freq.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6);
  })();
  const suggested = boot.profiles.filter((p) => p.id !== meId).sort((a, b) => ((meProfile.institution && b.institution === meProfile.institution ? 1 : 0) - (meProfile.institution && a.institution === meProfile.institution ? 1 : 0))).slice(0, 4);

  const profileCounts = (id: string) => ({
    posts: boot.posts.filter((p) => p.authorId === id),
    followerCount: boot.follows.filter((f) => f.followingId === id).length,
    followingCount: boot.follows.filter((f) => f.followerId === id).length,
    friendCount: boot.friendships.filter((f) => f.userA === id || f.userB === id).length,
  });

  const renderPost = (p: SocialPost) => (
    <PostCard
      key={p.id}
      post={p}
      author={profileOf(p.authorId)}
      meId={meId}
      me={meProfile}
      comments={boot.comments}
      bookmarked={bookmarkedIds.has(p.id)}
      group={p.groupId ? boot.groups.find((g) => g.id === p.groupId) : undefined}
      profileOf={profileOf}
      actions={actions}
    />
  );

  return (
    <div className="space-y-4">
      {/* Hero */}
      <section className="relative overflow-hidden rounded-3xl border border-[#FF8C1A]/30 bg-[#0B0B0D] text-white px-5 py-6 sm:px-7">
        <img src="./src/assets/images/fire-counsel-justice-bg.png" alt="" aria-hidden className="absolute inset-0 w-full h-full object-cover object-[78%_center] opacity-90" />
        <div className="absolute inset-0 bg-gradient-to-r from-black/92 via-black/72 to-black/15" aria-hidden />
        <div className="relative">
          <div className="flex items-center gap-3">
            <FireCounselLogo className="w-12 h-12 shrink-0 drop-shadow-[0_2px_10px_rgba(255,140,26,0.45)]" />
            <div>
              <p className="font-display text-lg font-bold tracking-wide leading-none">FIRE COUNSEL</p>
              <p className="text-[11px] font-bold uppercase tracking-[0.22em] text-[#FF8C1A] mt-1">Social · Student Network</p>
            </div>
          </div>
          <h1 className="font-display text-2xl sm:text-[2rem] leading-tight font-semibold mt-4 max-w-xl">Learn in public. Argue well. Grow together.</h1>
          <p className="text-sm text-white/75 mt-1.5 max-w-xl leading-relaxed">
            Short video lessons, credible student profiles and long-form articles — one Fire Counsel community for Nigerian law students, with Fire Counsel AI beside you as you write.
          </p>
          <div className="flex flex-wrap gap-2 mt-4">
            <button type="button" onClick={() => { setSubTab('reels'); }} className="inline-flex items-center gap-1.5 rounded-full bg-white text-neutral-900 px-4 min-h-[40px] text-sm font-bold hover:bg-orange-100"><Play className="w-4 h-4" /> Watch reels</button>
            <button type="button" onClick={() => { setSubTab('articles'); }} className="inline-flex items-center gap-1.5 rounded-full border border-white/25 px-4 min-h-[40px] text-sm font-bold hover:bg-white/10"><FileText className="w-4 h-4" /> Read articles</button>
            <button type="button" onClick={() => { setComposerSeed(null); setComposerType('article'); setSubTab('feed'); window.scrollTo({ top: 320, behavior: 'smooth' }); }} className="inline-flex items-center gap-1.5 rounded-full border border-white/25 px-4 min-h-[40px] text-sm font-bold hover:bg-white/10"><Sparkles className="w-4 h-4" /> Write with AI</button>
          </div>
        </div>
      </section>

      {boot.mode === 'preview_local' && (
        <div className="rounded-2xl border border-amber-500/35 bg-amber-500/[0.08] px-4 py-3 text-sm flex flex-wrap items-center gap-2">
          <ShieldCheck className="w-5 h-5 text-amber-500 shrink-0" />
          <p className="flex-1 min-w-[220px]"><strong>Preview world.</strong> The “Demo” students are pseudo profiles seeded so the network feels alive. An admin deletes them in{' '}
            <a href="/admin.html" className="font-bold underline text-[#FF8C1A]">Social Admin</a> — connect the new Neon database (<code className="font-mono-tabular text-xs">SOCIAL_DATABASE_URL</code>) to keep everything for real.</p>
        </div>
      )}
      {banner && <p role="status" className="rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-4 py-2.5 text-sm font-semibold text-emerald-700 dark:text-emerald-300">{banner}</p>}
      {error && boot && <p role="alert" className="rounded-xl border border-red-500/35 bg-red-500/10 px-4 py-2.5 text-sm text-red-600 dark:text-red-300">{error} <button type="button" className="underline font-bold" onClick={() => void load()}>Retry</button></p>}

      {/* Sub navigation */}
      <nav aria-label="Fire Counsel Social sections" className="flex gap-1.5 overflow-x-auto pb-1 scrollbar-none sticky top-[72px] z-20 bg-[#F6F5F2]/90 dark:bg-[#040406]/90 backdrop-blur py-2 -mx-1 px-1">
        {SUBTABS.map((t) => {
          const active = !viewingProfile && subTab === t.id;
          const badge = t.id === 'alerts' ? unreadAlerts : t.id === 'messages' ? unreadMessages : 0;
          return (
            <button
              key={t.id}
              type="button"
              aria-current={active ? 'page' : undefined}
              onClick={() => { setSelectedProfileId(null); setSubTab(t.id); }}
              className={`shrink-0 inline-flex items-center gap-1.5 rounded-full px-3.5 min-h-[40px] text-sm font-bold transition ${active ? 'bg-[#FF8C1A] text-[#171721] shadow' : 'border border-neutral-200 dark:border-white/12 bg-white dark:bg-[#101116] text-neutral-600 dark:text-neutral-300 hover:border-[#FF8C1A]/50'}`}
            >
              {t.icon}{t.label}
              {badge > 0 && <span className="min-w-[20px] h-5 px-1 rounded-full bg-white text-[#FF8C1A] text-[11px] font-bold flex items-center justify-center">{badge}</span>}
            </button>
          );
        })}
        <form
          className="relative shrink-0 ml-auto hidden sm:block"
          onSubmit={(e) => { e.preventDefault(); setSelectedProfileId(null); setSubTab('explore'); }}
        >
          <Search className="w-4 h-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input value={globalQ} onChange={(e) => setGlobalQ(e.target.value)} placeholder="Search Social…" className="rounded-full border border-neutral-200 dark:border-white/12 bg-white dark:bg-[#101116] pl-9 pr-3 py-2.5 text-sm w-48 focus:outline-none focus:border-[#FF8C1A]" aria-label="Search Social" key={subTab} />
        </form>
      </nav>

      {viewingProfile ? (
        <ProfileView
          profile={viewingProfile}
          me={meProfile}
          isMe={viewingProfile.id === meId}
          posts={profileCounts(viewingProfile.id).posts}
          followerCount={profileCounts(viewingProfile.id).followerCount}
          followingCount={profileCounts(viewingProfile.id).followingCount}
          friendCount={profileCounts(viewingProfile.id).friendCount}
          isFollowing={isFollowingFn(viewingProfile.id)}
          isFriend={areFriends(boot.friendships, meId, viewingProfile.id)}
          friendRequestPending={boot.friendRequests.some((r) => r.status === 'pending' && r.fromUserId === meId && r.toUserId === viewingProfile.id)}
          blockedByMe={boot.blocks.some((b) => b.blockerId === meId && b.blockedId === viewingProfile.id)}
          postCard={renderPost}
          onBack={() => { setSelectedProfileId(null); setSubTab('feed'); }}
          onFollowToggle={actions.onFollowToggle}
          onFriendRequest={(id) => { void post('/api/social/friend-request', { targetId: id }).then(() => say('Friend request sent.')).catch((e) => say(e.message)); }}
          onUnfriend={(id) => { void post('/api/social/unfriend', { targetId: id }).then(() => say('Friend removed.')).catch((e) => say(e.message)); }}
          onMessage={async (id) => { const convId = await openConversation(id); if (convId) { setSelectedProfileId(null); setSubTab('messages'); } }}
          onBlock={actions.onBlock}
          onReport={(t, id) => setReportTarget({ type: t, id })}
          onSaveProfile={async (patch) => {
            // The save must be visible: the API's own message is shown in the
            // editor, and the profile reloads from the server afterwards.
            await apiFetch('/api/social/profile', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(patch) });
            await load();
            say('Profile saved.');
          }}
          onPhotoChange={async (file) => {
            await saveProfilePhoto(file);
            await load();
            say('Profile photo updated.');
          }}
          onAiBio={async (payload) => {
            const res = await runAi('bio', { topic: payload });
            return res.text;
          }}
        />
      ) : subTab === 'reels' ? (
        <ReelsFeed posts={boot.posts.filter((p) => p.type === 'reel')} meId={meId} comments={boot.comments} profileOf={profileOf} actions={actions} />
      ) : subTab === 'articles' ? (
        <ArticlesView posts={boot.posts} meId={meId} bookmarkedIds={bookmarkedIds} profileOf={profileOf} onOpenArticle={setReadingPost} onOpenProfile={actions.onOpenProfile} onCreateArticle={() => { setComposerType('article'); setSubTab('feed'); window.scrollTo({ top: 0, behavior: 'smooth' }); }} />
      ) : subTab === 'explore' ? (
        <ExploreView
          profiles={boot.profiles} posts={boot.posts} groups={boot.groups} events={boot.events} meId={meId} me={meProfile}
          isFollowing={isFollowingFn} profileOf={profileOf}
          onOpenProfile={actions.onOpenProfile} onFollowToggle={actions.onFollowToggle}
          onOpenArticle={setReadingPost} onTag={actions.onTag}
          onOpenGroup={(gid) => { setFeedFilter(`group:${gid}`); setSubTab('feed'); }}
          onSearch={searchSocial}
        />
      ) : subTab === 'groups' ? (
        <GroupsView
          groups={boot.groups} meId={meId} posts={boot.posts} profileOf={profileOf}
          onCreate={async (draft) => { await post('/api/social/groups', draft as unknown as Record<string, unknown>); say('Group created — you are its first admin.'); }}
          onJoin={(gid, approve) => { void post(`/api/social/groups/${gid}/join`, approve ? { approveUserId: approve } : {}).then(() => say(approve ? 'Member approved.' : 'Done — check the group.')).catch((e) => say(e.message)); }}
          onLeave={(gid) => { void post(`/api/social/groups/${gid}/leave`).then(() => say('You left the group.')).catch((e) => say(e.message)); }}
          onOpenGroup={(gid) => { setFeedFilter(`group:${gid}`); setSubTab('feed'); }}
        />
      ) : subTab === 'messages' ? (
        <MessagesView
          conversations={boot.conversations} messages={boot.messages} profiles={boot.profiles} me={meProfile} profileOf={profileOf}
          onOpenConversation={openConversation}
          onSend={async (convId, body) => { await post(`/api/social/conversations/${convId}/messages`, { body }); }}
          onRead={(convId) => { void apiFetch(`/api/social/conversations/${convId}/read`, { method: 'POST' }).then(load).catch(() => {}); }}
          onAiPolish={aiPolish}
          onOpenProfile={actions.onOpenProfile}
          onReport={(t, id) => setReportTarget({ type: t, id })}
        />
      ) : subTab === 'saved' ? (
        <div className="space-y-4">
          <h2 className="font-display text-xl font-semibold flex items-center gap-2"><Bookmark className="w-6 h-6 text-[#FF8C1A]" /> Saved posts & articles</h2>
          {boot.posts.filter((p) => bookmarkedIds.has(p.id)).map(renderPost)}
          {boot.posts.filter((p) => bookmarkedIds.has(p.id)).length === 0 && (
            <EmptyState icon={<Bookmark className="w-10 h-10" />} title="Nothing saved yet" body="Tap the bookmark on any post, reel or article and it will wait for you here — your private reading list." />
          )}
        </div>
      ) : subTab === 'alerts' ? (
        <div className="space-y-4 max-w-2xl">
          <div className="flex items-center gap-3">
            <h2 className="font-display text-xl font-semibold flex items-center gap-2"><Bell className="w-6 h-6 text-[#FF8C1A]" /> Alerts</h2>
            <button type="button" onClick={() => { void post('/api/social/notifications/read-all').then(() => say('All caught up.')); }} className="ml-auto rounded-full border border-neutral-300 dark:border-white/15 px-3.5 min-h-[38px] text-sm font-bold">Mark all read</button>
          </div>
          {friendRequestsPending.length > 0 && (
            <div className="rounded-2xl border border-[#FF8C1A]/40 bg-[#FF8C1A]/[0.06] p-4 space-y-2.5">
              <p className="font-bold text-sm">Friend requests ({friendRequestsPending.length})</p>
              {friendRequestsPending.map((r) => {
                const from = profileOf(r.fromUserId);
                return (
                  <div key={r.id} className="flex items-center gap-3">
                    <Avatar profile={from} size={38} onClick={() => from && actions.onOpenProfile(from.id)} />
                    <p className="flex-1 text-sm min-w-0"><strong>{from?.displayName}</strong> wants to connect <span className="text-neutral-400">· @{from?.username}</span></p>
                    <button type="button" onClick={() => { void post('/api/social/friend-respond', { requestId: r.id, accept: true }).then(() => say('Accepted — you are now friends.')); }} className="rounded-full bg-[#FF8C1A] text-[#171721] px-3.5 min-h-[36px] text-xs font-bold">Accept</button>
                    <button type="button" onClick={() => { void post('/api/social/friend-respond', { requestId: r.id, accept: false }); }} className="rounded-full border border-neutral-300 dark:border-white/15 px-3.5 min-h-[36px] text-xs font-bold">Decline</button>
                  </div>
                );
              })}
            </div>
          )}
          <div className="rounded-2xl border border-neutral-200 dark:border-white/[0.08] bg-white dark:bg-[#101116] divide-y divide-neutral-100 dark:divide-white/[0.06] overflow-hidden">
            {boot.notifications.map((n) => {
              const actor = n.actorId ? profileOf(n.actorId) : undefined;
              return (
                <button key={n.id} type="button" onClick={() => { if (actor) actions.onOpenProfile(actor.id); }} className={`w-full flex items-center gap-3 px-4 py-3.5 text-left hover:bg-neutral-50 dark:hover:bg-white/[0.03] ${n.read ? '' : 'bg-[#FF8C1A]/[0.04]'}`}>
                  <Avatar profile={actor} size={40} />
                  <span className="flex-1 min-w-0">
                    <span className="block text-sm font-semibold truncate">{n.summary}</span>
                    <span className="block text-xs text-neutral-400 mt-0.5">{n.type.replace('_', ' ')} · {new Date(n.createdAt).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</span>
                  </span>
                  {!n.read && <span className="w-2.5 h-2.5 rounded-full bg-[#FF8C1A] shrink-0" aria-label="Unread" />}
                </button>
              );
            })}
            {boot.notifications.length === 0 && <p className="px-4 py-10 text-center text-sm text-neutral-400">No alerts yet. React, comment and follow — your network will find you here first.</p>}
          </div>
        </div>
      ) : (
        /* Feed (default) */
        <div className="grid xl:grid-cols-[260px_minmax(0,1fr)_300px] gap-5 items-start">
          {/* Left rail */}
          <aside className="hidden xl:block space-y-4 sticky top-[148px]">
            <div className="rounded-2xl border border-neutral-200 dark:border-white/[0.08] bg-white dark:bg-[#101116] overflow-hidden">
              <div className="h-14" style={{ background: `linear-gradient(120deg, hsl(${meProfile.hue} 80% 40%), hsl(${(meProfile.hue + 50) % 360} 85% 22%))` }} />
              <div className="px-4 pb-4">
                <div className="-mt-7 mb-2"><span className="rounded-full border-4 border-white dark:border-[#101116] overflow-hidden inline-flex"><Avatar profile={meProfile} size={56} /></span></div>
                <button type="button" onClick={() => setSubTab('profile')} className="font-display font-semibold hover:underline flex items-center gap-1.5 flex-wrap">{meProfile.displayName}{meProfile.verified && <VerifiedBadge />}</button>
                <p className="text-xs text-neutral-500 truncate">@{meProfile.username} · {meProfile.headline || meProfile.institution}</p>
                <div className="flex gap-4 mt-3 text-center">
                  <div><p className="font-bold font-mono-tabular">{boot.posts.filter((p) => p.authorId === meId).length}</p><p className="text-[10px] uppercase font-bold text-neutral-400">Posts</p></div>
                  <div><p className="font-bold font-mono-tabular">{boot.follows.filter((f) => f.followingId === meId).length}</p><p className="text-[10px] uppercase font-bold text-neutral-400">Followers</p></div>
                  <div><p className="font-bold font-mono-tabular">{boot.follows.filter((f) => f.followerId === meId).length}</p><p className="text-[10px] uppercase font-bold text-neutral-400">Following</p></div>
                </div>
                <button type="button" onClick={() => setSubTab('profile')} className="mt-3 w-full rounded-full border border-[#FF8C1A]/50 text-[#FF8C1A] min-h-[38px] text-sm font-bold hover:bg-[#FF8C1A]/10">View my profile</button>
              </div>
            </div>
            <div className="rounded-2xl border border-neutral-200 dark:border-white/[0.08] bg-white dark:bg-[#101116] p-4">
              <SectionTitle right={<a href="/admin.html" className="text-xs font-bold text-[#FF8C1A] hover:underline inline-flex items-center gap-1"><ShieldCheck className="w-3.5 h-3.5" />Admin</a>}>Quick links</SectionTitle>
              <ul className="space-y-1 text-sm font-semibold">
                {[
                  ['Groups', () => setSubTab('groups')],
                  ['Messages', () => setSubTab('messages')],
                  ['Saved', () => setSubTab('saved')],
                  ['Alerts', () => setSubTab('alerts')],
                ].map(([label, fn]) => (
                  <li key={label as string}><button type="button" onClick={fn as () => void} className="w-full flex items-center justify-between rounded-lg px-2 py-2 hover:bg-neutral-50 dark:hover:bg-white/[0.04]">{label as string}<ChevronRight className="w-4 h-4 text-neutral-300" /></button></li>
                ))}
                <li><button type="button" onClick={() => setSubTab('profile')} className="w-full flex items-center justify-between rounded-lg px-2 py-2 hover:bg-neutral-50 dark:hover:bg-white/[0.04]">My Profile<ChevronRight className="w-4 h-4 text-neutral-300" /></button></li>
                <li><a href="/admin.html" className="flex items-center justify-between rounded-lg px-2 py-2 hover:bg-neutral-50 dark:hover:bg-white/[0.04]">Admin Studio<ChevronRight className="w-4 h-4 text-neutral-300" /></a></li>
              </ul>
            </div>
          </aside>

          {/* Center column */}
          <div className="space-y-4 min-w-0">
            <StoriesRow
              stories={boot.stories} me={meProfile} profileOf={profileOf}
              onCreate={async (caption) => { await post('/api/social/stories', { caption, hue: meProfile.hue }); say('Story posted — it lives for 24 hours.'); }}
              onView={viewStory}
              onOpenProfile={actions.onOpenProfile}
            />
            <Composer
              key={composerSeed?.key ?? 'composer'}
              me={meProfile}
              groups={boot.groups.filter((g) => g.memberIds.includes(meId))}
              initialText={composerSeed?.text}
              initialType={composerType ?? composerSeed?.type}
              onSubmit={submitComposer}
              onAi={runAi}
              compact
            />

            <div className="flex gap-1.5 overflow-x-auto pb-1 scrollbar-none" role="tablist" aria-label="Feed filter">
              {([
                ['foryou', 'For you'],
                ['following', 'Following'],
                ['latest', 'Latest'],
              ] as Array<[FeedFilter, string]>).map(([id, label]) => (
                <button key={id} type="button" role="tab" aria-selected={feedFilter === id} onClick={() => setFeedFilter(id)} className={`shrink-0 rounded-full px-3.5 min-h-[38px] text-sm font-bold ${feedFilter === id ? 'bg-[#FF8C1A] text-[#171721]' : 'border border-neutral-200 dark:border-white/12 bg-white dark:bg-[#101116] text-neutral-600 dark:text-neutral-300'}`}>{label}</button>
              ))}
              {feedFilter.startsWith('group:') && (
                <button type="button" onClick={() => setFeedFilter('foryou')} className="shrink-0 inline-flex items-center gap-1 rounded-full px-3 min-h-[38px] text-sm font-bold bg-[#FF8C1A] text-[#171721]">
                  {boot.groups.find((g) => g.id === feedFilter.slice(6))?.name ?? 'Group'} ×
                </button>
              )}
              {feedFilter.startsWith('tag:') && (
                <button type="button" onClick={() => setFeedFilter('foryou')} className="shrink-0 inline-flex items-center gap-1 rounded-full px-3 min-h-[38px] text-sm font-bold bg-[#FF8C1A] text-[#171721]">
                  <Hash className="w-4 h-4" />{feedFilter.slice(4)} ×
                </button>
              )}
            </div>

            {feedPosts.map(renderPost)}
            {feedPosts.length === 0 && (
              <EmptyState
                icon={<Flame className="w-10 h-10" />}
                title={feedFilter === 'following' ? 'No one you follow has posted yet' : 'Your feed is quiet — for now'}
                body="Follow a few students, join a study group, or post the first idea. The best feeds are built, not found."
                action={<button type="button" onClick={() => setSubTab('explore')} className="rounded-full bg-[#FF8C1A] text-[#171721] px-4 min-h-[42px] text-sm font-bold">Find students to follow</button>}
              />
            )}
          </div>

          {/* Right rail */}
          <aside className="hidden xl:block space-y-4 sticky top-[148px]">
            <div className="rounded-2xl border border-neutral-200 dark:border-white/[0.08] bg-white dark:bg-[#101116] p-4">
              <SectionTitle><TrendingUp className="w-4 h-4 inline text-[#FF8C1A] mr-1" />Trending</SectionTitle>
              <div className="space-y-1">
                {trendingTags.map(([tag, score], i) => (
                  <button key={tag} type="button" onClick={() => actions.onTag(tag)} className="w-full flex items-center gap-2 rounded-lg px-2 py-2 text-left hover:bg-neutral-50 dark:hover:bg-white/[0.04]">
                    <span className="font-mono-tabular font-bold text-[#FF8C1A] w-5">{i + 1}</span>
                    <span className="flex-1 min-w-0"><span className="block font-bold text-sm truncate">#{tag}</span><span className="block text-xs text-neutral-400">{score} buzz</span></span>
                    <Hash className="w-4 h-4 text-neutral-300" />
                  </button>
                ))}
                {trendingTags.length === 0 && <p className="text-sm text-neutral-400">Hashtags will trend here as students post.</p>}
              </div>
            </div>
            <div className="rounded-2xl border border-neutral-200 dark:border-white/[0.08] bg-white dark:bg-[#101116] p-4">
              <SectionTitle>Suggested for you</SectionTitle>
              <div className="space-y-1">
                {suggested.map((p) => <PersonRow key={p.id} profile={p} compact following={isFollowingFn(p.id)} onOpen={() => actions.onOpenProfile(p.id)} onFollow={() => actions.onFollowToggle(p.id)} />)}
              </div>
            </div>
            <div className="rounded-2xl border border-neutral-200 dark:border-white/[0.08] bg-white dark:bg-[#101116] p-4 text-sm">
              <SectionTitle>Community promise</SectionTitle>
              <ul className="space-y-1.5 text-neutral-500 dark:text-neutral-400 leading-relaxed">
                <li>• Cite the authority, not just the opinion.</li>
                <li>• No private notes, exam scripts or restricted materials.</li>
                <li>• Critique ideas fiercely, people kindly.</li>
                <li>• Report what breaks trust — moderators review in Social Admin.</li>
              </ul>
              <button type="button" onClick={() => setSubTab('groups')} className="mt-3 text-sm font-bold text-[#FF8C1A] hover:underline inline-flex items-center gap-1"><Users className="w-4 h-4" /> Browse groups</button>
            </div>
          </aside>
        </div>
      )}

      {/* Article reader overlay */}
      {readingPost && (
        <ArticleReader
          post={readingPost}
          author={profileOf(readingPost.authorId)}
          meId={meId}
          me={meProfile}
          comments={boot.comments}
          bookmarked={bookmarkedIds.has(readingPost.id)}
          related={boot.posts.filter((p) => p.id !== readingPost.id && p.type === 'article' && (p.category === readingPost.category || p.tags.some((t) => readingPost.tags.includes(t))))}
          profileOf={profileOf}
          onClose={() => setReadingPost(null)}
          onReact={actions.onReact}
          onBookmark={actions.onBookmark}
          onComment={async (pid, body) => { await post(`/api/social/posts/${pid}/comments`, { body }); }}
          onOpenProfile={(id) => { setReadingPost(null); actions.onOpenProfile(id); }}
          onOpenArticle={setReadingPost}
          onFollowToggle={actions.onFollowToggle}
          isFollowing={isFollowingFn}
          onView={viewPost}
          onAiPolish={aiPolish}
        />
      )}

      {/* Report dialog */}
      {reportTarget && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-label="Report">
          <div className="w-full max-w-md rounded-3xl bg-white dark:bg-[#14151c] border border-neutral-200 dark:border-white/10 p-5 space-y-3">
            <h2 className="font-display text-lg font-semibold">Report this {reportTarget.type}</h2>
            <p className="text-sm text-neutral-500">Tell the moderators what is wrong. They review reports in Social Admin and record every action. If someone is in danger, contact campus security first.</p>
            <label className="block text-[11px] font-bold uppercase tracking-wide text-neutral-500" htmlFor="report-reason">Reason</label>
            <select id="report-reason" value={reportReason} onChange={(e) => setReportReason(e.target.value)} className="w-full rounded-xl border border-neutral-200 dark:border-white/10 bg-neutral-50 dark:bg-white/[0.04] px-3 py-2.5 text-sm focus:outline-none focus:border-[#FF8C1A]">
              <option value="">Choose a reason…</option>
              <option>Spam or scam</option><option>Harassment or bullying</option><option>Hateful or discriminatory</option>
              <option>Private material shared without permission</option><option>Exam malpractice material</option><option>Impersonation</option><option>Other</option>
            </select>
            <div className="flex gap-2 pt-1">
              <button
                type="button"
                disabled={!reportReason}
                onClick={async () => {
                  try {
                    await post('/api/social/reports', { targetType: reportTarget.type, targetId: reportTarget.id, reason: reportReason, details: reportReason });
                    say('Report sent to the moderators. Thank you for keeping Social safe.');
                  } catch (e) { say(e instanceof Error ? e.message : 'Could not send that report.'); }
                  setReportTarget(null); setReportReason('');
                }}
                className="flex-1 rounded-xl bg-[#FF8C1A] hover:bg-[#FF8C1A] text-[#171721] min-h-[44px] text-sm font-bold disabled:opacity-40"
              >
                Send report
              </button>
              <button type="button" onClick={() => setReportTarget(null)} className="rounded-xl border border-neutral-300 dark:border-white/15 px-4 min-h-[44px] text-sm font-bold">Cancel</button>
            </div>
          </div>
        </div>
      )}

      <AiAssistantPanel
        onAi={runAi}
        onUseInComposer={(text, type) => {
          setComposerSeed({ text, type, key: Date.now() });
          setComposerType(type);
          setSelectedProfileId(null);
          setSubTab('feed');
          window.scrollTo({ top: 0, behavior: 'smooth' });
          say('AI draft loaded into the composer — polish it, then post.');
        }}
      />
    </div>
  );
};

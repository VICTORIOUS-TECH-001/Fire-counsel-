import React, { useEffect, useRef, useState } from 'react';
import { Eye, Heart, MessageCircle, Play, Repeat2, Share2, Volume2, VolumeX } from 'lucide-react';
import { formatCount, timeAgo } from '../../shared/socialLogic.ts';
import type { SocialComment, SocialPost, SocialProfile } from '../../shared/socialTypes.ts';
import { Avatar, EmptyState, PseudoBadge, VerifiedBadge } from './socialUi.tsx';
import type { PostCardActions } from './PostCard.tsx';

interface Props {
  posts: SocialPost[];
  meId: string;
  comments: SocialComment[];
  profileOf: (id: string) => SocialProfile | undefined;
  actions: PostCardActions;
}

export const ReelsFeed: React.FC<Props> = ({ posts, meId, comments, profileOf, actions }) => {
  const [active, setActive] = useState(0);
  const [muted, setMuted] = useState(true);
  const containerRef = useRef<HTMLDivElement>(null);
  const itemRefs = useRef<Array<HTMLElement | null>>([]);
  const videoRefs = useRef<Array<HTMLVideoElement | null>>([]);

  useEffect(() => {
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            const idx = Number((entry.target as HTMLElement).dataset.index ?? 0);
            setActive(idx);
          }
        }
      },
      { root: containerRef.current, threshold: 0.65 },
    );
    itemRefs.current.forEach((el) => el && observer.observe(el));
    return () => observer.disconnect();
  }, [posts.length]);

  useEffect(() => {
    videoRefs.current.forEach((v, i) => {
      if (!v) return;
      if (i === active) { v.muted = muted; void v.play().catch(() => {}); }
      else v.pause();
    });
  }, [active, muted]);

  if (!posts.length) {
    return (
      <EmptyState
        icon={<Play className="w-10 h-10" />}
        title="No reels yet"
        body="Reels are 60-second lessons: a case in a minute, an exam trap, a moot drill. Post the first one from the composer — use a poster image or paste a video link."
      />
    );
  }

  return (
    <div>
      <div className="flex items-center justify-between mb-3">
        <h2 className="font-display text-lg font-semibold text-neutral-900 dark:text-white flex items-center gap-2">
          <span className="w-8 h-8 rounded-lg bg-gradient-to-br from-pink-500 to-[#FF8C1A] text-white flex items-center justify-center"><Play className="w-4 h-4 ml-0.5" /></span>
          Reels — learn in seconds
        </h2>
        <button
          type="button"
          onClick={() => setMuted((m) => !m)}
          className="inline-flex items-center gap-1.5 rounded-full border border-neutral-200 dark:border-white/12 px-3 min-h-[36px] text-xs font-bold text-neutral-600 dark:text-neutral-300"
          aria-pressed={!muted}
        >
          {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />} {muted ? 'Muted' : 'Sound on'}
        </button>
      </div>

      <div
        ref={containerRef}
        className="reels-scroll snap-y snap-mandatory overflow-y-auto rounded-3xl border border-neutral-200 dark:border-white/[0.08] bg-black mx-auto"
        style={{ height: 'min(82dvh, 760px)' }}
        aria-label="Reels feed — scroll to watch the next reel"
      >
        {posts.map((post, i) => {
          const author = profileOf(post.authorId);
          const liked = Boolean(post.reactionsByUser[meId]);
          const likeCount = Object.values(post.reactionsByUser).length;
          const commentCount = comments.filter((c) => c.postId === post.id && !c.deleted).length;
          const poster = post.videoPoster ?? post.coverImage ?? post.mediaUrls[0];
          return (
            <section
              key={post.id}
              data-index={i}
              ref={(el) => { itemRefs.current[i] = el; }}
              className="snap-start snap-always relative w-full overflow-hidden"
              style={{ height: '100%' }}
              aria-label={post.title ?? 'Reel'}
            >
              {post.videoUrl ? (
                <video
                  ref={(el) => { videoRefs.current[i] = el; }}
                  src={post.videoUrl}
                  poster={poster}
                  loop
                  playsInline
                  muted={muted}
                  preload="metadata"
                  className="absolute inset-0 w-full h-full object-cover"
                  onClick={() => setMuted((m) => !m)}
                />
              ) : poster ? (
                <img src={poster} alt="" className={`absolute inset-0 w-full h-full object-cover ${i === active ? 'reel-kenburns' : ''}`} />
              ) : (
                <div className="absolute inset-0 bg-gradient-to-br from-[#FF8C1A] via-[#FF8C1A] to-black" />
              )}
              <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/20 to-black/30" />

              {/* progress (poster reels loop on a 15s timer look) */}
              {i === active && !post.videoUrl && <div key={`${post.id}-${comments.length}`} className="reel-progress" />}

              {/* Right rail — quick actions beside the video */}
              <div className="absolute right-3 bottom-28 flex flex-col items-center gap-4 text-white">
                <RailButton
                  icon={<Heart className={`w-6 h-6 ${liked ? 'fill-[#FF8C1A] text-[#FF8C1A]' : ''}`} />}
                  label={formatCount(likeCount)}
                  active={liked}
                  onClick={() => actions.onReact(post.id, 'applaud')}
                />
                <RailButton icon={<MessageCircle className="w-6 h-6" />} label={formatCount(commentCount)} onClick={() => actions.onOpenPost(post.id)} />
                <RailButton
                  icon={<Repeat2 className={`w-6 h-6 ${post.repostUserIds.includes(meId) ? 'text-emerald-400' : ''}`} />}
                  label={formatCount(post.repostUserIds.length)}
                  onClick={() => actions.onRepost(post.id)}
                />
                <RailButton icon={<Share2 className="w-6 h-6" />} label="Share" onClick={() => { void navigator.clipboard?.writeText(`${window.location.origin}/#social/${post.id}`).catch(() => {}); }} />
              </div>

              <div className="absolute left-4 right-20 bottom-6 text-white">
                <div className="flex items-center gap-2.5 mb-2">
                  <Avatar profile={author} size={38} onClick={() => actions.onOpenProfile(post.authorId)} />
                  <div className="min-w-0">
                    <p className="flex items-center gap-1.5 font-bold text-sm truncate">
                      @{author?.username ?? 'student'} {author?.verified && <VerifiedBadge />} {author?.isPseudo && <PseudoBadge />}
                    </p>
                    <p className="text-[11px] text-white/70 flex items-center gap-1.5">
                      <Eye className="w-3.5 h-3.5" />{formatCount(post.views)} · {timeAgo(post.createdAt)}
                      {!post.videoUrl && <span className="rounded bg-white/20 px-1.5 py-px font-bold">Poster reel</span>}
                    </p>
                  </div>
                </div>
                {post.title && <h3 className="font-display text-xl font-semibold leading-snug mb-1">{post.title}</h3>}
                <p className="text-sm text-white/90 leading-relaxed line-clamp-3">{post.body}</p>
                <div className="flex flex-wrap gap-1.5 mt-2">
                  {post.tags.map((t) => (
                    <button key={t} type="button" onClick={() => actions.onTag(t)} className="rounded-full bg-white/15 hover:bg-[#FF8C1A] px-2.5 py-1 text-[11px] font-bold backdrop-blur">
                      #{t}
                    </button>
                  ))}
                </div>
              </div>

              <span className="absolute top-4 left-4 rounded-full bg-black/50 text-white text-[11px] font-bold px-2.5 py-1 backdrop-blur">
                {i + 1} / {posts.length} · scroll ↓
              </span>
            </section>
          );
        })}
      </div>
      <p className="text-xs text-neutral-400 text-center mt-2">Scroll or use ↓ / ↑ keys. Tap a video to toggle sound.</p>
    </div>
  );
};

function RailButton({ icon, label, onClick, active }: { icon: React.ReactNode; label: string; onClick: () => void; active?: boolean }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={active} className="flex flex-col items-center gap-1 group">
      <span className={`w-12 h-12 rounded-full flex items-center justify-center backdrop-blur transition group-hover:scale-105 ${active ? 'bg-white text-neutral-900' : 'bg-black/45 text-white'}`}>
        {icon}
      </span>
      <span className="text-[11px] font-bold drop-shadow">{label}</span>
    </button>
  );
}

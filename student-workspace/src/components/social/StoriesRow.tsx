import React, { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Plus, Send, X } from 'lucide-react';
import { timeAgo } from '../../shared/socialLogic.ts';
import type { SocialProfile, Story } from '../../shared/socialTypes.ts';
import { Avatar, inputCls } from './socialUi.tsx';

interface Props {
  stories: Story[];
  me: SocialProfile;
  profileOf: (id: string) => SocialProfile | undefined;
  onCreate: (caption: string) => Promise<void>;
  onView: (storyId: string) => void;
  onOpenProfile: (id: string) => void;
}

export const StoriesRow: React.FC<Props> = ({ stories, me, profileOf, onCreate, onView, onOpenProfile }) => {
  const [viewerIndex, setViewerIndex] = useState<number | null>(null);
  const [creating, setCreating] = useState(false);
  const [caption, setCaption] = useState('');
  const timerRef = useRef<number | null>(null);

  const active = viewerIndex !== null ? stories[viewerIndex] : undefined;

  useEffect(() => {
    if (!active) return;
    onView(active.id);
    timerRef.current = window.setTimeout(() => {
      setViewerIndex((idx) => {
        if (idx === null || idx >= stories.length - 1) return null;
        return idx + 1;
      });
    }, 5000);
    return () => { if (timerRef.current) window.clearTimeout(timerRef.current); };
  }, [active?.id, viewerIndex, stories.length, onView]);

  async function create() {
    if (!caption.trim()) return;
    await onCreate(caption.trim());
    setCaption('');
    setCreating(false);
  }

  const byAuthor = new Map<string, Story[]>();
  for (const s of stories) {
    const list = byAuthor.get(s.authorId) ?? [];
    list.push(s);
    byAuthor.set(s.authorId, list);
  }

  return (
    <section aria-label="Stories — moments for 24 hours">
      <div className="flex gap-4 overflow-x-auto pb-2 scrollbar-none px-0.5">
        <button type="button" onClick={() => setCreating((v) => !v)} className="flex flex-col items-center gap-1.5 shrink-0 group" aria-label="Add your story">
          <span className="relative">
            <Avatar profile={me} size={58} />
            <span className="absolute -bottom-0.5 -right-0.5 w-5 h-5 rounded-full bg-[#FF8C1A] border-2 border-white dark:border-[#0B0B0D] text-[#171721] flex items-center justify-center"><Plus className="w-3 h-3" /></span>
          </span>
          <span className="text-[11px] font-bold text-neutral-600 dark:text-neutral-300 group-hover:text-[#FF8C1A]">Your story</span>
        </button>

        {[...byAuthor.entries()].map(([authorId, list]) => {
          const author = profileOf(authorId);
          if (!author) return null;
          const firstIdx = stories.findIndex((s) => s.authorId === authorId);
          const unseen = list.some((s) => !s.viewedBy.includes(me.id));
          return (
            <button
              key={authorId}
              type="button"
              onClick={() => setViewerIndex(firstIdx)}
              className="flex flex-col items-center gap-1.5 shrink-0"
              aria-label={`Watch ${author.displayName}'s story`}
            >
              <span className={`rounded-full p-[3px] ${unseen ? 'bg-gradient-to-tr from-[#FF8C1A] via-pink-500 to-violet-500' : 'bg-neutral-300 dark:bg-white/15'}`}>
                <span className="block rounded-full border-2 border-white dark:border-[#0B0B0D] overflow-hidden">
                  <Avatar profile={author} size={52} />
                </span>
              </span>
              <span className="text-[11px] font-bold text-neutral-600 dark:text-neutral-300 max-w-[72px] truncate">{author.displayName.split(' ')[0]}</span>
            </button>
          );
        })}
      </div>

      {creating && (
        <div className="flex gap-2 mt-1 mb-2">
          <input value={caption} onChange={(e) => setCaption(e.target.value)} placeholder="Moot prep, day 12 — citations before coffee…" className={inputCls} maxLength={200} aria-label="Story caption" onKeyDown={(e) => { if (e.key === 'Enter') void create(); }} />
          <button type="button" disabled={!caption.trim()} onClick={() => void create()} className="inline-flex items-center gap-1.5 rounded-xl bg-[#FF8C1A] hover:bg-[#FF8C1A] text-[#171721] px-3.5 min-h-[42px] text-sm font-bold disabled:opacity-40 shrink-0">
            <Send className="w-4 h-4" /> Post
          </button>
        </div>
      )}

      {active && (
        <div className="fixed inset-0 z-50 bg-black/90 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-label={`Story by ${profileOf(active.authorId)?.displayName}`}>
          <div className="relative w-full max-w-sm aspect-[9/16] max-h-[86dvh] rounded-3xl overflow-hidden shadow-2xl" style={{ background: `linear-gradient(160deg, hsl(${active.hue} 80% 38%), hsl(${(active.hue + 60) % 360} 85% 18%))` }}>
            {active.imageUrl && <img src={active.imageUrl} alt="" className="absolute inset-0 w-full h-full object-cover" />}
            <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-transparent to-black/45" />
            <div className="absolute top-3 inset-x-3 flex gap-1">
              {stories.filter((s) => s.authorId === active.authorId).map((s) => (
                <span key={s.id} className="flex-1 h-1 rounded-full bg-white/35 overflow-hidden">
                  {s.id === active.id && <span className="story-progress bg-white" />}
                  {stories.findIndex((x) => x.id === s.id) < (viewerIndex ?? 0) && <span className="block h-full w-full bg-white" />}
                </span>
              ))}
            </div>
            <div className="absolute top-7 left-3 right-3 flex items-center gap-2.5">
              <Avatar profile={profileOf(active.authorId)} size={36} />
              <button type="button" onClick={() => { setViewerIndex(null); onOpenProfile(active.authorId); }} className="text-left flex-1 min-w-0">
                <span className="block text-white font-bold text-sm truncate">{profileOf(active.authorId)?.displayName}</span>
                <span className="block text-white/70 text-xs">@{profileOf(active.authorId)?.username} · {timeAgo(active.createdAt)}</span>
              </button>
              <button type="button" aria-label="Close story" onClick={() => setViewerIndex(null)} className="text-white min-w-[36px] min-h-[36px] flex items-center justify-center rounded-full bg-black/35"><X className="w-5 h-5" /></button>
            </div>
            <p className="absolute bottom-8 inset-x-4 text-white font-display text-xl leading-snug drop-shadow">{active.caption}</p>
            <button type="button" aria-label="Previous story" onClick={() => setViewerIndex((i) => (i !== null && i > 0 ? i - 1 : i))} className="absolute left-2 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-black/40 text-white flex items-center justify-center disabled:opacity-30" disabled={(viewerIndex ?? 0) === 0}>
              <ChevronLeft className="w-6 h-6" />
            </button>
            <button type="button" aria-label="Next story" onClick={() => setViewerIndex((i) => (i !== null && i < stories.length - 1 ? i + 1 : null))} className="absolute right-2 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-black/40 text-white flex items-center justify-center">
              <ChevronRight className="w-6 h-6" />
            </button>
          </div>
        </div>
      )}
    </section>
  );
};

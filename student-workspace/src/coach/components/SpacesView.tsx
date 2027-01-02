import { Check, Compass, Plus } from 'lucide-react';
import { COMMUNITY_SPACES, type CommunitySpace } from '../data/communitySpaces';
import type { Question } from '../types';

interface SpacesViewProps {
  followedSpaces: string[];
  questions: Question[];
  onToggleFollow: (spaceId: string) => void;
  onOpenSpaceFeed: (topic: string) => void;
  onOpenComposer: (mode: 'question' | 'post') => void;
}

export function SpacesView({
  followedSpaces,
  questions,
  onToggleFollow,
  onOpenSpaceFeed,
  onOpenComposer,
}: SpacesViewProps) {
  function countForSpace(space: CommunitySpace): number {
    return questions.filter((q) => q.topic.toLowerCase() === space.topic.toLowerCase()).length;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-1">
          <h1 className="fc-display text-2xl sm:text-3xl font-semibold text-[var(--fc-text)]">
            Discover Spaces
          </h1>
          <p className="text-sm text-[var(--fc-text-secondary)] max-w-xl">
            Follow topic communities like Contract Law, Moot Court, and Exam Prep to customize your study feed.
          </p>
        </div>
        <button
          type="button"
          onClick={() => onOpenComposer('post')}
          className="fc-btn-primary h-10 px-4 rounded-full text-sm inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" />
          Share to a space
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {COMMUNITY_SPACES.map((space) => {
          const isFollowing = followedSpaces.includes(space.id);
          const count = countForSpace(space);
          return (
            <article key={space.id} className="fc-card overflow-hidden flex flex-col">
              <button
                type="button"
                onClick={() => onOpenSpaceFeed(space.topic)}
                className="relative aspect-[16/9] w-full overflow-hidden bg-[var(--fc-surface-elevated)] group"
              >
                <img
                  src={space.imageUrl}
                  alt={space.handle}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/20 to-transparent" />
                <span className="absolute bottom-3 left-3.5 text-sm font-semibold text-white">
                  {space.handle}
                </span>
              </button>

              <div className="p-4 flex-1 flex flex-col justify-between gap-4">
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => onOpenSpaceFeed(space.topic)}
                      className="text-base font-semibold text-[var(--fc-text)] hover:text-[var(--fc-accent)] text-left"
                    >
                      {space.topic}
                    </button>
                    <span className="text-xs text-[var(--fc-text-muted)] fc-mono whitespace-nowrap">
                      {count} posts
                    </span>
                  </div>
                  <p className="text-sm text-[var(--fc-text-secondary)] leading-relaxed">
                    {space.description}
                  </p>
                </div>

                <div className="flex items-center gap-2 pt-2 border-t border-[var(--fc-border)]">
                  <button
                    type="button"
                    onClick={() => onToggleFollow(space.id)}
                    className={`h-9 px-4 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 transition-colors flex-1 justify-center ${
                      isFollowing
                        ? 'bg-[var(--fc-accent-soft)] border border-[var(--fc-accent-border)] text-[var(--fc-accent)]'
                        : 'bg-[var(--fc-surface-elevated)] border border-[var(--fc-border)] text-[var(--fc-text)] hover:border-[var(--fc-accent-border)]'
                    }`}
                  >
                    {isFollowing ? (
                      <>
                        <Check className="w-3.5 h-3.5" />
                        Joined
                      </>
                    ) : (
                      <>
                        <Compass className="w-3.5 h-3.5" />
                        Join
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenSpaceFeed(space.topic)}
                    className="h-9 px-3.5 rounded-full border border-[var(--fc-border)] text-xs font-medium text-[var(--fc-text-secondary)] hover:text-[var(--fc-text)]"
                  >
                    Browse
                  </button>
                </div>
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}

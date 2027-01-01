import { useState } from 'react';
import { Bookmark, Eye, Heart, MessageCircle, Scale, Share2, ArrowUpRight } from 'lucide-react';
import { LegalCase, CaseComment, formatCount } from '../data/cases';
import { caseDeepLinkPath } from '../lib/caseLinks';

interface CaseCardProps {
  legalCase: LegalCase;
  comments: CaseComment[];
  isSaved: boolean;
  isLiked: boolean;
  onOpen: (id: string) => void;
  onToggleSave: (id: string) => void;
  onToggleLike: (id: string) => void;
  onShare: (legalCase: LegalCase) => void;
}

export function CaseCard({
  legalCase,
  comments,
  isSaved,
  isLiked,
  onOpen,
  onToggleSave,
  onToggleLike,
  onShare,
}: CaseCardProps) {
  const [imageError, setImageError] = useState(false);

  const displayLikes = legalCase.likes + (isLiked ? 1 : 0);
  const displaySaves = legalCase.saves + (isSaved ? 1 : 0);
  const previewComments = comments.slice(0, 2);

  return (
    <article
      role="button"
      tabIndex={0}
      onClick={() => onOpen(legalCase.id)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onOpen(legalCase.id);
        }
      }}
      aria-label={`Open ${legalCase.title}, ${legalCase.citation}`}
      className="group relative flex flex-col justify-between aspect-[3/4] w-full overflow-hidden rounded-[26px] bg-[#101012] border border-white/[0.09] cursor-pointer text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF8A00] focus-visible:ring-offset-2 focus-visible:ring-offset-[#050505] transition-transform duration-200 hover:-translate-y-0.5 active:scale-[0.99]"
    >
      {/* Full-bleed dark editorial case photograph */}
      {!imageError ? (
        <img
          src={legalCase.image}
          alt={legalCase.imageAlt}
          referrerPolicy="no-referrer"
          loading="lazy"
          onError={() => setImageError(true)}
          className="absolute inset-0 h-full w-full object-cover object-center transition-transform duration-500 ease-out group-hover:scale-[1.04]"
        />
      ) : (
        <div className="absolute inset-0 flex flex-col items-center justify-center bg-gradient-to-br from-[#1b1612] via-[#111114] to-[#080809] p-6 text-center">
          <Scale className="h-10 w-10 text-[#FF8A00]/70 mb-3" aria-hidden="true" />
          <span className="text-sm font-medium text-white/60">{legalCase.court}</span>
        </div>
      )}

      {/* Smooth vertical scrim mirroring the social live-card fade */}
      <div className="fc-case-scrim absolute inset-0 pointer-events-none" />

      {/* Top Overlay Header (matches reference screenshot) */}
      <div className="relative z-10 flex items-center justify-between gap-2 p-4">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#151518]/90 border border-white/15 text-xs font-bold tracking-tight text-white backdrop-blur-md">
            {legalCase.courtCode}
          </div>
          <div className="min-w-0">
            <p className="truncate text-[13px] font-semibold text-white leading-tight">
              {legalCase.courtHandle}
            </p>
            <div className="mt-0.5 flex items-center gap-2 text-[11px] text-[#D4D4D8] tabular-nums">
              <span className="inline-flex items-center gap-1">
                <Eye className="h-3 w-3 text-[#FFB02E]" aria-hidden="true" />
                {formatCount(legalCase.views)}
              </span>
              <span aria-hidden="true">·</span>
              <span>{legalCase.year}</span>
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onToggleSave(legalCase.id);
          }}
          aria-pressed={isSaved}
          aria-label={isSaved ? `Remove ${legalCase.title} from saved` : `Save ${legalCase.title}`}
          className={`shrink-0 rounded-full px-4 py-2 text-xs font-bold whitespace-nowrap transition-all min-h-[36px] ${
            isSaved
              ? 'bg-[#17171B]/90 text-[#FFB02E] border border-[#FF8A00]/60 backdrop-blur-md hover:bg-[#1f1f24]'
              : 'fc-btn-gradient border border-transparent'
          }`}
        >
          {isSaved ? 'Saved' : 'Save'}
        </button>
      </div>

      {/* Bottom Overlaid Case Summary & Social Comment Stream */}
      <div className="relative z-10 flex flex-col gap-3 p-4 pt-0">
        <div>
          <p className="text-[11px] font-medium tracking-wide text-[#FFB02E] tabular-nums">
            {legalCase.subject}
            <span className="mx-1.5 text-white/35" aria-hidden="true">·</span>
            <span className="text-[#D4D4D8] font-normal">{legalCase.citation}</span>
          </p>
          <h2 className="mt-1 text-[20px] font-bold leading-snug tracking-tight text-white [text-wrap:balance] group-hover:text-[#FFB02E] transition-colors">
            {legalCase.title}
          </h2>
          <p className="mt-1 text-[13px] leading-relaxed text-[#C4C4CC] line-clamp-2">
            {legalCase.summaryHook}
          </p>
        </div>

        {/* Overlaid Student Notes Preview (matches screenshot's bottom comment rows) */}
        <div className="flex flex-col gap-2 pt-1">
          {previewComments.map((comment) => (
            <div key={comment.id} className="flex items-start gap-2.5 min-w-0">
              <span
                className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[10px] font-bold text-white ring-1 ring-white/15"
                style={{ backgroundColor: comment.avatarBg }}
                aria-hidden="true"
              >
                {comment.avatarInitials}
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-[12px] font-semibold text-white/95 leading-tight">
                  {comment.author}
                </p>
                <p className="truncate text-[11.5px] text-[#A1A1AA] leading-snug">
                  {comment.text}
                </p>
              </div>
            </div>
          ))}
        </div>

        {/* Quiet Bottom Action Footer */}
        <div className="flex items-center justify-between gap-2 pt-2 border-t border-white/[0.08] text-[12px] text-[#A1A1AA] tabular-nums">
          <div className="flex items-center gap-3 sm:gap-3.5">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onToggleLike(legalCase.id);
              }}
              aria-pressed={isLiked}
              aria-label={isLiked ? `Unlike ${legalCase.title}` : `Like ${legalCase.title}`}
              className={`inline-flex items-center gap-1 py-1 transition-colors whitespace-nowrap ${
                isLiked ? 'text-[#FF8A00]' : 'hover:text-white'
              }`}
            >
              <Heart className={`h-3.5 w-3.5 ${isLiked ? 'fill-[#FF8A00]' : ''}`} aria-hidden="true" />
              {formatCount(displayLikes)}
            </button>

            <span className="inline-flex items-center gap-1 whitespace-nowrap">
              <MessageCircle className="h-3.5 w-3.5" aria-hidden="true" />
              {comments.length}
            </span>

            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onShare(legalCase);
              }}
              aria-label={`Share ${legalCase.title}`}
              className="inline-flex items-center gap-1 py-1 transition-colors whitespace-nowrap hover:text-[#FFB02E]"
            >
              <Share2 className="h-3.5 w-3.5" aria-hidden="true" />
              {formatCount(legalCase.shares)}
            </button>

            <span className="inline-flex items-center gap-1 whitespace-nowrap">
              <Bookmark className={`h-3.5 w-3.5 ${isSaved ? 'text-[#FFB02E] fill-[#FFB02E]' : ''}`} aria-hidden="true" />
              {formatCount(displaySaves)}
            </span>
          </div>

          {/* A real link: crawlers and "open in new tab" get /cases/<slug>. */}
          <a
            href={caseDeepLinkPath(legalCase.id)}
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              onOpen(legalCase.id);
            }}
            className="inline-flex items-center gap-1 text-[12px] font-semibold text-white/90 group-hover:text-[#FFB02E] whitespace-nowrap shrink-0 transition-colors hover:text-[#FFB02E]"
          >
            Open<span className="hidden sm:inline">&nbsp;case</span>
            <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
          </a>
        </div>
      </div>
    </article>
  );
}

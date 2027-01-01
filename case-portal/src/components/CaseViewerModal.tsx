import { FormEvent, useEffect, useState } from 'react';
import {
  Bookmark,
  Check,
  Copy,
  Eye,
  Heart,
  Scale,
  Send,
  Share2,
  X,
} from 'lucide-react';
import { CaseComment, LegalCase, formatCount } from '../data/cases';

interface CaseViewerModalProps {
  legalCase: LegalCase;
  comments: CaseComment[];
  isSaved: boolean;
  isLiked: boolean;
  likedCommentIds: Set<string>;
  onClose: () => void;
  onToggleSave: (id: string) => void;
  onToggleLike: (id: string) => void;
  onToggleCommentLike: (commentId: string) => void;
  onAddComment: (caseId: string, text: string) => void;
  onCopyText: (label: string, text: string) => void;
  onShare: (legalCase: LegalCase) => void;
}

export function CaseViewerModal({
  legalCase,
  comments,
  isSaved,
  isLiked,
  likedCommentIds,
  onClose,
  onToggleSave,
  onToggleLike,
  onToggleCommentLike,
  onAddComment,
  onCopyText,
  onShare,
}: CaseViewerModalProps) {
  const [draftNote, setDraftNote] = useState('');
  const [activeTab, setActiveTab] = useState<'brief' | 'application'>('brief');
  const [copiedCitation, setCopiedCitation] = useState(false);
  const [imageError, setImageError] = useState(false);

  const displayLikes = legalCase.likes + (isLiked ? 1 : 0);
  const displaySaves = legalCase.saves + (isSaved ? 1 : 0);

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [onClose]);

  const handleSubmitNote = (e: FormEvent) => {
    e.preventDefault();
    const cleaned = draftNote.trim();
    if (!cleaned) return;
    onAddComment(legalCase.id, cleaned);
    setDraftNote('');
    setActiveTab('application');
  };

  const handleCopyCitation = () => {
    onCopyText('Citation copied', `${legalCase.title} ${legalCase.citation}`);
    setCopiedCitation(true);
    window.setTimeout(() => setCopiedCitation(false), 1800);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 backdrop-blur-md lg:p-6"
      role="dialog"
      aria-modal="true"
      aria-label={legalCase.title}
      onClick={onClose}
    >
      <div
        className="relative flex h-full w-full flex-col overflow-hidden bg-[#0B0B0D] lg:h-[min(860px,90vh)] lg:max-w-[1140px] lg:flex-row lg:rounded-[28px] lg:border lg:border-white/[0.1] lg:shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* LEFT COLUMN (Desktop: Screenshot-style live portrait card | Mobile: Hidden in favour of integrated header+scroll view below) */}
        <div className="relative hidden lg:flex lg:w-[43%] lg:shrink-0 flex-col justify-between overflow-hidden bg-[#050505] border-r border-white/[0.08]">
          {!imageError ? (
            <img
              src={legalCase.image}
              alt={legalCase.imageAlt}
              referrerPolicy="no-referrer"
              onError={() => setImageError(true)}
              className="absolute inset-0 h-full w-full object-cover object-center"
            />
          ) : (
            <div className="absolute inset-0 flex items-center justify-center bg-gradient-to-br from-[#1f160e] via-[#0e0e11] to-[#050505]">
              <Scale className="h-14 w-14 text-[#FF8A00]/60" aria-hidden="true" />
            </div>
          )}

          <div className="fc-modal-scrim absolute inset-0 pointer-events-none" />

          {/* Top Bar inside Portrait Card (mirrors screenshot) */}
          <div className="relative z-10 flex items-center justify-between gap-3 p-5">
            <div className="flex items-center gap-3 min-w-0">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#151518]/85 border border-white/20 text-xs font-bold text-white backdrop-blur-md">
                {legalCase.courtCode}
              </div>
              <div className="min-w-0">
                <p className="truncate text-[14px] font-semibold text-white">
                  {legalCase.courtHandle}
                </p>
                <div className="flex items-center gap-2 text-[12px] text-[#D4D4D8] tabular-nums">
                  <span className="inline-flex items-center gap-1">
                    <Eye className="h-3.5 w-3.5 text-[#FFB02E]" aria-hidden="true" />
                    {formatCount(legalCase.views)}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>{legalCase.year}</span>
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={() => onToggleSave(legalCase.id)}
              aria-pressed={isSaved}
              className={`rounded-full px-5 py-2 text-xs font-bold whitespace-nowrap transition-all min-h-[38px] ${
                isSaved
                  ? 'bg-[#17171B]/90 text-[#FFB02E] border border-[#FF8A00]/60 backdrop-blur-md'
                  : 'fc-btn-gradient'
              }`}
            >
              {isSaved ? 'Saved' : 'Save'}
            </button>
          </div>

          {/* Lower Overlaid Student Discussion Stream (mirrors reference screenshot comment stack) */}
          <div className="relative z-10 flex flex-col gap-3 px-5 pb-3 pt-10 max-h-[54%] overflow-y-auto fc-scroll">
            <p className="text-[11px] font-semibold tracking-wider uppercase text-white/55">
              Student notes · {comments.length}
            </p>
            {comments.map((comment) => {
              const noteLiked = likedCommentIds.has(comment.id);
              return (
                <div key={comment.id} className="flex items-start gap-3 group">
                  <span
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[11px] font-bold text-white ring-1 ring-white/20"
                    style={{ backgroundColor: comment.avatarBg }}
                    aria-hidden="true"
                  >
                    {comment.avatarInitials}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <p className="truncate text-[13px] font-semibold text-white">
                        {comment.author}
                      </p>
                      <span className="text-[11px] text-white/45 whitespace-nowrap">
                        {comment.timestamp}
                      </span>
                    </div>
                    <p className="mt-0.5 text-[12.5px] leading-snug text-[#D4D4D8]">
                      {comment.text}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onToggleCommentLike(comment.id)}
                    aria-label={noteLiked ? 'Unlike note' : 'Like note'}
                    className={`mt-1 flex items-center gap-1 text-[11px] tabular-nums transition-colors ${
                      noteLiked ? 'text-[#FF8A00]' : 'text-white/45 hover:text-white'
                    }`}
                  >
                    <Heart className={`h-3.5 w-3.5 ${noteLiked ? 'fill-[#FF8A00]' : ''}`} aria-hidden="true" />
                    {comment.likes + (noteLiked ? 1 : 0)}
                  </button>
                </div>
              );
            })}
          </div>

          {/* Bottom Docked Input + Quick Actions (mirrors screenshot) */}
          <form
            onSubmit={handleSubmitNote}
            className="relative z-10 flex items-center gap-2.5 p-4 pt-3 border-t border-white/[0.08] bg-[#101012]/90 backdrop-blur-md"
          >
            <div className="flex flex-1 items-center rounded-full bg-[#19191E] border border-white/[0.08] pl-4 pr-1.5 py-1.5 focus-within:border-[#FF8A00]/60 transition-colors">
              <input
                type="text"
                value={draftNote}
                onChange={(e) => setDraftNote(e.target.value)}
                placeholder="Add a case note..."
                aria-label="Add a case note"
                className="w-full bg-transparent text-[13px] text-white placeholder:text-[#777780] focus:outline-none"
              />
              <button
                type="submit"
                disabled={!draftNote.trim()}
                aria-label="Post note"
                className="fc-btn-gradient flex h-9 w-9 shrink-0 items-center justify-center rounded-full disabled:opacity-40"
              >
                <Send className="h-4 w-4 text-white" aria-hidden="true" />
              </button>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => onToggleLike(legalCase.id)}
                aria-label={isLiked ? 'Unlike case' : 'Like case'}
                className="flex flex-col items-center justify-center min-w-[42px] py-1 text-[10px] text-[#D4D4D8] hover:text-white tabular-nums"
              >
                <Heart
                  className={`h-5 w-5 ${isLiked ? 'text-[#FF8A00] fill-[#FF8A00]' : ''}`}
                  aria-hidden="true"
                />
                <span className="mt-0.5">{formatCount(displayLikes)}</span>
              </button>

              <button
                type="button"
                onClick={() => onShare(legalCase)}
                aria-label={`Share ${legalCase.title}`}
                className="flex flex-col items-center justify-center min-w-[42px] py-1 text-[10px] text-[#D4D4D8] hover:text-white tabular-nums"
              >
                <Share2 className="h-5 w-5" aria-hidden="true" />
                <span className="mt-0.5">{formatCount(legalCase.shares)}</span>
              </button>
            </div>
          </form>
        </div>

        {/* RIGHT COLUMN (Desktop: Full Legal Brief Reader | Mobile: Full-bleed screenshot experience with sticky top bar, photo header, tab switch & bottom comment bar) */}
        <div className="flex flex-1 flex-col min-h-0 overflow-hidden bg-[#0B0B0D]">
          {/* Sticky Compact Top Header */}
          <div className="sticky top-0 z-20 flex items-center justify-between gap-3 px-4 py-3 lg:px-7 lg:py-4 border-b border-white/[0.08] bg-[#080809]/95 backdrop-blur-md">
            <div className="flex items-center gap-2.5 min-w-0 lg:hidden">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#151518] border border-white/15 text-[11px] font-bold text-white">
                {legalCase.courtCode}
              </div>
              <div className="min-w-0">
                <p className="truncate text-[13px] font-semibold text-white">
                  {legalCase.courtHandle}
                </p>
                <p className="text-[11px] text-[#A1A1AA] tabular-nums">
                  {formatCount(legalCase.views)} views · {legalCase.year}
                </p>
              </div>
            </div>

            <div className="hidden lg:flex items-center gap-2 text-[12px] text-[#A1A1AA]">
              <span className="text-[#FFB02E] font-medium">{legalCase.subject}</span>
              <span aria-hidden="true">·</span>
              <span>{legalCase.jurisdiction}</span>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => onToggleSave(legalCase.id)}
                aria-pressed={isSaved}
                className={`lg:hidden rounded-full px-4 py-1.5 text-xs font-bold whitespace-nowrap min-h-[36px] ${
                  isSaved
                    ? 'bg-[#17171B] text-[#FFB02E] border border-[#FF8A00]/60'
                    : 'fc-btn-gradient'
                }`}
              >
                {isSaved ? 'Saved' : 'Save'}
              </button>

              <button
                type="button"
                onClick={handleCopyCitation}
                className="hidden sm:inline-flex items-center gap-1.5 rounded-full bg-[#151518] border border-white/[0.1] px-3.5 py-2 text-xs font-medium text-[#E7E7E7] hover:border-[#FF8A00]/50 hover:text-white transition-colors whitespace-nowrap min-h-[36px]"
              >
                {copiedCitation ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-[#22C55E]" aria-hidden="true" />
                    Copied
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5 text-[#FFB02E]" aria-hidden="true" />
                    Copy citation
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={onClose}
                aria-label="Close case view"
                className="flex h-10 w-10 items-center justify-center rounded-full bg-[#17171B] border border-white/[0.1] text-white hover:bg-[#222228] transition-colors"
              >
                <X className="h-4.5 w-4.5" aria-hidden="true" />
              </button>
            </div>
          </div>

          {/* Scrollable Brief Content */}
          <div className="flex-1 overflow-y-auto fc-scroll">
            {/* Mobile Hero Case Photograph with Scrim Fade */}
            <div className="relative h-64 w-full overflow-hidden lg:hidden">
              {!imageError ? (
                <img
                  src={legalCase.image}
                  alt={legalCase.imageAlt}
                  referrerPolicy="no-referrer"
                  onError={() => setImageError(true)}
                  className="h-full w-full object-cover object-center"
                />
              ) : (
                <div className="flex h-full w-full items-center justify-center bg-[#151518]">
                  <Scale className="h-12 w-12 text-[#FF8A00]/60" aria-hidden="true" />
                </div>
              )}
              <div className="fc-modal-scrim absolute inset-0" />
              <div className="absolute bottom-4 left-4 right-4">
                <p className="text-[11px] font-medium text-[#FFB02E] tabular-nums">
                  {legalCase.subject} · {legalCase.citation}
                </p>
                <h2 className="mt-1 text-[24px] font-bold leading-tight text-white [text-wrap:balance]">
                  {legalCase.title}
                </h2>
              </div>
            </div>

            <div className="px-4 py-5 lg:px-8 lg:py-7">
              {(legalCase.pdfUrl || legalCase.officialUrl) && (
                <div className="mb-5 flex flex-wrap gap-2" aria-label="Judgment links">
                  {legalCase.pdfUrl && (
                    <a
                      href={legalCase.pdfUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex min-h-[38px] items-center rounded-full bg-[#FF8A00] px-4 py-2 text-[12px] font-bold text-[#111114] hover:bg-[#FFB02E]"
                    >
                      Read the judgment PDF ↗
                    </a>
                  )}
                  {legalCase.officialUrl && (
                    <a
                      href={legalCase.officialUrl}
                      target="_blank"
                      rel="noopener noreferrer nofollow"
                      className="inline-flex min-h-[38px] items-center rounded-full border border-white/15 px-4 py-2 text-[12px] font-semibold text-[#E7E7E7] hover:border-[#FF8A00]/60"
                    >
                      Official judgment ↗
                    </a>
                  )}
                </div>
              )}
              {/* Desktop Title Header */}
              <div className="hidden lg:block pb-5 border-b border-white/[0.08]">
                <h2
                  className="text-[30px] font-bold leading-tight tracking-tight text-white [text-wrap:balance]"
                >
                  {legalCase.title}
                </h2>
                <p className="mt-2 text-[14px] text-[#FFB02E] font-medium tabular-nums">
                  {legalCase.citation}
                  <span className="mx-2 text-white/30" aria-hidden="true">·</span>
                  <span className="text-[#D4D4D8] font-normal">{legalCase.court} ({legalCase.year})</span>
                </p>
                <p className="mt-1.5 text-[13px] text-[#A1A1AA]">
                  Coram: {legalCase.judges}
                </p>

                {/* Desktop Tab Switcher: Brief vs Application */}
                <div className="mt-5 inline-grid grid-cols-2 gap-1 rounded-xl bg-[#151518] p-1 border border-white/[0.07]">
                  <button
                    type="button"
                    onClick={() => setActiveTab('brief')}
                    className={`min-h-[38px] rounded-lg px-5 text-[13px] font-semibold transition-colors whitespace-nowrap ${
                      activeTab === 'brief'
                        ? 'bg-[#25252B] text-white'
                        : 'text-[#A1A1AA] hover:text-white'
                    }`}
                  >
                    Case brief
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('application')}
                    className={`min-h-[38px] rounded-lg px-5 text-[13px] font-semibold transition-colors whitespace-nowrap ${
                      activeTab === 'application'
                        ? 'bg-[#25252B] text-white'
                        : 'text-[#A1A1AA] hover:text-white'
                    }`}
                  >
                    Application
                  </button>
                </div>
              </div>

              {/* Mobile Court Metadata */}
              <div className="lg:hidden pb-4 border-b border-white/[0.08]">
                <p className="text-[13px] text-[#D4D4D8]">{legalCase.court} · {legalCase.jurisdiction}</p>
                <p className="mt-1 text-[12px] text-[#A1A1AA]">Coram: {legalCase.judges}</p>

                {/* Mobile Tab Switcher: Brief vs Application */}
                <div className="mt-4 grid grid-cols-2 gap-1 rounded-xl bg-[#151518] p-1 border border-white/[0.07]">
                  <button
                    type="button"
                    onClick={() => setActiveTab('brief')}
                    className={`min-h-[40px] rounded-lg text-[13px] font-semibold transition-colors ${
                      activeTab === 'brief'
                        ? 'bg-[#25252B] text-white'
                        : 'text-[#A1A1AA] hover:text-white'
                    }`}
                  >
                    Case brief
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('application')}
                    className={`min-h-[40px] rounded-lg text-[13px] font-semibold transition-colors ${
                      activeTab === 'application'
                        ? 'bg-[#25252B] text-white'
                        : 'text-[#A1A1AA] hover:text-white'
                    }`}
                  >
                    Application
                  </button>
                </div>
              </div>

              {/* Case Brief Sections */}
              <div className={`${activeTab === 'brief' ? 'block' : 'hidden'} space-y-6 pt-5 lg:pt-6 pb-8`}>
                {/* Ratio Decidendi Callout */}
                <section className="rounded-2xl bg-[#121215] border border-white/[0.09] p-5">
                  <h3 className="text-[12px] font-semibold uppercase tracking-wider text-[#FFB02E]">
                    Ratio decidendi
                  </h3>
                  <p className="fc-legal-prose mt-3">{legalCase.ratio}</p>
                </section>

                {/* Issues for Determination */}
                <section>
                  <h3 className="text-[17px] font-semibold text-white mb-3">
                    Issues for determination
                  </h3>
                  <ol className="space-y-3 list-decimal list-inside">
                    {legalCase.issues.map((issue, idx) => (
                      <li key={idx} className="fc-legal-prose text-[#E7E7E7]">
                        {issue}
                      </li>
                    ))}
                  </ol>
                </section>

                {/* Material Facts */}
                <section>
                  <h3 className="text-[17px] font-semibold text-white mb-3">
                    Material facts
                  </h3>
                  <div className="space-y-4">
                    {legalCase.facts.map((paragraph, idx) => (
                      <p key={idx} className="fc-legal-prose">
                        {paragraph}
                      </p>
                    ))}
                  </div>
                </section>

                {/* Held / Decision */}
                <section>
                  <h3 className="text-[17px] font-semibold text-white mb-3">
                    Held
                  </h3>
                  <div className="space-y-3">
                    {legalCase.held.map((holding, idx) => (
                      <p key={idx} className="fc-legal-prose">
                        {holding}
                      </p>
                    ))}
                  </div>
                </section>

                {legalCase.obiterDicta && (
                  <section>
                    <h3 className="text-[17px] font-semibold text-white mb-3">Obiter dicta</h3>
                    <p className="fc-legal-prose whitespace-pre-wrap text-[#E7E7E7]">{legalCase.obiterDicta}</p>
                  </section>
                )}

                {legalCase.fullText && (
                  <details className="rounded-2xl border border-white/[0.08] bg-[#121215] p-4">
                    <summary className="cursor-pointer text-[15px] font-semibold text-white">Full judgment text</summary>
                    <p className="fc-legal-prose mt-3 whitespace-pre-wrap text-[#D4D4D8]">{legalCase.fullText}</p>
                  </details>
                )}

                {/* Statutes & Authorities */}
                <section className="pt-4 border-t border-white/[0.08]">
                  <h3 className="text-[14px] font-semibold text-white mb-2.5">
                    Key authorities &amp; statutes
                  </h3>
                  <div className="flex flex-col gap-1.5 text-[14px] text-[#C4C4CC]">
                    {legalCase.statutes.map((statute, idx) => (
                      <p key={idx}>{statute}</p>
                    ))}
                  </div>
                </section>

                {/* Inline Application Preview inside Brief Tab */}
                <section className="pt-5 border-t border-white/[0.08]">
                  <div className="flex items-center justify-between mb-2.5">
                    <h3 className="text-[15px] font-semibold text-white">
                      Exam &amp; real-life application
                    </h3>
                    <button
                      type="button"
                      onClick={() => setActiveTab('application')}
                      className="text-xs font-semibold text-[#FFB02E] hover:text-white transition-colors"
                    >
                      Open application
                    </button>
                  </div>
                  <p className="text-[14px] leading-relaxed text-[#A1A1AA]">
                    {legalCase.application.examFocus}
                  </p>
                </section>
              </div>

              {/* Application Tab (Exam & Real-Life Application - Mobile & Desktop) */}
              <div className={`${activeTab === 'application' ? 'block' : 'hidden'} space-y-6 pt-5 lg:pt-6 pb-8`}>
                <section className="rounded-2xl bg-[#121215] border border-white/[0.09] p-5">
                  <h3 className="text-[12px] font-semibold uppercase tracking-wider text-[#FFB02E]">
                    How it is applied in exams
                  </h3>
                  <p className="fc-legal-prose mt-3">{legalCase.application.examFocus}</p>
                </section>

                <section>
                  <h3 className="text-[17px] font-semibold text-white mb-3">
                    Real-life applications
                  </h3>
                  <div className="space-y-3">
                    {legalCase.application.realLife.map((scenario, idx) => (
                      <div
                        key={idx}
                        className="rounded-2xl bg-[#121215] border border-white/[0.08] p-4"
                      >
                        <h4 className="text-[14.5px] font-semibold text-white">
                          {scenario.title}
                        </h4>
                        <p className="fc-legal-prose mt-2 text-[15px]">
                          {scenario.description}
                        </p>
                      </div>
                    ))}
                  </div>
                </section>

                <section>
                  <h3 className="text-[17px] font-semibold text-white mb-3">
                    Step-by-step application checklist
                  </h3>
                  <ol className="space-y-3 list-decimal list-inside">
                    {legalCase.application.examSteps.map((step, idx) => (
                      <li key={idx} className="fc-legal-prose text-[#E7E7E7]">
                        {step}
                      </li>
                    ))}
                  </ol>
                </section>

                <section className="pt-4 border-t border-white/[0.08]">
                  <h3 className="text-[14px] font-semibold text-white mb-2">
                    When to distinguish or pair
                  </h3>
                  <p className="fc-legal-prose text-[15px] text-[#C4C4CC]">
                    {legalCase.application.distinguishWith}
                  </p>
                </section>

                {/* Mobile Discussion List tucked neatly below Application so posted notes remain visible */}
                <section className="pt-5 border-t border-white/[0.08] lg:hidden">
                  <h3 className="text-[15px] font-semibold text-white mb-3">
                    Student comments ({comments.length})
                  </h3>
                  <div className="space-y-3">
                    {comments.map((comment) => {
                      const noteLiked = likedCommentIds.has(comment.id);
                      return (
                        <div
                          key={comment.id}
                          className="flex items-start gap-3 rounded-2xl bg-[#121215] border border-white/[0.07] p-3.5"
                        >
                          <span
                            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[11px] font-bold text-white"
                            style={{ backgroundColor: comment.avatarBg }}
                            aria-hidden="true"
                          >
                            {comment.avatarInitials}
                          </span>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center justify-between gap-2">
                              <p className="truncate text-[13.5px] font-semibold text-white">
                                {comment.author}
                              </p>
                              <span className="text-[11px] text-[#777780] whitespace-nowrap">
                                {comment.timestamp}
                              </span>
                            </div>
                            <p className="text-[11px] text-[#A1A1AA]">{comment.role}</p>
                            <p className="mt-1.5 text-[14px] leading-relaxed text-[#E7E7E7]">
                              {comment.text}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => onToggleCommentLike(comment.id)}
                            aria-label={noteLiked ? 'Unlike note' : 'Like note'}
                            className={`flex flex-col items-center gap-0.5 min-w-[34px] pt-1 text-[11px] tabular-nums ${
                              noteLiked ? 'text-[#FF8A00]' : 'text-[#777780]'
                            }`}
                          >
                            <Heart className={`h-4 w-4 ${noteLiked ? 'fill-[#FF8A00]' : ''}`} aria-hidden="true" />
                            {comment.likes + (noteLiked ? 1 : 0)}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </section>
              </div>
            </div>
          </div>

          {/* Mobile Fixed Bottom Comment Bar (mirrors screenshot bottom input bar) */}
          <form
            onSubmit={handleSubmitNote}
            className="lg:hidden flex items-center gap-2 border-t border-white/[0.08] bg-[#0B0B0D]/95 px-3 py-2.5 backdrop-blur-md"
          >
            <div className="flex flex-1 items-center rounded-full bg-[#17171B] border border-white/[0.09] pl-4 pr-1.5 py-1.5 focus-within:border-[#FF8A00]/60">
              <input
                type="text"
                value={draftNote}
                onChange={(e) => setDraftNote(e.target.value)}
                placeholder="Add a case note..."
                aria-label="Add a case note"
                className="w-full bg-transparent text-[13.5px] text-white placeholder:text-[#777780] focus:outline-none"
              />
              <button
                type="submit"
                disabled={!draftNote.trim()}
                aria-label="Post note"
                className="fc-btn-gradient flex h-9 w-9 shrink-0 items-center justify-center rounded-full disabled:opacity-40"
              >
                <Send className="h-4 w-4 text-white" aria-hidden="true" />
              </button>
            </div>

            <button
              type="button"
              onClick={() => onToggleLike(legalCase.id)}
              aria-label={isLiked ? 'Unlike case' : 'Like case'}
              className="flex flex-col items-center justify-center min-w-[40px] text-[10px] text-[#D4D4D8] tabular-nums"
            >
              <Heart className={`h-5 w-5 ${isLiked ? 'text-[#FF8A00] fill-[#FF8A00]' : ''}`} aria-hidden="true" />
              <span>{formatCount(displayLikes)}</span>
            </button>

            <button
              type="button"
              onClick={() => onToggleSave(legalCase.id)}
              aria-label={isSaved ? 'Unsave case' : 'Save case'}
              className="flex flex-col items-center justify-center min-w-[40px] text-[10px] text-[#D4D4D8] tabular-nums"
            >
              <Bookmark className={`h-5 w-5 ${isSaved ? 'text-[#FFB02E] fill-[#FFB02E]' : ''}`} aria-hidden="true" />
              <span>{formatCount(displaySaves)}</span>
            </button>

            <button
              type="button"
              onClick={() => onShare(legalCase)}
              aria-label={`Share ${legalCase.title}`}
              className="flex flex-col items-center justify-center min-w-[40px] text-[10px] text-[#D4D4D8] tabular-nums"
            >
              <Share2 className="h-5 w-5" aria-hidden="true" />
              <span>{formatCount(legalCase.shares)}</span>
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}

import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import {
  ArrowRight,
  Check,
  Copy,
  FileUp,
  Flag,
  Flame,
  Link2,
  Mic,
  Plus,
  Settings2,
  Share2,
  Sparkles,
  Target,
  X,
  Zap,
} from "lucide-react";
import {
  LAW_COURSES,
  STARTER_TOPICS,
  type FlashcardDeck,
  type ReviewLogEntry,
  type StudyMode,
} from "../types";
import {
  exportDeckAsAnkiTsv,
  exportDeckAsCsv,
  exportDeckAsJson,
} from "../utils/exportDeck";
import { buildDeckShareUrl } from "../utils/shareDeck";
import {
  computeStreakDays,
  getDeckQueueCounts,
  getFlaggedCardsCount,
  getTodayStats,
  getWeakCardsCount,
} from "../utils/spacedRepetition";
import { PWAInstallButton } from "./PWAInstallButton";

interface DecksViewProps {
  decks: FlashcardDeck[];
  reviewLogs: ReviewLogEntry[];
  dailyGoal: number;
  onChangeDailyGoal: (goal: number) => void;
  onStudyDeck: (deckId: string, startVoice?: boolean, mode?: StudyMode) => void;
  onCreateDeck: (title: string, course: string) => void;
  onUpdateDeckOptions: (deckId: string, title: string, newPerDay: number) => void;
  onResetDeckProgress: (deckId: string) => void;
  onDeleteDeck: (deckId: string) => void;
  onImportFile: (rawText: string, fileName: string) => string | null;
  onImportShareCode: (rawCode: string) => string | null;
  onOpenAiWithStarter: (starter: (typeof STARTER_TOPICS)[number]) => void;
  onOpenAiEmpty: () => void;
}

export function DecksView({
  decks,
  reviewLogs,
  dailyGoal,
  onChangeDailyGoal,
  onStudyDeck,
  onCreateDeck,
  onUpdateDeckOptions,
  onResetDeckProgress,
  onDeleteDeck,
  onImportFile,
  onImportShareCode,
  onOpenAiWithStarter,
  onOpenAiEmpty,
}: DecksViewProps) {
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [importError, setImportError] = useState<string | null>(null);

  const [createOpen, setCreateOpen] = useState(false);
  const [newTitle, setNewTitle] = useState("");
  const [newCourse, setNewCourse] = useState<string>(LAW_COURSES[0]);

  const [optionsDeck, setOptionsDeck] = useState<FlashcardDeck | null>(null);
  const [optTitle, setOptTitle] = useState("");
  const [optNewPerDay, setOptNewPerDay] = useState(20);

  const [goalEditing, setGoalEditing] = useState(false);
  const [goalDraft, setGoalDraft] = useState(dailyGoal);

  const [shareDeck, setShareDeck] = useState<FlashcardDeck | null>(null);
  const [shareUrl, setShareUrl] = useState("");
  const [copiedShare, setCopiedShare] = useState(false);

  const [importLinkOpen, setImportLinkOpen] = useState(false);
  const [importLinkText, setImportLinkText] = useState("");

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const menuContainerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!openMenuId) return;
    const onDocClick = (e: MouseEvent) => {
      if (
        menuContainerRef.current &&
        !menuContainerRef.current.contains(e.target as Node)
      ) {
        setOpenMenuId(null);
      }
    };
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, [openMenuId]);

  const today = getTodayStats(reviewLogs);
  const streak = computeStreakDays(reviewLogs);
  const goalProgress = Math.min(100, Math.round((today.count / Math.max(1, dailyGoal)) * 100));
  const goalComplete = today.count >= dailyGoal;

  const totals = decks.reduce(
    (acc, deck) => {
      const q = getDeckQueueCounts(deck);
      return {
        newCount: acc.newCount + q.newCount,
        learningCount: acc.learningCount + q.learningCount,
        dueCount: acc.dueCount + q.dueCount,
      };
    },
    { newCount: 0, learningCount: 0, dueCount: 0 }
  );

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    setImportError(null);
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const text = typeof reader.result === "string" ? reader.result : "";
      const err = onImportFile(text, file.name);
      if (err) setImportError(err);
    };
    reader.onerror = () => setImportError("Could not read that file.");
    reader.readAsText(file);
    e.target.value = "";
  };

  const handleCreateSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim()) return;
    onCreateDeck(newTitle.trim(), newCourse);
    setNewTitle("");
    setCreateOpen(false);
  };

  const handleOptionsSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!optionsDeck || !optTitle.trim()) return;
    onUpdateDeckOptions(
      optionsDeck.id,
      optTitle.trim(),
      Math.max(1, Math.min(999, Number(optNewPerDay) || 20))
    );
    setOptionsDeck(null);
  };

  const openShareModal = (deck: FlashcardDeck) => {
    setShareDeck(deck);
    setShareUrl(buildDeckShareUrl(deck));
    setCopiedShare(false);
  };

  const handleCopyShareUrl = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopiedShare(true);
      window.setTimeout(() => setCopiedShare(false), 2200);
    } catch {
      // Fallback handled by selectable input
    }
  };

  const handleImportLinkSubmit = (e: FormEvent) => {
    e.preventDefault();
    setImportError(null);
    const err = onImportShareCode(importLinkText);
    if (err) {
      setImportError(err);
      return;
    }
    setImportLinkText("");
    setImportLinkOpen(false);
  };

  return (
    <div className="max-w-[920px] mx-auto px-4 sm:px-6 pt-6 pb-24 md:pb-12">
      {/* Daily Goal Bar */}
      <div className="mb-4 bg-[#0F0F12] border border-white/[0.09] rounded-xl px-4 py-3 flex flex-col sm:flex-row sm:items-center gap-3">
        <div className="flex items-center justify-between sm:justify-start gap-2.5 shrink-0">
          <span className="inline-flex items-center gap-1.5 text-[12.5px] font-semibold text-[#F4F4F5]">
            <Target className={`w-4 h-4 ${goalComplete ? "text-[#4ADE80]" : "text-[#FF8A00]"}`} />
            <span className="font-legal-mono">
              {today.count} / {dailyGoal}
            </span>
            <span className="text-[#A1A1AA] font-normal">cards today</span>
          </span>
          {streak > 0 && (
            <span className="inline-flex items-center gap-1 text-[11.5px] font-semibold text-[#FFB02E] font-legal-mono">
              <Flame className="w-3.5 h-3.5 text-[#FF8A00]" />
              {streak}d
            </span>
          )}
        </div>

        <div className="flex-1 h-2 rounded-full bg-[#1C1C22] overflow-hidden">
          <div
            className={`h-full rounded-full transition-all duration-300 ${
              goalComplete
                ? "bg-[#22C55E]"
                : "bg-gradient-to-r from-[#FF9D00] to-[#F15A00]"
            }`}
            style={{ width: `${goalProgress}%` }}
          />
        </div>

        <div className="flex items-center justify-end gap-2 shrink-0">
          {goalEditing ? (
            <form
              className="inline-flex items-center gap-1.5"
              onSubmit={(e) => {
                e.preventDefault();
                onChangeDailyGoal(Math.max(5, Math.min(200, Number(goalDraft) || 20)));
                setGoalEditing(false);
              }}
            >
              <input
                type="number"
                min={5}
                max={200}
                value={goalDraft}
                onChange={(e) => setGoalDraft(Number(e.target.value))}
                className="w-16 h-7 px-2 rounded-md bg-[#09090B] border border-white/[0.14] text-[12px] font-legal-mono text-[#F4F4F5]"
                aria-label="Daily card goal"
              />
              <button
                type="submit"
                className="h-7 px-2.5 rounded-md bg-[#FF8A00] text-[#0B0B0D] text-[11.5px] font-bold cursor-pointer"
              >
                Save
              </button>
            </form>
          ) : (
            <button
              type="button"
              onClick={() => {
                setGoalDraft(dailyGoal);
                setGoalEditing(true);
              }}
              className="text-[11.5px] font-semibold text-[#A1A1AA] hover:text-[#FFB02E] cursor-pointer"
            >
              {goalComplete ? "Goal reached" : "Edit goal"}
            </button>
          )}
        </div>
      </div>

      {/* Compact Anki Header Table */}
      <div className="bg-[#0F0F12] border border-white/[0.09] rounded-xl overflow-visible">
        <div className="grid grid-cols-[1fr_46px_46px_46px_74px] sm:grid-cols-[1fr_66px_66px_66px_88px] items-center px-4 sm:px-5 h-10 border-b border-white/[0.09] text-[12px] font-semibold text-[#A1A1AA]">
          <span>Deck</span>
          <span className="text-right">New</span>
          <span className="text-right">Learn</span>
          <span className="text-right">Due</span>
          <span className="sr-only">Actions</span>
        </div>

        {decks.length === 0 ? (
          <div className="px-5 py-10 text-center">
            <p className="text-[14.5px] font-medium text-[#E4E4E7]">
              No decks yet
            </p>
            <p className="mt-1 text-[13px] text-[#71717A]">
              Generate a deck with AI, create a blank deck, or import a shared link / Anki file.
            </p>
            <div className="mt-5 flex flex-wrap justify-center gap-2.5">
              <button
                type="button"
                onClick={onOpenAiEmpty}
                className="fc-primary-btn h-9 px-4 text-[13px] inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>Generate with AI</span>
              </button>
              <button
                type="button"
                onClick={() => setCreateOpen(true)}
                className="fc-anki-btn h-9 px-4 text-[13px] inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Create Deck</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="divide-y divide-white/[0.06]" ref={menuContainerRef}>
            {decks.map((deck) => {
              const q = getDeckQueueCounts(deck);
              const weakCount = getWeakCardsCount(deck);
              const flaggedCount = getFlaggedCardsCount(deck);
              const isMenuOpen = openMenuId === deck.id;
              return (
                <div
                  key={deck.id}
                  className="relative grid grid-cols-[1fr_46px_46px_46px_74px] sm:grid-cols-[1fr_66px_66px_66px_88px] items-center px-4 sm:px-5 min-h-[56px] hover:bg-[#17171B] transition-colors"
                >
                  <button
                    type="button"
                    onClick={() => onStudyDeck(deck.id, true, "due")}
                    className="py-2.5 pr-3 text-left min-w-0 cursor-pointer"
                  >
                    <p className="text-[14.5px] font-semibold text-[#F4F4F5] truncate">
                      {deck.title}
                    </p>
                    <p className="text-[11.5px] text-[#71717A] truncate mt-0.5">
                      {deck.course} · {deck.cards.length} cards
                      {weakCount > 0 ? ` · ${weakCount} weak` : ""}
                      {flaggedCount > 0 ? ` · ${flaggedCount} flagged` : ""}
                    </p>
                  </button>

                  <span
                    className={`text-right font-legal-mono text-[14px] font-semibold ${
                      q.newCount > 0 ? "text-[#60A5FA]" : "text-[#3F3F46]"
                    }`}
                  >
                    {q.newCount}
                  </span>
                  <span
                    className={`text-right font-legal-mono text-[14px] font-semibold ${
                      q.learningCount > 0 ? "text-[#F87171]" : "text-[#3F3F46]"
                    }`}
                  >
                    {q.learningCount}
                  </span>
                  <span
                    className={`text-right font-legal-mono text-[14px] font-semibold ${
                      q.dueCount > 0 ? "text-[#4ADE80]" : "text-[#3F3F46]"
                    }`}
                  >
                    {q.dueCount}
                  </span>

                  <div className="flex items-center justify-end gap-1">
                    <button
                      type="button"
                      title="Start voice tutor & read aloud"
                      aria-label={`Start voice mode for ${deck.title}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        onStudyDeck(deck.id, true, "due");
                      }}
                      className="w-8 h-8 rounded-full flex items-center justify-center text-[#FF8A00] bg-[#FF8A00]/12 border border-[#FF8A00]/30 hover:bg-[#FF8A00]/22 cursor-pointer"
                    >
                      <Mic className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      aria-label={`Options for ${deck.title}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        setOpenMenuId(isMenuOpen ? null : deck.id);
                      }}
                      className="w-8 h-8 rounded-md flex items-center justify-center text-[#71717A] hover:text-[#F4F4F5] hover:bg-white/[0.08] cursor-pointer"
                    >
                      <Settings2 className="w-4 h-4" />
                    </button>
                  </div>

                  {isMenuOpen && (
                    <div className="absolute right-4 top-[48px] w-56 bg-[#16161A] border border-white/[0.14] rounded-xl py-1 shadow-2xl z-30 text-[13px]">
                      <button
                        type="button"
                        onClick={() => {
                          setOpenMenuId(null);
                          onStudyDeck(deck.id, true, "due");
                        }}
                        className="w-full px-3.5 py-2 text-left text-[#F4F4F5] hover:bg-white/[0.07] cursor-pointer"
                      >
                        Study Due (Voice On)
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setOpenMenuId(null);
                          onStudyDeck(deck.id, false, "cram");
                        }}
                        className="w-full px-3.5 py-2 text-left text-[#FFB02E] hover:bg-white/[0.07] flex items-center gap-2 cursor-pointer"
                      >
                        <Zap className="w-3.5 h-3.5" />
                        <span>Cram All (No Schedule)</span>
                      </button>
                      {weakCount > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            setOpenMenuId(null);
                            onStudyDeck(deck.id, false, "weak");
                          }}
                          className="w-full px-3.5 py-2 text-left text-[#F87171] hover:bg-white/[0.07] cursor-pointer"
                        >
                          Practice Weak Cards ({weakCount})
                        </button>
                      )}
                      {flaggedCount > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            setOpenMenuId(null);
                            onStudyDeck(deck.id, false, "flagged");
                          }}
                          className="w-full px-3.5 py-2 text-left text-[#E4E4E7] hover:bg-white/[0.07] flex items-center gap-2 cursor-pointer"
                        >
                          <Flag className="w-3.5 h-3.5 text-[#FF8A00]" />
                          <span>Study Flagged ({flaggedCount})</span>
                        </button>
                      )}
                      <div className="my-1 border-t border-white/[0.08]" />
                      <button
                        type="button"
                        onClick={() => {
                          setOpenMenuId(null);
                          openShareModal(deck);
                        }}
                        className="w-full px-3.5 py-2 text-left text-[#E4E4E7] hover:bg-white/[0.07] flex items-center gap-2 cursor-pointer"
                      >
                        <Share2 className="w-3.5 h-3.5 text-[#FF8A00]" />
                        <span>Share Deck Link</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setOpenMenuId(null);
                          setOptTitle(deck.title);
                          setOptNewPerDay(deck.newPerDay || 20);
                          setOptionsDeck(deck);
                        }}
                        className="w-full px-3.5 py-2 text-left text-[#F4F4F5] hover:bg-white/[0.07] cursor-pointer"
                      >
                        Options / Rename
                      </button>
                      <div className="my-1 border-t border-white/[0.08]" />
                      <button
                        type="button"
                        onClick={() => {
                          exportDeckAsAnkiTsv(deck);
                          setOpenMenuId(null);
                        }}
                        className="w-full px-3.5 py-2 text-left text-[#E4E4E7] hover:bg-white/[0.07] cursor-pointer"
                      >
                        Export Anki (.txt)
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          exportDeckAsCsv(deck);
                          setOpenMenuId(null);
                        }}
                        className="w-full px-3.5 py-2 text-left text-[#E4E4E7] hover:bg-white/[0.07] cursor-pointer"
                      >
                        Export CSV
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          exportDeckAsJson(deck);
                          setOpenMenuId(null);
                        }}
                        className="w-full px-3.5 py-2 text-left text-[#E4E4E7] hover:bg-white/[0.07] cursor-pointer"
                      >
                        Export Backup (.json)
                      </button>
                      <div className="my-1 border-t border-white/[0.08]" />
                      <button
                        type="button"
                        onClick={() => {
                          onResetDeckProgress(deck.id);
                          setOpenMenuId(null);
                        }}
                        className="w-full px-3.5 py-2 text-left text-[#FBBF24] hover:bg-white/[0.07] cursor-pointer"
                      >
                        Reset Progress
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setOpenMenuId(null);
                          setConfirmDeleteId(deck.id);
                        }}
                        className="w-full px-3.5 py-2 text-left text-[#F87171] hover:bg-white/[0.07] cursor-pointer"
                      >
                        Delete Deck
                      </button>
                    </div>
                  )}
                </div>
              );
            })}

            {decks.length > 1 && (
              <div className="grid grid-cols-[1fr_46px_46px_46px_74px] sm:grid-cols-[1fr_66px_66px_66px_88px] items-center px-4 sm:px-5 h-10 bg-[#0B0B0D] text-[12px] font-semibold">
                <span className="text-[#71717A]">Total across {decks.length} decks</span>
                <span className="text-right font-legal-mono text-[#60A5FA]">
                  {totals.newCount}
                </span>
                <span className="text-right font-legal-mono text-[#F87171]">
                  {totals.learningCount}
                </span>
                <span className="text-right font-legal-mono text-[#4ADE80]">
                  {totals.dueCount}
                </span>
                <span />
              </div>
            )}
          </div>
        )}
      </div>

      {/* Real daily study summary line */}
      <p className="mt-4 text-center text-[13px] text-[#A1A1AA] font-legal-mono">
        Studied{" "}
        <span className="text-[#F4F4F5] font-semibold">
          {today.count} {today.count === 1 ? "card" : "cards"}
        </span>{" "}
        in{" "}
        <span className="text-[#F4F4F5] font-semibold">
          {today.minutes < 1 && today.count > 0
            ? "< 1 min"
            : `${today.minutes.toFixed(today.minutes >= 10 ? 0 : 1)} min`}
        </span>{" "}
        today
      </p>

      {/* Bottom slim utility buttons */}
      <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
        <input
          ref={fileInputRef}
          type="file"
          accept=".json,.txt,.tsv"
          onChange={handleFileChange}
          className="sr-only"
        />
        <button
          type="button"
          onClick={() => setCreateOpen(true)}
          className="fc-anki-btn h-9 px-4 text-[13px] inline-flex items-center gap-1.5 cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>Create Deck</span>
        </button>
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          className="fc-anki-btn h-9 px-4 text-[13px] inline-flex items-center gap-1.5 cursor-pointer"
        >
          <FileUp className="w-3.5 h-3.5" />
          <span>Import File</span>
        </button>
        <button
          type="button"
          onClick={() => {
            setImportError(null);
            setImportLinkOpen(true);
          }}
          className="fc-anki-btn h-9 px-4 text-[13px] inline-flex items-center gap-1.5 cursor-pointer"
        >
          <Link2 className="w-3.5 h-3.5" />
          <span>Import Link</span>
        </button>
        <button
          type="button"
          onClick={onOpenAiEmpty}
          className="fc-anki-btn h-9 px-4 text-[13px] border-[#FF8A00]/35 text-[#FFB02E] inline-flex items-center gap-1.5 cursor-pointer"
        >
          <Sparkles className="w-3.5 h-3.5" />
          <span>AI Generate Deck</span>
        </button>
        <div className="sm:hidden">
          <PWAInstallButton />
        </div>
      </div>

      {importError && (
        <p role="alert" className="mt-3 text-center text-[12.5px] text-[#FCA5A5]">
          {importError}
        </p>
      )}

      {/* Compact Quick-Generate Syllabus Rows */}
      <div className="mt-9">
        <p className="text-[11.5px] font-semibold text-[#71717A] mb-2.5 px-1">
          Quick-generate syllabus decks
        </p>
        <div className="bg-[#0F0F12] border border-white/[0.08] rounded-xl divide-y divide-white/[0.06]">
          {STARTER_TOPICS.map((starter) => (
            <button
              key={starter.title}
              type="button"
              onClick={() => onOpenAiWithStarter(starter)}
              className="w-full px-4 py-3 text-left flex items-center justify-between gap-3 hover:bg-[#17171B] transition-colors cursor-pointer group"
            >
              <div className="min-w-0">
                <span className="text-[13.5px] font-medium text-[#E4E4E7] group-hover:text-[#FF8A00] transition-colors">
                  {starter.title}
                </span>
                <span className="block sm:inline sm:ml-2.5 text-[11.5px] text-[#71717A]">
                  {starter.course} · {starter.focusFormat}
                </span>
              </div>
              <ArrowRight className="w-3.5 h-3.5 text-[#52525B] group-hover:text-[#FF8A00] shrink-0" />
            </button>
          ))}
        </div>
      </div>

      {/* Share Deck Modal */}
      {shareDeck && (
        <div
          className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md bg-[#121215] border border-white/[0.14] rounded-xl p-5 flex flex-col gap-4">
            <div className="flex items-center justify-between">
              <h2 className="text-[15px] font-bold text-[#F4F4F5]">
                Share “{shareDeck.title}”
              </h2>
              <button
                type="button"
                aria-label="Close"
                onClick={() => setShareDeck(null)}
                className="w-7 h-7 flex items-center justify-center text-[#71717A] hover:text-[#F4F4F5] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-[13px] text-[#A1A1AA]">
              Anyone with this link can import all {shareDeck.cards.length} cards straight into Fire Counsel Flashcards.
            </p>
            <div className="flex items-center gap-2">
              <input
                type="text"
                readOnly
                value={shareUrl}
                onFocus={(e) => e.currentTarget.select()}
                className="flex-1 h-10 px-3 rounded-lg bg-[#09090B] border border-white/[0.12] text-[12px] font-legal-mono text-[#E4E4E7]"
              />
              <button
                type="button"
                onClick={() => void handleCopyShareUrl()}
                className="fc-primary-btn h-10 px-3.5 text-[12.5px] inline-flex items-center gap-1.5 cursor-pointer shrink-0"
              >
                {copiedShare ? (
                  <>
                    <Check className="w-3.5 h-3.5" />
                    <span>Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>Copy</span>
                  </>
                )}
              </button>
            </div>
            <div className="flex items-center justify-between text-[12px] text-[#71717A]">
              <span>Or export a portable backup file</span>
              <button
                type="button"
                onClick={() => exportDeckAsJson(shareDeck)}
                className="text-[#FFB02E] font-semibold hover:underline cursor-pointer"
              >
                Download .json
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Import Share Link Modal */}
      {importLinkOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleImportLinkSubmit}
            className="w-full max-w-md bg-[#121215] border border-white/[0.14] rounded-xl p-5 flex flex-col gap-4"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-[15px] font-bold text-[#F4F4F5]">
                Import Shared Deck Link
              </h2>
              <button
                type="button"
                aria-label="Close"
                onClick={() => setImportLinkOpen(false)}
                className="w-7 h-7 flex items-center justify-center text-[#71717A] hover:text-[#F4F4F5] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <textarea
              required
              rows={3}
              autoFocus
              value={importLinkText}
              onChange={(e) => setImportLinkText(e.target.value)}
              placeholder="Paste a Fire Counsel share link (#import=...) or code"
              className="w-full p-3 rounded-lg bg-[#09090B] border border-white/[0.12] text-[12.5px] font-legal-mono text-[#F4F4F5] focus:border-[#FF8A00]"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setImportLinkOpen(false)}
                className="fc-anki-btn h-9 px-4 text-[13px] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="fc-primary-btn h-9 px-4 text-[13px] cursor-pointer"
              >
                Import Deck
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Create Deck Modal */}
      {createOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleCreateSubmit}
            className="w-full max-w-sm bg-[#121215] border border-white/[0.14] rounded-xl p-5 flex flex-col gap-4"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-[15px] font-bold text-[#F4F4F5]">Create Deck</h2>
              <button
                type="button"
                aria-label="Close"
                onClick={() => setCreateOpen(false)}
                className="w-7 h-7 flex items-center justify-center text-[#71717A] hover:text-[#F4F4F5] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div>
              <label htmlFor="new-deck-title" className="block text-[12px] text-[#A1A1AA] mb-1">
                Deck name
              </label>
              <input
                id="new-deck-title"
                required
                autoFocus
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder="e.g., Evidence Act — Admissions"
                className="w-full h-10 px-3 rounded-lg bg-[#09090B] border border-white/[0.12] text-[14px] text-[#F4F4F5] focus:border-[#FF8A00]"
              />
            </div>
            <div>
              <label htmlFor="new-deck-course" className="block text-[12px] text-[#A1A1AA] mb-1">
                Course
              </label>
              <select
                id="new-deck-course"
                value={newCourse}
                onChange={(e) => setNewCourse(e.target.value)}
                className="w-full h-10 px-3 rounded-lg bg-[#09090B] border border-white/[0.12] text-[14px] text-[#F4F4F5] focus:border-[#FF8A00]"
              >
                {LAW_COURSES.map((c) => (
                  <option key={c} value={c} className="bg-[#121215]">
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="fc-anki-btn h-9 px-4 text-[13px] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="fc-primary-btn h-9 px-4 text-[13px] cursor-pointer"
              >
                Create
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Deck Options Modal */}
      {optionsDeck && (
        <div
          className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleOptionsSubmit}
            className="w-full max-w-sm bg-[#121215] border border-white/[0.14] rounded-xl p-5 flex flex-col gap-4"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-[15px] font-bold text-[#F4F4F5]">Deck Options</h2>
              <button
                type="button"
                aria-label="Close"
                onClick={() => setOptionsDeck(null)}
                className="w-7 h-7 flex items-center justify-center text-[#71717A] hover:text-[#F4F4F5] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div>
              <label htmlFor="opt-title" className="block text-[12px] text-[#A1A1AA] mb-1">
                Deck name
              </label>
              <input
                id="opt-title"
                required
                value={optTitle}
                onChange={(e) => setOptTitle(e.target.value)}
                className="w-full h-10 px-3 rounded-lg bg-[#09090B] border border-white/[0.12] text-[14px] text-[#F4F4F5] focus:border-[#FF8A00]"
              />
            </div>
            <div>
              <label htmlFor="opt-new-day" className="block text-[12px] text-[#A1A1AA] mb-1">
                New cards per session
              </label>
              <input
                id="opt-new-day"
                type="number"
                min={1}
                max={999}
                value={optNewPerDay}
                onChange={(e) => setOptNewPerDay(Number(e.target.value))}
                className="w-full h-10 px-3 rounded-lg bg-[#09090B] border border-white/[0.12] text-[14px] font-legal-mono text-[#F4F4F5] focus:border-[#FF8A00]"
              />
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setOptionsDeck(null)}
                className="fc-anki-btn h-9 px-4 text-[13px] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="fc-primary-btn h-9 px-4 text-[13px] cursor-pointer"
              >
                Save
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Confirm Delete Modal */}
      {confirmDeleteId && (
        <div
          className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-sm bg-[#121215] border border-white/[0.14] rounded-xl p-5">
            <h2 className="text-[15px] font-bold text-[#F4F4F5]">Delete this deck?</h2>
            <p className="mt-1.5 text-[13px] text-[#A1A1AA]">
              All cards and review progress in this deck will be permanently removed from this browser.
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmDeleteId(null)}
                className="fc-anki-btn h-9 px-4 text-[13px] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  onDeleteDeck(confirmDeleteId);
                  setConfirmDeleteId(null);
                }}
                className="h-9 px-4 rounded-lg bg-[#EF4444] text-white text-[13px] font-semibold cursor-pointer"
              >
                Delete
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import {
  AlertCircle,
  BookOpen,
  CheckCircle2,
  Loader2,
  Paperclip,
  Sparkles,
  Upload,
  X,
} from "lucide-react";
import {
  CARD_COUNTS,
  CARD_TYPE_LIST,
  DIFFICULTY_LEVELS,
  FOCUS_FORMATS,
  JURISDICTIONS,
  LAW_COURSES,
  type AddMode,
  type CardType,
  type FlashcardDeck,
  type GenerationMode,
} from "../types";

interface AddViewProps {
  mode: AddMode;
  onModeChange: (mode: AddMode) => void;
  decks: FlashcardDeck[];
  isGenerating: boolean;
  genError: string | null;
  onClearGenError: () => void;
  starterDraft: {
    prompt: string;
    course: string;
    focusFormat: string;
  } | null;
  onConsumeStarterDraft: () => void;
  onAddManualCard: (
    deckId: string,
    card: {
      cardType: CardType;
      front: string;
      back: string;
      authority: string;
      hint: string;
      takeaway: string;
      tags: string[];
    }
  ) => void;
  onCreateDeckAndAddCard: (
    title: string,
    course: string,
    card: {
      cardType: CardType;
      front: string;
      back: string;
      authority: string;
      hint: string;
      takeaway: string;
      tags: string[];
    }
  ) => string;
  onGenerateAi: (payload: {
    targetDeckId: string | "new";
    mode: GenerationMode;
    prompt: string;
    course: string;
    focusFormat: string;
    difficulty: string;
    jurisdiction: string;
    count: number;
    attachment?: { name: string; mimeType: string; data: string } | null;
  }) => Promise<FlashcardDeck | null>;
  onStudyDeck: (deckId: string) => void;
}

export function AddView({
  mode,
  onModeChange,
  decks,
  isGenerating,
  genError,
  onClearGenError,
  starterDraft,
  onConsumeStarterDraft,
  onAddManualCard,
  onCreateDeckAndAddCard,
  onGenerateAi,
  onStudyDeck,
}: AddViewProps) {
  // Manual state
  const [selectedDeckId, setSelectedDeckId] = useState<string>(
    decks[0]?.id ?? "__new__"
  );
  const [newDeckName, setNewDeckName] = useState("");
  const [cardType, setCardType] = useState<CardType>("Principle");
  const [front, setFront] = useState("");
  const [back, setBack] = useState("");
  const [authority, setAuthority] = useState("");
  const [hint, setHint] = useState("");
  const [takeaway, setTakeaway] = useState("");
  const [tagsRaw, setTagsRaw] = useState("");
  const [manualSavedMsg, setManualSavedMsg] = useState<string | null>(null);
  const frontRef = useRef<HTMLTextAreaElement | null>(null);

  // AI state
  const [aiMode, setAiMode] = useState<GenerationMode>("topic");
  const [targetDeckId, setTargetDeckId] = useState<string>("new");
  const [prompt, setPrompt] = useState("");
  const [course, setCourse] = useState<string>(LAW_COURSES[0]);
  const [focusFormat, setFocusFormat] = useState<string>(FOCUS_FORMATS[0]);
  const [difficulty, setDifficulty] = useState<string>(DIFFICULTY_LEVELS[2]);
  const [jurisdiction, setJurisdiction] = useState<string>(JURISDICTIONS[0]);
  const [count, setCount] = useState<number>(8);
  const [attachment, setAttachment] = useState<{
    name: string;
    mimeType: string;
    data: string;
    sizeKb: string;
  } | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [generatedDeck, setGeneratedDeck] = useState<FlashcardDeck | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (decks.length > 0 && selectedDeckId === "__new__" && !newDeckName) {
      setSelectedDeckId(decks[0].id);
    }
  }, [decks.length]);

  useEffect(() => {
    if (starterDraft) {
      onModeChange("ai");
      setAiMode("topic");
      setPrompt(starterDraft.prompt);
      setCourse(starterDraft.course);
      setFocusFormat(starterDraft.focusFormat);
      setGeneratedDeck(null);
      onClearGenError();
      onConsumeStarterDraft();
    }
  }, [starterDraft]);

  const insertCloze = () => {
    const el = frontRef.current;
    if (!el) return;
    const start = el.selectionStart;
    const end = el.selectionEnd;
    const selected = front.slice(start, end) || "term";
    const wrapped = `{{c1::${selected}}}`;
    const updated = front.slice(0, start) + wrapped + front.slice(end);
    setFront(updated);
    setCardType("Cloze");
    setTimeout(() => {
      el.focus();
      el.setSelectionRange(start + 6, start + 6 + selected.length);
    }, 0);
  };

  const handleManualSubmit = (e?: FormEvent) => {
    if (e) e.preventDefault();
    if (!front.trim() || !back.trim()) return;
    const tags = tagsRaw
      .split(/[,\s]+/)
      .map((t) => t.trim())
      .filter(Boolean);

    const cardPayload = {
      cardType,
      front: front.trim(),
      back: back.trim(),
      authority: authority.trim(),
      hint: hint.trim(),
      takeaway: takeaway.trim(),
      tags,
    };

    if (selectedDeckId === "__new__" || decks.length === 0) {
      const title = newDeckName.trim() || "New Legal Deck";
      const createdId = onCreateDeckAndAddCard(title, course, cardPayload);
      setSelectedDeckId(createdId);
      setNewDeckName("");
    } else {
      onAddManualCard(selectedDeckId, cardPayload);
    }

    setFront("");
    setBack("");
    setAuthority("");
    setHint("");
    setTakeaway("");
    setManualSavedMsg("Added card to deck.");
    setTimeout(() => setManualSavedMsg(null), 2200);
    frontRef.current?.focus();
  };

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    setFileError(null);
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 8 * 1024 * 1024) {
      setFileError("Maximum upload size is 8 MB.");
      e.target.value = "";
      return;
    }

    const isText =
      file.type === "text/plain" ||
      file.type === "text/markdown" ||
      file.name.endsWith(".txt") ||
      file.name.endsWith(".md");

    if (isText) {
      const reader = new FileReader();
      reader.onload = () => {
        const text = typeof reader.result === "string" ? reader.result : "";
        setPrompt((prev) =>
          prev ? `${prev}\n\n${text.slice(0, 20000)}` : text.slice(0, 20000)
        );
        setAttachment(null);
        setAiMode("notes");
      };
      reader.readAsText(file);
      e.target.value = "";
      return;
    }

    if (
      !new Set(["application/pdf", "image/png", "image/jpeg", "image/webp"]).has(
        file.type
      )
    ) {
      setFileError("Supported: PDF, PNG, JPG, WEBP, TXT, or MD.");
      e.target.value = "";
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === "string" ? reader.result : "";
      const comma = result.indexOf(",");
      setAttachment({
        name: file.name,
        mimeType: file.type,
        data: comma !== -1 ? result.slice(comma + 1) : result,
        sizeKb: `${(file.size / 1024).toFixed(1)} KB`,
      });
    };
    reader.readAsDataURL(file);
    e.target.value = "";
  };

  const handleAiSubmit = async (e: FormEvent) => {
    e.preventDefault();
    onClearGenError();
    setFileError(null);
    setGeneratedDeck(null);
    if (!prompt.trim() && !attachment) return;

    const result = await onGenerateAi({
      targetDeckId: targetDeckId === "new" ? "new" : targetDeckId,
      mode: aiMode,
      prompt: prompt.trim(),
      course,
      focusFormat,
      difficulty,
      jurisdiction,
      count,
      attachment: attachment
        ? {
            name: attachment.name,
            mimeType: attachment.mimeType,
            data: attachment.data,
          }
        : null,
    });
    if (result) {
      setGeneratedDeck(result);
    }
  };

  return (
    <div className="max-w-[780px] mx-auto px-4 sm:px-6 pt-6 pb-24 md:pb-12">
      {/* Mode Switch */}
      <div className="flex items-center justify-between gap-4 mb-4">
        <div className="inline-flex p-1 bg-[#0F0F12] border border-white/[0.09] rounded-lg gap-1">
          <button
            type="button"
            onClick={() => onModeChange("ai")}
            className={`h-8 px-3.5 rounded-md text-[12.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
              mode === "ai"
                ? "bg-[#1E1E24] text-[#FF8A00]"
                : "text-[#A1A1AA] hover:text-[#F4F4F5]"
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>AI Generate</span>
          </button>
          <button
            type="button"
            onClick={() => onModeChange("manual")}
            className={`h-8 px-3.5 rounded-md text-[12.5px] font-semibold cursor-pointer ${
              mode === "manual"
                ? "bg-[#1E1E24] text-[#F4F4F5]"
                : "text-[#A1A1AA] hover:text-[#F4F4F5]"
            }`}
          >
            Manual Card
          </button>
        </div>

        {mode === "manual" && (
          <button
            type="button"
            onClick={insertCloze}
            title="Wrap selection in Anki Cloze deletion"
            className="fc-anki-btn h-8 px-3 text-[12px] font-legal-mono cursor-pointer"
          >
            [...] Cloze
          </button>
        )}
      </div>

      {mode === "manual" ? (
        <form
          onSubmit={handleManualSubmit}
          onKeyDown={(e) => {
            if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
              e.preventDefault();
              handleManualSubmit();
            }
          }}
          className="bg-[#0F0F12] border border-white/[0.09] rounded-xl p-5 flex flex-col gap-4"
        >
          {/* Classic Anki top row: Type + Deck */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pb-3 border-b border-white/[0.07]">
            <div>
              <label htmlFor="add-type" className="block text-[11.5px] font-semibold text-[#A1A1AA] mb-1">
                Type
              </label>
              <select
                id="add-type"
                value={cardType}
                onChange={(e) => setCardType(e.target.value as CardType)}
                className="w-full h-9 px-2.5 rounded-lg bg-[#08080A] border border-white/[0.11] text-[13px] text-[#F4F4F5] focus:border-[#FF8A00]"
              >
                {CARD_TYPE_LIST.map((t) => (
                  <option key={t} value={t} className="bg-[#121215]">
                    {t}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="add-deck" className="block text-[11.5px] font-semibold text-[#A1A1AA] mb-1">
                Deck
              </label>
              <select
                id="add-deck"
                value={selectedDeckId}
                onChange={(e) => setSelectedDeckId(e.target.value)}
                className="w-full h-9 px-2.5 rounded-lg bg-[#08080A] border border-white/[0.11] text-[13px] text-[#F4F4F5] focus:border-[#FF8A00]"
              >
                {decks.map((d) => (
                  <option key={d.id} value={d.id} className="bg-[#121215]">
                    {d.title}
                  </option>
                ))}
                <option value="__new__" className="bg-[#121215]">
                  + Create new deck…
                </option>
              </select>
            </div>
          </div>

          {(selectedDeckId === "__new__" || decks.length === 0) && (
            <div>
              <label htmlFor="add-new-deck" className="block text-[11.5px] font-semibold text-[#A1A1AA] mb-1">
                New deck name
              </label>
              <input
                id="add-new-deck"
                value={newDeckName}
                onChange={(e) => setNewDeckName(e.target.value)}
                placeholder="e.g., Tort Law — Vicarious Liability"
                className="w-full h-9 px-3 rounded-lg bg-[#08080A] border border-white/[0.11] text-[13.5px] text-[#F4F4F5] focus:border-[#FF8A00]"
              />
            </div>
          )}

          <div>
            <label htmlFor="add-front" className="block text-[11.5px] font-semibold text-[#A1A1AA] mb-1">
              {cardType === "Cloze" ? "Text (use {{c1::answer}})" : "Front"}
            </label>
            <textarea
              ref={frontRef}
              id="add-front"
              required
              rows={3}
              value={front}
              onChange={(e) => setFront(e.target.value)}
              placeholder={
                cardType === "Cloze"
                  ? "Under Section 36(1) CFRN 1999, fair hearing requires {{c1::reasonable time}} and an {{c1::independent and impartial}} court."
                  : "Enter the question, principle prompt, or problem scenario…"
              }
              className="w-full p-3 rounded-lg bg-[#08080A] border border-white/[0.11] font-legal-serif text-[15px] text-[#F4F4F5] placeholder:text-[#52525B] focus:border-[#FF8A00]"
            />
          </div>

          <div>
            <label htmlFor="add-back" className="block text-[11.5px] font-semibold text-[#A1A1AA] mb-1">
              {cardType === "Cloze" ? "Back Extra" : "Back"}
            </label>
            <textarea
              id="add-back"
              required
              rows={3}
              value={back}
              onChange={(e) => setBack(e.target.value)}
              placeholder="Enter the answer, ratio decidendi, or statutory explanation…"
              className="w-full p-3 rounded-lg bg-[#08080A] border border-white/[0.11] font-legal-serif text-[15px] text-[#F4F4F5] placeholder:text-[#52525B] focus:border-[#FF8A00]"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="add-authority" className="block text-[11.5px] font-semibold text-[#A1A1AA] mb-1">
                Authority / Citation
              </label>
              <input
                id="add-authority"
                value={authority}
                onChange={(e) => setAuthority(e.target.value)}
                placeholder="e.g., Savannah Bank v Ajilo"
                className="w-full h-9 px-3 rounded-lg bg-[#08080A] border border-white/[0.11] text-[13.5px] text-[#F4F4F5] focus:border-[#FF8A00]"
              />
            </div>
            <div>
              <label htmlFor="add-hint" className="block text-[11.5px] font-semibold text-[#A1A1AA] mb-1">
                Hint
              </label>
              <input
                id="add-hint"
                value={hint}
                onChange={(e) => setHint(e.target.value)}
                placeholder="Optional recall cue"
                className="w-full h-9 px-3 rounded-lg bg-[#08080A] border border-white/[0.11] text-[13.5px] text-[#F4F4F5] focus:border-[#FF8A00]"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="add-takeaway" className="block text-[11.5px] font-semibold text-[#A1A1AA] mb-1">
                Takeaway
              </label>
              <input
                id="add-takeaway"
                value={takeaway}
                onChange={(e) => setTakeaway(e.target.value)}
                placeholder="Short memory rule"
                className="w-full h-9 px-3 rounded-lg bg-[#08080A] border border-white/[0.11] text-[13.5px] text-[#F4F4F5] focus:border-[#FF8A00]"
              />
            </div>
            <div>
              <label htmlFor="add-tags" className="block text-[11.5px] font-semibold text-[#A1A1AA] mb-1">
                Tags (space or comma separated)
              </label>
              <input
                id="add-tags"
                value={tagsRaw}
                onChange={(e) => setTagsRaw(e.target.value)}
                placeholder="bar-final land-law consent"
                className="w-full h-9 px-3 rounded-lg bg-[#08080A] border border-white/[0.11] text-[13px] font-legal-mono text-[#F4F4F5] focus:border-[#FF8A00]"
              />
            </div>
          </div>

          <div className="flex items-center justify-between pt-2 border-t border-white/[0.07]">
            <span className="text-[12px] text-[#4ADE80]">
              {manualSavedMsg || ""}
            </span>
            <div className="flex items-center gap-3">
              <span className="hidden sm:inline text-[11.5px] text-[#71717A] font-legal-mono">
                Ctrl+Enter
              </span>
              <button
                type="submit"
                className="fc-primary-btn h-9 px-5 text-[13.5px] cursor-pointer"
              >
                Add
              </button>
            </div>
          </div>
        </form>
      ) : (
        <form
          onSubmit={handleAiSubmit}
          className="bg-[#0F0F12] border border-white/[0.09] rounded-xl p-5 flex flex-col gap-4"
        >
          {/* Compact Top Source Switch + Target Deck */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pb-3 border-b border-white/[0.07]">
            <div>
              <span className="block text-[11.5px] font-semibold text-[#A1A1AA] mb-1">
                Source
              </span>
              <div className="grid grid-cols-3 p-0.5 bg-[#08080A] border border-white/[0.09] rounded-lg gap-0.5">
                {(
                  [
                    { id: "topic", label: "Topic" },
                    { id: "notes", label: "Notes" },
                    { id: "upload", label: "File" },
                  ] as const
                ).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => {
                      setAiMode(t.id);
                      setFileError(null);
                    }}
                    className={`h-8 text-[12px] font-semibold rounded-md cursor-pointer ${
                      aiMode === t.id
                        ? "bg-[#1D1D23] text-[#F4F4F5]"
                        : "text-[#A1A1AA] hover:text-[#F4F4F5]"
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label htmlFor="ai-target-deck" className="block text-[11.5px] font-semibold text-[#A1A1AA] mb-1">
                Destination Deck
              </label>
              <select
                id="ai-target-deck"
                value={targetDeckId}
                onChange={(e) => setTargetDeckId(e.target.value)}
                className="w-full h-9 px-2.5 rounded-lg bg-[#08080A] border border-white/[0.11] text-[13px] text-[#F4F4F5] focus:border-[#FF8A00]"
              >
                <option value="new" className="bg-[#121215]">
                  + Create new deck
                </option>
                {decks.map((d) => (
                  <option key={d.id} value={d.id} className="bg-[#121215]">
                    Append to: {d.title}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {aiMode === "upload" ? (
            <div className="flex flex-col gap-3">
              <input
                ref={fileInputRef}
                type="file"
                accept=".pdf,.png,.jpg,.jpeg,.webp,.txt,.md"
                onChange={handleFileChange}
                className="sr-only"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="w-full py-8 px-4 rounded-lg border border-dashed border-white/20 bg-[#08080A] hover:border-[#FF8A00]/60 text-center flex flex-col items-center justify-center gap-2 cursor-pointer"
              >
                <Upload className="w-5 h-5 text-[#FF8A00]" />
                <span className="text-[13.5px] font-semibold text-[#F4F4F5]">
                  Select PDF, image of notes, TXT, or MD
                </span>
                <span className="text-[12px] text-[#71717A]">Max 8 MB</span>
              </button>
              {attachment && (
                <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-[#16161B] border border-white/[0.09] text-[13px]">
                  <div className="flex items-center gap-2 min-w-0">
                    <Paperclip className="w-4 h-4 text-[#FF8A00] shrink-0" />
                    <span className="truncate text-[#F4F4F5]">{attachment.name}</span>
                    <span className="text-[#71717A] font-legal-mono text-[11.5px] shrink-0">
                      {attachment.sizeKb}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setAttachment(null)}
                    aria-label="Remove attachment"
                    className="text-[#71717A] hover:text-[#EF4444] cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              )}
              <input
                type="text"
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                placeholder="Optional focus note (e.g. emphasize exceptions and section numbers)"
                className="w-full h-9 px-3 rounded-lg bg-[#08080A] border border-white/[0.11] text-[13px] text-[#F4F4F5] focus:border-[#FF8A00]"
              />
            </div>
          ) : (
            <div>
              <div className="flex items-center justify-between mb-1">
                <label htmlFor="ai-prompt" className="text-[11.5px] font-semibold text-[#A1A1AA]">
                  {aiMode === "topic"
                    ? "Topic, statute, case, or doctrine"
                    : "Paste lecture notes or judgment excerpt"}
                </label>
                <span className="text-[11px] font-legal-mono text-[#71717A]">
                  {prompt.length.toLocaleString()} / 24,000
                </span>
              </div>
              <textarea
                id="ai-prompt"
                rows={aiMode === "notes" ? 7 : 4}
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                maxLength={24000}
                placeholder={
                  aiMode === "topic"
                    ? "e.g., Elements of murder vs manslaughter under Criminal Code and Penal Code, including provocation."
                    : "Paste raw study notes here to extract concise Anki cards…"
                }
                className="w-full p-3 rounded-lg bg-[#08080A] border border-white/[0.11] text-[14px] text-[#F4F4F5] placeholder:text-[#52525B] leading-relaxed focus:border-[#FF8A00]"
              />
            </div>
          )}

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="col-span-2 sm:col-span-1">
              <label htmlFor="ai-course" className="block text-[11px] font-semibold text-[#A1A1AA] mb-1">
                Course
              </label>
              <select
                id="ai-course"
                value={course}
                onChange={(e) => setCourse(e.target.value)}
                className="w-full h-9 px-2 rounded-lg bg-[#08080A] border border-white/[0.11] text-[12.5px] text-[#F4F4F5] focus:border-[#FF8A00]"
              >
                {LAW_COURSES.map((c) => (
                  <option key={c} value={c} className="bg-[#121215]">
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="ai-format" className="block text-[11px] font-semibold text-[#A1A1AA] mb-1">
                Format
              </label>
              <select
                id="ai-format"
                value={focusFormat}
                onChange={(e) => setFocusFormat(e.target.value)}
                className="w-full h-9 px-2 rounded-lg bg-[#08080A] border border-white/[0.11] text-[12.5px] text-[#F4F4F5] focus:border-[#FF8A00]"
              >
                {FOCUS_FORMATS.map((f) => (
                  <option key={f} value={f} className="bg-[#121215]">
                    {f}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="ai-difficulty" className="block text-[11px] font-semibold text-[#A1A1AA] mb-1">
                Depth
              </label>
              <select
                id="ai-difficulty"
                value={difficulty}
                onChange={(e) => setDifficulty(e.target.value)}
                className="w-full h-9 px-2 rounded-lg bg-[#08080A] border border-white/[0.11] text-[12.5px] text-[#F4F4F5] focus:border-[#FF8A00]"
              >
                {DIFFICULTY_LEVELS.map((d) => (
                  <option key={d} value={d} className="bg-[#121215]">
                    {d}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="ai-jurisdiction" className="block text-[11px] font-semibold text-[#A1A1AA] mb-1">
                Jurisdiction
              </label>
              <select
                id="ai-jurisdiction"
                value={jurisdiction}
                onChange={(e) => setJurisdiction(e.target.value)}
                className="w-full h-9 px-2 rounded-lg bg-[#08080A] border border-white/[0.11] text-[12.5px] text-[#F4F4F5] focus:border-[#FF8A00]"
              >
                {JURISDICTIONS.map((j) => (
                  <option key={j} value={j} className="bg-[#121215]">
                    {j}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-white/[0.07]">
            <div className="flex items-center gap-2">
              <span className="text-[12px] text-[#A1A1AA]">Cards:</span>
              <div className="inline-flex p-0.5 rounded-lg bg-[#08080A] border border-white/[0.09] gap-0.5">
                {CARD_COUNTS.map((n) => (
                  <button
                    key={n}
                    type="button"
                    onClick={() => setCount(n)}
                    className={`min-w-[34px] h-7 rounded text-[12px] font-legal-mono font-semibold cursor-pointer ${
                      count === n
                        ? "bg-[#FF8A00] text-[#050505]"
                        : "text-[#A1A1AA] hover:text-[#F4F4F5]"
                    }`}
                  >
                    {n}
                  </button>
                ))}
              </div>
            </div>

            <button
              type="submit"
              disabled={isGenerating || (!prompt.trim() && !attachment)}
              className="fc-primary-btn h-10 px-5 text-[13.5px] inline-flex items-center gap-2 cursor-pointer"
            >
              {isGenerating ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Generating…</span>
                </>
              ) : (
                <>
                  <Sparkles className="w-4 h-4" />
                  <span>Generate {count} Cards</span>
                </>
              )}
            </button>
          </div>

          {(genError || fileError) && (
            <div
              role="alert"
              className="flex items-start gap-2 p-3 rounded-lg bg-[#EF4444]/10 border border-[#EF4444]/30 text-[12.5px] text-[#FCA5A5]"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-[#EF4444]" />
              <span>{fileError || genError}</span>
            </div>
          )}

          {generatedDeck && (
            <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-lg bg-[#22C55E]/10 border border-[#22C55E]/30">
              <div className="flex items-center gap-2 text-[13px] text-[#86EFAC] min-w-0">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span className="truncate">
                  Ready: <strong>{generatedDeck.title}</strong> ({generatedDeck.cards.length} cards)
                </span>
              </div>
              <button
                type="button"
                onClick={() => onStudyDeck(generatedDeck.id)}
                className="fc-primary-btn h-8.5 px-4 text-[12.5px] inline-flex items-center gap-1.5 cursor-pointer"
              >
                <BookOpen className="w-3.5 h-3.5" />
                <span>Study Now</span>
              </button>
            </div>
          )}
        </form>
      )}
    </div>
  );
}

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  CheckCircle2,
  Edit3,
  Flag,
  Headphones,
  Lightbulb,
  Loader2,
  Mic,
  MicOff,
  RotateCcw,
  Scale,
  SlidersHorizontal,
  Sparkles,
  Undo2,
  Volume2,
  X,
  XCircle,
} from "lucide-react";
import {
  gradeSpokenAnswer,
  refineFlashcard,
  type GeneratedCardPayload,
  type VoiceGradeResponse,
} from "../api/flashcards";
import { FLASHCARD_VOICES, flashcardVoice, type VoiceStatus } from "../voice/kokoro";
import type {
  AudioPreferences,
  CardFlag,
  CardType,
  Flashcard,
  FlashcardDeck,
  StudyMode,
  StudyRating,
} from "../types";
import { hasClozeSyntax, renderClozeText, stripClozeSyntax } from "../utils/cloze";
import { renderStructuredLegalAnswer } from "../utils/formatAnswer";
import {
  buildStudyQueueForMode,
  previewIntervalLabel,
} from "../utils/spacedRepetition";
import { loadAudioPrefs, saveAudioPrefs } from "../utils/storage";
import { CardEditorModal } from "./DeckCardEditorModal";

interface StudyViewProps {
  deck: FlashcardDeck;
  studyMode?: StudyMode;
  autoStartVoice?: boolean;
  onBackToDecks: () => void;
  onRateCard: (
    deckId: string,
    cardId: string,
    rating: StudyRating,
    durationMs: number,
    sessionIndex: number,
    options?: { skipSchedule?: boolean }
  ) => void;
  onUndoLastRating: () => boolean;
  canUndo: boolean;
  onUpdateCard: (
    deckId: string,
    cardId: string,
    data: {
      cardType: CardType;
      front: string;
      back: string;
      authority: string;
      hint: string;
      takeaway: string;
    }
  ) => void;
  onAddCompanionCard: (deckId: string, cardData: GeneratedCardPayload) => void;
  onSetFlag: (deckId: string, cardId: string, flag: CardFlag) => void;
  onOpenAddToDeck: () => void;
}

type VoiceStatusTone = "idle" | "listening" | "grading" | "correct" | "wrong" | "autoplay";

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal?: boolean;
  0: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  resultIndex?: number;
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionErrorEventLike {
  error: string;
}

interface SpeechRecognitionLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  maxAlternatives: number;
  onresult: ((e: SpeechRecognitionEventLike) => void) | null;
  onerror: ((e: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

declare global {
  interface Window {
    SpeechRecognition?: new () => SpeechRecognitionLike;
    webkitSpeechRecognition?: new () => SpeechRecognitionLike;
  }
}

const STOP_WORDS = new Set([
  "the", "and", "for", "that", "this", "with", "from", "into", "under", "upon",
  "are", "was", "were", "will", "have", "has", "had", "not", "but", "can", "may",
  "all", "any", "its", "their", "they", "which", "when", "where", "who", "what",
  "is", "in", "on", "of", "to", "a", "an", "as", "at", "by", "or", "be",
]);

function normalizeText(str: string): string {
  return str
    .toLowerCase()
    .replace(/[^\w\s]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function checkSpokenAnswerKeywordFallback(
  spoken: string,
  expectedBack: string,
  takeaway: string
): VoiceGradeResponse {
  const normSpoken = normalizeText(spoken);
  const normExpected = normalizeText(expectedBack);
  const normTakeaway = normalizeText(takeaway);
  if (!normSpoken) {
    return {
      correct: false,
      score: 0,
      feedback: "No clear answer captured.",
      missedPoints: [],
      matchedKeywords: [],
    };
  }

  const spokenWords = normSpoken
    .split(" ")
    .filter((w) => w.length > 2 && !STOP_WORDS.has(w));
  const combinedTarget = `${normExpected} ${normTakeaway}`;
  const targetWords = new Set(
    combinedTarget.split(" ").filter((w) => w.length > 2 && !STOP_WORDS.has(w))
  );

  const matched = spokenWords.filter((w) => targetWords.has(w));
  const ratio = spokenWords.length > 0 ? matched.length / spokenWords.length : 0;

  let correct = false;
  if (normSpoken === normExpected) correct = true;
  else if (normExpected && normSpoken.includes(normExpected)) correct = true;
  else if (normExpected && normExpected.includes(normSpoken) && normSpoken.length >= 3) correct = true;
  else if (normTakeaway && normTakeaway.includes(normSpoken) && normSpoken.length >= 4) correct = true;
  else if (matched.length >= 2 || ratio >= 0.5) correct = true;
  else if (spokenWords.length === 1 && targetWords.has(spokenWords[0])) correct = true;

  const score = correct ? Math.max(70, Math.min(95, Math.round(65 + ratio * 30))) : Math.round(ratio * 55);

  return {
    correct,
    score,
    feedback: correct
      ? `Matched key concepts (offline check).`
      : `Review the card back — key elements were missed.`,
    missedPoints: [],
    matchedKeywords: Array.from(new Set(matched)).slice(0, 4),
  };
}

function detectVoiceCommand(
  spoken: string
): "repeat" | "hint" | "skip" | "next" | "explain" | "stop" | null {
  const n = normalizeText(spoken);
  if (!n || n.split(" ").length > 4) return null;
  if (/\b(repeat|say again|read again)\b/.test(n)) return "repeat";
  if (/\b(hint|give me a hint|clue)\b/.test(n)) return "hint";
  if (/\b(explain|explain more|expand|elaborate)\b/.test(n)) return "explain";
  if (/\b(skip|pass)\b/.test(n)) return "skip";
  if (/\b(next|next card)\b/.test(n)) return "next";
  if (/\b(stop|pause mic|quit voice)\b/.test(n)) return "stop";
  return null;
}

function triggerHaptic(pattern: number | number[] = 14) {
  if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
    try {
      navigator.vibrate(pattern);
    } catch {
      // ignore unsupported
    }
  }
}

function toSpeakableFront(card: Flashcard): string {
  if (card.cardType === "Cloze" || hasClozeSyntax(card.front)) {
    return card.front.replace(/\{\{c\d+::([^:}]+?)(?:::([^}]+))?\}\}/g, "blank");
  }
  return card.front;
}

function toSpeakableAnswer(card: Flashcard): string {
  const clean = stripClozeSyntax(card.back).trim();
  if (clean.length <= 320) return clean;
  const firstBreak = clean.indexOf(". ", 140);
  if (firstBreak > 80 && firstBreak < 360) {
    return clean.slice(0, firstBreak + 1);
  }
  return `${clean.slice(0, 300)}...`;
}

const MODE_LABELS: Record<StudyMode, string> = {
  due: "Due Queue",
  cram: "Cram All",
  weak: "Weak Cards",
  flagged: "Flagged",
};

/** The voices are the Library's own: British first, the closest to Nigerian English. */
const AI_VOICES = FLASHCARD_VOICES.map((voice) => ({ id: voice.id, label: `${voice.name}` }));

export function StudyView({
  deck,
  studyMode = "due",
  autoStartVoice = false,
  onBackToDecks,
  onRateCard,
  onUndoLastRating,
  canUndo,
  onUpdateCard,
  onAddCompanionCard,
  onSetFlag,
  onOpenAddToDeck,
}: StudyViewProps) {
  const [sessionCards, setSessionCards] = useState<Flashcard[]>(() =>
    buildStudyQueueForMode(deck, studyMode)
  );

  // Sync edits into sessionCards without reordering
  useEffect(() => {
    const latestMap = new Map(deck.cards.map((c) => [c.id, c]));
    setSessionCards((prev) =>
      prev.filter((c) => latestMap.has(c.id)).map((c) => latestMap.get(c.id)!)
    );
  }, [deck.cards]);

  // Reset feed cleanly when switching decks or modes
  useEffect(() => {
    setSessionCards(buildStudyQueueForMode(deck, studyMode));
    setActiveIndex(0);
    setFlippedIds(new Set());
    setHintVisibleIds(new Set());
    setGradeByCard({});
    if (feedRef.current) feedRef.current.scrollTop = 0;
  }, [deck.id, studyMode]);

  const [activeIndex, setActiveIndex] = useState(0);
  const [flippedIds, setFlippedIds] = useState<Set<string>>(new Set());
  const [hintVisibleIds, setHintVisibleIds] = useState<Set<string>>(new Set());
  const [editingCard, setEditingCard] = useState<Flashcard | null>(null);

  const [audioPrefs, setAudioPrefs] = useState<AudioPreferences>(() => loadAudioPrefs());
  const [audioMenuOpen, setAudioMenuOpen] = useState(false);
  const [voiceStatus, setVoiceStatus] = useState<VoiceStatus>(() => flashcardVoice.status);

  const [voiceActive, setVoiceActive] = useState(false);
  const [autoPlayActive, setAutoPlayActive] = useState(false);
  const [voiceTone, setVoiceTone] = useState<VoiceStatusTone>("idle");
  const [voiceText, setVoiceText] = useState("Tap mic to read & listen");
  const [liveTranscript, setLiveTranscript] = useState("");
  const [recognitionSupported, setRecognitionSupported] = useState(true);
  const [gradeByCard, setGradeByCard] = useState<Record<string, VoiceGradeResponse>>({});

  // Undo toast
  const [undoToast, setUndoToast] = useState<string | null>(null);
  const undoTimerRef = useRef<number | null>(null);

  // AI Explain / Problem Question modal
  const [refiningAction, setRefiningAction] = useState<"expand" | "scenario" | null>(null);
  const [refinePreview, setRefinePreview] = useState<{
    action: "expand" | "scenario";
    cardId: string;
    result: GeneratedCardPayload;
  } | null>(null);
  const [refineError, setRefineError] = useState<string | null>(null);

  const feedRef = useRef<HTMLDivElement | null>(null);
  const snapRefs = useRef<Array<HTMLDivElement | null>>([]);
  const cardShownAtRef = useRef<number>(Date.now());
  const voiceActiveRef = useRef(false);
  const autoPlayActiveRef = useRef(false);
  const audioPrefsRef = useRef(audioPrefs);
  const sessionCardsRef = useRef<Flashcard[]>(sessionCards);
  const activeIndexRef = useRef(0);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const currentAudioRef = useRef<HTMLAudioElement | null>(null);
  const ttsAbortRef = useRef<AbortController | null>(null);
  const advanceTimerRef = useRef<number | null>(null);
  const autoStartedDeckRef = useRef<string | null>(null);
  const runCardVoiceRef = useRef<(idx: number) => Promise<void>>(async () => {});
  const runAutoPlayRef = useRef<(idx: number) => Promise<void>>(async () => {});
  const triggerAiRefineRef = useRef<(card: Flashcard, action: "expand" | "scenario") => Promise<void>>(
    async () => {}
  );
  const isMountedRef = useRef(true);

  useEffect(() => {
    sessionCardsRef.current = sessionCards;
  }, [sessionCards]);

  useEffect(() => {
    activeIndexRef.current = activeIndex;
  }, [activeIndex]);

  useEffect(() => {
    cardShownAtRef.current = Date.now();
  }, [activeIndex]);

  useEffect(() => {
    audioPrefsRef.current = audioPrefs;
    saveAudioPrefs(audioPrefs);
  }, [audioPrefs]);

  const clearTimers = () => {
    if (advanceTimerRef.current !== null) {
      window.clearTimeout(advanceTimerRef.current);
      advanceTimerRef.current = null;
    }
  };

  const stopSpeechOutput = useCallback(() => {
    flashcardVoice.stop();
    if (ttsAbortRef.current) {
      ttsAbortRef.current.abort();
      ttsAbortRef.current = null;
    }
    if (currentAudioRef.current) {
      try {
        currentAudioRef.current.pause();
        currentAudioRef.current.src = "";
      } catch {
        // ignore
      }
      currentAudioRef.current = null;
    }
    if (typeof window !== "undefined" && window.speechSynthesis) {
      window.speechSynthesis.cancel();
    }
  }, []);

  const stopAllAudio = useCallback(
    (statusMsg = "Tap mic to read & listen") => {
      voiceActiveRef.current = false;
      autoPlayActiveRef.current = false;
      clearTimers();
      stopSpeechOutput();
      if (recognitionRef.current) {
        try {
          recognitionRef.current.abort();
        } catch {
          // ignore
        }
        recognitionRef.current = null;
      }
      if (isMountedRef.current) {
        setVoiceActive(false);
        setAutoPlayActive(false);
        setVoiceTone("idle");
        setLiveTranscript("");
        setVoiceText(statusMsg);
      }
    },
    [stopSpeechOutput]
  );

  useEffect(() => flashcardVoice.watch(setVoiceStatus), []);

  useEffect(() => {
    isMountedRef.current = true;
    const SpeechRec =
      typeof window !== "undefined"
        ? window.SpeechRecognition || window.webkitSpeechRecognition
        : undefined;
    setRecognitionSupported(Boolean(SpeechRec));
    if (typeof window !== "undefined" && window.speechSynthesis) {
      window.speechSynthesis.getVoices();
    }
    return () => {
      isMountedRef.current = false;
      if (undoTimerRef.current !== null) window.clearTimeout(undoTimerRef.current);
      stopAllAudio();
    };
  }, [stopAllAudio]);

  const speakDevice = useCallback((text: string, rate: number): Promise<void> => {
    return new Promise((resolve) => {
      if (typeof window === "undefined" || !window.speechSynthesis) {
        resolve();
        return;
      }
      const synth = window.speechSynthesis;
      synth.cancel();

      const utter = new SpeechSynthesisUtterance(text);
      utter.rate = rate;
      utter.pitch = 1;
      utter.volume = 1;

      const voices = synth.getVoices();
      const preferred =
        voices.find(
          (v) =>
            v.lang.startsWith("en") &&
            (v.name.includes("Google") ||
              v.name.includes("Natural") ||
              v.name.includes("Samantha") ||
              v.name.includes("Daniel"))
        ) ||
        voices.find((v) => v.lang.startsWith("en")) ||
        voices[0];
      if (preferred) utter.voice = preferred;

      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        resolve();
      };
      utter.onend = done;
      utter.onerror = done;

      const maxWait = Math.max(3000, Math.min(30000, (text.length * 90) / Math.max(0.75, rate)));
      window.setTimeout(done, maxWait);

      try {
        synth.speak(utter);
      } catch {
        done();
      }
    });
  }, []);

  /**
   * The natural voice, made on this device by the Library's engine. Resolves
   * true when the card was heard, false when the voice is not on the device
   * yet, so the caller can read with the device voice instead of silence.
   */
  const speakNatural = useCallback(async (text: string): Promise<boolean> => {
    const prefs = audioPrefsRef.current;
    const controller = new AbortController();
    ttsAbortRef.current = controller;
    try {
      const blob = await flashcardVoice.speak(text, {
        voice: prefs.aiVoice,
        speed: prefs.rate,
        signal: controller.signal,
      });
      if (controller.signal.aborted || !isMountedRef.current) return true;
      await new Promise<void>((resolve) => {
        const url = URL.createObjectURL(blob);
        const audio = new Audio(url);
        currentAudioRef.current = audio;
        let settled = false;
        const done = () => {
          if (settled) return;
          settled = true;
          URL.revokeObjectURL(url);
          if (currentAudioRef.current === audio) currentAudioRef.current = null;
          resolve();
        };
        audio.onended = done;
        audio.onerror = done;
        void audio.play().catch(done);
      });
      return true;
    } catch {
      return false;
    } finally {
      if (ttsAbortRef.current === controller) ttsAbortRef.current = null;
    }
  }, []);

  const speak = useCallback(
    async (text: string): Promise<void> => {
      const prefs = audioPrefsRef.current;
      stopSpeechOutput();

      // "Natural voice" reads with Kokoro on the device: no account, no
      // connection once the files are here, and no card text ever sent
      // anywhere. The first read without the files starts the one-time
      // download and hears the device voice meanwhile.
      if (prefs.engine === "ai") {
        if (flashcardVoice.ready) {
          if (await speakNatural(text)) return;
        } else {
          void flashcardVoice.prepare(prefs.aiVoice).catch(() => {});
        }
      }

      await speakDevice(text, prefs.rate);
    },
    [speakDevice, speakNatural, stopSpeechOutput]
  );

  const scrollToCard = useCallback((idx: number) => {
    const feed = feedRef.current;
    const item = snapRefs.current[idx];
    if (feed && item) {
      feed.scrollTo({ top: item.offsetTop, behavior: "smooth" });
    } else if (feed) {
      feed.scrollTo({ top: idx * feed.clientHeight, behavior: "smooth" });
    }
    setActiveIndex(idx);
    activeIndexRef.current = idx;
  }, []);

  const flipCard = useCallback((cardId: string, force?: boolean) => {
    setFlippedIds((prev) => {
      const next = new Set(prev);
      const shouldFlip = force !== undefined ? force : !next.has(cardId);
      if (shouldFlip) next.add(cardId);
      else next.delete(cardId);
      return next;
    });
  }, []);

  const toggleHint = useCallback((cardId: string, force?: boolean) => {
    setHintVisibleIds((prev) => {
      const next = new Set(prev);
      const show = force !== undefined ? force : !next.has(cardId);
      if (show) next.add(cardId);
      else next.delete(cardId);
      return next;
    });
  }, []);

  const showUndoToast = useCallback((label: string) => {
    if (undoTimerRef.current !== null) window.clearTimeout(undoTimerRef.current);
    setUndoToast(label);
    undoTimerRef.current = window.setTimeout(() => {
      if (isMountedRef.current) setUndoToast(null);
    }, 4500);
  }, []);

  const handleTriggerUndo = useCallback(() => {
    const ok = onUndoLastRating();
    if (ok) {
      triggerHaptic(12);
      setUndoToast(null);
      if (undoTimerRef.current !== null) window.clearTimeout(undoTimerRef.current);
    }
  }, [onUndoLastRating]);

  const handleAiRefine = useCallback(
    async (card: Flashcard, action: "expand" | "scenario") => {
      setRefineError(null);
      setRefiningAction(action);
      try {
        const result = await refineFlashcard({
          action,
          course: deck.course,
          jurisdiction: deck.jurisdiction,
          card: {
            cardType: card.cardType,
            front: card.front,
            back: card.back,
            authority: card.authority,
            hint: card.hint,
            takeaway: card.takeaway,
          },
        });
        if (!isMountedRef.current) return;
        setRefinePreview({ action, cardId: card.id, result });
      } catch (err) {
        if (!isMountedRef.current) return;
        setRefineError(
          err instanceof Error ? err.message : "Could not reach Fire Counsel AI right now."
        );
      } finally {
        if (isMountedRef.current) setRefiningAction(null);
      }
    },
    [deck.course, deck.jurisdiction]
  );

  useEffect(() => {
    triggerAiRefineRef.current = handleAiRefine;
  }, [handleAiRefine]);

  // Listen-only Auto-Play Commute loop
  const runAutoPlay = useCallback(
    async (idx: number) => {
      if (!isMountedRef.current || !autoPlayActiveRef.current) return;
      const cards = sessionCardsRef.current;
      const card = cards[idx];
      if (!card) {
        stopAllAudio("Commute mode finished");
        return;
      }

      flipCard(card.id, false);
      setLiveTranscript("");
      setVoiceTone("autoplay");
      setVoiceText(`Commute · Reading Q${idx + 1}…`);

      await speak(toSpeakableFront(card));
      if (!isMountedRef.current || !autoPlayActiveRef.current) return;

      const pauseSec = audioPrefsRef.current.pauseSeconds;
      for (let remaining = pauseSec; remaining > 0; remaining--) {
        if (!isMountedRef.current || !autoPlayActiveRef.current) return;
        setVoiceText(`Think… ${remaining}s`);
        await new Promise<void>((r) => {
          advanceTimerRef.current = window.setTimeout(r, 1000);
        });
      }
      if (!isMountedRef.current || !autoPlayActiveRef.current) return;

      flipCard(card.id, true);
      setVoiceText(`Commute · Reading answer…`);
      await speak(toSpeakableAnswer(card));
      if (!isMountedRef.current || !autoPlayActiveRef.current) return;

      if (idx + 1 < sessionCardsRef.current.length) {
        advanceTimerRef.current = window.setTimeout(() => {
          if (!isMountedRef.current || !autoPlayActiveRef.current) return;
          scrollToCard(idx + 1);
          void runAutoPlayRef.current(idx + 1);
        }, 1200);
      } else {
        stopAllAudio("Finished all cards in commute mode");
      }
    },
    [flipCard, scrollToCard, speak, stopAllAudio]
  );

  useEffect(() => {
    runAutoPlayRef.current = runAutoPlay;
  }, [runAutoPlay]);

  // Interactive Voice Tutor loop (read -> prompt -> live transcript -> command/AI grade -> flip -> next)
  const runCardVoice = useCallback(
    async (idx: number) => {
      if (!isMountedRef.current || !voiceActiveRef.current) return;
      const cards = sessionCardsRef.current;
      const card = cards[idx];
      if (!card) {
        stopAllAudio("Finished reading all cards");
        return;
      }

      flipCard(card.id, false);
      setLiveTranscript("");
      setVoiceTone("listening");
      setVoiceText("Reading question…");

      await speak(toSpeakableFront(card));
      if (!isMountedRef.current || !voiceActiveRef.current) return;

      const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
      if (!SpeechRec) {
        // Fallback to Auto-Play commute reading when browser has no SpeechRecognition
        setVoiceTone("autoplay");
        setVoiceText("Reading answer…");
        await new Promise<void>((r) => {
          advanceTimerRef.current = window.setTimeout(r, audioPrefsRef.current.pauseSeconds * 1000);
        });
        if (!isMountedRef.current || !voiceActiveRef.current) return;
        flipCard(card.id, true);
        await speak(toSpeakableAnswer(card));
        if (!isMountedRef.current || !voiceActiveRef.current) return;
        if (idx + 1 < sessionCardsRef.current.length) {
          advanceTimerRef.current = window.setTimeout(() => {
            if (!voiceActiveRef.current) return;
            scrollToCard(idx + 1);
            void runCardVoiceRef.current(idx + 1);
          }, 1200);
        } else {
          stopAllAudio("All cards read aloud");
        }
        return;
      }

      setVoiceTone("listening");
      setVoiceText("Listening… say answer or “hint”, “repeat”, “skip”");
      await speak("Your answer?");
      if (!isMountedRef.current || !voiceActiveRef.current) return;

      try {
        if (recognitionRef.current) {
          try {
            recognitionRef.current.abort();
          } catch {
            // ignore
          }
        }
        const rec = new SpeechRec();
        rec.continuous = false;
        rec.interimResults = true;
        rec.lang = "en-US";
        rec.maxAlternatives = 3;
        recognitionRef.current = rec;

        let handledFinal = false;

        rec.onresult = async (event) => {
          let interimText = "";
          let finalText = "";
          for (let i = event.resultIndex ?? 0; i < event.results.length; i++) {
            const res = event.results[i];
            const piece = res?.[0]?.transcript || "";
            if (res?.isFinal) finalText += piece;
            else interimText += piece;
          }

          if (interimText.trim() && isMountedRef.current) {
            setLiveTranscript(interimText.trim());
          }

          if (!finalText.trim() || handledFinal) return;
          handledFinal = true;

          const spoken = finalText.trim();
          const current = sessionCardsRef.current[idx];
          if (!current || !isMountedRef.current) return;
          setLiveTranscript(spoken);

          // Check hands-free voice commands first
          const cmd = detectVoiceCommand(spoken);
          if (cmd === "stop") {
            stopAllAudio("Mic paused by voice");
            return;
          }
          if (cmd === "repeat") {
            setVoiceText("Repeating question…");
            void runCardVoiceRef.current(idx);
            return;
          }
          if (cmd === "hint") {
            toggleHint(current.id, true);
            setVoiceText("Showing hint…");
            if (current.hint) {
              await speak(`Hint: ${current.hint}`);
            } else {
              await speak("No hint saved for this card.");
            }
            if (isMountedRef.current && voiceActiveRef.current) {
              void runCardVoiceRef.current(idx);
            }
            return;
          }
          if (cmd === "explain") {
            stopAllAudio("Generating deeper legal explanation…");
            flipCard(current.id, true);
            void triggerAiRefineRef.current(current, "expand");
            return;
          }
          if (cmd === "skip" || cmd === "next") {
            setVoiceText("Skipping to next card…");
            if (idx + 1 < sessionCardsRef.current.length) {
              scrollToCard(idx + 1);
              advanceTimerRef.current = window.setTimeout(() => {
                if (voiceActiveRef.current) void runCardVoiceRef.current(idx + 1);
              }, 450);
            } else {
              stopAllAudio("Reached end of deck");
            }
            return;
          }

          // Grade by legal meaning via Gemini (fallback to keyword match if offline/error)
          setVoiceTone("grading");
          setVoiceText("Evaluating legal meaning…");

          let grade: VoiceGradeResponse;
          try {
            if (typeof navigator !== "undefined" && !navigator.onLine) {
              throw new Error("offline");
            }
            grade = await gradeSpokenAnswer({
              spoken,
              front: stripClozeSyntax(current.front),
              back: current.back,
              authority: current.authority,
              takeaway: current.takeaway,
            });
          } catch {
            grade = checkSpokenAnswerKeywordFallback(
              spoken,
              current.back,
              current.takeaway
            );
          }

          if (!isMountedRef.current) return;

          setGradeByCard((prev) => ({ ...prev, [current.id]: grade }));
          flipCard(current.id, true);

          const rating: StudyRating = grade.correct ? "good" : "again";
          const elapsed = Math.max(500, Date.now() - cardShownAtRef.current);
          onRateCard(deck.id, current.id, rating, elapsed, idx, {
            skipSchedule: studyMode === "cram",
          });
          triggerHaptic(grade.correct ? 18 : [20, 40, 20]);
          showUndoToast(
            studyMode === "cram"
              ? `Cram graded: ${grade.score}%`
              : `Voice rated ${grade.correct ? "Good" : "Again"}`
          );

          if (grade.correct) {
            setVoiceTone("correct");
            setVoiceText(`${grade.score}% · ${grade.feedback}`);
            await speak(`Correct! ${grade.feedback}`);
          } else {
            setVoiceTone("wrong");
            setVoiceText(`${grade.score}% · ${grade.feedback}`);
            await speak(`${grade.feedback} The answer is ${toSpeakableAnswer(current)}`);
          }

          if (!isMountedRef.current || !voiceActiveRef.current) return;

          if (idx + 1 < sessionCardsRef.current.length) {
            advanceTimerRef.current = window.setTimeout(() => {
              if (!isMountedRef.current || !voiceActiveRef.current) return;
              scrollToCard(idx + 1);
              void runCardVoiceRef.current(idx + 1);
            }, 1600);
          } else {
            advanceTimerRef.current = window.setTimeout(() => {
              stopAllAudio("Completed all cards — tap mic to replay");
            }, 1600);
          }
        };

        rec.onerror = (event) => {
          if (!isMountedRef.current || !voiceActiveRef.current) return;
          if (event.error === "no-speech") {
            setVoiceTone("idle");
            setVoiceText("Waiting… tap mic to retry or tap card to flip");
            voiceActiveRef.current = false;
            setVoiceActive(false);
          } else if (event.error === "not-allowed") {
            stopAllAudio("Microphone permission denied — tap card to flip");
          } else if (event.error !== "aborted") {
            setVoiceTone("wrong");
            setVoiceText("Voice error — tap mic to try again");
            voiceActiveRef.current = false;
            setVoiceActive(false);
          }
        };

        rec.onend = () => {
          if (!handledFinal && isMountedRef.current && voiceActiveRef.current) {
            voiceActiveRef.current = false;
            setVoiceActive(false);
          }
        };

        rec.start();
      } catch {
        stopAllAudio("Microphone unavailable — tap card to flip");
      }
    },
    [
      deck.id,
      flipCard,
      onRateCard,
      scrollToCard,
      showUndoToast,
      speak,
      stopAllAudio,
      studyMode,
      toggleHint,
    ]
  );

  useEffect(() => {
    runCardVoiceRef.current = runCardVoice;
  }, [runCardVoice]);

  const startVoiceAt = useCallback(
    (idx: number) => {
      if (sessionCardsRef.current.length === 0) return;
      stopAllAudio();
      voiceActiveRef.current = true;
      autoPlayActiveRef.current = false;
      setAutoPlayActive(false);
      setVoiceActive(true);
      setVoiceTone("listening");
      setVoiceText("Starting voice tutor…");
      void runCardVoiceRef.current(idx);
    },
    [stopAllAudio]
  );

  const toggleVoice = useCallback(() => {
    if (voiceActiveRef.current) {
      stopAllAudio("Mic paused — tap to continue reading");
    } else {
      startVoiceAt(activeIndexRef.current);
    }
  }, [startVoiceAt, stopAllAudio]);

  const toggleAutoPlay = useCallback(() => {
    if (autoPlayActiveRef.current) {
      stopAllAudio("Commute mode paused");
      return;
    }
    if (sessionCardsRef.current.length === 0) return;
    stopAllAudio();
    autoPlayActiveRef.current = true;
    setAutoPlayActive(true);
    setVoiceTone("autoplay");
    setVoiceText("Starting commute auto-play…");
    void runAutoPlayRef.current(activeIndexRef.current);
  }, [stopAllAudio]);

  const replayCurrentAudio = useCallback(() => {
    const card = sessionCardsRef.current[activeIndexRef.current];
    if (!card) return;
    triggerHaptic(10);
    const isFlipped = flippedIds.has(card.id);
    setVoiceTone("listening");
    setVoiceText(isFlipped ? "Replaying answer…" : "Replaying question…");
    void speak(isFlipped ? toSpeakableAnswer(card) : toSpeakableFront(card)).then(() => {
      if (isMountedRef.current && !voiceActiveRef.current && !autoPlayActiveRef.current) {
        setVoiceTone("idle");
        setVoiceText("Tap mic to read & listen");
      }
    });
  }, [flippedIds, speak]);

  // Auto-start voice on deck open when requested
  useEffect(() => {
    if (
      autoStartVoice &&
      sessionCards.length > 0 &&
      autoStartedDeckRef.current !== `${deck.id}:${studyMode}`
    ) {
      autoStartedDeckRef.current = `${deck.id}:${studyMode}`;
      const t = window.setTimeout(() => {
        if (isMountedRef.current) {
          startVoiceAt(0);
        }
      }, 240);
      return () => window.clearTimeout(t);
    }
  }, [autoStartVoice, deck.id, sessionCards.length, startVoiceAt, studyMode]);

  // Track active scroll position
  useEffect(() => {
    const feed = feedRef.current;
    if (!feed || sessionCards.length === 0) return;

    let ticking = false;
    const updateActive = () => {
      const h = feed.clientHeight || window.innerHeight;
      const next = Math.max(
        0,
        Math.min(Math.round(feed.scrollTop / h), sessionCards.length - 1)
      );
      if (next !== activeIndexRef.current) {
        activeIndexRef.current = next;
        setActiveIndex(next);
      }
      ticking = false;
    };

    const onScroll = () => {
      if (!ticking) {
        ticking = true;
        window.requestAnimationFrame(updateActive);
      }
    };

    feed.addEventListener("scroll", onScroll, { passive: true });
    return () => feed.removeEventListener("scroll", onScroll);
  }, [sessionCards.length]);

  // Reset flip when scrolled off-screen
  useEffect(() => {
    const feed = feedRef.current;
    if (!feed || sessionCards.length === 0) return;
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) {
            const cardId = (entry.target as HTMLElement).dataset.cardId;
            if (cardId) {
              setFlippedIds((prev) => {
                if (!prev.has(cardId)) return prev;
                const next = new Set(prev);
                next.delete(cardId);
                return next;
              });
            }
          }
        }
      },
      { root: feed, threshold: 0.15 }
    );

    snapRefs.current.forEach((el) => {
      if (el) observer.observe(el);
    });
    return () => observer.disconnect();
  }, [sessionCards]);

  // Keyboard shortcuts
  useEffect(() => {
    if (editingCard || refinePreview) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT")
      ) {
        return;
      }
      const current = sessionCardsRef.current[activeIndexRef.current];
      if (!current) return;

      if (e.code === "Space") {
        e.preventDefault();
        flipCard(current.id);
      } else if (e.key === "ArrowDown" || e.key === "ArrowRight") {
        e.preventDefault();
        if (activeIndexRef.current + 1 < sessionCardsRef.current.length) {
          scrollToCard(activeIndexRef.current + 1);
        }
      } else if (e.key === "ArrowUp" || e.key === "ArrowLeft") {
        e.preventDefault();
        if (activeIndexRef.current > 0) {
          scrollToCard(activeIndexRef.current - 1);
        }
      } else if (e.key.toLowerCase() === "m") {
        e.preventDefault();
        toggleVoice();
      } else if (e.key.toLowerCase() === "a") {
        e.preventDefault();
        toggleAutoPlay();
      } else if (e.key.toLowerCase() === "h") {
        e.preventDefault();
        toggleHint(current.id);
      } else if (e.key.toLowerCase() === "e") {
        e.preventDefault();
        setEditingCard(current);
      } else if (e.key.toLowerCase() === "z" && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        handleTriggerUndo();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    editingCard,
    flipCard,
    handleTriggerUndo,
    refinePreview,
    scrollToCard,
    toggleAutoPlay,
    toggleHint,
    toggleVoice,
  ]);

  const currentCard = sessionCards[activeIndex] ?? null;

  const handleManualRate = (card: Flashcard, rating: StudyRating, idx: number) => {
    const elapsed = Math.max(500, Date.now() - cardShownAtRef.current);
    onRateCard(deck.id, card.id, rating, elapsed, idx, {
      skipSchedule: studyMode === "cram",
    });
    triggerHaptic(rating === "again" ? [18, 30, 18] : 14);
    showUndoToast(
      studyMode === "cram"
        ? `Cram marked ${rating.charAt(0).toUpperCase() + rating.slice(1)}`
        : `Rated ${rating.charAt(0).toUpperCase() + rating.slice(1)}`
    );

    if (idx + 1 < sessionCards.length) {
      scrollToCard(idx + 1);
      if (voiceActiveRef.current) {
        clearTimers();
        advanceTimerRef.current = window.setTimeout(() => {
          void runCardVoiceRef.current(idx + 1);
        }, 420);
      } else if (autoPlayActiveRef.current) {
        clearTimers();
        advanceTimerRef.current = window.setTimeout(() => {
          void runAutoPlayRef.current(idx + 1);
        }, 420);
      }
    }
  };

  const maxDots = useMemo(() => Math.min(sessionCards.length, 14), [sessionCards.length]);

  if (sessionCards.length === 0) {
    return (
      <div className="fc-v-shell flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-[#101012]/90 border border-[#ff8c1a]/30 rounded-3xl p-8 text-center">
          <h2 className="text-[20px] font-bold text-[#ffe6c4]">
            {studyMode === "weak"
              ? "No weak cards yet"
              : studyMode === "flagged"
              ? "No flagged cards yet"
              : "No active cards in this deck"}
          </h2>
          <p className="mt-2 text-[14px] text-[#A1A1AA]">
            {studyMode === "weak"
              ? "Cards you rate Again or Hard will automatically appear here for focused revision."
              : studyMode === "flagged"
              ? "Tap the flag icon on any card while studying to bookmark it here."
              : "Add cards manually or generate a set with AI to start scrolling and practicing by voice."}
          </p>
          <div className="mt-6 flex flex-wrap justify-center gap-3">
            {studyMode === "due" && (
              <button
                type="button"
                onClick={onOpenAddToDeck}
                className="fc-primary-btn h-10 px-5 text-[13.5px] cursor-pointer"
              >
                Add Cards
              </button>
            )}
            <button
              type="button"
              onClick={onBackToDecks}
              className="fc-anki-btn h-10 px-5 text-[13.5px] cursor-pointer"
            >
              Back to Decks
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="fc-v-shell">
      {/* Minimal Glass Overlay Top Bar */}
      <div className="absolute top-0 left-0 right-0 z-30 px-3.5 sm:px-4 py-3 flex items-center justify-between gap-2 pointer-events-none bg-gradient-to-b from-[#0a0a0a]/92 to-transparent">
        <div className="flex items-center gap-2 min-w-0 pointer-events-auto">
          <button
            type="button"
            onClick={() => {
              stopAllAudio();
              onBackToDecks();
            }}
            className="h-8.5 px-2.5 rounded-full bg-[#121212]/85 border border-[#ff8c1a]/30 text-[#ffd9b0] hover:border-[#ff8c1a]/70 text-[12.5px] font-semibold inline-flex items-center gap-1 cursor-pointer backdrop-blur-md"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Decks</span>
          </button>
          <span className="hidden sm:inline text-[12.5px] font-semibold text-[#F4F4F5] truncate max-w-[190px]">
            {deck.title}
          </span>
          {studyMode !== "due" && (
            <span className="px-2 py-0.5 rounded-full bg-[#FF8A00]/18 border border-[#FF8A00]/40 text-[#FFB02E] text-[10.5px] font-bold uppercase tracking-wider shrink-0">
              {MODE_LABELS[studyMode]}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5 pointer-events-auto shrink-0 relative">
          {/* Commute Auto-Play Toggle */}
          <button
            type="button"
            onClick={toggleAutoPlay}
            aria-label={autoPlayActive ? "Pause commute auto-play" : "Start commute auto-play"}
            title="Auto-Play commute mode (A)"
            className={`h-8.5 px-2.5 rounded-full border text-[11.5px] font-semibold inline-flex items-center gap-1 cursor-pointer backdrop-blur-md transition-colors ${
              autoPlayActive
                ? "bg-[#FF8A00] border-[#FFE0B8] text-[#1A0E00]"
                : "bg-[#121212]/85 border-white/12 text-[#E4E4E7] hover:border-[#FF8A00]/55"
            }`}
          >
            <Headphones className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">
              {autoPlayActive ? "Playing" : "Commute"}
            </span>
          </button>

          {/* Audio Settings Popover Trigger */}
          <button
            type="button"
            aria-label="Voice and audio settings"
            onClick={() => setAudioMenuOpen((v) => !v)}
            className={`w-8.5 h-8.5 rounded-full border flex items-center justify-center cursor-pointer backdrop-blur-md ${
              audioMenuOpen
                ? "bg-[#FF8A00]/20 border-[#FF8A00]/65 text-[#FFB02E]"
                : "bg-[#121212]/85 border-white/12 text-[#A1A1AA] hover:text-[#F4F4F5]"
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
          </button>

          {audioMenuOpen && (
            <div
              className="absolute right-0 top-10 w-64 bg-[#121215]/98 border border-white/[0.16] rounded-2xl p-3.5 shadow-2xl z-40 text-[12px] backdrop-blur-xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between mb-2.5">
                <span className="font-bold text-[#F4F4F5]">Voice & Commute</span>
                <button
                  type="button"
                  aria-label="Close audio settings"
                  onClick={() => setAudioMenuOpen(false)}
                  className="text-[#71717A] hover:text-[#F4F4F5] cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="space-y-3">
                <div>
                  <span className="block text-[10.5px] uppercase tracking-wider text-[#A1A1AA] mb-1">
                    Voice Engine
                  </span>
                  <div className="grid grid-cols-2 gap-1">
                    {(["ai", "device"] as const).map((eng) => (
                      <button
                        key={eng}
                        type="button"
                        onClick={() =>
                          setAudioPrefs((p) => ({ ...p, engine: eng }))
                        }
                        className={`h-7.5 rounded-lg border font-semibold cursor-pointer ${
                          audioPrefs.engine === eng
                            ? "bg-[#FF8A00]/20 border-[#FF8A00]/65 text-[#FFB02E]"
                            : "bg-[#09090B] border-white/10 text-[#A1A1AA]"
                        }`}
                      >
                        {eng === "ai" ? "Natural" : "Device"}
                      </button>
                    ))}
                  </div>
                </div>

                {audioPrefs.engine === "ai" && (
                  <div>
                    <span className="block text-[10.5px] uppercase tracking-wider text-[#A1A1AA] mb-1">
                      Voice
                    </span>
                    <div className="grid grid-cols-3 gap-1">
                      {AI_VOICES.map((v) => (
                        <button
                          key={v.id}
                          type="button"
                          aria-label={`Read with ${v.label}`}
                          onClick={() =>
                            setAudioPrefs((p) => ({ ...p, aiVoice: v.id }))
                          }
                          className={`h-7 rounded-lg border text-[11px] font-medium cursor-pointer ${
                            audioPrefs.aiVoice === v.id
                              ? "bg-[#FF8A00]/18 border-[#FF8A00]/60 text-[#FFD9B0]"
                              : "bg-[#09090B] border-white/10 text-[#A1A1AA]"
                          }`}
                        >
                          {v.label}
                        </button>
                      ))}
                    </div>
                    <p className="mt-1.5 text-[10px] leading-snug text-[#71717A]" data-voice-status={voiceStatus.stage}>
                      {voiceStatus.stage === "downloading" || voiceStatus.stage === "starting"
                        ? `Preparing the natural voice once: ${Math.round(voiceStatus.loaded / 1_000_000)} of ${Math.round(voiceStatus.total / 1_000_000)} MB — it reads offline after this.`
                        : voiceStatus.stage === "ready"
                          ? "Natural voice ready on this device. The British voices are the closest to a Nigerian reading."
                          : voiceStatus.stage === "failed"
                            ? "The natural voice could not start here; the device voice is reading while it is unavailable."
                            : `Tap read to prepare the natural voice once (${Math.round(voiceStatus.total / 1_000_000)} MB), then it reads with no connection.`}
                    </p>
                    {voiceStatus.stage !== "ready" && voiceStatus.stage !== "downloading" && voiceStatus.stage !== "starting" && (
                      <button
                        type="button"
                        onClick={() => void flashcardVoice.prepare(audioPrefs.aiVoice).catch(() => {})}
                        className="mt-1.5 w-full h-7 rounded-lg border border-[#FF8A00]/45 bg-[#FF8A00]/12 text-[11px] font-semibold text-[#FFB02E] cursor-pointer"
                      >
                        Download the voice now
                      </button>
                    )}
                  </div>
                )}

                <div>
                  <span className="block text-[10.5px] uppercase tracking-wider text-[#A1A1AA] mb-1">
                    Playback Speed
                  </span>
                  <div className="grid grid-cols-4 gap-1">
                    {([0.85, 1, 1.25, 1.5] as const).map((spd) => (
                      <button
                        key={spd}
                        type="button"
                        onClick={() =>
                          setAudioPrefs((p) => ({ ...p, rate: spd }))
                        }
                        className={`h-7 rounded-lg border font-legal-mono font-semibold cursor-pointer ${
                          audioPrefs.rate === spd
                            ? "bg-[#FF8A00]/20 border-[#FF8A00]/65 text-[#FFB02E]"
                            : "bg-[#09090B] border-white/10 text-[#A1A1AA]"
                        }`}
                      >
                        {spd}×
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <span className="block text-[10.5px] uppercase tracking-wider text-[#A1A1AA] mb-1">
                    Thinking Pause
                  </span>
                  <div className="grid grid-cols-3 gap-1">
                    {([3, 5, 8] as const).map((sec) => (
                      <button
                        key={sec}
                        type="button"
                        onClick={() =>
                          setAudioPrefs((p) => ({ ...p, pauseSeconds: sec }))
                        }
                        className={`h-7 rounded-lg border font-legal-mono font-semibold cursor-pointer ${
                          audioPrefs.pauseSeconds === sec
                            ? "bg-[#FF8A00]/20 border-[#FF8A00]/65 text-[#FFB02E]"
                            : "bg-[#09090B] border-white/10 text-[#A1A1AA]"
                        }`}
                      >
                        {sec}s
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}

          <button
            type="button"
            aria-label="Restart from first card"
            onClick={() => {
              scrollToCard(0);
              if (voiceActiveRef.current) {
                clearTimers();
                void runCardVoiceRef.current(0);
              } else if (autoPlayActiveRef.current) {
                clearTimers();
                void runAutoPlayRef.current(0);
              }
            }}
            className="w-8.5 h-8.5 rounded-full bg-[#121212]/85 border border-white/12 text-[#A1A1AA] hover:text-[#F4F4F5] flex items-center justify-center cursor-pointer backdrop-blur-md"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>

          <div className="h-8.5 px-2.5 sm:px-3 rounded-full bg-[#121212]/88 border border-[#ff8c1a]/35 text-[#ffb347] font-legal-mono text-[11.5px] font-semibold inline-flex items-center backdrop-blur-md">
            {activeIndex + 1}/{sessionCards.length}
          </div>
        </div>
      </div>

      {/* Inline AI Error Toast */}
      {refineError && (
        <div className="fixed top-14 left-1/2 -translate-x-1/2 z-40 px-3.5 py-2 rounded-xl bg-[#2A1010] border border-[#EF4444]/45 text-[#FCA5A5] text-[12px] flex items-center gap-2 shadow-xl">
          <span>{refineError}</span>
          <button
            type="button"
            onClick={() => setRefineError(null)}
            className="cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Vertical Snap Scroll Feed */}
      <div
        ref={feedRef}
        className="fc-v-feed"
        onClick={() => {
          if (audioMenuOpen) setAudioMenuOpen(false);
        }}
      >
        {sessionCards.map((card, idx) => {
          const isFlipped = flippedIds.has(card.id);
          const isCloze = card.cardType === "Cloze" || hasClozeSyntax(card.front);
          const showHint = hintVisibleIds.has(card.id);
          const cardGrade = gradeByCard[card.id];

          return (
            <div
              key={card.id}
              data-card-id={card.id}
              ref={(el) => {
                snapRefs.current[idx] = el;
              }}
              className="fc-v-snap"
            >
              <div
                tabIndex={0}
                role="button"
                aria-label={`Flashcard ${idx + 1}, tap to flip`}
                className={`fc-v-card ${isFlipped ? "is-flipped" : ""}`}
                onClick={() => {
                  triggerHaptic(8);
                  flipCard(card.id);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    flipCard(card.id);
                  }
                }}
              >
                <div className="fc-v-inner">
                  {/* FRONT — Polished Glass Black */}
                  <div className="fc-v-face fc-v-front">
                    <div className="fc-v-corner fc-v-corner-tl" />
                    <div className="fc-v-corner fc-v-corner-br" />
                    <div className="fc-v-label">{card.cardType}</div>
                    <div className="fc-v-scroll-body">
                      <div className="fc-v-text">
                        {isCloze ? renderClozeText(card.front, false) : card.front}
                      </div>
                      {showHint && card.hint && (
                        <p className="fc-v-sub px-3 py-1.5 rounded-xl bg-[#ff8c1a]/12 border border-[#ff8c1a]/30 text-[#ffd9b0]">
                          Hint: {card.hint}
                        </p>
                      )}
                      {!showHint && card.hint && (
                        <p className="fc-v-sub opacity-65 text-[11.5px]">
                          Tap lightbulb or say “hint”
                        </p>
                      )}
                    </div>
                    <div className="fc-v-flip-hint">
                      <span>↻ flip</span>
                    </div>
                  </div>

                  {/* BACK — Bold Orange Gradient Glass with Structured Legal Layout */}
                  <div className="fc-v-face fc-v-back">
                    <div className="fc-v-corner fc-v-corner-tl" />
                    <div className="fc-v-corner fc-v-corner-br" />
                    <div className="fc-v-label">Answer</div>
                    <div className="fc-v-scroll-body">
                      <div className="fc-v-text">
                        {renderStructuredLegalAnswer(card.back)}
                      </div>
                      {card.authority && (
                        <p className="fc-v-authority">{card.authority}</p>
                      )}
                      {card.takeaway && (
                        <p className="fc-v-takeaway">Key: {card.takeaway}</p>
                      )}
                      {cardGrade && (
                        <div className="mt-3 w-full text-left rounded-xl bg-black/15 border border-black/20 px-2.5 py-2 text-[11.5px] text-[#1a0e00]">
                          <div className="font-bold">
                            Voice check: {cardGrade.score}%{" "}
                            {cardGrade.correct ? "— Passed" : "— Review"}
                          </div>
                          {cardGrade.missedPoints.length > 0 && (
                            <div className="mt-1 text-[11px]">
                              <span className="font-semibold">Missed: </span>
                              {cardGrade.missedPoints.join(" · ")}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                    <div className="fc-v-flip-hint">
                      <span>↻ flip back</span>
                    </div>
                  </div>
                </div>
              </div>

              {/* Compact Anki Self-Rating Strip shown when card is flipped */}
              {isFlipped && (
                <div
                  className="mt-3 w-full max-w-[390px] grid grid-cols-4 gap-1.5 z-10"
                  onClick={(e) => e.stopPropagation()}
                >
                  {(
                    [
                      { id: "again" as const, label: "Again", cls: "text-[#F87171] border-[#EF4444]/40" },
                      { id: "hard" as const, label: "Hard", cls: "text-[#FBBF24] border-[#FBBF24]/40" },
                      { id: "good" as const, label: "Good", cls: "text-[#4ADE80] border-[#22C55E]/40" },
                      { id: "easy" as const, label: "Easy", cls: "text-[#60A5FA] border-[#60A5FA]/40" },
                    ] as const
                  ).map((r) => (
                    <button
                      key={r.id}
                      type="button"
                      onClick={() => handleManualRate(card, r.id, idx)}
                      className={`h-9 rounded-xl bg-[#101012]/90 border ${r.cls} text-[11.5px] font-bold flex flex-col items-center justify-center leading-tight cursor-pointer backdrop-blur-md hover:bg-[#1a1a20]`}
                    >
                      <span>{r.label}</span>
                      <span className="text-[9.5px] font-legal-mono opacity-75">
                        {studyMode === "cram"
                          ? "cram"
                          : previewIntervalLabel(card, r.id)}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Reels-Style Side Action Rail */}
      {currentCard && (
        <div className="fc-v-rail" aria-label="Card quick actions">
          <button
            type="button"
            title="Replay audio"
            aria-label="Replay card audio"
            onClick={replayCurrentAudio}
            className="fc-v-rail-btn"
          >
            <Volume2 className="w-4 h-4" />
          </button>

          <button
            type="button"
            title="Show hint (H)"
            aria-label="Toggle hint"
            disabled={!currentCard.hint}
            onClick={() => {
              triggerHaptic(8);
              toggleHint(currentCard.id);
            }}
            className={`fc-v-rail-btn ${hintVisibleIds.has(currentCard.id) ? "is-on" : ""}`}
          >
            <Lightbulb className="w-4 h-4" />
          </button>

          <button
            type="button"
            title="Flag / bookmark card"
            aria-label="Flag card"
            onClick={() => {
              triggerHaptic(8);
              onSetFlag(
                deck.id,
                currentCard.id,
                ((currentCard.flag + 1) % 4) as CardFlag
              );
            }}
            className={`fc-v-rail-btn ${currentCard.flag > 0 ? "is-on" : ""}`}
          >
            <Flag
              className={`w-4 h-4 ${
                currentCard.flag === 1
                  ? "text-[#EF4444] fill-[#EF4444]"
                  : currentCard.flag === 2
                  ? "text-[#FF8A00] fill-[#FF8A00]"
                  : currentCard.flag === 3
                  ? "text-[#22C55E] fill-[#22C55E]"
                  : ""
              }`}
            />
          </button>

          <button
            type="button"
            title="AI Explain more"
            aria-label="Explain this card with AI"
            disabled={refiningAction !== null}
            onClick={() => void handleAiRefine(currentCard, "expand")}
            className="fc-v-rail-btn"
          >
            {refiningAction === "expand" ? (
              <Loader2 className="w-4 h-4 animate-spin text-[#FFB02E]" />
            ) : (
              <Sparkles className="w-4 h-4" />
            )}
          </button>

          <button
            type="button"
            title="Turn into a Problem Question"
            aria-label="Turn card into a problem question"
            disabled={refiningAction !== null}
            onClick={() => void handleAiRefine(currentCard, "scenario")}
            className="fc-v-rail-btn"
          >
            {refiningAction === "scenario" ? (
              <Loader2 className="w-4 h-4 animate-spin text-[#FFB02E]" />
            ) : (
              <Scale className="w-4 h-4" />
            )}
          </button>

          <button
            type="button"
            title="Edit card (E)"
            aria-label="Edit card"
            onClick={() => setEditingCard(currentCard)}
            className="fc-v-rail-btn"
          >
            <Edit3 className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Desktop Scroll Dots */}
      {sessionCards.length > 1 && (
        <div className="fc-v-dots hidden md:flex" aria-hidden="true">
          {Array.from({ length: maxDots }, (_, dotIdx) => {
            const mappedActive = Math.min(
              maxDots - 1,
              Math.floor(
                (activeIndex / Math.max(1, sessionCards.length - 1)) *
                  (maxDots - 1)
              )
            );
            return (
              <div
                key={dotIdx}
                className={`fc-v-dot ${dotIdx === mappedActive ? "is-active" : ""}`}
              />
            );
          })}
        </div>
      )}

      {/* One-Tap Undo Toast */}
      {undoToast && canUndo && (
        <div className="fixed left-4 bottom-28 md:bottom-8 z-40 px-3.5 py-2 rounded-full bg-[#18181C]/95 border border-white/[0.16] text-[12px] text-[#F4F4F5] inline-flex items-center gap-2.5 shadow-xl backdrop-blur-md">
          <span>{undoToast}</span>
          <button
            type="button"
            onClick={handleTriggerUndo}
            className="text-[#FFB02E] font-bold inline-flex items-center gap-1 cursor-pointer hover:underline"
          >
            <Undo2 className="w-3.5 h-3.5" />
            <span>Undo</span>
          </button>
        </div>
      )}

      {/* Voice HUD — Live Transcript + Status + Glowing Mic Orb */}
      <div className="fc-v-hud">
        {liveTranscript && (
          <div className="px-3.5 py-1 rounded-full bg-black/75 border border-white/15 text-[12px] text-[#E4E4E7] max-w-[88vw] truncate backdrop-blur-md">
            “{liveTranscript}”
          </div>
        )}

        <div
          className={`fc-v-status inline-flex items-center gap-2 ${
            voiceTone === "listening" || voiceTone === "autoplay" || voiceTone === "grading"
              ? "is-listening"
              : voiceTone === "correct"
              ? "is-correct"
              : voiceTone === "wrong"
              ? "is-wrong"
              : ""
          }`}
        >
          {(voiceTone === "listening" || voiceTone === "autoplay") && (
            <Volume2 className="w-3.5 h-3.5 shrink-0" />
          )}
          {voiceTone === "grading" && (
            <Loader2 className="w-3.5 h-3.5 shrink-0 animate-spin" />
          )}
          {voiceTone === "correct" && (
            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
          )}
          {voiceTone === "wrong" && <XCircle className="w-3.5 h-3.5 shrink-0" />}
          <span className="truncate">{voiceText}</span>
        </div>

        <button
          type="button"
          onClick={toggleVoice}
          aria-label={
            voiceActive
              ? "Stop voice reading"
              : "Activate microphone and read all cards"
          }
          title={
            !recognitionSupported
              ? "Read cards aloud"
              : voiceActive
              ? "Tap to pause mic (M)"
              : "Tap mic to read & listen (M)"
          }
          className={`fc-v-mic ${voiceActive ? "is-active" : ""}`}
        >
          {voiceActive ? (
            <Mic className="w-6 h-6" />
          ) : (
            <MicOff className="w-5 h-5" />
          )}
        </button>
      </div>

      {/* Edit Card Modal */}
      {editingCard && (
        <CardEditorModal
          initialCard={editingCard}
          onClose={() => setEditingCard(null)}
          onSave={(data) => onUpdateCard(deck.id, editingCard.id, data)}
        />
      )}

      {/* AI Explain / Problem Question Preview Modal */}
      {refinePreview && (
        <div
          className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-lg max-h-[88dvh] overflow-y-auto bg-[#121215] border border-[#FF8A00]/35 rounded-2xl p-5 flex flex-col gap-4">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                {refinePreview.action === "scenario" ? (
                  <Scale className="w-4 h-4 text-[#FF8A00]" />
                ) : (
                  <Sparkles className="w-4 h-4 text-[#FF8A00]" />
                )}
                <h2 className="text-[15px] font-bold text-[#F4F4F5]">
                  {refinePreview.action === "scenario"
                    ? "Problem Question Variant"
                    : "Expanded Legal Explanation"}
                </h2>
              </div>
              <button
                type="button"
                aria-label="Close preview"
                onClick={() => setRefinePreview(null)}
                className="w-7 h-7 flex items-center justify-center text-[#71717A] hover:text-[#F4F4F5] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div className="p-3.5 rounded-xl bg-[#09090B] border border-white/[0.08]">
                <span className="text-[10.5px] font-bold uppercase tracking-wider text-[#FFB02E]">
                  {refinePreview.result.cardType} · Front
                </span>
                <p className="mt-1.5 font-legal-serif text-[14.5px] text-[#F4F4F5] leading-relaxed">
                  {refinePreview.result.front}
                </p>
              </div>
              <div className="p-3.5 rounded-xl bg-[#09090B] border border-[#FF8A00]/25">
                <span className="text-[10.5px] font-bold uppercase tracking-wider text-[#FFB02E]">
                  Answer
                </span>
                <div className="mt-1.5 font-legal-serif text-[14px] text-[#E4E4E7] leading-relaxed whitespace-pre-line">
                  {refinePreview.result.back}
                </div>
                {refinePreview.result.authority && (
                  <p className="mt-2.5 pt-2 border-t border-white/[0.08] font-legal-serif italic text-[12.5px] text-[#FFB02E]">
                    {refinePreview.result.authority}
                  </p>
                )}
              </div>
            </div>

            <div className="flex flex-wrap justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setRefinePreview(null)}
                className="fc-anki-btn h-9 px-3.5 text-[12.5px] cursor-pointer"
              >
                Close
              </button>
              <button
                type="button"
                onClick={() => {
                  onAddCompanionCard(deck.id, refinePreview.result);
                  setRefinePreview(null);
                  showUndoToast("Added as new card in deck");
                }}
                className="fc-anki-btn h-9 px-3.5 text-[12.5px] border-[#FF8A00]/40 text-[#FFB02E] cursor-pointer"
              >
                Add as New Card
              </button>
              <button
                type="button"
                onClick={() => {
                  onUpdateCard(deck.id, refinePreview.cardId, refinePreview.result);
                  setRefinePreview(null);
                  showUndoToast("Updated current card");
                }}
                className="fc-primary-btn h-9 px-4 text-[12.5px] cursor-pointer"
              >
                Replace Card
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

import { useCallback, useEffect, useRef, useState } from "react";
import { onAuthStateChanged, type User } from "firebase/auth";
import { Share2, X } from "lucide-react";
import { generateFlashcardDeck, type GeneratedCardPayload } from "./api/flashcards";
import { AddView } from "./components/AddView";
import { BrowseView } from "./components/BrowseView";
import { DecksView } from "./components/DecksView";
import { Header } from "./components/Header";
import { OfflineIndicator } from "./components/OfflineIndicator";
import { StatsView } from "./components/StatsView";
import { StudyView } from "./components/StudyView";
import { auth, signInWithGoogle, signOutUser } from "./firebase";
import {
  deleteCardFromCloud,
  deleteDeckFromCloud,
  deleteReviewLogFromCloud,
  ensureUserProfile,
  loadCloudSnapshot,
  logReviewToCloud,
  syncCardToCloud,
  syncDailyGoalToCloud,
  syncDeckToCloud,
  updateDeckMetaInCloud,
} from "./services/cloudSync";
import {
  STARTER_TOPICS,
  type AddMode,
  type AppView,
  type CardFlag,
  type CardType,
  type FlashcardDeck,
  type GenerationMode,
  type ReviewLogEntry,
  type StudyMode,
  type StudyRating,
  type UndoSnapshot,
} from "./types";
import { decodeDeckShareCode } from "./utils/shareDeck";
import { applyAnkiRating, createCardId } from "./utils/spacedRepetition";
import {
  createDeckFromCards,
  loadDailyGoal,
  loadDecks,
  loadReviewLogs,
  makeNewCard,
  parseImportedDeck,
  saveDailyGoal,
  saveDecks,
  saveReviewLogs,
} from "./utils/storage";

export default function App() {
  const [decks, setDecks] = useState<FlashcardDeck[]>(() => loadDecks());
  const [reviewLogs, setReviewLogs] = useState<ReviewLogEntry[]>(() =>
    loadReviewLogs()
  );
  const [dailyGoal, setDailyGoal] = useState<number>(() => loadDailyGoal());

  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [syncNotice, setSyncNotice] = useState<string | null>(null);

  const [activeView, setActiveView] = useState<AppView>("decks");
  const [addMode, setAddMode] = useState<AddMode>("ai");
  const [activeDeckId, setActiveDeckId] = useState<string | null>(null);
  const [studyMode, setStudyMode] = useState<StudyMode>("due");
  const [autoStartVoice, setAutoStartVoice] = useState(false);
  const [undoStack, setUndoStack] = useState<UndoSnapshot[]>([]);

  const [pendingSharedDeck, setPendingSharedDeck] = useState<FlashcardDeck | null>(
    null
  );

  const [starterDraft, setStarterDraft] = useState<{
    prompt: string;
    course: string;
    focusFormat: string;
  } | null>(null);

  const [isGenerating, setIsGenerating] = useState(false);
  const [genError, setGenError] = useState<string | null>(null);

  const decksRef = useRef(decks);
  const logsRef = useRef(reviewLogs);
  const goalRef = useRef(dailyGoal);
  const userRef = useRef<User | null>(null);

  useEffect(() => {
    decksRef.current = decks;
    saveDecks(decks);
  }, [decks]);

  useEffect(() => {
    logsRef.current = reviewLogs;
    saveReviewLogs(reviewLogs);
  }, [reviewLogs]);

  useEffect(() => {
    goalRef.current = dailyGoal;
    saveDailyGoal(dailyGoal);
  }, [dailyGoal]);

  useEffect(() => {
    userRef.current = user;
  }, [user]);

  const showNotice = useCallback((msg: string) => {
    setSyncNotice(msg);
    window.setTimeout(() => {
      setSyncNotice((prev) => (prev === msg ? null : prev));
    }, 3400);
  }, []);

  const performCloudSync = useCallback(
    async (signedInUser: User) => {
      setSyncing(true);
      try {
        const profile = await ensureUserProfile(signedInUser, goalRef.current);
        const cloud = await loadCloudSnapshot(signedInUser.uid);

        // Merge local + cloud decks safely by ID so no deck is lost
        const cloudDeckMap = new Map(cloud.decks.map((d) => [d.id, d]));
        const localOnlyDecks = decksRef.current.filter((d) => !cloudDeckMap.has(d.id));

        // Upload any local-only decks up to cloud
        for (const localDeck of localOnlyDecks) {
          await syncDeckToCloud(signedInUser.uid, localDeck);
        }

        const mergedDecks = [...localOnlyDecks, ...cloud.decks].sort(
          (a, b) => b.updatedAt - a.updatedAt
        );

        // Merge review logs by ID
        const logMap = new Map<string, ReviewLogEntry>();
        for (const entry of cloud.reviewLogs) logMap.set(entry.id, entry);
        for (const entry of logsRef.current) {
          if (!logMap.has(entry.id)) {
            logMap.set(entry.id, entry);
          }
        }
        const mergedLogs = Array.from(logMap.values())
          .sort((a, b) => a.timestamp - b.timestamp)
          .slice(-5000);

        setDecks(mergedDecks);
        setReviewLogs(mergedLogs);
        setDailyGoal(profile.dailyGoal);
        showNotice(
          localOnlyDecks.length > 0
            ? `Synced ${mergedDecks.length} decks (${localOnlyDecks.length} backed up)`
            : `Synced ${mergedDecks.length} decks from cloud`
        );
      } catch (err) {
        console.error("Cloud sync failed:", err);
        showNotice("Cloud sync unavailable right now — local decks safe");
      } finally {
        setSyncing(false);
      }
    },
    [showNotice]
  );

  // Auth readiness gate & initial cloud sync on sign-in
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      if (nextUser) {
        void performCloudSync(nextUser);
      }
    });
    return unsubscribe;
  }, [performCloudSync]);

  // Detect shared deck links (#import=...) on initial load
  useEffect(() => {
    if (typeof window === "undefined") return;
    if (window.location.hash.startsWith("#import=")) {
      const decoded = decodeDeckShareCode(window.location.hash);
      if (decoded) {
        setPendingSharedDeck(decoded);
      }
      window.history.replaceState(
        null,
        "",
        window.location.pathname + window.location.search
      );
    }
  }, []);

  const handleSignIn = async () => {
    try {
      await signInWithGoogle();
    } catch (err) {
      console.error("Sign-in cancelled or failed:", err);
      showNotice("Sign-in was cancelled");
    }
  };

  const handleSignOut = async () => {
    await signOutUser();
    showNotice("Signed out — local decks kept on this device");
  };

  const handleChangeDailyGoal = (goal: number) => {
    const safe = Math.max(5, Math.min(200, Math.round(goal) || 20));
    setDailyGoal(safe);
    if (userRef.current) {
      void syncDailyGoalToCloud(userRef.current, safe).catch(console.error);
    }
  };

  const activeDeck =
    decks.find((d) => d.id === activeDeckId) ?? decks[0] ?? null;

  const handleStudyDeck = (
    deckId: string,
    startVoice = true,
    mode: StudyMode = "due"
  ) => {
    setActiveDeckId(deckId);
    setStudyMode(mode);
    setAutoStartVoice(startVoice);
    setActiveView("study");
    window.scrollTo({ top: 0 });
  };

  const handleCreateDeck = (title: string, course: string) => {
    const deck = createDeckFromCards({
      title,
      course,
      summary: "",
      jurisdiction: "Nigerian Law",
      difficulty: "Intermediate",
      cards: [],
    });
    setDecks((prev) => [deck, ...prev]);
    if (userRef.current) {
      void syncDeckToCloud(userRef.current.uid, deck).catch(console.error);
    }
  };

  const handleUpdateDeckOptions = (
    deckId: string,
    title: string,
    newPerDay: number
  ) => {
    let updated: FlashcardDeck | null = null;
    setDecks((prev) =>
      prev.map((d) => {
        if (d.id !== deckId) return d;
        updated = { ...d, title, newPerDay, updatedAt: Date.now() };
        return updated;
      })
    );
    if (updated && userRef.current) {
      void updateDeckMetaInCloud(userRef.current.uid, updated).catch(console.error);
    }
  };

  const handleResetDeckProgress = (deckId: string) => {
    const now = Date.now();
    let updatedDeck: FlashcardDeck | null = null;
    setDecks((prev) =>
      prev.map((d) => {
        if (d.id !== deckId) return d;
        updatedDeck = {
          ...d,
          updatedAt: now,
          cards: d.cards.map((c) => ({
            ...c,
            queue: "new",
            learningStep: 0,
            repetitions: 0,
            lapses: 0,
            intervalDays: 0,
            easeFactor: 2.5,
            dueAt: now,
            lastReviewedAt: null,
            lastRating: null,
          })),
        };
        return updatedDeck;
      })
    );
    if (updatedDeck && userRef.current) {
      void syncDeckToCloud(userRef.current.uid, updatedDeck).catch(console.error);
    }
  };

  const handleDeleteDeck = (deckId: string) => {
    const target = decks.find((d) => d.id === deckId);
    setDecks((prev) => prev.filter((d) => d.id !== deckId));
    if (activeDeckId === deckId) setActiveDeckId(null);
    if (target && userRef.current) {
      void deleteDeckFromCloud(
        userRef.current.uid,
        deckId,
        target.cards.map((c) => c.id)
      ).catch(console.error);
    }
  };

  const handleImportFile = (rawText: string, fileName: string): string | null => {
    const imported = parseImportedDeck(rawText, fileName);
    if (!imported) {
      return "Could not parse deck file. Use an Anki TSV (.txt) or JSON backup.";
    }
    setDecks((prev) => [imported, ...prev]);
    if (userRef.current) {
      void syncDeckToCloud(userRef.current.uid, imported).catch(console.error);
    }
    return null;
  };

  const handleImportShareCode = (rawCode: string): string | null => {
    const imported = decodeDeckShareCode(rawCode);
    if (!imported) {
      return "Could not read that share link or code. Please check you copied the entire link.";
    }
    setDecks((prev) => [imported, ...prev]);
    if (userRef.current) {
      void syncDeckToCloud(userRef.current.uid, imported).catch(console.error);
    }
    return null;
  };

  const handleAddManualCard = (
    deckId: string,
    cardData: {
      cardType: CardType;
      front: string;
      back: string;
      authority: string;
      hint: string;
      takeaway: string;
      tags?: string[];
    }
  ) => {
    const newCard = makeNewCard(cardData);
    setDecks((prev) =>
      prev.map((d) =>
        d.id === deckId
          ? { ...d, updatedAt: Date.now(), cards: [...d.cards, newCard] }
          : d
      )
    );
    if (userRef.current) {
      void syncCardToCloud(userRef.current.uid, deckId, newCard, true).catch(
        console.error
      );
    }
  };

  const handleAddCompanionCard = (
    deckId: string,
    cardData: GeneratedCardPayload
  ) => {
    handleAddManualCard(deckId, cardData);
  };

  const handleCreateDeckAndAddCard = (
    title: string,
    course: string,
    cardData: {
      cardType: CardType;
      front: string;
      back: string;
      authority: string;
      hint: string;
      takeaway: string;
      tags?: string[];
    }
  ): string => {
    const deck = createDeckFromCards({
      title,
      course,
      summary: "",
      jurisdiction: "Nigerian Law",
      difficulty: "Intermediate",
      cards: [cardData],
    });
    setDecks((prev) => [deck, ...prev]);
    if (userRef.current) {
      void syncDeckToCloud(userRef.current.uid, deck).catch(console.error);
    }
    return deck.id;
  };

  const handleGenerateAi = async (payload: {
    targetDeckId: string | "new";
    mode: GenerationMode;
    prompt: string;
    course: string;
    focusFormat: string;
    difficulty: string;
    jurisdiction: string;
    count: number;
    attachment?: { name: string; mimeType: string; data: string } | null;
  }): Promise<FlashcardDeck | null> => {
    setIsGenerating(true);
    setGenError(null);
    try {
      const response = await generateFlashcardDeck({
        mode: payload.mode,
        prompt: payload.prompt,
        course: payload.course,
        focusFormat: payload.focusFormat,
        difficulty: payload.difficulty,
        jurisdiction: payload.jurisdiction,
        count: payload.count,
        attachment: payload.attachment,
      });

      if (payload.targetDeckId !== "new") {
        const addedCards = response.cards.map((c) => makeNewCard(c));
        let updatedTarget: FlashcardDeck | null = null;
        setDecks((prev) =>
          prev.map((d) => {
            if (d.id !== payload.targetDeckId) return d;
            updatedTarget = {
              ...d,
              updatedAt: Date.now(),
              cards: [...d.cards, ...addedCards],
            };
            return updatedTarget;
          })
        );
        if (updatedTarget && userRef.current) {
          for (const card of addedCards) {
            void syncCardToCloud(
              userRef.current.uid,
              payload.targetDeckId,
              card,
              true
            ).catch(console.error);
          }
        }
        return updatedTarget;
      }

      const newDeck = createDeckFromCards({
        title: response.title,
        course: response.course,
        summary: response.summary,
        jurisdiction: response.jurisdiction,
        difficulty: response.difficulty,
        cards: response.cards,
      });
      setDecks((prev) => [newDeck, ...prev]);
      setActiveDeckId(newDeck.id);
      if (userRef.current) {
        void syncDeckToCloud(userRef.current.uid, newDeck).catch(console.error);
      }
      return newDeck;
    } catch (err) {
      setGenError(
        err instanceof Error
          ? err.message
          : "Unable to generate flashcards right now."
      );
      return null;
    } finally {
      setIsGenerating(false);
    }
  };

  const handleRateCard = (
    deckId: string,
    cardId: string,
    rating: StudyRating,
    durationMs: number,
    sessionIndex: number,
    options?: { skipSchedule?: boolean }
  ) => {
    const deck = decks.find((d) => d.id === deckId);
    const prevCard = deck?.cards.find((c) => c.id === cardId);
    if (!prevCard) return;

    const now = Date.now();
    const skipSchedule = Boolean(options?.skipSchedule);
    const updatedCard = skipSchedule
      ? prevCard
      : applyAnkiRating(prevCard, rating, now);

    const logEntry: ReviewLogEntry = {
      id: createCardId(),
      deckId,
      cardId,
      rating,
      timestamp: now,
      durationMs,
      previousQueue: prevCard.queue,
      newIntervalDays: updatedCard.intervalDays,
    };

    setUndoStack((prev) => [
      ...prev.slice(-19),
      {
        deckId,
        previousCard: { ...prevCard },
        reviewLogId: logEntry.id,
        sessionIndex,
      },
    ]);

    if (!skipSchedule) {
      setDecks((prev) =>
        prev.map((d) =>
          d.id === deckId
            ? {
                ...d,
                updatedAt: now,
                cards: d.cards.map((c) => (c.id === cardId ? updatedCard : c)),
              }
            : d
        )
      );
    }
    setReviewLogs((prev) => [...prev, logEntry]);

    if (userRef.current) {
      if (!skipSchedule) {
        void syncCardToCloud(userRef.current.uid, deckId, updatedCard).catch(
          console.error
        );
      }
      void logReviewToCloud(userRef.current.uid, logEntry).catch(console.error);
    }
  };

  const handleUndoLastRating = (): boolean => {
    if (undoStack.length === 0) return false;
    const last = undoStack[undoStack.length - 1];
    setUndoStack((prev) => prev.slice(0, -1));
    setDecks((prev) =>
      prev.map((d) =>
        d.id === last.deckId
          ? {
              ...d,
              cards: d.cards.map((c) =>
                c.id === last.previousCard.id ? last.previousCard : c
              ),
            }
          : d
      )
    );
    setReviewLogs((prev) => prev.filter((l) => l.id !== last.reviewLogId));
    if (userRef.current) {
      void syncCardToCloud(
        userRef.current.uid,
        last.deckId,
        last.previousCard
      ).catch(console.error);
      void deleteReviewLogFromCloud(userRef.current.uid, last.reviewLogId).catch(
        console.error
      );
    }
    return true;
  };

  const handleUpdateCard = (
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
  ) => {
    let nextCard: FlashcardDeck["cards"][number] | null = null;
    setDecks((prev) =>
      prev.map((d) =>
        d.id === deckId
          ? {
              ...d,
              updatedAt: Date.now(),
              cards: d.cards.map((c) => {
                if (c.id !== cardId) return c;
                nextCard = { ...c, ...data };
                return nextCard;
              }),
            }
          : d
      )
    );
    if (nextCard && userRef.current) {
      void syncCardToCloud(userRef.current.uid, deckId, nextCard).catch(
        console.error
      );
    }
  };

  const handleMoveCard = (fromDeckId: string, toDeckId: string, cardId: string) => {
    if (fromDeckId === toDeckId) return;
    const fromDeck = decks.find((d) => d.id === fromDeckId);
    const card = fromDeck?.cards.find((c) => c.id === cardId);
    if (!card) return;
    const now = Date.now();
    setDecks((prev) =>
      prev.map((d) => {
        if (d.id === fromDeckId) {
          return {
            ...d,
            updatedAt: now,
            cards: d.cards.filter((c) => c.id !== cardId),
          };
        }
        if (d.id === toDeckId) {
          return { ...d, updatedAt: now, cards: [...d.cards, card] };
        }
        return d;
      })
    );
    if (userRef.current) {
      void deleteCardFromCloud(userRef.current.uid, fromDeckId, cardId).catch(
        console.error
      );
      void syncCardToCloud(userRef.current.uid, toDeckId, card, true).catch(
        console.error
      );
    }
  };

  const handleDeleteCards = (items: Array<{ deckId: string; cardId: string }>) => {
    const byDeck = new Map<string, Set<string>>();
    for (const item of items) {
      if (!byDeck.has(item.deckId)) byDeck.set(item.deckId, new Set());
      byDeck.get(item.deckId)!.add(item.cardId);
    }
    const now = Date.now();
    setDecks((prev) =>
      prev.map((d) => {
        const drop = byDeck.get(d.id);
        if (!drop) return d;
        return {
          ...d,
          updatedAt: now,
          cards: d.cards.filter((c) => !drop.has(c.id)),
        };
      })
    );
    if (userRef.current) {
      for (const item of items) {
        void deleteCardFromCloud(
          userRef.current.uid,
          item.deckId,
          item.cardId
        ).catch(console.error);
      }
    }
  };

  const handleToggleSuspendBulk = (
    items: Array<{ deckId: string; cardId: string }>
  ) => {
    const byDeck = new Map<string, Set<string>>();
    for (const item of items) {
      if (!byDeck.has(item.deckId)) byDeck.set(item.deckId, new Set());
      byDeck.get(item.deckId)!.add(item.cardId);
    }
    const changed: Array<{ deckId: string; card: FlashcardDeck["cards"][number] }> = [];
    const now = Date.now();
    setDecks((prev) =>
      prev.map((d) => {
        const target = byDeck.get(d.id);
        if (!target) return d;
        return {
          ...d,
          updatedAt: now,
          cards: d.cards.map((c) => {
            if (!target.has(c.id)) return c;
            const next = { ...c, suspended: !c.suspended };
            changed.push({ deckId: d.id, card: next });
            return next;
          }),
        };
      })
    );
    if (userRef.current) {
      for (const item of changed) {
        void syncCardToCloud(userRef.current.uid, item.deckId, item.card).catch(
          console.error
        );
      }
    }
  };

  const handleResetCard = (deckId: string, cardId: string) => {
    const now = Date.now();
    let updatedCard: FlashcardDeck["cards"][number] | null = null;
    setDecks((prev) =>
      prev.map((d) =>
        d.id === deckId
          ? {
              ...d,
              updatedAt: now,
              cards: d.cards.map((c) => {
                if (c.id !== cardId) return c;
                updatedCard = {
                  ...c,
                  queue: "new",
                  learningStep: 0,
                  repetitions: 0,
                  lapses: 0,
                  intervalDays: 0,
                  easeFactor: 2.5,
                  dueAt: now,
                  lastReviewedAt: null,
                  lastRating: null,
                  suspended: false,
                };
                return updatedCard;
              }),
            }
          : d
      )
    );
    if (updatedCard && userRef.current) {
      void syncCardToCloud(userRef.current.uid, deckId, updatedCard).catch(
        console.error
      );
    }
  };

  const handleSetFlag = (deckId: string, cardId: string, flag: CardFlag) => {
    let updatedCard: FlashcardDeck["cards"][number] | null = null;
    setDecks((prev) =>
      prev.map((d) =>
        d.id === deckId
          ? {
              ...d,
              cards: d.cards.map((c) => {
                if (c.id !== cardId) return c;
                updatedCard = { ...c, flag };
                return updatedCard;
              }),
            }
          : d
      )
    );
    if (updatedCard && userRef.current) {
      void syncCardToCloud(userRef.current.uid, deckId, updatedCard).catch(
        console.error
      );
    }
  };

  const handleOpenAiWithStarter = (starter: (typeof STARTER_TOPICS)[number]) => {
    setStarterDraft({
      prompt: starter.prompt,
      course: starter.course,
      focusFormat: starter.focusFormat,
    });
    setAddMode("ai");
    setActiveView("add");
  };

  return (
    <div className="min-h-dvh bg-[#070708] text-[#F4F4F5] flex flex-col">
      <Header
        activeView={activeView}
        onNavigate={(view) => {
          setActiveView(view);
          window.scrollTo({ top: 0 });
        }}
        onOpenAiGenerate={() => {
          setAddMode("ai");
          setActiveView("add");
          window.scrollTo({ top: 0 });
        }}
        user={user}
        authReady={authReady}
        syncing={syncing}
        onSignIn={() => void handleSignIn()}
        onSignOut={() => void handleSignOut()}
        onSyncNow={() => {
          if (user) void performCloudSync(user);
        }}
      />
      <OfflineIndicator />

      {syncNotice && (
        <div
          role="status"
          className="no-print fixed bottom-16 md:bottom-5 right-4 z-40 px-3.5 py-2 rounded-full bg-[#16161B]/95 border border-[#FF8A00]/35 text-[12px] font-medium text-[#FFE6C4] shadow-xl backdrop-blur-md"
        >
          {syncNotice}
        </div>
      )}

      <main className="flex-1 w-full">
        {activeView === "decks" && (
          <DecksView
            decks={decks}
            reviewLogs={reviewLogs}
            dailyGoal={dailyGoal}
            onChangeDailyGoal={handleChangeDailyGoal}
            onStudyDeck={handleStudyDeck}
            onCreateDeck={handleCreateDeck}
            onUpdateDeckOptions={handleUpdateDeckOptions}
            onResetDeckProgress={handleResetDeckProgress}
            onDeleteDeck={handleDeleteDeck}
            onImportFile={handleImportFile}
            onImportShareCode={handleImportShareCode}
            onOpenAiWithStarter={handleOpenAiWithStarter}
            onOpenAiEmpty={() => {
              setAddMode("ai");
              setActiveView("add");
            }}
          />
        )}

        {activeView === "add" && (
          <AddView
            mode={addMode}
            onModeChange={setAddMode}
            decks={decks}
            isGenerating={isGenerating}
            genError={genError}
            onClearGenError={() => setGenError(null)}
            starterDraft={starterDraft}
            onConsumeStarterDraft={() => setStarterDraft(null)}
            onAddManualCard={handleAddManualCard}
            onCreateDeckAndAddCard={handleCreateDeckAndAddCard}
            onGenerateAi={handleGenerateAi}
            onStudyDeck={handleStudyDeck}
          />
        )}

        {activeView === "browse" && (
          <BrowseView
            decks={decks}
            onUpdateCard={handleUpdateCard}
            onMoveCard={handleMoveCard}
            onDeleteCards={handleDeleteCards}
            onToggleSuspendBulk={handleToggleSuspendBulk}
            onResetCard={handleResetCard}
            onSetFlag={handleSetFlag}
          />
        )}

        {activeView === "stats" && (
          <StatsView decks={decks} reviewLogs={reviewLogs} />
        )}

        {activeView === "study" && activeDeck && (
          <StudyView
            deck={activeDeck}
            studyMode={studyMode}
            autoStartVoice={autoStartVoice}
            onBackToDecks={() => {
              setAutoStartVoice(false);
              setActiveView("decks");
              window.scrollTo({ top: 0 });
            }}
            onRateCard={handleRateCard}
            onUndoLastRating={handleUndoLastRating}
            canUndo={undoStack.length > 0}
            onUpdateCard={handleUpdateCard}
            onAddCompanionCard={handleAddCompanionCard}
            onSetFlag={handleSetFlag}
            onOpenAddToDeck={() => {
              setAutoStartVoice(false);
              setAddMode("manual");
              setActiveView("add");
            }}
          />
        )}
      </main>

      {/* Shared Deck Import Confirmation Modal */}
      {pendingSharedDeck && (
        <div
          className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-sm bg-[#121215] border border-[#FF8A00]/35 rounded-xl p-5 flex flex-col gap-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Share2 className="w-4 h-4 text-[#FF8A00]" />
                <h2 className="text-[15px] font-bold text-[#F4F4F5]">
                  Import Shared Deck
                </h2>
              </div>
              <button
                type="button"
                aria-label="Close"
                onClick={() => setPendingSharedDeck(null)}
                className="w-7 h-7 flex items-center justify-center text-[#71717A] hover:text-[#F4F4F5] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-[13.5px] font-semibold text-[#FFE6C4]">
              {pendingSharedDeck.title}
            </p>
            <p className="text-[12.5px] text-[#A1A1AA]">
              {pendingSharedDeck.course} · {pendingSharedDeck.cards.length} cards
            </p>
            <div className="mt-2 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setPendingSharedDeck(null)}
                className="fc-anki-btn h-9 px-4 text-[13px] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  const imported = pendingSharedDeck;
                  setDecks((prev) => [imported, ...prev]);
                  if (userRef.current) {
                    void syncDeckToCloud(userRef.current.uid, imported).catch(
                      console.error
                    );
                  }
                  setPendingSharedDeck(null);
                  setActiveView("decks");
                }}
                className="fc-primary-btn h-9 px-4 text-[13px] cursor-pointer"
              >
                Add to My Decks
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

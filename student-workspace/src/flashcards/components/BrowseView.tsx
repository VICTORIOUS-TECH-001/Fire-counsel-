import { useMemo, useState } from "react";
import { Ban, Flag, RotateCcw, Search, Trash2 } from "lucide-react";
import {
  CARD_TYPE_LIST,
  type CardFlag,
  type CardType,
  type Flashcard,
  type FlashcardDeck,
} from "../types";
import { stripClozeSyntax } from "../utils/cloze";
import { formatDueLabel, formatIntervalShort } from "../utils/spacedRepetition";

interface BrowseViewProps {
  decks: FlashcardDeck[];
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
  onMoveCard: (fromDeckId: string, toDeckId: string, cardId: string) => void;
  onDeleteCards: (items: Array<{ deckId: string; cardId: string }>) => void;
  onToggleSuspendBulk: (items: Array<{ deckId: string; cardId: string }>) => void;
  onResetCard: (deckId: string, cardId: string) => void;
  onSetFlag: (deckId: string, cardId: string, flag: CardFlag) => void;
}

interface FlatRow {
  deckId: string;
  deckTitle: string;
  card: Flashcard;
}

type StateFilter = "all" | "new" | "learning" | "due" | "suspended" | "flagged";

const FLAG_DOT: Record<CardFlag, string> = {
  0: "bg-transparent border border-white/15",
  1: "bg-[#EF4444]",
  2: "bg-[#FF8A00]",
  3: "bg-[#22C55E]",
};

export function BrowseView({
  decks,
  onUpdateCard,
  onMoveCard,
  onDeleteCards,
  onToggleSuspendBulk,
  onResetCard,
  onSetFlag,
}: BrowseViewProps) {
  const [query, setQuery] = useState("");
  const [deckFilter, setDeckFilter] = useState("all");
  const [stateFilter, setStateFilter] = useState<StateFilter>("all");
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [checkedKeys, setCheckedKeys] = useState<Set<string>>(new Set());

  const rows = useMemo<FlatRow[]>(() => {
    const q = query.trim().toLowerCase();
    const now = Date.now();
    const out: FlatRow[] = [];

    for (const deck of decks) {
      if (deckFilter !== "all" && deck.id !== deckFilter) continue;
      for (const card of deck.cards) {
        if (stateFilter === "suspended" && !card.suspended) continue;
        if (stateFilter === "flagged" && card.flag === 0) continue;
        if (stateFilter === "new" && (card.suspended || card.queue !== "new")) continue;
        if (stateFilter === "learning" && (card.suspended || card.queue !== "learning")) continue;
        if (
          stateFilter === "due" &&
          (card.suspended || card.queue !== "review" || card.dueAt > now)
        ) {
          continue;
        }

        if (q) {
          const hay = `${card.front} ${card.back} ${card.authority} ${card.tags.join(" ")} ${deck.title}`.toLowerCase();
          if (!hay.includes(q)) continue;
        }
        out.push({ deckId: deck.id, deckTitle: deck.title, card });
      }
    }
    return out;
  }, [decks, deckFilter, stateFilter, query]);

  const activeRow = useMemo(() => {
    if (!selectedKey) return rows[0] ?? null;
    return rows.find((r) => `${r.deckId}::${r.card.id}` === selectedKey) ?? null;
  }, [rows, selectedKey]);

  const toggleChecked = (key: string) => {
    setCheckedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const checkedItems = Array.from(checkedKeys).map((k) => {
    const [deckId, cardId] = k.split("::");
    return { deckId, cardId };
  });

  return (
    <div className="max-w-[1160px] mx-auto px-4 sm:px-6 pt-5 pb-24 md:pb-10">
      {/* Search & Filter Toolbar */}
      <div className="flex flex-col sm:flex-row gap-2.5 mb-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-[#71717A] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search cards, authorities, or tags…"
            className="w-full h-9.5 pl-9 pr-3 rounded-lg bg-[#0F0F12] border border-white/[0.1] text-[13.5px] text-[#F4F4F5] placeholder:text-[#52525B] focus:border-[#FF8A00]"
          />
        </div>

        <select
          value={deckFilter}
          onChange={(e) => setDeckFilter(e.target.value)}
          aria-label="Filter by deck"
          className="h-9.5 px-3 rounded-lg bg-[#0F0F12] border border-white/[0.1] text-[13px] text-[#F4F4F5] sm:w-52"
        >
          <option value="all" className="bg-[#121215]">All Decks</option>
          {decks.map((d) => (
            <option key={d.id} value={d.id} className="bg-[#121215]">
              {d.title}
            </option>
          ))}
        </select>

        <select
          value={stateFilter}
          onChange={(e) => setStateFilter(e.target.value as StateFilter)}
          aria-label="Filter by queue state"
          className="h-9.5 px-3 rounded-lg bg-[#0F0F12] border border-white/[0.1] text-[13px] text-[#F4F4F5] sm:w-40"
        >
          <option value="all" className="bg-[#121215]">All States</option>
          <option value="new" className="bg-[#121215]">New</option>
          <option value="learning" className="bg-[#121215]">Learning</option>
          <option value="due" className="bg-[#121215]">Due</option>
          <option value="suspended" className="bg-[#121215]">Suspended</option>
          <option value="flagged" className="bg-[#121215]">Flagged</option>
        </select>
      </div>

      {/* Bulk actions */}
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3 text-[12px] text-[#71717A]">
        <span className="font-legal-mono">
          {rows.length} {rows.length === 1 ? "card" : "cards"}
          {checkedKeys.size > 0 && ` · ${checkedKeys.size} selected`}
        </span>
        {checkedKeys.size > 0 && (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                onToggleSuspendBulk(checkedItems);
                setCheckedKeys(new Set());
              }}
              className="fc-anki-btn h-7.5 px-2.5 text-[12px] inline-flex items-center gap-1 cursor-pointer"
            >
              <Ban className="w-3.5 h-3.5" />
              <span>Toggle Suspend</span>
            </button>
            <button
              type="button"
              onClick={() => {
                onDeleteCards(checkedItems);
                setCheckedKeys(new Set());
              }}
              className="h-7.5 px-2.5 rounded-lg bg-[#EF4444]/15 border border-[#EF4444]/35 text-[#FCA5A5] text-[12px] font-semibold inline-flex items-center gap-1 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Delete</span>
            </button>
          </div>
        )}
      </div>

      {/* Split Card Browser Table + Inspector */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        <div className="lg:col-span-7 bg-[#0F0F12] border border-white/[0.09] rounded-xl overflow-hidden">
          <div className="overflow-x-auto max-h-[540px] overflow-y-auto">
            <table className="w-full text-left border-collapse text-[12.5px]">
              <thead className="sticky top-0 bg-[#141418] border-b border-white/[0.09] text-[#A1A1AA] z-10">
                <tr>
                  <th className="w-9 px-3 py-2.5">
                    <span className="sr-only">Select</span>
                  </th>
                  <th className="px-2 py-2.5 font-semibold">Card</th>
                  <th className="px-2 py-2.5 font-semibold hidden sm:table-cell">Deck</th>
                  <th className="px-2 py-2.5 font-semibold text-right">Due</th>
                  <th className="px-3 py-2.5 font-semibold text-right hidden sm:table-cell">Int</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.05]">
                {rows.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-10 text-center text-[#71717A]">
                      No cards match your filter.
                    </td>
                  </tr>
                ) : (
                  rows.map((row) => {
                    const key = `${row.deckId}::${row.card.id}`;
                    const isSelected = activeRow && `${activeRow.deckId}::${activeRow.card.id}` === key;
                    return (
                      <tr
                        key={key}
                        onClick={() => setSelectedKey(key)}
                        className={`cursor-pointer transition-colors ${
                          isSelected
                            ? "bg-[#FF8A00]/12"
                            : "hover:bg-white/[0.04]"
                        } ${row.card.suspended ? "opacity-55" : ""}`}
                      >
                        <td
                          className="px-3 py-2"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <input
                            type="checkbox"
                            checked={checkedKeys.has(key)}
                            onChange={() => toggleChecked(key)}
                            className="accent-[#FF8A00] w-3.5 h-3.5 cursor-pointer"
                            aria-label="Select card"
                          />
                        </td>
                        <td className="px-2 py-2 max-w-[260px]">
                          <div className="flex items-center gap-2 min-w-0">
                            <span
                              className={`w-2 h-2 rounded-full shrink-0 ${FLAG_DOT[row.card.flag]}`}
                              aria-hidden="true"
                            />
                            <span className="truncate text-[#E4E4E7]">
                              {stripClozeSyntax(row.card.front)}
                            </span>
                          </div>
                        </td>
                        <td className="px-2 py-2 text-[#A1A1AA] truncate max-w-[140px] hidden sm:table-cell">
                          {row.deckTitle}
                        </td>
                        <td
                          className={`px-2 py-2 text-right font-legal-mono whitespace-nowrap ${
                            row.card.suspended
                              ? "text-[#71717A]"
                              : row.card.queue === "new"
                              ? "text-[#60A5FA]"
                              : row.card.queue === "learning"
                              ? "text-[#F87171]"
                              : "text-[#4ADE80]"
                          }`}
                        >
                          {formatDueLabel(row.card)}
                        </td>
                        <td className="px-3 py-2 text-right font-legal-mono text-[#A1A1AA] hidden sm:table-cell whitespace-nowrap">
                          {formatIntervalShort(row.card.intervalDays)}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Side / Bottom Card Inspector Editor */}
        <div className="lg:col-span-5 bg-[#0F0F12] border border-white/[0.09] rounded-xl p-4 sm:p-5">
          {!activeRow ? (
            <p className="text-[13.5px] text-[#71717A] py-8 text-center">
              Select a card to inspect or edit its fields.
            </p>
          ) : (
            <div className="flex flex-col gap-3.5">
              <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-white/[0.08]">
                <span className="text-[12px] font-legal-mono text-[#A1A1AA]">
                  Ease {Math.round(activeRow.card.easeFactor * 100)}% · Lapses {activeRow.card.lapses}
                </span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    title="Cycle flag"
                    onClick={() =>
                      onSetFlag(
                        activeRow.deckId,
                        activeRow.card.id,
                        ((activeRow.card.flag + 1) % 4) as CardFlag
                      )
                    }
                    className="w-8 h-8 rounded-md flex items-center justify-center hover:bg-white/[0.07] cursor-pointer"
                  >
                    <Flag
                      className={`w-3.5 h-3.5 ${
                        activeRow.card.flag === 1
                          ? "text-[#EF4444] fill-[#EF4444]"
                          : activeRow.card.flag === 2
                          ? "text-[#FF8A00] fill-[#FF8A00]"
                          : activeRow.card.flag === 3
                          ? "text-[#22C55E] fill-[#22C55E]"
                          : "text-[#71717A]"
                      }`}
                    />
                  </button>
                  <button
                    type="button"
                    title="Reset card to New"
                    onClick={() => onResetCard(activeRow.deckId, activeRow.card.id)}
                    className="w-8 h-8 rounded-md flex items-center justify-center text-[#A1A1AA] hover:text-[#FBBF24] hover:bg-white/[0.07] cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    title={activeRow.card.suspended ? "Unsuspend" : "Suspend"}
                    onClick={() =>
                      onToggleSuspendBulk([
                        { deckId: activeRow.deckId, cardId: activeRow.card.id },
                      ])
                    }
                    className="w-8 h-8 rounded-md flex items-center justify-center text-[#A1A1AA] hover:text-[#F4F4F5] hover:bg-white/[0.07] cursor-pointer"
                  >
                    <Ban className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    title="Delete card"
                    onClick={() =>
                      onDeleteCards([
                        { deckId: activeRow.deckId, cardId: activeRow.card.id },
                      ])
                    }
                    className="w-8 h-8 rounded-md flex items-center justify-center text-[#A1A1AA] hover:text-[#EF4444] hover:bg-white/[0.07] cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[11px] font-semibold text-[#A1A1AA] mb-1">
                    Type
                  </label>
                  <select
                    value={activeRow.card.cardType}
                    onChange={(e) =>
                      onUpdateCard(activeRow.deckId, activeRow.card.id, {
                        cardType: e.target.value as CardType,
                        front: activeRow.card.front,
                        back: activeRow.card.back,
                        authority: activeRow.card.authority,
                        hint: activeRow.card.hint,
                        takeaway: activeRow.card.takeaway,
                      })
                    }
                    className="w-full h-8.5 px-2 rounded-lg bg-[#08080A] border border-white/[0.1] text-[12.5px] text-[#F4F4F5]"
                  >
                    {CARD_TYPE_LIST.map((t) => (
                      <option key={t} value={t} className="bg-[#121215]">
                        {t}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[#A1A1AA] mb-1">
                    Deck
                  </label>
                  <select
                    value={activeRow.deckId}
                    onChange={(e) =>
                      onMoveCard(activeRow.deckId, e.target.value, activeRow.card.id)
                    }
                    className="w-full h-8.5 px-2 rounded-lg bg-[#08080A] border border-white/[0.1] text-[12.5px] text-[#F4F4F5]"
                  >
                    {decks.map((d) => (
                      <option key={d.id} value={d.id} className="bg-[#121215]">
                        {d.title}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-[#A1A1AA] mb-1">
                  Front
                </label>
                <textarea
                  rows={3}
                  value={activeRow.card.front}
                  onChange={(e) =>
                    onUpdateCard(activeRow.deckId, activeRow.card.id, {
                      cardType: activeRow.card.cardType,
                      front: e.target.value,
                      back: activeRow.card.back,
                      authority: activeRow.card.authority,
                      hint: activeRow.card.hint,
                      takeaway: activeRow.card.takeaway,
                    })
                  }
                  className="w-full p-2.5 rounded-lg bg-[#08080A] border border-white/[0.1] font-legal-serif text-[14px] text-[#F4F4F5] focus:border-[#FF8A00]"
                />
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-[#A1A1AA] mb-1">
                  Back
                </label>
                <textarea
                  rows={4}
                  value={activeRow.card.back}
                  onChange={(e) =>
                    onUpdateCard(activeRow.deckId, activeRow.card.id, {
                      cardType: activeRow.card.cardType,
                      front: activeRow.card.front,
                      back: e.target.value,
                      authority: activeRow.card.authority,
                      hint: activeRow.card.hint,
                      takeaway: activeRow.card.takeaway,
                    })
                  }
                  className="w-full p-2.5 rounded-lg bg-[#08080A] border border-white/[0.1] font-legal-serif text-[14px] text-[#F4F4F5] focus:border-[#FF8A00]"
                />
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-[#A1A1AA] mb-1">
                  Authority
                </label>
                <input
                  value={activeRow.card.authority}
                  onChange={(e) =>
                    onUpdateCard(activeRow.deckId, activeRow.card.id, {
                      cardType: activeRow.card.cardType,
                      front: activeRow.card.front,
                      back: activeRow.card.back,
                      authority: e.target.value,
                      hint: activeRow.card.hint,
                      takeaway: activeRow.card.takeaway,
                    })
                  }
                  className="w-full h-8.5 px-2.5 rounded-lg bg-[#08080A] border border-white/[0.1] text-[13px] text-[#FFB02E] focus:border-[#FF8A00]"
                />
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-[#A1A1AA] mb-1">
                  Hint
                </label>
                <input
                  value={activeRow.card.hint}
                  onChange={(e) =>
                    onUpdateCard(activeRow.deckId, activeRow.card.id, {
                      cardType: activeRow.card.cardType,
                      front: activeRow.card.front,
                      back: activeRow.card.back,
                      authority: activeRow.card.authority,
                      hint: e.target.value,
                      takeaway: activeRow.card.takeaway,
                    })
                  }
                  className="w-full h-8.5 px-2.5 rounded-lg bg-[#08080A] border border-white/[0.1] text-[13px] text-[#E4E4E7] focus:border-[#FF8A00]"
                />
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-[#A1A1AA] mb-1">
                  Takeaway
                </label>
                <input
                  value={activeRow.card.takeaway}
                  onChange={(e) =>
                    onUpdateCard(activeRow.deckId, activeRow.card.id, {
                      cardType: activeRow.card.cardType,
                      front: activeRow.card.front,
                      back: activeRow.card.back,
                      authority: activeRow.card.authority,
                      hint: activeRow.card.hint,
                      takeaway: e.target.value,
                    })
                  }
                  className="w-full h-8.5 px-2.5 rounded-lg bg-[#08080A] border border-white/[0.1] text-[13px] text-[#E4E4E7] focus:border-[#FF8A00]"
                />
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

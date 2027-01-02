import { useMemo } from "react";
import type { FlashcardDeck, ReviewLogEntry } from "../types";
import {
  DAY_MS,
  computeStreakDays,
  getTodayStats,
} from "../utils/spacedRepetition";

interface StatsViewProps {
  decks: FlashcardDeck[];
  reviewLogs: ReviewLogEntry[];
}

export function StatsView({ decks, reviewLogs }: StatsViewProps) {
  const now = Date.now();
  const today = getTodayStats(reviewLogs, now);
  const streak = computeStreakDays(reviewLogs, now);

  const cardBreakdown = useMemo(() => {
    let total = 0;
    let fresh = 0;
    let learning = 0;
    let young = 0;
    let mature = 0;
    let suspended = 0;

    for (const d of decks) {
      for (const c of d.cards) {
        total += 1;
        if (c.suspended) suspended += 1;
        else if (c.queue === "new") fresh += 1;
        else if (c.queue === "learning") learning += 1;
        else if (c.intervalDays >= 21) mature += 1;
        else young += 1;
      }
    }
    return { total, fresh, learning, young, mature, suspended };
  }, [decks]);

  const ratingCounts = useMemo(() => {
    const counts = { again: 0, hard: 0, good: 0, easy: 0 };
    for (const entry of reviewLogs) {
      counts[entry.rating] += 1;
    }
    return counts;
  }, [reviewLogs]);

  const last14Days = useMemo(() => {
    const startOfToday = new Date(now);
    startOfToday.setHours(0, 0, 0, 0);
    const buckets: Array<{ label: string; count: number; key: string }> = [];
    for (let i = 13; i >= 0; i--) {
      const d = new Date(startOfToday.getTime() - i * DAY_MS);
      const key = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
      buckets.push({
        label: d.toLocaleDateString("en-GB", { day: "numeric" }),
        count: 0,
        key,
      });
    }
    const map = new Map(buckets.map((b) => [b.key, b]));
    for (const e of reviewLogs) {
      const d = new Date(e.timestamp);
      const key = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
      const bucket = map.get(key);
      if (bucket) bucket.count += 1;
    }
    return buckets;
  }, [reviewLogs, now]);

  const next7DaysDue = useMemo(() => {
    const startOfToday = new Date(now);
    startOfToday.setHours(0, 0, 0, 0);
    const buckets = Array.from({ length: 7 }, (_, i) => {
      const d = new Date(startOfToday.getTime() + i * DAY_MS);
      return {
        label: i === 0 ? "Today" : d.toLocaleDateString("en-GB", { weekday: "short" }),
        count: 0,
        start: d.getTime(),
        end: d.getTime() + DAY_MS,
      };
    });
    for (const deck of decks) {
      for (const c of deck.cards) {
        if (c.suspended || c.queue === "new") continue;
        if (c.dueAt < buckets[0].end) {
          buckets[0].count += 1;
        } else {
          for (let i = 1; i < 7; i++) {
            if (c.dueAt >= buckets[i].start && c.dueAt < buckets[i].end) {
              buckets[i].count += 1;
              break;
            }
          }
        }
      }
    }
    return buckets;
  }, [decks, now]);

  const max14 = Math.max(1, ...last14Days.map((d) => d.count));
  const maxDue = Math.max(1, ...next7DaysDue.map((d) => d.count));
  const maxRating = Math.max(
    1,
    ratingCounts.again,
    ratingCounts.hard,
    ratingCounts.good,
    ratingCounts.easy
  );

  return (
    <div className="max-w-[920px] mx-auto px-4 sm:px-6 pt-6 pb-24 md:pb-12 flex flex-col gap-5">
      <div>
        <h1 className="text-[20px] font-bold text-[#F4F4F5]">Statistics</h1>
        <p className="text-[12.5px] text-[#71717A] mt-0.5">
          Calculated strictly from your saved cards and review history in this browser.
        </p>
      </div>

      {/* Today Strip */}
      <div className="bg-[#0F0F12] border border-white/[0.09] rounded-xl grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-white/[0.08]">
        <div className="p-4">
          <p className="text-[11.5px] text-[#A1A1AA]">Reviewed Today</p>
          <p className="mt-1 text-[24px] font-bold font-legal-mono text-[#F4F4F5]">
            {today.count}
          </p>
        </div>
        <div className="p-4">
          <p className="text-[11.5px] text-[#A1A1AA]">Time Today</p>
          <p className="mt-1 text-[24px] font-bold font-legal-mono text-[#F4F4F5]">
            {today.minutes < 1 && today.count > 0
              ? "<1m"
              : `${today.minutes.toFixed(today.minutes >= 10 ? 0 : 1)}m`}
          </p>
        </div>
        <div className="p-4">
          <p className="text-[11.5px] text-[#A1A1AA]">Retention Today</p>
          <p className="mt-1 text-[24px] font-bold font-legal-mono text-[#4ADE80]">
            {today.count > 0 ? `${today.retention}%` : "—"}
          </p>
        </div>
        <div className="p-4">
          <p className="text-[11.5px] text-[#A1A1AA]">Current Streak</p>
          <p className="mt-1 text-[24px] font-bold font-legal-mono text-[#FF8A00]">
            {streak}d
          </p>
        </div>
      </div>

      {/* Card Counts */}
      <section className="bg-[#0F0F12] border border-white/[0.09] rounded-xl p-5">
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-[14px] font-bold text-[#F4F4F5]">Card Counts</h2>
          <span className="text-[12px] font-legal-mono text-[#A1A1AA]">
            {cardBreakdown.total} total
          </span>
        </div>

        <div className="h-3 w-full rounded-full bg-white/[0.06] overflow-hidden flex">
          {cardBreakdown.total > 0 && (
            <>
              <div
                style={{ width: `${(cardBreakdown.fresh / cardBreakdown.total) * 100}%` }}
                className="bg-[#60A5FA]"
              />
              <div
                style={{ width: `${(cardBreakdown.learning / cardBreakdown.total) * 100}%` }}
                className="bg-[#F87171]"
              />
              <div
                style={{ width: `${(cardBreakdown.young / cardBreakdown.total) * 100}%` }}
                className="bg-[#4ADE80]"
              />
              <div
                style={{ width: `${(cardBreakdown.mature / cardBreakdown.total) * 100}%` }}
                className="bg-[#16A34A]"
              />
              <div
                style={{ width: `${(cardBreakdown.suspended / cardBreakdown.total) * 100}%` }}
                className="bg-[#52525B]"
              />
            </>
          )}
        </div>

        <div className="mt-4 grid grid-cols-2 sm:grid-cols-5 gap-3 text-[12px] font-legal-mono">
          <div>
            <span className="text-[#60A5FA] font-semibold">{cardBreakdown.fresh}</span>{" "}
            <span className="text-[#A1A1AA] font-sans">New</span>
          </div>
          <div>
            <span className="text-[#F87171] font-semibold">{cardBreakdown.learning}</span>{" "}
            <span className="text-[#A1A1AA] font-sans">Learning</span>
          </div>
          <div>
            <span className="text-[#4ADE80] font-semibold">{cardBreakdown.young}</span>{" "}
            <span className="text-[#A1A1AA] font-sans">Young</span>
          </div>
          <div>
            <span className="text-[#16A34A] font-semibold">{cardBreakdown.mature}</span>{" "}
            <span className="text-[#A1A1AA] font-sans">Mature</span>
          </div>
          <div>
            <span className="text-[#71717A] font-semibold">{cardBreakdown.suspended}</span>{" "}
            <span className="text-[#A1A1AA] font-sans">Suspended</span>
          </div>
        </div>
      </section>

      {/* Two Chart Panels */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        <section className="bg-[#0F0F12] border border-white/[0.09] rounded-xl p-5">
          <h2 className="text-[14px] font-bold text-[#F4F4F5] mb-4">
            Reviews (Last 14 Days)
          </h2>
          <div className="h-36 flex items-end gap-1.5">
            {last14Days.map((day) => {
              const heightPct = day.count > 0 ? Math.max(8, (day.count / max14) * 100) : 2;
              return (
                <div
                  key={day.key}
                  className="flex-1 flex flex-col items-center justify-end gap-1.5 h-full"
                  title={`${day.count} reviews`}
                >
                  <div
                    className={`w-full rounded-t ${
                      day.count > 0 ? "bg-[#FF8A00]" : "bg-white/[0.06]"
                    }`}
                    style={{ height: `${heightPct}%` }}
                  />
                  <span className="text-[10px] font-legal-mono text-[#71717A]">
                    {day.label}
                  </span>
                </div>
              );
            })}
          </div>
        </section>

        <section className="bg-[#0F0F12] border border-white/[0.09] rounded-xl p-5">
          <h2 className="text-[14px] font-bold text-[#F4F4F5] mb-4">
            Future Due (Next 7 Days)
          </h2>
          <div className="h-36 flex items-end gap-2">
            {next7DaysDue.map((day) => {
              const heightPct = day.count > 0 ? Math.max(8, (day.count / maxDue) * 100) : 2;
              return (
                <div
                  key={day.label}
                  className="flex-1 flex flex-col items-center justify-end gap-1.5 h-full"
                  title={`${day.count} due`}
                >
                  {day.count > 0 && (
                    <span className="text-[10px] font-legal-mono text-[#A1A1AA]">
                      {day.count}
                    </span>
                  )}
                  <div
                    className={`w-full rounded-t ${
                      day.count > 0 ? "bg-[#4ADE80]" : "bg-white/[0.06]"
                    }`}
                    style={{ height: `${heightPct}%` }}
                  />
                  <span className="text-[10px] font-legal-mono text-[#71717A]">
                    {day.label}
                  </span>
                </div>
              );
            })}
          </div>
        </section>
      </div>

      {/* Answer Buttons Distribution */}
      <section className="bg-[#0F0F12] border border-white/[0.09] rounded-xl p-5">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-[14px] font-bold text-[#F4F4F5]">Answer Buttons</h2>
          <span className="text-[12px] font-legal-mono text-[#A1A1AA]">
            {reviewLogs.length} total reviews
          </span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          {(
            [
              { label: "Again", value: ratingCounts.again, color: "bg-[#F87171]" },
              { label: "Hard", value: ratingCounts.hard, color: "bg-[#FBBF24]" },
              { label: "Good", value: ratingCounts.good, color: "bg-[#4ADE80]" },
              { label: "Easy", value: ratingCounts.easy, color: "bg-[#60A5FA]" },
            ] as const
          ).map((row) => (
            <div key={row.label} className="flex flex-col gap-1">
              <div className="flex items-center justify-between text-[12.5px]">
                <span className="text-[#E4E4E7] font-medium">{row.label}</span>
                <span className="font-legal-mono text-[#A1A1AA]">{row.value}</span>
              </div>
              <div className="h-2 w-full rounded-full bg-white/[0.06] overflow-hidden">
                <div
                  className={`h-full rounded-full ${row.color}`}
                  style={{ width: `${row.value > 0 ? (row.value / maxRating) * 100 : 0}%` }}
                />
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

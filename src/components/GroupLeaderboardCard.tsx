"use client";

import React, { useState } from "react";
import type { LeaderboardEntry } from "@/lib/types";

const WEEK_DAYS = ["M", "T", "W", "T", "F", "S", "S"];

export function GroupLeaderboardCard({
  initialOptedIn,
  initialEntries,
}: {
  initialOptedIn: boolean;
  initialGroupNames?: string[];
  initialEntries: LeaderboardEntry[];
}) {
  const [optedIn, setOptedIn] = useState(initialOptedIn);
  const [entries, setEntries] = useState(initialEntries);
  const [toggling, setToggling] = useState(false);
  const [selectedEntry, setSelectedEntry] = useState<{
    entry: LeaderboardEntry;
    rank: number;
  } | null>(null);

  const handleToggleOptIn = async () => {
    const next = !optedIn;
    setToggling(true);
    try {
      const prefRes = await fetch("/api/me/preferences", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ leaderboardOptIn: next }),
      });
      if (prefRes.ok) {
        setOptedIn(next);
        const lbRes = await fetch("/api/me/leaderboard", { cache: "no-store" });
        if (lbRes.ok) {
          const data = (await lbRes.json()) as {
            optedIn: boolean;
            entries: LeaderboardEntry[];
          };
          setOptedIn(data.optedIn);
          setEntries(data.entries);
        }
      }
    } finally {
      setToggling(false);
    }
  };

  return (
    <section id="sec-leaderboard" className="flex flex-col gap-space-sm">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2">
          <h2 className="font-headline-sm text-headline-sm text-on-surface">
            Study Leaderboard
          </h2>
          <span className="font-ui-label-sm text-[11px] text-on-surface-variant bg-surface-container px-2 py-0.5 rounded-full">
            This Week (Mon–Sun)
          </span>
        </div>

        <button
          type="button"
          disabled={toggling}
          onClick={handleToggleOptIn}
          className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-colors border ${
            optedIn
              ? "bg-primary text-on-primary border-primary hover:bg-primary/90"
              : "bg-surface-container-lowest text-on-surface border-outline-variant/50 hover:bg-surface-container"
          } disabled:opacity-50`}
        >
          {toggling
            ? "Saving..."
            : optedIn
              ? "Opted In (Leave)"
              : "Join Leaderboard"}
        </button>
      </div>

      {!optedIn && entries.length === 0 ? (
        <div className="bg-surface-container-low/50 rounded-xl p-space-md border border-outline-variant/40 text-xs text-on-surface-variant">
          Opt in above to share your weekly quiz questions attempted and accuracy on the leaderboard.
        </div>
      ) : entries.length === 0 ? (
        <div className="bg-surface-container-low/50 rounded-xl p-space-md border border-outline-variant/40 text-xs text-on-surface-variant">
          No users have opted into the leaderboard yet. Complete a quiz to appear!
        </div>
      ) : (
        <div className="bg-surface-container-lowest rounded-xl border border-outline-variant/40 shadow-sm divide-y divide-outline-variant/25 overflow-hidden">
          {entries.map((entry, idx) => (
            <button
              key={entry.userId}
              type="button"
              onClick={() => setSelectedEntry({ entry, rank: idx + 1 })}
              className={`w-full text-left px-space-md py-3 flex items-center justify-between gap-3 hover:bg-surface-container-low/70 transition-colors cursor-pointer ${
                entry.isCurrentUser ? "bg-primary-fixed/25" : ""
              }`}
            >
              <div className="flex items-center gap-3 min-w-0">
                <span
                  className={`w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold shrink-0 ${
                    idx === 0
                      ? "bg-amber-500/20 text-amber-700 dark:text-amber-300"
                      : idx === 1
                        ? "bg-slate-400/20 text-slate-700 dark:text-slate-300"
                        : idx === 2
                          ? "bg-orange-500/20 text-orange-700 dark:text-orange-300"
                          : "bg-surface-container text-on-surface-variant"
                  }`}
                >
                  {idx + 1}
                </span>
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-on-surface truncate flex items-center gap-1.5">
                    <span className="truncate">{entry.name}</span>
                    {entry.isCurrentUser && (
                      <span className="text-[11px] font-medium text-primary shrink-0">
                        (You)
                      </span>
                    )}
                    {(entry.topStreakWeeks ?? 0) > 0 && (
                      <span
                        title={`Topped leaderboard ${entry.topStreakWeeks} consecutive week(s)`}
                        className="px-1.5 py-0.5 rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-300 text-[10px] font-mono font-bold shrink-0"
                      >
                        🔥 {entry.topStreakWeeks}w #1
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] text-on-surface-variant">
                    {entry.sessionsCount}{" "}
                    {entry.sessionsCount === 1 ? "quiz" : "quizzes"}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-4 shrink-0 text-right">
                <div>
                  <div className="text-xs font-bold text-on-surface tabular-nums">
                    {entry.totalAttempted} Qs
                  </div>
                  <div className="text-[11px] text-on-surface-variant">
                    Attempted
                  </div>
                </div>
                <div>
                  <div className="text-xs font-bold text-emerald-600 tabular-nums">
                    {entry.accuracyPct}%
                  </div>
                  <div className="text-[11px] text-on-surface-variant">
                    Accuracy
                  </div>
                </div>
              </div>
            </button>
          ))}
        </div>
      )}

      {/* Weekly Performance Modal */}
      {selectedEntry && (
        <div
          className="fixed inset-0 z-[105] bg-on-surface/50 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setSelectedEntry(null)}
        >
          <div
            className="w-full max-w-md bg-surface-container-lowest rounded-2xl border border-outline-variant/40 shadow-2xl p-5 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div
                  className={`w-10 h-10 rounded-xl flex items-center justify-center text-sm font-bold shrink-0 ${
                    selectedEntry.rank === 1
                      ? "bg-amber-500/20 text-amber-700 dark:text-amber-300"
                      : selectedEntry.rank === 2
                        ? "bg-slate-400/20 text-slate-700 dark:text-slate-300"
                        : selectedEntry.rank === 3
                          ? "bg-orange-500/20 text-orange-700 dark:text-orange-300"
                          : "bg-primary-fixed text-on-primary-fixed"
                  }`}
                >
                  #{selectedEntry.rank}
                </div>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <h3 className="font-headline-sm text-base font-bold text-on-surface truncate">
                      {selectedEntry.entry.name}
                    </h3>
                    {selectedEntry.entry.isCurrentUser && (
                      <span className="text-xs font-medium text-primary">
                        (You)
                      </span>
                    )}
                    {(selectedEntry.entry.topStreakWeeks ?? 0) > 0 && (
                      <span className="px-1.5 py-0.5 rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-300 text-[10px] font-mono font-bold">
                        🔥 {selectedEntry.entry.topStreakWeeks}w #1
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-on-surface-variant">
                    Weekly Performance (Mon–Sun)
                  </p>
                </div>
              </div>

              <button
                type="button"
                aria-label="Close modal"
                onClick={() => setSelectedEntry(null)}
                className="w-8 h-8 rounded-lg bg-surface-container-low hover:bg-surface-container flex items-center justify-center text-on-surface shrink-0"
              >
                <span className="material-symbols-outlined text-[18px]">
                  close
                </span>
              </button>
            </div>

            {/* Core Weekly KPIs */}
            <div className="grid grid-cols-2 gap-2.5 text-xs">
              <div className="p-3 rounded-xl bg-surface-container-low/60 border border-outline-variant/35 space-y-0.5">
                <div className="text-[11px] text-on-surface-variant uppercase font-semibold">
                  Questions &amp; Accuracy
                </div>
                <div className="text-base font-bold text-on-surface tabular-nums">
                  {selectedEntry.entry.totalAttempted} Qs ·{" "}
                  <span className="text-emerald-600">
                    {selectedEntry.entry.accuracyPct}%
                  </span>
                </div>
                <div className="text-[11px] text-on-surface-variant tabular-nums">
                  {selectedEntry.entry.totalCorrect} correct
                </div>
              </div>

              <div className="p-3 rounded-xl bg-surface-container-low/60 border border-outline-variant/35 space-y-0.5">
                <div className="text-[11px] text-on-surface-variant uppercase font-semibold">
                  Quizzes Completed
                </div>
                <div className="text-base font-bold text-on-surface tabular-nums">
                  {selectedEntry.entry.sessionsCount}
                </div>
                <div className="text-[11px] text-on-surface-variant tabular-nums">
                  Best {selectedEntry.entry.bestScorePct ?? 0}% • Avg{" "}
                  {selectedEntry.entry.avgScorePct ?? 0}%
                </div>
              </div>

              <div className="p-3 rounded-xl bg-surface-container-low/60 border border-outline-variant/35 space-y-0.5">
                <div className="text-[11px] text-on-surface-variant uppercase font-semibold">
                  Active Days
                </div>
                <div className="text-base font-bold text-primary tabular-nums">
                  {selectedEntry.entry.activeDaysCount ?? 0}/7 days
                </div>
              </div>

              <div className="p-3 rounded-xl bg-surface-container-low/60 border border-outline-variant/35 space-y-0.5">
                <div className="text-[11px] text-on-surface-variant uppercase font-semibold">
                  Pace
                </div>
                <div className="text-base font-bold text-on-surface tabular-nums">
                  {selectedEntry.entry.avgQuestionsPerActiveDay ?? 0} Qs/day
                </div>
              </div>
            </div>

            {/* Mon-Sun Consistency Dots */}
            <div className="p-3 rounded-xl bg-surface-container-low/50 border border-outline-variant/35 space-y-2">
              <div className="text-[11px] font-semibold uppercase text-on-surface-variant">
                Mon–Sun Activity
              </div>
              <div className="grid grid-cols-7 gap-1.5">
                {WEEK_DAYS.map((dayLabel, i) => {
                  const active = Boolean(selectedEntry.entry.activeDays?.[i]);
                  return (
                    <div
                      key={i}
                      className={`h-9 rounded-lg flex flex-col items-center justify-center text-[11px] font-semibold ${
                        active
                          ? "bg-primary text-on-primary shadow-xs"
                          : "bg-surface-container text-on-surface-variant/60"
                      }`}
                    >
                      <span>{dayLabel}</span>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Optional: Top Practiced Topics */}
            <div className="space-y-1.5">
              <div className="text-[11px] font-semibold uppercase text-on-surface-variant">
                Top Practiced Topics This Week
              </div>
              {!selectedEntry.entry.topTopics ||
              selectedEntry.entry.topTopics.length === 0 ? (
                <div className="p-3 rounded-xl bg-surface-container-low/40 border border-outline-variant/30 text-xs text-on-surface-variant text-center">
                  No quiz sessions recorded this week.
                </div>
              ) : (
                <div className="space-y-1.5">
                  {selectedEntry.entry.topTopics.map((topic) => (
                    <div
                      key={topic.label}
                      className="px-3 py-2 rounded-xl bg-surface-container-low/50 border border-outline-variant/30 flex items-center justify-between gap-2 text-xs"
                    >
                      <span className="font-medium text-on-surface truncate">
                        {topic.label}
                      </span>
                      <span className="font-mono text-[11px] text-on-surface-variant shrink-0 tabular-nums">
                        {topic.attempted} Qs •{" "}
                        <strong className="text-emerald-600">
                          {topic.accuracyPct}%
                        </strong>
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

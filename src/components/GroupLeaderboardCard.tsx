"use client";

import React, { useState } from "react";
import type { LeaderboardEntry } from "@/lib/types";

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
    <section
      id="sec-leaderboard"
      className="flex flex-col gap-space-sm"
    >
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
          Opt in above to share your weekly quiz questions attempted and accuracy with your study group.
        </div>
      ) : entries.length === 0 ? (
        <div className="bg-surface-container-low/50 rounded-xl p-space-md border border-outline-variant/40 text-xs text-on-surface-variant">
          No group members have opted into the leaderboard yet. Complete an embedded note quiz to appear!
        </div>
      ) : (
        <div className="bg-surface-container-lowest rounded-xl border border-outline-variant/40 shadow-sm divide-y divide-outline-variant/25 overflow-hidden">
          {entries.map((entry, idx) => (
            <div
              key={entry.userId}
              className={`px-space-md py-3 flex items-center justify-between gap-3 ${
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
                  <div className="text-[10px] text-on-surface-variant">
                    Attempted
                  </div>
                </div>
                <div>
                  <div
                    className={`text-xs font-bold tabular-nums ${
                      entry.accuracyPct >= 80
                        ? "text-emerald-600"
                        : entry.accuracyPct >= 50
                          ? "text-amber-600"
                          : "text-rose-600"
                    }`}
                  >
                    {entry.accuracyPct}%
                  </div>
                  <div className="text-[10px] text-on-surface-variant">
                    Accuracy
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

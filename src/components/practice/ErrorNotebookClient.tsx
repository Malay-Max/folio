"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import type { ErrorNotebookEntryView } from "@/lib/db/practice-queries";
import {
  cacheErrorNotebookEntriesOffline,
  enqueueSyncAction,
  getOfflineErrorNotebookEntries,
  recordOfflineErrorNotebookReviewLocal,
} from "@/lib/offline/offline-store";

type TabFilter = "due" | "review" | "mastered" | "all";

function formatDueDate(iso: string, isDue: boolean, status: string): string {
  if (status === "MASTERED") return "Mastered";
  if (isDue) return "Due now";
  const diffMs = new Date(iso).getTime() - Date.now();
  const days = Math.max(1, Math.ceil(diffMs / (24 * 60 * 60 * 1000)));
  return days === 1 ? "Due tomorrow" : `Due in ${days}d`;
}

function StreakPips({ streak }: { streak: number }) {
  return (
    <div className="flex items-center gap-1" title={`${streak} / 3 consecutive correct`}>
      {[0, 1, 2].map((i) => (
        <span
          key={i}
          className={`w-2.5 h-2.5 rounded-full ${
            i < streak
              ? "bg-emerald-500"
              : "bg-surface-container-highest border border-outline-variant/60"
          }`}
        />
      ))}
      <span className="text-[11px] font-mono text-on-surface-variant ml-1">
        {Math.min(3, streak)}/3
      </span>
    </div>
  );
}

export function ErrorNotebookClient({
  initialSummary,
  initialEntries,
}: {
  initialSummary: { dueCount: number; reviewCount: number; masteredCount: number };
  initialEntries: ErrorNotebookEntryView[];
}) {
  const [entries, setEntries] = useState<ErrorNotebookEntryView[]>(initialEntries);
  const [summary, setSummary] = useState(initialSummary);
  const [tab, setTab] = useState<TabFilter>(
    initialSummary.dueCount > 0 ? "due" : "review"
  );
  const [search, setSearch] = useState("");
  const [expandedId, setExpandedId] = useState<string | null>(null);

  // Re-practice state
  const [drillQueue, setDrillQueue] = useState<ErrorNotebookEntryView[] | null>(null);
  const [drillIdx, setDrillIdx] = useState(0);
  const [pickedKey, setPickedKey] = useState<string | null>(null);
  const [submittingReview, setSubmittingReview] = useState(false);
  const [lastOutcome, setLastOutcome] = useState<{
    isCorrect: boolean;
    consecutiveCorrect: number;
    intervalDays: number;
    graduatedToMastered: boolean;
  } | null>(null);

  useEffect(() => {
    if (initialEntries.length > 0) {
      void cacheErrorNotebookEntriesOffline(initialEntries);
    } else if (typeof navigator !== "undefined" && !navigator.onLine) {
      void getOfflineErrorNotebookEntries().then((cached) => {
        if (cached.length > 0) {
          setEntries(cached);
          setSummary({
            dueCount: cached.filter((e) => e.isDue).length,
            reviewCount: cached.filter((e) => e.status === "REVIEW").length,
            masteredCount: cached.filter((e) => e.status === "MASTERED").length,
          });
        }
      });
    }
  }, [initialEntries]);

  const refreshNotebook = async () => {
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      const cached = await getOfflineErrorNotebookEntries();
      setEntries(cached);
      setSummary({
        dueCount: cached.filter((e) => e.isDue).length,
        reviewCount: cached.filter((e) => e.status === "REVIEW").length,
        masteredCount: cached.filter((e) => e.status === "MASTERED").length,
      });
      return;
    }
    const res = await fetch("/api/error-notebook?filter=all", { cache: "no-store" });
    if (res.ok) {
      const data = (await res.json()) as {
        summary: { dueCount: number; reviewCount: number; masteredCount: number };
        entries: ErrorNotebookEntryView[];
      };
      setSummary(data.summary);
      setEntries(data.entries);
      void cacheErrorNotebookEntriesOffline(data.entries);
    }
  };

  const filteredEntries = useMemo(() => {
    const q = search.trim().toLowerCase();
    return entries.filter((e) => {
      if (tab === "due" && !e.isDue) return false;
      if (tab === "review" && e.status !== "REVIEW") return false;
      if (tab === "mastered" && e.status !== "MASTERED") return false;
      if (!q) return true;
      return (
        e.stem.toLowerCase().includes(q) ||
        e.topicTitle.toLowerCase().includes(q) ||
        e.examTitle.toLowerCase().includes(q)
      );
    });
  }, [entries, search, tab]);

  const startDrill = (mode: "due" | "review") => {
    const pool =
      mode === "due"
        ? entries.filter((e) => e.isDue)
        : entries.filter((e) => e.status === "REVIEW");
    if (pool.length === 0) return;
    setDrillQueue(pool);
    setDrillIdx(0);
    setPickedKey(null);
    setLastOutcome(null);
  };

  const activeCard = drillQueue ? drillQueue[drillIdx] ?? null : null;

  const submitAnswer = async (key: string) => {
    if (!activeCard || pickedKey !== null || submittingReview) return;
    setPickedKey(key.toUpperCase());
    setSubmittingReview(true);

    const payload = {
      questionId: activeCard.questionId,
      selectedOptionKey: key.toUpperCase(),
      quality: 4,
    };

    const runOfflineFallback = async () => {
      await enqueueSyncAction({
        type: "ERROR_REVIEW",
        url: "/api/error-notebook/review",
        method: "POST",
        body: payload,
        label: `Error Notebook review`,
      });
      const localRes = await recordOfflineErrorNotebookReviewLocal(payload);
      if (localRes) {
        setLastOutcome(localRes);
        void refreshNotebook();
      }
    };

    try {
      if (typeof navigator !== "undefined" && !navigator.onLine) {
        await runOfflineFallback();
        return;
      }
      const res = await fetch("/api/error-notebook/review", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (res.ok) {
        const result = (await res.json()) as {
          isCorrect: boolean;
          status: "REVIEW" | "MASTERED";
          consecutiveCorrect: number;
          intervalDays: number;
          graduatedToMastered: boolean;
        };
        setLastOutcome(result);
        void refreshNotebook();
      } else {
        await runOfflineFallback();
      }
    } catch {
      await runOfflineFallback();
    } finally {
      setSubmittingReview(false);
    }
  };

  const nextDrillCard = () => {
    if (!drillQueue) return;
    if (drillIdx + 1 < drillQueue.length) {
      setDrillIdx((i) => i + 1);
      setPickedKey(null);
      setLastOutcome(null);
    } else {
      setDrillQueue(null);
      void refreshNotebook();
    }
  };

  return (
    <div className="px-4 md:px-space-lg py-space-md md:py-space-lg flex justify-center">
      <div className="w-full max-w-4xl bg-surface-container-lowest rounded-2xl border border-outline-variant/40 shadow-sm p-4 sm:p-space-lg space-y-5">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-outline-variant/30">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-tertiary-fixed text-on-tertiary-fixed flex items-center justify-center shrink-0">
              <span className="material-symbols-outlined text-[20px]">menu_book</span>
            </div>
            <div>
              <h1 className="font-headline-md text-lg font-bold text-on-surface">
                Spaced Repetition Error Notebook
              </h1>
              <p className="text-xs text-on-surface-variant">
                SM-2 scheduled re-practice • Graduates from Review → Mastered after 3 consecutive correct answers
              </p>
            </div>
          </div>
        </div>

        {/* Metrics Strip + Practice CTA */}
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-stretch">
          <div className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/25">
            <div className="text-[11px] text-on-surface-variant">Due Now</div>
            <div className="text-xl font-bold text-rose-700 dark:text-rose-300 mt-0.5">
              {summary.dueCount}
            </div>
          </div>
          <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/25">
            <div className="text-[11px] text-on-surface-variant">In Review</div>
            <div className="text-xl font-bold text-amber-700 dark:text-amber-300 mt-0.5">
              {summary.reviewCount}
            </div>
          </div>
          <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/25">
            <div className="text-[11px] text-on-surface-variant">Mastered (3/3)</div>
            <div className="text-xl font-bold text-emerald-700 dark:text-emerald-300 mt-0.5">
              {summary.masteredCount}
            </div>
          </div>
          <div className="flex flex-col justify-center gap-2">
            <button
              type="button"
              disabled={summary.dueCount === 0}
              onClick={() => startDrill("due")}
              className="w-full py-2.5 px-3 rounded-xl bg-primary hover:bg-primary/90 text-on-primary text-xs font-semibold transition-colors disabled:opacity-40"
            >
              Practice Due ({summary.dueCount})
            </button>
            <button
              type="button"
              disabled={summary.reviewCount === 0}
              onClick={() => startDrill("review")}
              className="w-full py-2 px-3 rounded-xl border border-outline-variant/50 bg-surface-container-low hover:bg-surface-container text-xs font-medium text-on-surface disabled:opacity-40"
            >
              Practice All Review ({summary.reviewCount})
            </button>
          </div>
        </div>

        {/* Active Re-Practice Runner */}
        {drillQueue && activeCard ? (
          <div className="p-4 sm:p-5 rounded-2xl bg-surface-container-low/60 border border-primary/30 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-primary-fixed text-on-primary-fixed">
                  Card {drillIdx + 1} / {drillQueue.length}
                </span>
                <StreakPips streak={activeCard.consecutiveCorrect} />
                <span className="text-[11px] text-on-surface-variant">
                  Missed {activeCard.timesMissed}×
                </span>
              </div>
              <button
                type="button"
                onClick={() => setDrillQueue(null)}
                className="text-xs text-on-surface-variant hover:text-on-surface"
              >
                Exit Drill
              </button>
            </div>

            <div className="text-xs text-on-surface-variant">
              {activeCard.examTitle} • {activeCard.topicTitle}
            </div>

            <h2 className="text-base sm:text-lg font-medium text-on-surface leading-relaxed">
              {activeCard.stem}
            </h2>

            <div className="space-y-2">
              {activeCard.options.map((opt) => {
                const k = opt.key.toUpperCase();
                const expected = activeCard.correctOptionKey.toUpperCase();
                const isPicked = pickedKey === k;
                const revealed = pickedKey !== null;

                let cls =
                  "border-outline-variant/50 bg-surface-container-lowest hover:bg-surface-container text-on-surface";
                if (revealed) {
                  if (k === expected) {
                    cls =
                      "border-emerald-500 bg-emerald-500/10 text-emerald-800 dark:text-emerald-200 font-medium";
                  } else if (isPicked) {
                    cls =
                      "border-rose-500 bg-rose-500/10 text-rose-800 dark:text-rose-200";
                  } else {
                    cls =
                      "border-outline-variant/30 bg-surface-container-lowest opacity-70";
                  }
                }

                return (
                  <button
                    key={k}
                    type="button"
                    disabled={revealed || submittingReview}
                    onClick={() => void submitAnswer(k)}
                    className={`w-full text-left p-3.5 rounded-xl border transition-all flex items-start gap-3 ${cls}`}
                  >
                    <span className="w-7 h-7 rounded-lg text-xs font-bold flex items-center justify-center shrink-0 bg-surface-container border border-outline-variant/50">
                      {k}
                    </span>
                    <span className="text-sm pt-0.5 flex-1">{opt.text}</span>
                  </button>
                );
              })}
            </div>

            {pickedKey !== null && (
              <div className="space-y-3 pt-2">
                {lastOutcome && (
                  <div
                    className={`p-3 rounded-xl border text-xs flex flex-wrap items-center justify-between gap-2 ${
                      lastOutcome.graduatedToMastered
                        ? "bg-emerald-500/15 border-emerald-500/40 text-emerald-800 dark:text-emerald-200 font-semibold"
                        : lastOutcome.isCorrect
                          ? "bg-primary-fixed/40 border-primary/30 text-on-surface"
                          : "bg-rose-500/10 border-rose-500/30 text-rose-800 dark:text-rose-200"
                    }`}
                  >
                    <span>
                      {lastOutcome.graduatedToMastered
                        ? "Graduated to Mastered (3 consecutive correct)!"
                        : lastOutcome.isCorrect
                          ? `Correct! Streak ${lastOutcome.consecutiveCorrect}/3 • Next review in ${lastOutcome.intervalDays}d`
                          : "Missed — streak reset to 0/3 • Scheduled again in 1d"}
                    </span>
                    <StreakPips streak={lastOutcome.consecutiveCorrect} />
                  </div>
                )}

                {activeCard.explanation && (
                  <p className="text-xs sm:text-sm text-on-surface-variant bg-surface-container-lowest p-3.5 rounded-xl border border-outline-variant/30">
                    <strong className="text-on-surface">Explanation: </strong>
                    {activeCard.explanation}
                  </p>
                )}

                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={nextDrillCard}
                    className="px-4 py-2 rounded-xl bg-primary text-on-primary text-xs font-semibold hover:bg-primary/90"
                  >
                    {drillIdx + 1 < drillQueue.length ? "Next Card →" : "Finish Review"}
                  </button>
                </div>
              </div>
            )}
          </div>
        ) : (
          /* List & Filter View */
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    ["due", `Due Now (${summary.dueCount})`],
                    ["review", `In Review (${summary.reviewCount})`],
                    ["mastered", `Mastered (${summary.masteredCount})`],
                    ["all", `All (${entries.length})`],
                  ] as Array<[TabFilter, string]>
                ).map(([k, label]) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setTab(k)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-medium border transition-colors ${
                      tab === k
                        ? "bg-primary text-on-primary border-primary"
                        : "bg-surface-container-low border-outline-variant/40 text-on-surface-variant hover:text-on-surface"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search mistakes or topics..."
                className="w-full sm:w-64 px-3 py-1.5 rounded-xl bg-surface-container-low border border-outline-variant/40 text-xs text-on-surface placeholder:text-on-surface-variant focus:outline-none focus:border-primary"
              />
            </div>

            {filteredEntries.length === 0 ? (
              <div className="py-10 text-center bg-surface-container-low/40 rounded-xl border border-outline-variant/30 text-xs text-on-surface-variant">
                {entries.length === 0
                  ? "No missed questions yet! Wrong answers from any Mock Test or Quiz will automatically appear here."
                  : "No entries match this filter."}
              </div>
            ) : (
              <div className="space-y-2.5">
                {filteredEntries.map((entry) => {
                  const isOpen = expandedId === entry.id;
                  return (
                    <div
                      key={entry.id}
                      className="rounded-xl bg-surface-container-low/50 border border-outline-variant/35 p-4 space-y-2"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="text-on-surface-variant font-medium">
                          {entry.examTitle} • {entry.topicTitle}
                        </span>
                        <div className="flex items-center gap-2.5">
                          <StreakPips streak={entry.consecutiveCorrect} />
                          <span
                            className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                              entry.status === "MASTERED"
                                ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                                : entry.isDue
                                  ? "bg-rose-500/15 text-rose-700 dark:text-rose-300"
                                  : "bg-amber-500/15 text-amber-700 dark:text-amber-300"
                            }`}
                          >
                            {formatDueDate(entry.nextReviewAt, entry.isDue, entry.status)}
                          </span>
                        </div>
                      </div>

                      <p className="text-sm font-medium text-on-surface">{entry.stem}</p>

                      <div className="flex items-center justify-between pt-1 text-xs">
                        <span className="text-on-surface-variant">
                          Missed {entry.timesMissed}× • Interval {entry.intervalDays}d
                        </span>
                        <button
                          type="button"
                          onClick={() => setExpandedId(isOpen ? null : entry.id)}
                          className="text-primary hover:underline font-medium"
                        >
                          {isOpen ? "Hide Answer" : "Show Answer & Explanation"}
                        </button>
                      </div>

                      {isOpen && (
                        <div className="pt-2 space-y-2 border-t border-outline-variant/25 text-xs">
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                            {entry.options.map((o) => {
                              const right =
                                o.key.toUpperCase() ===
                                entry.correctOptionKey.toUpperCase();
                              return (
                                <div
                                  key={o.key}
                                  className={`px-3 py-2 rounded-lg border ${
                                    right
                                      ? "bg-emerald-500/10 border-emerald-500/40 text-emerald-800 dark:text-emerald-200 font-medium"
                                      : "bg-surface-container-lowest border-outline-variant/25 text-on-surface-variant"
                                  }`}
                                >
                                  <strong className="mr-1.5">{o.key}.</strong>
                                  {o.text}
                                </div>
                              );
                            })}
                          </div>
                          {entry.explanation && (
                            <p className="text-on-surface-variant bg-surface-container-lowest p-3 rounded-lg border border-outline-variant/25">
                              <strong className="text-on-surface">Explanation: </strong>
                              {entry.explanation}
                            </p>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

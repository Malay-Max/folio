"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { ACTIVE_PRACTICE_STORAGE_KEY, type PracticeMode } from "./PracticeLaunchpad";
import { MobileBottomNav } from "../MobileNav";
import { enqueueSyncAction } from "@/lib/offline/offline-store";

interface PracticeOption {
  key: string;
  text: string;
}

interface PracticeQuestion {
  id: string;
  unit_title?: string;
  sub_unit_title?: string;
  stem: string;
  options: PracticeOption[];
  correct_option_key: string;
  explanation?: string | null;
}

interface StoredPracticeSession {
  mode: PracticeMode;
  durationMinutes: number | null;
  negativeMarking: number;
  selectedNotes: Array<{ repoId: string; repoSlug: string; path: string; title: string }>;
  questions: PracticeQuestion[];
  totalAvailable: number;
  createdAt: string;
}

interface SubmitSummary {
  score: number;
  raw_correct: number;
  correct_count: number;
  incorrect_count: number;
  skipped_count: number;
  negative_marking: number;
  captured_mistakes_count: number;
  percentage: number;
  queuedOffline?: boolean;
}

function formatClock(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

type ReviewFilter = "all" | "incorrect" | "marked" | "correct" | "skipped";

export function PracticeSessionClient() {
  const [session, setSession] = useState<StoredPracticeSession | null>(null);
  const [loaded, setLoaded] = useState(false);

  const [phase, setPhase] = useState<"active" | "summary">("active");
  const [currentIndex, setCurrentIndex] = useState(0);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [markedSet, setMarkedSet] = useState<Set<string>>(new Set());
  const [remainingSeconds, setRemainingSeconds] = useState<number>(0);
  const [confirmSubmit, setConfirmSubmit] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitSummary, setSubmitSummary] = useState<SubmitSummary | null>(null);
  const [reviewFilter, setReviewFilter] = useState<ReviewFilter>("all");
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const startTimeRef = useRef<number>(Date.now());
  const autoSubmittedRef = useRef(false);

  useEffect(() => {
    try {
      const raw = sessionStorage.getItem(ACTIVE_PRACTICE_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as StoredPracticeSession;
        if (parsed && Array.isArray(parsed.questions) && parsed.questions.length > 0) {
          setSession(parsed);
          if (parsed.mode === "timed_exam" && parsed.durationMinutes) {
            setRemainingSeconds(parsed.durationMinutes * 60);
          }
          startTimeRef.current = Date.now();
        }
      }
    } catch {
      // ignore invalid session storage
    } finally {
      setLoaded(true);
    }
  }, []);

  const submitSession = useCallback(async () => {
    if (!session || submitting) return;
    setSubmitting(true);
    setConfirmSubmit(false);
    const spent = Math.max(1, Math.round((Date.now() - startTimeRef.current) / 1000));
    setElapsedSeconds(spent);

    const requestBody = {
      session_type: session.mode,
      time_spent_seconds: spent,
      negative_marking: session.negativeMarking || 0,
      record_leaderboard_session: true,
      repo_slug: session.selectedNotes[0]?.repoSlug,
      session_label:
        session.selectedNotes.length === 1
          ? session.selectedNotes[0].path
          : `${session.mode === "timed_exam" ? "Mock Test" : "Quiz"} (${session.selectedNotes.length} notes)`,
      answers: session.questions.map((q) => ({
        question_id: q.id,
        selected_option_key: answers[q.id] ?? null,
      })),
    };

    const computeLocalSummary = (queuedOffline: boolean): SubmitSummary => {
      let c = 0;
      let inc = 0;
      let sk = 0;
      for (const q of session.questions) {
        const sel = answers[q.id];
        if (!sel) sk += 1;
        else if (sel === q.correct_option_key.toUpperCase()) c += 1;
        else inc += 1;
      }
      const neg = session.negativeMarking || 0;
      return {
        score: Number((c - inc * neg).toFixed(2)),
        raw_correct: c,
        correct_count: c,
        incorrect_count: inc,
        skipped_count: sk,
        negative_marking: neg,
        captured_mistakes_count: inc,
        percentage:
          session.questions.length > 0
            ? Math.round((c / session.questions.length) * 10000) / 100
            : 0,
        queuedOffline,
      };
    };

    try {
      if (typeof navigator !== "undefined" && !navigator.onLine) {
        await enqueueSyncAction({
          type: "QUIZ_SUBMIT",
          url: "/api/quizzes/submit",
          method: "POST",
          body: requestBody,
          label: requestBody.session_label,
        });
        setSubmitSummary(computeLocalSummary(true));
        setPhase("summary");
        return;
      }

      const res = await fetch("/api/quizzes/submit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(requestBody),
      });
      if (res.ok) {
        const data = (await res.json()) as SubmitSummary;
        setSubmitSummary(data);
      } else {
        await enqueueSyncAction({
          type: "QUIZ_SUBMIT",
          url: "/api/quizzes/submit",
          method: "POST",
          body: requestBody,
          label: requestBody.session_label,
        });
        setSubmitSummary(computeLocalSummary(true));
      }
      setPhase("summary");
    } catch {
      await enqueueSyncAction({
        type: "QUIZ_SUBMIT",
        url: "/api/quizzes/submit",
        method: "POST",
        body: requestBody,
        label: requestBody.session_label,
      });
      setSubmitSummary(computeLocalSummary(true));
      setPhase("summary");
    } finally {
      setSubmitting(false);
    }
  }, [answers, session, submitting]);

  // Countdown timer for timed Mock Test
  useEffect(() => {
    if (!session || session.mode !== "timed_exam" || phase !== "active") return;
    if (remainingSeconds <= 0) {
      if (!autoSubmittedRef.current) {
        autoSubmittedRef.current = true;
        void submitSession();
      }
      return;
    }
    const timer = window.setInterval(() => {
      setRemainingSeconds((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [phase, remainingSeconds, session, submitSession]);

  const currentQuestion = session?.questions[currentIndex] ?? null;
  const currentSelected = currentQuestion ? answers[currentQuestion.id] ?? null : null;
  const isMarked = currentQuestion ? markedSet.has(currentQuestion.id) : false;

  const handleSelectOption = (key: string) => {
    if (!session || !currentQuestion || phase !== "active") return;
    // In instant quiz mode, lock answer after choosing so user sees explanation cleanly
    if (session.mode === "instant_quiz" && answers[currentQuestion.id] !== undefined) {
      return;
    }
    setAnswers((prev) => ({
      ...prev,
      [currentQuestion.id]: key.toUpperCase(),
    }));
  };

  const handleClearResponse = () => {
    if (!session || !currentQuestion || session.mode !== "timed_exam") return;
    setAnswers((prev) => {
      const next = { ...prev };
      delete next[currentQuestion.id];
      return next;
    });
  };

  const toggleMarkForReview = () => {
    if (!currentQuestion) return;
    setMarkedSet((prev) => {
      const next = new Set(prev);
      if (next.has(currentQuestion.id)) next.delete(currentQuestion.id);
      else next.add(currentQuestion.id);
      return next;
    });
  };

  const counts = useMemo(() => {
    if (!session) return { answered: 0, marked: 0, unanswered: 0 };
    const answered = session.questions.filter((q) => answers[q.id] !== undefined).length;
    return {
      answered,
      marked: markedSet.size,
      unanswered: session.questions.length - answered,
    };
  }, [answers, markedSet, session]);

  const filteredReviewQuestions = useMemo(() => {
    if (!session) return [];
    return session.questions
      .map((q, idx) => ({ q, idx }))
      .filter(({ q }) => {
        const sel = answers[q.id];
        const expected = q.correct_option_key.toUpperCase();
        if (reviewFilter === "correct") return sel === expected;
        if (reviewFilter === "incorrect") return Boolean(sel && sel !== expected);
        if (reviewFilter === "skipped") return !sel;
        if (reviewFilter === "marked") return markedSet.has(q.id);
        return true;
      });
  }, [answers, markedSet, reviewFilter, session]);

  if (!loaded) {
    return (
      <div className="p-8 text-center text-xs text-on-surface-variant">
        Loading practice session...
      </div>
    );
  }

  if (!session) {
    return (
      <div className="px-4 md:px-space-lg py-space-lg flex justify-center">
        <div className="w-full max-w-2xl bg-surface-container-lowest rounded-2xl border border-outline-variant/40 shadow-sm p-8 text-center space-y-4">
          <div className="w-12 h-12 rounded-2xl bg-primary-fixed text-on-primary-fixed flex items-center justify-center mx-auto">
            <span className="material-symbols-outlined text-[24px]">quiz</span>
          </div>
          <h1 className="font-headline-md text-lg font-semibold text-on-surface">
            No Active Mock Test or Quiz Session
          </h1>
          <p className="text-sm text-on-surface-variant">
            Start a Mock Test or Quiz from your Study Home dashboard to select notes and configure questions.
          </p>
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-primary text-on-primary text-xs font-semibold hover:bg-primary/90 transition-colors"
          >
            <span className="material-symbols-outlined text-[16px]">home</span>
            <span>Back to Study Home</span>
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="px-3 sm:px-space-lg py-space-md md:py-space-lg flex justify-center">
      <div className="w-full max-w-5xl bg-surface-container-lowest rounded-2xl border border-outline-variant/40 shadow-sm p-4 sm:p-space-lg space-y-5">
        {phase === "active" && currentQuestion && (
          <>
            {/* Top Status Bar */}
            <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-outline-variant/30">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-primary-fixed text-on-primary-fixed">
                    {session.mode === "timed_exam" ? "Mock Test" : "Practice Quiz"}
                  </span>
                  <span className="text-xs font-mono text-on-surface-variant">
                    Q {currentIndex + 1} / {session.questions.length}
                  </span>
                </div>
                <div className="text-xs text-on-surface-variant truncate mt-1">
                  {session.selectedNotes.length === 1
                    ? session.selectedNotes[0].title
                    : `${session.selectedNotes.length} selected notes`}
                  {session.mode === "timed_exam" && session.negativeMarking > 0 && (
                    <span> • -{session.negativeMarking} negative</span>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-2.5">
                {session.mode === "timed_exam" && (
                  <div
                    className={`px-3 py-1.5 rounded-xl font-mono text-sm font-bold flex items-center gap-1.5 border ${
                      remainingSeconds <= 30
                        ? "bg-rose-500/15 border-rose-500/50 text-rose-700 dark:text-rose-300 animate-pulse"
                        : remainingSeconds <= 120
                          ? "bg-amber-500/15 border-amber-500/50 text-amber-700 dark:text-amber-300"
                          : "bg-surface-container-low border-outline-variant/40 text-on-surface"
                    }`}
                  >
                    <span className="material-symbols-outlined text-[16px]">timer</span>
                    <span>{formatClock(remainingSeconds)}</span>
                  </div>
                )}

                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => setConfirmSubmit(true)}
                  className="px-4 py-2 min-h-[40px] rounded-xl bg-primary hover:bg-primary/90 text-on-primary text-xs font-semibold shadow-sm transition-colors disabled:opacity-50"
                >
                  {submitting ? "Submitting..." : "Submit"}
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
              {/* Main Question Card */}
              <div className="lg:col-span-8 space-y-4">
                <div className="flex items-center justify-between gap-2 text-xs text-on-surface-variant">
                  <span className="truncate">
                    {currentQuestion.unit_title ? `${currentQuestion.unit_title} • ` : ""}
                    {currentQuestion.sub_unit_title || ""}
                  </span>
                  <button
                    type="button"
                    onClick={toggleMarkForReview}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-xs font-medium transition-colors shrink-0 ${
                      isMarked
                        ? "bg-amber-500/15 border-amber-500/50 text-amber-700 dark:text-amber-300"
                        : "bg-surface-container-low border-outline-variant/40 text-on-surface-variant hover:text-on-surface"
                    }`}
                  >
                    <span className="material-symbols-outlined text-[15px]">
                      {isMarked ? "flag" : "outlined_flag"}
                    </span>
                    <span>{isMarked ? "Marked" : "Mark for Review"}</span>
                  </button>
                </div>

                <h1 className="text-base sm:text-lg font-medium text-on-surface leading-relaxed">
                  {currentQuestion.stem}
                </h1>

                <div className="space-y-2.5">
                  {currentQuestion.options.map((opt) => {
                    const key = opt.key.toUpperCase();
                    const isSelected = currentSelected === key;
                    const expected = currentQuestion.correct_option_key.toUpperCase();
                    const revealInstant =
                      session.mode === "instant_quiz" && currentSelected !== null;

                    let stateClass =
                      "border-outline-variant/50 bg-surface-container-low/40 hover:bg-surface-container text-on-surface";
                    if (revealInstant) {
                      if (key === expected) {
                        stateClass =
                          "border-emerald-500 bg-emerald-500/10 text-emerald-800 dark:text-emerald-200 font-medium";
                      } else if (isSelected) {
                        stateClass =
                          "border-rose-500 bg-rose-500/10 text-rose-800 dark:text-rose-200";
                      } else {
                        stateClass =
                          "border-outline-variant/30 bg-surface-container-lowest opacity-70";
                      }
                    } else if (isSelected) {
                      stateClass =
                        "border-primary bg-primary-fixed/40 text-on-surface font-medium shadow-xs";
                    }

                    return (
                      <button
                        key={key}
                        type="button"
                        onClick={() => handleSelectOption(key)}
                        className={`w-full text-left p-3.5 min-h-[48px] rounded-xl border transition-all flex items-start gap-3 ${stateClass}`}
                      >
                        <span
                          className={`w-7 h-7 rounded-lg text-xs font-bold flex items-center justify-center shrink-0 border ${
                            isSelected
                              ? "bg-primary text-on-primary border-primary"
                              : "bg-surface-container-lowest border-outline-variant/50 text-on-surface-variant"
                          }`}
                        >
                          {key}
                        </span>
                        <span className="text-sm leading-snug pt-0.5 flex-1">
                          {opt.text}
                        </span>
                      </button>
                    );
                  })}
                </div>

                {/* Instant explanation in Quiz mode */}
                {session.mode === "instant_quiz" &&
                  currentSelected !== null &&
                  currentQuestion.explanation && (
                    <div className="p-4 rounded-xl bg-surface-container-low border border-outline-variant/40 text-xs sm:text-sm text-on-surface-variant space-y-1">
                      <div className="font-semibold text-on-surface flex items-center gap-1.5">
                        <span className="material-symbols-outlined text-[16px] text-primary">
                          lightbulb
                        </span>
                        <span>Explanation</span>
                      </div>
                      <p className="leading-relaxed">{currentQuestion.explanation}</p>
                    </div>
                  )}

                {/* Bottom Action Controls */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-outline-variant/30">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={currentIndex === 0}
                      onClick={() => setCurrentIndex((i) => Math.max(0, i - 1))}
                      className="px-3.5 py-2 min-h-[40px] rounded-xl border border-outline-variant/50 bg-surface-container-lowest hover:bg-surface-container text-xs font-medium disabled:opacity-40"
                    >
                      ← Previous
                    </button>
                    {session.mode === "timed_exam" && currentSelected !== null && (
                      <button
                        type="button"
                        onClick={handleClearResponse}
                        className="px-3 py-2 min-h-[40px] rounded-xl text-xs text-on-surface-variant hover:text-on-surface hover:bg-surface-container"
                      >
                        Clear
                      </button>
                    )}
                  </div>

                  {currentIndex + 1 < session.questions.length ? (
                    <button
                      type="button"
                      onClick={() =>
                        setCurrentIndex((i) =>
                          Math.min(session.questions.length - 1, i + 1)
                        )
                      }
                      className="px-4 py-2 min-h-[40px] rounded-xl bg-primary hover:bg-primary/90 text-on-primary text-xs font-semibold"
                    >
                      Save &amp; Next →
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmSubmit(true)}
                      className="px-4 py-2 min-h-[40px] rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"
                    >
                      Finish &amp; Submit
                    </button>
                  )}
                </div>
              </div>

              {/* Question Palette */}
              <aside className="lg:col-span-4 bg-surface-container-low/60 rounded-xl border border-outline-variant/35 p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="text-xs font-semibold uppercase tracking-wider text-on-surface-variant">
                    Question Palette
                  </h2>
                  <span className="text-xs font-mono text-on-surface">
                    {counts.answered}/{session.questions.length}
                  </span>
                </div>

                <div className="grid grid-cols-5 sm:grid-cols-6 lg:grid-cols-5 gap-1.5">
                  {session.questions.map((q, idx) => {
                    const answered = answers[q.id] !== undefined;
                    const marked = markedSet.has(q.id);
                    const isCurrent = idx === currentIndex;
                    let cls =
                      "bg-surface-container-lowest border-outline-variant/50 text-on-surface-variant";
                    if (answered && marked) {
                      cls =
                        "bg-violet-500/20 border-violet-500 text-violet-700 dark:text-violet-300 font-semibold";
                    } else if (marked) {
                      cls =
                        "bg-amber-500/20 border-amber-500 text-amber-700 dark:text-amber-300 font-semibold";
                    } else if (answered) {
                      cls =
                        "bg-emerald-500/20 border-emerald-500 text-emerald-700 dark:text-emerald-300 font-semibold";
                    }
                    return (
                      <button
                        key={q.id}
                        type="button"
                        onClick={() => setCurrentIndex(idx)}
                        className={`h-9 rounded-lg border text-xs transition-all ${cls} ${
                          isCurrent ? "ring-2 ring-primary ring-offset-1" : ""
                        }`}
                      >
                        {idx + 1}
                      </button>
                    );
                  })}
                </div>

                <div className="pt-2 border-t border-outline-variant/30 grid grid-cols-2 gap-1.5 text-[11px] text-on-surface-variant">
                  <div className="flex items-center gap-1.5">
                    <span className="w-3 h-3 rounded bg-emerald-500/30 border border-emerald-500 inline-block" />
                    <span>Answered ({counts.answered})</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="w-3 h-3 rounded bg-amber-500/30 border border-amber-500 inline-block" />
                    <span>Marked ({counts.marked})</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="w-3 h-3 rounded bg-violet-500/30 border border-violet-500 inline-block" />
                    <span>Ans + Marked</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="w-3 h-3 rounded bg-surface-container-lowest border border-outline-variant inline-block" />
                    <span>Left ({counts.unanswered})</span>
                  </div>
                </div>
              </aside>
            </div>
          </>
        )}

        {/* Post-Session Summary */}
        {phase === "summary" && submitSummary && (
          <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-outline-variant/30">
              <div>
                <span className="text-xs font-semibold uppercase tracking-wider text-primary">
                  {session.mode === "timed_exam" ? "Mock Test Completed" : "Quiz Completed"}
                </span>
                <h1 className="font-headline-md text-xl font-bold text-on-surface mt-0.5">
                  Performance Summary
                </h1>
              </div>
              <div className="flex items-center gap-2">
                <Link
                  href="/error-notebook"
                  className="px-3.5 py-2 rounded-xl border border-outline-variant/50 bg-surface-container-low hover:bg-surface-container text-xs font-semibold text-on-surface flex items-center gap-1.5"
                >
                  <span className="material-symbols-outlined text-[16px]">menu_book</span>
                  <span>Open Error Notebook</span>
                </Link>
                <Link
                  href="/"
                  className="px-4 py-2 rounded-xl bg-primary text-on-primary text-xs font-semibold hover:bg-primary/90"
                >
                  Study Home
                </Link>
              </div>
            </div>

            {/* Score Cards */}
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
              <div className="p-3.5 rounded-xl bg-primary-fixed/30 border border-primary/30">
                <div className="text-[11px] text-on-surface-variant">Net Score</div>
                <div className="text-xl font-bold text-primary mt-0.5">
                  {submitSummary.score} / {session.questions.length}
                </div>
                <div className="text-[11px] text-on-surface-variant">
                  {submitSummary.percentage}% accuracy
                </div>
              </div>
              <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30">
                <div className="text-[11px] text-on-surface-variant">Correct</div>
                <div className="text-xl font-bold text-emerald-700 dark:text-emerald-300 mt-0.5">
                  {submitSummary.correct_count}
                </div>
              </div>
              <div className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/30">
                <div className="text-[11px] text-on-surface-variant">Incorrect</div>
                <div className="text-xl font-bold text-rose-700 dark:text-rose-300 mt-0.5">
                  {submitSummary.incorrect_count}
                </div>
              </div>
              <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/30">
                <div className="text-[11px] text-on-surface-variant">Marked</div>
                <div className="text-xl font-bold text-amber-700 dark:text-amber-300 mt-0.5">
                  {markedSet.size}
                </div>
              </div>
              <div className="p-3.5 rounded-xl bg-surface-container-low border border-outline-variant/40">
                <div className="text-[11px] text-on-surface-variant">Time / Skipped</div>
                <div className="text-base font-bold text-on-surface mt-0.5">
                  {formatClock(elapsedSeconds)}
                </div>
                <div className="text-[11px] text-on-surface-variant">
                  {submitSummary.skipped_count} skipped
                </div>
              </div>
            </div>

            {submitSummary.queuedOffline && (
              <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-800 dark:text-amber-200 flex items-center gap-2">
                <span className="material-symbols-outlined text-[16px]">cloud_upload</span>
                <span>
                  Offline mode: your attempt is saved in the sync queue and will automatically upload to Folio &amp; your Error Notebook when back online.
                </span>
              </div>
            )}

            {submitSummary.captured_mistakes_count > 0 && (
              <div className="p-3.5 rounded-xl bg-tertiary-fixed/40 border border-tertiary/30 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2 text-on-surface">
                  <span className="material-symbols-outlined text-[18px] text-tertiary">
                    auto_awesome
                  </span>
                  <span>
                    <strong>{submitSummary.captured_mistakes_count}</strong> missed{" "}
                    {submitSummary.captured_mistakes_count === 1 ? "question was" : "questions were"}{" "}
                    added to your SM-2 Error Notebook for targeted review.
                  </span>
                </div>
                <Link
                  href="/error-notebook"
                  className="font-semibold text-primary hover:underline"
                >
                  Review Mistakes Now →
                </Link>
              </div>
            )}

            {/* Review Filters */}
            <div className="flex flex-wrap items-center gap-2">
              {(
                [
                  ["all", `All (${session.questions.length})`],
                  ["incorrect", `Incorrect (${submitSummary.incorrect_count})`],
                  ["marked", `Marked (${markedSet.size})`],
                  ["correct", `Correct (${submitSummary.correct_count})`],
                  ["skipped", `Skipped (${submitSummary.skipped_count})`],
                ] as Array<[ReviewFilter, string]>
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setReviewFilter(key)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-medium border transition-colors ${
                    reviewFilter === key
                      ? "bg-primary text-on-primary border-primary"
                      : "bg-surface-container-low border-outline-variant/40 text-on-surface-variant hover:text-on-surface"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {/* Detailed Question Breakdown */}
            <div className="space-y-3">
              {filteredReviewQuestions.length === 0 ? (
                <div className="p-6 text-center text-xs text-on-surface-variant bg-surface-container-low/50 rounded-xl border border-outline-variant/30">
                  No questions match this filter.
                </div>
              ) : (
                filteredReviewQuestions.map(({ q, idx }) => {
                  const sel = answers[q.id];
                  const expected = q.correct_option_key.toUpperCase();
                  const isCorrect = sel === expected;
                  const wasMarked = markedSet.has(q.id);

                  return (
                    <div
                      key={q.id}
                      className="p-4 rounded-xl bg-surface-container-low/50 border border-outline-variant/35 space-y-2.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="font-mono font-semibold text-on-surface-variant">
                          Q{idx + 1} • {q.sub_unit_title || "Question"}
                        </span>
                        <div className="flex items-center gap-1.5">
                          {wasMarked && (
                            <span className="px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-300 font-medium">
                              Marked
                            </span>
                          )}
                          <span
                            className={`px-2 py-0.5 rounded-full font-semibold ${
                              !sel
                                ? "bg-surface-container text-on-surface-variant"
                                : isCorrect
                                  ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                                  : "bg-rose-500/15 text-rose-700 dark:text-rose-300"
                            }`}
                          >
                            {!sel ? "Skipped" : isCorrect ? "Correct" : "Incorrect"}
                          </span>
                        </div>
                      </div>

                      <p className="text-sm font-medium text-on-surface">{q.stem}</p>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-xs">
                        {q.options.map((opt) => {
                          const k = opt.key.toUpperCase();
                          const isAns = k === expected;
                          const isPick = k === sel;
                          return (
                            <div
                              key={k}
                              className={`px-3 py-2 rounded-lg border ${
                                isAns
                                  ? "bg-emerald-500/10 border-emerald-500/50 text-emerald-800 dark:text-emerald-200 font-medium"
                                  : isPick
                                    ? "bg-rose-500/10 border-rose-500/50 text-rose-800 dark:text-rose-200"
                                    : "bg-surface-container-lowest border-outline-variant/30 text-on-surface-variant"
                              }`}
                            >
                              <strong className="mr-1.5">{k}.</strong>
                              {opt.text}
                            </div>
                          );
                        })}
                      </div>

                      {q.explanation && (
                        <p className="text-xs text-on-surface-variant bg-surface-container-lowest p-3 rounded-lg border border-outline-variant/25">
                          <strong className="text-on-surface">Explanation: </strong>
                          {q.explanation}
                        </p>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>
        )}
      </div>

      {/* Submit Confirmation Modal */}
      {confirmSubmit && (
        <div
          className="fixed inset-0 z-[110] bg-on-surface/50 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setConfirmSubmit(false)}
        >
          <div
            className="w-full max-w-md bg-surface-container-lowest rounded-2xl border border-outline-variant/40 shadow-xl p-5 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 className="font-headline-sm text-base font-semibold text-on-surface">
              Submit {session.mode === "timed_exam" ? "Mock Test" : "Quiz"}?
            </h2>
            <div className="grid grid-cols-3 gap-2 text-center text-xs">
              <div className="p-2.5 rounded-xl bg-emerald-500/10 text-emerald-700 dark:text-emerald-300">
                <div className="font-bold text-base">{counts.answered}</div>
                <div>Answered</div>
              </div>
              <div className="p-2.5 rounded-xl bg-amber-500/10 text-amber-700 dark:text-amber-300">
                <div className="font-bold text-base">{counts.marked}</div>
                <div>Marked</div>
              </div>
              <div className="p-2.5 rounded-xl bg-surface-container text-on-surface-variant">
                <div className="font-bold text-base">{counts.unanswered}</div>
                <div>Unanswered</div>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmSubmit(false)}
                className="px-4 py-2 rounded-xl border border-outline-variant/50 text-xs font-medium text-on-surface"
              >
                Continue Reviewing
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() => void submitSession()}
                className="px-4 py-2 rounded-xl bg-primary text-on-primary text-xs font-semibold hover:bg-primary/90 disabled:opacity-50"
              >
                {submitting ? "Submitting..." : "Confirm Submit"}
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Mobile Bottom Nav on Summary Screen */}
      {phase === "summary" && <MobileBottomNav />}
    </div>
  );
}

"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  cacheFetchedQuestionsIntoOfflineStore,
  enqueueSyncAction,
  getOfflineQuestions,
  type OfflineQuizQuestion,
} from "@/lib/offline/offline-store";
import {
  hasActiveFilterSpec,
  type EmbeddedQuizFilterSpec,
} from "@/lib/quiz/note-quiz-config";

export type { EmbeddedQuizFilterSpec };

interface RawOption {
  key?: string;
  label?: string;
  text?: string;
  content?: string;
}

interface RawQuestion {
  id: string;
  question_text?: string;
  question?: string;
  stem?: string;
  prompt?: string;
  options?: RawOption[] | Record<string, string>;
  option_a?: string;
  option_b?: string;
  option_c?: string;
  option_d?: string;
  correct_option_key?: string;
  correct_answer?: string;
  explanation?: string | null;
  sub_unit_name?: string;
  unit_name?: string;
  subUnitTitle?: string;
  unitTitle?: string;
  topic?: string | null;
  subject?: string | null;
  examTag?: string | null;
  exam_tag?: string | null;
  paper?: string | null;
  questionType?: string | null;
  question_type?: string | null;
  year?: number | null;
  source?: string | null;
}

interface NormalizedOption {
  key: string;
  text: string;
}

interface NormalizedQuestion {
  id: string;
  text: string;
  options: NormalizedOption[];
  correctKey: string;
  explanation: string | null;
  topicLabel: string | null;
  examTag: string | null;
  paper: string | null;
  questionType: string | null;
  year: number | null;
  source: string | null;
}

interface SubmitResult {
  ok?: boolean;
  recorded?: boolean;
  score?: number;
  correct_count?: number;
  incorrect_count?: number;
  skipped_count?: number;
  percentage?: number;
}

export interface EmbeddedNoteQuizProps {
  title?: string;
  subUnitIds: string[];
  unitIds: string[];
  filterSpec?: EmbeddedQuizFilterSpec;
  limit?: number;
  repoSlug?: string;
  notePath?: string;
  compactMargin?: boolean;
}

type QuizViewMode = "collapsed" | "quiz" | "browse" | "summary" | "review";

function normalizeQuestion(raw: RawQuestion): NormalizedQuestion {
  const text =
    raw.question_text ??
    raw.question ??
    raw.stem ??
    raw.prompt ??
    "Untitled question";

  let options: NormalizedOption[] = [];
  if (Array.isArray(raw.options)) {
    options = raw.options
      .map((opt, idx) => {
        const fallbackKey = String.fromCharCode(65 + idx);
        return {
          key: String(opt.key ?? opt.label ?? fallbackKey).toUpperCase(),
          text: String(opt.text ?? opt.content ?? ""),
        };
      })
      .filter((opt) => opt.text.length > 0);
  } else if (raw.options && typeof raw.options === "object") {
    options = Object.entries(raw.options)
      .filter(([, val]) => typeof val === "string" && val.length > 0)
      .map(([k, v]) => ({
        key: k.toUpperCase(),
        text: v,
      }));
  } else {
    const flat: Array<[string, string | undefined]> = [
      ["A", raw.option_a],
      ["B", raw.option_b],
      ["C", raw.option_c],
      ["D", raw.option_d],
    ];
    options = flat
      .filter((pair): pair is [string, string] => Boolean(pair[1]))
      .map(([key, val]) => ({ key, text: val }));
  }

  const correctKey = String(
    raw.correct_option_key ?? raw.correct_answer ?? ""
  ).toUpperCase();

  const topicLabel =
    raw.topic ??
    raw.sub_unit_name ??
    raw.subUnitTitle ??
    raw.subject ??
    raw.unit_name ??
    raw.unitTitle ??
    null;

  const examTag = raw.examTag ?? raw.exam_tag ?? null;
  const questionType = raw.questionType ?? raw.question_type ?? null;
  const parsedYear =
    typeof raw.year === "number" && Number.isFinite(raw.year) ? raw.year : null;

  return {
    id: String(raw.id),
    text,
    options,
    correctKey,
    explanation: raw.explanation ?? null,
    topicLabel,
    examTag,
    paper: raw.paper ?? null,
    questionType,
    year: parsedYear,
    source: raw.source ?? null,
  };
}

function summarizeFilterSpec(spec?: EmbeddedQuizFilterSpec): string {
  if (!spec) return "Filtered question bank quiz";
  const parts: string[] = [];
  if (spec.exams?.length) parts.push(spec.exams.join(", "));
  if (spec.papers?.length) parts.push(spec.papers.join(", "));
  if (spec.topics?.length) parts.push(spec.topics.join(", "));
  else if (spec.subjects?.length) parts.push(spec.subjects.join(", "));
  if (spec.tags?.length) {
    const mode = spec.tagMatchMode === "all" && spec.tags.length > 1 ? " & " : ", ";
    parts.push(`#${spec.tags.join(mode)}`);
  }
  if (spec.questionTypes?.length) {
    parts.push(spec.questionTypes.map((t) => t.toUpperCase()).join("/"));
  }
  if (spec.years?.length) parts.push(spec.years.join(", "));
  if (spec.search?.trim()) parts.push(`"${spec.search.trim()}"`);
  return parts.length > 0 ? parts.join(" • ") : "Filtered question bank quiz";
}

function QuestionProvenancePills({ q }: { q: NormalizedQuestion }) {
  const isPyq = q.questionType?.toLowerCase() === "pyq";
  if (!q.examTag && !q.year && !isPyq && !q.topicLabel) return null;

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {q.examTag && (
        <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-primary-fixed text-on-primary-fixed text-[11px] font-semibold">
          {q.examTag}
        </span>
      )}
      {q.year && (
        <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-tertiary-fixed text-on-tertiary-fixed text-[11px] font-semibold tabular-nums">
          {q.year}
        </span>
      )}
      {isPyq && (
        <span className="inline-flex items-center px-1.5 py-0.5 rounded-md bg-amber-500/15 text-amber-800 dark:text-amber-300 border border-amber-500/30 text-[10px] font-bold uppercase tracking-wide">
          PYQ
        </span>
      )}
      {q.paper && (
        <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-surface-container text-on-surface-variant text-[11px]">
          {q.paper}
        </span>
      )}
      {q.topicLabel && (
        <span className="hidden sm:inline-flex px-2 py-0.5 rounded-md bg-surface-container-lowest text-on-surface-variant text-[11px] border border-outline-variant/30">
          {q.topicLabel}
        </span>
      )}
    </div>
  );
}

function formatScore(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(2);
}

export function EmbeddedNoteQuiz({
  title,
  subUnitIds,
  unitIds,
  filterSpec,
  limit,
  repoSlug,
  notePath,
  compactMargin = false,
}: EmbeddedNoteQuizProps) {
  const [mode, setMode] = useState<QuizViewMode>("collapsed");
  const [questions, setQuestions] = useState<NormalizedQuestion[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Quiz state
  const [currentIndex, setCurrentIndex] = useState(0);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [streak, setStreak] = useState(0);
  const [bestStreak, setBestStreak] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [submitResult, setSubmitResult] = useState<SubmitResult | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const quizStartRef = useRef<number>(Date.now());

  const hasFilterSpec = hasActiveFilterSpec(filterSpec);
  const hasTargets = subUnitIds.length > 0 || unitIds.length > 0 || hasFilterSpec;

  const fetchQuestions = useCallback(
    async (targetMode: "quiz" | "browse") => {
      if (!hasTargets) return;
      setLoading(true);
      setError(null);
      try {
        let loadedQuestions: RawQuestion[] = [];
        if (typeof navigator !== "undefined" && !navigator.onLine) {
          const offlineRes = await getOfflineQuestions({
            subUnitIds,
            unitIds,
            limit,
            shuffle: targetMode === "quiz",
          });
          loadedQuestions = offlineRes.questions as unknown as RawQuestion[];
        } else if (hasFilterSpec && filterSpec) {
          const res = await fetch("/api/quizzes/query", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              ...filterSpec,
              limit,
              shuffle: targetMode === "quiz",
            }),
          });
          const data = (await res.json()) as {
            questions?: RawQuestion[];
            error?: string;
          };
          if (!res.ok) {
            throw new Error(data.error || `Failed to load quiz (${res.status})`);
          }
          loadedQuestions = data.questions ?? [];
          void cacheFetchedQuestionsIntoOfflineStore(
            loadedQuestions as unknown as OfflineQuizQuestion[]
          );
        } else {
          const params = new URLSearchParams();
          if (subUnitIds.length > 0) {
            params.set("subUnitIds", subUnitIds.join(","));
          }
          if (unitIds.length > 0) {
            params.set("unitIds", unitIds.join(","));
          }
          if (limit !== undefined) {
            params.set("limit", String(limit));
          }
          params.set("shuffle", targetMode === "quiz" ? "true" : "false");

          try {
            const res = await fetch(`/api/quizzes/quiz?${params.toString()}`, {
              cache: "no-store",
            });
            const data = (await res.json()) as {
              questions?: RawQuestion[];
              error?: string;
            };
            if (!res.ok) {
              throw new Error(data.error || `Failed to load quiz (${res.status})`);
            }
            loadedQuestions = data.questions ?? [];
            void cacheFetchedQuestionsIntoOfflineStore(
              loadedQuestions as unknown as OfflineQuizQuestion[]
            );
          } catch (onlineErr) {
            const offlineRes = await getOfflineQuestions({
              subUnitIds,
              unitIds,
              limit,
              shuffle: targetMode === "quiz",
            });
            if (offlineRes.questions.length > 0) {
              loadedQuestions = offlineRes.questions as unknown as RawQuestion[];
            } else {
              throw onlineErr;
            }
          }
        }

        const normalized = loadedQuestions.map(normalizeQuestion);
        setQuestions(normalized);
        setCurrentIndex(0);
        setAnswers({});
        setStreak(0);
        setBestStreak(0);
        setSubmitResult(null);
        setSubmitError(null);
        quizStartRef.current = Date.now();
        setMode(targetMode);
      } catch (err) {
        setError(
          err instanceof Error ? err.message : "Failed to load practice quiz."
        );
      } finally {
        setLoading(false);
      }
    },
    [filterSpec, hasFilterSpec, hasTargets, limit, subUnitIds, unitIds]
  );

  const currentQuestion = questions[currentIndex] ?? null;
  const currentSelectedKey = currentQuestion
    ? answers[currentQuestion.id] ?? null
    : null;
  const isCurrentAnswered = currentSelectedKey !== null;

  const handleSelectOption = useCallback(
    (optionKey: string) => {
      if (mode !== "quiz" || !currentQuestion) return;
      if (answers[currentQuestion.id] !== undefined) return;

      const normalizedKey = optionKey.toUpperCase();
      setAnswers((prev) => ({
        ...prev,
        [currentQuestion.id]: normalizedKey,
      }));

      if (normalizedKey === currentQuestion.correctKey) {
        setStreak((prev) => {
          const next = prev + 1;
          setBestStreak((best) => Math.max(best, next));
          return next;
        });
      } else {
        setStreak(0);
      }
    },
    [answers, currentQuestion, mode]
  );

  const finishAndSubmitQuiz = useCallback(async () => {
    setSubmitting(true);
    setSubmitError(null);
    const timeSpentSeconds = Math.max(
      1,
      Math.round((Date.now() - quizStartRef.current) / 1000)
    );
    const payload = {
      session_type: "instant_quiz",
      time_spent_seconds: timeSpentSeconds,
      answers: questions.map((q) => ({
        question_id: q.id,
        selected_option_key: answers[q.id] ?? null,
      })),
    };

    let localCorrect = 0;
    for (const q of questions) {
      if (answers[q.id] === q.correctKey) localCorrect += 1;
    }
    const localPct =
      questions.length > 0 ? Math.round((localCorrect / questions.length) * 100) : 0;

    const queueOfflineProgressAndSubmit = async () => {
      await enqueueSyncAction({
        type: "QUIZ_SUBMIT",
        url: "/api/quizzes/submit",
        method: "POST",
        body: payload as unknown as Record<string, unknown>,
        label: notePath || "Note Practice Quiz",
      });
      if (repoSlug && notePath && questions.length > 0) {
        await enqueueSyncAction({
          type: "PROGRESS_UPDATE",
          url: "/api/me/progress",
          method: "POST",
          body: {
            repoSlug,
            path: notePath,
            quizScorePct: localPct,
            quizQuestionsAttempted: questions.length,
            quizQuestionsCorrect: localCorrect,
          },
          label: `Progress for ${notePath}`,
        });
        window.dispatchEvent(
          new CustomEvent("folio:progress-updated", {
            detail: { repoSlug, path: notePath, quizScorePct: localPct },
          })
        );
      }
    };

    try {
      if (typeof navigator !== "undefined" && !navigator.onLine) {
        await queueOfflineProgressAndSubmit();
        setSubmitError("Saved offline — queued to sync when back online.");
        setSubmitResult({
          recorded: false,
          score: localCorrect,
          correct_count: localCorrect,
          incorrect_count: questions.length - localCorrect,
          percentage: localPct,
        });
        return;
      }

      const res = await fetch("/api/quizzes/submit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as SubmitResult & { error?: string };
      if (!res.ok) {
        setSubmitError(data.error || "Could not save attempt to Folio.");
        setSubmitResult({ recorded: false });
      } else {
        setSubmitResult(data);
      }

      // Always record mastery percentage in Folio's note_progress for tree badges & review queue
      if (repoSlug && notePath && questions.length > 0) {
        const pct =
          typeof data.percentage === "number"
            ? Math.round(data.percentage)
            : localPct;
        void fetch("/api/me/progress", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            repoSlug,
            path: notePath,
            quizScorePct: pct,
            quizQuestionsAttempted: questions.length,
            quizQuestionsCorrect: localCorrect,
          }),
        });
        window.dispatchEvent(
          new CustomEvent("folio:progress-updated", {
            detail: { repoSlug, path: notePath, quizScorePct: pct },
          })
        );
      }
    } catch {
      await queueOfflineProgressAndSubmit();
      setSubmitError("Offline — saved to sync queue and will upload when online.");
      setSubmitResult({
        recorded: false,
        score: localCorrect,
        correct_count: localCorrect,
        incorrect_count: questions.length - localCorrect,
        percentage: localPct,
      });
    } finally {
      setSubmitting(false);
      setMode("summary");
    }
  }, [answers, notePath, questions, repoSlug]);

  const handleNext = useCallback(() => {
    if (mode !== "quiz") return;
    if (currentIndex + 1 < questions.length) {
      setCurrentIndex((prev) => prev + 1);
    } else {
      void finishAndSubmitQuiz();
    }
  }, [currentIndex, finishAndSubmitQuiz, mode, questions.length]);

  // Keyboard shortcuts in Quiz Mode: 1-4 / A-D to answer, Enter / ArrowRight for next
  useEffect(() => {
    if (mode !== "quiz" || !currentQuestion) return;

    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable)
      ) {
        return;
      }

      if (!isCurrentAnswered) {
        const upper = e.key.toUpperCase();
        const keyMap: Record<string, number> = {
          "1": 0,
          "2": 1,
          "3": 2,
          "4": 3,
          A: 0,
          B: 1,
          C: 2,
          D: 3,
        };
        if (upper in keyMap) {
          const opt = currentQuestion.options[keyMap[upper]];
          if (opt) {
            e.preventDefault();
            handleSelectOption(opt.key);
          }
        }
      } else if (e.key === "Enter" || e.key === "ArrowRight") {
        e.preventDefault();
        handleNext();
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [currentQuestion, handleNext, handleSelectOption, isCurrentAnswered, mode]);

  const stats = useMemo(() => {
    let correct = 0;
    let incorrect = 0;
    let skipped = 0;
    for (const q of questions) {
      const selected = answers[q.id];
      if (!selected) {
        skipped += 1;
      } else if (selected === q.correctKey) {
        correct += 1;
      } else {
        incorrect += 1;
      }
    }
    const rawScore = correct * 1 - incorrect * (1 / 3);
    const maxScore = Math.max(1, questions.length);
    const pct = Math.max(0, Math.round((correct / maxScore) * 100));
    return {
      correct: submitResult?.correct_count ?? correct,
      incorrect: submitResult?.incorrect_count ?? incorrect,
      skipped: submitResult?.skipped_count ?? skipped,
      score: submitResult?.score ?? rawScore,
      percentage: submitResult?.percentage ?? pct,
    };
  }, [answers, questions, submitResult]);

  const mistakeQuestions = useMemo(
    () =>
      questions.filter((q) => {
        const selected = answers[q.id];
        return selected !== undefined && selected !== q.correctKey;
      }),
    [answers, questions]
  );

  if (!hasTargets) return null;

  const topicCount = subUnitIds.length + unitIds.length;

  return (
    <section
      aria-label={title || "Linked Practice Quiz"}
      className={`gf-quiz-embed ${compactMargin ? "my-5" : "mt-space-lg"} rounded-2xl border border-outline-variant/40 bg-surface-container-low/60 p-space-md sm:p-space-lg shadow-sm`}
    >
      {/* Collapsed Header Bar */}
      {mode === "collapsed" && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-space-md">
          <div className="flex items-start sm:items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-primary-fixed text-on-primary-fixed flex items-center justify-center shrink-0">
              <span className="material-symbols-outlined text-[20px]">quiz</span>
            </div>
            <div>
              <h2 className="font-headline-sm text-base font-semibold text-on-surface">
                {title || "Linked Practice Quiz"}
              </h2>
              <p className="text-xs text-on-surface-variant font-ui-label-sm">
                {hasFilterSpec
                  ? summarizeFilterSpec(filterSpec)
                  : `${topicCount} linked quiz ${topicCount === 1 ? "topic" : "topics"}`}{" "}
                •{" "}
                {limit !== undefined
                  ? `Up to ${limit} questions`
                  : "All available questions"}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={loading}
              onClick={() => void fetchQuestions("browse")}
              className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 min-h-[44px] rounded-xl border border-outline-variant/60 bg-surface-container-lowest hover:bg-surface-container text-on-surface font-ui-label-md text-xs font-medium transition-colors disabled:opacity-50"
            >
              <span className="material-symbols-outlined text-[16px]">
                menu_book
              </span>
              <span>Browse Questions</span>
            </button>
            <button
              type="button"
              disabled={loading}
              onClick={() => void fetchQuestions("quiz")}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2 min-h-[44px] rounded-xl bg-primary hover:bg-primary/90 text-on-primary font-ui-label-md text-xs font-semibold transition-colors shadow-sm disabled:opacity-50"
            >
              <span className="material-symbols-outlined text-[16px]">
                play_arrow
              </span>
              <span>{loading ? "Loading..." : "Start Quiz"}</span>
            </button>
          </div>
        </div>
      )}

      {error && (
        <div className="mt-3 p-3 rounded-xl border border-error/40 bg-error-container/30 text-on-error-container text-xs flex items-center justify-between gap-2">
          <span>{error}</span>
          <button
            type="button"
            onClick={() => setError(null)}
            className="underline font-medium shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Empty Questions State */}
      {mode !== "collapsed" && !loading && questions.length === 0 && (
        <div className="py-6 text-center space-y-3">
          <p className="text-sm text-on-surface-variant">
            No questions found for the linked quiz topic IDs.
          </p>
          <button
            type="button"
            onClick={() => setMode("collapsed")}
            className="px-4 py-2 min-h-[44px] rounded-xl bg-surface-container-lowest border border-outline-variant/50 text-xs font-medium text-on-surface"
          >
            Close
          </button>
        </div>
      )}

      {/* Interactive Quiz Mode */}
      {mode === "quiz" && currentQuestion && (
        <div className="space-y-4">
          {/* Top Bar */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="font-ui-label-md text-xs font-semibold text-primary">
                Question {currentIndex + 1} of {questions.length}
              </span>
              {streak >= 2 && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-tertiary-fixed text-on-tertiary-fixed text-[11px] font-semibold">
                  <span className="material-symbols-outlined text-[13px]">
                    local_fire_department
                  </span>
                  {streak} streak
                </span>
              )}
              <QuestionProvenancePills q={currentQuestion} />
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setMode("browse")}
                className="px-2.5 py-1.5 rounded-lg text-xs text-on-surface-variant hover:text-on-surface hover:bg-surface-container transition-colors"
              >
                Browse
              </button>
              <button
                type="button"
                onClick={() => setMode("collapsed")}
                className="px-2.5 py-1.5 rounded-lg text-xs text-on-surface-variant hover:text-on-surface hover:bg-surface-container transition-colors"
              >
                Collapse
              </button>
            </div>
          </div>

          {/* Progress Bar */}
          <div className="h-1.5 w-full rounded-full bg-surface-container overflow-hidden">
            <div
              className="h-full bg-primary transition-all duration-300"
              style={{
                width: `${((currentIndex + (isCurrentAnswered ? 1 : 0)) / questions.length) * 100}%`,
              }}
            />
          </div>

          {/* Question Stem */}
          <div className="p-space-md rounded-xl bg-surface-container-lowest border border-outline-variant/30">
            <p className="text-sm sm:text-base text-on-surface leading-relaxed font-medium whitespace-pre-wrap">
              {currentQuestion.text}
            </p>
          </div>

          {/* Options */}
          <div className="grid grid-cols-1 gap-2.5">
            {currentQuestion.options.map((opt, idx) => {
              const isSelected = currentSelectedKey === opt.key;
              const isCorrectOption = opt.key === currentQuestion.correctKey;

              let optionClasses =
                "border-outline-variant/50 bg-surface-container-lowest hover:border-primary/60 hover:bg-surface-container/60 text-on-surface";

              if (isCurrentAnswered) {
                if (isCorrectOption) {
                  optionClasses =
                    "border-emerald-500/70 bg-emerald-500/10 text-on-surface";
                } else if (isSelected && !isCorrectOption) {
                  optionClasses =
                    "border-rose-500/70 bg-rose-500/10 text-on-surface";
                } else {
                  optionClasses =
                    "border-outline-variant/30 bg-surface-container-lowest/60 text-on-surface-variant opacity-75";
                }
              }

              return (
                <button
                  key={opt.key}
                  type="button"
                  disabled={isCurrentAnswered}
                  onClick={() => handleSelectOption(opt.key)}
                  className={`w-full text-left px-3.5 py-3 min-h-[44px] rounded-xl border transition-all flex items-start gap-3 ${optionClasses}`}
                >
                  <span
                    className={`w-6 h-6 rounded-md flex items-center justify-center text-xs font-bold shrink-0 mt-0.5 ${
                      isCurrentAnswered && isCorrectOption
                        ? "bg-emerald-600 text-white"
                        : isCurrentAnswered && isSelected && !isCorrectOption
                          ? "bg-rose-600 text-white"
                          : "bg-surface-container text-on-surface-variant"
                    }`}
                  >
                    {opt.key || idx + 1}
                  </span>
                  <span className="text-sm leading-snug flex-1 whitespace-pre-wrap">
                    {opt.text}
                  </span>
                  {isCurrentAnswered && isCorrectOption && (
                    <span className="material-symbols-outlined text-[18px] text-emerald-600 shrink-0">
                      check_circle
                    </span>
                  )}
                  {isCurrentAnswered && isSelected && !isCorrectOption && (
                    <span className="material-symbols-outlined text-[18px] text-rose-600 shrink-0">
                      cancel
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {/* Explanation + Next Button */}
          {isCurrentAnswered && (
            <div className="space-y-3 pt-1">
              {currentQuestion.explanation && (
                <div className="p-3.5 rounded-xl bg-surface-container-lowest border border-outline-variant/40 text-xs sm:text-sm text-on-surface-variant leading-relaxed">
                  <div className="font-semibold text-on-surface mb-1 flex items-center gap-1.5">
                    <span className="material-symbols-outlined text-[16px] text-primary">
                      lightbulb
                    </span>
                    <span>Explanation</span>
                  </div>
                  <p className="whitespace-pre-wrap">
                    {currentQuestion.explanation}
                  </p>
                </div>
              )}

              <div className="flex items-center justify-between gap-3">
                <span className="hidden sm:inline text-[11px] text-on-surface-variant">
                  Shortcuts: 1–4 / A–D to answer • Enter / → for next
                </span>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={handleNext}
                  className="ml-auto inline-flex items-center gap-1.5 px-4 py-2.5 min-h-[44px] rounded-xl bg-primary hover:bg-primary/90 text-on-primary text-xs font-semibold transition-colors disabled:opacity-50"
                >
                  <span>
                    {submitting
                      ? "Submitting..."
                      : currentIndex + 1 < questions.length
                        ? "Next Question"
                        : "Finish & Submit"}
                  </span>
                  <span className="material-symbols-outlined text-[16px]">
                    arrow_forward
                  </span>
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Summary View */}
      {mode === "summary" && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-headline-sm text-base font-semibold text-on-surface">
                Quiz Complete
              </h3>
              <p className="text-xs text-on-surface-variant">
                Best streak: {bestStreak} • {questions.length} questions
              </p>
            </div>
            <button
              type="button"
              onClick={() => setMode("collapsed")}
              className="px-3 py-1.5 rounded-lg text-xs text-on-surface-variant hover:text-on-surface hover:bg-surface-container"
            >
              Collapse
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <div className="p-3 rounded-xl bg-surface-container-lowest border border-outline-variant/30">
              <div className="text-[11px] text-on-surface-variant">Score</div>
              <div className="text-lg font-bold text-primary">
                {formatScore(stats.score)} ({stats.percentage}%)
              </div>
            </div>
            <div className="p-3 rounded-xl bg-surface-container-lowest border border-outline-variant/30">
              <div className="text-[11px] text-on-surface-variant">Correct</div>
              <div className="text-lg font-bold text-emerald-600">
                {stats.correct}
              </div>
            </div>
            <div className="p-3 rounded-xl bg-surface-container-lowest border border-outline-variant/30">
              <div className="text-[11px] text-on-surface-variant">
                Incorrect
              </div>
              <div className="text-lg font-bold text-rose-600">
                {stats.incorrect}
              </div>
            </div>
            <div className="p-3 rounded-xl bg-surface-container-lowest border border-outline-variant/30">
              <div className="text-[11px] text-on-surface-variant">Skipped</div>
              <div className="text-lg font-bold text-on-surface-variant">
                {stats.skipped}
              </div>
            </div>
          </div>

          {/* Sync Status */}
          <div
            className={`p-3 rounded-xl border text-xs flex items-center gap-2 ${
              submitResult?.recorded
                ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                : "border-outline-variant/40 bg-surface-container-lowest text-on-surface-variant"
            }`}
          >
            <span className="material-symbols-outlined text-[16px]">
              {submitResult?.recorded ? "cloud_done" : "laptop_mac"}
            </span>
            <span>
              {submitResult?.recorded
                ? "Saved to Folio Practice History & Leaderboard"
                : submitError || "Local practice only"}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void fetchQuestions("quiz")}
              className="inline-flex items-center gap-1.5 px-4 py-2 min-h-[44px] rounded-xl bg-primary hover:bg-primary/90 text-on-primary text-xs font-semibold transition-colors"
            >
              <span className="material-symbols-outlined text-[16px]">
                replay
              </span>
              <span>Retake</span>
            </button>
            {mistakeQuestions.length > 0 && (
              <button
                type="button"
                onClick={() => setMode("review")}
                className="inline-flex items-center gap-1.5 px-4 py-2 min-h-[44px] rounded-xl border border-outline-variant/60 bg-surface-container-lowest hover:bg-surface-container text-on-surface text-xs font-medium transition-colors"
              >
                <span className="material-symbols-outlined text-[16px]">
                  fact_check
                </span>
                <span>Review Mistakes ({mistakeQuestions.length})</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setMode("browse")}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[44px] rounded-xl text-xs font-medium text-on-surface-variant hover:text-on-surface hover:bg-surface-container transition-colors"
            >
              Browse All
            </button>
          </div>
        </div>
      )}

      {/* Browse Mode or Review Mistakes Mode */}
      {(mode === "browse" || mode === "review") && questions.length > 0 && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-headline-sm text-base font-semibold text-on-surface">
                {mode === "review"
                  ? `Review Mistakes (${mistakeQuestions.length})`
                  : `Browse Questions (${questions.length})`}
              </h3>
              <p className="text-xs text-on-surface-variant">
                {mode === "review"
                  ? "Questions answered incorrectly in this session"
                  : "All linked questions with answers and explanations"}
              </p>
            </div>
            <div className="flex items-center gap-2">
              {mode === "review" && (
                <button
                  type="button"
                  onClick={() => setMode("summary")}
                  className="px-3 py-1.5 rounded-lg text-xs font-medium bg-surface-container-lowest border border-outline-variant/50 text-on-surface hover:bg-surface-container"
                >
                  Back to Summary
                </button>
              )}
              <button
                type="button"
                onClick={() => void fetchQuestions("quiz")}
                className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-primary text-on-primary hover:bg-primary/90"
              >
                Start Quiz
              </button>
              <button
                type="button"
                onClick={() => setMode("collapsed")}
                className="px-2.5 py-1.5 rounded-lg text-xs text-on-surface-variant hover:text-on-surface hover:bg-surface-container"
              >
                Collapse
              </button>
            </div>
          </div>

          <div className="space-y-3">
            {(mode === "review" ? mistakeQuestions : questions).map((q, idx) => {
              const userChoice = answers[q.id];
              return (
                <div
                  key={q.id}
                  className="p-space-md rounded-xl bg-surface-container-lowest border border-outline-variant/40 space-y-2.5"
                >
                  <div className="flex flex-col gap-1.5">
                    <QuestionProvenancePills q={q} />
                    <p className="text-sm font-medium text-on-surface whitespace-pre-wrap">
                      <span className="text-primary font-semibold mr-1.5">
                        {idx + 1}.
                      </span>
                      {q.text}
                    </p>
                    {q.source && (
                      <div className="text-[11px] text-on-surface-variant">
                        Source: {q.source}
                      </div>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                    {q.options.map((opt) => {
                      const isCorrect = opt.key === q.correctKey;
                      const isUserWrong =
                        mode === "review" &&
                        userChoice === opt.key &&
                        !isCorrect;
                      return (
                        <div
                          key={opt.key}
                          className={`px-3 py-2 rounded-lg border text-xs flex items-start gap-2 ${
                            isCorrect
                              ? "border-emerald-500/60 bg-emerald-500/10 text-on-surface font-medium"
                              : isUserWrong
                                ? "border-rose-500/60 bg-rose-500/10 text-on-surface"
                                : "border-outline-variant/30 bg-surface-container-low/40 text-on-surface-variant"
                          }`}
                        >
                          <span className="font-bold shrink-0">{opt.key}.</span>
                          <span className="whitespace-pre-wrap">{opt.text}</span>
                        </div>
                      );
                    })}
                  </div>

                  {q.explanation && (
                    <div className="pt-1 text-xs text-on-surface-variant leading-relaxed border-t border-outline-variant/20">
                      <span className="font-semibold text-on-surface">
                        Explanation:{" "}
                      </span>
                      <span className="whitespace-pre-wrap">{q.explanation}</span>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}

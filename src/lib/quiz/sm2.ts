export type ErrorNotebookStatus = "REVIEW" | "MASTERED";

export interface Sm2State {
  status: ErrorNotebookStatus;
  consecutiveCorrect: number;
  repetitions: number;
  intervalDays: number;
  easeFactor: number;
  nextReviewAt: string;
}

export const MASTERED_STREAK_TARGET = 3;

/**
 * Computes next SM-2 spaced repetition state for an Error Notebook card.
 * - Incorrect answer resets streak & repetitions to 0 and interval to 1 day (or immediate due on test miss).
 * - Correct answer uses SM-2 interval progression (1d -> 6d -> interval * EF) and graduates REVIEW -> MASTERED at 3 consecutive correct answers.
 */
export function computeNextSm2State(params: {
  previous: {
    consecutiveCorrect: number;
    repetitions: number;
    intervalDays: number;
    easeFactor: number;
  };
  isCorrect: boolean;
  quality?: number; // 0-5 (defaults: 4 for correct, 1 for incorrect)
  immediateIfWrong?: boolean;
  now?: Date;
}): Sm2State {
  const nowDate = params.now ?? new Date();
  const prevEf = Number.isFinite(params.previous.easeFactor)
    ? params.previous.easeFactor
    : 2.5;

  if (!params.isCorrect) {
    const nextEf = Math.max(1.3, Number((prevEf - 0.2).toFixed(2)));
    const nextDate = params.immediateIfWrong
      ? nowDate
      : new Date(nowDate.getTime() + 24 * 60 * 60 * 1000);
    return {
      status: "REVIEW",
      consecutiveCorrect: 0,
      repetitions: 0,
      intervalDays: 1,
      easeFactor: nextEf,
      nextReviewAt: nextDate.toISOString(),
    };
  }

  const q = Math.max(3, Math.min(5, Math.round(params.quality ?? 4)));
  const nextConsecutive = Math.max(0, params.previous.consecutiveCorrect) + 1;
  const nextReps = Math.max(0, params.previous.repetitions) + 1;

  let nextInterval: number;
  if (nextReps === 1) {
    nextInterval = 1;
  } else if (nextReps === 2) {
    nextInterval = 6;
  } else {
    nextInterval = Math.max(
      1,
      Math.round(Math.max(1, params.previous.intervalDays) * prevEf)
    );
  }

  const efDelta = 0.1 - (5 - q) * (0.08 + (5 - q) * 0.02);
  const nextEf = Math.max(1.3, Number((prevEf + efDelta).toFixed(2)));
  const status: ErrorNotebookStatus =
    nextConsecutive >= MASTERED_STREAK_TARGET ? "MASTERED" : "REVIEW";
  const nextDate = new Date(
    nowDate.getTime() + nextInterval * 24 * 60 * 60 * 1000
  );

  return {
    status,
    consecutiveCorrect: nextConsecutive,
    repetitions: nextReps,
    intervalDays: nextInterval,
    easeFactor: nextEf,
    nextReviewAt: nextDate.toISOString(),
  };
}

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { ensureBootstrapped } from "@/lib/db/seed";
import { getCurrentUser } from "@/lib/auth/session";
import { gradeAndRecordQuizSubmission } from "@/lib/db/quiz-queries";
import { recordStandalonePracticeSession } from "@/lib/db/practice-queries";

const submitSchema = z.object({
  session_type: z.enum(["timed_exam", "instant_quiz"]).default("instant_quiz"),
  time_spent_seconds: z.number().int().min(0).default(0),
  negative_marking: z.number().min(0).max(1).optional(),
  record_leaderboard_session: z.boolean().optional(),
  repo_slug: z.string().optional(),
  session_label: z.string().optional(),
  answers: z.array(
    z.object({
      question_id: z.string().min(1),
      selected_option_key: z.string().nullable(),
    })
  ),
});

export async function POST(req: NextRequest) {
  await ensureBootstrapped();
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const rawBody = await req.json().catch(() => null);
  const parsed = submitSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid submit payload" }, { status: 400 });
  }

  const result = await gradeAndRecordQuizSubmission({
    userId: user.id,
    timeSpentSeconds: parsed.data.time_spent_seconds,
    negativeMarking: parsed.data.negative_marking,
    answers: parsed.data.answers,
  });

  if (parsed.data.record_leaderboard_session && parsed.data.answers.length > 0) {
    await recordStandalonePracticeSession({
      userId: user.id,
      repoSlug: parsed.data.repo_slug,
      pathLabel:
        parsed.data.session_label ||
        (parsed.data.session_type === "timed_exam"
          ? "Custom Mock Test"
          : "Custom Practice Quiz"),
      questionsAttempted: parsed.data.answers.length,
      questionsCorrect: result.correct_count,
    });
  }

  return NextResponse.json(result);
}

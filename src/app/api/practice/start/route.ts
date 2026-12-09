import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { ensureBootstrapped } from "@/lib/db/seed";
import { getCurrentUser, toPrincipalContext } from "@/lib/auth/session";
import { buildCustomPracticeSession } from "@/lib/db/practice-queries";

const startSchema = z.object({
  selections: z
    .array(
      z.object({
        repoSlug: z.string().min(1),
        path: z.string().min(1),
      })
    )
    .min(1),
  questionCount: z.number().int().min(1).max(500).optional(),
  shuffle: z.boolean().optional(),
});

export async function POST(req: NextRequest) {
  await ensureBootstrapped();
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const raw = await req.json().catch(() => null);
  const parsed = startSchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Select at least one note with linked quizzes." },
      { status: 400 }
    );
  }

  const ctx = toPrincipalContext(user);
  const session = await buildCustomPracticeSession({
    ctx,
    selections: parsed.data.selections,
    count: parsed.data.questionCount,
    shuffle: parsed.data.shuffle ?? true,
  });

  if (session.questions.length === 0) {
    return NextResponse.json(
      { error: "No questions available for the selected notes." },
      { status: 404 }
    );
  }

  return NextResponse.json(session);
}

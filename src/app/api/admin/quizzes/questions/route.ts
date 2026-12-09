import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { ensureBootstrapped } from "@/lib/db/seed";
import { isAuthorizedQuizAdmin } from "@/lib/auth/api-token";
import { addQuizQuestionsToTopic } from "@/lib/db/quiz-queries";

const addQuestionsSchema = z.object({
  subUnitId: z.string().min(1),
  skipDuplicates: z.boolean().optional(),
  questions: z
    .array(
      z.object({
        id: z.string().min(1).optional(),
        stem: z.string().min(1),
        options: z.union([
          z.array(z.object({ key: z.string(), text: z.string() })),
          z.object({
            A: z.string(),
            B: z.string(),
            C: z.string(),
            D: z.string(),
          }),
        ]),
        correctOptionKey: z.enum(["A", "B", "C", "D"]),
        explanation: z.string().nullable().optional(),
      })
    )
    .min(1)
    .max(200),
});

export async function POST(req: NextRequest) {
  await ensureBootstrapped();
  if (!(await isAuthorizedQuizAdmin(req))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const raw = await req.json().catch(() => null);
  const parsed = addQuestionsSchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid questions payload", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  try {
    const result = await addQuizQuestionsToTopic(parsed.data);
    return NextResponse.json(result);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to add questions" },
      { status: 404 }
    );
  }
}

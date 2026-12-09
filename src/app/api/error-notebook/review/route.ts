import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { ensureBootstrapped } from "@/lib/db/seed";
import { getCurrentUser } from "@/lib/auth/session";
import { recordErrorNotebookReview } from "@/lib/db/practice-queries";

const reviewSchema = z.object({
  questionId: z.string().min(1),
  selectedOptionKey: z.string().min(1),
  quality: z.number().int().min(0).max(5).optional(),
});

export async function POST(req: NextRequest) {
  await ensureBootstrapped();
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const raw = await req.json().catch(() => null);
  const parsed = reviewSchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid review payload" }, { status: 400 });
  }

  try {
    const result = await recordErrorNotebookReview({
      userId: user.id,
      questionId: parsed.data.questionId,
      selectedOptionKey: parsed.data.selectedOptionKey,
      quality: parsed.data.quality,
    });
    return NextResponse.json(result);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to record review" },
      { status: 404 }
    );
  }
}

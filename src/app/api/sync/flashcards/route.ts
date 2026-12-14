import { z } from "zod";
import { ensureBootstrapped } from "@/lib/db/seed";
import { authenticateStudySyncRequest } from "@/lib/study/study-sync-auth";
import {
  buildKindleFlashcardsPayload,
  recordKindleFlashcardReviews,
} from "@/lib/study/flashcards";

export const dynamic = "force-dynamic";

const reviewSyncSchema = z.object({
  device_id: z.string().min(1).default("kindle"),
  reviews: z
    .array(
      z.object({
        card_id: z.string().min(1),
        rating: z.enum(["again", "hard", "good", "easy"]).or(z.string().min(1)),
        repetitions: z.number().int().min(0).optional(),
        interval_days: z.number().int().min(0).optional(),
        ease_factor: z.number().min(1).max(5).optional(),
        last_reviewed_at: z.string().nullable().optional(),
        next_review_at: z.string().nullable().optional(),
      })
    )
    .min(1)
    .max(2000),
});

export async function GET(req: Request) {
  await ensureBootstrapped();
  const authResult = await authenticateStudySyncRequest(req);
  if (!authResult.ok) {
    return authResult.response;
  }

  const url = new URL(req.url);
  const goalId = url.searchParams.get("goal_id")?.trim() || undefined;
  const ifNoneMatch = url.searchParams.get("since_hash")?.trim() || undefined;

  const payload = await buildKindleFlashcardsPayload(authResult.user.id, {
    goalId,
  });

  if (ifNoneMatch && ifNoneMatch === payload.version_hash) {
    return Response.json({
      ok: true,
      unchanged: true,
      version_hash: payload.version_hash,
      generated_at: payload.generated_at,
    });
  }

  return Response.json(payload);
}

export async function POST(req: Request) {
  await ensureBootstrapped();
  const authResult = await authenticateStudySyncRequest(req);
  if (!authResult.ok) {
    return authResult.response;
  }

  const raw = await req.json().catch(() => null);
  const parsed = reviewSyncSchema.safeParse(raw);
  if (!parsed.success) {
    return Response.json(
      {
        ok: false,
        error: "Invalid flashcard review sync payload.",
        details: parsed.error.flatten(),
      },
      { status: 400 }
    );
  }

  const res = await recordKindleFlashcardReviews(
    authResult.user.id,
    parsed.data.device_id,
    parsed.data.reviews
  );

  return Response.json({
    ok: true,
    saved_count: res.savedCount,
    synced_at: new Date().toISOString(),
  });
}

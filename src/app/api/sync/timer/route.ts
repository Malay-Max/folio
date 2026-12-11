import { revalidatePath } from "next/cache";
import { getDb } from "@/lib/db";
import { ensureBootstrapped } from "@/lib/db/seed";
import { authenticateStudySyncRequest } from "@/lib/study/study-sync-auth";
import {
  timerPayloadSchema,
  upsertStudyTimerState,
} from "@/lib/study/study-queries";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  await ensureBootstrapped();
  const authResult = await authenticateStudySyncRequest(req);
  if (!authResult.ok) {
    return authResult.response;
  }

  let rawBody: unknown;
  try {
    rawBody = await req.json();
  } catch {
    return Response.json(
      { ok: false, error: "Invalid JSON body." },
      { status: 400 }
    );
  }

  const parsed = timerPayloadSchema.safeParse(rawBody);
  if (!parsed.success) {
    return Response.json(
      {
        ok: false,
        error: "Invalid timer payload.",
        details: parsed.error.flatten(),
      },
      { status: 400 }
    );
  }

  const db = getDb();
  const updatedAt = await upsertStudyTimerState(
    db,
    authResult.user.id,
    parsed.data
  );

  try {
    revalidatePath("/");
  } catch {
    // Ignore outside Next.js request context
  }

  return Response.json({
    ok: true,
    updated_at: updatedAt,
    device_id: parsed.data.device_id,
  });
}

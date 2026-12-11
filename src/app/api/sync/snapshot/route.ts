import { revalidatePath } from "next/cache";
import { getDb } from "@/lib/db";
import { ensureBootstrapped } from "@/lib/db/seed";
import { authenticateStudySyncRequest } from "@/lib/study/study-sync-auth";
import { applyStudySnapshot, snapshotSchema } from "@/lib/study/study-queries";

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

  const parsed = snapshotSchema.safeParse(rawBody);
  if (!parsed.success) {
    return Response.json(
      {
        ok: false,
        error: "Invalid snapshot payload.",
        details: parsed.error.flatten(),
      },
      { status: 400 }
    );
  }

  const db = getDb();
  const res = await applyStudySnapshot(db, authResult.user.id, parsed.data);
  if (!res.ok) {
    return Response.json(
      { ok: false, error: res.error },
      { status: res.status }
    );
  }

  try {
    revalidatePath("/");
  } catch {
    // Ignore outside Next.js request context
  }

  return Response.json({
    ok: true,
    synced_at: res.syncedAt,
    counts: res.counts,
    total_seconds: res.totalSeconds,
  });
}

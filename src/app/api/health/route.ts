import { ensureBootstrapped } from "@/lib/db/seed";
import { authenticateStudySyncRequest } from "@/lib/study/study-sync-auth";
import { computeQuickFlashcardsVersion } from "@/lib/study/flashcards";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  await ensureBootstrapped();
  const authResult = await authenticateStudySyncRequest(req);
  if (!authResult.ok) {
    return authResult.response;
  }

  const flashcardsVersion = await computeQuickFlashcardsVersion(
    authResult.user.id
  );

  return Response.json({
    ok: true,
    server_time: new Date().toISOString(),
    flashcards_version: flashcardsVersion,
    user: {
      id: authResult.user.id,
      fullName: authResult.user.name,
    },
  });
}

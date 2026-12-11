import { ensureBootstrapped } from "@/lib/db/seed";
import { authenticateStudySyncRequest } from "@/lib/study/study-sync-auth";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  await ensureBootstrapped();
  const authResult = await authenticateStudySyncRequest(req);
  if (!authResult.ok) {
    return authResult.response;
  }

  return Response.json({
    ok: true,
    server_time: new Date().toISOString(),
    user: {
      id: authResult.user.id,
      fullName: authResult.user.name,
    },
  });
}

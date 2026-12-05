import { NextRequest, NextResponse } from "next/server";
import { ensureBootstrapped } from "@/lib/db/seed";
import { getCurrentUser } from "@/lib/auth/session";
import { getRepositoryBySlug } from "@/lib/db/queries";

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ slug: string }> }
) {
  await ensureBootstrapped();
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { slug } = await context.params;
  const repo = await getRepositoryBySlug(slug);
  if (!repo) {
    return NextResponse.json({ error: "Repository not found" }, { status: 404 });
  }

  return NextResponse.json(
    {
      slug: repo.slug,
      lastCommitSha: repo.lastCommitSha,
      lastSyncedAt: repo.lastSyncedAt,
      syncStatus: repo.syncStatus,
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}

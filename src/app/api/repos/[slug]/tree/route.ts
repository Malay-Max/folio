import { NextRequest, NextResponse } from "next/server";
import { ensureBootstrapped } from "@/lib/db/seed";
import { getCurrentUser, toPrincipalContext } from "@/lib/auth/session";
import {
  getAuthorizedTreeForRepo,
  getRepositoryBySlug,
} from "@/lib/db/queries";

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
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const ctx = toPrincipalContext(user);
  const { tree, flatFiles, totalFiles } = await getAuthorizedTreeForRepo(
    repo.id,
    ctx
  );

  if (
    totalFiles === 0 &&
    ctx.systemRole !== "SUPER_ADMIN" &&
    ctx.systemRole !== "REPO_ADMIN"
  ) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  return NextResponse.json({
    repository: repo,
    tree,
    flatFiles,
    totalFiles,
  });
}

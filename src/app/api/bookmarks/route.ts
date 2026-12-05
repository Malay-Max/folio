import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { ensureBootstrapped } from "@/lib/db/seed";
import { getCurrentUser, toPrincipalContext } from "@/lib/auth/session";
import {
  getAccessRulesForRepo,
  getRepositoryBySlug,
  getUserBookmarks,
} from "@/lib/db/queries";
import { evaluatePathAccess, normalizeRepoPath } from "@/lib/acl/engine";

const toggleSchema = z.object({
  repoSlug: z.string().min(1),
  path: z.string().min(1),
});

export async function GET() {
  await ensureBootstrapped();
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const bookmarks = await getUserBookmarks(user.id, toPrincipalContext(user));
  return NextResponse.json({ bookmarks });
}

export async function POST(req: NextRequest) {
  await ensureBootstrapped();
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = await req.json().catch(() => null);
  const parsed = toggleSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid payload" }, { status: 400 });
  }

  const repo = await getRepositoryBySlug(parsed.data.repoSlug);
  if (!repo) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const normPath = normalizeRepoPath(parsed.data.path);
  const rules = await getAccessRulesForRepo(repo.id);
  const evalRes = evaluatePathAccess(toPrincipalContext(user), rules, normPath, "READ");
  if (!evalRes.allowed) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const db = getDb();
  const existing = await db.get<{ path: string }>(
    `SELECT path FROM bookmarks WHERE user_id = $1 AND repository_id = $2 AND path = $3`,
    [user.id, repo.id, normPath]
  );

  if (existing) {
    await db.run(
      `DELETE FROM bookmarks WHERE user_id = $1 AND repository_id = $2 AND path = $3`,
      [user.id, repo.id, normPath]
    );
    return NextResponse.json({ ok: true, bookmarked: false });
  }

  await db.run(
    `INSERT INTO bookmarks (user_id, repository_id, path, created_at) VALUES ($1, $2, $3, $4)`,
    [user.id, repo.id, normPath, new Date().toISOString()]
  );
  return NextResponse.json({ ok: true, bookmarked: true });
}

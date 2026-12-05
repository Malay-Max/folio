import path from "node:path";
import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { ensureBootstrapped } from "@/lib/db/seed";
import { getCurrentUser, toPrincipalContext } from "@/lib/auth/session";
import {
  getAccessRulesForRepo,
  getAuthorizedTreeForRepo,
  getRepoNodes,
  getRepositoryBySlug,
} from "@/lib/db/queries";
import {
  evaluatePathAccess,
  isPathTraversalAttempt,
  normalizeRepoPath,
} from "@/lib/acl/engine";
import { readRepoFileSafe } from "@/lib/git/sync";
import { renderStudyMarkdown } from "@/lib/markdown/render";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ slug: string }> }
) {
  await ensureBootstrapped();
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { slug } = await context.params;
  const rawPath = req.nextUrl.searchParams.get("path") || "";
  if (!rawPath || isPathTraversalAttempt(rawPath)) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const targetPath = normalizeRepoPath(rawPath);
  const repo = await getRepositoryBySlug(slug);
  if (!repo) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const ctx = toPrincipalContext(user);
  const rules = await getAccessRulesForRepo(repo.id);
  const evaluation = evaluatePathAccess(ctx, rules, targetPath, "READ");
  if (!evaluation.allowed) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const safeFile = readRepoFileSafe(repo.id, targetPath);
  if (!safeFile) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const ext = path.posix.extname(targetPath).toLowerCase();
  const isMarkdown = [".md", ".markdown", ".mdx"].includes(ext);

  const [allNodes, treeData] = await Promise.all([
    getRepoNodes(repo.id),
    getAuthorizedTreeForRepo(repo.id, ctx),
  ]);

  const authorizedPaths = treeData.flatFiles.map((f) => f.path);
  const nodeMeta = allNodes.find((n) => n.path === targetPath);

  let rendered;
  if (isMarkdown) {
    rendered = await renderStudyMarkdown(safeFile.buffer.toString("utf8"), {
      repoSlug: repo.slug,
      filePath: targetPath,
      enableWikilinks: repo.enableWikilinks,
      availablePaths: authorizedPaths,
    });
  } else {
    const rawCode = safeFile.buffer.toString("utf8");
    const fenced = "```" + (ext.slice(1) || "text") + "\n" + rawCode + "\n```";
    rendered = await renderStudyMarkdown(fenced, {
      repoSlug: repo.slug,
      filePath: targetPath,
      enableWikilinks: false,
    });
    rendered.title = path.posix.basename(targetPath);
  }

  // Track reading history & check bookmark
  const db = getDb();
  const nowIso = new Date().toISOString();
  await db.run(
    `INSERT INTO reading_history (user_id, repository_id, path, last_opened_at)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (user_id, repository_id, path) DO UPDATE SET last_opened_at = $4`,
    [user.id, repo.id, targetPath, nowIso]
  );

  const bookmarkRow = await db.get<{ path: string }>(
    `SELECT path FROM bookmarks WHERE user_id = $1 AND repository_id = $2 AND path = $3`,
    [user.id, repo.id, targetPath]
  );

  // Prev / Next note within authorized flat files
  const idx = treeData.flatFiles.findIndex((f) => f.path === targetPath);
  const prevNote = idx > 0 ? treeData.flatFiles[idx - 1] : null;
  const nextNote =
    idx >= 0 && idx < treeData.flatFiles.length - 1
      ? treeData.flatFiles[idx + 1]
      : null;

  return NextResponse.json({
    repository: repo,
    path: targetPath,
    extension: ext,
    isBookmarked: Boolean(bookmarkRow),
    canExport: evaluation.canExport,
    lastCommitAt: nodeMeta?.lastCommitAt || repo.lastCommitAt,
    lastCommitAuthor: repo.showCommitAuthor ? nodeMeta?.lastCommitAuthor : null,
    prevNote,
    nextNote,
    ...rendered,
  });
}

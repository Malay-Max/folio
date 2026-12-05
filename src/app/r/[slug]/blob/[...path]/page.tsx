import path from "node:path";
import { notFound, redirect } from "next/navigation";
import { getDb } from "@/lib/db";
import { ensureBootstrapped } from "@/lib/db/seed";
import { getCurrentUser, toPrincipalContext } from "@/lib/auth/session";
import {
  getAccessRulesForRepo,
  getAuthorizedRepositoriesWithCounts,
  getAuthorizedTreeForRepo,
  getRepoNodes,
  getRepositoryBySlug,
  getUserBookmarks,
} from "@/lib/db/queries";
import {
  evaluatePathAccess,
  isPathTraversalAttempt,
  normalizeRepoPath,
} from "@/lib/acl/engine";
import { readRepoFileSafe } from "@/lib/git/sync";
import { renderStudyMarkdown } from "@/lib/markdown/render";
import { NoteReaderClient } from "@/components/NoteReaderClient";

export const dynamic = "force-dynamic";

export default async function NoteBlobPage({
  params,
}: {
  params: Promise<{ slug: string; path: string[] }>;
}) {
  await ensureBootstrapped();
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const { slug, path: pathSegments } = await params;
  const rawPath = pathSegments.map((s) => decodeURIComponent(s)).join("/");
  if (!rawPath || isPathTraversalAttempt(rawPath)) {
    notFound();
  }

  const targetPath = normalizeRepoPath(rawPath);
  const repo = await getRepositoryBySlug(slug);
  if (!repo) notFound();

  const ctx = toPrincipalContext(user);
  const rules = await getAccessRulesForRepo(repo.id);
  const evalRes = evaluatePathAccess(ctx, rules, targetPath, "READ");
  if (!evalRes.allowed) {
    notFound();
  }

  const safeFile = readRepoFileSafe(repo.id, targetPath);
  if (!safeFile) notFound();

  const [repos, treeData, allNodes, bookmarks] = await Promise.all([
    getAuthorizedRepositoriesWithCounts(ctx),
    getAuthorizedTreeForRepo(repo.id, ctx),
    getRepoNodes(repo.id),
    getUserBookmarks(user.id, ctx),
  ]);

  const ext = path.posix.extname(targetPath).toLowerCase();
  const isMarkdown = [".md", ".markdown", ".mdx"].includes(ext);
  const isImage = [".png", ".jpg", ".jpeg", ".webp", ".gif", ".svg"].includes(ext);
  const isPdf = ext === ".pdf";

  let rendered;
  if (isMarkdown) {
    rendered = await renderStudyMarkdown(safeFile.buffer.toString("utf8"), {
      repoSlug: repo.slug,
      filePath: targetPath,
      enableWikilinks: repo.enableWikilinks,
      availablePaths: treeData.flatFiles.map((f) => f.path),
    });
  } else if (isImage) {
    const imgUrl = `/api/repos/${encodeURIComponent(repo.slug)}/raw?path=${encodeURIComponent(targetPath)}`;
    rendered = {
      html: `<div class="p-4 rounded-xl bg-surface-container-low text-center"><img src="${imgUrl}" alt="${path.posix.basename(targetPath)}" class="mx-auto max-h-[75vh] object-contain" /></div>`,
      title: path.posix.basename(targetPath),
      frontmatter: {},
      headings: [],
      wordCount: 0,
      readingMinutes: 1,
      equationCount: 0,
      diagramCount: 0,
      plainText: "",
    };
  } else if (isPdf) {
    const pdfUrl = `/api/repos/${encodeURIComponent(repo.slug)}/raw?path=${encodeURIComponent(targetPath)}`;
    rendered = {
      html: `<div class="p-6 rounded-xl bg-surface-container-low border border-outline-variant/40 space-y-4">
        <div class="flex items-center justify-between flex-wrap gap-3">
          <div class="font-headline-sm text-on-surface">${path.posix.basename(targetPath)}</div>
          <a href="${pdfUrl}" target="_blank" rel="noopener" class="px-4 py-2 rounded-lg bg-primary text-on-primary font-ui-label-md no-underline">Open PDF in Tab</a>
        </div>
        <iframe src="${pdfUrl}" class="w-full h-[70vh] rounded-lg border border-outline-variant/40 bg-white"></iframe>
      </div>`,
      title: path.posix.basename(targetPath),
      frontmatter: {},
      headings: [],
      wordCount: 0,
      readingMinutes: 1,
      equationCount: 0,
      diagramCount: 0,
      plainText: "",
    };
  } else {
    const fenced =
      "```" + (ext.slice(1) || "text") + "\n" + safeFile.buffer.toString("utf8") + "\n```";
    rendered = await renderStudyMarkdown(fenced, {
      repoSlug: repo.slug,
      filePath: targetPath,
      enableWikilinks: false,
    });
    rendered.title = path.posix.basename(targetPath);
  }

  const db = getDb();
  const nowIso = new Date().toISOString();
  await db.run(
    `INSERT INTO reading_history (user_id, repository_id, path, last_opened_at)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (user_id, repository_id, path) DO UPDATE SET last_opened_at = $4`,
    [user.id, repo.id, targetPath, nowIso]
  );

  const bmRow = await db.get<{ path: string }>(
    `SELECT path FROM bookmarks WHERE user_id = $1 AND repository_id = $2 AND path = $3`,
    [user.id, repo.id, targetPath]
  );

  const nodeMeta = allNodes.find((n) => n.path === targetPath);
  const idx = treeData.flatFiles.findIndex((f) => f.path === targetPath);
  const prevNote = idx > 0 ? treeData.flatFiles[idx - 1] : null;
  const nextNote =
    idx >= 0 && idx < treeData.flatFiles.length - 1
      ? treeData.flatFiles[idx + 1]
      : null;

  const totalAccessibleNotes = repos.reduce(
    (s, r) => s + r.accessibleNoteCount,
    0
  );

  return (
    <NoteReaderClient
      user={user}
      repositories={repos}
      tree={treeData.tree}
      bookmarks={bookmarks}
      totalAccessibleNotes={totalAccessibleNotes}
      note={{
        repository: repo,
        path: targetPath,
        extension: ext,
        isBookmarked: Boolean(bmRow),
        canExport: evalRes.canExport,
        lastCommitAt: nodeMeta?.lastCommitAt || repo.lastCommitAt,
        lastCommitAuthor: repo.showCommitAuthor
          ? nodeMeta?.lastCommitAuthor || null
          : null,
        prevNote,
        nextNote,
        html: rendered.html,
        title: rendered.title,
        frontmatter: rendered.frontmatter,
        headings: rendered.headings,
        wordCount: rendered.wordCount,
        readingMinutes: rendered.readingMinutes,
        equationCount: rendered.equationCount,
        diagramCount: rendered.diagramCount,
      }}
    />
  );
}

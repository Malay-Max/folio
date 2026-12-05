import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ensureBootstrapped } from "@/lib/db/seed";
import { getCurrentUser, toPrincipalContext } from "@/lib/auth/session";
import {
  getAuthorizedRepositoriesWithCounts,
  getAuthorizedTreeForRepo,
  getRepositoryBySlug,
  getUserBookmarks,
} from "@/lib/db/queries";
import { isPathTraversalAttempt, normalizeRepoPath } from "@/lib/acl/engine";
import { WorkspaceShell } from "@/components/WorkspaceShell";
import type { TreeNode } from "@/lib/types";

export const dynamic = "force-dynamic";

function findDirNode(nodes: TreeNode[], targetPath: string): TreeNode | null {
  for (const n of nodes) {
    if (n.nodeType === "DIR") {
      if (n.path === targetPath) return n;
      if (targetPath.startsWith(n.path + "/") && n.children) {
        const found = findDirNode(n.children, targetPath);
        if (found) return found;
      }
    }
  }
  return null;
}

export default async function FolderTreePage({
  params,
}: {
  params: Promise<{ slug: string; path: string[] }>;
}) {
  await ensureBootstrapped();
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const { slug, path: pathSegments } = await params;
  const rawPath = pathSegments.map((s) => decodeURIComponent(s)).join("/");
  if (!rawPath || isPathTraversalAttempt(rawPath)) notFound();

  const folderPath = normalizeRepoPath(rawPath);
  const repo = await getRepositoryBySlug(slug);
  if (!repo) notFound();

  const ctx = toPrincipalContext(user);
  const [repos, treeData, bookmarks] = await Promise.all([
    getAuthorizedRepositoriesWithCounts(ctx),
    getAuthorizedTreeForRepo(repo.id, ctx),
    getUserBookmarks(user.id, ctx),
  ]);

  const dirNode = findDirNode(treeData.tree, folderPath);
  if (!dirNode) notFound();

  // Check for README.md or index.md inside this folder
  const readmeChild = (dirNode.children || []).find(
    (c) =>
      c.nodeType === "FILE" &&
      (c.name.toLowerCase() === "readme.md" || c.name.toLowerCase() === "index.md")
  );
  if (readmeChild) {
    const encoded = readmeChild.path
      .split("/")
      .map((s) => encodeURIComponent(s))
      .join("/");
    redirect(`/r/${encodeURIComponent(repo.slug)}/blob/${encoded}`);
  }

  const totalAccessibleNotes = repos.reduce(
    (s, r) => s + r.accessibleNoteCount,
    0
  );

  return (
    <WorkspaceShell
      user={user}
      repositories={repos}
      activeRepo={repo}
      tree={treeData.tree}
      activePath={folderPath}
      bookmarks={bookmarks}
      totalAccessibleNotes={totalAccessibleNotes}
      mobileTitle={dirNode.name}
    >
      <div className="px-4 md:px-space-lg py-space-md md:py-space-lg flex justify-center">
        <div className="w-full max-w-4xl bg-surface-container-lowest rounded-xl border border-outline-variant/40 shadow-sm p-4 sm:p-space-lg space-y-6">
          <div className="space-y-1">
            <div className="font-ui-label-sm text-primary uppercase">
              {repo.slug} / {folderPath}
            </div>
            <h1 className="font-headline-lg text-headline-lg text-on-surface">
              {dirNode.name}
            </h1>
            <p className="font-body-sm text-on-surface-variant">
              {dirNode.fileCount ?? 0} permitted study files inside this folder.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {(dirNode.children || []).map((child) => {
              const encoded = child.path
                .split("/")
                .map((s) => encodeURIComponent(s))
                .join("/");
              const href =
                child.nodeType === "DIR"
                  ? `/r/${encodeURIComponent(repo.slug)}/tree/${encoded}`
                  : `/r/${encodeURIComponent(repo.slug)}/blob/${encoded}`;
              return (
                <Link
                  key={child.path}
                  href={href}
                  className="bg-surface-container-low/60 rounded-xl p-4 border border-outline-variant/40 hover:border-primary/40 flex items-center justify-between gap-3 transition-colors"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span
                      className={`material-symbols-outlined text-[22px] shrink-0 ${
                        child.nodeType === "DIR" ? "text-primary" : "text-secondary"
                      }`}
                      style={{ fontVariationSettings: "'FILL' 1" }}
                    >
                      {child.nodeType === "DIR" ? "folder" : "article"}
                    </span>
                    <span className="font-ui-label-md text-on-surface truncate">
                      {child.name}
                    </span>
                  </div>
                  <span className="font-code-block text-xs text-on-surface-variant shrink-0">
                    {child.nodeType === "DIR"
                      ? `${child.fileCount ?? 0} files`
                      : `${child.readingMinutes ?? 1}m`}
                  </span>
                </Link>
              );
            })}
          </div>
        </div>
      </div>
    </WorkspaceShell>
  );
}

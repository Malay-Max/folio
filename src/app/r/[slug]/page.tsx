import { notFound, redirect } from "next/navigation";
import { ensureBootstrapped } from "@/lib/db/seed";
import { getCurrentUser, toPrincipalContext } from "@/lib/auth/session";
import {
  getAuthorizedRepositoriesWithCounts,
  getAuthorizedTreeForRepo,
  getRepositoryBySlug,
} from "@/lib/db/queries";

export const dynamic = "force-dynamic";

export default async function RepoRootPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  await ensureBootstrapped();
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const { slug } = await params;
  const repo = await getRepositoryBySlug(slug);
  if (!repo) notFound();

  const ctx = toPrincipalContext(user);
  const [repos, treeData] = await Promise.all([
    getAuthorizedRepositoriesWithCounts(ctx),
    getAuthorizedTreeForRepo(repo.id, ctx),
  ]);

  if (
    treeData.totalFiles === 0 &&
    ctx.systemRole !== "SUPER_ADMIN" &&
    ctx.systemRole !== "REPO_ADMIN"
  ) {
    notFound();
  }

  const readme = treeData.flatFiles.find(
    (f) => f.path.toLowerCase() === "readme.md" || f.path.toLowerCase() === "index.md"
  );
  const target = readme || treeData.flatFiles[0];

  if (target) {
    const encoded = target.path
      .split("/")
      .map((s) => encodeURIComponent(s))
      .join("/");
    redirect(`/r/${encodeURIComponent(repo.slug)}/blob/${encoded}`);
  }

  // Empty repo fallback
  return (
    <div className="min-h-screen bg-surface flex items-center justify-center p-6">
      <div className="bg-surface-container-lowest rounded-xl p-8 border border-outline-variant/40 text-center space-y-3 max-w-md shadow-sm">
        <h1 className="font-headline-md text-on-surface">{repo.name}</h1>
        <p className="font-body-sm text-on-surface-variant">
          No readable notes are indexed or permitted in this repository ({repos.length} vaults).
        </p>
        {repo.syncStatus === "ERROR" && repo.lastError && (
          <div className="p-3 rounded-lg bg-error-container text-on-error-container text-xs font-mono text-left break-words">
            Sync Error: {repo.lastError}
          </div>
        )}
        <a
          href="/settings"
          className="inline-block px-4 py-2 rounded-lg bg-primary text-on-primary font-ui-label-md text-sm"
        >
          Check Vault Settings
        </a>
      </div>
    </div>
  );
}

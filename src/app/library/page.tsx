import { redirect } from "next/navigation";
import { ensureBootstrapped } from "@/lib/db/seed";
import { getCurrentUser, toPrincipalContext } from "@/lib/auth/session";
import {
  getAuthorizedRepositoriesWithCounts,
  getAuthorizedTreeForRepo,
  getUserBookmarks,
} from "@/lib/db/queries";
import { WorkspaceShell } from "@/components/WorkspaceShell";
import { FolderTreeSidebar } from "@/components/FolderTreeSidebar";

export const dynamic = "force-dynamic";

export default async function LibraryPage() {
  await ensureBootstrapped();
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const ctx = toPrincipalContext(user);
  const repos = await getAuthorizedRepositoriesWithCounts(ctx);
  const activeRepo = repos[0] || null;
  const treeData = activeRepo
    ? await getAuthorizedTreeForRepo(activeRepo.id, ctx)
    : { tree: [], flatFiles: [], totalFiles: 0 };
  const bookmarks = await getUserBookmarks(user.id, ctx);
  const totalAccessibleNotes = repos.reduce(
    (s, r) => s + r.accessibleNoteCount,
    0
  );

  return (
    <WorkspaceShell
      user={user}
      repositories={repos}
      activeRepo={activeRepo}
      tree={treeData.tree}
      bookmarks={bookmarks}
      totalAccessibleNotes={totalAccessibleNotes}
      mobileTitle="Library"
    >
      <div className="px-4 md:px-space-lg py-space-md md:py-space-lg flex justify-center">
        <div className="w-full max-w-4xl bg-surface-container-lowest rounded-xl border border-outline-variant/40 shadow-sm p-4 sm:p-space-lg space-y-4">
          <div className="flex items-center justify-between">
            <h1 className="font-headline-md text-headline-md text-on-surface">
              Study Vault Library
            </h1>
            <span className="font-ui-label-sm px-2.5 py-1 rounded-full bg-secondary-fixed text-on-secondary-fixed">
              {totalAccessibleNotes} Permitted Notes
            </span>
          </div>

          <div className="flex flex-col rounded-xl overflow-hidden border border-outline-variant/40 bg-surface-container-low h-[calc(100vh-16rem)] min-h-[420px]">
            <FolderTreeSidebar
              repositories={repos}
              activeRepo={activeRepo}
              tree={treeData.tree}
              bookmarks={bookmarks}
              totalAccessibleNotes={totalAccessibleNotes}
            />
          </div>
        </div>
      </div>
    </WorkspaceShell>
  );
}

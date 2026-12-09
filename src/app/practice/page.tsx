import { redirect } from "next/navigation";
import { ensureBootstrapped } from "@/lib/db/seed";
import { getCurrentUser, toPrincipalContext } from "@/lib/auth/session";
import {
  getAuthorizedRepositoriesWithCounts,
  getAuthorizedTreeForRepo,
  getUserBookmarks,
} from "@/lib/db/queries";
import { WorkspaceShell } from "@/components/WorkspaceShell";
import { PracticeSessionClient } from "@/components/practice/PracticeSessionClient";

export const dynamic = "force-dynamic";

export default async function PracticePage() {
  await ensureBootstrapped();
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const ctx = toPrincipalContext(user);
  const repos = await getAuthorizedRepositoriesWithCounts(ctx);
  const activeRepo = repos[0] || null;
  const [treeData, bookmarks] = await Promise.all([
    activeRepo
      ? getAuthorizedTreeForRepo(activeRepo.id, ctx)
      : Promise.resolve({ tree: [], flatFiles: [], totalFiles: 0 }),
    getUserBookmarks(user.id, ctx),
  ]);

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
      mobileTitle="Practice Session"
      hideBottomNav={true}
    >
      <PracticeSessionClient />
    </WorkspaceShell>
  );
}

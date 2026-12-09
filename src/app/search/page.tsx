import { redirect } from "next/navigation";
import { ensureBootstrapped } from "@/lib/db/seed";
import { getCurrentUser, toPrincipalContext } from "@/lib/auth/session";
import {
  getAuthorizedRepositoriesWithCounts,
  getAuthorizedTreeForRepo,
  getUserBookmarks,
  searchAuthorizedNotes,
} from "@/lib/db/queries";
import { WorkspaceShell } from "@/components/WorkspaceShell";
import { SearchClient } from "@/components/SearchClient";

export const dynamic = "force-dynamic";

export default async function SearchPage() {
  await ensureBootstrapped();
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const ctx = toPrincipalContext(user);
  const repos = await getAuthorizedRepositoriesWithCounts(ctx);
  const activeRepo = repos[0] || null;
  const [treeData, bookmarks, results] = await Promise.all([
    activeRepo
      ? getAuthorizedTreeForRepo(activeRepo.id, ctx)
      : Promise.resolve({ tree: [], flatFiles: [], totalFiles: 0 }),
    getUserBookmarks(user.id, ctx),
    searchAuthorizedNotes(ctx, "", undefined, 15),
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
      mobileTitle="Search"
    >
      <SearchClient initialResults={results} />
    </WorkspaceShell>
  );
}

import { redirect } from "next/navigation";
import { ensureBootstrapped } from "@/lib/db/seed";
import { getCurrentUser, toPrincipalContext } from "@/lib/auth/session";
import {
  getAuthorizedRepositoriesWithCounts,
  getAuthorizedTreeForRepo,
  getUserBookmarks,
} from "@/lib/db/queries";
import {
  getErrorNotebookSummary,
  listErrorNotebookEntries,
} from "@/lib/db/practice-queries";
import { WorkspaceShell } from "@/components/WorkspaceShell";
import { ErrorNotebookClient } from "@/components/practice/ErrorNotebookClient";

export const dynamic = "force-dynamic";

export default async function ErrorNotebookPage() {
  await ensureBootstrapped();
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const ctx = toPrincipalContext(user);
  const repos = await getAuthorizedRepositoriesWithCounts(ctx);
  const activeRepo = repos[0] || null;
  const [treeData, bookmarks, summary, entries] = await Promise.all([
    activeRepo
      ? getAuthorizedTreeForRepo(activeRepo.id, ctx)
      : Promise.resolve({ tree: [], flatFiles: [], totalFiles: 0 }),
    getUserBookmarks(user.id, ctx),
    getErrorNotebookSummary(user.id),
    listErrorNotebookEntries({ userId: user.id, filter: "all" }),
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
      mobileTitle="Error Notebook"
    >
      <ErrorNotebookClient
        initialSummary={summary}
        initialEntries={entries}
      />
    </WorkspaceShell>
  );
}

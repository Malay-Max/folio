import { redirect } from "next/navigation";
import { getDb } from "@/lib/db";
import { ensureBootstrapped } from "@/lib/db/seed";
import { getCurrentUser, toPrincipalContext } from "@/lib/auth/session";
import {
  getAuthorizedRepositoriesWithCounts,
  getAuthorizedTreeForRepo,
  getUserBookmarks,
} from "@/lib/db/queries";
import { getUserStudyDashboardData } from "@/lib/study/study-queries";
import { WorkspaceShell } from "@/components/WorkspaceShell";
import { StudyTrackerDashboard } from "@/components/study/StudyTrackerDashboard";

export const dynamic = "force-dynamic";

export default async function StudyTrackerPage() {
  await ensureBootstrapped();
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!user.studySyncEnabled) redirect("/");

  const ctx = toPrincipalContext(user);
  const repos = await getAuthorizedRepositoriesWithCounts(ctx);
  const activeRepo = repos[0] || null;

  const [treeData, bookmarks, studyData] = await Promise.all([
    activeRepo
      ? getAuthorizedTreeForRepo(activeRepo.id, ctx)
      : Promise.resolve({ tree: [], flatFiles: [], totalFiles: 0 }),
    getUserBookmarks(user.id, ctx),
    getUserStudyDashboardData(getDb(), user.id),
  ]);

  const totalAccessibleNotes = repos.reduce(
    (sum, r) => sum + r.accessibleNoteCount,
    0
  );

  const rightPane = (
    <div className="space-y-space-sm">
      <div className="flex items-center justify-between px-space-xs">
        <span className="font-ui-label-sm text-ui-label-sm text-on-surface-variant uppercase tracking-wider font-semibold">
          Study Analytics
        </span>
        <span className="material-symbols-outlined text-on-surface-variant text-sm">
          analytics
        </span>
      </div>
      <nav className="space-y-0.5 font-ui-label-md text-ui-label-md">
        <a
          href="#sec-charts"
          className="flex items-center gap-2 px-2 py-1.5 rounded-lg text-on-surface-variant hover:bg-surface-container hover:text-on-surface transition-colors"
        >
          <span className="font-code-block text-code-block">1.</span>
          <span className="truncate">Historic Charts</span>
        </a>
        <a
          href="#sec-goals"
          className="flex items-center gap-2 px-2 py-1.5 rounded-lg text-on-surface-variant hover:bg-surface-container hover:text-on-surface transition-colors"
        >
          <span className="font-code-block text-code-block">2.</span>
          <span className="truncate">Goals &amp; Units</span>
        </a>
        <a
          href="#sec-flashcards"
          className="flex items-center gap-2 px-2 py-1.5 rounded-lg text-on-surface-variant hover:bg-surface-container hover:text-on-surface transition-colors"
        >
          <span className="font-code-block text-code-block">3.</span>
          <span className="truncate">Kindle Flashcards</span>
        </a>
        <a
          href="#sec-sessions"
          className="flex items-center gap-2 px-2 py-1.5 rounded-lg text-on-surface-variant hover:bg-surface-container hover:text-on-surface transition-colors"
        >
          <span className="font-code-block text-code-block">4.</span>
          <span className="truncate">Session History</span>
        </a>
      </nav>
    </div>
  );

  return (
    <WorkspaceShell
      user={user}
      repositories={repos}
      activeRepo={activeRepo}
      tree={treeData.tree}
      bookmarks={bookmarks}
      totalAccessibleNotes={totalAccessibleNotes}
      mobileTitle="Study Tracker"
      rightPane={rightPane}
    >
      <StudyTrackerDashboard
        initialData={studyData}
        syncToken={user.studySyncToken ?? null}
      />
    </WorkspaceShell>
  );
}

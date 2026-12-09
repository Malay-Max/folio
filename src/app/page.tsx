import React from "react";
import Link from "next/link";
import { ensureBootstrapped } from "@/lib/db/seed";
import { getCurrentUser, toPrincipalContext } from "@/lib/auth/session";
import {
  getAuthorizedRepositoriesWithCounts,
  getAuthorizedTreeForRepo,
  getGroupStudyLeaderboard,
  getRecentReadingItem,
  getRecentSyncJobs,
  getReviewDueItems,
  getUserBookmarks,
} from "@/lib/db/queries";
import { getErrorNotebookSummary } from "@/lib/db/practice-queries";
import { LandingView } from "@/components/LandingView";
import { WorkspaceShell } from "@/components/WorkspaceShell";
import { GroupLeaderboardCard } from "@/components/GroupLeaderboardCard";
import { PracticeLaunchpad } from "@/components/practice/PracticeLaunchpad";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  await ensureBootstrapped();
  const user = await getCurrentUser();

  if (!user) {
    return <LandingView />;
  }

  const ctx = toPrincipalContext(user);
  const repos = await getAuthorizedRepositoriesWithCounts(ctx);
  const activeRepo = repos[0] || null;
  const treeData = activeRepo
    ? await getAuthorizedTreeForRepo(activeRepo.id, ctx)
    : { tree: [], flatFiles: [], totalFiles: 0 };
  const [bookmarks, recentNote, syncJobs, reviewDue, leaderboard, errorSummary] = await Promise.all([
    getUserBookmarks(user.id, ctx),
    getRecentReadingItem(user.id, ctx),
    activeRepo ? getRecentSyncJobs(activeRepo.id) : Promise.resolve([]),
    getReviewDueItems(user.id, ctx, 6),
    getGroupStudyLeaderboard(user.id, 7),
    getErrorNotebookSummary(user.id),
  ]);

  const totalAccessibleNotes = repos.reduce(
    (sum, r) => sum + r.accessibleNoteCount,
    0
  );

  // Fallback hero target to first permitted note if no reading history yet
  const heroTarget = recentNote
    ? {
        repoSlug: recentNote.repoSlug,
        path: recentNote.path,
        parentPath: recentNote.parentPath,
        title: recentNote.title,
        readingMinutes: recentNote.readingMinutes,
        equationCount: recentNote.equationCount,
        excerpt: recentNote.excerpt,
        scrollPercent: recentNote.scrollPercent,
        lastHeadingId: recentNote.lastHeadingId,
        completed: recentNote.completed,
      }
    : activeRepo && treeData.flatFiles[0]
      ? {
          repoSlug: activeRepo.slug,
          path: treeData.flatFiles[0].path,
          parentPath: treeData.flatFiles[0].path.split("/").slice(0, -1).join("/"),
          title: treeData.flatFiles[0].name,
          readingMinutes: treeData.flatFiles[0].readingMinutes || 1,
          equationCount: 0,
          excerpt: "Open your permitted study note in the distraction-free reader.",
          scrollPercent: 0,
          lastHeadingId: null as string | null,
          completed: false,
        }
      : null;

  const rightPane = (
    <div className="space-y-space-sm">
      <div className="flex items-center justify-between px-space-xs">
        <span className="font-ui-label-sm text-ui-label-sm text-on-surface-variant uppercase tracking-wider font-semibold">
          Workspace Overview
        </span>
        <span className="material-symbols-outlined text-on-surface-variant text-sm">
          dashboard
        </span>
      </div>
      <nav className="space-y-0.5 font-ui-label-md text-ui-label-md">
        <a
          href="#sec-continue"
          className="flex items-center gap-2 px-2 py-1.5 rounded-lg bg-surface-container-lowest text-primary font-semibold shadow-sm"
        >
          <span className="font-code-block text-code-block text-primary">1.</span>
          <span className="truncate">Continue Studying</span>
        </a>
        <a
          href="#sec-practice"
          className="flex items-center gap-2 px-2 py-1.5 rounded-lg text-on-surface-variant hover:bg-surface-container hover:text-on-surface transition-colors"
        >
          <span className="font-code-block text-code-block">2.</span>
          <span className="truncate">Mock Tests &amp; Practice</span>
        </a>
        <a
          href="#sec-review"
          className="flex items-center gap-2 px-2 py-1.5 rounded-lg text-on-surface-variant hover:bg-surface-container hover:text-on-surface transition-colors"
        >
          <span className="font-code-block text-code-block">3.</span>
          <span className="truncate">Review Due</span>
        </a>
        <a
          href="#sec-leaderboard"
          className="flex items-center gap-2 px-2 py-1.5 rounded-lg text-on-surface-variant hover:bg-surface-container hover:text-on-surface transition-colors"
        >
          <span className="font-code-block text-code-block">4.</span>
          <span className="truncate">Group Leaderboard</span>
        </a>
        <a
          href="#sec-vaults"
          className="flex items-center gap-2 px-2 py-1.5 rounded-lg text-on-surface-variant hover:bg-surface-container hover:text-on-surface transition-colors"
        >
          <span className="font-code-block text-code-block">5.</span>
          <span className="truncate">Connected Vaults</span>
        </a>
        <a
          href="#sec-bookmarks"
          className="flex items-center gap-2 px-2 py-1.5 rounded-lg text-on-surface-variant hover:bg-surface-container hover:text-on-surface transition-colors"
        >
          <span className="font-code-block text-code-block">6.</span>
          <span className="truncate">Bookmarked Notes</span>
        </a>
      </nav>

      <div className="bg-surface-container-lowest p-space-sm rounded-xl shadow-sm space-y-space-xs border border-outline-variant/30">
        <span className="font-ui-label-sm text-ui-label-sm text-on-surface-variant uppercase tracking-wider font-semibold block">
          Vault Metrics
        </span>
        <div className="space-y-1.5 font-ui-label-sm text-ui-label-sm tabular-nums">
          <div className="flex items-center justify-between text-on-surface">
            <span className="text-on-surface-variant">Permitted Notes</span>
            <span className="font-semibold">{totalAccessibleNotes} notes</span>
          </div>
          <div className="flex items-center justify-between text-on-surface">
            <span className="text-on-surface-variant">Pinned Bookmarks</span>
            <span className="font-mono">{bookmarks.length} notes</span>
          </div>
          <div className="flex items-center justify-between text-on-surface">
            <span className="text-on-surface-variant">Access Scope</span>
            <span className="font-semibold text-tertiary">{user.systemRole}</span>
          </div>
        </div>
      </div>

      {syncJobs.length > 0 && (
        <div className="bg-surface-container-lowest p-space-sm rounded-xl shadow-sm space-y-space-xs border border-outline-variant/30">
          <span className="font-ui-label-sm text-ui-label-sm text-on-surface-variant uppercase tracking-wider font-semibold block">
            Recent Git Syncs
          </span>
          <div className="space-y-1.5 font-ui-label-sm text-ui-label-sm">
            {syncJobs.slice(0, 4).map((job) => (
              <div
                key={job.id}
                className="flex items-center justify-between text-on-surface"
              >
                <span className="font-code-block text-code-block text-primary">
                  {job.toSha ? job.toSha.slice(0, 7) : job.triggerType}
                </span>
                <span className="text-on-surface-variant">{job.status}</span>
              </div>
            ))}
          </div>
        </div>
      )}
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
      mobileTitle="Study Home"
      rightPane={rightPane}
    >
      <div className="px-4 md:px-space-lg py-space-md md:py-space-lg flex justify-center">
        <div className="w-full max-w-4xl bg-surface-container-lowest rounded-xl border border-outline-variant/40 shadow-sm p-4 sm:p-space-lg flex flex-col gap-space-lg">
          {/* Continue Studying Hero Card */}
          {heroTarget ? (
            <section
              id="sec-continue"
              className="bg-surface-container-low/50 rounded-xl p-space-md md:p-space-lg border border-outline-variant/40 flex flex-col gap-space-md"
            >
              <div className="flex items-center justify-between flex-wrap gap-space-sm">
                <div className="flex items-center gap-space-xs min-w-0">
                  <span className="px-space-sm py-0.5 rounded bg-primary-fixed text-on-primary-fixed font-ui-label-sm text-ui-label-sm uppercase shrink-0">
                    Continue Studying
                  </span>
                  <span className="font-ui-label-sm text-ui-label-sm text-on-surface-variant truncate">
                    {heroTarget.repoSlug} / {heroTarget.parentPath || "root"}
                  </span>
                </div>
                <span className="font-code-block text-code-block text-on-surface-variant">
                  Read-Only Vault
                </span>
              </div>
              <h1 className="font-headline-lg-mobile md:font-headline-lg text-headline-lg-mobile md:text-headline-lg text-on-surface text-balance">
                {heroTarget.title}
              </h1>
              <p className="font-body-md text-body-md text-on-surface-variant text-pretty max-w-prose">
                {heroTarget.excerpt}
              </p>
              <div className="flex items-center justify-between flex-wrap gap-space-md pt-space-sm border-t border-outline-variant/40">
                <div className="flex items-center gap-space-md font-ui-label-sm text-ui-label-sm text-on-surface-variant tabular-nums">
                  <span className="flex items-center gap-1">
                    <span className="material-symbols-outlined text-[16px] text-primary">
                      timer
                    </span>
                    {heroTarget.readingMinutes} min read
                  </span>
                  {heroTarget.equationCount > 0 && (
                    <span className="flex items-center gap-1">
                      <span className="material-symbols-outlined text-[16px] text-secondary">
                        functions
                      </span>
                      {heroTarget.equationCount} KaTeX blocks
                    </span>
                  )}
                  {heroTarget.scrollPercent > 0 && (
                    <span className="flex items-center gap-1 text-primary font-medium">
                      <span className="material-symbols-outlined text-[16px]">
                        donut_large
                      </span>
                      {heroTarget.scrollPercent}% read
                    </span>
                  )}
                </div>
                <Link
                  href={`/r/${encodeURIComponent(heroTarget.repoSlug)}/blob/${heroTarget.path
                    .split("/")
                    .map((s) => encodeURIComponent(s))
                    .join("/")}${heroTarget.lastHeadingId ? `#${encodeURIComponent(heroTarget.lastHeadingId)}` : ""}`}
                  className="px-space-md py-space-sm rounded-lg bg-primary hover:bg-primary-container text-on-primary font-ui-label-md text-ui-label-md flex items-center gap-space-xs shadow-sm transition-colors"
                >
                  <span>
                    {heroTarget.scrollPercent > 0
                      ? "Resume Reading"
                      : "Open in Study Reader"}
                  </span>
                  <span className="material-symbols-outlined text-[18px]">
                    arrow_forward
                  </span>
                </Link>
              </div>
            </section>
          ) : (
            <section className="bg-surface-container-lowest rounded-xl p-space-lg shadow-sm border border-outline-variant/40 text-center space-y-2">
              <h1 className="font-headline-md text-headline-md text-on-surface">
                No Permitted Study Notes Yet
              </h1>
              <p className="font-body-sm text-on-surface-variant">
                Ask the vault owner to grant your account or group access to a repository folder.
              </p>
            </section>
          )}

          {/* Mock Tests, Quizzes & Error Notebook Section */}
          <PracticeLaunchpad errorSummary={errorSummary} />

          {/* Review Due Queue */}
          <section className="flex flex-col gap-space-sm" id="sec-review">
            <div className="flex items-center justify-between">
              <h2 className="font-headline-sm text-headline-sm text-on-surface">
                Review Due
              </h2>
              <span className="font-ui-label-sm text-ui-label-sm text-primary bg-primary-fixed px-2 py-0.5 rounded-full">
                {reviewDue.length} Queued
              </span>
            </div>
            {reviewDue.length === 0 ? (
              <div className="bg-surface-container-low/50 rounded-xl p-space-md border border-outline-variant/40 text-xs text-on-surface-variant">
                You&apos;re all caught up! Notes with low quiz mastery or 3+ days since last review will appear here.
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-space-sm">
                {reviewDue.map((item) => (
                  <Link
                    key={`${item.repositoryId}:${item.path}`}
                    href={`/r/${encodeURIComponent(item.repoSlug)}/blob/${item.path
                      .split("/")
                      .map((s) => encodeURIComponent(s))
                      .join("/")}`}
                    className="bg-surface-container-lowest rounded-xl p-space-md shadow-sm border border-outline-variant/40 hover:border-primary/40 flex items-center justify-between gap-space-sm transition-colors"
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="font-ui-label-md text-ui-label-md text-on-surface font-semibold truncate">
                        {item.title}
                      </div>
                      <div className="flex items-center gap-2 text-[11px] text-on-surface-variant">
                        <span className="truncate">{item.repoSlug}</span>
                        <span>•</span>
                        <span>{item.readingMinutes}m</span>
                      </div>
                    </div>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[11px] font-medium shrink-0 ${
                        item.reason === "low_mastery"
                          ? "bg-rose-500/15 text-rose-700 dark:text-rose-300"
                          : item.reason === "stale"
                            ? "bg-amber-500/15 text-amber-700 dark:text-amber-300"
                            : "bg-primary-fixed text-on-primary-fixed"
                      }`}
                    >
                      {item.reason === "low_mastery"
                        ? `Mastery ${item.quizScorePct}%`
                        : item.reason === "stale"
                          ? "Due for Review"
                          : "In Progress"}
                    </span>
                  </Link>
                ))}
              </div>
            )}
          </section>

          {/* Opt-In Group Study Leaderboard */}
          <GroupLeaderboardCard
            initialOptedIn={leaderboard.optedIn}
            initialGroupNames={leaderboard.groupNames}
            initialEntries={leaderboard.entries}
          />

          {/* Connected Vaults */}
          <section className="flex flex-col gap-space-sm" id="sec-vaults">
            <div className="flex items-center justify-between">
              <h2 className="font-headline-sm text-headline-sm text-on-surface">
                Connected Vaults
              </h2>
              <span className="font-ui-label-sm text-ui-label-sm text-secondary bg-secondary-fixed px-2 py-0.5 rounded-full">
                {repos.length} Active
              </span>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-space-md items-stretch">
              {repos.map((r) => (
                <Link
                  key={r.id}
                  href={`/r/${encodeURIComponent(r.slug)}`}
                  className="bg-surface-container-lowest rounded-xl p-space-md shadow-sm border border-outline-variant/40 hover:border-primary/40 flex items-center justify-between gap-space-sm transition-colors"
                >
                  <div className="flex items-center gap-space-sm min-w-0">
                    <div className="w-10 h-10 rounded-lg bg-primary-fixed flex items-center justify-center shrink-0">
                      <span
                        className="material-symbols-outlined text-on-primary-fixed text-[20px]"
                        style={{ fontVariationSettings: "'FILL' 1" }}
                      >
                        inventory_2
                      </span>
                    </div>
                    <div className="flex flex-col min-w-0">
                      <span className="font-ui-label-md text-ui-label-md text-on-surface font-semibold truncate">
                        {r.name}
                      </span>
                      <span className="font-code-block text-code-block text-on-surface-variant">
                        #{r.branch} • {r.accessibleNoteCount} notes
                      </span>
                    </div>
                  </div>
                  <span className="px-space-sm py-0.5 rounded-full bg-secondary-fixed text-on-secondary-fixed font-ui-label-sm text-ui-label-sm shrink-0">
                    {r.syncStatus === "ERROR" ? "Error" : "Synced"}
                  </span>
                </Link>
              ))}
            </div>
          </section>

          {/* Bookmarked Study Notes */}
          <section className="flex flex-col gap-space-sm" id="sec-bookmarks">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-space-xs">
                <span
                  className="material-symbols-outlined text-primary text-[20px]"
                  style={{ fontVariationSettings: "'FILL' 1" }}
                >
                  bookmarks
                </span>
                <h2 className="font-headline-sm text-headline-sm text-on-surface">
                  Bookmarked Study Notes
                </h2>
              </div>
              <Link
                href="/bookmarks"
                className="font-ui-label-sm text-ui-label-sm text-primary hover:underline"
              >
                View all ({bookmarks.length})
              </Link>
            </div>
            {bookmarks.length === 0 ? (
              <div className="bg-surface-container-lowest rounded-xl p-6 border border-outline-variant/40 text-center text-on-surface-variant font-body-sm">
                No bookmarks yet. Tap the bookmark icon inside any note to pin it here.
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-space-md items-stretch">
                {bookmarks.slice(0, 6).map((bm) => {
                  const encoded = bm.path
                    .split("/")
                    .map((s) => encodeURIComponent(s))
                    .join("/");
                  return (
                    <Link
                      key={`${bm.repositoryId}-${bm.path}`}
                      href={`/r/${encodeURIComponent(bm.repoSlug)}/blob/${encoded}`}
                      className="bg-surface-container-lowest rounded-xl p-space-md shadow-sm border border-outline-variant/40 hover:border-primary/40 flex flex-col justify-between gap-space-sm transition-colors h-full"
                    >
                      <div className="flex flex-col gap-space-xs">
                        <div className="flex items-center justify-between gap-space-xs">
                          <span className="font-ui-label-sm text-ui-label-sm text-primary truncate">
                            {bm.parentPath || bm.repoSlug}
                          </span>
                          <span
                            className="material-symbols-outlined text-primary text-[18px] shrink-0"
                            style={{ fontVariationSettings: "'FILL' 1" }}
                          >
                            bookmark
                          </span>
                        </div>
                        <h3 className="font-headline-sm text-headline-sm text-on-surface">
                          {bm.title}
                        </h3>
                        <p className="font-body-sm text-body-sm text-on-surface-variant line-clamp-2">
                          {bm.excerpt}
                        </p>
                      </div>
                      <div className="flex items-center justify-between pt-space-xs border-t border-outline-variant/30 font-ui-label-sm text-ui-label-sm text-on-surface-variant tabular-nums">
                        <span>{bm.subject || bm.repoSlug}</span>
                        <span>{bm.readingMinutes} min</span>
                      </div>
                    </Link>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      </div>
    </WorkspaceShell>
  );
}

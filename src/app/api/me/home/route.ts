import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { ensureBootstrapped } from "@/lib/db/seed";
import { getCurrentUser, toPrincipalContext } from "@/lib/auth/session";
import {
  getAuthorizedRepositoriesWithCounts,
  getAuthorizedTreeForRepo,
  getRecentReadingItem,
  getReviewDueItems,
  getUserBookmarks,
} from "@/lib/db/queries";
import { getErrorNotebookSummary } from "@/lib/db/practice-queries";
import { getUserStudyDashboardData } from "@/lib/study/study-queries";
import { getUserStudyInsights } from "@/lib/analytics/user-insights";

export const dynamic = "force-dynamic";

export async function GET() {
  await ensureBootstrapped();
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const ctx = toPrincipalContext(user);
  const repos = await getAuthorizedRepositoriesWithCounts(ctx);
  const activeRepo = repos[0] || null;

  const [treeData, bookmarks, recentNote, reviewDue, errorSummary, studyData, insights] =
    await Promise.all([
      activeRepo
        ? getAuthorizedTreeForRepo(activeRepo.id, ctx)
        : Promise.resolve({ tree: [], flatFiles: [], totalFiles: 0 }),
      getUserBookmarks(user.id, ctx),
      getRecentReadingItem(user.id, ctx),
      getReviewDueItems(user.id, ctx, 6),
      getErrorNotebookSummary(user.id),
      user.studySyncEnabled
        ? getUserStudyDashboardData(getDb(), user.id)
        : Promise.resolve(null),
      getUserStudyInsights(user.id, ctx, {
        insightFolders: user.preferences.insightFolders,
        excludedFolders: user.preferences.excludedFolders,
      }),
    ]);

  let continueStudying = recentNote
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
        isAutoNext: false,
      }
    : activeRepo && treeData.flatFiles[0]
      ? {
          repoSlug: activeRepo.slug,
          path: treeData.flatFiles[0].path,
          parentPath: treeData.flatFiles[0].path.split("/").slice(0, -1).join("/"),
          title:
            treeData.flatFiles[0].displayName ||
            treeData.flatFiles[0].name.replace(/\.(md|markdown|mdx)$/i, ""),
          readingMinutes: treeData.flatFiles[0].readingMinutes || 1,
          equationCount: 0,
          excerpt: "Open your permitted study note in the distraction-free reader.",
          scrollPercent: 0,
          lastHeadingId: null as string | null,
          completed: false,
          isAutoNext: false,
        }
      : null;

  if (recentNote && (recentNote.completed || recentNote.scrollPercent >= 100)) {
    const targetRepo = repos.find((r) => r.slug === recentNote.repoSlug);
    const repoTree =
      targetRepo && targetRepo.id === activeRepo?.id
        ? treeData
        : targetRepo
          ? await getAuthorizedTreeForRepo(targetRepo.id, ctx)
          : null;
    if (repoTree) {
      const idx = repoTree.flatFiles.findIndex((f) => f.path === recentNote.path);
      if (idx >= 0) {
        const nextInFolder = repoTree.flatFiles
          .slice(idx + 1)
          .find(
            (f) =>
              f.path.split("/").slice(0, -1).join("/") === recentNote.parentPath
          );
        const nextFile = nextInFolder || repoTree.flatFiles[idx + 1] || null;
        if (nextFile) {
          continueStudying = {
            repoSlug: recentNote.repoSlug,
            path: nextFile.path,
            parentPath: nextFile.path.split("/").slice(0, -1).join("/"),
            title:
              nextFile.displayName ||
              nextFile.name.replace(/\.(md|markdown|mdx)$/i, ""),
            readingMinutes: nextFile.readingMinutes || 1,
            equationCount: 0,
            excerpt: "Up next in your study folder.",
            scrollPercent: 0,
            lastHeadingId: null,
            completed: false,
            isAutoNext: true,
          };
        }
      }
    }
  }

  return NextResponse.json(
    {
      ok: true,
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        systemRole: user.systemRole,
        studySyncEnabled: user.studySyncEnabled,
        studySyncToken: user.studySyncToken ?? null,
        preferences: user.preferences,
      },
      repositories: repos,
      continueStudying,
      reviewDue,
      errorSummary,
      insights,
      bookmarks,
      studySummary: studyData
        ? {
            lastSyncedAt: studyData.lastSyncedAt,
            todaySeconds: studyData.todaySeconds,
            weekSeconds: studyData.weekSeconds,
            totalSeconds: studyData.totalSeconds,
            completedUnits: studyData.completedUnits,
            totalUnits: studyData.totalUnits,
            activeTimer: studyData.activeTimer,
            deviceTelemetry: studyData.deviceTelemetry,
          }
        : null,
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}

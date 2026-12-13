import React from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ensureBootstrapped } from "@/lib/db/seed";
import { getCurrentUser, toPrincipalContext } from "@/lib/auth/session";
import {
  getAuthorizedRepositoriesWithCounts,
  getAuthorizedTreeForRepo,
  getUserBookmarks,
} from "@/lib/db/queries";
import {
  getExamSyllabusTree,
  listSyllabusExams,
} from "@/lib/db/syllabus-queries";
import { WorkspaceShell } from "@/components/WorkspaceShell";
import { SyllabusHubClient } from "@/components/syllabus/SyllabusHubClient";

export const dynamic = "force-dynamic";

export default async function SyllabusHubPage({
  searchParams,
}: {
  searchParams: Promise<{ exam?: string }>;
}) {
  await ensureBootstrapped();
  const user = await getCurrentUser();
  if (!user) {
    redirect("/login");
  }

  const sp = await searchParams;
  const ctx = toPrincipalContext(user);
  const repos = await getAuthorizedRepositoriesWithCounts(ctx);
  const activeRepo = repos[0] || null;
  const [treeData, bookmarks, exams] = await Promise.all([
    activeRepo
      ? getAuthorizedTreeForRepo(activeRepo.id, ctx)
      : Promise.resolve({ tree: [], flatFiles: [], totalFiles: 0 }),
    getUserBookmarks(user.id, ctx),
    listSyllabusExams(),
  ]);

  const requestedSlug = sp.exam?.trim() || exams[0]?.slug || "";
  const initialTree = requestedSlug
    ? await getExamSyllabusTree(requestedSlug)
    : null;

  const totalAccessibleNotes = repos.reduce(
    (sum, r) => sum + r.accessibleNoteCount,
    0
  );

  const rightPane = (
    <div className="space-y-space-sm">
      <div className="flex items-center justify-between px-space-xs">
        <span className="font-ui-label-sm text-ui-label-sm text-on-surface-variant uppercase tracking-wider font-semibold">
          Syllabus Hub
        </span>
        <span className="material-symbols-outlined text-on-surface-variant text-sm">
          school
        </span>
      </div>
      <div className="bg-surface-container-lowest p-space-sm rounded-xl shadow-sm space-y-1.5 border border-outline-variant/30 font-ui-label-sm text-xs tabular-nums">
        <div className="flex items-center justify-between">
          <span className="text-on-surface-variant">Exams Indexed</span>
          <span className="font-semibold text-on-surface">{exams.length}</span>
        </div>
        <div className="flex items-center justify-between">
          <span className="text-on-surface-variant">Visibility</span>
          <span className="font-semibold text-secondary">All Users</span>
        </div>
      </div>
      {exams.length > 0 && (
        <div className="bg-surface-container-lowest p-space-sm rounded-xl shadow-sm space-y-1.5 border border-outline-variant/30">
          <span className="font-ui-label-sm text-ui-label-sm text-on-surface-variant uppercase tracking-wider font-semibold block">
            Exams
          </span>
          <div className="space-y-1">
            {exams.map((ex) => (
              <Link
                key={ex.id}
                href={`/syllabus?exam=${encodeURIComponent(ex.slug)}`}
                className="flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg text-xs hover:bg-surface-container text-on-surface transition-colors"
              >
                <span className="truncate font-medium">{ex.shortName}</span>
                <span className="font-mono text-[10px] text-primary shrink-0">
                  {ex.sharedEntityCount} shared
                </span>
              </Link>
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
      mobileTitle="Syllabus Hub"
      rightPane={rightPane}
    >
      <SyllabusHubClient
        initialExams={exams}
        initialTree={initialTree}
        initialExamSlug={initialTree?.exam.slug ?? null}
      />
    </WorkspaceShell>
  );
}

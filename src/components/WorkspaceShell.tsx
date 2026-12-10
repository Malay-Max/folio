"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { DesktopHeader } from "./DesktopHeader";
import { MobileBottomNav } from "./MobileNav";
import { FolderTreeSidebar } from "./FolderTreeSidebar";
import { OfflineSyncProvider } from "./offline/OfflineSyncProvider";
import type { RepositoryRecord, TreeNode, UserRecord } from "@/lib/types";

interface BookmarkSummary {
  repositoryId: string;
  repoSlug: string;
  path: string;
  title: string;
}

export function WorkspaceShell({
  user,
  repositories,
  activeRepo,
  tree,
  activePath,
  bookmarks = [],
  totalAccessibleNotes,
  mobileTitle,
  hideBottomNav = false,
  rightPane,
  children,
}: {
  user: UserRecord;
  repositories: Array<RepositoryRecord & { accessibleNoteCount?: number }>;
  activeRepo: RepositoryRecord | null;
  tree: TreeNode[];
  activePath?: string;
  bookmarks?: BookmarkSummary[];
  totalAccessibleNotes: number;
  mobileTitle?: string;
  hideBottomNav?: boolean;
  rightPane?: React.ReactNode;
  children: React.ReactNode;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const showReturnHome = pathname !== "/";
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [updatedSha, setUpdatedSha] = useState<string | null>(null);
  const [dismissedSha, setDismissedSha] = useState<string | null>(null);

  useEffect(() => {
    setUpdatedSha(null);
  }, [activeRepo?.slug, activeRepo?.lastCommitSha]);

  useEffect(() => {
    if (!activeRepo?.slug) return;
    const baseSha = activeRepo.lastCommitSha;
    const checkStatus = async () => {
      if (document.visibilityState !== "visible") return;
      try {
        const res = await fetch(
          `/api/repos/${encodeURIComponent(activeRepo.slug)}/status`,
          { cache: "no-store" }
        );
        if (!res.ok) return;
        const data = (await res.json()) as { lastCommitSha?: string | null };
        if (
          data.lastCommitSha &&
          baseSha &&
          data.lastCommitSha !== baseSha
        ) {
          setUpdatedSha(data.lastCommitSha);
        }
      } catch {
        // ignore transient network errors
      }
    };

    const id = window.setInterval(() => void checkStatus(), 25000);
    return () => window.clearInterval(id);
  }, [activeRepo?.slug, activeRepo?.lastCommitSha]);

  return (
    <div className="min-h-screen lg:h-screen lg:overflow-hidden flex flex-col pt-14 md:pt-16 bg-surface text-on-surface">
      <DesktopHeader
        user={user}
        mobileTitle={mobileTitle}
        onOpenMobileDrawer={() => setDrawerOpen(true)}
      />

      {/* Mobile Slide-Over Folder Drawer */}
      {drawerOpen && (
        <div
          className="lg:hidden fixed inset-0 z-[90] bg-on-surface/40 backdrop-blur-xs flex"
          onClick={() => setDrawerOpen(false)}
        >
          <div
            className="w-[85vw] max-w-[320px] h-full bg-surface-container-low shadow-2xl flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="h-14 px-3 flex items-center justify-between border-b border-outline-variant/40 bg-surface-container-lowest shrink-0">
              <span className="font-headline-sm text-headline-sm text-on-surface">
                Study Vault Tree
              </span>
              <button
                type="button"
                aria-label="Close drawer"
                onClick={() => setDrawerOpen(false)}
                className="w-11 h-11 flex items-center justify-center rounded-lg hover:bg-surface-container-low"
              >
                <span className="material-symbols-outlined">close</span>
              </button>
            </div>
            <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
              <FolderTreeSidebar
                repositories={repositories}
                activeRepo={activeRepo}
                tree={tree}
                activePath={activePath}
                bookmarks={bookmarks}
                totalAccessibleNotes={totalAccessibleNotes}
                onNavigate={() => setDrawerOpen(false)}
              />
            </div>
          </div>
        </div>
      )}

      {/* Main 3-Pane Responsive Workspace */}
      <div className="flex-1 min-h-0 flex w-full bg-surface">
        {/* 1. LEFT PANE (Desktop >= 1024px) */}
        <aside className="hidden lg:flex w-72 xl:w-80 shrink-0 h-full min-h-0 overflow-hidden flex-col">
          <FolderTreeSidebar
            repositories={repositories}
            activeRepo={activeRepo}
            tree={tree}
            activePath={activePath}
            bookmarks={bookmarks}
            totalAccessibleNotes={totalAccessibleNotes}
          />
        </aside>

        {/* 2. CENTER PANE */}
        <main
          className={`flex-1 min-w-0 lg:h-full lg:overflow-y-auto gf-scroll bg-surface ${
            hideBottomNav ? "pb-20 md:pb-12" : "pb-24 md:pb-12"
          }`}
        >
          {children}
        </main>

        {/* 3. RIGHT PANE (Detached Island on Desktop >= 1280px) or symmetrical balance spacer */}
        {rightPane || showReturnHome ? (
          <aside className="hidden xl:flex w-72 xl:w-80 shrink-0 h-full min-h-0 flex-col pt-space-lg pr-space-md pb-space-lg overflow-y-auto gf-scroll bg-surface">
            <div className="bg-surface-container-lowest rounded-xl border border-outline-variant/40 shadow-sm p-space-md space-y-space-md">
              {showReturnHome && (
                <Link
                  href="/"
                  className="w-full flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl bg-primary-fixed/60 hover:bg-primary-fixed text-on-primary-fixed font-ui-label-md text-xs font-semibold transition-colors"
                >
                  <span className="material-symbols-outlined text-[18px]">home</span>
                  <span>Return to Home</span>
                </Link>
              )}
              {rightPane}
            </div>
          </aside>
        ) : (
          <div className="hidden xl:block w-72 xl:w-80 shrink-0" aria-hidden="true" />
        )}
      </div>

      {!hideBottomNav && <MobileBottomNav />}
      <OfflineSyncProvider />

      {updatedSha && updatedSha !== dismissedSha && (
        <div
          role="status"
          className="fixed bottom-16 lg:bottom-5 right-4 z-50 flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl bg-surface-container-lowest border border-primary/40 shadow-lg text-xs"
        >
          <span className="material-symbols-outlined text-[18px] text-primary">
            sync
          </span>
          <span className="text-on-surface font-medium">
            New notes synced ({updatedSha.slice(0, 7)})
          </span>
          <button
            type="button"
            onClick={() => {
              setDismissedSha(updatedSha);
              router.refresh();
            }}
            className="px-2.5 py-1 rounded-lg bg-primary text-on-primary font-semibold hover:bg-primary/90 transition-colors"
          >
            Refresh
          </button>
          <button
            type="button"
            aria-label="Dismiss sync notice"
            onClick={() => setDismissedSha(updatedSha)}
            className="text-on-surface-variant hover:text-on-surface"
          >
            <span className="material-symbols-outlined text-[16px]">close</span>
          </button>
        </div>
      )}
    </div>
  );
}

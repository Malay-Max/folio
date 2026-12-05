"use client";

import React, { useState } from "react";
import { DesktopHeader } from "./DesktopHeader";
import { MobileBottomNav } from "./MobileNav";
import { FolderTreeSidebar } from "./FolderTreeSidebar";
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
  const [drawerOpen, setDrawerOpen] = useState(false);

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
        {rightPane ? (
          <aside className="hidden xl:flex w-72 xl:w-80 shrink-0 h-full min-h-0 flex-col pt-space-lg pr-space-md pb-space-lg overflow-y-auto gf-scroll bg-surface">
            <div className="bg-surface-container-lowest rounded-xl border border-outline-variant/40 shadow-sm p-space-md space-y-space-md">
              {rightPane}
            </div>
          </aside>
        ) : (
          <div className="hidden xl:block w-72 xl:w-80 shrink-0" aria-hidden="true" />
        )}
      </div>

      {!hideBottomNav && <MobileBottomNav />}
    </div>
  );
}

"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { NoteProgressRecord, RepositoryRecord, TreeNode } from "@/lib/types";
import {
  computeFolderOfflineState,
  type OfflineNoteSummary,
} from "@/lib/offline/folder-state";
import {
  downloadFolderBundle,
  getOfflineNotesMapForRepo,
  removeFolderOfflineCache,
} from "@/lib/offline/offline-store";
import { useOnlineStatus } from "@/lib/offline/use-online-status";

interface BookmarkItem {
  repositoryId: string;
  repoSlug: string;
  path: string;
  title: string;
}

function filterTreeNodes(nodes: TreeNode[], q: string): TreeNode[] {
  if (!q) return nodes;
  const out: TreeNode[] = [];
  for (const node of nodes) {
    if (node.nodeType === "FILE") {
      if (
        node.name.toLowerCase().includes(q) ||
        node.path.toLowerCase().includes(q)
      ) {
        out.push(node);
      }
    } else {
      const folderMatches = node.name.toLowerCase().includes(q);
      const filteredChildren = filterTreeNodes(node.children || [], q);
      if (folderMatches || filteredChildren.length > 0) {
        out.push({
          ...node,
          children: folderMatches && filteredChildren.length === 0
            ? node.children
            : filteredChildren,
        });
      }
    }
  }
  return out;
}

function countFolderProgress(
  node: TreeNode,
  progressMap: Record<string, NoteProgressRecord>
): { completed: number; total: number } {
  if (node.nodeType === "FILE") {
    const isDone = Boolean(progressMap[node.path]?.completed);
    return { completed: isDone ? 1 : 0, total: 1 };
  }
  let completed = 0;
  let total = 0;
  for (const child of node.children || []) {
    const sub = countFolderProgress(child, progressMap);
    completed += sub.completed;
    total += sub.total;
  }
  return { completed, total };
}

function TreeBranch({
  node,
  repoSlug,
  activePath,
  pendingPath,
  forceExpand,
  bookmarkedSet,
  progressMap,
  offlineNotesMap,
  isOnline,
  downloadingPath,
  onDownloadFolder,
  onRemoveFolderOffline,
  onToggleBookmark,
  onSelectFile,
  onNavigate,
  depth = 0,
}: {
  node: TreeNode;
  repoSlug: string;
  activePath?: string;
  pendingPath?: string | null;
  forceExpand: boolean;
  bookmarkedSet: Set<string>;
  progressMap: Record<string, NoteProgressRecord>;
  offlineNotesMap: Record<string, OfflineNoteSummary>;
  isOnline: boolean;
  downloadingPath: string | null;
  onDownloadFolder: (folderPath: string) => void;
  onRemoveFolderOffline: (folderPath: string) => void;
  onToggleBookmark: (path: string, title: string) => void;
  onSelectFile?: (path: string) => void;
  onNavigate?: () => void;
  depth?: number;
}) {
  const isAncestorOfActive = Boolean(
    activePath && activePath.startsWith(node.path + "/")
  );
  const [expanded, setExpanded] = useState(isAncestorOfActive);
  const isOpen = forceExpand || expanded || isAncestorOfActive;

  if (node.nodeType === "FILE") {
    const isActive = activePath === node.path;
    const isPending = pendingPath === node.path && !isActive;
    const isBookmarked = bookmarkedSet.has(`${repoSlug}:${node.path}`);
    const prog = progressMap[node.path];
    const masteryPct = prog?.quizScorePct ?? null;
    const isCompleted = Boolean(prog?.completed);
    const encoded = node.path
      .split("/")
      .map((s) => encodeURIComponent(s))
      .join("/");
    const isCachedOffline = Boolean(offlineNotesMap[node.path]);
    const isDisabledOffline = !isOnline && !isCachedOffline;
    const href =
      !isOnline && isCachedOffline
        ? `/offline?repo=${encodeURIComponent(repoSlug)}&path=${encodeURIComponent(node.path)}`
        : `/r/${encodeURIComponent(repoSlug)}/blob/${encoded}`;

    return (
      <div
        data-active-tree-item={isActive ? "true" : undefined}
        className={`group/file flex items-center justify-between gap-1 px-2 py-1.5 min-h-[44px] md:min-h-0 rounded-lg transition-all ${
          isDisabledOffline
            ? "opacity-40 cursor-not-allowed text-on-surface-variant"
            : isActive
              ? "bg-surface-container-lowest text-primary shadow-sm font-semibold"
              : isPending
                ? "bg-primary-fixed/50 text-primary font-medium animate-pulse"
                : "text-on-surface-variant hover:bg-surface-container hover:text-on-surface"
        }`}
      >
        {isDisabledOffline ? (
          <span
            aria-disabled="true"
            title="Not downloaded for offline access"
            className="flex items-center gap-2 min-w-0 flex-1 py-0.5 select-none pointer-events-none"
          >
            <span className="material-symbols-outlined text-[16px] shrink-0 text-on-surface-variant">
              {node.extension === ".md" || node.extension === ".mdx"
                ? "description"
                : node.extension === ".pdf"
                  ? "picture_as_pdf"
                  : "image"}
            </span>
            <span className="truncate font-ui-body text-ui-body">
              {node.name}
            </span>
          </span>
        ) : (
          <Link
            href={href}
            onClick={() => {
              onSelectFile?.(node.path);
              onNavigate?.();
            }}
            className="flex items-center gap-2 min-w-0 flex-1 py-0.5 active:scale-[0.99] transition-transform"
          >
            <span
              className={`material-symbols-outlined text-[16px] shrink-0 ${
                isActive ? "text-primary" : "text-on-surface-variant"
              }`}
              style={isActive ? { fontVariationSettings: "'FILL' 1" } : undefined}
            >
              {node.extension === ".md" || node.extension === ".mdx"
                ? isActive
                  ? "article"
                  : "description"
                : node.extension === ".pdf"
                  ? "picture_as_pdf"
                  : "image"}
            </span>
            <span className="truncate font-ui-body text-ui-body">
              {node.name}
            </span>
          </Link>
        )}

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            disabled={!isOnline}
            aria-label={isBookmarked ? "Remove bookmark" : "Bookmark note"}
            title={
              !isOnline
                ? "Bookmarks require internet connection"
                : isBookmarked
                  ? "Remove bookmark"
                  : "Bookmark note"
            }
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              if (!isOnline) return;
              onToggleBookmark(node.path, node.name);
            }}
            className={`w-7 h-7 rounded flex items-center justify-center transition-opacity disabled:opacity-30 disabled:pointer-events-none ${
              isBookmarked
                ? "opacity-100 text-primary hover:bg-primary-fixed/60"
                : "opacity-0 group-hover/file:opacity-100 focus:opacity-100 text-on-surface-variant hover:text-primary hover:bg-surface-container-lowest"
            }`}
          >
            <span
              className="material-symbols-outlined text-[16px]"
              style={isBookmarked ? { fontVariationSettings: "'FILL' 1" } : undefined}
            >
              bookmark
            </span>
          </button>

          {masteryPct !== null && (
            <span
              title={`Quiz mastery: ${masteryPct}%`}
              className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-semibold shrink-0 ${
                masteryPct >= 80
                  ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                  : masteryPct >= 50
                    ? "bg-amber-500/15 text-amber-700 dark:text-amber-300"
                    : "bg-rose-500/15 text-rose-700 dark:text-rose-300"
              }`}
            >
              {masteryPct}%
            </span>
          )}

          {isCompleted && (
            <span
              title="Completed"
              className="material-symbols-outlined text-[15px] text-emerald-600 shrink-0"
              style={{ fontVariationSettings: "'FILL' 1" }}
            >
              check_circle
            </span>
          )}

          {offlineNotesMap[node.path] && (
            <span
              title="Available offline"
              className="material-symbols-outlined text-[13px] text-emerald-600/80 shrink-0"
            >
              offline_pin
            </span>
          )}

          {isPending ? (
            <span
              aria-label="Loading note"
              className="h-3.5 w-3.5 rounded-full border-2 border-primary/30 border-t-primary animate-spin shrink-0"
            />
          ) : isActive ? (
            <span className="h-2 w-2 rounded-full bg-primary shrink-0" />
          ) : (
            node.readingMinutes && (
              <span className="font-ui-label-sm text-ui-label-sm text-outline shrink-0">
                {node.readingMinutes}m
              </span>
            )
          )}
        </div>
      </div>
    );
  }

  const folderStats = useMemo(
    () => countFolderProgress(node, progressMap),
    [node, progressMap]
  );
  const offlineStats = useMemo(
    () => computeFolderOfflineState(node, offlineNotesMap),
    [node, offlineNotesMap]
  );
  const folderTotal = node.fileCount ?? folderStats.total;
  const folderCompleted = folderStats.completed;
  const isDownloadingThis =
    downloadingPath !== null &&
    (downloadingPath === node.path || node.path.startsWith(`${downloadingPath}/`));

  return (
    <div className="space-y-0.5">
      <div className="w-full flex items-center gap-1 px-1.5 py-1 md:py-1 min-h-[44px] md:min-h-0 rounded-lg hover:bg-surface-container group transition-colors">
        <button
          type="button"
          aria-expanded={isOpen}
          onClick={() => setExpanded((v) => !v)}
          className="flex-1 min-w-0 flex items-center gap-1.5 px-1 py-0.5 cursor-pointer font-ui-label-md text-ui-label-md text-on-surface font-semibold text-left"
        >
          <span className="material-symbols-outlined text-[16px] text-on-surface-variant shrink-0">
            {isOpen ? "expand_more" : "chevron_right"}
          </span>
          <span
            className={`material-symbols-outlined text-[18px] shrink-0 ${
              isOpen ? "text-primary" : "text-secondary"
            }`}
            style={{ fontVariationSettings: "'FILL' 1" }}
          >
            {isOpen ? "folder_open" : "folder"}
          </span>
          <span className="truncate">{node.name}</span>
          <span
            className={`ml-auto font-code-block text-code-block font-normal shrink-0 ${
              folderTotal > 0 && folderCompleted === folderTotal
                ? "text-emerald-600 font-semibold"
                : "text-on-surface-variant"
            }`}
          >
            {folderCompleted > 0 ? `${folderCompleted}/${folderTotal}` : folderTotal}
          </span>
        </button>

        {offlineStats.totalFiles > 0 && (
          <button
            type="button"
            disabled={downloadingPath !== null || (!isOnline && offlineStats.state !== "downloaded")}
            onClick={(e) => {
              e.stopPropagation();
              if (offlineStats.state === "downloaded") {
                onRemoveFolderOffline(node.path);
              } else {
                onDownloadFolder(node.path);
              }
            }}
            title={
              !isOnline && offlineStats.state !== "downloaded"
                ? "Connect to internet to download"
                : isDownloadingThis
                  ? "Downloading folder..."
                  : offlineStats.state === "downloaded"
                    ? "Downloaded for offline use (click to remove offline copy)"
                    : offlineStats.state === "partial"
                      ? `Partially downloaded (${offlineStats.downloadedCount}/${offlineStats.totalFiles}) — ${offlineStats.outdatedOrMissingCount} new/updated notes available. Click to download`
                      : `Download folder (${offlineStats.totalFiles} notes & attached quizzes) for offline use`
            }
            aria-label={
              offlineStats.state === "downloaded"
                ? `Remove offline copy of ${node.name}`
                : `Download ${node.name} for offline access`
            }
            className={`w-7 h-7 rounded-md flex items-center justify-center shrink-0 transition-all disabled:opacity-40 disabled:cursor-not-allowed ${
              isDownloadingThis
                ? "text-primary"
                : offlineStats.state === "downloaded"
                  ? "text-emerald-600 hover:bg-emerald-500/15"
                  : offlineStats.state === "partial"
                    ? "text-amber-600 hover:bg-amber-500/15"
                    : "md:opacity-0 md:group-hover:opacity-100 focus:opacity-100 text-on-surface-variant hover:text-primary hover:bg-surface-container-lowest"
            }`}
          >
            <span
              className={`material-symbols-outlined text-[16px] ${
                isDownloadingThis ? "animate-spin" : ""
              }`}
            >
              {isDownloadingThis
                ? "progress_activity"
                : offlineStats.state === "downloaded"
                  ? "offline_pin"
                  : offlineStats.state === "partial"
                    ? "cloud_sync"
                    : "cloud_download"}
            </span>
          </button>
        )}
      </div>

      {isOpen && node.children && node.children.length > 0 && (
        <div className="pl-3.5 space-y-0.5 border-l border-outline-variant/30 ml-2.5">
          {node.children.map((child) => (
            <TreeBranch
              key={child.path}
              node={child}
              repoSlug={repoSlug}
              activePath={activePath}
              pendingPath={pendingPath}
              forceExpand={forceExpand}
              bookmarkedSet={bookmarkedSet}
              progressMap={progressMap}
              offlineNotesMap={offlineNotesMap}
              isOnline={isOnline}
              downloadingPath={downloadingPath}
              onDownloadFolder={onDownloadFolder}
              onRemoveFolderOffline={onRemoveFolderOffline}
              onToggleBookmark={onToggleBookmark}
              onSelectFile={onSelectFile}
              onNavigate={onNavigate}
              depth={depth + 1}
            />
          ))}
        </div>
      )}
    </div>
  );
}

export function FolderTreeSidebar({
  repositories,
  activeRepo,
  tree,
  activePath,
  bookmarks = [],
  totalAccessibleNotes,
  onNavigate,
}: {
  repositories: Array<RepositoryRecord & { accessibleNoteCount?: number }>;
  activeRepo: RepositoryRecord | null;
  tree: TreeNode[];
  activePath?: string;
  bookmarks?: BookmarkItem[];
  totalAccessibleNotes: number;
  onNavigate?: () => void;
}) {
  const router = useRouter();
  const [filterText, setFilterText] = useState("");
  const [repoSwitcherOpen, setRepoSwitcherOpen] = useState(false);
  const [localBookmarks, setLocalBookmarks] = useState<BookmarkItem[]>(bookmarks);
  const [pendingPath, setPendingPath] = useState<string | null>(null);
  const [progressMap, setProgressMap] = useState<Record<string, NoteProgressRecord>>({});
  const [offlineNotesMap, setOfflineNotesMap] = useState<Record<string, OfflineNoteSummary>>({});
  const [downloadingPath, setDownloadingPath] = useState<string | null>(null);
  const [offlineNotice, setOfflineNotice] = useState<string | null>(null);
  const isOnline = useOnlineStatus();
  const treeContainerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!activeRepo?.slug) return;
    let cancelled = false;
    const refreshOfflineMap = () => {
      void getOfflineNotesMapForRepo(activeRepo.slug)
        .then((map) => {
          if (!cancelled) setOfflineNotesMap(map);
        })
        .catch(() => {});
    };
    refreshOfflineMap();
    window.addEventListener("folio:offline-updated", refreshOfflineMap);
    return () => {
      cancelled = true;
      window.removeEventListener("folio:offline-updated", refreshOfflineMap);
    };
  }, [activeRepo?.slug]);

  const handleDownloadFolder = async (folderPath: string) => {
    if (!activeRepo?.slug || downloadingPath) return;
    setDownloadingPath(folderPath);
    setOfflineNotice(null);
    try {
      const res = await downloadFolderBundle(activeRepo.slug, folderPath);
      setOfflineNotice(
        `Downloaded ${res.notesCount} notes & ${res.questionsCount} quiz questions`
      );
      window.setTimeout(() => setOfflineNotice(null), 4000);
    } catch (err) {
      setOfflineNotice(
        err instanceof Error ? err.message : "Offline download failed"
      );
      window.setTimeout(() => setOfflineNotice(null), 4000);
    } finally {
      setDownloadingPath(null);
    }
  };

  const handleRemoveFolderOffline = async (folderPath: string) => {
    if (!activeRepo?.slug) return;
    await removeFolderOfflineCache(activeRepo.slug, folderPath);
    setOfflineNotice("Removed folder offline cache");
    window.setTimeout(() => setOfflineNotice(null), 3000);
  };

  useEffect(() => {
    setLocalBookmarks(bookmarks);
  }, [bookmarks]);

  useEffect(() => {
    if (!activeRepo?.slug) return;
    let cancelled = false;
    fetch(`/api/me/progress?repoSlug=${encodeURIComponent(activeRepo.slug)}`, {
      cache: "no-store",
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { items?: NoteProgressRecord[] } | null) => {
        if (cancelled || !data?.items) return;
        const map: Record<string, NoteProgressRecord> = {};
        for (const item of data.items) {
          map[item.path] = item;
        }
        setProgressMap(map);
      })
      .catch(() => {});

    const onProgressUpdated = (ev: Event) => {
      const detail = (ev as CustomEvent<{
        repoSlug?: string;
        path?: string;
        completed?: boolean;
        quizScorePct?: number;
      }>).detail;
      if (!detail || detail.repoSlug !== activeRepo.slug || !detail.path) return;
      const notePath = detail.path;
      setProgressMap((prev) => {
        const current = prev[notePath] ?? {
          repositoryId: activeRepo.id,
          path: notePath,
          completed: false,
          completedAt: null,
          scrollPercent: 0,
          lastHeadingId: null,
          quizScorePct: null,
          quizAttempts: 0,
          lastQuizzedAt: null,
          updatedAt: new Date().toISOString(),
        };
        return {
          ...prev,
          [notePath]: {
            ...current,
            completed:
              detail.completed !== undefined ? detail.completed : current.completed,
            quizScorePct:
              detail.quizScorePct !== undefined
                ? detail.quizScorePct
                : current.quizScorePct,
          },
        };
      });
    };

    window.addEventListener("folio:progress-updated", onProgressUpdated);
    return () => {
      cancelled = true;
      window.removeEventListener("folio:progress-updated", onProgressUpdated);
    };
  }, [activeRepo?.id, activeRepo?.slug]);

  useEffect(() => {
    setPendingPath(null);
    if (!activePath) return;
    const raf = requestAnimationFrame(() => {
      const container = treeContainerRef.current;
      if (!container) return;
      const activeEl = container.querySelector<HTMLElement>(
        '[data-active-tree-item="true"]'
      );
      if (activeEl) {
        activeEl.scrollIntoView({ block: "center", behavior: "auto" });
      }
    });
    return () => cancelAnimationFrame(raf);
  }, [activePath]);

  const bookmarkedSet = useMemo(
    () => new Set(localBookmarks.map((b) => `${b.repoSlug}:${b.path}`)),
    [localBookmarks]
  );

  const handleToggleBookmark = async (filePath: string, fileName: string) => {
    if (!activeRepo) return;
    const key = `${activeRepo.slug}:${filePath}`;
    const already = bookmarkedSet.has(key);
    setLocalBookmarks((prev) =>
      already
        ? prev.filter((b) => !(b.repoSlug === activeRepo.slug && b.path === filePath))
        : [
            {
              repositoryId: activeRepo.id,
              repoSlug: activeRepo.slug,
              path: filePath,
              title: fileName,
            },
            ...prev,
          ]
    );
    const res = await fetch("/api/bookmarks", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ repoSlug: activeRepo.slug, path: filePath }),
    });
    if (res.ok) {
      router.refresh();
    }
  };

  const filteredTree = useMemo(
    () => filterTreeNodes(tree, filterText.trim().toLowerCase()),
    [tree, filterText]
  );

  return (
    <div className="h-full min-h-0 flex-1 flex flex-col justify-between bg-surface-container-low/60 text-on-surface select-none">
      {pendingPath && pendingPath !== activePath && (
        <div
          aria-hidden="true"
          className="fixed top-0 inset-x-0 h-0.5 z-50 bg-primary/20 overflow-hidden pointer-events-none"
        >
          <div className="h-full w-1/3 bg-primary animate-[pulse_0.8s_ease-in-out_infinite] rounded-full" />
        </div>
      )}
      {/* Top Section: Repo Switcher + SHA + Filter */}
      <div className="pt-space-md md:pt-space-lg px-space-sm pb-space-xs space-y-space-xs shrink-0">
        {activeRepo && (
          <div className="relative bg-surface-container-lowest p-space-sm rounded-xl shadow-sm space-y-space-xs border border-outline-variant/30">
            <button
              type="button"
              onClick={() =>
                repositories.length > 1 && setRepoSwitcherOpen((o) => !o)
              }
              className="w-full flex items-center justify-between gap-2 text-left"
            >
              <div className="flex items-center gap-space-xs min-w-0">
                <span className="material-symbols-outlined text-primary text-base shrink-0">
                  inventory_2
                </span>
                <span className="font-ui-label-md text-ui-label-md text-on-surface font-semibold truncate">
                  {activeRepo.name}
                </span>
                <span className="font-code-block text-code-block text-on-surface-variant bg-surface-container px-1 rounded shrink-0">
                  {activeRepo.branch}
                </span>
              </div>
              {repositories.length > 1 && (
                <span className="material-symbols-outlined text-on-surface-variant text-sm shrink-0">
                  unfold_more
                </span>
              )}
            </button>

            <div className="flex items-center justify-between text-on-surface-variant pt-0.5">
              <div className="flex items-center gap-1 font-code-block text-code-block">
                <span className="material-symbols-outlined text-xs">commit</span>
                <span>
                  sha:
                  {activeRepo.lastCommitSha
                    ? activeRepo.lastCommitSha.slice(0, 7)
                    : "uninitialized"}
                </span>
              </div>
              <span className="font-ui-label-sm text-ui-label-sm text-secondary bg-secondary-fixed/50 px-1.5 py-0.5 rounded font-mono">
                {activeRepo.syncStatus === "SYNCING" ? "syncing" : "synced"}
              </span>
            </div>

            {repoSwitcherOpen && repositories.length > 1 && (
              <div className="absolute left-0 right-0 top-full mt-1 bg-surface-container-lowest rounded-xl shadow-xl border border-outline-variant/50 p-1 z-30">
                {repositories.map((r) => (
                  <Link
                    key={r.id}
                    href={`/r/${encodeURIComponent(r.slug)}`}
                    onClick={() => {
                      setRepoSwitcherOpen(false);
                      onNavigate?.();
                    }}
                    className={`flex items-center justify-between px-2.5 py-2 rounded-lg text-sm ${
                      r.id === activeRepo.id
                        ? "bg-primary-fixed text-on-primary-fixed font-semibold"
                        : "hover:bg-surface-container-low text-on-surface"
                    }`}
                  >
                    <span className="truncate">{r.name}</span>
                    <span className="font-code-block text-xs opacity-70">
                      {r.accessibleNoteCount ?? ""}
                    </span>
                  </Link>
                ))}
              </div>
            )}
          </div>
        )}

        <div className="relative">
          <span className="material-symbols-outlined absolute left-2.5 top-2.5 text-sm text-on-surface-variant pointer-events-none">
            filter_list
          </span>
          <input
            aria-label="Filter folder tree"
            value={filterText}
            onChange={(e) => setFilterText(e.target.value)}
            placeholder="Filter tree (natural sort)..."
            className="w-full pl-8 pr-8 py-2 bg-surface-container-lowest text-on-surface placeholder:text-on-surface-variant font-ui-label-md text-ui-label-md rounded-lg shadow-sm border border-outline-variant/30 focus:outline-none focus:ring-2 focus:ring-primary"
          />
          {filterText && (
            <button
              type="button"
              aria-label="Clear filter"
              onClick={() => setFilterText("")}
              className="absolute right-2 top-2 text-on-surface-variant hover:text-on-surface"
            >
              <span className="material-symbols-outlined text-base">close</span>
            </button>
          )}
        </div>
      </div>

      {/* Scrollable Exact Folder Tree + Bookmarks */}
      <div
        ref={treeContainerRef}
        className="flex-1 min-h-0 overflow-y-auto px-space-sm space-y-1 gf-scroll select-text"
      >
        {offlineNotice && (
          <div className="mb-2 px-2.5 py-1.5 rounded-lg bg-primary-fixed/70 text-on-primary-fixed text-[11px] font-medium flex items-center gap-1.5">
            <span className="material-symbols-outlined text-[14px]">offline_pin</span>
            <span className="truncate">{offlineNotice}</span>
          </div>
        )}
        {activeRepo && filteredTree.length > 0 ? (
          filteredTree.map((node) => (
            <TreeBranch
              key={node.path}
              node={node}
              repoSlug={activeRepo.slug}
              activePath={activePath}
              pendingPath={pendingPath}
              forceExpand={Boolean(filterText.trim())}
              bookmarkedSet={bookmarkedSet}
              progressMap={progressMap}
              offlineNotesMap={offlineNotesMap}
              isOnline={isOnline}
              downloadingPath={downloadingPath}
              onDownloadFolder={(fp) => void handleDownloadFolder(fp)}
              onRemoveFolderOffline={(fp) => void handleRemoveFolderOffline(fp)}
              onToggleBookmark={(p, t) => void handleToggleBookmark(p, t)}
              onSelectFile={(p) => setPendingPath(p)}
              onNavigate={onNavigate}
            />
          ))
        ) : (
          <div className="py-8 px-3 text-center text-on-surface-variant font-ui-body text-sm">
            {filterText
              ? "No permitted notes match your filter."
              : "No notes accessible in this repository."}
          </div>
        )}

        {localBookmarks.length > 0 && (
          <div className="pt-space-md mt-space-sm border-t border-outline-variant/40 space-y-1 pb-4">
            <div className="flex items-center justify-between px-2 py-1">
              <div className="flex items-center gap-1.5">
                <span
                  className="material-symbols-outlined text-sm text-primary"
                  style={{ fontVariationSettings: "'FILL' 1" }}
                >
                  bookmarks
                </span>
                <span className="font-ui-label-sm text-ui-label-sm text-on-surface-variant uppercase tracking-wider font-semibold">
                  Bookmarks
                </span>
              </div>
              <span className="font-code-block text-code-block text-on-surface-variant">
                {localBookmarks.length}
              </span>
            </div>
            <div className="space-y-0.5">
              {localBookmarks.slice(0, 5).map((bm) => {
                const encoded = bm.path
                  .split("/")
                  .map((s) => encodeURIComponent(s))
                  .join("/");
                const bmCached =
                  bm.repoSlug === activeRepo?.slug && Boolean(offlineNotesMap[bm.path]);
                const bmDisabled = !isOnline && !bmCached;
                const bmHref =
                  !isOnline && bmCached
                    ? `/offline?repo=${encodeURIComponent(bm.repoSlug)}&path=${encodeURIComponent(bm.path)}`
                    : `/r/${encodeURIComponent(bm.repoSlug)}/blob/${encoded}`;

                if (bmDisabled) {
                  return (
                    <span
                      key={`${bm.repositoryId}-${bm.path}`}
                      aria-disabled="true"
                      title="Not downloaded for offline access"
                      className="flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg text-on-surface-variant opacity-40 cursor-not-allowed select-none"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className="material-symbols-outlined text-sm text-primary shrink-0"
                          style={{ fontVariationSettings: "'FILL' 1" }}
                        >
                          bookmark
                        </span>
                        <span className="font-ui-body text-ui-body truncate">
                          {bm.title}
                        </span>
                      </div>
                    </span>
                  );
                }

                return (
                  <Link
                    key={`${bm.repositoryId}-${bm.path}`}
                    href={bmHref}
                    onClick={onNavigate}
                    className="flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg hover:bg-surface-container text-on-surface-variant hover:text-on-surface transition-colors"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className="material-symbols-outlined text-sm text-primary shrink-0"
                        style={{ fontVariationSettings: "'FILL' 1" }}
                      >
                        bookmark
                      </span>
                      <span className="font-ui-body text-ui-body truncate">
                        {bm.title}
                      </span>
                    </div>
                  </Link>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Bottom Immutable Read-Only Footer */}
      <div className="mt-auto p-space-sm bg-surface-container-lowest/80 text-on-surface-variant font-ui-label-sm text-ui-label-sm flex items-center justify-between border-t border-outline-variant/30 shrink-0">
        <div className="flex items-center gap-1.5">
          <span className="h-1.5 w-1.5 rounded-full bg-primary" />
          <span>
            {totalAccessibleNotes} notes in {repositories.length} vault
            {repositories.length === 1 ? "" : "s"}
          </span>
        </div>
        <span className="font-code-block text-code-block text-secondary font-medium">
          immutable (ro)
        </span>
      </div>
    </div>
  );
}

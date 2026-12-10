import type { TreeNode } from "@/lib/types";

export type FolderDownloadState = "none" | "partial" | "downloaded";

export interface OfflineNoteSummary {
  path: string;
  contentSha: string;
  downloadedAt: string;
}

export interface FolderOfflineStats {
  state: FolderDownloadState;
  totalFiles: number;
  downloadedCount: number;
  upToDateCount: number;
  outdatedOrMissingCount: number;
}

function collectDescendantFiles(node: TreeNode): TreeNode[] {
  if (node.nodeType === "FILE") return [node];
  const files: TreeNode[] = [];
  for (const child of node.children || []) {
    files.push(...collectDescendantFiles(child));
  }
  return files;
}

/**
 * Pure helper to determine whether a folder is:
 * - "none": 0 files cached locally
 * - "downloaded": all descendant files are cached AND match current server contentSha
 * - "partial": some files are cached OR some cached files are stale / new files exist on server
 */
export function computeFolderOfflineState(
  folderNode: TreeNode,
  offlineNotesMap: Record<string, OfflineNoteSummary>
): FolderOfflineStats {
  const files = collectDescendantFiles(folderNode);
  const totalFiles = files.length;
  if (totalFiles === 0) {
    return {
      state: "none",
      totalFiles: 0,
      downloadedCount: 0,
      upToDateCount: 0,
      outdatedOrMissingCount: 0,
    };
  }

  let downloadedCount = 0;
  let upToDateCount = 0;

  for (const f of files) {
    const cached = offlineNotesMap[f.path];
    if (cached) {
      downloadedCount += 1;
      const serverSha = f.contentSha || "";
      if (!serverSha || !cached.contentSha || cached.contentSha === serverSha) {
        upToDateCount += 1;
      }
    }
  }

  const outdatedOrMissingCount = totalFiles - upToDateCount;
  let state: FolderDownloadState = "none";
  if (downloadedCount === 0) {
    state = "none";
  } else if (upToDateCount === totalFiles) {
    state = "downloaded";
  } else {
    state = "partial";
  }

  return {
    state,
    totalFiles,
    downloadedCount,
    upToDateCount,
    outdatedOrMissingCount,
  };
}

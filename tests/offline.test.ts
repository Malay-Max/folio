import { describe, expect, it } from "vitest";
import { buildPrunedTree, type PrincipalContext } from "@/lib/acl/engine";
import {
  computeFolderOfflineState,
  type OfflineNoteSummary,
} from "@/lib/offline/folder-state";
import type { RepoNodeRecord, TreeNode } from "@/lib/types";

function makeFileNode(path: string, contentSha: string): TreeNode {
  const name = path.split("/").pop() || path;
  return {
    path,
    name,
    displayName: name.replace(/\.md$/, ""),
    nodeType: "FILE",
    extension: ".md",
    contentSha,
  };
}

function makeFolderNode(path: string, children: TreeNode[]): TreeNode {
  const name = path.split("/").pop() || path;
  return {
    path,
    name,
    displayName: name,
    nodeType: "DIR",
    extension: "",
    children,
  };
}

describe("computeFolderOfflineState", () => {
  const sampleTree = makeFolderNode("MPPSC", [
    makeFolderNode("MPPSC/01 - Geography", [
      makeFileNode("MPPSC/01 - Geography/01 - Intro.md", "sha-intro-v1"),
      makeFileNode("MPPSC/01 - Geography/02 - Rivers.md", "sha-rivers-v1"),
    ]),
    makeFileNode("MPPSC/00 - Syllabus.md", "sha-syllabus-v1"),
  ]);

  it("returns 'none' when no descendant notes are downloaded or folder is empty", () => {
    const emptyFolder = makeFolderNode("Empty", []);
    expect(computeFolderOfflineState(emptyFolder, {})).toEqual({
      state: "none",
      totalFiles: 0,
      downloadedCount: 0,
      upToDateCount: 0,
      outdatedOrMissingCount: 0,
    });

    const noneStats = computeFolderOfflineState(sampleTree, {});
    expect(noneStats.state).toBe("none");
    expect(noneStats.totalFiles).toBe(3);
    expect(noneStats.downloadedCount).toBe(0);
    expect(noneStats.upToDateCount).toBe(0);
    expect(noneStats.outdatedOrMissingCount).toBe(3);
  });

  it("returns 'downloaded' when all direct and nested notes are cached with matching contentSha", () => {
    const offlineMap: Record<string, OfflineNoteSummary> = {
      "MPPSC/01 - Geography/01 - Intro.md": {
        path: "MPPSC/01 - Geography/01 - Intro.md",
        contentSha: "sha-intro-v1",
        downloadedAt: "2026-12-10T10:00:00Z",
      },
      "MPPSC/01 - Geography/02 - Rivers.md": {
        path: "MPPSC/01 - Geography/02 - Rivers.md",
        contentSha: "sha-rivers-v1",
        downloadedAt: "2026-12-10T10:00:00Z",
      },
      "MPPSC/00 - Syllabus.md": {
        path: "MPPSC/00 - Syllabus.md",
        contentSha: "sha-syllabus-v1",
        downloadedAt: "2026-12-10T10:00:00Z",
      },
    };

    const stats = computeFolderOfflineState(sampleTree, offlineMap);
    expect(stats).toEqual({
      state: "downloaded",
      totalFiles: 3,
      downloadedCount: 3,
      upToDateCount: 3,
      outdatedOrMissingCount: 0,
    });
  });

  it("returns 'partial' when new notes exist on the server that are not downloaded yet", () => {
    const offlineMap: Record<string, OfflineNoteSummary> = {
      "MPPSC/01 - Geography/01 - Intro.md": {
        path: "MPPSC/01 - Geography/01 - Intro.md",
        contentSha: "sha-intro-v1",
        downloadedAt: "2026-12-10T10:00:00Z",
      },
      "MPPSC/01 - Geography/02 - Rivers.md": {
        path: "MPPSC/01 - Geography/02 - Rivers.md",
        contentSha: "sha-rivers-v1",
        downloadedAt: "2026-12-10T10:00:00Z",
      },
    };

    const stats = computeFolderOfflineState(sampleTree, offlineMap);
    expect(stats).toEqual({
      state: "partial",
      totalFiles: 3,
      downloadedCount: 2,
      upToDateCount: 2,
      outdatedOrMissingCount: 1,
    });

    // The inner subfolder itself is fully downloaded even though parent is partial
    const subStats = computeFolderOfflineState(sampleTree.children![0], offlineMap);
    expect(subStats.state).toBe("downloaded");
  });

  it("returns 'partial' when a cached note has an outdated contentSha", () => {
    const offlineMap: Record<string, OfflineNoteSummary> = {
      "MPPSC/01 - Geography/01 - Intro.md": {
        path: "MPPSC/01 - Geography/01 - Intro.md",
        contentSha: "sha-intro-OLD",
        downloadedAt: "2026-12-10T10:00:00Z",
      },
      "MPPSC/01 - Geography/02 - Rivers.md": {
        path: "MPPSC/01 - Geography/02 - Rivers.md",
        contentSha: "sha-rivers-v1",
        downloadedAt: "2026-12-10T10:00:00Z",
      },
      "MPPSC/00 - Syllabus.md": {
        path: "MPPSC/00 - Syllabus.md",
        contentSha: "sha-syllabus-v1",
        downloadedAt: "2026-12-10T10:00:00Z",
      },
    };

    const stats = computeFolderOfflineState(sampleTree, offlineMap);
    expect(stats).toEqual({
      state: "partial",
      totalFiles: 3,
      downloadedCount: 3,
      upToDateCount: 2,
      outdatedOrMissingCount: 1,
    });
  });
});

describe("buildPrunedTree contentSha propagation", () => {
  it("propagates contentSha onto FILE TreeNode items for staleness detection", () => {
    const adminCtx: PrincipalContext = {
      userId: "user-admin",
      systemRole: "SUPER_ADMIN",
      groupIds: [],
      isAuthenticated: true,
    };

    const nodes: RepoNodeRecord[] = [
      {
        id: "node-1",
        repositoryId: "repo-1",
        path: "Notes/01-chapter.md",
        parentPath: "Notes",
        name: "01-chapter.md",
        nodeType: "FILE",
        extension: ".md",
        contentSha: "deadbeef1234",
        title: "Chapter 1",
        frontmatter: {},
        headings: [],
        wordCount: 42,
        readingMinutes: 1,
        equationCount: 0,
        diagramCount: 0,
        lastCommitAt: null,
        lastCommitAuthor: null,
      },
    ];

    const tree = buildPrunedTree(nodes, adminCtx, []);
    expect(tree).toHaveLength(1);
    expect(tree[0].nodeType).toBe("DIR");
    expect(tree[0].children?.[0].contentSha).toBe("deadbeef1234");
  });
});

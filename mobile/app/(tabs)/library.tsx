import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { useFocusEffect, useRouter } from "expo-router";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import { useApp } from "@/context/AppContext";
import {
  downloadFolderBundleApi,
  fetchHome,
  fetchRepoTree,
} from "@/lib/api";
import {
  cacheFolderBundleOffline,
  computeFolderCacheStatus,
  getCachedPathSet,
  removeFolderOffline,
} from "@/lib/offlineStore";
import type { RepositorySummary, TreeNode } from "@/lib/types";
import { AppHeader } from "@/components/ui/AppHeader";
import { SpringPressable, StaggerCard } from "@/components/ui/MotionPrimitives";
import { COLORS, FONTS, RADII } from "@/theme/tokens";

function countNotesInFolder(node: TreeNode): number {
  if (node.nodeType === "FILE") return 1;
  return (node.children || []).reduce((sum, c) => sum + countNotesInFolder(c), 0);
}

function TreeBranchItem({
  node,
  repoSlug,
  cachedSet,
  isOnline,
  downloadingPath,
  onDownloadFolder,
  onRemoveFolder,
  onOpenNote,
  depth = 0,
  forceExpand = false,
}: {
  node: TreeNode;
  repoSlug: string;
  cachedSet: Set<string>;
  isOnline: boolean;
  downloadingPath: string | null;
  onDownloadFolder: (path: string) => void;
  onRemoveFolder: (path: string) => void;
  onOpenNote: (path: string) => void;
  depth?: number;
  forceExpand?: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  const isOpen = forceExpand || expanded;

  if (node.nodeType === "FILE") {
    const cached = cachedSet.has(node.path);
    const disabled = !isOnline && !cached;
    const cleanName = (node.displayName || node.name).replace(
      /\.(md|markdown|mdx)$/i,
      ""
    );

    return (
      <SpringPressable
        disabled={disabled}
        onPress={() => onOpenNote(node.path)}
        style={[
          styles.fileRow,
          { paddingLeft: 14 + depth * 14 },
          disabled && { opacity: 0.4 },
        ]}
      >
        <MaterialCommunityIcons
          name="file-document-outline"
          size={16}
          color={cached ? COLORS.secondaryDeep : COLORS.textSecondary}
        />
        <Text style={styles.fileName} numberOfLines={1}>
          {cleanName}
        </Text>
      </SpringPressable>
    );
  }

  const totalNotes = countNotesInFolder(node);
  const status = computeFolderCacheStatus(node, cachedSet);
  const isDownloading = downloadingPath === node.path;

  return (
    <View>
      <View style={[styles.folderRow, { paddingLeft: 10 + depth * 14 }]}>
        <SpringPressable
          onPress={() => setExpanded((v) => !v)}
          style={styles.folderLeft}
        >
          <MaterialCommunityIcons
            name={isOpen ? "chevron-down" : "chevron-right"}
            size={18}
            color={COLORS.textSecondary}
          />
          <MaterialCommunityIcons
            name={isOpen ? "folder-open-outline" : "folder-outline"}
            size={18}
            color={COLORS.primary}
          />
          <Text style={styles.folderName} numberOfLines={1}>
            {node.name}
          </Text>
        </SpringPressable>

        <View style={styles.folderActions}>
          {/* Download Status Indicator BEFORE Count (per Folio design rule) */}
          {isDownloading ? (
            <ActivityIndicator size="small" color={COLORS.primary} />
          ) : status === "downloaded" ? (
            <SpringPressable
              onPress={() => onRemoveFolder(node.path)}
              style={styles.statusIconBtn}
            >
              <MaterialCommunityIcons
                name="check-circle"
                size={16}
                color={COLORS.secondary}
              />
            </SpringPressable>
          ) : status === "partial" ? (
            <SpringPressable
              disabled={!isOnline}
              onPress={() => onDownloadFolder(node.path)}
              style={styles.statusIconBtn}
            >
              <MaterialCommunityIcons
                name="progress-download"
                size={16}
                color={COLORS.tertiary}
              />
            </SpringPressable>
          ) : (
            <SpringPressable
              disabled={!isOnline}
              onPress={() => onDownloadFolder(node.path)}
              style={styles.statusIconBtn}
            >
              <MaterialCommunityIcons
                name="cloud-download-outline"
                size={16}
                color={COLORS.textMuted}
              />
            </SpringPressable>
          )}
          <Text style={styles.countText}>{totalNotes}</Text>
        </View>
      </View>

      {isOpen &&
        (node.children || []).map((child) => (
          <TreeBranchItem
            key={child.path}
            node={child}
            repoSlug={repoSlug}
            cachedSet={cachedSet}
            isOnline={isOnline}
            downloadingPath={downloadingPath}
            onDownloadFolder={onDownloadFolder}
            onRemoveFolder={onRemoveFolder}
            onOpenNote={onOpenNote}
            depth={depth + 1}
            forceExpand={forceExpand}
          />
        ))}
    </View>
  );
}

export default function LibraryScreen() {
  const router = useRouter();
  const { isOnline, showToast } = useApp();
  const [repos, setRepos] = useState<RepositorySummary[]>([]);
  const [activeRepoSlug, setActiveRepoSlug] = useState("");
  const [tree, setTree] = useState<TreeNode[]>([]);
  const [bookmarks, setBookmarks] = useState<
    Array<{ repoSlug: string; path: string; title: string }>
  >([]);
  const [cachedSet, setCachedSet] = useState<Set<string>>(new Set());
  const [viewMode, setViewMode] = useState<"tree" | "bookmarks">("tree");
  const [filterQuery, setFilterQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [downloadingPath, setDownloadingPath] = useState<string | null>(null);

  const loadRepo = useCallback(async (slug: string) => {
    setActiveRepoSlug(slug);
    const [treeRes, cached] = await Promise.all([
      fetchRepoTree(slug).catch(() => null),
      getCachedPathSet(slug),
    ]);
    if (treeRes) setTree(treeRes.tree || []);
    setCachedSet(cached);
  }, []);

  useEffect(() => {
    (async () => {
      setLoading(true);
      try {
        const home = await fetchHome();
        setRepos(home.repositories || []);
        setBookmarks(home.bookmarks || []);
        if (home.repositories?.[0]) {
          await loadRepo(home.repositories[0].slug);
        }
      } finally {
        setLoading(false);
      }
    })();
  }, [loadRepo]);

  useFocusEffect(
    useCallback(() => {
      void fetchHome()
        .then((home) => setBookmarks(home.bookmarks || []))
        .catch(() => {});
    }, [])
  );

  const handleDownloadFolder = async (folderPath: string) => {
    if (!activeRepoSlug || !isOnline) return;
    setDownloadingPath(folderPath);
    try {
      const bundle = await downloadFolderBundleApi(activeRepoSlug, folderPath);
      await cacheFolderBundleOffline(bundle);
      setCachedSet(await getCachedPathSet(activeRepoSlug));
      showToast(`Cached ${bundle.notes.length} notes offline`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Download failed");
    } finally {
      setDownloadingPath(null);
    }
  };

  const handleRemoveFolder = async (folderPath: string) => {
    if (!activeRepoSlug) return;
    await removeFolderOffline(activeRepoSlug, folderPath);
    setCachedSet(await getCachedPathSet(activeRepoSlug));
    showToast("Removed folder from offline cache");
  };

  const q = filterQuery.trim().toLowerCase();
  const filteredTree = useMemo(() => {
    if (!q) return tree;
    const filterNodes = (nodes: TreeNode[]): TreeNode[] => {
      const out: TreeNode[] = [];
      for (const n of nodes) {
        if (n.nodeType === "FILE") {
          if (n.name.toLowerCase().includes(q) || n.path.toLowerCase().includes(q)) {
            out.push(n);
          }
        } else {
          const children = filterNodes(n.children || []);
          if (n.name.toLowerCase().includes(q) || children.length > 0) {
            out.push({
              ...n,
              children: children.length > 0 ? children : n.children,
            });
          }
        }
      }
      return out;
    };
    return filterNodes(tree);
  }, [q, tree]);

  return (
    <View style={{ flex: 1, backgroundColor: COLORS.canvas }}>
      <AppHeader title="Study Library" />

      <ScrollView contentContainerStyle={styles.scroll}>
        {/* Vault Switcher */}
        {repos.length > 0 && (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
            {repos.map((r) => {
              const active = r.slug === activeRepoSlug;
              return (
                <SpringPressable
                  key={r.id}
                  onPress={() => void loadRepo(r.slug)}
                  style={[
                    styles.vaultPill,
                    active && { backgroundColor: COLORS.primary, borderColor: COLORS.primary },
                  ]}
                >
                  <MaterialCommunityIcons
                    name="folder-key-outline"
                    size={15}
                    color={active ? COLORS.onPrimary : COLORS.textPrimary}
                  />
                  <Text
                    style={[
                      styles.vaultPillText,
                      active && { color: COLORS.onPrimary },
                    ]}
                  >
                    {r.name} ({r.accessibleNoteCount})
                  </Text>
                </SpringPressable>
              );
            })}
          </ScrollView>
        )}

        {/* Tree vs Bookmarks Toggle */}
        <View style={styles.segmentRow}>
          <SpringPressable
            onPress={() => setViewMode("tree")}
            style={[styles.segmentBtn, viewMode === "tree" && styles.segmentActive]}
          >
            <Text
              style={[
                styles.segmentText,
                viewMode === "tree" && styles.segmentTextActive,
              ]}
            >
              Vault Tree
            </Text>
          </SpringPressable>
          <SpringPressable
            onPress={() => setViewMode("bookmarks")}
            style={[styles.segmentBtn, viewMode === "bookmarks" && styles.segmentActive]}
          >
            <Text
              style={[
                styles.segmentText,
                viewMode === "bookmarks" && styles.segmentTextActive,
              ]}
            >
              Bookmarks ({bookmarks.length})
            </Text>
          </SpringPressable>
        </View>

        {viewMode === "tree" ? (
          <StaggerCard style={{ gap: 10 }}>
            <View style={styles.filterBox}>
              <MaterialCommunityIcons
                name="filter-variant"
                size={16}
                color={COLORS.textMuted}
              />
              <TextInput
                value={filterQuery}
                onChangeText={setFilterQuery}
                placeholder="Filter folders or notes..."
                placeholderTextColor={COLORS.textMuted}
                style={styles.filterInput}
              />
            </View>

            {loading ? (
              <ActivityIndicator color={COLORS.primary} style={{ marginVertical: 24 }} />
            ) : filteredTree.length === 0 ? (
              <Text style={styles.emptyText}>No matching notes found.</Text>
            ) : (
              filteredTree.map((node) => (
                <TreeBranchItem
                  key={node.path}
                  node={node}
                  repoSlug={activeRepoSlug}
                  cachedSet={cachedSet}
                  isOnline={isOnline}
                  downloadingPath={downloadingPath}
                  onDownloadFolder={(p) => void handleDownloadFolder(p)}
                  onRemoveFolder={(p) => void handleRemoveFolder(p)}
                  onOpenNote={(p) =>
                    router.push({
                      pathname: "/note",
                      params: { repoSlug: activeRepoSlug, path: p },
                    })
                  }
                  forceExpand={Boolean(q)}
                />
              ))
            )}
          </StaggerCard>
        ) : (
          <StaggerCard style={{ gap: 8 }}>
            {bookmarks.length === 0 ? (
              <Text style={styles.emptyText}>No bookmarked notes yet.</Text>
            ) : (
              bookmarks.map((bm) => (
                <SpringPressable
                  key={`${bm.repoSlug}:${bm.path}`}
                  onPress={() =>
                    router.push({
                      pathname: "/note",
                      params: { repoSlug: bm.repoSlug, path: bm.path },
                    })
                  }
                  style={styles.bookmarkRow}
                >
                  <MaterialCommunityIcons
                    name="bookmark"
                    size={16}
                    color={COLORS.primary}
                  />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.fileName} numberOfLines={1}>
                      {bm.title}
                    </Text>
                    <Text style={styles.bookmarkPath} numberOfLines={1}>
                      {bm.repoSlug} / {bm.path}
                    </Text>
                  </View>
                </SpringPressable>
              ))
            )}
          </StaggerCard>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  scroll: {
    padding: 16,
    paddingBottom: 32,
    gap: 12,
  },
  vaultPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.surfaceCard,
    borderWidth: 1,
    borderColor: COLORS.borderHairline,
  },
  vaultPillText: {
    fontFamily: FONTS.sansSemiBold,
    fontSize: 12,
    color: COLORS.textPrimary,
  },
  segmentRow: {
    flexDirection: "row",
    backgroundColor: COLORS.surfaceLow,
    borderRadius: RADII.md,
    padding: 5,
    gap: 8,
  },
  segmentBtn: {
    flex: 1,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: RADII.sm,
    alignItems: "center",
    justifyContent: "center",
  },
  segmentActive: {
    backgroundColor: COLORS.surfaceCard,
  },
  segmentText: {
    fontFamily: FONTS.sansSemiBold,
    fontSize: 12,
    color: COLORS.textSecondary,
  },
  segmentTextActive: {
    color: COLORS.primaryDeep,
  },
  filterBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: COLORS.surfaceLow,
    borderRadius: RADII.md,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  filterInput: {
    flex: 1,
    fontFamily: FONTS.sansRegular,
    fontSize: 13,
    color: COLORS.textPrimary,
  },
  folderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 9,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: COLORS.borderHairline,
  },
  folderLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    flex: 1,
    minWidth: 0,
  },
  folderName: {
    fontFamily: FONTS.sansSemiBold,
    fontSize: 13,
    color: COLORS.textPrimary,
    flexShrink: 1,
  },
  folderActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  statusIconBtn: {
    padding: 4,
  },
  countText: {
    fontFamily: FONTS.monoRegular,
    fontSize: 11,
    color: COLORS.textSecondary,
    minWidth: 20,
    textAlign: "right",
  },
  fileRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingVertical: 9,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: COLORS.borderHairline,
  },
  fileName: {
    fontFamily: FONTS.sansMedium,
    fontSize: 13,
    color: COLORS.textPrimary,
    flex: 1,
  },
  bookmarkRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: COLORS.borderHairline,
  },
  bookmarkPath: {
    fontFamily: FONTS.monoRegular,
    fontSize: 10,
    color: COLORS.textSecondary,
    marginTop: 2,
  },
  emptyText: {
    fontFamily: FONTS.sansRegular,
    fontSize: 13,
    color: COLORS.textSecondary,
    textAlign: "center",
    paddingVertical: 16,
  },
});

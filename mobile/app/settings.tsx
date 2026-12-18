import React, { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { Feather } from "@expo/vector-icons";
import { router } from "expo-router";
import { AppHeader } from "@/components/ui/AppHeader";
import { SpringPressable, StaggerCard } from "@/components/ui/MotionPrimitives";
import {
  fetchRepositoriesApi,
  fetchRepoTree,
  getStoredServerUrl,
  updateUserPreferencesApi,
} from "@/lib/api";
import {
  clearAllOfflineCache,
  flushOfflineSyncQueue,
  getOfflineStats,
} from "@/lib/offlineStore";
import { useApp } from "@/context/AppContext";
import { COLORS, FONTS, RADII, SHADOWS } from "@/theme/tokens";
import type { TreeNode } from "@/lib/types";

function collectFolderPaths(nodes: TreeNode[], acc: string[] = []): string[] {
  for (const n of nodes) {
    if (n.nodeType !== "FILE") {
      acc.push(n.path);
      if (n.children) collectFolderPaths(n.children, acc);
    }
  }
  return acc;
}

export default function SettingsScreen() {
  const {
    user,
    readerFontSize,
    setReaderFontSize,
    readerPaper,
    setReaderPaper,
    refreshUser,
    showToast,
    signOut,
  } = useApp();

  const [excluded, setExcluded] = useState<string[]>(user?.preferences?.excludedFolders || []);
  const [insightFolders, setInsightFolders] = useState<string[]>(
    user?.preferences?.insightFolders || []
  );
  const [newExcluded, setNewExcluded] = useState("");
  const [availableFolders, setAvailableFolders] = useState<string[]>([]);
  const [loadingFolders, setLoadingFolders] = useState(true);
  const [savingPrefs, setSavingPrefs] = useState(false);

  const [offlineStats, setOfflineStats] = useState({
    notesCount: 0,
    quizPoolsCount: 0,
    queuedCount: 0,
  });
  const [serverUrl, setServerUrl] = useState("");
  const [busyOffline, setBusyOffline] = useState(false);

  const loadData = useCallback(async () => {
    try {
      const [stats, url, reposRes] = await Promise.all([
        getOfflineStats(),
        getStoredServerUrl(),
        fetchRepositoriesApi().catch(() => ({ repositories: [] })),
      ]);
      setOfflineStats(stats);
      setServerUrl(url);

      const folderSet = new Set<string>();
      for (const r of reposRes.repositories) {
        const treeRes = await fetchRepoTree(r.slug).catch(() => ({ tree: [] as TreeNode[] }));
        collectFolderPaths(treeRes.tree).forEach((p) => folderSet.add(p));
      }
      setAvailableFolders(Array.from(folderSet).sort());
    } finally {
      setLoadingFolders(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const saveExcluded = async (nextList: string[]) => {
    setExcluded(nextList);
    setSavingPrefs(true);
    try {
      await updateUserPreferencesApi({ excludedFolders: nextList });
      await refreshUser();
      showToast("Excluded folders updated");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to save");
    } finally {
      setSavingPrefs(false);
    }
  };

  const toggleInsightFolder = async (folderPath: string) => {
    const exists = insightFolders.includes(folderPath);
    const next = exists
      ? insightFolders.filter((f) => f !== folderPath)
      : [...insightFolders, folderPath];
    setInsightFolders(next);
    setSavingPrefs(true);
    try {
      await updateUserPreferencesApi({ insightFolders: next });
      await refreshUser();
      showToast("Insights scope saved");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to save");
    } finally {
      setSavingPrefs(false);
    }
  };

  const handleSyncQueueNow = async () => {
    setBusyOffline(true);
    try {
      const res = await flushOfflineSyncQueue();
      setOfflineStats(await getOfflineStats());
      showToast(
        res.syncedCount > 0
          ? `Synced ${res.syncedCount} offline items`
          : "Offline queue is already empty"
      );
    } catch {
      showToast("Sync failed — check connection");
    } finally {
      setBusyOffline(false);
    }
  };

  const handleClearCache = () => {
    Alert.alert(
      "Clear Offline Cache?",
      "This removes downloaded notes, inline images, and offline quiz pools from your device.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Clear All",
          style: "destructive",
          onPress: async () => {
            await clearAllOfflineCache();
            setOfflineStats(await getOfflineStats());
            showToast("Offline cache cleared");
          },
        },
      ]
    );
  };

  return (
    <View style={styles.root}>
      <AppHeader title="Settings" backHref="/" />
      <ScrollView contentContainerStyle={styles.scrollContent}>
        {/* Reader Preferences */}
        <StaggerCard index={0} style={styles.card}>
          <Text style={styles.cardTitle}>Reader Preferences</Text>
          <View style={styles.rowBetween}>
            <Text style={styles.label}>Default Font Size ({readerFontSize}px)</Text>
            <View style={styles.inlineBtns}>
              <Pressable
                style={styles.pillBtn}
                onPress={() => setReaderFontSize(-1)}
              >
                <Text style={styles.pillBtnText}>A-</Text>
              </Pressable>
              <Pressable
                style={styles.pillBtn}
                onPress={() => setReaderFontSize(1)}
              >
                <Text style={styles.pillBtnText}>A+</Text>
              </Pressable>
            </View>
          </View>
          <View style={[styles.rowBetween, { marginTop: 12 }]}>
            <Text style={styles.label}>Paper Mode</Text>
            <View style={styles.inlineBtns}>
              {(["vellum", "sepia", "dark"] as const).map((mode) => (
                <Pressable
                  key={mode}
                  style={[styles.pillBtn, readerPaper === mode && styles.pillBtnActive]}
                  onPress={() => setReaderPaper(mode)}
                >
                  <Text
                    style={[
                      styles.pillBtnText,
                      readerPaper === mode && { color: COLORS.onPrimary },
                    ]}
                  >
                    {mode}
                  </Text>
                </Pressable>
              ))}
            </View>
          </View>
        </StaggerCard>

        {/* Excluded Folders */}
        <StaggerCard index={1} style={styles.card}>
          <Text style={styles.cardTitle}>Excluded Folders</Text>
          <Text style={styles.cardSub}>
            Hide template or asset folders from navigation and search scope.
          </Text>
          <View style={styles.inputRow}>
            <TextInput
              style={styles.input}
              placeholder="e.g. assets or templates"
              placeholderTextColor={COLORS.textMuted}
              value={newExcluded}
              onChangeText={setNewExcluded}
              autoCapitalize="none"
            />
            <SpringPressable
              style={styles.addBtn}
              disabled={!newExcluded.trim() || savingPrefs}
              onPress={() => {
                const v = newExcluded.trim();
                if (!v || excluded.includes(v)) return;
                setNewExcluded("");
                void saveExcluded([...excluded, v]);
              }}
            >
              <Text style={styles.addBtnText}>Add</Text>
            </SpringPressable>
          </View>
          <View style={styles.chipsWrap}>
            {excluded.length === 0 ? (
              <Text style={styles.emptySmall}>No excluded folders set.</Text>
            ) : (
              excluded.map((folder) => (
                <View key={folder} style={styles.chip}>
                  <Text style={styles.chipText}>{folder}</Text>
                  <Pressable
                    onPress={() => void saveExcluded(excluded.filter((x) => x !== folder))}
                  >
                    <Feather name="x" size={14} color={COLORS.primary} />
                  </Pressable>
                </View>
              ))
            )}
          </View>
        </StaggerCard>

        {/* Study Insights Scope */}
        <StaggerCard index={2} style={styles.card}>
          <Text style={styles.cardTitle}>Study Insights Scope</Text>
          <Text style={styles.cardSub}>
            Choose which folders power your Study Insights Verdict & Focus Areas ({insightFolders.length} selected).
          </Text>
          {loadingFolders ? (
            <ActivityIndicator color={COLORS.primary} style={{ marginTop: 12 }} />
          ) : (
            <View style={styles.chipsWrap}>
              {availableFolders.slice(0, 30).map((fp) => {
                const selected = insightFolders.includes(fp);
                return (
                  <Pressable
                    key={fp}
                    onPress={() => void toggleInsightFolder(fp)}
                    style={[styles.chip, selected && styles.chipActive]}
                  >
                    <Feather
                      name={selected ? "check-square" : "square"}
                      size={13}
                      color={selected ? COLORS.onSecondary : COLORS.textMuted}
                    />
                    <Text
                      style={[styles.chipText, selected && { color: COLORS.onSecondary }]}
                      numberOfLines={1}
                    >
                      {fp}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          )}
        </StaggerCard>

        {/* Offline Storage & Sync Queue */}
        <StaggerCard index={3} style={styles.card}>
          <Text style={styles.cardTitle}>Offline Storage & Sync Queue</Text>
          <View style={styles.statsRow}>
            <View style={styles.statBox}>
              <Text style={styles.statNum}>{offlineStats.notesCount}</Text>
              <Text style={styles.statLbl}>Cached Notes</Text>
            </View>
            <View style={styles.statBox}>
              <Text style={styles.statNum}>{offlineStats.quizPoolsCount}</Text>
              <Text style={styles.statLbl}>Quiz Pools</Text>
            </View>
            <View style={styles.statBox}>
              <Text style={[styles.statNum, offlineStats.queuedCount > 0 && { color: COLORS.primary }]}>
                {offlineStats.queuedCount}
              </Text>
              <Text style={styles.statLbl}>Pending Sync</Text>
            </View>
          </View>
          <View style={styles.offlineActions}>
            <SpringPressable
              style={[styles.actionBtn, { backgroundColor: COLORS.secondary }]}
              onPress={() => void handleSyncQueueNow()}
              disabled={busyOffline}
            >
              <Feather name="refresh-cw" size={14} color={COLORS.onSecondary} />
              <Text style={styles.actionBtnText}>Sync Queue Now</Text>
            </SpringPressable>
            <SpringPressable
              style={[styles.actionBtn, { backgroundColor: COLORS.error }]}
              onPress={handleClearCache}
              disabled={busyOffline}
            >
              <Feather name="trash-2" size={14} color={COLORS.onPrimary} />
              <Text style={styles.actionBtnText}>Clear Cache</Text>
            </SpringPressable>
          </View>
        </StaggerCard>

        {/* Connection & Account */}
        <StaggerCard index={4} style={styles.card}>
          <Text style={styles.cardTitle}>Account & Server</Text>
          <Text style={styles.cardSub}>
            Signed in as {user?.name} ({user?.email}) · Server: {serverUrl}
          </Text>
          <SpringPressable
            style={styles.signOutBtn}
            onPress={async () => {
              await signOut();
              router.replace("/login");
            }}
          >
            <Feather name="log-out" size={15} color={COLORS.error} />
            <Text style={styles.signOutText}>Sign Out</Text>
          </SpringPressable>
        </StaggerCard>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.canvas },
  scrollContent: { padding: 16, gap: 14, paddingBottom: 40 },
  card: {
    backgroundColor: COLORS.surfaceCard,
    borderRadius: RADII.lg,
    borderWidth: 1,
    borderColor: COLORS.borderHairline,
    padding: 15,
    ...SHADOWS.subtle,
  },
  cardTitle: { fontFamily: FONTS.serifBold, fontSize: 17, color: COLORS.textPrimary },
  cardSub: { fontFamily: FONTS.sansRegular, fontSize: 12, color: COLORS.textMuted, marginTop: 3, lineHeight: 18 },
  rowBetween: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 10 },
  label: { fontFamily: FONTS.sansMedium, fontSize: 13, color: COLORS.textPrimary },
  inlineBtns: { flexDirection: "row", gap: 6 },
  pillBtn: {
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: RADII.sm,
    backgroundColor: COLORS.surfaceLow,
    borderWidth: 1,
    borderColor: COLORS.borderHairline,
  },
  pillBtnActive: { backgroundColor: COLORS.primary, borderColor: COLORS.primary },
  pillBtnText: { fontFamily: FONTS.sansSemiBold, fontSize: 12, color: COLORS.textPrimary, textTransform: "capitalize" },
  inputRow: { flexDirection: "row", gap: 8, marginTop: 10 },
  input: {
    flex: 1,
    backgroundColor: COLORS.surfaceLow,
    borderRadius: RADII.md,
    borderWidth: 1,
    borderColor: COLORS.borderHairline,
    paddingHorizontal: 12,
    paddingVertical: 8,
    fontFamily: FONTS.sansRegular,
    fontSize: 13,
    color: COLORS.textPrimary,
  },
  addBtn: {
    backgroundColor: COLORS.primary,
    borderRadius: RADII.md,
    paddingHorizontal: 14,
    justifyContent: "center",
  },
  addBtnText: { fontFamily: FONTS.sansSemiBold, fontSize: 13, color: COLORS.onPrimary },
  chipsWrap: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 10 },
  chip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.surfaceLow,
    borderWidth: 1,
    borderColor: COLORS.borderHairline,
  },
  chipActive: { backgroundColor: COLORS.secondary, borderColor: COLORS.secondary },
  chipText: { fontFamily: FONTS.sansMedium, fontSize: 12, color: COLORS.textPrimary, maxWidth: 220 },
  emptySmall: { fontFamily: FONTS.sansRegular, fontSize: 12, color: COLORS.textMuted },
  statsRow: { flexDirection: "row", gap: 8, marginTop: 12 },
  statBox: {
    flex: 1,
    backgroundColor: COLORS.surfaceLow,
    borderRadius: RADII.md,
    padding: 10,
    alignItems: "center",
  },
  statNum: { fontFamily: FONTS.serifBold, fontSize: 18, color: COLORS.textPrimary },
  statLbl: { fontFamily: FONTS.sansRegular, fontSize: 11, color: COLORS.textMuted },
  offlineActions: { flexDirection: "row", gap: 12, marginTop: 14 },
  actionBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: RADII.md,
  },
  actionBtnText: { fontFamily: FONTS.sansSemiBold, fontSize: 13, color: COLORS.onPrimary },
  signOutBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    marginTop: 12,
    paddingVertical: 11,
    borderRadius: RADII.md,
    borderWidth: 1,
    borderColor: COLORS.error,
  },
  signOutText: { fontFamily: FONTS.sansSemiBold, fontSize: 14, color: COLORS.error },
});

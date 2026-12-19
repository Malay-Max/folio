import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { Feather } from "@expo/vector-icons";
import { AppHeader } from "@/components/ui/AppHeader";
import { PipMascot } from "@/components/mascot/PipMascot";
import {
  LivePulseDot,
  SpringPressable,
  StaggerCard,
} from "@/components/ui/MotionPrimitives";
import {
  addFlashcardMappingApi,
  fetchFlashcardMappingsApi,
  fetchStudyDashboardApi,
  getStoredServerUrl,
  removeFlashcardMappingApi,
} from "@/lib/api";
import { useApp } from "@/context/AppContext";
import { COLORS, FONTS, RADII, SHADOWS } from "@/theme/tokens";
import type { StudyDashboardResponse } from "@/lib/types";

type TimeRange = "day" | "week" | "month" | "all";

function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m`;
  return `${s}s`;
}

export default function KindleStudioScreen() {
  const { user, showToast } = useApp();
  const [dashboard, setDashboard] = useState<StudyDashboardResponse | null>(null);
  const [mappingsData, setMappingsData] =
    useState<Awaited<ReturnType<typeof fetchFlashcardMappingsApi>> | null>(null);
  const [serverUrl, setServerUrl] = useState("");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const [selectedGoalId, setSelectedGoalId] = useState<string | null>(null);
  const [range, setRange] = useState<TimeRange>("week");
  const [periodOffset, setPeriodOffset] = useState(0);
  const [expandedSubjects, setExpandedSubjects] = useState<Record<string, boolean>>({});
  const [folderPickerVisible, setFolderPickerVisible] = useState(false);
  const [busyAction, setBusyAction] = useState(false);

  const loadAll = useCallback(async () => {
    try {
      const [studyRes, mapRes, url] = await Promise.all([
        fetchStudyDashboardApi(),
        fetchFlashcardMappingsApi().catch(() => null),
        getStoredServerUrl(),
      ]);
      setDashboard(studyRes);
      if (mapRes) setMappingsData(mapRes);
      setServerUrl(url);
      if (studyRes.goals.length > 0) {
        setSelectedGoalId((prev) =>
          prev && studyRes.goals.some((g) => g.id === prev) ? prev : studyRes.goals[0].id
        );
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to load Kindle Studio");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [showToast]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const selectedGoal = useMemo(
    () => dashboard?.goals.find((g) => g.id === selectedGoalId) || dashboard?.goals[0] || null,
    [dashboard, selectedGoalId]
  );

  const periodWindow = useMemo(() => {
    const now = new Date();
    const toIso = (d: Date) => d.toISOString().slice(0, 10);
    if (range === "day") {
      const target = new Date(now.getTime() + periodOffset * 86400 * 1000);
      const iso = toIso(target);
      return {
        startDate: iso,
        endDate: iso,
        label:
          periodOffset === 0
            ? "Today"
            : periodOffset === -1
              ? "Yesterday"
              : target.toLocaleDateString(undefined, { month: "short", day: "numeric" }),
      };
    }
    if (range === "week") {
      const end = new Date(now.getTime() + periodOffset * 7 * 86400 * 1000);
      const start = new Date(end.getTime() - 6 * 86400 * 1000);
      return {
        startDate: toIso(start),
        endDate: toIso(end),
        label: `${start.toLocaleDateString(undefined, { month: "short", day: "numeric" })} – ${end.toLocaleDateString(undefined, { month: "short", day: "numeric" })}`,
      };
    }
    if (range === "month") {
      const targetMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + periodOffset, 1));
      const nextMonth = new Date(Date.UTC(targetMonth.getUTCFullYear(), targetMonth.getUTCMonth() + 1, 0));
      return {
        startDate: toIso(targetMonth),
        endDate: toIso(nextMonth),
        label: targetMonth.toLocaleDateString(undefined, { month: "long", year: "numeric", timeZone: "UTC" }),
      };
    }
    return { startDate: "1970-01-01", endDate: toIso(now), label: "All Time" };
  }, [periodOffset, range]);

  const goalSessions = useMemo(() => {
    if (!dashboard || !selectedGoal) return [];
    return dashboard.recentSessions.filter((s) => {
      if (s.goalId !== selectedGoal.id) return false;
      return s.date >= periodWindow.startDate && s.date <= periodWindow.endDate;
    });
  }, [dashboard, periodWindow, selectedGoal]);

  const rangeTotalSeconds = useMemo(
    () => goalSessions.reduce((acc, s) => acc + s.durationSeconds, 0),
    [goalSessions]
  );

  const chartBuckets = useMemo(() => {
    if (range === "day") {
      const blocks = Array.from({ length: 6 }, (_, idx) => ({
        label: `${idx * 4}h`,
        seconds: 0,
      }));
      for (const s of goalSessions) {
        const b = Math.min(5, Math.floor(s.startHour / 4));
        blocks[b].seconds += s.durationSeconds;
      }
      return blocks;
    }
    const byDate = new Map<string, number>();
    for (const s of goalSessions) {
      byDate.set(s.date, (byDate.get(s.date) || 0) + s.durationSeconds);
    }
    if (range === "all") {
      const entries = Array.from(byDate.entries()).sort((a, b) => a[0].localeCompare(b[0]));
      return entries.slice(-10).map(([d, sec]) => ({
        label: d.slice(5),
        seconds: sec,
      }));
    }
    if (range === "week") {
      const pts: Array<{ label: string; seconds: number }> = [];
      const startMs = new Date(`${periodWindow.startDate}T00:00:00Z`).getTime();
      for (let i = 0; i < 7; i++) {
        const dt = new Date(startMs + i * 86400 * 1000).toISOString().slice(0, 10);
        pts.push({ label: String(parseInt(dt.slice(8), 10)), seconds: byDate.get(dt) || 0 });
      }
      return pts;
    }
    // Month: show clean day numbers with sparse ticks (every 5th day) so labels never truncate
    const startMs = new Date(`${periodWindow.startDate}T00:00:00Z`).getTime();
    const endMs = new Date(`${periodWindow.endDate}T00:00:00Z`).getTime();
    const totalDays = Math.round((endMs - startMs) / 86400000) + 1;
    const pts: Array<{ label: string; seconds: number }> = [];
    for (let i = 0; i < totalDays; i++) {
      const dt = new Date(startMs + i * 86400 * 1000).toISOString().slice(0, 10);
      const dayNum = i + 1;
      pts.push({
        label: dayNum === 1 || dayNum % 5 === 0 || dayNum === totalDays ? String(dayNum) : "",
        seconds: byDate.get(dt) || 0,
      });
    }
    return pts;
  }, [goalSessions, periodWindow, range]);

  const maxBucket = useMemo(
    () => Math.max(60, ...chartBuckets.map((b) => b.seconds)),
    [chartBuckets]
  );

  const goalMappings = useMemo(() => {
    if (!mappingsData || !selectedGoal) return [];
    return mappingsData.mappings.filter((m) => m.goalId === selectedGoal.id);
  }, [mappingsData, selectedGoal]);

  const goalFlashPreview = useMemo(() => {
    if (!mappingsData?.payload || !selectedGoal) return null;
    return mappingsData.payload.goals.find((g) => g.goal_id === selectedGoal.id) || null;
  }, [mappingsData, selectedGoal]);

  const shareToken = async () => {
    if (!user?.studySyncToken) return;
    await Share.share({
      message: `Kindle Sync Server: ${serverUrl}\nToken: ${user.studySyncToken}`,
    });
  };

  const handleAddMapping = async (folder: {
    repositoryId: string;
    folderPath: string;
  }) => {
    if (!selectedGoal) return;
    setBusyAction(true);
    try {
      await addFlashcardMappingApi({
        goalId: selectedGoal.id,
        repositoryId: folder.repositoryId,
        folderPath: folder.folderPath,
      });
      setFolderPickerVisible(false);
      await loadAll();
      showToast("Folder mapped to Kindle Goal");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to map folder");
    } finally {
      setBusyAction(false);
    }
  };

  const handleRemoveMapping = async (id: string) => {
    setBusyAction(true);
    try {
      await removeFlashcardMappingApi(id);
      await loadAll();
      showToast("Mapping removed");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to remove mapping");
    } finally {
      setBusyAction(false);
    }
  };

  if (!user?.studySyncEnabled) {
    return (
      <View style={styles.root}>
        <AppHeader title="Kindle Studio" backHref="/" />
        <View style={styles.centerBox}>
          <PipMascot pose="kindleCap" size={88} />
          <Text style={styles.emptyTitle}>Kindle Study Sync Not Enabled</Text>
          <Text style={styles.emptySub}>
            Ask an administrator to enable Kindle Study Sync for your account to unlock goal analytics and e-ink flashcard sync.
          </Text>
        </View>
      </View>
    );
  }

  return (
    <View style={styles.root}>
      <AppHeader title="Kindle Studio" backHref="/" />
      {loading ? (
        <View style={styles.centerBox}>
          <ActivityIndicator size="large" color={COLORS.primary} />
        </View>
      ) : (
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => {
                setRefreshing(true);
                void loadAll();
              }}
              tintColor={COLORS.primary}
            />
          }
        >
          {/* Hero Card */}
          <StaggerCard index={0} style={styles.heroCard}>
            <View style={styles.heroRow}>
              <PipMascot pose="kindleCap" size={76} />
              <View style={{ flex: 1 }}>
                <View style={styles.heroBadgeRow}>
                  <Text style={styles.heroTitle}>Kindle Study Studio</Text>
                  {dashboard?.activeTimer?.running ? (
                    <View style={styles.liveChip}>
                      <LivePulseDot color={COLORS.secondary} />
                      <Text style={styles.liveText}>
                        {dashboard.activeTimer.paused ? "PAUSED" : "LIVE"}
                      </Text>
                    </View>
                  ) : null}
                </View>
                <Text style={styles.heroSub}>
                  {dashboard?.lastSyncedAt
                    ? `Last synced ${new Date(dashboard.lastSyncedAt).toLocaleString()}`
                    : "Waiting for first sync from your Kindle Lua plugin."}
                </Text>
                {dashboard?.deviceTelemetry ? (
                  <View style={styles.telemetryRow}>
                    <Feather name="battery-charging" size={12} color={COLORS.secondary} />
                    <Text style={styles.telemetryText}>
                      Battery {dashboard.deviceTelemetry.batteryPercent ?? "—"}% ·{" "}
                      {dashboard.deviceTelemetry.pluginVersion || "StudyTracker"}
                    </Text>
                  </View>
                ) : null}
              </View>
            </View>

            {user.studySyncToken ? (
              <View style={styles.tokenBox}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.tokenLabel}>Bearer Sync Token ({serverUrl})</Text>
                  <Text style={styles.tokenValue} selectable numberOfLines={1}>
                    {user.studySyncToken}
                  </Text>
                </View>
                <SpringPressable style={styles.tokenCopyBtn} onPress={shareToken}>
                  <Feather name="share-2" size={14} color={COLORS.textPrimary} />
                  <Text style={styles.tokenCopyText}>Share</Text>
                </SpringPressable>
              </View>
            ) : null}
          </StaggerCard>

          {/* Goal Tabs */}
          {dashboard && dashboard.goals.length > 0 ? (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.goalTabsRow}
            >
              {dashboard.goals.map((g) => {
                const active = selectedGoal?.id === g.id;
                return (
                  <SpringPressable
                    key={g.id}
                    style={[styles.goalChip, active && styles.goalChipActive]}
                    onPress={() => setSelectedGoalId(g.id)}
                  >
                    <Text style={[styles.goalChipText, active && styles.goalChipTextActive]}>
                      {g.name}
                    </Text>
                  </SpringPressable>
                );
              })}
            </ScrollView>
          ) : null}

          {selectedGoal ? (
            <>
              {/* Selected Goal KPIs */}
              <StaggerCard index={1} style={styles.kpiGrid}>
                <View style={styles.kpiBox}>
                  <Text style={styles.kpiVal}>{formatDuration(selectedGoal.todaySeconds)}</Text>
                  <Text style={styles.kpiLbl}>Today</Text>
                </View>
                <View style={styles.kpiBox}>
                  <Text style={styles.kpiVal}>{formatDuration(selectedGoal.studySeconds)}</Text>
                  <Text style={styles.kpiLbl}>All-Time</Text>
                </View>
                <View style={styles.kpiBox}>
                  <Text style={styles.kpiVal}>{selectedGoal.summary.currentStreakDays}d</Text>
                  <Text style={styles.kpiLbl}>Streak</Text>
                </View>
                <View style={styles.kpiBox}>
                  <Text style={styles.kpiVal}>
                    {selectedGoal.completedUnits}/{selectedGoal.totalUnits}
                  </Text>
                  <Text style={styles.kpiLbl}>
                    {selectedGoal.summary.daysLeft !== null
                      ? `${selectedGoal.summary.daysLeft}d left`
                      : "Units Done"}
                  </Text>
                </View>
              </StaggerCard>

              {/* Historic Study Chart */}
              <StaggerCard index={2} style={styles.sectionCard}>
                <View style={styles.sectionHeader}>
                  <Text style={styles.sectionTitle}>Historic Study Time</Text>
                  <Text style={styles.rangeTotalText}>{formatDuration(rangeTotalSeconds)}</Text>
                </View>
                <View style={styles.rangeTabs}>
                  {(["day", "week", "month", "all"] as const).map((r) => (
                    <Pressable
                      key={r}
                      onPress={() => {
                        setRange(r);
                        setPeriodOffset(0);
                      }}
                      style={[styles.rangeBtn, range === r && styles.rangeBtnActive]}
                    >
                      <Text style={[styles.rangeText, range === r && styles.rangeTextActive]}>
                        {r.toUpperCase()}
                      </Text>
                    </Pressable>
                  ))}
                </View>

                {range !== "all" && (
                  <View style={styles.periodNavRow}>
                    <Pressable
                      onPress={() => setPeriodOffset((p) => p - 1)}
                      style={styles.periodNavBtn}
                    >
                      <Feather name="chevron-left" size={16} color={COLORS.textPrimary} />
                    </Pressable>
                    <Text style={styles.periodNavLabel}>{periodWindow.label}</Text>
                    <Pressable
                      onPress={() => setPeriodOffset((p) => Math.min(0, p + 1))}
                      disabled={periodOffset >= 0}
                      style={[styles.periodNavBtn, periodOffset >= 0 && { opacity: 0.35 }]}
                    >
                      <Feather name="chevron-right" size={16} color={COLORS.textPrimary} />
                    </Pressable>
                  </View>
                )}

                <View style={styles.barChartRow}>
                  {chartBuckets.map((b, idx) => {
                    const heightPct = Math.max(6, Math.round((b.seconds / maxBucket) * 100));
                    const hitTarget =
                      selectedGoal.dailyTargetMinutes &&
                      b.seconds >= selectedGoal.dailyTargetMinutes * 60 &&
                      range !== "day";
                    return (
                      <View key={`${b.label}-${idx}`} style={styles.barCol}>
                        <View style={styles.barTrack}>
                          <View
                            style={[
                              styles.barFill,
                              {
                                height: `${heightPct}%`,
                                backgroundColor: hitTarget
                                  ? COLORS.secondary
                                  : b.seconds > 0
                                  ? COLORS.primary
                                  : COLORS.borderHairline,
                              },
                            ]}
                          />
                        </View>
                        <Text style={styles.barLabel} numberOfLines={1}>
                          {b.label}
                        </Text>
                      </View>
                    );
                  })}
                </View>
              </StaggerCard>

              {/* Kindle Flashcards Mapping */}
              <StaggerCard index={3} style={styles.sectionCard}>
                <View style={styles.sectionHeader}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.sectionTitle}>E-Ink Flashcards Sync</Text>
                    <Text style={styles.sectionSub}>
                      {goalFlashPreview
                        ? `${goalFlashPreview.card_count} cards across ${goalFlashPreview.note_count} notes queued`
                        : "Map Folio folders to push flashcards to this Kindle Goal."}
                    </Text>
                  </View>
                  <SpringPressable
                    style={styles.addMapBtn}
                    onPress={() => setFolderPickerVisible(true)}
                  >
                    <Feather name="plus" size={14} color={COLORS.onPrimary} />
                    <Text style={styles.addMapText}>Map Folder</Text>
                  </SpringPressable>
                </View>

                {goalMappings.length === 0 ? (
                  <Text style={styles.emptySmall}>No folders mapped to {selectedGoal.name} yet.</Text>
                ) : (
                  goalMappings.map((m) => (
                    <View key={m.id} style={styles.mappingChipRow}>
                      <Feather name="folder" size={14} color={COLORS.secondary} />
                      <Text style={styles.mappingPath} numberOfLines={1}>
                        {m.repoSlug}: {m.folderPath}
                      </Text>
                      <Pressable
                        onPress={() => void handleRemoveMapping(m.id)}
                        disabled={busyAction}
                        hitSlop={8}
                      >
                        <Feather name="x-circle" size={16} color={COLORS.error} />
                      </Pressable>
                    </View>
                  ))
                )}
              </StaggerCard>

              {/* Subjects & Collapsible Units */}
              <StaggerCard index={4} style={styles.sectionCard}>
                <Text style={[styles.sectionTitle, { marginBottom: 10 }]}>
                  Kindle Subjects & Units
                </Text>
                {selectedGoal.subjects.map((sub) => {
                  const open = Boolean(expandedSubjects[sub.id]);
                  return (
                    <View key={sub.id} style={styles.subjectBlock}>
                      <Pressable
                        style={styles.subjectHeader}
                        onPress={() =>
                          setExpandedSubjects((p) => ({ ...p, [sub.id]: !p[sub.id] }))
                        }
                      >
                        <Feather
                          name={open ? "chevron-down" : "chevron-right"}
                          size={16}
                          color={COLORS.primary}
                        />
                        <View style={{ flex: 1 }}>
                          <Text style={styles.subjectName}>{sub.name}</Text>
                          <Text style={styles.subjectMeta}>
                            {sub.completedUnits}/{sub.totalUnits} units ·{" "}
                            {formatDuration(sub.studySeconds)}
                          </Text>
                        </View>
                      </Pressable>
                      {open
                        ? sub.units.map((u) => (
                            <View key={u.id} style={styles.unitRow}>
                              <Feather
                                name={u.completed ? "check-circle" : "circle"}
                                size={14}
                                color={u.completed ? COLORS.secondary : COLORS.textMuted}
                              />
                              <Text
                                style={[
                                  styles.unitName,
                                  u.completed && { color: COLORS.secondary },
                                ]}
                                numberOfLines={1}
                              >
                                {u.name}
                              </Text>
                              <Text style={styles.unitTime}>
                                {formatDuration(u.studySeconds)}
                              </Text>
                            </View>
                          ))
                        : null}
                    </View>
                  );
                })}
              </StaggerCard>

              {/* Goal-scoped Session History */}
              <StaggerCard index={5} style={styles.sectionCard}>
                <Text style={[styles.sectionTitle, { marginBottom: 10 }]}>
                  Sessions ({range.toUpperCase()})
                </Text>
                {goalSessions.length === 0 ? (
                  <Text style={styles.emptySmall}>No sessions in this range.</Text>
                ) : (
                  goalSessions.slice(0, 15).map((s) => (
                    <View key={s.id} style={styles.sessionRow}>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.sessionSubject} numberOfLines={1}>
                          {s.subjectName}
                          {s.unitName ? ` · ${s.unitName}` : ""}
                        </Text>
                        <Text style={styles.sessionMeta}>
                          {s.date} · {s.startTime}–{s.endTime}
                          {s.activityType ? ` · ${s.activityType}` : ""}
                        </Text>
                      </View>
                      <Text style={styles.sessionDur}>{formatDuration(s.durationSeconds)}</Text>
                    </View>
                  ))
                )}
              </StaggerCard>
            </>
          ) : (
            <View style={styles.centerBox}>
              <Text style={styles.emptyTitle}>No Study Goals Synced Yet</Text>
              <Text style={styles.emptySub}>
                Sync once from your Kindle StudyTracker plugin to view goals, heatmaps, and units here.
              </Text>
            </View>
          )}
        </ScrollView>
      )}

      {/* Map Folder Modal */}
      <Modal
        visible={folderPickerVisible}
        transparent
        animationType="slide"
        onRequestClose={() => setFolderPickerVisible(false)}
      >
        <Pressable style={styles.modalBackdrop} onPress={() => setFolderPickerVisible(false)}>
          <Pressable style={styles.modalSheet} onPress={() => {}}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Select Permitted Folder</Text>
              <Pressable onPress={() => setFolderPickerVisible(false)}>
                <Feather name="x" size={20} color={COLORS.textMuted} />
              </Pressable>
            </View>
            <ScrollView style={{ maxHeight: 360 }}>
              {(mappingsData?.permittedFolders || []).map((f) => (
                <SpringPressable
                  key={`${f.repositoryId}:${f.folderPath}`}
                  style={styles.folderPickRow}
                  onPress={() => void handleAddMapping(f)}
                  disabled={busyAction}
                >
                  <Feather name="folder" size={16} color={COLORS.primary} />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.folderPickName} numberOfLines={1}>
                      {f.folderPath}
                    </Text>
                    <Text style={styles.folderPickMeta}>
                      {f.repoName} · {f.noteCount} notes
                    </Text>
                  </View>
                  <Feather name="plus-circle" size={18} color={COLORS.secondary} />
                </SpringPressable>
              ))}
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.canvas },
  scrollContent: { padding: 16, gap: 14, paddingBottom: 40 },
  centerBox: { flex: 1, alignItems: "center", justifyContent: "center", padding: 28, gap: 10 },
  emptyTitle: { fontFamily: FONTS.serifBold, fontSize: 19, color: COLORS.textPrimary, textAlign: "center" },
  emptySub: { fontFamily: FONTS.sansRegular, fontSize: 13, color: COLORS.textMuted, textAlign: "center", lineHeight: 20 },
  heroCard: {
    backgroundColor: COLORS.surfaceCard,
    borderRadius: RADII.xl,
    borderWidth: 1,
    borderColor: COLORS.borderHairline,
    padding: 16,
    gap: 12,
    ...SHADOWS.subtle,
  },
  heroRow: { flexDirection: "row", alignItems: "center", gap: 12 },
  heroBadgeRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  heroTitle: { fontFamily: FONTS.serifBold, fontSize: 19, color: COLORS.textPrimary },
  heroSub: { fontFamily: FONTS.sansRegular, fontSize: 12, color: COLORS.textMuted, marginTop: 2 },
  liveChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.secondarySoft,
  },
  liveText: { fontFamily: FONTS.sansSemiBold, fontSize: 10, color: COLORS.secondary },
  telemetryRow: { flexDirection: "row", alignItems: "center", gap: 5, marginTop: 6 },
  telemetryText: { fontFamily: FONTS.sansMedium, fontSize: 11, color: COLORS.secondary },
  tokenBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    backgroundColor: COLORS.surfaceLow,
    borderRadius: RADII.md,
    borderWidth: 1,
    borderColor: COLORS.borderHairline,
    padding: 10,
  },
  tokenLabel: { fontFamily: FONTS.sansMedium, fontSize: 10, color: COLORS.textMuted },
  tokenValue: { fontFamily: FONTS.monoRegular, fontSize: 12, color: COLORS.textPrimary, marginTop: 2 },
  tokenCopyBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: RADII.sm,
    backgroundColor: COLORS.surfaceCard,
    borderWidth: 1,
    borderColor: COLORS.borderHairline,
  },
  tokenCopyText: { fontFamily: FONTS.sansSemiBold, fontSize: 12, color: COLORS.textPrimary },
  goalTabsRow: { gap: 8, paddingVertical: 2 },
  goalChip: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.surfaceLow,
    borderWidth: 1,
    borderColor: COLORS.borderHairline,
  },
  goalChipActive: { backgroundColor: COLORS.primary, borderColor: COLORS.primary },
  goalChipText: { fontFamily: FONTS.sansMedium, fontSize: 13, color: COLORS.textPrimary },
  goalChipTextActive: { color: COLORS.onPrimary },
  kpiGrid: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  kpiBox: {
    width: "48.5%",
    backgroundColor: COLORS.surfaceCard,
    borderRadius: RADII.lg,
    borderWidth: 1,
    borderColor: COLORS.borderHairline,
    padding: 12,
  },
  kpiVal: { fontFamily: FONTS.serifBold, fontSize: 20, color: COLORS.textPrimary },
  kpiLbl: { fontFamily: FONTS.sansRegular, fontSize: 11, color: COLORS.textMuted, marginTop: 2 },
  sectionCard: {
    backgroundColor: COLORS.surfaceCard,
    borderRadius: RADII.lg,
    borderWidth: 1,
    borderColor: COLORS.borderHairline,
    padding: 14,
    ...SHADOWS.subtle,
  },
  sectionHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  sectionTitle: { fontFamily: FONTS.serifBold, fontSize: 16, color: COLORS.textPrimary },
  sectionSub: { fontFamily: FONTS.sansRegular, fontSize: 11, color: COLORS.textMuted, marginTop: 2 },
  rangeTotalText: { fontFamily: FONTS.sansBold, fontSize: 14, color: COLORS.primary },
  rangeTabs: { flexDirection: "row", gap: 6, marginTop: 10, marginBottom: 10 },
  periodNavRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 12,
    paddingHorizontal: 4,
  },
  periodNavBtn: {
    padding: 6,
    borderRadius: RADII.sm,
    backgroundColor: COLORS.surfaceLow,
  },
  periodNavLabel: {
    fontFamily: FONTS.sansSemiBold,
    fontSize: 12,
    color: COLORS.textPrimary,
  },
  rangeBtn: {
    flex: 1,
    paddingVertical: 6,
    borderRadius: RADII.sm,
    backgroundColor: COLORS.surfaceLow,
    alignItems: "center",
  },
  rangeBtnActive: { backgroundColor: COLORS.primarySoft, borderWidth: 1, borderColor: COLORS.primary },
  rangeText: { fontFamily: FONTS.sansSemiBold, fontSize: 11, color: COLORS.textMuted },
  rangeTextActive: { color: COLORS.primary },
  barChartRow: { flexDirection: "row", alignItems: "flex-end", height: 110, gap: 4 },
  barCol: { flex: 1, alignItems: "center", height: "100%" },
  barTrack: {
    flex: 1,
    width: "100%",
    justifyContent: "flex-end",
    backgroundColor: COLORS.surfaceLow,
    borderRadius: 4,
    overflow: "hidden",
  },
  barFill: { width: "100%", borderRadius: 4 },
  barLabel: { fontFamily: FONTS.sansRegular, fontSize: 9, color: COLORS.textMuted, marginTop: 4 },
  addMapBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: COLORS.secondary,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: RADII.md,
  },
  addMapText: { fontFamily: FONTS.sansSemiBold, fontSize: 12, color: COLORS.onSecondary },
  emptySmall: { fontFamily: FONTS.sansRegular, fontSize: 12, color: COLORS.textMuted, marginTop: 8 },
  mappingChipRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginTop: 8,
    padding: 9,
    borderRadius: RADII.md,
    backgroundColor: COLORS.surfaceLow,
    borderWidth: 1,
    borderColor: COLORS.borderHairline,
  },
  mappingPath: { flex: 1, fontFamily: FONTS.sansMedium, fontSize: 12, color: COLORS.textPrimary },
  subjectBlock: {
    borderTopWidth: 1,
    borderTopColor: COLORS.borderHairline,
    paddingVertical: 8,
  },
  subjectHeader: { flexDirection: "row", alignItems: "center", gap: 8 },
  subjectName: { fontFamily: FONTS.sansSemiBold, fontSize: 13, color: COLORS.textPrimary },
  subjectMeta: { fontFamily: FONTS.sansRegular, fontSize: 11, color: COLORS.textMuted },
  unitRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingLeft: 24,
    paddingVertical: 5,
  },
  unitName: { flex: 1, fontFamily: FONTS.sansRegular, fontSize: 12, color: COLORS.textPrimary },
  unitTime: { fontFamily: FONTS.monoRegular, fontSize: 11, color: COLORS.textMuted },
  sessionRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderTopWidth: 1,
    borderTopColor: COLORS.borderHairline,
    paddingVertical: 8,
  },
  sessionSubject: { fontFamily: FONTS.sansSemiBold, fontSize: 12, color: COLORS.textPrimary },
  sessionMeta: { fontFamily: FONTS.sansRegular, fontSize: 11, color: COLORS.textMuted },
  sessionDur: { fontFamily: FONTS.monoRegular, fontSize: 12, color: COLORS.primary },
  modalBackdrop: { flex: 1, backgroundColor: "rgba(44,31,20,0.45)", justifyContent: "flex-end" },
  modalSheet: {
    backgroundColor: COLORS.surfaceCard,
    borderTopLeftRadius: RADII.xl,
    borderTopRightRadius: RADII.xl,
    padding: 18,
    gap: 10,
  },
  modalHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  modalTitle: { fontFamily: FONTS.serifBold, fontSize: 18, color: COLORS.textPrimary },
  folderPickRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingVertical: 11,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.borderHairline,
  },
  folderPickName: { fontFamily: FONTS.sansSemiBold, fontSize: 13, color: COLORS.textPrimary },
  folderPickMeta: { fontFamily: FONTS.sansRegular, fontSize: 11, color: COLORS.textMuted },
});

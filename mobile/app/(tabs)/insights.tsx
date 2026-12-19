import React, { useCallback, useEffect, useState } from "react";
import {
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useRouter } from "expo-router";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import {
  fetchHome,
  fetchLeaderboardApi,
  toggleLeaderboardOptInApi,
} from "@/lib/api";
import type { HomePayload } from "@/lib/types";
import { AppHeader } from "@/components/ui/AppHeader";
import {
  AnimatedProgressRing,
  SpringPressable,
  StaggerCard,
} from "@/components/ui/MotionPrimitives";
import { COLORS, FONTS, RADII, SHADOWS } from "@/theme/tokens";

export default function InsightsTabScreen() {
  const router = useRouter();
  const [insights, setInsights] = useState<HomePayload["insights"] | null>(null);
  const [lb, setLb] = useState<{
    optedIn: boolean;
    weekRangeLabel?: string;
    entries: Array<{
      rank: number;
      userId: string;
      name: string;
      isCurrentUser: boolean;
      quizzesCompleted: number;
      questionsAttempted: number;
      accuracyPct: number;
      topStreakWeeks: number;
    }>;
  } | null>(null);
  const [selectedUser, setSelectedUser] = useState<{
    name: string;
    quizzesCompleted: number;
    questionsAttempted: number;
    accuracyPct: number;
    topStreakWeeks: number;
  } | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    try {
      const [h, l] = await Promise.all([fetchHome(), fetchLeaderboardApi()]);
      setInsights(h.insights);
      setLb(l);
    } catch {
      // ignore offline
    } finally {
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleToggleOptIn = async () => {
    if (!lb) return;
    const next = !lb.optedIn;
    await toggleLeaderboardOptInApi(next).catch(() => {});
    void load();
  };

  const overallScore = insights?.configured
    ? Math.round(
        (insights.progress.completionPct +
          insights.performance.overallAccuracyPct +
          insights.retention.retentionPct +
          Math.min(100, Math.round((insights.consistency.activeDays7d / 7) * 100))) /
          4
      )
    : 0;
  const consistencyPct = insights?.configured
    ? Math.min(100, Math.round((insights.consistency.activeDays7d / 7) * 100))
    : 0;

  return (
    <View style={{ flex: 1, backgroundColor: COLORS.canvas }}>
      <AppHeader title="Study Insights" />

      <ScrollView
        contentContainerStyle={styles.scroll}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              void load();
            }}
            tintColor={COLORS.primary}
          />
        }
      >
        {/* 4-Pillar Timer-Free Verdict Card */}
        <StaggerCard index={0} style={{ gap: 14 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 14 }}>
            <AnimatedProgressRing
              progressPct={overallScore}
              size={84}
              color={COLORS.secondary}
            />
            <View style={{ flex: 1, gap: 3 }}>
              <Text style={styles.tag}>EVALUATED WITHOUT TIMERS</Text>
              <Text style={styles.verdictTitle}>
                {insights?.configured
                  ? insights.verdict?.label || "Ready"
                  : "Scope Not Configured"}
              </Text>
              <Text style={styles.verdictSub}>
                {insights?.configured
                  ? insights.verdict?.summary || ""
                  : "Pick study folders in Settings to generate your 4-pillar verdict."}
              </Text>
            </View>
          </View>

          {!insights?.configured ? (
            <SpringPressable
              onPress={() => router.push("/settings")}
              style={styles.configBtn}
            >
              <Text style={styles.configBtnText}>Configure Folders in Settings</Text>
            </SpringPressable>
          ) : (
            <View style={styles.pillarsGrid}>
              {(
                [
                  ["Progress", insights.progress?.completionPct ?? 0, COLORS.primary],
                  ["Performance", insights.performance?.overallAccuracyPct ?? 0, COLORS.secondary],
                  ["Retention", insights.retention?.retentionPct ?? 0, COLORS.tertiary],
                  ["Consistency", consistencyPct, COLORS.primaryDeep],
                ] as const
              ).map(([label, val, barColor]) => (
                <View key={label} style={styles.pillarBox}>
                  <View style={styles.pillarTop}>
                    <Text style={styles.pillarLabel}>{label}</Text>
                    <Text style={[styles.pillarVal, { color: barColor }]}>{val}%</Text>
                  </View>
                  <View style={styles.barTrack}>
                    <View
                      style={[
                        styles.barFill,
                        { width: `${Math.min(100, val)}%`, backgroundColor: barColor },
                      ]}
                    />
                  </View>
                </View>
              ))}
            </View>
          )}

          {insights?.focusAreas?.length ? (
            <View style={{ gap: 6, paddingTop: 6, borderTopWidth: 1, borderTopColor: COLORS.borderHairline }}>
              <Text style={styles.subHeading}>Top Focus Areas</Text>
              {insights.focusAreas.map((fa) => (
                <SpringPressable
                  key={`${fa.repoSlug}:${fa.path}`}
                  onPress={() =>
                    router.push({
                      pathname: "/note",
                      params: { repoSlug: fa.repoSlug, path: fa.path },
                    })
                  }
                  style={styles.focusRow}
                >
                  <View style={{ flex: 1 }}>
                    <Text style={styles.focusTitle} numberOfLines={1}>
                      {fa.title}
                    </Text>
                    <Text style={styles.focusSub}>{fa.detail || fa.reason}</Text>
                  </View>
                  <MaterialCommunityIcons
                    name="chevron-right"
                    size={18}
                    color={COLORS.textMuted}
                  />
                </SpringPressable>
              ))}
            </View>
          ) : null}
        </StaggerCard>

        {/* Global Weekly Study Leaderboard */}
        <StaggerCard index={1} style={{ gap: 12 }}>
          <View style={styles.lbHeader}>
            <View style={{ flex: 1 }}>
              <Text style={styles.verdictTitle}>Weekly Study Leaderboard</Text>
              <Text style={styles.focusSub}>
                {lb?.weekRangeLabel || "Resets every Sunday night (Mon–Sun)"}
              </Text>
            </View>
            <SpringPressable
              onPress={() => void handleToggleOptIn()}
              style={[
                styles.optBtn,
                lb?.optedIn && { backgroundColor: COLORS.secondarySoft },
              ]}
            >
              <Text
                style={[
                  styles.optBtnText,
                  lb?.optedIn && { color: COLORS.secondaryDeep },
                ]}
              >
                {lb?.optedIn ? "Opted In" : "Opt In"}
              </Text>
            </SpringPressable>
          </View>

          {!lb?.entries.length ? (
            <Text style={styles.verdictSub}>
              No weekly leaderboard entries yet. Opt in and complete quizzes to rank!
            </Text>
          ) : (
            lb.entries.map((entry) => (
              <SpringPressable
                key={entry.userId}
                onPress={() => setSelectedUser(entry)}
                style={[
                  styles.lbRow,
                  entry.isCurrentUser && {
                    backgroundColor: COLORS.primarySoft,
                    borderColor: COLORS.primary,
                  },
                ]}
              >
                <Text style={styles.rankNum}>#{entry.rank}</Text>
                <View style={{ flex: 1 }}>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                    <Text style={styles.lbName}>
                      {entry.name}
                      {entry.isCurrentUser ? " (You)" : ""}
                    </Text>
                    {entry.topStreakWeeks > 0 && (
                      <Text style={styles.streakTag}>
                        🔥 {entry.topStreakWeeks}w
                      </Text>
                    )}
                  </View>
                  <Text style={styles.lbMeta}>
                    {entry.quizzesCompleted} quizzes • {entry.questionsAttempted} Qs
                  </Text>
                </View>
                <Text style={styles.accVal}>{entry.accuracyPct}%</Text>
              </SpringPressable>
            ))
          )}
        </StaggerCard>
      </ScrollView>

      {/* Weekly Performance KPI Modal (No Study Time — Matches Folio Spec) */}
      <Modal
        visible={Boolean(selectedUser)}
        transparent
        animationType="fade"
        onRequestClose={() => setSelectedUser(null)}
      >
        <Pressable
          style={styles.backdrop}
          onPress={() => setSelectedUser(null)}
        >
          <Pressable style={styles.modalCard} onPress={(e) => e.stopPropagation()}>
            <Text style={styles.verdictTitle}>
              {selectedUser?.name} — Weekly KPIs
            </Text>
            <View style={styles.kpiGrid}>
              <View style={styles.kpiBox}>
                <Text style={styles.kpiNum}>{selectedUser?.quizzesCompleted ?? 0}</Text>
                <Text style={styles.kpiLbl}>Quizzes</Text>
              </View>
              <View style={styles.kpiBox}>
                <Text style={styles.kpiNum}>{selectedUser?.questionsAttempted ?? 0}</Text>
                <Text style={styles.kpiLbl}>Questions</Text>
              </View>
              <View style={styles.kpiBox}>
                <Text style={[styles.kpiNum, { color: COLORS.secondaryDeep }]}>
                  {selectedUser?.accuracyPct ?? 0}%
                </Text>
                <Text style={styles.kpiLbl}>Accuracy</Text>
              </View>
              <View style={styles.kpiBox}>
                <Text style={[styles.kpiNum, { color: COLORS.tertiaryDeep }]}>
                  {selectedUser?.topStreakWeeks ?? 0}w
                </Text>
                <Text style={styles.kpiLbl}>#1 Streak</Text>
              </View>
            </View>
            <SpringPressable
              onPress={() => setSelectedUser(null)}
              style={styles.closeBtn}
            >
              <Text style={styles.closeBtnText}>Close</Text>
            </SpringPressable>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  scroll: {
    padding: 16,
    paddingBottom: 32,
    gap: 14,
  },
  tag: {
    fontFamily: FONTS.monoMedium,
    fontSize: 10,
    color: COLORS.secondaryDeep,
  },
  verdictTitle: {
    fontFamily: FONTS.serifBold,
    fontSize: 17,
    color: COLORS.textPrimary,
  },
  verdictSub: {
    fontFamily: FONTS.sansRegular,
    fontSize: 12,
    color: COLORS.textSecondary,
    lineHeight: 18,
  },
  configBtn: {
    backgroundColor: COLORS.primarySoft,
    paddingVertical: 11,
    borderRadius: RADII.md,
    alignItems: "center",
  },
  configBtnText: {
    fontFamily: FONTS.sansBold,
    fontSize: 13,
    color: COLORS.primaryDeep,
  },
  pillarsGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 10,
  },
  pillarBox: {
    width: "48%",
    backgroundColor: COLORS.surfaceLow,
    borderRadius: RADII.md,
    padding: 10,
    gap: 6,
  },
  pillarTop: {
    flexDirection: "row",
    justifyContent: "space-between",
  },
  pillarLabel: {
    fontFamily: FONTS.sansSemiBold,
    fontSize: 12,
    color: COLORS.textPrimary,
  },
  pillarVal: {
    fontFamily: FONTS.monoMedium,
    fontSize: 12,
  },
  barTrack: {
    height: 6,
    borderRadius: 3,
    backgroundColor: COLORS.borderHairline,
    overflow: "hidden",
  },
  barFill: {
    height: "100%",
    borderRadius: 3,
  },
  subHeading: {
    fontFamily: FONTS.sansBold,
    fontSize: 12,
    color: COLORS.textSecondary,
    textTransform: "uppercase",
  },
  focusRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: COLORS.borderHairline,
  },
  focusTitle: {
    fontFamily: FONTS.sansSemiBold,
    fontSize: 13,
    color: COLORS.textPrimary,
  },
  focusSub: {
    fontFamily: FONTS.sansRegular,
    fontSize: 11,
    color: COLORS.textSecondary,
  },
  lbHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  optBtn: {
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.surfaceLow,
  },
  optBtnText: {
    fontFamily: FONTS.sansBold,
    fontSize: 11,
    color: COLORS.textSecondary,
  },
  lbRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    padding: 11,
    borderRadius: RADII.md,
    backgroundColor: COLORS.surfaceLow,
    borderWidth: 1,
    borderColor: COLORS.borderHairline,
  },
  rankNum: {
    fontFamily: FONTS.monoMedium,
    fontSize: 13,
    color: COLORS.primaryDeep,
    minWidth: 26,
  },
  lbName: {
    fontFamily: FONTS.sansBold,
    fontSize: 13,
    color: COLORS.textPrimary,
  },
  streakTag: {
    fontFamily: FONTS.sansBold,
    fontSize: 11,
    color: COLORS.tertiaryDeep,
  },
  lbMeta: {
    fontFamily: FONTS.sansRegular,
    fontSize: 11,
    color: COLORS.textSecondary,
  },
  accVal: {
    fontFamily: FONTS.monoMedium,
    fontSize: 14,
    color: COLORS.secondaryDeep,
  },
  backdrop: {
    flex: 1,
    backgroundColor: "rgba(43, 34, 29, 0.45)",
    justifyContent: "center",
    padding: 24,
  },
  modalCard: {
    backgroundColor: COLORS.canvas,
    borderRadius: RADII.xl,
    padding: 20,
    gap: 14,
    ...SHADOWS.card,
  },
  kpiGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 10,
  },
  kpiBox: {
    width: "47%",
    backgroundColor: COLORS.surfaceCard,
    borderRadius: RADII.md,
    borderWidth: 1,
    borderColor: COLORS.borderHairline,
    padding: 12,
    alignItems: "center",
  },
  kpiNum: {
    fontFamily: FONTS.serifBold,
    fontSize: 20,
    color: COLORS.textPrimary,
  },
  kpiLbl: {
    fontFamily: FONTS.sansMedium,
    fontSize: 11,
    color: COLORS.textSecondary,
  },
  closeBtn: {
    backgroundColor: COLORS.primary,
    borderRadius: RADII.md,
    paddingVertical: 11,
    alignItems: "center",
  },
  closeBtnText: {
    fontFamily: FONTS.sansBold,
    fontSize: 13,
    color: COLORS.onPrimary,
  },
});

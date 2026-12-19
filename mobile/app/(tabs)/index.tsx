import React, { useCallback, useEffect, useState } from "react";
import {
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useFocusEffect, useRouter } from "expo-router";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import { useApp } from "@/context/AppContext";
import { fetchHome, fetchLeaderboardApi } from "@/lib/api";
import type { HomePayload } from "@/lib/types";
import { AppHeader } from "@/components/ui/AppHeader";
import { PipMascot } from "@/components/mascot/PipMascot";
import {
  LivePulseDot,
  SpringPressable,
  StaggerCard,
} from "@/components/ui/MotionPrimitives";
import { COLORS, FONTS, RADII } from "@/theme/tokens";

function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  if (hrs > 0) return `${hrs}h ${mins}m`;
  if (mins > 0) return `${mins}m`;
  return `${s}s`;
}

export default function HomeScreen() {
  const router = useRouter();
  const { user } = useApp();
  const [data, setData] = useState<HomePayload | null>(null);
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
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    try {
      const [res, lbRes] = await Promise.all([
        fetchHome(),
        fetchLeaderboardApi().catch(() => null),
      ]);
      setData(res);
      if (lbRes) setLb(lbRes);
    } catch {
      // ignore offline
    } finally {
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load])
  );

  const greetingName = (data?.user.name || user?.name || "Scholar").split(" ")[0];
  const hero = data?.continueStudying;
  const liveTimer = data?.studySummary?.activeTimer;
  const ins = data?.insights;
  const verdictScore = ins?.configured
    ? Math.round(
        ((ins.progress?.completionPct ?? 0) +
          (ins.performance?.overallAccuracyPct ?? 0) +
          (ins.retention?.retentionPct ?? 0) +
          Math.min(100, Math.round(((ins.consistency?.activeDays7d ?? 0) / 7) * 100))) /
          4
      )
    : 0;

  return (
    <View style={{ flex: 1, backgroundColor: COLORS.canvas }}>
      <AppHeader title="Folio" />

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
        {/* Greeting Header */}
        <View style={styles.greetRow}>
          <View>
            <Text style={styles.greeting}>Welcome back, {greetingName}</Text>
            <Text style={styles.greetSub}>
              {data
                ? `${data.repositories.length} vault${data.repositories.length === 1 ? "" : "s"} • Ready for focused study`
                : "Warming up your study desk..."}
            </Text>
          </View>
        </View>

        {/* Live Kindle Study Banner (only when studySyncEnabled & live timer active) */}
        {data?.user.studySyncEnabled && liveTimer?.running && (
          <SpringPressable onPress={() => router.push("/kindle")}>
            <StaggerCard
              index={0}
              style={{ backgroundColor: COLORS.secondarySoft, borderColor: COLORS.secondaryContainer }}
            >
              <View style={styles.kindleRow}>
                <PipMascot pose="kindleCap" size={44} />
                <View style={{ flex: 1 }}>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                    <LivePulseDot color={COLORS.secondary} size={7} />
                    <Text style={styles.kindleTag}>
                      {liveTimer.paused ? "Paused on Kindle" : "Live on Kindle"}
                    </Text>
                  </View>
                  <Text style={styles.kindleTitle} numberOfLines={1}>
                    {liveTimer.goalName || "Study Goal"} • {liveTimer.unitName || liveTimer.subjectName || "Reading"}
                  </Text>
                </View>
                <Text style={styles.kindleTime}>
                  {formatDuration(liveTimer.elapsedSeconds)}
                </Text>
              </View>
            </StaggerCard>
          </SpringPressable>
        )}

        {/* Continue Studying Hero Card with Pip Peeking */}
        <View style={{ marginTop: 18 }}>
          <View style={styles.pipPeekWrap} pointerEvents="none">
            <PipMascot pose="peeking" size={64} />
          </View>
          <StaggerCard index={1} style={styles.heroCard}>
            <View style={styles.heroTopRow}>
              <View style={styles.badgePrimary}>
                <Text style={styles.badgePrimaryText}>
                  {hero?.isAutoNext ? "UP NEXT IN FOLDER" : "CONTINUE STUDYING"}
                </Text>
              </View>
              {hero ? (
                <Text style={styles.pathMono} numberOfLines={1}>
                  {hero.repoSlug} / {hero.parentPath || "root"}
                </Text>
              ) : null}
            </View>

            {hero ? (
              <>
                <Text style={styles.heroTitle}>{hero.title}</Text>
                <Text style={styles.heroExcerpt} numberOfLines={2}>
                  {hero.excerpt}
                </Text>
                <View style={styles.heroMetaRow}>
                  <Text style={styles.metaText}>
                    {hero.readingMinutes} min read
                    {hero.scrollPercent > 0 ? ` • ${hero.scrollPercent}% saved` : ""}
                  </Text>
                  <SpringPressable
                    onPress={() =>
                      router.push({
                        pathname: "/note",
                        params: {
                          repoSlug: hero.repoSlug,
                          path: hero.path,
                        },
                      })
                    }
                    style={styles.heroCta}
                  >
                    <Text style={styles.heroCtaText}>
                      {hero.scrollPercent > 0 ? "Resume" : "Open Note"}
                    </Text>
                    <MaterialCommunityIcons
                      name="arrow-right"
                      size={16}
                      color={COLORS.onPrimary}
                    />
                  </SpringPressable>
                </View>
              </>
            ) : (
              <Text style={styles.heroExcerpt}>
                Open the Library tab to browse your permitted study notes.
              </Text>
            )}
          </StaggerCard>
        </View>

        {/* Practice & Error Notebook Row */}
        <StaggerCard index={2} style={{ gap: 12 }}>
          <View style={styles.sectionHeader}>
            <Text style={styles.sectionTitle}>Mock Tests &amp; Recall</Text>
            <View style={styles.duePill}>
              <Text style={styles.duePillText}>
                {data?.errorSummary.dueCount ?? 0} SM-2 Due
              </Text>
            </View>
          </View>
          <View style={styles.quickGrid}>
            <SpringPressable
              onPress={() => router.push("/(tabs)/practice")}
              style={[styles.quickBtn, { backgroundColor: COLORS.primarySoft }]}
            >
              <MaterialCommunityIcons
                name="timer-outline"
                size={20}
                color={COLORS.primaryDeep}
              />
              <Text style={[styles.quickBtnText, { color: COLORS.primaryDeep }]}>
                Mock &amp; Quiz
              </Text>
            </SpringPressable>

            <SpringPressable
              onPress={() => router.push("/error-notebook")}
              style={[styles.quickBtn, { backgroundColor: COLORS.tertiarySoft }]}
            >
              <MaterialCommunityIcons
                name="cards-outline"
                size={20}
                color={COLORS.tertiaryDeep}
              />
              <Text style={[styles.quickBtnText, { color: COLORS.tertiaryDeep }]}>
                Error Notebook
              </Text>
            </SpringPressable>
          </View>
        </StaggerCard>

        {/* Review Due Queue */}
        <StaggerCard index={3} style={{ gap: 10 }}>
          <View style={styles.sectionHeader}>
            <Text style={styles.sectionTitle}>Review Due Queue</Text>
            <Text style={styles.countMeta}>
              {data?.reviewDue.length ?? 0} queued
            </Text>
          </View>
          {!data?.reviewDue.length ? (
            <Text style={styles.emptyText}>
              All caught up! Notes with low quiz mastery or 3+ days since review appear here.
            </Text>
          ) : (
            data.reviewDue.slice(0, 4).map((item) => (
              <SpringPressable
                key={`${item.repositoryId}:${item.path}`}
                onPress={() =>
                  router.push({
                    pathname: "/note",
                    params: { repoSlug: item.repoSlug, path: item.path },
                  })
                }
                style={styles.reviewRow}
              >
                <View style={{ flex: 1 }}>
                  <Text style={styles.reviewTitle} numberOfLines={1}>
                    {item.title}
                  </Text>
                  <Text style={styles.reviewSub}>
                    {item.repoSlug} • {item.readingMinutes}m
                  </Text>
                </View>
                <View
                  style={[
                    styles.reasonPill,
                    {
                      backgroundColor:
                        item.reason === "low_mastery"
                          ? COLORS.errorSoft
                          : item.reason === "stale"
                            ? COLORS.tertiarySoft
                            : COLORS.primarySoft,
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.reasonText,
                      {
                        color:
                          item.reason === "low_mastery"
                            ? COLORS.errorDeep
                            : item.reason === "stale"
                              ? COLORS.tertiaryDeep
                              : COLORS.primaryDeep,
                      },
                    ]}
                  >
                    {item.reason === "low_mastery"
                      ? `${item.quizScorePct}%`
                      : item.reason === "stale"
                        ? "Stale"
                        : "Reading"}
                  </Text>
                </View>
              </SpringPressable>
            ))
          )}
        </StaggerCard>

        {/* Study Insights Verdict Preview */}
        {ins && (
          <SpringPressable onPress={() => router.push("/(tabs)/insights")}>
            <StaggerCard index={4} style={{ gap: 8 }}>
              <View style={styles.sectionHeader}>
                <Text style={styles.sectionTitle}>Study Health Verdict</Text>
                <Text style={styles.scoreBadge}>
                  {ins.configured ? `${verdictScore}%` : "Setup"}
                </Text>
              </View>
              <Text style={styles.verdictTitle}>
                {ins.configured
                  ? ins.verdict?.label || "Active"
                  : "Configure Study Scope"}
              </Text>
              <Text style={styles.emptyText}>
                {ins.configured
                  ? ins.verdict?.summary || ""
                  : "Choose which folders to track in Settings to compute your 4-pillar verdict."}
              </Text>
            </StaggerCard>
          </SpringPressable>
        )}

        {/* Weekly Study Leaderboard Preview */}
        {lb && (
          <SpringPressable onPress={() => router.push("/(tabs)/insights")}>
            <StaggerCard index={5} style={{ gap: 8 }}>
              <View style={styles.sectionHeader}>
                <Text style={styles.sectionTitle}>Weekly Leaderboard</Text>
                <Text style={styles.countMeta}>
                  {lb.weekRangeLabel || "Mon–Sun"}
                </Text>
              </View>
              {!lb.entries.length ? (
                <Text style={styles.emptyText}>
                  No entries this week yet. Tap to opt in and rank on quizzes!
                </Text>
              ) : (
                lb.entries.slice(0, 5).map((entry) => (
                  <View
                    key={entry.userId}
                    style={[
                      styles.reviewRow,
                      entry.isCurrentUser && {
                        backgroundColor: COLORS.primarySoft,
                        borderColor: COLORS.primary,
                      },
                    ]}
                  >
                    <Text style={[styles.countMeta, { color: COLORS.primaryDeep, width: 26 }]}>
                      #{entry.rank}
                    </Text>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.reviewTitle} numberOfLines={1}>
                        {entry.name}
                        {entry.isCurrentUser ? " (You)" : ""}
                        {entry.topStreakWeeks > 0 ? ` 🔥${entry.topStreakWeeks}w` : ""}
                      </Text>
                      <Text style={styles.reviewSub}>
                        {entry.quizzesCompleted} quizzes • {entry.questionsAttempted} Qs
                      </Text>
                    </View>
                    <Text style={[styles.scoreBadge, { color: COLORS.secondaryDeep }]}>
                      {entry.accuracyPct}%
                    </Text>
                  </View>
                ))
              )}
            </StaggerCard>
          </SpringPressable>
        )}

        {/* Kindle Studio Quick Entry (only when enabled; Syllabus is already in bottom tab bar) */}
        {data?.user.studySyncEnabled && (
          <StaggerCard index={6} style={{ gap: 10 }}>
            <SpringPressable
              onPress={() => router.push("/kindle")}
              style={[styles.quickBtn, { backgroundColor: COLORS.surfaceLow }]}
            >
              <MaterialCommunityIcons
                name="tablet-dashboard"
                size={20}
                color={COLORS.textPrimary}
              />
              <Text style={[styles.quickBtnText, { color: COLORS.textPrimary }]}>
                Kindle Studio
              </Text>
            </SpringPressable>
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
    gap: 14,
  },
  greetRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  greeting: {
    fontFamily: FONTS.serifBold,
    fontSize: 22,
    color: COLORS.textPrimary,
  },
  greetSub: {
    fontFamily: FONTS.sansRegular,
    fontSize: 12,
    color: COLORS.textSecondary,
    marginTop: 2,
  },
  kindleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  kindleTag: {
    fontFamily: FONTS.sansSemiBold,
    fontSize: 11,
    color: COLORS.secondaryDeep,
    textTransform: "uppercase",
  },
  kindleTitle: {
    fontFamily: FONTS.sansSemiBold,
    fontSize: 13,
    color: COLORS.textPrimary,
    marginTop: 2,
  },
  kindleTime: {
    fontFamily: FONTS.monoMedium,
    fontSize: 14,
    color: COLORS.secondaryDeep,
  },
  pipPeekWrap: {
    position: "absolute",
    right: 16,
    top: -34,
    zIndex: 10,
  },
  heroCard: {
    gap: 10,
    paddingTop: 18,
  },
  heroTopRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingRight: 58,
  },
  badgePrimary: {
    backgroundColor: COLORS.primarySoft,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: RADII.pill,
  },
  badgePrimaryText: {
    fontFamily: FONTS.sansBold,
    fontSize: 10,
    color: COLORS.primaryDeep,
  },
  pathMono: {
    fontFamily: FONTS.monoRegular,
    fontSize: 11,
    color: COLORS.textSecondary,
    flex: 1,
  },
  heroTitle: {
    fontFamily: FONTS.serifBold,
    fontSize: 20,
    color: COLORS.textPrimary,
  },
  heroExcerpt: {
    fontFamily: FONTS.sansRegular,
    fontSize: 13,
    lineHeight: 19,
    color: COLORS.textSecondary,
  },
  heroMetaRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: COLORS.borderHairline,
  },
  metaText: {
    fontFamily: FONTS.sansMedium,
    fontSize: 12,
    color: COLORS.textSecondary,
  },
  heroCta: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: COLORS.primary,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: RADII.md,
  },
  heroCtaText: {
    fontFamily: FONTS.sansBold,
    fontSize: 13,
    color: COLORS.onPrimary,
  },
  sectionHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  sectionTitle: {
    fontFamily: FONTS.serifSemiBold,
    fontSize: 16,
    color: COLORS.textPrimary,
  },
  duePill: {
    backgroundColor: COLORS.tertiarySoft,
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: RADII.pill,
  },
  duePillText: {
    fontFamily: FONTS.monoMedium,
    fontSize: 11,
    color: COLORS.tertiaryDeep,
  },
  quickGrid: {
    flexDirection: "row",
    gap: 10,
  },
  quickBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingVertical: 13,
    paddingHorizontal: 12,
    borderRadius: RADII.md,
  },
  quickBtnText: {
    fontFamily: FONTS.sansBold,
    fontSize: 13,
  },
  countMeta: {
    fontFamily: FONTS.monoRegular,
    fontSize: 11,
    color: COLORS.textSecondary,
  },
  emptyText: {
    fontFamily: FONTS.sansRegular,
    fontSize: 12,
    color: COLORS.textSecondary,
    lineHeight: 18,
  },
  reviewRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
    padding: 11,
    borderRadius: RADII.md,
    backgroundColor: COLORS.surfaceLow,
    borderWidth: 1,
    borderColor: COLORS.borderHairline,
  },
  reviewTitle: {
    fontFamily: FONTS.sansSemiBold,
    fontSize: 13,
    color: COLORS.textPrimary,
  },
  reviewSub: {
    fontFamily: FONTS.monoRegular,
    fontSize: 11,
    color: COLORS.textSecondary,
    marginTop: 2,
  },
  reasonPill: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: RADII.pill,
  },
  reasonText: {
    fontFamily: FONTS.sansBold,
    fontSize: 11,
  },
  scoreBadge: {
    fontFamily: FONTS.monoMedium,
    fontSize: 14,
    color: COLORS.secondaryDeep,
  },
  verdictTitle: {
    fontFamily: FONTS.serifSemiBold,
    fontSize: 15,
    color: COLORS.primaryDeep,
  },
});

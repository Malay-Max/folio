import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import { fetchErrorNotebookApi, reviewErrorCardApi } from "@/lib/api";
import { enqueueOfflineSync } from "@/lib/offlineStore";
import { useApp } from "@/context/AppContext";
import type { ErrorNotebookEntry } from "@/lib/types";
import { AppHeader } from "@/components/ui/AppHeader";
import { PipMascot } from "@/components/mascot/PipMascot";
import { SpringPressable, StaggerCard } from "@/components/ui/MotionPrimitives";
import { COLORS, FONTS, RADII } from "@/theme/tokens";

type ErrorFilter = "due" | "review" | "mastered" | "all";

export default function ErrorNotebookScreen() {
  const { isOnline, showToast } = useApp();
  const [allEntries, setAllEntries] = useState<ErrorNotebookEntry[]>([]);
  const [summary, setSummary] = useState({ dueCount: 0, reviewCount: 0, masteredCount: 0 });
  const [activeFilter, setActiveFilter] = useState<ErrorFilter>("due");
  const [searchQuery, setSearchQuery] = useState("");
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  // Interactive SM-2 Re-Practice Session mode (only when user explicitly starts)
  const [practiceDeck, setPracticeDeck] = useState<ErrorNotebookEntry[] | null>(null);
  const [practiceIdx, setPracticeIdx] = useState(0);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);

  const loadNotebook = useCallback(async () => {
    try {
      const res = await fetchErrorNotebookApi("all");
      setAllEntries(res.entries || []);
      setSummary(res.summary);
    } catch {
      // ignore offline
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void loadNotebook();
  }, [loadNotebook]);

  const totalCount = summary.reviewCount + summary.masteredCount || allEntries.length;

  const filteredEntries = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allEntries.filter((e) => {
      if (activeFilter === "due" && !e.isDue) return false;
      if (activeFilter === "review" && e.status !== "REVIEW") return false;
      if (activeFilter === "mastered" && e.status !== "MASTERED") return false;
      if (!q) return true;
      return (
        e.stem.toLowerCase().includes(q) ||
        (e.examTitle || e.examTag || "").toLowerCase().includes(q) ||
        (e.topicTitle || e.topic || "").toLowerCase().includes(q) ||
        (e.unitTitle || "").toLowerCase().includes(q)
      );
    });
  }, [activeFilter, allEntries, searchQuery]);

  const startPractice = (scope: "due" | "review") => {
    const deck = allEntries.filter((e) =>
      scope === "due" ? Boolean(e.isDue) : e.status === "REVIEW"
    );
    if (deck.length === 0) {
      showToast(scope === "due" ? "No due mistakes right now" : "No cards in review");
      return;
    }
    setPracticeDeck(deck);
    setPracticeIdx(0);
    setSelectedKey(null);
  };

  const submitSm2Review = async (questionId: string, isCorrect: boolean) => {
    if (isOnline) {
      try {
        const res = await reviewErrorCardApi({ questionId, isCorrect });
        showToast(
          res.status === "MASTERED"
            ? "Mastered! 3 consecutive correct!"
            : isCorrect
              ? `Streak ${res.consecutiveCorrect}/3 • Next in ${res.intervalDays}d`
              : "Streak reset — queued for tomorrow"
        );
        void loadNotebook();
        return;
      } catch {
        // enqueue offline
      }
    }
    await enqueueOfflineSync("error_review", { questionId, isCorrect });
    showToast("Saved review locally — will sync online");
  };

  // Interactive SM-2 Session View (triggered only on user action)
  if (practiceDeck) {
    const current = practiceDeck[practiceIdx];
    return (
      <View style={{ flex: 1, backgroundColor: COLORS.canvas }}>
        <AppHeader title="Error Practice" showSearch={false} backHref="/error-notebook" />
        <ScrollView contentContainerStyle={styles.scroll}>
          <SpringPressable
            onPress={() => {
              setPracticeDeck(null);
              void loadNotebook();
            }}
            style={styles.backToListBtn}
          >
            <MaterialCommunityIcons name="arrow-left" size={16} color={COLORS.primaryDeep} />
            <Text style={styles.backToListTxt}>Back to Error Notebook</Text>
          </SpringPressable>

          {!current ? (
            <StaggerCard style={{ alignItems: "center", gap: 10, paddingVertical: 28 }}>
              <PipMascot pose="scholarCap" size={72} />
              <Text style={styles.title}>Session Complete!</Text>
              <Text style={styles.sub}>
                Reviewed all {practiceDeck.length} selected mistake{practiceDeck.length === 1 ? "" : "s"}.
              </Text>
              <SpringPressable
                onPress={() => {
                  setPracticeDeck(null);
                  void loadNotebook();
                }}
                style={styles.nextBtn}
              >
                <Text style={styles.nextBtnTxt}>Return to Notebook</Text>
              </SpringPressable>
            </StaggerCard>
          ) : (
            <StaggerCard style={{ gap: 14 }}>
              <View style={styles.streakRow}>
                <Text style={styles.streakLabel}>
                  Card {practiceIdx + 1}/{practiceDeck.length} • Streak {current.consecutiveCorrect}/3
                </Text>
                <View style={{ flexDirection: "row", gap: 4 }}>
                  {[0, 1, 2].map((dot) => (
                    <MaterialCommunityIcons
                      key={dot}
                      name={dot < current.consecutiveCorrect ? "star" : "star-outline"}
                      size={16}
                      color={COLORS.tertiary}
                    />
                  ))}
                </View>
              </View>

              <Text style={styles.cardSource}>
                {current.examTitle || current.examTag || "Practice"} •{" "}
                {current.topicTitle || current.topic || current.unitTitle || "General"}
              </Text>
              <Text style={styles.stem}>{current.stem}</Text>

              <View style={{ gap: 8 }}>
                {current.options.map((opt) => {
                  const isChosen = selectedKey === opt.key;
                  const isRight =
                    opt.key.toUpperCase() === current.correctOptionKey.toUpperCase();
                  const reveal = Boolean(selectedKey);
                  return (
                    <SpringPressable
                      key={opt.key}
                      disabled={reveal}
                      onPress={() => {
                        setSelectedKey(opt.key);
                        void submitSm2Review(current.questionId, isRight);
                      }}
                      style={[
                        styles.optBtn,
                        reveal && isRight && { backgroundColor: COLORS.secondarySoft, borderColor: COLORS.secondary },
                        reveal && isChosen && !isRight && { backgroundColor: COLORS.errorSoft, borderColor: COLORS.error },
                      ]}
                    >
                      <Text style={styles.optKey}>{opt.key}.</Text>
                      <Text style={styles.optTxt}>{opt.text}</Text>
                    </SpringPressable>
                  );
                })}
              </View>

              {selectedKey && current.explanation ? (
                <View style={styles.expBox}>
                  <Text style={styles.expTxt}>{current.explanation}</Text>
                </View>
              ) : null}

              {selectedKey && (
                <SpringPressable
                  onPress={() => {
                    setSelectedKey(null);
                    setPracticeIdx((i) => i + 1);
                  }}
                  style={styles.nextBtn}
                >
                  <Text style={styles.nextBtnTxt}>Next Card →</Text>
                </SpringPressable>
              )}
            </StaggerCard>
          )}
        </ScrollView>
      </View>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: COLORS.canvas }}>
      <AppHeader title="Error Notebook" showSearch={false} backHref="/" />

      <ScrollView
        contentContainerStyle={styles.scroll}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              void loadNotebook();
            }}
            tintColor={COLORS.primary}
          />
        }
      >
        {/* Header Hero */}
        <StaggerCard index={0} style={{ gap: 10 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
            <PipMascot pose="flashcards" size={62} />
            <View style={{ flex: 1 }}>
              <Text style={styles.title}>Spaced Repetition Error Notebook</Text>
              <Text style={styles.sub}>
                SM-2 scheduled re-practice • Graduates from Review → Mastered after 3 consecutive correct answers
              </Text>
            </View>
          </View>

          {/* 3 Summary KPI Cards */}
          <View style={styles.kpiRow}>
            <View style={[styles.kpiCard, { borderColor: COLORS.primary }]}>
              <Text style={[styles.kpiVal, { color: COLORS.primaryDeep }]}>{summary.dueCount}</Text>
              <Text style={styles.kpiLbl}>Due Now</Text>
            </View>
            <View style={styles.kpiCard}>
              <Text style={styles.kpiVal}>{summary.reviewCount}</Text>
              <Text style={styles.kpiLbl}>In Review</Text>
            </View>
            <View style={[styles.kpiCard, { borderColor: COLORS.secondary }]}>
              <Text style={[styles.kpiVal, { color: COLORS.secondaryDeep }]}>{summary.masteredCount}</Text>
              <Text style={styles.kpiLbl}>Mastered (3/3)</Text>
            </View>
          </View>

          {/* Launch Quiz Actions */}
          <View style={styles.launchRow}>
            <SpringPressable
              disabled={summary.dueCount === 0}
              onPress={() => startPractice("due")}
              style={[styles.launchActionBtn, { backgroundColor: COLORS.primary }]}
            >
              <Text style={styles.launchActionTxt}>Practice Due ({summary.dueCount})</Text>
            </SpringPressable>
            <SpringPressable
              disabled={summary.reviewCount === 0}
              onPress={() => startPractice("review")}
              style={[styles.launchActionBtn, { backgroundColor: COLORS.secondary }]}
            >
              <Text style={styles.launchActionTxt}>Practice All Review ({summary.reviewCount})</Text>
            </SpringPressable>
          </View>
        </StaggerCard>

        {/* Filter Chips */}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterRow}>
          {(
            [
              ["due", `Due Now (${summary.dueCount})`],
              ["review", `In Review (${summary.reviewCount})`],
              ["mastered", `Mastered (${summary.masteredCount})`],
              ["all", `All (${totalCount})`],
            ] as const
          ).map(([key, label]) => {
            const active = activeFilter === key;
            return (
              <SpringPressable
                key={key}
                onPress={() => setActiveFilter(key)}
                style={[styles.filterPill, active && styles.filterPillActive]}
              >
                <Text style={[styles.filterPillTxt, active && styles.filterPillTxtActive]}>
                  {label}
                </Text>
              </SpringPressable>
            );
          })}
        </ScrollView>

        {/* Search Input */}
        <View style={styles.searchWrap}>
          <MaterialCommunityIcons name="magnify" size={18} color={COLORS.textMuted} />
          <TextInput
            value={searchQuery}
            onChangeText={setSearchQuery}
            placeholder="Search mistakes or topics..."
            placeholderTextColor={COLORS.textMuted}
            style={styles.searchInput}
          />
          {searchQuery ? (
            <Pressable onPress={() => setSearchQuery("")}>
              <MaterialCommunityIcons name="close-circle" size={16} color={COLORS.textMuted} />
            </Pressable>
          ) : null}
        </View>

        {loading ? (
          <ActivityIndicator color={COLORS.primary} style={{ marginTop: 24 }} />
        ) : filteredEntries.length === 0 ? (
          <StaggerCard style={{ alignItems: "center", gap: 8, paddingVertical: 28 }}>
            <PipMascot pose="scholarCap" size={72} />
            <Text style={styles.title}>No Mistakes in This View</Text>
            <Text style={styles.sub}>
              Try switching filters or take a Quiz / Mock Test to populate mistakes here automatically.
            </Text>
          </StaggerCard>
        ) : (
          filteredEntries.map((item) => {
            const open = Boolean(expandedIds[item.id]);
            const sourceLabel = `${item.examTitle || item.examTag || "Practice"} • ${
              item.topicTitle || item.topic || item.unitTitle || "General"
            }`;
            return (
              <StaggerCard key={item.id} style={styles.entryCard}>
                <View style={styles.entryTopRow}>
                  <Text style={styles.cardSource} numberOfLines={2}>
                    {sourceLabel}
                  </Text>
                  <View style={styles.badgesRight}>
                    <View style={styles.streakBadge}>
                      <Text style={styles.streakBadgeTxt}>{item.consecutiveCorrect}/3</Text>
                    </View>
                    {item.status === "MASTERED" ? (
                      <View style={[styles.dueBadge, { backgroundColor: COLORS.secondarySoft }]}>
                        <Text style={[styles.dueBadgeTxt, { color: COLORS.secondaryDeep }]}>Mastered</Text>
                      </View>
                    ) : item.isDue ? (
                      <View style={styles.dueBadge}>
                        <Text style={styles.dueBadgeTxt}>Due now</Text>
                      </View>
                    ) : null}
                  </View>
                </View>

                <Text style={styles.stem}>{item.stem}</Text>

                <View style={styles.entryFooter}>
                  <Text style={styles.metaTxt}>
                    Missed {item.timesMissed}× • Interval {item.intervalDays}d
                  </Text>
                  <Pressable
                    onPress={() =>
                      setExpandedIds((prev) => ({ ...prev, [item.id]: !prev[item.id] }))
                    }
                    style={styles.revealBtn}
                  >
                    <Text style={styles.revealBtnTxt}>
                      {open ? "Hide Answer" : "Show Answer & Explanation"}
                    </Text>
                    <MaterialCommunityIcons
                      name={open ? "chevron-up" : "chevron-down"}
                      size={16}
                      color={COLORS.primaryDeep}
                    />
                  </Pressable>
                </View>

                {open && (
                  <View style={styles.answerRevealWrap}>
                    {item.options.map((opt) => {
                      const isRight =
                        opt.key.toUpperCase() === item.correctOptionKey.toUpperCase();
                      return (
                        <View
                          key={opt.key}
                          style={[
                            styles.optStatic,
                            isRight && {
                              backgroundColor: COLORS.secondarySoft,
                              borderColor: COLORS.secondary,
                            },
                          ]}
                        >
                          <Text style={styles.optKey}>{opt.key}.</Text>
                          <Text style={styles.optTxt}>{opt.text}</Text>
                        </View>
                      );
                    })}
                    {item.explanation ? (
                      <View style={styles.expBox}>
                        <Text style={styles.expTxt}>{item.explanation}</Text>
                      </View>
                    ) : null}
                  </View>
                )}
              </StaggerCard>
            );
          })
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  scroll: { padding: 16, paddingBottom: 36, gap: 12 },
  title: { fontFamily: FONTS.serifBold, fontSize: 18, color: COLORS.textPrimary },
  sub: { fontFamily: FONTS.sansRegular, fontSize: 12, color: COLORS.textSecondary, lineHeight: 17 },
  kpiRow: { flexDirection: "row", gap: 8, marginTop: 4 },
  kpiCard: {
    flex: 1,
    backgroundColor: COLORS.surfaceLow,
    borderRadius: RADII.md,
    borderWidth: 1,
    borderColor: COLORS.borderHairline,
    paddingVertical: 10,
    paddingHorizontal: 8,
    alignItems: "center",
  },
  kpiVal: { fontFamily: FONTS.serifBold, fontSize: 20, color: COLORS.textPrimary },
  kpiLbl: { fontFamily: FONTS.sansMedium, fontSize: 11, color: COLORS.textSecondary, textAlign: "center" },
  launchRow: { flexDirection: "row", gap: 10, marginTop: 4 },
  launchActionBtn: {
    flex: 1,
    borderRadius: RADII.md,
    paddingVertical: 11,
    paddingHorizontal: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  launchActionTxt: { fontFamily: FONTS.sansBold, fontSize: 12, color: COLORS.onPrimary, textAlign: "center" },
  filterRow: { gap: 8, paddingVertical: 2 },
  filterPill: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.surfaceCard,
    borderWidth: 1,
    borderColor: COLORS.borderHairline,
  },
  filterPillActive: { backgroundColor: COLORS.primary, borderColor: COLORS.primary },
  filterPillTxt: { fontFamily: FONTS.sansSemiBold, fontSize: 12, color: COLORS.textSecondary },
  filterPillTxtActive: { color: COLORS.onPrimary },
  searchWrap: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: COLORS.surfaceCard,
    borderWidth: 1,
    borderColor: COLORS.borderHairline,
    borderRadius: RADII.md,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  searchInput: { flex: 1, fontFamily: FONTS.sansRegular, fontSize: 13, color: COLORS.textPrimary },
  entryCard: { gap: 10 },
  entryTopRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start", gap: 8 },
  cardSource: { flex: 1, fontFamily: FONTS.sansSemiBold, fontSize: 12, color: COLORS.primaryDeep },
  badgesRight: { flexDirection: "row", alignItems: "center", gap: 6 },
  streakBadge: {
    backgroundColor: COLORS.tertiarySoft,
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: RADII.sm,
  },
  streakBadgeTxt: { fontFamily: FONTS.monoMedium, fontSize: 11, color: COLORS.tertiaryDeep },
  dueBadge: {
    backgroundColor: COLORS.primarySoft,
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: RADII.sm,
  },
  dueBadgeTxt: { fontFamily: FONTS.sansBold, fontSize: 10, color: COLORS.primaryDeep },
  stem: { fontFamily: FONTS.serifSemiBold, fontSize: 15, lineHeight: 22, color: COLORS.textPrimary },
  entryFooter: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    flexWrap: "wrap",
    gap: 8,
    paddingTop: 4,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: COLORS.borderHairline,
  },
  metaTxt: { fontFamily: FONTS.monoRegular, fontSize: 11, color: COLORS.textMuted },
  revealBtn: { flexDirection: "row", alignItems: "center", gap: 4, paddingVertical: 4 },
  revealBtnTxt: { fontFamily: FONTS.sansBold, fontSize: 12, color: COLORS.primaryDeep },
  answerRevealWrap: { gap: 6, marginTop: 4 },
  optStatic: {
    flexDirection: "row",
    gap: 8,
    padding: 10,
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.borderHairline,
    backgroundColor: COLORS.surfaceLow,
  },
  backToListBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    alignSelf: "flex-start",
    backgroundColor: COLORS.surfaceCard,
    borderWidth: 1,
    borderColor: COLORS.borderHairline,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: RADII.md,
  },
  backToListTxt: { fontFamily: FONTS.sansSemiBold, fontSize: 12, color: COLORS.primaryDeep },
  streakRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    backgroundColor: COLORS.tertiarySoft,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: RADII.md,
  },
  streakLabel: { fontFamily: FONTS.sansBold, fontSize: 11, color: COLORS.tertiaryDeep },
  optBtn: {
    flexDirection: "row",
    gap: 10,
    padding: 12,
    borderRadius: RADII.md,
    borderWidth: 1.5,
    borderColor: COLORS.borderHairline,
    backgroundColor: COLORS.surfaceLow,
  },
  optKey: { fontFamily: FONTS.sansBold, fontSize: 13, color: COLORS.primaryDeep },
  optTxt: { flex: 1, fontFamily: FONTS.sansMedium, fontSize: 13, color: COLORS.textPrimary },
  expBox: { backgroundColor: COLORS.surfaceLow, padding: 10, borderRadius: RADII.sm },
  expTxt: { fontFamily: FONTS.sansRegular, fontSize: 12, color: COLORS.textPrimary, lineHeight: 18 },
  nextBtn: {
    backgroundColor: COLORS.primary,
    borderRadius: RADII.md,
    paddingVertical: 13,
    paddingHorizontal: 18,
    alignItems: "center",
  },
  nextBtnTxt: { fontFamily: FONTS.sansBold, fontSize: 14, color: COLORS.onPrimary },
});

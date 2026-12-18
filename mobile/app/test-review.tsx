import React, { useMemo, useState } from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import type { QuizQuestion } from "@/lib/types";
import { PipMascot } from "@/components/mascot/PipMascot";
import {
  AnimatedProgressRing,
  SpringPressable,
  StaggerCard,
} from "@/components/ui/MotionPrimitives";
import { COLORS, FONTS, RADII } from "@/theme/tokens";

export default function TestReviewScreen() {
  const params = useLocalSearchParams<{ reviewData: string }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [filter, setFilter] = useState<"all" | "incorrect" | "correct" | "skipped" | "marked">("all");

  const data = useMemo(() => {
    try {
      return JSON.parse(String(params.reviewData || "{}")) as {
        summary: {
          score: number;
          correct_count: number;
          incorrect_count: number;
          skipped_count: number;
          captured_mistakes_count: number;
          percentage: number;
          queuedOffline?: boolean;
        };
        questions: QuizQuestion[];
        answers: Record<string, string>;
        marked: string[];
        title: string;
      };
    } catch {
      return null;
    }
  }, [params.reviewData]);

  const markedSet = useMemo(() => new Set(data?.marked || []), [data?.marked]);
  const questions = data?.questions || [];
  const answers = data?.answers || {};

  const filteredQuestions = useMemo(() => {
    return questions.filter((q) => {
      const sel = answers[q.id];
      const isCorrect = sel && sel.toUpperCase() === q.correct_option_key.toUpperCase();
      if (filter === "correct") return Boolean(isCorrect);
      if (filter === "incorrect") return Boolean(sel && !isCorrect);
      if (filter === "skipped") return !sel;
      if (filter === "marked") return markedSet.has(q.id);
      return true;
    });
  }, [answers, filter, markedSet, questions]);

  if (!data) {
    return (
      <View style={styles.emptyWrap}>
        <Text style={styles.subText}>No review results available.</Text>
      </View>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: COLORS.canvas }}>
      <View style={[styles.topBar, { paddingTop: Math.max(insets.top, 8) + 4 }]}>
        <SpringPressable onPress={() => router.replace("/(tabs)/practice")} style={styles.iconBtn}>
          <MaterialCommunityIcons name="arrow-left" size={20} color={COLORS.textPrimary} />
        </SpringPressable>
        <Text style={styles.topTitle} numberOfLines={1}>
          Results • {data.title}
        </Text>
      </View>

      <ScrollView contentContainerStyle={styles.scroll}>
        {/* Score Summary Card with Pip Scholar Cap */}
        <StaggerCard index={0} style={{ gap: 14 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 14 }}>
            <AnimatedProgressRing
              progressPct={data.summary.percentage}
              size={88}
              color={COLORS.secondary}
            />
            <View style={{ flex: 1, gap: 4 }}>
              <Text style={styles.scoreHeading}>
                {data.summary.score} / {questions.length} pts
              </Text>
              <Text style={styles.subText}>
                {data.summary.correct_count} Correct • {data.summary.incorrect_count} Wrong •{" "}
                {data.summary.skipped_count} Skipped
              </Text>
              {data.summary.captured_mistakes_count > 0 && (
                <SpringPressable
                  onPress={() => router.push("/error-notebook")}
                  style={styles.nbBanner}
                >
                  <Text style={styles.nbBannerTxt}>
                    {data.summary.captured_mistakes_count} added to SM-2 Error Notebook →
                  </Text>
                </SpringPressable>
              )}
            </View>
            <PipMascot pose="scholarCap" size={56} />
          </View>
        </StaggerCard>

        {/* Filter Chips */}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
          {(
            [
              ["all", `All (${questions.length})`],
              ["incorrect", `Wrong (${data.summary.incorrect_count})`],
              ["correct", `Correct (${data.summary.correct_count})`],
              ["skipped", `Skipped (${data.summary.skipped_count})`],
              ["marked", `Marked (${markedSet.size})`],
            ] as const
          ).map(([id, lbl]) => {
            const active = filter === id;
            return (
              <SpringPressable
                key={id}
                onPress={() => setFilter(id)}
                style={[styles.chip, active && styles.chipActive]}
              >
                <Text style={[styles.chipTxt, active && styles.chipTxtActive]}>
                  {lbl}
                </Text>
              </SpringPressable>
            );
          })}
        </ScrollView>

        {/* Question Breakdown */}
        {filteredQuestions.map((q, idx) => {
          const sel = answers[q.id];
          const isCorrect =
            sel && sel.toUpperCase() === q.correct_option_key.toUpperCase();
          return (
            <StaggerCard key={q.id} style={{ gap: 8 }}>
              <View style={styles.qTop}>
                <Text style={styles.qNum}>Q{idx + 1}</Text>
                <View
                  style={[
                    styles.statusPill,
                    {
                      backgroundColor: !sel
                        ? COLORS.surfaceLow
                        : isCorrect
                          ? COLORS.secondarySoft
                          : COLORS.errorSoft,
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.statusTxt,
                      {
                        color: !sel
                          ? COLORS.textSecondary
                          : isCorrect
                            ? COLORS.secondaryDeep
                            : COLORS.errorDeep,
                      },
                    ]}
                  >
                    {!sel ? "Skipped" : isCorrect ? "Correct" : "Incorrect"}
                  </Text>
                </View>
              </View>

              <Text style={styles.stemTxt}>{q.stem}</Text>

              {sel && !isCorrect && (
                <Text style={styles.wrongLine}>
                  ✗ Your answer: {sel}.{" "}
                  {q.options.find((o) => o.key === sel)?.text || ""}
                </Text>
              )}
              <Text style={styles.correctLine}>
                ✓ Correct: {q.correct_option_key}.{" "}
                {q.options.find((o) => o.key === q.correct_option_key)?.text || ""}
              </Text>

              {q.explanation ? (
                <View style={styles.expBox}>
                  <Text style={styles.expTxt}>{q.explanation}</Text>
                </View>
              ) : null}
            </StaggerCard>
          );
        })}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  emptyWrap: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: COLORS.canvas,
  },
  topBar: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 14,
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.borderHairline,
    backgroundColor: COLORS.canvas,
    gap: 10,
  },
  iconBtn: { padding: 6 },
  topTitle: {
    flex: 1,
    fontFamily: FONTS.serifBold,
    fontSize: 17,
    color: COLORS.textPrimary,
  },
  scroll: {
    padding: 16,
    paddingBottom: 34,
    gap: 12,
  },
  scoreHeading: {
    fontFamily: FONTS.serifBold,
    fontSize: 20,
    color: COLORS.textPrimary,
  },
  subText: {
    fontFamily: FONTS.sansRegular,
    fontSize: 12,
    color: COLORS.textSecondary,
  },
  nbBanner: {
    marginTop: 4,
    backgroundColor: COLORS.tertiarySoft,
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: RADII.sm,
    alignSelf: "flex-start",
  },
  nbBannerTxt: {
    fontFamily: FONTS.sansBold,
    fontSize: 11,
    color: COLORS.tertiaryDeep,
  },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.surfaceLow,
  },
  chipActive: {
    backgroundColor: COLORS.primary,
  },
  chipTxt: {
    fontFamily: FONTS.sansSemiBold,
    fontSize: 11,
    color: COLORS.textSecondary,
  },
  chipTxtActive: {
    color: COLORS.onPrimary,
  },
  qTop: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  qNum: {
    fontFamily: FONTS.monoMedium,
    fontSize: 12,
    color: COLORS.textSecondary,
  },
  statusPill: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: RADII.pill,
  },
  statusTxt: {
    fontFamily: FONTS.sansBold,
    fontSize: 11,
  },
  stemTxt: {
    fontFamily: FONTS.serifSemiBold,
    fontSize: 15,
    color: COLORS.textPrimary,
    lineHeight: 22,
  },
  wrongLine: {
    fontFamily: FONTS.sansSemiBold,
    fontSize: 12,
    color: COLORS.errorDeep,
  },
  correctLine: {
    fontFamily: FONTS.sansSemiBold,
    fontSize: 12,
    color: COLORS.secondaryDeep,
  },
  expBox: {
    backgroundColor: COLORS.surfaceLow,
    borderRadius: RADII.sm,
    padding: 10,
  },
  expTxt: {
    fontFamily: FONTS.sansRegular,
    fontSize: 12,
    color: COLORS.textPrimary,
    lineHeight: 18,
  },
});

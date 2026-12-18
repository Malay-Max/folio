import React, { useEffect, useMemo, useState } from "react";
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import { submitQuizAttemptApi } from "@/lib/api";
import { enqueueOfflineSync } from "@/lib/offlineStore";
import { useApp } from "@/context/AppContext";
import type { QuizQuestion } from "@/lib/types";
import { PipMascot } from "@/components/mascot/PipMascot";
import { SpringPressable, StaggerCard } from "@/components/ui/MotionPrimitives";
import { COLORS, FONTS, RADII } from "@/theme/tokens";

function formatClock(sec: number) {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(m).padStart(2, "0")}:${String(rem).padStart(2, "0")}`;
}

export default function TestRunnerScreen() {
  const params = useLocalSearchParams<{ session: string }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { isOnline, showToast } = useApp();

  const parsed = useMemo(() => {
    try {
      return JSON.parse(String(params.session || "{}")) as {
        mode: "timed_exam" | "instant_quiz";
        durationMinutes: number | null;
        negativeMarking: number;
        questions: QuizQuestion[];
        selectedNotes?: Array<{ title?: string; repoSlug?: string; path?: string }>;
      };
    } catch {
      return null;
    }
  }, [params.session]);

  const questions = parsed?.questions || [];
  const mode = parsed?.mode || "instant_quiz";
  const negMarking = parsed?.negativeMarking ?? 0;

  const [idx, setIdx] = useState(0);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [marked, setMarked] = useState<Set<string>>(new Set());
  const [secondsLeft, setSecondsLeft] = useState(
    parsed?.durationMinutes ? parsed.durationMinutes * 60 : 0
  );
  const [navOpen, setNavOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async () => {
    if (submitting || questions.length === 0) return;
    setSubmitting(true);

    const answerList = questions.map((q) => ({
      question_id: q.id,
      selected_option_key: answers[q.id] || null,
      time_spent_seconds: 15,
    }));

    const payload = {
      session_type: mode,
      negative_marking: negMarking,
      repo_slug: parsed?.selectedNotes?.[0]?.repoSlug,
      note_path: parsed?.selectedNotes?.[0]?.path,
      answers: answerList,
    };

    let summary = {
      score: 0,
      raw_correct: 0,
      correct_count: 0,
      incorrect_count: 0,
      skipped_count: 0,
      negative_marking: negMarking,
      captured_mistakes_count: 0,
      percentage: 0,
      queuedOffline: false,
    };

    if (isOnline) {
      try {
        summary = { ...(await submitQuizAttemptApi(payload)), queuedOffline: false };
      } catch {
        await enqueueOfflineSync("quiz_submit", payload);
        summary = computeLocalSummary(questions, answers, negMarking, true);
      }
    } else {
      await enqueueOfflineSync("quiz_submit", payload);
      summary = computeLocalSummary(questions, answers, negMarking, true);
    }

    if (summary.queuedOffline) {
      showToast("Saved offline — will sync when connected");
    }

    router.replace({
      pathname: "/test-review",
      params: {
        reviewData: JSON.stringify({
          summary,
          questions,
          answers,
          marked: Array.from(marked),
          title: parsed?.selectedNotes?.[0]?.title || "Practice Session",
        }),
      },
    });
  };

  useEffect(() => {
    if (mode !== "timed_exam" || !parsed?.durationMinutes) return;
    const t = setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          clearInterval(t);
          void handleSubmit();
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, parsed?.durationMinutes]);

  const q = questions[idx];
  if (!q) {
    return (
      <View style={[styles.emptyWrap, { paddingTop: insets.top }]}>
        <Text style={styles.emptyTxt}>No questions in this session.</Text>
        <SpringPressable onPress={() => router.back()} style={styles.backBtn}>
          <Text style={styles.backBtnTxt}>Go Back</Text>
        </SpringPressable>
      </View>
    );
  }

  const selectedKey = answers[q.id];
  const isMarked = marked.has(q.id);

  return (
    <View style={{ flex: 1, backgroundColor: COLORS.canvas }}>
      {/* Header */}
      <View style={[styles.topBar, { paddingTop: Math.max(insets.top, 8) + 4 }]}>
        <SpringPressable onPress={() => router.back()} style={styles.iconBtn}>
          <MaterialCommunityIcons name="close" size={20} color={COLORS.textPrimary} />
        </SpringPressable>

        <View style={{ flex: 1 }}>
          <Text style={styles.headerTitle}>
            {mode === "timed_exam" ? `Mock • ${formatClock(secondsLeft)}` : "Instant Quiz"}
          </Text>
          <Text style={styles.headerSub}>
            Q {idx + 1} / {questions.length}
            {negMarking ? ` • ${negMarking}` : ""}
          </Text>
        </View>

        <SpringPressable onPress={() => setNavOpen(true)} style={styles.gridBtn}>
          <MaterialCommunityIcons name="view-grid-outline" size={18} color={COLORS.primaryDeep} />
          <Text style={styles.gridBtnTxt}>Grid</Text>
        </SpringPressable>

        <SpringPressable
          disabled={submitting}
          onPress={() => void handleSubmit()}
          style={styles.submitPill}
        >
          <Text style={styles.submitPillTxt}>{submitting ? "..." : "Submit"}</Text>
        </SpringPressable>
      </View>

      <ScrollView contentContainerStyle={styles.scroll}>
        {/* Pip Encouragement Strip */}
        <View style={styles.pipRow}>
          <PipMascot pose="pencilCheer" size={44} />
          <View style={styles.tagRow}>
            {q.examTag ? (
              <View style={styles.metaBadge}>
                <Text style={styles.metaBadgeTxt}>{q.examTag}</Text>
              </View>
            ) : null}
            {q.topic ? (
              <View style={[styles.metaBadge, { backgroundColor: COLORS.secondarySoft }]}>
                <Text style={[styles.metaBadgeTxt, { color: COLORS.secondaryDeep }]}>
                  {q.topic}
                </Text>
              </View>
            ) : null}
            {!isOnline && (
              <View style={[styles.metaBadge, { backgroundColor: COLORS.tertiarySoft }]}>
                <Text style={[styles.metaBadgeTxt, { color: COLORS.tertiaryDeep }]}>
                  Offline Queued
                </Text>
              </View>
            )}
          </View>
        </View>

        {/* Stem Card */}
        <StaggerCard style={{ gap: 14 }}>
          <Text style={styles.stemText}>{q.stem}</Text>

          <View style={{ gap: 9 }}>
            {q.options.map((opt) => {
              const active = selectedKey === opt.key;
              const isInstantRevealed = mode === "instant_quiz" && Boolean(selectedKey);
              const isRight =
                opt.key.toUpperCase() === q.correct_option_key.toUpperCase();
              const showRight = isInstantRevealed && isRight;
              const showWrong = isInstantRevealed && active && !isRight;
              return (
                <SpringPressable
                  key={opt.key}
                  disabled={isInstantRevealed}
                  onPress={() =>
                    setAnswers((prev) => ({ ...prev, [q.id]: opt.key }))
                  }
                  style={[
                    styles.optionBtn,
                    active && !isInstantRevealed && {
                      backgroundColor: COLORS.primarySoft,
                      borderColor: COLORS.primary,
                    },
                    showRight && {
                      backgroundColor: COLORS.secondarySoft,
                      borderColor: COLORS.secondary,
                    },
                    showWrong && {
                      backgroundColor: COLORS.errorSoft,
                      borderColor: COLORS.error,
                    },
                  ]}
                >
                  <View
                    style={[
                      styles.optKeyBadge,
                      active && !isInstantRevealed && { backgroundColor: COLORS.primary },
                      showRight && { backgroundColor: COLORS.secondary },
                      showWrong && { backgroundColor: COLORS.error },
                    ]}
                  >
                    <Text
                      style={[
                        styles.optKeyTxt,
                        (active || showRight || showWrong) && { color: COLORS.onPrimary },
                      ]}
                    >
                      {opt.key}
                    </Text>
                  </View>
                  <Text style={styles.optText}>{opt.text}</Text>
                </SpringPressable>
              );
            })}
          </View>

          {mode === "instant_quiz" && selectedKey && q.explanation ? (
            <View
              style={{
                backgroundColor: COLORS.surfaceLow,
                borderRadius: RADII.md,
                borderWidth: 1,
                borderColor: COLORS.borderHairline,
                padding: 12,
                gap: 4,
              }}
            >
              <Text
                style={{
                  fontFamily: FONTS.sansBold,
                  fontSize: 11,
                  color: COLORS.secondaryDeep,
                  textTransform: "uppercase",
                }}
              >
                Explanation
              </Text>
              <Text
                style={{
                  fontFamily: FONTS.sansRegular,
                  fontSize: 13,
                  lineHeight: 19,
                  color: COLORS.textPrimary,
                }}
              >
                {q.explanation}
              </Text>
            </View>
          ) : null}
        </StaggerCard>
      </ScrollView>

      {/* Bottom Controls: Prev Left · Mark Middle · Next Far Right */}
      <View style={[styles.bottomBar, { paddingBottom: Math.max(insets.bottom, 12) + 8 }]}>
        <View style={styles.bottomLeft}>
          <SpringPressable
            disabled={idx === 0}
            onPress={() => setIdx((i) => Math.max(0, i - 1))}
            style={styles.navSecondary}
          >
            <Text style={styles.navSecondaryTxt}>← Prev</Text>
          </SpringPressable>
        </View>

        <View style={styles.bottomCenter}>
          <SpringPressable
            onPress={() =>
              setMarked((prev) => {
                const next = new Set(prev);
                if (next.has(q.id)) next.delete(q.id);
                else next.add(q.id);
                return next;
              })
            }
            style={[
              styles.navSecondary,
              isMarked && { backgroundColor: COLORS.tertiarySoft, borderColor: COLORS.tertiary },
            ]}
          >
            <Text
              style={[
                styles.navSecondaryTxt,
                isMarked && { color: COLORS.tertiaryDeep },
              ]}
            >
              {isMarked ? "Marked ★" : "Mark"}
            </Text>
          </SpringPressable>
        </View>

        <View style={styles.bottomRight}>
          {idx < questions.length - 1 ? (
            <SpringPressable
              onPress={() => setIdx((i) => Math.min(questions.length - 1, i + 1))}
              style={styles.navPrimary}
            >
              <Text style={styles.navPrimaryTxt}>Next →</Text>
            </SpringPressable>
          ) : (
            <SpringPressable
              disabled={submitting}
              onPress={() => void handleSubmit()}
              style={[styles.navPrimary, { backgroundColor: COLORS.secondary }]}
            >
              <Text style={styles.navPrimaryTxt}>Finish Test</Text>
            </SpringPressable>
          )}
        </View>
      </View>

      {/* Dynamic 1..N Question Navigator Modal */}
      <Modal visible={navOpen} transparent animationType="fade" onRequestClose={() => setNavOpen(false)}>
        <Pressable style={styles.backdrop} onPress={() => setNavOpen(false)}>
          <Pressable style={styles.navSheet} onPress={(e) => e.stopPropagation()}>
            <Text style={styles.headerTitle}>
              Question Navigator (1–{questions.length})
            </Text>
            <ScrollView style={{ maxHeight: 320 }}>
              <View style={styles.gridWrap}>
                {questions.map((item, i) => {
                  const isCurrent = i === idx;
                  const isAns = Boolean(answers[item.id]);
                  const isMk = marked.has(item.id);
                  return (
                    <SpringPressable
                      key={item.id}
                      onPress={() => {
                        setIdx(i);
                        setNavOpen(false);
                      }}
                      style={[
                        styles.gridCell,
                        isAns && { backgroundColor: COLORS.secondarySoft, borderColor: COLORS.secondary },
                        isMk && { backgroundColor: COLORS.tertiarySoft, borderColor: COLORS.tertiary },
                        isCurrent && { borderColor: COLORS.primary, borderWidth: 2 },
                      ]}
                    >
                      <Text style={styles.gridCellTxt}>{i + 1}</Text>
                    </SpringPressable>
                  );
                })}
              </View>
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

function computeLocalSummary(
  questions: QuizQuestion[],
  answers: Record<string, string>,
  negativeMarking: number,
  queuedOffline: boolean
) {
  let correct = 0;
  let incorrect = 0;
  let skipped = 0;
  for (const q of questions) {
    const sel = answers[q.id];
    if (!sel) skipped += 1;
    else if (sel.toUpperCase() === q.correct_option_key.toUpperCase()) correct += 1;
    else incorrect += 1;
  }
  const rawScore = correct + incorrect * negativeMarking;
  const pct =
    questions.length > 0 ? Math.max(0, Math.round((rawScore / questions.length) * 100)) : 0;
  return {
    score: Number(rawScore.toFixed(2)),
    raw_correct: correct,
    correct_count: correct,
    incorrect_count: incorrect,
    skipped_count: skipped,
    negative_marking: negativeMarking,
    captured_mistakes_count: incorrect,
    percentage: pct,
    queuedOffline,
  };
}

const styles = StyleSheet.create({
  emptyWrap: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 14,
    backgroundColor: COLORS.canvas,
  },
  emptyTxt: {
    fontFamily: FONTS.sansMedium,
    fontSize: 14,
    color: COLORS.textSecondary,
  },
  backBtn: {
    backgroundColor: COLORS.primary,
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: RADII.md,
  },
  backBtnTxt: {
    fontFamily: FONTS.sansBold,
    color: COLORS.onPrimary,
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
  iconBtn: {
    padding: 6,
  },
  headerTitle: {
    fontFamily: FONTS.serifBold,
    fontSize: 16,
    color: COLORS.textPrimary,
  },
  headerSub: {
    fontFamily: FONTS.monoRegular,
    fontSize: 11,
    color: COLORS.textSecondary,
  },
  gridBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: COLORS.primarySoft,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: RADII.pill,
  },
  gridBtnTxt: {
    fontFamily: FONTS.sansBold,
    fontSize: 11,
    color: COLORS.primaryDeep,
  },
  submitPill: {
    backgroundColor: COLORS.primary,
    paddingHorizontal: 13,
    paddingVertical: 8,
    borderRadius: RADII.pill,
  },
  submitPillTxt: {
    fontFamily: FONTS.sansBold,
    fontSize: 12,
    color: COLORS.onPrimary,
  },
  scroll: {
    padding: 16,
    paddingBottom: 32,
    gap: 12,
  },
  pipRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  tagRow: {
    flex: 1,
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
  },
  metaBadge: {
    backgroundColor: COLORS.primarySoft,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: RADII.pill,
  },
  metaBadgeTxt: {
    fontFamily: FONTS.monoMedium,
    fontSize: 10,
    color: COLORS.primaryDeep,
  },
  stemText: {
    fontFamily: FONTS.serifSemiBold,
    fontSize: 16,
    lineHeight: 24,
    color: COLORS.textPrimary,
  },
  optionBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: 12,
    borderRadius: RADII.md,
    borderWidth: 1.5,
    borderColor: COLORS.borderHairline,
    backgroundColor: COLORS.surfaceLow,
  },
  optKeyBadge: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: COLORS.surfaceCard,
    alignItems: "center",
    justifyContent: "center",
  },
  optKeyTxt: {
    fontFamily: FONTS.sansBold,
    fontSize: 12,
    color: COLORS.textPrimary,
  },
  optText: {
    flex: 1,
    fontFamily: FONTS.sansMedium,
    fontSize: 14,
    color: COLORS.textPrimary,
  },
  bottomBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
    paddingHorizontal: 16,
    paddingTop: 12,
    backgroundColor: COLORS.canvas,
    borderTopWidth: 1,
    borderTopColor: COLORS.borderHairline,
  },
  bottomLeft: {
    flex: 1,
    alignItems: "flex-start",
  },
  bottomCenter: {
    flex: 1,
    alignItems: "center",
  },
  bottomRight: {
    flex: 1,
    alignItems: "flex-end",
  },
  navSecondary: {
    paddingHorizontal: 16,
    paddingVertical: 11,
    borderRadius: RADII.md,
    borderWidth: 1,
    borderColor: COLORS.borderHairline,
    backgroundColor: COLORS.surfaceCard,
    alignItems: "center",
    justifyContent: "center",
  },
  navSecondaryTxt: {
    fontFamily: FONTS.sansBold,
    fontSize: 13,
    color: COLORS.textPrimary,
  },
  navPrimary: {
    paddingHorizontal: 20,
    paddingVertical: 11,
    borderRadius: RADII.md,
    backgroundColor: COLORS.primary,
    alignItems: "center",
    justifyContent: "center",
  },
  navPrimaryTxt: {
    fontFamily: FONTS.sansBold,
    fontSize: 14,
    color: COLORS.onPrimary,
  },
  backdrop: {
    flex: 1,
    backgroundColor: "rgba(43, 34, 29, 0.45)",
    justifyContent: "flex-end",
  },
  navSheet: {
    backgroundColor: COLORS.canvas,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 20,
    paddingBottom: 34,
    gap: 14,
  },
  gridWrap: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  gridCell: {
    width: 44,
    height: 44,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.borderHairline,
    backgroundColor: COLORS.surfaceCard,
    alignItems: "center",
    justifyContent: "center",
  },
  gridCellTxt: {
    fontFamily: FONTS.monoMedium,
    fontSize: 13,
    color: COLORS.textPrimary,
  },
});

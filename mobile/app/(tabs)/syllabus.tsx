import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { useRouter } from "expo-router";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import {
  fetchSyllabusExamsApi,
  fetchSyllabusTreeApi,
  querySyllabusApi,
  startPracticeSessionApi,
} from "@/lib/api";
import { useApp } from "@/context/AppContext";
import type { SyllabusExamSummary, SyllabusExamTree } from "@/lib/types";
import { AppHeader } from "@/components/ui/AppHeader";
import { PipMascot } from "@/components/mascot/PipMascot";
import { SpringPressable, StaggerCard } from "@/components/ui/MotionPrimitives";
import { COLORS, FONTS, RADII } from "@/theme/tokens";

export default function SyllabusTabScreen() {
  const router = useRouter();
  const { showToast } = useApp();
  const [exams, setExams] = useState<SyllabusExamSummary[]>([]);
  const [selectedSlug, setSelectedSlug] = useState("");
  const [treeCache, setTreeCache] = useState<Record<string, SyllabusExamTree>>({});
  const treeCacheRef = useRef<Record<string, SyllabusExamTree>>({});
  const [tabMode, setTabMode] = useState<"exam" | "overlap">("exam");
  const [selectedPaper, setSelectedPaper] = useState("all");
  const [onlyShared, setOnlyShared] = useState(false);
  const [filterText, setFilterText] = useState("");
  const [expandedUnits, setExpandedUnits] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);

  // Cross-Exam Explorer
  const [overlapQuery, setOverlapQuery] = useState("");
  const [overlapEntities, setOverlapEntities] = useState<
    Array<{
      id: string;
      name: string;
      parentEntityName: string | null;
      examCount: number;
      questionCount: number;
      quizFilter: Record<string, unknown>;
      placements: Array<{
        examSlug: string;
        shortName: string;
        paper: string | null;
        unitId: string;
        unitTitle: string;
        subunitTitle: string | null;
      }>;
    }>
  >([]);

  const loadExamTree = useCallback(
    async (slug: string, focusUnitId?: string) => {
      setSelectedSlug(slug);
      setSelectedPaper("all");
      const cached = treeCacheRef.current[slug];
      if (cached) {
        if (focusUnitId) {
          setExpandedUnits((prev) => new Set([...prev, focusUnitId]));
        } else if (cached.units[0]) {
          setExpandedUnits(new Set([cached.units[0].id]));
        }
        return;
      }
      try {
        const res = await fetchSyllabusTreeApi(slug);
        treeCacheRef.current[slug] = res;
        setTreeCache((prev) => ({ ...prev, [slug]: res }));
        if (focusUnitId) {
          setExpandedUnits((prev) => new Set([...prev, focusUnitId]));
        } else if (res.units[0]) {
          setExpandedUnits(new Set([res.units[0].id]));
        }
      } catch {
        // ignore
      }
    },
    []
  );

  useEffect(() => {
    (async () => {
      setLoading(true);
      try {
        const res = await fetchSyllabusExamsApi();
        setExams(res.exams || []);
        if (res.exams?.[0]) {
          await loadExamTree(res.exams[0].slug);
        }
      } finally {
        setLoading(false);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (tabMode !== "overlap") return;
    const t = setTimeout(() => {
      void querySyllabusApi({
        q: overlapQuery.trim() || undefined,
        minExamCount: 2,
        limit: 80,
      })
        .then((r) => setOverlapEntities(r.entities || []))
        .catch(() => {});
    }, 180);
    return () => clearTimeout(t);
  }, [overlapQuery, tabMode]);

  const activeTree = selectedSlug ? treeCache[selectedSlug] : null;
  const qNorm = filterText.trim().toLowerCase();

  const visibleUnits = useMemo(() => {
    if (!activeTree) return [];
    return activeTree.units.filter((u) => {
      if (selectedPaper !== "all" && u.paper !== selectedPaper) return false;
      if (onlyShared) {
        const hasShared =
          u.alsoIn.length > 0 ||
          u.subunits.some(
            (s) => s.alsoIn.length > 0 || s.items.some((i) => i.alsoIn.length > 0)
          );
        if (!hasShared) return false;
      }
      if (!qNorm) return true;
      return (
        u.title.toLowerCase().includes(qNorm) ||
        u.subunits.some(
          (s) =>
            s.title.toLowerCase().includes(qNorm) ||
            s.items.some((i) => i.displayLabel.toLowerCase().includes(qNorm))
        )
      );
    });
  }, [activeTree, onlyShared, qNorm, selectedPaper]);

  const launchTopicPractice = async (
    title: string,
    quizFilter: Record<string, unknown>
  ) => {
    try {
      const res = await startPracticeSessionApi({
        filter: quizFilter,
        questionCount: 50,
        shuffle: true,
      });
      router.push({
        pathname: "/test-runner",
        params: {
          session: JSON.stringify({
            mode: "instant_quiz",
            durationMinutes: null,
            negativeMarking: 0,
            questions: res.questions,
            selectedNotes: [{ title }],
          }),
        },
      });
    } catch (err) {
      showToast(err instanceof Error ? err.message : "No MCQs available");
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: COLORS.canvas }}>
      <AppHeader title="Exam Syllabus Hub" />

      <ScrollView contentContainerStyle={styles.scroll}>
        {/* Pip Banner */}
        <StaggerCard index={0} style={{ gap: 10 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
            <PipMascot pose="compass" size={58} />
            <View style={{ flex: 1 }}>
              <Text style={styles.bannerTitle}>Relational Curriculum Graph</Text>
              <Text style={styles.bannerSub}>
                Unscoped global view • {exams.length} exam{exams.length === 1 ? "" : "s"} indexed
              </Text>
            </View>
          </View>

          <View style={styles.segmentRow}>
            <SpringPressable
              onPress={() => setTabMode("exam")}
              style={[styles.segmentBtn, tabMode === "exam" && styles.segmentActive]}
            >
              <Text style={[styles.segmentText, tabMode === "exam" && styles.segmentTextActive]}>
                By Exam
              </Text>
            </SpringPressable>
            <SpringPressable
              onPress={() => setTabMode("overlap")}
              style={[styles.segmentBtn, tabMode === "overlap" && styles.segmentActive]}
            >
              <Text style={[styles.segmentText, tabMode === "overlap" && styles.segmentTextActive]}>
                Cross-Exam Overlap
              </Text>
            </SpringPressable>
          </View>
        </StaggerCard>

        {loading ? (
          <ActivityIndicator color={COLORS.primary} style={{ marginTop: 24 }} />
        ) : exams.length === 0 ? (
          <StaggerCard>
            <Text style={styles.emptyText}>
              No exam syllabi populated yet. Use Folio&apos;s MCP tools to populate official syllabi.
            </Text>
          </StaggerCard>
        ) : tabMode === "exam" ? (
          <>
            {/* Exam Selector Pills */}
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
              {exams.map((ex) => {
                const active = ex.slug === selectedSlug;
                return (
                  <SpringPressable
                    key={ex.id}
                    onPress={() => void loadExamTree(ex.slug)}
                    style={[
                      styles.examPill,
                      active && { backgroundColor: COLORS.primary, borderColor: COLORS.primary },
                    ]}
                  >
                    <Text
                      style={[
                        styles.examPillText,
                        active && { color: COLORS.onPrimary },
                      ]}
                    >
                      {ex.shortName}
                    </Text>
                  </SpringPressable>
                );
              })}
            </ScrollView>

            {/* Filter & Shared Toggle */}
            <View style={{ flexDirection: "row", gap: 8, alignItems: "center" }}>
              <TextInput
                value={filterText}
                onChangeText={setFilterText}
                placeholder="Filter unit, author, text..."
                placeholderTextColor={COLORS.textMuted}
                style={[styles.input, { flex: 1 }]}
              />
              <SpringPressable
                onPress={() => setOnlyShared((v) => !v)}
                style={[
                  styles.sharedToggle,
                  onlyShared && { backgroundColor: COLORS.primarySoft, borderColor: COLORS.primary },
                ]}
              >
                <Text
                  style={[
                    styles.sharedToggleText,
                    onlyShared && { color: COLORS.primaryDeep },
                  ]}
                >
                  Shared
                </Text>
              </SpringPressable>
            </View>

            {/* Paper Filters */}
            {activeTree?.papers.length ? (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
                {["all", ...activeTree.papers].map((p) => {
                  const active = selectedPaper === p;
                  return (
                    <SpringPressable
                      key={p}
                      onPress={() => setSelectedPaper(p)}
                      style={[styles.paperPill, active && styles.paperPillActive]}
                    >
                      <Text style={[styles.paperText, active && styles.paperTextActive]}>
                        {p === "all" ? "All Papers" : p}
                      </Text>
                    </SpringPressable>
                  );
                })}
              </ScrollView>
            ) : null}

            {/* Units */}
            {visibleUnits.map((unit) => {
              const isOpen = Boolean(qNorm) || onlyShared || expandedUnits.has(unit.id);
              return (
                <StaggerCard key={unit.id} style={{ padding: 14, gap: 10 }}>
                  <SpringPressable
                    onPress={() => {
                      setExpandedUnits((prev) => {
                        const next = new Set(prev);
                        if (next.has(unit.id)) next.delete(unit.id);
                        else next.add(unit.id);
                        return next;
                      });
                    }}
                    style={styles.unitHeader}
                  >
                    <View style={{ flex: 1, gap: 2 }}>
                      <Text style={styles.unitMeta}>
                        {unit.paper ? `${unit.paper} • ` : ""}Unit {unit.unitNumber}
                      </Text>
                      <Text style={styles.unitTitle}>{unit.title}</Text>
                    </View>
                    <MaterialCommunityIcons
                      name={isOpen ? "chevron-up" : "chevron-down"}
                      size={20}
                      color={COLORS.textSecondary}
                    />
                  </SpringPressable>

                  {isOpen && (
                    <View style={{ gap: 10, borderTopWidth: 1, borderTopColor: COLORS.borderHairline, paddingTop: 10 }}>
                      {unit.subunits.map((sub) => (
                        <View key={sub.id} style={styles.subunitBlock}>
                          <View style={styles.subunitTop}>
                            <Text style={styles.subunitTitle}>{sub.title}</Text>
                            <View style={{ flexDirection: "row", gap: 6 }}>
                              <SpringPressable
                                onPress={() =>
                                  router.push({
                                    pathname: "/search",
                                    params: { q: sub.entity.name },
                                  })
                                }
                                style={styles.notesLinkBtn}
                              >
                                <MaterialCommunityIcons
                                  name="arrow-top-right"
                                  size={13}
                                  color={COLORS.textSecondary}
                                />
                                <Text style={styles.notesLinkText}>Notes</Text>
                              </SpringPressable>

                              {sub.questionCount > 0 && (
                                <SpringPressable
                                  onPress={() =>
                                    void launchTopicPractice(sub.entity.name, sub.quizFilter)
                                  }
                                  style={styles.mcqBtn}
                                >
                                  <Text style={styles.mcqBtnText}>
                                    {sub.questionCount} MCQs
                                  </Text>
                                </SpringPressable>
                              )}
                            </View>
                          </View>

                          {sub.alsoIn.length > 0 && (
                            <View style={styles.overlapRow}>
                              <Text style={styles.alsoInLabel}>Also in:</Text>
                              {sub.alsoIn.map((pl, idx) => (
                                <SpringPressable
                                  key={`${pl.examSlug}-${idx}`}
                                  onPress={() => void loadExamTree(pl.examSlug, pl.unitId)}
                                  style={styles.overlapPill}
                                >
                                  <Text style={styles.overlapPillText}>{pl.shortName}</Text>
                                </SpringPressable>
                              ))}
                            </View>
                          )}

                          {sub.items.length > 0 && (
                            <View style={styles.itemsWrap}>
                              {sub.items.map((item) => (
                                <View key={item.id} style={styles.itemChipCard}>
                                  <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                                    <Text style={styles.itemTitle}>{item.displayLabel}</Text>
                                    {item.questionCount > 0 && (
                                      <SpringPressable
                                        onPress={() =>
                                          void launchTopicPractice(item.displayLabel, item.quizFilter)
                                        }
                                        style={styles.mcqBtn}
                                      >
                                        <Text style={styles.mcqBtnText}>
                                          {item.questionCount} Qs
                                        </Text>
                                      </SpringPressable>
                                    )}
                                  </View>
                                  {item.alsoIn.length > 0 && (
                                    <View style={styles.overlapRow}>
                                      <Text style={styles.alsoInLabel}>Also in:</Text>
                                      {item.alsoIn.map((pl, idx) => (
                                        <SpringPressable
                                          key={`${pl.examSlug}-${idx}`}
                                          onPress={() => void loadExamTree(pl.examSlug, pl.unitId)}
                                          style={[
                                            styles.overlapPill,
                                            { backgroundColor: COLORS.tertiarySoft },
                                          ]}
                                        >
                                          <Text
                                            style={[
                                              styles.overlapPillText,
                                              { color: COLORS.tertiaryDeep },
                                            ]}
                                          >
                                            {pl.shortName}
                                          </Text>
                                        </SpringPressable>
                                      ))}
                                    </View>
                                  )}
                                </View>
                              ))}
                            </View>
                          )}
                        </View>
                      ))}
                    </View>
                  )}
                </StaggerCard>
              );
            })}
          </>
        ) : (
          <View style={{ gap: 10 }}>
            <TextInput
              value={overlapQuery}
              onChangeText={setOverlapQuery}
              placeholder="Search shared authors, texts (e.g. Waste Land)..."
              placeholderTextColor={COLORS.textMuted}
              style={styles.input}
            />
            {overlapEntities.map((ent) => (
              <StaggerCard key={ent.id} style={{ gap: 8 }}>
                <View style={styles.subunitTop}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.unitTitle}>{ent.name}</Text>
                    {ent.parentEntityName && (
                      <Text style={styles.unitMeta}>by {ent.parentEntityName}</Text>
                    )}
                  </View>
                  <View style={styles.overlapPill}>
                    <Text style={styles.overlapPillText}>{ent.examCount} Exams</Text>
                  </View>
                </View>

                <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
                  {ent.placements.map((pl, i) => (
                    <SpringPressable
                      key={`${pl.unitId}-${i}`}
                      onPress={() => {
                        setTabMode("exam");
                        void loadExamTree(pl.examSlug, pl.unitId);
                      }}
                      style={styles.placementChip}
                    >
                      <Text style={styles.placementText}>
                        {pl.shortName} → {pl.unitTitle}
                      </Text>
                    </SpringPressable>
                  ))}
                </View>
              </StaggerCard>
            ))}
          </View>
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
  bannerTitle: {
    fontFamily: FONTS.serifBold,
    fontSize: 17,
    color: COLORS.textPrimary,
  },
  bannerSub: {
    fontFamily: FONTS.sansRegular,
    fontSize: 12,
    color: COLORS.textSecondary,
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
  examPill: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.surfaceCard,
    borderWidth: 1,
    borderColor: COLORS.borderHairline,
  },
  examPillText: {
    fontFamily: FONTS.sansBold,
    fontSize: 12,
    color: COLORS.textPrimary,
  },
  input: {
    backgroundColor: COLORS.surfaceCard,
    borderWidth: 1,
    borderColor: COLORS.borderHairline,
    borderRadius: RADII.md,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontFamily: FONTS.sansRegular,
    fontSize: 13,
    color: COLORS.textPrimary,
  },
  sharedToggle: {
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: RADII.md,
    backgroundColor: COLORS.surfaceCard,
    borderWidth: 1,
    borderColor: COLORS.borderHairline,
  },
  sharedToggleText: {
    fontFamily: FONTS.sansBold,
    fontSize: 12,
    color: COLORS.textSecondary,
  },
  paperPill: {
    paddingHorizontal: 11,
    paddingVertical: 5,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.surfaceLow,
  },
  paperPillActive: {
    backgroundColor: COLORS.secondarySoft,
  },
  paperText: {
    fontFamily: FONTS.sansMedium,
    fontSize: 11,
    color: COLORS.textSecondary,
  },
  paperTextActive: {
    color: COLORS.secondaryDeep,
    fontFamily: FONTS.sansBold,
  },
  unitHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  unitMeta: {
    fontFamily: FONTS.monoMedium,
    fontSize: 10,
    color: COLORS.primaryDeep,
    textTransform: "uppercase",
  },
  unitTitle: {
    fontFamily: FONTS.serifSemiBold,
    fontSize: 15,
    color: COLORS.textPrimary,
  },
  subunitBlock: {
    gap: 6,
    paddingBottom: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: COLORS.borderHairline,
  },
  subunitTop: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  subunitTitle: {
    flex: 1,
    fontFamily: FONTS.sansBold,
    fontSize: 13,
    color: COLORS.textPrimary,
  },
  notesLinkBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: RADII.sm,
    backgroundColor: COLORS.surfaceLow,
  },
  notesLinkText: {
    fontFamily: FONTS.sansMedium,
    fontSize: 11,
    color: COLORS.textSecondary,
  },
  mcqBtn: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: RADII.sm,
    backgroundColor: COLORS.primarySoft,
  },
  mcqBtnText: {
    fontFamily: FONTS.sansBold,
    fontSize: 11,
    color: COLORS.primaryDeep,
  },
  overlapRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 5,
  },
  alsoInLabel: {
    fontFamily: FONTS.sansRegular,
    fontSize: 10,
    color: COLORS.textSecondary,
  },
  overlapPill: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.primarySoft,
  },
  overlapPillText: {
    fontFamily: FONTS.sansBold,
    fontSize: 10,
    color: COLORS.primaryDeep,
  },
  itemsWrap: {
    gap: 6,
    paddingLeft: 8,
    borderLeftWidth: 2,
    borderLeftColor: COLORS.borderHairline,
  },
  itemChipCard: {
    backgroundColor: COLORS.surfaceLow,
    borderRadius: RADII.sm,
    padding: 8,
    gap: 4,
  },
  itemTitle: {
    fontFamily: FONTS.sansSemiBold,
    fontSize: 12,
    color: COLORS.textPrimary,
    flex: 1,
  },
  placementChip: {
    backgroundColor: COLORS.surfaceLow,
    borderRadius: RADII.sm,
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderWidth: 1,
    borderColor: COLORS.borderHairline,
  },
  placementText: {
    fontFamily: FONTS.sansMedium,
    fontSize: 11,
    color: COLORS.textPrimary,
  },
  emptyText: {
    fontFamily: FONTS.sansRegular,
    fontSize: 13,
    color: COLORS.textSecondary,
    textAlign: "center",
  },
});

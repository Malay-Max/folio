import React, { useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { useRouter } from "expo-router";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import {
  fetchErrorNotebookApi,
  fetchPracticeNotesTree,
  fetchQuizFacets,
  queryQuizQuestionsApi,
  startPracticeSessionApi,
} from "@/lib/api";
import { useApp } from "@/context/AppContext";
import type { TreeNode } from "@/lib/types";
import { AppHeader } from "@/components/ui/AppHeader";
import { PipMascot } from "@/components/mascot/PipMascot";
import { SpringPressable, StaggerCard } from "@/components/ui/MotionPrimitives";
import { COLORS, FONTS, RADII } from "@/theme/tokens";

function collectDescendantKeys(node: TreeNode, repoSlug: string): string[] {
  if (node.nodeType === "FILE") return [`${repoSlug}::${node.path}`];
  const keys: string[] = [];
  for (const child of node.children || []) {
    keys.push(...collectDescendantKeys(child, repoSlug));
  }
  return keys;
}

function filterTreeNodes(nodes: TreeNode[], query: string): TreeNode[] {
  if (!query) return nodes;
  const out: TreeNode[] = [];
  for (const n of nodes) {
    if (n.nodeType === "FILE") {
      const label = (n.displayName || n.name || n.path).toLowerCase();
      if (label.includes(query) || n.path.toLowerCase().includes(query)) {
        out.push(n);
      }
    } else {
      const children = filterTreeNodes(n.children || [], query);
      if (n.name.toLowerCase().includes(query) || children.length > 0) {
        out.push({
          ...n,
          children: children.length > 0 ? children : n.children,
        });
      }
    }
  }
  return out;
}

function PracticeTreeNode({
  node,
  repoSlug,
  noteMetaMap,
  selectedNotes,
  onToggleNotes,
  depth = 0,
  forceExpand = false,
}: {
  node: TreeNode;
  repoSlug: string;
  noteMetaMap: Record<string, { title: string; questionCount: number }>;
  selectedNotes: Set<string>;
  onToggleNotes: (keys: string[], select: boolean) => void;
  depth?: number;
  forceExpand?: boolean;
}) {
  const [expanded, setExpanded] = useState(depth === 0);
  const isOpen = forceExpand || expanded;

  if (node.nodeType === "FILE") {
    const key = `${repoSlug}::${node.path}`;
    const meta = noteMetaMap[node.path];
    if (!meta) return null;
    const checked = selectedNotes.has(key);
    const cleanLabel = (meta.title || node.displayName || node.name).replace(
      /\.(md|markdown|mdx)$/i,
      ""
    );

    return (
      <Pressable
        onPress={() => onToggleNotes([key], !checked)}
        style={[styles.treeRow, { paddingLeft: 12 + depth * 16 }]}
      >
        <MaterialCommunityIcons
          name={checked ? "checkbox-marked" : "checkbox-blank-outline"}
          size={20}
          color={checked ? COLORS.primary : COLORS.textMuted}
        />
        <MaterialCommunityIcons
          name="file-document-outline"
          size={15}
          color={COLORS.textSecondary}
        />
        <Text style={styles.noteSelectTitle} numberOfLines={1}>
          {cleanLabel}
        </Text>
        <Text style={styles.countMeta}>{meta.questionCount} Qs</Text>
      </Pressable>
    );
  }

  const descendantKeys = collectDescendantKeys(node, repoSlug).filter((k) => {
    const path = k.slice(repoSlug.length + 2);
    return Boolean(noteMetaMap[path]);
  });
  if (descendantKeys.length === 0) return null;

  const selectedCount = descendantKeys.filter((k) => selectedNotes.has(k)).length;
  const allChecked = selectedCount === descendantKeys.length;
  const someChecked = selectedCount > 0 && !allChecked;

  const totalQs = descendantKeys.reduce((acc, k) => {
    const path = k.slice(repoSlug.length + 2);
    return acc + (noteMetaMap[path]?.questionCount || 0);
  }, 0);

  return (
    <View>
      <View style={[styles.treeRow, { paddingLeft: 8 + depth * 16 }]}>
        <Pressable
          onPress={() => onToggleNotes(descendantKeys, !allChecked)}
          hitSlop={6}
        >
          <MaterialCommunityIcons
            name={
              allChecked
                ? "checkbox-marked"
                : someChecked
                  ? "minus-box"
                  : "checkbox-blank-outline"
            }
            size={20}
            color={allChecked || someChecked ? COLORS.primary : COLORS.textMuted}
          />
        </Pressable>

        <Pressable
          onPress={() => setExpanded((v) => !v)}
          style={styles.folderExpandHit}
        >
          <MaterialCommunityIcons
            name={isOpen ? "chevron-down" : "chevron-right"}
            size={18}
            color={COLORS.textSecondary}
          />
          <MaterialCommunityIcons
            name={isOpen ? "folder-open-outline" : "folder-outline"}
            size={17}
            color={COLORS.primary}
          />
          <Text style={styles.folderTitle} numberOfLines={1}>
            {node.name}
          </Text>
          <Text style={styles.folderMeta}>
            {descendantKeys.length}n · {totalQs}Q
          </Text>
        </Pressable>
      </View>

      {isOpen &&
        (node.children || []).map((child) => (
          <PracticeTreeNode
            key={child.path}
            node={child}
            repoSlug={repoSlug}
            noteMetaMap={noteMetaMap}
            selectedNotes={selectedNotes}
            onToggleNotes={onToggleNotes}
            depth={depth + 1}
            forceExpand={forceExpand}
          />
        ))}
    </View>
  );
}

export default function PracticeHubScreen() {
  const router = useRouter();
  const { showToast } = useApp();
  const [mode, setMode] = useState<"timed_exam" | "instant_quiz">("timed_exam");
  // Pick Notes / Folders comes first and is selected by default
  const [source, setSource] = useState<"notes" | "filter">("notes");
  const [durationMins, setDurationMins] = useState(30);
  const [negMarking, setNegMarking] = useState(0);
  const [questionCount, setQuestionCount] = useState(25);
  const [dueCount, setDueCount] = useState(0);

  // Custom Filter state
  const [facets, setFacets] = useState<{
    totalQuestions: number;
    exams: Array<{ value: string; count: number }>;
    subjects: Array<{ value: string; count: number }>;
    topics: Array<{ value: string; count: number }>;
    tags: Array<{ value: string; count: number }>;
    difficulties: Array<{ value: string; count: number }>;
    questionTypes: Array<{ value: string; count: number }>;
  } | null>(null);
  const [selectedExams, setSelectedExams] = useState<string[]>([]);
  const [selectedTopics, setSelectedTopics] = useState<string[]>([]);
  const [selectedTypes, setSelectedTypes] = useState<string[]>([]);
  const [userStatus, setUserStatus] = useState<
    "all" | "unattempted" | "missed_before" | "in_error_notebook"
  >("all");
  const [filterSearch, setFilterSearch] = useState("");
  const [poolCount, setPoolCount] = useState(0);

  // Notes Tree state
  const [repos, setRepos] = useState<
    Array<{
      id: string;
      slug: string;
      name: string;
      tree: TreeNode[];
      noteMetaMap: Record<string, { title: string; questionCount: number }>;
    }>
  >([]);
  const [loadingTree, setLoadingTree] = useState(true);
  const [treeSearch, setTreeSearch] = useState("");
  const [selectedNotes, setSelectedNotes] = useState<Set<string>>(new Set());
  const [launching, setLaunching] = useState(false);

  useEffect(() => {
    void fetchErrorNotebookApi("due")
      .then((res) => setDueCount(res.summary.dueCount))
      .catch(() => {});
    void fetchQuizFacets()
      .then((res) => {
        setFacets(res.facets);
        setPoolCount(res.facets.totalQuestions);
      })
      .catch(() => {});
    void fetchPracticeNotesTree()
      .then((res) => setRepos(res.repos || []))
      .catch(() => {})
      .finally(() => setLoadingTree(false));
  }, []);

  useEffect(() => {
    if (source !== "filter") return;
    const t = setTimeout(() => {
      void queryQuizQuestionsApi({
        exams: selectedExams,
        topics: selectedTopics,
        questionTypes: selectedTypes,
        userStatus,
        search: filterSearch.trim() || undefined,
        limit: 1,
      })
        .then((r) => setPoolCount(r.totalAvailable))
        .catch(() => {});
    }, 200);
    return () => clearTimeout(t);
  }, [filterSearch, selectedExams, selectedTopics, selectedTypes, source, userStatus]);

  const notesPoolCount = useMemo(() => {
    let sum = 0;
    for (const r of repos) {
      for (const [p, meta] of Object.entries(r.noteMetaMap)) {
        if (selectedNotes.has(`${r.slug}::${p}`)) sum += meta.questionCount;
      }
    }
    return sum;
  }, [repos, selectedNotes]);

  const activePool = source === "filter" ? poolCount : notesPoolCount;

  const toggleNotesBatch = (keys: string[], select: boolean) => {
    setSelectedNotes((prev) => {
      const next = new Set(prev);
      for (const k of keys) {
        if (select) next.add(k);
        else next.delete(k);
      }
      return next;
    });
  };

  const toggleVal = (
    list: string[],
    setter: React.Dispatch<React.SetStateAction<string[]>>,
    val: string
  ) => {
    setter(list.includes(val) ? list.filter((x) => x !== val) : [...list, val]);
  };

  const handleLaunch = async () => {
    if (activePool === 0) return;
    setLaunching(true);
    try {
      const targetCount = Math.max(1, Math.min(activePool, questionCount));
      const payload =
        source === "filter"
          ? {
              filter: {
                exams: selectedExams,
                topics: selectedTopics,
                questionTypes: selectedTypes,
                userStatus,
                search: filterSearch.trim() || undefined,
              },
              questionCount: targetCount,
              shuffle: true,
            }
          : {
              selections: Array.from(selectedNotes).map((k) => {
                const [repoSlug, ...rest] = k.split("::");
                return { repoSlug, path: rest.join("::") };
              }),
              questionCount: targetCount,
              shuffle: true,
            };

      const res = await startPracticeSessionApi(payload);
      const sessionJson = JSON.stringify({
        mode,
        durationMinutes: mode === "timed_exam" ? durationMins : null,
        negativeMarking: mode === "timed_exam" ? negMarking : 0,
        questions: res.questions,
        selectedNotes: res.selectedNotes,
      });
      router.push({
        pathname: "/test-runner",
        params: { session: sessionJson },
      });
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Could not launch session");
    } finally {
      setLaunching(false);
    }
  };

  const qTree = treeSearch.trim().toLowerCase();

  return (
    <View style={{ flex: 1, backgroundColor: COLORS.canvas }}>
      <AppHeader title="Practice & Mock Tests" />

      <ScrollView contentContainerStyle={styles.scroll}>
        {/* Dedicated SM-2 Error Notebook Card */}
        <SpringPressable onPress={() => router.push("/error-notebook")}>
          <StaggerCard
            index={0}
            style={{ backgroundColor: COLORS.tertiarySoft, borderColor: COLORS.tertiaryFixed }}
          >
            <View style={styles.bannerRow}>
              <PipMascot pose="flashcards" size={54} />
              <View style={{ flex: 1 }}>
                <Text style={styles.bannerTag}>SM-2 SPACED REPETITION</Text>
                <Text style={styles.bannerTitle}>Error Notebook</Text>
                <Text style={styles.bannerSub}>
                  {dueCount} due today • 3 consecutive correct to master
                </Text>
              </View>
              <MaterialCommunityIcons
                name="arrow-right-circle"
                size={26}
                color={COLORS.tertiaryDeep}
              />
            </View>
          </StaggerCard>
        </SpringPressable>

        {/* Test Builder Card */}
        <StaggerCard index={1} style={{ gap: 14 }}>
          <Text style={styles.sectionTitle}>Build Custom Test</Text>

          {/* Mode Toggle */}
          <View style={styles.segmentRow}>
            <SpringPressable
              onPress={() => setMode("timed_exam")}
              style={[styles.segmentBtn, mode === "timed_exam" && styles.segmentActive]}
            >
              <Text style={[styles.segmentText, mode === "timed_exam" && styles.segmentTextActive]}>
                Timed Mock Test
              </Text>
            </SpringPressable>
            <SpringPressable
              onPress={() => setMode("instant_quiz")}
              style={[styles.segmentBtn, mode === "instant_quiz" && styles.segmentActive]}
            >
              <Text style={[styles.segmentText, mode === "instant_quiz" && styles.segmentTextActive]}>
                Instant Quiz
              </Text>
            </SpringPressable>
          </View>

          {/* Source Toggle: Pick Notes / Folders FIRST, Custom Filter SECOND */}
          <View style={styles.segmentRow}>
            <SpringPressable
              onPress={() => setSource("notes")}
              style={[styles.segmentBtn, source === "notes" && styles.segmentActive]}
            >
              <Text style={[styles.segmentText, source === "notes" && styles.segmentTextActive]}>
                Pick Notes / Folders
              </Text>
            </SpringPressable>
            <SpringPressable
              onPress={() => setSource("filter")}
              style={[styles.segmentBtn, source === "filter" && styles.segmentActive]}
            >
              <Text style={[styles.segmentText, source === "filter" && styles.segmentTextActive]}>
                Custom Filter
              </Text>
            </SpringPressable>
          </View>

          {source === "notes" ? (
            <View style={{ gap: 10 }}>
              <View style={styles.searchWrap}>
                <MaterialCommunityIcons
                  name="magnify"
                  size={17}
                  color={COLORS.textMuted}
                />
                <TextInput
                  value={treeSearch}
                  onChangeText={setTreeSearch}
                  placeholder="Search folders or notes..."
                  placeholderTextColor={COLORS.textMuted}
                  style={styles.searchInput}
                />
                {treeSearch ? (
                  <Pressable onPress={() => setTreeSearch("")}>
                    <MaterialCommunityIcons name="close-circle" size={16} color={COLORS.textMuted} />
                  </Pressable>
                ) : null}
              </View>

              {selectedNotes.size > 0 && (
                <View style={styles.selectionSummary}>
                  <Text style={styles.selectionText}>
                    {selectedNotes.size} note{selectedNotes.size === 1 ? "" : "s"} selected ({notesPoolCount} Qs)
                  </Text>
                  <Pressable onPress={() => setSelectedNotes(new Set())}>
                    <Text style={styles.clearText}>Clear</Text>
                  </Pressable>
                </View>
              )}

              {loadingTree ? (
                <ActivityIndicator color={COLORS.primary} style={{ marginVertical: 16 }} />
              ) : repos.length === 0 ? (
                <Text style={styles.emptyMeta}>No permitted folders with attached quizzes found.</Text>
              ) : (
                <View style={styles.treeBox}>
                  {repos.map((r) => {
                    const filtered = filterTreeNodes(r.tree || [], qTree);
                    if (filtered.length === 0) return null;
                    return (
                      <View key={r.id} style={{ gap: 2 }}>
                        <Text style={styles.repoHeading}>{r.name}</Text>
                        {filtered.map((node) => (
                          <PracticeTreeNode
                            key={node.path}
                            node={node}
                            repoSlug={r.slug}
                            noteMetaMap={r.noteMetaMap}
                            selectedNotes={selectedNotes}
                            onToggleNotes={toggleNotesBatch}
                            forceExpand={Boolean(qTree)}
                          />
                        ))}
                      </View>
                    );
                  })}
                </View>
              )}
            </View>
          ) : (
            <View style={{ gap: 12 }}>
              <TextInput
                value={filterSearch}
                onChangeText={setFilterSearch}
                placeholder="Keyword in stem or explanation..."
                placeholderTextColor={COLORS.textMuted}
                style={styles.input}
              />

              {facets?.exams.length ? (
                <View style={{ gap: 6 }}>
                  <Text style={styles.chipHeading}>Exam</Text>
                  <View style={styles.chipWrap}>
                    {facets.exams.map((ex) => {
                      const active = selectedExams.includes(ex.value);
                      return (
                        <SpringPressable
                          key={ex.value}
                          onPress={() => toggleVal(selectedExams, setSelectedExams, ex.value)}
                          style={[styles.chip, active && styles.chipActive]}
                        >
                          <Text style={[styles.chipText, active && styles.chipTextActive]}>
                            {ex.value} ({ex.count})
                          </Text>
                        </SpringPressable>
                      );
                    })}
                  </View>
                </View>
              ) : null}

              {facets?.questionTypes.length ? (
                <View style={{ gap: 6 }}>
                  <Text style={styles.chipHeading}>Question Type</Text>
                  <View style={styles.chipWrap}>
                    {facets.questionTypes.map((qt) => {
                      const active = selectedTypes.includes(qt.value);
                      return (
                        <SpringPressable
                          key={qt.value}
                          onPress={() => toggleVal(selectedTypes, setSelectedTypes, qt.value)}
                          style={[styles.chip, active && styles.chipActive]}
                        >
                          <Text style={[styles.chipText, active && styles.chipTextActive]}>
                            {qt.value.toUpperCase()} ({qt.count})
                          </Text>
                        </SpringPressable>
                      );
                    })}
                  </View>
                </View>
              ) : null}

              {facets?.topics.length ? (
                <View style={{ gap: 6 }}>
                  <Text style={styles.chipHeading}>Popular Topics</Text>
                  <View style={styles.chipWrap}>
                    {facets.topics.slice(0, 12).map((t) => {
                      const active = selectedTopics.includes(t.value);
                      return (
                        <SpringPressable
                          key={t.value}
                          onPress={() => toggleVal(selectedTopics, setSelectedTopics, t.value)}
                          style={[styles.chip, active && styles.chipActive]}
                        >
                          <Text style={[styles.chipText, active && styles.chipTextActive]}>
                            {t.value} ({t.count})
                          </Text>
                        </SpringPressable>
                      );
                    })}
                  </View>
                </View>
              ) : null}

              <View style={{ gap: 6 }}>
                <Text style={styles.chipHeading}>Attempt History</Text>
                <View style={styles.chipWrap}>
                  {(
                    [
                      ["all", "All"],
                      ["unattempted", "Unattempted"],
                      ["missed_before", "Missed Before"],
                      ["in_error_notebook", "In Error Notebook"],
                    ] as const
                  ).map(([id, label]) => {
                    const active = userStatus === id;
                    return (
                      <SpringPressable
                        key={id}
                        onPress={() => setUserStatus(id)}
                        style={[styles.chip, active && styles.chipActive]}
                      >
                        <Text style={[styles.chipText, active && styles.chipTextActive]}>
                          {label}
                        </Text>
                      </SpringPressable>
                    );
                  })}
                </View>
              </View>
            </View>
          )}

          {/* Question Count & Mock Settings */}
          <View style={{ gap: 12, paddingTop: 12, borderTopWidth: 1, borderTopColor: COLORS.borderHairline }}>
            <View style={{ gap: 6 }}>
              <Text style={styles.chipHeading}>
                Number of Questions ({activePool} available)
              </Text>
              <View style={styles.chipWrap}>
                {[10, 25, 50, 100].map((n) => {
                  const active = questionCount === n;
                  return (
                    <SpringPressable
                      key={n}
                      onPress={() => setQuestionCount(n)}
                      style={[styles.chip, active && styles.chipActive]}
                    >
                      <Text style={[styles.chipText, active && styles.chipTextActive]}>
                        {n} Qs
                      </Text>
                    </SpringPressable>
                  );
                })}
                <TextInput
                  value={String(questionCount)}
                  onChangeText={(t) => {
                    const num = parseInt(t.replace(/[^0-9]/g, ""), 10);
                    setQuestionCount(Number.isFinite(num) && num > 0 ? num : 1);
                  }}
                  keyboardType="number-pad"
                  placeholder="Custom"
                  placeholderTextColor={COLORS.textMuted}
                  style={[styles.input, { width: 80, paddingVertical: 6, textAlign: "center" }]}
                />
              </View>
            </View>

            {mode === "timed_exam" && (
              <>
                <View style={{ gap: 6 }}>
                  <Text style={styles.chipHeading}>Duration (Minutes)</Text>
                  <View style={styles.chipWrap}>
                    {[15, 30, 60, 90].map((m) => (
                      <SpringPressable
                        key={m}
                        onPress={() => setDurationMins(m)}
                        style={[styles.chip, durationMins === m && styles.chipActive]}
                      >
                        <Text
                          style={[
                            styles.chipText,
                            durationMins === m && styles.chipTextActive,
                          ]}
                        >
                          {m}m
                        </Text>
                      </SpringPressable>
                    ))}
                    <TextInput
                      value={String(durationMins)}
                      onChangeText={(t) => {
                        const num = parseInt(t.replace(/[^0-9]/g, ""), 10);
                        setDurationMins(Number.isFinite(num) && num > 0 ? num : 1);
                      }}
                      keyboardType="number-pad"
                      placeholder="Mins"
                      placeholderTextColor={COLORS.textMuted}
                      style={[styles.input, { width: 80, paddingVertical: 6, textAlign: "center" }]}
                    />
                  </View>
                </View>

                <View style={{ gap: 6 }}>
                  <Text style={styles.chipHeading}>Negative Marking (Per Wrong Answer)</Text>
                  <View style={styles.chipWrap}>
                    {[0, -0.25, -0.33, -0.5].map((neg) => (
                      <SpringPressable
                        key={neg}
                        onPress={() => setNegMarking(neg)}
                        style={[styles.chip, negMarking === neg && styles.chipActive]}
                      >
                        <Text
                          style={[
                            styles.chipText,
                            negMarking === neg && styles.chipTextActive,
                          ]}
                        >
                          {neg === 0 ? "None (0)" : String(neg)}
                        </Text>
                      </SpringPressable>
                    ))}
                    <TextInput
                      value={String(negMarking)}
                      onChangeText={(t) => {
                        const cleaned = t.replace(/[^0-9.-]/g, "");
                        if (cleaned === "" || cleaned === "-") return;
                        const num = parseFloat(cleaned);
                        if (Number.isFinite(num)) {
                          setNegMarking(num > 0 ? -num : num);
                        }
                      }}
                      keyboardType="numbers-and-punctuation"
                      placeholder="-0.25"
                      placeholderTextColor={COLORS.textMuted}
                      style={[styles.input, { width: 80, paddingVertical: 6, textAlign: "center" }]}
                    />
                  </View>
                </View>
              </>
            )}
          </View>

          <SpringPressable
            disabled={launching || activePool === 0}
            onPress={() => void handleLaunch()}
            style={styles.launchBtn}
          >
            <Text style={styles.launchBtnText}>
              {launching
                ? "Preparing Questions..."
                : `Start ${mode === "timed_exam" ? "Mock Test" : "Instant Quiz"} (${Math.min(activePool, questionCount)} Qs)`}
            </Text>
          </SpringPressable>
        </StaggerCard>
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
  bannerRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  bannerTag: {
    fontFamily: FONTS.monoMedium,
    fontSize: 10,
    color: COLORS.tertiaryDeep,
  },
  bannerTitle: {
    fontFamily: FONTS.serifBold,
    fontSize: 18,
    color: COLORS.textPrimary,
  },
  bannerSub: {
    fontFamily: FONTS.sansRegular,
    fontSize: 12,
    color: COLORS.textSecondary,
  },
  sectionTitle: {
    fontFamily: FONTS.serifSemiBold,
    fontSize: 17,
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
    paddingHorizontal: 10,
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
    textAlign: "center",
  },
  segmentTextActive: {
    color: COLORS.primaryDeep,
  },
  searchWrap: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: COLORS.surfaceLow,
    borderWidth: 1,
    borderColor: COLORS.borderHairline,
    borderRadius: RADII.md,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  searchInput: {
    flex: 1,
    fontFamily: FONTS.sansRegular,
    fontSize: 13,
    color: COLORS.textPrimary,
  },
  selectionSummary: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: COLORS.primarySoft,
    borderRadius: RADII.sm,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  selectionText: {
    fontFamily: FONTS.sansSemiBold,
    fontSize: 12,
    color: COLORS.primaryDeep,
  },
  clearText: {
    fontFamily: FONTS.sansBold,
    fontSize: 12,
    color: COLORS.primary,
  },
  treeBox: {
    borderWidth: 1,
    borderColor: COLORS.borderHairline,
    borderRadius: RADII.md,
    backgroundColor: COLORS.surfaceLow,
    paddingVertical: 6,
  },
  repoHeading: {
    fontFamily: FONTS.monoMedium,
    fontSize: 10,
    color: COLORS.textMuted,
    textTransform: "uppercase",
    letterSpacing: 0.5,
    paddingHorizontal: 12,
    paddingTop: 6,
    paddingBottom: 2,
  },
  treeRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingVertical: 8,
    paddingRight: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: COLORS.borderHairline,
  },
  folderExpandHit: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  folderTitle: {
    flex: 1,
    fontFamily: FONTS.sansSemiBold,
    fontSize: 13,
    color: COLORS.textPrimary,
  },
  folderMeta: {
    fontFamily: FONTS.monoRegular,
    fontSize: 10,
    color: COLORS.textMuted,
  },
  emptyMeta: {
    fontFamily: FONTS.sansRegular,
    fontSize: 12,
    color: COLORS.textMuted,
    paddingVertical: 8,
  },
  input: {
    backgroundColor: COLORS.surfaceLow,
    borderWidth: 1,
    borderColor: COLORS.borderHairline,
    borderRadius: RADII.md,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontFamily: FONTS.sansRegular,
    fontSize: 13,
    color: COLORS.textPrimary,
  },
  chipHeading: {
    fontFamily: FONTS.sansBold,
    fontSize: 11,
    color: COLORS.textSecondary,
    textTransform: "uppercase",
    letterSpacing: 0.4,
  },
  chipWrap: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
  },
  chip: {
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.surfaceLow,
    borderWidth: 1,
    borderColor: COLORS.borderHairline,
  },
  chipActive: {
    backgroundColor: COLORS.primary,
    borderColor: COLORS.primary,
  },
  chipText: {
    fontFamily: FONTS.sansMedium,
    fontSize: 11,
    color: COLORS.textPrimary,
  },
  chipTextActive: {
    color: COLORS.onPrimary,
    fontFamily: FONTS.sansBold,
  },
  noteSelectTitle: {
    flex: 1,
    fontFamily: FONTS.sansMedium,
    fontSize: 13,
    color: COLORS.textPrimary,
  },
  countMeta: {
    fontFamily: FONTS.monoRegular,
    fontSize: 11,
    color: COLORS.primaryDeep,
  },
  launchBtn: {
    backgroundColor: COLORS.primary,
    borderRadius: RADII.md,
    paddingVertical: 14,
    paddingHorizontal: 16,
    alignItems: "center",
    marginTop: 6,
  },
  launchBtnText: {
    fontFamily: FONTS.sansBold,
    fontSize: 14,
    color: COLORS.onPrimary,
  },
});

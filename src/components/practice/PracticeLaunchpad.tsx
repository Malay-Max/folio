"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  buildOfflinePracticeSession,
  buildOfflineQuizNotesTrees,
} from "@/lib/offline/offline-store";
import type { TreeNode } from "@/lib/types";

interface QuizNoteMeta {
  path: string;
  title: string;
  questionCount: number;
  subUnitIds: string[];
  unitIds: string[];
}

interface QuizRepoTree {
  id: string;
  slug: string;
  name: string;
  tree: TreeNode[];
  noteMetaMap: Record<string, QuizNoteMeta>;
  totalNotes: number;
}

export type PracticeMode = "timed_exam" | "instant_quiz";

interface FacetBucket {
  value: string;
  count: number;
}

interface QuestionBankFacets {
  totalQuestions: number;
  exams: FacetBucket[];
  subjects: FacetBucket[];
  topics: FacetBucket[];
  tags: FacetBucket[];
  difficulties: FacetBucket[];
  questionTypes: FacetBucket[];
}

interface CustomFilterState {
  exams: string[];
  subjects: string[];
  topics: string[];
  tags: string[];
  tagMatchMode: "any" | "all";
  difficulties: string[];
  questionTypes: string[];
  userStatus: "all" | "unattempted" | "missed_before" | "in_error_notebook";
  search: string;
}

const EMPTY_CUSTOM_FILTER: CustomFilterState = {
  exams: [],
  subjects: [],
  topics: [],
  tags: [],
  tagMatchMode: "any",
  difficulties: [],
  questionTypes: [],
  userStatus: "all",
  search: "",
};

export const ACTIVE_PRACTICE_STORAGE_KEY = "folio_active_practice_session_v1";

function filterQuizTree(nodes: TreeNode[], q: string): TreeNode[] {
  if (!q) return nodes;
  const out: TreeNode[] = [];
  for (const node of nodes) {
    if (node.nodeType === "FILE") {
      if (
        node.name.toLowerCase().includes(q) ||
        node.path.toLowerCase().includes(q)
      ) {
        out.push(node);
      }
    } else {
      const folderMatch = node.name.toLowerCase().includes(q);
      const children = filterQuizTree(node.children || [], q);
      if (folderMatch || children.length > 0) {
        out.push({
          ...node,
          children: folderMatch && children.length === 0 ? node.children : children,
        });
      }
    }
  }
  return out;
}

function collectFilePaths(node: TreeNode): string[] {
  if (node.nodeType === "FILE") return [node.path];
  const paths: string[] = [];
  for (const child of node.children || []) {
    paths.push(...collectFilePaths(child));
  }
  return paths;
}

function ModalTreeBranch({
  node,
  repoSlug,
  noteMetaMap,
  selectedKeys,
  onToggleFiles,
  forceExpand,
  depth = 0,
}: {
  node: TreeNode;
  repoSlug: string;
  noteMetaMap: Record<string, QuizNoteMeta>;
  selectedKeys: Set<string>;
  onToggleFiles: (keys: string[], select: boolean) => void;
  forceExpand: boolean | null;
  depth?: number;
}) {
  const [expanded, setExpanded] = useState(false);
  const isOpen = forceExpand !== null ? forceExpand : expanded;

  if (node.nodeType === "FILE") {
    const key = `${repoSlug}::${node.path}`;
    const checked = selectedKeys.has(key);
    const meta = noteMetaMap[node.path];

    return (
      <label
        className={`flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg cursor-pointer transition-colors ${
          checked
            ? "bg-primary-fixed/40 text-on-surface"
            : "hover:bg-surface-container text-on-surface-variant hover:text-on-surface"
        }`}
        style={{ paddingLeft: `${depth * 16 + 10}px` }}
      >
        <div className="flex items-center gap-2 min-w-0 flex-1">
          <input
            type="checkbox"
            checked={checked}
            onChange={(e) => onToggleFiles([key], e.target.checked)}
            className="w-4 h-4 rounded accent-primary shrink-0 cursor-pointer"
          />
          <span className="material-symbols-outlined text-[16px] text-primary shrink-0">
            description
          </span>
          <span className="text-xs font-medium truncate">
            {meta?.title || node.displayName}
          </span>
        </div>
        {meta && (
          <span className="text-[11px] font-mono px-1.5 py-0.5 rounded bg-surface-container-low text-on-surface-variant shrink-0">
            {meta.questionCount} Qs
          </span>
        )}
      </label>
    );
  }

  const descendantPaths = collectFilePaths(node);
  const descendantKeys = descendantPaths.map((p) => `${repoSlug}::${p}`);
  const selectedInFolder = descendantKeys.filter((k) => selectedKeys.has(k)).length;
  const allSelected =
    descendantKeys.length > 0 && selectedInFolder === descendantKeys.length;
  const someSelected = selectedInFolder > 0 && !allSelected;
  const totalFolderQs = descendantPaths.reduce(
    (sum, p) => sum + (noteMetaMap[p]?.questionCount || 0),
    0
  );

  return (
    <div>
      <div
        className="flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg hover:bg-surface-container transition-colors"
        style={{ paddingLeft: `${depth * 16 + 6}px` }}
      >
        <div className="flex items-center gap-1.5 min-w-0 flex-1">
          <button
            type="button"
            onClick={() => setExpanded((prev) => !prev)}
            className="p-0.5 rounded hover:bg-surface-container-high text-on-surface-variant shrink-0"
            aria-label={isOpen ? "Collapse folder" : "Expand folder"}
          >
            <span className="material-symbols-outlined text-[16px]">
              {isOpen ? "expand_more" : "chevron_right"}
            </span>
          </button>
          <button
            type="button"
            onClick={() => onToggleFiles(descendantKeys, !allSelected)}
            className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 transition-colors ${
              allSelected
                ? "bg-primary border-primary text-on-primary"
                : someSelected
                  ? "bg-primary/20 border-primary text-primary"
                  : "border-outline-variant bg-surface-container-lowest"
            }`}
            aria-label={`Select all notes in ${node.displayName}`}
          >
            {allSelected && (
              <span className="material-symbols-outlined text-[13px] font-bold">
                check
              </span>
            )}
            {someSelected && (
              <span className="material-symbols-outlined text-[13px] font-bold">
                remove
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => setExpanded((prev) => !prev)}
            className="flex items-center gap-1.5 min-w-0 flex-1 text-left"
          >
            <span
              className="material-symbols-outlined text-[16px] text-primary shrink-0"
              style={{ fontVariationSettings: "'FILL' 1" }}
            >
              {isOpen ? "folder_open" : "folder"}
            </span>
            <span className="text-xs font-semibold text-on-surface truncate">
              {node.displayName}
            </span>
          </button>
        </div>
        <div className="flex items-center gap-1.5 shrink-0 text-[11px] text-on-surface-variant font-mono">
          <span>{descendantKeys.length}n</span>
          <span>•</span>
          <span>{totalFolderQs} Qs</span>
        </div>
      </div>

      {isOpen && node.children && node.children.length > 0 && (
        <div className="mt-0.5 space-y-0.5">
          {node.children.map((child) => (
            <ModalTreeBranch
              key={child.path}
              node={child}
              repoSlug={repoSlug}
              noteMetaMap={noteMetaMap}
              selectedKeys={selectedKeys}
              onToggleFiles={onToggleFiles}
              forceExpand={forceExpand}
              depth={depth + 1}
            />
          ))}
        </div>
      )}
    </div>
  );
}

export function PracticeLaunchpad({
  errorSummary,
}: {
  errorSummary: { dueCount: number; reviewCount: number; masteredCount: number };
}) {
  const router = useRouter();
  const [modalMode, setModalMode] = useState<PracticeMode | null>(null);
  const [modalStep, setModalStep] = useState<"select" | "configure">("select");
  const [selectSource, setSelectSource] = useState<"notes" | "filter">("notes");
  const [repos, setRepos] = useState<QuizRepoTree[]>([]);
  const [loadingTree, setLoadingTree] = useState(false);
  const [treeError, setTreeError] = useState<string | null>(null);

  const [facets, setFacets] = useState<QuestionBankFacets | null>(null);
  const [loadingFacets, setLoadingFacets] = useState(false);
  const [customFilter, setCustomFilter] = useState<CustomFilterState>(EMPTY_CUSTOM_FILTER);
  const [filterMatchCount, setFilterMatchCount] = useState<number | null>(null);
  const [countingFilter, setCountingFilter] = useState(false);
  const [topicFilterQuery, setTopicFilterQuery] = useState("");

  const [filterText, setFilterText] = useState("");
  const [forceExpand, setForceExpand] = useState<boolean | null>(null);
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(new Set());

  // Configuration state
  const [questionCount, setQuestionCount] = useState<number>(25);
  const [durationMinutes, setDurationMinutes] = useState<number>(30);
  const [negativeMarking, setNegativeMarking] = useState<number>(0);
  const [launching, setLaunching] = useState(false);
  const [launchError, setLaunchError] = useState<string | null>(null);

  const loadQuizTree = useCallback(async () => {
    setLoadingTree(true);
    setTreeError(null);
    try {
      if (typeof navigator !== "undefined" && !navigator.onLine) {
        const offlineTree = await buildOfflineQuizNotesTrees();
        setRepos(offlineTree.repos || []);
        return;
      }
      try {
        const res = await fetch("/api/practice/notes-tree", { cache: "no-store" });
        if (!res.ok) {
          throw new Error(`Failed to load notes tree (${res.status})`);
        }
        const data = (await res.json()) as { repos: QuizRepoTree[] };
        setRepos(data.repos || []);
      } catch (onlineErr) {
        const offlineTree = await buildOfflineQuizNotesTrees();
        if (offlineTree.repos.length > 0) {
          setRepos(offlineTree.repos);
        } else {
          throw onlineErr;
        }
      }
    } catch (err) {
      setTreeError(
        err instanceof Error ? err.message : "Could not load quiz-linked notes."
      );
    } finally {
      setLoadingTree(false);
    }
  }, []);

  const openModal = (mode: PracticeMode) => {
    setModalMode(mode);
    setModalStep("select");
    setLaunchError(null);
    setFilterText("");
    setForceExpand(null);
    if (repos.length === 0) {
      void loadQuizTree();
    }
  };

  const closeModal = () => {
    if (launching) return;
    setModalMode(null);
  };

  useEffect(() => {
    if (!modalMode) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeModal();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  const handleToggleFiles = useCallback((keys: string[], select: boolean) => {
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      for (const k of keys) {
        if (select) next.add(k);
        else next.delete(k);
      }
      return next;
    });
  }, []);

  const allKeys = useMemo(() => {
    const list: string[] = [];
    for (const r of repos) {
      for (const p of Object.keys(r.noteMetaMap)) {
        list.push(`${r.slug}::${p}`);
      }
    }
    return list;
  }, [repos]);

  const { selectedCount, totalQuestionsPool, selectionsPayload } = useMemo(() => {
    const distinctTopicIds = new Set<string>();
    const distinctUnitIds = new Set<string>();
    const payload: Array<{ repoSlug: string; path: string }> = [];
    let fallbackSum = 0;

    // Count unique question pools accurately across selected notes
    for (const r of repos) {
      for (const [notePath, meta] of Object.entries(r.noteMetaMap)) {
        if (!selectedKeys.has(`${r.slug}::${notePath}`)) continue;
        payload.push({ repoSlug: r.slug, path: notePath });
        const hasIds = meta.subUnitIds.length > 0 || meta.unitIds.length > 0;
        if (hasIds) {
          let addedNew = false;
          for (const tid of meta.subUnitIds) {
            if (!distinctTopicIds.has(tid)) {
              distinctTopicIds.add(tid);
              addedNew = true;
            }
          }
          for (const uid of meta.unitIds) {
            if (!distinctUnitIds.has(uid)) {
              distinctUnitIds.add(uid);
              addedNew = true;
            }
          }
          if (addedNew) fallbackSum += meta.questionCount;
        }
      }
    }

    return {
      selectedCount: payload.length,
      totalQuestionsPool: fallbackSum,
      selectionsPayload: payload,
    };
  }, [repos, selectedKeys]);

  const loadFacets = useCallback(async () => {
    if (facets || loadingFacets) return;
    setLoadingFacets(true);
    try {
      const res = await fetch("/api/quizzes/query?facets=1", { cache: "no-store" });
      if (res.ok) {
        const json = (await res.json()) as { facets: QuestionBankFacets };
        setFacets(json.facets);
        setFilterMatchCount(json.facets.totalQuestions);
      }
    } catch {
      // ignore offline
    } finally {
      setLoadingFacets(false);
    }
  }, [facets, loadingFacets]);

  useEffect(() => {
    if (modalMode && selectSource === "filter") {
      void loadFacets();
    }
  }, [modalMode, selectSource, loadFacets]);

  useEffect(() => {
    if (!modalMode || selectSource !== "filter") return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      setCountingFilter(true);
      try {
        const res = await fetch("/api/quizzes/query", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            ...customFilter,
            limit: 1,
          }),
        });
        if (res.ok && !cancelled) {
          const json = (await res.json()) as { totalAvailable: number };
          setFilterMatchCount(json.totalAvailable);
        }
      } catch {
        // ignore
      } finally {
        if (!cancelled) setCountingFilter(false);
      }
    }, 180);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [modalMode, selectSource, customFilter]);

  const toggleFilterValue = (
    field: "exams" | "subjects" | "topics" | "tags" | "difficulties" | "questionTypes",
    val: string
  ) => {
    setCustomFilter((prev) => {
      const exists = prev[field].includes(val);
      return {
        ...prev,
        [field]: exists ? prev[field].filter((x) => x !== val) : [...prev[field], val],
      };
    });
  };

  const activePoolCount =
    selectSource === "filter" ? filterMatchCount ?? 0 : totalQuestionsPool;
  const canProceed =
    selectSource === "filter" ? activePoolCount > 0 : selectedCount > 0;

  // Keep questionCount bounded cleanly whenever entering step 2
  const proceedToConfigure = () => {
    if (!canProceed) return;
    setQuestionCount((prev) => {
      const cap = Math.max(1, activePoolCount);
      return Math.min(cap, Math.max(1, prev || 25));
    });
    setLaunchError(null);
    setModalStep("configure");
  };

  const handleLaunch = async () => {
    if (!modalMode) return;
    if (selectSource === "notes" && selectionsPayload.length === 0) return;
    if (selectSource === "filter" && activePoolCount === 0) return;
    setLaunching(true);
    setLaunchError(null);
    const targetCount = Math.max(1, Math.min(activePoolCount || 500, questionCount));
    try {
      let data: {
        selectedNotes: Array<{ repoId: string; repoSlug: string; path: string; title: string }>;
        questions: unknown[];
        totalAvailable: number;
      };

      if (selectSource === "filter") {
        const res = await fetch("/api/practice/start", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            filter: customFilter,
            questionCount: targetCount,
            shuffle: true,
          }),
        });
        const json = await res.json();
        if (!res.ok) {
          throw new Error(json.error || "Failed to generate custom filter session.");
        }
        data = json;
      } else if (typeof navigator !== "undefined" && !navigator.onLine) {
        data = await buildOfflinePracticeSession({
          selections: selectionsPayload,
          count: targetCount,
          shuffle: true,
        });
      } else {
        try {
          const res = await fetch("/api/practice/start", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              selections: selectionsPayload,
              questionCount: targetCount,
              shuffle: true,
            }),
          });
          const json = await res.json();
          if (!res.ok) {
            throw new Error(json.error || "Failed to generate practice session.");
          }
          data = json;
        } catch (onlineErr) {
          const offlineData = await buildOfflinePracticeSession({
            selections: selectionsPayload,
            count: targetCount,
            shuffle: true,
          });
          if (offlineData.questions.length > 0) {
            data = offlineData;
          } else {
            throw onlineErr;
          }
        }
      }

      const sessionPayload = {
        mode: modalMode,
        durationMinutes: modalMode === "timed_exam" ? durationMinutes : null,
        negativeMarking: modalMode === "timed_exam" ? negativeMarking : 0,
        selectedNotes: data.selectedNotes,
        questions: data.questions,
        totalAvailable: data.totalAvailable,
        createdAt: new Date().toISOString(),
      };
      sessionStorage.setItem(
        ACTIVE_PRACTICE_STORAGE_KEY,
        JSON.stringify(sessionPayload)
      );
      setModalMode(null);
      router.push("/practice");
    } catch (err) {
      setLaunchError(
        err instanceof Error ? err.message : "Could not start session."
      );
    } finally {
      setLaunching(false);
    }
  };

  const qNormalized = filterText.trim().toLowerCase();

  return (
    <>
      <section className="flex flex-col gap-space-sm" id="sec-practice">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <div className="flex items-center gap-2">
            <h2 className="font-headline-sm text-headline-sm text-on-surface">
              Mock Tests &amp; Practice
            </h2>
            <span className="font-ui-label-sm text-[11px] text-primary bg-primary-fixed px-2 py-0.5 rounded-full">
              Quiz Studio
            </span>
          </div>
          {errorSummary.masteredCount > 0 && (
            <span className="text-xs font-ui-label-sm text-emerald-700 dark:text-emerald-300 bg-emerald-500/10 px-2.5 py-0.5 rounded-full">
              {errorSummary.masteredCount} mistakes mastered
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-space-md items-stretch">
          {/* Option 1: Start a Mock Test */}
          <button
            type="button"
            onClick={() => openModal("timed_exam")}
            className="text-left bg-surface-container-lowest rounded-xl p-space-md shadow-sm border border-outline-variant/40 hover:border-primary/50 hover:bg-surface-container-low/40 transition-all flex flex-col justify-between gap-space-sm group"
          >
            <div className="flex flex-col gap-space-xs">
              <div className="flex items-center justify-between">
                <div className="w-10 h-10 rounded-xl bg-primary-fixed text-on-primary-fixed flex items-center justify-center">
                  <span className="material-symbols-outlined text-[20px]">
                    timer
                  </span>
                </div>
                <span className="material-symbols-outlined text-[18px] text-on-surface-variant group-hover:text-primary group-hover:translate-x-0.5 transition-all">
                  arrow_forward
                </span>
              </div>
              <h3 className="font-headline-sm text-headline-sm text-on-surface mt-1">
                Start a Mock Test
              </h3>
              <p className="font-body-sm text-body-sm text-on-surface-variant">
                Timed exam simulation with question palette, mark for review &amp; optional negative marking.
              </p>
            </div>
            <div className="pt-space-xs border-t border-outline-variant/30 text-[11px] font-ui-label-sm text-primary font-semibold">
              Select notes &amp; duration →
            </div>
          </button>

          {/* Option 2: Start a Quiz */}
          <button
            type="button"
            onClick={() => openModal("instant_quiz")}
            className="text-left bg-surface-container-lowest rounded-xl p-space-md shadow-sm border border-outline-variant/40 hover:border-secondary/50 hover:bg-surface-container-low/40 transition-all flex flex-col justify-between gap-space-sm group"
          >
            <div className="flex flex-col gap-space-xs">
              <div className="flex items-center justify-between">
                <div className="w-10 h-10 rounded-xl bg-secondary-fixed text-on-secondary-fixed flex items-center justify-center">
                  <span className="material-symbols-outlined text-[20px]">
                    bolt
                  </span>
                </div>
                <span className="material-symbols-outlined text-[18px] text-on-surface-variant group-hover:text-secondary group-hover:translate-x-0.5 transition-all">
                  arrow_forward
                </span>
              </div>
              <h3 className="font-headline-sm text-headline-sm text-on-surface mt-1">
                Start a Quiz
              </h3>
              <p className="font-body-sm text-body-sm text-on-surface-variant">
                Untimed topic drill across one or multiple notes with instant answer explanations.
              </p>
            </div>
            <div className="pt-space-xs border-t border-outline-variant/30 text-[11px] font-ui-label-sm text-secondary font-semibold">
              Select notes &amp; questions →
            </div>
          </button>

          {/* Option 3: Open Error Notebook */}
          <Link
            href="/error-notebook"
            className="text-left bg-surface-container-lowest rounded-xl p-space-md shadow-sm border border-outline-variant/40 hover:border-tertiary/50 hover:bg-surface-container-low/40 transition-all flex flex-col justify-between gap-space-sm group"
          >
            <div className="flex flex-col gap-space-xs">
              <div className="flex items-center justify-between gap-2">
                <div className="w-10 h-10 rounded-xl bg-tertiary-fixed text-on-tertiary-fixed flex items-center justify-center">
                  <span className="material-symbols-outlined text-[20px]">
                    menu_book
                  </span>
                </div>
                {errorSummary.dueCount > 0 ? (
                  <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-rose-500/15 text-rose-700 dark:text-rose-300">
                    {errorSummary.dueCount} Due
                  </span>
                ) : (
                  <span className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-surface-container text-on-surface-variant">
                    {errorSummary.reviewCount} Active
                  </span>
                )}
              </div>
              <h3 className="font-headline-sm text-headline-sm text-on-surface mt-1">
                Open Error Notebook
              </h3>
              <p className="font-body-sm text-body-sm text-on-surface-variant">
                SM-2 spaced repetition re-practice for missed questions. Mastered after 3-in-a-row.
              </p>
            </div>
            <div className="pt-space-xs border-t border-outline-variant/30 flex items-center justify-between text-[11px] font-ui-label-sm text-tertiary font-semibold">
              <span>{errorSummary.reviewCount} in review queue</span>
              <span className="material-symbols-outlined text-[16px] group-hover:translate-x-0.5 transition-transform">
                arrow_forward
              </span>
            </div>
          </Link>
        </div>
      </section>

      {/* Selection & Configuration Modal */}
      {modalMode && (
        <div
          className="fixed inset-0 z-[100] bg-on-surface/50 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6"
          onClick={closeModal}
        >
          <div
            className="w-full max-w-2xl max-h-[88vh] bg-surface-container-lowest rounded-2xl border border-outline-variant/40 shadow-2xl flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="px-4 sm:px-6 py-4 border-b border-outline-variant/30 flex items-center justify-between gap-3 bg-surface-container-low/50 shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-primary-fixed text-on-primary-fixed flex items-center justify-center shrink-0">
                  <span className="material-symbols-outlined text-[19px]">
                    {modalMode === "timed_exam" ? "timer" : "bolt"}
                  </span>
                </div>
                <div className="min-w-0">
                  <h2 className="font-headline-sm text-base font-semibold text-on-surface truncate">
                    {modalMode === "timed_exam"
                      ? "Configure Mock Test"
                      : "Configure Practice Quiz"}
                  </h2>
                  <p className="text-xs text-on-surface-variant">
                    {modalStep === "select"
                      ? "Step 1 of 2 — Pick study notes from your vaults"
                      : "Step 2 of 2 — Set question count and rules"}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={closeModal}
                className="p-2 rounded-lg text-on-surface-variant hover:bg-surface-container hover:text-on-surface transition-colors"
                aria-label="Close modal"
              >
                <span className="material-symbols-outlined text-[20px]">close</span>
              </button>
            </div>

            {/* Modal Body */}
            {modalStep === "select" ? (
              <div className="flex-1 flex flex-col min-h-0">
                {/* Source Mode Switcher: Notes & Folders vs Custom Filter */}
                <div className="px-4 sm:px-6 pt-3 pb-2 border-b border-outline-variant/20 bg-surface-container-low/40 flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setSelectSource("notes")}
                    className={`flex-1 py-2 px-3 rounded-xl text-xs font-semibold transition-colors flex items-center justify-center gap-1.5 ${
                      selectSource === "notes"
                        ? "bg-primary text-on-primary shadow-sm"
                        : "bg-surface-container text-on-surface-variant hover:text-on-surface"
                    }`}
                  >
                    <span className="material-symbols-outlined text-[15px]">folder_open</span>
                    <span>By Notes &amp; Folders</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectSource("filter")}
                    className={`flex-1 py-2 px-3 rounded-xl text-xs font-semibold transition-colors flex items-center justify-center gap-1.5 ${
                      selectSource === "filter"
                        ? "bg-primary text-on-primary shadow-sm"
                        : "bg-surface-container text-on-surface-variant hover:text-on-surface"
                    }`}
                  >
                    <span className="material-symbols-outlined text-[15px]">tune</span>
                    <span>Custom Filter</span>
                  </button>
                </div>

                {selectSource === "filter" ? (
                  <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-4 space-y-4">
                    {loadingFacets && !facets ? (
                      <div className="py-12 text-center text-xs text-on-surface-variant">
                        Loading global question bank facets...
                      </div>
                    ) : !facets ? (
                      <div className="py-12 text-center text-xs text-on-surface-variant">
                        Custom Filter requires an online connection.
                      </div>
                    ) : (
                      <>
                        <div className="flex items-center justify-between gap-2">
                          <div className="relative flex-1">
                            <span className="material-symbols-outlined text-[16px] text-on-surface-variant absolute left-3 top-1/2 -translate-y-1/2">
                              search
                            </span>
                            <input
                              type="text"
                              value={customFilter.search}
                              onChange={(e) =>
                                setCustomFilter((p) => ({ ...p, search: e.target.value }))
                              }
                              placeholder="Search question stems or explanations..."
                              className="w-full pl-9 pr-3 py-2 rounded-xl bg-surface-container-low border border-outline-variant/50 text-xs text-on-surface focus:outline-none focus:border-primary"
                            />
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              setCustomFilter(EMPTY_CUSTOM_FILTER);
                              setTopicFilterQuery("");
                            }}
                            className="px-3 py-2 rounded-xl text-xs font-medium bg-surface-container hover:bg-surface-container-high text-on-surface-variant"
                          >
                            Reset
                          </button>
                        </div>

                        {/* Exam Filter */}
                        {facets.exams.length > 0 && (
                          <div className="space-y-1.5">
                            <p className="text-[11px] font-semibold uppercase tracking-wider text-on-surface-variant">
                              Exam
                            </p>
                            <div className="flex flex-wrap gap-1.5">
                              {facets.exams.map((b) => {
                                const active = customFilter.exams.includes(b.value);
                                return (
                                  <button
                                    key={b.value}
                                    type="button"
                                    onClick={() => toggleFilterValue("exams", b.value)}
                                    className={`px-2.5 py-1 rounded-lg text-[11px] font-medium border transition-colors ${
                                      active
                                        ? "bg-primary text-on-primary border-primary"
                                        : "bg-surface-container-lowest border-outline-variant/40 text-on-surface hover:bg-surface-container"
                                    }`}
                                  >
                                    {b.value} <span className="opacity-70">({b.count})</span>
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        )}

                        {/* Subject Filter */}
                        {facets.subjects.length > 0 && (
                          <div className="space-y-1.5">
                            <p className="text-[11px] font-semibold uppercase tracking-wider text-on-surface-variant">
                              Subject / Unit
                            </p>
                            <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto">
                              {facets.subjects.map((b) => {
                                const active = customFilter.subjects.includes(b.value);
                                return (
                                  <button
                                    key={b.value}
                                    type="button"
                                    onClick={() => toggleFilterValue("subjects", b.value)}
                                    className={`px-2.5 py-1 rounded-lg text-[11px] font-medium border transition-colors ${
                                      active
                                        ? "bg-primary text-on-primary border-primary"
                                        : "bg-surface-container-lowest border-outline-variant/40 text-on-surface hover:bg-surface-container"
                                    }`}
                                  >
                                    {b.value} <span className="opacity-70">({b.count})</span>
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        )}

                        {/* Topic Filter */}
                        {facets.topics.length > 0 && (
                          <div className="space-y-1.5">
                            <div className="flex items-center justify-between gap-2">
                              <p className="text-[11px] font-semibold uppercase tracking-wider text-on-surface-variant">
                                Topic
                              </p>
                              <input
                                type="text"
                                value={topicFilterQuery}
                                onChange={(e) => setTopicFilterQuery(e.target.value)}
                                placeholder="Filter topics..."
                                className="px-2 py-0.5 rounded-lg bg-surface-container-low border border-outline-variant/40 text-[11px] text-on-surface focus:outline-none focus:border-primary w-40"
                              />
                            </div>
                            <div className="flex flex-wrap gap-1.5 max-h-32 overflow-y-auto">
                              {facets.topics
                                .filter(
                                  (b) =>
                                    !topicFilterQuery.trim() ||
                                    b.value
                                      .toLowerCase()
                                      .includes(topicFilterQuery.trim().toLowerCase())
                                )
                                .slice(0, 60)
                                .map((b) => {
                                  const active = customFilter.topics.includes(b.value);
                                  return (
                                    <button
                                      key={b.value}
                                      type="button"
                                      onClick={() => toggleFilterValue("topics", b.value)}
                                      className={`px-2.5 py-1 rounded-lg text-[11px] font-medium border transition-colors ${
                                        active
                                          ? "bg-primary text-on-primary border-primary"
                                          : "bg-surface-container-lowest border-outline-variant/40 text-on-surface hover:bg-surface-container"
                                      }`}
                                    >
                                      {b.value} <span className="opacity-70">({b.count})</span>
                                    </button>
                                  );
                                })}
                            </div>
                          </div>
                        )}

                        {/* Question Type & Difficulty */}
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <div className="space-y-1.5">
                            <p className="text-[11px] font-semibold uppercase tracking-wider text-on-surface-variant">
                              Question Type
                            </p>
                            <div className="flex flex-wrap gap-1.5">
                              {facets.questionTypes.map((b) => {
                                const active = customFilter.questionTypes.includes(b.value);
                                return (
                                  <button
                                    key={b.value}
                                    type="button"
                                    onClick={() => toggleFilterValue("questionTypes", b.value)}
                                    className={`px-2.5 py-1 rounded-lg text-[11px] font-medium border transition-colors ${
                                      active
                                        ? "bg-primary text-on-primary border-primary"
                                        : "bg-surface-container-lowest border-outline-variant/40 text-on-surface hover:bg-surface-container"
                                    }`}
                                  >
                                    {b.value.toUpperCase()} ({b.count})
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                          <div className="space-y-1.5">
                            <p className="text-[11px] font-semibold uppercase tracking-wider text-on-surface-variant">
                              Difficulty
                            </p>
                            <div className="flex flex-wrap gap-1.5">
                              {facets.difficulties.map((b) => {
                                const active = customFilter.difficulties.includes(b.value);
                                return (
                                  <button
                                    key={b.value}
                                    type="button"
                                    onClick={() => toggleFilterValue("difficulties", b.value)}
                                    className={`px-2.5 py-1 rounded-lg text-[11px] font-medium border transition-colors capitalize ${
                                      active
                                        ? "bg-primary text-on-primary border-primary"
                                        : "bg-surface-container-lowest border-outline-variant/40 text-on-surface hover:bg-surface-container"
                                    }`}
                                  >
                                    {b.value} ({b.count})
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        </div>

                        {/* User History Status */}
                        <div className="space-y-1.5">
                          <p className="text-[11px] font-semibold uppercase tracking-wider text-on-surface-variant">
                            Attempt History
                          </p>
                          <div className="flex flex-wrap gap-1.5">
                            {(
                              [
                                { id: "all", label: "All Questions" },
                                { id: "unattempted", label: "Unattempted Only" },
                                { id: "missed_before", label: "Previously Missed" },
                                { id: "in_error_notebook", label: "In Error Notebook" },
                              ] as const
                            ).map((opt) => (
                              <button
                                key={opt.id}
                                type="button"
                                onClick={() =>
                                  setCustomFilter((p) => ({ ...p, userStatus: opt.id }))
                                }
                                className={`px-2.5 py-1 rounded-lg text-[11px] font-medium border transition-colors ${
                                  customFilter.userStatus === opt.id
                                    ? "bg-primary text-on-primary border-primary"
                                    : "bg-surface-container-lowest border-outline-variant/40 text-on-surface hover:bg-surface-container"
                                }`}
                              >
                                {opt.label}
                              </button>
                            ))}
                          </div>
                        </div>

                        {/* Tags */}
                        {facets.tags.length > 0 && (
                          <div className="space-y-1.5">
                            <div className="flex items-center justify-between">
                              <p className="text-[11px] font-semibold uppercase tracking-wider text-on-surface-variant">
                                Tags
                              </p>
                              <div className="flex items-center gap-1 text-[10px]">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setCustomFilter((p) => ({ ...p, tagMatchMode: "any" }))
                                  }
                                  className={`px-2 py-0.5 rounded ${
                                    customFilter.tagMatchMode === "any"
                                      ? "bg-primary text-on-primary"
                                      : "bg-surface-container text-on-surface-variant"
                                  }`}
                                >
                                  Match Any
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setCustomFilter((p) => ({ ...p, tagMatchMode: "all" }))
                                  }
                                  className={`px-2 py-0.5 rounded ${
                                    customFilter.tagMatchMode === "all"
                                      ? "bg-primary text-on-primary"
                                      : "bg-surface-container text-on-surface-variant"
                                  }`}
                                >
                                  Match All
                                </button>
                              </div>
                            </div>
                            <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto">
                              {facets.tags.slice(0, 50).map((b) => {
                                const active = customFilter.tags.includes(b.value);
                                return (
                                  <button
                                    key={b.value}
                                    type="button"
                                    onClick={() => toggleFilterValue("tags", b.value)}
                                    className={`px-2 py-0.5 rounded-lg text-[11px] font-mono border transition-colors ${
                                      active
                                        ? "bg-primary text-on-primary border-primary"
                                        : "bg-surface-container-lowest border-outline-variant/40 text-on-surface hover:bg-surface-container"
                                    }`}
                                  >
                                    #{b.value} ({b.count})
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        )}
                      </>
                    )}
                  </div>
                ) : (
                  <>
                    {/* Search + Bulk Actions */}
                    <div className="px-4 sm:px-6 py-3 border-b border-outline-variant/25 space-y-2 shrink-0">
                  <div className="flex items-center gap-2">
                    <div className="relative flex-1">
                      <span className="material-symbols-outlined text-[18px] text-on-surface-variant absolute left-3 top-1/2 -translate-y-1/2">
                        search
                      </span>
                      <input
                        type="text"
                        value={filterText}
                        onChange={(e) => setFilterText(e.target.value)}
                        placeholder="Filter quiz-linked notes or folders..."
                        className="w-full pl-9 pr-3 py-2 rounded-xl bg-surface-container-low border border-outline-variant/40 text-xs text-on-surface placeholder:text-on-surface-variant focus:outline-none focus:border-primary"
                      />
                    </div>
                  </div>
                  <div className="flex items-center justify-between gap-2 text-[11px] font-ui-label-sm">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setForceExpand(true)}
                        className="px-2 py-1 rounded-lg bg-surface-container hover:bg-surface-container-high text-on-surface-variant hover:text-on-surface"
                      >
                        Expand all
                      </button>
                      <button
                        type="button"
                        onClick={() => setForceExpand(false)}
                        className="px-2 py-1 rounded-lg bg-surface-container hover:bg-surface-container-high text-on-surface-variant hover:text-on-surface"
                      >
                        Collapse all
                      </button>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleToggleFiles(allKeys, true)}
                        className="text-primary hover:underline font-medium"
                      >
                        Select all
                      </button>
                      <span className="text-outline-variant">|</span>
                      <button
                        type="button"
                        onClick={() => setSelectedKeys(new Set())}
                        className="text-on-surface-variant hover:underline"
                      >
                        Clear
                      </button>
                    </div>
                  </div>
                </div>

                {/* Folder Tree List */}
                <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-3 space-y-4">
                  {loadingTree ? (
                    <div className="py-12 text-center text-xs text-on-surface-variant">
                      Loading permitted notes with attached quizzes...
                    </div>
                  ) : treeError ? (
                    <div className="p-4 rounded-xl border border-error/40 bg-error-container/20 text-xs text-on-error-container flex items-center justify-between">
                      <span>{treeError}</span>
                      <button
                        type="button"
                        onClick={() => void loadQuizTree()}
                        className="underline font-semibold"
                      >
                        Retry
                      </button>
                    </div>
                  ) : repos.length === 0 ? (
                    <div className="py-10 text-center space-y-2">
                      <p className="text-sm font-medium text-on-surface">
                        No quiz-enabled notes found
                      </p>
                      <p className="text-xs text-on-surface-variant max-w-sm mx-auto">
                        Notes need <code className="font-mono">quiz_sub_unit_ids</code> or{" "}
                        <code className="font-mono">quiz_unit_ids</code> in their frontmatter with matching questions in Folio.
                      </p>
                    </div>
                  ) : (
                    repos.map((repo) => {
                      const filteredTree = filterQuizTree(repo.tree, qNormalized);
                      if (filteredTree.length === 0) return null;
                      return (
                        <div key={repo.id} className="space-y-1.5">
                          <div className="flex items-center justify-between px-2 py-1 rounded-lg bg-surface-container-low">
                            <div className="flex items-center gap-1.5 text-xs font-semibold text-on-surface">
                              <span className="material-symbols-outlined text-[16px] text-primary">
                                inventory_2
                              </span>
                              <span>{repo.name}</span>
                            </div>
                            <span className="text-[11px] font-mono text-on-surface-variant">
                              {repo.totalNotes} quiz notes
                            </span>
                          </div>
                          <div className="space-y-0.5">
                            {filteredTree.map((node) => (
                              <ModalTreeBranch
                                key={node.path}
                                node={node}
                                repoSlug={repo.slug}
                                noteMetaMap={repo.noteMetaMap}
                                selectedKeys={selectedKeys}
                                onToggleFiles={handleToggleFiles}
                                forceExpand={qNormalized ? true : forceExpand}
                              />
                            ))}
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
                  </>
                )}

                {/* Step 1 Footer */}
                <div className="px-4 sm:px-6 py-3.5 border-t border-outline-variant/30 bg-surface-container-low/50 flex items-center justify-between gap-3 shrink-0">
                  <div className="text-xs text-on-surface-variant">
                    {selectSource === "filter" ? (
                      <>
                        Matching pool:{" "}
                        <span className="font-mono text-primary font-semibold">
                          {countingFilter ? "..." : `${activePoolCount} Qs`}
                        </span>
                      </>
                    ) : (
                      <>
                        <span className="font-semibold text-on-surface">
                          {selectedCount}
                        </span>{" "}
                        {selectedCount === 1 ? "note" : "notes"} selected •{" "}
                        <span className="font-mono text-primary font-semibold">
                          {totalQuestionsPool} Qs
                        </span>{" "}
                        available
                      </>
                    )}
                  </div>
                  <button
                    type="button"
                    disabled={!canProceed}
                    onClick={proceedToConfigure}
                    className="px-4 py-2 min-h-[42px] rounded-xl bg-primary hover:bg-primary/90 text-on-primary text-xs font-semibold transition-colors disabled:opacity-40 flex items-center gap-1.5"
                  >
                    <span>Next: Configure</span>
                    <span className="material-symbols-outlined text-[16px]">
                      arrow_forward
                    </span>
                  </button>
                </div>
              </div>
            ) : (
              <div className="flex-1 flex flex-col justify-between overflow-y-auto">
                <div className="p-4 sm:p-6 space-y-5">
                  <div className="p-3.5 rounded-xl bg-surface-container-low/70 border border-outline-variant/30 flex items-center justify-between gap-2 text-xs">
                    <div>
                      <span className="font-semibold text-on-surface">
                        {selectSource === "filter"
                          ? "Custom Filter Query"
                          : `${selectedCount} selected ${selectedCount === 1 ? "note" : "notes"}`}
                      </span>
                      <span className="text-on-surface-variant">
                        {" "}• Pool size: {activePoolCount} unique questions
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setModalStep("select")}
                      className="text-primary hover:underline font-medium shrink-0"
                    >
                      {selectSource === "filter" ? "Edit filters" : "Change notes"}
                    </button>
                  </div>

                  {/* Question Count */}
                  <div className="space-y-2">
                    <label className="block text-xs font-semibold text-on-surface">
                      Number of Questions (Max {activePoolCount})
                    </label>
                    <div className="flex flex-wrap items-center gap-2">
                      {[10, 25, 50, 100].map((preset) => {
                        const val = Math.min(preset, activePoolCount);
                        if (val <= 0 || (preset > activePoolCount && preset !== 10)) {
                          return null;
                        }
                        return (
                          <button
                            key={preset}
                            type="button"
                            onClick={() => setQuestionCount(val)}
                            className={`px-3 py-1.5 rounded-xl text-xs font-medium border transition-colors ${
                              questionCount === val
                                ? "bg-primary text-on-primary border-primary"
                                : "bg-surface-container-lowest border-outline-variant/50 text-on-surface hover:bg-surface-container"
                            }`}
                          >
                            {val} Qs
                          </button>
                        );
                      })}
                      <button
                        type="button"
                        onClick={() => setQuestionCount(activePoolCount)}
                        className={`px-3 py-1.5 rounded-xl text-xs font-medium border transition-colors ${
                          questionCount === activePoolCount
                            ? "bg-primary text-on-primary border-primary"
                            : "bg-surface-container-lowest border-outline-variant/50 text-on-surface hover:bg-surface-container"
                        }`}
                      >
                        All ({activePoolCount})
                      </button>
                      <input
                        type="number"
                        min={1}
                        max={activePoolCount}
                        value={questionCount}
                        onChange={(e) =>
                          setQuestionCount(
                            Math.max(
                              1,
                              Math.min(
                                activePoolCount,
                                Number(e.target.value) || 1
                              )
                            )
                          )
                        }
                        className="w-24 px-3 py-1.5 rounded-xl bg-surface-container-low border border-outline-variant/50 text-xs font-mono text-on-surface focus:outline-none focus:border-primary"
                      />
                    </div>
                  </div>

                  {/* Mock Test Duration & Negative Marking */}
                  {modalMode === "timed_exam" && (
                    <>
                      <div className="space-y-2">
                        <label className="block text-xs font-semibold text-on-surface">
                          Max Duration (Minutes)
                        </label>
                        <div className="flex flex-wrap items-center gap-2">
                          {[15, 30, 60, 90, 120].map((mins) => (
                            <button
                              key={mins}
                              type="button"
                              onClick={() => setDurationMinutes(mins)}
                              className={`px-3 py-1.5 rounded-xl text-xs font-medium border transition-colors ${
                                durationMinutes === mins
                                  ? "bg-primary text-on-primary border-primary"
                                  : "bg-surface-container-lowest border-outline-variant/50 text-on-surface hover:bg-surface-container"
                              }`}
                            >
                              {mins} min
                            </button>
                          ))}
                          <input
                            type="number"
                            min={1}
                            max={300}
                            value={durationMinutes}
                            onChange={(e) =>
                              setDurationMinutes(
                                Math.max(1, Math.min(300, Number(e.target.value) || 1))
                              )
                            }
                            className="w-24 px-3 py-1.5 rounded-xl bg-surface-container-low border border-outline-variant/50 text-xs font-mono text-on-surface focus:outline-none focus:border-primary"
                          />
                        </div>
                      </div>

                      <div className="space-y-2">
                        <label className="block text-xs font-semibold text-on-surface">
                          Negative Marking (per incorrect answer)
                        </label>
                        <div className="flex flex-wrap items-center gap-2">
                          {[
                            { label: "None (0)", value: 0 },
                            { label: "-0.25", value: 0.25 },
                            { label: "-0.33 (1/3)", value: 0.33 },
                          ].map((opt) => (
                            <button
                              key={opt.value}
                              type="button"
                              onClick={() => setNegativeMarking(opt.value)}
                              className={`px-3 py-1.5 rounded-xl text-xs font-medium border transition-colors ${
                                negativeMarking === opt.value
                                  ? "bg-primary text-on-primary border-primary"
                                  : "bg-surface-container-lowest border-outline-variant/50 text-on-surface hover:bg-surface-container"
                              }`}
                            >
                              {opt.label}
                            </button>
                          ))}
                        </div>
                      </div>
                    </>
                  )}

                  {launchError && (
                    <div className="p-3 rounded-xl border border-error/40 bg-error-container/20 text-xs text-on-error-container">
                      {launchError}
                    </div>
                  )}
                </div>

                {/* Step 2 Footer */}
                <div className="px-4 sm:px-6 py-3.5 border-t border-outline-variant/30 bg-surface-container-low/50 flex items-center justify-between gap-3 shrink-0">
                  <button
                    type="button"
                    disabled={launching}
                    onClick={() => setModalStep("select")}
                    className="px-3.5 py-2 min-h-[42px] rounded-xl border border-outline-variant/60 bg-surface-container-lowest hover:bg-surface-container text-xs font-medium text-on-surface"
                  >
                    ← Back
                  </button>
                  <button
                    type="button"
                    disabled={launching}
                    onClick={() => void handleLaunch()}
                    className="px-5 py-2 min-h-[42px] rounded-xl bg-primary hover:bg-primary/90 text-on-primary text-xs font-semibold transition-colors shadow-sm disabled:opacity-50 flex items-center gap-1.5"
                  >
                    <span className="material-symbols-outlined text-[16px]">
                      play_arrow
                    </span>
                    <span>
                      {launching
                        ? "Preparing..."
                        : modalMode === "timed_exam"
                          ? `Start Mock Test (${durationMinutes}m)`
                          : "Start Quiz"}
                    </span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}

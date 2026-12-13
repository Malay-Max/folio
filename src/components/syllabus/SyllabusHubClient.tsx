"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ACTIVE_PRACTICE_STORAGE_KEY } from "@/components/practice/PracticeLaunchpad";
import type {
  QueriedSyllabusEntity,
  SyllabusEntityPlacement,
  SyllabusExamSummary,
  SyllabusExamTree,
} from "@/lib/db/syllabus-queries";

type HubTab = "exam" | "overlap";

const ENTITY_TYPE_LABELS: Record<string, string> = {
  author: "Author",
  text: "Text",
  concept: "Concept",
  unit_theme: "Unit",
  topic: "Topic",
};

function groupPlacementsByExam(
  placements: SyllabusEntityPlacement[]
): Array<{
  examSlug: string;
  shortName: string;
  examTitle: string;
  firstUnitId: string;
  locations: string[];
}> {
  const map = new Map<
    string,
    {
      examSlug: string;
      shortName: string;
      examTitle: string;
      firstUnitId: string;
      locations: string[];
    }
  >();
  for (const p of placements) {
    const existing = map.get(p.examSlug);
    const loc = [p.paper, p.unitTitle, p.subunitTitle]
      .filter(Boolean)
      .join(" → ");
    if (!existing) {
      map.set(p.examSlug, {
        examSlug: p.examSlug,
        shortName: p.shortName,
        examTitle: p.examTitle,
        firstUnitId: p.unitId,
        locations: loc ? [loc] : [],
      });
    } else if (loc && !existing.locations.includes(loc)) {
      existing.locations.push(loc);
    }
  }
  return Array.from(map.values());
}

export function SyllabusHubClient({
  initialExams,
  initialTree,
  initialExamSlug,
}: {
  initialExams: SyllabusExamSummary[];
  initialTree: SyllabusExamTree | null;
  initialExamSlug?: string | null;
}) {
  const router = useRouter();
  const [exams] = useState<SyllabusExamSummary[]>(initialExams);
  const [activeTab, setActiveTab] = useState<HubTab>("exam");
  const [selectedSlug, setSelectedSlug] = useState<string>(
    initialExamSlug || initialTree?.exam.slug || initialExams[0]?.slug || ""
  );
  const [treeCache, setTreeCache] = useState<Record<string, SyllabusExamTree>>(
    initialTree ? { [initialTree.exam.slug]: initialTree } : {}
  );
  const [loadingTree, setLoadingTree] = useState(false);

  // Filters within Exam Syllabus view
  const [selectedPaper, setSelectedPaper] = useState<string>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [onlyShared, setOnlyShared] = useState(false);
  const [expandedUnits, setExpandedUnits] = useState<Set<string>>(() => {
    const first = initialTree?.units[0]?.id;
    return first ? new Set([first]) : new Set();
  });
  const [highlightedUnitId, setHighlightedUnitId] = useState<string | null>(null);

  // Cross-exam explorer state
  const [overlapQuery, setOverlapQuery] = useState("");
  const [overlapTypeFilter, setOverlapTypeFilter] = useState<string>("all");
  const [overlapMinExams, setOverlapMinExams] = useState<number>(2);
  const [overlapExamSlugs, setOverlapExamSlugs] = useState<string[]>([]);
  const [overlapResults, setOverlapResults] = useState<QueriedSyllabusEntity[]>([]);
  const [overlapTotal, setOverlapTotal] = useState<number>(0);
  const [loadingOverlap, setLoadingOverlap] = useState(false);

  // Quick-practice launch state
  const [launchingPracticeKey, setLaunchingPracticeKey] = useState<string | null>(null);
  const [practiceError, setPracticeError] = useState<string | null>(null);

  const activeTree = selectedSlug ? treeCache[selectedSlug] ?? null : null;

  const prevInitialExamSlugRef = useRef<string | null | undefined>(initialExamSlug);

  const loadExamTree = useCallback(
    async (slug: string, focusUnitId?: string) => {
      if (!slug) return;
      setSelectedSlug(slug);
      setSelectedPaper("all");
      if (typeof window !== "undefined") {
        const nextUrl = `/syllabus?exam=${encodeURIComponent(slug)}`;
        if (window.location.pathname + window.location.search !== nextUrl) {
          window.history.replaceState(null, "", nextUrl);
        }
      }

      if (treeCache[slug]) {
        const units = treeCache[slug].units;
        if (focusUnitId) {
          setExpandedUnits((prev) => new Set([...prev, focusUnitId]));
          setHighlightedUnitId(focusUnitId);
        } else if (units.length > 0) {
          setExpandedUnits(new Set([units[0].id]));
        }
        return;
      }

      setLoadingTree(true);
      try {
        const res = await fetch(`/api/syllabus/${encodeURIComponent(slug)}`, {
          cache: "no-store",
        });
        if (res.ok) {
          const data = (await res.json()) as {
            exam: SyllabusExamSummary;
            papers: string[];
            units: SyllabusExamTree["units"];
          };
          const loaded: SyllabusExamTree = {
            exam: data.exam,
            papers: data.papers,
            units: data.units,
          };
          setTreeCache((prev) => ({ ...prev, [slug]: loaded }));
          if (focusUnitId) {
            setExpandedUnits((prev) => new Set([...prev, focusUnitId]));
            setHighlightedUnitId(focusUnitId);
          } else if (loaded.units.length > 0) {
            setExpandedUnits(new Set([loaded.units[0].id]));
          }
        }
      } finally {
        setLoadingTree(false);
      }
    },
    [treeCache]
  );

  useEffect(() => {
    if (
      initialExamSlug &&
      initialExamSlug !== prevInitialExamSlugRef.current
    ) {
      prevInitialExamSlugRef.current = initialExamSlug;
      void loadExamTree(initialExamSlug);
    }
  }, [initialExamSlug, loadExamTree]);

  useEffect(() => {
    if (!highlightedUnitId) return;
    const el = document.getElementById(`syllabus-unit-${highlightedUnitId}`);
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "start" });
    }
    const timer = window.setTimeout(() => setHighlightedUnitId(null), 2600);
    return () => window.clearTimeout(timer);
  }, [highlightedUnitId, activeTree]);

  const fetchOverlaps = useCallback(async () => {
    setLoadingOverlap(true);
    try {
      const res = await fetch("/api/syllabus/query", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          q: overlapQuery.trim() || undefined,
          entityTypes: overlapTypeFilter === "all" ? undefined : [overlapTypeFilter],
          examSlugs: overlapExamSlugs.length > 0 ? overlapExamSlugs : undefined,
          minExamCount: overlapMinExams,
          limit: 150,
        }),
      });
      if (res.ok) {
        const json = (await res.json()) as {
          totalMatching: number;
          entities: QueriedSyllabusEntity[];
        };
        setOverlapResults(json.entities || []);
        setOverlapTotal(json.totalMatching || 0);
      }
    } finally {
      setLoadingOverlap(false);
    }
  }, [overlapQuery, overlapTypeFilter, overlapMinExams, overlapExamSlugs]);

  useEffect(() => {
    if (activeTab !== "overlap") return;
    const t = window.setTimeout(() => {
      void fetchOverlaps();
    }, 180);
    return () => window.clearTimeout(t);
  }, [activeTab, fetchOverlaps]);

  const handleLaunchPractice = async (
    key: string,
    title: string,
    quizFilter: { topics?: string[]; tags?: string[]; search?: string }
  ) => {
    setLaunchingPracticeKey(key);
    setPracticeError(null);
    try {
      const res = await fetch("/api/practice/start", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          filter: quizFilter,
          questionCount: 50,
          shuffle: true,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error || "No matching questions available yet.");
      }
      const sessionPayload = {
        mode: "instant_quiz",
        durationMinutes: null,
        negativeMarking: 0,
        selectedNotes: [
          {
            repoId: "syllabus-hub",
            repoSlug: "syllabus-hub",
            path: key,
            title,
          },
        ],
        questions: json.questions,
        totalAvailable: json.totalAvailable,
        createdAt: new Date().toISOString(),
      };
      sessionStorage.setItem(
        ACTIVE_PRACTICE_STORAGE_KEY,
        JSON.stringify(sessionPayload)
      );
      router.push("/practice");
    } catch (err) {
      setPracticeError(
        err instanceof Error ? err.message : "Failed to start practice session."
      );
    } finally {
      setLaunchingPracticeKey(null);
    }
  };

  const handleJumpToPlacement = (examSlug: string, unitId: string) => {
    setActiveTab("exam");
    setSearchQuery("");
    setOnlyShared(false);
    void loadExamTree(examSlug, unitId);
  };

  const qNorm = searchQuery.trim().toLowerCase();

  const filteredUnits = useMemo(() => {
    if (!activeTree) return [];
    return activeTree.units
      .filter((u) => selectedPaper === "all" || u.paper === selectedPaper)
      .map((u) => {
        const unitShared = u.alsoIn.length > 0;
        const unitMatch =
          !qNorm ||
          u.title.toLowerCase().includes(qNorm) ||
          (u.entity?.name || "").toLowerCase().includes(qNorm);

        const matchingSubunits = u.subunits
          .map((sub) => {
            const subShared =
              sub.alsoIn.length > 0 ||
              sub.items.some((it) => it.alsoIn.length > 0);
            if (onlyShared && !subShared && !unitShared) return null;

            const filteredItems = sub.items.filter((it) => {
              if (onlyShared && it.alsoIn.length === 0 && sub.alsoIn.length === 0 && !unitShared) {
                return false;
              }
              if (!qNorm || unitMatch) return true;
              return (
                it.displayLabel.toLowerCase().includes(qNorm) ||
                it.entity.name.toLowerCase().includes(qNorm)
              );
            });

            const subMatchesText =
              !qNorm ||
              unitMatch ||
              sub.title.toLowerCase().includes(qNorm) ||
              sub.entity.name.toLowerCase().includes(qNorm) ||
              filteredItems.length > 0;

            if (!subMatchesText) return null;
            return {
              ...sub,
              items: qNorm && !unitMatch && !sub.title.toLowerCase().includes(qNorm)
                ? filteredItems
                : onlyShared && sub.alsoIn.length === 0 && !unitShared
                  ? filteredItems
                  : sub.items,
            };
          })
          .filter((x): x is NonNullable<typeof x> => x !== null);

        if (onlyShared && !unitShared && matchingSubunits.length === 0) {
          return null;
        }
        if (qNorm && !unitMatch && matchingSubunits.length === 0) {
          return null;
        }
        return {
          ...u,
          subunits: matchingSubunits,
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);
  }, [activeTree, selectedPaper, qNorm, onlyShared]);

  const toggleUnit = (unitId: string) => {
    setExpandedUnits((prev) => {
      const next = new Set(prev);
      if (next.has(unitId)) next.delete(unitId);
      else next.add(unitId);
      return next;
    });
  };

  const expandAll = () => {
    setExpandedUnits(new Set(filteredUnits.map((u) => u.id)));
  };

  const collapseAll = () => {
    setExpandedUnits(new Set());
  };

  return (
    <div className="px-4 md:px-space-lg py-space-md md:py-space-lg flex justify-center">
      <div className="w-full max-w-5xl space-y-space-md">
        {/* Header Card */}
        <section className="bg-surface-container-lowest rounded-xl border border-outline-variant/40 shadow-sm p-4 sm:p-space-lg space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-1">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="px-2.5 py-0.5 rounded-full bg-primary-fixed text-on-primary-fixed font-ui-label-sm text-[11px] font-semibold uppercase tracking-wider">
                  Relational Curriculum Graph
                </span>
                <span className="px-2.5 py-0.5 rounded-full bg-secondary-fixed/60 text-on-secondary-fixed font-ui-label-sm text-[11px] font-medium">
                  All Exams Visible • {exams.length} {exams.length === 1 ? "Exam" : "Exams"}
                </span>
              </div>
              <h1 className="font-headline-lg-mobile md:font-headline-lg text-headline-lg-mobile md:text-headline-lg text-on-surface">
                Exam Syllabus Hub
              </h1>
              <p className="font-body-sm text-on-surface-variant text-sm">
                Browse official exam syllabi, spot overlapping authors, prescribed texts, and concepts across exams, and jump directly into topic MCQs.
              </p>
            </div>

            {exams.length > 0 && (
              <div className="inline-flex p-1 rounded-xl bg-surface-container-low border border-outline-variant/40 shrink-0 self-start">
                <button
                  type="button"
                  onClick={() => setActiveTab("exam")}
                  className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors flex items-center gap-1.5 ${
                    activeTab === "exam"
                      ? "bg-primary text-on-primary shadow-sm"
                      : "text-on-surface-variant hover:text-on-surface"
                  }`}
                >
                  <span className="material-symbols-outlined text-[16px]">menu_book</span>
                  <span>By Exam</span>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab("overlap")}
                  className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors flex items-center gap-1.5 ${
                    activeTab === "overlap"
                      ? "bg-primary text-on-primary shadow-sm"
                      : "text-on-surface-variant hover:text-on-surface"
                  }`}
                >
                  <span className="material-symbols-outlined text-[16px]">hub</span>
                  <span>Cross-Exam Overlap</span>
                </button>
              </div>
            )}
          </div>

          {practiceError && (
            <div className="p-3 rounded-xl bg-error-container/30 border border-error/40 text-xs text-on-error-container flex items-center justify-between gap-2">
              <span>{practiceError}</span>
              <button
                type="button"
                onClick={() => setPracticeError(null)}
                className="underline font-semibold"
              >
                Dismiss
              </button>
            </div>
          )}
        </section>

        {exams.length === 0 ? (
          <section className="bg-surface-container-lowest rounded-xl border border-outline-variant/40 shadow-sm p-6 sm:p-10 text-center space-y-3">
            <div className="w-12 h-12 rounded-2xl bg-primary-fixed/60 text-primary mx-auto flex items-center justify-center">
              <span className="material-symbols-outlined text-[26px]">school</span>
            </div>
            <h2 className="font-headline-md text-on-surface">
              No Exam Syllabi Populated Yet
            </h2>
            <p className="text-sm text-on-surface-variant max-w-lg mx-auto">
              Feed your official exam syllabi to an AI assistant connected via Folio&apos;s{" "}
              <code className="font-mono text-xs bg-surface-container px-1.5 py-0.5 rounded">
                folio-quiz
              </code>{" "}
              MCP server using{" "}
              <code className="font-mono text-xs bg-surface-container px-1.5 py-0.5 rounded">
                upsert_syllabus_exam
              </code>
              . Shared authors, texts, concepts, and units will automatically link across exams.
            </p>
          </section>
        ) : activeTab === "exam" ? (
          <>
            {/* Exam Selector Strip */}
            <section className="bg-surface-container-lowest rounded-xl border border-outline-variant/40 shadow-sm p-3.5 sm:p-4 space-y-3">
              <div className="flex flex-wrap gap-2">
                {exams.map((ex) => {
                  const isSelected = ex.slug === selectedSlug;
                  return (
                    <button
                      key={ex.id}
                      type="button"
                      onClick={() => void loadExamTree(ex.slug)}
                      className={`px-3.5 py-2 rounded-xl text-xs font-semibold border transition-all flex items-center gap-2 ${
                        isSelected
                          ? "bg-primary text-on-primary border-primary shadow-sm"
                          : "bg-surface-container-low/60 border-outline-variant/40 text-on-surface hover:bg-surface-container"
                      }`}
                    >
                      <span>{ex.shortName}</span>
                      <span
                        className={`text-[10px] font-mono px-1.5 py-0.5 rounded-full ${
                          isSelected
                            ? "bg-on-primary/20 text-on-primary"
                            : "bg-surface-container-highest text-on-surface-variant"
                        }`}
                      >
                        {ex.unitCount}U · {ex.sharedEntityCount} shared
                      </span>
                    </button>
                  );
                })}
              </div>

              {activeTree && (
                <div className="pt-2 border-t border-outline-variant/25 space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div>
                      <h2 className="font-headline-sm text-base sm:text-lg font-semibold text-on-surface">
                        {activeTree.exam.title}
                      </h2>
                      {activeTree.exam.description && (
                        <p className="text-xs text-on-surface-variant mt-0.5">
                          {activeTree.exam.description}
                        </p>
                      )}
                    </div>
                    <div className="flex items-center gap-2 text-[11px] font-mono text-on-surface-variant shrink-0">
                      <span className="px-2 py-1 rounded-lg bg-surface-container-low">
                        {activeTree.exam.unitCount} units
                      </span>
                      <span className="px-2 py-1 rounded-lg bg-surface-container-low">
                        {activeTree.exam.subunitCount} topics
                      </span>
                      <span className="px-2 py-1 rounded-lg bg-primary-fixed/60 text-on-primary-fixed font-semibold">
                        {activeTree.exam.sharedEntityCount} cross-exam links
                      </span>
                    </div>
                  </div>

                  {/* Filter Controls */}
                  <div className="flex flex-col md:flex-row md:items-center justify-between gap-2.5">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      {activeTree.papers.length > 0 && (
                        <>
                          <button
                            type="button"
                            onClick={() => setSelectedPaper("all")}
                            className={`px-2.5 py-1 rounded-lg text-xs font-medium border ${
                              selectedPaper === "all"
                                ? "bg-secondary-fixed text-on-secondary-fixed border-secondary/40 font-semibold"
                                : "bg-surface-container-low/50 border-outline-variant/40 text-on-surface-variant hover:text-on-surface"
                            }`}
                          >
                            All Papers
                          </button>
                          {activeTree.papers.map((paper) => (
                            <button
                              key={paper}
                              type="button"
                              onClick={() => setSelectedPaper(paper)}
                              className={`px-2.5 py-1 rounded-lg text-xs font-medium border ${
                                selectedPaper === paper
                                  ? "bg-secondary-fixed text-on-secondary-fixed border-secondary/40 font-semibold"
                                  : "bg-surface-container-low/50 border-outline-variant/40 text-on-surface-variant hover:text-on-surface"
                              }`}
                            >
                              {paper}
                            </button>
                          ))}
                        </>
                      )}
                      <button
                        type="button"
                        onClick={() => setOnlyShared((v) => !v)}
                        className={`px-2.5 py-1 rounded-lg text-xs font-medium border flex items-center gap-1 ${
                          onlyShared
                            ? "bg-primary-fixed text-on-primary-fixed border-primary/40 font-semibold"
                            : "bg-surface-container-low/50 border-outline-variant/40 text-on-surface-variant hover:text-on-surface"
                        }`}
                      >
                        <span className="material-symbols-outlined text-[14px]">hub</span>
                        <span>Shared Only</span>
                      </button>
                    </div>

                    <div className="flex items-center gap-2">
                      <div className="relative flex-1 md:w-64">
                        <span className="material-symbols-outlined text-[16px] text-on-surface-variant absolute left-2.5 top-1/2 -translate-y-1/2">
                          search
                        </span>
                        <input
                          type="text"
                          value={searchQuery}
                          onChange={(e) => setSearchQuery(e.target.value)}
                          placeholder="Filter unit, author, text..."
                          className="w-full pl-8 pr-3 py-1.5 rounded-lg bg-surface-container-low border border-outline-variant/50 text-xs text-on-surface focus:outline-none focus:border-primary"
                        />
                      </div>
                      <button
                        type="button"
                        onClick={expandAll}
                        className="px-2.5 py-1.5 rounded-lg bg-surface-container hover:bg-surface-container-high text-[11px] font-medium text-on-surface-variant"
                      >
                        Expand
                      </button>
                      <button
                        type="button"
                        onClick={collapseAll}
                        className="px-2.5 py-1.5 rounded-lg bg-surface-container hover:bg-surface-container-high text-[11px] font-medium text-on-surface-variant"
                      >
                        Collapse
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </section>

            {/* Units List */}
            {loadingTree ? (
              <div className="py-12 text-center text-sm text-on-surface-variant">
                Loading exam syllabus tree...
              </div>
            ) : filteredUnits.length === 0 ? (
              <div className="bg-surface-container-lowest rounded-xl border border-outline-variant/40 p-8 text-center text-sm text-on-surface-variant">
                No syllabus units match your current filter.
              </div>
            ) : (
              <div className="space-y-3">
                {filteredUnits.map((unit) => {
                  const isExpanded = Boolean(qNorm) || onlyShared || expandedUnits.has(unit.id);
                  const unitAlsoGroups = groupPlacementsByExam(unit.alsoIn);
                  const isHighlighted = highlightedUnitId === unit.id;

                  return (
                    <section
                      key={unit.id}
                      id={`syllabus-unit-${unit.id}`}
                      className={`bg-surface-container-lowest rounded-xl border shadow-sm overflow-hidden transition-all ${
                        isHighlighted
                          ? "border-primary ring-2 ring-primary/30"
                          : "border-outline-variant/40"
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => toggleUnit(unit.id)}
                        className="w-full px-4 py-3.5 flex items-start justify-between gap-3 text-left hover:bg-surface-container-low/50 transition-colors"
                      >
                        <div className="space-y-1.5 min-w-0 flex-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            {unit.paper && (
                              <span className="px-2 py-0.5 rounded bg-secondary-fixed/70 text-on-secondary-fixed text-[10px] font-semibold uppercase tracking-wide">
                                {unit.paper}
                              </span>
                            )}
                            <span className="text-xs font-mono text-primary font-semibold">
                              Unit {unit.unitNumber}
                            </span>
                            <span className="text-[11px] text-on-surface-variant">
                              • {unit.subunits.length}{" "}
                              {unit.subunits.length === 1 ? "topic" : "topics"}
                            </span>
                          </div>
                          <h3 className="font-headline-sm text-sm sm:text-base font-semibold text-on-surface">
                            {unit.title}
                          </h3>
                          {unitAlsoGroups.length > 0 && (
                            <div
                              className="flex flex-wrap items-center gap-1.5 pt-0.5"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <span className="text-[10px] uppercase tracking-wider text-on-surface-variant font-semibold">
                                Unit also in:
                              </span>
                              {unitAlsoGroups.map((grp) => (
                                <span
                                  key={grp.examSlug}
                                  role="button"
                                  tabIndex={0}
                                  title={grp.locations.join("\n")}
                                  onClick={() =>
                                    handleJumpToPlacement(grp.examSlug, grp.firstUnitId)
                                  }
                                  onKeyDown={(e) => {
                                    if (e.key === "Enter") {
                                      handleJumpToPlacement(grp.examSlug, grp.firstUnitId);
                                    }
                                  }}
                                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-primary-fixed/70 hover:bg-primary-fixed text-on-primary-fixed text-[11px] font-medium cursor-pointer"
                                >
                                  <span className="material-symbols-outlined text-[12px]">
                                    link
                                  </span>
                                  <span>{grp.shortName}</span>
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                        <span className="material-symbols-outlined text-on-surface-variant shrink-0 mt-1">
                          {isExpanded ? "expand_less" : "expand_more"}
                        </span>
                      </button>

                      {isExpanded && (
                        <div className="border-t border-outline-variant/25 divide-y divide-outline-variant/20 bg-surface-container-low/20">
                          {unit.subunits.map((sub) => {
                            const subAlsoGroups = groupPlacementsByExam(sub.alsoIn);
                            const practiceKey = `sub:${sub.id}`;

                            return (
                              <div key={sub.id} className="px-4 py-3 space-y-2.5">
                                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                                  <div className="space-y-1 min-w-0">
                                    <div className="flex items-center gap-2 flex-wrap">
                                      <span className="font-ui-label-md text-sm font-semibold text-on-surface">
                                        {sub.title}
                                      </span>
                                    </div>
                                    {sub.notes && (
                                      <p className="text-xs text-on-surface-variant">
                                        {sub.notes}
                                      </p>
                                    )}
                                    {subAlsoGroups.length > 0 && (
                                      <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                                        <span className="text-[11px] text-on-surface-variant">
                                          Also in:
                                        </span>
                                        {subAlsoGroups.map((grp) => (
                                          <button
                                            key={grp.examSlug}
                                            type="button"
                                            title={grp.locations.join("\n")}
                                            onClick={() =>
                                              handleJumpToPlacement(
                                                grp.examSlug,
                                                grp.firstUnitId
                                              )
                                            }
                                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-primary-fixed/80 hover:bg-primary-fixed text-on-primary-fixed text-[11px] font-medium transition-colors"
                                          >
                                            <span className="material-symbols-outlined text-[12px]">
                                              compare_arrows
                                            </span>
                                            <span>{grp.shortName}</span>
                                          </button>
                                        ))}
                                      </div>
                                    )}
                                  </div>

                                  <div className="flex items-center gap-1.5 shrink-0">
                                    <Link
                                      href={`/search?q=${encodeURIComponent(sub.entity.name)}`}
                                      title={`Search all notes matching "${sub.entity.name}"`}
                                      className="px-2 py-1 rounded-lg bg-surface-container hover:bg-surface-container-high text-on-surface-variant hover:text-on-surface text-[11px] font-medium transition-colors inline-flex items-center gap-1"
                                    >
                                      <span className="material-symbols-outlined text-[13px]">
                                        arrow_outward
                                      </span>
                                      <span>Notes</span>
                                    </Link>
                                    {sub.questionCount > 0 && (
                                      <button
                                        type="button"
                                        disabled={launchingPracticeKey === practiceKey}
                                        onClick={() =>
                                          void handleLaunchPractice(
                                            practiceKey,
                                            sub.entity.name,
                                            sub.quizFilter
                                          )
                                        }
                                        className="px-2.5 py-1 rounded-lg bg-primary/10 hover:bg-primary hover:text-on-primary text-primary text-[11px] font-semibold transition-colors flex items-center gap-1 disabled:opacity-50"
                                      >
                                        <span className="material-symbols-outlined text-[13px]">
                                          quiz
                                        </span>
                                        <span>
                                          {launchingPracticeKey === practiceKey
                                            ? "Starting..."
                                            : `${sub.questionCount} MCQs`}
                                        </span>
                                      </button>
                                    )}
                                  </div>
                                </div>

                                {sub.items.length > 0 && (
                                  <div className="pl-2 sm:pl-3 border-l-2 border-outline-variant/40 flex flex-wrap gap-2">
                                    {sub.items.map((item) => {
                                      const itemGroups = groupPlacementsByExam(item.alsoIn);
                                      const itemPracticeKey = `item:${item.id}`;
                                      return (
                                        <div
                                          key={item.id}
                                          className="flex flex-col gap-1 px-2.5 py-1.5 rounded-lg bg-surface-container-lowest border border-outline-variant/40 text-xs"
                                        >
                                          <div className="flex items-center gap-1.5 flex-wrap">
                                            <span className="material-symbols-outlined text-[14px] text-secondary">
                                              {item.role === "concept"
                                                ? "lightbulb"
                                                : "auto_stories"}
                                            </span>
                                            <span className="font-medium text-on-surface">
                                              {item.displayLabel}
                                            </span>
                                            {item.questionCount > 0 && (
                                              <button
                                                type="button"
                                                disabled={
                                                  launchingPracticeKey === itemPracticeKey
                                                }
                                                onClick={() =>
                                                  void handleLaunchPractice(
                                                    itemPracticeKey,
                                                    item.displayLabel,
                                                    item.quizFilter
                                                  )
                                                }
                                                className="ml-1 px-1.5 py-0.5 rounded bg-primary/10 hover:bg-primary hover:text-on-primary text-primary text-[10px] font-mono font-semibold transition-colors"
                                              >
                                                {item.questionCount} Qs
                                              </button>
                                            )}
                                          </div>
                                          {itemGroups.length > 0 && (
                                            <div className="flex flex-wrap items-center gap-1">
                                              <span className="text-[10px] text-on-surface-variant">
                                                Also in:
                                              </span>
                                              {itemGroups.map((grp) => (
                                                <button
                                                  key={grp.examSlug}
                                                  type="button"
                                                  title={grp.locations.join("\n")}
                                                  onClick={() =>
                                                    handleJumpToPlacement(
                                                      grp.examSlug,
                                                      grp.firstUnitId
                                                    )
                                                  }
                                                  className="px-1.5 py-0.5 rounded-full bg-tertiary-fixed/80 hover:bg-tertiary-fixed text-on-tertiary-fixed text-[10px] font-semibold transition-colors"
                                                >
                                                  {grp.shortName}
                                                </button>
                                              ))}
                                            </div>
                                          )}
                                        </div>
                                      );
                                    })}
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </section>
                  );
                })}
              </div>
            )}
          </>
        ) : (
          /* Cross-Exam Overlap Explorer View */
          <section className="space-y-4">
            <div className="bg-surface-container-lowest rounded-xl border border-outline-variant/40 shadow-sm p-4 space-y-3">
              <div className="flex flex-col sm:flex-row gap-2.5">
                <div className="relative flex-1">
                  <span className="material-symbols-outlined text-[18px] text-on-surface-variant absolute left-3 top-1/2 -translate-y-1/2">
                    search
                  </span>
                  <input
                    type="text"
                    value={overlapQuery}
                    onChange={(e) => setOverlapQuery(e.target.value)}
                    placeholder="Search any author, text (e.g. Waste Land), concept, or topic across all exams..."
                    className="w-full pl-9 pr-3 py-2 rounded-xl bg-surface-container-low border border-outline-variant/50 text-xs text-on-surface focus:outline-none focus:border-primary"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => setOverlapMinExams((v) => (v >= 2 ? 1 : 2))}
                  className={`px-3 py-2 rounded-xl text-xs font-semibold border transition-colors shrink-0 ${
                    overlapMinExams >= 2
                      ? "bg-primary text-on-primary border-primary"
                      : "bg-surface-container-low border-outline-variant/40 text-on-surface"
                  }`}
                >
                  {overlapMinExams >= 2 ? "Shared (2+ Exams)" : "All Entities"}
                </button>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap gap-1.5">
                  {[
                    { id: "all", label: "All Types" },
                    { id: "author", label: "Authors" },
                    { id: "text", label: "Prescribed Texts" },
                    { id: "concept", label: "Concepts" },
                    { id: "topic", label: "Topics" },
                    { id: "unit_theme", label: "Unit Themes" },
                  ].map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setOverlapTypeFilter(t.id)}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-medium border ${
                        overlapTypeFilter === t.id
                          ? "bg-secondary-fixed text-on-secondary-fixed border-secondary/40 font-semibold"
                          : "bg-surface-container-low/60 border-outline-variant/40 text-on-surface-variant hover:text-on-surface"
                      }`}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>

                {exams.length > 1 && (
                  <div className="flex flex-wrap gap-1">
                    {exams.map((ex) => {
                      const active = overlapExamSlugs.includes(ex.slug);
                      return (
                        <button
                          key={ex.id}
                          type="button"
                          onClick={() =>
                            setOverlapExamSlugs((prev) =>
                              active
                                ? prev.filter((s) => s !== ex.slug)
                                : [...prev, ex.slug]
                            )
                          }
                          className={`px-2 py-0.5 rounded-full text-[10px] font-medium border ${
                            active
                              ? "bg-primary-fixed text-on-primary-fixed border-primary/50"
                              : "bg-surface-container-low border-outline-variant/40 text-on-surface-variant"
                          }`}
                        >
                          {ex.shortName}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            {loadingOverlap ? (
              <div className="py-10 text-center text-xs text-on-surface-variant">
                Querying relational syllabus entities...
              </div>
            ) : overlapResults.length === 0 ? (
              <div className="bg-surface-container-lowest rounded-xl border border-outline-variant/40 p-8 text-center text-sm text-on-surface-variant">
                No matching syllabus entities found for the current filters.
              </div>
            ) : (
              <div className="space-y-2.5">
                <div className="text-xs text-on-surface-variant px-1">
                  Showing {overlapResults.length} of {overlapTotal} canonical syllabus entities
                </div>
                {overlapResults.map((ent) => {
                  const key = `ent:${ent.id}`;
                  return (
                    <div
                      key={ent.id}
                      className="bg-surface-container-lowest rounded-xl border border-outline-variant/40 shadow-sm p-4 space-y-2.5"
                    >
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-headline-sm text-sm sm:text-base font-semibold text-on-surface">
                            {ent.name}
                          </span>
                          <span className="px-2 py-0.5 rounded-full bg-surface-container text-on-surface-variant text-[10px] font-medium uppercase">
                            {ENTITY_TYPE_LABELS[ent.entityType] || ent.entityType}
                          </span>
                          {ent.parentEntityName && (
                            <span className="text-xs text-on-surface-variant">
                              by{" "}
                              <span className="font-medium text-on-surface">
                                {ent.parentEntityName}
                              </span>
                            </span>
                          )}
                          <span className="px-2 py-0.5 rounded-full bg-primary-fixed text-on-primary-fixed text-[11px] font-semibold">
                            In {ent.examCount} {ent.examCount === 1 ? "exam" : "exams"}
                          </span>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <Link
                            href={`/search?q=${encodeURIComponent(ent.name)}`}
                            title={`Search all notes matching "${ent.name}"`}
                            className="px-2.5 py-1 rounded-lg bg-surface-container hover:bg-surface-container-high text-[11px] font-medium text-on-surface-variant hover:text-on-surface inline-flex items-center gap-1"
                          >
                            <span className="material-symbols-outlined text-[13px]">
                              arrow_outward
                            </span>
                            <span>Notes</span>
                          </Link>
                          {ent.questionCount > 0 && (
                            <button
                              type="button"
                              disabled={launchingPracticeKey === key}
                              onClick={() =>
                                void handleLaunchPractice(key, ent.name, ent.quizFilter)
                              }
                              className="px-2.5 py-1 rounded-lg bg-primary text-on-primary hover:bg-primary/90 text-[11px] font-semibold flex items-center gap-1"
                            >
                              <span className="material-symbols-outlined text-[13px]">
                                quiz
                              </span>
                              <span>Practice {ent.questionCount} MCQs</span>
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="flex flex-wrap gap-1.5">
                        {ent.placements.map((p, idx) => (
                          <button
                            key={`${p.unitId}-${p.subunitId || "u"}-${idx}`}
                            type="button"
                            onClick={() => handleJumpToPlacement(p.examSlug, p.unitId)}
                            className="text-left px-2.5 py-1.5 rounded-lg bg-surface-container-low/70 hover:bg-surface-container border border-outline-variant/30 text-[11px] transition-colors"
                          >
                            <span className="font-semibold text-primary">
                              {p.shortName}
                            </span>
                            {p.paper && (
                              <span className="text-on-surface-variant"> · {p.paper}</span>
                            )}
                            <span className="text-on-surface-variant">
                              {" "}
                              → {p.unitTitle}
                              {p.subunitTitle ? ` → ${p.subunitTitle}` : ""}
                            </span>
                          </button>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        )}
      </div>
    </div>
  );
}

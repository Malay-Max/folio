"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useReaderPrefs, ThemeQuickPill } from "./ThemeProvider";
import { MarkdownRenderer } from "./MarkdownRenderer";
import { WorkspaceShell } from "./WorkspaceShell";
import { EmbeddedNoteQuiz } from "./notes/EmbeddedNoteQuiz";
import { NoteShareModal } from "./NoteShareModal";
import { enqueueSyncAction } from "@/lib/offline/offline-store";
import { useOnlineStatus } from "@/lib/offline/use-online-status";
import { buildNoteUrl } from "@/lib/note-url";
import type {
  HeadingItem,
  RepositoryRecord,
  TreeNode,
  UserRecord,
} from "@/lib/types";

export interface NotePayload {
  repository: RepositoryRecord;
  path: string;
  extension: string;
  isBookmarked: boolean;
  canExport: boolean;
  lastCommitAt: string | null;
  lastCommitAuthor: string | null;
  prevNote: TreeNode | null;
  nextNote: TreeNode | null;
  html: string;
  title: string;
  frontmatter: Record<string, unknown>;
  headings: HeadingItem[];
  wordCount: number;
  readingMinutes: number;
  equationCount: number;
  diagramCount: number;
}

export function NoteReaderClient({
  user,
  repositories,
  tree,
  bookmarks,
  totalAccessibleNotes,
  note,
}: {
  user: UserRecord;
  repositories: Array<RepositoryRecord & { accessibleNoteCount?: number }>;
  tree: TreeNode[];
  bookmarks: Array<{
    repositoryId: string;
    repoSlug: string;
    path: string;
    title: string;
  }>;
  totalAccessibleNotes: number;
  note: NotePayload;
}) {
  const { prefs, updatePrefs, cycleFontSize } = useReaderPrefs();
  const isOnline = useOnlineStatus();
  const [bookmarked, setBookmarked] = useState(note.isBookmarked);
  const [completed, setCompleted] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [calloutSignal, setCalloutSignal] = useState(0);
  const [activeHeading, setActiveHeading] = useState<string>(
    note.headings[0]?.id || ""
  );
  const articleRef = useRef<HTMLElement>(null);
  const [mobileTocOpen, setMobileTocOpen] = useState(false);

  const scrollToHeading = (id: string) => {
    const target = document.getElementById(id);
    if (!target) return;
    setActiveHeading(id);
    const mainEl = articleRef.current?.closest("main");
    if (mainEl && mainEl.scrollHeight > mainEl.clientHeight + 2) {
      const targetRect = target.getBoundingClientRect();
      const mainRect = mainEl.getBoundingClientRect();
      const nextTop = mainEl.scrollTop + (targetRect.top - mainRect.top) - 20;
      mainEl.scrollTo({ top: Math.max(0, nextTop), behavior: "smooth" });
    } else {
      const y = target.getBoundingClientRect().top + window.scrollY - 76;
      window.scrollTo({ top: Math.max(0, y), behavior: "smooth" });
    }
    try {
      window.history.replaceState(null, "", `#${encodeURIComponent(id)}`);
    } catch {
      // ignore
    }
  };

  // Scrollspy for TOC (tracks both desktop <main> scroll and mobile window scroll)
  useEffect(() => {
    if (note.headings.length === 0) return;

    const mainEl = articleRef.current?.closest("main") || null;

    const updateActive = () => {
      const usingMain = Boolean(mainEl && mainEl.scrollHeight > mainEl.clientHeight + 2);
      const topThreshold = usingMain && mainEl
        ? mainEl.getBoundingClientRect().top + 96
        : 112;

      // If scrolled near the very bottom, select the last heading
      if (usingMain && mainEl) {
        if (mainEl.scrollTop + mainEl.clientHeight >= mainEl.scrollHeight - 24) {
          setActiveHeading(note.headings[note.headings.length - 1].id);
          return;
        }
      } else if (
        window.innerHeight + window.scrollY >=
        document.documentElement.scrollHeight - 24
      ) {
        setActiveHeading(note.headings[note.headings.length - 1].id);
        return;
      }

      let currentId = note.headings[0].id;
      for (const h of note.headings) {
        const el = document.getElementById(h.id);
        if (!el) continue;
        if (el.getBoundingClientRect().top <= topThreshold) {
          currentId = h.id;
        } else {
          break;
        }
      }
      setActiveHeading(currentId);
    };

    updateActive();
    mainEl?.addEventListener("scroll", updateActive, { passive: true });
    window.addEventListener("scroll", updateActive, { passive: true });
    return () => {
      mainEl?.removeEventListener("scroll", updateActive);
      window.removeEventListener("scroll", updateActive);
    };
  }, [note.headings, note.path]);

  const toggleBookmark = async () => {
    const res = await fetch("/api/bookmarks", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ repoSlug: note.repository.slug, path: note.path }),
    });
    if (res.ok) {
      const data = await res.json();
      setBookmarked(Boolean(data.bookmarked));
    }
  };

  useEffect(() => {
    let cancelled = false;
    fetch(
      `/api/me/progress?repoSlug=${encodeURIComponent(note.repository.slug)}&path=${encodeURIComponent(note.path)}`,
      { cache: "no-store" }
    )
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { item?: { completed?: boolean } | null } | null) => {
        if (!cancelled && data?.item) {
          setCompleted(Boolean(data.item.completed));
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [note.repository.slug, note.path]);

  // Debounced scroll-progress persistence for "Continue Reading"
  useEffect(() => {
    const mainEl = articleRef.current?.closest("main") || null;
    let timer: number | null = null;
    let lastSentPct = -1;

    const saveProgress = () => {
      let pct = 0;
      if (mainEl && mainEl.scrollHeight > mainEl.clientHeight + 2) {
        pct = Math.round(
          (mainEl.scrollTop / (mainEl.scrollHeight - mainEl.clientHeight)) * 100
        );
      } else {
        const docHeight =
          document.documentElement.scrollHeight - window.innerHeight;
        if (docHeight > 0) {
          pct = Math.round((window.scrollY / docHeight) * 100);
        }
      }
      pct = Math.max(0, Math.min(100, pct));
      if (Math.abs(pct - lastSentPct) < 5) return;
      lastSentPct = pct;

      void fetch("/api/me/progress", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          repoSlug: note.repository.slug,
          path: note.path,
          scrollPercent: pct,
          lastHeadingId: activeHeading || null,
        }),
      });
    };

    const onScroll = () => {
      if (timer) window.clearTimeout(timer);
      timer = window.setTimeout(saveProgress, 2000);
    };

    mainEl?.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      if (timer) window.clearTimeout(timer);
      mainEl?.removeEventListener("scroll", onScroll);
      window.removeEventListener("scroll", onScroll);
    };
  }, [activeHeading, note.path, note.repository.slug]);

  const toggleCompleted = async () => {
    const next = !completed;
    setCompleted(next);
    window.dispatchEvent(
      new CustomEvent("folio:progress-updated", {
        detail: {
          repoSlug: note.repository.slug,
          path: note.path,
          completed: next,
        },
      })
    );
    const body = {
      repoSlug: note.repository.slug,
      path: note.path,
      completed: next,
    };
    try {
      if (typeof navigator !== "undefined" && !navigator.onLine) {
        await enqueueSyncAction({
          type: "PROGRESS_UPDATE",
          url: "/api/me/progress",
          method: "POST",
          body,
          label: `Completed state for ${note.path}`,
        });
        return;
      }
      const res = await fetch("/api/me/progress", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        setCompleted(!next);
      }
    } catch {
      await enqueueSyncAction({
        type: "PROGRESS_UPDATE",
        url: "/api/me/progress",
        method: "POST",
        body,
        label: `Completed state for ${note.path}`,
      });
    }
  };

  const segments = note.path.split("/");
  const folderSegments = segments.slice(0, -1);

  const measureClass =
    prefs.lineMeasure === "58ch"
      ? "max-w-[58ch]"
      : prefs.lineMeasure === "full"
        ? "max-w-5xl"
        : "max-w-[74ch]";

  const subject =
    typeof note.frontmatter.subject === "string"
      ? note.frontmatter.subject
      : null;
  const difficulty =
    typeof note.frontmatter.difficulty === "string"
      ? note.frontmatter.difficulty
      : null;
  const tags = Array.isArray(note.frontmatter.tags)
    ? note.frontmatter.tags.map(String)
    : [];

  const rightPane = (
    <div className="space-y-space-md">
      {/* Bookmark Opened Note Action */}
      <button
        type="button"
        disabled={!isOnline}
        title={!isOnline ? "Bookmarks require internet connection" : undefined}
        onClick={toggleBookmark}
        aria-label={bookmarked ? "Remove bookmark" : "Bookmark this note"}
        className={`w-full py-2 px-space-sm rounded-xl font-ui-label-md flex items-center justify-center gap-2 transition-colors shadow-sm disabled:opacity-40 disabled:cursor-not-allowed disabled:pointer-events-none ${
          bookmarked
            ? "bg-primary text-on-primary"
            : "bg-surface-container-low hover:bg-surface-container text-on-surface border border-outline-variant/40"
        }`}
      >
        <span
          className="material-symbols-outlined text-[18px]"
          style={bookmarked ? { fontVariationSettings: "'FILL' 1" } : undefined}
        >
          bookmark
        </span>
        <span>{bookmarked ? "Bookmarked" : "Bookmark This Note"}</span>
      </button>

      {/* Mark Note as Completed */}
      <button
        type="button"
        onClick={toggleCompleted}
        aria-label={completed ? "Mark as unread" : "Mark as completed"}
        className={`w-full py-2 px-space-sm rounded-xl font-ui-label-md flex items-center justify-center gap-2 transition-colors shadow-sm ${
          completed
            ? "bg-emerald-600 text-white hover:bg-emerald-700"
            : "bg-surface-container-low hover:bg-surface-container text-on-surface border border-outline-variant/40"
        }`}
      >
        <span
          className="material-symbols-outlined text-[18px]"
          style={completed ? { fontVariationSettings: "'FILL' 1" } : undefined}
        >
          check_circle
        </span>
        <span>{completed ? "Completed" : "Mark as Completed"}</span>
      </button>

      {/* Share Single Note */}
      <button
        type="button"
        disabled={!isOnline}
        title={!isOnline ? "Share links require internet connection" : undefined}
        onClick={() => setShareOpen(true)}
        className="w-full py-2 px-space-sm rounded-xl font-ui-label-md flex items-center justify-center gap-2 transition-colors shadow-sm bg-surface-container-low hover:bg-surface-container text-on-surface border border-outline-variant/40 disabled:opacity-40 disabled:cursor-not-allowed disabled:pointer-events-none"
      >
        <span className="material-symbols-outlined text-[18px]">share</span>
        <span>Share Note</span>
      </button>

      {/* TOC */}
      <div className="space-y-space-sm">
        <div className="flex items-center justify-between px-space-xs">
          <span className="font-ui-label-sm text-ui-label-sm text-on-surface-variant uppercase tracking-wider font-semibold">
            Table of Contents
          </span>
          <span className="material-symbols-outlined text-on-surface-variant text-sm">
            format_list_bulleted
          </span>
        </div>
        {note.headings.length === 0 ? (
          <p className="px-2 text-xs text-on-surface-variant">
            No headings in this note.
          </p>
        ) : (
          <nav className="space-y-0.5 font-ui-label-md text-ui-label-md">
            {note.headings.map((h, i) => {
              const active = activeHeading === h.id;
              return (
                <a
                  key={`${h.id}-${i}`}
                  href={`#${h.id}`}
                  onClick={(e) => {
                    e.preventDefault();
                    scrollToHeading(h.id);
                  }}
                  style={{ paddingLeft: `${Math.max(0, h.level - 1) * 10 + 10}px` }}
                  className={`flex items-center gap-2 pr-2 py-1.5 rounded-lg transition-colors border-l-2 ${
                    active
                      ? "bg-primary-fixed/80 text-on-primary-fixed font-semibold border-primary shadow-xs"
                      : "border-transparent text-on-surface-variant hover:bg-surface-container-low hover:text-on-surface"
                  }`}
                >
                  <span className="truncate">{h.text}</span>
                </a>
              );
            })}
          </nav>
        )}
      </div>

      {/* Typography & Reading Controls */}
      <div className="bg-surface-container-lowest p-space-sm rounded-xl shadow-sm space-y-space-sm border border-outline-variant/30">
        <div className="flex items-center justify-between">
          <span className="font-ui-label-sm text-ui-label-sm text-on-surface font-semibold uppercase">
            Reading Controls
          </span>
          <span className="material-symbols-outlined text-sm text-on-surface-variant">
            text_fields
          </span>
        </div>

        <ThemeQuickPill
          theme={prefs.theme}
          onSelect={(t) => void updatePrefs({ theme: t })}
        />

        <div className="grid grid-cols-3 gap-1 bg-surface-container p-0.5 rounded-lg text-center font-ui-label-sm text-ui-label-sm">
          {(
            [
              { id: "newsreader", label: "Serif" },
              { id: "inter", label: "Sans" },
              { id: "mono", label: "Mono" },
            ] as const
          ).map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => void updatePrefs({ fontFamily: f.id })}
              className={`py-1 rounded transition-all ${
                prefs.fontFamily === f.id
                  ? "bg-surface-container-lowest text-primary font-bold shadow-sm"
                  : "text-on-surface-variant hover:text-on-surface"
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>

        <div className="space-y-1">
          <div className="flex items-center justify-between text-on-surface-variant font-ui-label-sm text-ui-label-sm">
            <span>Prose Line Measure</span>
            <span className="font-code-block font-bold text-on-surface">
              {prefs.lineMeasure}
            </span>
          </div>
          <div className="grid grid-cols-3 gap-1 bg-surface-container p-0.5 rounded-lg text-center font-ui-label-sm text-ui-label-sm">
            {(
              [
                { id: "58ch", label: "Narrow" },
                { id: "72ch", label: "Optimal" },
                { id: "full", label: "Wide" },
              ] as const
            ).map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => void updatePrefs({ lineMeasure: m.id })}
                className={`py-1 rounded transition-all ${
                  prefs.lineMeasure === m.id
                    ? "bg-surface-container-lowest text-on-surface font-semibold shadow-sm"
                    : "text-on-surface-variant hover:text-on-surface"
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>
        </div>

        <button
          type="button"
          onClick={() => setCalloutSignal((s) => s + 1)}
          className="w-full py-1.5 px-space-sm rounded-lg bg-surface-container-high hover:bg-surface-container text-on-surface font-ui-label-sm text-ui-label-sm font-medium transition-colors flex items-center justify-center gap-1.5"
        >
          <span className="material-symbols-outlined text-sm text-tertiary">
            swap_vert
          </span>
          <span>Toggle All Flashcards</span>
        </button>
      </div>

      {/* Document Metrics */}
      <div className="bg-surface-container-lowest p-space-sm rounded-xl shadow-sm space-y-space-xs border border-outline-variant/30">
        <span className="font-ui-label-sm text-ui-label-sm text-on-surface-variant uppercase tracking-wider font-semibold block">
          Document Metrics
        </span>
        <div className="space-y-1.5 font-ui-label-sm text-ui-label-sm tabular-nums">
          <div className="flex items-center justify-between text-on-surface">
            <span className="flex items-center gap-1.5 text-on-surface-variant">
              <span className="material-symbols-outlined text-sm">timer</span>
              Est. Reading Time
            </span>
            <span className="font-semibold">{note.readingMinutes} min</span>
          </div>
          <div className="flex items-center justify-between text-on-surface">
            <span className="flex items-center gap-1.5 text-on-surface-variant">
              <span className="material-symbols-outlined text-sm">notes</span>
              Word Count
            </span>
            <span className="font-mono">{note.wordCount} words</span>
          </div>
          <div className="flex items-center justify-between text-on-surface">
            <span className="flex items-center gap-1.5 text-on-surface-variant">
              <span className="material-symbols-outlined text-sm">functions</span>
              Equations
            </span>
            <span className="font-mono">{note.equationCount} blocks</span>
          </div>
          <div className="flex items-center justify-between text-on-surface">
            <span className="flex items-center gap-1.5 text-on-surface-variant">
              <span className="material-symbols-outlined text-sm">schema</span>
              Visual Diagrams
            </span>
            <span className="font-mono">{note.diagramCount} Mermaid</span>
          </div>
        </div>
      </div>
    </div>
  );

  return (
    <WorkspaceShell
      user={user}
      repositories={repositories}
      activeRepo={note.repository}
      tree={tree}
      activePath={note.path}
      bookmarks={bookmarks}
      totalAccessibleNotes={totalAccessibleNotes}
      hideBottomNav
      rightPane={rightPane}
    >
      <div className="px-4 md:px-space-lg py-space-md md:py-space-lg flex justify-center">
        <article
          ref={articleRef}
          className={`w-full ${measureClass} bg-surface-container-lowest rounded-xl border border-outline-variant/40 shadow-sm p-4 sm:p-space-lg md:p-8 flex flex-col gap-space-md min-w-0`}
        >
          {/* Breadcrumb Trail */}
          <div className="flex items-center gap-1.5 flex-wrap text-on-surface-variant font-ui-label-sm text-ui-label-sm">
            <Link
              href={`/r/${encodeURIComponent(note.repository.slug)}`}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-surface-container-low hover:bg-surface-container text-primary"
            >
              <span className="material-symbols-outlined text-[14px]">
                folder_open
              </span>
              <span>{note.repository.slug}</span>
            </Link>
            {folderSegments.map((seg, idx) => {
              const subPath = folderSegments
                .slice(0, idx + 1)
                .map((s) => encodeURIComponent(s))
                .join("/");
              return (
                <React.Fragment key={subPath}>
                  <span>/</span>
                  <Link
                    href={`/r/${encodeURIComponent(note.repository.slug)}/tree/${subPath}`}
                    className="hover:text-primary transition-colors"
                  >
                    {seg}
                  </Link>
                </React.Fragment>
              );
            })}
          </div>

          {/* Note Title */}
          <h1 className="font-headline-lg text-2xl sm:text-3xl font-bold text-on-surface tracking-tight leading-tight">
            {note.title}
          </h1>

          {/* Frontmatter Metadata Pills */}
          {prefs.showFrontmatter && (subject || difficulty || tags.length > 0) && (
            <div className="flex flex-wrap items-center gap-space-xs">
              {subject && (
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-primary-fixed text-on-primary-fixed font-ui-label-sm uppercase">
                  <span className="material-symbols-outlined text-[14px]">
                    menu_book
                  </span>
                  {subject}
                </span>
              )}
              {difficulty && (
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-tertiary-fixed text-on-tertiary-fixed font-ui-label-sm uppercase">
                  <span className="material-symbols-outlined text-[14px]">
                    bolt
                  </span>
                  {difficulty}
                </span>
              )}
              {tags.map((t) => (
                <span
                  key={t}
                  className="inline-flex items-center px-2.5 py-1 rounded-lg bg-surface-container-low text-on-surface-variant font-code-block text-xs"
                >
                  #{t}
                </span>
              ))}
            </div>
          )}

          {/* Git Provenance Subtitle */}
          {prefs.showCommitMeta && note.lastCommitAt && (
            <div className="flex items-center gap-3 text-xs text-on-surface-variant font-ui-label-sm pb-2 border-b border-outline-variant/30">
              <span>
                Last revised {new Date(note.lastCommitAt).toLocaleDateString()}
              </span>
              {note.lastCommitAuthor && (
                <span>• Author: {note.lastCommitAuthor}</span>
              )}
              <span>• {note.readingMinutes} min read</span>
            </div>
          )}

          {/* Rendered Markdown Study Content */}
          <MarkdownRenderer html={note.html} calloutToggleSignal={calloutSignal} />

          {/* Embedded Folio Practice Quizzes (supports multi-quiz blocks + legacy frontmatter) */}
          {(() => {
            const toIdArray = (val: unknown): string[] => {
              if (Array.isArray(val)) {
                return val.map((v) => String(v).trim()).filter(Boolean);
              }
              if (typeof val === "string" && val.trim().length > 0) {
                return val
                  .split(",")
                  .map((s) => s.trim())
                  .filter(Boolean);
              }
              return [];
            };

            const rawQuizzes = Array.isArray(note.frontmatter.quizzes)
              ? note.frontmatter.quizzes
              : [];

            if (rawQuizzes.length > 0) {
              return (
                <div className="space-y-4">
                  {rawQuizzes.map((qObj, idx) => {
                    if (!qObj || typeof qObj !== "object") return null;
                    const rec = qObj as Record<string, unknown>;
                    const title =
                      typeof rec.title === "string" && rec.title.trim()
                        ? rec.title.trim()
                        : `Practice Quiz ${idx + 1}`;
                    const qSubIds = toIdArray(rec.sub_unit_ids);
                    const qUnitIds = toIdArray(rec.unit_ids);
                    const filterSpec = {
                      topics: toIdArray(rec.topic ?? rec.topics),
                      exams: toIdArray(rec.exam ?? rec.exams),
                      subjects: toIdArray(rec.subject ?? rec.subjects),
                      tags: toIdArray(rec.tags),
                      difficulties: toIdArray(rec.difficulty ?? rec.difficulties),
                      questionTypes: toIdArray(rec.question_type ?? rec.question_types),
                      notePaths: toIdArray(rec.note_path ?? rec.note_paths),
                      folderPaths: toIdArray(rec.folder_path ?? rec.folder_paths),
                      subUnitIds: qSubIds,
                      unitIds: qUnitIds,
                    };
                    const rawLimit = Number(rec.limit);
                    const limit =
                      Number.isFinite(rawLimit) && rawLimit > 0 ? rawLimit : undefined;

                    return (
                      <EmbeddedNoteQuiz
                        key={`${title}-${idx}`}
                        title={title}
                        subUnitIds={qSubIds}
                        unitIds={qUnitIds}
                        filterSpec={filterSpec}
                        limit={limit}
                        repoSlug={note.repository.slug}
                        notePath={note.path}
                      />
                    );
                  })}
                </div>
              );
            }

            const subUnitIds = [
              ...toIdArray(note.frontmatter.quiz_sub_unit_ids),
              ...toIdArray(note.frontmatter.mockexam_sub_unit_ids),
            ];
            const unitIds = [
              ...toIdArray(note.frontmatter.quiz_unit_ids),
              ...toIdArray(note.frontmatter.mockexam_unit_ids),
            ];
            const fmTopics = toIdArray(note.frontmatter.quiz_topic ?? note.frontmatter.quiz_topics);
            const fmExams = toIdArray(note.frontmatter.quiz_exam ?? note.frontmatter.quiz_exams);
            const fmTags = toIdArray(note.frontmatter.quiz_tags);
            const fmTypes = toIdArray(note.frontmatter.quiz_question_type);
            const hasFmFilter =
              fmTopics.length > 0 ||
              fmExams.length > 0 ||
              fmTags.length > 0 ||
              fmTypes.length > 0;

            if (subUnitIds.length === 0 && unitIds.length === 0 && !hasFmFilter) {
              return null;
            }
            const rawLimit = Number(
              note.frontmatter.quiz_limit ?? note.frontmatter.mockexam_limit
            );
            const limit =
              Number.isFinite(rawLimit) && rawLimit > 0 ? rawLimit : undefined;
            return (
              <EmbeddedNoteQuiz
                subUnitIds={subUnitIds}
                unitIds={unitIds}
                filterSpec={
                  hasFmFilter
                    ? {
                        topics: fmTopics,
                        exams: fmExams,
                        tags: fmTags,
                        questionTypes: fmTypes,
                      }
                    : undefined
                }
                limit={limit}
                repoSlug={note.repository.slug}
                notePath={note.path}
              />
            );
          })()}

          {/* Sequential Prev / Next Chapter Navigation */}
          {(note.prevNote || note.nextNote) && (
            <footer className="pt-space-md mt-space-md border-t border-outline-variant/40">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-space-md">
                {note.prevNote ? (
                  <Link
                    href={buildNoteUrl(note.repository.slug, note.prevNote.path)}
                    className="p-space-md rounded-xl bg-surface-container-low hover:bg-surface-container transition-all group flex flex-col items-start text-left shadow-sm"
                  >
                    <span className="font-ui-label-sm text-on-surface-variant flex items-center gap-1 group-hover:text-primary">
                      <span className="material-symbols-outlined text-sm">
                        arrow_back
                      </span>
                      Previous Note
                    </span>
                    <span className="font-headline-sm text-headline-sm text-on-surface font-semibold mt-1 truncate max-w-full">
                      {note.prevNote.name}
                    </span>
                  </Link>
                ) : (
                  <div />
                )}

                {note.nextNote && (
                  <Link
                    href={buildNoteUrl(note.repository.slug, note.nextNote.path)}
                    className="p-space-md rounded-xl bg-surface-container-low hover:bg-surface-container transition-all group flex flex-col items-end text-right shadow-sm"
                  >
                    <span className="font-ui-label-sm text-on-surface-variant flex items-center gap-1 group-hover:text-primary">
                      Next Note
                      <span className="material-symbols-outlined text-sm">
                        arrow_forward
                      </span>
                    </span>
                    <span className="font-headline-sm text-headline-sm text-on-surface font-semibold mt-1 truncate max-w-full">
                      {note.nextNote.name}
                    </span>
                  </Link>
                )}
              </div>
            </footer>
          )}
        </article>
      </div>

      {/* Mobile Compact Bottom TOC & Reading Controls Trigger Bar */}
      <div className="xl:hidden fixed bottom-3 inset-x-3 z-40">
        <div className="flex items-center justify-between gap-space-sm p-2 rounded-xl bg-surface-container-lowest/95 backdrop-blur-xl shadow-lg border border-outline-variant/40">
          <button
            type="button"
            onClick={() => setMobileTocOpen(true)}
            className="flex items-center gap-1.5 px-3 py-2 min-h-[44px] rounded-lg bg-surface-container-low text-on-surface font-ui-label-md hover:bg-primary-fixed transition-colors"
          >
            <span className="material-symbols-outlined text-[18px] text-primary">
              toc
            </span>
            <span>Contents ({note.headings.length})</span>
          </button>

          <div className="flex items-center gap-1">
            <Link
              href="/"
              aria-label="Return to Study Home"
              title="Return to Study Home"
              className="w-11 h-11 flex items-center justify-center rounded-lg bg-surface-container-low text-on-surface-variant hover:text-primary transition-colors"
            >
              <span className="material-symbols-outlined text-[18px]">
                home
              </span>
            </Link>
            <button
              type="button"
              onClick={toggleCompleted}
              aria-label={completed ? "Mark as unread" : "Mark as completed"}
              className={`w-11 h-11 flex items-center justify-center rounded-lg transition-colors ${
                completed
                  ? "bg-emerald-600 text-white"
                  : "bg-surface-container-low text-on-surface-variant hover:text-emerald-600"
              }`}
            >
              <span
                className="material-symbols-outlined text-[18px]"
                style={completed ? { fontVariationSettings: "'FILL' 1" } : undefined}
              >
                check_circle
              </span>
            </button>
            <button
              type="button"
              disabled={!isOnline}
              aria-label="Bookmark note"
              title={!isOnline ? "Bookmarks require internet connection" : undefined}
              onClick={toggleBookmark}
              className={`w-11 h-11 flex items-center justify-center rounded-lg transition-colors disabled:opacity-40 disabled:cursor-not-allowed disabled:pointer-events-none ${
                bookmarked
                  ? "bg-primary text-on-primary"
                  : "bg-surface-container-low text-on-surface-variant"
              }`}
            >
              <span
                className="material-symbols-outlined text-[18px]"
                style={bookmarked ? { fontVariationSettings: "'FILL' 1" } : undefined}
              >
                bookmark
              </span>
            </button>
          </div>
        </div>
      </div>

      {/* Mobile TOC & Theme Bottom Sheet */}
      {mobileTocOpen && (
        <div
          className="xl:hidden fixed inset-0 z-[95] bg-on-surface/40 backdrop-blur-xs flex items-end"
          onClick={() => setMobileTocOpen(false)}
        >
          <div
            className="w-full max-h-[75vh] bg-surface-container-lowest rounded-t-2xl p-4 shadow-2xl overflow-y-auto space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <span className="font-headline-sm text-headline-sm text-on-surface">
                Table of Contents &amp; Theme
              </span>
              <button
                type="button"
                onClick={() => setMobileTocOpen(false)}
                className="w-10 h-10 rounded-lg bg-surface-container-low flex items-center justify-center"
              >
                <span className="material-symbols-outlined">close</span>
              </button>
            </div>
            <ThemeQuickPill
              theme={prefs.theme}
              onSelect={(t) => void updatePrefs({ theme: t })}
            />
            <div className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-surface-container-low border border-outline-variant/30">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  aria-label="Decrease reading size"
                  onClick={() => cycleFontSize("dec")}
                  className="px-3 py-1.5 rounded-lg bg-surface-container-lowest border border-outline-variant/40 text-xs font-semibold text-on-surface hover:bg-surface-container"
                >
                  A-
                </button>
                <span className="text-xs font-mono text-on-surface-variant px-1 uppercase">
                  {prefs.fontSize}
                </span>
                <button
                  type="button"
                  aria-label="Increase reading size"
                  onClick={() => cycleFontSize("inc")}
                  className="px-3 py-1.5 rounded-lg bg-surface-container-lowest border border-outline-variant/40 text-xs font-semibold text-on-surface hover:bg-surface-container"
                >
                  A+
                </button>
              </div>
              <button
                type="button"
                onClick={() => {
                  setMobileTocOpen(false);
                  setShareOpen(true);
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-primary-fixed text-on-primary-fixed text-xs font-semibold"
              >
                <span className="material-symbols-outlined text-[16px]">share</span>
                <span>Share</span>
              </button>
            </div>
            <nav className="space-y-1">
              {note.headings.map((h, i) => {
                const active = activeHeading === h.id;
                return (
                  <a
                    key={`${h.id}-${i}`}
                    href={`#${h.id}`}
                    onClick={(e) => {
                      e.preventDefault();
                      setMobileTocOpen(false);
                      setTimeout(() => scrollToHeading(h.id), 40);
                    }}
                    style={{ paddingLeft: `${(h.level - 1) * 12 + 12}px` }}
                    className={`block py-2.5 pr-3 rounded-lg font-ui-body transition-colors border-l-2 ${
                      active
                        ? "bg-primary-fixed/80 text-on-primary-fixed font-semibold border-primary"
                        : "border-transparent hover:bg-surface-container-low text-on-surface"
                    }`}
                  >
                    {h.text}
                  </a>
                );
              })}
            </nav>
          </div>
        </div>
      )}

      <NoteShareModal
        repoSlug={note.repository.slug}
        notePath={note.path}
        open={shareOpen}
        onClose={() => setShareOpen(false)}
      />
    </WorkspaceShell>
  );
}

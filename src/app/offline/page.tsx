"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import {
  getAllOfflineNotes,
  getOfflineNoteByPath,
  type OfflineNoteRecord,
} from "@/lib/offline/offline-store";
import { MarkdownRenderer } from "@/components/MarkdownRenderer";
import { EmbeddedNoteQuiz } from "@/components/notes/EmbeddedNoteQuiz";

function parseNoteRouteFromLocation(): { repoSlug: string; path: string } | null {
  if (typeof window === "undefined") return null;
  const params = new URLSearchParams(window.location.search);
  const queryRepo = params.get("repo");
  const queryPath = params.get("path");
  if (queryRepo && queryPath) {
    return { repoSlug: queryRepo, path: queryPath };
  }
  const m = window.location.pathname.match(/^\/r\/([^/]+)\/blob\/(.+)$/);
  if (!m) return null;
  const repoSlug = decodeURIComponent(m[1]);
  const notePath = m[2]
    .split("/")
    .map((s) => decodeURIComponent(s))
    .join("/");
  return { repoSlug, path: notePath };
}

export default function OfflinePage() {
  const [notes, setNotes] = useState<OfflineNoteRecord[]>([]);
  const [activeNote, setActiveNote] = useState<OfflineNoteRecord | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    const init = async () => {
      try {
        const target = parseNoteRouteFromLocation();
        if (target) {
          const hit = await getOfflineNoteByPath(target.repoSlug, target.path);
          if (!cancelled && hit) {
            setActiveNote(hit);
          }
        }
        const all = await getAllOfflineNotes();
        if (!cancelled) {
          setNotes(all);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void init();
    return () => {
      cancelled = true;
    };
  }, []);

  if (loading) {
    return (
      <div className="min-h-screen bg-surface text-on-surface flex items-center justify-center p-6 text-sm text-on-surface-variant">
        Loading offline library...
      </div>
    );
  }

  if (activeNote) {
    return (
      <div className="min-h-screen bg-surface text-on-surface px-4 py-6 flex justify-center">
        <div className="w-full max-w-4xl bg-surface-container-lowest rounded-2xl border border-outline-variant/40 shadow-sm p-4 sm:p-8 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-outline-variant/30 text-xs">
            <div className="flex items-center gap-2 text-on-surface-variant">
              <span className="px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-300 font-semibold flex items-center gap-1">
                <span className="material-symbols-outlined text-[14px]">cloud_off</span>
                Offline Cache
              </span>
              <span className="truncate font-mono">
                {activeNote.repoSlug} / {activeNote.folderPath || "root"}
              </span>
            </div>
            <button
              type="button"
              onClick={() => {
                setActiveNote(null);
                window.history.replaceState(null, "", "/offline");
              }}
              className="px-3 py-1.5 rounded-lg bg-surface-container-low hover:bg-surface-container text-on-surface font-medium"
            >
              All Offline Notes ({notes.length})
            </button>
          </div>

          <h1 className="font-headline-lg text-2xl sm:text-3xl font-bold text-on-surface">
            {activeNote.title}
          </h1>

          <MarkdownRenderer html={activeNote.html} calloutToggleSignal={0} />

          {(activeNote.quizSubUnitIds.length > 0 ||
            activeNote.quizUnitIds.length > 0) && (
            <EmbeddedNoteQuiz
              subUnitIds={activeNote.quizSubUnitIds}
              unitIds={activeNote.quizUnitIds}
              repoSlug={activeNote.repoSlug}
              notePath={activeNote.path}
            />
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-surface text-on-surface px-4 py-8 flex justify-center">
      <div className="max-w-3xl w-full bg-surface-container-lowest rounded-2xl border border-outline-variant/40 shadow-sm p-6 sm:p-8 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-primary-fixed text-on-primary-fixed flex items-center justify-center shrink-0">
              <span className="material-symbols-outlined text-[22px]">offline_pin</span>
            </div>
            <div>
              <h1 className="font-headline-md text-xl font-bold text-on-surface">
                Offline Study Library
              </h1>
              <p className="text-xs text-on-surface-variant">
                You are offline. Open any downloaded note below or launch Practice once reconnected/cached.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-3.5 py-2 rounded-xl bg-primary text-on-primary text-xs font-semibold hover:bg-primary/90"
            >
              Try Again
            </button>
            <Link
              href="/"
              className="px-3.5 py-2 rounded-xl border border-outline-variant/50 bg-surface-container-low text-on-surface text-xs font-medium"
            >
              Home
            </Link>
          </div>
        </div>

        {notes.length === 0 ? (
          <div className="p-8 rounded-xl bg-surface-container-low/50 border border-outline-variant/30 text-center space-y-2">
            <p className="text-sm font-medium text-on-surface">
              No downloaded folders yet
            </p>
            <p className="text-xs text-on-surface-variant">
              When online, click the download icon next to any folder in the left sidebar to save all notes and quizzes for offline access.
            </p>
          </div>
        ) : (
          <div className="space-y-2">
            <div className="text-xs font-semibold text-on-surface-variant uppercase tracking-wider">
              Downloaded Notes ({notes.length})
            </div>
            <div className="grid grid-cols-1 gap-2">
              {notes.map((n) => (
                <button
                  key={n.key}
                  type="button"
                  onClick={() => {
                    setActiveNote(n);
                    window.history.replaceState(
                      null,
                      "",
                      `/offline?repo=${encodeURIComponent(n.repoSlug)}&path=${encodeURIComponent(n.path)}`
                    );
                  }}
                  className="w-full text-left p-3.5 rounded-xl bg-surface-container-low/50 hover:bg-surface-container border border-outline-variant/35 flex items-center justify-between gap-3 transition-colors"
                >
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-on-surface truncate">
                      {n.title}
                    </div>
                    <div className="text-[11px] text-on-surface-variant font-mono truncate">
                      {n.repoSlug} / {n.path}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0 text-xs">
                    {(n.quizSubUnitIds.length > 0 || n.quizUnitIds.length > 0) && (
                      <span className="px-2 py-0.5 rounded-full bg-primary-fixed text-on-primary-fixed text-[11px] font-medium">
                        Quiz ready
                      </span>
                    )}
                    <span className="material-symbols-outlined text-[18px] text-primary">
                      arrow_forward
                    </span>
                  </div>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

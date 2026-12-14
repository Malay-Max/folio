"use client";

import React, { useEffect, useMemo, useState } from "react";
import type {
  GoalFolderMappingRecord,
  KindleFlashcardFolderNode,
  KindleFlashcardsPayload,
  PermittedFolderOption,
} from "@/lib/study/flashcards";

function PreviewFolderBranch({
  folder,
  depth = 0,
}: {
  folder: KindleFlashcardFolderNode;
  depth?: number;
}) {
  return (
    <div
      className="space-y-1"
      style={{ paddingLeft: depth > 0 ? `${Math.min(depth * 14, 42)}px` : undefined }}
    >
      <div className="flex items-center justify-between gap-2 text-xs font-medium text-on-surface py-0.5">
        <div className="flex items-center gap-1.5 min-w-0">
          <span className="material-symbols-outlined text-[15px] text-primary shrink-0">
            folder
          </span>
          <span className="truncate">{folder.name}</span>
        </div>
        <span className="font-mono text-[10px] text-on-surface-variant shrink-0">
          {folder.card_count} cards
        </span>
      </div>
      {folder.folders.map((sub) => (
        <PreviewFolderBranch key={sub.path} folder={sub} depth={depth + 1} />
      ))}
      {folder.notes.map((n) => (
        <div
          key={n.path}
          className="flex items-center justify-between gap-2 text-[11px] text-on-surface-variant pl-5 py-0.5"
        >
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="material-symbols-outlined text-[13px] shrink-0">
              style
            </span>
            <span className="truncate">{n.title}</span>
          </div>
          <span className="font-mono text-[10px] text-primary shrink-0">
            {n.card_count}
          </span>
        </div>
      ))}
    </div>
  );
}

export function GoalFlashcardsMappingCard({
  goalId,
  goalName,
}: {
  goalId: string;
  goalName: string;
}) {
  const [mappings, setMappings] = useState<GoalFolderMappingRecord[]>([]);
  const [permittedFolders, setPermittedFolders] = useState<PermittedFolderOption[]>([]);
  const [payload, setPayload] = useState<KindleFlashcardsPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [folderQuery, setFolderQuery] = useState("");
  const [pickerOpen, setPickerOpen] = useState(false);
  const [showPreviewTree, setShowPreviewTree] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      try {
        const res = await fetch("/api/study/flashcards/mappings?preview=1", {
          cache: "no-store",
        });
        if (!res.ok) return;
        const json = (await res.json()) as {
          mappings: GoalFolderMappingRecord[];
          permittedFolders: PermittedFolderOption[];
          payload: KindleFlashcardsPayload | null;
        };
        if (!cancelled) {
          setMappings(json.mappings || []);
          setPermittedFolders(json.permittedFolders || []);
          setPayload(json.payload || null);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const goalMappings = useMemo(
    () => mappings.filter((m) => m.goalId === goalId),
    [mappings, goalId]
  );

  const mappedKeySet = useMemo(
    () => new Set(goalMappings.map((m) => `${m.repositoryId}::${m.folderPath}`)),
    [goalMappings]
  );

  const goalBundle = useMemo(
    () => payload?.goals.find((g) => g.goal_id === goalId) ?? null,
    [payload, goalId]
  );

  const availableFolderOptions = useMemo(() => {
    const q = folderQuery.trim().toLowerCase();
    return permittedFolders
      .filter((f) => !mappedKeySet.has(`${f.repositoryId}::${f.folderPath}`))
      .filter(
        (f) =>
          !q ||
          f.folderPath.toLowerCase().includes(q) ||
          f.repoName.toLowerCase().includes(q)
      )
      .slice(0, 40);
  }, [permittedFolders, mappedKeySet, folderQuery]);

  const handleAddMapping = async (folder: PermittedFolderOption) => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/study/flashcards/mappings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          goalId,
          repositoryId: folder.repositoryId,
          folderPath: folder.folderPath,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error || "Failed to map folder");
      }
      setMappings(json.mappings || []);
      setPayload(json.payload || null);
      setFolderQuery("");
      setPickerOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to map folder");
    } finally {
      setBusy(false);
    }
  };

  const handleRemoveMapping = async (mappingId: string) => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/study/flashcards/mappings?id=${encodeURIComponent(mappingId)}`,
        { method: "DELETE" }
      );
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error || "Failed to remove folder mapping");
      }
      setMappings(json.mappings || []);
      setPayload(json.payload || null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to remove mapping");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section
      id="sec-flashcards"
      className="bg-surface-container-low/50 rounded-xl border border-outline-variant/40 p-4 space-y-3"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="space-y-0.5">
          <div className="flex items-center gap-2">
            <span className="material-symbols-outlined text-[18px] text-primary">
              style
            </span>
            <h2 className="font-headline-sm text-base font-semibold text-on-surface">
              Kindle Flashcards — {goalName}
            </h2>
          </div>
          <p className="text-xs text-on-surface-variant">
            Map study folders to push only this goal&apos;s flashcards (keeping your folder structure) to Kindle.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {goalBundle && goalBundle.card_count > 0 && (
            <button
              type="button"
              onClick={() => setShowPreviewTree((v) => !v)}
              className="px-2.5 py-1.5 rounded-lg border border-outline-variant/40 bg-surface-container-lowest hover:bg-surface-container text-xs font-medium text-on-surface flex items-center gap-1"
            >
              <span className="material-symbols-outlined text-[15px]">
                account_tree
              </span>
              <span>
                {showPreviewTree ? "Hide Tree" : `${goalBundle.card_count} cards in ${goalBundle.note_count} notes`}
              </span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setPickerOpen((v) => !v)}
            disabled={busy || loading}
            className="px-3 py-1.5 rounded-lg bg-primary text-on-primary hover:bg-primary/90 text-xs font-semibold flex items-center gap-1 disabled:opacity-50"
          >
            <span className="material-symbols-outlined text-[15px]">
              add
            </span>
            <span>Map Folder</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="p-2.5 rounded-lg bg-error-container/30 border border-error/40 text-xs text-on-error-container">
          {error}
        </div>
      )}

      {/* Mapped Folder Chips */}
      {loading ? (
        <div className="text-xs text-on-surface-variant">
          Loading folder mappings...
        </div>
      ) : goalMappings.length === 0 ? (
        <div className="p-3 rounded-xl bg-surface-container-lowest border border-dashed border-outline-variant/60 text-xs text-on-surface-variant">
          No note folders mapped to <strong>{goalName}</strong> yet. Click{" "}
          <strong>+ Map Folder</strong> to select folders to push to your Kindle.
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          {goalMappings.map((m) => (
            <div
              key={m.id}
              className="inline-flex items-center gap-1.5 pl-2.5 pr-1.5 py-1 rounded-full bg-primary-fixed/80 text-on-primary-fixed text-xs font-medium"
            >
              <span className="material-symbols-outlined text-[14px]">
                folder_open
              </span>
              <span className="font-mono text-[11px]">
                {m.repoSlug}:/{m.folderPath}
              </span>
              <button
                type="button"
                aria-label={`Remove ${m.folderPath}`}
                disabled={busy}
                onClick={() => void handleRemoveMapping(m.id)}
                className="w-5 h-5 rounded-full hover:bg-on-primary-fixed/15 flex items-center justify-center transition-colors disabled:opacity-40"
              >
                <span className="material-symbols-outlined text-[13px]">
                  close
                </span>
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Folder Picker Dropdown */}
      {pickerOpen && (
        <div className="p-3 rounded-xl bg-surface-container-lowest border border-outline-variant/50 space-y-2.5">
          <div className="relative">
            <span className="material-symbols-outlined text-[16px] text-on-surface-variant absolute left-2.5 top-1/2 -translate-y-1/2">
              search
            </span>
            <input
              type="text"
              value={folderQuery}
              onChange={(e) => setFolderQuery(e.target.value)}
              placeholder="Search permitted folders to map..."
              className="w-full pl-8 pr-3 py-1.5 rounded-lg bg-surface-container-low border border-outline-variant/50 text-xs text-on-surface focus:outline-none focus:border-primary"
            />
          </div>
          <div className="max-h-52 overflow-y-auto divide-y divide-outline-variant/20">
            {availableFolderOptions.length === 0 ? (
              <div className="py-4 text-center text-xs text-on-surface-variant">
                No matching unmapped folders found.
              </div>
            ) : (
              availableFolderOptions.map((f) => (
                <button
                  key={`${f.repositoryId}::${f.folderPath}`}
                  type="button"
                  disabled={busy}
                  onClick={() => void handleAddMapping(f)}
                  className="w-full px-2.5 py-2 flex items-center justify-between gap-2 text-left hover:bg-surface-container-low rounded-lg text-xs transition-colors"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="material-symbols-outlined text-[15px] text-primary shrink-0">
                      folder
                    </span>
                    <span className="font-mono truncate text-on-surface">
                      {f.folderPath}
                    </span>
                  </div>
                  <span className="text-[11px] font-mono text-on-surface-variant shrink-0">
                    {f.repoName} · {f.noteCount} notes
                  </span>
                </button>
              ))
            )}
          </div>
        </div>
      )}

      {/* Nested Preview Tree */}
      {showPreviewTree && goalBundle && (
        <div className="p-3 rounded-xl bg-surface-container-lowest border border-outline-variant/40 space-y-2 max-h-72 overflow-y-auto">
          <div className="flex items-center justify-between text-[11px] text-on-surface-variant border-b border-outline-variant/25 pb-1.5">
            <span>Kindle Folder Structure Preview</span>
            {payload && (
              <span className="font-mono">
                sync hash: {payload.version_hash}
              </span>
            )}
          </div>
          {goalBundle.folders.map((folder) => (
            <PreviewFolderBranch key={folder.path} folder={folder} />
          ))}
          {goalBundle.notes.map((n) => (
            <div
              key={n.path}
              className="flex items-center justify-between gap-2 text-xs text-on-surface-variant py-0.5"
            >
              <span className="truncate">{n.title}</span>
              <span className="font-mono text-[10px] text-primary">
                {n.card_count} cards
              </span>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

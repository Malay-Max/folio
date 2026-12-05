"use client";

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";

interface SearchHit {
  repositoryId: string;
  repoSlug: string;
  repoName: string;
  path: string;
  parentPath: string;
  name: string;
  title: string;
  snippet: string;
  tags: string[];
  readingMinutes: number;
  equationCount: number;
  diagramCount: number;
}

export function CommandPalette({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SearchHit[]>([]);
  const [loading, setLoading] = useState(false);
  const [activeIdx, setActiveIdx] = useState(0);

  useEffect(() => {
    if (!open) return;
    setActiveIdx(0);
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setLoading(true);
      try {
        const res = await fetch(
          `/api/search?q=${encodeURIComponent(query)}`,
          { signal: controller.signal }
        );
        if (res.ok) {
          const data = await res.json();
          setResults((data.results || []).slice(0, 12));
        }
      } catch {
        // ignore abort
      } finally {
        setLoading(false);
      }
    }, 120);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [open, query]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        setActiveIdx((i) => Math.min(results.length - 1, i + 1));
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setActiveIdx((i) => Math.max(0, i - 1));
      } else if (e.key === "Enter" && results[activeIdx]) {
        e.preventDefault();
        const hit = results[activeIdx];
        const encoded = hit.path
          .split("/")
          .map((s) => encodeURIComponent(s))
          .join("/");
        onClose();
        router.push(`/r/${encodeURIComponent(hit.repoSlug)}/blob/${encoded}`);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, results, activeIdx, onClose, router]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[100] bg-on-surface/40 backdrop-blur-sm flex items-start justify-center pt-[10vh] px-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl bg-surface-container-lowest rounded-xl shadow-2xl border border-outline-variant/50 overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-3 px-4 py-3 border-b border-outline-variant/40">
          <span className="material-symbols-outlined text-primary text-[20px]">
            search
          </span>
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Jump to note, equation, subject, or #tag (ACL-scoped)..."
            className="flex-1 bg-transparent text-on-surface placeholder:text-on-surface-variant font-ui-body text-ui-body focus:outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            className="px-2 py-0.5 rounded bg-surface-container-low text-on-surface-variant font-code-block text-code-block hover:text-on-surface"
          >
            ESC
          </button>
        </div>

        <div className="max-h-[60vh] overflow-y-auto p-2 space-y-1 gf-scroll">
          {loading && (
            <div className="px-4 py-6 text-center text-on-surface-variant font-ui-label-md">
              Searching authorized study notes...
            </div>
          )}
          {!loading && results.length === 0 && (
            <div className="px-4 py-8 text-center text-on-surface-variant font-ui-body">
              No matching notes found within your permitted folders.
            </div>
          )}
          {!loading &&
            results.map((hit, idx) => {
              const encoded = hit.path
                .split("/")
                .map((s) => encodeURIComponent(s))
                .join("/");
              const href = `/r/${encodeURIComponent(hit.repoSlug)}/blob/${encoded}`;
              const isSelected = idx === activeIdx;
              return (
                <Link
                  key={`${hit.repositoryId}-${hit.path}`}
                  href={href}
                  onClick={onClose}
                  className={`flex flex-col gap-1 p-3 rounded-lg transition-colors ${
                    isSelected
                      ? "bg-primary-fixed/60 text-on-surface"
                      : "hover:bg-surface-container-low"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-ui-label-sm text-ui-label-sm text-primary truncate">
                      {hit.repoSlug} / {hit.parentPath || "root"}
                    </span>
                    <span className="font-code-block text-code-block text-on-surface-variant shrink-0">
                      {hit.readingMinutes}m read
                    </span>
                  </div>
                  <div className="font-headline-sm text-headline-sm text-on-surface">
                    {hit.title}
                  </div>
                  <p className="font-ui-body text-ui-body text-on-surface-variant line-clamp-2">
                    {hit.snippet}
                  </p>
                </Link>
              );
            })}
        </div>

        <div className="px-4 py-2 bg-surface-container-low border-t border-outline-variant/40 flex items-center justify-between font-ui-label-sm text-ui-label-sm text-on-surface-variant">
          <span>Only paths allowed by your RBAC rules are shown</span>
          <Link href="/search" onClick={onClose} className="text-primary hover:underline">
            Open Full Search →
          </Link>
        </div>
      </div>
    </div>
  );
}

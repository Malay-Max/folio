"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";

export interface SearchHitItem {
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
  extension: string;
}

export function SearchClient({
  initialResults,
}: {
  initialResults: SearchHitItem[];
}) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SearchHitItem[]>(initialResults);
  const [searching, setSearching] = useState(false);
  const [filter, setFilter] = useState<"all" | "equations" | "diagrams" | "code">(
    "all"
  );

  useEffect(() => {
    const trimmed = query.trim();
    if (!trimmed) {
      setResults(initialResults);
      setSearching(false);
      return;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setSearching(true);
      try {
        const res = await fetch(
          `/api/search?q=${encodeURIComponent(trimmed)}`,
          { signal: controller.signal, cache: "no-store" }
        );
        if (res.ok) {
          const data = (await res.json()) as { results: SearchHitItem[] };
          setResults(data.results || []);
        }
      } catch {
        // ignore abort or transient errors
      } finally {
        setSearching(false);
      }
    }, 200);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [initialResults, query]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return results.filter((item) => {
      if (filter === "equations" && item.equationCount === 0) return false;
      if (filter === "diagrams" && item.diagramCount === 0) return false;
      if (
        filter === "code" &&
        ![".py", ".ts", ".js", ".cpp", ".rs"].includes(item.extension) &&
        !item.snippet.includes("import ")
      ) {
        return false;
      }
      if (!q) return true;
      return `${item.title} ${item.path} ${item.snippet} ${item.tags.join(" ")}`
        .toLowerCase()
        .includes(q);
    });
  }, [results, query, filter]);

  return (
    <div className="px-4 md:px-space-lg py-space-md md:py-space-lg flex justify-center">
      <div className="w-full max-w-4xl bg-surface-container-lowest rounded-xl border border-outline-variant/40 shadow-sm p-4 sm:p-space-lg space-y-space-md">
        <div className="relative w-full">
        <span className="material-symbols-outlined absolute left-3.5 top-1/2 -translate-y-1/2 text-primary text-[20px] pointer-events-none">
          search
        </span>
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search permitted notes, equations, #tags..."
          className="w-full h-11 pl-11 pr-10 rounded-xl bg-surface-container-lowest text-on-surface placeholder:text-on-surface-variant font-ui-body shadow-sm border border-outline-variant/40 focus:outline-none focus:ring-2 focus:ring-primary"
        />
        {query && (
          <button
            type="button"
            onClick={() => setQuery("")}
            className="absolute right-2 top-1/2 -translate-y-1/2 w-8 h-8 rounded-lg flex items-center justify-center text-on-surface-variant hover:text-on-surface"
          >
            <span className="material-symbols-outlined text-[18px]">close</span>
          </button>
        )}
      </div>

      {/* Filter Scope Chips */}
      <div className="flex flex-wrap items-center gap-space-xs">
        {(
          [
            { id: "all", label: `All (${initialResults.length})` },
            { id: "equations", label: "KaTeX Equations" },
            { id: "diagrams", label: "Mermaid Diagrams" },
            { id: "code", label: "Code Snippets" },
          ] as const
        ).map((c) => {
          const active = filter === c.id;
          return (
            <button
              key={c.id}
              type="button"
              onClick={() => setFilter(c.id)}
              className={`px-3 py-1.5 rounded-full font-ui-label-sm shrink-0 transition-colors ${
                active
                  ? "bg-primary text-on-primary"
                  : "bg-surface-container-low text-on-surface-variant hover:text-on-surface"
              }`}
            >
              {c.label}
            </button>
          );
        })}
      </div>

      <div className="flex items-center justify-between">
        <span className="font-ui-label-sm text-on-surface-variant uppercase">
          {searching
            ? "Searching..."
            : query.trim()
              ? `${filtered.length} Authorized Result${filtered.length === 1 ? "" : "s"}`
              : `Latest ${filtered.length} Notes`}
        </span>
        <span className="font-ui-label-sm text-tertiary">ACL-Scoped</span>
      </div>

      <div className="flex flex-col gap-space-sm">
        {filtered.map((item) => {
          const encoded = item.path
            .split("/")
            .map((s) => encodeURIComponent(s))
            .join("/");
          const href = `/r/${encodeURIComponent(item.repoSlug)}/blob/${encoded}`;
          return (
            <Link
              key={`${item.repositoryId}-${item.path}`}
              href={href}
              className="bg-surface-container-lowest rounded-xl p-space-md shadow-sm border border-outline-variant/40 hover:border-primary/40 flex flex-col gap-space-xs transition-colors"
            >
              <div className="flex items-center justify-between gap-space-xs">
                <span className="font-ui-label-sm text-primary truncate">
                  {item.repoSlug} / {item.parentPath || "root"}
                </span>
                <span className="font-ui-label-sm text-on-surface-variant tabular-nums shrink-0">
                  {item.readingMinutes}m
                </span>
              </div>
              <h2 className="font-headline-sm text-headline-sm text-on-surface">
                {item.title}
              </h2>
              <p className="font-body-sm text-body-sm text-on-surface-variant line-clamp-2">
                {item.snippet}
              </p>
              <div className="flex flex-wrap items-center gap-space-xs pt-1">
                {item.tags.slice(0, 3).map((t) => (
                  <span
                    key={t}
                    className="px-2 py-0.5 rounded bg-primary-fixed text-on-primary-fixed font-code-block text-xs"
                  >
                    #{t}
                  </span>
                ))}
                {item.equationCount > 0 && (
                  <span className="px-2 py-0.5 rounded bg-surface-container-low text-on-surface-variant font-ui-label-sm">
                    {item.equationCount} KaTeX
                  </span>
                )}
                {item.diagramCount > 0 && (
                  <span className="px-2 py-0.5 rounded bg-secondary-fixed text-on-secondary-fixed font-ui-label-sm">
                    {item.diagramCount} Mermaid
                  </span>
                )}
              </div>
            </Link>
          );
        })}
      </div>
      </div>
    </div>
  );
}

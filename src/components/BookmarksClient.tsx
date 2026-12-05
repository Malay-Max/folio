"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";

export interface BookmarkEntry {
  repositoryId: string;
  repoSlug: string;
  repoName: string;
  path: string;
  parentPath: string;
  title: string;
  subject: string;
  readingMinutes: number;
  excerpt: string;
  createdAt: string;
}

export function BookmarksClient({
  initialBookmarks,
}: {
  initialBookmarks: BookmarkEntry[];
}) {
  const [bookmarks, setBookmarks] = useState(initialBookmarks);
  const [query, setQuery] = useState("");

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return bookmarks;
    return bookmarks.filter((b) =>
      `${b.title} ${b.parentPath} ${b.subject} ${b.excerpt}`
        .toLowerCase()
        .includes(q)
    );
  }, [bookmarks, query]);

  const removeBookmark = async (repoSlug: string, path: string) => {
    const res = await fetch("/api/bookmarks", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ repoSlug, path }),
    });
    if (res.ok) {
      setBookmarks((prev) =>
        prev.filter((b) => !(b.repoSlug === repoSlug && b.path === path))
      );
    }
  };

  return (
    <div className="px-4 md:px-space-lg py-space-md md:py-space-lg flex justify-center">
      <div className="w-full max-w-4xl bg-surface-container-lowest rounded-xl border border-outline-variant/40 shadow-sm p-4 sm:p-space-lg space-y-space-md">
        <section className="bg-surface-container-low/60 rounded-xl p-space-md border border-outline-variant/40 flex items-center justify-between gap-space-sm">
        <div className="flex items-center gap-space-sm min-w-0">
          <div className="w-10 h-10 rounded-lg bg-primary-fixed flex items-center justify-center shrink-0">
            <span
              className="material-symbols-outlined text-on-primary-fixed text-[22px]"
              style={{ fontVariationSettings: "'FILL' 1" }}
            >
              bookmarks
            </span>
          </div>
          <div className="flex flex-col min-w-0">
            <h1 className="font-headline-sm text-headline-sm text-on-surface truncate">
              Saved Study Notes
            </h1>
            <span className="font-ui-label-sm text-on-surface-variant">
              {bookmarks.length} bookmarked notes (ACL-filtered)
            </span>
          </div>
        </div>
        <span className="px-space-sm py-1 rounded-full bg-secondary-fixed text-on-secondary-fixed font-ui-label-sm shrink-0">
          {bookmarks.length} Notes
        </span>
      </section>

      <div className="relative w-full">
        <span className="material-symbols-outlined absolute left-3.5 top-1/2 -translate-y-1/2 text-on-surface-variant text-[20px] pointer-events-none">
          filter_list
        </span>
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Filter bookmarked notes..."
          className="w-full h-11 pl-11 pr-10 rounded-xl bg-surface-container-lowest text-on-surface placeholder:text-on-surface-variant font-ui-body border border-outline-variant/40 focus:outline-none focus:ring-2 focus:ring-primary"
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

      {filtered.length === 0 ? (
        <div className="flex flex-col items-center justify-center text-center py-space-xl px-space-md rounded-xl bg-surface-container-low gap-space-sm">
          <div className="w-12 h-12 rounded-full bg-surface-container-lowest flex items-center justify-center shadow-sm">
            <span className="material-symbols-outlined text-on-surface-variant text-[24px]">
              bookmark_border
            </span>
          </div>
          <p className="font-headline-sm text-on-surface">
            No matching bookmarks
          </p>
          <p className="font-ui-body text-on-surface-variant">
            {query
              ? "Try another keyword or clear your filter."
              : "Bookmark any study note while reading to keep it handy here."}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-space-sm">
          {filtered.map((bm) => {
            const encoded = bm.path
              .split("/")
              .map((s) => encodeURIComponent(s))
              .join("/");
            const href = `/r/${encodeURIComponent(bm.repoSlug)}/blob/${encoded}`;
            return (
              <article
                key={`${bm.repositoryId}-${bm.path}`}
                className="bg-surface-container-lowest rounded-xl p-space-md shadow-sm border border-outline-variant/40 flex flex-col justify-between gap-space-sm"
              >
                <div className="flex items-start justify-between gap-space-sm">
                  <div className="flex flex-col gap-space-xs min-w-0">
                    <div className="flex items-center gap-space-xs text-on-surface-variant">
                      <span className="material-symbols-outlined text-[14px] text-primary">
                        folder_open
                      </span>
                      <span className="font-ui-label-sm truncate">
                        {bm.parentPath || bm.repoSlug}
                      </span>
                    </div>
                    <Link
                      href={href}
                      className="font-headline-sm text-headline-sm text-on-surface hover:text-primary transition-colors text-balance"
                    >
                      {bm.title}
                    </Link>
                  </div>
                  <button
                    type="button"
                    aria-label="Remove bookmark"
                    onClick={() => void removeBookmark(bm.repoSlug, bm.path)}
                    className="w-10 h-10 rounded-lg bg-primary-fixed text-on-primary-fixed flex items-center justify-center shrink-0 hover:bg-error-container hover:text-on-error-container transition-colors"
                  >
                    <span
                      className="material-symbols-outlined text-[20px]"
                      style={{ fontVariationSettings: "'FILL' 1" }}
                    >
                      bookmark
                    </span>
                  </button>
                </div>

                <p className="font-body-sm text-body-sm text-on-surface-variant line-clamp-2">
                  {bm.excerpt}
                </p>

                <div className="flex items-center justify-between gap-space-xs pt-1 border-t border-outline-variant/30">
                  <div className="flex items-center gap-space-xs">
                    {bm.subject && (
                      <span className="px-2 py-0.5 rounded bg-primary-fixed text-on-primary-fixed font-ui-label-sm">
                        {bm.subject}
                      </span>
                    )}
                    <span className="px-2 py-0.5 rounded bg-surface-container-low text-on-surface-variant font-code-inline text-xs">
                      {bm.readingMinutes}m read
                    </span>
                  </div>
                  <span className="font-ui-label-sm text-on-surface-variant">
                    {new Date(bm.createdAt).toLocaleDateString()}
                  </span>
                </div>
              </article>
            );
          })}
        </div>
      )}
      </div>
    </div>
  );
}

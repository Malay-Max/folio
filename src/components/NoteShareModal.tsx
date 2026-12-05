"use client";

import React, { useEffect, useState } from "react";
import type { NoteShareRecord } from "@/lib/types";

export function NoteShareModal({
  repoSlug,
  notePath,
  open,
  onClose,
}: {
  repoSlug: string;
  notePath: string;
  open: boolean;
  onClose: () => void;
}) {
  const [shares, setShares] = useState<NoteShareRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [expiresInHours, setExpiresInHours] = useState(168);
  const [password, setPassword] = useState("");
  const [creating, setCreating] = useState(false);
  const [newShareUrl, setNewShareUrl] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setNewShareUrl(null);
    setError(null);
    setLoading(true);
    fetch(
      `/api/shares?repoSlug=${encodeURIComponent(repoSlug)}&path=${encodeURIComponent(notePath)}`,
      { cache: "no-store" }
    )
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { shares?: NoteShareRecord[] } | null) => {
        if (data?.shares) setShares(data.shares);
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [notePath, open, repoSlug]);

  if (!open) return null;

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreating(true);
    setError(null);
    try {
      const res = await fetch("/api/shares", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          repoSlug,
          path: notePath,
          expiresInHours,
          password: password.trim() || undefined,
        }),
      });
      const data = (await res.json()) as {
        share?: NoteShareRecord & { sharePath: string };
        error?: string;
      };
      if (!res.ok || !data.share) {
        setError(data.error || "Failed to create share link.");
      } else {
        const fullUrl = `${window.location.origin}${data.share.sharePath}`;
        setNewShareUrl(fullUrl);
        setShares((prev) => [data.share!, ...prev]);
        setPassword("");
        try {
          await navigator.clipboard.writeText(fullUrl);
          setCopied(true);
          setTimeout(() => setCopied(false), 2000);
        } catch {
          // ignore clipboard denial
        }
      }
    } catch {
      setError("Network error while creating share link.");
    } finally {
      setCreating(false);
    }
  };

  const handleRevoke = async (id: string) => {
    const res = await fetch(`/api/shares?id=${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
    if (res.ok) {
      setShares((prev) => prev.filter((s) => s.id !== id));
    }
  };

  return (
    <div
      className="fixed inset-0 z-[100] bg-on-surface/40 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md bg-surface-container-lowest rounded-2xl border border-outline-variant/40 shadow-2xl p-space-lg space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="material-symbols-outlined text-primary text-[20px]">
              share
            </span>
            <h2 className="font-headline-sm text-base font-bold text-on-surface">
              Share Single Note
            </h2>
          </div>
          <button
            type="button"
            aria-label="Close share dialog"
            onClick={onClose}
            className="w-8 h-8 rounded-lg flex items-center justify-center text-on-surface-variant hover:bg-surface-container"
          >
            <span className="material-symbols-outlined text-[18px]">close</span>
          </button>
        </div>

        <p className="text-xs text-on-surface-variant">
          Create a read-only expiring link for this note only. Recipients cannot browse other notes in your vault.
        </p>

        <form onSubmit={handleCreate} className="space-y-3">
          <div className="grid grid-cols-2 gap-2.5">
            <label className="block space-y-1">
              <span className="text-[11px] font-medium text-on-surface-variant">
                Expires in
              </span>
              <select
                value={expiresInHours}
                onChange={(e) => setExpiresInHours(Number(e.target.value))}
                className="w-full px-2.5 py-2 rounded-xl bg-surface-container-low border border-outline-variant/50 text-xs text-on-surface"
              >
                <option value={24}>24 hours</option>
                <option value={168}>7 days</option>
                <option value={720}>30 days</option>
              </select>
            </label>

            <label className="block space-y-1">
              <span className="text-[11px] font-medium text-on-surface-variant">
                Password (optional)
              </span>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="None"
                className="w-full px-2.5 py-2 rounded-xl bg-surface-container-low border border-outline-variant/50 text-xs text-on-surface"
              />
            </label>
          </div>

          {error && (
            <div className="p-2 rounded-lg bg-error-container/40 text-on-error-container text-xs">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={creating}
            className="w-full py-2.5 rounded-xl bg-primary hover:bg-primary/90 text-on-primary text-xs font-semibold transition-colors disabled:opacity-50"
          >
            {creating ? "Generating..." : "Generate Share Link"}
          </button>
        </form>

        {newShareUrl && (
          <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/40 space-y-1.5">
            <div className="flex items-center justify-between text-xs font-semibold text-emerald-700 dark:text-emerald-300">
              <span>Link created</span>
              {copied && <span>Copied!</span>}
            </div>
            <div className="flex items-center gap-2">
              <input
                type="text"
                readOnly
                value={newShareUrl}
                className="flex-1 min-w-0 px-2 py-1 rounded bg-surface-container-lowest border border-outline-variant/40 text-[11px] font-mono text-on-surface"
              />
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard.writeText(newShareUrl);
                  setCopied(true);
                  setTimeout(() => setCopied(false), 2000);
                }}
                className="px-2.5 py-1 rounded bg-primary text-on-primary text-[11px] font-semibold shrink-0"
              >
                Copy
              </button>
            </div>
          </div>
        )}

        <div className="space-y-2 pt-2 border-t border-outline-variant/30">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-on-surface-variant">
            Active Links ({shares.length})
          </div>
          {loading ? (
            <p className="text-xs text-on-surface-variant">Loading...</p>
          ) : shares.length === 0 ? (
            <p className="text-xs text-on-surface-variant">
              No active share links for this note.
            </p>
          ) : (
            <div className="space-y-1.5 max-h-36 overflow-y-auto gf-scroll">
              {shares.map((s) => (
                <div
                  key={s.id}
                  className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg bg-surface-container-low text-xs"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 font-medium text-on-surface">
                      {s.hasPassword && (
                        <span className="material-symbols-outlined text-[13px] text-primary">
                          lock
                        </span>
                      )}
                      <span>
                        Expires {new Date(s.expiresAt).toLocaleDateString()}
                      </span>
                    </div>
                    <div className="text-[11px] text-on-surface-variant">
                      {s.viewCount} {s.viewCount === 1 ? "view" : "views"}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleRevoke(s.id)}
                    className="px-2 py-1 rounded text-[11px] font-medium text-rose-600 hover:bg-rose-500/10"
                  >
                    Revoke
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

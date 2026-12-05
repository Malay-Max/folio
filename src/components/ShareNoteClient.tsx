"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { MarkdownRenderer } from "./MarkdownRenderer";

export function ShareNoteClient({
  mode,
  token,
  title,
  repoName,
  expiresAt,
  html,
  errorMessage,
}: {
  mode: "view" | "password" | "invalid";
  token: string;
  title?: string;
  repoName?: string;
  expiresAt?: string;
  html?: string;
  errorMessage?: string;
}) {
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!password.trim()) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/shares/${encodeURIComponent(token)}/unlock`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ password }),
        }
      );
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setError(data.error || "Incorrect password.");
      } else {
        router.refresh();
      }
    } catch {
      setError("Network error while verifying password.");
    } finally {
      setSubmitting(false);
    }
  };

  if (mode === "invalid") {
    return (
      <div className="min-h-screen bg-surface text-on-surface flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-surface-container-lowest rounded-2xl border border-outline-variant/40 shadow-sm p-8 text-center space-y-4">
          <div className="w-12 h-12 rounded-2xl bg-error-container/40 text-on-error-container flex items-center justify-center mx-auto">
            <span className="material-symbols-outlined text-[24px]">
              link_off
            </span>
          </div>
          <h1 className="font-headline-md text-xl font-bold">
            Share Link Unavailable
          </h1>
          <p className="text-sm text-on-surface-variant">
            {errorMessage || "This shared note link has expired or been revoked."}
          </p>
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-primary text-on-primary text-xs font-semibold"
          >
            Open Folio
          </Link>
        </div>
      </div>
    );
  }

  if (mode === "password") {
    return (
      <div className="min-h-screen bg-surface text-on-surface flex items-center justify-center p-6">
        <form
          onSubmit={handleUnlock}
          className="max-w-md w-full bg-surface-container-lowest rounded-2xl border border-outline-variant/40 shadow-sm p-8 space-y-4"
        >
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-primary-fixed text-on-primary-fixed flex items-center justify-center shrink-0">
              <span className="material-symbols-outlined text-[20px]">lock</span>
            </div>
            <div>
              <h1 className="font-headline-sm text-base font-bold text-on-surface">
                Protected Study Note
              </h1>
              <p className="text-xs text-on-surface-variant">
                Enter the password to view this shared note.
              </p>
            </div>
          </div>

          {error && (
            <div className="p-2.5 rounded-lg bg-error-container/40 text-on-error-container text-xs">
              {error}
            </div>
          )}

          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Enter password..."
            required
            className="w-full px-3.5 py-2.5 rounded-xl bg-surface-container-low border border-outline-variant/50 text-sm text-on-surface focus:outline-none focus:ring-2 focus:ring-primary"
          />

          <button
            type="submit"
            disabled={submitting}
            className="w-full py-2.5 rounded-xl bg-primary hover:bg-primary/90 text-on-primary text-xs font-semibold transition-colors disabled:opacity-50"
          >
            {submitting ? "Verifying..." : "Unlock Note"}
          </button>
        </form>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-surface text-on-surface py-6 px-4 sm:px-6 flex justify-center">
      <article className="w-full max-w-[74ch] bg-surface-container-lowest rounded-2xl border border-outline-variant/40 shadow-sm p-5 sm:p-8 space-y-5">
        <header className="pb-4 border-b border-outline-variant/30 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-on-surface-variant">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-primary-fixed text-on-primary-fixed font-medium">
              <span className="material-symbols-outlined text-[14px]">
                share
              </span>
              Shared from {repoName || "Folio"}
            </span>
            {expiresAt && (
              <span className="font-mono text-[11px]">
                Expires {new Date(expiresAt).toLocaleDateString()}
              </span>
            )}
          </div>
          {title && (
            <h1 className="font-headline-lg text-2xl sm:text-3xl font-bold text-on-surface tracking-tight">
              {title}
            </h1>
          )}
        </header>

        <MarkdownRenderer html={html || ""} />
      </article>
    </div>
  );
}

"use client";

import React from "react";
import Link from "next/link";

export default function OfflinePage() {
  return (
    <div className="min-h-screen bg-surface text-on-surface flex items-center justify-center p-6">
      <div className="max-w-md w-full bg-surface-container-lowest rounded-2xl border border-outline-variant/40 shadow-sm p-8 text-center space-y-4">
        <div className="w-12 h-12 rounded-2xl bg-primary-fixed text-on-primary-fixed flex items-center justify-center mx-auto">
          <span className="material-symbols-outlined text-[24px]">cloud_off</span>
        </div>
        <h1 className="font-headline-md text-xl font-bold text-on-surface">
          You&apos;re Offline
        </h1>
        <p className="text-sm text-on-surface-variant leading-relaxed">
          This page hasn&apos;t been cached for offline reading yet. Notes you&apos;ve previously opened while online remain available from your browser cache.
        </p>
        <div className="flex items-center justify-center gap-3 pt-2">
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="px-4 py-2.5 rounded-xl bg-primary text-on-primary text-xs font-semibold hover:bg-primary/90 transition-colors"
          >
            Try Again
          </button>
          <Link
            href="/"
            className="px-4 py-2.5 rounded-xl border border-outline-variant/50 bg-surface-container-low text-on-surface text-xs font-medium hover:bg-surface-container transition-colors"
          >
            Go Home
          </Link>
        </div>
      </div>
    </div>
  );
}

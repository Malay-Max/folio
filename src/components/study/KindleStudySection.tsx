"use client";

import React, { useState } from "react";
import Link from "next/link";
import type { StudyDashboardData } from "@/lib/study/study-queries";

function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  if (hrs > 0) return `${hrs}h ${mins}m`;
  if (mins > 0) return `${mins}m`;
  return `${s}s`;
}

export function KindleStudySection({
  initialData,
  syncToken,
}: {
  initialData: StudyDashboardData;
  syncToken: string | null;
}) {
  const [data, setData] = useState<StudyDashboardData>(initialData);
  const [showSetup, setShowSetup] = useState(false);
  const [copied, setCopied] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      const res = await fetch("/api/study", { cache: "no-store" });
      if (res.ok) {
        const next = (await res.json()) as StudyDashboardData;
        setData(next);
      }
    } finally {
      setRefreshing(false);
    }
  };

  const telemetry = data.deviceTelemetry;

  return (
    <section
      id="sec-study"
      className="bg-surface-container-low/50 rounded-xl p-space-md md:p-space-lg border border-outline-variant/40 space-y-4"
    >
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 rounded-lg bg-primary-fixed text-on-primary-fixed flex items-center justify-center shrink-0">
            <span className="material-symbols-outlined text-[18px]">menu_book</span>
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-headline-sm text-headline-sm text-on-surface">
                Kindle Study Tracker
              </h2>
              {telemetry && (
                <span className="px-2 py-0.5 rounded-full bg-surface-container-lowest border border-outline-variant/40 text-[11px] font-mono text-on-surface-variant flex items-center gap-1">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                  <span>
                    Kindle
                    {telemetry.batteryPercent !== null ? ` · ${telemetry.batteryPercent}%` : ""}
                    {telemetry.pluginVersion ? ` · v${telemetry.pluginVersion}` : ""}
                  </span>
                </span>
              )}
            </div>
            <p className="text-xs text-on-surface-variant">
              {data.lastSyncedAt
                ? `Last synced ${new Date(data.lastSyncedAt).toLocaleString()}`
                : "No Kindle snapshots synced yet"}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void handleRefresh()}
            disabled={refreshing}
            className="px-2.5 py-1.5 rounded-lg border border-outline-variant/40 bg-surface-container-lowest hover:bg-surface-container text-xs font-medium text-on-surface flex items-center gap-1 disabled:opacity-50"
          >
            <span
              className={`material-symbols-outlined text-[15px] ${
                refreshing ? "animate-spin" : ""
              }`}
            >
              refresh
            </span>
            <span>Refresh</span>
          </button>
          <button
            type="button"
            onClick={() => setShowSetup((v) => !v)}
            className="px-2.5 py-1.5 rounded-lg border border-outline-variant/40 bg-surface-container-lowest hover:bg-surface-container text-xs font-medium text-on-surface flex items-center gap-1"
          >
            <span className="material-symbols-outlined text-[15px]">key</span>
            <span>Kindle Setup</span>
          </button>
          <Link
            href="/study-tracker"
            className="px-3 py-1.5 rounded-lg bg-primary text-on-primary hover:bg-primary/90 text-xs font-semibold flex items-center gap-1"
          >
            <span>Analytics</span>
            <span className="material-symbols-outlined text-[15px]">
              arrow_forward
            </span>
          </Link>
        </div>
      </div>

      {/* Token & Endpoints Box */}
      {showSetup && (
        <div className="p-3.5 rounded-xl bg-surface-container-lowest border border-outline-variant/40 space-y-2 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-semibold text-on-surface">
              Bearer Token
            </span>
            {syncToken && (
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard?.writeText(syncToken);
                  setCopied(true);
                  window.setTimeout(() => setCopied(false), 2000);
                }}
                className="px-2.5 py-1 rounded-lg bg-primary text-on-primary font-semibold"
              >
                {copied ? "Copied!" : "Copy Token"}
              </button>
            )}
          </div>
          <div className="font-mono text-[11px] text-on-surface-variant break-all bg-surface-container-low px-2.5 py-1.5 rounded-lg">
            {syncToken || "Ask your Super Admin to generate a Kindle Sync token in Settings."}
          </div>
          <div className="text-[11px] font-mono text-on-surface-variant grid grid-cols-1 sm:grid-cols-2 gap-1 pt-1">
            <div>GET /api/health</div>
            <div>POST /api/sync/timer</div>
            <div>POST /api/sync/snapshot</div>
            <div>GET/POST /api/sync/flashcards</div>
          </div>
        </div>
      )}

      {/* Summary Metrics */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
        <div className="p-3 rounded-xl bg-surface-container-lowest border border-outline-variant/35">
          <div className="text-[11px] text-on-surface-variant uppercase font-semibold">
            Today
          </div>
          <div className="text-lg font-bold text-primary tabular-nums">
            {formatDuration(data.todaySeconds)}
          </div>
        </div>
        <div className="p-3 rounded-xl bg-surface-container-lowest border border-outline-variant/35">
          <div className="text-[11px] text-on-surface-variant uppercase font-semibold">
            Last 7 Days
          </div>
          <div className="text-lg font-bold text-on-surface tabular-nums">
            {formatDuration(data.weekSeconds)}
          </div>
        </div>
        <div className="p-3 rounded-xl bg-surface-container-lowest border border-outline-variant/35">
          <div className="text-[11px] text-on-surface-variant uppercase font-semibold">
            All-Time
          </div>
          <div className="text-lg font-bold text-on-surface tabular-nums">
            {formatDuration(data.totalSeconds)}
          </div>
        </div>
        <div className="p-3 rounded-xl bg-surface-container-lowest border border-outline-variant/35">
          <div className="text-[11px] text-on-surface-variant uppercase font-semibold">
            Kindle Units
          </div>
          <div className="text-lg font-bold text-emerald-600 tabular-nums">
            {data.completedUnits}/{data.totalUnits}
          </div>
        </div>
      </div>
    </section>
  );
}

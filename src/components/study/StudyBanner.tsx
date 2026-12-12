"use client";

import React, { useEffect, useState } from "react";
import type { ActiveBannerState } from "@/lib/study/study-queries";
import { useOnlineStatus } from "@/lib/offline/use-online-status";

function formatClock(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return hrs > 0 ? `${hrs}:${pad(mins)}:${pad(secs)}` : `${pad(mins)}:${pad(secs)}`;
}

export function StudyBanner({
  initialActiveTimer,
}: {
  initialActiveTimer: ActiveBannerState | null;
}) {
  const isOnline = useOnlineStatus();
  const [timer, setTimer] = useState<ActiveBannerState | null>(initialActiveTimer);
  const [anchorMs, setAnchorMs] = useState<number>(() => Date.now());
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  useEffect(() => {
    setTimer(initialActiveTimer);
    setAnchorMs(Date.now());
    setNowMs(Date.now());
  }, [initialActiveTimer]);

  // Tick elapsed time every second while running
  useEffect(() => {
    if (!timer || !timer.running) return;
    const id = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(id);
  }, [timer]);

  // Poll /api/study immediately on mount and every 10s while visible and online
  useEffect(() => {
    if (!isOnline) return;
    const poll = async () => {
      if (document.visibilityState !== "visible") return;
      try {
        const res = await fetch("/api/study", { cache: "no-store" });
        if (!res.ok) return;
        const data = (await res.json()) as {
          activeTimer?: ActiveBannerState | null;
        };
        if (data.activeTimer !== undefined) {
          setTimer(data.activeTimer);
          setAnchorMs(Date.now());
          setNowMs(Date.now());
        }
      } catch {
        // ignore transient errors
      }
    };
    void poll();
    const id = window.setInterval(() => void poll(), 10000);
    return () => window.clearInterval(id);
  }, [isOnline]);

  if (!timer || !timer.running) return null;

  const sinceSyncSeconds = Math.max(0, Math.floor((nowMs - anchorMs) / 1000));
  const displaySeconds = !timer.paused
    ? timer.elapsedSeconds + sinceSyncSeconds
    : timer.elapsedSeconds;

  const totalPausedDisplay = timer.paused
    ? (timer.totalPausedSeconds || 0) + sinceSyncSeconds
    : timer.totalPausedSeconds || 0;

  const breadcrumb = [timer.goalName, timer.subjectName, timer.unitName]
    .filter(Boolean)
    .join(" → ");

  return (
    <div className="rounded-xl px-4 py-3 border border-emerald-500/35 bg-emerald-500/10 flex flex-wrap items-center justify-between gap-3">
      <div className="flex items-center gap-2.5 min-w-0">
        <span className="relative flex h-2.5 w-2.5 shrink-0">
          {!timer.paused && (
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-500 opacity-75" />
          )}
          <span
            className={`relative inline-flex rounded-full h-2.5 w-2.5 ${
              timer.paused ? "bg-amber-500" : "bg-emerald-500"
            }`}
          />
        </span>
        <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold uppercase tracking-wider bg-surface-container-lowest text-on-surface border border-outline-variant/30 shrink-0">
          {timer.paused ? "Paused on Kindle" : "Live on Kindle"}
        </span>
        {breadcrumb && (
          <span className="text-xs font-medium text-on-surface truncate">
            {breadcrumb}
          </span>
        )}
      </div>
      <div className="flex items-center gap-3 shrink-0 tabular-nums">
        {totalPausedDisplay > 0 && (
          <span className="text-[11px] font-mono text-on-surface-variant">
            Paused {formatClock(totalPausedDisplay)}
          </span>
        )}
        <div className="flex items-center gap-1.5 font-mono text-sm font-bold text-emerald-700 dark:text-emerald-300">
          <span className="material-symbols-outlined text-[16px]">timer</span>
          <span>{formatClock(displaySeconds)}</span>
        </div>
      </div>
    </div>
  );
}

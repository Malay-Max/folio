"use client";

import React, { useState } from "react";
import type { StudyDashboardData } from "@/lib/study/study-queries";

function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  if (hrs > 0) return `${hrs}h ${mins}m`;
  if (mins > 0) return `${mins}m`;
  return `${s}s`;
}

function daysSinceIso(dateStr: string | null): number | null {
  if (!dateStr) return null;
  const target = new Date(`${dateStr}T00:00:00Z`).getTime();
  if (Number.isNaN(target)) return null;
  const today = new Date(`${new Date().toISOString().slice(0, 10)}T00:00:00Z`).getTime();
  return Math.floor((today - target) / (86400 * 1000));
}

export function KindleStudySection({
  initialData,
  syncToken,
}: {
  initialData: StudyDashboardData;
  syncToken: string | null;
}) {
  const [data, setData] = useState<StudyDashboardData>(initialData);
  const [tab, setTab] = useState<"units" | "sessions">("units");
  const [expandedGoals, setExpandedGoals] = useState<Record<string, boolean>>(() => {
    const first = initialData.goals[0];
    return first ? { [first.id]: true } : {};
  });
  const [expandedSubjects, setExpandedSubjects] = useState<Record<string, boolean>>({});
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
        <div className="flex items-center gap-2">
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
          <div className="text-[11px] font-mono text-on-surface-variant grid grid-cols-1 sm:grid-cols-3 gap-1 pt-1">
            <div>GET /api/health</div>
            <div>POST /api/sync/timer</div>
            <div>POST /api/sync/snapshot</div>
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

      {/* View Switcher */}
      <div className="flex items-center gap-1 bg-surface-container-lowest p-1 rounded-xl border border-outline-variant/30 w-fit text-xs">
        <button
          type="button"
          onClick={() => setTab("units")}
          className={`px-3 py-1.5 rounded-lg font-semibold transition-colors ${
            tab === "units"
              ? "bg-primary text-on-primary"
              : "text-on-surface-variant hover:text-on-surface"
          }`}
        >
          Goals &amp; Units ({data.goals.length})
        </button>
        <button
          type="button"
          onClick={() => setTab("sessions")}
          className={`px-3 py-1.5 rounded-lg font-semibold transition-colors ${
            tab === "sessions"
              ? "bg-primary text-on-primary"
              : "text-on-surface-variant hover:text-on-surface"
          }`}
        >
          Recent Sessions ({data.totalSessions})
        </button>
      </div>

      {tab === "units" ? (
        data.goals.length === 0 ? (
          <div className="p-6 rounded-xl bg-surface-container-lowest border border-outline-variant/30 text-center text-xs text-on-surface-variant">
            No Kindle goals or units synced yet. Use <strong>Kindle Setup</strong> above to connect your Kindle plugin.
          </div>
        ) : (
          <div className="space-y-2.5">
            {data.goals.map((goal) => {
              const goalOpen = Boolean(expandedGoals[goal.id]);
              const targetSec = goal.dailyTargetMinutes ? goal.dailyTargetMinutes * 60 : 0;
              const targetPct = targetSec > 0 ? Math.min(100, Math.round((goal.todaySeconds / targetSec) * 100)) : 0;
              const targetMet = targetSec > 0 && goal.todaySeconds >= targetSec;

              return (
                <div
                  key={goal.id}
                  className="rounded-xl bg-surface-container-lowest border border-outline-variant/35 overflow-hidden"
                >
                  <button
                    type="button"
                    onClick={() =>
                      setExpandedGoals((prev) => ({
                        ...prev,
                        [goal.id]: !goalOpen,
                      }))
                    }
                    className="w-full px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-left hover:bg-surface-container-low/60 transition-colors"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="material-symbols-outlined text-[18px] text-on-surface-variant shrink-0">
                        {goalOpen ? "expand_more" : "chevron_right"}
                      </span>
                      <span className="font-semibold text-sm text-on-surface truncate">
                        {goal.name}
                      </span>
                      <span className="px-1.5 py-0.5 rounded bg-surface-container text-[10px] font-mono uppercase text-on-surface-variant shrink-0">
                        {goal.status}
                      </span>
                      {goal.summary.daysLeft !== null && (
                        <span className="px-1.5 py-0.5 rounded bg-primary-fixed text-on-primary-fixed text-[10px] font-mono font-semibold shrink-0">
                          {goal.summary.daysLeft >= 0
                            ? `${goal.summary.daysLeft}d left`
                            : "Exam passed"}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-3 text-xs shrink-0 tabular-nums">
                      <span className="text-emerald-600 font-medium">
                        {goal.completedUnits}/{goal.totalUnits} ({goal.summary.completionPct}%)
                      </span>
                      <span className="font-mono font-semibold text-primary">
                        {formatDuration(goal.studySeconds)}
                      </span>
                    </div>
                  </button>

                  {goalOpen && (
                    <div className="px-3.5 pb-3 pt-2 space-y-3 border-t border-outline-variant/25">
                      {/* Daily Target + Streaks + Habits Strip */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        {goal.dailyTargetMinutes ? (
                          <div className="p-2.5 rounded-lg bg-surface-container-low/60 border border-outline-variant/25 space-y-1.5 text-xs">
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-semibold text-on-surface">
                                Daily Target ({goal.dailyTargetMinutes}m)
                              </span>
                              <span
                                className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                                  targetMet
                                    ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                                    : "bg-surface-container text-on-surface-variant"
                                }`}
                              >
                                {targetMet
                                  ? "Target Met"
                                  : `${formatDuration(goal.todaySeconds)} (${targetPct}%)`}
                              </span>
                            </div>
                            <div className="h-1.5 rounded-full bg-surface-container overflow-hidden">
                              <div
                                className={`h-full rounded-full transition-all ${
                                  targetMet ? "bg-emerald-500" : "bg-primary"
                                }`}
                                style={{ width: `${targetPct}%` }}
                              />
                            </div>
                          </div>
                        ) : null}

                        <div className="p-2.5 rounded-lg bg-surface-container-low/60 border border-outline-variant/25 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-on-surface-variant tabular-nums">
                          <span>
                            Streak:{" "}
                            <strong className="text-on-surface">
                              {goal.summary.currentStreakDays}d
                            </strong>{" "}
                            (Best {goal.summary.bestStreakDays}d)
                          </span>
                          {goal.summary.peakHour !== null && (
                            <span>
                              Peak:{" "}
                              <strong className="text-on-surface">
                                {String(goal.summary.peakHour).padStart(2, "0")}:00
                              </strong>
                            </span>
                          )}
                          <span>
                            Avg:{" "}
                            <strong className="text-on-surface">
                              {formatDuration(goal.summary.avgSessionSeconds)}
                            </strong>
                          </span>
                          {goal.summary.requiredUnitsPerDay !== null && (
                            <span>
                              Pace:{" "}
                              <strong className="text-primary">
                                {goal.summary.requiredUnitsPerDay} u/day
                              </strong>
                            </span>
                          )}
                        </div>
                      </div>

                      {/* Paper Group Weightage Breakdown */}
                      {goal.paperGroups.length > 0 && (
                        <div className="p-2.5 rounded-lg bg-surface-container-low/50 border border-outline-variant/25 space-y-1.5">
                          <div className="text-[11px] font-semibold uppercase text-on-surface-variant">
                            Paper Weightage (Actual vs Target)
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            {goal.paperGroups.map((pg) => (
                              <div key={pg.name} className="space-y-1 text-xs">
                                <div className="flex items-center justify-between gap-2">
                                  <span className="font-medium text-on-surface truncate">
                                    {pg.name}
                                  </span>
                                  <span className="font-mono text-[11px] text-on-surface-variant shrink-0">
                                    {pg.actualPct}%
                                    {pg.targetWeightPct !== null
                                      ? ` / ${pg.targetWeightPct}%`
                                      : ""}
                                  </span>
                                </div>
                                <div className="h-1.5 rounded-full bg-surface-container overflow-hidden">
                                  <div
                                    className="h-full rounded-full bg-primary"
                                    style={{ width: `${Math.min(100, pg.actualPct)}%` }}
                                  />
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                      {/* Subjects & Units */}
                      {goal.subjects.map((subj) => {
                        const subjOpen = expandedSubjects[subj.id] ?? true;
                        return (
                          <div
                            key={subj.id}
                            className="rounded-lg bg-surface-container-low/50 border border-outline-variant/25"
                          >
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedSubjects((prev) => ({
                                  ...prev,
                                  [subj.id]: !subjOpen,
                                }))
                              }
                              className="w-full px-3 py-2 flex items-center justify-between gap-2 text-left text-xs"
                            >
                              <div className="flex items-center gap-1.5 min-w-0">
                                <span className="material-symbols-outlined text-[16px] text-on-surface-variant shrink-0">
                                  {subjOpen ? "expand_more" : "chevron_right"}
                                </span>
                                <span className="font-semibold text-on-surface truncate">
                                  {subj.name}
                                </span>
                                {subj.paperGroup && (
                                  <span className="px-1.5 py-0.5 rounded bg-surface-container text-[10px] text-on-surface-variant shrink-0">
                                    {subj.paperGroup}
                                  </span>
                                )}
                              </div>
                              <div className="flex items-center gap-2.5 shrink-0 tabular-nums">
                                <span className="text-on-surface-variant">
                                  {subj.completedUnits}/{subj.totalUnits}
                                </span>
                                <span className="font-mono font-semibold text-on-surface">
                                  {formatDuration(subj.studySeconds)}
                                </span>
                              </div>
                            </button>

                            {subjOpen && subj.units.length > 0 && (
                              <div className="px-3 pb-2 space-y-1">
                                {subj.units.map((u) => {
                                  const daysAgo = daysSinceIso(u.lastStudiedDate);
                                  const isOverdue = !u.completed && daysAgo !== null && daysAgo > 7;
                                  const isUntouched = !u.completed && u.studySeconds === 0;
                                  return (
                                    <div
                                      key={u.id}
                                      className="flex items-center justify-between gap-2 px-2 py-1 rounded bg-surface-container-lowest text-xs"
                                    >
                                      <div className="flex items-center gap-2 min-w-0">
                                        <span
                                          className={`material-symbols-outlined text-[15px] shrink-0 ${
                                            u.completed
                                              ? "text-emerald-600"
                                              : "text-outline"
                                          }`}
                                          style={
                                            u.completed
                                              ? { fontVariationSettings: "'FILL' 1" }
                                              : undefined
                                          }
                                        >
                                          {u.completed
                                            ? "check_circle"
                                            : "radio_button_unchecked"}
                                        </span>
                                        <span
                                          className={`truncate ${
                                            u.completed
                                              ? "text-on-surface font-medium"
                                              : "text-on-surface-variant"
                                          }`}
                                        >
                                          {u.name}
                                        </span>
                                      </div>
                                      <div className="flex items-center gap-1.5 shrink-0 tabular-nums">
                                        {isOverdue && (
                                          <span className="px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-700 dark:text-amber-300 text-[10px] font-medium">
                                            {daysAgo}d ago
                                          </span>
                                        )}
                                        {isUntouched && (
                                          <span className="px-1.5 py-0.5 rounded bg-surface-container text-on-surface-variant text-[10px]">
                                            Untouched
                                          </span>
                                        )}
                                        {u.revisionCount > 0 && (
                                          <span className="text-[10px] font-mono text-on-surface-variant">
                                            {u.revisionCount}×
                                          </span>
                                        )}
                                        <span className="font-mono text-[11px] text-on-surface-variant">
                                          {formatDuration(u.studySeconds)}
                                        </span>
                                      </div>
                                    </div>
                                  );
                                })}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )
      ) : data.recentSessions.length === 0 ? (
        <div className="p-6 rounded-xl bg-surface-container-lowest border border-outline-variant/30 text-center text-xs text-on-surface-variant">
          No study sessions recorded yet.
        </div>
      ) : (
        <div className="space-y-1.5">
          {data.recentSessions.map((sess) => (
            <div
              key={sess.id}
              className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-surface-container-lowest border border-outline-variant/30 text-xs"
            >
              <div className="min-w-0 space-y-0.5">
                <div className="font-semibold text-on-surface truncate">
                  {[sess.goalName, sess.subjectName, sess.unitName]
                    .filter(Boolean)
                    .join(" → ")}
                </div>
                <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-on-surface-variant font-mono">
                  <span>
                    {sess.date} • {sess.startTime}–{sess.endTime}
                  </span>
                  {sess.activityType && (
                    <span className="px-1.5 py-0.5 rounded bg-primary-fixed text-on-primary-fixed font-sans font-semibold text-[10px] uppercase">
                      {sess.activityType}
                    </span>
                  )}
                  {sess.source && (
                    <span className="px-1.5 py-0.5 rounded bg-surface-container text-on-surface-variant font-sans text-[10px]">
                      {sess.source}
                    </span>
                  )}
                </div>
                {sess.notes && (
                  <div className="text-[11px] text-on-surface-variant italic truncate">
                    {sess.notes}
                  </div>
                )}
              </div>
              <span className="font-mono font-semibold text-primary shrink-0 tabular-nums">
                {formatDuration(sess.durationSeconds)}
              </span>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

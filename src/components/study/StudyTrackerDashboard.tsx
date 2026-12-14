"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import type { StudyDashboardData } from "@/lib/study/study-queries";
import { StudyBanner } from "./StudyBanner";
import { GoalFlashcardsMappingCard } from "./GoalFlashcardsMappingCard";

type Timeframe = "day" | "week" | "month" | "all";

interface ChartBar {
  label: string;
  shortLabel: string;
  seconds: number;
  subLabel?: string;
}

interface HeatmapCell {
  key: string;
  label: string;
  shortLabel: string;
  seconds: number;
  targetMet: boolean;
}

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

function getMondayUtc(date: Date): Date {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const day = d.getUTCDay();
  const diff = day === 0 ? 6 : day - 1;
  d.setUTCDate(d.getUTCDate() - diff);
  return d;
}

function addDaysUtc(date: Date, days: number): Date {
  const d = new Date(date.getTime());
  d.setUTCDate(d.getUTCDate() + days);
  return d;
}

function toIsoDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function distributeSessionsAcrossHours(
  sessions: Array<{ startTime: string; startHour: number; durationSeconds: number }>
): number[] {
  const buckets = Array.from({ length: 24 }, () => 0);
  for (const s of sessions) {
    let remaining = Math.max(0, Number(s.durationSeconds) || 0);
    if (remaining === 0) continue;

    const m = s.startTime.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?/);
    let cursorSec = m
      ? Math.min(23, Number(m[1])) * 3600 +
        Math.min(59, Number(m[2])) * 60 +
        (m[3] ? Math.min(59, Number(m[3])) : 0)
      : Math.min(23, Math.max(0, s.startHour)) * 3600;

    let guard = 0;
    while (remaining > 0 && guard < 48) {
      const hr = Math.floor(cursorSec / 3600) % 24;
      const nextHourSec = (Math.floor(cursorSec / 3600) + 1) * 3600;
      const slice = Math.min(remaining, nextHourSec - cursorSec);
      buckets[hr] += slice;
      cursorSec += slice;
      remaining -= slice;
      guard += 1;
    }
  }
  return buckets;
}

function HistoricBarChart({
  bars,
  targetSeconds,
}: {
  bars: ChartBar[];
  targetSeconds?: number | null;
}) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const maxSeconds = Math.max(
    60,
    targetSeconds ?? 0,
    ...bars.map((b) => b.seconds)
  );
  const width = 680;
  const height = 210;
  const padLeft = 40;
  const padRight = 12;
  const padTop = 16;
  const padBottom = 28;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;
  const step = plotW / Math.max(1, bars.length);
  const barW = Math.max(4, Math.min(28, step * 0.68));

  const targetY =
    targetSeconds && targetSeconds > 0
      ? padTop + plotH - (targetSeconds / maxSeconds) * plotH
      : null;

  const yTicks = [0, 0.5, 1];

  return (
    <div className="space-y-2">
      <div className="h-6 flex items-center justify-between text-xs text-on-surface-variant">
        {hoverIdx !== null && bars[hoverIdx] ? (
          <span className="font-medium text-on-surface">
            <span className="font-mono">{bars[hoverIdx].label}</span>:{" "}
            <strong className="text-primary">{formatDuration(bars[hoverIdx].seconds)}</strong>
            {bars[hoverIdx].subLabel ? ` (${bars[hoverIdx].subLabel})` : ""}
          </span>
        ) : (
          <span>Hover or tap any bar to inspect exact duration</span>
        )}
        {targetSeconds && targetSeconds > 0 ? (
          <span className="text-[11px] font-mono text-emerald-600">
            Target: {formatDuration(targetSeconds)}/day
          </span>
        ) : null}
      </div>

      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-auto select-none overflow-visible"
        role="img"
        aria-label="Study time history chart"
      >
        {yTicks.map((t) => {
          const y = padTop + plotH - t * plotH;
          return (
            <g key={t}>
              <line
                x1={padLeft}
                x2={width - padRight}
                y1={y}
                y2={y}
                stroke="currentColor"
                strokeOpacity={0.12}
                strokeDasharray={t === 0 ? undefined : "3 3"}
              />
              <text
                x={padLeft - 6}
                y={y + 3}
                textAnchor="end"
                className="fill-current text-[10px] opacity-60 font-mono"
              >
                {formatDuration(Math.round(maxSeconds * t))}
              </text>
            </g>
          );
        })}

        {targetY !== null && targetY >= padTop && targetY <= padTop + plotH && (
          <line
            x1={padLeft}
            x2={width - padRight}
            y1={targetY}
            y2={targetY}
            stroke="#10b981"
            strokeWidth={1.5}
            strokeDasharray="5 4"
          />
        )}

        {bars.map((b, i) => {
          const h = b.seconds > 0 ? Math.max(2, (b.seconds / maxSeconds) * plotH) : 0;
          const x = padLeft + i * step + (step - barW) / 2;
          const y = padTop + plotH - h;
          const isHovered = hoverIdx === i;
          return (
            <g
              key={`${b.label}-${i}`}
              onMouseEnter={() => setHoverIdx(i)}
              onMouseLeave={() => setHoverIdx(null)}
              onClick={() => setHoverIdx(i)}
              className="cursor-pointer"
            >
              <rect
                x={padLeft + i * step}
                y={padTop}
                width={step}
                height={plotH}
                fill="transparent"
              />
              <rect
                x={x}
                y={y}
                width={barW}
                height={h}
                rx={3}
                className={
                  isHovered
                    ? "fill-primary"
                    : b.seconds > 0
                      ? "fill-primary/75"
                      : "fill-surface-container"
                }
              />
              {b.shortLabel && (
                <text
                  x={x + barW / 2}
                  y={height - 8}
                  textAnchor="middle"
                  className="fill-current text-[10px] opacity-65 font-mono"
                >
                  {b.shortLabel}
                </text>
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
}

function heatIntensityClass(seconds: number, maxSeconds: number): string {
  if (seconds <= 0 || maxSeconds <= 0) {
    return "bg-surface-container text-on-surface-variant/60";
  }
  const ratio = seconds / maxSeconds;
  if (ratio >= 0.75) return "bg-primary text-on-primary";
  if (ratio >= 0.45) return "bg-primary/70 text-on-primary";
  if (ratio >= 0.2) return "bg-primary/40 text-on-surface";
  return "bg-primary/20 text-on-surface";
}

function StudyHeatmap({
  timeframe,
  cells,
  weeksGrid,
  hasTarget,
}: {
  timeframe: Timeframe;
  cells: HeatmapCell[];
  weeksGrid: HeatmapCell[][];
  hasTarget: boolean;
}) {
  const [hovered, setHovered] = useState<HeatmapCell | null>(null);
  const allCells = timeframe === "all" ? weeksGrid.flat() : cells;
  const maxSec = Math.max(1, ...allCells.map((c) => c.seconds));

  return (
    <div className="space-y-2.5">
      <div className="min-h-5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-on-surface-variant">
        {hovered ? (
          <span className="text-on-surface font-medium">
            <span className="font-mono">{hovered.label}</span>:{" "}
            <strong className="text-primary">{formatDuration(hovered.seconds)}</strong>
            {hovered.targetMet && (
              <span className="ml-1.5 px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 font-semibold text-[10px]">
                ✓ Target Met
              </span>
            )}
          </span>
        ) : (
          <span>Hover or tap a cell to inspect</span>
        )}

        <div className="flex items-center gap-2 shrink-0">
          <div className="flex items-center gap-1">
            <span>Less</span>
            <span className="w-2.5 h-2.5 rounded-xs bg-surface-container" />
            <span className="w-2.5 h-2.5 rounded-xs bg-primary/25" />
            <span className="w-2.5 h-2.5 rounded-xs bg-primary/55" />
            <span className="w-2.5 h-2.5 rounded-xs bg-primary" />
            <span>More</span>
          </div>
          {hasTarget && timeframe !== "day" && (
            <span className="inline-flex items-center gap-1 text-emerald-600 font-medium">
              <span className="w-2 h-2 rounded-full bg-emerald-500" />
              Target met
            </span>
          )}
        </div>
      </div>

      {timeframe === "day" && (
        <div className="grid grid-cols-6 sm:grid-cols-8 gap-1.5">
          {cells.map((c) => (
            <button
              key={c.key}
              type="button"
              onMouseEnter={() => setHovered(c)}
              onClick={() => setHovered(c)}
              className={`h-9 rounded-lg flex flex-col items-center justify-center text-[10px] font-mono transition-transform hover:scale-105 ${heatIntensityClass(c.seconds, maxSec)}`}
            >
              <span>{c.shortLabel}</span>
            </button>
          ))}
        </div>
      )}

      {timeframe === "week" && (
        <div className="grid grid-cols-7 gap-1.5">
          {cells.map((c) => (
            <button
              key={c.key}
              type="button"
              onMouseEnter={() => setHovered(c)}
              onClick={() => setHovered(c)}
              className={`relative h-14 rounded-xl flex flex-col items-center justify-center gap-0.5 text-[11px] font-mono transition-transform hover:scale-[1.03] ${
                c.targetMet ? "ring-2 ring-emerald-500/80" : ""
              } ${heatIntensityClass(c.seconds, maxSec)}`}
            >
              {c.targetMet && (
                <span
                  title="Daily target met"
                  className="absolute top-1 right-1 w-3.5 h-3.5 rounded-full bg-emerald-500 text-white text-[9px] flex items-center justify-center font-sans font-bold"
                >
                  ✓
                </span>
              )}
              <span className="font-sans font-semibold">{c.shortLabel}</span>
              <span className="text-[10px] opacity-85">
                {c.seconds > 0 ? formatDuration(c.seconds) : "—"}
              </span>
            </button>
          ))}
        </div>
      )}

      {timeframe === "month" && (
        <div className="grid grid-cols-7 gap-1">
          {cells.map((c) => (
            <button
              key={c.key}
              type="button"
              onMouseEnter={() => setHovered(c)}
              onClick={() => setHovered(c)}
              className={`relative h-9 rounded-lg flex items-center justify-center text-[11px] font-mono transition-transform hover:scale-105 ${
                c.targetMet ? "ring-1 ring-emerald-500" : ""
              } ${heatIntensityClass(c.seconds, maxSec)}`}
            >
              <span>{c.shortLabel}</span>
              {c.targetMet && (
                <span
                  title="Daily target met"
                  className="absolute top-0.5 right-0.5 w-2 h-2 rounded-full bg-emerald-500"
                />
              )}
            </button>
          ))}
        </div>
      )}

      {timeframe === "all" && (
        <div className="overflow-x-auto pb-1">
          <div className="inline-flex gap-1 min-w-full">
            {weeksGrid.map((weekCol, wIdx) => (
              <div key={wIdx} className="flex flex-col gap-1 shrink-0">
                {weekCol.map((c) => (
                  <button
                    key={c.key}
                    type="button"
                    onMouseEnter={() => setHovered(c)}
                    onClick={() => setHovered(c)}
                    title={`${c.label}: ${formatDuration(c.seconds)}${c.targetMet ? " (Target Met)" : ""}`}
                    className={`relative w-4 h-4 rounded-[3px] transition-transform hover:scale-125 ${
                      c.targetMet ? "ring-1 ring-emerald-500" : ""
                    } ${heatIntensityClass(c.seconds, maxSec)}`}
                  >
                    {c.targetMet && (
                      <span className="absolute -top-0.5 -right-0.5 w-1.5 h-1.5 rounded-full bg-emerald-500" />
                    )}
                  </button>
                ))}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

const WEEKDAY_SHORT = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export function StudyTrackerDashboard({
  initialData,
  syncToken,
}: {
  initialData: StudyDashboardData;
  syncToken: string | null;
}) {
  const [data, setData] = useState<StudyDashboardData>(initialData);
  const [selectedGoalId, setSelectedGoalId] = useState<string>(
    () =>
      initialData.goals.find((g) => g.status === "active")?.id ??
      initialData.goals[0]?.id ??
      ""
  );
  const [timeframe, setTimeframe] = useState<Timeframe>("week");
  const [periodOffset, setPeriodOffset] = useState<number>(0);
  const [refreshing, setRefreshing] = useState(false);
  const [showSetup, setShowSetup] = useState(false);
  const [copied, setCopied] = useState(false);
  const [expandedSubjects, setExpandedSubjects] = useState<Record<string, boolean>>({});

  const handleTimeframeChange = (tf: Timeframe) => {
    setTimeframe(tf);
    setPeriodOffset(0);
  };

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

  const selectedGoal = useMemo(
    () => data.goals.find((g) => g.id === selectedGoalId) ?? data.goals[0] ?? null,
    [data.goals, selectedGoalId]
  );

  const now = new Date();
  const weekAgoStr = toIsoDate(addDaysUtc(now, -7));

  // Sessions scoped strictly to the selected Goal
  const goalSessions = useMemo(() => {
    if (!selectedGoal) return [];
    return data.recentSessions.filter((s) => s.goalId === selectedGoal.id);
  }, [data.recentSessions, selectedGoal]);

  // Period bounds & label based on (timeframe, periodOffset)
  const periodInfo = useMemo(() => {
    const todayUtc = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())
    );
    if (timeframe === "day") {
      const target = addDaysUtc(todayUtc, periodOffset);
      const iso = toIsoDate(target);
      return { startStr: iso, endStr: iso, label: iso };
    }
    if (timeframe === "week") {
      const thisMon = getMondayUtc(todayUtc);
      const start = addDaysUtc(thisMon, periodOffset * 7);
      const end = addDaysUtc(start, 6);
      const startStr = toIsoDate(start);
      const endStr = toIsoDate(end);
      return { startStr, endStr, label: `${startStr} – ${endStr}` };
    }
    if (timeframe === "month") {
      const targetMonth = new Date(
        Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + periodOffset, 1)
      );
      const y = targetMonth.getUTCFullYear();
      const m = targetMonth.getUTCMonth();
      const daysInMonth = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
      const startStr = `${y}-${String(m + 1).padStart(2, "0")}-01`;
      const endStr = `${y}-${String(m + 1).padStart(2, "0")}-${String(daysInMonth).padStart(2, "0")}`;
      const label = targetMonth.toLocaleString("en-US", {
        month: "long",
        year: "numeric",
        timeZone: "UTC",
      });
      return { startStr, endStr, label, daysInMonth, year: y, month: m };
    }
    return { startStr: "", endStr: "9999-12-31", label: "All-Time" };
  }, [timeframe, periodOffset, now]);

  // Sessions scoped to BOTH selected Goal AND selected period
  const timeframeGoalSessions = useMemo(() => {
    if (timeframe === "all") return goalSessions;
    return goalSessions.filter(
      (s) => s.date >= periodInfo.startStr && s.date <= periodInfo.endStr
    );
  }, [goalSessions, timeframe, periodInfo]);

  const goalWeekSeconds = useMemo(
    () =>
      goalSessions
        .filter((s) => s.date >= weekAgoStr)
        .reduce((sum, s) => sum + s.durationSeconds, 0),
    [goalSessions, weekAgoStr]
  );

  const goalDailyMap = useMemo(() => {
    const map = new Map<string, { totalSeconds: number; sessionsCount: number }>();
    for (const s of goalSessions) {
      const cur = map.get(s.date) || { totalSeconds: 0, sessionsCount: 0 };
      cur.totalSeconds += s.durationSeconds;
      cur.sessionsCount += 1;
      map.set(s.date, cur);
    }
    return map;
  }, [goalSessions]);

  const primaryDailyTargetSec = selectedGoal?.dailyTargetMinutes
    ? selectedGoal.dailyTargetMinutes * 60
    : null;

  const chartBars = useMemo<ChartBar[]>(() => {
    if (timeframe === "day") {
      const buckets = distributeSessionsAcrossHours(timeframeGoalSessions);
      return buckets.map((sec, hr) => ({
        label: `${String(hr).padStart(2, "0")}:00`,
        shortLabel: hr % 4 === 0 ? `${String(hr).padStart(2, "0")}h` : "",
        seconds: sec,
      }));
    }
    if (timeframe === "week") {
      const start = new Date(`${periodInfo.startStr}T00:00:00Z`);
      return Array.from({ length: 7 }, (_, i) => {
        const d = addDaysUtc(start, i);
        const iso = toIsoDate(d);
        const entry = goalDailyMap.get(iso);
        return {
          label: `${WEEKDAY_SHORT[i]} (${iso})`,
          shortLabel: WEEKDAY_SHORT[i],
          seconds: entry?.totalSeconds ?? 0,
          subLabel: entry ? `${entry.sessionsCount} session${entry.sessionsCount === 1 ? "" : "s"}` : "No study",
        };
      });
    }
    if (timeframe === "month") {
      const days = periodInfo.daysInMonth ?? 30;
      const y = periodInfo.year!;
      const m = periodInfo.month!;
      return Array.from({ length: days }, (_, idx) => {
        const dayNum = idx + 1;
        const iso = `${y}-${String(m + 1).padStart(2, "0")}-${String(dayNum).padStart(2, "0")}`;
        const entry = goalDailyMap.get(iso);
        return {
          label: iso,
          shortLabel: dayNum === 1 || dayNum % 5 === 0 ? String(dayNum) : "",
          seconds: entry?.totalSeconds ?? 0,
          subLabel: entry ? `${entry.sessionsCount} session${entry.sessionsCount === 1 ? "" : "s"}` : "No study",
        };
      });
    }
    // All-Time aggregated by YYYY-MM
    const monthly = new Map<string, { seconds: number; sessions: number }>();
    for (const [date, info] of goalDailyMap.entries()) {
      const ym = date.slice(0, 7);
      const cur = monthly.get(ym) || { seconds: 0, sessions: 0 };
      cur.seconds += info.totalSeconds;
      cur.sessions += info.sessionsCount;
      monthly.set(ym, cur);
    }
    return Array.from(monthly.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([ym, info]) => ({
        label: ym,
        shortLabel: ym,
        seconds: info.seconds,
        subLabel: `${info.sessions} sessions`,
      }));
  }, [timeframe, timeframeGoalSessions, goalDailyMap, periodInfo]);

  // Dynamic Heatmap Data (24h for Day, 7d for Week, 30/31d for Month, N weeks for All-Time)
  const heatmapData = useMemo<{
    cells: HeatmapCell[];
    weeksGrid: HeatmapCell[][];
  }>(() => {
    const isTargetMet = (sec: number) =>
      Boolean(primaryDailyTargetSec && primaryDailyTargetSec > 0 && sec >= primaryDailyTargetSec);

    if (timeframe === "day") {
      const buckets = distributeSessionsAcrossHours(timeframeGoalSessions);
      return {
        cells: buckets.map((sec, hr) => ({
          key: `h-${hr}`,
          label: `${periodInfo.label} · ${String(hr).padStart(2, "0")}:00`,
          shortLabel: `${String(hr).padStart(2, "0")}h`,
          seconds: sec,
          targetMet: false,
        })),
        weeksGrid: [],
      };
    }

    if (timeframe === "week") {
      const start = new Date(`${periodInfo.startStr}T00:00:00Z`);
      return {
        cells: Array.from({ length: 7 }, (_, i) => {
          const iso = toIsoDate(addDaysUtc(start, i));
          const sec = goalDailyMap.get(iso)?.totalSeconds ?? 0;
          return {
            key: iso,
            label: `${WEEKDAY_SHORT[i]} ${iso}`,
            shortLabel: WEEKDAY_SHORT[i],
            seconds: sec,
            targetMet: isTargetMet(sec),
          };
        }),
        weeksGrid: [],
      };
    }

    if (timeframe === "month") {
      const days = periodInfo.daysInMonth ?? 30;
      const y = periodInfo.year!;
      const m = periodInfo.month!;
      return {
        cells: Array.from({ length: days }, (_, idx) => {
          const dayNum = idx + 1;
          const iso = `${y}-${String(m + 1).padStart(2, "0")}-${String(dayNum).padStart(2, "0")}`;
          const sec = goalDailyMap.get(iso)?.totalSeconds ?? 0;
          return {
            key: iso,
            label: iso,
            shortLabel: String(dayNum),
            seconds: sec,
            targetMet: isTargetMet(sec),
          };
        }),
        weeksGrid: [],
      };
    }

    // All-Time: N weeks from earliest session Monday up to current week Monday
    const dates = Array.from(goalDailyMap.keys()).sort();
    const todayMon = getMondayUtc(now);
    const startMon =
      dates.length > 0 ? getMondayUtc(new Date(`${dates[0]}T00:00:00Z`)) : todayMon;
    const totalWeeks = Math.max(
      1,
      Math.min(
        104,
        Math.floor((todayMon.getTime() - startMon.getTime()) / (7 * 86400 * 1000)) + 1
      )
    );
    const weeksGrid: HeatmapCell[][] = [];
    for (let w = 0; w < totalWeeks; w++) {
      const wkStart = addDaysUtc(startMon, w * 7);
      const col: HeatmapCell[] = [];
      for (let d = 0; d < 7; d++) {
        const iso = toIsoDate(addDaysUtc(wkStart, d));
        const sec = goalDailyMap.get(iso)?.totalSeconds ?? 0;
        col.push({
          key: iso,
          label: `${WEEKDAY_SHORT[d]} ${iso}`,
          shortLabel: iso.slice(5),
          seconds: sec,
          targetMet: isTargetMet(sec),
        });
      }
      weeksGrid.push(col);
    }
    return { cells: [], weeksGrid };
  }, [timeframe, timeframeGoalSessions, goalDailyMap, periodInfo, primaryDailyTargetSec, now]);

  const scopedActivityBreakdown = useMemo(() => {
    const map = new Map<string, { seconds: number; count: number }>();
    for (const s of timeframeGoalSessions) {
      const key = (s.activityType || "reading").toLowerCase();
      const cur = map.get(key) || { seconds: 0, count: 0 };
      cur.seconds += s.durationSeconds;
      cur.count += 1;
      map.set(key, cur);
    }
    return Array.from(map.entries())
      .map(([type, info]) => ({ type, seconds: info.seconds, count: info.count }))
      .sort((a, b) => b.seconds - a.seconds);
  }, [timeframeGoalSessions]);

  const telemetry = data.deviceTelemetry;
  const maxActSec = Math.max(1, ...scopedActivityBreakdown.map((a) => a.seconds));

  const targetSec = selectedGoal?.dailyTargetMinutes
    ? selectedGoal.dailyTargetMinutes * 60
    : 0;
  const targetPct =
    targetSec > 0 && selectedGoal
      ? Math.min(100, Math.round((selectedGoal.todaySeconds / targetSec) * 100))
      : 0;
  const targetMet =
    targetSec > 0 && selectedGoal ? selectedGoal.todaySeconds >= targetSec : false;

  const periodTotalSeconds = useMemo(
    () => timeframeGoalSessions.reduce((sum, s) => sum + s.durationSeconds, 0),
    [timeframeGoalSessions]
  );

  return (
    <div className="px-4 md:px-space-lg py-space-md md:py-space-lg flex justify-center">
      <div className="w-full max-w-4xl bg-surface-container-lowest rounded-xl border border-outline-variant/40 shadow-sm p-4 sm:p-space-lg flex flex-col gap-space-lg">
        {/* Live Timer Banner */}
        <StudyBanner initialActiveTimer={data.activeTimer} />

        {/* Header */}
        <div id="sec-tracker-top" className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-xs text-on-surface-variant">
              <Link href="/" className="hover:text-primary flex items-center gap-1">
                <span className="material-symbols-outlined text-[15px]">arrow_back</span>
                <span>Study Home</span>
              </Link>
              <span>/</span>
              <span className="text-on-surface font-semibold">Kindle Study Tracker</span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="font-headline-lg-mobile md:font-headline-lg text-headline-lg-mobile md:text-headline-lg text-on-surface">
                Study Time Analytics
              </h1>
              {telemetry && (
                <span className="px-2.5 py-0.5 rounded-full bg-surface-container-low border border-outline-variant/40 text-xs font-mono text-on-surface-variant flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-emerald-500" />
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

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void handleRefresh()}
              disabled={refreshing}
              className="px-3 py-1.5 rounded-lg border border-outline-variant/40 bg-surface-container-low hover:bg-surface-container text-xs font-medium text-on-surface flex items-center gap-1.5 disabled:opacity-50"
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
              className="px-3 py-1.5 rounded-lg border border-outline-variant/40 bg-surface-container-low hover:bg-surface-container text-xs font-medium text-on-surface flex items-center gap-1.5"
            >
              <span className="material-symbols-outlined text-[15px]">key</span>
              <span>Kindle Setup</span>
            </button>
          </div>
        </div>

        {showSetup && (
          <div className="p-3.5 rounded-xl bg-surface-container-low/70 border border-outline-variant/40 space-y-2 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold text-on-surface">Bearer Token</span>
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
            <div className="font-mono text-[11px] text-on-surface-variant break-all bg-surface-container-lowest px-2.5 py-1.5 rounded-lg">
              {syncToken || "Ask your Super Admin to generate a Kindle Sync token in Settings."}
            </div>
            <div className="text-[11px] font-mono text-on-surface-variant grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-1 pt-1">
              <div>GET /api/health</div>
              <div>POST /api/sync/timer</div>
              <div>POST /api/sync/snapshot</div>
              <div>GET/POST /api/sync/flashcards</div>
            </div>
          </div>
        )}

        {/* Goal Selector Tabs */}
        {data.goals.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 border-b border-outline-variant/30 pb-3">
            {data.goals.map((g) => {
              const active = selectedGoal?.id === g.id;
              return (
                <button
                  key={g.id}
                  type="button"
                  onClick={() => setSelectedGoalId(g.id)}
                  className={`px-3.5 py-2 rounded-xl text-xs font-semibold flex items-center gap-2 transition-colors ${
                    active
                      ? "bg-primary text-on-primary shadow-sm"
                      : "bg-surface-container-low text-on-surface-variant hover:bg-surface-container hover:text-on-surface"
                  }`}
                >
                  <span>{g.name}</span>
                  <span
                    className={`px-1.5 py-0.5 rounded-md font-mono text-[10px] ${
                      active
                        ? "bg-on-primary/20 text-on-primary"
                        : "bg-surface-container-lowest text-on-surface-variant"
                    }`}
                  >
                    {g.completedUnits}/{g.totalUnits}
                  </span>
                </button>
              );
            })}
          </div>
        )}

        {!selectedGoal ? (
          <div className="p-8 rounded-xl bg-surface-container-low/40 border border-outline-variant/35 text-center text-sm text-on-surface-variant">
            No Kindle goals synced yet. Connect your Kindle plugin using <strong>Kindle Setup</strong> above.
          </div>
        ) : (
          <>
            {/* Goal-Scoped KPI Grid */}
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
              <div className="p-3 rounded-xl bg-surface-container-low/50 border border-outline-variant/35">
                <div className="text-[11px] text-on-surface-variant uppercase font-semibold">Today</div>
                <div className="text-lg font-bold text-primary tabular-nums">
                  {formatDuration(selectedGoal.todaySeconds)}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-surface-container-low/50 border border-outline-variant/35">
                <div className="text-[11px] text-on-surface-variant uppercase font-semibold">Last 7 Days</div>
                <div className="text-lg font-bold text-on-surface tabular-nums">
                  {formatDuration(goalWeekSeconds)}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-surface-container-low/50 border border-outline-variant/35">
                <div className="text-[11px] text-on-surface-variant uppercase font-semibold">All-Time</div>
                <div className="text-lg font-bold text-on-surface tabular-nums">
                  {formatDuration(selectedGoal.studySeconds)}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-surface-container-low/50 border border-outline-variant/35">
                <div className="text-[11px] text-on-surface-variant uppercase font-semibold">Kindle Units</div>
                <div className="text-lg font-bold text-emerald-600 tabular-nums">
                  {selectedGoal.completedUnits}/{selectedGoal.totalUnits}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-surface-container-low/50 border border-outline-variant/35 col-span-2 sm:col-span-1">
                <div className="text-[11px] text-on-surface-variant uppercase font-semibold">Sessions</div>
                <div className="text-lg font-bold text-on-surface tabular-nums">
                  {goalSessions.length}
                </div>
              </div>
            </div>

            {/* Historic Study Time Chart with Period Navigation */}
            <section id="sec-charts" className="p-4 rounded-xl bg-surface-container-low/40 border border-outline-variant/40 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="font-headline-sm text-on-surface">
                    Historic Study Time — {selectedGoal.name}
                  </h2>
                  <p className="text-xs text-on-surface-variant">
                    {periodInfo.label} ·{" "}
                    <strong className="text-on-surface">
                      {formatDuration(periodTotalSeconds)}
                    </strong>{" "}
                    logged
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {timeframe !== "all" && (
                    <div className="flex items-center gap-1 bg-surface-container-lowest p-1 rounded-xl border border-outline-variant/30 text-xs">
                      <button
                        type="button"
                        aria-label="Previous period"
                        onClick={() => setPeriodOffset((o) => o - 1)}
                        className="w-7 h-7 rounded-lg hover:bg-surface-container flex items-center justify-center text-on-surface"
                      >
                        <span className="material-symbols-outlined text-[16px]">
                          chevron_left
                        </span>
                      </button>
                      <button
                        type="button"
                        disabled={periodOffset === 0}
                        onClick={() => setPeriodOffset(0)}
                        className="px-2 py-1 rounded-lg hover:bg-surface-container text-[11px] font-medium text-on-surface disabled:opacity-40"
                      >
                        Current
                      </button>
                      <button
                        type="button"
                        aria-label="Next period"
                        disabled={periodOffset >= 0}
                        onClick={() => setPeriodOffset((o) => Math.min(0, o + 1))}
                        className="w-7 h-7 rounded-lg hover:bg-surface-container flex items-center justify-center text-on-surface disabled:opacity-35"
                      >
                        <span className="material-symbols-outlined text-[16px]">
                          chevron_right
                        </span>
                      </button>
                    </div>
                  )}

                  <div className="flex items-center gap-1 bg-surface-container-lowest p-1 rounded-xl border border-outline-variant/30 text-xs">
                    {(
                      [
                        { id: "day", label: "Day" },
                        { id: "week", label: "Week" },
                        { id: "month", label: "Month" },
                        { id: "all", label: "All-Time" },
                      ] as const
                    ).map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => handleTimeframeChange(t.id)}
                        className={`px-3 py-1 rounded-lg font-semibold transition-colors ${
                          timeframe === t.id
                            ? "bg-primary text-on-primary"
                            : "text-on-surface-variant hover:text-on-surface"
                        }`}
                      >
                        {t.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <HistoricBarChart
                bars={chartBars}
                targetSeconds={timeframe === "week" || timeframe === "month" ? primaryDailyTargetSec : null}
              />
            </section>

            {/* Dynamic Study Heatmap & Activity Breakdown */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="p-4 rounded-xl bg-surface-container-low/40 border border-outline-variant/40 space-y-2.5">
                <h3 className="font-headline-sm text-sm text-on-surface">
                  Study Heatmap ({periodInfo.label})
                </h3>
                <StudyHeatmap
                  timeframe={timeframe}
                  cells={heatmapData.cells}
                  weeksGrid={heatmapData.weeksGrid}
                  hasTarget={Boolean(primaryDailyTargetSec && primaryDailyTargetSec > 0)}
                />
              </div>

              <div className="p-4 rounded-xl bg-surface-container-low/40 border border-outline-variant/40 space-y-3">
                <h3 className="font-headline-sm text-sm text-on-surface">
                  Activity Breakdown ({periodInfo.label})
                </h3>
                {scopedActivityBreakdown.length === 0 ? (
                  <div className="text-xs text-on-surface-variant py-6 text-center">
                    No sessions recorded in this period.
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {scopedActivityBreakdown.map((act) => {
                      const pct = Math.round((act.seconds / maxActSec) * 100);
                      return (
                        <div key={act.type} className="space-y-1 text-xs">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold capitalize text-on-surface">
                              {act.type}
                            </span>
                            <span className="font-mono text-on-surface-variant tabular-nums">
                              {formatDuration(act.seconds)} ({act.count}×)
                            </span>
                          </div>
                          <div className="h-2 rounded-full bg-surface-container overflow-hidden">
                            <div
                              className="h-full rounded-full bg-primary"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            {/* Selected Goal Planning, Paper Weightage, & Subjects/Units */}
            <section id="sec-goals" className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-headline-sm text-on-surface">
                  Subjects &amp; Units ({selectedGoal.subjects.length})
                </h2>
                {selectedGoal.summary.daysLeft !== null && (
                  <span className="px-2 py-0.5 rounded-full bg-primary-fixed text-on-primary-fixed text-xs font-mono font-semibold">
                    {selectedGoal.summary.daysLeft >= 0
                      ? `${selectedGoal.summary.daysLeft}d left`
                      : "Exam passed"}
                  </span>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {selectedGoal.dailyTargetMinutes ? (
                  <div className="p-3 rounded-xl bg-surface-container-low/40 border border-outline-variant/35 space-y-1.5 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-on-surface">
                        Daily Target ({selectedGoal.dailyTargetMinutes}m)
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
                          : `${formatDuration(selectedGoal.todaySeconds)} (${targetPct}%)`}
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

                <div className="p-3 rounded-xl bg-surface-container-low/40 border border-outline-variant/35 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-on-surface-variant tabular-nums">
                  <span>
                    Streak:{" "}
                    <strong className="text-on-surface">
                      {selectedGoal.summary.currentStreakDays}d
                    </strong>{" "}
                    (Best {selectedGoal.summary.bestStreakDays}d)
                  </span>
                  {selectedGoal.summary.peakHour !== null && (
                    <span>
                      Peak:{" "}
                      <strong className="text-on-surface">
                        {String(selectedGoal.summary.peakHour).padStart(2, "0")}:00
                      </strong>
                    </span>
                  )}
                  <span>
                    Avg:{" "}
                    <strong className="text-on-surface">
                      {formatDuration(selectedGoal.summary.avgSessionSeconds)}
                    </strong>
                  </span>
                  <span>
                    Best Day:{" "}
                    <strong className="text-on-surface">
                      {formatDuration(selectedGoal.summary.bestDaySeconds)}
                    </strong>
                  </span>
                  {selectedGoal.summary.requiredUnitsPerDay !== null && (
                    <span>
                      Pace:{" "}
                      <strong className="text-primary">
                        {selectedGoal.summary.requiredUnitsPerDay} u/day
                      </strong>
                    </span>
                  )}
                </div>
              </div>

              {selectedGoal.paperGroups.length > 0 && (
                <div className="p-3 rounded-xl bg-surface-container-low/40 border border-outline-variant/35 space-y-1.5">
                  <div className="text-[11px] font-semibold uppercase text-on-surface-variant">
                    Paper Weightage (Actual vs Target)
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {selectedGoal.paperGroups.map((pg) => (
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

              <div className="space-y-2">
                {selectedGoal.subjects.map((subj) => {
                  const subjOpen = Boolean(expandedSubjects[subj.id]);
                  return (
                    <div
                      key={subj.id}
                      className="rounded-xl bg-surface-container-low/40 border border-outline-variant/35 overflow-hidden"
                    >
                      <button
                        type="button"
                        aria-expanded={subjOpen}
                        onClick={() =>
                          setExpandedSubjects((prev) => ({
                            ...prev,
                            [subj.id]: !subjOpen,
                          }))
                        }
                        className="w-full px-3.5 py-2.5 flex items-center justify-between gap-2 text-left text-xs hover:bg-surface-container-low transition-colors"
                      >
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="material-symbols-outlined text-[17px] text-on-surface-variant shrink-0">
                            {subjOpen ? "expand_more" : "chevron_right"}
                          </span>
                          <span className="font-semibold text-sm text-on-surface truncate">
                            {subj.name}
                          </span>
                          {subj.paperGroup && (
                            <span className="px-1.5 py-0.5 rounded bg-surface-container text-[10px] text-on-surface-variant shrink-0">
                              {subj.paperGroup}
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-2.5 shrink-0 tabular-nums">
                          <span className="text-emerald-600 font-medium">
                            {subj.completedUnits}/{subj.totalUnits}
                          </span>
                          <span className="font-mono font-semibold text-on-surface">
                            {formatDuration(subj.studySeconds)}
                          </span>
                        </div>
                      </button>

                      {subjOpen && subj.units.length > 0 && (
                        <div className="px-3.5 pb-3 pt-1 space-y-1 border-t border-outline-variant/25">
                          {subj.units.map((u) => {
                            const daysAgo = daysSinceIso(u.lastStudiedDate);
                            const isOverdue = !u.completed && daysAgo !== null && daysAgo > 7;
                            const isUntouched = !u.completed && u.studySeconds === 0;
                            return (
                              <div
                                key={u.id}
                                className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-surface-container-lowest text-xs"
                              >
                                <div className="flex items-center gap-2 min-w-0">
                                  <span
                                    className={`material-symbols-outlined text-[15px] shrink-0 ${
                                      u.completed ? "text-emerald-600" : "text-outline"
                                    }`}
                                    style={
                                      u.completed
                                        ? { fontVariationSettings: "'FILL' 1" }
                                        : undefined
                                    }
                                  >
                                    {u.completed ? "check_circle" : "radio_button_unchecked"}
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
            </section>

            {/* Goal-Scoped Flashcards Folder Mapping */}
            <GoalFlashcardsMappingCard
              goalId={selectedGoal.id}
              goalName={selectedGoal.name}
            />

            {/* Goal & Timeframe-Scoped Session History */}
            <section id="sec-sessions" className="space-y-3">
              <h2 className="font-headline-sm text-on-surface">
                Session History — {periodInfo.label} ({timeframeGoalSessions.length})
              </h2>
              {timeframeGoalSessions.length === 0 ? (
                <div className="p-6 rounded-xl bg-surface-container-low/40 border border-outline-variant/35 text-center text-xs text-on-surface-variant">
                  No study sessions recorded in this period.
                </div>
              ) : (
                <div className="space-y-1.5 max-h-96 overflow-y-auto pr-1">
                  {timeframeGoalSessions.map((sess) => (
                    <div
                      key={sess.id}
                      className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-surface-container-low/40 border border-outline-variant/30 text-xs"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="font-semibold text-on-surface truncate">
                          {[sess.subjectName, sess.unitName].filter(Boolean).join(" → ")}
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
          </>
        )}
      </div>
    </div>
  );
}

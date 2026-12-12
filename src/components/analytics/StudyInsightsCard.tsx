import React from "react";
import Link from "next/link";
import type {
  InsightVerdictTier,
  UserStudyInsights,
} from "@/lib/analytics/user-insights";

const VERDICT_STYLES: Record<
  InsightVerdictTier,
  { badge: string; border: string; icon: string }
> = {
  not_configured: {
    badge: "bg-surface-container text-on-surface-variant",
    border: "border-outline-variant/40",
    icon: "tune",
  },
  getting_started: {
    badge: "bg-surface-container text-on-surface-variant",
    border: "border-outline-variant/40",
    icon: "rocket_launch",
  },
  needs_revision: {
    badge: "bg-amber-500/15 text-amber-700 dark:text-amber-300",
    border: "border-amber-500/35",
    icon: "warning",
  },
  steady_progress: {
    badge: "bg-primary-fixed text-on-primary-fixed",
    border: "border-primary/30",
    icon: "trending_up",
  },
  strong_momentum: {
    badge: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
    border: "border-emerald-500/35",
    icon: "verified",
  },
};

export function StudyInsightsCard({
  insights,
}: {
  insights: UserStudyInsights;
}) {
  const style = VERDICT_STYLES[insights.verdict.tier];

  if (!insights.configured) {
    return (
      <section
        id="sec-insights"
        className="bg-surface-container-low/50 rounded-xl p-space-md md:p-space-lg border border-outline-variant/40 space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg bg-primary-fixed text-on-primary-fixed flex items-center justify-center shrink-0">
              <span className="material-symbols-outlined text-[18px]">
                insights
              </span>
            </div>
            <div>
              <h2 className="font-headline-sm text-headline-sm text-on-surface">
                Study Insights &amp; Verdict
              </h2>
              <p className="text-xs text-on-surface-variant">
                Not configured yet
              </p>
            </div>
          </div>

          <Link
            href="/settings#sec-insights-folders"
            className="px-3.5 py-2 rounded-xl bg-primary text-on-primary hover:bg-primary/90 text-xs font-semibold flex items-center gap-1.5"
          >
            <span className="material-symbols-outlined text-[16px]">tune</span>
            <span>Configure in Settings</span>
          </Link>
        </div>

        <div className="p-3.5 rounded-xl bg-surface-container-lowest border border-outline-variant/35 text-xs text-on-surface-variant space-y-1.5">
          <p className="font-semibold text-on-surface">
            How to enable personalized insights:
          </p>
          <ol className="list-decimal list-inside space-y-1">
            <li>
              Open{" "}
              <Link
                href="/settings#sec-insights-folders"
                className="text-primary font-medium hover:underline"
              >
                Settings → Analytics Focus Folders
              </Link>
              .
            </li>
            <li>
              Search and add the folders you are currently studying (so unrelated folders don&apos;t dilute your stats).
            </li>
            <li>
              Return here for your automatic verdict on completion, quiz accuracy, retention, and weak spots.
            </li>
          </ol>
        </div>
      </section>
    );
  }

  const delta = insights.performance.accuracyDeltaPct;

  return (
    <section
      id="sec-insights"
      className="bg-surface-container-low/50 rounded-xl p-space-md md:p-space-lg border border-outline-variant/40 space-y-4"
    >
      {/* Header + Verdict Banner */}
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 rounded-lg bg-primary-fixed text-on-primary-fixed flex items-center justify-center shrink-0">
            <span className="material-symbols-outlined text-[18px]">
              insights
            </span>
          </div>
          <div>
            <h2 className="font-headline-sm text-headline-sm text-on-surface">
              Study Insights &amp; Verdict
            </h2>
            <p className="text-xs text-on-surface-variant">
              Scoped to {insights.configuredFolders.length} focus{" "}
              {insights.configuredFolders.length === 1 ? "folder" : "folders"}
            </p>
          </div>
        </div>

        <Link
          href="/settings#sec-insights-folders"
          className="px-2.5 py-1.5 rounded-lg border border-outline-variant/40 bg-surface-container-lowest hover:bg-surface-container text-xs font-medium text-on-surface flex items-center gap-1"
        >
          <span className="material-symbols-outlined text-[14px]">tune</span>
          <span>Edit Folders</span>
        </Link>
      </div>

      {/* Verdict Summary Box */}
      <div
        className={`p-3.5 rounded-xl bg-surface-container-lowest border ${style.border} space-y-1.5`}
      >
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`px-2.5 py-0.5 rounded-full text-xs font-semibold inline-flex items-center gap-1 ${style.badge}`}
          >
            <span className="material-symbols-outlined text-[14px]">
              {style.icon}
            </span>
            <span>{insights.verdict.label}</span>
          </span>
          <span className="text-sm font-semibold text-on-surface">
            {insights.verdict.headline}
          </span>
        </div>
        <p className="text-xs text-on-surface-variant leading-relaxed">
          {insights.verdict.summary}
        </p>
      </div>

      {/* 4 Simple Pillars */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
        <div className="p-3 rounded-xl bg-surface-container-lowest border border-outline-variant/35 space-y-0.5">
          <div className="text-[11px] text-on-surface-variant uppercase font-semibold">
            Progress
          </div>
          <div className="text-lg font-bold text-primary tabular-nums">
            {insights.progress.completionPct}%
          </div>
          <div className="text-[11px] text-on-surface-variant tabular-nums">
            {insights.progress.completedNotes}/{insights.progress.totalNotes} notes done
          </div>
        </div>

        <div className="p-3 rounded-xl bg-surface-container-lowest border border-outline-variant/35 space-y-0.5">
          <div className="text-[11px] text-on-surface-variant uppercase font-semibold">
            Performance
          </div>
          <div className="flex items-baseline gap-1.5 tabular-nums">
            <span className="text-lg font-bold text-on-surface">
              {insights.performance.overallAccuracyPct}%
            </span>
            {delta !== null && delta !== 0 && (
              <span
                className={`text-[11px] font-mono font-semibold ${
                  delta > 0 ? "text-emerald-600" : "text-rose-600"
                }`}
              >
                {delta > 0 ? `+${delta}%` : `${delta}%`}
              </span>
            )}
          </div>
          <div className="text-[11px] text-on-surface-variant tabular-nums">
            {insights.performance.totalAttempted} Qs solved
          </div>
        </div>

        <div className="p-3 rounded-xl bg-surface-container-lowest border border-outline-variant/35 space-y-0.5">
          <div className="text-[11px] text-on-surface-variant uppercase font-semibold">
            Retention
          </div>
          <div className="text-lg font-bold text-emerald-600 tabular-nums">
            {insights.retention.retentionPct}%
          </div>
          <div className="text-[11px] text-on-surface-variant tabular-nums">
            {insights.retention.dueNowCount > 0 ? (
              <Link
                href="/error-notebook"
                className="text-amber-700 dark:text-amber-300 font-medium hover:underline"
              >
                {insights.retention.dueNowCount} mistakes due
              </Link>
            ) : (
              `${insights.retention.masteredCount}/${insights.retention.totalMistakes} mastered`
            )}
          </div>
        </div>

        <div className="p-3 rounded-xl bg-surface-container-lowest border border-outline-variant/35 space-y-0.5">
          <div className="text-[11px] text-on-surface-variant uppercase font-semibold">
            Consistency
          </div>
          <div className="text-lg font-bold text-on-surface tabular-nums">
            {insights.consistency.activeDays7d}/7 days
          </div>
          <div className="text-[11px] text-on-surface-variant tabular-nums">
            {insights.consistency.streakDays}d active streak
          </div>
        </div>
      </div>

      {/* Actionable Focus Areas */}
      {insights.focusAreas.length > 0 && (
        <div className="space-y-1.5">
          <div className="text-[11px] font-semibold uppercase text-on-surface-variant">
            Recommended Focus
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            {insights.focusAreas.map((item) => (
              <Link
                key={`${item.repoSlug}:${item.path}`}
                href={item.href}
                className="p-2.5 rounded-xl bg-surface-container-lowest border border-outline-variant/35 hover:border-primary/40 flex flex-col justify-between gap-1 transition-colors"
              >
                <span className="text-xs font-semibold text-on-surface truncate">
                  {item.title}
                </span>
                <span
                  className={`text-[11px] font-medium ${
                    item.reason === "low_mastery"
                      ? "text-rose-600"
                      : item.reason === "stale"
                        ? "text-amber-600"
                        : "text-on-surface-variant"
                  }`}
                >
                  {item.detail}
                </span>
              </Link>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}

import { getDb, type DbClient } from "@/lib/db";
import {
  evaluatePathAccess,
  isPathExcludedByFolders,
  type PrincipalContext,
} from "@/lib/acl/engine";
import { buildNoteUrl } from "@/lib/note-url";
import type { AccessRuleRecord } from "@/lib/types";

export type InsightVerdictTier =
  | "not_configured"
  | "getting_started"
  | "needs_revision"
  | "steady_progress"
  | "strong_momentum";

export interface InsightFocusItem {
  title: string;
  repoSlug: string;
  path: string;
  href: string;
  reason: "low_mastery" | "stale" | "unstarted";
  detail: string;
}

export interface UserStudyInsights {
  configured: boolean;
  configuredFolders: string[];
  verdict: {
    tier: InsightVerdictTier;
    label: string;
    headline: string;
    summary: string;
  };
  progress: {
    completedNotes: number;
    startedNotes: number;
    totalNotes: number;
    completionPct: number;
  };
  performance: {
    overallAccuracyPct: number;
    accuracyDeltaPct: number | null;
    totalAttempted: number;
    quizzesTaken7d: number;
  };
  retention: {
    masteredCount: number;
    inReviewCount: number;
    dueNowCount: number;
    totalMistakes: number;
    retentionPct: number;
  };
  consistency: {
    activeDays7d: number;
    streakDays: number;
  };
  focusAreas: InsightFocusItem[];
}

export function matchesInsightFolders(
  repoSlug: string,
  notePath: string,
  insightFolders: string[]
): boolean {
  for (const raw of insightFolders) {
    const colonIdx = raw.indexOf(":");
    let folderRepo: string | null = null;
    let folderPath = raw;
    if (colonIdx > 0) {
      folderRepo = raw.slice(0, colonIdx);
      folderPath = raw.slice(colonIdx + 1);
    }
    if (folderRepo && folderRepo !== repoSlug) continue;
    const clean = folderPath.replace(/^\/+|\/+$/g, "");
    if (!clean) continue;
    if (notePath === clean || notePath.startsWith(`${clean}/`)) {
      return true;
    }
  }
  return false;
}

function computeActiveDayStreak(activeDates: Set<string>, todayStr: string): number {
  if (activeDates.size === 0) return 0;
  const addDays = (iso: string, delta: number) => {
    const d = new Date(`${iso}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + delta);
    return d.toISOString().slice(0, 10);
  };
  let cursor = activeDates.has(todayStr) ? todayStr : addDays(todayStr, -1);
  let streak = 0;
  while (activeDates.has(cursor)) {
    streak += 1;
    cursor = addDays(cursor, -1);
  }
  return streak;
}

export async function getUserStudyInsights(
  userId: string,
  ctx: PrincipalContext,
  opts?: {
    insightFolders?: string[];
    excludedFolders?: string[];
    dbClient?: DbClient;
  }
): Promise<UserStudyInsights> {
  const configuredFolders = (opts?.insightFolders || []).filter(Boolean);
  if (configuredFolders.length === 0) {
    return {
      configured: false,
      configuredFolders: [],
      verdict: {
        tier: "not_configured",
        label: "Setup Required",
        headline: "Choose your focus folders to unlock personalized insights",
        summary:
          "Select the folders you are actively studying in Settings so Folio can evaluate your completion, quiz accuracy, and retention.",
      },
      progress: {
        completedNotes: 0,
        startedNotes: 0,
        totalNotes: 0,
        completionPct: 0,
      },
      performance: {
        overallAccuracyPct: 0,
        accuracyDeltaPct: null,
        totalAttempted: 0,
        quizzesTaken7d: 0,
      },
      retention: {
        masteredCount: 0,
        inReviewCount: 0,
        dueNowCount: 0,
        totalMistakes: 0,
        retentionPct: 100,
      },
      consistency: {
        activeDays7d: 0,
        streakDays: 0,
      },
      focusAreas: [],
    };
  }

  const db = opts?.dbClient || getDb();
  const excludedFolders = opts?.excludedFolders || [];

  const [repos, allRules, allNodes, progressRows, historyRows, quizRows, errorRows] =
    await Promise.all([
      db.query<{ id: string; slug: string }>(`SELECT id, slug FROM repositories`),
      db.query<{
        id: string;
        repository_id: string;
        principal_type: string;
        principal_id: string | null;
        scope_type: string;
        path_pattern: string;
        recursive: number;
        effect: string;
        permission: string;
        created_at: string;
      }>(`SELECT * FROM access_rules`),
      db.query<{
        repository_id: string;
        path: string;
        name: string;
        title: string | null;
        extension: string;
        node_type: string;
      }>(
        `SELECT repository_id, path, name, title, extension, node_type
         FROM repo_nodes
         WHERE node_type = 'FILE' AND extension IN ('.md', '.markdown', '.mdx')`
      ),
      db.query<{
        repository_id: string;
        path: string;
        completed: number;
        scroll_percent: number;
        quiz_score_pct: number | null;
        updated_at: string;
      }>(
        `SELECT repository_id, path, completed, scroll_percent, quiz_score_pct, updated_at
         FROM note_progress WHERE user_id = $1`,
        [userId]
      ),
      db.query<{
        repository_id: string;
        path: string;
        last_opened_at: string;
      }>(
        `SELECT repository_id, path, last_opened_at
         FROM reading_history WHERE user_id = $1`,
        [userId]
      ),
      db.query<{
        repository_id: string;
        path: string;
        questions_attempted: number;
        questions_correct: number;
        created_at: string;
      }>(
        `SELECT repository_id, path, questions_attempted, questions_correct, created_at
         FROM quiz_sessions WHERE user_id = $1`,
        [userId]
      ),
      db.query<{
        status: string;
        next_review_at: string;
        last_reviewed_at: string | null;
      }>(
        `SELECT status, next_review_at, last_reviewed_at
         FROM error_notebook_entries WHERE user_id = $1`,
        [userId]
      ),
    ]);

  const repoSlugMap = new Map(repos.map((r) => [r.id, r.slug]));
  const rulesByRepo = new Map<string, AccessRuleRecord[]>();
  for (const r of allRules) {
    const list = rulesByRepo.get(r.repository_id) || [];
    list.push({
      id: r.id,
      repositoryId: r.repository_id,
      principalType: r.principal_type as AccessRuleRecord["principalType"],
      principalId: r.principal_id,
      scopeType: r.scope_type as AccessRuleRecord["scopeType"],
      pathPattern: r.path_pattern,
      recursive: Boolean(r.recursive),
      effect: r.effect as AccessRuleRecord["effect"],
      permission: r.permission as AccessRuleRecord["permission"],
      createdAt: r.created_at,
    });
    rulesByRepo.set(r.repository_id, list);
  }

  // Permitted & configured notes
  const scopedNotes: Array<{
    repositoryId: string;
    repoSlug: string;
    path: string;
    title: string;
  }> = [];
  const scopedKeySet = new Set<string>();

  for (const n of allNodes) {
    const repoSlug = repoSlugMap.get(n.repository_id);
    if (!repoSlug) continue;
    if (isPathExcludedByFolders(n.path, excludedFolders)) continue;
    if (!matchesInsightFolders(repoSlug, n.path, configuredFolders)) continue;
    const rules = rulesByRepo.get(n.repository_id) || [];
    if (!evaluatePathAccess(ctx, rules, n.path, "READ").allowed) continue;

    const key = `${n.repository_id}:${n.path}`;
    scopedKeySet.add(key);
    scopedNotes.push({
      repositoryId: n.repository_id,
      repoSlug,
      path: n.path,
      title: n.title || n.name.replace(/\.(md|markdown|mdx)$/i, ""),
    });
  }

  const progressMap = new Map(
    progressRows.map((p) => [`${p.repository_id}:${p.path}`, p])
  );
  const historyMap = new Map(
    historyRows.map((h) => [`${h.repository_id}:${h.path}`, h])
  );

  let completedNotes = 0;
  let startedNotes = 0;
  const activeDates = new Set<string>();
  const now = new Date();
  const todayStr = now.toISOString().slice(0, 10);
  const sevenDaysAgoIso = new Date(now.getTime() - 7 * 86400 * 1000).toISOString();
  const fourteenDaysAgoIso = new Date(now.getTime() - 14 * 86400 * 1000).toISOString();

  const focusCandidates: Array<InsightFocusItem & { priority: number }> = [];

  for (const note of scopedNotes) {
    const key = `${note.repositoryId}:${note.path}`;
    const prog = progressMap.get(key);
    const hist = historyMap.get(key);

    if (prog?.completed) {
      completedNotes += 1;
    } else if ((prog && prog.scroll_percent > 0) || hist) {
      startedNotes += 1;
    }

    if (prog?.updated_at) activeDates.add(prog.updated_at.slice(0, 10));
    if (hist?.last_opened_at) activeDates.add(hist.last_opened_at.slice(0, 10));

    // Focus ranking
    const lastActivity = prog?.updated_at || hist?.last_opened_at || null;
    if (prog && prog.quiz_score_pct !== null && prog.quiz_score_pct < 70) {
      focusCandidates.push({
        title: note.title,
        repoSlug: note.repoSlug,
        path: note.path,
        href: buildNoteUrl(note.repoSlug, note.path),
        reason: "low_mastery",
        detail: `${prog.quiz_score_pct}% quiz mastery`,
        priority: 100 - prog.quiz_score_pct,
      });
    } else if (!prog?.completed && lastActivity && lastActivity < sevenDaysAgoIso) {
      focusCandidates.push({
        title: note.title,
        repoSlug: note.repoSlug,
        path: note.path,
        href: buildNoteUrl(note.repoSlug, note.path),
        reason: "stale",
        detail: "7+ days since last review",
        priority: 25,
      });
    } else if (!prog?.completed && !lastActivity) {
      focusCandidates.push({
        title: note.title,
        repoSlug: note.repoSlug,
        path: note.path,
        href: buildNoteUrl(note.repoSlug, note.path),
        reason: "unstarted",
        detail: "Not started yet",
        priority: 10,
      });
    }
  }

  // Performance from quiz_sessions inside scoped folders
  let totalAttempted = 0;
  let totalCorrect = 0;
  let att7d = 0;
  let cor7d = 0;
  let attPrev7d = 0;
  let corPrev7d = 0;
  let quizzesTaken7d = 0;

  for (const q of quizRows) {
    const key = `${q.repository_id}:${q.path}`;
    if (!scopedKeySet.has(key)) continue;
    activeDates.add(q.created_at.slice(0, 10));

    const att = Number(q.questions_attempted) || 0;
    const cor = Number(q.questions_correct) || 0;
    totalAttempted += att;
    totalCorrect += cor;

    if (q.created_at >= sevenDaysAgoIso) {
      att7d += att;
      cor7d += cor;
      quizzesTaken7d += 1;
    } else if (q.created_at >= fourteenDaysAgoIso) {
      attPrev7d += att;
      corPrev7d += cor;
    }
  }

  const overallAccuracyPct =
    totalAttempted > 0 ? Math.round((totalCorrect / totalAttempted) * 100) : 0;
  const acc7d = att7d > 0 ? Math.round((cor7d / att7d) * 100) : null;
  const accPrev7d = attPrev7d > 0 ? Math.round((corPrev7d / attPrev7d) * 100) : null;
  const accuracyDeltaPct =
    acc7d !== null && accPrev7d !== null ? acc7d - accPrev7d : null;

  // Retention from Error Notebook
  const nowIso = now.toISOString();
  let masteredCount = 0;
  let inReviewCount = 0;
  let dueNowCount = 0;
  for (const e of errorRows) {
    if (e.last_reviewed_at) activeDates.add(e.last_reviewed_at.slice(0, 10));
    if (e.status === "MASTERED") {
      masteredCount += 1;
    } else {
      inReviewCount += 1;
      if (e.next_review_at <= nowIso) {
        dueNowCount += 1;
      }
    }
  }
  const totalMistakes = masteredCount + inReviewCount;
  const retentionPct =
    totalMistakes > 0 ? Math.round((masteredCount / totalMistakes) * 100) : 100;

  // Consistency
  const sevenDaysAgoDate = sevenDaysAgoIso.slice(0, 10);
  const activeDays7d = Array.from(activeDates).filter(
    (d) => d >= sevenDaysAgoDate && d <= todayStr
  ).length;
  const streakDays = computeActiveDayStreak(activeDates, todayStr);

  const totalNotes = scopedNotes.length;
  const completionPct =
    totalNotes > 0 ? Math.round((completedNotes / totalNotes) * 100) : 0;

  // Compute Verdict
  let tier: InsightVerdictTier = "steady_progress";
  let label = "Steady Progress";
  let headline = "You are building consistent study momentum.";
  let summary = `Completed ${completedNotes} of ${totalNotes} notes (${completionPct}%) with ${overallAccuracyPct}% quiz accuracy.`;

  if (totalAttempted < 10 && completedNotes < 2) {
    tier = "getting_started";
    label = "Getting Started";
    headline = "Complete a few notes or quizzes to unlock deeper insights.";
    summary = `You have ${totalNotes} notes in your selected focus folders. Open a note and take its quiz to establish your baseline.`;
  } else if (
    dueNowCount >= 5 ||
    (totalAttempted >= 10 && overallAccuracyPct < 60) ||
    (accuracyDeltaPct !== null && accuracyDeltaPct <= -10)
  ) {
    tier = "needs_revision";
    label = "Needs Revision";
    headline =
      dueNowCount >= 5
        ? `You have ${dueNowCount} Error Notebook cards due for review.`
        : "Quiz accuracy is below target — revisit weak concepts.";
    summary = `Current accuracy is ${overallAccuracyPct}%${
      accuracyDeltaPct !== null ? ` (${accuracyDeltaPct > 0 ? "+" : ""}${accuracyDeltaPct}% vs last week)` : ""
    }. Clearing due mistakes and reviewing weak notes below will raise retention.`;
  } else if (
    overallAccuracyPct >= 75 &&
    (activeDays7d >= 3 || streakDays >= 2) &&
    dueNowCount < 5
  ) {
    tier = "strong_momentum";
    label = "Strong Momentum";
    headline = `Great retention and ${overallAccuracyPct}% accuracy across your focus folders!`;
    summary = `Active ${activeDays7d}/7 days this week (${streakDays}d streak) with ${retentionPct}% Error Notebook mastery. Keep pushing through remaining notes.`;
  }

  const focusAreas = focusCandidates
    .sort((a, b) => b.priority - a.priority)
    .slice(0, 3)
    .map(({ priority: _p, ...rest }) => rest);

  return {
    configured: true,
    configuredFolders,
    verdict: {
      tier,
      label,
      headline,
      summary,
    },
    progress: {
      completedNotes,
      startedNotes,
      totalNotes,
      completionPct,
    },
    performance: {
      overallAccuracyPct,
      accuracyDeltaPct,
      totalAttempted,
      quizzesTaken7d,
    },
    retention: {
      masteredCount,
      inReviewCount,
      dueNowCount,
      totalMistakes,
      retentionPct,
    },
    consistency: {
      activeDays7d,
      streakDays,
    },
    focusAreas,
  };
}

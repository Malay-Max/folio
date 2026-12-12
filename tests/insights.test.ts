import { describe, expect, it } from "vitest";
import { createTestDb } from "@/lib/db";
import type { PrincipalContext } from "@/lib/acl/engine";
import {
  getUserStudyInsights,
  matchesInsightFolders,
} from "@/lib/analytics/user-insights";

const memberCtx: PrincipalContext = {
  userId: "u-insights",
  systemRole: "MEMBER",
  groupIds: [],
  isAuthenticated: true,
};

describe("User Study Insights (No Study Time)", () => {
  it("returns unconfigured state when no insightFolders are selected", async () => {
    const db = createTestDb(":memory:");
    const res = await getUserStudyInsights("u-insights", memberCtx, {
      insightFolders: [],
      dbClient: db,
    });
    expect(res.configured).toBe(false);
    expect(res.verdict.tier).toBe("not_configured");
  });

  it("matches insightFolders with repo prefix accurately", () => {
    expect(
      matchesInsightFolders("lifeos", "MPPSC/MP GK/01 - Intro.md", [
        "lifeos:MPPSC/MP GK",
      ])
    ).toBe(true);
    expect(
      matchesInsightFolders("lifeos", "MPPSC/History/01 - Ancient.md", [
        "lifeos:MPPSC/MP GK",
      ])
    ).toBe(false);
    expect(
      matchesInsightFolders("other", "MPPSC/MP GK/01 - Intro.md", [
        "lifeos:MPPSC/MP GK",
      ])
    ).toBe(false);
  });

  it("computes Strong Momentum verdict, accuracy delta, retention, streak, and focusAreas", async () => {
    const db = createTestDb(":memory:");
    const now = new Date();
    const todayIso = now.toISOString();
    const yesterdayIso = new Date(now.getTime() - 86400 * 1000).toISOString();
    const twoDaysAgoIso = new Date(now.getTime() - 2 * 86400 * 1000).toISOString();
    const tenDaysAgoIso = new Date(now.getTime() - 10 * 86400 * 1000).toISOString();

    await db.run(
      `INSERT INTO users (id, email, name, password_hash, system_role, status, preferences, created_at)
       VALUES ($1, $2, $3, 'h', 'MEMBER', 'ACTIVE', '{}', $4)`,
      ["u-insights", "insights@example.com", "Learner", todayIso]
    );
    await db.run(
      `INSERT INTO repositories (id, slug, name, remote_url, created_at)
       VALUES ('r1', 'lifeos', 'LifeOS', 'https://example.com/r.git', $1)`,
      [todayIso]
    );
    await db.run(
      `INSERT INTO access_rules (id, repository_id, principal_type, principal_id, scope_type, path_pattern, recursive, effect, permission, created_at)
       VALUES ('acl1', 'r1', 'USER', 'u-insights', 'FOLDER', 'MPPSC/MP GK/**', 1, 'ALLOW', 'READ', $1)`,
      [todayIso]
    );

    // 2 notes in focus folder, 1 note outside focus folder
    await db.run(
      `INSERT INTO repo_nodes (id, repository_id, path, parent_path, name, node_type, extension, title)
       VALUES ('n1', 'r1', 'MPPSC/MP GK/01-intro.md', 'MPPSC/MP GK', '01-intro.md', 'FILE', '.md', 'Intro'),
              ('n2', 'r1', 'MPPSC/MP GK/02-rivers.md', 'MPPSC/MP GK', '02-rivers.md', 'FILE', '.md', 'Rivers'),
              ('n3', 'r1', 'MPPSC/History/01-ancient.md', 'MPPSC/History', '01-ancient.md', 'FILE', '.md', 'Ancient')`,
      []
    );

    // Progress: n1 completed, n2 low mastery (55%)
    await db.run(
      `INSERT INTO note_progress (user_id, repository_id, path, completed, scroll_percent, quiz_score_pct, updated_at)
       VALUES ('u-insights', 'r1', 'MPPSC/MP GK/01-intro.md', 1, 100, 90, $1),
              ('u-insights', 'r1', 'MPPSC/MP GK/02-rivers.md', 0, 50, 55, $2)`,
      [todayIso, yesterdayIso]
    );

    // Quiz sessions: this week 18/20 (90%), last week 14/20 (70%) -> +20% delta, overall 80%
    await db.run(
      `INSERT INTO quiz_sessions (id, user_id, repository_id, path, questions_attempted, questions_correct, accuracy_pct, created_at)
       VALUES ('q1', 'u-insights', 'r1', 'MPPSC/MP GK/01-intro.md', 20, 18, 90, $1),
              ('q2', 'u-insights', 'r1', 'MPPSC/MP GK/02-rivers.md', 20, 14, 70, $2)`,
      [twoDaysAgoIso, tenDaysAgoIso]
    );

    const res = await getUserStudyInsights("u-insights", memberCtx, {
      insightFolders: ["lifeos:MPPSC/MP GK"],
      dbClient: db,
    });

    expect(res.configured).toBe(true);
    expect(res.progress.completedNotes).toBe(1);
    expect(res.progress.totalNotes).toBe(2);
    expect(res.progress.completionPct).toBe(50);
    expect(res.performance.overallAccuracyPct).toBe(80);
    expect(res.performance.accuracyDeltaPct).toBe(20);
    expect(res.consistency.activeDays7d).toBe(3);
    expect(res.consistency.streakDays).toBe(3);
    expect(res.verdict.tier).toBe("strong_momentum");
    expect(res.focusAreas[0].path).toBe("MPPSC/MP GK/02-rivers.md");
    expect(res.focusAreas[0].reason).toBe("low_mastery");
  });
});

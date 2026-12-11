import { describe, expect, it } from "vitest";
import { createTestDb, type DbClient } from "@/lib/db";
import {
  authenticateStudySyncRequest,
  generateStudySyncToken,
} from "@/lib/study/study-sync-auth";
import {
  applyStudySnapshot,
  getUserStudyDashboardData,
  MAX_BACKUPS_PER_DEVICE,
  upsertStudyTimerState,
} from "@/lib/study/study-queries";

async function seedTestUser(
  db: DbClient,
  opts: { id: string; email: string; enabled: boolean; token: string | null }
) {
  await db.run(
    `INSERT INTO users (id, email, name, password_hash, system_role, status, preferences, study_sync_enabled, study_sync_token, created_at)
     VALUES ($1, $2, $3, $4, 'MEMBER', 'ACTIVE', '{}', $5, $6, $7)`,
    [
      opts.id,
      opts.email,
      "Test Reader",
      "hash",
      opts.enabled ? 1 : 0,
      opts.token,
      new Date().toISOString(),
    ]
  );
}

describe("Kindle Study Sync Auth", () => {
  it("generates folio_sync_ tokens and enforces 401 / 403 / 200 access control", async () => {
    const db = createTestDb(":memory:");
    const enabledToken = generateStudySyncToken();
    const disabledToken = generateStudySyncToken();

    expect(enabledToken.startsWith("fl_")).toBe(true);
    expect(enabledToken.length).toBe(13);
    expect(enabledToken).not.toBe(disabledToken);

    await seedTestUser(db, {
      id: "u-enabled",
      email: "enabled@example.com",
      enabled: true,
      token: enabledToken,
    });
    await seedTestUser(db, {
      id: "u-disabled",
      email: "disabled@example.com",
      enabled: false,
      token: disabledToken,
    });

    // Missing header -> 401
    const noAuth = await authenticateStudySyncRequest(
      new Request("http://localhost/api/health"),
      db
    );
    expect(noAuth.ok).toBe(false);
    if (!noAuth.ok) expect(noAuth.response.status).toBe(401);

    // Invalid token -> 401
    const badAuth = await authenticateStudySyncRequest(
      new Request("http://localhost/api/health", {
        headers: { Authorization: "Bearer folio_sync_invalid" },
      }),
      db
    );
    expect(badAuth.ok).toBe(false);
    if (!badAuth.ok) expect(badAuth.response.status).toBe(401);

    // Disabled user -> 403
    const disabledAuth = await authenticateStudySyncRequest(
      new Request("http://localhost/api/health", {
        headers: { Authorization: `Bearer ${disabledToken}` },
      }),
      db
    );
    expect(disabledAuth.ok).toBe(false);
    if (!disabledAuth.ok) expect(disabledAuth.response.status).toBe(403);

    // Enabled user -> ok
    const okAuth = await authenticateStudySyncRequest(
      new Request("http://localhost/api/health", {
        headers: { Authorization: `Bearer ${enabledToken}` },
      }),
      db
    );
    expect(okAuth.ok).toBe(true);
    if (okAuth.ok) expect(okAuth.user.id).toBe("u-enabled");
  });
});

describe("Kindle Snapshot Sync, Empty-Wipe Guard, Backup Rotation & Dashboard", () => {
  it("upserts hierarchy, guards against empty wipes, prunes stale rows, and rotates backups to 10", async () => {
    const db = createTestDb(":memory:");
    const token = generateStudySyncToken();
    await seedTestUser(db, {
      id: "u-1",
      email: "reader@example.com",
      enabled: true,
      token,
    });

    const today = new Date().toISOString().slice(0, 10);

    const firstSnap = await applyStudySnapshot(db, "u-1", {
      schema_version: 1,
      device_id: "kindle-pw5",
      active_goal_id: "g1",
      goals: [{ id: "g1", name: "MPPSC 2027", status: "active" }],
      subjects: [
        {
          id: "s1",
          goal_id: "g1",
          name: "MP Geography",
          units: [
            { id: "u1", name: "Rivers of MP", completed: true },
            { id: "u2", name: "Mountains & Plateaus", completed: false },
          ],
        },
      ],
      sessions: [
        {
          id: "sess1",
          goal_id: "g1",
          subject_id: "s1",
          unit_id: "u1",
          date: today,
          start_time: "09:00",
          end_time: "09:45",
          start_hour: 9,
          duration_seconds: 2700,
        },
      ],
      active_timer: {
        running: true,
        paused: false,
        goal_id: "g1",
        subject_id: "s1",
        unit_id: "u2",
        start_time: Math.floor(Date.now() / 1000) - 60,
        elapsed_seconds: 120,
      },
    });

    expect(firstSnap.ok).toBe(true);
    if (firstSnap.ok) {
      expect(firstSnap.counts).toEqual({
        goals: 1,
        subjects: 1,
        units: 2,
        sessions: 1,
      });
      expect(firstSnap.totalSeconds).toBe(2700);
    }

    // Empty-wipe guard must reject empty sessions without confirm_empty_wipe
    const emptyBlocked = await applyStudySnapshot(db, "u-1", {
      schema_version: 1,
      device_id: "kindle-pw5",
      goals: [],
      subjects: [],
      sessions: [],
    });
    expect(emptyBlocked.ok).toBe(false);
    if (!emptyBlocked.ok) expect(emptyBlocked.status).toBe(409);

    // Dashboard reads active timer + imported goals/subjects/units as-is
    const dash = await getUserStudyDashboardData(db, "u-1");
    expect(dash.totalSeconds).toBe(2700);
    expect(dash.todaySeconds).toBe(2700);
    expect(dash.completedUnits).toBe(1);
    expect(dash.totalUnits).toBe(2);
    expect(dash.activeTimer?.running).toBe(true);
    expect(dash.activeTimer?.unitName).toBe("Mountains & Plateaus");
    expect(dash.goals[0].subjects[0].units.map((u) => u.name)).toEqual([
      "Mountains & Plateaus",
      "Rivers of MP",
    ]);

    // Timer-only endpoint updates active state cleanly
    await upsertStudyTimerState(db, "u-1", {
      device_id: "kindle-pw5",
      active_goal_id: "g1",
      active_timer: {
        running: true,
        paused: true,
        goal_id: "g1",
        subject_id: "s1",
        unit_id: "u2",
        elapsed_seconds: 300,
      },
    });
    const dashPaused = await getUserStudyDashboardData(db, "u-1");
    expect(dashPaused.activeTimer?.paused).toBe(true);
    expect(dashPaused.activeTimer?.elapsedSeconds).toBe(300);

    // Push 11 more snapshots to verify 10-backup rotation
    for (let i = 0; i < 11; i++) {
      await applyStudySnapshot(db, "u-1", {
        schema_version: 1,
        device_id: "kindle-pw5",
        goals: [{ id: "g1", name: "MPPSC 2027", status: "active" }],
        subjects: [
          {
            id: "s1",
            goal_id: "g1",
            name: "MP Geography",
            units: [{ id: "u1", name: "Rivers of MP", completed: true }],
          },
        ],
        sessions: [
          {
            id: "sess1",
            goal_id: "g1",
            subject_id: "s1",
            unit_id: "u1",
            date: today,
            start_time: "09:00",
            end_time: "09:45",
            start_hour: 9,
            duration_seconds: 2700,
          },
        ],
      });
    }

    const backups = await db.query<{ id: string }>(
      `SELECT id FROM study_sync_backups WHERE user_id = $1 AND device_id = $2`,
      ["u-1", "kindle-pw5"]
    );
    expect(backups.length).toBe(MAX_BACKUPS_PER_DEVICE);

    // Stale unit u2 should have been pruned
    const staleUnits = await db.query<{ id: string }>(
      `SELECT id FROM study_units WHERE user_id = $1`,
      ["u-1"]
    );
    expect(staleUnits.map((u) => u.id)).toEqual(["u1"]);
  });

  it("persists rich planning, weightage, telemetry, session tags, and goal_summaries", async () => {
    const db = createTestDb(":memory:");
    const token = generateStudySyncToken();
    await seedTestUser(db, {
      id: "u-rich",
      email: "rich@example.com",
      enabled: true,
      token,
    });

    const today = new Date().toISOString().slice(0, 10);
    const futureExam = new Date(Date.now() + 30 * 86400 * 1000)
      .toISOString()
      .slice(0, 10);

    const snap = await applyStudySnapshot(db, "u-rich", {
      schema_version: 2,
      device_id: "kindle-scribe",
      device: {
        battery_percent: 84,
        plugin_version: "2.1.0",
        client_timezone_offset: 330,
      },
      goals: [
        {
          id: "g-rich",
          name: "UPHESC 2027",
          status: "active",
          daily_target_minutes: 60,
          exam_date: futureExam,
          updated_at: Math.floor(Date.now() / 1000),
        },
      ],
      subjects: [
        {
          id: "s-gs",
          goal_id: "g-rich",
          name: "General Studies",
          paper_group: "Paper 1 (GS)",
          target_weight_pct: 30,
          units: [
            {
              id: "u-gs-1",
              name: "ICT Basics",
              completed: true,
              completed_at: new Date().toISOString(),
            },
          ],
        },
        {
          id: "s-eng",
          goal_id: "g-rich",
          name: "British Literature",
          paper_group: "Paper 2 (Eng)",
          target_weight_pct: 70,
          units: [
            { id: "u-eng-1", name: "Chaucer", completed: false },
          ],
        },
      ],
      sessions: [
        {
          id: "sess-gs",
          goal_id: "g-rich",
          subject_id: "s-gs",
          unit_id: "u-gs-1",
          date: today,
          start_time: "10:00",
          end_time: "10:30",
          start_hour: 10,
          duration_seconds: 1800,
          source: "timer",
          activity_type: "notes",
          notes: "Revised networking protocols",
        },
        {
          id: "sess-eng",
          goal_id: "g-rich",
          subject_id: "s-eng",
          unit_id: "u-eng-1",
          date: today,
          start_time: "11:00",
          end_time: "12:00",
          start_hour: 11,
          duration_seconds: 3600,
          source: "manual",
          activity_type: "pyq",
        },
      ],
      active_timer: {
        running: true,
        paused: true,
        goal_id: "g-rich",
        subject_id: "s-eng",
        unit_id: "u-eng-1",
        elapsed_seconds: 900,
        total_paused_seconds: 120,
        pause_start: Math.floor(Date.now() / 1000) - 10,
      },
      goal_summaries: [
        {
          goal_id: "g-rich",
          current_streak_days: 5,
          best_streak_days: 12,
          studied_today: true,
          active_days_count: 14,
          met_target_days: 10,
          days_left: 30,
          total_units: 2,
          completed_units: 1,
          incomplete_units: 1,
          untouched_units: 0,
          completion_pct: 50,
          required_units_per_day: 0.03,
          peak_hour: 11,
          avg_session_seconds: 2700,
          best_session_seconds: 3600,
          avg_active_day_seconds: 5400,
          best_day_seconds: 5400,
        },
      ],
    });

    expect(snap.ok).toBe(true);

    const dash = await getUserStudyDashboardData(db, "u-rich");
    expect(dash.deviceTelemetry?.batteryPercent).toBe(84);
    expect(dash.deviceTelemetry?.pluginVersion).toBe("2.1.0");
    expect(dash.activeTimer?.totalPausedSeconds).toBe(120);
    expect(dash.goals[0].dailyTargetMinutes).toBe(60);
    expect(dash.goals[0].summary.currentStreakDays).toBe(5);
    expect(dash.goals[0].summary.bestStreakDays).toBe(12);
    expect(dash.goals[0].paperGroups).toEqual([
      {
        name: "Paper 1 (GS)",
        actualSeconds: 1800,
        actualPct: 33,
        targetWeightPct: 30,
      },
      {
        name: "Paper 2 (Eng)",
        actualSeconds: 3600,
        actualPct: 67,
        targetWeightPct: 70,
      },
    ]);
    expect(dash.recentSessions[0].activityType).toBe("pyq");
    expect(dash.recentSessions[1].notes).toBe("Revised networking protocols");
    expect(dash.dailyHistory).toEqual([
      { date: today, totalSeconds: 5400, sessionsCount: 2 },
    ]);
    expect(dash.hourlyToday[10]).toBe(1800);
    expect(dash.hourlyToday[11]).toBe(3600);
    expect(dash.hourlyAllTime[11]).toBe(3600);
    expect(dash.activityBreakdown).toEqual([
      { type: "pyq", seconds: 3600, count: 1 },
      { type: "notes", seconds: 1800, count: 1 },
    ]);
  });
});

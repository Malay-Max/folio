import crypto from "node:crypto";
import { z } from "zod";
import type { DbClient } from "@/lib/db";

export const MAX_BACKUPS_PER_DEVICE = 10;

const flexTimestampSchema = z
  .union([z.string(), z.number()])
  .nullable()
  .optional();

function normalizeFlexTimestamp(val: string | number | null | undefined): string | null {
  if (val === null || val === undefined) return null;
  if (typeof val === "number") {
    const ms = val > 1e12 ? val : val * 1000;
    return new Date(ms).toISOString();
  }
  return val;
}

export const deviceTelemetrySchema = z.object({
  battery_percent: z.number().min(0).max(100).nullable().optional(),
  plugin_version: z.string().nullable().optional(),
  client_timezone_offset: z.number().int().nullable().optional(),
});

export const unitSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  completed: z.boolean().default(false),
  completed_at: flexTimestampSchema,
  revision_count: z.number().int().min(0).nullable().optional(),
  last_studied_date: z.string().nullable().optional(),
  total_seconds: z.number().int().min(0).nullable().optional(),
  updated_at: flexTimestampSchema,
});

export const subjectSchema = z.object({
  id: z.string().min(1),
  goal_id: z.string().min(1),
  name: z.string().min(1),
  paper_group: z.string().nullable().optional(),
  target_weight_pct: z.number().min(0).max(100).nullable().optional(),
  updated_at: flexTimestampSchema,
  units: z.array(unitSchema).default([]),
});

export const goalSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  status: z.string().default("active"),
  daily_target_minutes: z.number().int().min(0).nullable().optional(),
  exam_date: z.string().nullable().optional(),
  created_at: z.number().int().nullable().optional(),
  ended_at: z.number().int().nullable().optional(),
  updated_at: flexTimestampSchema,
});

export const sessionSchema = z.object({
  id: z.string().min(1),
  goal_id: z.string().min(1),
  subject_id: z.string().min(1),
  unit_id: z.string().nullable().optional(),
  date: z.string().min(1),
  start_time: z.string().min(1),
  end_time: z.string().min(1),
  start_hour: z.number().int().min(0).max(23),
  duration_seconds: z.number().int().min(0),
  source: z.string().nullable().optional(),
  activity_type: z.string().nullable().optional(),
  notes: z.string().nullable().optional(),
});

export const activeTimerSchema = z.object({
  running: z.boolean(),
  paused: z.boolean().default(false),
  goal_id: z.string().nullable().optional(),
  subject_id: z.string().nullable().optional(),
  unit_id: z.string().nullable().optional(),
  start_time: z.number().int().nullable().optional(),
  elapsed_seconds: z.number().int().min(0).default(0),
  total_paused_seconds: z.number().int().min(0).nullable().optional(),
  pause_start: z.number().int().nullable().optional(),
});

export const goalSummarySchema = z.object({
  goal_id: z.string().min(1),
  current_streak_days: z.number().int().min(0).nullable().optional(),
  best_streak_days: z.number().int().min(0).nullable().optional(),
  studied_today: z.boolean().nullable().optional(),
  active_days_count: z.number().int().min(0).nullable().optional(),
  met_target_days: z.number().int().min(0).nullable().optional(),
  days_left: z.number().int().nullable().optional(),
  total_units: z.number().int().min(0).nullable().optional(),
  completed_units: z.number().int().min(0).nullable().optional(),
  incomplete_units: z.number().int().min(0).nullable().optional(),
  untouched_units: z.number().int().min(0).nullable().optional(),
  completion_pct: z.number().min(0).max(100).nullable().optional(),
  required_units_per_day: z.number().min(0).nullable().optional(),
  peak_hour: z.number().int().min(0).max(23).nullable().optional(),
  avg_session_seconds: z.number().min(0).nullable().optional(),
  best_session_seconds: z.number().int().min(0).nullable().optional(),
  avg_active_day_seconds: z.number().min(0).nullable().optional(),
  best_day_seconds: z.number().int().min(0).nullable().optional(),
});

export const timerPayloadSchema = z.object({
  device_id: z.string().min(1),
  active_goal_id: z.string().nullable().optional(),
  active_timer: activeTimerSchema.nullable(),
  device: deviceTelemetrySchema.nullable().optional(),
});

export const snapshotSchema = z.object({
  schema_version: z.number().int().default(1),
  device_id: z.string().min(1),
  exported_at: z.string().optional(),
  active_goal_id: z.string().nullable().optional(),
  confirm_empty_wipe: z.boolean().optional(),
  device: deviceTelemetrySchema.nullable().optional(),
  goals: z.array(goalSchema).default([]),
  subjects: z.array(subjectSchema).default([]),
  sessions: z.array(sessionSchema).default([]),
  active_timer: activeTimerSchema.nullable().optional(),
  goal_summaries: z.array(goalSummarySchema).optional(),
});

export type DeviceTelemetryPayload = z.infer<typeof deviceTelemetrySchema>;
export type ActiveTimerPayload = z.infer<typeof activeTimerSchema>;
export type GoalSummaryPayload = z.infer<typeof goalSummarySchema>;
export type SnapshotPayload = z.infer<typeof snapshotSchema>;

export async function upsertStudyTimerState(
  db: DbClient,
  userId: string,
  payload: z.infer<typeof timerPayloadSchema>
): Promise<string> {
  const now = new Date().toISOString();
  const activeGoalId =
    payload.active_goal_id ?? payload.active_timer?.goal_id ?? null;
  const timerJson = payload.active_timer
    ? JSON.stringify(payload.active_timer)
    : null;
  const telemetryJson = payload.device ? JSON.stringify(payload.device) : null;

  await db.run(
    `INSERT INTO study_active_state (user_id, device_id, active_goal_id, timer_json, device_telemetry_json, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT (user_id, device_id) DO UPDATE SET
       active_goal_id = EXCLUDED.active_goal_id,
       timer_json = EXCLUDED.timer_json,
       device_telemetry_json = COALESCE(EXCLUDED.device_telemetry_json, study_active_state.device_telemetry_json),
       updated_at = EXCLUDED.updated_at`,
    [userId, payload.device_id, activeGoalId, timerJson, telemetryJson, now]
  );

  return now;
}

async function deleteMissingByIds(
  tx: DbClient,
  table: "study_goals" | "study_subjects" | "study_units" | "study_sessions",
  userId: string,
  deviceId: string,
  keepIds: string[]
): Promise<void> {
  if (keepIds.length === 0) {
    await tx.run(
      `DELETE FROM ${table} WHERE user_id = $1 AND device_id = $2`,
      [userId, deviceId]
    );
    return;
  }

  const placeholders = keepIds.map((_, idx) => `$${idx + 3}`).join(", ");
  await tx.run(
    `DELETE FROM ${table} WHERE user_id = $1 AND device_id = $2 AND id NOT IN (${placeholders})`,
    [userId, deviceId, ...keepIds]
  );
}

export async function applyStudySnapshot(
  db: DbClient,
  userId: string,
  payload: SnapshotPayload
): Promise<
  | {
      ok: true;
      syncedAt: string;
      counts: { goals: number; subjects: number; units: number; sessions: number };
      totalSeconds: number;
    }
  | { ok: false; status: 409; error: string }
> {
  const deviceId = payload.device_id;

  // Empty-Wipe Safety Guard
  if (payload.sessions.length === 0 && !payload.confirm_empty_wipe) {
    const existingCountRow = await db.get<{ cnt: number | string }>(
      `SELECT COUNT(*) AS cnt FROM study_sessions WHERE user_id = $1 AND device_id = $2`,
      [userId, deviceId]
    );
    const existingCount = Number(existingCountRow?.cnt || 0);
    if (existingCount > 0) {
      return {
        ok: false,
        status: 409,
        error: `Safety guard: refusing to wipe ${existingCount} existing study session(s) with an empty snapshot. Pass confirm_empty_wipe: true to force.`,
      };
    }
  }

  const allUnits = payload.subjects.flatMap((subj) =>
    subj.units.map((u) => ({
      ...u,
      subjectId: subj.id,
    }))
  );
  const totalSeconds = payload.sessions.reduce(
    (acc, s) => acc + s.duration_seconds,
    0
  );
  const now = new Date().toISOString();

  await db.transaction(async (tx) => {
    // 1. Upsert Goals
    for (const g of payload.goals) {
      await tx.run(
        `INSERT INTO study_goals (user_id, id, device_id, name, status, daily_target_minutes, exam_date, created_at_epoch, ended_at_epoch, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
         ON CONFLICT (user_id, id) DO UPDATE SET
           device_id = EXCLUDED.device_id,
           name = EXCLUDED.name,
           status = EXCLUDED.status,
           daily_target_minutes = EXCLUDED.daily_target_minutes,
           exam_date = EXCLUDED.exam_date,
           created_at_epoch = EXCLUDED.created_at_epoch,
           ended_at_epoch = EXCLUDED.ended_at_epoch,
           updated_at = EXCLUDED.updated_at`,
        [
          userId,
          g.id,
          deviceId,
          g.name,
          g.status,
          g.daily_target_minutes ?? null,
          g.exam_date ?? null,
          g.created_at ?? null,
          g.ended_at ?? null,
          normalizeFlexTimestamp(g.updated_at) ?? now,
        ]
      );
    }

    // 2. Upsert Subjects
    for (const s of payload.subjects) {
      await tx.run(
        `INSERT INTO study_subjects (user_id, id, device_id, goal_id, name, paper_group, target_weight_pct, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         ON CONFLICT (user_id, id) DO UPDATE SET
           device_id = EXCLUDED.device_id,
           goal_id = EXCLUDED.goal_id,
           name = EXCLUDED.name,
           paper_group = EXCLUDED.paper_group,
           target_weight_pct = EXCLUDED.target_weight_pct,
           updated_at = EXCLUDED.updated_at`,
        [
          userId,
          s.id,
          deviceId,
          s.goal_id,
          s.name,
          s.paper_group ?? null,
          s.target_weight_pct ?? null,
          normalizeFlexTimestamp(s.updated_at) ?? now,
        ]
      );
    }

    // 3. Upsert Units
    for (const u of allUnits) {
      await tx.run(
        `INSERT INTO study_units (user_id, id, device_id, subject_id, name, completed, completed_at, revision_count, last_studied_date, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
         ON CONFLICT (user_id, id) DO UPDATE SET
           device_id = EXCLUDED.device_id,
           subject_id = EXCLUDED.subject_id,
           name = EXCLUDED.name,
           completed = EXCLUDED.completed,
           completed_at = EXCLUDED.completed_at,
           revision_count = EXCLUDED.revision_count,
           last_studied_date = EXCLUDED.last_studied_date,
           updated_at = EXCLUDED.updated_at`,
        [
          userId,
          u.id,
          deviceId,
          u.subjectId,
          u.name,
          u.completed ? 1 : 0,
          normalizeFlexTimestamp(u.completed_at),
          u.revision_count ?? null,
          u.last_studied_date ?? null,
          normalizeFlexTimestamp(u.updated_at) ?? now,
        ]
      );
    }

    // 4. Upsert Sessions
    for (const sess of payload.sessions) {
      await tx.run(
        `INSERT INTO study_sessions (user_id, id, device_id, goal_id, subject_id, unit_id, date, start_time, end_time, start_hour, duration_seconds, source, activity_type, notes, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)
         ON CONFLICT (user_id, id) DO UPDATE SET
           device_id = EXCLUDED.device_id,
           goal_id = EXCLUDED.goal_id,
           subject_id = EXCLUDED.subject_id,
           unit_id = EXCLUDED.unit_id,
           date = EXCLUDED.date,
           start_time = EXCLUDED.start_time,
           end_time = EXCLUDED.end_time,
           start_hour = EXCLUDED.start_hour,
           duration_seconds = EXCLUDED.duration_seconds,
           source = EXCLUDED.source,
           activity_type = EXCLUDED.activity_type,
           notes = EXCLUDED.notes,
           updated_at = EXCLUDED.updated_at`,
        [
          userId,
          sess.id,
          deviceId,
          sess.goal_id,
          sess.subject_id,
          sess.unit_id ?? null,
          sess.date,
          sess.start_time,
          sess.end_time,
          sess.start_hour,
          sess.duration_seconds,
          sess.source ?? null,
          sess.activity_type ?? null,
          sess.notes ?? null,
          now,
        ]
      );
    }

    // 5. Prune stale rows absent from the snapshot
    await deleteMissingByIds(
      tx,
      "study_sessions",
      userId,
      deviceId,
      payload.sessions.map((s) => s.id)
    );
    await deleteMissingByIds(
      tx,
      "study_units",
      userId,
      deviceId,
      allUnits.map((u) => u.id)
    );
    await deleteMissingByIds(
      tx,
      "study_subjects",
      userId,
      deviceId,
      payload.subjects.map((s) => s.id)
    );
    await deleteMissingByIds(
      tx,
      "study_goals",
      userId,
      deviceId,
      payload.goals.map((g) => g.id)
    );

    // 6. Update study_active_state (including optional device telemetry & goal summaries)
    const activeGoalId =
      payload.active_goal_id ?? payload.active_timer?.goal_id ?? null;
    const timerJson = payload.active_timer
      ? JSON.stringify(payload.active_timer)
      : null;
    const telemetryJson = payload.device ? JSON.stringify(payload.device) : null;
    const summariesJson = payload.goal_summaries
      ? JSON.stringify(payload.goal_summaries)
      : null;

    await tx.run(
      `INSERT INTO study_active_state (user_id, device_id, active_goal_id, timer_json, device_telemetry_json, goal_summaries_json, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (user_id, device_id) DO UPDATE SET
         active_goal_id = EXCLUDED.active_goal_id,
         timer_json = EXCLUDED.timer_json,
         device_telemetry_json = COALESCE(EXCLUDED.device_telemetry_json, study_active_state.device_telemetry_json),
         goal_summaries_json = COALESCE(EXCLUDED.goal_summaries_json, study_active_state.goal_summaries_json),
         updated_at = EXCLUDED.updated_at`,
      [
        userId,
        deviceId,
        activeGoalId,
        timerJson,
        telemetryJson,
        summariesJson,
        now,
      ]
    );

    // 7. Insert sync log
    await tx.run(
      `INSERT INTO study_sync_logs (id, user_id, device_id, synced_at, goals_count, subjects_count, units_count, sessions_count, total_seconds)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [
        crypto.randomUUID(),
        userId,
        deviceId,
        now,
        payload.goals.length,
        payload.subjects.length,
        allUnits.length,
        payload.sessions.length,
        totalSeconds,
      ]
    );

    // 8. Insert backup & prune to last 10 per device
    await tx.run(
      `INSERT INTO study_sync_backups (id, user_id, device_id, exported_at, payload_json, created_at)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [
        crypto.randomUUID(),
        userId,
        deviceId,
        payload.exported_at ?? null,
        JSON.stringify(payload),
        now,
      ]
    );

    const backupRows = await tx.query<{ id: string }>(
      `SELECT id FROM study_sync_backups
       WHERE user_id = $1 AND device_id = $2
       ORDER BY created_at DESC`,
      [userId, deviceId]
    );
    if (backupRows.length > MAX_BACKUPS_PER_DEVICE) {
      const toDelete = backupRows.slice(MAX_BACKUPS_PER_DEVICE).map((r) => r.id);
      const placeholders = toDelete.map((_, idx) => `$${idx + 1}`).join(", ");
      await tx.run(
        `DELETE FROM study_sync_backups WHERE id IN (${placeholders})`,
        toDelete
      );
    }
  });

  return {
    ok: true,
    syncedAt: now,
    counts: {
      goals: payload.goals.length,
      subjects: payload.subjects.length,
      units: allUnits.length,
      sessions: payload.sessions.length,
    },
    totalSeconds,
  };
}

export interface StudyUnitView {
  id: string;
  name: string;
  completed: boolean;
  completedAt: string | null;
  studySeconds: number;
  revisionCount: number;
  lastStudiedDate: string | null;
}

export interface StudySubjectView {
  id: string;
  goalId: string;
  name: string;
  paperGroup: string | null;
  targetWeightPct: number | null;
  studySeconds: number;
  completedUnits: number;
  totalUnits: number;
  units: StudyUnitView[];
}

export interface PaperGroupBreakdown {
  name: string;
  actualSeconds: number;
  actualPct: number;
  targetWeightPct: number | null;
}

export interface GoalRollupMetrics {
  currentStreakDays: number;
  bestStreakDays: number;
  studiedToday: boolean;
  activeDaysCount: number;
  metTargetDays: number;
  daysLeft: number | null;
  untouchedUnits: number;
  completionPct: number;
  requiredUnitsPerDay: number | null;
  peakHour: number | null;
  avgSessionSeconds: number;
  bestSessionSeconds: number;
  avgActiveDaySeconds: number;
  bestDaySeconds: number;
}

export interface StudyGoalView {
  id: string;
  name: string;
  status: string;
  dailyTargetMinutes: number | null;
  examDate: string | null;
  todaySeconds: number;
  studySeconds: number;
  completedUnits: number;
  totalUnits: number;
  subjects: StudySubjectView[];
  paperGroups: PaperGroupBreakdown[];
  summary: GoalRollupMetrics;
}

export interface StudySessionView {
  id: string;
  goalId: string;
  goalName: string;
  subjectName: string;
  unitName: string | null;
  date: string;
  startTime: string;
  endTime: string;
  startHour: number;
  durationSeconds: number;
  source: string | null;
  activityType: string | null;
  notes: string | null;
}

export interface ActiveBannerState {
  running: boolean;
  paused: boolean;
  goalName: string | null;
  subjectName: string | null;
  unitName: string | null;
  startTimeEpoch: number | null;
  elapsedSeconds: number;
  totalPausedSeconds: number;
  pauseStartEpoch: number | null;
  updatedAt: string;
}

export interface DeviceTelemetryView {
  deviceId: string;
  batteryPercent: number | null;
  pluginVersion: string | null;
  clientTimezoneOffset: number | null;
  updatedAt: string;
}

export interface DailyStudyPoint {
  date: string;
  totalSeconds: number;
  sessionsCount: number;
}

export interface ActivityBreakdownItem {
  type: string;
  seconds: number;
  count: number;
}

export interface StudyDashboardData {
  activeTimer: ActiveBannerState | null;
  deviceTelemetry: DeviceTelemetryView | null;
  totalSeconds: number;
  todaySeconds: number;
  weekSeconds: number;
  totalSessions: number;
  completedUnits: number;
  totalUnits: number;
  lastSyncedAt: string | null;
  goals: StudyGoalView[];
  recentSessions: StudySessionView[];
  dailyHistory: DailyStudyPoint[];
  hourlyToday: number[];
  hourlyAllTime: number[];
  activityBreakdown: ActivityBreakdownItem[];
}

function computeStreaksFromDates(sortedDescDates: string[], todayStr: string): {
  currentStreak: number;
  bestStreak: number;
} {
  if (sortedDescDates.length === 0) return { currentStreak: 0, bestStreak: 0 };
  const dateSet = new Set(sortedDescDates);
  const addDays = (iso: string, delta: number) => {
    const d = new Date(`${iso}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + delta);
    return d.toISOString().slice(0, 10);
  };

  let currentStreak = 0;
  let cursor = dateSet.has(todayStr) ? todayStr : addDays(todayStr, -1);
  while (dateSet.has(cursor)) {
    currentStreak += 1;
    cursor = addDays(cursor, -1);
  }

  let bestStreak = 0;
  const asc = [...dateSet].sort();
  let run = 0;
  let prev: string | null = null;
  for (const d of asc) {
    if (prev && addDays(prev, 1) === d) {
      run += 1;
    } else {
      run = 1;
    }
    if (run > bestStreak) bestStreak = run;
    prev = d;
  }

  return { currentStreak, bestStreak };
}

export async function getUserStudyDashboardData(
  db: DbClient,
  userId: string
): Promise<StudyDashboardData> {
  const [goals, subjects, units, sessions, activeStates, latestLog] =
    await Promise.all([
      db.query<{
        id: string;
        name: string;
        status: string;
        daily_target_minutes: number | null;
        exam_date: string | null;
      }>(
        `SELECT id, name, status, daily_target_minutes, exam_date FROM study_goals WHERE user_id = $1 ORDER BY name ASC`,
        [userId]
      ),
      db.query<{
        id: string;
        goal_id: string;
        name: string;
        paper_group: string | null;
        target_weight_pct: number | null;
      }>(
        `SELECT id, goal_id, name, paper_group, target_weight_pct FROM study_subjects WHERE user_id = $1 ORDER BY name ASC`,
        [userId]
      ),
      db.query<{
        id: string;
        subject_id: string;
        name: string;
        completed: number;
        completed_at: string | null;
        revision_count: number | null;
        last_studied_date: string | null;
      }>(
        `SELECT id, subject_id, name, completed, completed_at, revision_count, last_studied_date
         FROM study_units WHERE user_id = $1 ORDER BY name ASC`,
        [userId]
      ),
      db.query<{
        id: string;
        goal_id: string;
        subject_id: string;
        unit_id: string | null;
        date: string;
        start_time: string;
        end_time: string;
        start_hour: number;
        duration_seconds: number;
        source: string | null;
        activity_type: string | null;
        notes: string | null;
      }>(
        `SELECT id, goal_id, subject_id, unit_id, date, start_time, end_time, start_hour, duration_seconds, source, activity_type, notes
         FROM study_sessions WHERE user_id = $1 ORDER BY date DESC, start_time DESC`,
        [userId]
      ),
      db.query<{
        device_id: string;
        active_goal_id: string | null;
        timer_json: string | null;
        device_telemetry_json: string | null;
        goal_summaries_json: string | null;
        updated_at: string;
      }>(
        `SELECT device_id, active_goal_id, timer_json, device_telemetry_json, goal_summaries_json, updated_at
         FROM study_active_state WHERE user_id = $1 ORDER BY updated_at DESC`,
        [userId]
      ),
      db.get<{ synced_at: string }>(
        `SELECT synced_at FROM study_sync_logs WHERE user_id = $1 ORDER BY synced_at DESC LIMIT 1`,
        [userId]
      ),
    ]);

  const goalNameMap = new Map(goals.map((g) => [g.id, g.name]));
  const subjectNameMap = new Map(subjects.map((s) => [s.id, s.name]));
  const unitNameMap = new Map(units.map((u) => [u.id, u.name]));

  // Parse optional pre-computed goal summaries from latest device state
  const kindleGoalSummaries = new Map<string, GoalSummaryPayload>();
  let deviceTelemetry: DeviceTelemetryView | null = null;
  for (const st of activeStates) {
    if (!deviceTelemetry && st.device_telemetry_json) {
      try {
        const dt = JSON.parse(st.device_telemetry_json) as DeviceTelemetryPayload;
        deviceTelemetry = {
          deviceId: st.device_id,
          batteryPercent: dt.battery_percent ?? null,
          pluginVersion: dt.plugin_version ?? null,
          clientTimezoneOffset: dt.client_timezone_offset ?? null,
          updatedAt: st.updated_at,
        };
      } catch {
        // ignore
      }
    }
    if (st.goal_summaries_json && kindleGoalSummaries.size === 0) {
      try {
        const parsed = JSON.parse(st.goal_summaries_json) as GoalSummaryPayload[];
        for (const gs of parsed || []) {
          kindleGoalSummaries.set(gs.goal_id, gs);
        }
      } catch {
        // ignore
      }
    }
  }

  // Time aggregation
  const now = new Date();
  const todayStr = now.toISOString().slice(0, 10);
  const weekAgo = new Date(now.getTime() - 7 * 86400 * 1000)
    .toISOString()
    .slice(0, 10);

  let totalSeconds = 0;
  let todaySeconds = 0;
  let weekSeconds = 0;
  const unitSeconds = new Map<string, number>();
  const unitDates = new Map<string, Set<string>>();
  const unitLastDate = new Map<string, string>();
  const subjectSeconds = new Map<string, number>();
  const goalSeconds = new Map<string, number>();
  const goalTodaySeconds = new Map<string, number>();
  const goalSessionsMap = new Map<string, typeof sessions>();

  for (const s of sessions) {
    const dur = Number(s.duration_seconds) || 0;
    totalSeconds += dur;
    if (s.date === todayStr) {
      todaySeconds += dur;
      goalTodaySeconds.set(s.goal_id, (goalTodaySeconds.get(s.goal_id) || 0) + dur);
    }
    if (s.date >= weekAgo) weekSeconds += dur;

    goalSeconds.set(s.goal_id, (goalSeconds.get(s.goal_id) || 0) + dur);
    subjectSeconds.set(
      s.subject_id,
      (subjectSeconds.get(s.subject_id) || 0) + dur
    );
    const gList = goalSessionsMap.get(s.goal_id) || [];
    gList.push(s);
    goalSessionsMap.set(s.goal_id, gList);

    if (s.unit_id) {
      unitSeconds.set(s.unit_id, (unitSeconds.get(s.unit_id) || 0) + dur);
      const dSet = unitDates.get(s.unit_id) || new Set<string>();
      dSet.add(s.date);
      unitDates.set(s.unit_id, dSet);
      const prevMax = unitLastDate.get(s.unit_id);
      if (!prevMax || s.date > prevMax) {
        unitLastDate.set(s.unit_id, s.date);
      }
    }
  }

  // Build Goal -> Subject -> Unit hierarchy
  const unitsBySubject = new Map<string, StudyUnitView[]>();
  let totalCompletedUnits = 0;
  for (const u of units) {
    const completed = Boolean(u.completed);
    if (completed) totalCompletedUnits += 1;
    const derivedRev = unitDates.get(u.id)?.size ?? 0;
    const derivedLast = unitLastDate.get(u.id) ?? null;
    const list = unitsBySubject.get(u.subject_id) || [];
    list.push({
      id: u.id,
      name: u.name,
      completed,
      completedAt: u.completed_at ?? null,
      studySeconds: unitSeconds.get(u.id) || 0,
      revisionCount: u.revision_count ?? derivedRev,
      lastStudiedDate: u.last_studied_date ?? derivedLast,
    });
    unitsBySubject.set(u.subject_id, list);
  }

  const subjectsByGoal = new Map<string, StudySubjectView[]>();
  for (const s of subjects) {
    const sUnits = unitsBySubject.get(s.id) || [];
    const list = subjectsByGoal.get(s.goal_id) || [];
    list.push({
      id: s.id,
      goalId: s.goal_id,
      name: s.name,
      paperGroup: s.paper_group ?? null,
      targetWeightPct: s.target_weight_pct ?? null,
      studySeconds: subjectSeconds.get(s.id) || 0,
      completedUnits: sUnits.filter((u) => u.completed).length,
      totalUnits: sUnits.length,
      units: sUnits,
    });
    subjectsByGoal.set(s.goal_id, list);
  }

  const goalViews: StudyGoalView[] = goals.map((g) => {
    const gSubjects = subjectsByGoal.get(g.id) || [];
    const gSessions = goalSessionsMap.get(g.id) || [];
    const gTotalSec = goalSeconds.get(g.id) || 0;
    const gTodaySec = goalTodaySeconds.get(g.id) || 0;
    const gUnits = gSubjects.flatMap((s) => s.units);
    const completedCount = gUnits.filter((u) => u.completed).length;
    const totalCount = gUnits.length;
    const incompleteCount = totalCount - completedCount;
    const untouchedCount = gUnits.filter(
      (u) => !u.completed && u.studySeconds === 0
    ).length;

    // Paper group breakdown
    const pgMap = new Map<
      string,
      { actualSeconds: number; targetWeightPct: number | null }
    >();
    for (const s of gSubjects) {
      if (!s.paperGroup) continue;
      const cur = pgMap.get(s.paperGroup) || {
        actualSeconds: 0,
        targetWeightPct: null,
      };
      cur.actualSeconds += s.studySeconds;
      if (s.targetWeightPct !== null && s.targetWeightPct !== undefined) {
        cur.targetWeightPct = s.targetWeightPct;
      }
      pgMap.set(s.paperGroup, cur);
    }
    const paperGroups: PaperGroupBreakdown[] = Array.from(pgMap.entries())
      .map(([name, info]) => ({
        name,
        actualSeconds: info.actualSeconds,
        actualPct:
          gTotalSec > 0
            ? Math.round((info.actualSeconds / gTotalSec) * 100)
            : 0,
        targetWeightPct: info.targetWeightPct,
      }))
      .sort((a, b) => a.name.localeCompare(b.name));

    // Fallback server rollups (overridden by Kindle goal_summaries when provided)
    const dayTotals = new Map<string, number>();
    const hourTotals = new Map<number, number>();
    let bestSessionSec = 0;
    for (const sess of gSessions) {
      const dur = Number(sess.duration_seconds) || 0;
      if (dur > bestSessionSec) bestSessionSec = dur;
      dayTotals.set(sess.date, (dayTotals.get(sess.date) || 0) + dur);
      hourTotals.set(
        sess.start_hour,
        (hourTotals.get(sess.start_hour) || 0) + dur
      );
    }
    let peakHour: number | null = null;
    let peakHourSec = -1;
    for (const [hr, sec] of hourTotals.entries()) {
      if (sec > peakHourSec) {
        peakHourSec = sec;
        peakHour = hr;
      }
    }
    const activeDates = Array.from(dayTotals.keys()).sort().reverse();
    const { currentStreak, bestStreak } = computeStreaksFromDates(
      activeDates,
      todayStr
    );
    const bestDaySec = Math.max(0, ...dayTotals.values());
    const metTargetDays = g.daily_target_minutes
      ? Array.from(dayTotals.values()).filter(
          (sec) => sec >= g.daily_target_minutes! * 60
        ).length
      : 0;
    const daysLeft = g.exam_date
      ? Math.ceil(
          (new Date(`${g.exam_date}T00:00:00Z`).getTime() -
            new Date(`${todayStr}T00:00:00Z`).getTime()) /
            (86400 * 1000)
        )
      : null;

    const ks = kindleGoalSummaries.get(g.id);
    const summary: GoalRollupMetrics = {
      currentStreakDays: ks?.current_streak_days ?? currentStreak,
      bestStreakDays: ks?.best_streak_days ?? bestStreak,
      studiedToday: ks?.studied_today ?? gTodaySec > 0,
      activeDaysCount: ks?.active_days_count ?? activeDates.length,
      metTargetDays: ks?.met_target_days ?? metTargetDays,
      daysLeft: ks?.days_left ?? daysLeft,
      untouchedUnits: ks?.untouched_units ?? untouchedCount,
      completionPct:
        ks?.completion_pct ??
        (totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : 0),
      requiredUnitsPerDay:
        ks?.required_units_per_day ??
        (daysLeft !== null && daysLeft > 0 && incompleteCount > 0
          ? Number((incompleteCount / daysLeft).toFixed(2))
          : null),
      peakHour: ks?.peak_hour ?? peakHour,
      avgSessionSeconds:
        ks?.avg_session_seconds ??
        (gSessions.length > 0 ? Math.round(gTotalSec / gSessions.length) : 0),
      bestSessionSeconds: ks?.best_session_seconds ?? bestSessionSec,
      avgActiveDaySeconds:
        ks?.avg_active_day_seconds ??
        (activeDates.length > 0 ? Math.round(gTotalSec / activeDates.length) : 0),
      bestDaySeconds: ks?.best_day_seconds ?? bestDaySec,
    };

    return {
      id: g.id,
      name: g.name,
      status: g.status,
      dailyTargetMinutes: g.daily_target_minutes ?? null,
      examDate: g.exam_date ?? null,
      todaySeconds: gTodaySec,
      studySeconds: gTotalSec,
      completedUnits: ks?.completed_units ?? completedCount,
      totalUnits: ks?.total_units ?? totalCount,
      subjects: gSubjects,
      paperGroups,
      summary,
    };
  });

  // Active timer resolution: only inspect the most recently updated device state
  let activeTimer: ActiveBannerState | null = null;
  const latestState = activeStates[0];
  if (latestState?.timer_json) {
    try {
      const parsed = JSON.parse(latestState.timer_json) as ActiveTimerPayload;
      if (parsed && parsed.running) {
        activeTimer = {
          running: true,
          paused: Boolean(parsed.paused),
          goalName: parsed.goal_id ? goalNameMap.get(parsed.goal_id) ?? null : null,
          subjectName: parsed.subject_id
            ? subjectNameMap.get(parsed.subject_id) ?? null
            : null,
          unitName: parsed.unit_id ? unitNameMap.get(parsed.unit_id) ?? null : null,
          startTimeEpoch: parsed.start_time ?? null,
          elapsedSeconds: parsed.elapsed_seconds ?? 0,
          totalPausedSeconds: parsed.total_paused_seconds ?? 0,
          pauseStartEpoch: parsed.pause_start ?? null,
          updatedAt: latestState.updated_at,
        };
      }
    } catch {
      // ignore malformed json
    }
  }

  const recentSessions: StudySessionView[] = sessions.slice(0, 500).map((s) => ({
    id: s.id,
    goalId: s.goal_id,
    goalName: goalNameMap.get(s.goal_id) || s.goal_id,
    subjectName: subjectNameMap.get(s.subject_id) || s.subject_id,
    unitName: s.unit_id ? unitNameMap.get(s.unit_id) || s.unit_id : null,
    date: s.date,
    startTime: s.start_time,
    endTime: s.end_time,
    startHour: Math.min(23, Math.max(0, Number(s.start_hour) || 0)),
    durationSeconds: Number(s.duration_seconds) || 0,
    source: s.source ?? null,
    activityType: s.activity_type ?? null,
    notes: s.notes ?? null,
  }));

  // Historic series for /study-tracker charts
  const dailyMap = new Map<string, { totalSeconds: number; sessionsCount: number }>();
  const hourlyToday = Array.from({ length: 24 }, () => 0);
  const hourlyAllTime = Array.from({ length: 24 }, () => 0);
  const activityMap = new Map<string, { seconds: number; count: number }>();

  for (const s of sessions) {
    const dur = Number(s.duration_seconds) || 0;
    const dEntry = dailyMap.get(s.date) || { totalSeconds: 0, sessionsCount: 0 };
    dEntry.totalSeconds += dur;
    dEntry.sessionsCount += 1;
    dailyMap.set(s.date, dEntry);

    const hr = Math.min(23, Math.max(0, Number(s.start_hour) || 0));
    hourlyAllTime[hr] += dur;
    if (s.date === todayStr) {
      hourlyToday[hr] += dur;
    }

    const actKey = (s.activity_type || "reading").toLowerCase();
    const actEntry = activityMap.get(actKey) || { seconds: 0, count: 0 };
    actEntry.seconds += dur;
    actEntry.count += 1;
    activityMap.set(actKey, actEntry);
  }

  const dailyHistory: DailyStudyPoint[] = Array.from(dailyMap.entries())
    .map(([date, info]) => ({
      date,
      totalSeconds: info.totalSeconds,
      sessionsCount: info.sessionsCount,
    }))
    .sort((a, b) => a.date.localeCompare(b.date));

  const activityBreakdown: ActivityBreakdownItem[] = Array.from(
    activityMap.entries()
  )
    .map(([type, info]) => ({
      type,
      seconds: info.seconds,
      count: info.count,
    }))
    .sort((a, b) => b.seconds - a.seconds);

  return {
    activeTimer,
    deviceTelemetry,
    totalSeconds,
    todaySeconds,
    weekSeconds,
    totalSessions: sessions.length,
    completedUnits: totalCompletedUnits,
    totalUnits: units.length,
    lastSyncedAt: latestLog?.synced_at ?? null,
    goals: goalViews,
    recentSessions,
    dailyHistory,
    hourlyToday,
    hourlyAllTime,
    activityBreakdown,
  };
}

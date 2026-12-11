import crypto from "node:crypto";
import { z } from "zod";
import type { DbClient } from "@/lib/db";

export const MAX_BACKUPS_PER_DEVICE = 10;

export const unitSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  completed: z.boolean().default(false),
});

export const subjectSchema = z.object({
  id: z.string().min(1),
  goal_id: z.string().min(1),
  name: z.string().min(1),
  units: z.array(unitSchema).default([]),
});

export const goalSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  status: z.string().default("active"),
  created_at: z.number().int().nullable().optional(),
  ended_at: z.number().int().nullable().optional(),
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
});

export const activeTimerSchema = z.object({
  running: z.boolean(),
  paused: z.boolean().default(false),
  goal_id: z.string().nullable().optional(),
  subject_id: z.string().nullable().optional(),
  unit_id: z.string().nullable().optional(),
  start_time: z.number().int().nullable().optional(),
  elapsed_seconds: z.number().int().min(0).default(0),
});

export const timerPayloadSchema = z.object({
  device_id: z.string().min(1),
  active_goal_id: z.string().nullable().optional(),
  active_timer: activeTimerSchema.nullable(),
});

export const snapshotSchema = z.object({
  schema_version: z.number().int().default(1),
  device_id: z.string().min(1),
  exported_at: z.string().optional(),
  active_goal_id: z.string().nullable().optional(),
  confirm_empty_wipe: z.boolean().optional(),
  goals: z.array(goalSchema).default([]),
  subjects: z.array(subjectSchema).default([]),
  sessions: z.array(sessionSchema).default([]),
  active_timer: activeTimerSchema.nullable().optional(),
});

export type ActiveTimerPayload = z.infer<typeof activeTimerSchema>;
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

  await db.run(
    `INSERT INTO study_active_state (user_id, device_id, active_goal_id, timer_json, updated_at)
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (user_id, device_id) DO UPDATE SET
       active_goal_id = EXCLUDED.active_goal_id,
       timer_json = EXCLUDED.timer_json,
       updated_at = EXCLUDED.updated_at`,
    [userId, payload.device_id, activeGoalId, timerJson, now]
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
        `INSERT INTO study_goals (user_id, id, device_id, name, status, created_at_epoch, ended_at_epoch, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         ON CONFLICT (user_id, id) DO UPDATE SET
           device_id = EXCLUDED.device_id,
           name = EXCLUDED.name,
           status = EXCLUDED.status,
           created_at_epoch = EXCLUDED.created_at_epoch,
           ended_at_epoch = EXCLUDED.ended_at_epoch,
           updated_at = EXCLUDED.updated_at`,
        [
          userId,
          g.id,
          deviceId,
          g.name,
          g.status,
          g.created_at ?? null,
          g.ended_at ?? null,
          now,
        ]
      );
    }

    // 2. Upsert Subjects
    for (const s of payload.subjects) {
      await tx.run(
        `INSERT INTO study_subjects (user_id, id, device_id, goal_id, name, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (user_id, id) DO UPDATE SET
           device_id = EXCLUDED.device_id,
           goal_id = EXCLUDED.goal_id,
           name = EXCLUDED.name,
           updated_at = EXCLUDED.updated_at`,
        [userId, s.id, deviceId, s.goal_id, s.name, now]
      );
    }

    // 3. Upsert Units
    for (const u of allUnits) {
      await tx.run(
        `INSERT INTO study_units (user_id, id, device_id, subject_id, name, completed, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         ON CONFLICT (user_id, id) DO UPDATE SET
           device_id = EXCLUDED.device_id,
           subject_id = EXCLUDED.subject_id,
           name = EXCLUDED.name,
           completed = EXCLUDED.completed,
           updated_at = EXCLUDED.updated_at`,
        [userId, u.id, deviceId, u.subjectId, u.name, u.completed ? 1 : 0, now]
      );
    }

    // 4. Upsert Sessions
    for (const sess of payload.sessions) {
      await tx.run(
        `INSERT INTO study_sessions (user_id, id, device_id, goal_id, subject_id, unit_id, date, start_time, end_time, start_hour, duration_seconds, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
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

    // 6. Update study_active_state
    const activeGoalId =
      payload.active_goal_id ?? payload.active_timer?.goal_id ?? null;
    const timerJson = payload.active_timer
      ? JSON.stringify(payload.active_timer)
      : null;
    await tx.run(
      `INSERT INTO study_active_state (user_id, device_id, active_goal_id, timer_json, updated_at)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (user_id, device_id) DO UPDATE SET
         active_goal_id = EXCLUDED.active_goal_id,
         timer_json = EXCLUDED.timer_json,
         updated_at = EXCLUDED.updated_at`,
      [userId, deviceId, activeGoalId, timerJson, now]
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
  studySeconds: number;
}

export interface StudySubjectView {
  id: string;
  goalId: string;
  name: string;
  studySeconds: number;
  completedUnits: number;
  totalUnits: number;
  units: StudyUnitView[];
}

export interface StudyGoalView {
  id: string;
  name: string;
  status: string;
  studySeconds: number;
  completedUnits: number;
  totalUnits: number;
  subjects: StudySubjectView[];
}

export interface StudySessionView {
  id: string;
  goalName: string;
  subjectName: string;
  unitName: string | null;
  date: string;
  startTime: string;
  endTime: string;
  durationSeconds: number;
}

export interface ActiveBannerState {
  running: boolean;
  paused: boolean;
  goalName: string | null;
  subjectName: string | null;
  unitName: string | null;
  startTimeEpoch: number | null;
  elapsedSeconds: number;
  updatedAt: string;
}

export interface StudyDashboardData {
  activeTimer: ActiveBannerState | null;
  totalSeconds: number;
  todaySeconds: number;
  weekSeconds: number;
  totalSessions: number;
  completedUnits: number;
  totalUnits: number;
  lastSyncedAt: string | null;
  goals: StudyGoalView[];
  recentSessions: StudySessionView[];
}

export async function getUserStudyDashboardData(
  db: DbClient,
  userId: string
): Promise<StudyDashboardData> {
  const [goals, subjects, units, sessions, activeStates, latestLog] =
    await Promise.all([
      db.query<{ id: string; name: string; status: string }>(
        `SELECT id, name, status FROM study_goals WHERE user_id = $1 ORDER BY name ASC`,
        [userId]
      ),
      db.query<{ id: string; goal_id: string; name: string }>(
        `SELECT id, goal_id, name FROM study_subjects WHERE user_id = $1 ORDER BY name ASC`,
        [userId]
      ),
      db.query<{
        id: string;
        subject_id: string;
        name: string;
        completed: number;
      }>(
        `SELECT id, subject_id, name, completed FROM study_units WHERE user_id = $1 ORDER BY name ASC`,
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
        duration_seconds: number;
      }>(
        `SELECT id, goal_id, subject_id, unit_id, date, start_time, end_time, duration_seconds
         FROM study_sessions WHERE user_id = $1 ORDER BY date DESC, start_time DESC`,
        [userId]
      ),
      db.query<{
        device_id: string;
        active_goal_id: string | null;
        timer_json: string | null;
        updated_at: string;
      }>(
        `SELECT device_id, active_goal_id, timer_json, updated_at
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
  const subjectSeconds = new Map<string, number>();
  const goalSeconds = new Map<string, number>();

  for (const s of sessions) {
    const dur = Number(s.duration_seconds) || 0;
    totalSeconds += dur;
    if (s.date === todayStr) todaySeconds += dur;
    if (s.date >= weekAgo) weekSeconds += dur;

    goalSeconds.set(s.goal_id, (goalSeconds.get(s.goal_id) || 0) + dur);
    subjectSeconds.set(
      s.subject_id,
      (subjectSeconds.get(s.subject_id) || 0) + dur
    );
    if (s.unit_id) {
      unitSeconds.set(s.unit_id, (unitSeconds.get(s.unit_id) || 0) + dur);
    }
  }

  // Build Goal -> Subject -> Unit hierarchy
  const unitsBySubject = new Map<string, StudyUnitView[]>();
  let totalCompletedUnits = 0;
  for (const u of units) {
    const completed = Boolean(u.completed);
    if (completed) totalCompletedUnits += 1;
    const list = unitsBySubject.get(u.subject_id) || [];
    list.push({
      id: u.id,
      name: u.name,
      completed,
      studySeconds: unitSeconds.get(u.id) || 0,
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
      studySeconds: subjectSeconds.get(s.id) || 0,
      completedUnits: sUnits.filter((u) => u.completed).length,
      totalUnits: sUnits.length,
      units: sUnits,
    });
    subjectsByGoal.set(s.goal_id, list);
  }

  const goalViews: StudyGoalView[] = goals.map((g) => {
    const gSubjects = subjectsByGoal.get(g.id) || [];
    return {
      id: g.id,
      name: g.name,
      status: g.status,
      studySeconds: goalSeconds.get(g.id) || 0,
      completedUnits: gSubjects.reduce((sum, s) => sum + s.completedUnits, 0),
      totalUnits: gSubjects.reduce((sum, s) => sum + s.totalUnits, 0),
      subjects: gSubjects,
    };
  });

  // Active timer resolution
  let activeTimer: ActiveBannerState | null = null;
  for (const state of activeStates) {
    if (!state.timer_json) continue;
    try {
      const parsed = JSON.parse(state.timer_json) as ActiveTimerPayload;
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
          updatedAt: state.updated_at,
        };
        break;
      }
    } catch {
      // ignore malformed json
    }
  }

  const recentSessions: StudySessionView[] = sessions.slice(0, 15).map((s) => ({
    id: s.id,
    goalName: goalNameMap.get(s.goal_id) || s.goal_id,
    subjectName: subjectNameMap.get(s.subject_id) || s.subject_id,
    unitName: s.unit_id ? unitNameMap.get(s.unit_id) || s.unit_id : null,
    date: s.date,
    startTime: s.start_time,
    endTime: s.end_time,
    durationSeconds: Number(s.duration_seconds) || 0,
  }));

  return {
    activeTimer,
    totalSeconds,
    todaySeconds,
    weekSeconds,
    totalSessions: sessions.length,
    completedUnits: totalCompletedUnits,
    totalUnits: units.length,
    lastSyncedAt: latestLog?.synced_at ?? null,
    goals: goalViews,
    recentSessions,
  };
}

import * as SQLite from "expo-sqlite";
import { apiFetch } from "./api";
import type { QuizQuestion, TreeNode } from "./types";

export interface OfflineCachedNote {
  repoSlug: string;
  path: string;
  title: string;
  html: string;
  headingsJson: string;
  frontmatterJson: string;
  readingMinutes: number;
  updatedAt: string;
}

export interface QueuedActionItem {
  id: number;
  actionType: "quiz_submit" | "error_review" | "note_progress";
  payloadJson: string;
  createdAt: string;
}

let dbPromise: Promise<SQLite.SQLiteDatabase> | null = null;

async function getOfflineDb(): Promise<SQLite.SQLiteDatabase> {
  if (!dbPromise) {
    dbPromise = (async () => {
      const db = await SQLite.openDatabaseAsync("pipfolio_offline_v1.db");
      await db.execAsync(`
        CREATE TABLE IF NOT EXISTS offline_notes (
          repo_slug TEXT NOT NULL,
          path TEXT NOT NULL,
          title TEXT NOT NULL,
          html TEXT NOT NULL,
          headings_json TEXT NOT NULL,
          frontmatter_json TEXT NOT NULL,
          reading_minutes INTEGER NOT NULL DEFAULT 1,
          updated_at TEXT NOT NULL,
          PRIMARY KEY (repo_slug, path)
        );
        CREATE TABLE IF NOT EXISTS offline_quizzes (
          pool_key TEXT PRIMARY KEY,
          questions_json TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS sync_queue (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          action_type TEXT NOT NULL,
          payload_json TEXT NOT NULL,
          created_at TEXT NOT NULL
        );
      `);
      return db;
    })();
  }
  return dbPromise;
}

export async function cacheFolderBundleOffline(bundle: {
  repoSlug: string;
  notes: Array<{
    path: string;
    title: string;
    html: string;
    headings: Array<{ id: string; text: string; level: number }>;
    frontmatter: Record<string, unknown>;
    readingMinutes: number;
  }>;
  quizzes?: Record<string, QuizQuestion[]>;
}) {
  const db = await getOfflineDb();
  const now = new Date().toISOString();

  await db.withTransactionAsync(async () => {
    for (const note of bundle.notes) {
      await db.runAsync(
        `INSERT OR REPLACE INTO offline_notes
         (repo_slug, path, title, html, headings_json, frontmatter_json, reading_minutes, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          bundle.repoSlug,
          note.path,
          note.title,
          note.html,
          JSON.stringify(note.headings || []),
          JSON.stringify(note.frontmatter || {}),
          note.readingMinutes || 1,
          now,
        ]
      );
    }
    if (bundle.quizzes) {
      for (const [poolKey, qs] of Object.entries(bundle.quizzes)) {
        await db.runAsync(
          `INSERT OR REPLACE INTO offline_quizzes (pool_key, questions_json, updated_at)
           VALUES (?, ?, ?)`,
          [poolKey, JSON.stringify(qs), now]
        );
      }
    }
  });
}

export async function getOfflineNote(
  repoSlug: string,
  notePath: string
): Promise<OfflineCachedNote | null> {
  const db = await getOfflineDb();
  const row = await db.getFirstAsync<{
    repo_slug: string;
    path: string;
    title: string;
    html: string;
    headings_json: string;
    frontmatter_json: string;
    reading_minutes: number;
    updated_at: string;
  }>(
    `SELECT * FROM offline_notes WHERE repo_slug = ? AND path = ? LIMIT 1`,
    [repoSlug, notePath]
  );
  if (!row) return null;
  return {
    repoSlug: row.repo_slug,
    path: row.path,
    title: row.title,
    html: row.html,
    headingsJson: row.headings_json,
    frontmatterJson: row.frontmatter_json,
    readingMinutes: row.reading_minutes,
    updatedAt: row.updated_at,
  };
}

export async function getCachedPathSet(repoSlug: string): Promise<Set<string>> {
  const db = await getOfflineDb();
  const rows = await db.getAllAsync<{ path: string }>(
    `SELECT path FROM offline_notes WHERE repo_slug = ?`,
    [repoSlug]
  );
  return new Set(rows.map((r) => r.path));
}

export function computeFolderCacheStatus(
  node: TreeNode,
  cachedSet: Set<string>
): "downloaded" | "partial" | "none" {
  const files: string[] = [];
  const walk = (n: TreeNode) => {
    if (n.nodeType === "FILE") files.push(n.path);
    else for (const c of n.children || []) walk(c);
  };
  walk(node);
  if (files.length === 0) return "none";
  let hits = 0;
  for (const f of files) {
    if (cachedSet.has(f)) hits += 1;
  }
  if (hits === 0) return "none";
  if (hits === files.length) return "downloaded";
  return "partial";
}

export async function removeFolderOffline(repoSlug: string, folderPath: string) {
  const db = await getOfflineDb();
  if (!folderPath) {
    await db.runAsync(`DELETE FROM offline_notes WHERE repo_slug = ?`, [repoSlug]);
    return;
  }
  await db.runAsync(
    `DELETE FROM offline_notes WHERE repo_slug = ? AND (path = ? OR path LIKE ?)`,
    [repoSlug, folderPath, `${folderPath}/%`]
  );
}

export async function clearAllOfflineCache() {
  const db = await getOfflineDb();
  await db.execAsync(`DELETE FROM offline_notes; DELETE FROM offline_quizzes;`);
}

export async function getOfflineStats(): Promise<{
  notesCount: number;
  quizPoolsCount: number;
  queuedCount: number;
}> {
  const db = await getOfflineDb();
  const [nRow, qRow, sRow] = await Promise.all([
    db.getFirstAsync<{ cnt: number }>(`SELECT COUNT(*) AS cnt FROM offline_notes`),
    db.getFirstAsync<{ cnt: number }>(`SELECT COUNT(*) AS cnt FROM offline_quizzes`),
    db.getFirstAsync<{ cnt: number }>(`SELECT COUNT(*) AS cnt FROM sync_queue`),
  ]);
  return {
    notesCount: nRow?.cnt || 0,
    quizPoolsCount: qRow?.cnt || 0,
    queuedCount: sRow?.cnt || 0,
  };
}

export async function enqueueOfflineSync(
  actionType: QueuedActionItem["actionType"],
  payload: unknown
) {
  const db = await getOfflineDb();
  await db.runAsync(
    `INSERT INTO sync_queue (action_type, payload_json, created_at) VALUES (?, ?, ?)`,
    [actionType, JSON.stringify(payload), new Date().toISOString()]
  );
}

export async function flushOfflineSyncQueue(): Promise<{
  syncedCount: number;
  remainingCount: number;
}> {
  const db = await getOfflineDb();
  const rows = await db.getAllAsync<{
    id: number;
    action_type: QueuedActionItem["actionType"];
    payload_json: string;
  }>(`SELECT id, action_type, payload_json FROM sync_queue ORDER BY id ASC`);

  let syncedCount = 0;
  for (const row of rows) {
    try {
      const payload = JSON.parse(row.payload_json);
      if (row.action_type === "quiz_submit") {
        await apiFetch("/api/quizzes/submit", {
          method: "POST",
          body: JSON.stringify(payload),
        });
      } else if (row.action_type === "error_review") {
        await apiFetch("/api/error-notebook/review", {
          method: "POST",
          body: JSON.stringify(payload),
        });
      } else if (row.action_type === "note_progress") {
        await apiFetch("/api/me/progress", {
          method: "POST",
          body: JSON.stringify(payload),
        });
      }
      await db.runAsync(`DELETE FROM sync_queue WHERE id = ?`, [row.id]);
      syncedCount += 1;
    } catch {
      // Stop on network failure and preserve remaining order
      break;
    }
  }

  const rem = await db.getFirstAsync<{ cnt: number }>(
    `SELECT COUNT(*) AS cnt FROM sync_queue`
  );
  return { syncedCount, remainingCount: rem?.cnt || 0 };
}

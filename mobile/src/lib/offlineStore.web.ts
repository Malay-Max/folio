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

const memNotes = new Map<string, OfflineCachedNote>();
const memQuizzes = new Map<string, string>();
let memQueue: QueuedActionItem[] = [];
let nextQueueId = 1;

function noteKey(repoSlug: string, path: string) {
  return `${repoSlug}::${path}`;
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
  const now = new Date().toISOString();
  for (const note of bundle.notes) {
    memNotes.set(noteKey(bundle.repoSlug, note.path), {
      repoSlug: bundle.repoSlug,
      path: note.path,
      title: note.title,
      html: note.html,
      headingsJson: JSON.stringify(note.headings || []),
      frontmatterJson: JSON.stringify(note.frontmatter || {}),
      readingMinutes: note.readingMinutes || 1,
      updatedAt: now,
    });
  }
  if (bundle.quizzes) {
    for (const [poolKey, qs] of Object.entries(bundle.quizzes)) {
      memQuizzes.set(poolKey, JSON.stringify(qs));
    }
  }
}

export async function getOfflineNote(
  repoSlug: string,
  path: string
): Promise<{
  title: string;
  html: string;
  headings: Array<{ id: string; text: string; level: number }>;
  frontmatter: Record<string, unknown>;
  readingMinutes: number;
} | null> {
  const row = memNotes.get(noteKey(repoSlug, path));
  if (!row) return null;
  return {
    title: row.title,
    html: row.html,
    headings: JSON.parse(row.headingsJson || "[]"),
    frontmatter: JSON.parse(row.frontmatterJson || "{}"),
    readingMinutes: row.readingMinutes || 1,
  };
}

export async function getCachedPathSet(repoSlug: string): Promise<Set<string>> {
  const out = new Set<string>();
  for (const n of memNotes.values()) {
    if (n.repoSlug === repoSlug) out.add(n.path);
  }
  return out;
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
  for (const [k, v] of memNotes.entries()) {
    if (v.repoSlug !== repoSlug) continue;
    if (!folderPath || v.path === folderPath || v.path.startsWith(`${folderPath}/`)) {
      memNotes.delete(k);
    }
  }
}

export async function clearAllOfflineCache() {
  memNotes.clear();
  memQuizzes.clear();
}

export async function getOfflineStats(): Promise<{
  notesCount: number;
  quizPoolsCount: number;
  queuedCount: number;
}> {
  return {
    notesCount: memNotes.size,
    quizPoolsCount: memQuizzes.size,
    queuedCount: memQueue.length,
  };
}

export async function enqueueOfflineSync(
  actionType: "quiz_submit" | "error_review" | "note_progress",
  payload: unknown
) {
  memQueue.push({
    id: nextQueueId++,
    actionType,
    payloadJson: JSON.stringify(payload),
    createdAt: new Date().toISOString(),
  });
}

export async function flushOfflineSyncQueue(): Promise<{
  syncedCount: number;
  remainingCount: number;
}> {
  let syncedCount = 0;
  const remaining: QueuedActionItem[] = [];
  for (const item of memQueue) {
    try {
      const payload = JSON.parse(item.payloadJson);
      if (item.actionType === "quiz_submit") {
        await apiFetch("/api/quizzes/submit", { method: "POST", body: JSON.stringify(payload) });
      } else if (item.actionType === "error_review") {
        await apiFetch("/api/error-notebook/review", {
          method: "POST",
          body: JSON.stringify(payload),
        });
      } else if (item.actionType === "note_progress") {
        await apiFetch("/api/me/progress", { method: "POST", body: JSON.stringify(payload) });
      }
      syncedCount += 1;
    } catch {
      remaining.push(item);
    }
  }
  memQueue = remaining;
  return { syncedCount, remainingCount: memQueue.length };
}

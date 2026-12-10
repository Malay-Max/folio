import { buildPrunedTree, type PrincipalContext } from "@/lib/acl/engine";
import { computeNextSm2State } from "@/lib/quiz/sm2";
import type { ErrorNotebookEntryView } from "@/lib/db/practice-queries";
import type { RepoNodeRecord, TreeNode } from "@/lib/types";
import type { OfflineNoteSummary } from "./folder-state";

export interface OfflineNoteRecord {
  key: string; // `${repoSlug}::${path}`
  repoSlug: string;
  repoName: string;
  path: string;
  folderPath: string;
  contentSha: string;
  extension: string;
  title: string;
  html: string;
  headings: Array<{ level: number; text: string; id: string }>;
  frontmatter: Record<string, unknown>;
  readingMinutes: number;
  equationCount: number;
  diagramCount: number;
  lastCommitAt: string | null;
  quizSubUnitIds: string[];
  quizUnitIds: string[];
  assetUrls: string[];
  prevNote: { path: string; name: string } | null;
  nextNote: { path: string; name: string } | null;
  downloadedAt: string;
}

export interface OfflineQuizQuestion {
  id: string;
  unit_id: string;
  unit_title: string;
  sub_unit_id: string;
  sub_unit_title: string;
  stem: string;
  options: Array<{ key: string; text: string }>;
  correct_option_key: string;
  explanation?: string | null;
}

export interface OfflineQuizTopicRecord {
  topicId: string;
  unitId: string;
  topicTitle: string;
  unitTitle: string;
  questions: OfflineQuizQuestion[];
}

export interface OfflineSyncQueueItem {
  id?: number;
  type: "QUIZ_SUBMIT" | "PROGRESS_UPDATE" | "ERROR_REVIEW";
  url: string;
  method: "POST";
  body: Record<string, unknown>;
  label: string;
  createdAt: string;
}

const DB_NAME = "folio-offline-db";
const DB_VERSION = 1;
const STORE_NOTES = "notes";
const STORE_QUIZZES = "quizzes";
const STORE_ERROR_NOTEBOOK = "error_notebook";
const STORE_QUEUE = "sync_queue";

function isBrowserIdbAvailable(): boolean {
  return typeof window !== "undefined" && typeof window.indexedDB !== "undefined";
}

function openOfflineDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (!isBrowserIdbAvailable()) {
      reject(new Error("IndexedDB not available"));
      return;
    }
    const req = window.indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NOTES)) {
        const store = db.createObjectStore(STORE_NOTES, { keyPath: "key" });
        store.createIndex("by_repo", "repoSlug", { unique: false });
      }
      if (!db.objectStoreNames.contains(STORE_QUIZZES)) {
        const store = db.createObjectStore(STORE_QUIZZES, { keyPath: "topicId" });
        store.createIndex("by_unit", "unitId", { unique: false });
      }
      if (!db.objectStoreNames.contains(STORE_ERROR_NOTEBOOK)) {
        db.createObjectStore(STORE_ERROR_NOTEBOOK, { keyPath: "questionId" });
      }
      if (!db.objectStoreNames.contains(STORE_QUEUE)) {
        db.createObjectStore(STORE_QUEUE, { keyPath: "id", autoIncrement: true });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error("Failed to open IndexedDB"));
  });
}

function emitOfflineEvent(name: "folio:offline-updated" | "folio:queue-updated") {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(name));
  }
}

async function warmServiceWorkerCache(urls: string[]): Promise<void> {
  if (typeof window === "undefined" || urls.length === 0) return;
  try {
    if ("caches" in window) {
      const cache = await caches.open("folio-offline-v3");
      await Promise.all(
        urls.map(async (u) => {
          try {
            const res = await fetch(u, { credentials: "same-origin" });
            if (res.ok) {
              await cache.put(u, res.clone());
            }
          } catch {
            // ignore individual asset warm failure
          }
        })
      );
    }
    if ("serviceWorker" in navigator && navigator.serviceWorker.controller) {
      navigator.serviceWorker.controller.postMessage({
        type: "CACHE_URLS",
        urls,
      });
    }
  } catch {
    // ignore cache warm errors
  }
}

async function prewarmMermaidForNotes(notes: OfflineNoteRecord[]): Promise<void> {
  if (typeof window === "undefined" || notes.length === 0) return;
  const diagramSources = new Map<string, string>();
  const regex = /data-mermaid-b64="([^"]+)"/g;

  for (const note of notes) {
    if (!note.html || !note.html.includes("data-mermaid-b64=")) continue;
    let m: RegExpExecArray | null;
    while ((m = regex.exec(note.html)) !== null) {
      try {
        const binary = atob(m[1]);
        const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
        const source = new TextDecoder().decode(bytes).trim();
        if (!source) continue;
        const firstWord = source.split(/[\s\n{(]/)[0]?.toLowerCase() || "default";
        if (!diagramSources.has(firstWord)) {
          diagramSources.set(firstWord, source);
        }
      } catch {
        // ignore decode errors
      }
    }
  }

  if (diagramSources.size === 0) return;

  try {
    const mod = await import("mermaid");
    const mermaid = mod.default;
    mermaid.initialize({ startOnLoad: false, securityLevel: "strict" });
    let idx = 0;
    for (const source of diagramSources.values()) {
      try {
        await mermaid.render(`folio-prewarm-mermaid-${Date.now()}-${idx++}`, source);
      } catch {
        // ignore invalid diagram syntax during prewarm
      }
    }

    // Ensure newly fetched dynamic mermaid chunks are explicitly cached in SW
    const loadedStaticUrls: string[] = [];
    document.querySelectorAll("script[src^='/_next/static/'], link[href^='/_next/static/']").forEach((el) => {
      const src = el.getAttribute("src") || el.getAttribute("href");
      if (src) loadedStaticUrls.push(src);
    });
    if (loadedStaticUrls.length > 0) {
      void warmServiceWorkerCache(Array.from(new Set(loadedStaticUrls)));
    }
  } catch {
    // ignore prewarm errors
  }
}

export async function downloadFolderBundle(
  repoSlug: string,
  folderPath: string
): Promise<{ notesCount: number; topicsCount: number; questionsCount: number }> {
  const res = await fetch("/api/offline/folder-bundle", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ repoSlug, folderPath }),
  });
  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(data.error || `Failed to download folder (${res.status})`);
  }

  const bundle = (await res.json()) as {
    repoSlug: string;
    folderPath: string;
    notes: OfflineNoteRecord[];
    topics: OfflineQuizTopicRecord[];
    assetUrls: string[];
    noteRouteUrls: string[];
  };

  const db = await openOfflineDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction([STORE_NOTES, STORE_QUIZZES], "readwrite");
    const notesStore = tx.objectStore(STORE_NOTES);
    const quizzesStore = tx.objectStore(STORE_QUIZZES);

    for (const note of bundle.notes || []) {
      notesStore.put(note);
    }
    for (const topic of bundle.topics || []) {
      quizzesStore.put(topic);
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error("Failed writing offline bundle"));
  });

  // Warm raw assets (images/maps/PDFs), app shell routes, & mermaid chunks into Cache Storage
  const cacheTargets = [
    ...(bundle.assetUrls || []),
    ...(bundle.noteRouteUrls || []),
    "/",
    "/practice",
    "/error-notebook",
    "/settings",
    "/offline",
  ];
  void warmServiceWorkerCache(Array.from(new Set(cacheTargets)));
  void prewarmMermaidForNotes(bundle.notes || []);

  emitOfflineEvent("folio:offline-updated");

  const questionsCount = (bundle.topics || []).reduce(
    (sum, t) => sum + (t.questions?.length || 0),
    0
  );
  return {
    notesCount: (bundle.notes || []).length,
    topicsCount: (bundle.topics || []).length,
    questionsCount,
  };
}

export async function removeFolderOfflineCache(
  repoSlug: string,
  folderPath: string
): Promise<number> {
  if (!isBrowserIdbAvailable()) return 0;
  const db = await openOfflineDb();
  const prefix = folderPath ? `${folderPath}/` : "";
  const removed = await new Promise<number>((resolve, reject) => {
    const tx = db.transaction(STORE_NOTES, "readwrite");
    const store = tx.objectStore(STORE_NOTES);
    const req = store.openCursor();
    let count = 0;
    req.onsuccess = () => {
      const cursor = req.result;
      if (!cursor) return;
      const val = cursor.value as OfflineNoteRecord;
      if (
        val.repoSlug === repoSlug &&
        (!folderPath || val.path === folderPath || val.path.startsWith(prefix))
      ) {
        cursor.delete();
        count += 1;
      }
      cursor.continue();
    };
    tx.oncomplete = () => resolve(count);
    tx.onerror = () => reject(tx.error);
  });
  emitOfflineEvent("folio:offline-updated");
  return removed;
}

export async function getAllOfflineNotes(repoSlug?: string): Promise<OfflineNoteRecord[]> {
  if (!isBrowserIdbAvailable()) return [];
  const db = await openOfflineDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NOTES, "readonly");
    const store = tx.objectStore(STORE_NOTES);
    const req = store.getAll();
    req.onsuccess = () => {
      const all = (req.result || []) as OfflineNoteRecord[];
      resolve(repoSlug ? all.filter((n) => n.repoSlug === repoSlug) : all);
    };
    req.onerror = () => reject(req.error);
  });
}

export async function getOfflineNotesMapForRepo(
  repoSlug: string
): Promise<Record<string, OfflineNoteSummary>> {
  const notes = await getAllOfflineNotes(repoSlug);
  const map: Record<string, OfflineNoteSummary> = {};
  for (const n of notes) {
    map[n.path] = {
      path: n.path,
      contentSha: n.contentSha,
      downloadedAt: n.downloadedAt,
    };
  }
  return map;
}

export async function getOfflineNoteByPath(
  repoSlug: string,
  notePath: string
): Promise<OfflineNoteRecord | null> {
  if (!isBrowserIdbAvailable()) return null;
  const db = await openOfflineDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NOTES, "readonly");
    const req = tx.objectStore(STORE_NOTES).get(`${repoSlug}::${notePath}`);
    req.onsuccess = () => resolve((req.result as OfflineNoteRecord) || null);
    req.onerror = () => reject(req.error);
  });
}

export async function saveOfflineQuizTopics(topics: OfflineQuizTopicRecord[]): Promise<void> {
  if (!isBrowserIdbAvailable() || topics.length === 0) return;
  const db = await openOfflineDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_QUIZZES, "readwrite");
    const store = tx.objectStore(STORE_QUIZZES);
    for (const t of topics) {
      store.put(t);
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function cacheFetchedQuestionsIntoOfflineStore(
  questions: OfflineQuizQuestion[]
): Promise<void> {
  if (!isBrowserIdbAvailable() || questions.length === 0) return;
  const byTopic = new Map<string, OfflineQuizTopicRecord>();
  for (const q of questions) {
    let topic = byTopic.get(q.sub_unit_id);
    if (!topic) {
      topic = {
        topicId: q.sub_unit_id,
        unitId: q.unit_id,
        topicTitle: q.sub_unit_title,
        unitTitle: q.unit_title,
        questions: [],
      };
      byTopic.set(q.sub_unit_id, topic);
    }
    topic.questions.push(q);
  }
  await saveOfflineQuizTopics(Array.from(byTopic.values()));
}

export async function getAllOfflineQuizzes(): Promise<OfflineQuizTopicRecord[]> {
  if (!isBrowserIdbAvailable()) return [];
  const db = await openOfflineDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_QUIZZES, "readonly");
    const req = tx.objectStore(STORE_QUIZZES).getAll();
    req.onsuccess = () => resolve((req.result || []) as OfflineQuizTopicRecord[]);
    req.onerror = () => reject(req.error);
  });
}

function shuffleArr<T>(items: T[]): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export async function getOfflineQuestions(params: {
  subUnitIds: string[];
  unitIds: string[];
  limit?: number;
  shuffle: boolean;
}) {
  const topics = await getAllOfflineQuizzes();
  const subSet = new Set(params.subUnitIds);
  const unitSet = new Set(params.unitIds);
  const seenQ = new Set<string>();
  const matched: OfflineQuizQuestion[] = [];

  for (const t of topics) {
    if (subSet.has(t.topicId) || unitSet.has(t.unitId)) {
      for (const q of t.questions || []) {
        if (!seenQ.has(q.id)) {
          seenQ.add(q.id);
          matched.push(q);
        }
      }
    }
  }

  const ordered = params.shuffle ? shuffleArr(matched) : matched;
  const sliced =
    params.limit && params.limit > 0 ? ordered.slice(0, params.limit) : ordered;

  return {
    generated_at: new Date().toISOString(),
    total_available: matched.length,
    returned_count: sliced.length,
    questions: sliced,
  };
}

export async function buildOfflineQuizNotesTrees() {
  const [notes, quizzes] = await Promise.all([
    getAllOfflineNotes(),
    getAllOfflineQuizzes(),
  ]);

  const countByTopic = new Map<string, number>();
  const topicsByUnit = new Map<string, Set<string>>();
  for (const t of quizzes) {
    countByTopic.set(t.topicId, (t.questions || []).length);
    const set = topicsByUnit.get(t.unitId) ?? new Set<string>();
    set.add(t.topicId);
    topicsByUnit.set(t.unitId, set);
  }

  const byRepo = new Map<
    string,
    { slug: string; name: string; nodes: RepoNodeRecord[]; meta: Record<string, { path: string; title: string; questionCount: number; subUnitIds: string[]; unitIds: string[] }> }
  >();

  for (const n of notes) {
    const uniqueTopics = new Set<string>(n.quizSubUnitIds || []);
    for (const uid of n.quizUnitIds || []) {
      for (const tid of topicsByUnit.get(uid) ?? []) {
        uniqueTopics.add(tid);
      }
    }
    let qCount = 0;
    for (const tid of uniqueTopics) {
      qCount += countByTopic.get(tid) ?? 0;
    }
    if (qCount === 0) continue;

    let bucket = byRepo.get(n.repoSlug);
    if (!bucket) {
      bucket = { slug: n.repoSlug, name: n.repoName || n.repoSlug, nodes: [], meta: {} };
      byRepo.set(n.repoSlug, bucket);
    }

    bucket.nodes.push({
      id: n.key,
      repositoryId: n.repoSlug,
      path: n.path,
      parentPath: n.folderPath,
      name: n.path.split("/").pop() || n.path,
      nodeType: "FILE",
      extension: n.extension,
      contentSha: n.contentSha,
      title: n.title,
      frontmatter: n.frontmatter,
      headings: n.headings,
      wordCount: 0,
      readingMinutes: n.readingMinutes,
      equationCount: n.equationCount,
      diagramCount: n.diagramCount,
      lastCommitAt: n.lastCommitAt,
      lastCommitAuthor: null,
    });
    bucket.meta[n.path] = {
      path: n.path,
      title: n.title,
      questionCount: qCount,
      subUnitIds: n.quizSubUnitIds || [],
      unitIds: n.quizUnitIds || [],
    };
  }

  // Client context: everything in IDB is already RBAC-authorized for this user
  const clientCtx: PrincipalContext = {
    userId: "offline",
    systemRole: "SUPER_ADMIN",
    groupIds: [],
    isAuthenticated: true,
  };

  const repos: Array<{
    id: string;
    slug: string;
    name: string;
    tree: TreeNode[];
    noteMetaMap: Record<string, { path: string; title: string; questionCount: number; subUnitIds: string[]; unitIds: string[] }>;
    totalNotes: number;
  }> = [];

  for (const bucket of byRepo.values()) {
    const tree = buildPrunedTree(bucket.nodes, clientCtx, []);
    repos.push({
      id: bucket.slug,
      slug: bucket.slug,
      name: bucket.name,
      tree,
      noteMetaMap: bucket.meta,
      totalNotes: bucket.nodes.length,
    });
  }

  return { repos };
}

export async function buildOfflinePracticeSession(params: {
  selections: Array<{ repoSlug: string; path: string }>;
  count?: number;
  shuffle?: boolean;
}) {
  const allNotes = await getAllOfflineNotes();
  const noteMap = new Map(allNotes.map((n) => [n.key, n]));

  const subUnitSet = new Set<string>();
  const unitSet = new Set<string>();
  const selectedNotes: Array<{ repoId: string; repoSlug: string; path: string; title: string }> = [];

  for (const sel of params.selections) {
    const note = noteMap.get(`${sel.repoSlug}::${sel.path}`);
    if (!note) continue;
    for (const id of note.quizSubUnitIds || []) subUnitSet.add(id);
    for (const id of note.quizUnitIds || []) unitSet.add(id);
    selectedNotes.push({
      repoId: note.repoSlug,
      repoSlug: note.repoSlug,
      path: note.path,
      title: note.title,
    });
  }

  const res = await getOfflineQuestions({
    subUnitIds: Array.from(subUnitSet),
    unitIds: Array.from(unitSet),
    limit: params.count,
    shuffle: params.shuffle ?? true,
  });

  return {
    totalAvailable: res.total_available,
    returnedCount: res.returned_count,
    selectedNotes,
    questions: res.questions,
  };
}

// Offline Error Notebook cache & optimistic review
export async function cacheErrorNotebookEntriesOffline(
  entries: ErrorNotebookEntryView[]
): Promise<void> {
  if (!isBrowserIdbAvailable()) return;
  const db = await openOfflineDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_ERROR_NOTEBOOK, "readwrite");
    const store = tx.objectStore(STORE_ERROR_NOTEBOOK);
    store.clear();
    for (const e of entries) {
      store.put(e);
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function getOfflineErrorNotebookEntries(): Promise<ErrorNotebookEntryView[]> {
  if (!isBrowserIdbAvailable()) return [];
  const db = await openOfflineDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_ERROR_NOTEBOOK, "readonly");
    const req = tx.objectStore(STORE_ERROR_NOTEBOOK).getAll();
    req.onsuccess = () => resolve((req.result || []) as ErrorNotebookEntryView[]);
    req.onerror = () => reject(req.error);
  });
}

export async function recordOfflineErrorNotebookReviewLocal(params: {
  questionId: string;
  selectedOptionKey: string;
  quality?: number;
}) {
  if (!isBrowserIdbAvailable()) return null;
  const db = await openOfflineDb();
  const entry = await new Promise<ErrorNotebookEntryView | null>((resolve, reject) => {
    const tx = db.transaction(STORE_ERROR_NOTEBOOK, "readonly");
    const req = tx.objectStore(STORE_ERROR_NOTEBOOK).get(params.questionId);
    req.onsuccess = () => resolve((req.result as ErrorNotebookEntryView) || null);
    req.onerror = () => reject(req.error);
  });
  if (!entry) return null;

  const isCorrect =
    params.selectedOptionKey.trim().toUpperCase() ===
    entry.correctOptionKey.trim().toUpperCase();
  const nextSm2 = computeNextSm2State({
    previous: {
      consecutiveCorrect: entry.consecutiveCorrect,
      repetitions: entry.repetitions,
      intervalDays: entry.intervalDays,
      easeFactor: entry.easeFactor,
    },
    isCorrect,
    quality: params.quality,
    immediateIfWrong: false,
  });

  const updated: ErrorNotebookEntryView = {
    ...entry,
    status: nextSm2.status,
    consecutiveCorrect: nextSm2.consecutiveCorrect,
    repetitions: nextSm2.repetitions,
    intervalDays: nextSm2.intervalDays,
    easeFactor: nextSm2.easeFactor,
    nextReviewAt: nextSm2.nextReviewAt,
    isDue: false,
    timesMissed: isCorrect ? entry.timesMissed : entry.timesMissed + 1,
    lastReviewedAt: new Date().toISOString(),
  };

  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_ERROR_NOTEBOOK, "readwrite");
    tx.objectStore(STORE_ERROR_NOTEBOOK).put(updated);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });

  return {
    ok: true,
    isCorrect,
    correctOptionKey: entry.correctOptionKey,
    status: nextSm2.status,
    consecutiveCorrect: nextSm2.consecutiveCorrect,
    intervalDays: nextSm2.intervalDays,
    easeFactor: nextSm2.easeFactor,
    nextReviewAt: nextSm2.nextReviewAt,
    graduatedToMastered: entry.status === "REVIEW" && nextSm2.status === "MASTERED",
  };
}

// FIFO Sync Queue
export async function enqueueSyncAction(
  item: Omit<OfflineSyncQueueItem, "id" | "createdAt">
): Promise<void> {
  if (!isBrowserIdbAvailable()) return;
  const db = await openOfflineDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_QUEUE, "readwrite");
    tx.objectStore(STORE_QUEUE).add({
      ...item,
      createdAt: new Date().toISOString(),
    });
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  emitOfflineEvent("folio:queue-updated");
}

export async function getSyncQueueItems(): Promise<OfflineSyncQueueItem[]> {
  if (!isBrowserIdbAvailable()) return [];
  const db = await openOfflineDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_QUEUE, "readonly");
    const req = tx.objectStore(STORE_QUEUE).getAll();
    req.onsuccess = () => resolve((req.result || []) as OfflineSyncQueueItem[]);
    req.onerror = () => reject(req.error);
  });
}

let flushInFlight = false;

export async function flushOfflineSyncQueue(): Promise<{
  syncedCount: number;
  remainingCount: number;
}> {
  if (!isBrowserIdbAvailable() || !navigator.onLine || flushInFlight) {
    const items = await getSyncQueueItems().catch(() => []);
    return { syncedCount: 0, remainingCount: items.length };
  }

  flushInFlight = true;
  let syncedCount = 0;

  try {
    const items = await getSyncQueueItems();
    for (const item of items) {
      if (!navigator.onLine) break;
      try {
        const res = await fetch(item.url, {
          method: item.method,
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(item.body),
        });
        if (res.ok || (res.status >= 400 && res.status < 500 && res.status !== 401)) {
          // Delete item once accepted (or on permanent 4xx payload error, skip 401 so user can re-login)
          if (item.id !== undefined) {
            const db = await openOfflineDb();
            await new Promise<void>((resolve, reject) => {
              const tx = db.transaction(STORE_QUEUE, "readwrite");
              tx.objectStore(STORE_QUEUE).delete(item.id!);
              tx.oncomplete = () => resolve();
              tx.onerror = () => reject(tx.error);
            });
          }
          if (res.ok) syncedCount += 1;
        } else {
          break; // Retry later on 5xx / 401
        }
      } catch {
        break; // Network dropped mid-flush
      }
    }
  } finally {
    flushInFlight = false;
    emitOfflineEvent("folio:queue-updated");
  }

  const remaining = await getSyncQueueItems().catch(() => []);
  return { syncedCount, remainingCount: remaining.length };
}

export async function getOfflineStorageStats(): Promise<{
  notesCount: number;
  topicsCount: number;
  questionsCount: number;
  pendingQueueCount: number;
}> {
  const [notes, quizzes, queue] = await Promise.all([
    getAllOfflineNotes(),
    getAllOfflineQuizzes(),
    getSyncQueueItems(),
  ]);
  const questionsCount = quizzes.reduce(
    (sum, t) => sum + (t.questions?.length || 0),
    0
  );
  return {
    notesCount: notes.length,
    topicsCount: quizzes.length,
    questionsCount,
    pendingQueueCount: queue.length,
  };
}

export async function clearAllOfflineData(includeQueue = false): Promise<void> {
  if (!isBrowserIdbAvailable()) return;
  const db = await openOfflineDb();
  const stores = includeQueue
    ? [STORE_NOTES, STORE_QUIZZES, STORE_ERROR_NOTEBOOK, STORE_QUEUE]
    : [STORE_NOTES, STORE_QUIZZES, STORE_ERROR_NOTEBOOK];
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(stores, "readwrite");
    for (const s of stores) {
      tx.objectStore(s).clear();
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  if ("caches" in window) {
    await caches.delete("folio-offline-v2").catch(() => {});
  }
  emitOfflineEvent("folio:offline-updated");
  emitOfflineEvent("folio:queue-updated");
}

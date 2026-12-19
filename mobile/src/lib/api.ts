import { Platform } from "react-native";
import * as SecureStore from "expo-secure-store";
import type {
  ErrorNotebookEntry,
  HomePayload,
  MobileUser,
  QuizQuestion,
  SearchHitItem,
  StudyDashboardResponse,
  SyllabusExamSummary,
  SyllabusExamTree,
  TreeNode,
} from "./types";

export const DEFAULT_SERVER_URL = "https://folio.malaylayek.work.gd";
const TOKEN_STORE_KEY = "pipfolio_session_token_v1";
const SERVER_URL_STORE_KEY = "pipfolio_server_url_v1";

let memoryToken: string | null = null;
let memoryServerUrl: string | null = null;
let onUnauthorizedCallback: (() => void) | null = null;

export function setOnUnauthorized(cb: (() => void) | null) {
  onUnauthorizedCallback = cb;
}

async function storageGet(key: string): Promise<string | null> {
  if (Platform.OS === "web" && typeof window !== "undefined") {
    try {
      return window.localStorage.getItem(key);
    } catch {
      return null;
    }
  }
  return SecureStore.getItemAsync(key).catch(() => null);
}

async function storageSet(key: string, value: string): Promise<void> {
  if (Platform.OS === "web" && typeof window !== "undefined") {
    try {
      window.localStorage.setItem(key, value);
    } catch {
      // ignore
    }
    return;
  }
  await SecureStore.setItemAsync(key, value).catch(() => {});
}

async function storageDelete(key: string): Promise<void> {
  if (Platform.OS === "web" && typeof window !== "undefined") {
    try {
      window.localStorage.removeItem(key);
    } catch {
      // ignore
    }
    return;
  }
  await SecureStore.deleteItemAsync(key).catch(() => {});
}

export async function getStoredServerUrl(): Promise<string> {
  if (memoryServerUrl) return memoryServerUrl;
  const saved = await storageGet(SERVER_URL_STORE_KEY);
  memoryServerUrl = (saved || DEFAULT_SERVER_URL).replace(/\/+$/, "");
  return memoryServerUrl;
}

export async function setStoredServerUrl(url: string): Promise<string> {
  const clean = (url.trim() || DEFAULT_SERVER_URL).replace(/\/+$/, "");
  memoryServerUrl = clean;
  await storageSet(SERVER_URL_STORE_KEY, clean);
  return clean;
}

export async function getStoredToken(): Promise<string | null> {
  if (memoryToken !== null) return memoryToken;
  const saved = await storageGet(TOKEN_STORE_KEY);
  memoryToken = saved || null;
  return memoryToken;
}

export async function setStoredToken(token: string | null): Promise<void> {
  memoryToken = token;
  if (token) {
    await storageSet(TOKEN_STORE_KEY, token);
  } else {
    await storageDelete(TOKEN_STORE_KEY);
  }
}

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export async function apiFetch<T>(
  path: string,
  init: RequestInit & { skipAuthRedirect?: boolean } = {}
): Promise<T> {
  const [baseUrl, token] = await Promise.all([
    getStoredServerUrl(),
    getStoredToken(),
  ]);

  const headers: Record<string, string> = {
    Accept: "application/json",
    ...(init.body && !(init.body instanceof FormData)
      ? { "Content-Type": "application/json" }
      : {}),
    ...((init.headers as Record<string, string>) || {}),
  };

  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const res = await fetch(`${baseUrl}${path}`, {
    ...init,
    headers,
  });

  const text = await res.text();
  let json: Record<string, unknown> = {};
  try {
    json = text ? JSON.parse(text) : {};
  } catch {
    json = {};
  }

  if (!res.ok) {
    if (res.status === 401 && !init.skipAuthRedirect) {
      await setStoredToken(null);
      onUnauthorizedCallback?.();
    }
    throw new ApiError(
      res.status,
      typeof json.error === "string"
        ? json.error
        : `Request failed (${res.status})`
    );
  }

  return json as T;
}

export async function loginWithEmail(
  email: string,
  password: string,
  serverUrl?: string
): Promise<{ token: string; user: MobileUser }> {
  if (serverUrl) {
    await setStoredServerUrl(serverUrl);
  }
  const res = await apiFetch<{ ok: boolean; token?: string; user: MobileUser }>(
    "/api/auth/login",
    {
      method: "POST",
      skipAuthRedirect: true,
      body: JSON.stringify({ email, password }),
    }
  );
  if (res.token) {
    await setStoredToken(res.token);
  }
  const home = await fetchHome();
  return { token: res.token || "", user: home.user };
}

export async function registerWithInvite(
  inviteToken: string,
  name: string,
  password: string,
  serverUrl?: string
): Promise<MobileUser> {
  if (serverUrl) {
    await setStoredServerUrl(serverUrl);
  }
  const res = await apiFetch<{ ok: boolean; token?: string }>(
    "/api/auth/register",
    {
      method: "POST",
      skipAuthRedirect: true,
      body: JSON.stringify({ token: inviteToken, name, password }),
    }
  );
  if (res.token) {
    await setStoredToken(res.token);
  }
  const home = await fetchHome();
  return home.user;
}

export async function logoutSession(): Promise<void> {
  try {
    await apiFetch("/api/auth/logout", { method: "POST", skipAuthRedirect: true });
  } catch {
    // ignore network failure on logout
  } finally {
    await setStoredToken(null);
  }
}

export function fetchHome() {
  return apiFetch<HomePayload>("/api/me/home", { cache: "no-store" });
}

export function fetchRepositoriesApi() {
  return apiFetch<{
    repositories: Array<{
      id: string;
      slug: string;
      name: string;
      branch: string;
      lastCommitSha: string | null;
      syncStatus: string;
      lastSyncedAt: string | null;
      accessibleNoteCount: number;
    }>;
  }>("/api/repos", { cache: "no-store" });
}

export function fetchRepoTree(repoSlug: string) {
  return apiFetch<{
    repository: { id: string; slug: string; name: string };
    tree: TreeNode[];
    flatFiles: TreeNode[];
  }>(`/api/repos/${encodeURIComponent(repoSlug)}/tree`, { cache: "no-store" });
}

export interface RenderedNotePayload {
  path: string;
  title: string;
  html: string;
  headings: Array<{ id: string; text: string; level: number }>;
  frontmatter: Record<string, unknown>;
  wordCount?: number;
  readingMinutes?: number;
  equationCount?: number;
  diagramCount?: number;
  isBookmarked?: boolean;
  prevNote?: { path: string; name?: string; displayName?: string } | null;
  nextNote?: { path: string; name?: string; displayName?: string } | null;
  progress?: {
    completed: boolean;
    scrollPercent: number;
    lastHeadingId: string | null;
    quizScorePct: number | null;
  } | null;
  note?: {
    path: string;
    title: string;
    html: string;
    headings: Array<{ id: string; text: string; level: number }>;
    frontmatter: Record<string, unknown>;
    wordCount: number;
    readingMinutes: number;
    equationCount: number;
    diagramCount: number;
  };
}

export function fetchRenderedNote(repoSlug: string, notePath: string) {
  return apiFetch<RenderedNotePayload>(
    `/api/repos/${encodeURIComponent(repoSlug)}/note?path=${encodeURIComponent(notePath)}`,
    { cache: "no-store" }
  );
}

export function searchNotesApi(q: string, repoSlug?: string) {
  const qs = new URLSearchParams({ q });
  if (repoSlug) qs.set("repo", repoSlug);
  return apiFetch<{ results: SearchHitItem[] }>(`/api/search?${qs.toString()}`, {
    cache: "no-store",
  });
}

export function saveNoteProgress(payload: {
  repoSlug: string;
  path: string;
  completed?: boolean;
  scrollPercent?: number;
  lastHeadingId?: string | null;
  quizScorePct?: number;
  quizQuestionsAttempted?: number;
  quizQuestionsCorrect?: number;
}) {
  return apiFetch<{ ok: boolean }>("/api/me/progress", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function toggleNoteBookmark(
  repoSlug: string,
  path: string,
  remove: boolean
) {
  return apiFetch<{ ok: boolean }>("/api/bookmarks", {
    method: remove ? "DELETE" : "POST",
    body: JSON.stringify({ repoSlug, path }),
  });
}

export function fetchPracticeNotesTree() {
  return apiFetch<{
    repos: Array<{
      id: string;
      slug: string;
      name: string;
      tree: TreeNode[];
      noteMetaMap: Record<
        string,
        {
          path: string;
          title: string;
          questionCount: number;
          subUnitIds: string[];
          unitIds: string[];
        }
      >;
      totalNotes: number;
    }>;
  }>("/api/practice/notes-tree", { cache: "no-store" });
}

export function fetchQuizFacets() {
  return apiFetch<{
    ok: boolean;
    facets: {
      totalQuestions: number;
      exams: Array<{ value: string; count: number }>;
      subjects: Array<{ value: string; count: number }>;
      topics: Array<{ value: string; count: number }>;
      tags: Array<{ value: string; count: number }>;
      difficulties: Array<{ value: string; count: number }>;
      questionTypes: Array<{ value: string; count: number }>;
    };
  }>("/api/quizzes/query?facets=1", { cache: "no-store" });
}

export function queryQuizQuestionsApi(filter: Record<string, unknown>) {
  return apiFetch<{
    ok: boolean;
    totalAvailable: number;
    questions: QuizQuestion[];
  }>("/api/quizzes/query", {
    method: "POST",
    body: JSON.stringify(filter),
  });
}

export function startPracticeSessionApi(payload: {
  selections?: Array<{ repoSlug: string; path: string }>;
  filter?: Record<string, unknown>;
  questionCount?: number;
  shuffle?: boolean;
}) {
  return apiFetch<{
    selectedNotes: Array<{ repoId: string; repoSlug: string; path: string; title: string }>;
    questions: QuizQuestion[];
    totalAvailable: number;
  }>("/api/practice/start", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function submitQuizAttemptApi(payload: {
  session_type: "timed_exam" | "instant_quiz";
  negative_marking?: number;
  repo_slug?: string;
  note_path?: string;
  answers: Array<{
    question_id: string;
    selected_option_key: string | null;
    time_spent_seconds?: number;
  }>;
}) {
  return apiFetch<{
    ok: boolean;
    score: number;
    raw_correct: number;
    correct_count: number;
    incorrect_count: number;
    skipped_count: number;
    negative_marking: number;
    captured_mistakes_count: number;
    percentage: number;
  }>("/api/quizzes/submit", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function fetchErrorNotebookApi(
  filter: "due" | "review" | "mastered" | "all" = "all"
) {
  return apiFetch<{
    entries: ErrorNotebookEntry[];
    summary: { dueCount: number; reviewCount: number; masteredCount: number };
  }>(`/api/error-notebook?filter=${filter}`, { cache: "no-store" });
}

export function reviewErrorCardApi(payload: {
  questionId: string;
  isCorrect: boolean;
}) {
  return apiFetch<{
    ok: boolean;
    status: "REVIEW" | "MASTERED";
    consecutiveCorrect: number;
    intervalDays: number;
    nextReviewAt: string;
  }>("/api/error-notebook/review", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function fetchSyllabusExamsApi() {
  return apiFetch<{ ok: boolean; exams: SyllabusExamSummary[] }>("/api/syllabus", {
    cache: "no-store",
  });
}

export function fetchSyllabusTreeApi(slug: string) {
  return apiFetch<{ ok: boolean } & SyllabusExamTree>(
    `/api/syllabus/${encodeURIComponent(slug)}`,
    { cache: "no-store" }
  );
}

export function querySyllabusApi(filter: {
  q?: string;
  examSlugs?: string[];
  entityTypes?: string[];
  minExamCount?: number;
  limit?: number;
}) {
  return apiFetch<{
    ok: boolean;
    totalMatching: number;
    entities: Array<{
      id: string;
      slug: string;
      name: string;
      entityType: string;
      parentEntityName: string | null;
      examCount: number;
      questionCount: number;
      quizFilter: Record<string, unknown>;
      placements: Array<{
        examSlug: string;
        shortName: string;
        paper: string | null;
        unitId: string;
        unitTitle: string;
        subunitTitle: string | null;
      }>;
    }>;
  }>("/api/syllabus/query", {
    method: "POST",
    body: JSON.stringify(filter),
  });
}

export function fetchLeaderboardApi() {
  return apiFetch<{
    optedIn: boolean;
    weekRangeLabel?: string;
    entries: Array<{
      rank: number;
      userId: string;
      name: string;
      isCurrentUser: boolean;
      quizzesCompleted: number;
      questionsAttempted: number;
      accuracyPct: number;
      topStreakWeeks: number;
    }>;
  }>("/api/me/leaderboard", { cache: "no-store" });
}

export function toggleLeaderboardOptInApi(optIn: boolean) {
  return apiFetch<{ ok: boolean; optedIn: boolean }>("/api/me/leaderboard", {
    method: "POST",
    body: JSON.stringify({ optIn }),
  });
}

export function createShareLinkApi(payload: {
  repoSlug: string;
  path: string;
  expiresHours: number;
  password?: string;
}) {
  return apiFetch<{
    share: {
      id: string;
      token: string;
      sharePath: string;
      expiresAt: string;
      hasPassword: boolean;
    };
  }>("/api/shares", {
    method: "POST",
    body: JSON.stringify({
      repoSlug: payload.repoSlug,
      path: payload.path,
      expiresInHours: payload.expiresHours,
      password: payload.password,
    }),
  });
}

export function fetchStudyDashboardApi() {
  return apiFetch<StudyDashboardResponse>("/api/study", { cache: "no-store" });
}

export function fetchFlashcardMappingsApi() {
  return apiFetch<{
    mappings: Array<{
      id: string;
      goalId: string;
      goalName: string;
      repositoryId: string;
      repoSlug: string;
      folderPath: string;
    }>;
    permittedFolders: Array<{
      repositoryId: string;
      repoSlug: string;
      repoName: string;
      folderPath: string;
      noteCount: number;
    }>;
    payload: {
      version_hash: string;
      total_cards: number;
      goals: Array<{
        goal_id: string;
        goal_name: string;
        card_count: number;
        note_count: number;
      }>;
    } | null;
  }>("/api/study/flashcards/mappings?preview=1", { cache: "no-store" });
}

export function addFlashcardMappingApi(payload: {
  goalId: string;
  repositoryId: string;
  folderPath: string;
}) {
  return apiFetch<{ ok: boolean }>("/api/study/flashcards/mappings", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function removeFlashcardMappingApi(id: string) {
  return apiFetch<{ ok: boolean }>(
    `/api/study/flashcards/mappings?id=${encodeURIComponent(id)}`,
    { method: "DELETE" }
  );
}

export function updateUserPreferencesApi(prefs: {
  excludedFolders?: string[];
  insightFolders?: string[];
}) {
  return apiFetch<{ ok: boolean }>("/api/me/preferences", {
    method: "PATCH",
    body: JSON.stringify(prefs),
  });
}

export function downloadFolderBundleApi(repoSlug: string, folderPath: string) {
  return apiFetch<{
    repoSlug: string;
    folderPath: string;
    notes: Array<{
      path: string;
      title: string;
      html: string;
      headings: Array<{ id: string; text: string; level: number }>;
      frontmatter: Record<string, unknown>;
      wordCount: number;
      readingMinutes: number;
      quizQuestionIds?: string[];
    }>;
    quizzes?: Record<string, QuizQuestion[]>;
  }>("/api/offline/folder-bundle", {
    method: "POST",
    body: JSON.stringify({ repoSlug, folderPath }),
  });
}

export function fetchAdminUsersApi() {
  return apiFetch<{
    users: Array<{
      id: string;
      email: string;
      name: string;
      systemRole: string;
      status: string;
      studySyncEnabled: boolean;
      studySyncToken: string | null;
    }>;
  }>("/api/admin/users", { cache: "no-store" });
}

export function toggleUserStudySyncApi(
  userId: string,
  studySyncEnabled: boolean,
  regenerateToken = false
) {
  return apiFetch<{ ok: boolean; studySyncEnabled?: boolean; studySyncToken?: string | null }>(
    "/api/admin/users",
    {
      method: "PATCH",
      body: JSON.stringify({
        userId,
        studySyncEnabled,
        regenerateStudySyncToken: regenerateToken,
      }),
    }
  );
}

export function createInviteApi(payload: {
  email: string;
  systemRole: "MEMBER" | "REPO_ADMIN" | "SUPER_ADMIN";
}) {
  return apiFetch<{ ok: boolean; inviteToken: string; invitePath: string }>(
    "/api/admin/users",
    {
      method: "POST",
      body: JSON.stringify({
        mode: "INVITE",
        email: payload.email,
        systemRole: payload.systemRole,
      }),
    }
  );
}

export function fetchAdminAclsApi(repoId: string) {
  return apiFetch<{
    rules: Array<{
      id: string;
      principalType: string;
      principalId: string | null;
      scopeType: string;
      pathPattern: string;
      recursive: boolean;
      effect: string;
    }>;
  }>(`/api/admin/acls?repoId=${encodeURIComponent(repoId)}`, {
    cache: "no-store",
  });
}

export function fetchAdminRepoFoldersApi(repoId: string) {
  return apiFetch<{ folders: string[] }>(
    `/api/admin/acls/folders?repoId=${encodeURIComponent(repoId)}`,
    { cache: "no-store" }
  );
}

export function putUserFolderPermissionsApi(payload: {
  repositoryId: string;
  userId: string;
  fullRepoAccess: boolean;
  folderPaths: string[];
}) {
  return apiFetch<{ ok: boolean }>("/api/admin/acls", {
    method: "PUT",
    body: JSON.stringify(payload),
  });
}

export function addUserFolderAclApi(payload: {
  repositoryId: string;
  userId: string;
  folderPath: string;
}) {
  return apiFetch<{ ok: boolean }>("/api/admin/acls", {
    method: "POST",
    body: JSON.stringify({
      repositoryId: payload.repositoryId,
      principalType: "USER",
      principalId: payload.userId,
      scopeType: "FOLDER",
      pathPattern: payload.folderPath,
      recursive: true,
      effect: "ALLOW",
    }),
  });
}

export function deleteAclRuleApi(ruleId: string) {
  return apiFetch<{ ok: boolean }>(
    `/api/admin/acls?id=${encodeURIComponent(ruleId)}`,
    { method: "DELETE" }
  );
}

export function syncRepoNowApi(repoId: string) {
  return apiFetch<{ ok: boolean }>(
    `/api/admin/repos/${encodeURIComponent(repoId)}/sync`,
    { method: "POST" }
  );
}

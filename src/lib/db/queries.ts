import crypto from "node:crypto";
import { getDb } from "./index";
import {
  buildPrunedTree,
  evaluatePathAccess,
  flattenAuthorizedFiles,
  isPathExcludedByFolders,
  type PrincipalContext,
} from "@/lib/acl/engine";
import type {
  AccessRuleRecord,
  AuthType,
  HeadingItem,
  LeaderboardEntry,
  NoteProgressRecord,
  RepoNodeRecord,
  RepositoryRecord,
  ReviewDueItem,
  SyncJobRecord,
  SyncStatus,
  TreeNode,
} from "@/lib/types";

interface DbRepoRow {
  id: string;
  slug: string;
  name: string;
  remote_url: string;
  branch: string;
  auth_type: AuthType;
  encrypted_credentials: string | null;
  webhook_secret_encrypted: string | null;
  poll_interval_minutes: number;
  last_commit_sha: string | null;
  last_commit_at: string | null;
  sync_status: SyncStatus;
  last_error: string | null;
  ignore_globs: string;
  enable_wikilinks: number;
  show_commit_author: number;
  last_synced_at: string | null;
  created_at: string;
}

function mapRepoRow(row: DbRepoRow): RepositoryRecord {
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    remoteUrl: row.remote_url,
    branch: row.branch,
    authType: row.auth_type,
    pollIntervalMinutes: Number(row.poll_interval_minutes || 0),
    lastCommitSha: row.last_commit_sha,
    lastCommitAt: row.last_commit_at,
    syncStatus: row.sync_status,
    lastError: row.last_error,
    ignoreGlobs: (() => {
      try {
        return JSON.parse(row.ignore_globs || "[]");
      } catch {
        return [];
      }
    })(),
    enableWikilinks: Boolean(row.enable_wikilinks),
    showCommitAuthor: Boolean(row.show_commit_author),
    lastSyncedAt: row.last_synced_at,
    createdAt: row.created_at,
    hasCredentials: Boolean(row.encrypted_credentials),
    hasWebhookSecret: Boolean(row.webhook_secret_encrypted),
  };
}

export async function listAllRepositories(): Promise<RepositoryRecord[]> {
  const db = getDb();
  const rows = await db.query<DbRepoRow>(
    `SELECT * FROM repositories ORDER BY name ASC`
  );
  return rows.map(mapRepoRow);
}

export async function getRepositoryBySlug(
  slug: string
): Promise<RepositoryRecord | null> {
  const db = getDb();
  const row = await db.get<DbRepoRow>(
    `SELECT * FROM repositories WHERE slug = $1`,
    [slug]
  );
  return row ? mapRepoRow(row) : null;
}

export async function getRepositoryById(
  id: string
): Promise<RepositoryRecord | null> {
  const db = getDb();
  const row = await db.get<DbRepoRow>(
    `SELECT * FROM repositories WHERE id = $1`,
    [id]
  );
  return row ? mapRepoRow(row) : null;
}

export async function getAccessRulesForRepo(
  repoId: string
): Promise<AccessRuleRecord[]> {
  const db = getDb();
  const rows = await db.query<{
    id: string;
    repository_id: string;
    principal_type: AccessRuleRecord["principalType"];
    principal_id: string | null;
    scope_type: AccessRuleRecord["scopeType"];
    path_pattern: string;
    recursive: number;
    effect: AccessRuleRecord["effect"];
    permission: AccessRuleRecord["permission"];
    created_at: string;
    user_name: string | null;
    user_email: string | null;
    group_name: string | null;
  }>(
    `SELECT ar.*, u.name as user_name, u.email as user_email, g.name as group_name
     FROM access_rules ar
     LEFT JOIN users u ON ar.principal_type = 'USER' AND ar.principal_id = u.id
     LEFT JOIN groups g ON ar.principal_type = 'GROUP' AND ar.principal_id = g.id
     WHERE ar.repository_id = $1
     ORDER BY ar.created_at DESC`,
    [repoId]
  );

  return rows.map((r) => ({
    id: r.id,
    repositoryId: r.repository_id,
    principalType: r.principal_type,
    principalId: r.principal_id,
    principalLabel:
      r.principal_type === "USER"
        ? r.user_name || r.user_email || r.principal_id || "User"
        : r.principal_type === "GROUP"
          ? r.group_name || r.principal_id || "Group"
          : r.principal_type,
    scopeType: r.scope_type,
    pathPattern: r.path_pattern,
    recursive: Boolean(r.recursive),
    effect: r.effect,
    permission: r.permission,
    createdAt: r.created_at,
  }));
}

interface DbNodeRow {
  id: string;
  repository_id: string;
  path: string;
  parent_path: string;
  name: string;
  node_type: "DIR" | "FILE";
  extension: string;
  content_sha: string;
  title: string | null;
  frontmatter: string;
  plain_text: string;
  headings_json: string;
  word_count: number;
  reading_minutes: number;
  equation_count: number;
  diagram_count: number;
  last_commit_at: string | null;
  last_commit_author: string | null;
}

function mapNodeRow(r: DbNodeRow): RepoNodeRecord {
  let fm: Record<string, unknown> = {};
  let headings: HeadingItem[] = [];
  try {
    fm = JSON.parse(r.frontmatter || "{}");
  } catch {
    fm = {};
  }
  try {
    headings = JSON.parse(r.headings_json || "[]");
  } catch {
    headings = [];
  }
  return {
    id: r.id,
    repositoryId: r.repository_id,
    path: r.path,
    parentPath: r.parent_path,
    name: r.name,
    nodeType: r.node_type,
    extension: r.extension,
    contentSha: r.content_sha,
    title: r.title,
    frontmatter: fm,
    headings,
    wordCount: Number(r.word_count || 0),
    readingMinutes: Number(r.reading_minutes || 1),
    equationCount: Number(r.equation_count || 0),
    diagramCount: Number(r.diagram_count || 0),
    lastCommitAt: r.last_commit_at,
    lastCommitAuthor: r.last_commit_author,
  };
}

export async function getRepoNodes(repoId: string): Promise<RepoNodeRecord[]> {
  const db = getDb();
  const rows = await db.query<DbNodeRow>(
    `SELECT * FROM repo_nodes WHERE repository_id = $1`,
    [repoId]
  );
  return rows.map(mapNodeRow);
}

export async function getAuthorizedRepositoriesWithCounts(
  ctx: PrincipalContext
): Promise<Array<RepositoryRecord & { accessibleNoteCount: number }>> {
  const repos = await listAllRepositories();
  const result: Array<RepositoryRecord & { accessibleNoteCount: number }> = [];

  for (const repo of repos) {
    const [nodes, rules] = await Promise.all([
      getRepoNodes(repo.id),
      getAccessRulesForRepo(repo.id),
    ]);
    const tree = buildPrunedTree(nodes, ctx, rules);
    const files = flattenAuthorizedFiles(tree);
    if (files.length > 0 || ctx.systemRole === "SUPER_ADMIN" || ctx.systemRole === "REPO_ADMIN") {
      result.push({
        ...repo,
        accessibleNoteCount: files.length,
      });
    }
  }
  return result;
}

export async function getAuthorizedTreeForRepo(
  repoId: string,
  ctx: PrincipalContext
): Promise<{ tree: TreeNode[]; flatFiles: TreeNode[]; totalFiles: number }> {
  const [nodes, rules] = await Promise.all([
    getRepoNodes(repoId),
    getAccessRulesForRepo(repoId),
  ]);
  const tree = buildPrunedTree(nodes, ctx, rules);
  const flatFiles = flattenAuthorizedFiles(tree);
  return { tree, flatFiles, totalFiles: flatFiles.length };
}

export async function searchAuthorizedNotes(
  ctx: PrincipalContext,
  queryStr: string,
  repoSlugFilter?: string,
  limit?: number
) {
  const db = getDb();
  const q = queryStr.trim().toLowerCase();
  const repos = await listAllRepositories();
  const filteredRepos = repoSlugFilter
    ? repos.filter((r) => r.slug === repoSlugFilter)
    : repos;

  const hits: Array<{
    repositoryId: string;
    repoSlug: string;
    repoName: string;
    path: string;
    parentPath: string;
    name: string;
    title: string;
    snippet: string;
    tags: string[];
    readingMinutes: number;
    equationCount: number;
    diagramCount: number;
    extension: string;
  }> = [];

  for (const repo of filteredRepos) {
    const rules = await getAccessRulesForRepo(repo.id);
    const fileRows = await db.query<DbNodeRow>(
      `SELECT * FROM repo_nodes
       WHERE repository_id = $1 AND node_type = 'FILE'
       ORDER BY COALESCE(last_commit_at, '') DESC, path ASC`,
      [repo.id]
    );

    for (const row of fileRows) {
      if (isPathExcludedByFolders(row.path, ctx.excludedFolders)) continue;
      const evalRes = evaluatePathAccess(ctx, rules, row.path, "READ");
      if (!evalRes.allowed) continue;

      const mapped = mapNodeRow(row);
      const haystack = `${row.path} ${row.title || ""} ${row.frontmatter} ${row.plain_text}`.toLowerCase();
      if (q && !haystack.includes(q)) continue;

      let snippet = "";
      if (q) {
        const idx = row.plain_text.toLowerCase().indexOf(q);
        if (idx >= 0) {
          const start = Math.max(0, idx - 60);
          const end = Math.min(row.plain_text.length, idx + q.length + 90);
          snippet =
            (start > 0 ? "..." : "") +
            row.plain_text.slice(start, end) +
            (end < row.plain_text.length ? "..." : "");
        }
      }
      if (!snippet) {
        snippet = row.plain_text.slice(0, 140) + (row.plain_text.length > 140 ? "..." : "");
      }

      const tags = Array.isArray(mapped.frontmatter.tags)
        ? mapped.frontmatter.tags.map((t) => String(t))
        : [];

      hits.push({
        repositoryId: repo.id,
        repoSlug: repo.slug,
        repoName: repo.name,
        path: row.path,
        parentPath: row.parent_path,
        name: row.name,
        title: row.title || row.name,
        snippet,
        tags,
        readingMinutes: Number(row.reading_minutes || 1),
        equationCount: Number(row.equation_count || 0),
        diagramCount: Number(row.diagram_count || 0),
        extension: row.extension,
      });

      if (limit && hits.length >= limit) {
        return hits;
      }
    }
  }

  return hits;
}

export async function getUserBookmarks(
  userId: string,
  ctx: PrincipalContext
) {
  const db = getDb();
  const rows = await db.query<{
    repository_id: string;
    path: string;
    created_at: string;
    repo_slug: string;
    repo_name: string;
    title: string | null;
    parent_path: string;
    reading_minutes: number;
    frontmatter: string;
    plain_text: string;
  }>(
    `SELECT b.repository_id, b.path, b.created_at,
            r.slug as repo_slug, r.name as repo_name,
            n.title, n.parent_path, n.reading_minutes, n.frontmatter, n.plain_text
     FROM bookmarks b
     INNER JOIN repositories r ON r.id = b.repository_id
     INNER JOIN repo_nodes n ON n.repository_id = b.repository_id AND n.path = b.path
     WHERE b.user_id = $1
     ORDER BY b.created_at DESC`,
    [userId]
  );

  const rulesCache = new Map<string, AccessRuleRecord[]>();
  const results = [];
  for (const row of rows) {
    let rules = rulesCache.get(row.repository_id);
    if (!rules) {
      rules = await getAccessRulesForRepo(row.repository_id);
      rulesCache.set(row.repository_id, rules);
    }
    const evalRes = evaluatePathAccess(ctx, rules, row.path, "READ");
    if (!evalRes.allowed) continue;

    let fm: Record<string, unknown> = {};
    try {
      fm = JSON.parse(row.frontmatter || "{}");
    } catch {
      fm = {};
    }

    results.push({
      repositoryId: row.repository_id,
      repoSlug: row.repo_slug,
      repoName: row.repo_name,
      path: row.path,
      parentPath: row.parent_path,
      title: row.title || row.path.split("/").pop() || row.path,
      subject: typeof fm.subject === "string" ? fm.subject : "",
      readingMinutes: Number(row.reading_minutes || 1),
      excerpt: row.plain_text.slice(0, 140),
      createdAt: row.created_at,
    });
  }
  return results;
}

export async function getRecentReadingItem(
  userId: string,
  ctx: PrincipalContext
) {
  const db = getDb();
  const rows = await db.query<{
    repository_id: string;
    path: string;
    last_opened_at: string;
    repo_slug: string;
    repo_name: string;
    title: string | null;
    parent_path: string;
    reading_minutes: number;
    equation_count: number;
    diagram_count: number;
    plain_text: string;
    scroll_percent: number | null;
    last_heading_id: string | null;
    completed: number | null;
    quiz_score_pct: number | null;
  }>(
    `SELECT h.repository_id, h.path, h.last_opened_at,
            r.slug as repo_slug, r.name as repo_name,
            n.title, n.parent_path, n.reading_minutes, n.equation_count, n.diagram_count, n.plain_text,
            p.scroll_percent, p.last_heading_id, p.completed, p.quiz_score_pct
     FROM reading_history h
     INNER JOIN repositories r ON r.id = h.repository_id
     INNER JOIN repo_nodes n ON n.repository_id = h.repository_id AND n.path = h.path
     LEFT JOIN note_progress p ON p.user_id = h.user_id AND p.repository_id = h.repository_id AND p.path = h.path
     WHERE h.user_id = $1
     ORDER BY h.last_opened_at DESC
     LIMIT 5`,
    [userId]
  );

  for (const row of rows) {
    const rules = await getAccessRulesForRepo(row.repository_id);
    if (evaluatePathAccess(ctx, rules, row.path, "READ").allowed) {
      return {
        repositoryId: row.repository_id,
        repoSlug: row.repo_slug,
        repoName: row.repo_name,
        path: row.path,
        parentPath: row.parent_path,
        title: row.title || row.path.split("/").pop() || row.path,
        readingMinutes: Number(row.reading_minutes || 1),
        equationCount: Number(row.equation_count || 0),
        diagramCount: Number(row.diagram_count || 0),
        excerpt: row.plain_text.slice(0, 160),
        lastOpenedAt: row.last_opened_at,
        scrollPercent: Number(row.scroll_percent || 0),
        lastHeadingId: row.last_heading_id || null,
        completed: Boolean(row.completed),
        quizScorePct:
          row.quiz_score_pct !== null && row.quiz_score_pct !== undefined
            ? Number(row.quiz_score_pct)
            : null,
      };
    }
  }
  return null;
}

export async function getRecentSyncJobs(repoId?: string): Promise<SyncJobRecord[]> {
  const db = getDb();
  const rows = repoId
    ? await db.query<{
        id: string;
        repository_id: string;
        trigger_type: SyncJobRecord["triggerType"];
        status: SyncJobRecord["status"];
        from_sha: string | null;
        to_sha: string | null;
        files_changed: number;
        error_message: string | null;
        started_at: string;
        finished_at: string | null;
      }>(
        `SELECT * FROM sync_jobs WHERE repository_id = $1 ORDER BY started_at DESC LIMIT 20`,
        [repoId]
      )
    : await db.query<{
        id: string;
        repository_id: string;
        trigger_type: SyncJobRecord["triggerType"];
        status: SyncJobRecord["status"];
        from_sha: string | null;
        to_sha: string | null;
        files_changed: number;
        error_message: string | null;
        started_at: string;
        finished_at: string | null;
      }>(`SELECT * FROM sync_jobs ORDER BY started_at DESC LIMIT 25`);

  return rows.map((r) => ({
    id: r.id,
    repositoryId: r.repository_id,
    triggerType: r.trigger_type,
    status: r.status,
    fromSha: r.from_sha,
    toSha: r.to_sha,
    filesChanged: Number(r.files_changed || 0),
    errorMessage: r.error_message,
    startedAt: r.started_at,
    finishedAt: r.finished_at,
  }));
}

export async function writeAuditLog(params: {
  actorUserId: string | null;
  action: string;
  targetType: string;
  targetId: string;
  metadata?: Record<string, unknown>;
  ipAddress?: string | null;
}) {
  const db = getDb();
  await db.run(
    `INSERT INTO audit_logs (id, actor_user_id, action, target_type, target_id, metadata, ip_address, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [
      crypto.randomUUID(),
      params.actorUserId,
      params.action,
      params.targetType,
      params.targetId,
      JSON.stringify(params.metadata || {}),
      params.ipAddress || null,
      new Date().toISOString(),
    ]
  );
}

interface DbNoteProgressRow {
  repository_id: string;
  path: string;
  completed: number;
  completed_at: string | null;
  scroll_percent: number;
  last_heading_id: string | null;
  quiz_score_pct: number | null;
  quiz_attempts: number;
  last_quizzed_at: string | null;
  updated_at: string;
}

function mapProgressRow(r: DbNoteProgressRow): NoteProgressRecord {
  return {
    repositoryId: r.repository_id,
    path: r.path,
    completed: Boolean(r.completed),
    completedAt: r.completed_at,
    scrollPercent: Number(r.scroll_percent || 0),
    lastHeadingId: r.last_heading_id,
    quizScorePct:
      r.quiz_score_pct !== null && r.quiz_score_pct !== undefined
        ? Number(r.quiz_score_pct)
        : null,
    quizAttempts: Number(r.quiz_attempts || 0),
    lastQuizzedAt: r.last_quizzed_at,
    updatedAt: r.updated_at,
  };
}

export async function getNoteProgressForRepo(
  userId: string,
  repositoryId: string
): Promise<NoteProgressRecord[]> {
  const db = getDb();
  const rows = await db.query<DbNoteProgressRow>(
    `SELECT * FROM note_progress WHERE user_id = $1 AND repository_id = $2`,
    [userId, repositoryId]
  );
  return rows.map(mapProgressRow);
}

export async function getNoteProgressItem(
  userId: string,
  repositoryId: string,
  notePath: string
): Promise<NoteProgressRecord | null> {
  const db = getDb();
  const row = await db.get<DbNoteProgressRow>(
    `SELECT * FROM note_progress WHERE user_id = $1 AND repository_id = $2 AND path = $3`,
    [userId, repositoryId, notePath]
  );
  return row ? mapProgressRow(row) : null;
}

export async function upsertNoteProgress(params: {
  userId: string;
  repositoryId: string;
  path: string;
  completed?: boolean;
  scrollPercent?: number;
  lastHeadingId?: string | null;
  quizScorePct?: number;
}): Promise<NoteProgressRecord> {
  const db = getDb();
  const existing = await getNoteProgressItem(
    params.userId,
    params.repositoryId,
    params.path
  );
  const now = new Date().toISOString();

  const nextCompleted =
    params.completed !== undefined
      ? params.completed
      : (existing?.completed ?? false);
  const nextCompletedAt =
    params.completed !== undefined
      ? params.completed
        ? existing?.completedAt || now
        : null
      : (existing?.completedAt ?? null);
  const nextScroll =
    params.scrollPercent !== undefined
      ? Math.max(0, Math.min(100, Math.round(params.scrollPercent)))
      : (existing?.scrollPercent ?? 0);
  const nextHeading =
    params.lastHeadingId !== undefined
      ? params.lastHeadingId
      : (existing?.lastHeadingId ?? null);
  const hasQuiz = params.quizScorePct !== undefined;
  const nextQuizScore = hasQuiz
    ? Math.max(0, Math.min(100, Math.round(params.quizScorePct!)))
    : (existing?.quizScorePct ?? null);
  const nextQuizAttempts = hasQuiz
    ? (existing?.quizAttempts ?? 0) + 1
    : (existing?.quizAttempts ?? 0);
  const nextLastQuizzedAt = hasQuiz ? now : (existing?.lastQuizzedAt ?? null);

  await db.run(
    `INSERT INTO note_progress (
       user_id, repository_id, path, completed, completed_at,
       scroll_percent, last_heading_id, quiz_score_pct, quiz_attempts, last_quizzed_at, updated_at
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
     ON CONFLICT (user_id, repository_id, path) DO UPDATE SET
       completed = EXCLUDED.completed,
       completed_at = EXCLUDED.completed_at,
       scroll_percent = EXCLUDED.scroll_percent,
       last_heading_id = EXCLUDED.last_heading_id,
       quiz_score_pct = EXCLUDED.quiz_score_pct,
       quiz_attempts = EXCLUDED.quiz_attempts,
       last_quizzed_at = EXCLUDED.last_quizzed_at,
       updated_at = EXCLUDED.updated_at`,
    [
      params.userId,
      params.repositoryId,
      params.path,
      nextCompleted ? 1 : 0,
      nextCompletedAt,
      nextScroll,
      nextHeading,
      nextQuizScore,
      nextQuizAttempts,
      nextLastQuizzedAt,
      now,
    ]
  );

  return {
    repositoryId: params.repositoryId,
    path: params.path,
    completed: nextCompleted,
    completedAt: nextCompletedAt,
    scrollPercent: nextScroll,
    lastHeadingId: nextHeading,
    quizScorePct: nextQuizScore,
    quizAttempts: nextQuizAttempts,
    lastQuizzedAt: nextLastQuizzedAt,
    updatedAt: now,
  };
}

export async function getReviewDueItems(
  userId: string,
  ctx: PrincipalContext,
  limit = 6
): Promise<ReviewDueItem[]> {
  const db = getDb();
  const rows = await db.query<{
    repository_id: string;
    repo_slug: string;
    repo_name: string;
    path: string;
    title: string | null;
    reading_minutes: number;
    last_opened_at: string | null;
    completed: number | null;
    quiz_score_pct: number | null;
    last_quizzed_at: string | null;
    updated_at: string | null;
  }>(
    `SELECT n.repository_id, r.slug as repo_slug, r.name as repo_name, n.path,
            n.title, n.reading_minutes,
            h.last_opened_at,
            p.completed, p.quiz_score_pct, p.last_quizzed_at, p.updated_at
     FROM repo_nodes n
     INNER JOIN repositories r ON r.id = n.repository_id
     LEFT JOIN reading_history h ON h.user_id = $1 AND h.repository_id = n.repository_id AND h.path = n.path
     LEFT JOIN note_progress p ON p.user_id = $1 AND p.repository_id = n.repository_id AND p.path = n.path
     WHERE n.node_type = 'FILE' AND (h.last_opened_at IS NOT NULL OR p.updated_at IS NOT NULL)
     LIMIT 60`,
    [userId]
  );

  const nowMs = Date.now();
  const threeDaysMs = 3 * 24 * 60 * 60 * 1000;
  const candidates: Array<ReviewDueItem & { priority: number }> = [];
  const ruleCache = new Map<string, Awaited<ReturnType<typeof getAccessRulesForRepo>>>();

  for (const row of rows) {
    let rules = ruleCache.get(row.repository_id);
    if (!rules) {
      rules = await getAccessRulesForRepo(row.repository_id);
      ruleCache.set(row.repository_id, rules);
    }
    if (!evaluatePathAccess(ctx, rules, row.path, "READ").allowed) {
      continue;
    }

    const lastActivity =
      row.last_quizzed_at || row.last_opened_at || row.updated_at || "";
    const ageMs = lastActivity ? nowMs - new Date(lastActivity).getTime() : 0;
    const quizPct =
      row.quiz_score_pct !== null && row.quiz_score_pct !== undefined
        ? Number(row.quiz_score_pct)
        : null;
    const completed = Boolean(row.completed);

    let reason: ReviewDueItem["reason"] | null = null;
    let priority = 0;

    if (quizPct !== null && quizPct < 75) {
      reason = "low_mastery";
      priority = 300 + (75 - quizPct);
    } else if (ageMs >= threeDaysMs) {
      reason = "stale";
      priority = 200 + Math.min(90, Math.floor(ageMs / (24 * 60 * 60 * 1000)));
    } else if (!completed) {
      reason = "incomplete";
      priority = 100;
    }

    if (reason) {
      candidates.push({
        repositoryId: row.repository_id,
        repoSlug: row.repo_slug,
        repoName: row.repo_name,
        path: row.path,
        title: row.title || row.path.split("/").pop() || row.path,
        readingMinutes: Number(row.reading_minutes || 1),
        reason,
        quizScorePct: quizPct,
        completed,
        lastActivityAt: lastActivity,
        priority,
      });
    }
  }

  candidates.sort((a, b) => b.priority - a.priority);
  return candidates.slice(0, limit).map(({ priority: _p, ...rest }) => rest);
}

export async function recordQuizSession(params: {
  userId: string;
  repositoryId: string;
  path: string;
  questionsAttempted: number;
  questionsCorrect: number;
}) {
  const db = getDb();
  const attempted = Math.max(0, Math.round(params.questionsAttempted));
  const correct = Math.max(0, Math.min(attempted, Math.round(params.questionsCorrect)));
  const accuracyPct = attempted > 0 ? Math.round((correct / attempted) * 100) : 0;
  await db.run(
    `INSERT INTO quiz_sessions (id, user_id, repository_id, path, questions_attempted, questions_correct, accuracy_pct, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [
      crypto.randomUUID(),
      params.userId,
      params.repositoryId,
      params.path,
      attempted,
      correct,
      accuracyPct,
      new Date().toISOString(),
    ]
  );
}

function getMondayIsoDate(date: Date): string {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const day = d.getUTCDay(); // 0=Sun..6=Sat
  const diffToMonday = day === 0 ? 6 : day - 1;
  d.setUTCDate(d.getUTCDate() - diffToMonday);
  return d.toISOString().slice(0, 10);
}

export async function getGroupStudyLeaderboard(
  userId: string
): Promise<{
  optedIn: boolean;
  groupNames: string[];
  entries: LeaderboardEntry[];
}> {
  const db = getDb();
  const me = await db.get<{ preferences: string }>(
    `SELECT preferences FROM users WHERE id = $1`,
    [userId]
  );
  let myOptIn = false;
  try {
    myOptIn = Boolean(JSON.parse(me?.preferences || "{}").leaderboardOptIn);
  } catch {
    myOptIn = false;
  }

  // Global leaderboard across all active opted-in users (no group scoping)
  const candidateUsers = await db.query<{
    id: string;
    name: string;
    preferences: string;
  }>(`SELECT id, name, preferences FROM users WHERE status = 'ACTIVE'`);

  const optedInUsers = candidateUsers.filter((u) => {
    try {
      const prefs = JSON.parse(u.preferences || "{}");
      return Boolean(prefs.leaderboardOptIn);
    } catch {
      return false;
    }
  });

  if (optedInUsers.length === 0) {
    return { optedIn: myOptIn, groupNames: [], entries: [] };
  }

  const now = new Date();
  const currentMondayStr = getMondayIsoDate(now);
  const currentWeekStartIso = `${currentMondayStr}T00:00:00.000Z`;
  const userIds = optedInUsers.map((u) => u.id);
  const uPlaceholders = userIds.map((_, i) => `$${i + 1}`).join(", ");
  const dateParamIdx = userIds.length + 1;

  // Fetch current week individual quiz sessions (Mon 00:00 -> now)
  const weekSessions = await db.query<{
    user_id: string;
    path: string;
    questions_attempted: number;
    questions_correct: number;
    accuracy_pct: number;
    created_at: string;
  }>(
    `SELECT user_id, path, questions_attempted, questions_correct, accuracy_pct, created_at
     FROM quiz_sessions
     WHERE user_id IN (${uPlaceholders}) AND created_at >= $${dateParamIdx}`,
    [...userIds, currentWeekStartIso]
  );

  const formatTopicLabel = (rawPath: string): string => {
    if (!rawPath || rawPath === "__practice__" || rawPath.startsWith("__")) {
      return "Custom Mock / Quiz";
    }
    const clean = rawPath.replace(/\.(md|markdown|mdx)$/i, "");
    const parts = clean.split("/").filter(Boolean);
    if (parts.length >= 2) {
      return `${parts[parts.length - 2]} / ${parts[parts.length - 1]}`;
    }
    return parts[0] || clean;
  };

  const statsMap = new Map<
    string,
    {
      totalAttempted: number;
      totalCorrect: number;
      sessionsCount: number;
      bestScorePct: number;
      sumScorePct: number;
      activeDays: boolean[];
      topicMap: Map<string, { attempted: number; correct: number }>;
    }
  >();

  for (const r of weekSessions) {
    let entry = statsMap.get(r.user_id);
    if (!entry) {
      entry = {
        totalAttempted: 0,
        totalCorrect: 0,
        sessionsCount: 0,
        bestScorePct: 0,
        sumScorePct: 0,
        activeDays: [false, false, false, false, false, false, false],
        topicMap: new Map(),
      };
      statsMap.set(r.user_id, entry);
    }

    const att = Number(r.questions_attempted || 0);
    const cor = Number(r.questions_correct || 0);
    const acc = Number(r.accuracy_pct || 0);

    entry.totalAttempted += att;
    entry.totalCorrect += cor;
    entry.sessionsCount += 1;
    if (acc > entry.bestScorePct) entry.bestScorePct = acc;
    entry.sumScorePct += acc;

    const dt = new Date(r.created_at);
    if (!Number.isNaN(dt.getTime())) {
      const utcDay = dt.getUTCDay(); // 0=Sun..6=Sat
      const monIdx = utcDay === 0 ? 6 : utcDay - 1;
      entry.activeDays[monIdx] = true;
    }

    const topicLabel = formatTopicLabel(r.path);
    const tCur = entry.topicMap.get(topicLabel) || { attempted: 0, correct: 0 };
    tCur.attempted += att;
    tCur.correct += cor;
    entry.topicMap.set(topicLabel, tCur);
  }

  // Compute consecutive #1 weeks streak across historical weeks (up to 26 weeks back)
  const lookbackDate = new Date(`${currentMondayStr}T00:00:00.000Z`);
  lookbackDate.setUTCDate(lookbackDate.getUTCDate() - 26 * 7);
  const histRows = await db.query<{
    user_id: string;
    questions_attempted: number;
    questions_correct: number;
    created_at: string;
  }>(
    `SELECT user_id, questions_attempted, questions_correct, created_at
     FROM quiz_sessions
     WHERE user_id IN (${uPlaceholders}) AND created_at >= $${dateParamIdx}`,
    [...userIds, lookbackDate.toISOString()]
  );

  const weeklyTotals = new Map<
    string,
    Map<string, { attempted: number; correct: number }>
  >();
  for (const row of histRows) {
    const dt = new Date(row.created_at);
    if (Number.isNaN(dt.getTime())) continue;
    const wk = getMondayIsoDate(dt);
    let wkMap = weeklyTotals.get(wk);
    if (!wkMap) {
      wkMap = new Map();
      weeklyTotals.set(wk, wkMap);
    }
    const cur = wkMap.get(row.user_id) || { attempted: 0, correct: 0 };
    cur.attempted += Number(row.questions_attempted || 0);
    cur.correct += Number(row.questions_correct || 0);
    wkMap.set(row.user_id, cur);
  }

  const getWeekWinnerId = (wk: string): string | null => {
    const wkMap = weeklyTotals.get(wk);
    if (!wkMap || wkMap.size === 0) return null;
    let bestId: string | null = null;
    let bestAttempted = 0;
    let bestAcc = -1;
    for (const [uid, st] of wkMap.entries()) {
      if (st.attempted <= 0) continue;
      const acc = Math.round((st.correct / st.attempted) * 100);
      if (
        st.attempted > bestAttempted ||
        (st.attempted === bestAttempted && acc > bestAcc)
      ) {
        bestId = uid;
        bestAttempted = st.attempted;
        bestAcc = acc;
      }
    }
    return bestId;
  };

  // Count consecutive weeks topped ending at currentWeek (if winner) or previousWeek
  const streakByUser = new Map<string, number>();
  const currentWinner = getWeekWinnerId(currentMondayStr);
  const cursorDate = new Date(`${currentMondayStr}T00:00:00.000Z`);
  if (!currentWinner) {
    cursorDate.setUTCDate(cursorDate.getUTCDate() - 7);
  }
  const firstWinner = getWeekWinnerId(cursorDate.toISOString().slice(0, 10));
  if (firstWinner) {
    let count = 0;
    const scan = new Date(cursorDate.getTime());
    for (let i = 0; i < 26; i++) {
      const wkStr = scan.toISOString().slice(0, 10);
      if (getWeekWinnerId(wkStr) === firstWinner) {
        count += 1;
        scan.setUTCDate(scan.getUTCDate() - 7);
      } else {
        break;
      }
    }
    streakByUser.set(firstWinner, count);
  }

  const entries: LeaderboardEntry[] = optedInUsers
    .map((u) => {
      const st = statsMap.get(u.id);
      const totalAttempted = st?.totalAttempted ?? 0;
      const totalCorrect = st?.totalCorrect ?? 0;
      const sessionsCount = st?.sessionsCount ?? 0;
      const accuracyPct =
        totalAttempted > 0
          ? Math.round((totalCorrect / totalAttempted) * 100)
          : 0;
      const activeDays = st?.activeDays ?? [
        false,
        false,
        false,
        false,
        false,
        false,
        false,
      ];
      const activeDaysCount = activeDays.filter(Boolean).length;
      const topTopics = st
        ? Array.from(st.topicMap.entries())
            .map(([label, t]) => ({
              label,
              attempted: t.attempted,
              accuracyPct:
                t.attempted > 0 ? Math.round((t.correct / t.attempted) * 100) : 0,
            }))
            .sort((a, b) => b.attempted - a.attempted)
            .slice(0, 3)
        : [];

      return {
        userId: u.id,
        name: u.name,
        totalAttempted,
        totalCorrect,
        accuracyPct,
        sessionsCount,
        isCurrentUser: u.id === userId,
        topStreakWeeks: streakByUser.get(u.id) ?? 0,
        bestScorePct: st?.bestScorePct ?? 0,
        avgScorePct:
          sessionsCount > 0 ? Math.round((st?.sumScorePct ?? 0) / sessionsCount) : 0,
        activeDays,
        activeDaysCount,
        avgQuestionsPerActiveDay:
          activeDaysCount > 0 ? Math.round(totalAttempted / activeDaysCount) : 0,
        topTopics,
      };
    })
    .sort(
      (a, b) =>
        b.totalAttempted - a.totalAttempted ||
        b.accuracyPct - a.accuracyPct ||
        a.name.localeCompare(b.name)
    );

  return { optedIn: myOptIn, groupNames: [], entries };
}

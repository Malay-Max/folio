import crypto from "node:crypto";
import { getDb } from "./index";
import {
  buildPrunedTree,
  evaluatePathAccess,
  flattenAuthorizedFiles,
  type PrincipalContext,
} from "@/lib/acl/engine";
import type {
  AccessRuleRecord,
  AuthType,
  HeadingItem,
  RepoNodeRecord,
  RepositoryRecord,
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
  repoSlugFilter?: string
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
      `SELECT * FROM repo_nodes WHERE repository_id = $1 AND node_type = 'FILE'`,
      [repo.id]
    );

    for (const row of fileRows) {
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
  }>(
    `SELECT h.repository_id, h.path, h.last_opened_at,
            r.slug as repo_slug, r.name as repo_name,
            n.title, n.parent_path, n.reading_minutes, n.equation_count, n.diagram_count, n.plain_text
     FROM reading_history h
     INNER JOIN repositories r ON r.id = h.repository_id
     INNER JOIN repo_nodes n ON n.repository_id = h.repository_id AND n.path = h.path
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

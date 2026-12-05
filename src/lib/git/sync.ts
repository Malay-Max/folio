import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import simpleGit, { type SimpleGit } from "simple-git";
import picomatch from "picomatch";
import { getDb } from "@/lib/db";
import { decryptSecret } from "@/lib/crypto";
import { extractMarkdownIndexMetadata } from "@/lib/markdown/render";
import { isPathTraversalAttempt, normalizeRepoPath } from "@/lib/acl/engine";
import type { AuthType, SyncJobRecord } from "@/lib/types";

export const DEFAULT_IGNORE_GLOBS = [
  ".git/**",
  ".obsidian/**",
  ".trash/**",
  ".github/**",
  "node_modules/**",
  "**/.DS_Store",
];

export function getReposBaseDir(): string {
  const dir =
    process.env.GIT_STORAGE_DIR ||
    path.resolve(process.cwd(), "data", "repos");
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  return dir;
}

export function getRepoCheckoutPath(repoId: string): string {
  const safeId = repoId.replace(/[^a-zA-Z0-9_-]/g, "");
  return path.join(getReposBaseDir(), safeId);
}

export function readRepoFileSafe(
  repoId: string,
  repoRelativePath: string
): { fullPath: string; buffer: Buffer } | null {
  if (isPathTraversalAttempt(repoRelativePath)) {
    return null;
  }
  const norm = normalizeRepoPath(repoRelativePath);
  if (!norm) return null;

  const checkoutDir = getRepoCheckoutPath(repoId);
  if (!fs.existsSync(checkoutDir)) return null;
  const checkoutRoot = fs.realpathSync(checkoutDir);
  const candidate = path.resolve(checkoutRoot, norm);

  if (!fs.existsSync(candidate)) return null;
  const stat = fs.lstatSync(candidate);
  if (stat.isSymbolicLink()) {
    const resolved = fs.realpathSync(candidate);
    if (!resolved.startsWith(checkoutRoot + path.sep)) {
      return null;
    }
  } else if (!stat.isFile()) {
    return null;
  }

  const realTarget = fs.realpathSync(candidate);
  if (
    realTarget !== checkoutRoot &&
    !realTarget.startsWith(checkoutRoot + path.sep)
  ) {
    return null;
  }

  return {
    fullPath: realTarget,
    buffer: fs.readFileSync(realTarget),
  };
}

function buildAuthenticatedUrl(remoteUrl: string, token: string): string {
  if (!remoteUrl.startsWith("https://") && !remoteUrl.startsWith("http://")) {
    return remoteUrl;
  }
  const url = new URL(remoteUrl);
  url.username = "x-access-token";
  url.password = token;
  return url.toString();
}

function walkFilesInCheckout(
  rootDir: string,
  ignoreGlobs: string[]
): string[] {
  const matchers = ignoreGlobs.map((g) => picomatch(g, { dot: true }));
  const isIgnored = (relPath: string) =>
    matchers.some((m) => m(relPath)) || relPath.startsWith(".git/");

  const results: string[] = [];
  const realRoot = fs.realpathSync(rootDir);

  const walk = (absDir: string, relDir: string) => {
    const entries = fs.readdirSync(absDir, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.name === ".git") continue;
      const relPath = relDir ? `${relDir}/${entry.name}` : entry.name;
      if (isIgnored(relPath) || isIgnored(`${relPath}/`)) continue;

      const fullPath = path.join(absDir, entry.name);
      const stat = fs.lstatSync(fullPath);

      if (stat.isSymbolicLink()) {
        // Security: reject symlinks pointing outside repository root
        try {
          const target = fs.realpathSync(fullPath);
          if (!target.startsWith(realRoot + path.sep)) continue;
        } catch {
          continue;
        }
      }

      if (stat.isDirectory()) {
        walk(fullPath, relPath);
      } else if (stat.isFile()) {
        results.push(relPath);
      }
    }
  };

  walk(realRoot, "");
  return results;
}

function sha1Blob(buf: Buffer): string {
  return crypto.createHash("sha256").update(buf).digest("hex").slice(0, 16);
}

export async function syncRepository(
  repoId: string,
  triggerType: SyncJobRecord["triggerType"] = "MANUAL"
): Promise<{ ok: boolean; filesChanged: number; commitSha: string | null; error?: string }> {
  const db = getDb();
  const repo = await db.get<{
    id: string;
    slug: string;
    remote_url: string;
    branch: string;
    auth_type: AuthType;
    encrypted_credentials: string | null;
    last_commit_sha: string | null;
    ignore_globs: string;
  }>(
    `SELECT id, slug, remote_url, branch, auth_type, encrypted_credentials, last_commit_sha, ignore_globs
     FROM repositories WHERE id = $1`,
    [repoId]
  );

  if (!repo) {
    return { ok: false, filesChanged: 0, commitSha: null, error: "Repository not found" };
  }

  const jobId = crypto.randomUUID();
  const startedAt = new Date().toISOString();
  await db.run(
    `INSERT INTO sync_jobs (id, repository_id, trigger_type, status, from_sha, started_at)
     VALUES ($1, $2, $3, 'RUNNING', $4, $5)`,
    [jobId, repoId, triggerType, repo.last_commit_sha, startedAt]
  );
  await db.run(`UPDATE repositories SET sync_status = 'SYNCING', last_error = NULL WHERE id = $1`, [
    repoId,
  ]);

  let tempKeyPath: string | null = null;
  try {
    const checkoutDir = getRepoCheckoutPath(repoId);
    const ignoreGlobs: string[] = (() => {
      try {
        const parsed = JSON.parse(repo.ignore_globs || "[]");
        return Array.isArray(parsed) && parsed.length > 0
          ? parsed
          : DEFAULT_IGNORE_GLOBS;
      } catch {
        return DEFAULT_IGNORE_GLOBS;
      }
    })();

    let effectiveRemote = repo.remote_url;
    let sshCmd: string | null = null;

    if (repo.auth_type === "HTTPS_PAT" && repo.encrypted_credentials) {
      const token = decryptSecret(repo.encrypted_credentials);
      effectiveRemote = buildAuthenticatedUrl(repo.remote_url, token);
    } else if (repo.auth_type === "SSH_KEY" && repo.encrypted_credentials) {
      const sshKey = decryptSecret(repo.encrypted_credentials);
      tempKeyPath = path.join(getReposBaseDir(), `.key-${repoId}-${Date.now()}`);
      fs.writeFileSync(tempKeyPath, sshKey.trim() + "\n", { mode: 0o600 });
      sshCmd = `ssh -i "${tempKeyPath}" -o IdentitiesOnly=yes -o StrictHostKeyChecking=accept-new`;
    }

    const gitOptions = {
      config: ["core.hooksPath=/dev/null"],
      unsafe: {
        allowUnsafeHooksPath: true,
        ...(sshCmd ? { allowUnsafeSshCommand: true } : {}),
      },
    };

    const applyEnv = (g: SimpleGit) => {
      g.env("GIT_TERMINAL_PROMPT", "0");
      if (sshCmd) g.env("GIT_SSH_COMMAND", sshCmd);
      return g;
    };

    const hasGitDir = fs.existsSync(path.join(checkoutDir, ".git"));
    let git: SimpleGit;

    if (!hasGitDir) {
      if (fs.existsSync(checkoutDir)) {
        fs.rmSync(checkoutDir, { recursive: true, force: true });
      }
      git = applyEnv(simpleGit(gitOptions));
      await git.clone(effectiveRemote, checkoutDir, [
        "--branch",
        repo.branch,
        "--single-branch",
        "--depth",
        "25",
      ]);
      git = applyEnv(simpleGit(checkoutDir, gitOptions));
    } else {
      git = applyEnv(simpleGit(checkoutDir, gitOptions));
      await git.remote(["set-url", "origin", effectiveRemote]);
      await git.fetch("origin", repo.branch, ["--depth", "25"]);
      await git.reset(["--hard", `origin/${repo.branch}`]);
    }

    const headSha = (await git.revparse(["HEAD"])).trim();
    const logLatest = await git.log({ maxCount: 1 });
    const headCommitAt = logLatest.latest?.date
      ? new Date(logLatest.latest.date).toISOString()
      : new Date().toISOString();

    const prevSha = repo.last_commit_sha;
    let changedCount = 0;

    // Determine incremental diff vs full scan
    const existingCountRow = await db.get<{ cnt: number }>(
      `SELECT COUNT(*) as cnt FROM repo_nodes WHERE repository_id = $1`,
      [repoId]
    );
    const hasIndexedNodes = Number(existingCountRow?.cnt || 0) > 0;

    let pathsToUpsert: string[] = [];
    let pathsToDelete: string[] = [];

    if (prevSha && hasIndexedNodes && prevSha !== headSha) {
      try {
        const diffRaw = await git.diff([
          "--name-status",
          prevSha,
          headSha,
        ]);
        const matchers = ignoreGlobs.map((g) => picomatch(g, { dot: true }));
        const isIgnored = (p: string) =>
          matchers.some((m) => m(p)) || p.startsWith(".git/");

        for (const line of diffRaw.split(/\r?\n/)) {
          if (!line.trim()) continue;
          const parts = line.split("\t");
          const status = parts[0];
          if (status.startsWith("R") && parts.length >= 3) {
            const oldP = normalizeRepoPath(parts[1]);
            const newP = normalizeRepoPath(parts[2]);
            pathsToDelete.push(oldP);
            if (!isIgnored(newP)) pathsToUpsert.push(newP);
          } else if (status === "D" && parts[1]) {
            pathsToDelete.push(normalizeRepoPath(parts[1]));
          } else if (parts[1]) {
            const p = normalizeRepoPath(parts[1]);
            if (!isIgnored(p)) pathsToUpsert.push(p);
          }
        }
        changedCount = pathsToUpsert.length + pathsToDelete.length;
      } catch {
        // Fallback to full re-index if shallow history lacks prevSha
        pathsToUpsert = walkFilesInCheckout(checkoutDir, ignoreGlobs);
        pathsToDelete = [];
        changedCount = pathsToUpsert.length;
      }
    } else if (!hasIndexedNodes || prevSha !== headSha) {
      pathsToUpsert = walkFilesInCheckout(checkoutDir, ignoreGlobs);
      changedCount = pathsToUpsert.length;
    }

    const fullRescan =
      !prevSha || !hasIndexedNodes || (pathsToDelete.length === 0 && pathsToUpsert.length > 0 && prevSha !== headSha && changedCount === pathsToUpsert.length);

    await db.transaction(async (tx) => {
      if (fullRescan) {
        await tx.run(`DELETE FROM repo_nodes WHERE repository_id = $1`, [repoId]);
      } else {
        for (const delPath of pathsToDelete) {
          await tx.run(
            `DELETE FROM repo_nodes WHERE repository_id = $1 AND path = $2`,
            [repoId, delPath]
          );
        }
      }

      const dirSet = new Set<string>();

      // If incremental, collect existing directories too
      if (!fullRescan) {
        const remainingFiles = await tx.query<{ path: string }>(
          `SELECT path FROM repo_nodes WHERE repository_id = $1 AND node_type = 'FILE'`,
          [repoId]
        );
        for (const row of remainingFiles) {
          addAncestorDirs(row.path, dirSet);
        }
      }

      for (const filePath of pathsToUpsert) {
        const safeRead = readRepoFileSafe(repoId, filePath);
        if (!safeRead) continue;

        addAncestorDirs(filePath, dirSet);
        const ext = path.posix.extname(filePath).toLowerCase();
        const name = path.posix.basename(filePath);
        const parentPath =
          path.posix.dirname(filePath) === "." ? "" : path.posix.dirname(filePath);
        const contentSha = sha1Blob(safeRead.buffer);

        const isMd = ext === ".md" || ext === ".markdown" || ext === ".mdx";
        let title: string | null = null;
        let frontmatterJson = "{}";
        let plainText = filePath;
        let headingsJson = "[]";
        let wordCount = 0;
        let readingMinutes = 1;
        let equationCount = 0;
        let diagramCount = 0;

        if (isMd) {
          const meta = extractMarkdownIndexMetadata(
            safeRead.buffer.toString("utf8"),
            filePath
          );
          title = meta.title;
          frontmatterJson = JSON.stringify(meta.frontmatter);
          plainText = `${filePath} ${meta.title} ${meta.plainText}`;
          headingsJson = JSON.stringify(meta.headings);
          wordCount = meta.wordCount;
          readingMinutes = meta.readingMinutes;
          equationCount = meta.equationCount;
          diagramCount = meta.diagramCount;
        } else if ([".txt", ".py", ".ts", ".js", ".json", ".yaml", ".yml", ".csv"].includes(ext)) {
          plainText = `${filePath} ${safeRead.buffer.toString("utf8").slice(0, 8000)}`;
        }

        let commitAt = headCommitAt;
        let commitAuthor: string | null = logLatest.latest?.author_name || null;
        try {
          const fileLog = await git.log({ file: filePath, maxCount: 1 });
          if (fileLog.latest?.date) {
            commitAt = new Date(fileLog.latest.date).toISOString();
            commitAuthor = fileLog.latest.author_name || commitAuthor;
          }
        } catch {
          // ignore
        }

        const existing = await tx.get<{ id: string }>(
          `SELECT id FROM repo_nodes WHERE repository_id = $1 AND path = $2`,
          [repoId, filePath]
        );
        if (existing) {
          await tx.run(
            `UPDATE repo_nodes
             SET parent_path = $1, name = $2, extension = $3, content_sha = $4,
                 title = $5, frontmatter = $6, plain_text = $7, headings_json = $8,
                 word_count = $9, reading_minutes = $10, equation_count = $11,
                 diagram_count = $12, last_commit_at = $13, last_commit_author = $14
             WHERE id = $15`,
            [
              parentPath,
              name,
              ext,
              contentSha,
              title,
              frontmatterJson,
              plainText,
              headingsJson,
              wordCount,
              readingMinutes,
              equationCount,
              diagramCount,
              commitAt,
              commitAuthor,
              existing.id,
            ]
          );
        } else {
          await tx.run(
            `INSERT INTO repo_nodes (
               id, repository_id, path, parent_path, name, node_type, extension,
               content_sha, title, frontmatter, plain_text, headings_json,
               word_count, reading_minutes, equation_count, diagram_count,
               last_commit_at, last_commit_author
             ) VALUES (
               $1, $2, $3, $4, $5, 'FILE', $6,
               $7, $8, $9, $10, $11,
               $12, $13, $14, $15,
               $16, $17
             )`,
            [
              crypto.randomUUID(),
              repoId,
              filePath,
              parentPath,
              name,
              ext,
              contentSha,
              title,
              frontmatterJson,
              plainText,
              headingsJson,
              wordCount,
              readingMinutes,
              equationCount,
              diagramCount,
              commitAt,
              commitAuthor,
            ]
          );
        }
      }

      // Sync DIR nodes cleanly
      await tx.run(
        `DELETE FROM repo_nodes WHERE repository_id = $1 AND node_type = 'DIR'`,
        [repoId]
      );
      for (const dirPath of dirSet) {
        const dirName = path.posix.basename(dirPath);
        const dirParent =
          path.posix.dirname(dirPath) === "." ? "" : path.posix.dirname(dirPath);
        await tx.run(
          `INSERT INTO repo_nodes (
             id, repository_id, path, parent_path, name, node_type, extension, content_sha
           ) VALUES ($1, $2, $3, $4, $5, 'DIR', '', '')`,
          [crypto.randomUUID(), repoId, dirPath, dirParent, dirName]
        );
      }

      const nowIso = new Date().toISOString();
      await tx.run(
        `UPDATE repositories
         SET last_commit_sha = $1, last_commit_at = $2, sync_status = 'IDLE',
             last_error = NULL, last_synced_at = $3
         WHERE id = $4`,
        [headSha, headCommitAt, nowIso, repoId]
      );

      await tx.run(
        `UPDATE sync_jobs
         SET status = 'SUCCEEDED', to_sha = $1, files_changed = $2, finished_at = $3
         WHERE id = $4`,
        [headSha, changedCount, nowIso, jobId]
      );
    });

    return { ok: true, filesChanged: changedCount, commitSha: headSha };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    const finishedAt = new Date().toISOString();
    await db.run(
      `UPDATE repositories SET sync_status = 'ERROR', last_error = $1 WHERE id = $2`,
      [msg, repoId]
    );
    await db.run(
      `UPDATE sync_jobs SET status = 'FAILED', error_message = $1, finished_at = $2 WHERE id = $3`,
      [msg, finishedAt, jobId]
    );
    return { ok: false, filesChanged: 0, commitSha: null, error: msg };
  } finally {
    if (tempKeyPath && fs.existsSync(tempKeyPath)) {
      fs.unlinkSync(tempKeyPath);
    }
  }
}

function addAncestorDirs(filePath: string, dirSet: Set<string>) {
  const parts = filePath.split("/");
  for (let i = 1; i < parts.length; i++) {
    dirSet.add(parts.slice(0, i).join("/"));
  }
}

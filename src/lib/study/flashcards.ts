import crypto from "node:crypto";
import path from "node:path";
import matter from "gray-matter";
import { getDb, type DbClient } from "@/lib/db";
import { getUserById, toPrincipalContext } from "@/lib/auth/session";
import {
  getAuthorizedRepositoriesWithCounts,
  getAuthorizedTreeForRepo,
} from "@/lib/db/queries";
import { isPathExcludedByFolders, normalizeRepoPath, type PrincipalContext } from "@/lib/acl/engine";
import { readRepoFileSafe } from "@/lib/git/sync";
import type { TreeNode } from "@/lib/types";

export interface ExtractedFlashcard {
  id: string;
  front: string;
  back: string;
  callout_type: "flashcard" | "question" | "faq" | "frontmatter";
  order: number;
}

export interface KindleFlashcardItem extends ExtractedFlashcard {
  review?: {
    rating: string;
    repetitions: number;
    interval_days: number;
    ease_factor: number;
    last_reviewed_at: string | null;
    next_review_at: string | null;
  };
}

export interface KindleFlashcardNoteNode {
  title: string;
  path: string;
  relative_path: string;
  repo_slug: string;
  card_count: number;
  cards: KindleFlashcardItem[];
}

export interface KindleFlashcardFolderNode {
  name: string;
  path: string;
  full_path: string;
  card_count: number;
  folders: KindleFlashcardFolderNode[];
  notes: KindleFlashcardNoteNode[];
}

export interface KindleFlashcardsGoalBundle {
  goal_id: string;
  goal_name: string;
  mapped_folders: Array<{
    mapping_id: string;
    repo_slug: string;
    repo_name: string;
    folder_path: string;
  }>;
  card_count: number;
  note_count: number;
  folders: KindleFlashcardFolderNode[];
  notes: KindleFlashcardNoteNode[];
}

export interface KindleFlashcardsPayload {
  ok: true;
  generated_at: string;
  version_hash: string;
  total_goals: number;
  total_notes: number;
  total_cards: number;
  goals: KindleFlashcardsGoalBundle[];
}

export interface GoalFolderMappingRecord {
  id: string;
  goalId: string;
  goalName: string;
  repositoryId: string;
  repoSlug: string;
  repoName: string;
  folderPath: string;
  createdAt: string;
}

export interface PermittedFolderOption {
  repositoryId: string;
  repoSlug: string;
  repoName: string;
  folderPath: string;
  noteCount: number;
}

const FLASHCARD_CALLOUT_TYPES = new Set(["flashcard", "question", "faq"]);

/**
 * Converts Markdown/Obsidian/LaTeX markup into crisp e-ink-friendly plain text.
 */
export function cleanFlashcardText(raw: string): string {
  let text = raw.replace(/\r\n/g, "\n").trim();
  if (!text) return "";

  // Convert markdown images before links
  text = text.replace(/!\[([^\]]*)\]\([^)]+\)/g, (_, alt: string) =>
    alt ? `[Image: ${alt.trim()}]` : "[Image]"
  );
  text = text.replace(/!\[\[([^\]]+)\]\]/g, (_, inner: string) => {
    const label = inner.split("|").pop()?.trim() || "Image";
    return `[Image: ${label}]`;
  });

  // Unwrap markdown links & Obsidian wikilinks
  text = text.replace(/\[([^\]]+)\]\([^)]+\)/g, "$1");
  text = text.replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, "$2");
  text = text.replace(/\[\[([^\]]+)\]\]/g, "$1");

  // Unwrap highlights ==text==
  text = text.replace(/==([^=]+)==/g, "$1");

  // Lightly humanize inline/display LaTeX for plain e-ink textboxes
  const cleanMath = (expr: string): string =>
    expr
      .replace(/\\frac\{([^{}]+)\}\{([^{}]+)\}/g, "($1)/($2)")
      .replace(/\\text\{([^{}]*)\}/g, "$1")
      .replace(/\\mathrm\{([^{}]*)\}/g, "$1")
      .replace(/\\textbf\{([^{}]*)\}/g, "$1")
      .replace(/\\times/g, "×")
      .replace(/\\cdot/g, "·")
      .replace(/\\div/g, "÷")
      .replace(/\\le/g, "≤")
      .replace(/\\ge/g, "≥")
      .replace(/\\neq/g, "≠")
      .replace(/\\approx/g, "≈")
      .replace(/\\rightarrow|\\to/g, "→")
      .replace(/\\leftarrow/g, "←")
      .replace(/\\langle/g, "<")
      .replace(/\\rangle/g, ">")
      .replace(/\\pm/g, "±")
      .replace(/\s+/g, " ")
      .trim();

  text = text.replace(/\$\$([\s\S]*?)\$\$/g, (_, m: string) => cleanMath(m));
  text = text.replace(/\\\(([\s\S]*?)\\\)/g, (_, m: string) => cleanMath(m));
  text = text.replace(/\\\[([\s\S]*?)\\\]/g, (_, m: string) => cleanMath(m));
  text = text.replace(/\$([^$\n]+)\$/g, (_, m: string) => cleanMath(m));

  // Strip inline formatting markers while keeping list bullets & line breaks
  text = text
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/__([^_]+)__/g, "$1")
    .replace(/(^|[^\w])\*([^*\n]+)\*(?=[^\w]|$)/g, "$1$2")
    .replace(/(^|[^\w])_([^_\n]+)_(?=[^\w]|$)/g, "$1$2");

  // Clean extra blank lines
  text = text
    .split("\n")
    .map((line) => line.replace(/[ \t]+$/g, ""))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  return text;
}

function makeCardId(notePath: string, index: number, front: string): string {
  const hash = crypto
    .createHash("sha256")
    .update(`${notePath}::${index}::${front}`)
    .digest("hex")
    .slice(0, 16);
  return `fc_${hash}`;
}

export function extractFlashcardsFromMarkdown(
  rawSource: string,
  notePath: string
): ExtractedFlashcard[] {
  const parsed = matter(rawSource);
  const cards: ExtractedFlashcard[] = [];
  let order = 1;

  // 1. Frontmatter flashcards: [{ front, back }] or [{ q, a }]
  const fmCards = parsed.data?.flashcards;
  if (Array.isArray(fmCards)) {
    for (const item of fmCards) {
      if (!item || typeof item !== "object") continue;
      const obj = item as Record<string, unknown>;
      const rawFront = String(obj.front ?? obj.q ?? obj.question ?? "").trim();
      const rawBack = String(obj.back ?? obj.a ?? obj.answer ?? "").trim();
      if (!rawFront || !rawBack) continue;
      const front = cleanFlashcardText(rawFront);
      const back = cleanFlashcardText(rawBack);
      cards.push({
        id: makeCardId(notePath, order, front),
        front,
        back,
        callout_type: "frontmatter",
        order: order++,
      });
    }
  }

  // 2. Callout flashcards outside fenced code blocks
  const lines = parsed.content.split(/\r?\n/);
  let inFence = false;
  let fenceChar = "";

  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trimStart();

    if (/^(```|~~~)/.test(trimmed)) {
      const marker = trimmed.slice(0, 3);
      if (!inFence) {
        inFence = true;
        fenceChar = marker;
      } else if (marker === fenceChar) {
        inFence = false;
        fenceChar = "";
      }
      i += 1;
      continue;
    }

    if (inFence) {
      i += 1;
      continue;
    }

    const headerMatch = line.match(
      /^\s*>\s*\[!([a-zA-Z0-9_-]+)\]([+-])?(?:\s+(.*))?$/
    );
    if (!headerMatch) {
      i += 1;
      continue;
    }

    const calloutType = headerMatch[1].toLowerCase();
    const customTitle = (headerMatch[3] || "").trim();

    // Collect contiguous blockquote lines belonging to this callout
    const bodyLines: string[] = [];
    i += 1;
    while (i < lines.length && /^\s*>/.test(lines[i])) {
      const stripped = lines[i].replace(/^\s*>\s?/, "");
      bodyLines.push(stripped);
      i += 1;
    }

    if (!FLASHCARD_CALLOUT_TYPES.has(calloutType)) {
      continue;
    }

    let front = cleanFlashcardText(customTitle);
    let back = cleanFlashcardText(bodyLines.join("\n"));

    if (!front && bodyLines.length > 1) {
      front = cleanFlashcardText(bodyLines[0]);
      back = cleanFlashcardText(bodyLines.slice(1).join("\n"));
    }

    if (!front || !back) continue;

    cards.push({
      id: makeCardId(notePath, order, front),
      front,
      back,
      callout_type: calloutType as "flashcard" | "question" | "faq",
      order: order++,
    });
  }

  return cards;
}

export async function listPermittedFoldersForUser(
  ctx: PrincipalContext
): Promise<PermittedFolderOption[]> {
  const repos = await getAuthorizedRepositoriesWithCounts(ctx);
  const results: PermittedFolderOption[] = [];

  for (const repo of repos) {
    const { flatFiles } = await getAuthorizedTreeForRepo(repo.id, ctx);
    const countsByFolder = new Map<string, number>();

    for (const file of flatFiles) {
      const ext = path.posix.extname(file.path).toLowerCase();
      if (![".md", ".markdown", ".mdx"].includes(ext)) continue;

      const segments = file.path.split("/");
      segments.pop(); // remove filename
      let cur = "";
      for (const seg of segments) {
        cur = cur ? `${cur}/${seg}` : seg;
        countsByFolder.set(cur, (countsByFolder.get(cur) || 0) + 1);
      }
    }

    for (const [folderPath, noteCount] of countsByFolder.entries()) {
      if (isPathExcludedByFolders(folderPath, ctx.excludedFolders)) continue;
      results.push({
        repositoryId: repo.id,
        repoSlug: repo.slug,
        repoName: repo.name,
        folderPath,
        noteCount,
      });
    }
  }

  return results;
}

export async function listGoalFolderMappings(
  userId: string,
  dbClient?: DbClient
): Promise<GoalFolderMappingRecord[]> {
  const db = dbClient || getDb();
  const rows = await db.query<{
    id: string;
    goal_id: string;
    goal_name: string | null;
    repository_id: string;
    repo_slug: string;
    repo_name: string;
    folder_path: string;
    created_at: string;
  }>(
    `SELECT m.id, m.goal_id, g.name AS goal_name,
            m.repository_id, r.slug AS repo_slug, r.name AS repo_name,
            m.folder_path, m.created_at
     FROM study_goal_folder_mappings m
     JOIN repositories r ON r.id = m.repository_id
     LEFT JOIN study_goals g ON g.user_id = m.user_id AND g.id = m.goal_id
     WHERE m.user_id = $1
     ORDER BY m.created_at ASC, m.folder_path ASC`,
    [userId]
  );

  return rows.map((r) => ({
    id: r.id,
    goalId: r.goal_id,
    goalName: r.goal_name || r.goal_id,
    repositoryId: r.repository_id,
    repoSlug: r.repo_slug,
    repoName: r.repo_name,
    folderPath: r.folder_path,
    createdAt: r.created_at,
  }));
}

export async function addGoalFolderMapping(
  userId: string,
  goalId: string,
  repositoryId: string,
  folderPath: string,
  dbClient?: DbClient
): Promise<{ id: string; goalId: string; repositoryId: string; folderPath: string }> {
  const db = dbClient || getDb();
  const cleanFolder = normalizeRepoPath(folderPath).replace(/^\/+|\/+$/g, "");
  const now = new Date().toISOString();
  const existing = await db.get<{ id: string }>(
    `SELECT id FROM study_goal_folder_mappings
     WHERE user_id = $1 AND goal_id = $2 AND repository_id = $3 AND folder_path = $4 LIMIT 1`,
    [userId, goalId, repositoryId, cleanFolder]
  );
  if (existing) {
    return { id: existing.id, goalId, repositoryId, folderPath: cleanFolder };
  }

  const id = crypto.randomUUID();
  await db.run(
    `INSERT INTO study_goal_folder_mappings (
       id, user_id, goal_id, repository_id, folder_path, created_at
     ) VALUES ($1, $2, $3, $4, $5, $6)`,
    [id, userId, goalId, repositoryId, cleanFolder, now]
  );
  return { id, goalId, repositoryId, folderPath: cleanFolder };
}

export async function removeGoalFolderMapping(
  userId: string,
  mappingId: string,
  dbClient?: DbClient
): Promise<boolean> {
  const db = dbClient || getDb();
  const existing = await db.get<{ id: string }>(
    `SELECT id FROM study_goal_folder_mappings WHERE id = $1 AND user_id = $2 LIMIT 1`,
    [mappingId, userId]
  );
  if (!existing) return false;
  await db.run(
    `DELETE FROM study_goal_folder_mappings WHERE id = $1 AND user_id = $2`,
    [mappingId, userId]
  );
  return true;
}

export async function computeQuickFlashcardsVersion(
  userId: string,
  dbClient?: DbClient
): Promise<string> {
  const db = dbClient || getDb();
  const rows = await db.query<{
    id: string;
    goal_id: string;
    folder_path: string;
    last_commit_sha: string | null;
  }>(
    `SELECT m.id, m.goal_id, m.folder_path, r.last_commit_sha
     FROM study_goal_folder_mappings m
     JOIN repositories r ON r.id = m.repository_id
     WHERE m.user_id = $1
     ORDER BY m.id ASC`,
    [userId]
  );

  if (rows.length === 0) return "empty";

  const reviewRow = await db.get<{ latest_at: string | null }>(
    `SELECT MAX(updated_at) AS latest_at FROM study_flashcard_reviews WHERE user_id = $1`,
    [userId]
  );

  const signature = JSON.stringify({
    mappings: rows.map((r) => `${r.id}:${r.goal_id}:${r.folder_path}:${r.last_commit_sha || ""}`),
    rev: reviewRow?.latest_at || "",
  });

  return crypto.createHash("sha256").update(signature).digest("hex").slice(0, 16);
}

interface MutableFolderBuilder {
  name: string;
  path: string;
  fullPath: string;
  foldersMap: Map<string, MutableFolderBuilder>;
  folderOrder: string[];
  notes: KindleFlashcardNoteNode[];
  cardCount: number;
}

function finalizeFolderBuilder(node: MutableFolderBuilder): KindleFlashcardFolderNode {
  const subFolders = node.folderOrder
    .map((k) => node.foldersMap.get(k)!)
    .map(finalizeFolderBuilder);
  const totalCards =
    node.notes.reduce((sum, n) => sum + n.card_count, 0) +
    subFolders.reduce((sum, f) => sum + f.card_count, 0);

  return {
    name: node.name,
    path: node.path,
    full_path: node.fullPath,
    card_count: totalCards,
    folders: subFolders,
    notes: node.notes,
  };
}

export async function buildKindleFlashcardsPayload(
  userId: string,
  options: { goalId?: string } = {},
  dbClient?: DbClient
): Promise<KindleFlashcardsPayload> {
  const db = dbClient || getDb();
  const user = await getUserById(userId);
  if (!user) {
    return {
      ok: true,
      generated_at: new Date().toISOString(),
      version_hash: "empty",
      total_goals: 0,
      total_notes: 0,
      total_cards: 0,
      goals: [],
    };
  }

  const ctx = toPrincipalContext(user);
  const [allMappings, reviewRows] = await Promise.all([
    listGoalFolderMappings(userId, db),
    db.query<{
      card_id: string;
      rating: string;
      repetitions: number;
      interval_days: number;
      ease_factor: number;
      last_reviewed_at: string | null;
      next_review_at: string | null;
    }>(
      `SELECT card_id, rating, repetitions, interval_days, ease_factor, last_reviewed_at, next_review_at
       FROM study_flashcard_reviews WHERE user_id = $1`,
      [userId]
    ),
  ]);

  const reviewsByCard = new Map(
    reviewRows.map((r) => [
      r.card_id,
      {
        rating: r.rating,
        repetitions: Number(r.repetitions),
        interval_days: Number(r.interval_days),
        ease_factor: Number(r.ease_factor),
        last_reviewed_at: r.last_reviewed_at,
        next_review_at: r.next_review_at,
      },
    ])
  );

  const filteredMappings = options.goalId
    ? allMappings.filter((m) => m.goalId === options.goalId)
    : allMappings;

  if (filteredMappings.length === 0) {
    return {
      ok: true,
      generated_at: new Date().toISOString(),
      version_hash: "empty",
      total_goals: 0,
      total_notes: 0,
      total_cards: 0,
      goals: [],
    };
  }

  // Group mappings by goalId
  const mappingsByGoal = new Map<string, GoalFolderMappingRecord[]>();
  for (const m of filteredMappings) {
    const list = mappingsByGoal.get(m.goalId) || [];
    list.push(m);
    mappingsByGoal.set(m.goalId, list);
  }

  // Cache authorized tree and note titles per repositoryId
  const treeCache = new Map<string, TreeNode[]>();
  const titleCache = new Map<string, Map<string, string>>();
  const distinctRepoIds = Array.from(new Set(filteredMappings.map((m) => m.repositoryId)));
  await Promise.all(
    distinctRepoIds.map(async (repoId) => {
      const [{ flatFiles }, nodeRows] = await Promise.all([
        getAuthorizedTreeForRepo(repoId, ctx),
        db.query<{ path: string; title: string | null }>(
          `SELECT path, title FROM repo_nodes WHERE repository_id = $1 AND node_type = 'FILE'`,
          [repoId]
        ),
      ]);
      treeCache.set(repoId, flatFiles);
      const tMap = new Map<string, string>();
      for (const nr of nodeRows) {
        if (nr.title) tMap.set(nr.path, nr.title);
      }
      titleCache.set(repoId, tMap);
    })
  );

  // Cache extracted cards per repositoryId::path
  const fileCardCache = new Map<string, ExtractedFlashcard[]>();
  const goalsOut: KindleFlashcardsGoalBundle[] = [];
  let totalNotesAll = 0;
  let totalCardsAll = 0;

  for (const [goalId, goalMappings] of mappingsByGoal.entries()) {
    const goalName = goalMappings[0].goalName;
    const includeMappedRootName = goalMappings.length > 1;
    const seenFilesInGoal = new Set<string>();

    const rootBuilder: MutableFolderBuilder = {
      name: goalName,
      path: "",
      fullPath: "",
      foldersMap: new Map(),
      folderOrder: [],
      notes: [],
      cardCount: 0,
    };

    let goalCardCount = 0;
    let goalNoteCount = 0;

    for (const mapping of goalMappings) {
      const files = treeCache.get(mapping.repositoryId) || [];
      const prefix = mapping.folderPath;

      for (const file of files) {
        const ext = path.posix.extname(file.path).toLowerCase();
        if (![".md", ".markdown", ".mdx"].includes(ext)) continue;

        const matchesFolder =
          !prefix ||
          file.path === prefix ||
          file.path.startsWith(`${prefix}/`);
        if (!matchesFolder) continue;

        const dedupeKey = `${mapping.repositoryId}::${file.path}`;
        if (seenFilesInGoal.has(dedupeKey)) continue;
        seenFilesInGoal.add(dedupeKey);

        let extracted = fileCardCache.get(dedupeKey);
        if (!extracted) {
          const safe = readRepoFileSafe(mapping.repositoryId, file.path);
          if (!safe) continue;
          extracted = extractFlashcardsFromMarkdown(
            safe.buffer.toString("utf8"),
            file.path
          );
          fileCardCache.set(dedupeKey, extracted);
        }
        if (extracted.length === 0) continue;

        const cardsWithReview: KindleFlashcardItem[] = extracted.map((c) => {
          const rev = reviewsByCard.get(c.id);
          return rev ? { ...c, review: rev } : c;
        });

        let relPath = prefix ? file.path.slice(prefix.length + 1) : file.path;
        if (includeMappedRootName && prefix) {
          const baseFolder = path.posix.basename(prefix);
          relPath = `${baseFolder}/${relPath}`;
        }

        const relParts = relPath.split("/");
        relParts.pop(); // folder parts only

        const noteTitle =
          titleCache.get(mapping.repositoryId)?.get(file.path) ||
          file.name.replace(/\.(md|markdown|mdx)$/i, "");

        const noteNode: KindleFlashcardNoteNode = {
          title: noteTitle,
          path: file.path,
          relative_path: relPath,
          repo_slug: mapping.repoSlug,
          card_count: cardsWithReview.length,
          cards: cardsWithReview,
        };

        // Insert into nested folder tree preserving natural order
        let cursor = rootBuilder;
        let builtRel = "";
        const fullPrefix =
          includeMappedRootName && prefix
            ? path.posix.dirname(prefix)
            : prefix;

        for (const seg of relParts) {
          builtRel = builtRel ? `${builtRel}/${seg}` : seg;
          let child = cursor.foldersMap.get(seg);
          if (!child) {
            child = {
              name: seg,
              path: builtRel,
              fullPath: fullPrefix && fullPrefix !== "." ? `${fullPrefix}/${builtRel}` : builtRel,
              foldersMap: new Map(),
              folderOrder: [],
              notes: [],
              cardCount: 0,
            };
            cursor.foldersMap.set(seg, child);
            cursor.folderOrder.push(seg);
          }
          cursor = child;
        }

        cursor.notes.push(noteNode);
        goalCardCount += cardsWithReview.length;
        goalNoteCount += 1;
      }
    }

    const finalizedRoot = finalizeFolderBuilder(rootBuilder);
    goalsOut.push({
      goal_id: goalId,
      goal_name: goalName,
      mapped_folders: goalMappings.map((m) => ({
        mapping_id: m.id,
        repo_slug: m.repoSlug,
        repo_name: m.repoName,
        folder_path: m.folderPath,
      })),
      card_count: goalCardCount,
      note_count: goalNoteCount,
      folders: finalizedRoot.folders,
      notes: finalizedRoot.notes,
    });

    totalNotesAll += goalNoteCount;
    totalCardsAll += goalCardCount;
  }

  const hashBase = JSON.stringify(
    goalsOut.map((g) => ({
      id: g.goal_id,
      c: g.card_count,
      f: g.folders,
      n: g.notes,
    }))
  );
  const versionHash = crypto
    .createHash("sha256")
    .update(hashBase)
    .digest("hex")
    .slice(0, 16);

  return {
    ok: true,
    generated_at: new Date().toISOString(),
    version_hash: versionHash,
    total_goals: goalsOut.length,
    total_notes: totalNotesAll,
    total_cards: totalCardsAll,
    goals: goalsOut,
  };
}

export async function recordKindleFlashcardReviews(
  userId: string,
  deviceId: string,
  reviews: Array<{
    card_id: string;
    rating: string;
    repetitions?: number;
    interval_days?: number;
    ease_factor?: number;
    last_reviewed_at?: string | null;
    next_review_at?: string | null;
  }>,
  dbClient?: DbClient
): Promise<{ savedCount: number }> {
  const db = dbClient || getDb();
  const now = new Date().toISOString();

  await db.transaction(async (tx) => {
    for (const r of reviews) {
      await tx.run(
        `INSERT INTO study_flashcard_reviews (
           user_id, card_id, device_id, rating, repetitions, interval_days,
           ease_factor, last_reviewed_at, next_review_at, updated_at
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
         ON CONFLICT (user_id, card_id) DO UPDATE SET
           device_id = EXCLUDED.device_id,
           rating = EXCLUDED.rating,
           repetitions = EXCLUDED.repetitions,
           interval_days = EXCLUDED.interval_days,
           ease_factor = EXCLUDED.ease_factor,
           last_reviewed_at = EXCLUDED.last_reviewed_at,
           next_review_at = EXCLUDED.next_review_at,
           updated_at = EXCLUDED.updated_at`,
        [
          userId,
          r.card_id,
          deviceId,
          r.rating,
          r.repetitions ?? 0,
          r.interval_days ?? 1,
          r.ease_factor ?? 2.5,
          r.last_reviewed_at ?? now,
          r.next_review_at ?? null,
          now,
        ]
      );
    }
  });

  return { savedCount: reviews.length };
}

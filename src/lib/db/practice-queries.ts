import crypto from "node:crypto";
import { getDb, type DbClient } from "./index";
import {
  getAccessRulesForRepo,
  getAuthorizedRepositoriesWithCounts,
  getRepoNodes,
  getRepositoryBySlug,
  recordQuizSession,
} from "./queries";
import {
  buildPrunedTree,
  evaluatePathAccess,
  type PrincipalContext,
} from "@/lib/acl/engine";
import { computeNextSm2State } from "@/lib/quiz/sm2";
import type { TreeNode } from "@/lib/types";

function toIdArray(val: unknown): string[] {
  if (Array.isArray(val)) {
    return val.map((v) => String(v).trim()).filter(Boolean);
  }
  if (typeof val === "string" && val.trim().length > 0) {
    return val
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
  }
  return [];
}

export function extractQuizLinkIds(frontmatter: Record<string, unknown>): {
  subUnitIds: string[];
  unitIds: string[];
} {
  const subUnitIds = Array.from(
    new Set([
      ...toIdArray(frontmatter.quiz_sub_unit_ids),
      ...toIdArray(frontmatter.mockexam_sub_unit_ids),
    ])
  );
  const unitIds = Array.from(
    new Set([
      ...toIdArray(frontmatter.quiz_unit_ids),
      ...toIdArray(frontmatter.mockexam_unit_ids),
    ])
  );
  return { subUnitIds, unitIds };
}

export interface QuizNoteMeta {
  path: string;
  title: string;
  questionCount: number;
  subUnitIds: string[];
  unitIds: string[];
}

export interface QuizRepoTree {
  id: string;
  slug: string;
  name: string;
  tree: TreeNode[];
  noteMetaMap: Record<string, QuizNoteMeta>;
  totalNotes: number;
}

export async function getAuthorizedQuizNotesTrees(
  ctx: PrincipalContext
): Promise<{ repos: QuizRepoTree[] }> {
  const db = getDb();
  const [repos, topicRows, unitRows] = await Promise.all([
    getAuthorizedRepositoriesWithCounts(ctx),
    db.query<{ topic_id: string; unit_id: string; cnt: number }>(
      `SELECT topic_id, unit_id, COUNT(*) as cnt FROM quiz_questions GROUP BY topic_id, unit_id`
    ),
    db.query<{ id: string; topic_id: string }>(
      `SELECT id, topic_id FROM quiz_questions`
    ),
  ]);

  // Build exact count maps (by topic and by unit) without double-counting overlapping IDs
  const questionIdsByTopic = new Map<string, string[]>();
  const questionIdsByUnit = new Map<string, string[]>();
  for (const r of topicRows) {
    // Keep reference to ensure maps exist
    if (!questionIdsByTopic.has(r.topic_id)) {
      questionIdsByTopic.set(r.topic_id, []);
    }
    if (!questionIdsByUnit.has(r.unit_id)) {
      questionIdsByUnit.set(r.unit_id, []);
    }
  }
  const unitByTopic = new Map<string, string>();
  for (const r of topicRows) {
    unitByTopic.set(r.topic_id, r.unit_id);
  }
  for (const q of unitRows) {
    const tList = questionIdsByTopic.get(q.topic_id) ?? [];
    tList.push(q.id);
    questionIdsByTopic.set(q.topic_id, tList);

    const uId = unitByTopic.get(q.topic_id);
    if (uId) {
      const uList = questionIdsByUnit.get(uId) ?? [];
      uList.push(q.id);
      questionIdsByUnit.set(uId, uList);
    }
  }

  const outRepos: QuizRepoTree[] = [];

  for (const repo of repos) {
    const [nodes, rules] = await Promise.all([
      getRepoNodes(repo.id),
      getAccessRulesForRepo(repo.id),
    ]);

    const noteMetaMap: Record<string, QuizNoteMeta> = {};
    const quizFileNodes = [];

    for (const node of nodes) {
      if (node.nodeType !== "FILE") continue;
      if (!evaluatePathAccess(ctx, rules, node.path, "READ").allowed) continue;

      const { subUnitIds, unitIds } = extractQuizLinkIds(node.frontmatter);
      if (subUnitIds.length === 0 && unitIds.length === 0) continue;

      const distinctQIds = new Set<string>();
      for (const tid of subUnitIds) {
        for (const qid of questionIdsByTopic.get(tid) ?? []) {
          distinctQIds.add(qid);
        }
      }
      for (const uid of unitIds) {
        for (const qid of questionIdsByUnit.get(uid) ?? []) {
          distinctQIds.add(qid);
        }
      }

      if (distinctQIds.size === 0) continue;

      quizFileNodes.push(node);
      noteMetaMap[node.path] = {
        path: node.path,
        title: node.title || node.name,
        questionCount: distinctQIds.size,
        subUnitIds,
        unitIds,
      };
    }

    if (quizFileNodes.length === 0) continue;

    const tree = buildPrunedTree(quizFileNodes, ctx, rules);
    outRepos.push({
      id: repo.id,
      slug: repo.slug,
      name: repo.name,
      tree,
      noteMetaMap,
      totalNotes: quizFileNodes.length,
    });
  }

  return { repos: outRepos };
}

function shuffleArray<T>(items: T[]): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export async function buildCustomPracticeSession(params: {
  ctx: PrincipalContext;
  selections: Array<{ repoSlug: string; path: string }>;
  count?: number;
  shuffle?: boolean;
}) {
  const db = getDb();
  const subUnitSet = new Set<string>();
  const unitSet = new Set<string>();
  const verifiedNotes: Array<{ repoId: string; repoSlug: string; path: string; title: string }> = [];

  const repoCache = new Map<string, Awaited<ReturnType<typeof getRepositoryBySlug>>>();
  const nodesCache = new Map<string, Awaited<ReturnType<typeof getRepoNodes>>>();
  const rulesCache = new Map<string, Awaited<ReturnType<typeof getAccessRulesForRepo>>>();

  for (const sel of params.selections) {
    let repo = repoCache.get(sel.repoSlug);
    if (repo === undefined) {
      repo = await getRepositoryBySlug(sel.repoSlug);
      repoCache.set(sel.repoSlug, repo);
    }
    if (!repo) continue;

    let rules = rulesCache.get(repo.id);
    if (!rules) {
      rules = await getAccessRulesForRepo(repo.id);
      rulesCache.set(repo.id, rules);
    }
    if (!evaluatePathAccess(params.ctx, rules, sel.path, "READ").allowed) {
      continue;
    }

    let nodes = nodesCache.get(repo.id);
    if (!nodes) {
      nodes = await getRepoNodes(repo.id);
      nodesCache.set(repo.id, nodes);
    }
    const node = nodes.find((n) => n.path === sel.path && n.nodeType === "FILE");
    if (!node) continue;

    const { subUnitIds, unitIds } = extractQuizLinkIds(node.frontmatter);
    for (const id of subUnitIds) subUnitSet.add(id);
    for (const id of unitIds) unitSet.add(id);
    verifiedNotes.push({
      repoId: repo.id,
      repoSlug: repo.slug,
      path: node.path,
      title: node.title || node.name,
    });
  }

  const subUnitIds = Array.from(subUnitSet);
  const unitIds = Array.from(unitSet);
  const clauses: string[] = [];
  const queryParams: unknown[] = [];
  let idx = 1;

  if (subUnitIds.length > 0) {
    const ph = subUnitIds.map(() => `$${idx++}`).join(", ");
    clauses.push(`q.topic_id IN (${ph})`);
    queryParams.push(...subUnitIds);
  }
  if (unitIds.length > 0) {
    const ph = unitIds.map(() => `$${idx++}`).join(", ");
    clauses.push(`q.unit_id IN (${ph})`);
    queryParams.push(...unitIds);
  }

  if (clauses.length === 0) {
    return {
      totalAvailable: 0,
      returnedCount: 0,
      selectedNotes: verifiedNotes,
      questions: [],
    };
  }

  const rows = await db.query<{
    id: string;
    topic_id: string;
    unit_id: string;
    stem: string;
    option_a: string;
    option_b: string;
    option_c: string;
    option_d: string;
    correct_option_key: string;
    explanation: string | null;
    topic_title: string;
    unit_title: string;
  }>(
    `SELECT DISTINCT q.id, q.topic_id, q.unit_id, q.stem, q.option_a, q.option_b, q.option_c, q.option_d,
            q.correct_option_key, q.explanation,
            t.title as topic_title, u.title as unit_title
     FROM quiz_questions q
     INNER JOIN quiz_topics t ON t.id = q.topic_id
     INNER JOIN quiz_units u ON u.id = q.unit_id
     WHERE ${clauses.join(" OR ")}`,
    queryParams
  );

  const ordered = params.shuffle !== false ? shuffleArray(rows) : rows;
  const sliced =
    params.count && params.count > 0 ? ordered.slice(0, params.count) : ordered;

  return {
    totalAvailable: rows.length,
    returnedCount: sliced.length,
    selectedNotes: verifiedNotes,
    questions: sliced.map((r) => ({
      id: r.id,
      unit_id: r.unit_id,
      unit_title: r.unit_title,
      sub_unit_id: r.topic_id,
      sub_unit_title: r.topic_title,
      stem: r.stem,
      options: [
        { key: "A", text: r.option_a },
        { key: "B", text: r.option_b },
        { key: "C", text: r.option_c },
        { key: "D", text: r.option_d },
      ].filter((o) => o.text.length > 0),
      correct_option_key: r.correct_option_key,
      explanation: r.explanation,
    })),
  };
}

export async function captureMistakesToErrorNotebookTx(
  tx: DbClient,
  userId: string,
  missedQuestionIds: string[],
  nowIso: string
): Promise<number> {
  const uniqueIds = Array.from(new Set(missedQuestionIds.filter(Boolean)));
  if (uniqueIds.length === 0) return 0;

  const ph = uniqueIds.map((_, i) => `$${i + 2}`).join(", ");
  const existingRows = await tx.query<{
    id: string;
    question_id: string;
    consecutive_correct: number;
    repetitions: number;
    interval_days: number;
    ease_factor: number;
    times_missed: number;
  }>(
    `SELECT id, question_id, consecutive_correct, repetitions, interval_days, ease_factor, times_missed
     FROM error_notebook_entries
     WHERE user_id = $1 AND question_id IN (${ph})`,
    [userId, ...uniqueIds]
  );

  const existingMap = new Map(existingRows.map((r) => [r.question_id, r]));
  const nowDate = new Date(nowIso);

  for (const qid of uniqueIds) {
    const prev = existingMap.get(qid);
    const nextSm2 = computeNextSm2State({
      previous: {
        consecutiveCorrect: Number(prev?.consecutive_correct ?? 0),
        repetitions: Number(prev?.repetitions ?? 0),
        intervalDays: Number(prev?.interval_days ?? 1),
        easeFactor: Number(prev?.ease_factor ?? 2.5),
      },
      isCorrect: false,
      immediateIfWrong: true,
      now: nowDate,
    });

    if (prev) {
      await tx.run(
        `UPDATE error_notebook_entries
         SET status = $1,
             consecutive_correct = $2,
             repetitions = $3,
             interval_days = $4,
             ease_factor = $5,
             times_missed = $6,
             last_missed_at = $7,
             next_review_at = $8,
             updated_at = $9
         WHERE id = $10`,
        [
          nextSm2.status,
          nextSm2.consecutiveCorrect,
          nextSm2.repetitions,
          nextSm2.intervalDays,
          nextSm2.easeFactor,
          Number(prev.times_missed || 0) + 1,
          nowIso,
          nextSm2.nextReviewAt,
          nowIso,
          prev.id,
        ]
      );
    } else {
      await tx.run(
        `INSERT INTO error_notebook_entries (
           id, user_id, question_id, status, consecutive_correct, repetitions,
           interval_days, ease_factor, times_missed, last_missed_at, last_reviewed_at,
           next_review_at, created_at, updated_at
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 1, $9, NULL, $10, $11, $12)`,
        [
          crypto.randomUUID(),
          userId,
          qid,
          nextSm2.status,
          nextSm2.consecutiveCorrect,
          nextSm2.repetitions,
          nextSm2.intervalDays,
          nextSm2.easeFactor,
          nowIso,
          nextSm2.nextReviewAt,
          nowIso,
          nowIso,
        ]
      );
    }
  }

  return uniqueIds.length;
}

export async function getErrorNotebookSummary(userId: string): Promise<{
  dueCount: number;
  reviewCount: number;
  masteredCount: number;
}> {
  const db = getDb();
  const nowIso = new Date().toISOString();
  const row = await db.get<{
    due_count: number;
    review_count: number;
    mastered_count: number;
  }>(
    `SELECT
       SUM(CASE WHEN status = 'REVIEW' AND next_review_at <= $2 THEN 1 ELSE 0 END) as due_count,
       SUM(CASE WHEN status = 'REVIEW' THEN 1 ELSE 0 END) as review_count,
       SUM(CASE WHEN status = 'MASTERED' THEN 1 ELSE 0 END) as mastered_count
     FROM error_notebook_entries
     WHERE user_id = $1`,
    [userId, nowIso]
  );

  return {
    dueCount: Number(row?.due_count || 0),
    reviewCount: Number(row?.review_count || 0),
    masteredCount: Number(row?.mastered_count || 0),
  };
}

export interface ErrorNotebookEntryView {
  id: string;
  questionId: string;
  status: "REVIEW" | "MASTERED";
  consecutiveCorrect: number;
  repetitions: number;
  intervalDays: number;
  easeFactor: number;
  timesMissed: number;
  lastMissedAt: string;
  lastReviewedAt: string | null;
  nextReviewAt: string;
  isDue: boolean;
  stem: string;
  options: Array<{ key: string; text: string }>;
  correctOptionKey: string;
  explanation: string | null;
  topicTitle: string;
  unitTitle: string;
  examTitle: string;
}

export async function listErrorNotebookEntries(params: {
  userId: string;
  filter?: "due" | "review" | "mastered" | "all";
}): Promise<ErrorNotebookEntryView[]> {
  const db = getDb();
  const nowIso = new Date().toISOString();
  const filter = params.filter ?? "all";

  let whereExtra = "";
  const queryParams: unknown[] = [params.userId];
  if (filter === "due") {
    whereExtra = " AND e.status = 'REVIEW' AND e.next_review_at <= $2";
    queryParams.push(nowIso);
  } else if (filter === "review") {
    whereExtra = " AND e.status = 'REVIEW'";
  } else if (filter === "mastered") {
    whereExtra = " AND e.status = 'MASTERED'";
  }

  const rows = await db.query<{
    id: string;
    question_id: string;
    status: string;
    consecutive_correct: number;
    repetitions: number;
    interval_days: number;
    ease_factor: number;
    times_missed: number;
    last_missed_at: string;
    last_reviewed_at: string | null;
    next_review_at: string;
    stem: string;
    option_a: string;
    option_b: string;
    option_c: string;
    option_d: string;
    correct_option_key: string;
    explanation: string | null;
    topic_title: string;
    unit_title: string;
    exam_title: string;
  }>(
    `SELECT e.id, e.question_id, e.status, e.consecutive_correct, e.repetitions,
            e.interval_days, e.ease_factor, e.times_missed, e.last_missed_at,
            e.last_reviewed_at, e.next_review_at,
            q.stem, q.option_a, q.option_b, q.option_c, q.option_d,
            q.correct_option_key, q.explanation,
            t.title as topic_title, u.title as unit_title, ex.title as exam_title
     FROM error_notebook_entries e
     INNER JOIN quiz_questions q ON q.id = e.question_id
     INNER JOIN quiz_topics t ON t.id = q.topic_id
     INNER JOIN quiz_units u ON u.id = q.unit_id
     INNER JOIN quiz_exams ex ON ex.id = u.exam_id
     WHERE e.user_id = $1${whereExtra}
     ORDER BY CASE WHEN e.status = 'REVIEW' THEN 0 ELSE 1 END ASC, e.next_review_at ASC`,
    queryParams
  );

  return rows.map((r) => ({
    id: r.id,
    questionId: r.question_id,
    status: r.status === "MASTERED" ? "MASTERED" : "REVIEW",
    consecutiveCorrect: Number(r.consecutive_correct || 0),
    repetitions: Number(r.repetitions || 0),
    intervalDays: Number(r.interval_days || 1),
    easeFactor: Number(r.ease_factor || 2.5),
    timesMissed: Number(r.times_missed || 1),
    lastMissedAt: r.last_missed_at,
    lastReviewedAt: r.last_reviewed_at,
    nextReviewAt: r.next_review_at,
    isDue: r.status === "REVIEW" && r.next_review_at <= nowIso,
    stem: r.stem,
    options: [
      { key: "A", text: r.option_a },
      { key: "B", text: r.option_b },
      { key: "C", text: r.option_c },
      { key: "D", text: r.option_d },
    ].filter((o) => o.text.length > 0),
    correctOptionKey: r.correct_option_key,
    explanation: r.explanation,
    topicTitle: r.topic_title,
    unitTitle: r.unit_title,
    examTitle: r.exam_title,
  }));
}

export async function recordErrorNotebookReview(params: {
  userId: string;
  questionId: string;
  selectedOptionKey: string;
  quality?: number;
}) {
  const db = getDb();
  const qRow = await db.get<{ id: string; correct_option_key: string }>(
    `SELECT id, correct_option_key FROM quiz_questions WHERE id = $1 LIMIT 1`,
    [params.questionId]
  );
  if (!qRow) {
    throw new Error("Question not found");
  }

  const entry = await db.get<{
    id: string;
    status: string;
    consecutive_correct: number;
    repetitions: number;
    interval_days: number;
    ease_factor: number;
    times_missed: number;
  }>(
    `SELECT id, status, consecutive_correct, repetitions, interval_days, ease_factor, times_missed
     FROM error_notebook_entries
     WHERE user_id = $1 AND question_id = $2 LIMIT 1`,
    [params.userId, params.questionId]
  );

  if (!entry) {
    throw new Error("Error notebook entry not found");
  }

  const selected = params.selectedOptionKey.trim().toUpperCase();
  const expected = String(qRow.correct_option_key || "").toUpperCase();
  const isCorrect = selected === expected;
  const now = new Date();
  const nowIso = now.toISOString();

  const nextSm2 = computeNextSm2State({
    previous: {
      consecutiveCorrect: Number(entry.consecutive_correct || 0),
      repetitions: Number(entry.repetitions || 0),
      intervalDays: Number(entry.interval_days || 1),
      easeFactor: Number(entry.ease_factor || 2.5),
    },
    isCorrect,
    quality: params.quality,
    immediateIfWrong: false,
    now,
  });

  await db.transaction(async (tx) => {
    await tx.run(
      `UPDATE error_notebook_entries
       SET status = $1,
           consecutive_correct = $2,
           repetitions = $3,
           interval_days = $4,
           ease_factor = $5,
           times_missed = $6,
           last_missed_at = CASE WHEN $7 = 0 THEN $8 ELSE last_missed_at END,
           last_reviewed_at = $8,
           next_review_at = $9,
           updated_at = $8
       WHERE id = $10`,
      [
        nextSm2.status,
        nextSm2.consecutiveCorrect,
        nextSm2.repetitions,
        nextSm2.intervalDays,
        nextSm2.easeFactor,
        isCorrect ? Number(entry.times_missed || 1) : Number(entry.times_missed || 1) + 1,
        isCorrect ? 1 : 0,
        nowIso,
        nextSm2.nextReviewAt,
        entry.id,
      ]
    );

    await tx.run(
      `INSERT INTO quiz_attempts (
         id, user_id, question_id, selected_option_key, is_correct, time_spent_seconds, created_at
       ) VALUES ($1, $2, $3, $4, $5, 0, $6)`,
      [
        crypto.randomUUID(),
        params.userId,
        params.questionId,
        selected,
        isCorrect ? 1 : 0,
        nowIso,
      ]
    );
  });

  return {
    ok: true,
    isCorrect,
    correctOptionKey: expected,
    status: nextSm2.status,
    consecutiveCorrect: nextSm2.consecutiveCorrect,
    intervalDays: nextSm2.intervalDays,
    easeFactor: nextSm2.easeFactor,
    nextReviewAt: nextSm2.nextReviewAt,
    graduatedToMastered: entry.status === "REVIEW" && nextSm2.status === "MASTERED",
  };
}

export async function recordStandalonePracticeSession(params: {
  userId: string;
  repoSlug?: string;
  pathLabel: string;
  questionsAttempted: number;
  questionsCorrect: number;
}) {
  const repo = params.repoSlug
    ? await getRepositoryBySlug(params.repoSlug)
    : null;
  if (!repo) {
    // Pick first accessible repository ID for FK integrity if none specified
    const db = getDb();
    const fallbackRepo = await db.get<{ id: string }>(
      `SELECT id FROM repositories LIMIT 1`
    );
    if (!fallbackRepo) return;
    await recordQuizSession({
      userId: params.userId,
      repositoryId: fallbackRepo.id,
      path: params.pathLabel,
      questionsAttempted: params.questionsAttempted,
      questionsCorrect: params.questionsCorrect,
    });
    return;
  }
  await recordQuizSession({
    userId: params.userId,
    repositoryId: repo.id,
    path: params.pathLabel,
    questionsAttempted: params.questionsAttempted,
    questionsCorrect: params.questionsCorrect,
  });
}

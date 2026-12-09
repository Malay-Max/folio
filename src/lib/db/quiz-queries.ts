import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { getDb, type DbClient } from "./index";
import { captureMistakesToErrorNotebookTx } from "./practice-queries";

export interface QuizSeedQuestion {
  id: string;
  stem: string;
  options:
    | Array<{ key: string; text: string }>
    | { A?: string; B?: string; C?: string; D?: string };
  correctOptionKey: string;
  explanation?: string | null;
}

export interface QuizSeedTopic {
  id: string;
  title: string;
  orderIndex?: number;
  prescribedTexts?: string[];
  questions?: QuizSeedQuestion[];
}

export interface QuizSeedUnit {
  id: string;
  unitNumber?: number;
  title: string;
  paper?: string | null;
  orderIndex?: number;
  topics: QuizSeedTopic[];
}

export interface QuizSeedExam {
  id: string;
  title: string;
  slug: string;
  description?: string;
  units: QuizSeedUnit[];
}

export interface QuizSeedBundle {
  version?: number;
  generatedAt?: string;
  exams: QuizSeedExam[];
}

function extractOptionMap(rawOptions: QuizSeedQuestion["options"]): {
  A: string;
  B: string;
  C: string;
  D: string;
} {
  const map = { A: "", B: "", C: "", D: "" };
  if (Array.isArray(rawOptions)) {
    for (const opt of rawOptions) {
      const k = String(opt.key || "").toUpperCase();
      if (k === "A" || k === "B" || k === "C" || k === "D") {
        map[k] = String(opt.text ?? "");
      }
    }
  } else if (rawOptions && typeof rawOptions === "object") {
    map.A = String(rawOptions.A ?? "");
    map.B = String(rawOptions.B ?? "");
    map.C = String(rawOptions.C ?? "");
    map.D = String(rawOptions.D ?? "");
  }
  return map;
}

export async function importQuizBundle(
  bundle: QuizSeedBundle,
  options: { updateExisting?: boolean } = {}
): Promise<{
  exams: number;
  units: number;
  topics: number;
  questions: number;
}> {
  const db = getDb();
  const now = new Date().toISOString();
  const updateExisting = options.updateExisting ?? true;

  let examCount = 0;
  let unitCount = 0;
  let topicCount = 0;
  let questionCount = 0;

  await db.transaction(async (tx: DbClient) => {
    for (const exam of bundle.exams) {
      await tx.run(
        `INSERT INTO quiz_exams (id, title, slug, description, created_at)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (id) DO ${
           updateExisting
             ? "UPDATE SET title = EXCLUDED.title, slug = EXCLUDED.slug, description = EXCLUDED.description"
             : "NOTHING"
         }`,
        [exam.id, exam.title, exam.slug, exam.description ?? "", now]
      );
      examCount += 1;

      for (const unit of exam.units) {
        await tx.run(
          `INSERT INTO quiz_units (id, exam_id, unit_number, title, paper, order_index, created_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7)
           ON CONFLICT (id) DO ${
             updateExisting
               ? "UPDATE SET exam_id = EXCLUDED.exam_id, unit_number = EXCLUDED.unit_number, title = EXCLUDED.title, paper = EXCLUDED.paper, order_index = EXCLUDED.order_index"
               : "NOTHING"
           }`,
          [
            unit.id,
            exam.id,
            unit.unitNumber ?? 1,
            unit.title,
            unit.paper ?? null,
            unit.orderIndex ?? 0,
            now,
          ]
        );
        unitCount += 1;

        for (const topic of unit.topics) {
          await tx.run(
            `INSERT INTO quiz_topics (id, unit_id, title, order_index, prescribed_texts, created_at)
             VALUES ($1, $2, $3, $4, $5, $6)
             ON CONFLICT (id) DO ${
               updateExisting
                 ? "UPDATE SET unit_id = EXCLUDED.unit_id, title = EXCLUDED.title, order_index = EXCLUDED.order_index, prescribed_texts = EXCLUDED.prescribed_texts"
                 : "NOTHING"
             }`,
            [
              topic.id,
              unit.id,
              topic.title,
              topic.orderIndex ?? 0,
              JSON.stringify(topic.prescribedTexts ?? []),
              now,
            ]
          );
          topicCount += 1;

          const qs = topic.questions ?? [];
          const chunkSize = 200;
          for (let i = 0; i < qs.length; i += chunkSize) {
            const chunk = qs.slice(i, i + chunkSize);
            const valuesSql: string[] = [];
            const params: unknown[] = [];
            let pIdx = 1;

            for (const q of chunk) {
              const opts = extractOptionMap(q.options);
              valuesSql.push(
                `($${pIdx++}, $${pIdx++}, $${pIdx++}, $${pIdx++}, $${pIdx++}, $${pIdx++}, $${pIdx++}, $${pIdx++}, $${pIdx++}, $${pIdx++}, $${pIdx++})`
              );
              params.push(
                q.id,
                topic.id,
                unit.id,
                q.stem,
                opts.A,
                opts.B,
                opts.C,
                opts.D,
                String(q.correctOptionKey || "A").toUpperCase(),
                q.explanation ?? null,
                now
              );
            }

            await tx.run(
              `INSERT INTO quiz_questions (
                 id, topic_id, unit_id, stem, option_a, option_b, option_c, option_d,
                 correct_option_key, explanation, created_at
               ) VALUES ${valuesSql.join(", ")}
               ON CONFLICT (id) DO ${
                 updateExisting
                   ? "UPDATE SET topic_id = EXCLUDED.topic_id, unit_id = EXCLUDED.unit_id, stem = EXCLUDED.stem, option_a = EXCLUDED.option_a, option_b = EXCLUDED.option_b, option_c = EXCLUDED.option_c, option_d = EXCLUDED.option_d, correct_option_key = EXCLUDED.correct_option_key, explanation = EXCLUDED.explanation"
                   : "NOTHING"
               }`,
              params
            );
            questionCount += chunk.length;
          }
        }
      }
    }
  });

  return {
    exams: examCount,
    units: unitCount,
    topics: topicCount,
    questions: questionCount,
  };
}

let quizSeedSyncPromise: Promise<void> | null = null;

export async function ensureQuizSeedLoaded(): Promise<void> {
  if (quizSeedSyncPromise) return quizSeedSyncPromise;

  quizSeedSyncPromise = (async () => {
    const seedPath = path.resolve(process.cwd(), "seeds", "quiz-seed.json");
    if (!fs.existsSync(seedPath)) {
      return;
    }

    const db = getDb();
    const raw = fs.readFileSync(seedPath, "utf8");
    const bundle = JSON.parse(raw) as QuizSeedBundle;

    let expectedQuestions = 0;
    for (const ex of bundle.exams || []) {
      for (const u of ex.units || []) {
        for (const t of u.topics || []) {
          expectedQuestions += (t.questions || []).length;
        }
      }
    }

    const row = await db.get<{ cnt: number }>(
      `SELECT COUNT(*) as cnt FROM quiz_questions`
    );
    const existingCount = Number(row?.cnt || 0);

    // Sync missing quizzes when DB is empty or new seed questions were added
    if (existingCount < expectedQuestions) {
      await importQuizBundle(bundle, { updateExisting: false });
    }
  })().catch((err) => {
    quizSeedSyncPromise = null;
    throw err;
  });

  return quizSeedSyncPromise;
}

export interface QuizQuestionRow {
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
}

function shuffleInPlace<T>(arr: T[]): T[] {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export async function getQuizQuestions(params: {
  subUnitIds: string[];
  unitIds: string[];
  limit?: number;
  shuffle: boolean;
  search?: string;
}) {
  const db = getDb();
  const clauses: string[] = [];
  const queryParams: unknown[] = [];
  let idx = 1;

  if (params.subUnitIds.length > 0) {
    const ph = params.subUnitIds.map(() => `$${idx++}`).join(", ");
    clauses.push(`q.topic_id IN (${ph})`);
    queryParams.push(...params.subUnitIds);
  }
  if (params.unitIds.length > 0) {
    const ph = params.unitIds.map(() => `$${idx++}`).join(", ");
    clauses.push(`q.unit_id IN (${ph})`);
    queryParams.push(...params.unitIds);
  }

  if (clauses.length === 0) {
    return {
      generated_at: new Date().toISOString(),
      total_available: 0,
      returned_count: 0,
      questions: [],
    };
  }

  const rows = await db.query<QuizQuestionRow>(
    `SELECT q.id, q.topic_id, q.unit_id, q.stem, q.option_a, q.option_b, q.option_c, q.option_d,
            q.correct_option_key, q.explanation,
            t.title as topic_title, u.title as unit_title
     FROM quiz_questions q
     INNER JOIN quiz_topics t ON t.id = q.topic_id
     INNER JOIN quiz_units u ON u.id = q.unit_id
     WHERE ${clauses.join(" OR ")}
     ORDER BY u.order_index ASC, t.order_index ASC, q.created_at ASC`,
    queryParams
  );

  const totalAvailable = rows.length;
  const term = params.search?.trim().toLowerCase() || "";
  const filtered = term
    ? rows.filter((r) => {
        const hay = `${r.stem} ${r.option_a} ${r.option_b} ${r.option_c} ${r.option_d} ${r.explanation || ""}`.toLowerCase();
        return hay.includes(term);
      })
    : rows;
  const ordered = params.shuffle ? shuffleInPlace([...filtered]) : filtered;
  const sliced =
    params.limit && params.limit > 0 ? ordered.slice(0, params.limit) : ordered;

  const questions = sliced.map((r) => {
    const opts = [
      { key: "A", text: r.option_a },
      { key: "B", text: r.option_b },
      { key: "C", text: r.option_c },
      { key: "D", text: r.option_d },
    ].filter((o) => o.text.length > 0);

    return {
      id: r.id,
      unit_id: r.unit_id,
      unit_title: r.unit_title,
      sub_unit_id: r.topic_id,
      sub_unit_title: r.topic_title,
      sub_unit_name: r.topic_title,
      unit_name: r.unit_title,
      stem: r.stem,
      options: opts,
      correct_option_key: r.correct_option_key,
      explanation: r.explanation,
    };
  });

  return {
    generated_at: new Date().toISOString(),
    total_available: totalAvailable,
    returned_count: questions.length,
    questions,
  };
}

export async function gradeAndRecordQuizSubmission(params: {
  userId: string;
  timeSpentSeconds: number;
  negativeMarking?: number;
  answers: Array<{ question_id: string; selected_option_key: string | null }>;
}) {
  const db = getDb();
  const negativeMarking =
    typeof params.negativeMarking === "number" &&
    Number.isFinite(params.negativeMarking) &&
    params.negativeMarking >= 0
      ? params.negativeMarking
      : 0;
  const questionIds = Array.from(
    new Set(params.answers.map((a) => a.question_id).filter(Boolean))
  );

  const correctMap = new Map<string, string>();
  if (questionIds.length > 0) {
    const ph = questionIds.map((_, i) => `$${i + 1}`).join(", ");
    const rows = await db.query<{ id: string; correct_option_key: string }>(
      `SELECT id, correct_option_key FROM quiz_questions WHERE id IN (${ph})`,
      questionIds
    );
    for (const r of rows) {
      correctMap.set(r.id, String(r.correct_option_key || "").toUpperCase());
    }
  }

  let correctCount = 0;
  let incorrectCount = 0;
  let skippedCount = 0;
  const missedQuestionIds: string[] = [];
  const now = new Date().toISOString();

  await db.transaction(async (tx: DbClient) => {
    for (const ans of params.answers) {
      const expected = correctMap.get(ans.question_id);
      const selected = ans.selected_option_key
        ? ans.selected_option_key.toUpperCase()
        : null;
      let isCorrect = false;
      if (!selected) {
        skippedCount += 1;
      } else if (expected && selected === expected) {
        isCorrect = true;
        correctCount += 1;
      } else {
        incorrectCount += 1;
        if (expected) {
          missedQuestionIds.push(ans.question_id);
        }
      }

      if (expected) {
        await tx.run(
          `INSERT INTO quiz_attempts (
             id, user_id, question_id, selected_option_key, is_correct, time_spent_seconds, created_at
           ) VALUES ($1, $2, $3, $4, $5, $6, $7)`,
          [
            crypto.randomUUID(),
            params.userId,
            ans.question_id,
            selected,
            isCorrect ? 1 : 0,
            params.timeSpentSeconds,
            now,
          ]
        );
      }
    }

    await captureMistakesToErrorNotebookTx(tx, params.userId, missedQuestionIds, now);
  });

  const total = params.answers.length;
  const netScore = Number((correctCount - incorrectCount * negativeMarking).toFixed(2));
  const percentage =
    total > 0 ? Math.round((correctCount / total) * 10000) / 100 : 0;

  return {
    ok: true,
    recorded: true,
    score: netScore,
    raw_correct: correctCount,
    correct_count: correctCount,
    incorrect_count: incorrectCount,
    skipped_count: skippedCount,
    negative_marking: negativeMarking,
    captured_mistakes_count: new Set(missedQuestionIds).size,
    percentage,
  };
}

export async function getQuizSyllabus() {
  const db = getDb();
  const exams = await db.query<{
    id: string;
    title: string;
    slug: string;
    description: string;
  }>(`SELECT id, title, slug, description FROM quiz_exams ORDER BY title ASC`);

  const units = await db.query<{
    id: string;
    exam_id: string;
    unit_number: number;
    title: string;
    paper: string | null;
    order_index: number;
  }>(
    `SELECT id, exam_id, unit_number, title, paper, order_index
     FROM quiz_units ORDER BY order_index ASC, unit_number ASC`
  );

  const topics = await db.query<{
    id: string;
    unit_id: string;
    title: string;
    order_index: number;
    prescribed_texts: string;
    question_count: number;
  }>(
    `SELECT t.id, t.unit_id, t.title, t.order_index, t.prescribed_texts,
            COUNT(q.id) as question_count
     FROM quiz_topics t
     LEFT JOIN quiz_questions q ON q.topic_id = t.id
     GROUP BY t.id, t.unit_id, t.title, t.order_index, t.prescribed_texts
     ORDER BY t.order_index ASC, t.title ASC`
  );

  interface SyllabusTopic {
    id: string;
    title: string;
    orderIndex: number;
    prescribedTexts: string[];
    questionCount: number;
  }

  interface SyllabusUnit {
    id: string;
    unitNumber: number;
    title: string;
    paper: string | null;
    orderIndex: number;
    topics: SyllabusTopic[];
  }

  const topicsByUnit = new Map<string, SyllabusTopic[]>();
  for (const t of topics) {
    let prescribed: string[] = [];
    try {
      prescribed = JSON.parse(t.prescribed_texts || "[]");
    } catch {
      prescribed = [];
    }
    const list = topicsByUnit.get(t.unit_id) ?? [];
    list.push({
      id: t.id,
      title: t.title,
      orderIndex: Number(t.order_index || 0),
      prescribedTexts: prescribed,
      questionCount: Number(t.question_count || 0),
    });
    topicsByUnit.set(t.unit_id, list);
  }

  const unitsByExam = new Map<string, SyllabusUnit[]>();
  for (const u of units) {
    const list = unitsByExam.get(u.exam_id) ?? [];
    list.push({
      id: u.id,
      unitNumber: Number(u.unit_number || 1),
      title: u.title,
      paper: u.paper,
      orderIndex: Number(u.order_index || 0),
      topics: topicsByUnit.get(u.id) ?? [],
    });
    unitsByExam.set(u.exam_id, list);
  }

  return {
    exams: exams.map((e) => ({
      id: e.id,
      title: e.title,
      slug: e.slug,
      description: e.description,
      units: unitsByExam.get(e.id) ?? [],
    })),
  };
}

function slugifyQuizTitle(raw: string): string {
  return (
    raw
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || "exam"
  );
}

export async function ensureQuizSyllabusPath(params: {
  examTitle: string;
  examDescription?: string;
  paper?: string | null;
  unitTitle: string;
  unitNumber?: number;
  topicTitle: string;
  prescribedTexts?: string[];
}) {
  const db = getDb();
  const now = new Date().toISOString();

  return db.transaction(async (tx) => {
    let exam = await tx.get<{ id: string; title: string; slug: string }>(
      `SELECT id, title, slug FROM quiz_exams WHERE LOWER(title) = LOWER($1) LIMIT 1`,
      [params.examTitle.trim()]
    );
    const createdExam = !exam;
    if (!exam) {
      const id = crypto.randomUUID();
      const baseSlug = slugifyQuizTitle(params.examTitle);
      const existingSlug = await tx.get<{ id: string }>(
        `SELECT id FROM quiz_exams WHERE slug = $1 LIMIT 1`,
        [baseSlug]
      );
      const slug = existingSlug ? `${baseSlug}-${id.slice(0, 6)}` : baseSlug;
      await tx.run(
        `INSERT INTO quiz_exams (id, title, slug, description, created_at)
         VALUES ($1, $2, $3, $4, $5)`,
        [id, params.examTitle.trim(), slug, params.examDescription ?? "", now]
      );
      exam = { id, title: params.examTitle.trim(), slug };
    }

    let unit = await tx.get<{ id: string; title: string }>(
      `SELECT id, title FROM quiz_units
       WHERE exam_id = $1 AND LOWER(title) = LOWER($2) LIMIT 1`,
      [exam.id, params.unitTitle.trim()]
    );
    const createdUnit = !unit;
    if (!unit) {
      const countRow = await tx.get<{ cnt: number }>(
        `SELECT COUNT(*) as cnt FROM quiz_units WHERE exam_id = $1`,
        [exam.id]
      );
      const nextIdx = Number(countRow?.cnt || 0) + 1;
      const id = crypto.randomUUID();
      await tx.run(
        `INSERT INTO quiz_units (id, exam_id, unit_number, title, paper, order_index, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [
          id,
          exam.id,
          params.unitNumber ?? nextIdx,
          params.unitTitle.trim(),
          params.paper ?? null,
          nextIdx,
          now,
        ]
      );
      unit = { id, title: params.unitTitle.trim() };
    }

    let topic = await tx.get<{ id: string; title: string }>(
      `SELECT id, title FROM quiz_topics
       WHERE unit_id = $1 AND LOWER(title) = LOWER($2) LIMIT 1`,
      [unit.id, params.topicTitle.trim()]
    );
    const createdTopic = !topic;
    if (!topic) {
      const countRow = await tx.get<{ cnt: number }>(
        `SELECT COUNT(*) as cnt FROM quiz_topics WHERE unit_id = $1`,
        [unit.id]
      );
      const nextIdx = Number(countRow?.cnt || 0) + 1;
      const id = crypto.randomUUID();
      await tx.run(
        `INSERT INTO quiz_topics (id, unit_id, title, order_index, prescribed_texts, created_at)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [
          id,
          unit.id,
          params.topicTitle.trim(),
          nextIdx,
          JSON.stringify(params.prescribedTexts ?? []),
          now,
        ]
      );
      topic = { id, title: params.topicTitle.trim() };
    }

    return {
      examId: exam.id,
      examTitle: exam.title,
      unitId: unit.id,
      unitTitle: unit.title,
      subUnitId: topic.id,
      topicTitle: topic.title,
      created: {
        exam: createdExam,
        unit: createdUnit,
        topic: createdTopic,
      },
    };
  });
}

export async function addQuizQuestionsToTopic(params: {
  subUnitId: string;
  questions: Array<{
    id?: string;
    stem: string;
    options:
      | Array<{ key: string; text: string }>
      | { A: string; B: string; C: string; D: string };
    correctOptionKey: string;
    explanation?: string | null;
  }>;
  skipDuplicates?: boolean;
}) {
  const db = getDb();
  const topic = await db.get<{ id: string; unit_id: string }>(
    `SELECT id, unit_id FROM quiz_topics WHERE id = $1 LIMIT 1`,
    [params.subUnitId]
  );
  if (!topic) {
    throw new Error(`Topic (subUnitId) not found: ${params.subUnitId}`);
  }

  const skipDup = params.skipDuplicates ?? true;
  const now = new Date().toISOString();
  const existingStems = new Set<string>();

  if (skipDup) {
    const rows = await db.query<{ stem: string }>(
      `SELECT stem FROM quiz_questions WHERE topic_id = $1`,
      [topic.id]
    );
    for (const r of rows) {
      existingStems.add(r.stem.trim().toLowerCase());
    }
  }

  const insertedIds: string[] = [];
  let skippedCount = 0;

  await db.transaction(async (tx) => {
    for (const q of params.questions) {
      const normalizedStem = q.stem.trim().toLowerCase();
      if (skipDup && existingStems.has(normalizedStem)) {
        skippedCount += 1;
        continue;
      }
      existingStems.add(normalizedStem);

      const qid = q.id || crypto.randomUUID();
      const opts = extractOptionMap(q.options);
      await tx.run(
        `INSERT INTO quiz_questions (
           id, topic_id, unit_id, stem, option_a, option_b, option_c, option_d,
           correct_option_key, explanation, created_at
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
         ON CONFLICT (id) DO UPDATE SET
           stem = EXCLUDED.stem,
           option_a = EXCLUDED.option_a,
           option_b = EXCLUDED.option_b,
           option_c = EXCLUDED.option_c,
           option_d = EXCLUDED.option_d,
           correct_option_key = EXCLUDED.correct_option_key,
           explanation = EXCLUDED.explanation`,
        [
          qid,
          topic.id,
          topic.unit_id,
          q.stem.trim(),
          opts.A,
          opts.B,
          opts.C,
          opts.D,
          String(q.correctOptionKey || "A").toUpperCase(),
          q.explanation ?? null,
          now,
        ]
      );
      insertedIds.push(qid);
    }
  });

  return {
    subUnitId: topic.id,
    unitId: topic.unit_id,
    insertedCount: insertedIds.length,
    skippedCount,
    questionIds: insertedIds,
  };
}

import { getDb, type DbClient } from "./index";
import { slugifyTag } from "./quiz-backfill";

export interface QuestionFilterSpec {
  subjects?: string[];
  topics?: string[];
  exams?: string[];
  papers?: string[];
  tags?: string[];
  tagMatchMode?: "any" | "all";
  difficulties?: string[];
  questionTypes?: string[];
  years?: number[];
  notePaths?: string[];
  folderPaths?: string[];
  subUnitIds?: string[];
  unitIds?: string[];
  search?: string;
  userStatus?: "all" | "unattempted" | "missed_before" | "in_error_notebook";
  limit?: number;
  shuffle?: boolean;
}

export interface QueriedQuizQuestion {
  id: string;
  unitId: string | null;
  unitTitle: string;
  subUnitId: string | null;
  subUnitTitle: string;
  stem: string;
  options: Array<{ key: "A" | "B" | "C" | "D"; text: string }>;
  correct_option_key: string;
  explanation: string | null;
  subject: string | null;
  topic: string | null;
  examTag: string | null;
  paper: string | null;
  questionType: string;
  difficulty: string;
  source: string | null;
  year: number | null;
  notePath: string | null;
}

export interface FacetBucket {
  value: string;
  count: number;
}

export interface QuestionBankFacets {
  totalQuestions: number;
  exams: FacetBucket[];
  subjects: FacetBucket[];
  topics: FacetBucket[];
  tags: FacetBucket[];
  difficulties: FacetBucket[];
  questionTypes: FacetBucket[];
}

export async function queryQuizQuestions(
  userId: string,
  filter: QuestionFilterSpec,
  dbClient?: DbClient
): Promise<{ totalAvailable: number; questions: QueriedQuizQuestion[] }> {
  const db = dbClient || getDb();
  const where: string[] = [];
  const params: unknown[] = [];

  const pushParam = (val: unknown): string => {
    params.push(val);
    return `$${params.length}`;
  };

  if (filter.exams && filter.exams.length > 0) {
    const parts = filter.exams.map(
      (e) => `LOWER(COALESCE(q.exam_tag, '')) = LOWER(${pushParam(e.trim())})`
    );
    where.push(`(${parts.join(" OR ")})`);
  }

  if (filter.subjects && filter.subjects.length > 0) {
    const parts = filter.subjects.map(
      (s) => `LOWER(COALESCE(q.subject, '')) LIKE LOWER(${pushParam(`%${s.trim()}%`)})`
    );
    where.push(`(${parts.join(" OR ")})`);
  }

  if (filter.topics && filter.topics.length > 0) {
    const parts = filter.topics.map(
      (t) => `LOWER(COALESCE(q.topic, '')) LIKE LOWER(${pushParam(`%${t.trim()}%`)})`
    );
    where.push(`(${parts.join(" OR ")})`);
  }

  if (filter.papers && filter.papers.length > 0) {
    const parts = filter.papers.map(
      (p) => `LOWER(COALESCE(q.paper, '')) = LOWER(${pushParam(p.trim())})`
    );
    where.push(`(${parts.join(" OR ")})`);
  }

  if (filter.difficulties && filter.difficulties.length > 0) {
    const ph = filter.difficulties.map((d) => pushParam(d.toLowerCase()));
    where.push(`LOWER(q.difficulty) IN (${ph.join(", ")})`);
  }

  if (filter.questionTypes && filter.questionTypes.length > 0) {
    const ph = filter.questionTypes.map((qt) => pushParam(qt.toLowerCase()));
    where.push(`LOWER(q.question_type) IN (${ph.join(", ")})`);
  }

  if (filter.years && filter.years.length > 0) {
    const ph = filter.years.map((y) => pushParam(y));
    where.push(`q.year IN (${ph.join(", ")})`);
  }

  if (filter.notePaths && filter.notePaths.length > 0) {
    const ph = filter.notePaths.map((np) => pushParam(np));
    where.push(`q.note_path IN (${ph.join(", ")})`);
  }

  if (filter.folderPaths && filter.folderPaths.length > 0) {
    const parts = filter.folderPaths.map((fp) => {
      const clean = fp.replace(/^\/+|\/+$/g, "");
      return `(q.folder_path = ${pushParam(clean)} OR q.folder_path LIKE ${pushParam(`${clean}/%`)} OR q.note_path LIKE ${pushParam(`${clean}/%`)})`;
    });
    where.push(`(${parts.join(" OR ")})`);
  }

  if (
    (filter.subUnitIds && filter.subUnitIds.length > 0) ||
    (filter.unitIds && filter.unitIds.length > 0)
  ) {
    const legacyOr: string[] = [];
    if (filter.subUnitIds && filter.subUnitIds.length > 0) {
      const ph = filter.subUnitIds.map((id) => pushParam(id));
      legacyOr.push(`q.topic_id IN (${ph.join(", ")})`);
    }
    if (filter.unitIds && filter.unitIds.length > 0) {
      const ph = filter.unitIds.map((id) => pushParam(id));
      legacyOr.push(`q.unit_id IN (${ph.join(", ")})`);
    }
    where.push(`(${legacyOr.join(" OR ")})`);
  }

  if (filter.tags && filter.tags.length > 0) {
    const normTags = Array.from(
      new Set(filter.tags.map(slugifyTag).filter(Boolean))
    );
    if (normTags.length > 0) {
      if (filter.tagMatchMode === "all") {
        for (const t of normTags) {
          where.push(
            `EXISTS (SELECT 1 FROM quiz_question_tags qt WHERE qt.question_id = q.id AND qt.tag = ${pushParam(t)})`
          );
        }
      } else {
        const ph = normTags.map((t) => pushParam(t));
        where.push(
          `EXISTS (SELECT 1 FROM quiz_question_tags qt WHERE qt.question_id = q.id AND qt.tag IN (${ph.join(", ")}))`
        );
      }
    }
  }

  if (filter.search && filter.search.trim()) {
    const kw = `%${filter.search.trim()}%`;
    where.push(
      `(LOWER(q.stem) LIKE LOWER(${pushParam(kw)}) OR LOWER(COALESCE(q.explanation, '')) LIKE LOWER(${pushParam(kw)}))`
    );
  }

  if (filter.userStatus && filter.userStatus !== "all") {
    const uidPh = pushParam(userId);
    if (filter.userStatus === "unattempted") {
      where.push(
        `NOT EXISTS (SELECT 1 FROM quiz_attempts qa WHERE qa.question_id = q.id AND qa.user_id = ${uidPh})`
      );
    } else if (filter.userStatus === "missed_before") {
      where.push(
        `EXISTS (SELECT 1 FROM quiz_attempts qa WHERE qa.question_id = q.id AND qa.user_id = ${uidPh} AND qa.is_correct = 0)`
      );
    } else if (filter.userStatus === "in_error_notebook") {
      where.push(
        `EXISTS (SELECT 1 FROM error_notebook_entries en WHERE en.question_id = q.id AND en.user_id = ${uidPh} AND en.status = 'REVIEW')`
      );
    }
  }

  const whereSql = where.length > 0 ? `WHERE ${where.join(" AND ")}` : "";

  const rows = await db.query<{
    id: string;
    unit_id: string | null;
    topic_id: string | null;
    stem: string;
    option_a: string;
    option_b: string;
    option_c: string;
    option_d: string;
    correct_option_key: string;
    explanation: string | null;
    subject: string | null;
    topic: string | null;
    exam_tag: string | null;
    paper: string | null;
    question_type: string;
    difficulty: string;
    source: string | null;
    year: number | null;
    note_path: string | null;
  }>(
    `SELECT q.id, q.unit_id, q.topic_id, q.stem,
            q.option_a, q.option_b, q.option_c, q.option_d,
            q.correct_option_key, q.explanation,
            q.subject, q.topic, q.exam_tag, q.paper,
            q.question_type, q.difficulty, q.source, q.year, q.note_path
     FROM quiz_questions q
     ${whereSql}
     ORDER BY q.created_at ASC, q.id ASC`,
    params
  );

  const totalAvailable = rows.length;
  let working = rows;
  if (filter.shuffle && working.length > 1) {
    working = [...working];
    for (let i = working.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [working[i], working[j]] = [working[j], working[i]];
    }
  }

  if (filter.limit && filter.limit > 0 && working.length > filter.limit) {
    working = working.slice(0, filter.limit);
  }

  const questions: QueriedQuizQuestion[] = working.map((r) => ({
    id: r.id,
    unitId: r.unit_id,
    unitTitle: r.subject || "Question Bank",
    subUnitId: r.topic_id,
    subUnitTitle: r.topic || r.subject || "General",
    stem: r.stem,
    options: [
      { key: "A", text: r.option_a },
      { key: "B", text: r.option_b },
      { key: "C", text: r.option_c },
      { key: "D", text: r.option_d },
    ],
    correct_option_key: r.correct_option_key,
    explanation: r.explanation ?? null,
    subject: r.subject,
    topic: r.topic,
    examTag: r.exam_tag,
    paper: r.paper,
    questionType: r.question_type || "mcq",
    difficulty: r.difficulty || "medium",
    source: r.source,
    year: r.year ?? null,
    notePath: r.note_path,
  }));

  return { totalAvailable, questions };
}

export async function getQuestionBankFacets(
  dbClient?: DbClient
): Promise<QuestionBankFacets> {
  const db = dbClient || getDb();
  const [totalRow, exams, subjects, topics, tags, difficulties, questionTypes] =
    await Promise.all([
      db.get<{ cnt: number | string }>(`SELECT COUNT(*) AS cnt FROM quiz_questions`),
      db.query<{ value: string; cnt: number | string }>(
        `SELECT exam_tag AS value, COUNT(*) AS cnt FROM quiz_questions WHERE exam_tag IS NOT NULL AND exam_tag != '' GROUP BY exam_tag ORDER BY cnt DESC`
      ),
      db.query<{ value: string; cnt: number | string }>(
        `SELECT subject AS value, COUNT(*) AS cnt FROM quiz_questions WHERE subject IS NOT NULL AND subject != '' GROUP BY subject ORDER BY cnt DESC LIMIT 60`
      ),
      db.query<{ value: string; cnt: number | string }>(
        `SELECT topic AS value, COUNT(*) AS cnt FROM quiz_questions WHERE topic IS NOT NULL AND topic != '' GROUP BY topic ORDER BY cnt DESC LIMIT 100`
      ),
      db.query<{ value: string; cnt: number | string }>(
        `SELECT tag AS value, COUNT(*) AS cnt FROM quiz_question_tags GROUP BY tag ORDER BY cnt DESC LIMIT 80`
      ),
      db.query<{ value: string; cnt: number | string }>(
        `SELECT difficulty AS value, COUNT(*) AS cnt FROM quiz_questions GROUP BY difficulty ORDER BY cnt DESC`
      ),
      db.query<{ value: string; cnt: number | string }>(
        `SELECT question_type AS value, COUNT(*) AS cnt FROM quiz_questions GROUP BY question_type ORDER BY cnt DESC`
      ),
    ]);

  const toBuckets = (rows: Array<{ value: string; cnt: number | string }>): FacetBucket[] =>
    rows.map((r) => ({ value: r.value, count: Number(r.cnt || 0) }));

  return {
    totalQuestions: Number(totalRow?.cnt || 0),
    exams: toBuckets(exams),
    subjects: toBuckets(subjects),
    topics: toBuckets(topics),
    tags: toBuckets(tags),
    difficulties: toBuckets(difficulties),
    questionTypes: toBuckets(questionTypes),
  };
}

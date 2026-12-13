import { getDb, type DbClient } from "./index";
import {
  buildCanonicalTags,
  extractYearFromText,
  normalizeExamTag,
  normalizePaper,
  normalizeQuestionType,
  normalizeSubject,
  normalizeTopic,
  slugifyTag,
} from "./quiz-normalize";

export { slugifyTag, extractYearFromText };

export function cleanUnitSubject(unitTitle: string): string {
  return normalizeSubject(unitTitle);
}

export function inferExamTag(examTitle: string, unitTitle?: string | null): string {
  return normalizeExamTag(examTitle, unitTitle);
}

/**
 * Idempotent non-destructive backfill: populates universal Question Bank columns
 * (subject, topic, exam_tag, paper, question_type, source, year, note_path, folder_path)
 * and quiz_question_tags for existing rows where topic IS NULL.
 */
export async function backfillQuestionBankMetadata(
  dbClient?: DbClient
): Promise<{ updatedCount: number }> {
  const db = dbClient || getDb();

  const pendingCheck = await db.get<{ cnt: number | string }>(
    `SELECT COUNT(*) AS cnt FROM quiz_questions WHERE topic IS NULL AND topic_id IS NOT NULL`
  );
  const pendingCount = Number(pendingCheck?.cnt || 0);
  if (pendingCount === 0) {
    return { updatedCount: 0 };
  }

  // Build topicId -> note_path map from repo_nodes frontmatter
  const nodeRows = await db.query<{
    path: string;
    frontmatter: string;
  }>(
    `SELECT path, frontmatter FROM repo_nodes WHERE node_type = 'FILE' AND frontmatter != '{}'`
  );
  const topicToNotePath = new Map<string, string>();
  const unitToNotePath = new Map<string, string>();

  for (const n of nodeRows) {
    try {
      const fm = JSON.parse(n.frontmatter || "{}") as Record<string, unknown>;
      const subIds = [
        ...(Array.isArray(fm.quiz_sub_unit_ids) ? fm.quiz_sub_unit_ids : []),
        ...(typeof fm.mockexam_sub_unit_id === "string"
          ? [fm.mockexam_sub_unit_id]
          : []),
      ].map(String);
      for (const sid of subIds) {
        if (sid && !topicToNotePath.has(sid)) topicToNotePath.set(sid, n.path);
      }
      const unitIds = [
        ...(Array.isArray(fm.quiz_unit_ids) ? fm.quiz_unit_ids : []),
        ...(typeof fm.mockexam_unit_id === "string" ? [fm.mockexam_unit_id] : []),
      ].map(String);
      for (const uid of unitIds) {
        if (uid && !unitToNotePath.has(uid)) unitToNotePath.set(uid, n.path);
      }
    } catch {
      // ignore malformed frontmatter
    }
  }

  const rows = await db.query<{
    id: string;
    topic_id: string | null;
    unit_id: string | null;
    topic_title: string | null;
    unit_title: string | null;
    unit_paper: string | null;
    exam_title: string | null;
  }>(
    `SELECT q.id, q.topic_id, q.unit_id,
            t.title AS topic_title,
            u.title AS unit_title,
            u.paper AS unit_paper,
            e.title AS exam_title
     FROM quiz_questions q
     LEFT JOIN quiz_topics t ON t.id = q.topic_id
     LEFT JOIN quiz_units u ON u.id = q.unit_id
     LEFT JOIN quiz_exams e ON e.id = u.exam_id
     WHERE q.topic IS NULL AND q.topic_id IS NOT NULL`
  );

  let updatedCount = 0;
  await db.transaction(async (tx) => {
    for (const r of rows) {
      const examTitle = r.exam_title || "";
      const unitTitle = r.unit_title || "";
      const topicTitle = r.topic_title || "";
      const examTag = normalizeExamTag(examTitle, unitTitle);
      const subject = normalizeSubject(unitTitle) || examTag;
      const { topic: normTopic, extraTags } = normalizeTopic(topicTitle || subject);
      const questionType = normalizeQuestionType(null, `${examTitle} ${topicTitle}`);
      const year = extractYearFromText(`${topicTitle} ${unitTitle} ${examTitle}`);
      const paper = normalizePaper(r.unit_paper);
      const source = `${examTag}${normTopic ? ` — ${normTopic}` : ""}`;
      const notePath =
        (r.topic_id ? topicToNotePath.get(r.topic_id) : undefined) ||
        (r.unit_id ? unitToNotePath.get(r.unit_id) : undefined) ||
        null;
      const folderPath = notePath
        ? notePath.split("/").slice(0, -1).join("/")
        : null;

      await tx.run(
        `UPDATE quiz_questions
         SET subject = $1,
             topic = $2,
             exam_tag = $3,
             paper = $4,
             question_type = $5,
             source = $6,
             year = $7,
             note_path = COALESCE(note_path, $8),
             folder_path = COALESCE(folder_path, $9)
         WHERE id = $10`,
        [
          subject,
          normTopic,
          examTag,
          paper,
          questionType,
          source,
          year,
          notePath,
          folderPath,
          r.id,
        ]
      );

      const uniqueTags = buildCanonicalTags({
        examTag,
        subject,
        topic: normTopic,
        questionType,
        year,
        paper,
        extraTags,
      });
      for (const tag of uniqueTags) {
        await tx.run(
          `INSERT INTO quiz_question_tags (question_id, tag)
           VALUES ($1, $2) ON CONFLICT DO NOTHING`,
          [r.id, tag]
        );
      }
      updatedCount += 1;
    }
  });

  return { updatedCount };
}

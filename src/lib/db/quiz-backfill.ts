import { getDb, type DbClient } from "./index";

export function slugifyTag(input: string): string {
  return input
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
}

export function cleanUnitSubject(unitTitle: string): string {
  return unitTitle
    .replace(/^unit\s*\d+\s*[:.\-–—]?\s*/i, "")
    .trim();
}

export function inferExamTag(examTitle: string, unitTitle?: string | null): string {
  const combined = `${examTitle} ${unitTitle || ""}`.toLowerCase();
  if (combined.includes("mppsc")) return "MPPSC";
  if (combined.includes("upessc") || combined.includes("uphesc")) return "UPESSC";
  if (combined.includes("wbpsc")) return "WBPSC";
  if (combined.includes("rpsc")) return "RPSC";
  if (combined.includes("ugc net") || combined.includes("nta net")) return "UGC NET";
  if (combined.includes("upsc")) return "UPSC";
  if (examTitle.toLowerCase().includes("pyq")) return "PYQ";
  return examTitle.trim() || "General";
}

export function extractYearFromText(text: string): number | null {
  const m = text.match(/\b(19\d{2}|20[0-3]\d)\b/);
  return m ? Number(m[1]) : null;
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
      const examTag = inferExamTag(examTitle, unitTitle);
      const subject = cleanUnitSubject(unitTitle) || examTag;
      const isPyq =
        examTitle.toLowerCase().includes("pyq") ||
        topicTitle.toLowerCase().includes("pyq") ||
        /20\d{2}\s*-\s*session/i.test(topicTitle);
      const questionType = isPyq ? "pyq" : "mcq";
      const year = extractYearFromText(`${topicTitle} ${unitTitle} ${examTitle}`);
      const source = `${examTag}${topicTitle ? ` — ${topicTitle}` : ""}`;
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
          topicTitle || subject,
          examTag,
          r.unit_paper ?? null,
          questionType,
          source,
          year,
          notePath,
          folderPath,
          r.id,
        ]
      );

      const rawTags = [
        examTag,
        subject,
        topicTitle,
        questionType === "pyq" ? "pyq" : null,
        year ? String(year) : null,
      ].filter((v): v is string => Boolean(v));

      const uniqueTags = Array.from(
        new Set(rawTags.map(slugifyTag).filter(Boolean))
      );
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

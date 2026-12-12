import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "crypto";
import { z } from "zod";
import { ensureBootstrapped } from "@/lib/db/seed";
import { isAuthorizedQuizAdmin } from "@/lib/auth/api-token";
import { addQuizQuestionsToTopic } from "@/lib/db/quiz-queries";
import { getDb } from "@/lib/db";
import { slugifyTag } from "@/lib/db/quiz-backfill";

const questionItemSchema = z.object({
  id: z.string().min(1).optional(),
  stem: z.string().min(1),
  options: z.union([
    z.array(z.object({ key: z.string(), text: z.string() })),
    z.object({
      A: z.string(),
      B: z.string(),
      C: z.string(),
      D: z.string(),
    }),
  ]),
  correctOptionKey: z.enum(["A", "B", "C", "D"]),
  explanation: z.string().nullable().optional(),
  subject: z.string().nullable().optional(),
  topic: z.string().nullable().optional(),
  examTag: z.string().nullable().optional(),
  paper: z.string().nullable().optional(),
  questionType: z.string().nullable().optional(),
  difficulty: z.string().nullable().optional(),
  source: z.string().nullable().optional(),
  year: z.number().int().nullable().optional(),
  notePath: z.string().nullable().optional(),
  folderPath: z.string().nullable().optional(),
  tags: z.array(z.string()).optional(),
});

const addQuestionsSchema = z.object({
  subUnitId: z.string().min(1).optional(),
  skipDuplicates: z.boolean().optional(),
  subject: z.string().nullable().optional(),
  topic: z.string().nullable().optional(),
  examTag: z.string().nullable().optional(),
  paper: z.string().nullable().optional(),
  questionType: z.string().nullable().optional(),
  difficulty: z.string().nullable().optional(),
  source: z.string().nullable().optional(),
  year: z.number().int().nullable().optional(),
  notePath: z.string().nullable().optional(),
  folderPath: z.string().nullable().optional(),
  tags: z.array(z.string()).optional(),
  questions: z.array(questionItemSchema).min(1).max(200),
});

function normalizeOptions(
  opts: z.infer<typeof questionItemSchema>["options"]
): { A: string; B: string; C: string; D: string } {
  if (Array.isArray(opts)) {
    const map: Record<string, string> = {};
    for (const o of opts) {
      map[o.key.toUpperCase()] = o.text;
    }
    return {
      A: map.A ?? opts[0]?.text ?? "",
      B: map.B ?? opts[1]?.text ?? "",
      C: map.C ?? opts[2]?.text ?? "",
      D: map.D ?? opts[3]?.text ?? "",
    };
  }
  return {
    A: opts.A,
    B: opts.B,
    C: opts.C,
    D: opts.D,
  };
}

export async function POST(req: NextRequest) {
  await ensureBootstrapped();
  if (!(await isAuthorizedQuizAdmin(req))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const raw = await req.json().catch(() => null);
  const parsed = addQuestionsSchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid questions payload", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  try {
    if (parsed.data.subUnitId) {
      const result = await addQuizQuestionsToTopic({
        subUnitId: parsed.data.subUnitId,
        skipDuplicates: parsed.data.skipDuplicates,
        questions: parsed.data.questions,
      });
      return NextResponse.json(result);
    }

    const db = getDb();
    let inserted = 0;
    let skipped = 0;
    const insertedIds: string[] = [];

    for (const q of parsed.data.questions) {
      const qId = q.id || randomUUID();
      if (parsed.data.skipDuplicates) {
        const existing = await db.query<{ id: string }>(
          `SELECT id FROM quiz_questions WHERE LOWER(TRIM(stem)) = LOWER(TRIM($1)) LIMIT 1`,
          [q.stem]
        );
        if (existing.length > 0) {
          skipped += 1;
          continue;
        }
      }

      const subject = q.subject ?? parsed.data.subject ?? null;
      const topic = q.topic ?? parsed.data.topic ?? null;
      const examTag = q.examTag ?? parsed.data.examTag ?? null;
      const paper = q.paper ?? parsed.data.paper ?? null;
      const questionType = q.questionType ?? parsed.data.questionType ?? "practice";
      const difficulty = q.difficulty ?? parsed.data.difficulty ?? "medium";
      const source = q.source ?? parsed.data.source ?? null;
      const year = q.year ?? parsed.data.year ?? null;
      const notePath = q.notePath ?? parsed.data.notePath ?? null;
      const folderPath =
        q.folderPath ??
        parsed.data.folderPath ??
        (notePath && notePath.includes("/") ? notePath.split("/").slice(0, -1).join("/") : null);

      const normalizedOpts = normalizeOptions(q.options);
      const createdAt = new Date().toISOString();

      await db.query(
        `INSERT INTO quiz_questions (
           id, topic_id, unit_id, stem, option_a, option_b, option_c, option_d,
           correct_option_key, explanation,
           subject, topic, exam_tag, paper, question_type, difficulty, source, year,
           note_path, folder_path, created_at
         ) VALUES (
           $1, NULL, NULL, $2, $3, $4, $5, $6,
           $7, $8,
           $9, $10, $11, $12, $13, $14, $15, $16,
           $17, $18, $19
         )
         ON CONFLICT (id) DO NOTHING`,
        [
          qId,
          q.stem,
          normalizedOpts.A,
          normalizedOpts.B,
          normalizedOpts.C,
          normalizedOpts.D,
          q.correctOptionKey,
          q.explanation ?? null,
          subject,
          topic,
          examTag,
          paper,
          questionType,
          difficulty,
          source,
          year,
          notePath,
          folderPath,
          createdAt,
        ]
      );

      const rawTags = [
        ...(parsed.data.tags ?? []),
        ...(q.tags ?? []),
        ...(topic ? [topic] : []),
        ...(examTag ? [examTag] : []),
        ...(subject ? [subject] : []),
      ];
      const uniqueTags = Array.from(
        new Set(rawTags.map((t) => slugifyTag(t)).filter(Boolean))
      );

      for (const tag of uniqueTags) {
        await db.query(
          `INSERT INTO quiz_question_tags (question_id, tag) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
          [qId, tag]
        );
      }

      inserted += 1;
      insertedIds.push(qId);
    }

    return NextResponse.json({
      inserted,
      skipped,
      insertedIds,
      mode: "universal",
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to add questions" },
      { status: 500 }
    );
  }
}

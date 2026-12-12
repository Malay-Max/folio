import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { ensureBootstrapped } from "@/lib/db/seed";
import { getCurrentUser, toPrincipalContext } from "@/lib/auth/session";
import { buildCustomPracticeSession } from "@/lib/db/practice-queries";
import { queryQuizQuestions } from "@/lib/db/quiz-query-engine";

const filterSchema = z.object({
  exams: z.array(z.string()).optional(),
  subjects: z.array(z.string()).optional(),
  topics: z.array(z.string()).optional(),
  papers: z.array(z.string()).optional(),
  tags: z.array(z.string()).optional(),
  tagMatchMode: z.enum(["any", "all"]).optional(),
  difficulties: z.array(z.string()).optional(),
  questionTypes: z.array(z.string()).optional(),
  years: z.array(z.number().int()).optional(),
  notePaths: z.array(z.string()).optional(),
  folderPaths: z.array(z.string()).optional(),
  subUnitIds: z.array(z.string()).optional(),
  unitIds: z.array(z.string()).optional(),
  search: z.string().optional(),
  userStatus: z.enum(["all", "unattempted", "missed_before", "in_error_notebook"]).optional(),
});

const startSchema = z
  .object({
    selections: z
      .array(
        z.object({
          repoSlug: z.string().min(1),
          path: z.string().min(1),
        })
      )
      .optional(),
    filter: filterSchema.optional(),
    questionCount: z.number().int().min(1).max(500).optional(),
    shuffle: z.boolean().optional(),
  })
  .refine(
    (d) => (d.selections && d.selections.length > 0) || Boolean(d.filter),
    { message: "Provide either selections or a custom filter." }
  );

export async function POST(req: NextRequest) {
  await ensureBootstrapped();
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const raw = await req.json().catch(() => null);
  const parsed = startSchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Select at least one note or configure a custom filter." },
      { status: 400 }
    );
  }

  if (parsed.data.filter && (!parsed.data.selections || parsed.data.selections.length === 0)) {
    const result = await queryQuizQuestions(user.id, {
      ...parsed.data.filter,
      limit: parsed.data.questionCount,
      shuffle: parsed.data.shuffle ?? true,
    });
    if (result.questions.length === 0) {
      return NextResponse.json(
        { error: "No questions match the selected filters." },
        { status: 404 }
      );
    }
    return NextResponse.json({
      selectedNotes: [
        {
          repoId: "question-bank",
          repoSlug: "question-bank",
          path: "custom-filter",
          title: "Custom Filter Query",
        },
      ],
      questions: result.questions,
      totalAvailable: result.totalAvailable,
    });
  }

  const ctx = toPrincipalContext(user);
  const session = await buildCustomPracticeSession({
    ctx,
    selections: parsed.data.selections ?? [],
    count: parsed.data.questionCount,
    shuffle: parsed.data.shuffle ?? true,
  });

  if (session.questions.length === 0) {
    return NextResponse.json(
      { error: "No questions available for the selected notes." },
      { status: 404 }
    );
  }

  return NextResponse.json(session);
}

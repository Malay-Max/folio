import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { ensureBootstrapped } from "@/lib/db/seed";
import { isAuthorizedQuizAdmin } from "@/lib/auth/api-token";
import { ensureQuizSyllabusPath } from "@/lib/db/quiz-queries";

const ensurePathSchema = z.object({
  examTitle: z.string().min(1),
  examDescription: z.string().optional(),
  paper: z.string().nullable().optional(),
  unitTitle: z.string().min(1),
  unitNumber: z.number().int().optional(),
  topicTitle: z.string().min(1),
  prescribedTexts: z.array(z.string()).optional(),
});

export async function POST(req: NextRequest) {
  await ensureBootstrapped();
  if (!(await isAuthorizedQuizAdmin(req))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const raw = await req.json().catch(() => null);
  const parsed = ensurePathSchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid syllabus path payload", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const result = await ensureQuizSyllabusPath(parsed.data);
  return NextResponse.json(result);
}

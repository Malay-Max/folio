import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { ensureBootstrapped } from "@/lib/db/seed";
import { isAuthorizedQuizAdmin, isAuthorizedQuizReader } from "@/lib/auth/api-token";
import { queryRelationalSyllabus } from "@/lib/db/syllabus-queries";

export const dynamic = "force-dynamic";

const querySchema = z.object({
  q: z.string().optional(),
  examSlugs: z.array(z.string()).optional(),
  entityTypes: z.array(z.string()).optional(),
  minExamCount: z.number().int().min(1).max(50).optional(),
  paper: z.string().optional(),
  limit: z.number().int().min(1).max(300).optional(),
  includeUnpublished: z.boolean().optional(),
});

export async function GET(req: NextRequest) {
  await ensureBootstrapped();
  if (!(await isAuthorizedQuizReader(req))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const sp = req.nextUrl.searchParams;
  const splitCsv = (key: string) =>
    (sp.get(key) || "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);

  const wantUnpub = sp.get("includeUnpublished") === "1";
  const includeUnpublished = wantUnpub ? await isAuthorizedQuizAdmin(req) : false;

  const res = await queryRelationalSyllabus({
    q: sp.get("q") || undefined,
    examSlugs: splitCsv("exams"),
    entityTypes: splitCsv("types"),
    minExamCount: sp.get("minExams") ? Number(sp.get("minExams")) : undefined,
    paper: sp.get("paper") || undefined,
    limit: sp.get("limit") ? Number(sp.get("limit")) : undefined,
    includeUnpublished,
  });

  return NextResponse.json({ ok: true, ...res });
}

export async function POST(req: NextRequest) {
  await ensureBootstrapped();
  if (!(await isAuthorizedQuizReader(req))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = await req.json().catch(() => null);
  const parsed = querySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid syllabus query payload", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const includeUnpublished = parsed.data.includeUnpublished
    ? await isAuthorizedQuizAdmin(req)
    : false;

  const res = await queryRelationalSyllabus({
    ...parsed.data,
    includeUnpublished,
  });

  return NextResponse.json({ ok: true, ...res });
}

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { ensureBootstrapped } from "@/lib/db/seed";
import { getCurrentUser } from "@/lib/auth/session";
import { isValidAdminApiToken } from "@/lib/auth/api-token";
import {
  getQuestionBankFacets,
  queryQuizQuestions,
} from "@/lib/db/quiz-query-engine";

export const dynamic = "force-dynamic";

const querySchema = z.object({
  subjects: z.array(z.string()).optional(),
  topics: z.array(z.string()).optional(),
  exams: z.array(z.string()).optional(),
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
  userStatus: z
    .enum(["all", "unattempted", "missed_before", "in_error_notebook"])
    .optional(),
  limit: z.number().int().min(1).max(500).optional(),
  shuffle: z.boolean().optional(),
});

export async function GET(req: NextRequest) {
  await ensureBootstrapped();
  const user = await getCurrentUser();
  const isTokenAuth = !user && isValidAdminApiToken(req.headers.get("authorization"));
  if (!user && !isTokenAuth) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const effectiveUserId = user?.id ?? "admin-api";

  if (req.nextUrl.searchParams.get("facets") === "1") {
    const facets = await getQuestionBankFacets();
    return NextResponse.json({ ok: true, facets });
  }

  const sp = req.nextUrl.searchParams;
  const splitCsv = (key: string) =>
    (sp.get(key) || "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);

  const res = await queryQuizQuestions(effectiveUserId, {
    subjects: splitCsv("subjects"),
    topics: splitCsv("topics"),
    exams: splitCsv("exams"),
    tags: splitCsv("tags"),
    difficulties: splitCsv("difficulties"),
    questionTypes: splitCsv("questionTypes"),
    search: sp.get("search") || undefined,
    limit: sp.get("limit") ? Number(sp.get("limit")) : undefined,
    shuffle: sp.get("shuffle") === "true",
  });

  return NextResponse.json({ ok: true, ...res });
}

export async function POST(req: NextRequest) {
  await ensureBootstrapped();
  const user = await getCurrentUser();
  const isTokenAuth = !user && isValidAdminApiToken(req.headers.get("authorization"));
  if (!user && !isTokenAuth) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const effectiveUserId = user?.id ?? "admin-api";

  const body = await req.json().catch(() => null);
  const parsed = querySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid query payload" }, { status: 400 });
  }

  const res = await queryQuizQuestions(effectiveUserId, parsed.data);
  return NextResponse.json({ ok: true, ...res });
}

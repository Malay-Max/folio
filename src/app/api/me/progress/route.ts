import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { ensureBootstrapped } from "@/lib/db/seed";
import { getCurrentUser, toPrincipalContext } from "@/lib/auth/session";
import {
  getAccessRulesForRepo,
  getNoteProgressForRepo,
  getNoteProgressItem,
  getRepositoryBySlug,
  recordQuizSession,
  upsertNoteProgress,
} from "@/lib/db/queries";
import { evaluatePathAccess } from "@/lib/acl/engine";

const updateProgressSchema = z.object({
  repoSlug: z.string().min(1),
  path: z.string().min(1),
  completed: z.boolean().optional(),
  scrollPercent: z.number().min(0).max(100).optional(),
  lastHeadingId: z.string().nullable().optional(),
  quizScorePct: z.number().min(0).max(100).optional(),
  quizQuestionsAttempted: z.number().int().min(0).optional(),
  quizQuestionsCorrect: z.number().int().min(0).optional(),
});

export async function GET(req: NextRequest) {
  await ensureBootstrapped();
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const repoSlug = req.nextUrl.searchParams.get("repoSlug");
  if (!repoSlug) {
    return NextResponse.json({ error: "repoSlug is required" }, { status: 400 });
  }

  const repo = await getRepositoryBySlug(repoSlug);
  if (!repo) {
    return NextResponse.json({ error: "Repository not found" }, { status: 404 });
  }

  const notePath = req.nextUrl.searchParams.get("path");
  if (notePath) {
    const item = await getNoteProgressItem(user.id, repo.id, notePath);
    return NextResponse.json({ item });
  }

  const items = await getNoteProgressForRepo(user.id, repo.id);
  return NextResponse.json({ items });
}

export async function POST(req: NextRequest) {
  await ensureBootstrapped();
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const raw = await req.json().catch(() => null);
  const parsed = updateProgressSchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid progress payload" }, { status: 400 });
  }

  const repo = await getRepositoryBySlug(parsed.data.repoSlug);
  if (!repo) {
    return NextResponse.json({ error: "Repository not found" }, { status: 404 });
  }

  const rules = await getAccessRulesForRepo(repo.id);
  const ctx = toPrincipalContext(user);
  if (!evaluatePathAccess(ctx, rules, parsed.data.path, "READ").allowed) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const item = await upsertNoteProgress({
    userId: user.id,
    repositoryId: repo.id,
    path: parsed.data.path,
    completed: parsed.data.completed,
    scrollPercent: parsed.data.scrollPercent,
    lastHeadingId: parsed.data.lastHeadingId,
    quizScorePct: parsed.data.quizScorePct,
  });

  if (
    parsed.data.quizQuestionsAttempted !== undefined &&
    parsed.data.quizQuestionsAttempted > 0
  ) {
    await recordQuizSession({
      userId: user.id,
      repositoryId: repo.id,
      path: parsed.data.path,
      questionsAttempted: parsed.data.quizQuestionsAttempted,
      questionsCorrect: parsed.data.quizQuestionsCorrect ?? 0,
    });
  }

  return NextResponse.json({ item });
}

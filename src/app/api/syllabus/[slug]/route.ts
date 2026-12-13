import { NextRequest, NextResponse } from "next/server";
import { ensureBootstrapped } from "@/lib/db/seed";
import { isAuthorizedQuizAdmin, isAuthorizedQuizReader } from "@/lib/auth/api-token";
import { getExamSyllabusTree } from "@/lib/db/syllabus-queries";

export const dynamic = "force-dynamic";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ slug: string }> }
) {
  await ensureBootstrapped();
  if (!(await isAuthorizedQuizReader(req))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { slug } = await context.params;
  const wantUnpub = req.nextUrl.searchParams.get("includeUnpublished") === "1";
  const includeUnpublished = wantUnpub ? await isAuthorizedQuizAdmin(req) : false;

  const tree = await getExamSyllabusTree(decodeURIComponent(slug), {
    includeUnpublished,
  });
  if (!tree) {
    return NextResponse.json({ error: "Syllabus exam not found" }, { status: 404 });
  }

  return NextResponse.json({ ok: true, ...tree });
}

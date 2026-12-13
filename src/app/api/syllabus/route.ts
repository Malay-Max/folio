import { NextRequest, NextResponse } from "next/server";
import { ensureBootstrapped } from "@/lib/db/seed";
import { isAuthorizedQuizAdmin, isAuthorizedQuizReader } from "@/lib/auth/api-token";
import { listSyllabusExams } from "@/lib/db/syllabus-queries";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  await ensureBootstrapped();
  if (!(await isAuthorizedQuizReader(req))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const wantUnpub = req.nextUrl.searchParams.get("includeUnpublished") === "1";
  const includeUnpublished = wantUnpub ? await isAuthorizedQuizAdmin(req) : false;

  const exams = await listSyllabusExams({ includeUnpublished });
  return NextResponse.json({ ok: true, exams });
}

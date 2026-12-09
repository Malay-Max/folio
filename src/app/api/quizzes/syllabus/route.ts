import { NextRequest, NextResponse } from "next/server";
import { ensureBootstrapped } from "@/lib/db/seed";
import { isAuthorizedQuizReader } from "@/lib/auth/api-token";
import { getQuizSyllabus } from "@/lib/db/quiz-queries";

export async function GET(req: NextRequest) {
  await ensureBootstrapped();
  const authorized = await isAuthorizedQuizReader(req);
  if (!authorized) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const syllabus = await getQuizSyllabus();
  return NextResponse.json(syllabus);
}

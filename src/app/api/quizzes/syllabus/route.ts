import { NextResponse } from "next/server";
import { ensureBootstrapped } from "@/lib/db/seed";
import { getCurrentUser } from "@/lib/auth/session";
import { getQuizSyllabus } from "@/lib/db/quiz-queries";

export async function GET() {
  await ensureBootstrapped();
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const syllabus = await getQuizSyllabus();
  return NextResponse.json(syllabus);
}

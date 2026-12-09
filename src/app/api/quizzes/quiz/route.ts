import { NextRequest, NextResponse } from "next/server";
import { ensureBootstrapped } from "@/lib/db/seed";
import { getCurrentUser } from "@/lib/auth/session";
import { getQuizQuestions } from "@/lib/db/quiz-queries";

function parseIdList(raw: string | null): string[] {
  if (!raw) return [];
  return raw
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

export async function GET(req: NextRequest) {
  await ensureBootstrapped();
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const subUnitIds = parseIdList(req.nextUrl.searchParams.get("subUnitIds"));
  const unitIds = parseIdList(req.nextUrl.searchParams.get("unitIds"));
  const rawLimit = Number(req.nextUrl.searchParams.get("limit"));
  const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? rawLimit : undefined;
  const shuffle = req.nextUrl.searchParams.get("shuffle") !== "false";

  if (subUnitIds.length === 0 && unitIds.length === 0) {
    return NextResponse.json(
      { error: "At least one subUnitIds or unitIds parameter is required." },
      { status: 400 }
    );
  }

  const result = await getQuizQuestions({
    subUnitIds,
    unitIds,
    limit,
    shuffle,
  });

  return NextResponse.json(result);
}

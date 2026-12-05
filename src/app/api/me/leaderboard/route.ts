import { NextResponse } from "next/server";
import { ensureBootstrapped } from "@/lib/db/seed";
import { getCurrentUser } from "@/lib/auth/session";
import { getGroupStudyLeaderboard } from "@/lib/db/queries";

export async function GET() {
  await ensureBootstrapped();
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const data = await getGroupStudyLeaderboard(user.id, 7);
  return NextResponse.json(data, { headers: { "Cache-Control": "no-store" } });
}

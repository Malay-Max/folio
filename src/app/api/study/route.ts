import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { ensureBootstrapped } from "@/lib/db/seed";
import { getCurrentUser } from "@/lib/auth/session";
import { getUserStudyDashboardData } from "@/lib/study/study-queries";

export const dynamic = "force-dynamic";

export async function GET() {
  await ensureBootstrapped();
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!user.studySyncEnabled) {
    return NextResponse.json(
      { error: "Kindle Study Sync is not enabled for your account." },
      { status: 403 }
    );
  }

  const db = getDb();
  const data = await getUserStudyDashboardData(db, user.id);
  return NextResponse.json({ ok: true, ...data });
}

import { NextRequest, NextResponse } from "next/server";
import { ensureBootstrapped } from "@/lib/db/seed";
import { getCurrentUser } from "@/lib/auth/session";
import {
  getErrorNotebookSummary,
  listErrorNotebookEntries,
} from "@/lib/db/practice-queries";

export async function GET(req: NextRequest) {
  await ensureBootstrapped();
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const filterRaw = req.nextUrl.searchParams.get("filter") || "all";
  const filter =
    filterRaw === "due" ||
    filterRaw === "review" ||
    filterRaw === "mastered"
      ? filterRaw
      : "all";

  const [summary, entries] = await Promise.all([
    getErrorNotebookSummary(user.id),
    listErrorNotebookEntries({ userId: user.id, filter }),
  ]);

  return NextResponse.json({ summary, entries });
}

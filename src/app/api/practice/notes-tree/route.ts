import { NextResponse } from "next/server";
import { ensureBootstrapped } from "@/lib/db/seed";
import { getCurrentUser, toPrincipalContext } from "@/lib/auth/session";
import { getAuthorizedQuizNotesTrees } from "@/lib/db/practice-queries";

export async function GET() {
  await ensureBootstrapped();
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const ctx = toPrincipalContext(user);
  const data = await getAuthorizedQuizNotesTrees(ctx);
  return NextResponse.json(data);
}

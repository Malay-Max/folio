import { NextRequest, NextResponse } from "next/server";
import { ensureBootstrapped } from "@/lib/db/seed";
import { getCurrentUser, toPrincipalContext } from "@/lib/auth/session";
import { searchAuthorizedNotes } from "@/lib/db/queries";

export async function GET(req: NextRequest) {
  await ensureBootstrapped();
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const q = req.nextUrl.searchParams.get("q") || "";
  const repo = req.nextUrl.searchParams.get("repo") || undefined;
  const ctx = toPrincipalContext(user);
  const results = await searchAuthorizedNotes(ctx, q, repo);

  return NextResponse.json({ results });
}

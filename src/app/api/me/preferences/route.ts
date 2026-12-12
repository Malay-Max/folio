import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { ensureBootstrapped } from "@/lib/db/seed";
import { getCurrentUser } from "@/lib/auth/session";

const prefsSchema = z.object({
  theme: z.enum(["light", "dark", "sepia"]).optional(),
  fontFamily: z.enum(["newsreader", "inter", "mono"]).optional(),
  lineMeasure: z.enum(["58ch", "72ch", "full"]).optional(),
  fontSize: z.enum(["sm", "md", "lg"]).optional(),
  showFrontmatter: z.boolean().optional(),
  showCommitMeta: z.boolean().optional(),
  leaderboardOptIn: z.boolean().optional(),
  excludedFolders: z.array(z.string().trim().min(1).max(120)).max(50).optional(),
  insightFolders: z.array(z.string().trim().min(1).max(300)).max(100).optional(),
});

export async function GET() {
  await ensureBootstrapped();
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ user: null }, { status: 401 });
  }
  return NextResponse.json({ user });
}

export async function PATCH(req: NextRequest) {
  await ensureBootstrapped();
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = await req.json().catch(() => null);
  const parsed = prefsSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid preferences" }, { status: 400 });
  }

  const merged = { ...user.preferences, ...parsed.data };
  const db = getDb();
  await db.run(`UPDATE users SET preferences = $1 WHERE id = $2`, [
    JSON.stringify(merged),
    user.id,
  ]);

  return NextResponse.json({ ok: true, preferences: merged });
}

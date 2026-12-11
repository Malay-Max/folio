import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { ensureBootstrapped } from "@/lib/db/seed";
import { getCurrentUser, isAdminRole } from "@/lib/auth/session";
import { naturalCompare } from "@/lib/acl/engine";

export async function GET(req: NextRequest) {
  await ensureBootstrapped();
  const user = await getCurrentUser();
  if (!user || !isAdminRole(user.systemRole)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const repoId = req.nextUrl.searchParams.get("repoId");
  if (!repoId) {
    return NextResponse.json({ error: "repoId is required" }, { status: 400 });
  }

  const db = getDb();
  const rows = await db.query<{ path: string }>(
    `SELECT path FROM repo_nodes WHERE repository_id = $1 AND node_type = 'DIR'`,
    [repoId]
  );

  const folders = rows
    .map((r) => r.path)
    .filter(Boolean)
    .sort(naturalCompare);

  return NextResponse.json({ folders });
}

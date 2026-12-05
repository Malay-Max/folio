import { NextRequest, NextResponse } from "next/server";
import { ensureBootstrapped } from "@/lib/db/seed";
import { getCurrentUser, isAdminRole } from "@/lib/auth/session";
import { syncRepository } from "@/lib/git/sync";
import { writeAuditLog } from "@/lib/db/queries";

export async function POST(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  await ensureBootstrapped();
  const user = await getCurrentUser();
  if (!user || !isAdminRole(user.systemRole)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { id } = await context.params;
  const result = await syncRepository(id, "MANUAL");
  await writeAuditLog({
    actorUserId: user.id,
    action: "REPO_MANUAL_SYNC",
    targetType: "REPOSITORY",
    targetId: id,
    metadata: result,
  });

  return NextResponse.json(result, { status: result.ok ? 200 : 500 });
}

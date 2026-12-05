import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { ensureBootstrapped } from "@/lib/db/seed";
import { getCurrentUser, isAdminRole } from "@/lib/auth/session";
import { getRecentSyncJobs } from "@/lib/db/queries";

export async function GET() {
  await ensureBootstrapped();
  const admin = await getCurrentUser();
  if (!admin || !isAdminRole(admin.systemRole)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const db = getDb();
  const logs = await db.query<{
    id: string;
    actor_user_id: string | null;
    action: string;
    target_type: string;
    target_id: string;
    metadata: string;
    created_at: string;
  }>(`SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT 50`);

  const syncJobs = await getRecentSyncJobs();
  return NextResponse.json({ auditLogs: logs, syncJobs });
}

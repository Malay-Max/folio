import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { ensureBootstrapped } from "@/lib/db/seed";
import { getCurrentUser } from "@/lib/auth/session";
import { writeAuditLog } from "@/lib/db/queries";

const memberSchema = z.object({
  groupId: z.string().min(1),
  userId: z.string().min(1),
  action: z.enum(["ADD", "REMOVE"]),
});

export async function POST(req: NextRequest) {
  await ensureBootstrapped();
  const admin = await getCurrentUser();
  if (!admin || admin.systemRole !== "SUPER_ADMIN") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const body = await req.json().catch(() => null);
  const parsed = memberSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }

  const db = getDb();
  if (parsed.data.action === "ADD") {
    await db.run(
      `INSERT INTO group_members (group_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
      [parsed.data.groupId, parsed.data.userId]
    );
  } else {
    await db.run(
      `DELETE FROM group_members WHERE group_id = $1 AND user_id = $2`,
      [parsed.data.groupId, parsed.data.userId]
    );
  }

  await writeAuditLog({
    actorUserId: admin.id,
    action: `GROUP_MEMBER_${parsed.data.action}`,
    targetType: "GROUP",
    targetId: parsed.data.groupId,
    metadata: { userId: parsed.data.userId },
  });

  return NextResponse.json({ ok: true });
}

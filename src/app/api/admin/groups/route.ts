import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { ensureBootstrapped } from "@/lib/db/seed";
import { getCurrentUser, isAdminRole } from "@/lib/auth/session";
import { writeAuditLog } from "@/lib/db/queries";

const createGroupSchema = z.object({
  name: z.string().min(1).max(60),
  description: z.string().max(240).default(""),
});

export async function GET() {
  await ensureBootstrapped();
  const admin = await getCurrentUser();
  if (!admin || !isAdminRole(admin.systemRole)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const db = getDb();
  const groups = await db.query<{
    id: string;
    name: string;
    description: string;
    created_at: string;
  }>(`SELECT * FROM groups ORDER BY name ASC`);

  const members = await db.query<{ group_id: string; user_id: string }>(
    `SELECT group_id, user_id FROM group_members`
  );

  return NextResponse.json({
    groups: groups.map((g) => ({
      ...g,
      memberIds: members
        .filter((m) => m.group_id === g.id)
        .map((m) => m.user_id),
    })),
  });
}

export async function POST(req: NextRequest) {
  await ensureBootstrapped();
  const admin = await getCurrentUser();
  if (!admin || admin.systemRole !== "SUPER_ADMIN") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const body = await req.json().catch(() => null);
  const parsed = createGroupSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid group" }, { status: 400 });
  }

  const id = crypto.randomUUID();
  const db = getDb();
  await db.run(
    `INSERT INTO groups (id, name, description, created_at) VALUES ($1, $2, $3, $4)`,
    [id, parsed.data.name.trim(), parsed.data.description.trim(), new Date().toISOString()]
  );

  await writeAuditLog({
    actorUserId: admin.id,
    action: "GROUP_CREATED",
    targetType: "GROUP",
    targetId: id,
    metadata: parsed.data,
  });

  return NextResponse.json({ ok: true, id }, { status: 201 });
}

export async function DELETE(req: NextRequest) {
  await ensureBootstrapped();
  const admin = await getCurrentUser();
  if (!admin || admin.systemRole !== "SUPER_ADMIN") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const id = req.nextUrl.searchParams.get("id");
  if (!id) {
    return NextResponse.json({ error: "Missing id" }, { status: 400 });
  }
  const db = getDb();
  await db.run(`DELETE FROM groups WHERE id = $1`, [id]);
  return NextResponse.json({ ok: true });
}

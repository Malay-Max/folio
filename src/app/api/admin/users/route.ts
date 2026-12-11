import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { ensureBootstrapped } from "@/lib/db/seed";
import { getCurrentUser, isAdminRole } from "@/lib/auth/session";
import { hashPassword, hashToken, randomToken } from "@/lib/crypto";
import { DEFAULT_USER_PREFERENCES } from "@/lib/types";
import { writeAuditLog } from "@/lib/db/queries";
import { generateStudySyncToken } from "@/lib/study/study-sync-auth";

const createUserSchema = z.object({
  mode: z.enum(["DIRECT", "INVITE"]).default("DIRECT"),
  email: z.string().email(),
  name: z.string().min(1).max(80).optional(),
  password: z.string().min(8).max(128).optional(),
  systemRole: z.enum(["SUPER_ADMIN", "REPO_ADMIN", "MEMBER"]).default("MEMBER"),
  groupIds: z.array(z.string()).default([]),
});

const patchUserSchema = z.object({
  userId: z.string().min(1),
  status: z.enum(["ACTIVE", "SUSPENDED"]).optional(),
  systemRole: z.enum(["SUPER_ADMIN", "REPO_ADMIN", "MEMBER"]).optional(),
  studySyncEnabled: z.boolean().optional(),
  regenerateStudySyncToken: z.boolean().optional(),
});

export async function GET() {
  await ensureBootstrapped();
  const admin = await getCurrentUser();
  if (!admin || !isAdminRole(admin.systemRole)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const db = getDb();
  const users = await db.query<{
    id: string;
    email: string;
    name: string;
    system_role: string;
    status: string;
    study_sync_enabled: number;
    study_sync_token: string | null;
    created_at: string;
  }>(
    `SELECT id, email, name, system_role, status, study_sync_enabled, study_sync_token, created_at FROM users ORDER BY created_at ASC`
  );

  const memberships = await db.query<{
    user_id: string;
    group_id: string;
    group_name: string;
  }>(
    `SELECT gm.user_id, gm.group_id, g.name as group_name
     FROM group_members gm
     INNER JOIN groups g ON g.id = gm.group_id`
  );

  const enriched = users.map((u) => {
    const userGroups = memberships.filter((m) => m.user_id === u.id);
    return {
      id: u.id,
      email: u.email,
      name: u.name,
      systemRole: u.system_role,
      status: u.status,
      studySyncEnabled: Boolean(u.study_sync_enabled),
      studySyncToken: u.study_sync_token ?? null,
      createdAt: u.created_at,
      groupIds: userGroups.map((g) => g.group_id),
      groupNames: userGroups.map((g) => g.group_name),
    };
  });

  return NextResponse.json({ users: enriched });
}

export async function POST(req: NextRequest) {
  await ensureBootstrapped();
  const admin = await getCurrentUser();
  if (!admin || admin.systemRole !== "SUPER_ADMIN") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const body = await req.json().catch(() => null);
  const parsed = createUserSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid user data" }, { status: 400 });
  }

  const d = parsed.data;
  const email = d.email.toLowerCase().trim();
  const db = getDb();
  const existing = await db.get<{ id: string }>(
    `SELECT id FROM users WHERE email = $1`,
    [email]
  );
  if (existing) {
    return NextResponse.json({ error: "Email already exists" }, { status: 409 });
  }

  const now = new Date().toISOString();

  if (d.mode === "INVITE") {
    const rawToken = randomToken(24);
    const inviteId = crypto.randomUUID();
    const expiresAt = new Date(Date.now() + 7 * 86400 * 1000).toISOString();
    await db.run(
      `INSERT INTO invites (id, token_hash, email, system_role, group_ids, expires_at, created_by, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [
        inviteId,
        hashToken(rawToken),
        email,
        d.systemRole,
        JSON.stringify(d.groupIds),
        expiresAt,
        admin.id,
        now,
      ]
    );
    await writeAuditLog({
      actorUserId: admin.id,
      action: "USER_INVITED",
      targetType: "INVITE",
      targetId: inviteId,
      metadata: { email, systemRole: d.systemRole },
    });
    return NextResponse.json(
      { ok: true, inviteToken: rawToken, invitePath: `/invite/${rawToken}` },
      { status: 201 }
    );
  }

  if (!d.password || !d.name) {
    return NextResponse.json(
      { error: "Name and 8+ char password required for direct user creation." },
      { status: 400 }
    );
  }

  const userId = crypto.randomUUID();
  await db.transaction(async (tx) => {
    await tx.run(
      `INSERT INTO users (id, email, name, password_hash, system_role, status, preferences, created_at)
       VALUES ($1, $2, $3, $4, $5, 'ACTIVE', $6, $7)`,
      [
        userId,
        email,
        d.name!.trim(),
        hashPassword(d.password!),
        d.systemRole,
        JSON.stringify(DEFAULT_USER_PREFERENCES),
        now,
      ]
    );
    for (const gid of d.groupIds) {
      await tx.run(
        `INSERT INTO group_members (group_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
        [gid, userId]
      );
    }
  });

  await writeAuditLog({
    actorUserId: admin.id,
    action: "USER_CREATED",
    targetType: "USER",
    targetId: userId,
    metadata: { email, systemRole: d.systemRole },
  });

  return NextResponse.json({ ok: true, userId }, { status: 201 });
}

export async function PATCH(req: NextRequest) {
  await ensureBootstrapped();
  const admin = await getCurrentUser();
  if (!admin || admin.systemRole !== "SUPER_ADMIN") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const body = await req.json().catch(() => null);
  const parsed = patchUserSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid update" }, { status: 400 });
  }

  const db = getDb();
  if (parsed.data.status) {
    await db.run(`UPDATE users SET status = $1 WHERE id = $2`, [
      parsed.data.status,
      parsed.data.userId,
    ]);
    if (parsed.data.status === "SUSPENDED") {
      await db.run(`DELETE FROM sessions WHERE user_id = $1`, [
        parsed.data.userId,
      ]);
    }
  }
  if (parsed.data.systemRole) {
    await db.run(`UPDATE users SET system_role = $1 WHERE id = $2`, [
      parsed.data.systemRole,
      parsed.data.userId,
    ]);
  }

  let studySyncEnabledOut: boolean | undefined;
  let studySyncTokenOut: string | null | undefined;
  if (
    parsed.data.studySyncEnabled !== undefined ||
    parsed.data.regenerateStudySyncToken
  ) {
    const target = await db.get<{
      study_sync_enabled: number;
      study_sync_token: string | null;
    }>(
      `SELECT study_sync_enabled, study_sync_token FROM users WHERE id = $1`,
      [parsed.data.userId]
    );
    const nextEnabled =
      parsed.data.studySyncEnabled !== undefined
        ? parsed.data.studySyncEnabled
        : Boolean(target?.study_sync_enabled);
    let nextToken = target?.study_sync_token ?? null;
    if (parsed.data.regenerateStudySyncToken || (nextEnabled && !nextToken)) {
      nextToken = generateStudySyncToken();
    }
    await db.run(
      `UPDATE users SET study_sync_enabled = $1, study_sync_token = $2 WHERE id = $3`,
      [nextEnabled ? 1 : 0, nextToken, parsed.data.userId]
    );
    studySyncEnabledOut = nextEnabled;
    studySyncTokenOut = nextToken;
  }

  await writeAuditLog({
    actorUserId: admin.id,
    action: "USER_UPDATED",
    targetType: "USER",
    targetId: parsed.data.userId,
    metadata: {
      userId: parsed.data.userId,
      status: parsed.data.status,
      systemRole: parsed.data.systemRole,
      studySyncEnabled: parsed.data.studySyncEnabled,
      regeneratedToken: Boolean(parsed.data.regenerateStudySyncToken),
    },
  });

  return NextResponse.json({
    ok: true,
    studySyncEnabled: studySyncEnabledOut,
    studySyncToken: studySyncTokenOut,
  });
}

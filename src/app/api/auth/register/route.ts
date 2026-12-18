import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { ensureBootstrapped } from "@/lib/db/seed";
import { hashPassword, hashToken } from "@/lib/crypto";
import {
  createSessionForUser,
  SESSION_COOKIE_NAME,
} from "@/lib/auth/session";
import { DEFAULT_USER_PREFERENCES } from "@/lib/types";

const inviteAcceptSchema = z.object({
  token: z.string().min(10),
  name: z.string().min(1).max(80),
  password: z.string().min(8).max(128),
});

export async function POST(req: NextRequest) {
  await ensureBootstrapped();
  const body = await req.json().catch(() => null);
  const parsed = inviteAcceptSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Valid invite token, name, and password (8+ chars) are required." },
      { status: 400 }
    );
  }

  const db = getDb();
  const tokenHash = hashToken(parsed.data.token);
  const invite = await db.get<{
    id: string;
    email: string;
    system_role: string;
    group_ids: string;
    expires_at: string;
    used_at: string | null;
  }>(`SELECT * FROM invites WHERE token_hash = $1`, [tokenHash]);

  if (!invite || invite.used_at || new Date(invite.expires_at).getTime() <= Date.now()) {
    return NextResponse.json(
      { error: "Invite link is invalid or expired." },
      { status: 400 }
    );
  }

  const existing = await db.get<{ id: string }>(
    `SELECT id FROM users WHERE email = $1`,
    [invite.email.toLowerCase()]
  );
  if (existing) {
    return NextResponse.json(
      { error: "An account with this email already exists." },
      { status: 409 }
    );
  }

  const userId = crypto.randomUUID();
  const now = new Date().toISOString();
  const groupIds: string[] = (() => {
    try {
      return JSON.parse(invite.group_ids || "[]");
    } catch {
      return [];
    }
  })();

  await db.transaction(async (tx) => {
    await tx.run(
      `INSERT INTO users (id, email, name, password_hash, system_role, status, preferences, created_at)
       VALUES ($1, $2, $3, $4, $5, 'ACTIVE', $6, $7)`,
      [
        userId,
        invite.email.toLowerCase(),
        parsed.data.name.trim(),
        hashPassword(parsed.data.password),
        invite.system_role,
        JSON.stringify(DEFAULT_USER_PREFERENCES),
        now,
      ]
    );
    for (const gid of groupIds) {
      await tx.run(
        `INSERT INTO group_members (group_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
        [gid, userId]
      );
    }
    await tx.run(`UPDATE invites SET used_at = $1 WHERE id = $2`, [now, invite.id]);
  });

  const sessionToken = await createSessionForUser(userId);
  const res = NextResponse.json({
    ok: true,
    token: sessionToken,
    user: {
      id: userId,
      email: invite.email.toLowerCase(),
      name: parsed.data.name.trim(),
      systemRole: invite.system_role,
    },
  });
  res.cookies.set(SESSION_COOKIE_NAME, sessionToken, {
    httpOnly: true,
    sameSite: "lax",
    secure: (process.env.APP_BASE_URL || "").startsWith("https://"),
    path: "/",
    maxAge: 14 * 86400,
  });
  return res;
}

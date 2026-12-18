import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { ensureBootstrapped } from "@/lib/db/seed";
import { verifyPassword } from "@/lib/crypto";
import {
  createSessionForUser,
  SESSION_COOKIE_NAME,
} from "@/lib/auth/session";
import { writeAuditLog } from "@/lib/db/queries";

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

export async function POST(req: NextRequest) {
  await ensureBootstrapped();
  const body = await req.json().catch(() => null);
  const parsed = loginSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Valid email and password are required." },
      { status: 400 }
    );
  }

  const db = getDb();
  const user = await db.get<{
    id: string;
    email: string;
    name: string;
    password_hash: string;
    system_role: string;
    status: string;
  }>(
    `SELECT id, email, name, password_hash, system_role, status
     FROM users WHERE email = $1`,
    [parsed.data.email.toLowerCase().trim()]
  );

  if (!user || !verifyPassword(parsed.data.password, user.password_hash)) {
    return NextResponse.json(
      { error: "Invalid email or password." },
      { status: 401 }
    );
  }

  if (user.status === "SUSPENDED") {
    return NextResponse.json(
      { error: "This account has been suspended." },
      { status: 403 }
    );
  }

  const token = await createSessionForUser(user.id);
  await writeAuditLog({
    actorUserId: user.id,
    action: "USER_LOGIN",
    targetType: "USER",
    targetId: user.id,
    ipAddress: req.headers.get("x-forwarded-for") || null,
  });

  const res = NextResponse.json({
    ok: true,
    token,
    user: {
      id: user.id,
      email: user.email,
      name: user.name,
      systemRole: user.system_role,
    },
  });

  res.cookies.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: (process.env.APP_BASE_URL || "").startsWith("https://"),
    path: "/",
    maxAge: 14 * 86400,
  });

  return res;
}

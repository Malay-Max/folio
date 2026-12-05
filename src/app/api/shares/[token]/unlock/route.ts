import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { ensureBootstrapped } from "@/lib/db/seed";
import { getDb } from "@/lib/db";
import { encryptSecret, hashToken, verifyPassword } from "@/lib/crypto";

const unlockSchema = z.object({
  password: z.string().min(1).max(128),
});

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ token: string }> }
) {
  await ensureBootstrapped();
  const { token } = await context.params;
  const raw = await req.json().catch(() => null);
  const parsed = unlockSchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json({ error: "Password is required" }, { status: 400 });
  }

  const db = getDb();
  const share = await db.get<{
    id: string;
    password_hash: string | null;
    expires_at: string;
    revoked_at: string | null;
  }>(
    `SELECT id, password_hash, expires_at, revoked_at FROM note_shares WHERE token_hash = $1`,
    [hashToken(token)]
  );

  if (
    !share ||
    share.revoked_at ||
    new Date(share.expires_at).getTime() <= Date.now()
  ) {
    return NextResponse.json(
      { error: "Share link has expired or been revoked." },
      { status: 410 }
    );
  }

  if (
    share.password_hash &&
    !verifyPassword(parsed.data.password, share.password_hash)
  ) {
    return NextResponse.json({ error: "Incorrect password." }, { status: 401 });
  }

  const res = NextResponse.json({ ok: true });
  const maxAge = Math.max(
    60,
    Math.floor((new Date(share.expires_at).getTime() - Date.now()) / 1000)
  );
  res.cookies.set(`folio_share_${share.id}`, encryptSecret(share.id), {
    httpOnly: true,
    sameSite: "lax",
    secure: (process.env.APP_BASE_URL || "").startsWith("https://"),
    path: "/",
    maxAge,
  });
  return res;
}

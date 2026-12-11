import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { ensureBootstrapped } from "@/lib/db/seed";
import { getDb } from "@/lib/db";
import { getCurrentUser, isAdminRole, toPrincipalContext } from "@/lib/auth/session";
import { getAccessRulesForRepo, getRepositoryBySlug } from "@/lib/db/queries";
import { evaluatePathAccess } from "@/lib/acl/engine";
import { hashPassword, hashToken } from "@/lib/crypto";

const SHORT_CODE_ALPHABET =
  "23456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz";

function randomShortCode(length = 10): string {
  const bytes = crypto.randomBytes(length);
  let out = "";
  for (let i = 0; i < length; i++) {
    out += SHORT_CODE_ALPHABET[bytes[i] % SHORT_CODE_ALPHABET.length];
  }
  return out;
}

const createShareSchema = z.object({
  repoSlug: z.string().min(1),
  path: z.string().min(1),
  expiresInHours: z.number().int().min(1).max(24 * 365).default(168),
  password: z.string().max(128).optional(),
});

export async function GET(req: NextRequest) {
  await ensureBootstrapped();
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const repoSlug = req.nextUrl.searchParams.get("repoSlug");
  const notePath = req.nextUrl.searchParams.get("path");
  if (!repoSlug || !notePath) {
    return NextResponse.json(
      { error: "repoSlug and path are required" },
      { status: 400 }
    );
  }

  const repo = await getRepositoryBySlug(repoSlug);
  if (!repo) {
    return NextResponse.json({ error: "Repository not found" }, { status: 404 });
  }

  const db = getDb();
  const nowIso = new Date().toISOString();
  const isAdmin = isAdminRole(user.systemRole);
  const rows = await db.query<{
    id: string;
    repository_id: string;
    path: string;
    password_hash: string | null;
    expires_at: string;
    revoked_at: string | null;
    view_count: number;
    created_at: string;
  }>(
    isAdmin
      ? `SELECT id, repository_id, path, password_hash, expires_at, revoked_at, view_count, created_at
         FROM note_shares
         WHERE repository_id = $1 AND path = $2 AND revoked_at IS NULL AND expires_at > $3
         ORDER BY created_at DESC`
      : `SELECT id, repository_id, path, password_hash, expires_at, revoked_at, view_count, created_at
         FROM note_shares
         WHERE repository_id = $1 AND path = $2 AND created_by_user_id = $3 AND revoked_at IS NULL AND expires_at > $4
         ORDER BY created_at DESC`,
    isAdmin
      ? [repo.id, notePath, nowIso]
      : [repo.id, notePath, user.id, nowIso]
  );

  return NextResponse.json({
    shares: rows.map((r) => ({
      id: r.id,
      repositoryId: r.repository_id,
      path: r.path,
      hasPassword: Boolean(r.password_hash),
      expiresAt: r.expires_at,
      revokedAt: r.revoked_at,
      viewCount: Number(r.view_count || 0),
      createdAt: r.created_at,
    })),
  });
}

export async function POST(req: NextRequest) {
  await ensureBootstrapped();
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const raw = await req.json().catch(() => null);
  const parsed = createShareSchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid share payload" }, { status: 400 });
  }

  const repo = await getRepositoryBySlug(parsed.data.repoSlug);
  if (!repo) {
    return NextResponse.json({ error: "Repository not found" }, { status: 404 });
  }

  const rules = await getAccessRulesForRepo(repo.id);
  const ctx = toPrincipalContext(user);
  if (!evaluatePathAccess(ctx, rules, parsed.data.path, "READ").allowed) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const id = crypto.randomUUID();
  const rawToken = randomShortCode(10);
  const tokenHash = hashToken(rawToken);
  const trimmedPwd = parsed.data.password?.trim();
  const passwordHash = trimmedPwd ? hashPassword(trimmedPwd) : null;
  const now = new Date();
  const expiresAt = new Date(
    now.getTime() + parsed.data.expiresInHours * 60 * 60 * 1000
  ).toISOString();

  const db = getDb();
  await db.run(
    `INSERT INTO note_shares (
       id, token_hash, repository_id, path, created_by_user_id,
       password_hash, expires_at, revoked_at, view_count, created_at
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, NULL, 0, $8)`,
    [
      id,
      tokenHash,
      repo.id,
      parsed.data.path,
      user.id,
      passwordHash,
      expiresAt,
      now.toISOString(),
    ]
  );

  return NextResponse.json({
    share: {
      id,
      token: rawToken,
      sharePath: `/s/${rawToken}`,
      hasPassword: Boolean(passwordHash),
      expiresAt,
      viewCount: 0,
      createdAt: now.toISOString(),
    },
  });
}

export async function DELETE(req: NextRequest) {
  await ensureBootstrapped();
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const id = req.nextUrl.searchParams.get("id");
  if (!id) {
    return NextResponse.json({ error: "id is required" }, { status: 400 });
  }

  const db = getDb();
  const existing = await db.get<{ id: string; created_by_user_id: string }>(
    `SELECT id, created_by_user_id FROM note_shares WHERE id = $1`,
    [id]
  );
  if (!existing) {
    return NextResponse.json({ error: "Share not found" }, { status: 404 });
  }
  if (
    existing.created_by_user_id !== user.id &&
    !isAdminRole(user.systemRole)
  ) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  await db.run(`UPDATE note_shares SET revoked_at = $1 WHERE id = $2`, [
    new Date().toISOString(),
    id,
  ]);
  return NextResponse.json({ ok: true });
}

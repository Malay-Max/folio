import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { ensureBootstrapped } from "@/lib/db/seed";
import { getCurrentUser, isAdminRole } from "@/lib/auth/session";
import { encryptSecret } from "@/lib/crypto";
import { listAllRepositories, writeAuditLog } from "@/lib/db/queries";
import { DEFAULT_IGNORE_GLOBS, syncRepository } from "@/lib/git/sync";

const createRepoSchema = z.object({
  name: z.string().min(1).max(80),
  slug: z
    .string()
    .min(1)
    .max(80)
    .regex(/^[a-z0-9-]+$/),
  remoteUrl: z.string().min(1),
  branch: z.string().min(1).default("main"),
  authType: z.enum(["NONE", "HTTPS_PAT", "SSH_KEY"]).default("NONE"),
  credentials: z.string().optional(),
  webhookSecret: z.string().optional(),
  enableWikilinks: z.boolean().default(true),
  showCommitAuthor: z.boolean().default(false),
  ignoreGlobs: z.array(z.string()).optional(),
});

export async function GET() {
  await ensureBootstrapped();
  const user = await getCurrentUser();
  if (!user || !isAdminRole(user.systemRole)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const repositories = await listAllRepositories();
  return NextResponse.json({ repositories });
}

export async function POST(req: NextRequest) {
  await ensureBootstrapped();
  const user = await getCurrentUser();
  if (!user || user.systemRole !== "SUPER_ADMIN") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const body = await req.json().catch(() => null);
  const parsed = createRepoSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid repository configuration", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const data = parsed.data;
  const db = getDb();
  const existing = await db.get<{ id: string }>(
    `SELECT id FROM repositories WHERE slug = $1`,
    [data.slug]
  );
  if (existing) {
    return NextResponse.json(
      { error: "A repository with that slug already exists." },
      { status: 409 }
    );
  }

  const repoId = crypto.randomUUID();
  const encCreds =
    data.authType !== "NONE" && data.credentials?.trim()
      ? encryptSecret(data.credentials.trim())
      : null;
  const encWebhook = data.webhookSecret?.trim()
    ? encryptSecret(data.webhookSecret.trim())
    : null;
  const now = new Date().toISOString();

  await db.run(
    `INSERT INTO repositories (
       id, slug, name, remote_url, branch, auth_type,
       encrypted_credentials, webhook_secret_encrypted,
       sync_status, ignore_globs, enable_wikilinks, show_commit_author, created_at
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'IDLE', $9, $10, $11, $12)`,
    [
      repoId,
      data.slug,
      data.name.trim(),
      data.remoteUrl.trim(),
      data.branch.trim(),
      data.authType,
      encCreds,
      encWebhook,
      JSON.stringify(
        data.ignoreGlobs && data.ignoreGlobs.length > 0
          ? data.ignoreGlobs
          : DEFAULT_IGNORE_GLOBS
      ),
      data.enableWikilinks ? 1 : 0,
      data.showCommitAuthor ? 1 : 0,
      now,
    ]
  );

  await writeAuditLog({
    actorUserId: user.id,
    action: "REPO_CREATED",
    targetType: "REPOSITORY",
    targetId: repoId,
    metadata: { slug: data.slug, branch: data.branch, authType: data.authType },
  });

  const syncResult = await syncRepository(repoId, "MANUAL");
  return NextResponse.json({ ok: true, repoId, syncResult }, { status: 201 });
}

export async function DELETE(req: NextRequest) {
  await ensureBootstrapped();
  const user = await getCurrentUser();
  if (!user || user.systemRole !== "SUPER_ADMIN") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const id = req.nextUrl.searchParams.get("id");
  if (!id) {
    return NextResponse.json({ error: "Missing id" }, { status: 400 });
  }

  const db = getDb();
  await db.run(`DELETE FROM repositories WHERE id = $1`, [id]);
  await writeAuditLog({
    actorUserId: user.id,
    action: "REPO_DELETED",
    targetType: "REPOSITORY",
    targetId: id,
  });

  return NextResponse.json({ ok: true });
}

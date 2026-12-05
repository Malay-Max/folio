import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { ensureBootstrapped } from "@/lib/db/seed";
import { decryptSecret, verifyGithubHmac } from "@/lib/crypto";
import { syncRepository } from "@/lib/git/sync";

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ repoId: string }> }
) {
  await ensureBootstrapped();
  const { repoId } = await context.params;
  const db = getDb();
  const repo = await db.get<{
    id: string;
    webhook_secret_encrypted: string | null;
  }>(
    `SELECT id, webhook_secret_encrypted FROM repositories WHERE id = $1`,
    [repoId]
  );

  if (!repo || !repo.webhook_secret_encrypted) {
    return NextResponse.json({ error: "Webhook not configured" }, { status: 404 });
  }

  const rawBody = await req.text();
  const signature = req.headers.get("x-hub-signature-256");
  const secret = decryptSecret(repo.webhook_secret_encrypted);

  if (!verifyGithubHmac(rawBody, signature, secret)) {
    return NextResponse.json({ error: "Invalid signature" }, { status: 401 });
  }

  const result = await syncRepository(repo.id, "WEBHOOK");
  return NextResponse.json(result, { status: result.ok ? 200 : 500 });
}

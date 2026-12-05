import path from "node:path";
import { NextRequest, NextResponse } from "next/server";
import { ensureBootstrapped } from "@/lib/db/seed";
import { getCurrentUser, toPrincipalContext } from "@/lib/auth/session";
import { getAccessRulesForRepo, getRepositoryBySlug } from "@/lib/db/queries";
import {
  evaluatePathAccess,
  isPathTraversalAttempt,
  normalizeRepoPath,
} from "@/lib/acl/engine";
import { readRepoFileSafe } from "@/lib/git/sync";

const MIME_MAP: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".svg": "image/svg+xml",
  ".pdf": "application/pdf",
  ".md": "text/markdown; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".csv": "text/csv; charset=utf-8",
  ".json": "application/json; charset=utf-8",
};

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ slug: string }> }
) {
  await ensureBootstrapped();
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { slug } = await context.params;
  const rawPath = req.nextUrl.searchParams.get("path") || "";
  if (!rawPath || isPathTraversalAttempt(rawPath)) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const targetPath = normalizeRepoPath(rawPath);
  const repo = await getRepositoryBySlug(slug);
  if (!repo) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const ctx = toPrincipalContext(user);
  const rules = await getAccessRulesForRepo(repo.id);
  const evaluation = evaluatePathAccess(ctx, rules, targetPath, "READ");
  if (!evaluation.allowed) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const safeFile = readRepoFileSafe(repo.id, targetPath);
  if (!safeFile) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const ext = path.posix.extname(targetPath).toLowerCase();
  const contentType = MIME_MAP[ext] || "application/octet-stream";

  const headers: Record<string, string> = {
    "Content-Type": contentType,
    "X-Content-Type-Options": "nosniff",
    "Cache-Control": "private, max-age=60",
  };

  if (ext === ".svg") {
    headers["Content-Security-Policy"] = "sandbox; default-src 'none'; style-src 'unsafe-inline'";
  }

  return new NextResponse(new Uint8Array(safeFile.buffer), {
    status: 200,
    headers,
  });
}

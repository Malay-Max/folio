import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { ensureBootstrapped } from "@/lib/db/seed";
import { getCurrentUser, isAdminRole } from "@/lib/auth/session";
import { getAccessRulesForRepo, writeAuditLog } from "@/lib/db/queries";
import { normalizeRepoPath } from "@/lib/acl/engine";

const createRuleSchema = z.object({
  repositoryId: z.string().min(1),
  principalType: z.enum(["USER", "GROUP", "AUTHENTICATED", "PUBLIC"]),
  principalId: z.string().nullable().optional(),
  scopeType: z.enum(["REPO", "FOLDER", "FILE"]),
  pathPattern: z.string().min(1),
  recursive: z.boolean().default(true),
  effect: z.enum(["ALLOW", "DENY"]),
  permission: z.enum(["READ", "EXPORT"]).default("READ"),
});

export async function GET(req: NextRequest) {
  await ensureBootstrapped();
  const user = await getCurrentUser();
  if (!user || !isAdminRole(user.systemRole)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const repoId = req.nextUrl.searchParams.get("repoId");
  if (!repoId) {
    const db = getDb();
    const repos = await db.query<{ id: string }>(`SELECT id FROM repositories`);
    const all = [];
    for (const r of repos) {
      all.push(...(await getAccessRulesForRepo(r.id)));
    }
    return NextResponse.json({ rules: all });
  }

  const rules = await getAccessRulesForRepo(repoId);
  return NextResponse.json({ rules });
}

export async function POST(req: NextRequest) {
  await ensureBootstrapped();
  const user = await getCurrentUser();
  if (!user || !isAdminRole(user.systemRole)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const body = await req.json().catch(() => null);
  const parsed = createRuleSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid rule payload" }, { status: 400 });
  }

  const d = parsed.data;
  const normalizedPattern =
    d.scopeType === "REPO" ? "*" : normalizeRepoPath(d.pathPattern);

  const ruleId = crypto.randomUUID();
  const db = getDb();
  await db.run(
    `INSERT INTO access_rules (
       id, repository_id, principal_type, principal_id, scope_type,
       path_pattern, recursive, effect, permission, created_at
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
    [
      ruleId,
      d.repositoryId,
      d.principalType,
      d.principalType === "USER" || d.principalType === "GROUP"
        ? d.principalId || null
        : null,
      d.scopeType,
      normalizedPattern,
      d.recursive ? 1 : 0,
      d.effect,
      d.permission,
      new Date().toISOString(),
    ]
  );

  await writeAuditLog({
    actorUserId: user.id,
    action: "ACL_RULE_CREATED",
    targetType: "ACCESS_RULE",
    targetId: ruleId,
    metadata: { ...d, pathPattern: normalizedPattern },
  });

  return NextResponse.json({ ok: true, id: ruleId }, { status: 201 });
}

export async function DELETE(req: NextRequest) {
  await ensureBootstrapped();
  const user = await getCurrentUser();
  if (!user || !isAdminRole(user.systemRole)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const id = req.nextUrl.searchParams.get("id");
  if (!id) {
    return NextResponse.json({ error: "Missing id" }, { status: 400 });
  }

  const db = getDb();
  await db.run(`DELETE FROM access_rules WHERE id = $1`, [id]);
  await writeAuditLog({
    actorUserId: user.id,
    action: "ACL_RULE_DELETED",
    targetType: "ACCESS_RULE",
    targetId: id,
  });

  return NextResponse.json({ ok: true });
}

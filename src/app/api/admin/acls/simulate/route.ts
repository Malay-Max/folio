import { NextRequest, NextResponse } from "next/server";
import { ensureBootstrapped } from "@/lib/db/seed";
import {
  getCurrentUser,
  getUserById,
  isAdminRole,
  toPrincipalContext,
} from "@/lib/auth/session";
import {
  getAccessRulesForRepo,
  getRepoNodes,
  getRepositoryById,
} from "@/lib/db/queries";
import {
  buildPrunedTree,
  evaluatePathAccess,
  flattenAuthorizedFiles,
  normalizeRepoPath,
} from "@/lib/acl/engine";

export async function GET(req: NextRequest) {
  await ensureBootstrapped();
  const admin = await getCurrentUser();
  if (!admin || !isAdminRole(admin.systemRole)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const userId = req.nextUrl.searchParams.get("userId");
  const repoId = req.nextUrl.searchParams.get("repoId");
  const targetPath = req.nextUrl.searchParams.get("path") || "";

  if (!repoId) {
    return NextResponse.json({ error: "repoId is required" }, { status: 400 });
  }

  const repo = await getRepositoryById(repoId);
  if (!repo) {
    return NextResponse.json({ error: "Repository not found" }, { status: 404 });
  }

  const simUser = userId && userId !== "ANONYMOUS" ? await getUserById(userId) : null;
  const ctx = toPrincipalContext(simUser);

  const [nodes, rules] = await Promise.all([
    getRepoNodes(repo.id),
    getAccessRulesForRepo(repo.id),
  ]);

  const prunedTree = buildPrunedTree(nodes, ctx, rules);
  const accessibleFiles = flattenAuthorizedFiles(prunedTree);
  const allFiles = nodes.filter((n) => n.nodeType === "FILE");

  const normPath = normalizeRepoPath(targetPath);
  const evaluation = normPath
    ? evaluatePathAccess(ctx, rules, normPath, "READ")
    : null;

  return NextResponse.json({
    simulatedUser: simUser
      ? {
          id: simUser.id,
          name: simUser.name,
          email: simUser.email,
          systemRole: simUser.systemRole,
          groupNames: simUser.groupNames,
        }
      : {
          id: "ANONYMOUS",
          name: "Public / Anonymous",
          email: "unauthenticated",
          systemRole: "ANONYMOUS",
          groupNames: [],
        },
    repository: { id: repo.id, slug: repo.slug, name: repo.name },
    prunedTree,
    accessibleCount: accessibleFiles.length,
    totalCount: allFiles.length,
    evaluation,
  });
}

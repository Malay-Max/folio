import { redirect } from "next/navigation";
import { getDb } from "@/lib/db";
import { ensureBootstrapped } from "@/lib/db/seed";
import { getCurrentUser, isAdminRole, toPrincipalContext } from "@/lib/auth/session";
import {
  getAccessRulesForRepo,
  getAuthorizedRepositoriesWithCounts,
  getAuthorizedTreeForRepo,
  getRecentSyncJobs,
  getUserBookmarks,
  listAllRepositories,
} from "@/lib/db/queries";
import { WorkspaceShell } from "@/components/WorkspaceShell";
import { SettingsClient } from "@/components/SettingsClient";
import type { TreeNode } from "@/lib/types";

function collectDirPaths(nodes: TreeNode[], out: string[] = []): string[] {
  for (const n of nodes) {
    if (n.nodeType === "DIR") {
      out.push(n.path);
      if (n.children) collectDirPaths(n.children, out);
    }
  }
  return out;
}

export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  await ensureBootstrapped();
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const ctx = toPrincipalContext(user);
  const authorizedRepos = await getAuthorizedRepositoriesWithCounts(ctx);
  const activeRepo = authorizedRepos[0] || null;
  const [treeData, bookmarks] = await Promise.all([
    activeRepo
      ? getAuthorizedTreeForRepo(activeRepo.id, ctx)
      : Promise.resolve({ tree: [], flatFiles: [], totalFiles: 0 }),
    getUserBookmarks(user.id, ctx),
  ]);

  const totalAccessibleNotes = authorizedRepos.reduce(
    (s, r) => s + r.accessibleNoteCount,
    0
  );

  const permittedFolders: Array<{
    key: string;
    repoSlug: string;
    repoName: string;
    path: string;
  }> = [];
  for (const r of authorizedRepos) {
    const t =
      r.id === activeRepo?.id
        ? treeData
        : await getAuthorizedTreeForRepo(r.id, ctx);
    for (const dirPath of collectDirPaths(t.tree)) {
      permittedFolders.push({
        key: `${r.slug}:${dirPath}`,
        repoSlug: r.slug,
        repoName: r.name,
        path: dirPath,
      });
    }
  }

  const isAdmin = isAdminRole(user.systemRole);
  let allRepos = authorizedRepos;
  let allRules: Awaited<ReturnType<typeof getAccessRulesForRepo>> = [];
  let adminUsers: Array<{
    id: string;
    email: string;
    name: string;
    systemRole: string;
    status: string;
    studySyncEnabled?: boolean;
    studySyncToken?: string | null;
    groupIds: string[];
    groupNames: string[];
  }> = [];
  let adminGroups: Array<{
    id: string;
    name: string;
    description: string;
    memberIds: string[];
  }> = [];
  let syncJobs: Awaited<ReturnType<typeof getRecentSyncJobs>> = [];
  let auditLogs: Array<{
    id: string;
    action: string;
    target_type: string;
    target_id: string;
    metadata: string;
    created_at: string;
  }> = [];

  if (isAdmin) {
    const db = getDb();
    const rawAllRepos = await listAllRepositories();
    allRepos = rawAllRepos.map((r) => ({ ...r, accessibleNoteCount: 0 }));
    for (const r of rawAllRepos) {
      allRules.push(...(await getAccessRulesForRepo(r.id)));
    }

    const userRows = await db.query<{
      id: string;
      email: string;
      name: string;
      system_role: string;
      status: string;
      study_sync_enabled: number;
      study_sync_token: string | null;
    }>(
      `SELECT id, email, name, system_role, status, study_sync_enabled, study_sync_token FROM users ORDER BY created_at ASC`
    );
    const groupRows = await db.query<{
      id: string;
      name: string;
      description: string;
    }>(`SELECT id, name, description FROM groups ORDER BY name ASC`);
    const memberRows = await db.query<{ group_id: string; user_id: string }>(
      `SELECT group_id, user_id FROM group_members`
    );

    adminGroups = groupRows.map((g) => ({
      ...g,
      memberIds: memberRows
        .filter((m) => m.group_id === g.id)
        .map((m) => m.user_id),
    }));

    adminUsers = userRows.map((u) => {
      const gids = memberRows
        .filter((m) => m.user_id === u.id)
        .map((m) => m.group_id);
      const gnames = groupRows
        .filter((g) => gids.includes(g.id))
        .map((g) => g.name);
      return {
        id: u.id,
        email: u.email,
        name: u.name,
        systemRole: u.system_role,
        status: u.status,
        studySyncEnabled: Boolean(u.study_sync_enabled),
        studySyncToken: u.study_sync_token ?? null,
        groupIds: gids,
        groupNames: gnames,
      };
    });

    syncJobs = await getRecentSyncJobs();
    auditLogs = await db.query<{
      id: string;
      action: string;
      target_type: string;
      target_id: string;
      metadata: string;
      created_at: string;
    }>(`SELECT id, action, target_type, target_id, metadata, created_at FROM audit_logs ORDER BY created_at DESC LIMIT 30`);
  }

  const rightPane = (
    <div className="space-y-space-sm">
      <div className="flex items-center justify-between px-space-xs">
        <span className="font-ui-label-sm text-on-surface-variant uppercase tracking-wider font-semibold">
          Settings Sections
        </span>
        <span className="material-symbols-outlined text-on-surface-variant text-sm">
          settings
        </span>
      </div>
      <nav className="space-y-0.5 font-ui-label-md">
        <a
          href="#sec-prefs"
          className="flex items-center gap-2 px-2 py-1.5 rounded-lg bg-surface-container-lowest text-primary font-semibold shadow-sm"
        >
          <span>1. Reader Preferences</span>
        </a>
        {isAdmin && (
          <>
            <a
              href="#sec-webhook"
              className="flex items-center gap-2 px-2 py-1.5 rounded-lg text-on-surface-variant hover:bg-surface-container hover:text-on-surface"
            >
              <span>2. Connected Vaults</span>
            </a>
            <a
              href="#sec-acl"
              className="flex items-center gap-2 px-2 py-1.5 rounded-lg text-on-surface-variant hover:bg-surface-container hover:text-on-surface"
            >
              <span>3. Path-Based ACL &amp; Simulator</span>
            </a>
          </>
        )}
      </nav>

      {isAdmin && (
        <div className="bg-surface-container-lowest p-space-sm rounded-xl shadow-sm space-y-space-xs border border-outline-variant/30">
          <span className="font-ui-label-sm text-on-surface-variant uppercase tracking-wider font-semibold block">
            RBAC Policy Summary
          </span>
          <div className="space-y-1.5 font-ui-label-sm tabular-nums">
            <div className="flex items-center justify-between">
              <span className="text-on-surface-variant">Active Role</span>
              <span className="font-semibold text-tertiary">{user.systemRole}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-on-surface-variant">Allow Rules</span>
              <span className="font-mono">
                {allRules.filter((r) => r.effect === "ALLOW").length} rules
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-on-surface-variant">Deny Rules</span>
              <span className="font-mono">
                {allRules.filter((r) => r.effect === "DENY").length} rules
              </span>
            </div>
          </div>
        </div>
      )}
    </div>
  );

  return (
    <WorkspaceShell
      user={user}
      repositories={authorizedRepos}
      activeRepo={activeRepo}
      tree={treeData.tree}
      bookmarks={bookmarks}
      totalAccessibleNotes={totalAccessibleNotes}
      mobileTitle="Settings"
      rightPane={rightPane}
    >
      <SettingsClient
        user={user}
        permittedFolders={permittedFolders}
        initialRepos={allRepos}
        initialRules={allRules}
        initialUsers={adminUsers}
        initialGroups={adminGroups}
        initialSyncJobs={syncJobs}
        initialAuditLogs={auditLogs}
      />
    </WorkspaceShell>
  );
}

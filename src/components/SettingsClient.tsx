"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useReaderPrefs, ThemeQuickPill } from "./ThemeProvider";
import { AppSelect } from "./AppSelect";
import { DEFAULT_USER_PREFERENCES } from "@/lib/types";
import {
  clearAllOfflineData,
  flushOfflineSyncQueue,
  getOfflineStorageStats,
} from "@/lib/offline/offline-store";
import { useOnlineStatus } from "@/lib/offline/use-online-status";
import type {
  AccessRuleRecord,
  RepositoryRecord,
  SyncJobRecord,
  TreeNode,
  UserRecord,
} from "@/lib/types";

interface AdminUserItem {
  id: string;
  email: string;
  name: string;
  systemRole: string;
  status: string;
  studySyncEnabled?: boolean;
  studySyncToken?: string | null;
  groupIds: string[];
  groupNames: string[];
}

interface AdminGroupItem {
  id: string;
  name: string;
  description: string;
  memberIds: string[];
}

interface AuditLogItem {
  id: string;
  action: string;
  target_type: string;
  target_id: string;
  metadata: string;
  created_at: string;
}

interface SimResult {
  simulatedUser: {
    id: string;
    name: string;
    email: string;
    systemRole: string;
    groupNames: string[];
  };
  accessibleCount: number;
  totalCount: number;
  prunedTree: TreeNode[];
  evaluation: {
    allowed: boolean;
    canExport: boolean;
    reason: string;
  } | null;
}

function SimTreePreview({ nodes }: { nodes: TreeNode[] }) {
  if (nodes.length === 0) {
    return (
      <div className="text-xs text-on-surface-variant py-3 text-center">
        No folders or notes visible to this user.
      </div>
    );
  }
  return (
    <ul className="space-y-1 text-xs font-code-inline">
      {nodes.map((n) => (
        <li key={n.path} className="pl-2">
          <div className="flex items-center gap-1.5 py-0.5 text-on-surface">
            <span className="material-symbols-outlined text-[15px] text-primary">
              {n.nodeType === "DIR" ? "folder_open" : "description"}
            </span>
            <span>{n.name}</span>
          </div>
          {n.children && n.children.length > 0 && (
            <div className="pl-3 border-l border-outline-variant/40">
              <SimTreePreview nodes={n.children} />
            </div>
          )}
        </li>
      ))}
    </ul>
  );
}

export function SettingsClient({
  user,
  initialRepos,
  initialRules,
  initialUsers,
  initialGroups,
  initialSyncJobs,
  initialAuditLogs,
}: {
  user: UserRecord;
  initialRepos: RepositoryRecord[];
  initialRules: AccessRuleRecord[];
  initialUsers: AdminUserItem[];
  initialGroups: AdminGroupItem[];
  initialSyncJobs: SyncJobRecord[];
  initialAuditLogs: AuditLogItem[];
}) {
  const router = useRouter();
  const isOnline = useOnlineStatus();
  const { prefs, updatePrefs } = useReaderPrefs();
  const [excludeInput, setExcludeInput] = useState("");
  const [offlineStats, setOfflineStats] = useState<{
    notesCount: number;
    topicsCount: number;
    questionsCount: number;
    pendingQueueCount: number;
  } | null>(null);
  const [offlineActionBusy, setOfflineActionBusy] = useState(false);

  const loadOfflineStats = async () => {
    const s = await getOfflineStorageStats().catch(() => null);
    if (s) setOfflineStats(s);
  };

  React.useEffect(() => {
    void loadOfflineStats();
    const onUpd = () => void loadOfflineStats();
    window.addEventListener("folio:offline-updated", onUpd);
    window.addEventListener("folio:queue-updated", onUpd);
    return () => {
      window.removeEventListener("folio:offline-updated", onUpd);
      window.removeEventListener("folio:queue-updated", onUpd);
    };
  }, []);
  const excludedFolders =
    prefs.excludedFolders ?? DEFAULT_USER_PREFERENCES.excludedFolders ?? [];

  const updateExcludedFolders = async (next: string[]) => {
    const cleaned = Array.from(
      new Set(next.map((s) => s.trim()).filter(Boolean))
    );
    await updatePrefs({ excludedFolders: cleaned });
    setStatusBanner("Excluded folders updated for navigation & search.");
    router.refresh();
  };
  const isAdmin =
    user.systemRole === "SUPER_ADMIN" || user.systemRole === "REPO_ADMIN";
  const isSuperAdmin = user.systemRole === "SUPER_ADMIN";

  const [repos, setRepos] = useState(initialRepos);
  const [rules, setRules] = useState(initialRules);
  const [users, setUsers] = useState(initialUsers);
  const [groups, setGroups] = useState(initialGroups);
  const [syncJobs] = useState(initialSyncJobs);
  const [auditLogs] = useState(initialAuditLogs);

  const [syncingId, setSyncingId] = useState<string | null>(null);
  const [copiedWebhookId, setCopiedWebhookId] = useState<string | null>(null);
  const [statusBanner, setStatusBanner] = useState<string | null>(null);

  // Add Repo Form State
  const [showAddRepo, setShowAddRepo] = useState(false);
  const [repoName, setRepoName] = useState("");
  const [repoSlug, setRepoSlug] = useState("");
  const [repoUrl, setRepoUrl] = useState("");
  const [repoBranch, setRepoBranch] = useState("main");
  const [repoAuthType, setRepoAuthType] = useState<"NONE" | "HTTPS_PAT" | "SSH_KEY">("NONE");
  const [repoCreds, setRepoCreds] = useState("");
  const [repoWebhookSecret, setRepoWebhookSecret] = useState("");

  // Add ACL Rule Form State
  const [aclRepoId, setAclRepoId] = useState(initialRepos[0]?.id || "");
  const [aclPrincipalType, setAclPrincipalType] = useState<
    "USER" | "GROUP" | "AUTHENTICATED" | "PUBLIC"
  >("GROUP");
  const [aclPrincipalId, setAclPrincipalId] = useState(initialGroups[0]?.id || "");
  const [aclScopeType, setAclScopeType] = useState<"REPO" | "FOLDER" | "FILE">(
    "FOLDER"
  );
  const [aclPattern, setAclPattern] = useState("01-Mathematics/**");
  const [aclEffect, setAclEffect] = useState<"ALLOW" | "DENY">("ALLOW");
  const [aclRecursive, setAclRecursive] = useState(true);

  // Simulator State
  const [simUserId, setSimUserId] = useState(
    initialUsers.find((u) => u.systemRole === "MEMBER")?.id || "ANONYMOUS"
  );
  const [simRepoId, setSimRepoId] = useState(initialRepos[0]?.id || "");
  const [simPath, setSimPath] = useState(
    "01-Mathematics/01-Linear-Algebra/03-singular-value-decomposition.md"
  );
  const [simResult, setSimResult] = useState<SimResult | null>(null);
  const [simLoading, setSimLoading] = useState(false);

  // User & Group Creation State
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] = useState<"MEMBER" | "REPO_ADMIN">("MEMBER");
  const [inviteUrlOut, setInviteUrlOut] = useState<string | null>(null);
  const [newGroupName, setNewGroupName] = useState("");
  const [memberAssignUserId, setMemberAssignUserId] = useState(
    initialUsers.find((u) => u.systemRole === "MEMBER")?.id || ""
  );
  const [memberAssignGroupId, setMemberAssignGroupId] = useState(
    initialGroups[0]?.id || ""
  );

  const handleSyncRepo = async (repoId: string) => {
    setSyncingId(repoId);
    setStatusBanner(null);
    try {
      const res = await fetch(`/api/admin/repos/${repoId}/sync`, {
        method: "POST",
      });
      const data = await res.json();
      if (res.ok) {
        setStatusBanner(
          `Synced repository (${data.filesChanged} changes, commit ${data.commitSha?.slice(0, 7) || ""}).`
        );
        router.refresh();
      } else {
        setStatusBanner(`Sync failed: ${data.error || "Unknown error"}`);
      }
    } finally {
      setSyncingId(null);
    }
  };

  const handleAddRepo = async (e: React.FormEvent) => {
    e.preventDefault();
    setStatusBanner(null);
    const res = await fetch("/api/admin/repos", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: repoName,
        slug: repoSlug,
        remoteUrl: repoUrl,
        branch: repoBranch,
        authType: repoAuthType,
        credentials: repoCreds,
        webhookSecret: repoWebhookSecret,
        enableWikilinks: true,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setStatusBanner(`Error adding repository: ${data.error}`);
      return;
    }
    setShowAddRepo(false);
    setRepoName("");
    setRepoSlug("");
    setRepoUrl("");
    setRepoCreds("");
    if (data.syncResult && !data.syncResult.ok) {
      setStatusBanner(
        `Vault "${repoName}" added, but sync failed: ${data.syncResult.error || "Unknown Git error"}`
      );
    } else {
      setStatusBanner(
        `Repository "${repoName}" connected and synced (${data.syncResult?.filesChanged ?? 0} files indexed)!`
      );
    }
    const listRes = await fetch("/api/admin/repos");
    if (listRes.ok) {
      const listData = await listRes.json();
      setRepos(listData.repositories || []);
    }
    router.refresh();
  };

  const handleAddAcl = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch("/api/admin/acls", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        repositoryId: aclRepoId,
        principalType: aclPrincipalType,
        principalId:
          aclPrincipalType === "USER" || aclPrincipalType === "GROUP"
            ? aclPrincipalId
            : null,
        scopeType: aclScopeType,
        pathPattern: aclScopeType === "REPO" ? "*" : aclPattern,
        recursive: aclRecursive,
        effect: aclEffect,
        permission: "READ",
      }),
    });
    if (res.ok) {
      const listRes = await fetch(`/api/admin/acls?repoId=${encodeURIComponent(aclRepoId)}`);
      if (listRes.ok) {
        const d = await listRes.json();
        setRules(d.rules || []);
      }
      setStatusBanner("ACL rule created.");
      router.refresh();
    }
  };

  const handleDeleteAcl = async (ruleId: string) => {
    const res = await fetch(`/api/admin/acls?id=${encodeURIComponent(ruleId)}`, {
      method: "DELETE",
    });
    if (res.ok) {
      setRules((prev) => prev.filter((r) => r.id !== ruleId));
      router.refresh();
    }
  };

  const runSimulator = async () => {
    if (!simRepoId) return;
    setSimLoading(true);
    try {
      const qs = new URLSearchParams({
        userId: simUserId,
        repoId: simRepoId,
        path: simPath,
      });
      const res = await fetch(`/api/admin/acls/simulate?${qs.toString()}`);
      if (res.ok) {
        setSimResult(await res.json());
      }
    } finally {
      setSimLoading(false);
    }
  };

  const handleInviteUser = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch("/api/admin/users", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        mode: "INVITE",
        email: inviteEmail,
        systemRole: inviteRole,
      }),
    });
    const data = await res.json();
    if (res.ok && data.invitePath) {
      setInviteUrlOut(`${window.location.origin}${data.invitePath}`);
      setInviteEmail("");
    } else {
      setStatusBanner(data.error || "Could not create invite");
    }
  };

  const toggleUserStatus = async (u: AdminUserItem) => {
    const next = u.status === "ACTIVE" ? "SUSPENDED" : "ACTIVE";
    const res = await fetch("/api/admin/users", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ userId: u.id, status: next }),
    });
    if (res.ok) {
      setUsers((prev) =>
        prev.map((item) => (item.id === u.id ? { ...item, status: next } : item))
      );
    }
  };

  const toggleUserKindleSync = async (
    u: AdminUserItem,
    opts?: { regenerate?: boolean }
  ) => {
    const nextEnabled = opts?.regenerate ? true : !u.studySyncEnabled;
    const res = await fetch("/api/admin/users", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        userId: u.id,
        studySyncEnabled: nextEnabled,
        regenerateStudySyncToken: Boolean(opts?.regenerate),
      }),
    });
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      studySyncEnabled?: boolean;
      studySyncToken?: string | null;
    };
    if (res.ok) {
      setUsers((prev) =>
        prev.map((item) =>
          item.id === u.id
            ? {
                ...item,
                studySyncEnabled: data.studySyncEnabled ?? nextEnabled,
                studySyncToken:
                  data.studySyncToken !== undefined
                    ? data.studySyncToken
                    : item.studySyncToken,
              }
            : item
        )
      );
      setStatusBanner(
        opts?.regenerate
          ? `Regenerated Kindle Sync token for ${u.name}.`
          : `Kindle Sync ${nextEnabled ? "enabled" : "disabled"} for ${u.name}.`
      );
      router.refresh();
    }
  };

  const handleCreateGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newGroupName.trim()) return;
    const res = await fetch("/api/admin/groups", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: newGroupName.trim() }),
    });
    if (res.ok) {
      setNewGroupName("");
      const gRes = await fetch("/api/admin/groups");
      if (gRes.ok) {
        const gData = await gRes.json();
        setGroups(gData.groups || []);
      }
    }
  };

  const handleGroupMember = async (action: "ADD" | "REMOVE") => {
    if (!memberAssignGroupId || !memberAssignUserId) return;
    const res = await fetch("/api/admin/groups/members", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        groupId: memberAssignGroupId,
        userId: memberAssignUserId,
        action,
      }),
    });
    if (res.ok) {
      const uRes = await fetch("/api/admin/users");
      if (uRes.ok) {
        const uData = await uRes.json();
        setUsers(uData.users || []);
      }
      setStatusBanner(`Updated group membership (${action}).`);
    }
  };

  return (
    <div className="px-4 md:px-space-lg py-space-md md:py-space-lg flex justify-center">
      <div className="w-full max-w-4xl bg-surface-container-lowest rounded-xl border border-outline-variant/40 shadow-sm p-4 sm:p-space-lg space-y-space-lg">
      {/* Header */}
      <div className="flex items-center justify-between flex-wrap gap-space-md" id="sec-vault">
        <div className="flex flex-col gap-space-xs">
          <div className="flex items-center gap-space-xs text-on-surface-variant font-ui-label-sm">
            <Link href="/" className="hidden md:inline-flex hover:text-primary items-center gap-1">
              <span className="material-symbols-outlined text-[16px]">
                arrow_back
              </span>
              <span>Study Home</span>
            </Link>
            <span className="hidden md:inline">/</span>
            <span className="text-on-surface font-semibold">
              Settings {isAdmin ? "& ACL Studio" : ""}
            </span>
          </div>
          <h1 className="font-headline-lg-mobile md:font-headline-lg text-headline-lg-mobile md:text-headline-lg text-on-surface">
            {isAdmin
              ? "Vault Settings & Path-Based ACL"
              : "Reader Preferences & Profile"}
          </h1>
        </div>
        {isAdmin && repos[0] && (
          <button
            type="button"
            disabled={Boolean(syncingId)}
            onClick={() => void handleSyncRepo(repos[0].id)}
            className="px-space-md py-2 rounded-lg bg-primary hover:bg-primary-container text-on-primary font-ui-label-md flex items-center gap-space-xs shadow-sm transition-colors disabled:opacity-60"
          >
            <span
              className={`material-symbols-outlined text-[18px] ${
                syncingId ? "animate-spin" : ""
              }`}
            >
              sync
            </span>
            <span>{syncingId ? "Syncing..." : "Sync Primary Vault"}</span>
          </button>
        )}
      </div>

      {statusBanner && (
        <div className="p-3 rounded-xl bg-secondary-fixed text-on-secondary-fixed font-ui-label-md flex items-center justify-between">
          <span>{statusBanner}</span>
          <button
            type="button"
            onClick={() => setStatusBanner(null)}
            className="text-xs underline"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Reader Preferences (For All Users) */}
      <section
        id="sec-prefs"
        className="bg-surface-container-lowest rounded-xl p-space-md md:p-space-lg shadow-sm border border-outline-variant/40 flex flex-col gap-space-md"
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-space-sm">
            <span className="material-symbols-outlined text-primary text-[20px]">
              tune
            </span>
            <h2 className="font-headline-sm text-headline-sm text-on-surface">
              Reader Preferences
            </h2>
          </div>
          <span className="font-ui-label-sm text-on-surface-variant">
            Synced to profile
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-space-md">
          <div className="flex flex-col gap-space-xs">
            <span className="font-ui-label-sm text-on-surface-variant uppercase">
              Theme
            </span>
            <ThemeQuickPill
              theme={prefs.theme}
              onSelect={(t) => void updatePrefs({ theme: t })}
            />
          </div>

          <div className="flex flex-col gap-space-xs">
            <span className="font-ui-label-sm text-on-surface-variant uppercase">
              Typeface
            </span>
            <div className="grid grid-cols-3 gap-1 bg-surface-container-low p-1 rounded-lg">
              {(
                [
                  { id: "newsreader", label: "Serif" },
                  { id: "inter", label: "Sans" },
                  { id: "mono", label: "Mono" },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => void updatePrefs({ fontFamily: f.id })}
                  className={`py-1.5 rounded font-ui-label-md transition-all ${
                    prefs.fontFamily === f.id
                      ? "bg-surface-container-lowest text-primary font-semibold shadow-sm"
                      : "text-on-surface-variant hover:text-on-surface"
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-col gap-space-xs">
            <span className="font-ui-label-sm text-on-surface-variant uppercase">
              Line Measure
            </span>
            <div className="grid grid-cols-3 gap-1 bg-surface-container-low p-1 rounded-lg">
              {(
                [
                  { id: "58ch", label: "58ch" },
                  { id: "72ch", label: "72ch" },
                  { id: "full", label: "Full" },
                ] as const
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => void updatePrefs({ lineMeasure: m.id })}
                  className={`py-1.5 rounded font-ui-label-md transition-all ${
                    prefs.lineMeasure === m.id
                      ? "bg-surface-container-lowest text-primary font-semibold shadow-sm"
                      : "text-on-surface-variant hover:text-on-surface"
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Excluded Folders for Navigation & Search */}
        <div className="pt-space-sm border-t border-outline-variant/30 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <label className="block font-ui-label-sm uppercase text-on-surface-variant font-semibold">
                Excluded Folders (Navigation &amp; Search)
              </label>
              <p className="text-xs text-on-surface-variant">
                Hide helper folders like <code className="font-mono">assets</code> or{" "}
                <code className="font-mono">templates</code> from the sidebar tree and search results.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {excludedFolders.map((folder) => (
              <span
                key={folder}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-surface-container text-xs font-mono text-on-surface border border-outline-variant/40"
              >
                <span>{folder}</span>
                <button
                  type="button"
                  aria-label={`Remove ${folder}`}
                  onClick={() =>
                    void updateExcludedFolders(
                      excludedFolders.filter((f) => f !== folder)
                    )
                  }
                  className="text-on-surface-variant hover:text-error leading-none"
                >
                  ×
                </button>
              </span>
            ))}
            {excludedFolders.length === 0 && (
              <span className="text-xs text-on-surface-variant italic">
                No folders excluded.
              </span>
            )}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              const val = excludeInput.trim();
              if (!val) return;
              setExcludeInput("");
              void updateExcludedFolders([...excludedFolders, val]);
            }}
            className="flex flex-wrap items-center gap-2"
          >
            <input
              type="text"
              value={excludeInput}
              onChange={(e) => setExcludeInput(e.target.value)}
              placeholder="Folder name or path (e.g. templates, 08 Archive)"
              className="flex-1 min-w-[200px] px-3 py-2 rounded-xl bg-surface-container-low border border-outline-variant/40 text-xs text-on-surface placeholder:text-on-surface-variant focus:outline-none focus:border-primary"
            />
            <button
              type="submit"
              className="px-3.5 py-2 rounded-xl bg-primary text-on-primary text-xs font-semibold hover:bg-primary/90"
            >
              Add Folder
            </button>
          </form>
        </div>

        {/* Offline Storage & Sync Queue */}
        <div className="pt-space-sm border-t border-outline-variant/30 space-y-2.5">
          <div>
            <label className="block font-ui-label-sm uppercase text-on-surface-variant font-semibold">
              Offline Storage &amp; Sync Queue
            </label>
            <p className="text-xs text-on-surface-variant">
              Folders downloaded from the sidebar store notes, images, and attached quizzes locally for offline reading and mock tests.
            </p>
          </div>
          <div className="grid grid-cols-3 gap-2 text-xs">
            <div className="p-2.5 rounded-xl bg-surface-container-low border border-outline-variant/30">
              <div className="text-[11px] text-on-surface-variant">Cached Notes</div>
              <div className="text-base font-bold text-on-surface">
                {offlineStats?.notesCount ?? 0}
              </div>
            </div>
            <div className="p-2.5 rounded-xl bg-surface-container-low border border-outline-variant/30">
              <div className="text-[11px] text-on-surface-variant">Cached Qs</div>
              <div className="text-base font-bold text-on-surface">
                {offlineStats?.questionsCount ?? 0}
              </div>
            </div>
            <div className="p-2.5 rounded-xl bg-surface-container-low border border-outline-variant/30">
              <div className="text-[11px] text-on-surface-variant">Sync Queue</div>
              <div className="text-base font-bold text-amber-600">
                {offlineStats?.pendingQueueCount ?? 0}
              </div>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={!isOnline || offlineActionBusy || (offlineStats?.pendingQueueCount ?? 0) === 0}
              title={!isOnline ? "Connect to internet to sync" : undefined}
              onClick={async () => {
                setOfflineActionBusy(true);
                try {
                  const res = await flushOfflineSyncQueue();
                  await loadOfflineStats();
                  setStatusBanner(
                    `Synced ${res.syncedCount} offline items (${res.remainingCount} remaining).`
                  );
                } finally {
                  setOfflineActionBusy(false);
                }
              }}
              className="px-3.5 py-2 rounded-xl bg-primary text-on-primary text-xs font-semibold hover:bg-primary/90 disabled:opacity-40"
            >
              Sync Queued Results Now
            </button>
            <button
              type="button"
              disabled={offlineActionBusy}
              onClick={async () => {
                setOfflineActionBusy(true);
                try {
                  await clearAllOfflineData(false);
                  await loadOfflineStats();
                  setStatusBanner("Cleared downloaded offline notes & quizzes cache.");
                } finally {
                  setOfflineActionBusy(false);
                }
              }}
              className="px-3.5 py-2 rounded-xl border border-outline-variant/50 bg-surface-container-low hover:bg-surface-container text-xs font-medium text-on-surface disabled:opacity-40"
            >
              Clear Offline Cache
            </button>
          </div>
        </div>

        {/* Kindle Study Sync (visible only if enabled for this user) */}
        {user.studySyncEnabled && (
          <div className="pt-space-sm border-t border-outline-variant/30 space-y-2.5">
            <div>
              <label className="block font-ui-label-sm uppercase text-on-surface-variant font-semibold">
                Kindle Study Sync
              </label>
              <p className="text-xs text-on-surface-variant">
                Use this Bearer token in your Kindle Lua study tracker plugin to sync live timers, sessions, and units.
              </p>
            </div>
            <div className="p-3 rounded-xl bg-surface-container-low border border-outline-variant/40 space-y-2 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-mono text-on-surface truncate max-w-full">
                  {user.studySyncToken || "No token generated yet"}
                </span>
                {user.studySyncToken && (
                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard?.writeText(user.studySyncToken!);
                      setStatusBanner("Copied Kindle Sync token to clipboard.");
                    }}
                    className="px-2.5 py-1 rounded-lg bg-primary text-on-primary font-semibold shrink-0"
                  >
                    Copy Token
                  </button>
                )}
              </div>
              <div className="text-[11px] text-on-surface-variant font-mono space-y-0.5">
                <div>Health: GET /api/health</div>
                <div>Timer: POST /api/sync/timer</div>
                <div>Snapshot: POST /api/sync/snapshot</div>
              </div>
            </div>
          </div>
        )}
      </section>

      {/* Admin Sections */}
      {isAdmin && (
        <>
          {/* Connected Repositories & GitHub Sync */}
          <section className="space-y-space-md" id="sec-webhook">
            <div className="flex items-center justify-between">
              <h2 className="font-headline-sm text-headline-sm text-on-surface">
                Connected Study Vaults ({repos.length})
              </h2>
              {isSuperAdmin && (
                <button
                  type="button"
                  onClick={() => setShowAddRepo((v) => !v)}
                  className="px-3 py-1.5 rounded-lg bg-primary-fixed text-on-primary-fixed font-ui-label-md flex items-center gap-1 hover:opacity-90"
                >
                  <span className="material-symbols-outlined text-[18px]">
                    add
                  </span>
                  <span>Connect GitHub Repo</span>
                </button>
              )}
            </div>

            {showAddRepo && (
              <form
                onSubmit={handleAddRepo}
                className="bg-surface-container-lowest rounded-xl p-space-md border border-primary/40 shadow-sm space-y-3"
              >
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-ui-label-sm uppercase text-on-surface-variant mb-1">
                      Vault Display Name
                    </label>
                    <input
                      required
                      value={repoName}
                      onChange={(e) => {
                        setRepoName(e.target.value);
                        if (!repoSlug) {
                          setRepoSlug(
                            e.target.value
                              .toLowerCase()
                              .replace(/[^a-z0-9]+/g, "-")
                              .replace(/(^-|-$)/g, "")
                          );
                        }
                      }}
                      placeholder="e.g. physics-vault"
                      className="w-full px-3 py-2 rounded-lg bg-surface-container-low border border-outline-variant/50 text-on-surface"
                    />
                  </div>
                  <div>
                    <label className="block font-ui-label-sm uppercase text-on-surface-variant mb-1">
                      URL Slug
                    </label>
                    <input
                      required
                      pattern="[a-z0-9-]+"
                      value={repoSlug}
                      onChange={(e) => setRepoSlug(e.target.value)}
                      placeholder="physics-vault"
                      className="w-full px-3 py-2 rounded-lg bg-surface-container-low border border-outline-variant/50 text-on-surface font-mono"
                    />
                  </div>
                  <div>
                    <label className="block font-ui-label-sm uppercase text-on-surface-variant mb-1">
                      GitHub HTTPS / SSH URL (or local path)
                    </label>
                    <input
                      required
                      value={repoUrl}
                      onChange={(e) => setRepoUrl(e.target.value)}
                      placeholder="https://github.com/you/study-notes.git"
                      className="w-full px-3 py-2 rounded-lg bg-surface-container-low border border-outline-variant/50 text-on-surface font-mono"
                    />
                  </div>
                  <div>
                    <label className="block font-ui-label-sm uppercase text-on-surface-variant mb-1">
                      Branch
                    </label>
                    <input
                      required
                      value={repoBranch}
                      onChange={(e) => setRepoBranch(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg bg-surface-container-low border border-outline-variant/50 text-on-surface font-mono"
                    />
                  </div>
                  <div>
                    <label className="block font-ui-label-sm uppercase text-on-surface-variant mb-1">
                      Auth Method
                    </label>
                    <AppSelect
                      ariaLabel="Auth Method"
                      value={repoAuthType}
                      onChange={(val) =>
                        setRepoAuthType(val as "NONE" | "HTTPS_PAT" | "SSH_KEY")
                      }
                      options={[
                        { value: "NONE", label: "Public / Local (No Auth)" },
                        { value: "HTTPS_PAT", label: "GitHub Fine-Grained PAT" },
                        { value: "SSH_KEY", label: "SSH Deploy Key" },
                      ]}
                    />
                  </div>
                  {repoAuthType !== "NONE" && (
                    <div>
                      <label className="block font-ui-label-sm uppercase text-on-surface-variant mb-1">
                        {repoAuthType === "HTTPS_PAT"
                          ? "Personal Access Token (Encrypted at rest)"
                          : "SSH Private Key (Encrypted at rest)"}
                      </label>
                      <input
                        type="password"
                        value={repoCreds}
                        onChange={(e) => setRepoCreds(e.target.value)}
                        placeholder="github_pat_..."
                        className="w-full px-3 py-2 rounded-lg bg-surface-container-low border border-outline-variant/50 text-on-surface font-mono"
                      />
                    </div>
                  )}
                  <div>
                    <label className="block font-ui-label-sm uppercase text-on-surface-variant mb-1">
                      Webhook Secret (Optional HMAC)
                    </label>
                    <input
                      type="password"
                      value={repoWebhookSecret}
                      onChange={(e) => setRepoWebhookSecret(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg bg-surface-container-low border border-outline-variant/50 text-on-surface font-mono"
                    />
                  </div>
                </div>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setShowAddRepo(false)}
                    className="px-4 py-2 rounded-lg bg-surface-container-low text-on-surface"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="px-4 py-2 rounded-lg bg-primary text-on-primary font-ui-label-md"
                  >
                    Clone &amp; Index Vault
                  </button>
                </div>
              </form>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-space-md">
              {repos.map((r) => (
                <div
                  key={r.id}
                  className="bg-surface-container-lowest rounded-xl p-space-md shadow-sm border border-outline-variant/40 flex flex-col justify-between gap-space-sm"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-space-sm min-w-0">
                      <div className="w-10 h-10 rounded-lg bg-primary-fixed flex items-center justify-center shrink-0">
                        <span
                          className="material-symbols-outlined text-on-primary-fixed"
                          style={{ fontVariationSettings: "'FILL' 1" }}
                        >
                          folder_managed
                        </span>
                      </div>
                      <div className="min-w-0">
                        <h3 className="font-headline-sm text-on-surface truncate">
                          {r.name}
                        </h3>
                        <p className="font-code-block text-xs text-on-surface-variant truncate">
                          #{r.branch} • {r.lastCommitSha?.slice(0, 7) || "pending"}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        disabled={syncingId === r.id}
                        onClick={() => void handleSyncRepo(r.id)}
                        className="px-2.5 py-1 rounded-lg bg-surface-container-low hover:bg-surface-container font-ui-label-sm text-primary flex items-center gap-1 shrink-0"
                      >
                        <span
                          className={`material-symbols-outlined text-[15px] ${
                            syncingId === r.id ? "animate-spin" : ""
                          }`}
                        >
                          sync
                        </span>
                        <span>Sync</span>
                      </button>
                      {isSuperAdmin && (
                        <button
                          type="button"
                          onClick={async () => {
                            const res = await fetch(`/api/admin/repos?id=${encodeURIComponent(r.id)}`, {
                              method: "DELETE",
                            });
                            if (res.ok) {
                              setRepos((prev) => prev.filter((item) => item.id !== r.id));
                              setStatusBanner(`Removed vault "${r.name}".`);
                              router.refresh();
                            }
                          }}
                          className="px-2 py-1 rounded-lg bg-error-container/70 hover:bg-error-container text-on-error-container font-ui-label-sm shrink-0"
                          title="Remove vault"
                        >
                          Delete
                        </button>
                      )}
                    </div>
                  </div>
                  {r.syncStatus === "ERROR" && r.lastError && (
                    <div className="p-2 rounded-lg bg-error-container text-on-error-container text-xs font-mono break-words">
                      Sync Error: {r.lastError}
                    </div>
                  )}
                  <div className="bg-surface-container-low rounded-lg p-2 flex items-center justify-between gap-2">
                    <span className="text-xs font-code-block text-on-surface-variant truncate min-w-0">
                      Webhook: /api/webhooks/git/{r.id}
                    </span>
                    <button
                      type="button"
                      onClick={async () => {
                        const fullUrl = `${window.location.origin}/api/webhooks/git/${r.id}`;
                        await navigator.clipboard.writeText(fullUrl).catch(() => {});
                        setCopiedWebhookId(r.id);
                        setTimeout(() => setCopiedWebhookId(null), 1500);
                      }}
                      className="px-2 py-1 rounded bg-surface-container-lowest hover:bg-surface-container text-primary font-ui-label-sm text-xs flex items-center gap-1 shrink-0 shadow-xs"
                      title="Copy full webhook URL"
                    >
                      <span className="material-symbols-outlined text-[14px]">
                        {copiedWebhookId === r.id ? "check" : "content_copy"}
                      </span>
                      <span>{copiedWebhookId === r.id ? "Copied!" : "Copy"}</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* Granular Path-Based ACL & Effective Permission Simulator */}
          <section
            id="sec-acl"
            className="bg-surface-container-lowest rounded-xl p-space-md md:p-space-lg shadow-sm border border-outline-variant/40 flex flex-col gap-space-md"
          >
            <div className="flex items-center justify-between flex-wrap gap-space-sm">
              <div>
                <h2 className="font-headline-sm text-headline-sm text-on-surface">
                  Granular Path-Based ACL &amp; RBAC Scope
                </h2>
                <p className="font-ui-body text-on-surface-variant">
                  Longest-path specificity with explicit-DENY tiebreak. Unauthorized folders are pruned silently.
                </p>
              </div>
              <button
                type="button"
                onClick={() => void runSimulator()}
                className="px-3 py-1.5 rounded-lg bg-tertiary-fixed text-on-tertiary-fixed font-ui-label-md flex items-center gap-1.5 hover:opacity-90"
              >
                <span className="material-symbols-outlined text-[16px]">
                  visibility
                </span>
                <span>{simLoading ? "Simulating..." : "Run Simulator"}</span>
              </button>
            </div>

            {/* Effective Permission Simulator Panel */}
            <div className="bg-surface-container-low rounded-xl p-space-md space-y-3 border border-outline-variant/40">
              <div className="flex items-center gap-2 font-ui-label-md font-semibold text-tertiary">
                <span className="material-symbols-outlined text-[18px]">
                  person_search
                </span>
                <span>View As User — Effective Permission Simulator</span>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
                <AppSelect
                  ariaLabel="Simulated user"
                  value={simUserId}
                  onChange={setSimUserId}
                  options={[
                    ...users.map((u) => ({
                      value: u.id,
                      label: `${u.name} (${u.systemRole})`,
                    })),
                    { value: "ANONYMOUS", label: "Public / Unauthenticated" },
                  ]}
                />
                <AppSelect
                  ariaLabel="Simulated repository"
                  value={simRepoId}
                  onChange={setSimRepoId}
                  options={repos.map((r) => ({ value: r.id, label: r.name }))}
                />
                <input
                  value={simPath}
                  onChange={(e) => setSimPath(e.target.value)}
                  placeholder="Test path e.g. 04-Personal-Archive/01-my-mistake-log.md"
                  className="px-3 py-2 rounded-xl bg-surface-container-lowest border border-outline-variant/50 text-sm font-mono min-w-0"
                />
              </div>

              {simResult && (
                <div className="bg-surface-container-lowest rounded-lg p-3 space-y-2 border border-outline-variant/40">
                  <div className="flex items-center justify-between flex-wrap gap-2">
                    <span className="font-ui-label-md text-on-surface">
                      Simulated Tree for <strong>{simResult.simulatedUser.name}</strong>:{" "}
                      {simResult.accessibleCount} / {simResult.totalCount} files visible
                    </span>
                    {simResult.evaluation && (
                      <span
                        className={`px-2 py-0.5 rounded font-ui-label-sm ${
                          simResult.evaluation.allowed
                            ? "bg-secondary-fixed text-on-secondary-fixed"
                            : "bg-error-container text-on-error-container"
                        }`}
                      >
                        {simResult.evaluation.allowed ? "ALLOW" : "DENY"} —{" "}
                        {simResult.evaluation.reason}
                      </span>
                    )}
                  </div>
                  <div className="max-h-48 overflow-y-auto p-2 rounded bg-surface-container-low">
                    <SimTreePreview nodes={simResult.prunedTree} />
                  </div>
                </div>
              )}
            </div>

            {/* Add ACL Rule Form */}
            <form
              onSubmit={handleAddAcl}
              className="grid grid-cols-1 md:grid-cols-6 gap-2 bg-surface-container-low p-3 rounded-xl border border-outline-variant/40"
            >
              <AppSelect
                compact
                ariaLabel="Rule repository"
                value={aclRepoId}
                onChange={setAclRepoId}
                options={repos.map((r) => ({ value: r.id, label: r.slug }))}
              />
              <AppSelect
                compact
                ariaLabel="Rule principal type"
                value={aclPrincipalType}
                onChange={(val) => {
                  const pt = val as "USER" | "GROUP" | "AUTHENTICATED" | "PUBLIC";
                  setAclPrincipalType(pt);
                  if (pt === "GROUP") setAclPrincipalId(groups[0]?.id || "");
                  if (pt === "USER") setAclPrincipalId(users[0]?.id || "");
                }}
                options={[
                  { value: "GROUP", label: "Group" },
                  { value: "USER", label: "User" },
                  { value: "AUTHENTICATED", label: "Authenticated" },
                  { value: "PUBLIC", label: "Public" },
                ]}
              />
              {aclPrincipalType === "GROUP" || aclPrincipalType === "USER" ? (
                <AppSelect
                  compact
                  ariaLabel="Rule principal target"
                  value={aclPrincipalId}
                  onChange={setAclPrincipalId}
                  options={
                    aclPrincipalType === "GROUP"
                      ? groups.map((g) => ({ value: g.id, label: g.name }))
                      : users.map((u) => ({ value: u.id, label: u.name }))
                  }
                />
              ) : (
                <div className="px-2.5 py-2 text-xs text-on-surface-variant flex items-center">
                  All {aclPrincipalType.toLowerCase()}
                </div>
              )}
              <AppSelect
                compact
                ariaLabel="Rule scope"
                value={aclScopeType}
                onChange={(val) =>
                  setAclScopeType(val as "REPO" | "FOLDER" | "FILE")
                }
                options={[
                  { value: "FOLDER", label: "Folder" },
                  { value: "FILE", label: "Exact File" },
                  { value: "REPO", label: "Entire Repo" },
                ]}
              />
              <input
                value={aclScopeType === "REPO" ? "*" : aclPattern}
                disabled={aclScopeType === "REPO"}
                onChange={(e) => setAclPattern(e.target.value)}
                placeholder="01-Mathematics/**"
                className="px-2.5 py-2 rounded-xl bg-surface-container-lowest border border-outline-variant/50 text-xs font-mono min-w-0"
              />
              <div className="flex gap-1.5 min-w-0">
                <AppSelect
                  compact
                  ariaLabel="Rule effect"
                  className="flex-1"
                  value={aclEffect}
                  onChange={(val) => setAclEffect(val as "ALLOW" | "DENY")}
                  options={[
                    { value: "ALLOW", label: "ALLOW" },
                    { value: "DENY", label: "DENY" },
                  ]}
                />
                <button
                  type="submit"
                  className="px-3 py-2 rounded-xl bg-primary text-on-primary text-xs font-semibold shrink-0"
                >
                  Add
                </button>
              </div>
              {aclScopeType === "FOLDER" && (
                <label className="md:col-span-6 flex items-center gap-2 text-xs text-on-surface-variant pt-1">
                  <input
                    type="checkbox"
                    checked={aclRecursive}
                    onChange={(e) => setAclRecursive(e.target.checked)}
                  />
                  <span>Recursive subtree (`/**`)</span>
                </label>
              )}
            </form>

            {/* Rules Table */}
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-outline-variant/50 text-on-surface-variant font-ui-label-sm uppercase">
                    <th className="py-2 px-3">Path Pattern</th>
                    <th className="py-2 px-3">Scope</th>
                    <th className="py-2 px-3">Principal</th>
                    <th className="py-2 px-3">Effect</th>
                    <th className="py-2 px-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-outline-variant/30 font-ui-body text-sm">
                  {rules.map((r) => (
                    <tr key={r.id}>
                      <td className="py-2.5 px-3 font-code-inline text-xs text-on-surface">
                        /{r.pathPattern}
                      </td>
                      <td className="py-2.5 px-3 text-xs text-on-surface-variant">
                        {r.scopeType}
                      </td>
                      <td className="py-2.5 px-3 text-on-surface-variant">
                        {r.principalLabel || r.principalType}
                      </td>
                      <td className="py-2.5 px-3">
                        <span
                          className={`px-2 py-0.5 rounded font-ui-label-sm ${
                            r.effect === "ALLOW"
                              ? "bg-secondary-fixed text-on-secondary-fixed"
                              : "bg-error-container text-on-error-container"
                          }`}
                        >
                          {r.effect} ({r.permission.toLowerCase()})
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-right">
                        <button
                          type="button"
                          onClick={() => void handleDeleteAcl(r.id)}
                          className="text-error hover:underline text-xs font-medium"
                        >
                          Remove
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* Users & Groups Management */}
          {isSuperAdmin && (
            <section className="grid grid-cols-1 md:grid-cols-2 gap-space-md">
              <div className="bg-surface-container-low/50 rounded-xl p-space-md border border-outline-variant/40 space-y-3 min-w-0">
                <h3 className="font-headline-sm text-on-surface">
                  Users &amp; Invite Links
                </h3>
                <form
                  onSubmit={handleInviteUser}
                  className="grid grid-cols-1 sm:grid-cols-[minmax(0,1fr)_auto_auto] gap-2 w-full"
                >
                  <input
                    type="email"
                    required
                    value={inviteEmail}
                    onChange={(e) => setInviteEmail(e.target.value)}
                    placeholder="peer@university.edu"
                    className="w-full min-w-0 px-3 py-2 rounded-xl bg-surface-container-lowest border border-outline-variant/50 text-sm"
                  />
                  <AppSelect
                    compact
                    ariaLabel="Invite role"
                    className="w-full sm:w-32 shrink-0"
                    value={inviteRole}
                    onChange={(val) =>
                      setInviteRole(val as "MEMBER" | "REPO_ADMIN")
                    }
                    options={[
                      { value: "MEMBER", label: "Reader" },
                      { value: "REPO_ADMIN", label: "Repo Admin" },
                    ]}
                  />
                  <button
                    type="submit"
                    className="w-full sm:w-auto px-3.5 py-2 rounded-xl bg-primary text-on-primary text-xs font-semibold shrink-0"
                  >
                    Invite
                  </button>
                </form>
                {inviteUrlOut && (
                  <div className="p-2 rounded-lg bg-primary-fixed text-on-primary-fixed text-xs font-mono break-all">
                    Invite URL: {inviteUrlOut}
                  </div>
                )}
                <div className="space-y-2 max-h-72 overflow-y-auto">
                  {users.map((u) => (
                    <div
                      key={u.id}
                      className="flex flex-col gap-1.5 p-2.5 rounded-lg bg-surface-container-lowest border border-outline-variant/30 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-semibold text-on-surface truncate">
                            {u.name}
                          </div>
                          <div className="text-on-surface-variant truncate">
                            {u.email} • {u.groupNames.join(", ") || "No groups"}
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => void toggleUserKindleSync(u)}
                            title="Toggle Kindle Study Sync access"
                            className={`px-2 py-1 rounded font-semibold ${
                              u.studySyncEnabled
                                ? "bg-primary-fixed text-on-primary-fixed"
                                : "bg-surface-container text-on-surface-variant"
                            }`}
                          >
                            {u.studySyncEnabled ? "Kindle: ON" : "Kindle: OFF"}
                          </button>
                          {u.id !== user.id && (
                            <button
                              type="button"
                              onClick={() => void toggleUserStatus(u)}
                              className={`px-2 py-1 rounded font-semibold ${
                                u.status === "ACTIVE"
                                  ? "bg-secondary-fixed text-on-secondary-fixed"
                                  : "bg-error-container text-on-error-container"
                              }`}
                            >
                              {u.status}
                            </button>
                          )}
                        </div>
                      </div>
                      {u.studySyncEnabled && u.studySyncToken && (
                        <div className="flex flex-wrap items-center justify-between gap-1.5 pt-1 border-t border-outline-variant/25">
                          <span className="font-mono text-[11px] text-on-surface-variant truncate max-w-[180px]">
                            {u.studySyncToken}
                          </span>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => {
                                void navigator.clipboard?.writeText(u.studySyncToken!);
                                setStatusBanner(`Copied token for ${u.name}.`);
                              }}
                              className="px-2 py-0.5 rounded bg-surface-container hover:bg-surface-container-high text-on-surface font-medium"
                            >
                              Copy
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                void toggleUserKindleSync(u, { regenerate: true })
                              }
                              className="px-2 py-0.5 rounded bg-surface-container hover:bg-surface-container-high text-on-surface font-medium"
                            >
                              Regenerate
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>

              <div className="bg-surface-container-low/50 rounded-xl p-space-md border border-outline-variant/40 space-y-3 min-w-0">
                <h3 className="font-headline-sm text-on-surface">
                  Study Groups &amp; Memberships
                </h3>
                <form
                  onSubmit={handleCreateGroup}
                  className="grid grid-cols-1 sm:grid-cols-[minmax(0,1fr)_auto] gap-2 w-full"
                >
                  <input
                    value={newGroupName}
                    onChange={(e) => setNewGroupName(e.target.value)}
                    placeholder="New group e.g. Physics-Peers"
                    className="w-full min-w-0 px-3 py-2 rounded-lg bg-surface-container-lowest border border-outline-variant/40 text-sm"
                  />
                  <button
                    type="submit"
                    className="w-full sm:w-auto px-3.5 py-2 rounded-lg bg-primary text-on-primary text-xs font-semibold shrink-0"
                  >
                    Create
                  </button>
                </form>

                <div className="flex flex-wrap gap-1.5">
                  {groups.map((g) => (
                    <span
                      key={g.id}
                      className="px-2.5 py-1 rounded-full bg-surface-container-lowest border border-outline-variant/30 text-xs font-medium text-on-surface"
                    >
                      {g.name} ({g.memberIds.length})
                    </span>
                  ))}
                </div>

                <div className="pt-2 border-t border-outline-variant/30 space-y-2">
                  <span className="font-ui-label-sm uppercase text-on-surface-variant block">
                    Assign / Remove Member
                  </span>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <AppSelect
                      compact
                      ariaLabel="Select user"
                      value={memberAssignUserId}
                      onChange={setMemberAssignUserId}
                      options={users.map((u) => ({ value: u.id, label: u.name }))}
                    />
                    <AppSelect
                      compact
                      ariaLabel="Select group"
                      value={memberAssignGroupId}
                      onChange={setMemberAssignGroupId}
                      options={groups.map((g) => ({ value: g.id, label: g.name }))}
                    />
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => void handleGroupMember("ADD")}
                      className="px-3 py-1.5 rounded-lg bg-secondary text-on-secondary text-xs font-medium"
                    >
                      Add to Group
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleGroupMember("REMOVE")}
                      className="px-3 py-1.5 rounded-lg bg-error-container text-on-error-container text-xs font-medium"
                    >
                      Remove from Group
                    </button>
                  </div>
                </div>
              </div>
            </section>
          )}

          {/* Sync & Audit Logs */}
          <section className="grid grid-cols-1 md:grid-cols-2 gap-space-md">
            <div className="bg-surface-container-lowest rounded-xl p-space-md shadow-sm border border-outline-variant/40 space-y-2">
              <h3 className="font-headline-sm text-on-surface">
                Recent Sync Jobs
              </h3>
              <div className="space-y-1.5 max-h-48 overflow-y-auto text-xs font-mono">
                {syncJobs.map((j) => (
                  <div
                    key={j.id}
                    className="flex items-center justify-between p-2 rounded bg-surface-container-low"
                  >
                    <span>
                      {j.triggerType} • {j.toSha?.slice(0, 7) || "—"} ({j.filesChanged} files)
                    </span>
                    <span
                      className={
                        j.status === "SUCCEEDED" ? "text-secondary" : "text-error"
                      }
                    >
                      {j.status}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            <div className="bg-surface-container-lowest rounded-xl p-space-md shadow-sm border border-outline-variant/40 space-y-2">
              <h3 className="font-headline-sm text-on-surface">
                RBAC &amp; Admin Audit Log
              </h3>
              <div className="space-y-1.5 max-h-48 overflow-y-auto text-xs">
                {auditLogs.map((a) => (
                  <div
                    key={a.id}
                    className="flex items-center justify-between gap-2 p-2 rounded bg-surface-container-low"
                  >
                    <span className="font-mono font-semibold text-on-surface truncate">
                      {a.action}
                    </span>
                    <span className="text-on-surface-variant shrink-0">
                      {new Date(a.created_at).toLocaleTimeString()}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </section>
        </>
      )}
      </div>
    </div>
  );
}

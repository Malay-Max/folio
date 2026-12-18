import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from "react-native";
import { Feather } from "@expo/vector-icons";
import { AppHeader } from "@/components/ui/AppHeader";
import { PipMascot } from "@/components/mascot/PipMascot";
import { SpringPressable, StaggerCard } from "@/components/ui/MotionPrimitives";
import {
  createInviteApi,
  fetchAdminAclsApi,
  fetchAdminRepoFoldersApi,
  fetchAdminUsersApi,
  fetchRepositoriesApi,
  getStoredServerUrl,
  putUserFolderPermissionsApi,
  syncRepoNowApi,
  toggleUserStudySyncApi,
} from "@/lib/api";
import { useApp } from "@/context/AppContext";
import { COLORS, FONTS, RADII, SHADOWS } from "@/theme/tokens";
import type { RepositorySummary } from "@/lib/types";

interface AdminUserRow {
  id: string;
  email: string;
  name: string;
  systemRole: string;
  status: string;
  studySyncEnabled: boolean;
  studySyncToken: string | null;
}

export default function AdminScreen() {
  const { user, showToast } = useApp();
  const isAdmin = user?.systemRole === "SUPER_ADMIN" || user?.systemRole === "REPO_ADMIN";

  const [loading, setLoading] = useState(true);
  const [users, setUsers] = useState<AdminUserRow[]>([]);
  const [repos, setRepos] = useState<RepositorySummary[]>([]);
  const [selectedRepoId, setSelectedRepoId] = useState<string | null>(null);
  const [folders, setFolders] = useState<string[]>([]);
  const [rules, setRules] = useState<
    Array<{
      id: string;
      principalType: string;
      principalId: string | null;
      scopeType: string;
      pathPattern: string;
    }>
  >([]);

  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] = useState<"MEMBER" | "REPO_ADMIN" | "SUPER_ADMIN">("MEMBER");
  const [creatingInvite, setCreatingInvite] = useState(false);

  const [aclModalUser, setAclModalUser] = useState<AdminUserRow | null>(null);
  const [folderFilter, setFolderFilter] = useState("");
  const [syncingRepoId, setSyncingRepoId] = useState<string | null>(null);

  const loadAdmin = useCallback(async () => {
    try {
      const [usersRes, reposRes] = await Promise.all([
        fetchAdminUsersApi(),
        fetchRepositoriesApi(),
      ]);
      setUsers(usersRes.users);
      setRepos(reposRes.repositories);
      const repoId = selectedRepoId || reposRes.repositories[0]?.id || null;
      if (repoId) {
        setSelectedRepoId(repoId);
        const [aclsRes, foldersRes] = await Promise.all([
          fetchAdminAclsApi(repoId),
          fetchAdminRepoFoldersApi(repoId),
        ]);
        setRules(aclsRes.rules);
        setFolders(foldersRes.folders);
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to load Admin data");
    } finally {
      setLoading(false);
    }
  }, [selectedRepoId, showToast]);

  useEffect(() => {
    if (isAdmin) void loadAdmin();
    else setLoading(false);
  }, [isAdmin, loadAdmin]);

  const userFoldersMap = useMemo(() => {
    const map = new Map<string, { fullRepo: boolean; folders: string[] }>();
    for (const r of rules) {
      if (r.principalType !== "USER" || !r.principalId) continue;
      const entry = map.get(r.principalId) || { fullRepo: false, folders: [] };
      if (r.scopeType === "REPO" && r.pathPattern === "*") {
        entry.fullRepo = true;
      } else {
        entry.folders.push(r.pathPattern.replace(/\/\*+$/, ""));
      }
      map.set(r.principalId, entry);
    }
    return map;
  }, [rules]);

  const handleToggleStudySync = async (u: AdminUserRow, enabled: boolean) => {
    try {
      await toggleUserStudySyncApi(u.id, enabled, false);
      await loadAdmin();
      showToast(enabled ? `Kindle Sync enabled for ${u.name}` : `Kindle Sync disabled`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Update failed");
    }
  };

  const handleRegenerateToken = async (u: AdminUserRow) => {
    try {
      await toggleUserStudySyncApi(u.id, true, true);
      await loadAdmin();
      showToast(`Token regenerated for ${u.name}`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Regenerate failed");
    }
  };

  const handleCreateInvite = async () => {
    if (!inviteEmail.trim()) return;
    setCreatingInvite(true);
    try {
      const res = await createInviteApi({
        email: inviteEmail.trim(),
        systemRole: inviteRole,
      });
      const base = await getStoredServerUrl();
      const fullLink = `${base}${res.invitePath}`;
      setInviteEmail("");
      await Share.share({
        message: `You're invited to Folio! Open this link to accept: ${fullLink}`,
        url: fullLink,
      });
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to create invite");
    } finally {
      setCreatingInvite(false);
    }
  };

  const saveUserFolders = async (
    targetUserId: string,
    fullRepoAccess: boolean,
    folderPaths: string[]
  ) => {
    if (!selectedRepoId) return;
    try {
      await putUserFolderPermissionsApi({
        repositoryId: selectedRepoId,
        userId: targetUserId,
        fullRepoAccess,
        folderPaths,
      });
      const aclsRes = await fetchAdminAclsApi(selectedRepoId);
      setRules(aclsRes.rules);
      showToast("Folder permissions updated");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to update ACL");
    }
  };

  if (!isAdmin) {
    return (
      <View style={styles.root}>
        <AppHeader title="Admin & ACL" backHref="/" />
        <View style={styles.centerBox}>
          <PipMascot pose="brassKey" size={88} />
          <Text style={styles.emptyTitle}>Administrator Access Required</Text>
          <Text style={styles.emptySub}>
            Only Super Admins or Repo Admins can manage invites, Kindle permissions, and folder ACLs.
          </Text>
        </View>
      </View>
    );
  }

  return (
    <View style={styles.root}>
      <AppHeader title="Admin & Access" backHref="/" />
      {loading ? (
        <View style={styles.centerBox}>
          <ActivityIndicator size="large" color={COLORS.primary} />
        </View>
      ) : (
        <ScrollView contentContainerStyle={styles.scrollContent}>
          {/* Hero */}
          <StaggerCard index={0} style={styles.heroCard}>
            <PipMascot pose="brassKey" size={70} />
            <View style={{ flex: 1 }}>
              <Text style={styles.heroTitle}>Admin & Access Control</Text>
              <Text style={styles.heroSub}>
                Manage member invites, Kindle Study Sync keys, and recursive folder permissions.
              </Text>
            </View>
          </StaggerCard>

          {/* Repository Sync */}
          <StaggerCard index={1} style={styles.card}>
            <Text style={styles.cardTitle}>Connected Vaults</Text>
            {repos.map((r) => (
              <View key={r.id} style={styles.repoRow}>
                <Pressable
                  style={{ flex: 1 }}
                  onPress={() => setSelectedRepoId(r.id)}
                >
                  <Text style={styles.repoName}>{r.name}</Text>
                  <Text style={styles.repoMeta}>
                    {r.syncStatus} · {r.accessibleNoteCount} notes
                  </Text>
                </Pressable>
                <SpringPressable
                  style={styles.syncBtn}
                  onPress={async () => {
                    setSyncingRepoId(r.id);
                    try {
                      await syncRepoNowApi(r.id);
                      showToast(`Synced ${r.name}`);
                    } catch (err) {
                      showToast(err instanceof Error ? err.message : "Sync error");
                    } finally {
                      setSyncingRepoId(null);
                    }
                  }}
                  disabled={syncingRepoId === r.id}
                >
                  <Feather name="refresh-cw" size={14} color={COLORS.onSecondary} />
                  <Text style={styles.syncBtnText}>
                    {syncingRepoId === r.id ? "Syncing..." : "Sync Now"}
                  </Text>
                </SpringPressable>
              </View>
            ))}
          </StaggerCard>

          {/* Invite Member */}
          {user?.systemRole === "SUPER_ADMIN" ? (
            <StaggerCard index={2} style={styles.card}>
              <Text style={styles.cardTitle}>Invite New Member</Text>
              <TextInput
                style={styles.input}
                placeholder="scholar@example.com"
                placeholderTextColor={COLORS.textMuted}
                value={inviteEmail}
                onChangeText={setInviteEmail}
                autoCapitalize="none"
                keyboardType="email-address"
              />
              <View style={styles.roleRow}>
                {(["MEMBER", "REPO_ADMIN", "SUPER_ADMIN"] as const).map((r) => (
                  <Pressable
                    key={r}
                    style={[styles.roleChip, inviteRole === r && styles.roleChipActive]}
                    onPress={() => setInviteRole(r)}
                  >
                    <Text
                      style={[
                        styles.roleChipText,
                        inviteRole === r && { color: COLORS.onPrimary },
                      ]}
                    >
                      {r}
                    </Text>
                  </Pressable>
                ))}
              </View>
              <SpringPressable
                style={styles.inviteBtn}
                onPress={() => void handleCreateInvite()}
                disabled={creatingInvite || !inviteEmail.trim()}
              >
                <Feather name="send" size={14} color={COLORS.onPrimary} />
                <Text style={styles.inviteBtnText}>
                  {creatingInvite ? "Creating..." : "Create & Share Invite Link"}
                </Text>
              </SpringPressable>
            </StaggerCard>
          ) : null}

          {/* User -> Kindle Sync + Recursive Folder Permissions */}
          <StaggerCard index={3} style={styles.card}>
            <Text style={styles.cardTitle}>Members & Folder ACLs</Text>
            {users.map((u) => {
              const perms = userFoldersMap.get(u.id) || { fullRepo: false, folders: [] };
              const isFullUser =
                u.systemRole === "SUPER_ADMIN" ||
                u.systemRole === "REPO_ADMIN" ||
                perms.fullRepo;
              return (
                <View key={u.id} style={styles.userCard}>
                  <View style={styles.userTopRow}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.userName}>{u.name}</Text>
                      <Text style={styles.userEmail}>
                        {u.email} · {u.systemRole}
                      </Text>
                    </View>
                    {user?.systemRole === "SUPER_ADMIN" ? (
                      <View style={styles.syncToggleRow}>
                        <Text style={styles.toggleLbl}>Kindle</Text>
                        <Switch
                          value={u.studySyncEnabled}
                          onValueChange={(v) => void handleToggleStudySync(u, v)}
                          trackColor={{ true: COLORS.secondary, false: COLORS.borderHairline }}
                        />
                      </View>
                    ) : null}
                  </View>

                  {u.studySyncEnabled && u.studySyncToken ? (
                    <View style={styles.tokenMiniRow}>
                      <Text style={styles.tokenMini} numberOfLines={1}>
                        {u.studySyncToken}
                      </Text>
                      <Pressable onPress={() => void handleRegenerateToken(u)}>
                        <Text style={styles.regenText}>Regenerate</Text>
                      </Pressable>
                    </View>
                  ) : null}

                  <View style={styles.aclSection}>
                    <Text style={styles.aclLabel}>Permitted Folders:</Text>
                    <View style={styles.aclChipsRow}>
                      {isFullUser ? (
                        <View style={[styles.aclChip, { backgroundColor: COLORS.secondarySoft }]}>
                          <Text style={[styles.aclChipText, { color: COLORS.secondary }]}>
                            Full Vault Access (*)
                          </Text>
                          {perms.fullRepo && u.systemRole === "MEMBER" ? (
                            <Pressable onPress={() => void saveUserFolders(u.id, false, [])}>
                              <Feather name="x" size={12} color={COLORS.secondary} />
                            </Pressable>
                          ) : null}
                        </View>
                      ) : perms.folders.length === 0 ? (
                        <Text style={styles.aclEmpty}>No folders assigned</Text>
                      ) : (
                        perms.folders.map((fp) => (
                          <View key={fp} style={styles.aclChip}>
                            <Text style={styles.aclChipText} numberOfLines={1}>
                              {fp}
                            </Text>
                            <Pressable
                              onPress={() =>
                                void saveUserFolders(
                                  u.id,
                                  false,
                                  perms.folders.filter((x) => x !== fp)
                                )
                              }
                            >
                              <Feather name="x" size={12} color={COLORS.primary} />
                            </Pressable>
                          </View>
                        ))
                      )}
                      {u.systemRole === "MEMBER" ? (
                        <Pressable
                          style={styles.addFolderChip}
                          onPress={() => {
                            setFolderFilter("");
                            setAclModalUser(u);
                          }}
                        >
                          <Feather name="plus" size={12} color={COLORS.primary} />
                          <Text style={styles.addFolderText}>Add Folder</Text>
                        </Pressable>
                      ) : null}
                    </View>
                  </View>
                </View>
              );
            })}
          </StaggerCard>
        </ScrollView>
      )}

      {/* Search & Add Folder Modal */}
      <Modal
        visible={Boolean(aclModalUser)}
        transparent
        animationType="slide"
        onRequestClose={() => setAclModalUser(null)}
      >
        <Pressable style={styles.modalBackdrop} onPress={() => setAclModalUser(null)}>
          <Pressable style={styles.modalSheet} onPress={() => {}}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>
                Add Folder for {aclModalUser?.name}
              </Text>
              <Pressable onPress={() => setAclModalUser(null)}>
                <Feather name="x" size={20} color={COLORS.textMuted} />
              </Pressable>
            </View>
            <TextInput
              style={styles.input}
              placeholder="Search folders..."
              placeholderTextColor={COLORS.textMuted}
              value={folderFilter}
              onChangeText={setFolderFilter}
              autoCapitalize="none"
            />
            <ScrollView style={{ maxHeight: 320 }}>
              <SpringPressable
                style={styles.folderPickRow}
                onPress={async () => {
                  if (!aclModalUser) return;
                  await saveUserFolders(aclModalUser.id, true, []);
                  setAclModalUser(null);
                }}
              >
                <Feather name="unlock" size={16} color={COLORS.secondary} />
                <Text style={[styles.folderPickName, { color: COLORS.secondary }]}>
                  Grant Full Vault Access (*)
                </Text>
              </SpringPressable>
              {folders
                .filter((f) =>
                  folderFilter.trim()
                    ? f.toLowerCase().includes(folderFilter.toLowerCase())
                    : true
                )
                .map((fp) => (
                  <SpringPressable
                    key={fp}
                    style={styles.folderPickRow}
                    onPress={async () => {
                      if (!aclModalUser) return;
                      const current = userFoldersMap.get(aclModalUser.id)?.folders || [];
                      if (!current.includes(fp)) {
                        await saveUserFolders(aclModalUser.id, false, [...current, fp]);
                      }
                      setAclModalUser(null);
                    }}
                  >
                    <Feather name="folder" size={15} color={COLORS.primary} />
                    <Text style={styles.folderPickName} numberOfLines={1}>
                      {fp}
                    </Text>
                  </SpringPressable>
                ))}
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.canvas },
  scrollContent: { padding: 16, gap: 14, paddingBottom: 40 },
  centerBox: { flex: 1, alignItems: "center", justifyContent: "center", padding: 28, gap: 10 },
  emptyTitle: { fontFamily: FONTS.serifBold, fontSize: 19, color: COLORS.textPrimary, textAlign: "center" },
  emptySub: { fontFamily: FONTS.sansRegular, fontSize: 13, color: COLORS.textMuted, textAlign: "center" },
  heroCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    backgroundColor: COLORS.surfaceCard,
    borderRadius: RADII.xl,
    borderWidth: 1,
    borderColor: COLORS.borderHairline,
    padding: 14,
    ...SHADOWS.subtle,
  },
  heroTitle: { fontFamily: FONTS.serifBold, fontSize: 18, color: COLORS.textPrimary },
  heroSub: { fontFamily: FONTS.sansRegular, fontSize: 12, color: COLORS.textMuted, marginTop: 2 },
  card: {
    backgroundColor: COLORS.surfaceCard,
    borderRadius: RADII.lg,
    borderWidth: 1,
    borderColor: COLORS.borderHairline,
    padding: 14,
    gap: 10,
    ...SHADOWS.subtle,
  },
  cardTitle: { fontFamily: FONTS.serifBold, fontSize: 16, color: COLORS.textPrimary },
  repoRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: COLORS.borderHairline,
  },
  repoName: { fontFamily: FONTS.sansSemiBold, fontSize: 14, color: COLORS.textPrimary },
  repoMeta: { fontFamily: FONTS.sansRegular, fontSize: 11, color: COLORS.textMuted },
  syncBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: COLORS.secondary,
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: RADII.md,
  },
  syncBtnText: { fontFamily: FONTS.sansSemiBold, fontSize: 12, color: COLORS.onSecondary },
  input: {
    backgroundColor: COLORS.surfaceLow,
    borderRadius: RADII.md,
    borderWidth: 1,
    borderColor: COLORS.borderHairline,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontFamily: FONTS.sansRegular,
    fontSize: 13,
    color: COLORS.textPrimary,
  },
  roleRow: { flexDirection: "row", gap: 6 },
  roleChip: {
    flex: 1,
    paddingVertical: 7,
    borderRadius: RADII.sm,
    backgroundColor: COLORS.surfaceLow,
    borderWidth: 1,
    borderColor: COLORS.borderHairline,
    alignItems: "center",
  },
  roleChipActive: { backgroundColor: COLORS.primary, borderColor: COLORS.primary },
  roleChipText: { fontFamily: FONTS.sansSemiBold, fontSize: 11, color: COLORS.textPrimary },
  inviteBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: COLORS.primary,
    paddingVertical: 11,
    borderRadius: RADII.md,
  },
  inviteBtnText: { fontFamily: FONTS.sansSemiBold, fontSize: 13, color: COLORS.onPrimary },
  userCard: {
    borderTopWidth: 1,
    borderTopColor: COLORS.borderHairline,
    paddingTop: 10,
    gap: 8,
  },
  userTopRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  userName: { fontFamily: FONTS.sansSemiBold, fontSize: 14, color: COLORS.textPrimary },
  userEmail: { fontFamily: FONTS.sansRegular, fontSize: 11, color: COLORS.textMuted },
  syncToggleRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  toggleLbl: { fontFamily: FONTS.sansMedium, fontSize: 11, color: COLORS.textMuted },
  tokenMiniRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: COLORS.surfaceLow,
    borderRadius: RADII.sm,
    paddingHorizontal: 10,
    paddingVertical: 6,
    gap: 8,
  },
  tokenMini: { flex: 1, fontFamily: FONTS.monoRegular, fontSize: 11, color: COLORS.textMuted },
  regenText: { fontFamily: FONTS.sansSemiBold, fontSize: 11, color: COLORS.primary },
  aclSection: { gap: 4 },
  aclLabel: { fontFamily: FONTS.sansMedium, fontSize: 11, color: COLORS.textMuted },
  aclChipsRow: { flexDirection: "row", flexWrap: "wrap", gap: 6, alignItems: "center" },
  aclChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.surfaceLow,
    borderWidth: 1,
    borderColor: COLORS.borderHairline,
    maxWidth: 220,
  },
  aclChipText: { fontFamily: FONTS.sansMedium, fontSize: 11, color: COLORS.textPrimary },
  aclEmpty: { fontFamily: FONTS.sansRegular, fontSize: 11, color: COLORS.textMuted },
  addFolderChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.primarySoft,
  },
  addFolderText: { fontFamily: FONTS.sansSemiBold, fontSize: 11, color: COLORS.primary },
  modalBackdrop: { flex: 1, backgroundColor: "rgba(44,31,20,0.45)", justifyContent: "flex-end" },
  modalSheet: {
    backgroundColor: COLORS.surfaceCard,
    borderTopLeftRadius: RADII.xl,
    borderTopRightRadius: RADII.xl,
    padding: 18,
    gap: 10,
  },
  modalHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  modalTitle: { fontFamily: FONTS.serifBold, fontSize: 17, color: COLORS.textPrimary },
  folderPickRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingVertical: 11,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.borderHairline,
  },
  folderPickName: { flex: 1, fontFamily: FONTS.sansMedium, fontSize: 13, color: COLORS.textPrimary },
});

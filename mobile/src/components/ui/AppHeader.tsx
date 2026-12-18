import React, { useState } from "react";
import {
  Modal,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import { useApp } from "@/context/AppContext";
import { PipMascot } from "@/components/mascot/PipMascot";
import { LivePulseDot, SpringPressable } from "@/components/ui/MotionPrimitives";
import { COLORS, FONTS, RADII, SHADOWS } from "@/theme/tokens";

export function AppHeader({
  title = "Folio",
  showSearch = true,
  backHref,
}: {
  title?: string;
  showSearch?: boolean;
  backHref?: string;
}) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { user, isOnline, queuedCount, signOut, syncQueueNow } = useApp();
  const [accountOpen, setAccountOpen] = useState(false);

  const isAdmin =
    user?.systemRole === "SUPER_ADMIN" || user?.systemRole === "REPO_ADMIN";

  return (
    <>
      <View
        style={[
          styles.header,
          { paddingTop: Math.max(insets.top, 8) + 4 },
        ]}
      >
        <View style={styles.leftRow}>
          {backHref ? (
            <SpringPressable
              onPress={() => router.back()}
              style={styles.iconBtn}
            >
              <MaterialCommunityIcons
                name="arrow-left"
                size={22}
                color={COLORS.textPrimary}
              />
            </SpringPressable>
          ) : (
            <View style={styles.logoMark}>
              <MaterialCommunityIcons
                name="book-open-variant"
                size={18}
                color={COLORS.onPrimary}
              />
            </View>
          )}
          <Text style={styles.title} numberOfLines={1}>
            {title}
          </Text>
          {!isOnline && (
            <View style={styles.offlineChip}>
              <Text style={styles.offlineText}>Offline</Text>
            </View>
          )}
        </View>

        <View style={styles.rightRow}>
          {queuedCount > 0 && isOnline && (
            <SpringPressable onPress={() => void syncQueueNow()} style={styles.queueChip}>
              <LivePulseDot color={COLORS.tertiary} size={6} />
              <Text style={styles.queueText}>Sync {queuedCount}</Text>
            </SpringPressable>
          )}

          {showSearch && (
            <SpringPressable
              onPress={() => router.push("/search")}
              style={styles.searchBtn}
            >
              <MaterialCommunityIcons
                name="magnify"
                size={18}
                color={COLORS.textSecondary}
              />
              <Text style={styles.searchPlaceholder}>Search</Text>
            </SpringPressable>
          )}

          <SpringPressable
            onPress={() => setAccountOpen(true)}
            style={styles.avatarBtn}
          >
            <Text style={styles.avatarText}>
              {(user?.name || "PF").slice(0, 2).toUpperCase()}
            </Text>
          </SpringPressable>
        </View>
      </View>

      {/* Account, Tools & Role Sheet */}
      <Modal
        visible={accountOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setAccountOpen(false)}
      >
        <Pressable
          style={styles.backdrop}
          onPress={() => setAccountOpen(false)}
        >
          <Pressable style={styles.sheet} onPress={(e) => e.stopPropagation()}>
            <View style={styles.sheetHeader}>
              <PipMascot
                pose={user?.studySyncEnabled ? "kindleCap" : "peeking"}
                size={48}
              />
              <View style={{ flex: 1 }}>
                <Text style={styles.sheetName}>{user?.name || "Scholar"}</Text>
                <Text style={styles.sheetEmail}>{user?.email}</Text>
                <View style={styles.roleBadge}>
                  <Text style={styles.roleText}>
                    {user?.systemRole || "MEMBER"}
                  </Text>
                </View>
              </View>
              <SpringPressable
                onPress={() => setAccountOpen(false)}
                style={styles.iconBtn}
              >
                <MaterialCommunityIcons
                  name="close"
                  size={20}
                  color={COLORS.textSecondary}
                />
              </SpringPressable>
            </View>

            <View style={styles.sheetLinks}>
              <SpringPressable
                onPress={() => {
                  setAccountOpen(false);
                  router.push("/error-notebook");
                }}
                style={styles.sheetItem}
              >
                <MaterialCommunityIcons
                  name="cards-outline"
                  size={20}
                  color={COLORS.primary}
                />
                <View style={{ flex: 1 }}>
                  <Text style={styles.sheetItemTitle}>SM-2 Error Notebook</Text>
                  <Text style={styles.sheetItemSub}>
                    Spaced-repetition mistake review
                  </Text>
                </View>
                <MaterialCommunityIcons
                  name="chevron-right"
                  size={18}
                  color={COLORS.textMuted}
                />
              </SpringPressable>

              {user?.studySyncEnabled && (
                <SpringPressable
                  onPress={() => {
                    setAccountOpen(false);
                    router.push("/kindle");
                  }}
                  style={styles.sheetItem}
                >
                  <MaterialCommunityIcons
                    name="tablet-dashboard"
                    size={20}
                    color={COLORS.secondary}
                  />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.sheetItemTitle}>Kindle Study Studio</Text>
                    <Text style={styles.sheetItemSub}>
                      Analytics &amp; folder flashcard mappings
                    </Text>
                  </View>
                  <MaterialCommunityIcons
                    name="chevron-right"
                    size={18}
                    color={COLORS.textMuted}
                  />
                </SpringPressable>
              )}

              <SpringPressable
                onPress={() => {
                  setAccountOpen(false);
                  router.push("/settings");
                }}
                style={styles.sheetItem}
              >
                <MaterialCommunityIcons
                  name="cog-outline"
                  size={20}
                  color={COLORS.textPrimary}
                />
                <View style={{ flex: 1 }}>
                  <Text style={styles.sheetItemTitle}>
                    Preferences &amp; Offline Cache
                  </Text>
                  <Text style={styles.sheetItemSub}>
                    Excluded folders, Insights scope &amp; sync queue
                  </Text>
                </View>
                <MaterialCommunityIcons
                  name="chevron-right"
                  size={18}
                  color={COLORS.textMuted}
                />
              </SpringPressable>

              {isAdmin && (
                <SpringPressable
                  onPress={() => {
                    setAccountOpen(false);
                    router.push("/admin");
                  }}
                  style={styles.sheetItem}
                >
                  <MaterialCommunityIcons
                    name="shield-key-outline"
                    size={20}
                    color={COLORS.tertiaryDeep}
                  />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.sheetItemTitle}>
                      Admin &amp; Access Control
                    </Text>
                    <Text style={styles.sheetItemSub}>
                      Invites, folder ACLs &amp; repo sync
                    </Text>
                  </View>
                  <MaterialCommunityIcons
                    name="chevron-right"
                    size={18}
                    color={COLORS.textMuted}
                  />
                </SpringPressable>
              )}
            </View>

            <SpringPressable
              onPress={() => {
                setAccountOpen(false);
                void signOut();
              }}
              style={styles.logoutBtn}
            >
              <MaterialCommunityIcons
                name="logout"
                size={18}
                color={COLORS.errorDeep}
              />
              <Text style={styles.logoutText}>Sign Out</Text>
            </SpringPressable>
          </Pressable>
        </Pressable>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingBottom: 10,
    backgroundColor: COLORS.canvas,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.borderHairline,
    gap: 8,
  },
  leftRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    flex: 1,
    minWidth: 0,
  },
  logoMark: {
    width: 32,
    height: 32,
    borderRadius: 10,
    backgroundColor: COLORS.primary,
    alignItems: "center",
    justifyContent: "center",
  },
  title: {
    fontFamily: FONTS.serifBold,
    fontSize: 19,
    color: COLORS.textPrimary,
    flexShrink: 1,
  },
  offlineChip: {
    backgroundColor: COLORS.tertiarySoft,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: RADII.pill,
  },
  offlineText: {
    fontFamily: FONTS.sansSemiBold,
    fontSize: 10,
    color: COLORS.tertiaryDeep,
  },
  rightRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  queueChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 6,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.tertiarySoft,
  },
  queueText: {
    fontFamily: FONTS.sansSemiBold,
    fontSize: 11,
    color: COLORS.tertiaryDeep,
  },
  searchBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.surfaceLow,
    borderWidth: 1,
    borderColor: COLORS.borderHairline,
  },
  searchPlaceholder: {
    fontFamily: FONTS.sansMedium,
    fontSize: 12,
    color: COLORS.textSecondary,
  },
  avatarBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: COLORS.primarySoft,
    borderWidth: 1,
    borderColor: COLORS.primary,
    alignItems: "center",
    justifyContent: "center",
  },
  avatarText: {
    fontFamily: FONTS.sansBold,
    fontSize: 12,
    color: COLORS.primaryDeep,
  },
  iconBtn: {
    width: 36,
    height: 36,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: COLORS.surfaceLow,
  },
  backdrop: {
    flex: 1,
    backgroundColor: "rgba(43, 34, 29, 0.45)",
    justifyContent: "flex-end",
  },
  sheet: {
    backgroundColor: COLORS.canvas,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 20,
    paddingBottom: 32,
    gap: 16,
    ...SHADOWS.card,
  },
  sheetHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.borderHairline,
  },
  sheetName: {
    fontFamily: FONTS.serifBold,
    fontSize: 17,
    color: COLORS.textPrimary,
  },
  sheetEmail: {
    fontFamily: FONTS.sansRegular,
    fontSize: 12,
    color: COLORS.textSecondary,
  },
  roleBadge: {
    alignSelf: "flex-start",
    marginTop: 4,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.secondarySoft,
  },
  roleText: {
    fontFamily: FONTS.monoMedium,
    fontSize: 10,
    color: COLORS.secondaryDeep,
  },
  sheetLinks: {
    gap: 8,
  },
  sheetItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: 12,
    borderRadius: RADII.md,
    backgroundColor: COLORS.surfaceCard,
    borderWidth: 1,
    borderColor: COLORS.borderHairline,
  },
  sheetItemTitle: {
    fontFamily: FONTS.sansSemiBold,
    fontSize: 14,
    color: COLORS.textPrimary,
  },
  sheetItemSub: {
    fontFamily: FONTS.sansRegular,
    fontSize: 11,
    color: COLORS.textSecondary,
  },
  logoutBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingVertical: 12,
    borderRadius: RADII.md,
    backgroundColor: COLORS.errorSoft,
  },
  logoutText: {
    fontFamily: FONTS.sansSemiBold,
    fontSize: 14,
    color: COLORS.errorDeep,
  },
});

import React, { useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import { searchNotesApi } from "@/lib/api";
import type { SearchHitItem } from "@/lib/types";
import { AppHeader } from "@/components/ui/AppHeader";
import { PipMascot } from "@/components/mascot/PipMascot";
import { SpringPressable, StaggerCard } from "@/components/ui/MotionPrimitives";
import { COLORS, FONTS, RADII } from "@/theme/tokens";

export default function SearchScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ q?: string }>();
  const [query, setQuery] = useState(params.q || "");
  const [results, setResults] = useState<SearchHitItem[]>([]);
  const [filter, setFilter] = useState<"all" | "equations" | "diagrams" | "code">("all");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (typeof params.q === "string") setQuery(params.q);
  }, [params.q]);

  useEffect(() => {
    let cancelled = false;
    const t = setTimeout(async () => {
      setLoading(true);
      try {
        const res = await searchNotesApi(query.trim());
        if (!cancelled) {
          // Default to latest 15 when empty query (matching Folio spec)
          setResults(
            query.trim() ? res.results || [] : (res.results || []).slice(0, 15)
          );
        }
      } catch {
        // ignore offline
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, 200);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [query]);

  const filtered = useMemo(() => {
    return results.filter((item) => {
      if (filter === "equations" && item.equationCount === 0) return false;
      if (filter === "diagrams" && item.diagramCount === 0) return false;
      if (
        filter === "code" &&
        ![".py", ".ts", ".js", ".cpp", ".rs"].includes(item.extension) &&
        !item.snippet.includes("import ")
      ) {
        return false;
      }
      return true;
    });
  }, [filter, results]);

  return (
    <View style={{ flex: 1, backgroundColor: COLORS.canvas }}>
      <AppHeader title="Search Notes" showSearch={false} backHref="/" />

      <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
        <StaggerCard index={0} style={{ gap: 12 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
            <PipMascot pose="magnifyingGlass" size={54} />
            <View style={{ flex: 1 }}>
              <Text style={styles.heading}>Search Permitted Notes</Text>
              <Text style={styles.sub}>
                {query.trim()
                  ? `${filtered.length} matching note${filtered.length === 1 ? "" : "s"}`
                  : `Showing latest ${filtered.length} permitted notes`}
              </Text>
            </View>
          </View>

          <View style={styles.searchBar}>
            <MaterialCommunityIcons name="magnify" size={18} color={COLORS.primary} />
            <TextInput
              autoFocus
              value={query}
              onChangeText={setQuery}
              placeholder="Search titles, tags, equations..."
              placeholderTextColor={COLORS.textMuted}
              style={styles.searchInput}
            />
            {query ? (
              <SpringPressable onPress={() => setQuery("")}>
                <MaterialCommunityIcons name="close-circle" size={18} color={COLORS.textMuted} />
              </SpringPressable>
            ) : null}
          </View>

          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
            {(
              [
                ["all", "All"],
                ["equations", "KaTeX"],
                ["diagrams", "Mermaid"],
                ["code", "Code"],
              ] as const
            ).map(([id, lbl]) => {
              const active = filter === id;
              return (
                <SpringPressable
                  key={id}
                  onPress={() => setFilter(id)}
                  style={[styles.chip, active && styles.chipActive]}
                >
                  <Text style={[styles.chipText, active && styles.chipTextActive]}>
                    {lbl}
                  </Text>
                </SpringPressable>
              );
            })}
          </ScrollView>
        </StaggerCard>

        {loading ? (
          <ActivityIndicator color={COLORS.primary} style={{ marginTop: 20 }} />
        ) : filtered.length === 0 ? (
          <StaggerCard>
            <Text style={styles.sub}>No permitted notes matched your search.</Text>
          </StaggerCard>
        ) : (
          filtered.map((item) => (
            <SpringPressable
              key={`${item.repositoryId}:${item.path}`}
              onPress={() =>
                router.push({
                  pathname: "/note",
                  params: { repoSlug: item.repoSlug, path: item.path },
                })
              }
            >
              <StaggerCard style={{ gap: 6 }}>
                <Text style={styles.pathMono} numberOfLines={1}>
                  {item.repoSlug} / {item.parentPath || "root"}
                </Text>
                <Text style={styles.hitTitle}>{item.title}</Text>
                {item.snippet ? (
                  <Text style={styles.snippet} numberOfLines={2}>
                    {item.snippet}
                  </Text>
                ) : null}
                <View style={{ flexDirection: "row", gap: 8, marginTop: 2 }}>
                  <Text style={styles.metaChip}>{item.readingMinutes}m read</Text>
                  {item.equationCount > 0 && (
                    <Text style={styles.metaChip}>{item.equationCount} KaTeX</Text>
                  )}
                  {item.diagramCount > 0 && (
                    <Text style={styles.metaChip}>{item.diagramCount} Diagrams</Text>
                  )}
                </View>
              </StaggerCard>
            </SpringPressable>
          ))
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  scroll: {
    padding: 16,
    paddingBottom: 32,
    gap: 12,
  },
  heading: {
    fontFamily: FONTS.serifBold,
    fontSize: 17,
    color: COLORS.textPrimary,
  },
  sub: {
    fontFamily: FONTS.sansRegular,
    fontSize: 12,
    color: COLORS.textSecondary,
  },
  searchBar: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: COLORS.surfaceLow,
    borderWidth: 1,
    borderColor: COLORS.borderHairline,
    borderRadius: RADII.md,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  searchInput: {
    flex: 1,
    fontFamily: FONTS.sansRegular,
    fontSize: 14,
    color: COLORS.textPrimary,
  },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.surfaceLow,
  },
  chipActive: {
    backgroundColor: COLORS.primary,
  },
  chipText: {
    fontFamily: FONTS.sansSemiBold,
    fontSize: 11,
    color: COLORS.textSecondary,
  },
  chipTextActive: {
    color: COLORS.onPrimary,
  },
  pathMono: {
    fontFamily: FONTS.monoRegular,
    fontSize: 10,
    color: COLORS.textSecondary,
  },
  hitTitle: {
    fontFamily: FONTS.serifSemiBold,
    fontSize: 16,
    color: COLORS.textPrimary,
  },
  snippet: {
    fontFamily: FONTS.sansRegular,
    fontSize: 12,
    color: COLORS.textSecondary,
    lineHeight: 18,
  },
  metaChip: {
    fontFamily: FONTS.monoRegular,
    fontSize: 10,
    color: COLORS.primaryDeep,
    backgroundColor: COLORS.primarySoft,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: RADII.pill,
  },
});

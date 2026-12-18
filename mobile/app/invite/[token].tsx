import React, { useState } from "react";
import { ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { registerWithInvite } from "@/lib/api";
import { useApp } from "@/context/AppContext";
import { PipMascot } from "@/components/mascot/PipMascot";
import { SpringPressable, StaggerCard } from "@/components/ui/MotionPrimitives";
import { COLORS, FONTS, RADII } from "@/theme/tokens";

export default function InviteAcceptScreen() {
  const { token } = useLocalSearchParams<{ token: string }>();
  const router = useRouter();
  const { setUser } = useApp();
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleAccept = async () => {
    if (!token || !name.trim() || password.length < 8) {
      setError("Enter your name and a password with at least 8 characters.");
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const user = await registerWithInvite(String(token), name.trim(), password);
      setUser(user);
      router.replace("/(tabs)");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Invite failed.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <ScrollView
      contentContainerStyle={styles.container}
      keyboardShouldPersistTaps="handled"
    >
      <View style={{ alignItems: "center", gap: 6 }}>
        <PipMascot pose="brassKey" size={84} />
        <Text style={styles.title}>Accept Study Invite</Text>
      </View>

      <StaggerCard style={{ gap: 12 }}>
        {error ? <Text style={styles.err}>{error}</Text> : null}
        <TextInput
          value={name}
          onChangeText={setName}
          placeholder="Your full name"
          placeholderTextColor={COLORS.textMuted}
          style={styles.input}
        />
        <TextInput
          secureTextEntry
          value={password}
          onChangeText={setPassword}
          placeholder="Choose a password (8+ chars)"
          placeholderTextColor={COLORS.textMuted}
          style={styles.input}
        />
        <SpringPressable
          disabled={loading}
          onPress={() => void handleAccept()}
          style={styles.btn}
        >
          <Text style={styles.btnText}>
            {loading ? "Creating Account..." : "Join PipFolio"}
          </Text>
        </SpringPressable>
      </StaggerCard>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flexGrow: 1,
    justifyContent: "center",
    padding: 20,
    backgroundColor: COLORS.canvas,
    gap: 18,
  },
  title: {
    fontFamily: FONTS.serifBold,
    fontSize: 24,
    color: COLORS.textPrimary,
  },
  err: {
    fontFamily: FONTS.sansMedium,
    fontSize: 12,
    color: COLORS.errorDeep,
  },
  input: {
    backgroundColor: COLORS.surfaceLow,
    borderWidth: 1,
    borderColor: COLORS.borderHairline,
    borderRadius: RADII.md,
    paddingHorizontal: 14,
    paddingVertical: 11,
    fontFamily: FONTS.sansRegular,
    fontSize: 14,
    color: COLORS.textPrimary,
  },
  btn: {
    backgroundColor: COLORS.primary,
    borderRadius: RADII.md,
    paddingVertical: 13,
    alignItems: "center",
  },
  btnText: {
    fontFamily: FONTS.sansBold,
    fontSize: 15,
    color: COLORS.onPrimary,
  },
});

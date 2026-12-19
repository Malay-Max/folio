import React, { useEffect, useState } from "react";
import {
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import { useApp } from "@/context/AppContext";
import { DEFAULT_SERVER_URL, getStoredServerUrl } from "@/lib/api";
import { PipMascot } from "@/components/mascot/PipMascot";
import { SpringPressable, StaggerCard } from "@/components/ui/MotionPrimitives";
import { COLORS, FONTS, RADII } from "@/theme/tokens";

export default function LoginScreen() {
  const { signIn } = useApp();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [serverUrl, setServerUrl] = useState(DEFAULT_SERVER_URL);
  const [showServerUrl, setShowServerUrl] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void getStoredServerUrl().then(setServerUrl);
  }, []);

  const handleSubmit = async () => {
    if (!email.trim() || !password) {
      setError("Please enter your email and password.");
      return;
    }
    setLoading(true);
    setError(null);
    try {
      await signIn(email.trim(), password, serverUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not sign in.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === "ios" ? "padding" : "height"}
      keyboardVerticalOffset={24}
      style={{ flex: 1, backgroundColor: COLORS.canvas }}
    >
      <ScrollView
        contentContainerStyle={styles.container}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.hero}>
          <PipMascot pose="peeking" size={96} />
          <Text style={styles.brand}>Folio</Text>
          <Text style={styles.subtitle}>
            Cozy scholarly reader, syllabus hub &amp; recall companion
          </Text>
        </View>

        <StaggerCard index={1} style={styles.card}>
          <Text style={styles.cardHeading}>Sign in to your Vault</Text>

          {error ? (
            <View style={styles.errorBox}>
              <Text style={styles.errorText}>{error}</Text>
            </View>
          ) : null}

          <View style={styles.field}>
            <Text style={styles.label}>Email</Text>
            <TextInput
              autoCapitalize="none"
              keyboardType="email-address"
              value={email}
              onChangeText={setEmail}
              placeholder="scholar@folio.app"
              placeholderTextColor={COLORS.textMuted}
              style={styles.input}
            />
          </View>

          <View style={styles.field}>
            <Text style={styles.label}>Password</Text>
            <TextInput
              secureTextEntry
              value={password}
              onChangeText={setPassword}
              placeholder="Enter password"
              placeholderTextColor={COLORS.textMuted}
              style={styles.input}
            />
          </View>

          <SpringPressable
            onPress={() => setShowServerUrl((v) => !v)}
            style={styles.serverToggle}
          >
            <MaterialCommunityIcons
              name="server-network"
              size={15}
              color={COLORS.textSecondary}
            />
            <Text style={styles.serverToggleText}>
              {showServerUrl ? "Hide Server URL" : `Server: ${serverUrl}`}
            </Text>
          </SpringPressable>

          {showServerUrl && (
            <View style={styles.field}>
              <Text style={styles.label}>Folio Server URL</Text>
              <TextInput
                autoCapitalize="none"
                autoCorrect={false}
                value={serverUrl}
                onChangeText={setServerUrl}
                placeholder={DEFAULT_SERVER_URL}
                placeholderTextColor={COLORS.textMuted}
                style={[styles.input, { fontFamily: FONTS.monoRegular, fontSize: 12 }]}
              />
            </View>
          )}

          <SpringPressable
            disabled={loading}
            onPress={() => void handleSubmit()}
            style={styles.primaryBtn}
          >
            <Text style={styles.primaryBtnText}>
              {loading ? "Opening Study Vault..." : "Sign In"}
            </Text>
          </SpringPressable>
        </StaggerCard>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: {
    flexGrow: 1,
    justifyContent: "center",
    padding: 20,
    paddingBottom: 56,
    gap: 20,
  },
  hero: {
    alignItems: "center",
    gap: 6,
  },
  brand: {
    fontFamily: FONTS.serifBold,
    fontSize: 32,
    color: COLORS.textPrimary,
  },
  subtitle: {
    fontFamily: FONTS.sansRegular,
    fontSize: 13,
    color: COLORS.textSecondary,
    textAlign: "center",
    maxWidth: 280,
  },
  card: {
    gap: 14,
  },
  cardHeading: {
    fontFamily: FONTS.serifSemiBold,
    fontSize: 19,
    color: COLORS.textPrimary,
  },
  errorBox: {
    backgroundColor: COLORS.errorSoft,
    borderRadius: RADII.md,
    padding: 10,
  },
  errorText: {
    fontFamily: FONTS.sansMedium,
    fontSize: 12,
    color: COLORS.errorDeep,
  },
  field: {
    gap: 5,
  },
  label: {
    fontFamily: FONTS.sansSemiBold,
    fontSize: 12,
    color: COLORS.textSecondary,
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
  serverToggle: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingVertical: 4,
  },
  serverToggleText: {
    fontFamily: FONTS.monoRegular,
    fontSize: 11,
    color: COLORS.textSecondary,
  },
  primaryBtn: {
    marginTop: 4,
    backgroundColor: COLORS.primary,
    borderRadius: RADII.md,
    paddingVertical: 13,
    alignItems: "center",
  },
  primaryBtnText: {
    fontFamily: FONTS.sansBold,
    fontSize: 15,
    color: COLORS.onPrimary,
  },
});

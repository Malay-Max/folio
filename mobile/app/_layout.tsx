import React, { useEffect } from "react";
import { ActivityIndicator, StyleSheet, Text, View } from "react-native";
import { StatusBar } from "expo-status-bar";
import { Stack, useRouter, useSegments } from "expo-router";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { useFonts } from "expo-font";
import {
  Literata_400Regular,
  Literata_600SemiBold,
  Literata_700Bold,
} from "@expo-google-fonts/literata";
import {
  PlusJakartaSans_400Regular,
  PlusJakartaSans_500Medium,
  PlusJakartaSans_600SemiBold,
  PlusJakartaSans_700Bold,
} from "@expo-google-fonts/plus-jakarta-sans";
import {
  JetBrainsMono_400Regular,
  JetBrainsMono_500Medium,
} from "@expo-google-fonts/jetbrains-mono";
import { AppProvider, useApp } from "@/context/AppContext";
import { PipMascot } from "@/components/mascot/PipMascot";
import { COLORS, FONTS, RADII, SHADOWS } from "@/theme/tokens";

function RootNavigator() {
  const { booting, user, toastMessage } = useApp();
  const segments = useSegments();
  const router = useRouter();

  useEffect(() => {
    if (booting) return;
    const inAuthGroup = segments[0] === "login" || segments[0] === "invite";
    if (!user && !inAuthGroup) {
      router.replace("/login");
    } else if (user && inAuthGroup) {
      router.replace("/(tabs)");
    }
  }, [booting, router, segments, user]);

  if (booting) {
    return (
      <View style={styles.splash}>
        <PipMascot pose="peeking" size={88} />
        <Text style={styles.splashTitle}>Folio</Text>
        <ActivityIndicator color={COLORS.primary} style={{ marginTop: 14 }} />
      </View>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: COLORS.canvas }}>
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: COLORS.canvas } }}>
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="login" />
        <Stack.Screen name="invite/[token]" />
        <Stack.Screen name="search" />
        <Stack.Screen name="note" />
        <Stack.Screen name="test-runner" />
        <Stack.Screen name="test-review" />
        <Stack.Screen name="error-notebook" />
        <Stack.Screen name="kindle" />
        <Stack.Screen name="settings" />
        <Stack.Screen name="admin" />
      </Stack>

      {toastMessage ? (
        <View style={styles.toast} pointerEvents="none">
          <Text style={styles.toastText}>{toastMessage}</Text>
        </View>
      ) : null}
    </View>
  );
}

export default function RootLayout() {
  const [fontsLoaded] = useFonts({
    Literata_400Regular,
    Literata_600SemiBold,
    Literata_700Bold,
    PlusJakartaSans_400Regular,
    PlusJakartaSans_500Medium,
    PlusJakartaSans_600SemiBold,
    PlusJakartaSans_700Bold,
    JetBrainsMono_400Regular,
    JetBrainsMono_500Medium,
  });

  if (!fontsLoaded) {
    return (
      <View style={styles.splash}>
        <ActivityIndicator color={COLORS.primary} />
      </View>
    );
  }

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <StatusBar style="dark" />
        <AppProvider>
          <RootNavigator />
        </AppProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  splash: {
    flex: 1,
    backgroundColor: COLORS.canvas,
    alignItems: "center",
    justifyContent: "center",
  },
  splashTitle: {
    fontFamily: FONTS.serifBold,
    fontSize: 26,
    color: COLORS.textPrimary,
    marginTop: 8,
  },
  toast: {
    position: "absolute",
    top: 56,
    alignSelf: "center",
    backgroundColor: COLORS.pipEspresso,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: RADII.pill,
    ...SHADOWS.card,
  },
  toastText: {
    fontFamily: FONTS.sansSemiBold,
    fontSize: 12,
    color: COLORS.pipCream,
  },
});

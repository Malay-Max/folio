import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import NetInfo from "@react-native-community/netinfo";
import {
  fetchHome,
  getStoredServerUrl,
  getStoredToken,
  loginWithEmail,
  logoutSession,
  setOnUnauthorized,
} from "@/lib/api";
import {
  flushOfflineSyncQueue,
  getOfflineStats,
} from "@/lib/offlineStore";
import type { MobileUser as ApiUser } from "@/lib/types";
import type { ReaderPaperMode } from "@/theme/tokens";

interface AppContextValue {
  booting: boolean;
  user: ApiUser | null;
  serverUrl: string;
  isOnline: boolean;
  queuedCount: number;
  readerPaper: ReaderPaperMode;
  readerFontSize: number;
  toastMessage: string | null;
  showToast: (msg: string) => void;
  setReaderPaper: (mode: ReaderPaperMode) => void;
  setReaderFontSize: (deltaOrSize: number, absolute?: boolean) => void;
  signIn: (email: string, password: string, customUrl?: string) => Promise<void>;
  signOut: () => Promise<void>;
  refreshUser: () => Promise<void>;
  syncQueueNow: () => Promise<void>;
  setUser: React.Dispatch<React.SetStateAction<ApiUser | null>>;
}

const AppContext = createContext<AppContextValue | null>(null);

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [booting, setBooting] = useState(true);
  const [user, setUser] = useState<ApiUser | null>(null);
  const [serverUrl, setServerUrl] = useState("");
  const [isOnline, setIsOnline] = useState(true);
  const [queuedCount, setQueuedCount] = useState(0);
  const [readerPaper, setReaderPaper] = useState<ReaderPaperMode>("vellum");
  const [readerFontSize, setReaderFontSizeState] = useState(16);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    setTimeout(() => {
      setToastMessage((prev) => (prev === msg ? null : prev));
    }, 3200);
  }, []);

  const syncQueueNow = useCallback(async () => {
    const res = await flushOfflineSyncQueue();
    setQueuedCount(res.remainingCount);
    if (res.syncedCount > 0) {
      showToast(`Synced ${res.syncedCount} queued offline result${res.syncedCount === 1 ? "" : "s"}`);
    }
  }, [showToast]);

  const refreshUser = useCallback(async () => {
    const [url, token] = await Promise.all([getStoredServerUrl(), getStoredToken()]);
    setServerUrl(url);
    if (!token) {
      setUser(null);
      setBooting(false);
      return;
    }
    try {
      const home = await fetchHome();
      setUser(home.user);
      if (home.user.preferences?.fontSize) {
        setReaderFontSizeState(home.user.preferences.fontSize);
      }
    } catch {
      // Keep current state if offline
    } finally {
      setBooting(false);
    }
  }, []);

  useEffect(() => {
    setOnUnauthorized(() => {
      setUser(null);
    });
    void refreshUser();
    void getOfflineStats().then((s) => setQueuedCount(s.queuedCount));
  }, [refreshUser]);

  useEffect(() => {
    const unsub = NetInfo.addEventListener((state) => {
      const online = Boolean(state.isConnected && state.isInternetReachable !== false);
      setIsOnline((prev) => {
        if (!prev && online) {
          void syncQueueNow();
        }
        return online;
      });
    });
    return () => unsub();
  }, [syncQueueNow]);

  const signIn = async (email: string, password: string, customUrl?: string) => {
    const res = await loginWithEmail(email, password, customUrl);
    const updatedUrl = await getStoredServerUrl();
    setServerUrl(updatedUrl);
    setUser(res.user);
  };

  const signOut = async () => {
    await logoutSession();
    setUser(null);
  };

  const setReaderFontSize = (deltaOrSize: number, absolute = false) => {
    setReaderFontSizeState((prev) => {
      const next = absolute ? deltaOrSize : prev + deltaOrSize;
      return Math.max(13, Math.min(24, next));
    });
  };

  return (
    <AppContext.Provider
      value={{
        booting,
        user,
        serverUrl,
        isOnline,
        queuedCount,
        readerPaper,
        readerFontSize,
        toastMessage,
        showToast,
        setReaderPaper,
        setReaderFontSize,
        signIn,
        signOut,
        refreshUser,
        syncQueueNow,
        setUser,
      }}
    >
      {children}
    </AppContext.Provider>
  );
}

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error("useApp must be used inside AppProvider");
  return ctx;
}

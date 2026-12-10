"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  flushOfflineSyncQueue,
  getSyncQueueItems,
} from "@/lib/offline/offline-store";

export function OfflineSyncProvider() {
  const [online, setOnline] = useState(true);
  const [pendingCount, setPendingCount] = useState(0);
  const [syncing, setSyncing] = useState(false);
  const [justSyncedMsg, setJustSyncedMsg] = useState<string | null>(null);

  const refreshQueueCount = useCallback(async () => {
    const items = await getSyncQueueItems().catch(() => []);
    setPendingCount(items.length);
  }, []);

  const runFlush = useCallback(async () => {
    if (typeof navigator === "undefined" || !navigator.onLine) return;
    const before = await getSyncQueueItems().catch(() => []);
    if (before.length === 0) {
      setPendingCount(0);
      return;
    }
    setSyncing(true);
    try {
      const res = await flushOfflineSyncQueue();
      setPendingCount(res.remainingCount);
      if (res.syncedCount > 0) {
        setJustSyncedMsg(
          `Synced ${res.syncedCount} offline ${res.syncedCount === 1 ? "result" : "results"}`
        );
        window.setTimeout(() => setJustSyncedMsg(null), 4000);
      }
    } finally {
      setSyncing(false);
    }
  }, []);

  useEffect(() => {
    setOnline(navigator.onLine);
    void refreshQueueCount();
    if (navigator.onLine) {
      void runFlush();
      void import("mermaid").catch(() => {});
    }

    const handleOnline = () => {
      setOnline(true);
      void runFlush();
    };
    const handleOffline = () => {
      setOnline(false);
    };
    const handleQueueUpdated = () => {
      void refreshQueueCount();
    };

    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    window.addEventListener("folio:queue-updated", handleQueueUpdated);
    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
      window.removeEventListener("folio:queue-updated", handleQueueUpdated);
    };
  }, [refreshQueueCount, runFlush]);

  if (online && pendingCount === 0 && !justSyncedMsg && !syncing) {
    return null;
  }

  return (
    <div className="fixed top-16 right-3 md:top-auto md:bottom-4 md:right-4 z-50 flex items-center gap-2 px-3 py-2 rounded-xl bg-surface-container-lowest/95 backdrop-blur-md border border-outline-variant/40 shadow-lg text-xs">
      {!online ? (
        <>
          <span className="material-symbols-outlined text-[16px] text-amber-600">
            cloud_off
          </span>
          <span className="font-medium text-on-surface">
            Offline Mode
            {pendingCount > 0 ? ` • ${pendingCount} queued` : ""}
          </span>
        </>
      ) : syncing ? (
        <>
          <span className="material-symbols-outlined text-[16px] text-primary animate-spin">
            sync
          </span>
          <span className="font-medium text-on-surface">
            Syncing {pendingCount} offline results...
          </span>
        </>
      ) : pendingCount > 0 ? (
        <>
          <span className="material-symbols-outlined text-[16px] text-amber-600">
            cloud_upload
          </span>
          <span className="font-medium text-on-surface">
            {pendingCount} pending results
          </span>
          <button
            type="button"
            onClick={() => void runFlush()}
            className="px-2 py-0.5 rounded-lg bg-primary text-on-primary font-semibold"
          >
            Sync
          </button>
        </>
      ) : (
        <>
          <span className="material-symbols-outlined text-[16px] text-emerald-600">
            cloud_done
          </span>
          <span className="font-medium text-emerald-700 dark:text-emerald-300">
            {justSyncedMsg}
          </span>
        </>
      )}
    </div>
  );
}

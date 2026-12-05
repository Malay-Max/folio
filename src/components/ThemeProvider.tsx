"use client";

import React, { createContext, useContext, useEffect, useState } from "react";
import {
  DEFAULT_USER_PREFERENCES,
  type ThemeMode,
  type UserPreferences,
} from "@/lib/types";

interface ThemeContextValue {
  prefs: UserPreferences;
  updatePrefs: (patch: Partial<UserPreferences>, persistToServer?: boolean) => Promise<void>;
  cycleFontSize: (dir: "inc" | "dec") => void;
}

const ThemeContext = createContext<ThemeContextValue>({
  prefs: DEFAULT_USER_PREFERENCES,
  updatePrefs: async () => {},
  cycleFontSize: () => {},
});

const STORAGE_KEY = "folio_reader_prefs_v1";

function applyThemeToDom(prefs: UserPreferences) {
  const root = document.documentElement;
  root.setAttribute("data-theme", prefs.theme);
  if (prefs.theme === "dark") {
    root.classList.add("dark");
  } else {
    root.classList.remove("dark");
  }
}

export function ThemeProvider({
  initialPrefs,
  isAuthenticated,
  children,
}: {
  initialPrefs?: Partial<UserPreferences>;
  isAuthenticated: boolean;
  children: React.ReactNode;
}) {
  const [prefs, setPrefs] = useState<UserPreferences>({
    ...DEFAULT_USER_PREFERENCES,
    ...initialPrefs,
  });

  useEffect(() => {
    if (!isAuthenticated) {
      try {
        const saved = localStorage.getItem(STORAGE_KEY);
        if (saved) {
          const parsed = JSON.parse(saved) as Partial<UserPreferences>;
          const merged = { ...DEFAULT_USER_PREFERENCES, ...parsed };
          setPrefs(merged);
          applyThemeToDom(merged);
          return;
        }
      } catch {
        // ignore
      }
    }
    applyThemeToDom(prefs);
  }, []);

  useEffect(() => {
    applyThemeToDom(prefs);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
    } catch {
      // ignore
    }
  }, [prefs]);

  const updatePrefs = async (
    patch: Partial<UserPreferences>,
    persistToServer = true
  ) => {
    const next = { ...prefs, ...patch };
    setPrefs(next);
    if (persistToServer && isAuthenticated) {
      await fetch("/api/me/preferences", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      }).catch(() => {});
    }
  };

  const cycleFontSize = (dir: "inc" | "dec") => {
    const order: UserPreferences["fontSize"][] = ["sm", "md", "lg"];
    const idx = order.indexOf(prefs.fontSize);
    const nextIdx =
      dir === "inc"
        ? Math.min(order.length - 1, idx + 1)
        : Math.max(0, idx - 1);
    void updatePrefs({ fontSize: order[nextIdx] });
  };

  return (
    <ThemeContext.Provider value={{ prefs, updatePrefs, cycleFontSize }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useReaderPrefs() {
  return useContext(ThemeContext);
}

export function ThemeQuickPill({
  theme,
  onSelect,
}: {
  theme: ThemeMode;
  onSelect: (t: ThemeMode) => void;
}) {
  const opts: Array<{ id: ThemeMode; icon: string; label: string }> = [
    { id: "light", icon: "light_mode", label: "Light" },
    { id: "dark", icon: "dark_mode", label: "Dark" },
    { id: "sepia", icon: "auto_stories", label: "Sepia" },
  ];
  return (
    <div className="grid grid-cols-3 gap-1 bg-surface-container-low p-1 rounded-lg">
      {opts.map((o) => {
        const active = theme === o.id;
        return (
          <button
            key={o.id}
            type="button"
            onClick={() => onSelect(o.id)}
            className={`py-1.5 px-2 rounded flex items-center justify-center gap-1 font-ui-label-sm text-ui-label-sm transition-all ${
              active
                ? "bg-surface-container-lowest text-primary font-semibold shadow-sm"
                : "text-on-surface-variant hover:text-on-surface"
            }`}
          >
            <span className="material-symbols-outlined text-[15px]">
              {o.icon}
            </span>
            <span>{o.label}</span>
          </button>
        );
      })}
    </div>
  );
}

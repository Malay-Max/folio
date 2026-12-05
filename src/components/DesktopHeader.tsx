"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { CommandPalette } from "./CommandPalette";
import type { UserRecord } from "@/lib/types";

export function DesktopHeader({
  user,
  onOpenMobileDrawer,
  mobileTitle,
}: {
  user: UserRecord;
  onOpenMobileDrawer?: () => void;
  mobileTitle?: string;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const [menuOpen, setMenuOpen] = useState(false);
  const [cmdOpen, setCmdOpen] = useState(false);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setCmdOpen((v) => !v);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const handleLogout = async () => {
    await fetch("/api/auth/logout", { method: "POST" });
    router.push("/login");
    router.refresh();
  };

  const roleBadge =
    user.systemRole === "SUPER_ADMIN"
      ? "Super Admin (Owner)"
      : user.systemRole === "REPO_ADMIN"
        ? "Repo Admin"
        : "Scoped Reader";

  return (
    <>
      <header className="fixed top-0 inset-x-0 h-14 md:h-16 z-50 bg-surface-container-lowest/90 backdrop-blur-xl pt-safe shadow-[0_1px_8px_rgba(0,0,0,0.04)] border-b border-outline-variant/30">
        <div className="h-full w-full px-2 md:px-space-md flex items-center justify-between gap-2 md:gap-space-md">
          {/* Left: Mobile Drawer Trigger + Brand */}
          <div className="flex items-center gap-2 md:gap-space-md min-w-0">
            {onOpenMobileDrawer && (
              <button
                type="button"
                aria-label="Open folder drawer"
                onClick={onOpenMobileDrawer}
                className="md:hidden w-11 h-11 flex items-center justify-center rounded-lg text-on-surface hover:bg-surface-container-low shrink-0"
              >
                <span className="material-symbols-outlined">menu</span>
              </button>
            )}
            <Link href="/" className="flex items-center gap-space-sm min-w-0">
              <div className="w-8 h-8 rounded-lg bg-primary flex items-center justify-center text-on-primary shadow-sm shrink-0">
                <span
                  className="material-symbols-outlined text-[20px]"
                  style={{ fontVariationSettings: "'FILL' 1" }}
                >
                  auto_stories
                </span>
              </div>
              <div className="flex flex-col min-w-0">
                <span className="font-headline-sm text-headline-sm text-on-surface leading-tight truncate">
                  {mobileTitle ? (
                    <>
                      <span className="hidden md:inline">Folio</span>
                      <span className="md:hidden">{mobileTitle}</span>
                    </>
                  ) : (
                    "Folio"
                  )}
                </span>
                <span className="hidden sm:block font-ui-label-sm text-ui-label-sm text-on-surface-variant uppercase tracking-wider truncate">
                  Study Reader &amp; Vault
                </span>
              </div>
            </Link>
          </div>

          {/* Center: Command Palette Search Button */}
          <div className="flex-1 max-w-xl mx-auto px-space-xs hidden md:block">
            <button
              type="button"
              onClick={() => setCmdOpen(true)}
              className="w-full flex items-center justify-between px-space-md py-space-xs bg-surface-container-low hover:bg-surface-container text-on-surface-variant hover:text-on-surface rounded-xl shadow-[0_1px_8px_rgba(0,0,0,0.02)] transition-colors group"
            >
              <div className="flex items-center gap-space-sm">
                <span className="material-symbols-outlined text-lg text-on-surface-variant group-hover:text-on-surface">
                  search
                </span>
                <span className="font-ui-body text-ui-body">
                  Jump to note, equation, or topic...
                </span>
              </div>
              <div className="flex items-center gap-space-xs">
                <kbd className="font-code-block text-code-block bg-surface-container-lowest text-on-surface px-1.5 py-0.5 rounded shadow-[0_1px_4px_rgba(0,0,0,0.05)]">
                  ⌘
                </kbd>
                <kbd className="font-code-block text-code-block bg-surface-container-lowest text-on-surface px-1.5 py-0.5 rounded shadow-[0_1px_4px_rgba(0,0,0,0.05)]">
                  K
                </kbd>
              </div>
            </button>
          </div>

          {/* Right: Mobile Search Icon + Profile Dropdown */}
          <div className="flex items-center gap-1 md:gap-space-md shrink-0 relative">
            <button
              type="button"
              aria-label="Search notes"
              onClick={() => setCmdOpen(true)}
              className="md:hidden w-11 h-11 flex items-center justify-center rounded-lg text-on-surface hover:bg-surface-container-low"
            >
              <span className="material-symbols-outlined">search</span>
            </button>

            <div className="h-5 w-px bg-surface-container-highest hidden sm:block" />

            <button
              type="button"
              aria-expanded={menuOpen}
              aria-haspopup="true"
              onClick={() => setMenuOpen((o) => !o)}
              className="flex items-center gap-space-sm pl-1 pr-1.5 py-1 rounded-xl hover:bg-surface-container-low transition-colors min-h-[44px]"
            >
              <div className="relative flex items-center justify-center w-8 h-8 rounded-full bg-primary-fixed text-on-primary-fixed font-ui-label-md font-semibold">
                {user.name.slice(0, 2).toUpperCase()}
                <span className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 bg-emerald-500 rounded-full ring-2 ring-surface-container-lowest" />
              </div>
              <div className="hidden xl:flex flex-col items-start leading-none">
                <span className="font-ui-label-md text-ui-label-md text-on-surface font-semibold">
                  {user.name}
                </span>
                <span className="font-ui-label-sm text-ui-label-sm text-tertiary bg-tertiary-fixed px-1.5 py-0.5 rounded uppercase mt-0.5">
                  {roleBadge}
                </span>
              </div>
              <span className="material-symbols-outlined text-on-surface-variant text-base">
                expand_more
              </span>
            </button>

            {menuOpen && (
              <div
                className="absolute right-0 top-12 w-60 bg-surface-container-lowest rounded-xl shadow-xl border border-outline-variant/40 p-space-xs z-50 flex flex-col gap-0.5"
                onMouseLeave={() => setMenuOpen(false)}
              >
                <div className="px-space-sm py-space-xs border-b border-outline-variant/30 mb-1">
                  <div className="font-ui-label-md text-on-surface font-semibold truncate">
                    {user.name}
                  </div>
                  <div className="font-ui-label-sm text-on-surface-variant truncate">
                    {user.email}
                  </div>
                </div>
                <Link
                  href="/"
                  onClick={() => setMenuOpen(false)}
                  className={`flex items-center gap-space-sm px-space-sm py-space-xs rounded-lg font-ui-label-md transition-colors ${
                    pathname === "/"
                      ? "bg-primary-fixed text-on-primary-fixed font-semibold"
                      : "text-on-surface-variant hover:bg-surface-container-low hover:text-on-surface"
                  }`}
                >
                  <span className="material-symbols-outlined text-[18px]">home</span>
                  <span>Study Home</span>
                </Link>
                <Link
                  href="/bookmarks"
                  onClick={() => setMenuOpen(false)}
                  className={`flex items-center gap-space-sm px-space-sm py-space-xs rounded-lg font-ui-label-md transition-colors ${
                    pathname === "/bookmarks"
                      ? "bg-primary-fixed text-on-primary-fixed font-semibold"
                      : "text-on-surface-variant hover:bg-surface-container-low hover:text-on-surface"
                  }`}
                >
                  <span className="material-symbols-outlined text-[18px]">bookmark</span>
                  <span>Bookmarks</span>
                </Link>
                <Link
                  href="/settings"
                  onClick={() => setMenuOpen(false)}
                  className={`flex items-center gap-space-sm px-space-sm py-space-xs rounded-lg font-ui-label-md transition-colors ${
                    pathname === "/settings"
                      ? "bg-primary-fixed text-on-primary-fixed font-semibold"
                      : "text-on-surface-variant hover:bg-surface-container-low hover:text-on-surface"
                  }`}
                >
                  <span className="material-symbols-outlined text-[18px] text-primary">
                    settings
                  </span>
                  <span>Settings &amp; ACL</span>
                </Link>
                <div className="h-px bg-outline-variant/40 my-1" />
                <button
                  type="button"
                  onClick={handleLogout}
                  className="flex items-center gap-space-sm px-space-sm py-space-xs rounded-lg text-on-surface-variant hover:bg-surface-container-low hover:text-error font-ui-label-md transition-colors text-left"
                >
                  <span className="material-symbols-outlined text-[18px]">logout</span>
                  <span>Sign Out</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </header>
      <CommandPalette open={cmdOpen} onClose={() => setCmdOpen(false)} />
    </>
  );
}

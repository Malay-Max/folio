"use client";

import React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useOnlineStatus } from "@/lib/offline/use-online-status";

export function MobileBottomNav() {
  const pathname = usePathname();
  const isOnline = useOnlineStatus();
  const items = [
    { href: "/", label: "Home", icon: "home", onlineOnly: false, match: (p: string) => p === "/" },
    { href: "/syllabus", label: "Syllabi", icon: "school", onlineOnly: true, match: (p: string) => p.startsWith("/syllabus") },
    { href: "/bookmarks", label: "Bookmarks", icon: "bookmark", onlineOnly: true, match: (p: string) => p.startsWith("/bookmarks") },
    { href: "/search", label: "Search", icon: "search", onlineOnly: true, match: (p: string) => p.startsWith("/search") },
    { href: "/settings", label: "Settings", icon: "settings", onlineOnly: false, match: (p: string) => p.startsWith("/settings") },
  ];

  return (
    <nav className="md:hidden fixed bottom-0 inset-x-0 z-40 pb-safe bg-surface-container-lowest/90 backdrop-blur-xl shadow-[0_-1px_8px_rgba(0,0,0,0.06)] border-t border-outline-variant/30">
      <div className="flex justify-around items-center h-16 px-space-sm">
        {items.map((item) => {
          const active = item.match(pathname);
          const disabled = item.onlineOnly && !isOnline;
          if (disabled) {
            return (
              <span
                key={item.href}
                aria-disabled="true"
                title={`${item.label} requires internet connection`}
                className="flex flex-col items-center justify-center gap-0.5 min-w-[44px] min-h-[44px] px-space-sm text-on-surface-variant opacity-35 cursor-not-allowed pointer-events-none select-none"
              >
                <span className="material-symbols-outlined text-[22px]">
                  {item.icon}
                </span>
                <span className="font-ui-label-sm text-ui-label-sm">
                  {item.label}
                </span>
              </span>
            );
          }
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={active ? "page" : undefined}
              className={`flex flex-col items-center justify-center gap-0.5 min-w-[44px] min-h-[44px] px-space-sm transition-colors ${
                active
                  ? "text-primary font-semibold"
                  : "text-on-surface-variant hover:text-on-surface"
              }`}
            >
              <span
                className="material-symbols-outlined text-[22px]"
                style={active ? { fontVariationSettings: "'FILL' 1" } : undefined}
              >
                {item.icon}
              </span>
              <span className="font-ui-label-sm text-ui-label-sm">
                {item.label}
              </span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}

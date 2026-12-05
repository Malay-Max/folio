"use client";

import React, { useEffect, useRef, useState } from "react";

export interface SelectOption {
  value: string;
  label: string;
}

export function AppSelect({
  value,
  onChange,
  options,
  placeholder = "Select...",
  className = "",
  compact = false,
  ariaLabel,
}: {
  value: string;
  onChange: (val: string) => void;
  options: SelectOption[];
  placeholder?: string;
  className?: string;
  compact?: boolean;
  ariaLabel?: string;
}) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  const selected = options.find((o) => o.value === value);

  useEffect(() => {
    if (!open) return;
    const onMouseDown = (e: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onMouseDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onMouseDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  return (
    <div ref={containerRef} className={`relative min-w-0 ${className}`}>
      <button
        type="button"
        aria-label={ariaLabel}
        aria-expanded={open}
        aria-haspopup="listbox"
        onClick={() => setOpen((v) => !v)}
        className={`w-full flex items-center justify-between gap-2 rounded-xl bg-surface-container-lowest border border-outline-variant/50 hover:border-primary/50 focus:outline-none focus:ring-2 focus:ring-primary/40 text-on-surface transition-colors shadow-xs ${
          compact ? "px-2.5 py-2 text-xs min-h-[36px]" : "px-3 py-2 text-sm min-h-[40px]"
        }`}
      >
        <span className="truncate text-left">
          {selected ? selected.label : placeholder}
        </span>
        <span
          className={`material-symbols-outlined text-[18px] text-on-surface-variant shrink-0 transition-transform duration-150 ${
            open ? "rotate-180 text-primary" : ""
          }`}
        >
          expand_more
        </span>
      </button>

      {open && (
        <div
          role="listbox"
          className="absolute left-0 right-0 mt-1.5 bg-surface-container-lowest rounded-xl border border-outline-variant/50 shadow-xl p-1 z-50 max-h-60 overflow-y-auto"
        >
          {options.length === 0 ? (
            <div className="px-3 py-2 text-xs text-on-surface-variant">
              No options available
            </div>
          ) : (
            options.map((opt) => {
              const isSelected = opt.value === value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  onClick={() => {
                    onChange(opt.value);
                    setOpen(false);
                  }}
                  className={`w-full text-left px-2.5 py-2 rounded-lg flex items-center justify-between gap-2 transition-colors ${
                    compact ? "text-xs" : "text-sm"
                  } ${
                    isSelected
                      ? "bg-primary-fixed text-on-primary-fixed font-semibold"
                      : "text-on-surface hover:bg-surface-container-low"
                  }`}
                >
                  <span className="truncate">{opt.label}</span>
                  {isSelected && (
                    <span className="material-symbols-outlined text-[16px] shrink-0">
                      check
                    </span>
                  )}
                </button>
              );
            })
          )}
        </div>
      )}
    </div>
  );
}

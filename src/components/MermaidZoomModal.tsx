"use client";

import React, { useState } from "react";

export function MermaidZoomModal({
  svgMarkup,
  onClose,
}: {
  svgMarkup: string;
  onClose: () => void;
}) {
  const [scale, setScale] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const [startPt, setStartPt] = useState({ x: 0, y: 0 });

  const downloadSvg = () => {
    const blob = new Blob([svgMarkup], { type: "image/svg+xml;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "folio-diagram.svg";
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div
      className="fixed inset-0 z-[110] bg-on-surface/70 backdrop-blur-sm flex flex-col"
      onClick={onClose}
    >
      <div
        className="flex items-center justify-between px-4 py-3 bg-surface-container-lowest border-b border-outline-variant/40"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2">
          <span className="material-symbols-outlined text-primary">
            account_tree
          </span>
          <span className="font-headline-sm text-headline-sm text-on-surface">
            Interactive Diagram Viewer
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setScale((s) => Math.max(0.4, Number((s - 0.25).toFixed(2))))}
            className="w-10 h-10 rounded-lg bg-surface-container-low hover:bg-surface-container flex items-center justify-center text-on-surface"
            aria-label="Zoom out"
          >
            <span className="material-symbols-outlined text-[18px]">zoom_out</span>
          </button>
          <span className="font-code-inline text-xs px-2 text-on-surface-variant tabular-nums">
            {Math.round(scale * 100)}%
          </span>
          <button
            type="button"
            onClick={() => setScale((s) => Math.min(4, Number((s + 0.25).toFixed(2))))}
            className="w-10 h-10 rounded-lg bg-surface-container-low hover:bg-surface-container flex items-center justify-center text-on-surface"
            aria-label="Zoom in"
          >
            <span className="material-symbols-outlined text-[18px]">zoom_in</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setScale(1);
              setOffset({ x: 0, y: 0 });
            }}
            className="px-3 h-10 rounded-lg bg-surface-container-low hover:bg-surface-container font-ui-label-sm text-on-surface"
          >
            Reset
          </button>
          <button
            type="button"
            onClick={downloadSvg}
            className="px-3 h-10 rounded-lg bg-primary text-on-primary font-ui-label-sm flex items-center gap-1"
          >
            <span className="material-symbols-outlined text-[16px]">download</span>
            <span className="hidden sm:inline">SVG</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            className="w-10 h-10 rounded-lg bg-surface-container-low hover:bg-surface-container flex items-center justify-center text-on-surface"
            aria-label="Close modal"
          >
            <span className="material-symbols-outlined">close</span>
          </button>
        </div>
      </div>

      <div
        className="flex-1 overflow-hidden flex items-center justify-center cursor-grab active:cursor-grabbing bg-surface p-4"
        onClick={(e) => e.stopPropagation()}
        onPointerDown={(e) => {
          setDragging(true);
          setStartPt({ x: e.clientX - offset.x, y: e.clientY - offset.y });
        }}
        onPointerMove={(e) => {
          if (!dragging) return;
          setOffset({ x: e.clientX - startPt.x, y: e.clientY - startPt.y });
        }}
        onPointerUp={() => setDragging(false)}
        onPointerLeave={() => setDragging(false)}
        onWheel={(e) => {
          e.preventDefault();
          const delta = e.deltaY < 0 ? 0.15 : -0.15;
          setScale((s) => Math.min(4, Math.max(0.4, Number((s + delta).toFixed(2)))));
        }}
      >
        <div
          className="transition-transform duration-75 select-none bg-surface-container-lowest p-6 rounded-xl shadow-lg border border-outline-variant/40"
          style={{
            transform: `translate(${offset.x}px, ${offset.y}px) scale(${scale})`,
          }}
          dangerouslySetInnerHTML={{ __html: svgMarkup }}
        />
      </div>
    </div>
  );
}

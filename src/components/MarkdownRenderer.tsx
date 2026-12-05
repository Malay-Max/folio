"use client";

import React, { useEffect, useRef, useState } from "react";
import { useReaderPrefs } from "./ThemeProvider";
import { MermaidZoomModal } from "./MermaidZoomModal";

const StaticHtmlBody = React.memo(
  React.forwardRef<HTMLDivElement, { html: string; className: string }>(
    function StaticHtmlBody({ html, className }, ref) {
      return (
        <div
          ref={ref}
          className={className}
          dangerouslySetInnerHTML={{ __html: html }}
        />
      );
    }
  )
);

export function MarkdownRenderer({
  html,
  calloutToggleSignal = 0,
}: {
  html: string;
  calloutToggleSignal?: number;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const { prefs } = useReaderPrefs();
  const [zoomSvg, setZoomSvg] = useState<string | null>(null);
  const [zoomImgSrc, setZoomImgSrc] = useState<string | null>(null);

  // Toggle all collapsible callouts when requested from toolbar
  useEffect(() => {
    if (calloutToggleSignal === 0 || !containerRef.current) return;
    const details = Array.from(
      containerRef.current.querySelectorAll("details.gf-callout")
    ) as HTMLDetailsElement[];
    if (details.length === 0) return;
    const anyClosed = details.some((d) => !d.open);
    details.forEach((d) => {
      d.open = anyClosed;
    });
  }, [calloutToggleSignal]);

  // Hydrate Copy code buttons and image lightbox when html changes
  useEffect(() => {
    const root = containerRef.current;
    if (!root) return;

    const cleanups: Array<() => void> = [];

    const copyButtons =
      root.querySelectorAll<HTMLButtonElement>(".gf-copy-code-btn");
    copyButtons.forEach((btn) => {
      const handler = async () => {
        const b64 = btn.getAttribute("data-code-b64");
        if (!b64) return;
        try {
          const decoded = new TextDecoder().decode(
            Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))
          );
          await navigator.clipboard.writeText(decoded);
          btn.textContent = "Copied!";
          setTimeout(() => {
            btn.textContent = "Copy";
          }, 1500);
        } catch {
          // ignore
        }
      };
      btn.addEventListener("click", handler);
      cleanups.push(() => btn.removeEventListener("click", handler));
    });

    const imgs = root.querySelectorAll<HTMLImageElement>("img");
    imgs.forEach((img) => {
      const handler = () => setZoomImgSrc(img.src);
      img.addEventListener("click", handler);
      cleanups.push(() => img.removeEventListener("click", handler));
    });

    // Interactive Callout Flashcards (question / faq / flashcard)
    const flashcards = root.querySelectorAll<HTMLElement>(
      '.gf-callout[data-callout="question"], .gf-callout[data-callout="faq"], .gf-callout[data-callout="flashcard"]'
    );
    flashcards.forEach((card) => {
      const header = card.querySelector<HTMLElement>(".gf-callout-header");
      const body = card.querySelector<HTMLElement>(".gf-callout-body");
      if (!header || !body) return;

      const isDetails = card.tagName.toLowerCase() === "details";
      let revealed = false;

      const badge = document.createElement("span");
      badge.className =
        "ml-auto text-[11px] font-medium px-2 py-0.5 rounded-full bg-primary-fixed text-on-primary-fixed shrink-0 select-none";
      badge.textContent = "Tap to reveal";
      header.appendChild(badge);
      header.style.cursor = "pointer";

      const applyState = () => {
        if (isDetails) {
          (card as HTMLDetailsElement).open = revealed;
        } else {
          body.style.display = revealed ? "" : "none";
        }
        badge.textContent = revealed ? "Hide answer" : "Tap to reveal";
      };

      applyState();

      const onToggle = (e: Event) => {
        if (isDetails) {
          // Let <details> toggle or control it explicitly
          e.preventDefault();
        }
        revealed = !revealed;
        applyState();
      };

      header.addEventListener("click", onToggle);
      cleanups.push(() => {
        header.removeEventListener("click", onToggle);
        if (badge.parentNode === header) {
          header.removeChild(badge);
        }
        if (!isDetails) {
          body.style.display = "";
        }
      });
    });

    return () => {
      cleanups.forEach((fn) => fn());
    };
  }, [html]);

  // Hydrate & theme-sync Mermaid diagrams cleanly
  useEffect(() => {
    const root = containerRef.current;
    if (!root) return;

    const placeholders = Array.from(
      root.querySelectorAll<HTMLElement>(
        ".gf-mermaid-placeholder[data-mermaid-b64]"
      )
    );
    if (placeholders.length === 0) return;

    let cancelled = false;
    import("mermaid")
      .then(async (mod) => {
        if (cancelled) return;
        const mermaid = mod.default;
        mermaid.initialize({
          startOnLoad: false,
          theme: prefs.theme === "dark" ? "dark" : "default",
          securityLevel: "strict",
        });

        for (let i = 0; i < placeholders.length; i++) {
          if (cancelled) return;
          const el = placeholders[i];
          const b64 = el.getAttribute("data-mermaid-b64");
          if (!b64) continue;
          const source = new TextDecoder().decode(
            Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))
          );

          try {
            const id = `gf-mermaid-${Date.now()}-${i}-${Math.random()
              .toString(36)
              .slice(2, 6)}`;
            const { svg } = await mermaid.render(id, source);
            if (cancelled) return;

            // Keep .gf-mermaid-placeholder & data-mermaid-b64 intact so theme switching re-renders cleanly
            el.innerHTML = "";

            const toolbar = document.createElement("div");
            toolbar.className =
              "flex items-center justify-between gap-2 mb-3 pb-2 border-b border-outline-variant/30";
            toolbar.innerHTML = `
              <span class="font-ui-label-sm text-ui-label-sm uppercase text-primary flex items-center gap-1.5">
                <span class="material-symbols-outlined text-[16px]">account_tree</span>
                <span>Mermaid Diagram</span>
              </span>
            `;

            const actions = document.createElement("div");
            actions.className = "flex items-center gap-1.5";

            const zoomBtn = document.createElement("button");
            zoomBtn.type = "button";
            zoomBtn.className =
              "px-2.5 py-1 rounded-lg bg-surface-container-lowest hover:bg-surface-container text-on-surface font-ui-label-sm text-xs flex items-center gap-1 shadow-sm";
            zoomBtn.innerHTML = `<span class="material-symbols-outlined text-[14px]">zoom_in</span><span>Pan & Zoom</span>`;
            zoomBtn.onclick = () => setZoomSvg(svg);

            const dlBtn = document.createElement("button");
            dlBtn.type = "button";
            dlBtn.className =
              "px-2.5 py-1 rounded-lg bg-surface-container-lowest hover:bg-surface-container text-on-surface font-ui-label-sm text-xs flex items-center gap-1 shadow-sm";
            dlBtn.innerHTML = `<span class="material-symbols-outlined text-[14px]">download</span><span>SVG</span>`;
            dlBtn.onclick = () => {
              const blob = new Blob([svg], { type: "image/svg+xml" });
              const url = URL.createObjectURL(blob);
              const a = document.createElement("a");
              a.href = url;
              a.download = `diagram-${i + 1}.svg`;
              a.click();
              URL.revokeObjectURL(url);
            };

            actions.appendChild(zoomBtn);
            actions.appendChild(dlBtn);
            toolbar.appendChild(actions);

            const svgBox = document.createElement("div");
            svgBox.className =
              "gf-mermaid-scroll w-full max-w-full overflow-x-auto flex justify-center py-1";
            svgBox.innerHTML = svg;
            const svgEl = svgBox.querySelector("svg");
            if (svgEl) {
              svgEl.style.maxWidth = "100%";
              svgEl.style.height = "auto";
            }

            el.appendChild(toolbar);
            el.appendChild(svgBox);
          } catch (err) {
            el.innerHTML = `
              <div class="w-full max-w-full overflow-hidden rounded-lg bg-error-container/70 text-on-error-container text-sm space-y-2 p-3">
                <div class="font-semibold text-xs uppercase tracking-wide">Diagram Render Fallback</div>
                <pre class="text-xs overflow-x-auto max-w-full opacity-85">${source
                  .replace(/</g, "&lt;")
                  .replace(/>/g, "&gt;")}</pre>
                <div class="text-xs opacity-75">${
                  err instanceof Error ? err.message : "Unable to render diagram"
                }</div>
              </div>
            `;
          }
        }
      })
      .catch((err) => {
        if (cancelled) return;
        for (const el of placeholders) {
          const pre = el.querySelector("pre");
          if (pre) {
            pre.className =
              "text-xs overflow-x-auto max-w-full p-2 text-on-surface-variant";
          }
          el.setAttribute("data-mermaid-error", String(err || "Load failed"));
        }
      });

    return () => {
      cancelled = true;
    };
  }, [html, prefs.theme]);

  const fontClass =
    prefs.fontFamily === "newsreader"
      ? "font-body-md"
      : prefs.fontFamily === "inter"
        ? "font-ui-body"
        : "font-code-inline";

  const sizeClass =
    prefs.fontSize === "sm"
      ? "text-[15px]"
      : prefs.fontSize === "lg"
        ? "text-[19px]"
        : "text-[17px]";

  return (
    <>
      <StaticHtmlBody
        ref={containerRef}
        html={html}
        className={`gf-prose min-w-0 max-w-full ${fontClass} ${sizeClass}`}
      />
      {zoomSvg && (
        <MermaidZoomModal svgMarkup={zoomSvg} onClose={() => setZoomSvg(null)} />
      )}
      {zoomImgSrc && (
        <div
          className="fixed inset-0 z-[110] bg-on-surface/80 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setZoomImgSrc(null)}
        >
          <div className="relative max-w-5xl max-h-[90vh] bg-surface-container-lowest p-2 rounded-xl shadow-2xl">
            <img
              src={zoomImgSrc}
              alt="Zoomed study diagram"
              className="max-h-[85vh] w-auto object-contain rounded-lg"
            />
          </div>
        </div>
      )}
    </>
  );
}

import React from "react";
import Link from "next/link";

export function LandingView() {
  return (
    <div className="min-h-screen flex flex-col bg-surface text-on-surface">
      {/* Public Landing Header */}
      <header className="sticky top-0 inset-x-0 h-16 z-50 bg-surface-container-lowest/90 backdrop-blur-xl border-b border-outline-variant/40">
        <div className="max-w-6xl mx-auto h-16 px-4 md:px-margin flex items-center justify-between gap-space-md">
          <Link href="/" className="flex items-center gap-space-sm shrink-0">
            <div className="w-8 h-8 rounded-lg bg-primary flex items-center justify-center text-on-primary shadow-sm">
              <span
                className="material-symbols-outlined text-[20px]"
                style={{ fontVariationSettings: "'FILL' 1" }}
              >
                auto_stories
              </span>
            </div>
            <span className="font-headline-sm text-headline-sm text-on-surface">
              Folio
            </span>
          </Link>
          <nav className="hidden md:flex items-center gap-space-lg font-ui-label-md text-ui-label-md text-on-surface-variant">
            <a className="hover:text-on-surface transition-colors" href="#features">
              Features
            </a>
            <a className="hover:text-on-surface transition-colors" href="#rbac">
              Path-Based RBAC
            </a>
            <a className="hover:text-on-surface transition-colors" href="#self-host">
              Self-Host
            </a>
          </nav>
          <div className="flex items-center gap-space-sm shrink-0">
            <Link
              href="/login"
              className="px-space-md py-2 rounded-lg text-on-surface hover:bg-surface-container-low font-ui-label-md text-ui-label-md transition-colors"
            >
              Sign In
            </Link>
            <Link
              href="/login"
              className="px-space-md py-2 rounded-lg bg-primary hover:bg-primary-container text-on-primary font-ui-label-md text-ui-label-md shadow-sm transition-colors flex items-center gap-1.5"
            >
              <span className="material-symbols-outlined text-[16px]">
                account_tree
              </span>
              <span>Open Study Vault</span>
            </Link>
          </div>
        </div>
      </header>

      <main className="flex-1 w-full bg-surface">
        {/* Hero Section */}
        <section className="max-w-6xl mx-auto px-4 md:px-margin pt-10 md:pt-space-xl pb-space-xl">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-space-xl items-center">
            <div className="lg:col-span-7 flex flex-col gap-space-md">
              <div className="inline-flex items-center gap-space-xs self-start px-space-sm py-space-xs rounded-full bg-primary-fixed text-on-primary-fixed font-ui-label-sm text-ui-label-sm">
                <span
                  className="material-symbols-outlined text-[14px]"
                  style={{ fontVariationSettings: "'FILL' 1" }}
                >
                  verified_user
                </span>
                <span>Study Notes Reader &amp; Granular RBAC</span>
              </div>
              <h1 className="font-display-lg-mobile md:font-display-lg text-display-lg-mobile md:text-display-lg text-on-surface text-balance">
                Your study notes, rendered for deep reading.
              </h1>
              <p className="font-body-lg text-body-lg text-on-surface-variant text-pretty max-w-prose">
                Turn any Markdown notes vault into a fast, scholarly study library with KaTeX equations, Mermaid diagrams, natural-sort folder trees, and path-based access control—strictly read-only.
              </p>
              <div className="flex items-center flex-wrap gap-space-sm pt-space-xs">
                <Link
                  href="/login"
                  className="px-space-lg py-2.5 rounded-lg bg-primary hover:bg-primary-container text-on-primary font-ui-label-md text-ui-label-md shadow-sm transition-colors flex items-center gap-space-xs"
                >
                  <span>Sign In to Study Vault</span>
                  <span className="material-symbols-outlined text-[18px]">
                    arrow_forward
                  </span>
                </Link>
                <a
                  href="#rbac"
                  className="px-space-lg py-2.5 rounded-lg bg-surface-container-lowest hover:bg-surface-container-low text-on-surface border border-outline-variant/60 font-ui-label-md text-ui-label-md transition-colors"
                >
                  Explore Architecture
                </a>
              </div>
              <div className="flex flex-wrap items-center gap-space-md md:gap-space-lg pt-space-sm text-on-surface-variant font-ui-label-sm text-ui-label-sm">
                <span className="flex items-center gap-1">
                  <span className="material-symbols-outlined text-[16px] text-secondary">
                    check_circle
                  </span>
                  Read-only Git sync
                </span>
                <span className="flex items-center gap-1">
                  <span className="material-symbols-outlined text-[16px] text-secondary">
                    check_circle
                  </span>
                  KaTeX &amp; Mermaid
                </span>
                <span className="flex items-center gap-1">
                  <span className="material-symbols-outlined text-[16px] text-secondary">
                    check_circle
                  </span>
                  Folder/File RBAC
                </span>
              </div>
            </div>

            {/* Hero Visual Preview Card */}
            <div className="lg:col-span-5 bg-surface-container-lowest rounded-xl p-space-lg shadow-md border border-outline-variant/40 flex flex-col gap-space-md">
              <div className="flex items-center justify-between border-b border-outline-variant/30 pb-space-sm gap-2">
                <div className="flex items-center gap-space-xs min-w-0">
                  <span
                    className="material-symbols-outlined text-primary text-[18px]"
                    style={{ fontVariationSettings: "'FILL' 1" }}
                  >
                    folder_open
                  </span>
                  <span className="font-code-inline text-code-inline text-on-surface truncate">
                    oxford-cs-vault
                  </span>
                </div>
                <span className="px-space-sm py-0.5 rounded bg-secondary-fixed text-on-secondary-fixed font-ui-label-sm text-ui-label-sm shrink-0">
                  ALLOW: /01-Mathematics/*
                </span>
              </div>
              <div className="flex flex-col gap-space-xs">
                <span className="font-ui-label-sm text-ui-label-sm text-on-surface-variant uppercase">
                  01-Linear-Algebra / 02-eigenvalues.md
                </span>
                <h2 className="font-headline-sm text-headline-sm text-on-surface">
                  Spectral Decomposition
                </h2>
                <div className="bg-surface-container-low rounded-lg p-space-md text-center font-code-block text-code-block text-on-surface">
                  A = Q Λ Qᵀ = ∑ λᵢ qᵢ qᵢᵀ
                </div>
              </div>
              <div className="flex items-center justify-between pt-space-xs font-ui-label-sm text-ui-label-sm text-on-surface-variant">
                <span className="flex items-center gap-1 text-secondary">
                  <span className="material-symbols-outlined text-[15px]">lock</span>
                  /04-Personal-Archive/* hidden
                </span>
                <span className="font-code-block text-code-block">immutable (ro)</span>
              </div>
            </div>
          </div>
        </section>

        {/* Core Features */}
        <section
          className="bg-surface-container-low/60 border-y border-outline-variant/40 py-space-xl"
          id="features"
        >
          <div className="max-w-6xl mx-auto px-4 md:px-margin flex flex-col gap-space-lg">
            <div className="flex flex-col gap-space-xs max-w-2xl">
              <h2 className="font-headline-lg text-headline-lg text-on-surface">
                Built for scholarly Markdown vaults
              </h2>
              <p className="font-body-md text-body-md text-on-surface-variant">
                Everything required to read, search, and selectively share study notes without turning your vault into a code-review portal.
              </p>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-space-lg items-stretch">
              <div className="bg-surface-container-lowest rounded-xl p-space-lg shadow-sm border border-outline-variant/40 flex flex-col gap-space-sm h-full">
                <div className="w-10 h-10 rounded-lg bg-primary-fixed text-on-primary-fixed flex items-center justify-center">
                  <span className="material-symbols-outlined text-[22px]">
                    functions
                  </span>
                </div>
                <h3 className="font-headline-sm text-headline-sm text-on-surface">
                  KaTeX, Mermaid &amp; Callouts
                </h3>
                <p className="font-body-sm text-body-sm text-on-surface-variant">
                  Renders display equations, chemistry formulas, interactive pan-and-zoom Mermaid diagrams, and collapsible active-recall self-tests cleanly.
                </p>
              </div>

              <div
                className="bg-surface-container-lowest rounded-xl p-space-lg shadow-sm border border-outline-variant/40 flex flex-col gap-space-sm h-full"
                id="rbac"
              >
                <div className="w-10 h-10 rounded-lg bg-tertiary-fixed text-on-tertiary-fixed flex items-center justify-center">
                  <span className="material-symbols-outlined text-[22px]">
                    admin_panel_settings
                  </span>
                </div>
                <h3 className="font-headline-sm text-headline-sm text-on-surface">
                  Granular Path-Based RBAC
                </h3>
                <p className="font-body-sm text-body-sm text-on-surface-variant">
                  Share <span className="font-code-inline">/01-Mathematics/**</span> with study partners while keeping personal archives hidden behind zero-leak policies.
                </p>
              </div>

              <div
                className="bg-surface-container-lowest rounded-xl p-space-lg shadow-sm border border-outline-variant/40 flex flex-col gap-space-sm h-full"
                id="self-host"
              >
                <div className="w-10 h-10 rounded-lg bg-secondary-fixed text-on-secondary-fixed flex items-center justify-center">
                  <span className="material-symbols-outlined text-[22px]">
                    deployed_code
                  </span>
                </div>
                <h3 className="font-headline-sm text-headline-sm text-on-surface">
                  Natural Sort &amp; Mobile First
                </h3>
                <p className="font-body-sm text-body-sm text-on-surface-variant">
                  Mirrors exact Git folders in natural sequence (<span className="font-code-inline">01-</span>, <span className="font-code-inline">02-</span>, <span className="font-code-inline">10-</span>) with touch drawers and bounded KaTeX scroll.
                </p>
              </div>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-outline-variant/40 bg-surface-container-lowest py-space-lg px-4 md:px-margin">
        <div className="max-w-6xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-space-sm font-ui-label-sm text-ui-label-sm text-on-surface-variant">
          <span>Folio — Study Notes Browser &amp; Reader</span>
          <span>Strictly Read-Only • Docker &amp; Cloud Ready</span>
        </div>
      </footer>
    </div>
  );
}

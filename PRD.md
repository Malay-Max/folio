# Product Requirements Document (PRD): Folio

**Document Status:** Draft v1.1 (Refined for Study Notes Use Case)  
**Last Updated:** 2026-11-29  
**Product Working Title:** Folio  
**Scope:** Full-Stack Responsive GitHub-Backed Study Notes Browser & Reader with Granular Path-Based RBAC

---

## 1. Executive Summary

**Folio** is a full-stack, Docker- and cloud-ready web application designed specifically for **browsing and reading personal and selectively shared study notes** stored in GitHub (or other Git) repositories. It is **not** a software project portal, code review tool, or collaborative editing workspace—it is a dedicated, distraction-free study reader.

Folio pulls notes directly from one or more Git repositories, preserves the **exact subject and folder structure**, renders **rich academic and technical Markdown** (CommonMark, GFM, **Mermaid** diagrams/mindmaps, **LaTeX/KaTeX** math and chemistry equations, collapsible self-test callouts, syntax-highlighted snippets, frontmatter tags, and relative images/PDFs), provides a **mobile-first reading experience**, and enforces **granular user access control** down to individual folders and files per user or group.

The application is **strictly read-only**: all note writing and editing happens externally (e.g., Obsidian, VS Code, local editors pushed to GitHub), while Folio serves purely as a clean, fast, permission-aware study viewer.

---

## 2. Product Vision, Goals & Non-Goals

### 2.1 Problem Statement
Students, researchers, and lifelong learners increasingly keep structured study vaults (Markdown notes, formulas, diagrams, lecture images, and PDF handouts) in GitHub repositories, yet existing tools fall short for studying:
1. **GitHub Web UI Is Poor for Studying:** GitHub's built-in file viewer breaks vault relative links and Obsidian syntax (`[[wikilinks]]`, collapsible callouts), offers clunky math/diagram inspection on small screens, lacks a comfortable distraction-free reading layout, and makes hopping across nested subject folders tedious.
2. **All-or-Nothing Repository Access:** GitHub repositories only offer all-or-nothing access. A vault owner cannot read their entire study repository privately while sharing only `Biology/Cell-Cycle/**` or `Calculus/Formula-Sheet.md` with a classmate, study group, or tutor without exposing unrelated subjects or personal notes.
3. **Mobile Reading Friction:** Long KaTeX derivations, wide comparison tables, complex Mermaid mindmaps, and deeply nested subject directories routinely break horizontal layouts on smartphones and tablets.

### 2.2 Product Goals
- **Exact Study Hierarchy Fidelity:** Mirror the exact folder/subfolder structure and filenames from the Git repository (e.g., `Subject/Unit/Chapter/note.md`) without flattening or requiring manual index configuration.
- **Full Rich Study Markdown:** Render CommonMark + GFM, LaTeX/KaTeX equations (`aligned`, matrices, `mhchem` chemistry), Mermaid diagrams/mindmaps, collapsible callouts (for definitions, proofs, and active-recall Q&A), frontmatter metadata, and relative images/diagrams/PDF links safely.
- **Strictly Read-Only Viewer:** Zero in-app editing, zero repository mutations, and zero collaborative authoring workflows.
- **Granular Path-Based User Control (RBAC/ACL):** Let the owner (Admin) define `ALLOW` / `DENY` permissions at repository, folder (recursive or shallow), and file levels per user or group, with zero metadata leakage for restricted folders or notes.
- **Mobile-First Study Ergonomics:** Deliver comfortable reading across phones (`< 768px`), tablets (`768px–1279px`), and desktops (`>= 1280px`) with touch drawers, zoomable diagrams, and zero page-level horizontal overflow.

### 2.3 Explicit Non-Goals
- **No Editing or Git Writes:** No Markdown editor, note creation, web commits, pull requests, or file uploads/deletions from the web app.
- **No Collaboration Features:** No real-time multiplayer cursors, inline comment threads, shared annotations, or social feeds.
- **No Software Project / Code Review Tooling:** No PR diffs, issue trackers, CI status badges, or IDE-style code diff workflows.
- **No Mutable Study State in Repo:** No spaced-repetition (SRS) database or quiz-grading engine modifying note files (purely client-side visual toggles like expanding/collapsing callouts are permitted as reading aids).
- **No Arbitrary Code Execution:** Notes cannot execute live JavaScript, shell commands, or Jupyter notebooks in the browser or server.

---

## 3. Target Personas & Core User Journeys

### 3.1 Personas
| Persona | Description | Primary Needs |
| :--- | :--- | :--- |
| **Vault Owner / Admin (Primary User)** | Student, self-learner, or researcher maintaining study notes in GitHub. | Read across all subjects seamlessly on desktop and mobile; keep GitHub repo private and auto-synced; optionally invite study buddies, tutors, or classmates with strict folder/file-level boundaries. |
| **Scoped Study Peer / Reader** | Invited classmate, study group member, or tutor. | Sign in via email or OAuth; browse and read *only* the specific subjects, chapters, or files granted to them without seeing private folders, rough drafts, or unrelated subjects. |

### 3.2 Key User Journeys
1. **Owner Setup & GitHub Sync:** The owner deploys Folio via Docker, signs in as Super Admin, connects their private GitHub study repository (`study-notes`) using a fine-grained PAT or SSH deploy key, configures a GitHub webhook, and sees their exact `Mathematics/`, `Physics/`, `Computer-Science/`, and `Personal/` folder tree mirrored immediately.
2. **Granular Study Sharing:** The owner creates a `Physics-Study-Group`, invites two classmates via email, sets `ALLOW` on `Physics/Electromagnetism/**` and `DENY` on `Physics/Electromagnetism/my-mistake-log.md`, leaving `Personal/**` and `Mathematics/**` completely hidden. The owner verifies via the **Effective Permission Simulator** that classmates see only the permitted tree.
3. **Desktop Focused Study Session:** The owner opens `Computer-Science/Algorithms/Dynamic-Programming.md`, uses the right-hand Table of Contents to jump to recurrence derivations, inspects a large Mermaid state diagram in the fullscreen pan/zoom modal, and toggles `> [!question]- Solution` collapsible callouts to self-test recall.
4. **Mobile Study on the Go:** On a phone during a commute, a user taps the sticky top bar to open the slide-over folder drawer, navigates `Organic-Chemistry/03-Reactions/Alkenes.md`, scrolls smoothly within bounded KaTeX `\ce{...}` reaction blocks without breaking page width, and pinch-zooms an embedded reaction-mechanism diagram.

---

## 4. Functional Requirements

### 4.1 GitHub & Git Synchronization Engine (Read-Only)
| ID | Requirement | Priority |
| :--- | :--- | :--- |
| **FR-GIT-01** | **Single & Multi-Repo Support:** Admins can connect one primary GitHub study repository or multiple repositories (e.g., split by degree/subject), each mapped to a clean URL slug (`/r/{slug}/...`) and tracked branch (default: `main`). | P0 |
| **FR-GIT-02** | **GitHub / Git Authentication:** Support public HTTPS, private HTTPS via Fine-Grained Personal Access Token (PAT), and SSH Deploy Keys (`ED25519`/`RSA`). All credentials are encrypted at rest (`AES-256-GCM`). | P0 |
| **FR-GIT-03** | **Automatic & Manual Sync:** Support (a) manual "Sync Now" button for Admin, (b) GitHub/Git webhook endpoint (`X-Hub-Signature-256` / HMAC verified) so `git push` updates notes within seconds, and (c) configurable fallback polling intervals (e.g., 15m, 1h, disabled). | P0 |
| **FR-GIT-04** | **Incremental Diff Indexing:** On pull, inspect `git diff --name-status <prev_sha> <head_sha>` to re-parse and re-index only added, modified, renamed, or deleted study files instead of rebuilding the entire vault. | P0 |
| **FR-GIT-05** | **Atomic Snapshot Switching:** Database tree and search updates apply transactionally per commit so active readers never see partially synced folders or broken links. | P1 |
| **FR-GIT-06** | **Vault Hygiene & Ignore Rules:** Always exclude `.git/`. Support configurable ignore patterns per repo (defaulting to `.obsidian/**`, `.trash/**`, `.DS_Store`, `.github/**`) and strictly ignore symlinks pointing outside the repository root. | P0 |
| **FR-GIT-07** | **Last-Revised Provenance:** Optionally display a subtle "Last updated" timestamp from the note's latest Git commit (configurable toggle for privacy when sharing with other users). | P2 |

### 4.2 Exact Folder Structure & Browsing Model
| ID | Requirement | Priority |
| :--- | :--- | :--- |
| **FR-NAV-01** | **Exact Folder Hierarchy Mirroring:** Preserve the exact directory tree and filenames from the Git repository without reorganizing files or requiring custom sidebar config files. | P0 |
| **FR-NAV-02** | **Natural Study Ordering:** Display folders before files using numeric-aware natural sorting (e.g., `01-Limits.md`, `02-Derivatives.md`, `10-Integrals.md`) so numbered lectures and chapters appear in exact study sequence. Optionally allow frontmatter `title` as display label while preserving exact path breadcrumbs and URLs. | P0 |
| **FR-NAV-03** | **Canonical Bookmarkable URLs:** Every repository, folder, and note maps cleanly to deterministic URLs (`/r/{repoSlug}/tree/{folderPath}`, `/r/{repoSlug}/blob/{filePath}`) for easy browser bookmarking. | P0 |
| **FR-NAV-04** | **Breadcrumbs & Sequential Chapter Navigation:** Show clickable folder breadcrumbs at the top of each note and optional "Previous / Next Note" footer navigation within the current folder for sequential chapter reading. | P1 |
| **FR-NAV-05** | **Folder Overview Landing:** Selecting a folder displays `README.md` or `index.md` if present and permitted; otherwise renders a clean directory card list of accessible subfolders and notes inside that folder. | P0 |
| **FR-NAV-06** | **Relative Link, Asset & Wikilink Resolution:** Resolve relative Markdown links (`./part-2.md`, `../formulas/trig.md#identities`), URL-encoded spaces (`Lecture%2001.md`), and relative media embeds (`./assets/cell-diagram.png`) cleanly against the note's folder. Support optional per-repo toggle for Obsidian-style wikilinks (`[[Topic Name]]`, `![[diagram.png]]`). | P0 |
| **FR-NAV-07** | **Study Media & Attachment Viewing:** Render inline images (`.png`, `.jpg`, `.jpeg`, `.webp`, `.gif`, `.svg`) with tap-to-zoom lightbox; render authorized PDF handouts/slides via browser PDF viewer or direct ACL-gated download link; preview plain text/code study snippets (`.py`, `.cpp`, `.txt`, `.csv`) cleanly in read-only mode if included in the folder. | P1 |

### 4.3 Full Markdown, Mermaid, KaTeX & Study Rendering Engine
| ID | Requirement | Priority |
| :--- | :--- | :--- |
| **FR-RND-01** | **CommonMark + GFM:** Full support for headings (`h1`–`h6`), nested lists, blockquotes, horizontal rules, aligned tables, strikethrough, autolinks, footnotes (`[^1]`), and read-only task checklists (`- [x]`, `- [ ]`) for syllabus/topic tracking. | P0 |
| **FR-RND-02** | **LaTeX / KaTeX Math & Chemistry:** Server-side rendering via **KaTeX** (`rehype-katex`) supporting inline (`$...$`, `\(...\)`) and display block (`$$...$$`, `\[...\]`) math, multi-line environments (`aligned`, `gather`, `cases`, `pmatrix`, `bmatrix`), custom common macros, and `mhchem` (`\ce{...}`, `\pu{...}`) for chemistry equations and physical units. | P0 |
| **FR-RND-03** | **Mermaid Diagrams & Mindmaps:** Full support for fenced `mermaid` blocks including flowcharts, mindmaps, timelines, state diagrams, sequence diagrams, ER diagrams, class diagrams, pie charts, and quadrant charts, automatically themed to match Light/Dark/Sepia reader modes. | P0 |
| **FR-RND-04** | **Interactive Diagram Inspection:** Provide click/tap-to-expand fullscreen modal with pinch/scroll pan-and-zoom, plus "Copy Mermaid Source" and "Download SVG" actions. Display a non-fatal diagnostic card with raw source if a note contains invalid Mermaid syntax. | P1 |
| **FR-RND-05** | **Callouts, Definitions & Self-Test Toggles:** Support GitHub alerts (`> [!NOTE]`, `> [!TIP]`, `> [!IMPORTANT]`, `> [!WARNING]`, `> [!CAUTION]`) and Obsidian-style typed & collapsible callouts (`> [!definition]`, `> [!theorem]`, `> [!example]+ Worked Example`, `> [!question]- Show Answer`). Expanding/collapsing works smoothly on desktop & touch as a pure read-only active-recall aid. | P0 |
| **FR-RND-06** | **Code Highlighting (CS / Lab Notes):** Server-side syntax highlighting (`Shiki` / `rehype-pretty-code`) with language badge, line highlight support, dual light/dark themes, and one-tap Copy button. | P0 |
| **FR-RND-07** | **Frontmatter Study Metadata:** Parse YAML/TOML frontmatter cleanly (never rendered as raw `---` text) and optionally render a compact metadata strip (`subject`, `tags`, `exam`, `date`) at the top of the note. | P0 |
| **FR-RND-08** | **Heading Table of Contents (TOC):** Auto-generate `h1`–`h4` outline with anchor links (`#slug`) and active-heading scrollspy. | P0 |
| **FR-RND-09** | **Strict HTML Sanitization:** Sanitize rendered HTML (`rehype-sanitize`) after AST transforms—stripping `<script>`, `<iframe>`, `<object>`, inline `on*` handlers, and `javascript:` URLs while preserving KaTeX MathML/HTML classes and Mermaid containers safely. | P0 |

### 4.4 Granular User Control & Path-Based RBAC / ACL System
Although the repository holds personal study notes, multi-user access is governed by strict, zero-leakage path-level permissions controlled entirely by the owner (`SUPER_ADMIN`).

#### 4.4.1 Role & Principal Hierarchy
1. **Account Roles:**
   - `SUPER_ADMIN` (Vault Owner): Full control over GitHub repo connections, sync settings, users, groups, folder/file ACL rules, and audit logs. Sees everything in every connected repository.
   - `MEMBER` (Invited Reader / Study Peer): Authenticated user with **Zero-Trust Default Deny** — sees zero repositories, folders, or notes until explicitly granted via ACL rules.
   - *(Optional)* `REPO_ADMIN`: Delegated manager for a specific repository if co-hosting multiple course repositories.
2. **ACL Principals:**
   - **Specific User** (`user:<userId>`)
   - **User Group** (`group:<groupId>`) — e.g., `Exam-Prep-Group`, `Tutors`, `CS-Classmates`
   - **All Authenticated Users** (`role:AUTHENTICATED`)
   - **Public / Anonymous** (`role:PUBLIC`) — **disabled globally by default**; can only be explicitly enabled by `SUPER_ADMIN` for chosen paths if desired.

#### 4.4.2 ACL Rule Model & Specificity
Each `access_rules` entry specifies:
- `repository_id`: Target Git repository
- `principal_type` & `principal_id`: User, Group, Authenticated, or Public
- `scope_type`:
  - `REPO`: Entire repository (`*`)
  - `FOLDER`: Folder subtree (`Physics/Optics/**`) or immediate folder only (`Physics/Optics/*`)
  - `FILE`: Individual note or attachment (`Physics/Optics/cheat-sheet.md` or `diagrams/lens.png`)
- `path_pattern`: Canonical POSIX relative path
- `effect`: `ALLOW` or `DENY`
- `permission`: `READ` (browse & view) or `EXPORT` (optional raw `.md`/PDF download control)

#### 4.4.3 Deterministic Rule Evaluation Algorithm
When evaluating whether user $U$ (with group memberships $G$) can access `targetPath` in `repo`:
1. **Owner Bypass:** If `U.system_role == SUPER_ADMIN`, return `ALLOW`.
2. **Collect Matching Rules:** Gather all rules for `(repo, targetPath)` matching `U`, any group in `G`, `AUTHENTICATED`, or `PUBLIC`.
3. **Default Deny:** If no rules match, return `DENY`.
4. **Rank by Path Specificity:** Exact `FILE` > deepest matching `FOLDER` prefix > shallow `FOLDER` > `REPO`.
5. **Highest Path Tier Wins:** Keep only rules belonging to the single highest path-specificity tier.
6. **Principal Specificity & Deny Tiebreak:** Evaluate User-direct rules before Group rules before Authenticated/Public rules within that tier; at equal path specificity and principal tier, **`DENY` always overrides `ALLOW`**.

*Study Use-Case Examples:*
- Group `Classmates` has `ALLOW` on `Chemistry/**`, and User Alex (in `Classmates`) has `DENY` on `Chemistry/my-rough-notes.md` -> Exact file `DENY` hides `my-rough-notes.md` while allowing the rest of `Chemistry/`.
- Group `Study-Partners` has `DENY` on `Private-Archive/**`, and User Maya has `ALLOW` on `Private-Archive/summary-formulas.md` -> Exact file `ALLOW` grants Maya access strictly to `summary-formulas.md` without exposing any other file in `Private-Archive/`.

#### 4.4.4 Tree Pruning & Zero Metadata Leakage
| ID | Requirement | Priority |
| :--- | :--- | :--- |
| **FR-ACL-01** | **Silent Tree Pruning:** If a user is only permitted to read `Math/Linear-Algebra/eigenvalues.md`, their sidebar displays `Math/` -> `Linear-Algebra/` -> `eigenvalues.md`, while all sibling folders (`Calculus/`, `Statistics/`) and restricted sibling files are completely omitted. Empty folders with zero permitted descendants are automatically pruned. | P0 |
| **FR-ACL-02** | **Uniform Enforcement Across All Endpoints:** Enforce identical ACL checks across Folder Tree API, Note Render API, Raw Asset/Image/PDF API (including relative embeds `![](../private/img.png)`), and Search API. | P0 |
| **FR-ACL-03** | **Anti-Enumeration (`404`):** Direct URL visits or API queries for unauthorized folders, notes, or assets return `404 Not Found` so users cannot probe whether restricted files exist. | P0 |
| **FR-ACL-04** | **Admin ACL Picker & "View As User" Simulator:** Let the Admin click any repo/folder/file in the tree to add/edit user or group rules, and run an **Effective Permission Simulator** to preview the exact pruned folder tree a specific user sees and inspect which rule granted or denied a path. | P1 |
| **FR-ACL-05** | **Admin Audit Trail:** Log ACL rule edits, user invites, role changes, and Git sync errors. | P1 |

### 4.5 Authentication & User Management
| ID | Requirement | Priority |
| :--- | :--- | :--- |
| **FR-AUTH-01** | **Authentication Providers:** Email + Password (`Argon2id`) and OAuth 2.0 / OIDC SSO (GitHub, Google, generic OIDC). | P0 |
| **FR-AUTH-02** | **Invite-Only Default:** Registration defaults to **Invite-Only** (owner generates expiring invite links for specific peers), with optional SSO allowlist or disabled public signup. | P0 |
| **FR-AUTH-03** | **Instant Session Revocation:** Server-backed HTTP-only session cookies so suspending a user or changing an ACL rule takes effect immediately (cache TTL <= 30s). | P0 |

### 4.6 ACL-Scoped Search & Quick Navigation
| ID | Requirement | Priority |
| :--- | :--- | :--- |
| **FR-SRCH-01** | **Study Search (`Cmd/Ctrl + K`):** Full-text search across note titles, folder paths, headings, frontmatter tags, and plain-text body content (including inside formulas/code headings). | P0 |
| **FR-SRCH-02** | **Strict ACL Isolation:** Search results, text snippets, and hit counts MUST exclude all notes the signed-in user is unauthorized to view. | P0 |
| **FR-SRCH-03** | **Fuzzy File Jump:** Instant fuzzy path matching (e.g., typing `bio mito` jumps directly to `Biology/Cell/mitochondria.md` if permitted). | P1 |

### 4.7 Reader Study Preferences (Client/Account UI Only)
| ID | Requirement | Priority |
| :--- | :--- | :--- |
| **FR-UX-01** | **Comfortable Reading Themes & Typography:** Per-user persisted settings: Theme (`Light`, `Dark`, `Warm Sepia`, `System`), Font family (`Sans`, `Serif`, `Mono`), Font size (`S`, `M`, `L`), Line width (`Focused 70ch`, `Wide 92ch`, `Full`), and Frontmatter bar toggle. | P1 |
| **FR-UX-02** | **Active-Recall Reading Helpers:** One-tap toolbar action to "Collapse All / Expand All" collapsible callouts on the current page (pure UI state, no file edits). | P1 |
| **FR-UX-03** | **Personal Study Bookmarks:** Users can bookmark/pin frequently studied notes inside their account (automatically hidden if access is later revoked). | P2 |

---

## 5. Responsive Design & Mobile Study Experience

### 5.1 Breakpoint Layout Matrix
| Viewport Tier | Width Range | Layout Structure | Navigation & Controls |
| :--- | :--- | :--- | :--- |
| **Mobile** | `< 768px` | Single-column reader (`100%` width, `16px` horizontal padding). | Sticky compact top bar (`48px–56px`) with Folder Drawer toggle, Subject/Note breadcrumb pill, Search trigger, TOC bottom-sheet trigger, and User/Theme menu. Folder tree opens as a slide-over drawer (`85vw`, max `320px`) with swipe/backdrop dismiss. |
| **Tablet** | `768px–1279px` | Collapsible overlay/pinned sidebar + centered reading pane (`max-w-[72ch]`). | Top bar includes quick sidebar pin toggle and dropdown Table of Contents popover. |
| **Desktop** | `>= 1280px` | 3-pane workspace: Resizable Left Folder Tree (`260px–380px`) + Centered Reading Pane (`max-w-[76ch]`) + Right Sticky TOC Rail (`240px`). | Keyboard shortcuts (`Cmd/Ctrl+K` search, `[` toggle sidebar, `]` toggle TOC, `Alt+Left/Right` previous/next note). |

### 5.2 Mobile Rendering Safeguards
1. **Touch-Friendly Targets:** All folder expand/collapse chevrons, note items, callout toggles, and modal controls have a minimum `44x44` CSS pixel hit target.
2. **Zero Horizontal Page Scroll (`overflow-x: clip` on outer shell):**
   - **KaTeX Display Equations:** `.katex-display` enforces `max-width: 100%; overflow-x: auto; overflow-y: hidden;` so wide integrals, matrices, and chemical equations scroll smoothly inside their box without breaking mobile layout.
   - **Markdown Tables:** Wrapped in `<div class="table-scroll">` (`overflow-x: auto`) with subtle edge shadows showing scroll direction.
   - **Code Blocks:** Internal horizontal scrolling with a sticky top-right Copy button.
   - **Mermaid Diagrams:** Scale responsively (`max-width: 100%; height: auto`) with an explicit **"Expand / Pan & Zoom"** button launching a fullscreen pinch-to-zoom & drag viewer for complex mindmaps and flowcharts.
3. **Lazy Diagram Hydration:** Notes containing numerous Mermaid diagrams hydrate incrementally via `IntersectionObserver` to keep mobile scrolling smooth.

---

## 6. Recommended Full-Stack Technical Architecture

A streamlined **TypeScript full-stack architecture** powered by **Next.js**, **PostgreSQL**, and a **local/volume Git checkout** gives fast server-rendered KaTeX/Markdown delivery, clean Docker self-hosting, and effortless cloud deployment.

### 6.1 Technology Stack
| Layer | Recommended Choice | Why It Fits |
| :--- | :--- | :--- |
| **Frontend & BFF** | **Next.js (App Router, TypeScript)** + **React 19** + **Tailwind CSS** + **Radix UI / shadcn/ui** | Server Components render Markdown/KaTeX/Shiki HTML on the server for instant mobile loads; single TypeScript codebase across reader UI, Admin ACL panel, and API routes. |
| **Markdown Pipeline** | **`unified` (`remark-parse`, `remark-gfm`, `remark-math`, `remark-frontmatter`, `remark-wiki-link`) + (`rehype-katex`, `rehype-pretty-code` / `shiki`, `rehype-slug`, `rehype-sanitize`)** | Full CommonMark/GFM/KaTeX/`mhchem`/Shiki support with strict AST-level XSS sanitization and zero client-side KaTeX parser weight. |
| **Diagram Engine** | **Mermaid.js (Client-hydrated SVG)** + Pan/Zoom viewport | Supports mindmaps, flowcharts, timelines, and state diagrams with instant theme sync (Light/Dark/Sepia) without running headless Chromium on the server. |
| **Database & Search** | **PostgreSQL 16** + **Drizzle ORM** (`tsvector` + `pg_trgm`) | Stores Users, Groups, ACLs, indexed Git tree paths, frontmatter JSONB, and full-text + fuzzy search indexes without needing a separate search cluster. |
| **Sync Worker & Queue** | **Node.js TypeScript Worker** + **`pg-boss`** | Executes `git clone`/`fetch`/`diff` and incremental indexing inside PostgreSQL—keeping self-hosting down to **App + Worker + Postgres** (no mandatory Redis). |
| **Git Engine** | **Native `git` CLI via safe `execFile` wrapper (`simple-git`)** | Fast shallow/incremental pulls, native PAT & SSH deploy key support, and accurate `git diff --name-status` incremental updates. |
| **Authentication** | **Better Auth** or **Auth.js (NextAuth v5)** + `Argon2id` | Clean support for Email/Password + GitHub/Google/OIDC login with revocable server-side sessions. |
| **Deployment** | **Docker + Docker Compose** | Deploys in minutes on a personal VPS, Raspberry Pi/homelab, Coolify, Railway, Fly.io, or cloud container services. |

### 6.2 System Architecture Diagram

```mermaid
flowchart TB
    subgraph Client["Reader Devices (Phone / Tablet / Desktop)"]
        UI["Next.js App (Responsive Reader + Subject Drawer + Admin ACL UI)"]
        MermaidJS["Mermaid Client Hydrator + Pinch/Pan Zoom"]
    end

    subgraph AppTier["Application Tier (Dockerized Web + Worker)"]
        Web["Next.js Web & API Server"]
        Auth["Auth & Session Guard"]
        ACL["ACL Policy Engine (Path Specificity + Tree Pruner)"]
        MD["Unified Pipeline (GFM + KaTeX/mhchem + Shiki + Sanitize)"]
        Worker["GitHub Sync & Indexer Worker (pg-boss)"]
    end

    subgraph DataTier["Persistence Tier"]
        PG[("PostgreSQL 16\nUsers, Groups, ACLs,\nFolder Tree, Search tsvector")]
        GitVol[("Persistent Git Volume\n(/var/data/repos/{repoId})")]
    end

    GitHub["GitHub Study Notes Repo(s)\n(Authoring happens externally)"]

    UI <-->|"HTTPS (SSR + REST API)"| Web
    UI --> MermaidJS
    Web --> Auth
    Web --> ACL
    Web --> MD
    ACL <--> PG
    MD -->|"Read .md & stream images/PDFs"| GitVol
    GitHub -->|"Push Webhook"| Web
    Web -->|"Enqueue Sync Job"| PG
    Worker <-->|"Dequeue Jobs & Incremental Tree Upsert"| PG
    Worker <-->|"Read-only git fetch / diff (PAT or SSH)"| GitHub
    Worker -->|"Atomic Checkout Update"| GitVol
```

### 6.3 Core Data Model (ERD)

```mermaid
erDiagram
    USERS ||--o{ GROUP_MEMBERS : belongs_to
    GROUPS ||--o{ GROUP_MEMBERS : contains
    USERS ||--o{ SESSIONS : owns
    USERS ||--o{ ACCESS_RULES : targeted_by
    GROUPS ||--o{ ACCESS_RULES : targeted_by
    REPOSITORIES ||--o{ ACCESS_RULES : scoped_to
    REPOSITORIES ||--o{ REPO_NODES : indexes
    REPOSITORIES ||--o{ SYNC_JOBS : tracks
    USERS ||--o{ AUDIT_LOGS : triggers

    USERS {
        uuid id PK
        string email UK
        string name
        string password_hash
        enum system_role "SUPER_ADMIN | MEMBER"
        enum status "ACTIVE | INVITED | SUSPENDED"
        jsonb preferences
        timestamp created_at
    }

    GROUPS {
        uuid id PK
        string name UK
        string description
        timestamp created_at
    }

    GROUP_MEMBERS {
        uuid group_id FK
        uuid user_id FK
    }

    REPOSITORIES {
        uuid id PK
        string slug UK
        string name
        string remote_url
        string branch
        enum auth_type "NONE | HTTPS_PAT | SSH_KEY"
        text encrypted_credentials
        text webhook_secret_encrypted
        int poll_interval_minutes
        string last_commit_sha
        enum sync_status "IDLE | SYNCING | ERROR"
        jsonb ignore_globs
        timestamp last_synced_at
    }

    REPO_NODES {
        uuid id PK
        uuid repository_id FK
        string path "Canonical POSIX path"
        string parent_path
        string name
        enum node_type "DIR | FILE"
        string extension
        string content_sha
        jsonb frontmatter
        tsvector search_vector
        timestamp last_commit_at
    }

    ACCESS_RULES {
        uuid id PK
        uuid repository_id FK
        enum principal_type "USER | GROUP | AUTHENTICATED | PUBLIC"
        uuid principal_id "Nullable for AUTHENTICATED/PUBLIC"
        enum scope_type "REPO | FOLDER | FILE"
        string path_pattern
        boolean recursive
        enum effect "ALLOW | DENY"
        enum permission "READ | EXPORT"
        timestamp created_at
    }

    SYNC_JOBS {
        uuid id PK
        uuid repository_id FK
        enum trigger "MANUAL | WEBHOOK | POLL"
        enum status "PENDING | RUNNING | SUCCEEDED | FAILED"
        string from_sha
        string to_sha
        text error_message
        timestamp started_at
        timestamp finished_at
    }

    AUDIT_LOGS {
        uuid id PK
        uuid actor_user_id FK
        string action
        string target_type
        string target_id
        jsonb metadata
        string ip_address
        timestamp created_at
    }
```

### 6.4 Key API Surface
- **Auth & Preferences:** `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/oauth/{provider}`, `PATCH /api/me/preferences`
- **Read-Only Study Endpoints (ACL-Enforced):**
  - `GET /api/repos` — List repositories where the user has at least one permitted folder or note.
  - `GET /api/repos/:slug/tree` — Return the exact, ACL-pruned folder hierarchy (with lazy subtree loading `?parent=...` for large vaults `> 5,000` nodes).
  - `GET /api/repos/:slug/note?path=...` — Return sanitized rendered HTML, TOC headings, frontmatter tags, breadcrumbs, and prev/next folder siblings.
  - `GET /api/repos/:slug/raw?path=...` — Stream images, SVGs, or PDF handouts after verifying path containment AND ACL permission on that exact file path.
  - `GET /api/search?q=...&repo=...` — Return ACL-filtered search hits and snippets.
- **Admin Endpoints (`SUPER_ADMIN`):**
  - `POST/PATCH/DELETE /api/admin/repos` — Add/manage GitHub study repositories and encrypted credentials.
  - `POST /api/admin/repos/:id/sync` — Trigger manual sync; `POST /api/webhooks/git/:repoId` — Signature-verified GitHub push webhook.
  - `GET/POST/DELETE /api/admin/acls` — Manage Repo/Folder/File allow/deny rules.
  - `GET /api/admin/acls/simulate?userId=...&repoId=...&path=...` — Effective permission inspector & pruned tree preview.
  - `GET/POST/PATCH /api/admin/users`, `/api/admin/groups`, `/api/admin/audit-logs`.

---

## 7. Security, Performance & Accessibility Requirements

### 7.1 Security Safeguards
- **XSS Prevention:** Strict `rehype-sanitize` allowlist after AST transforms; sanitize inline `.svg` diagrams or serve with `Content-Security-Policy: sandbox` and `X-Content-Type-Options: nosniff`; enforce strict app-wide CSP headers.
- **Path Traversal & Symlink Containment:** Normalize POSIX paths, verify `fs.realpathSync` stays inside the repository directory, and ignore symlinks pointing outside the repo root.
- **Zero Asset & Search Leakage:** Relative embeds (`![diagram](../private/chart.png)`) route through `/api/repos/:slug/raw`, enforcing the same path-level ACL check on the image/PDF file itself. Search filters out restricted notes before computing counts or snippets.
- **Safe Git Invocation & Encrypted Secrets:** Pass Git CLI arguments via `execFile` array args (never `sh -c`), set `core.hooksPath=/dev/null`, and encrypt GitHub PATs / SSH keys at rest using `AES-256-GCM` (`APP_ENCRYPTION_KEY`).
- **Strictly Read-Only Guarantee:** No API endpoint accepts note content writes, file uploads into the Git checkout, or `git commit`/`git push` operations.

### 7.2 Performance Targets
- **Note Render Time:** `< 150ms` p95 server render/cache hit for standard notes (`<= 100 KB`), optionally cached by `(repository_id, content_sha)`.
- **Folder Tree Response:** `< 100ms` p95 up to `5,000` files; lazy subtree mode above `5,000` files.
- **Webhook Sync Latency:** `< 5s` from GitHub push webhook to updated index for typical note commits (`<= 50` changed files).
- **Mobile Bundle Budget:** `< 200 KB` gzipped initial JS on reading routes; `mermaid` and pan/zoom modules dynamically imported only when a note contains Mermaid blocks.

### 7.3 Accessibility
- **WCAG 2.1 AA:** Keyboard-accessible folder tree (`aria-tree` / `aria-expanded`), skip-to-content navigation, accessible contrast across Light, Dark, and Warm Sepia study themes, preserved image `alt` descriptions, and KaTeX MathML accessibility output.

---

## 8. Deployment & Self-Hosting Model

### 8.1 Docker & Cloud Topology
- **Single-Host Self-Hosting (`docker-compose.yml`):**
  - `web`: Next.js Web & API server behind TLS reverse proxy (Caddy / Nginx / Traefik)
  - `worker`: Git Sync & Indexing Worker (shares `/var/data/repos` persistent volume with `web`)
  - `postgres`: PostgreSQL 16 (shares persistent database volume)
- **Cloud Scaling:** Stateless `web` replicas can share a ReadWriteMany volume (EFS/NFS) or pull rendered caches/assets from S3-compatible storage (`S3_ENDPOINT`), while `pg-boss` coordinates serialized Git pulls per repo.

### 8.2 Core Environment Variables
- `DATABASE_URL` — PostgreSQL connection string
- `APP_BASE_URL` — Public origin URL for OAuth callbacks and GitHub webhooks
- `AUTH_SECRET` — Session signing secret
- `APP_ENCRYPTION_KEY` — 32-byte encryption key for Git PATs/SSH keys
- `GIT_STORAGE_DIR` — Local/mounted path for Git checkouts
- `OAUTH_GITHUB_ID` / `OAUTH_GITHUB_SECRET` / `OIDC_*` — Optional SSO login
- `ADMIN_BOOTSTRAP_EMAIL` / `ADMIN_BOOTSTRAP_PASSWORD` — Initial owner setup

---

## 9. Phased Delivery Roadmap

### Phase 1: MVP (Core Study Reader, GitHub Sync & Granular ACLs)
- Docker Compose deployment (Next.js + Sync Worker + PostgreSQL).
- Owner Admin setup + Invite-only Email/Password & OAuth/OIDC login + User Groups.
- GitHub repository connection (PAT + SSH deploy key), Manual Sync, GitHub Webhooks, and incremental `git diff` indexing.
- Exact folder structure explorer with silent ACL pruning (Repo/Folder/File `ALLOW`/`DENY`).
- Full read-only Markdown pipeline: GFM, YAML frontmatter, callouts (including collapsible self-test callouts), Shiki highlighting, KaTeX + `mhchem`, Mermaid diagrams, relative links, and ACL-gated images/PDFs.
- Mobile-first responsive layout (slide-over subject drawer, sticky compact header, bounded horizontal scroll for KaTeX/tables).
- ACL-filtered full-text search.

### Phase 2: Study Polish, Permission Simulator & Scale (v1.1)
- Interactive Mermaid fullscreen pinch/pan-zoom modal + SVG download.
- Admin **Effective Permission Simulator** ("View tree as User X" + rule explanation).
- Warm Sepia theme, typography controls, "Expand/Collapse All Callouts" button, mobile TOC bottom-sheet, and `Cmd+K` fuzzy quick-switcher.
- Scheduled background sync polling + Sync history logs + Audit log viewer.
- Rendered-HTML caching keyed by `content_sha` + lazy tree loading for vaults `> 5,000` nodes.

### Phase 3: Advanced Study Discovery (v2.0)
- Optional Obsidian-style Wikilink & "Referenced By" backlinks panel (strictly ACL-filtered).
- Personal read-only Bookmarks / Favorites list.
- Expiring or passcode-protected read-only share links for sharing a single study guide temporarily without creating a full account.
- Read-only note revision history viewer (read-only Git commit log/snapshots for tracking how a study note evolved).

---

## 10. Acceptance Criteria & Verification Matrix

| Area | Verification Test / Acceptance Criterion |
| :--- | :--- |
| **Exact Study Hierarchy** | Syncing a study repo with 4+ nested subject/chapter folders, numbered prefixes (`01-`, `02-`, `10-`), spaces in filenames, and attached `.png`/`.svg`/`.pdf` files reproduces the exact folder tree and resolves `./` and `../` links accurately. |
| **Strictly Read-Only** | No UI controls or API endpoints exist to edit, create, delete, or commit notes; all repository changes originate exclusively from external Git pushes. |
| **Rich Study Rendering** | A benchmark study note containing GFM tables, syllabus checklists, collapsible `> [!question]-` callouts, `aligned` KaTeX derivations, `mhchem` formulas (`\ce{H2SO4}`), Mermaid mindmaps & flowcharts, and syntax-highlighted snippets renders cleanly with zero XSS execution on embedded HTML injection tests. |
| **Granular Folder/File RBAC** | User A granted `ALLOW Physics/**` and `DENY Physics/my-mistake-log.md` sees `Physics/` notes except `my-mistake-log.md`; restricted folders like `Personal/**` return `404` on direct URL, raw asset, and search requests and never appear in API payloads or DOM. |
| **Relative Asset ACL** | If User A can read `Physics/summary.md` containing `![](../Personal/diagram.png)`, requesting `/api/repos/:slug/raw?path=Personal/diagram.png` returns `404` when `Personal/**` is denied. |
| **Mobile Responsiveness** | At `375x812` and `390x844`, `document.documentElement.scrollWidth <= window.innerWidth` holds even on pages with wide matrices/KaTeX equations, 10-column comparison tables, and large Mermaid mindmaps; touch targets measure `>= 44px`. |
| **GitHub Auto-Sync** | Pushing an added, renamed, or deleted note to GitHub triggers webhook sync and updates the visible study tree and search index within 5 seconds. |

---

## 11. Open Questions Before Implementation Kickoff
1. **Obsidian Wikilinks (`[[Note]]`):** Are your study notes written with Obsidian-style `[[wikilinks]]` and `![[image.png]]`, and should wikilink resolution be enabled by default?
2. **PDF & Attachment Handling:** For PDFs stored inside your study folders (e.g., lecture slides or worksheets), would you prefer inline embedded PDF viewing on desktop/mobile or direct preview/download cards?
3. **Non-Markdown Files:** Should non-Markdown files (like `.py`, `.ipynb`, `.txt`, `.csv`) in your study folders be visible and previewable in the tree, or hidden unless explicitly enabled?
4. **Account Scope:** Will other people actually log in to view shared folders, or will you mostly be the sole user with occasional private/shared links? *(Current spec supports full multi-user RBAC + invite-only accounts ready from Phase 1.)*

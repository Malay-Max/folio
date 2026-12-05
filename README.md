# Folio

A strictly read-only, responsive Markdown study notes browser & reader with exact folder hierarchy mirroring, full KaTeX & Mermaid support, and granular path-based access control (RBAC).

## Features
- **Exact Study Hierarchy:** Preserves your repository's exact folder/subfolder structure with natural numeric sorting (`01-`, `02-`, `10-`).
- **Rich Academic Markdown:** CommonMark, GFM tables, YAML frontmatter pills, Shiki syntax highlighting, server-rendered KaTeX + `mhchem` chemistry notation, collapsible active-recall self-test callouts (`> [!question]-`), and interactive pan-and-zoom Mermaid diagrams.
- **Granular Path-Based RBAC:** Repo, folder (`/**` or `/*`), and exact file `ALLOW`/`DENY` rules per user or study group, silent tree pruning, ACL-gated media/search, and an Admin Effective Permission Simulator.
- **Mobile-First Responsive UI:** Slide-over folder drawer, compact bottom TOC & reading controls bar, bounded horizontal scroll for wide formulas and tables, and Light / Dark / Warm Sepia themes.

## Docker Deployment (with Nginx Proxy Manager on `npm-network`)

1. Ensure the external Docker network `npm-network` exists (created by your Nginx Proxy Manager stack):
   ```bash
   docker network inspect npm-network >/dev/null 2>&1 || docker network create npm-network
   ```

2. Create `.env` from `.env.example` and generate strong secrets:
   ```bash
   cp .env.example .env
   # Generate random 64-char hex keys for AUTH_SECRET and APP_ENCRYPTION_KEY:
   openssl rand -hex 32
   openssl rand -hex 32
   ```
   Edit `.env` and fill in `APP_BASE_URL`, `POSTGRES_PASSWORD`, `AUTH_SECRET`, `APP_ENCRYPTION_KEY`, `ADMIN_BOOTSTRAP_EMAIL`, and `ADMIN_BOOTSTRAP_PASSWORD`.

3. Build and start the stack:
   ```bash
   docker compose up -d --build
   ```

4. Configure **Nginx Proxy Manager**:
   - **Scheme:** `http`
   - **Forward Hostname / IP:** `folio`
   - **Forward Port:** `3000`
   - Enable **Block Common Exploits** and **Websockets Support**, then attach your SSL certificate under the **SSL** tab.

## Local Development
```bash
npm install
npm run dev
```
Without `DATABASE_URL`, Folio automatically stores data in local SQLite (`./data/folio.db`) and seeds a sample study vault when `NODE_ENV !== "production"`.

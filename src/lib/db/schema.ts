export const SCHEMA_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    email TEXT UNIQUE NOT NULL,
    name TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    system_role TEXT NOT NULL DEFAULT 'MEMBER',
    status TEXT NOT NULL DEFAULT 'ACTIVE',
    preferences TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS groups (
    id TEXT PRIMARY KEY,
    name TEXT UNIQUE NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS group_members (
    group_id TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    PRIMARY KEY (group_id, user_id)
  )`,
  `CREATE TABLE IF NOT EXISTS sessions (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at TEXT NOT NULL,
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS invites (
    id TEXT PRIMARY KEY,
    token_hash TEXT UNIQUE NOT NULL,
    email TEXT NOT NULL,
    system_role TEXT NOT NULL DEFAULT 'MEMBER',
    group_ids TEXT NOT NULL DEFAULT '[]',
    expires_at TEXT NOT NULL,
    used_at TEXT,
    created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS repositories (
    id TEXT PRIMARY KEY,
    slug TEXT UNIQUE NOT NULL,
    name TEXT NOT NULL,
    remote_url TEXT NOT NULL,
    branch TEXT NOT NULL DEFAULT 'main',
    auth_type TEXT NOT NULL DEFAULT 'NONE',
    encrypted_credentials TEXT,
    webhook_secret_encrypted TEXT,
    poll_interval_minutes INTEGER NOT NULL DEFAULT 0,
    last_commit_sha TEXT,
    last_commit_at TEXT,
    sync_status TEXT NOT NULL DEFAULT 'IDLE',
    last_error TEXT,
    ignore_globs TEXT NOT NULL DEFAULT '[]',
    enable_wikilinks INTEGER NOT NULL DEFAULT 1,
    show_commit_author INTEGER NOT NULL DEFAULT 0,
    last_synced_at TEXT,
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS repo_nodes (
    id TEXT PRIMARY KEY,
    repository_id TEXT NOT NULL REFERENCES repositories(id) ON DELETE CASCADE,
    path TEXT NOT NULL,
    parent_path TEXT NOT NULL,
    name TEXT NOT NULL,
    node_type TEXT NOT NULL,
    extension TEXT NOT NULL DEFAULT '',
    content_sha TEXT NOT NULL DEFAULT '',
    title TEXT,
    frontmatter TEXT NOT NULL DEFAULT '{}',
    plain_text TEXT NOT NULL DEFAULT '',
    headings_json TEXT NOT NULL DEFAULT '[]',
    word_count INTEGER NOT NULL DEFAULT 0,
    reading_minutes INTEGER NOT NULL DEFAULT 0,
    equation_count INTEGER NOT NULL DEFAULT 0,
    diagram_count INTEGER NOT NULL DEFAULT 0,
    last_commit_at TEXT,
    last_commit_author TEXT,
    UNIQUE (repository_id, path)
  )`,
  `CREATE INDEX IF NOT EXISTS idx_repo_nodes_repo_parent ON repo_nodes (repository_id, parent_path)`,
  `CREATE TABLE IF NOT EXISTS access_rules (
    id TEXT PRIMARY KEY,
    repository_id TEXT NOT NULL REFERENCES repositories(id) ON DELETE CASCADE,
    principal_type TEXT NOT NULL,
    principal_id TEXT,
    scope_type TEXT NOT NULL,
    path_pattern TEXT NOT NULL,
    recursive INTEGER NOT NULL DEFAULT 1,
    effect TEXT NOT NULL,
    permission TEXT NOT NULL DEFAULT 'READ',
    created_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_access_rules_repo ON access_rules (repository_id)`,
  `CREATE TABLE IF NOT EXISTS sync_jobs (
    id TEXT PRIMARY KEY,
    repository_id TEXT NOT NULL REFERENCES repositories(id) ON DELETE CASCADE,
    trigger_type TEXT NOT NULL,
    status TEXT NOT NULL,
    from_sha TEXT,
    to_sha TEXT,
    files_changed INTEGER NOT NULL DEFAULT 0,
    error_message TEXT,
    started_at TEXT NOT NULL,
    finished_at TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS bookmarks (
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    repository_id TEXT NOT NULL REFERENCES repositories(id) ON DELETE CASCADE,
    path TEXT NOT NULL,
    created_at TEXT NOT NULL,
    PRIMARY KEY (user_id, repository_id, path)
  )`,
  `CREATE TABLE IF NOT EXISTS reading_history (
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    repository_id TEXT NOT NULL REFERENCES repositories(id) ON DELETE CASCADE,
    path TEXT NOT NULL,
    last_opened_at TEXT NOT NULL,
    PRIMARY KEY (user_id, repository_id, path)
  )`,
  `CREATE TABLE IF NOT EXISTS audit_logs (
    id TEXT PRIMARY KEY,
    actor_user_id TEXT,
    action TEXT NOT NULL,
    target_type TEXT NOT NULL,
    target_id TEXT NOT NULL,
    metadata TEXT NOT NULL DEFAULT '{}',
    ip_address TEXT,
    created_at TEXT NOT NULL
  )`,
];

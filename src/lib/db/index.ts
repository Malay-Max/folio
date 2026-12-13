import fs from "node:fs";
import path from "node:path";
import { SCHEMA_STATEMENTS } from "./schema";

export type DbDialect = "sqlite" | "postgres";

export interface DbClient {
  dialect: DbDialect;
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]>;
  get<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T | null>;
  run(sql: string, params?: unknown[]): Promise<void>;
  transaction<T>(fn: (tx: DbClient) => Promise<T>): Promise<T>;
}

function expandDollarParamsForSqlite(
  sql: string,
  params: unknown[]
): { sql: string; params: unknown[] } {
  const ordered: unknown[] = [];
  const converted = sql.replace(/\$(\d+)/g, (_, numStr: string) => {
    const idx = Number(numStr) - 1;
    ordered.push(params[idx] ?? null);
    return "?";
  });
  return { sql: converted, params: ordered };
}

class SqliteAdapter implements DbClient {
  dialect: DbDialect = "sqlite";
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private db: any;

  constructor(filePath: string) {
    // Dynamic require avoids bundler static analysis of node:sqlite
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const sqlite = require("node:sqlite");
    if (filePath !== ":memory:") {
      const dir = path.dirname(filePath);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
    }
    this.db = new sqlite.DatabaseSync(filePath);
    this.db.exec("PRAGMA journal_mode = WAL;");
    this.db.exec("PRAGMA foreign_keys = ON;");
    for (const stmt of SCHEMA_STATEMENTS) {
      this.db.exec(stmt);
    }
    const userCols = this.db.prepare("PRAGMA table_info(users)").all() as Array<{ name: string }>;
    const colNames = new Set(userCols.map((c) => c.name));
    if (!colNames.has("study_sync_enabled")) {
      this.db.exec("ALTER TABLE users ADD COLUMN study_sync_enabled INTEGER NOT NULL DEFAULT 0;");
    }
    if (!colNames.has("study_sync_token")) {
      this.db.exec("ALTER TABLE users ADD COLUMN study_sync_token TEXT;");
    }
    this.db.exec("CREATE UNIQUE INDEX IF NOT EXISTS idx_users_study_sync_token ON users (study_sync_token);");

    const addColumnIfMissing = (table: string, col: string, def: string) => {
      const cols = this.db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
      if (!cols.some((c) => c.name === col)) {
        this.db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${def};`);
      }
    };
    addColumnIfMissing("study_goals", "daily_target_minutes", "INTEGER");
    addColumnIfMissing("study_goals", "exam_date", "TEXT");
    addColumnIfMissing("study_subjects", "paper_group", "TEXT");
    addColumnIfMissing("study_subjects", "target_weight_pct", "REAL");
    addColumnIfMissing("study_units", "completed_at", "TEXT");
    addColumnIfMissing("study_units", "revision_count", "INTEGER");
    addColumnIfMissing("study_units", "last_studied_date", "TEXT");
    addColumnIfMissing("study_sessions", "source", "TEXT");
    addColumnIfMissing("study_sessions", "activity_type", "TEXT");
    addColumnIfMissing("study_sessions", "notes", "TEXT");
    addColumnIfMissing("study_active_state", "device_telemetry_json", "TEXT");
    addColumnIfMissing("study_active_state", "goal_summaries_json", "TEXT");
    addColumnIfMissing("quiz_questions", "subject", "TEXT");
    addColumnIfMissing("quiz_questions", "topic", "TEXT");
    addColumnIfMissing("quiz_questions", "exam_tag", "TEXT");
    addColumnIfMissing("quiz_questions", "paper", "TEXT");
    addColumnIfMissing("quiz_questions", "question_type", "TEXT NOT NULL DEFAULT 'mcq'");
    addColumnIfMissing("quiz_questions", "difficulty", "TEXT NOT NULL DEFAULT 'medium'");
    addColumnIfMissing("quiz_questions", "source", "TEXT");
    addColumnIfMissing("quiz_questions", "year", "INTEGER");
    addColumnIfMissing("quiz_questions", "note_path", "TEXT");
    addColumnIfMissing("quiz_questions", "folder_path", "TEXT");

    const qqCols = this.db.prepare("PRAGMA table_info(quiz_questions)").all() as Array<{
      name: string;
      notnull: number;
    }>;
    const needsNullableTopicOrUnit = qqCols.some(
      (c) => (c.name === "topic_id" || c.name === "unit_id") && c.notnull === 1
    );
    if (needsNullableTopicOrUnit) {
      this.db.exec("PRAGMA foreign_keys = OFF;");
      this.db.exec("BEGIN IMMEDIATE;");
      try {
        this.db.exec(`
          CREATE TABLE quiz_questions_migrated (
            id TEXT PRIMARY KEY,
            topic_id TEXT REFERENCES quiz_topics(id) ON DELETE CASCADE,
            unit_id TEXT REFERENCES quiz_units(id) ON DELETE CASCADE,
            stem TEXT NOT NULL,
            option_a TEXT NOT NULL,
            option_b TEXT NOT NULL,
            option_c TEXT NOT NULL,
            option_d TEXT NOT NULL,
            correct_option_key TEXT NOT NULL,
            explanation TEXT,
            subject TEXT,
            topic TEXT,
            exam_tag TEXT,
            paper TEXT,
            question_type TEXT NOT NULL DEFAULT 'mcq',
            difficulty TEXT NOT NULL DEFAULT 'medium',
            source TEXT,
            year INTEGER,
            note_path TEXT,
            folder_path TEXT,
            created_at TEXT NOT NULL
          );
          INSERT INTO quiz_questions_migrated (
            id, topic_id, unit_id, stem, option_a, option_b, option_c, option_d,
            correct_option_key, explanation, subject, topic, exam_tag, paper,
            question_type, difficulty, source, year, note_path, folder_path, created_at
          )
          SELECT
            id, topic_id, unit_id, stem, option_a, option_b, option_c, option_d,
            correct_option_key, explanation, subject, topic, exam_tag, paper,
            question_type, difficulty, source, year, note_path, folder_path, created_at
          FROM quiz_questions;
          DROP TABLE quiz_questions;
          ALTER TABLE quiz_questions_migrated RENAME TO quiz_questions;
          CREATE INDEX IF NOT EXISTS idx_quiz_questions_topic ON quiz_questions (topic_id);
          CREATE INDEX IF NOT EXISTS idx_quiz_questions_unit ON quiz_questions (unit_id);
        `);
        this.db.exec("COMMIT;");
      } catch (err) {
        this.db.exec("ROLLBACK;");
        throw err;
      } finally {
        this.db.exec("PRAGMA foreign_keys = ON;");
      }
    }

    this.db.exec("CREATE INDEX IF NOT EXISTS idx_quiz_questions_topic_text ON quiz_questions (topic);");
    this.db.exec("CREATE INDEX IF NOT EXISTS idx_quiz_questions_exam_tag ON quiz_questions (exam_tag);");
    this.db.exec("CREATE INDEX IF NOT EXISTS idx_quiz_questions_subject ON quiz_questions (subject);");
    this.db.exec("CREATE INDEX IF NOT EXISTS idx_quiz_questions_note_path ON quiz_questions (note_path);");
  }

  async query<T = Record<string, unknown>>(
    sql: string,
    params: unknown[] = []
  ): Promise<T[]> {
    const normalized = expandDollarParamsForSqlite(sql, params);
    const stmt = this.db.prepare(normalized.sql);
    const rawRows = stmt.all(...normalized.params) as Array<Record<string, unknown>>;
    // node:sqlite returns null-prototype objects; convert to plain objects for RSC serialization
    return rawRows.map((row) => ({ ...row }) as T);
  }

  async get<T = Record<string, unknown>>(
    sql: string,
    params: unknown[] = []
  ): Promise<T | null> {
    const rows = await this.query<T>(sql, params);
    return rows[0] ?? null;
  }

  async run(sql: string, params: unknown[] = []): Promise<void> {
    const normalized = expandDollarParamsForSqlite(sql, params);
    const stmt = this.db.prepare(normalized.sql);
    stmt.run(...normalized.params);
  }

  async transaction<T>(fn: (tx: DbClient) => Promise<T>): Promise<T> {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const result = await fn(this);
      this.db.exec("COMMIT");
      return result;
    } catch (err) {
      this.db.exec("ROLLBACK");
      throw err;
    }
  }
}

class PostgresAdapter implements DbClient {
  dialect: DbDialect = "postgres";
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private pool: any;
  private readyPromise: Promise<void> | null = null;

  constructor(poolConfig: Record<string, unknown>) {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { Pool } = require("pg");
    this.pool = new Pool(poolConfig);
  }

  private ensureReady(): Promise<void> {
    if (!this.readyPromise) {
      this.readyPromise = (async () => {
        for (const stmt of SCHEMA_STATEMENTS) {
          await this.pool.query(stmt);
        }
        await this.pool.query(
          "ALTER TABLE users ADD COLUMN IF NOT EXISTS study_sync_enabled INTEGER NOT NULL DEFAULT 0"
        );
        await this.pool.query(
          "ALTER TABLE users ADD COLUMN IF NOT EXISTS study_sync_token TEXT"
        );
        await this.pool.query(
          "CREATE UNIQUE INDEX IF NOT EXISTS idx_users_study_sync_token ON users (study_sync_token)"
        );
        const pgMigrations = [
          "ALTER TABLE study_goals ADD COLUMN IF NOT EXISTS daily_target_minutes INTEGER",
          "ALTER TABLE study_goals ADD COLUMN IF NOT EXISTS exam_date TEXT",
          "ALTER TABLE study_subjects ADD COLUMN IF NOT EXISTS paper_group TEXT",
          "ALTER TABLE study_subjects ADD COLUMN IF NOT EXISTS target_weight_pct REAL",
          "ALTER TABLE study_units ADD COLUMN IF NOT EXISTS completed_at TEXT",
          "ALTER TABLE study_units ADD COLUMN IF NOT EXISTS revision_count INTEGER",
          "ALTER TABLE study_units ADD COLUMN IF NOT EXISTS last_studied_date TEXT",
          "ALTER TABLE study_sessions ADD COLUMN IF NOT EXISTS source TEXT",
          "ALTER TABLE study_sessions ADD COLUMN IF NOT EXISTS activity_type TEXT",
          "ALTER TABLE study_sessions ADD COLUMN IF NOT EXISTS notes TEXT",
          "ALTER TABLE study_active_state ADD COLUMN IF NOT EXISTS device_telemetry_json TEXT",
          "ALTER TABLE study_active_state ADD COLUMN IF NOT EXISTS goal_summaries_json TEXT",
          "ALTER TABLE quiz_questions ALTER COLUMN topic_id DROP NOT NULL",
          "ALTER TABLE quiz_questions ALTER COLUMN unit_id DROP NOT NULL",
          "ALTER TABLE quiz_questions ADD COLUMN IF NOT EXISTS subject TEXT",
          "ALTER TABLE quiz_questions ADD COLUMN IF NOT EXISTS topic TEXT",
          "ALTER TABLE quiz_questions ADD COLUMN IF NOT EXISTS exam_tag TEXT",
          "ALTER TABLE quiz_questions ADD COLUMN IF NOT EXISTS paper TEXT",
          "ALTER TABLE quiz_questions ADD COLUMN IF NOT EXISTS question_type TEXT NOT NULL DEFAULT 'mcq'",
          "ALTER TABLE quiz_questions ADD COLUMN IF NOT EXISTS difficulty TEXT NOT NULL DEFAULT 'medium'",
          "ALTER TABLE quiz_questions ADD COLUMN IF NOT EXISTS source TEXT",
          "ALTER TABLE quiz_questions ADD COLUMN IF NOT EXISTS year INTEGER",
          "ALTER TABLE quiz_questions ADD COLUMN IF NOT EXISTS note_path TEXT",
          "ALTER TABLE quiz_questions ADD COLUMN IF NOT EXISTS folder_path TEXT",
          "CREATE INDEX IF NOT EXISTS idx_quiz_questions_topic_text ON quiz_questions (topic)",
          "CREATE INDEX IF NOT EXISTS idx_quiz_questions_exam_tag ON quiz_questions (exam_tag)",
          "CREATE INDEX IF NOT EXISTS idx_quiz_questions_subject ON quiz_questions (subject)",
          "CREATE INDEX IF NOT EXISTS idx_quiz_questions_note_path ON quiz_questions (note_path)",
        ];
        for (const m of pgMigrations) {
          await this.pool.query(m);
        }
      })().catch((err) => {
        this.readyPromise = null;
        throw err;
      });
    }
    return this.readyPromise;
  }

  async query<T = Record<string, unknown>>(
    sql: string,
    params: unknown[] = []
  ): Promise<T[]> {
    await this.ensureReady();
    const res = await this.pool.query(sql, params);
    return res.rows as T[];
  }

  async get<T = Record<string, unknown>>(
    sql: string,
    params: unknown[] = []
  ): Promise<T | null> {
    const rows = await this.query<T>(sql, params);
    return rows[0] ?? null;
  }

  async run(sql: string, params: unknown[] = []): Promise<void> {
    await this.ensureReady();
    await this.pool.query(sql, params);
  }

  async transaction<T>(fn: (tx: DbClient) => Promise<T>): Promise<T> {
    await this.ensureReady();
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const txClient: DbClient = {
        dialect: "postgres",
        query: async <R = Record<string, unknown>>(q: string, p: unknown[] = []) => {
          const r = await client.query(q, p);
          return r.rows as R[];
        },
        get: async <R = Record<string, unknown>>(q: string, p: unknown[] = []) => {
          const r = await client.query(q, p);
          return (r.rows[0] as R) ?? null;
        },
        run: async (q: string, p: unknown[] = []) => {
          await client.query(q, p);
        },
        transaction: async <R>(inner: (t: DbClient) => Promise<R>) => inner(txClient),
      };
      const result = await fn(txClient);
      await client.query("COMMIT");
      return result;
    } catch (err) {
      await client.query("ROLLBACK");
      throw err;
    } finally {
      client.release();
    }
  }
}

let cachedDb: DbClient | null = null;

export function getDb(): DbClient {
  if (cachedDb) return cachedDb;
  const pgHost = process.env.PGHOST;
  const dbUrl = process.env.DATABASE_URL || "";

  if (pgHost) {
    cachedDb = new PostgresAdapter({
      host: pgHost,
      port: Number(process.env.PGPORT || 5432),
      user: process.env.PGUSER || "folio",
      password: process.env.PGPASSWORD || "",
      database: process.env.PGDATABASE || "folio",
    });
  } else if (dbUrl.startsWith("postgres://") || dbUrl.startsWith("postgresql://")) {
    cachedDb = new PostgresAdapter({ connectionString: dbUrl });
  } else {
    const sqlitePath =
      process.env.SQLITE_DB_PATH ||
      path.resolve(process.cwd(), "data", "folio.db");
    cachedDb = new SqliteAdapter(sqlitePath);
  }
  return cachedDb;
}

export function createTestDb(sqlitePath = ":memory:"): DbClient {
  return new SqliteAdapter(sqlitePath);
}

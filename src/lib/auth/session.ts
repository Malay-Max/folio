import { cookies, headers } from "next/headers";
import { getDb } from "@/lib/db";
import { hashToken, randomToken } from "@/lib/crypto";
import {
  DEFAULT_USER_PREFERENCES,
  type SystemRole,
  type UserPreferences,
  type UserRecord,
  type UserStatus,
} from "@/lib/types";
import type { PrincipalContext } from "@/lib/acl/engine";

export const SESSION_COOKIE_NAME = "folio_session";
const SESSION_TTL_DAYS = 14;

interface DbUserRow {
  id: string;
  email: string;
  name: string;
  system_role: SystemRole;
  status: UserStatus;
  preferences: string;
  study_sync_enabled?: number;
  study_sync_token?: string | null;
  created_at: string;
}

export async function getUserById(userId: string): Promise<UserRecord | null> {
  const db = getDb();
  const row = await db.get<DbUserRow>(
    `SELECT id, email, name, system_role, status, preferences, study_sync_enabled, study_sync_token, created_at
     FROM users WHERE id = $1`,
    [userId]
  );
  if (!row || row.status === "SUSPENDED") return null;

  const groups = await db.query<{ id: string; name: string }>(
    `SELECT g.id, g.name
     FROM groups g
     INNER JOIN group_members gm ON gm.group_id = g.id
     WHERE gm.user_id = $1
     ORDER BY g.name ASC`,
    [row.id]
  );

  let parsedPrefs: Partial<UserPreferences> = {};
  try {
    parsedPrefs = JSON.parse(row.preferences || "{}");
  } catch {
    parsedPrefs = {};
  }

  return {
    id: row.id,
    email: row.email,
    name: row.name,
    systemRole: row.system_role,
    status: row.status,
    preferences: { ...DEFAULT_USER_PREFERENCES, ...parsedPrefs },
    groupIds: groups.map((g) => g.id),
    groupNames: groups.map((g) => g.name),
    studySyncEnabled: Boolean(row.study_sync_enabled),
    studySyncToken: row.study_sync_token ?? null,
    createdAt: row.created_at,
  };
}

export async function createSessionForUser(userId: string): Promise<string> {
  const db = getDb();
  const rawToken = randomToken(32);
  const hashed = hashToken(rawToken);
  const now = new Date();
  const expires = new Date(now.getTime() + SESSION_TTL_DAYS * 86400 * 1000);

  await db.run(
    `INSERT INTO sessions (id, user_id, expires_at, created_at)
     VALUES ($1, $2, $3, $4)`,
    [hashed, userId, expires.toISOString(), now.toISOString()]
  );

  return rawToken;
}

async function resolveSessionToken(): Promise<string | null> {
  try {
    const cookieStore = await cookies();
    const cookieToken = cookieStore.get(SESSION_COOKIE_NAME)?.value;
    if (cookieToken) return cookieToken;
  } catch {
    // Ignore outside Next.js cookie context
  }

  try {
    const hdrs = await headers();
    const authHeader = hdrs.get("authorization") || "";
    const match = authHeader.match(/^Bearer\s+(.+)$/i);
    if (match && match[1]?.trim()) {
      return match[1].trim();
    }
  } catch {
    // Ignore outside Next.js header context
  }

  return null;
}

export async function getUserBySessionToken(
  token: string
): Promise<UserRecord | null> {
  if (!token) return null;

  const db = getDb();
  const hashed = hashToken(token);
  const session = await db.get<{ user_id: string; expires_at: string }>(
    `SELECT user_id, expires_at FROM sessions WHERE id = $1`,
    [hashed]
  );
  if (!session) return null;

  if (new Date(session.expires_at).getTime() <= Date.now()) {
    await db.run(`DELETE FROM sessions WHERE id = $1`, [hashed]);
    return null;
  }

  return getUserById(session.user_id);
}

export async function getCurrentUser(): Promise<UserRecord | null> {
  const token = await resolveSessionToken();
  if (!token) return null;
  return getUserBySessionToken(token);
}

export async function destroyCurrentSession(): Promise<void> {
  const token = await resolveSessionToken();
  if (!token) return;
  const db = getDb();
  await db.run(`DELETE FROM sessions WHERE id = $1`, [hashToken(token)]);
}

export function toPrincipalContext(user: UserRecord | null): PrincipalContext {
  if (!user) {
    return {
      userId: null,
      systemRole: "ANONYMOUS",
      groupIds: [],
      isAuthenticated: false,
    };
  }
  return {
    userId: user.id,
    systemRole: user.systemRole,
    groupIds: user.groupIds,
    isAuthenticated: true,
    excludedFolders:
      user.preferences.excludedFolders ??
      DEFAULT_USER_PREFERENCES.excludedFolders,
  };
}

export function isAdminRole(role: SystemRole): boolean {
  return role === "SUPER_ADMIN" || role === "REPO_ADMIN";
}

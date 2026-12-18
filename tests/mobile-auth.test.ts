import { beforeEach, describe, expect, it, vi } from "vitest";
import { createTestDb, type DbClient } from "@/lib/db";

let testDb: DbClient;
let mockCookieToken: string | undefined;
let mockAuthHeader: string | undefined;

vi.mock("@/lib/db", async () => {
  const actual = await vi.importActual<typeof import("@/lib/db")>("@/lib/db");
  return {
    ...actual,
    getDb: () => testDb,
  };
});

vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) =>
      name === "folio_session" && mockCookieToken
        ? { name, value: mockCookieToken }
        : undefined,
  }),
  headers: async () => ({
    get: (name: string) =>
      name.toLowerCase() === "authorization" ? mockAuthHeader ?? null : null,
  }),
}));

import {
  createSessionForUser,
  destroyCurrentSession,
  getCurrentUser,
  getUserBySessionToken,
} from "@/lib/auth/session";
import { hashToken } from "@/lib/crypto";

describe("Mobile Bearer Session Auth", () => {
  beforeEach(async () => {
    testDb = createTestDb(":memory:");
    mockCookieToken = undefined;
    mockAuthHeader = undefined;

    await testDb.run(
      `INSERT INTO users (id, email, name, password_hash, system_role, status, preferences, study_sync_enabled, created_at)
       VALUES ($1, $2, $3, 'hash', 'MEMBER', 'ACTIVE', '{}', 1, $4)`,
      ["u-1", "scholar@folio.app", "Scholar", new Date().toISOString()]
    );
    await testDb.run(
      `INSERT INTO users (id, email, name, password_hash, system_role, status, preferences, created_at)
       VALUES ($1, $2, $3, 'hash', 'MEMBER', 'SUSPENDED', '{}', $4)`,
      ["u-suspended", "suspended@folio.app", "Suspended", new Date().toISOString()]
    );
  });

  it("authenticates a user via getUserBySessionToken and Bearer header fallback", async () => {
    const token = await createSessionForUser("u-1");
    expect(token.length).toBeGreaterThan(20);

    const direct = await getUserBySessionToken(token);
    expect(direct?.id).toBe("u-1");
    expect(direct?.email).toBe("scholar@folio.app");
    expect(direct?.studySyncEnabled).toBe(true);

    // Without cookie, Authorization: Bearer <token> resolves getCurrentUser()
    mockAuthHeader = `Bearer ${token}`;
    const viaBearer = await getCurrentUser();
    expect(viaBearer?.id).toBe("u-1");

    // Cookie still takes precedence if both exist
    const otherToken = await createSessionForUser("u-1");
    mockCookieToken = otherToken;
    const viaCookie = await getCurrentUser();
    expect(viaCookie?.id).toBe("u-1");

    // Destroying current session invalidates that token
    mockAuthHeader = `Bearer ${token}`;
    mockCookieToken = undefined;
    await destroyCurrentSession();
    expect(await getUserBySessionToken(token)).toBeNull();
  });

  it("rejects empty, unknown, expired, and suspended sessions", async () => {
    expect(await getUserBySessionToken("")).toBeNull();
    expect(await getUserBySessionToken("nonexistent-token")).toBeNull();

    // Expired session should be purged and rejected
    const expiredRaw = "expired-token-123";
    await testDb.run(
      `INSERT INTO sessions (id, user_id, expires_at, created_at)
       VALUES ($1, $2, $3, $4)`,
      [
        hashToken(expiredRaw),
        "u-1",
        new Date(Date.now() - 60_000).toISOString(),
        new Date().toISOString(),
      ]
    );
    expect(await getUserBySessionToken(expiredRaw)).toBeNull();

    // Suspended user returns null even with valid session
    const suspendedToken = await createSessionForUser("u-suspended");
    expect(await getUserBySessionToken(suspendedToken)).toBeNull();
  });
});

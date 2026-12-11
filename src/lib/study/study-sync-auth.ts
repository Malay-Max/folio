import crypto from "node:crypto";
import { getDb, type DbClient } from "@/lib/db";

export function generateStudySyncToken(): string {
  return `folio_sync_${crypto.randomBytes(24).toString("hex")}`;
}

export interface StudySyncAuthUser {
  id: string;
  email: string;
  name: string;
  systemRole: string;
  studySyncEnabled: boolean;
}

export async function authenticateStudySyncRequest(
  req: Request,
  dbClient?: DbClient
): Promise<
  | { ok: true; user: StudySyncAuthUser }
  | { ok: false; response: Response }
> {
  const authHeader = req.headers.get("authorization") || "";
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  if (!match) {
    return {
      ok: false,
      response: Response.json(
        { ok: false, error: "Unauthorized: Missing Bearer token." },
        { status: 401 }
      ),
    };
  }

  const providedToken = match[1].trim();
  if (!providedToken) {
    return {
      ok: false,
      response: Response.json(
        { ok: false, error: "Unauthorized: Empty Bearer token." },
        { status: 401 }
      ),
    };
  }

  const db = dbClient || getDb();
  const user = await db.get<{
    id: string;
    email: string;
    name: string;
    system_role: string;
    status: string;
    study_sync_enabled: number;
    study_sync_token: string | null;
  }>(
    `SELECT id, email, name, system_role, status, study_sync_enabled, study_sync_token
     FROM users WHERE study_sync_token = $1`,
    [providedToken]
  );

  if (!user || !user.study_sync_token || user.status === "SUSPENDED") {
    return {
      ok: false,
      response: Response.json(
        { ok: false, error: "Unauthorized: Invalid API token." },
        { status: 401 }
      ),
    };
  }

  const a = Buffer.from(user.study_sync_token, "utf8");
  const b = Buffer.from(providedToken, "utf8");
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return {
      ok: false,
      response: Response.json(
        { ok: false, error: "Unauthorized: Invalid API token." },
        { status: 401 }
      ),
    };
  }

  if (!user.study_sync_enabled) {
    return {
      ok: false,
      response: Response.json(
        {
          ok: false,
          error: "Forbidden: Kindle Study Sync is disabled for this account.",
        },
        { status: 403 }
      ),
    };
  }

  return {
    ok: true,
    user: {
      id: user.id,
      email: user.email,
      name: user.name,
      systemRole: user.system_role,
      studySyncEnabled: Boolean(user.study_sync_enabled),
    },
  };
}

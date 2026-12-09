import crypto from "node:crypto";
import { NextRequest } from "next/server";
import { getCurrentUser, isAdminRole } from "./session";

export function isValidAdminApiToken(authHeader: string | null): boolean {
  const configured = process.env.FOLIO_ADMIN_API_TOKEN || "";
  if (!configured || !authHeader) return false;

  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  if (!match) return false;

  const provided = match[1].trim();
  const a = Buffer.from(provided, "utf8");
  const b = Buffer.from(configured, "utf8");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export async function isAuthorizedQuizAdmin(req: NextRequest): Promise<boolean> {
  if (isValidAdminApiToken(req.headers.get("authorization"))) {
    return true;
  }
  const user = await getCurrentUser();
  return Boolean(user && isAdminRole(user.systemRole));
}

export async function isAuthorizedQuizReader(req: NextRequest): Promise<boolean> {
  if (isValidAdminApiToken(req.headers.get("authorization"))) {
    return true;
  }
  const user = await getCurrentUser();
  return Boolean(user);
}

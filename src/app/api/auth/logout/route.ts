import { NextResponse } from "next/server";
import {
  destroyCurrentSession,
  SESSION_COOKIE_NAME,
} from "@/lib/auth/session";

export async function POST() {
  await destroyCurrentSession();
  const res = NextResponse.json({ ok: true });
  res.cookies.set(SESSION_COOKIE_NAME, "", {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });
  return res;
}

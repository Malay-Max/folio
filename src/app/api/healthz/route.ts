import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { ensureBootstrapped } from "@/lib/db/seed";

export async function GET() {
  try {
    await ensureBootstrapped();
    const db = getDb();
    await db.get(`SELECT 1 as ok`);
    return NextResponse.json({ ok: true, status: "healthy" });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "DB error" },
      { status: 500 }
    );
  }
}

import { NextResponse } from "next/server";
import { ensureBootstrapped } from "@/lib/db/seed";
import { getCurrentUser } from "@/lib/auth/session";
import {
  decryptMockExamPayload,
  getMockExamConfig,
  type EncryptedEnvelope,
} from "@/lib/mockexam-embed";

export async function GET() {
  await ensureBootstrapped();
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const cfg = getMockExamConfig();
  if (!cfg) {
    return NextResponse.json(
      { error: "MockExam integration is not configured." },
      { status: 503 }
    );
  }

  try {
    const res = await fetch(`${cfg.apiUrl}/api/embed/syllabus`, {
      headers: {
        Authorization: `Bearer ${cfg.token}`,
        Accept: "application/json",
      },
      cache: "no-store",
    });

    if (!res.ok) {
      return NextResponse.json(
        { error: `MockExam syllabus error (${res.status})` },
        { status: 502 }
      );
    }

    const body = (await res.json()) as EncryptedEnvelope | Record<string, unknown>;
    if ("alg" in body && "ciphertext" in body) {
      const decrypted = decryptMockExamPayload(
        body as EncryptedEnvelope,
        cfg.secret
      );
      return NextResponse.json(decrypted);
    }

    return NextResponse.json(body);
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error ? err.message : "Failed to load syllabus",
      },
      { status: 502 }
    );
  }
}

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { ensureBootstrapped } from "@/lib/db/seed";
import { getCurrentUser } from "@/lib/auth/session";
import {
  decryptMockExamPayload,
  encryptMockExamPayload,
  getMockExamConfig,
  type EncryptedEnvelope,
} from "@/lib/mockexam-embed";

const submitSchema = z.object({
  session_type: z.enum(["timed_exam", "instant_quiz"]).default("instant_quiz"),
  time_spent_seconds: z.number().int().min(0).default(0),
  answers: z.array(
    z.object({
      question_id: z.string().min(1),
      selected_option_key: z.string().nullable(),
    })
  ),
});

export async function POST(req: NextRequest) {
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

  const rawBody = await req.json().catch(() => null);
  const parsed = submitSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid submit payload" }, { status: 400 });
  }

  const payload = {
    user_email: user.email || null,
    session_type: parsed.data.session_type,
    time_spent_seconds: parsed.data.time_spent_seconds,
    answers: parsed.data.answers,
  };

  try {
    const envelope = encryptMockExamPayload(payload, cfg.secret);
    const res = await fetch(`${cfg.apiUrl}/api/embed/submit`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${cfg.token}`,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify(envelope),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => "");
      return NextResponse.json(
        { error: `MockExam submit error (${res.status}): ${errText.slice(0, 200)}` },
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
          err instanceof Error
            ? err.message
            : "Failed to submit quiz attempt to MockExam Pro",
      },
      { status: 502 }
    );
  }
}

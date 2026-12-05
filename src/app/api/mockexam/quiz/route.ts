import { NextRequest, NextResponse } from "next/server";
import { ensureBootstrapped } from "@/lib/db/seed";
import { getCurrentUser } from "@/lib/auth/session";
import {
  decryptMockExamPayload,
  getMockExamConfig,
  type EncryptedEnvelope,
} from "@/lib/mockexam-embed";

export async function GET(req: NextRequest) {
  await ensureBootstrapped();
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const cfg = getMockExamConfig();
  if (!cfg) {
    return NextResponse.json(
      {
        error:
          "MockExam integration is not configured (set MOCKEXAM_API_URL, MOCKEXAM_EMBED_TOKEN, MOCKEXAM_EMBED_SECRET).",
      },
      { status: 503 }
    );
  }

  const subUnitIds = req.nextUrl.searchParams.get("subUnitIds") || "";
  const unitIds = req.nextUrl.searchParams.get("unitIds") || "";
  const limit = req.nextUrl.searchParams.get("limit");
  const shuffle = req.nextUrl.searchParams.get("shuffle") ?? "true";

  const upstreamParams = new URLSearchParams();
  if (subUnitIds) upstreamParams.set("subUnitIds", subUnitIds);
  if (unitIds) upstreamParams.set("unitIds", unitIds);
  upstreamParams.set("limit", limit || "500");
  upstreamParams.set("shuffle", shuffle);

  try {
    let res = await fetch(
      `${cfg.apiUrl}/api/embed/quiz?${upstreamParams.toString()}`,
      {
        headers: {
          Authorization: `Bearer ${cfg.token}`,
          Accept: "application/json",
        },
        cache: "no-store",
      }
    );

    if (!limit && res.status === 400) {
      upstreamParams.delete("limit");
      res = await fetch(
        `${cfg.apiUrl}/api/embed/quiz?${upstreamParams.toString()}`,
        {
          headers: {
            Authorization: `Bearer ${cfg.token}`,
            Accept: "application/json",
          },
          cache: "no-store",
        }
      );
    }

    if (!res.ok) {
      const errText = await res.text().catch(() => "");
      return NextResponse.json(
        { error: `MockExam upstream error (${res.status}): ${errText.slice(0, 200)}` },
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
            : "Failed to fetch quiz from MockExam Pro",
      },
      { status: 502 }
    );
  }
}

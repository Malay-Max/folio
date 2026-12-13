import { NextRequest, NextResponse } from "next/server";
import { ensureBootstrapped } from "@/lib/db/seed";
import { isAuthorizedQuizAdmin } from "@/lib/auth/api-token";
import {
  ensurePyqNotesSeedLoaded,
  normalizeQuestionBankMetadata,
} from "@/lib/db/quiz-normalize";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  await ensureBootstrapped();
  if (!(await isAuthorizedQuizAdmin(req))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  try {
    const normalizeResult = await normalizeQuestionBankMetadata();
    const pyqImportResult = await ensurePyqNotesSeedLoaded();
    return NextResponse.json({
      ok: true,
      ...normalizeResult,
      pyqImport: pyqImportResult,
    });
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "Failed to normalize question bank",
      },
      { status: 500 }
    );
  }
}

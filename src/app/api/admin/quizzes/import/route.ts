import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { ensureBootstrapped } from "@/lib/db/seed";
import { getCurrentUser, isAdminRole } from "@/lib/auth/session";
import { importQuizBundle } from "@/lib/db/quiz-queries";

const optionSchema = z.union([
  z.array(z.object({ key: z.string(), text: z.string() })),
  z.object({
    A: z.string().optional(),
    B: z.string().optional(),
    C: z.string().optional(),
    D: z.string().optional(),
  }),
]);

const importSchema = z.object({
  version: z.number().optional(),
  generatedAt: z.string().optional(),
  updateExisting: z.boolean().optional(),
  exams: z.array(
    z.object({
      id: z.string().min(1),
      title: z.string().min(1),
      slug: z.string().min(1),
      description: z.string().optional(),
      units: z.array(
        z.object({
          id: z.string().min(1),
          unitNumber: z.number().int().optional(),
          title: z.string().min(1),
          paper: z.string().nullable().optional(),
          orderIndex: z.number().int().optional(),
          topics: z.array(
            z.object({
              id: z.string().min(1),
              title: z.string().min(1),
              orderIndex: z.number().int().optional(),
              prescribedTexts: z.array(z.string()).optional(),
              questions: z
                .array(
                  z.object({
                    id: z.string().min(1),
                    stem: z.string().min(1),
                    options: optionSchema,
                    correctOptionKey: z.string().min(1),
                    explanation: z.string().nullable().optional(),
                  })
                )
                .optional(),
            })
          ),
        })
      ),
    })
  ),
});

export async function POST(req: NextRequest) {
  await ensureBootstrapped();
  const admin = await getCurrentUser();
  if (!admin || !isAdminRole(admin.systemRole)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const rawBody = await req.json().catch(() => null);
  const parsed = importSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid quiz bundle payload", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const counts = await importQuizBundle(parsed.data, {
    updateExisting: parsed.data.updateExisting ?? true,
  });

  return NextResponse.json({ ok: true, imported: counts });
}

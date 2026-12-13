import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { ensureBootstrapped } from "@/lib/db/seed";
import { isAuthorizedQuizAdmin } from "@/lib/auth/api-token";
import {
  updateSyllabusNode,
  upsertSyllabusExam,
} from "@/lib/db/syllabus-queries";

const entityTypeEnum = z.enum(["author", "text", "concept", "unit_theme", "topic"]);
const itemRoleEnum = z.enum(["prescribed_text", "concept", "author", "subtopic"]);

const itemInputSchema = z.object({
  name: z.string().min(1),
  entitySlug: z.string().optional(),
  entityType: entityTypeEnum.optional(),
  role: itemRoleEnum.optional(),
  displayLabel: z.string().optional(),
  aliases: z.array(z.string()).optional(),
  queryFilter: z.record(z.unknown()).nullable().optional(),
});

const subunitInputSchema = z.object({
  id: z.string().optional(),
  title: z.string().min(1),
  notes: z.string().optional(),
  orderIndex: z.number().int().optional(),
  entityName: z.string().optional(),
  entitySlug: z.string().optional(),
  entityType: entityTypeEnum.optional(),
  aliases: z.array(z.string()).optional(),
  queryFilter: z.record(z.unknown()).nullable().optional(),
  items: z.array(z.union([z.string().min(1), itemInputSchema])).optional(),
});

const unitInputSchema = z.object({
  id: z.string().optional(),
  paper: z.string().nullable().optional(),
  unitNumber: z.number().int().optional(),
  title: z.string().min(1),
  description: z.string().optional(),
  orderIndex: z.number().int().optional(),
  entityName: z.string().optional(),
  entitySlug: z.string().optional(),
  entityType: entityTypeEnum.optional(),
  subunits: z.array(subunitInputSchema).optional(),
});

const upsertExamSchema = z.object({
  id: z.string().optional(),
  slug: z.string().optional(),
  title: z.string().min(1),
  shortName: z.string().optional(),
  category: z.string().optional(),
  description: z.string().optional(),
  isPublished: z.boolean().optional(),
  sortOrder: z.number().int().optional(),
  replaceUnits: z.boolean().optional(),
  units: z.array(unitInputSchema),
});

const patchSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("update_exam"),
    examIdOrSlug: z.string().min(1),
    title: z.string().min(1).optional(),
    shortName: z.string().min(1).optional(),
    category: z.string().min(1).optional(),
    description: z.string().optional(),
    isPublished: z.boolean().optional(),
    sortOrder: z.number().int().optional(),
  }),
  z.object({
    action: z.literal("delete_exam"),
    examIdOrSlug: z.string().min(1),
  }),
  z.object({
    action: z.literal("upsert_unit"),
    examIdOrSlug: z.string().min(1),
    unit: unitInputSchema,
  }),
  z.object({
    action: z.literal("delete_unit"),
    unitId: z.string().min(1),
  }),
  z.object({
    action: z.literal("upsert_subunit"),
    unitId: z.string().min(1),
    subunit: subunitInputSchema,
  }),
  z.object({
    action: z.literal("delete_subunit"),
    subunitId: z.string().min(1),
  }),
  z.object({
    action: z.literal("attach_item"),
    subunitId: z.string().min(1),
    item: itemInputSchema,
  }),
  z.object({
    action: z.literal("remove_item"),
    itemId: z.string().min(1),
  }),
  z.object({
    action: z.literal("update_entity"),
    entityIdOrSlug: z.string().min(1),
    name: z.string().min(1).optional(),
    entityType: entityTypeEnum.optional(),
    parentEntitySlug: z.string().nullable().optional(),
    aliases: z.array(z.string()).optional(),
    queryFilter: z.record(z.unknown()).nullable().optional(),
    description: z.string().optional(),
  }),
  z.object({
    action: z.literal("merge_entities"),
    sourceEntity: z.string().min(1),
    targetEntity: z.string().min(1),
  }),
]);

export async function POST(req: NextRequest) {
  await ensureBootstrapped();
  if (!(await isAuthorizedQuizAdmin(req))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const body = await req.json().catch(() => null);
  const parsed = upsertExamSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid syllabus payload", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  try {
    const result = await upsertSyllabusExam(parsed.data);
    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to save syllabus" },
      { status: 500 }
    );
  }
}

export async function PATCH(req: NextRequest) {
  await ensureBootstrapped();
  if (!(await isAuthorizedQuizAdmin(req))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const body = await req.json().catch(() => null);
  const parsed = patchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid syllabus update payload", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  try {
    const result = await updateSyllabusNode(parsed.data);
    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to update syllabus" },
      { status: 400 }
    );
  }
}

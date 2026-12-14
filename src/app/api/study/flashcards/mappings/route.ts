import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { ensureBootstrapped } from "@/lib/db/seed";
import { getCurrentUser, toPrincipalContext } from "@/lib/auth/session";
import {
  addGoalFolderMapping,
  buildKindleFlashcardsPayload,
  listGoalFolderMappings,
  listPermittedFoldersForUser,
  removeGoalFolderMapping,
} from "@/lib/study/flashcards";

export const dynamic = "force-dynamic";

const createMappingSchema = z.object({
  goalId: z.string().min(1),
  repositoryId: z.string().min(1),
  folderPath: z.string().min(1),
});

export async function GET(req: NextRequest) {
  await ensureBootstrapped();
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!user.studySyncEnabled) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const includePreview = req.nextUrl.searchParams.get("preview") === "1";
  const ctx = toPrincipalContext(user);

  const [mappings, permittedFolders, payload] = await Promise.all([
    listGoalFolderMappings(user.id),
    listPermittedFoldersForUser(ctx),
    includePreview ? buildKindleFlashcardsPayload(user.id) : Promise.resolve(null),
  ]);

  return NextResponse.json({
    ok: true,
    mappings,
    permittedFolders,
    payload,
  });
}

export async function POST(req: NextRequest) {
  await ensureBootstrapped();
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!user.studySyncEnabled) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const raw = await req.json().catch(() => null);
  const parsed = createMappingSchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid mapping payload", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  // Ensure the user actually has permission to access this folder
  const ctx = toPrincipalContext(user);
  const permittedFolders = await listPermittedFoldersForUser(ctx);
  const normalizedInput = parsed.data.folderPath.replace(/^\/+|\/+$/g, "");
  const isPermitted = permittedFolders.some(
    (f) =>
      f.repositoryId === parsed.data.repositoryId &&
      f.folderPath === normalizedInput
  );
  if (!isPermitted) {
    return NextResponse.json(
      { error: "Folder not found or not permitted for this user." },
      { status: 403 }
    );
  }

  const created = await addGoalFolderMapping(
    user.id,
    parsed.data.goalId,
    parsed.data.repositoryId,
    normalizedInput
  );
  const [mappings, payload] = await Promise.all([
    listGoalFolderMappings(user.id),
    buildKindleFlashcardsPayload(user.id),
  ]);

  return NextResponse.json({
    ok: true,
    created,
    mappings,
    payload,
  });
}

export async function DELETE(req: NextRequest) {
  await ensureBootstrapped();
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!user.studySyncEnabled) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const mappingId = req.nextUrl.searchParams.get("id")?.trim() || "";
  if (!mappingId) {
    return NextResponse.json({ error: "Missing mapping id" }, { status: 400 });
  }

  const deleted = await removeGoalFolderMapping(user.id, mappingId);
  if (!deleted) {
    return NextResponse.json({ error: "Mapping not found" }, { status: 404 });
  }

  const [mappings, payload] = await Promise.all([
    listGoalFolderMappings(user.id),
    buildKindleFlashcardsPayload(user.id),
  ]);

  return NextResponse.json({
    ok: true,
    mappings,
    payload,
  });
}

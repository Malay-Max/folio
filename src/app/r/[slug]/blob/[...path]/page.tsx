import { notFound, redirect } from "next/navigation";
import { ensureBootstrapped } from "@/lib/db/seed";
import { getCurrentUser } from "@/lib/auth/session";
import { isPathTraversalAttempt, normalizeRepoPath } from "@/lib/acl/engine";
import { NotePageServer } from "@/components/notes/NotePageServer";

export const dynamic = "force-dynamic";

export default async function NoteBlobPage({
  params,
}: {
  params: Promise<{ slug: string; path: string[] }>;
}) {
  await ensureBootstrapped();
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const { slug, path: pathSegments } = await params;
  const rawPath = pathSegments.map((s) => decodeURIComponent(s)).join("/");
  if (!rawPath || isPathTraversalAttempt(rawPath)) {
    notFound();
  }

  return (
    <NotePageServer
      user={user}
      repoSlug={slug}
      targetPath={normalizeRepoPath(rawPath)}
    />
  );
}

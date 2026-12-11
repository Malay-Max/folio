import { notFound, redirect } from "next/navigation";
import { ensureBootstrapped } from "@/lib/db/seed";
import { getCurrentUser, toPrincipalContext } from "@/lib/auth/session";
import {
  getAuthorizedRepositoriesWithCounts,
  getAuthorizedTreeForRepo,
} from "@/lib/db/queries";
import {
  computeNoteShortId,
  extractShortIdFromSlug,
} from "@/lib/note-url";
import { NotePageServer } from "@/components/notes/NotePageServer";

export const dynamic = "force-dynamic";

export default async function CleanNotePage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  await ensureBootstrapped();
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const { slug } = await params;
  const targetShortId = extractShortIdFromSlug(slug);
  if (!targetShortId) notFound();

  const ctx = toPrincipalContext(user);
  const repos = await getAuthorizedRepositoriesWithCounts(ctx);

  for (const repo of repos) {
    const treeData = await getAuthorizedTreeForRepo(repo.id, ctx);
    const match = treeData.flatFiles.find(
      (f) => computeNoteShortId(repo.slug, f.path) === targetShortId
    );
    if (match) {
      return (
        <NotePageServer
          user={user}
          repoSlug={repo.slug}
          targetPath={match.path}
        />
      );
    }
  }

  notFound();
}

import path from "node:path";
import { cookies } from "next/headers";
import { ensureBootstrapped } from "@/lib/db/seed";
import { getDb } from "@/lib/db";
import { decryptSecret, hashToken } from "@/lib/crypto";
import { readRepoFileSafe } from "@/lib/git/sync";
import { renderStudyMarkdown } from "@/lib/markdown/render";
import { ShareNoteClient } from "@/components/ShareNoteClient";

export const dynamic = "force-dynamic";

export default async function ShareNotePage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  await ensureBootstrapped();
  const { token } = await params;
  const db = getDb();

  const share = await db.get<{
    id: string;
    repository_id: string;
    path: string;
    password_hash: string | null;
    expires_at: string;
    revoked_at: string | null;
    repo_slug: string;
    repo_name: string;
    enable_wikilinks: number;
  }>(
    `SELECT s.id, s.repository_id, s.path, s.password_hash, s.expires_at, s.revoked_at,
            r.slug as repo_slug, r.name as repo_name, r.enable_wikilinks
     FROM note_shares s
     INNER JOIN repositories r ON r.id = s.repository_id
     WHERE s.token_hash = $1`,
    [hashToken(token)]
  );

  if (
    !share ||
    share.revoked_at ||
    new Date(share.expires_at).getTime() <= Date.now()
  ) {
    return (
      <ShareNoteClient
        mode="invalid"
        token={token}
        errorMessage="This shared note link is invalid, expired, or has been revoked."
      />
    );
  }

  if (share.password_hash) {
    const cookieStore = await cookies();
    const rawCookie = cookieStore.get(`folio_share_${share.id}`)?.value;
    let unlocked = false;
    if (rawCookie) {
      try {
        unlocked = decryptSecret(rawCookie) === share.id;
      } catch {
        unlocked = false;
      }
    }
    if (!unlocked) {
      return <ShareNoteClient mode="password" token={token} />;
    }
  }

  const safeFile = readRepoFileSafe(share.repository_id, share.path);
  if (!safeFile) {
    return (
      <ShareNoteClient
        mode="invalid"
        token={token}
        errorMessage="The shared file could not be found in the repository."
      />
    );
  }

  await db.run(
    `UPDATE note_shares SET view_count = view_count + 1 WHERE id = $1`,
    [share.id]
  );

  const ext = path.posix.extname(share.path).toLowerCase();
  const isMd = ext === ".md" || ext === ".markdown" || ext === ".mdx";
  const rawContent = safeFile.buffer.toString("utf8");
  const source = isMd
    ? rawContent
    : "```" + (ext.slice(1) || "text") + "\n" + rawContent + "\n```";

  const rendered = await renderStudyMarkdown(source, {
    repoSlug: share.repo_slug,
    filePath: share.path,
    enableWikilinks: Boolean(share.enable_wikilinks),
  });

  return (
    <ShareNoteClient
      mode="view"
      token={token}
      title={rendered.title || path.posix.basename(share.path)}
      repoName={share.repo_name}
      expiresAt={share.expires_at}
      html={rendered.html}
    />
  );
}

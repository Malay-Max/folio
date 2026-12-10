import path from "node:path";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { ensureBootstrapped } from "@/lib/db/seed";
import { getCurrentUser, toPrincipalContext } from "@/lib/auth/session";
import {
  getAccessRulesForRepo,
  getAuthorizedTreeForRepo,
  getRepoNodes,
  getRepositoryBySlug,
} from "@/lib/db/queries";
import {
  evaluatePathAccess,
  isPathExcludedByFolders,
  isPathTraversalAttempt,
  normalizeRepoPath,
} from "@/lib/acl/engine";
import { extractQuizLinkIds } from "@/lib/db/practice-queries";
import { readRepoFileSafe } from "@/lib/git/sync";
import { renderStudyMarkdown } from "@/lib/markdown/render";

const requestSchema = z.object({
  repoSlug: z.string().min(1),
  folderPath: z.string().default(""),
});

function extractRawAssetUrls(html: string): string[] {
  const urls = new Set<string>();
  const regex = /(?:src|href)="(\/api\/repos\/[^"]+\/raw\?path=[^"]+)"/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(html)) !== null) {
    urls.add(match[1].replace(/&amp;/g, "&"));
  }
  return Array.from(urls);
}

export async function POST(req: NextRequest) {
  await ensureBootstrapped();
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const rawBody = await req.json().catch(() => null);
  const parsed = requestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }

  const repo = await getRepositoryBySlug(parsed.data.repoSlug);
  if (!repo) {
    return NextResponse.json({ error: "Repository not found" }, { status: 404 });
  }

  if (parsed.data.folderPath && isPathTraversalAttempt(parsed.data.folderPath)) {
    return NextResponse.json({ error: "Invalid folder path" }, { status: 400 });
  }

  const normalizedFolder = normalizeRepoPath(parsed.data.folderPath || "");
  const ctx = toPrincipalContext(user);
  const [rules, allNodes, treeData] = await Promise.all([
    getAccessRulesForRepo(repo.id),
    getRepoNodes(repo.id),
    getAuthorizedTreeForRepo(repo.id, ctx),
  ]);

  const authorizedPaths = treeData.flatFiles.map((f) => f.path);

  const targetFiles = allNodes.filter((n) => {
    if (n.nodeType !== "FILE") return false;
    if (normalizedFolder) {
      if (n.path !== normalizedFolder && !n.path.startsWith(`${normalizedFolder}/`)) {
        return false;
      }
    }
    if (isPathExcludedByFolders(n.path, ctx.excludedFolders)) return false;
    return evaluatePathAccess(ctx, rules, n.path, "READ").allowed;
  });

  const subUnitSet = new Set<string>();
  const unitSet = new Set<string>();
  const assetUrlSet = new Set<string>();
  const noteRouteUrls: string[] = [];

  const bundledNotes: Array<{
    key: string;
    repoSlug: string;
    repoName: string;
    path: string;
    folderPath: string;
    contentSha: string;
    extension: string;
    title: string;
    html: string;
    headings: Array<{ level: number; text: string; id: string }>;
    frontmatter: Record<string, unknown>;
    readingMinutes: number;
    equationCount: number;
    diagramCount: number;
    lastCommitAt: string | null;
    quizSubUnitIds: string[];
    quizUnitIds: string[];
    assetUrls: string[];
    prevNote: { path: string; name: string } | null;
    nextNote: { path: string; name: string } | null;
    downloadedAt: string;
  }> = [];

  const nowIso = new Date().toISOString();

  for (const node of targetFiles) {
    const safeFile = readRepoFileSafe(repo.id, node.path);
    if (!safeFile) continue;

    const ext = path.posix.extname(node.path).toLowerCase();
    const isMarkdown = [".md", ".markdown", ".mdx"].includes(ext);
    const isImage = [".png", ".jpg", ".jpeg", ".webp", ".gif", ".svg"].includes(ext);
    const isPdf = ext === ".pdf";

    let rendered;
    if (isMarkdown) {
      rendered = await renderStudyMarkdown(safeFile.buffer.toString("utf8"), {
        repoSlug: repo.slug,
        filePath: node.path,
        enableWikilinks: repo.enableWikilinks,
        availablePaths: authorizedPaths,
      });
    } else if (isImage) {
      const imgUrl = `/api/repos/${encodeURIComponent(repo.slug)}/raw?path=${encodeURIComponent(node.path)}`;
      rendered = {
        html: `<div class="p-4 rounded-xl bg-surface-container-low text-center"><img src="${imgUrl}" alt="${path.posix.basename(node.path)}" class="mx-auto max-h-[75vh] object-contain" /></div>`,
        title: path.posix.basename(node.path),
        frontmatter: {},
        headings: [],
        wordCount: 0,
        readingMinutes: 1,
        equationCount: 0,
        diagramCount: 0,
        plainText: "",
      };
    } else if (isPdf) {
      const pdfUrl = `/api/repos/${encodeURIComponent(repo.slug)}/raw?path=${encodeURIComponent(node.path)}`;
      rendered = {
        html: `<div class="p-6 rounded-xl bg-surface-container-low border border-outline-variant/40 space-y-4"><div class="font-headline-sm text-on-surface">${path.posix.basename(node.path)}</div><iframe src="${pdfUrl}" class="w-full h-[70vh] rounded-lg border border-outline-variant/40 bg-white"></iframe></div>`,
        title: path.posix.basename(node.path),
        frontmatter: {},
        headings: [],
        wordCount: 0,
        readingMinutes: 1,
        equationCount: 0,
        diagramCount: 0,
        plainText: "",
      };
    } else {
      const fenced =
        "```" + (ext.slice(1) || "text") + "\n" + safeFile.buffer.toString("utf8") + "\n```";
      rendered = await renderStudyMarkdown(fenced, {
        repoSlug: repo.slug,
        filePath: node.path,
        enableWikilinks: false,
      });
      rendered.title = path.posix.basename(node.path);
    }

    const { subUnitIds, unitIds } = extractQuizLinkIds(rendered.frontmatter);
    for (const tid of subUnitIds) subUnitSet.add(tid);
    for (const uid of unitIds) unitSet.add(uid);

    const noteAssets = extractRawAssetUrls(rendered.html);
    for (const a of noteAssets) assetUrlSet.add(a);

    const encodedNotePath = node.path
      .split("/")
      .map((s) => encodeURIComponent(s))
      .join("/");
    noteRouteUrls.push(`/r/${encodeURIComponent(repo.slug)}/blob/${encodedNotePath}`);

    const flatIdx = treeData.flatFiles.findIndex((f) => f.path === node.path);
    const prevNode = flatIdx > 0 ? treeData.flatFiles[flatIdx - 1] : null;
    const nextNode =
      flatIdx >= 0 && flatIdx < treeData.flatFiles.length - 1
        ? treeData.flatFiles[flatIdx + 1]
        : null;

    bundledNotes.push({
      key: `${repo.slug}::${node.path}`,
      repoSlug: repo.slug,
      repoName: repo.name,
      path: node.path,
      folderPath: node.parentPath,
      contentSha: node.contentSha,
      extension: ext,
      title: rendered.title || node.title || node.name,
      html: rendered.html,
      headings: rendered.headings,
      frontmatter: rendered.frontmatter,
      readingMinutes: rendered.readingMinutes,
      equationCount: rendered.equationCount,
      diagramCount: rendered.diagramCount,
      lastCommitAt: node.lastCommitAt || repo.lastCommitAt,
      quizSubUnitIds: subUnitIds,
      quizUnitIds: unitIds,
      assetUrls: noteAssets,
      prevNote: prevNode ? { path: prevNode.path, name: prevNode.name } : null,
      nextNote: nextNode ? { path: nextNode.path, name: nextNode.name } : null,
      downloadedAt: nowIso,
    });
  }

  // Query all quiz topics & questions linked to notes in this folder
  const bundledTopics: Array<{
    topicId: string;
    unitId: string;
    topicTitle: string;
    unitTitle: string;
    questions: Array<{
      id: string;
      unit_id: string;
      unit_title: string;
      sub_unit_id: string;
      sub_unit_title: string;
      stem: string;
      options: Array<{ key: string; text: string }>;
      correct_option_key: string;
      explanation: string | null;
    }>;
  }> = [];

  const subUnitList = Array.from(subUnitSet);
  const unitList = Array.from(unitSet);

  if (subUnitList.length > 0 || unitList.length > 0) {
    const db = getDb();
    const clauses: string[] = [];
    const params: unknown[] = [];
    let pIdx = 1;
    if (subUnitList.length > 0) {
      clauses.push(`q.topic_id IN (${subUnitList.map(() => `$${pIdx++}`).join(", ")})`);
      params.push(...subUnitList);
    }
    if (unitList.length > 0) {
      clauses.push(`q.unit_id IN (${unitList.map(() => `$${pIdx++}`).join(", ")})`);
      params.push(...unitList);
    }

    const qRows = await db.query<{
      id: string;
      topic_id: string;
      unit_id: string;
      stem: string;
      option_a: string;
      option_b: string;
      option_c: string;
      option_d: string;
      correct_option_key: string;
      explanation: string | null;
      topic_title: string;
      unit_title: string;
    }>(
      `SELECT q.id, q.topic_id, q.unit_id, q.stem, q.option_a, q.option_b, q.option_c, q.option_d,
              q.correct_option_key, q.explanation, t.title as topic_title, u.title as unit_title
       FROM quiz_questions q
       INNER JOIN quiz_topics t ON t.id = q.topic_id
       INNER JOIN quiz_units u ON u.id = q.unit_id
       WHERE ${clauses.join(" OR ")}`,
      params
    );

    const byTopic = new Map<string, (typeof bundledTopics)[number]>();
    for (const r of qRows) {
      let bucket = byTopic.get(r.topic_id);
      if (!bucket) {
        bucket = {
          topicId: r.topic_id,
          unitId: r.unit_id,
          topicTitle: r.topic_title,
          unitTitle: r.unit_title,
          questions: [],
        };
        byTopic.set(r.topic_id, bucket);
      }
      bucket.questions.push({
        id: r.id,
        unit_id: r.unit_id,
        unit_title: r.unit_title,
        sub_unit_id: r.topic_id,
        sub_unit_title: r.topic_title,
        stem: r.stem,
        options: [
          { key: "A", text: r.option_a },
          { key: "B", text: r.option_b },
          { key: "C", text: r.option_c },
          { key: "D", text: r.option_d },
        ].filter((o) => o.text.length > 0),
        correct_option_key: r.correct_option_key,
        explanation: r.explanation,
      });
    }
    bundledTopics.push(...byTopic.values());
  }

  return NextResponse.json({
    repoSlug: repo.slug,
    folderPath: normalizedFolder,
    notes: bundledNotes,
    topics: bundledTopics,
    assetUrls: Array.from(assetUrlSet),
    noteRouteUrls,
  });
}

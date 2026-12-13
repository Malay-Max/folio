import path from "node:path";
import matter from "gray-matter";
import { unified } from "unified";
import { buildNoteUrl } from "@/lib/note-url";
import remarkParse from "remark-parse";
import remarkFrontmatter from "remark-frontmatter";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import remarkRehype from "remark-rehype";
import rehypeSlug from "rehype-slug";
import rehypeAutolinkHeadings from "rehype-autolink-headings";
import rehypeKatex from "rehype-katex";
import rehypeSanitize, { defaultSchema } from "rehype-sanitize";
import rehypeStringify from "rehype-stringify";
import { visit } from "unist-util-visit";
import { createHighlighter, type Highlighter } from "shiki";
import "katex/contrib/mhchem";
import type { HeadingItem } from "@/lib/types";
import { parseQuizBlockConfig } from "@/lib/quiz/note-quiz-config";

let highlighterPromise: Promise<Highlighter> | null = null;

async function getShikiHighlighter(): Promise<Highlighter> {
  if (!highlighterPromise) {
    highlighterPromise = createHighlighter({
      themes: ["github-dark"],
      langs: [
        "python",
        "typescript",
        "javascript",
        "tsx",
        "jsx",
        "bash",
        "sh",
        "json",
        "yaml",
        "sql",
        "rust",
        "go",
        "c",
        "cpp",
        "java",
        "markdown",
        "latex",
        "html",
        "css",
        "text",
      ],
    });
  }
  return highlighterPromise;
}

/**
 * Normalizes LaTeX \(...\) and \[...\] delimiters outside fenced code blocks
 * into $...$ and $$...$$ so remark-math parses all standard LaTeX math syntax.
 */
function preprocessStudyMarkdown(
  rawBody: string,
  options: {
    repoSlug: string;
    currentFilePath: string;
    enableWikilinks?: boolean;
    availablePaths?: string[];
  }
): string {
  const lines = rawBody.split(/\r?\n/);
  let inFence = false;
  let fenceChar = "";

  const processed = lines.map((line) => {
    const trimmed = line.trimStart();
    if (/^(```|~~~)/.test(trimmed)) {
      const marker = trimmed.slice(0, 3);
      if (!inFence) {
        inFence = true;
        fenceChar = marker;
      } else if (marker === fenceChar) {
        inFence = false;
        fenceChar = "";
      }
      return line;
    }
    if (inFence) return line;

    // Normalize \[ ... \] and \( ... \) outside inline code spans
    const segments = line.split(/(`[^`]*`)/g);
    let normalizedLine = segments
      .map((seg, idx) => {
        if (idx % 2 === 1) return seg; // inside inline code
        let out = seg
          .replace(/\\\[(.*?)\\\]/g, (_, expr) => `$$${expr}$$`)
          .replace(/\\\((.*?)\\\)/g, (_, expr) => `$${expr}$`);

        if (options.enableWikilinks) {
          // Image embed ![[image.png]] or ![[folder/img.png|alt]]
          out = out.replace(/!\[\[([^\]]+)\]\]/g, (_, inner: string) => {
            const [targetRaw, altRaw] = inner.split("|");
            const target = targetRaw.trim();
            const resolved = resolveWikilinkTarget(
              target,
              options.currentFilePath,
              options.availablePaths || []
            );
            const alt = (altRaw || target).trim();
            return `![${alt}](${resolved})`;
          });

          // Note link [[Note Name]] or [[path/note|Alias]]
          out = out.replace(/\[\[([^\]]+)\]\]/g, (_, inner: string) => {
            const [targetRaw, aliasRaw] = inner.split("|");
            const target = targetRaw.trim();
            const label = (aliasRaw || target).trim();
            const candidate = target.endsWith(".md") ? target : `${target}.md`;
            const resolved = resolveWikilinkTarget(
              candidate,
              options.currentFilePath,
              options.availablePaths || []
            );
            return `[${label}](${resolved})`;
          });

          // Obsidian/Markdown ==highlight== syntax
          out = out.replace(
            /==([^\n=](?:[^\n]*?[^\n=])?)==/g,
            '<mark class="gf-highlight">$1</mark>'
          );
        }
        return out;
      })
      .join("");

    // Expand single-line $$...$$ display math (including inside blockquotes) for remark-math block parsing
    const displayMatch = normalizedLine.match(/^([ \t]*(?:>[ \t]?)*)\$\$(.+?)\$\$[ \t]*$/);
    if (displayMatch) {
      const prefix = displayMatch[1] || "";
      const expr = displayMatch[2].trim();
      normalizedLine = `${prefix}$$\n${prefix}${expr}\n${prefix}$$`;
    }

    return normalizedLine;
  });

  return processed.join("\n");
}

function resolveWikilinkTarget(
  target: string,
  currentFilePath: string,
  availablePaths: string[]
): string {
  const clean = target.replace(/^\/+/, "");
  const exact = availablePaths.find(
    (p) => p.toLowerCase() === clean.toLowerCase()
  );
  if (exact) return `/${exact}`;
  const byBasename = availablePaths.find(
    (p) => path.posix.basename(p).toLowerCase() === clean.toLowerCase()
  );
  if (byBasename) return `/${byBasename}`;
  const currentDir = path.posix.dirname(currentFilePath);
  const rel =
    currentDir === "." ? clean : path.posix.normalize(`${currentDir}/${clean}`);
  return `/${rel}`;
}

function resolveRepoRelativeUrl(
  href: string,
  repoSlug: string,
  currentFilePath: string,
  isAsset: boolean
): string {
  if (
    !href ||
    href.startsWith("#") ||
    href.startsWith("http://") ||
    href.startsWith("https://") ||
    href.startsWith("mailto:")
  ) {
    return href;
  }

  const [pathPartRaw, hashPart] = href.split("#");
  const decodedPath = decodeURIComponent(pathPartRaw);
  const currentDir = path.posix.dirname(currentFilePath);

  let targetRepoPath: string;
  if (decodedPath.startsWith("/")) {
    targetRepoPath = path.posix.normalize(decodedPath.slice(1));
  } else {
    targetRepoPath = path.posix.normalize(
      currentDir === "." ? decodedPath : `${currentDir}/${decodedPath}`
    );
  }

  targetRepoPath = targetRepoPath.replace(/^(\.\.\/)+/, "").replace(/^\/+/, "");
  const encodedSegments = targetRepoPath
    .split("/")
    .map((s) => encodeURIComponent(s))
    .join("/");

  const ext = path.posix.extname(targetRepoPath).toLowerCase();
  const treatAsRaw =
    isAsset ||
    (ext !== "" &&
      ext !== ".md" &&
      ext !== ".markdown" &&
      ext !== ".mdx");

  if (treatAsRaw) {
    return `/api/repos/${encodeURIComponent(repoSlug)}/raw?path=${encodeURIComponent(targetRepoPath)}`;
  }

  const hashSuffix = hashPart ? `#${hashPart}` : "";
  return `${buildNoteUrl(repoSlug, targetRepoPath)}${hashSuffix}`;
}

// Custom sanitize schema permitting KaTeX, Shiki colors, Callout <details>, and Mermaid attrs
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const SANITIZE_SCHEMA: any = {
  ...defaultSchema,
  clobberPrefix: "",
  tagNames: [
    ...(defaultSchema.tagNames || []),
    "details",
    "summary",
    "mark",
    "span",
    "div",
    "section",
    "figure",
    "figcaption",
    "math",
    "semantics",
    "mrow",
    "mi",
    "mo",
    "mn",
    "ms",
    "mtext",
    "mspace",
    "msup",
    "msub",
    "msubsup",
    "mfrac",
    "msqrt",
    "mroot",
    "mover",
    "munder",
    "munderover",
    "mtable",
    "mtr",
    "mtd",
    "annotation",
    "svg",
    "path",
    "line",
    "rect",
    "circle",
    "polygon",
    "g",
  ],
  attributes: {
    ...defaultSchema.attributes,
    "*": [
      ...(defaultSchema.attributes?.["*"] || []),
      "className",
      "class",
      "id",
      "style",
      "ariaHidden",
      "ariaLabel",
      "role",
      "data*",
    ],
    details: ["open", "className", "id", "data*"],
    summary: ["className"],
    input: ["type", "checked", "disabled"],
    a: ["href", "title", "target", "rel", "className"],
    img: ["src", "alt", "title", "width", "height", "loading", "className"],
    svg: [
      "viewBox",
      "width",
      "height",
      "xmlns",
      "preserveAspectRatio",
      "ariaHidden",
      "className",
      "style",
    ],
    path: ["d", "fill", "stroke", "strokeWidth"],
    line: ["x1", "x2", "y1", "y2", "stroke", "strokeWidth"],
    rect: ["x", "y", "width", "height", "fill", "stroke"],
  },
};

export interface RenderedMarkdownResult {
  html: string;
  title: string;
  frontmatter: Record<string, unknown>;
  headings: HeadingItem[];
  wordCount: number;
  readingMinutes: number;
  equationCount: number;
  diagramCount: number;
  plainText: string;
}

export async function renderStudyMarkdown(
  rawSource: string,
  options: {
    repoSlug: string;
    filePath: string;
    enableWikilinks?: boolean;
    availablePaths?: string[];
  }
): Promise<RenderedMarkdownResult> {
  const parsed = matter(rawSource);
  const frontmatter = (parsed.data || {}) as Record<string, unknown>;
  const normalizedBody = preprocessStudyMarkdown(parsed.content, {
    repoSlug: options.repoSlug,
    currentFilePath: options.filePath,
    enableWikilinks: options.enableWikilinks ?? true,
    availablePaths: options.availablePaths,
  });

  const headings: HeadingItem[] = [];
  let equationCount = 0;
  let diagramCount = 0;
  const plainChunks: string[] = [];

  const highlighter = await getShikiHighlighter();

  const file = await unified()
    .use(remarkParse)
    .use(remarkFrontmatter, ["yaml", "toml"])
    .use(remarkGfm)
    .use(remarkMath)
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    .use(() => (tree: any) => {
      // Count equations & collect plain text
      visit(tree, (node) => {
        if (node.type === "math") equationCount += 1;
        if (node.type === "code" && node.lang === "mermaid") diagramCount += 1;
        if (node.type === "text" || node.type === "inlineCode") {
          plainChunks.push(String(node.value || ""));
        }
      });
    })
    .use(remarkRehype, { allowDangerousHtml: false })
    .use(rehypeSlug)
    .use(rehypeAutolinkHeadings, {
      behavior: "append",
      properties: {
        className: ["gf-heading-anchor"],
        ariaLabel: "Link to section",
      },
      content: { type: "text", value: "#" },
    })
    // Transform callout blockquotes & collect headings
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    .use(() => (tree: any) => {
      const extractText = (n: any): string => {
        if (!n) return "";
        if (n.type === "text") return n.value || "";
        if (Array.isArray(n.children)) return n.children.map(extractText).join("");
        return "";
      };

      visit(tree, "element", (node, index, parent) => {
        // Collect H1-H4 headings for TOC
        if (/^h[1-4]$/.test(node.tagName)) {
          const level = Number(node.tagName[1]);
          const id = String(node.properties?.id || "");
          // Strip trailing # anchor text
          const rawText = extractText(node).replace(/#$/, "").trim();
          if (id && rawText) {
            headings.push({ level, text: rawText, id });
          }
        }

        // Transform GitHub / Obsidian Callouts: > [!type]+/- Title
        if (node.tagName === "blockquote" && Array.isArray(node.children)) {
          const firstP = node.children.find(
            (c: any) => c.type === "element" && c.tagName === "p"
          );
          if (firstP && Array.isArray(firstP.children) && firstP.children.length > 0) {
            const firstTextNode = firstP.children[0];
            if (firstTextNode.type === "text") {
              const match = String(firstTextNode.value).match(
                /^\[!([a-zA-Z0-9_-]+)\]([+-])?(?:[ \t]+([^\n]*))?(?:\n([\s\S]*))?$/
              );
              if (match) {
                const calloutType = match[1].toLowerCase();
                const foldSign = match[2]; // '+' open, '-' collapsed
                const customTitle = (match[3] || "").trim();
                const restInFirstLine = match[4] || "";

                const isCollapsible = foldSign === "+" || foldSign === "-";
                const defaultOpen = foldSign !== "-";
                const titleText =
                  customTitle ||
                  calloutType.charAt(0).toUpperCase() + calloutType.slice(1);

                // Remove the [!type] line from first paragraph
                if (restInFirstLine) {
                  firstTextNode.value = restInFirstLine;
                } else {
                  firstP.children.shift();
                  if (
                    firstP.children[0]?.type === "element" &&
                    firstP.children[0]?.tagName === "br"
                  ) {
                    firstP.children.shift();
                  }
                }

                const bodyChildren = node.children.filter(
                  (c: any) =>
                    !(
                      c.type === "element" &&
                      c.tagName === "p" &&
                      c.children.length === 0
                    )
                );

                node.tagName = isCollapsible ? "details" : "div";
                node.properties = {
                  className: ["gf-callout"],
                  "data-callout": calloutType,
                  ...(isCollapsible ? { "data-collapsible": "true" } : {}),
                  ...(isCollapsible && defaultOpen ? { open: true } : {}),
                };

                const iconName =
                  calloutType === "question" || calloutType === "faq"
                    ? "psychology"
                    : calloutType === "warning" || calloutType === "caution"
                      ? "warning"
                      : calloutType === "tip" || calloutType === "important"
                        ? "lightbulb"
                        : calloutType === "danger" || calloutType === "error"
                          ? "error"
                          : "info";

                const headerChildren: any[] = [
                  {
                    type: "element",
                    tagName: "span",
                    properties: { className: ["flex", "items-center", "gap-2"] },
                    children: [
                      {
                        type: "element",
                        tagName: "span",
                        properties: {
                          className: ["material-symbols-outlined", "text-[18px]"],
                        },
                        children: [{ type: "text", value: iconName }],
                      },
                      {
                        type: "element",
                        tagName: "span",
                        properties: {},
                        children: [{ type: "text", value: titleText }],
                      },
                    ],
                  },
                ];

                if (isCollapsible) {
                  headerChildren.push({
                    type: "element",
                    tagName: "span",
                    properties: {
                      className: [
                        "material-symbols-outlined",
                        "text-[18px]",
                        "gf-callout-chevron",
                      ],
                    },
                    children: [{ type: "text", value: "expand_more" }],
                  });
                }

                node.children = [
                  {
                    type: "element",
                    tagName: isCollapsible ? "summary" : "div",
                    properties: { className: ["gf-callout-header", isCollapsible ? "cursor-pointer list-none" : ""] },
                    children: headerChildren,
                  },
                  {
                    type: "element",
                    tagName: "div",
                    properties: { className: ["gf-callout-body"] },
                    children: bodyChildren,
                  },
                ];
              }
            }
          }
        }

        // Rewrite relative links & images
        if (node.tagName === "a" && node.properties?.href) {
          const href = String(node.properties.href);
          node.properties.href = resolveRepoRelativeUrl(
            href,
            options.repoSlug,
            options.filePath,
            false
          );
          if (href.startsWith("http://") || href.startsWith("https://")) {
            node.properties.target = "_blank";
            node.properties.rel = "noopener noreferrer";
          }
        }
        if (node.tagName === "img" && node.properties?.src) {
          node.properties.src = resolveRepoRelativeUrl(
            String(node.properties.src),
            options.repoSlug,
            options.filePath,
            true
          );
          node.properties.loading = "lazy";
        }

        // Wrap tables for mobile horizontal scroll
        if (node.tagName === "table" && parent && typeof index === "number") {
          const wrapper = {
            type: "element",
            tagName: "div",
            properties: { className: ["table-scroll"] },
            children: [node],
          };
          parent.children[index] = wrapper;
        }
      });
    })
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    .use(rehypeKatex as any, { strict: false, throwOnError: false })
    // Transform Mermaid & Code blocks with Shiki
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    .use(() => (tree: any) => {
      visit(tree, "element", (node, index, parent) => {
        if (
          node.tagName === "pre" &&
          Array.isArray(node.children) &&
          node.children[0]?.tagName === "code"
        ) {
          const codeEl = node.children[0];
          const classes: string[] = Array.isArray(codeEl.properties?.className)
            ? codeEl.properties.className
            : [];
          const langClass = classes.find((c) => c.startsWith("language-"));
          const lang = langClass ? langClass.replace("language-", "") : "text";
          const codeText = (codeEl.children || [])
            .map((c: any) => c.value || "")
            .join("");

          if (lang === "mermaid") {
            const encoded = Buffer.from(codeText, "utf8").toString("base64");
            node.tagName = "div";
            node.properties = {
              className: ["gf-mermaid-placeholder"],
              "data-mermaid-b64": encoded,
            };
            node.children = [
              {
                type: "element",
                tagName: "pre",
                properties: { className: ["text-xs", "opacity-60"] },
                children: [{ type: "text", value: codeText }],
              },
            ];
            return;
          }

          if (lang === "folio-quiz" || lang === "quiz") {
            let parsedConfig = null;
            try {
              const yamlParsed = matter(`---\n${codeText}\n---`);
              parsedConfig = parseQuizBlockConfig(yamlParsed.data);
            } catch {
              parsedConfig = null;
            }

            if (parsedConfig) {
              const encoded = Buffer.from(
                JSON.stringify(parsedConfig),
                "utf8"
              ).toString("base64");
              node.tagName = "div";
              node.properties = {
                className: ["gf-quiz-placeholder"],
                "data-quiz-b64": encoded,
              };
              node.children = [
                {
                  type: "element",
                  tagName: "div",
                  properties: { className: ["text-xs", "opacity-60"] },
                  children: [
                    {
                      type: "text",
                      value: parsedConfig.title || "Embedded Practice Quiz",
                    },
                  ],
                },
              ];
            } else {
              node.tagName = "div";
              node.properties = {
                className: ["gf-callout"],
                "data-callout": "warning",
              };
              node.children = [
                {
                  type: "element",
                  tagName: "div",
                  properties: { className: ["gf-callout-header"] },
                  children: [{ type: "text", value: "Invalid folio-quiz block" }],
                },
                {
                  type: "element",
                  tagName: "div",
                  properties: { className: ["gf-callout-body"] },
                  children: [
                    {
                      type: "text",
                      value:
                        "Specify at least one filter (exam, topic, subject, tags, sub_unit_ids, etc.).",
                    },
                  ],
                },
              ];
            }
            return;
          }

          // Shiki highlight
          const loadedLangs = highlighter.getLoadedLanguages();
          const safeLang = loadedLangs.includes(lang) ? lang : "text";
          const hast = highlighter.codeToHast(codeText, {
            lang: safeLang,
            theme: "github-dark",
          });
          const preNode = hast.children[0] as any;
          if (preNode && parent && typeof index === "number") {
            const rawB64 = Buffer.from(codeText, "utf8").toString("base64");
            parent.children[index] = {
              type: "element",
              tagName: "div",
              properties: {
                className: ["gf-code-wrap"],
                "data-lang": lang,
                "data-code-b64": rawB64,
              },
              children: [
                {
                  type: "element",
                  tagName: "div",
                  properties: {
                    className: [
                      "flex",
                      "items-center",
                      "justify-between",
                      "px-4",
                      "py-2",
                      "bg-slate-950/60",
                      "border-b",
                      "border-white/10",
                      "text-xs",
                      "font-mono",
                      "text-slate-300",
                    ],
                  },
                  children: [
                    {
                      type: "element",
                      tagName: "span",
                      properties: {},
                      children: [{ type: "text", value: lang.toUpperCase() }],
                    },
                    {
                      type: "element",
                      tagName: "button",
                      properties: {
                        type: "button",
                        className: ["gf-copy-code-btn", "hover:text-white"],
                        "data-code-b64": rawB64,
                      },
                      children: [{ type: "text", value: "Copy" }],
                    },
                  ],
                },
                preNode,
              ],
            };
          }
        }
      });
    })
    .use(rehypeSanitize, SANITIZE_SCHEMA)
    .use(rehypeStringify)
    .process(normalizedBody);

  const plainText = plainChunks.join(" ").replace(/\s+/g, " ").trim();
  const wordCount = plainText ? plainText.split(/\s+/).length : 0;
  const readingMinutes = Math.max(1, Math.ceil(wordCount / 180));
  const title =
    (typeof frontmatter.title === "string" && frontmatter.title.trim()) ||
    headings[0]?.text ||
    path.posix.basename(options.filePath, path.posix.extname(options.filePath));

  return {
    html: String(file),
    title,
    frontmatter,
    headings,
    wordCount,
    readingMinutes,
    equationCount,
    diagramCount,
    plainText,
  };
}

/**
 * Lightweight indexer parse without full Shiki/HTML output for fast Git sync.
 */
export function extractMarkdownIndexMetadata(rawSource: string, filePath: string) {
  const parsed = matter(rawSource);
  const frontmatter = (parsed.data || {}) as Record<string, unknown>;
  const content = parsed.content || "";

  const headings: HeadingItem[] = [];
  const lines = content.split(/\r?\n/);
  let inFence = false;
  let equationCount = 0;
  let diagramCount = 0;

  for (const line of lines) {
    const trimmed = line.trim();
    if (/^(```|~~~)/.test(trimmed)) {
      if (!inFence && /^```mermaid/.test(trimmed)) {
        diagramCount += 1;
      }
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    const hMatch = line.match(/^(#{1,4})\s+(.+?)\s*#*$/);
    if (hMatch) {
      const level = hMatch[1].length;
      const text = hMatch[2].trim();
      const id = text
        .toLowerCase()
        .replace(/[^\w\s-]/g, "")
        .replace(/\s+/g, "-");
      headings.push({ level, text, id });
    }
  }

  const blockMathMatches = content.match(/\$\$[\s\S]*?\$\$/g);
  if (blockMathMatches) equationCount += blockMathMatches.length;

  const plainText = content
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/[#>*`[\]()!$-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const wordCount = plainText ? plainText.split(/\s+/).length : 0;
  const readingMinutes = Math.max(1, Math.ceil(wordCount / 180));
  const title =
    (typeof frontmatter.title === "string" && frontmatter.title.trim()) ||
    headings[0]?.text ||
    path.posix.basename(filePath, path.posix.extname(filePath));

  return {
    title,
    frontmatter,
    headings,
    wordCount,
    readingMinutes,
    equationCount,
    diagramCount,
    plainText,
  };
}

import { describe, expect, it } from "vitest";
import { renderStudyMarkdown } from "@/lib/markdown/render";
import {
  extractFrontmatterQuizBlocks,
  parseQuizBlockConfig,
} from "@/lib/quiz/note-quiz-config";
import { buildNoteUrl } from "@/lib/note-url";
import {
  decryptSecret,
  encryptSecret,
  hashPassword,
  verifyGithubHmac,
  verifyPassword,
} from "@/lib/crypto";
import crypto from "node:crypto";

describe("Study Markdown, KaTeX, Mermaid & XSS Sanitization", () => {
  it("renders frontmatter, KaTeX + mhchem, callouts, Mermaid placeholders, and relative links", async () => {
    const md = `---
title: Spectral Notes
subject: MATH-201
tags: [math, linear]
---

# Spectral Notes

Inline math $A = Q\\Lambda Q^T$ and chemistry $\\ce{H2SO4}$.

$$E = mc^2$$

> [!question]- Self-Test: Why real?
> Because $A = A^*$.

\`\`\`mermaid
flowchart LR
  A --> B
\`\`\`

See [Vector Spaces](./01-vector-spaces.md) and ![Diagram](../assets/fig.svg).

<script>alert("xss")</script>
<img src="x" onerror="alert(1)" />
`;

    const res = await renderStudyMarkdown(md, {
      repoSlug: "oxford-cs-vault",
      filePath: "01-Mathematics/02-spectral.md",
      enableWikilinks: true,
    });

    expect(res.title).toBe("Spectral Notes");
    expect(res.frontmatter.subject).toBe("MATH-201");
    expect(res.equationCount).toBe(1);
    expect(res.diagramCount).toBe(1);
    expect(res.headings[0].id).toBe("spectral-notes");
    expect(res.html).toContain('id="spectral-notes"');
    expect(res.html).not.toContain("user-content-");
    expect(res.html).toContain("katex");
    expect(res.html).toContain("gf-mermaid-placeholder");
    expect(res.html).toContain("<details");
    expect(res.html).toContain('data-callout="question"');
    expect(res.html).toContain(
      buildNoteUrl("oxford-cs-vault", "01-Mathematics/01-vector-spaces.md")
    );
    expect(res.html).toContain(
      "/api/repos/oxford-cs-vault/raw?path=assets%2Ffig.svg"
    );
    // Strict XSS stripping
    expect(res.html).not.toContain("<script>");
    expect(res.html).not.toContain("onerror");
  });

  it("renders inline folio-quiz placeholders and parses full filter fields", async () => {
    const md = `# Ben Jonson

## Section Quiz
\`\`\`folio-quiz
title: "Cross-Exam PYQs — Ben Jonson"
exams: [UGC-NET, RPSC]
paper: Paper 2
tags: [ben-jonson, pyq]
years: [2014, 2022]
question_type: pyq
search: Volpone
limit: 15
\`\`\`

\`\`\`folio-quiz
title: "Invalid Empty Block"
\`\`\`
`;
    const res = await renderStudyMarkdown(md, {
      repoSlug: "lifeos",
      filePath: "UPESSC/Ben Jonson.md",
    });

    expect(res.html).toContain("gf-quiz-placeholder");
    expect(res.html).toContain("data-quiz-b64=");
    expect(res.html).toContain("Invalid folio-quiz block");

    const match = res.html.match(/data-quiz-b64="([^"]+)"/);
    expect(match).toBeTruthy();
    const decoded = JSON.parse(
      Buffer.from(match![1], "base64").toString("utf8")
    );
    expect(decoded.title).toBe("Cross-Exam PYQs — Ben Jonson");
    expect(decoded.filterSpec.exams).toEqual(["UGC-NET", "RPSC"]);
    expect(decoded.filterSpec.papers).toEqual(["Paper 2"]);
    expect(decoded.filterSpec.tags).toEqual(["ben-jonson", "pyq"]);
    expect(decoded.filterSpec.tagMatchMode).toBe("all");
    expect(decoded.filterSpec.years).toEqual([2014, 2022]);
    expect(decoded.filterSpec.questionTypes).toEqual(["pyq"]);
    expect(decoded.filterSpec.search).toBe("Volpone");
    expect(decoded.limit).toBe(15);
  });

  it("extracts frontmatter quizzes with tag_match_mode override and legacy fields", () => {
    const blocks = extractFrontmatterQuizBlocks({
      quizzes: [
        {
          title: "Block 1",
          tags: ["mppsc", "spenser"],
          tag_match_mode: "any",
          paper: "Paper 2",
          year: 2024,
          search: "Faerie",
        },
      ],
    });
    expect(blocks).toHaveLength(1);
    expect(blocks[0].filterSpec?.tagMatchMode).toBe("any");
    expect(blocks[0].filterSpec?.papers).toEqual(["Paper 2"]);
    expect(blocks[0].filterSpec?.years).toEqual([2024]);
    expect(blocks[0].filterSpec?.search).toBe("Faerie");

    const single = parseQuizBlockConfig({ tags: ["only-one-tag"] });
    expect(single?.filterSpec?.tagMatchMode).toBeUndefined();
  });
});

describe("Cryptography & Webhook Verification", () => {
  it("encrypts and decrypts secrets with AES-256-GCM", () => {
    const secret = "github_pat_1234567890_secret";
    const enc = encryptSecret(secret);
    expect(enc).not.toContain(secret);
    expect(decryptSecret(enc)).toBe(secret);
  });

  it("hashes and verifies passwords via scrypt", () => {
    const hash = hashPassword("MyStudyPass99!");
    expect(verifyPassword("MyStudyPass99!", hash)).toBe(true);
    expect(verifyPassword("WrongPass", hash)).toBe(false);
  });

  it("verifies GitHub HMAC sha256 webhook signatures", () => {
    const body = JSON.stringify({ ref: "refs/heads/main" });
    const secret = "whsec_test_secret";
    const sig =
      "sha256=" +
      crypto.createHmac("sha256", secret).update(body, "utf8").digest("hex");
    expect(verifyGithubHmac(body, sig, secret)).toBe(true);
    expect(verifyGithubHmac(body, "sha256=deadbeef", secret)).toBe(false);
  });
});

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const tempReposDir = fs.mkdtempSync(path.join(os.tmpdir(), "folio-fc-test-"));
process.env.SQLITE_DB_PATH = ":memory:";
process.env.GIT_STORAGE_DIR = tempReposDir;

import { getDb } from "../src/lib/db";
import {
  addGoalFolderMapping,
  buildKindleFlashcardsPayload,
  computeQuickFlashcardsVersion,
  extractFlashcardsFromMarkdown,
  listGoalFolderMappings,
  recordKindleFlashcardReviews,
  removeGoalFolderMapping,
} from "../src/lib/study/flashcards";

function writeNote(repoId: string, relPath: string, content: string) {
  const full = path.join(tempReposDir, repoId, relPath);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, content, "utf8");
}

describe("Kindle Flashcards Push & Goal Folder Mapping", () => {
  const userId = "fc-user-1";
  const repoId = "fc-repo-1";
  const goalId = "goal-mppsc";

  beforeAll(async () => {
    const db = getDb();
    const now = new Date().toISOString();

    await db.run(
      `INSERT INTO users (id, email, name, password_hash, system_role, status, preferences, study_sync_enabled, study_sync_token, created_at)
       VALUES ($1, $2, $3, $4, 'MEMBER', 'ACTIVE', '{}', 1, 'fl_testtoken1', $5)`,
      [userId, "fc@folio.local", "Flashcard Learner", "hash", now]
    );

    await db.run(
      `INSERT INTO study_goals (user_id, id, device_id, name, status, updated_at)
       VALUES ($1, $2, 'kindle-1', 'MPPSC 2026', 'active', $3)`,
      [userId, goalId, now]
    );

    await db.run(
      `INSERT INTO repositories (id, slug, name, remote_url, branch, sync_status, last_commit_sha, created_at)
       VALUES ($1, 'lifeos', 'LifeOS', 'https://example.com/repo.git', 'main', 'IDLE', 'abc1234', $2)`,
      [repoId, now]
    );

    // Grant access ONLY to MPPSC/** and UPESSC/** via ACL
    await db.run(
      `INSERT INTO access_rules (id, repository_id, principal_type, principal_id, scope_type, path_pattern, recursive, effect, permission, created_at)
       VALUES ('rule-1', $1, 'USER', $2, 'FOLDER', 'MPPSC/**', 1, 'ALLOW', 'READ', $3),
              ('rule-2', $1, 'USER', $2, 'FOLDER', 'UPESSC/**', 1, 'ALLOW', 'READ', $3)`,
      [repoId, userId, now]
    );

    const nodes = [
      {
        id: "n-1",
        path: "MPPSC/MP GK/01 - Geography/01 - Intro.md",
        parent: "MPPSC/MP GK/01 - Geography",
        name: "01 - Intro.md",
        title: "General Introduction to MP",
        content: `---
title: General Introduction to MP
flashcards:
  - front: Capital of Madhya Pradesh?
    back: "**Bhopal** (since 1956)"
---

# Intro

> [!question]- Total area of Madhya Pradesh?
> **3,08,252 sq km** ($9.38\\%$ of India).

> [!info] Background Note
> Not a flashcard.
`,
      },
      {
        id: "n-2",
        path: "MPPSC/MP GK/01 - Geography/02 - Borders.md",
        parent: "MPPSC/MP GK/01 - Geography",
        name: "02 - Borders.md",
        title: "Neighbouring States",
        content: `> [!faq] How many states border Madhya Pradesh?
> **5 states** (UP, Rajasthan, Gujarat, Maharashtra, Chhattisgarh).
`,
      },
      {
        id: "n-3",
        path: "MPPSC/MP GK/02 - Empty/01 - NoCards.md",
        parent: "MPPSC/MP GK/02 - Empty",
        name: "01 - NoCards.md",
        title: "No Flashcards Note",
        content: `# Just plain notes with zero flashcards.`,
      },
      {
        id: "n-4",
        path: "UPESSC/Drama/01 - Hamlet.md",
        parent: "UPESSC/Drama",
        name: "01 - Hamlet.md",
        title: "Hamlet",
        content: `> [!flashcard] Who is Yorick?
> The king's former jester in Hamlet.
`,
      },
    ];

    for (const n of nodes) {
      await db.run(
        `INSERT INTO repo_nodes (id, repository_id, path, parent_path, name, node_type, extension, title, frontmatter)
         VALUES ($1, $2, $3, $4, $5, 'FILE', '.md', $6, '{}')`,
        [n.id, repoId, n.path, n.parent, n.name, n.title]
      );
      writeNote(repoId, n.path, n.content);
    }
  });

  afterAll(() => {
    fs.rmSync(tempReposDir, { recursive: true, force: true });
  });

  it("extracts callout flashcards and frontmatter cards cleanly while ignoring fences and info callouts", () => {
    const md = `---
flashcards:
  - q: What is **SM-2**?
    a: Spaced repetition algorithm $\\frac{1}{2}$
---

\`\`\`markdown
> [!flashcard] Fake card inside code fence
> Should not be extracted
\`\`\`

> [!info] Regular Callout
> Not a flashcard

> [!question]- Front Prompt?
> **Back** answer with [[WikiLink|Link Label]] and ==highlight==.
`;
    const cards = extractFlashcardsFromMarkdown(md, "demo/note.md");
    expect(cards).toHaveLength(2);
    expect(cards[0].front).toBe("What is SM-2?");
    expect(cards[0].back).toBe("Spaced repetition algorithm (1)/(2)");
    expect(cards[0].callout_type).toBe("frontmatter");
    expect(cards[1].front).toBe("Front Prompt?");
    expect(cards[1].back).toBe("Back answer with Link Label and highlight.");
    expect(cards[1].callout_type).toBe("question");
  });

  it("maps folders to a Kindle Goal and exports only mapped folders preserving relative structure", async () => {
    const db = getDb();

    const mapping = await addGoalFolderMapping(
      userId,
      goalId,
      repoId,
      "MPPSC/MP GK",
      db
    );
    const listed = await listGoalFolderMappings(userId, db);
    expect(listed).toHaveLength(1);
    expect(listed[0].goalName).toBe("MPPSC 2026");

    const v1 = await computeQuickFlashcardsVersion(userId, db);
    expect(v1).not.toBe("empty");

    const payload = await buildKindleFlashcardsPayload(userId, {}, db);
    expect(payload.total_goals).toBe(1);
    expect(payload.total_notes).toBe(2); // Excludes empty note AND unmapped UPESSC/Drama!
    expect(payload.total_cards).toBe(3);

    const g = payload.goals[0];
    expect(g.goal_id).toBe(goalId);
    expect(g.goal_name).toBe("MPPSC 2026");
    // Relative subfolder tree directly under the goal (MPPSC/MP GK stripped)
    expect(g.folders).toHaveLength(1);
    expect(g.folders[0].name).toBe("01 - Geography");
    expect(g.folders[0].path).toBe("01 - Geography");
    expect(g.folders[0].card_count).toBe(3);
    expect(g.folders[0].notes.map((n) => n.title)).toEqual([
      "General Introduction to MP",
      "Neighbouring States",
    ]);

    // Ensure unmapped UPESSC card is NOT present anywhere
    const allPaths = g.folders.flatMap((f) => f.notes.map((n) => n.path));
    expect(allPaths).not.toContain("UPESSC/Drama/01 - Hamlet.md");

    // Record a review from Kindle and verify it attaches + bumps version
    const cardId = g.folders[0].notes[0].cards[0].id;
    await recordKindleFlashcardReviews(
      userId,
      "kindle-1",
      [{ card_id: cardId, rating: "good", repetitions: 1, interval_days: 3 }],
      db
    );
    const v2 = await computeQuickFlashcardsVersion(userId, db);
    expect(v2).not.toBe(v1);

    const payload2 = await buildKindleFlashcardsPayload(userId, {}, db);
    expect(payload2.goals[0].folders[0].notes[0].cards[0].review?.interval_days).toBe(3);

    // Clean removal
    const removed = await removeGoalFolderMapping(userId, mapping.id, db);
    expect(removed).toBe(true);
    const payloadEmpty = await buildKindleFlashcardsPayload(userId, {}, db);
    expect(payloadEmpty.total_cards).toBe(0);
  });
});

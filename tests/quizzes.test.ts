import fs from "node:fs";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";

process.env.SQLITE_DB_PATH = ":memory:";

import { getDb } from "../src/lib/db";
import { isValidAdminApiToken } from "../src/lib/auth/api-token";
import { isPathExcludedByFolders } from "../src/lib/acl/engine";
import { computeNextSm2State } from "../src/lib/quiz/sm2";
import {
  buildCustomPracticeSession,
  getAuthorizedQuizNotesTrees,
  getErrorNotebookSummary,
  listErrorNotebookEntries,
  recordErrorNotebookReview,
} from "../src/lib/db/practice-queries";
import {
  addQuizQuestionsToTopic,
  ensureQuizSyllabusPath,
  getQuizQuestions,
  getQuizSyllabus,
  gradeAndRecordQuizSubmission,
  importQuizBundle,
} from "../src/lib/db/quiz-queries";

describe("Native Folio Quiz Database & API helpers", () => {
  beforeAll(async () => {
    const db = getDb();
    await db.run(
      `INSERT INTO users (id, email, name, password_hash, system_role, status, preferences, created_at)
       VALUES ($1, $2, $3, $4, 'MEMBER', 'ACTIVE', '{}', $5)`,
      ["user-1", "learner@folio.local", "Learner", "hash", new Date().toISOString()]
    );
  });

  it("imports exams, units, topics, and questions cleanly and preserves IDs", async () => {
    const res = await importQuizBundle({
      version: 1,
      exams: [
        {
          id: "exam-mp",
          title: "MPPSC",
          slug: "mppsc",
          description: "Madhya Pradesh GK",
          units: [
            {
              id: "unit-1",
              unitNumber: 1,
              title: "Unit 1: Geography of MP",
              orderIndex: 1,
              topics: [
                {
                  id: "topic-1",
                  title: "General Introduction",
                  orderIndex: 1,
                  questions: [
                    {
                      id: "q-1",
                      stem: "When was Madhya Pradesh formed?",
                      options: {
                        A: "1 November 1956",
                        B: "15 August 1947",
                        C: "26 January 1950",
                        D: "1 November 2000",
                      },
                      correctOptionKey: "A",
                      explanation: "MP was formed on 1 November 1956.",
                    },
                    {
                      id: "q-2",
                      stem: "Which meridian serves as IST in MP?",
                      options: [
                        { key: "A", text: "80°E" },
                        { key: "B", text: "82.5°E" },
                        { key: "C", text: "75°E" },
                        { key: "D", text: "85°E" },
                      ],
                      correctOptionKey: "B",
                      explanation: "82.5°E passes through Singrauli.",
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    });

    expect(res).toEqual({ exams: 1, units: 1, topics: 1, questions: 2 });

    const fetched = await getQuizQuestions({
      subUnitIds: ["topic-1"],
      unitIds: [],
      shuffle: false,
    });
    expect(fetched.total_available).toBe(2);
    expect(fetched.returned_count).toBe(2);
    expect(fetched.questions[0].correct_option_key).toBe("A");

    const syllabus = await getQuizSyllabus();
    expect(syllabus.exams).toHaveLength(1);
    expect(syllabus.exams[0].units[0].topics[0].questionCount).toBe(2);
  });

  it("grades submissions accurately and records attempts", async () => {
    const result = await gradeAndRecordQuizSubmission({
      userId: "user-1",
      timeSpentSeconds: 30,
      answers: [
        { question_id: "q-1", selected_option_key: "A" },
        { question_id: "q-2", selected_option_key: "C" },
      ],
    });

    expect(result.ok).toBe(true);
    expect(result.recorded).toBe(true);
    expect(result.correct_count).toBe(1);
    expect(result.incorrect_count).toBe(1);
    expect(result.skipped_count).toBe(0);
    expect(result.percentage).toBe(50);
  });

  it("validates seeds/quiz-seed.json structure and non-empty imported questions", () => {
    const seedPath = path.resolve(process.cwd(), "seeds", "quiz-seed.json");
    expect(fs.existsSync(seedPath)).toBe(true);
    const seed = JSON.parse(fs.readFileSync(seedPath, "utf8")) as {
      exams: Array<{
        units: Array<{ topics: Array<{ questions?: unknown[] }> }>;
      }>;
    };
    const total = seed.exams.reduce(
      (acc, ex) =>
        acc +
        ex.units.reduce(
          (uAcc, u) =>
            uAcc +
            u.topics.reduce(
              (tAcc, t) => tAcc + (t.questions?.length ?? 0),
              0
            ),
          0
        ),
      0
    );
    expect(total).toBeGreaterThanOrEqual(7265);
  });

  it("ensures syllabus paths idempotently and skips duplicate question stems", async () => {
    const first = await ensureQuizSyllabusPath({
      examTitle: "MPPSC Assistant Professor",
      unitTitle: "Unit 2: Rivers of MP",
      topicTitle: "Narmada Basin",
    });
    expect(first.created).toEqual({ exam: true, unit: true, topic: true });

    const second = await ensureQuizSyllabusPath({
      examTitle: "mppsc assistant professor",
      unitTitle: "unit 2: rivers of mp",
      topicTitle: "narmada basin",
    });
    expect(second.subUnitId).toBe(first.subUnitId);
    expect(second.created).toEqual({ exam: false, unit: false, topic: false });

    const add1 = await addQuizQuestionsToTopic({
      subUnitId: first.subUnitId,
      questions: [
        {
          stem: "Where does the Narmada River originate?",
          options: { A: "Amarkantak", B: "Multai", C: "Janapav", D: "Mhow" },
          correctOptionKey: "A",
        },
      ],
    });
    expect(add1.insertedCount).toBe(1);
    expect(add1.skippedCount).toBe(0);

    const add2 = await addQuizQuestionsToTopic({
      subUnitId: first.subUnitId,
      skipDuplicates: true,
      questions: [
        {
          stem: "  where does the narmada river originate? ",
          options: { A: "Amarkantak", B: "Multai", C: "Janapav", D: "Mhow" },
          correctOptionKey: "A",
        },
      ],
    });
    expect(add2.insertedCount).toBe(0);
    expect(add2.skippedCount).toBe(1);
  });

  it("validates FOLIO_ADMIN_API_TOKEN Bearer auth safely", () => {
    process.env.FOLIO_ADMIN_API_TOKEN = "super-secret-folio-token-123456";
    expect(isValidAdminApiToken("Bearer super-secret-folio-token-123456")).toBe(true);
    expect(isValidAdminApiToken("Bearer wrong-token")).toBe(false);
    expect(isValidAdminApiToken(null)).toBe(false);
    delete process.env.FOLIO_ADMIN_API_TOKEN;
    expect(isValidAdminApiToken("Bearer super-secret-folio-token-123456")).toBe(false);
  });

  it("progresses SM-2 intervals and graduates REVIEW -> MASTERED at 3 consecutive correct answers", () => {
    const baseTime = new Date("2026-12-01T00:00:00.000Z");
    const s1 = computeNextSm2State({
      previous: { consecutiveCorrect: 0, repetitions: 0, intervalDays: 1, easeFactor: 2.5 },
      isCorrect: true,
      quality: 4,
      now: baseTime,
    });
    expect(s1.status).toBe("REVIEW");
    expect(s1.consecutiveCorrect).toBe(1);
    expect(s1.intervalDays).toBe(1);

    const s2 = computeNextSm2State({
      previous: {
        consecutiveCorrect: s1.consecutiveCorrect,
        repetitions: s1.repetitions,
        intervalDays: s1.intervalDays,
        easeFactor: s1.easeFactor,
      },
      isCorrect: true,
      quality: 4,
      now: baseTime,
    });
    expect(s2.status).toBe("REVIEW");
    expect(s2.consecutiveCorrect).toBe(2);
    expect(s2.intervalDays).toBe(6);

    const s3 = computeNextSm2State({
      previous: {
        consecutiveCorrect: s2.consecutiveCorrect,
        repetitions: s2.repetitions,
        intervalDays: s2.intervalDays,
        easeFactor: s2.easeFactor,
      },
      isCorrect: true,
      quality: 4,
      now: baseTime,
    });
    expect(s3.status).toBe("MASTERED");
    expect(s3.consecutiveCorrect).toBe(3);
    expect(s3.intervalDays).toBeGreaterThanOrEqual(6);

    // Missing resets back to REVIEW with streak 0 and eases lowered (floored at 1.3)
    const miss = computeNextSm2State({
      previous: {
        consecutiveCorrect: 3,
        repetitions: 3,
        intervalDays: 15,
        easeFactor: 1.4,
      },
      isCorrect: false,
      now: baseTime,
    });
    expect(miss.status).toBe("REVIEW");
    expect(miss.consecutiveCorrect).toBe(0);
    expect(miss.intervalDays).toBe(1);
    expect(miss.easeFactor).toBe(1.3);
  });

  it("captures mistakes in Error Notebook, supports negative marking, and graduates after 3 correct reviews", async () => {
    const db = getDb();
    await db.run(
      `INSERT INTO users (id, email, name, password_hash, system_role, status, preferences, created_at)
       VALUES ($1, $2, $3, $4, 'MEMBER', 'ACTIVE', '{}', $5)`,
      ["user-nb", "nb@folio.local", "Notebook User", "hash", new Date().toISOString()]
    );

    const graded = await gradeAndRecordQuizSubmission({
      userId: "user-nb",
      timeSpentSeconds: 45,
      negativeMarking: 0.25,
      answers: [
        { question_id: "q-1", selected_option_key: "A" }, // correct
        { question_id: "q-2", selected_option_key: "D" }, // wrong
      ],
    });
    expect(graded.score).toBe(0.75);
    expect(graded.captured_mistakes_count).toBe(1);

    const summary1 = await getErrorNotebookSummary("user-nb");
    expect(summary1.dueCount).toBe(1);
    expect(summary1.reviewCount).toBe(1);
    expect(summary1.masteredCount).toBe(0);

    const entries = await listErrorNotebookEntries({ userId: "user-nb", filter: "due" });
    expect(entries).toHaveLength(1);
    expect(entries[0].questionId).toBe("q-2");

    // Review q-2 correctly 3 times
    const r1 = await recordErrorNotebookReview({
      userId: "user-nb",
      questionId: "q-2",
      selectedOptionKey: "B",
    });
    expect(r1.isCorrect).toBe(true);
    expect(r1.status).toBe("REVIEW");
    expect(r1.consecutiveCorrect).toBe(1);

    const r2 = await recordErrorNotebookReview({
      userId: "user-nb",
      questionId: "q-2",
      selectedOptionKey: "B",
    });
    expect(r2.status).toBe("REVIEW");
    expect(r2.consecutiveCorrect).toBe(2);

    const r3 = await recordErrorNotebookReview({
      userId: "user-nb",
      questionId: "q-2",
      selectedOptionKey: "B",
    });
    expect(r3.status).toBe("MASTERED");
    expect(r3.graduatedToMastered).toBe(true);

    const summary2 = await getErrorNotebookSummary("user-nb");
    expect(summary2.reviewCount).toBe(0);
    expect(summary2.masteredCount).toBe(1);
  });

  it("filters quiz-linked notes by ACL and builds custom practice sessions preserving folder tree", async () => {
    const db = getDb();
    const now = new Date().toISOString();
    await db.run(
      `INSERT INTO repositories (id, slug, name, remote_url, branch, auth_type, sync_status, ignore_globs, enable_wikilinks, show_commit_author, created_at)
       VALUES ($1, $2, $3, $4, 'main', 'NONE', 'IDLE', '[]', 1, 0, $5)`,
      ["repo-acl", "acl-vault", "ACL Vault", "https://example.com/vault.git", now]
    );
    await db.run(
      `INSERT INTO repo_nodes (id, repository_id, path, parent_path, name, node_type, extension, title, frontmatter)
       VALUES
         ('n-allow', 'repo-acl', '01 - Unit/01 - Intro.md', '01 - Unit', '01 - Intro.md', 'FILE', '.md', '01 - Intro', '{"quiz_sub_unit_ids":["topic-1"]}'),
         ('n-noquiz', 'repo-acl', '01 - Unit/02 - Plain.md', '01 - Unit', '02 - Plain.md', 'FILE', '.md', '02 - Plain', '{}'),
         ('n-deny', 'repo-acl', '02 - Secret/01 - Hidden.md', '02 - Secret', '01 - Hidden.md', 'FILE', '.md', '01 - Hidden', '{"quiz_sub_unit_ids":["topic-1"]}')`,
      []
    );
    await db.run(
      `INSERT INTO access_rules (id, repository_id, principal_type, principal_id, scope_type, path_pattern, recursive, effect, permission, created_at)
       VALUES
         ('rule-1', 'repo-acl', 'AUTHENTICATED', NULL, 'FOLDER', '01 - Unit/**', 1, 'ALLOW', 'READ', $1)`,
      [now]
    );

    const memberCtx = {
      userId: "user-1",
      systemRole: "MEMBER" as const,
      groupIds: [],
      isAuthenticated: true,
    };

    const trees = await getAuthorizedQuizNotesTrees(memberCtx);
    const repo = trees.repos.find((r) => r.slug === "acl-vault");
    expect(repo).toBeDefined();
    expect(Object.keys(repo!.noteMetaMap)).toEqual(["01 - Unit/01 - Intro.md"]);
    expect(repo!.noteMetaMap["01 - Unit/01 - Intro.md"].questionCount).toBe(2);
    expect(repo!.tree[0].name).toBe("01 - Unit");

    const custom = await buildCustomPracticeSession({
      ctx: memberCtx,
      selections: [
        { repoSlug: "acl-vault", path: "01 - Unit/01 - Intro.md" },
        { repoSlug: "acl-vault", path: "02 - Secret/01 - Hidden.md" }, // must be blocked by ACL!
      ],
      count: 1,
      shuffle: false,
    });
    expect(custom.selectedNotes).toHaveLength(1);
    expect(custom.totalAvailable).toBe(2);
    expect(custom.returnedCount).toBe(1);
  });

  it("excludes configured folders like assets and templates from tree and search", () => {
    const excluded = ["assets", "templates", "08 Archive"];
    expect(isPathExcludedByFolders("MPPSC/assets/map.png", excluded)).toBe(true);
    expect(isPathExcludedByFolders("templates/daily.md", excluded)).toBe(true);
    expect(isPathExcludedByFolders("08 Archive/old.md", excluded)).toBe(true);
    expect(isPathExcludedByFolders("MPPSC/01 - Intro.md", excluded)).toBe(false);
  });
});

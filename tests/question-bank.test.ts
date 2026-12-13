import { beforeAll, describe, expect, it } from "vitest";

process.env.SQLITE_DB_PATH = ":memory:";

import { getDb } from "../src/lib/db";
import { backfillQuestionBankMetadata } from "../src/lib/db/quiz-backfill";
import {
  ensurePyqNotesSeedLoaded,
  normalizeQuestionBankMetadata,
} from "../src/lib/db/quiz-normalize";
import {
  getQuestionBankFacets,
  queryQuizQuestions,
} from "../src/lib/db/quiz-query-engine";

describe("Universal Global Question Bank, Backfill & Cross-Query", () => {
  beforeAll(async () => {
    const db = getDb();
    const now = new Date().toISOString();

    await db.run(
      `INSERT INTO users (id, email, name, password_hash, system_role, status, preferences, created_at)
       VALUES ($1, $2, $3, $4, 'MEMBER', 'ACTIVE', '{}', $5)`,
      ["qb-user-1", "qb@folio.local", "QB Learner", "hash", now]
    );

    // Repo + linked note for note_path backfill
    await db.run(
      `INSERT INTO repositories (id, slug, name, remote_url, branch, sync_status, created_at)
       VALUES ($1, $2, $3, $4, 'main', 'IDLE', $5)`,
      ["repo-1", "lifeos", "LifeOS", "https://example.com/repo.git", now]
    );
    await db.run(
      `INSERT INTO repo_nodes (id, repository_id, path, parent_path, name, node_type, title, frontmatter)
       VALUES ($1, $2, $3, $4, $5, 'FILE', $6, $7)`,
      [
        "node-shakes-1",
        "repo-1",
        "MPPSC/English/Shakespeare.md",
        "MPPSC/English",
        "Shakespeare.md",
        "William Shakespeare",
        JSON.stringify({ quiz_sub_unit_ids: ["topic-mppsc-shakes"] }),
      ]
    );

    // 3 Exams: MPPSC, UPESSC, PYQs
    await db.run(
      `INSERT INTO quiz_exams (id, slug, title, description, created_at)
       VALUES
         ('exam-mppsc', 'mppsc-eng', 'MPPSC Assistant Professor English', '', $1),
         ('exam-upessc', 'upessc-eng', 'UPESSC Assistant Professor', '', $1),
         ('exam-pyq', 'eng-pyqs', 'English Literature PYQs', '', $1)`,
      [now]
    );

    await db.run(
      `INSERT INTO quiz_units (id, exam_id, unit_number, title, order_index, created_at)
       VALUES
         ('unit-mppsc-1', 'exam-mppsc', 1, 'Unit 1: British Drama', 1, $1),
         ('unit-upessc-1', 'exam-upessc', 2, 'Unit 2: Renaissance Drama', 1, $1),
         ('unit-pyq-1', 'exam-pyq', 1, 'PYQ 2022 - Drama', 1, $1)`,
      [now]
    );

    await db.run(
      `INSERT INTO quiz_topics (id, unit_id, title, order_index, created_at)
       VALUES
         ('topic-mppsc-shakes', 'unit-mppsc-1', 'William Shakespeare', 1, $1),
         ('topic-upessc-shakes', 'unit-upessc-1', 'William Shakespeare', 1, $1),
         ('topic-pyq-shakes', 'unit-pyq-1', 'William Shakespeare', 1, $1)`,
      [now]
    );

    await db.run(
      `INSERT INTO quiz_questions (id, topic_id, unit_id, stem, option_a, option_b, option_c, option_d, correct_option_key, explanation, created_at)
       VALUES
         ('q-mppsc-1', 'topic-mppsc-shakes', 'unit-mppsc-1', 'MPPSC: Who says To be or not to be?', 'Hamlet', 'Othello', 'Macbeth', 'King Lear', 'A', 'From Hamlet Act 3 Scene 1.', $1),
         ('q-upessc-1', 'topic-upessc-shakes', 'unit-upessc-1', 'UPESSC: Who is the Moor of Venice?', 'Hamlet', 'Othello', 'Macbeth', 'King Lear', 'B', 'Othello is the Moor of Venice.', $1),
         ('q-pyq-1', 'topic-pyq-shakes', 'unit-pyq-1', 'PYQ 2022: Which play features Lady Macbeth?', 'Hamlet', 'Othello', 'Macbeth', 'King Lear', 'C', 'Lady Macbeth is in Macbeth.', $1)`,
      [now]
    );
  });

  it("backfills universal metadata, PYQ year, note_path, and tags", async () => {
    const db = getDb();
    const res = await backfillQuestionBankMetadata(db);
    expect(res.updatedCount).toBeGreaterThanOrEqual(3);

    const rows = await db.query<{
      id: string;
      subject: string | null;
      topic: string | null;
      exam_tag: string | null;
      question_type: string;
      year: number | null;
      note_path: string | null;
      folder_path: string | null;
    }>(
      `SELECT id, subject, topic, exam_tag, question_type, year, note_path, folder_path
       FROM quiz_questions
       WHERE id IN ('q-mppsc-1', 'q-upessc-1', 'q-pyq-1')
       ORDER BY id`
    );

    const byId = Object.fromEntries(rows.map((r) => [r.id, r]));

    expect(byId["q-mppsc-1"].subject).toBe("British Drama");
    expect(byId["q-mppsc-1"].topic).toBe("William Shakespeare");
    expect(byId["q-mppsc-1"].exam_tag).toBe("MPPSC");
    expect(byId["q-mppsc-1"].question_type).toBe("mcq");
    expect(byId["q-mppsc-1"].note_path).toBe("MPPSC/English/Shakespeare.md");
    expect(byId["q-mppsc-1"].folder_path).toBe("MPPSC/English");

    expect(byId["q-upessc-1"].exam_tag).toBe("UPESSC");
    expect(byId["q-upessc-1"].topic).toBe("William Shakespeare");

    expect(byId["q-pyq-1"].question_type).toBe("pyq");
    expect(byId["q-pyq-1"].year).toBe(2022);

    const tagsRes = await db.query<{ tag: string }>(
      `SELECT tag FROM quiz_question_tags WHERE question_id = 'q-mppsc-1'`
    );
    const tags = tagsRes.map((t) => t.tag);
    expect(tags).toContain("william-shakespeare");
    expect(tags).toContain("mppsc");
  });

  it("cross-queries by topic, exam, question_type, tags, and userStatus", async () => {
    const db = getDb();

    const allShakes = await queryQuizQuestions(
      "qb-user-1",
      { topics: ["William Shakespeare"] },
      db
    );
    expect(allShakes.totalAvailable).toBe(3);

    const mppscOnly = await queryQuizQuestions(
      "qb-user-1",
      { topics: ["William Shakespeare"], exams: ["MPPSC"] },
      db
    );
    expect(mppscOnly.totalAvailable).toBe(1);
    expect(mppscOnly.questions[0].id).toBe("q-mppsc-1");

    const upesscOnly = await queryQuizQuestions(
      "qb-user-1",
      { topics: ["William Shakespeare"], exams: ["UPESSC"] },
      db
    );
    expect(upesscOnly.totalAvailable).toBe(1);
    expect(upesscOnly.questions[0].id).toBe("q-upessc-1");

    const pyqOnly = await queryQuizQuestions(
      "qb-user-1",
      { topics: ["William Shakespeare"], questionTypes: ["pyq"] },
      db
    );
    expect(pyqOnly.totalAvailable).toBe(1);
    expect(pyqOnly.questions[0].id).toBe("q-pyq-1");

    const tagsAll = await queryQuizQuestions(
      "qb-user-1",
      { tags: ["mppsc", "william-shakespeare"], tagMatchMode: "all" },
      db
    );
    expect(tagsAll.totalAvailable).toBe(1);
    expect(tagsAll.questions[0].id).toBe("q-mppsc-1");

    // Simulate a missed attempt on q-upessc-1
    await db.run(
      `INSERT INTO quiz_attempts (id, user_id, question_id, selected_option_key, is_correct, time_spent_seconds, created_at)
       VALUES ('att-1', 'qb-user-1', 'q-upessc-1', 'A', 0, 12, $1)`,
      [new Date().toISOString()]
    );

    const missed = await queryQuizQuestions(
      "qb-user-1",
      { userStatus: "missed_before" },
      db
    );
    expect(missed.totalAvailable).toBe(1);
    expect(missed.questions[0].id).toBe("q-upessc-1");

    const unattempted = await queryQuizQuestions(
      "qb-user-1",
      { topics: ["William Shakespeare"], userStatus: "unattempted" },
      db
    );
    expect(unattempted.totalAvailable).toBe(2);
    expect(unattempted.questions.map((q) => q.id)).not.toContain("q-upessc-1");
  });

  it("returns accurate question bank facets", async () => {
    const db = getDb();
    const facets = await getQuestionBankFacets(db);
    expect(facets.totalQuestions).toBeGreaterThanOrEqual(3);
    expect(facets.exams.some((e) => e.value === "MPPSC" && e.count >= 1)).toBe(true);
    expect(facets.topics.some((t) => t.value === "William Shakespeare" && t.count >= 3)).toBe(
      true
    );
    expect(facets.questionTypes.some((qt) => qt.value === "pyq" && qt.count >= 1)).toBe(
      true
    );
  });

  it("normalizes abbreviated authors, duplicate subjects, numbered topics, and case drift idempotently", async () => {
    const db = getDb();
    const now = new Date().toISOString();

    await db.run(
      `INSERT INTO quiz_questions (
         id, topic_id, unit_id, stem, option_a, option_b, option_c, option_d,
         correct_option_key, subject, topic, exam_tag, paper, question_type, difficulty, source, year, created_at
       ) VALUES
         ('norm-1', NULL, NULL, 'Norm Q1', 'A', 'B', 'C', 'D', 'A', 'Literary Theory and Literary Criticism', 'J. Dryden', 'UPESSC', 'Paper 2', 'MCQ', 'Medium', 'UPESSC', NULL, $1),
         ('norm-2', NULL, NULL, 'Norm Q2', 'A', 'B', 'C', 'D', 'B', 'Geography & Reorganisation of Madhya Pradesh', '07 - Drainage System and Rivers of Madhya Pradesh', 'MPPSC', 'Paper 1 (MP GK)', 'mcq', 'medium', 'MPPSC', 2027, $1),
         ('norm-3', NULL, NULL, 'Norm Q3', 'A', 'B', 'C', 'D', 'C', 'WBPSC Clerkship', '2023 - Session I', 'PYQ', NULL, 'mcq', 'medium', 'PYQ', NULL, $1),
         ('norm-4', NULL, NULL, 'Norm Q4', 'A', 'B', 'C', 'D', 'D', 'British Poetry', 'S.T. Coleridge', 'UPESSC', 'Paper 2', 'mcq', 'medium', 'UPESSC', NULL, $1),
         ('norm-5', NULL, NULL, 'Norm Q5', 'A', 'B', 'C', 'D', 'A', 'New Literatures in English', 'A.M. Klein (Canadian)', 'UPESSC', 'Paper 2', 'mcq', 'medium', 'UPESSC', NULL, $1)`,
      [now]
    );

    const firstPass = await normalizeQuestionBankMetadata(db);
    expect(firstPass.updatedQuestionsCount).toBeGreaterThanOrEqual(3);

    const rows = await db.query<{
      id: string;
      subject: string;
      topic: string;
      exam_tag: string;
      paper: string | null;
      question_type: string;
      difficulty: string;
      year: number | null;
    }>(
      `SELECT id, subject, topic, exam_tag, paper, question_type, difficulty, year
       FROM quiz_questions WHERE id IN ('norm-1', 'norm-2', 'norm-3', 'norm-4', 'norm-5') ORDER BY id`
    );
    const byId = Object.fromEntries(rows.map((r) => [r.id, r]));

    expect(byId["norm-1"].subject).toBe("Literary Theory and Criticism");
    expect(byId["norm-1"].topic).toBe("John Dryden");
    expect(byId["norm-1"].question_type).toBe("mcq");
    expect(byId["norm-1"].difficulty).toBe("medium");

    expect(byId["norm-2"].subject).toBe("Madhya Pradesh Geography");
    expect(byId["norm-2"].topic).toBe("Drainage System and Rivers of Madhya Pradesh");

    expect(byId["norm-3"].topic).toBe("WBPSC Clerkship 2023");
    expect(byId["norm-3"].exam_tag).toBe("WBPSC");
    expect(byId["norm-3"].paper).toBe("Session I");
    expect(byId["norm-3"].question_type).toBe("pyq");
    expect(byId["norm-3"].year).toBe(2023);

    expect(byId["norm-4"].topic).toBe("Samuel Taylor Coleridge");
    expect(byId["norm-5"].topic).toBe("A.M. Klein");

    // Second pass should be a no-op (idempotent)
    const secondPass = await normalizeQuestionBankMetadata(db);
    expect(secondPass.updatedQuestionsCount).toBe(0);
    expect(secondPass.updatedTagsCount).toBe(0);
  });

  it("imports static PYQ seed idempotently and supports cross-exam topic queries", async () => {
    const db = getDb();
    const firstImport = await ensurePyqNotesSeedLoaded(db);
    expect(firstImport.totalSeed).toBe(1650);
    expect(firstImport.insertedCount).toBe(1650);

    const secondImport = await ensurePyqNotesSeedLoaded(db);
    expect(secondImport.insertedCount).toBe(0);

    const benJonsonPyqs = await queryQuizQuestions(
      "qb-user-1",
      { topics: ["Ben Jonson"], questionTypes: ["pyq"] },
      db
    );
    expect(benJonsonPyqs.totalAvailable).toBeGreaterThanOrEqual(30);

    const rpscJonson = await queryQuizQuestions(
      "qb-user-1",
      { exams: ["RPSC"], topics: ["Ben Jonson"], questionTypes: ["pyq"] },
      db
    );
    expect(rpscJonson.totalAvailable).toBeGreaterThanOrEqual(1);
  });
});

import fs from "node:fs";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";

process.env.SQLITE_DB_PATH = ":memory:";

import { getDb } from "../src/lib/db";
import { isValidAdminApiToken } from "../src/lib/auth/api-token";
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
});

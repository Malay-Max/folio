import { beforeAll, describe, expect, it } from "vitest";

process.env.SQLITE_DB_PATH = ":memory:";

import { getDb } from "../src/lib/db";
import {
  getExamSyllabusTree,
  listSyllabusExams,
  mergeSyllabusEntities,
  queryRelationalSyllabus,
  updateSyllabusNode,
  upsertSyllabusExam,
} from "../src/lib/db/syllabus-queries";

describe("Relational Exam Syllabus Hub & Cross-Exam Overlaps", () => {
  beforeAll(async () => {
    const db = getDb();
    const now = new Date().toISOString();
    await db.run(
      `INSERT INTO quiz_questions (
         id, topic_id, unit_id, stem, option_a, option_b, option_c, option_d,
         correct_option_key, topic, exam_tag, question_type, difficulty, created_at
       ) VALUES (
         'q-eliot-1', NULL, NULL,
         'In which section of The Waste Land does Tiresias appear?',
         'The Burial of the Dead', 'A Game of Chess', 'The Fire Sermon', 'What the Thunder Said',
         'C', 'T.S. Eliot', 'UPESSC', 'mcq', 'medium', $1
       )`,
      [now]
    );
    await db.run(
      `INSERT INTO quiz_question_tags (question_id, tag) VALUES ('q-eliot-1', 'the-waste-land')`
    );
  });

  it("starts empty without auto-importing legacy quiz dumps", async () => {
    const db = getDb();
    const exams = await listSyllabusExams({}, db);
    expect(exams).toHaveLength(0);
  });

  it("upserts multiple exams and links shared authors & prescribed texts relationally", async () => {
    const db = getDb();

    await upsertSyllabusExam(
      {
        title: "MPPSC Assistant Professor (English)",
        shortName: "MPPSC English",
        category: "Assistant Professor",
        units: [
          {
            paper: "Paper 2",
            unitNumber: 1,
            title: "Unit 1: Chaucer to Shakespeare",
            subunits: [
              {
                title: "Spenser",
                entityType: "author",
                items: ["Faerie Queen Book -One"],
              },
            ],
          },
          {
            paper: "Paper 2",
            unitNumber: 5,
            title: "Unit 5: Modern British Literature",
            subunits: [
              {
                title: "TS Eliot",
                entityType: "author",
                items: ["The Waste Land"],
              },
            ],
          },
        ],
      },
      db
    );

    await upsertSyllabusExam(
      {
        title: "UPESSC Assistant Professor (English)",
        shortName: "UPESSC English",
        category: "Assistant Professor",
        units: [
          {
            paper: "Paper 2",
            unitNumber: 4,
            title: "Unit 4: British Poetry",
            subunits: [
              {
                title: "E. Spenser",
                entityType: "author",
                items: ["The Faerie Queene Book I"],
              },
              {
                title: "T.S. Eliot",
                entityType: "author",
                items: ["The Love Song of J. Alfred Prufrock", "The Waste Land"],
              },
            ],
          },
        ],
      },
      db
    );

    const exams = await listSyllabusExams({}, db);
    expect(exams).toHaveLength(2);
    expect(exams.every((e) => e.sharedEntityCount >= 2)).toBe(true);

    const upesscTree = await getExamSyllabusTree(
      "upessc-assistant-professor-english",
      {},
      db
    );
    expect(upesscTree).not.toBeNull();
    const poetryUnit = upesscTree!.units[0];
    const eliotSub = poetryUnit.subunits.find((s) => s.title === "T.S. Eliot");
    expect(eliotSub).toBeDefined();
    expect(eliotSub!.alsoIn.some((p) => p.shortName === "MPPSC English")).toBe(true);

    const wasteLand = eliotSub!.items.find(
      (i) => i.displayLabel === "The Waste Land"
    );
    expect(wasteLand).toBeDefined();
    expect(wasteLand!.alsoIn.some((p) => p.shortName === "MPPSC English")).toBe(true);
    expect(wasteLand!.questionCount).toBe(1);

    const faerie = poetryUnit.subunits
      .find((s) => s.title === "E. Spenser")!
      .items.find((i) => i.displayLabel === "The Faerie Queene Book I");
    expect(faerie!.alsoIn.some((p) => p.shortName === "MPPSC English")).toBe(true);

    // Reverse check: MPPSC sees UPESSC overlap on The Waste Land
    const mppscTree = await getExamSyllabusTree(
      "mppsc-assistant-professor-english",
      {},
      db
    );
    const mppscEliot = mppscTree!.units[1].subunits[0];
    expect(mppscEliot.alsoIn.some((p) => p.shortName === "UPESSC English")).toBe(true);
    expect(mppscEliot.items[0].alsoIn.some((p) => p.shortName === "UPESSC English")).toBe(
      true
    );
  });

  it("queries cross-exam overlaps and supports granular updates + entity merges", async () => {
    const db = getDb();

    const shared = await queryRelationalSyllabus(
      { q: "Waste Land", minExamCount: 2 },
      db
    );
    expect(shared.totalMatching).toBe(1);
    expect(shared.entities[0].name).toBe("The Waste Land");
    expect(shared.entities[0].examCount).toBe(2);
    expect(shared.entities[0].placements).toHaveLength(2);

    // Attach Literary Criticism concept to both via updateSyllabusNode and merge aliases
    await updateSyllabusNode(
      {
        action: "upsert_unit",
        examIdOrSlug: "mppsc-assistant-professor-english",
        unit: {
          paper: "Paper 2",
          unitNumber: 6,
          title: "Unit 6: Literary Theory",
          subunits: [{ title: "Deconstruction", entityType: "concept" }],
        },
      },
      db
    );

    await updateSyllabusNode(
      {
        action: "upsert_unit",
        examIdOrSlug: "upessc-assistant-professor-english",
        unit: {
          paper: "Paper 2",
          unitNumber: 5,
          title: "Unit 5: Criticism",
          subunits: [{ title: "Derrida Deconstruction", entityType: "concept" }],
        },
      },
      db
    );

    const merged = await mergeSyllabusEntities(
      "derrida-deconstruction",
      "deconstruction",
      db
    );
    expect(merged.mergedInto.slug).toBe("deconstruction");

    const checkDecon = await queryRelationalSyllabus(
      { q: "Deconstruction", minExamCount: 2 },
      db
    );
    expect(checkDecon.totalMatching).toBe(1);
    expect(checkDecon.entities[0].examCount).toBe(2);
  });
});

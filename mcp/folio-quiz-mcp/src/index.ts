import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";

function getConfig() {
  const apiUrl = (process.env.FOLIO_API_URL || "").replace(/\/+$/, "");
  const token = process.env.FOLIO_ADMIN_API_TOKEN || "";
  if (!apiUrl || !token) {
    throw new Error(
      "FOLIO_API_URL and FOLIO_ADMIN_API_TOKEN environment variables are required."
    );
  }
  return { apiUrl, token };
}

async function folioFetch<T>(
  path: string,
  init: RequestInit = {}
): Promise<T> {
  const { apiUrl, token } = getConfig();
  const res = await fetch(`${apiUrl}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      Accept: "application/json",
      ...(init.headers || {}),
    },
  });
  const text = await res.text();
  let parsed: unknown = null;
  try {
    parsed = text ? JSON.parse(text) : {};
  } catch {
    parsed = { raw: text };
  }
  if (!res.ok) {
    throw new Error(
      `Folio API error (${res.status} ${res.statusText}): ${JSON.stringify(parsed)}`
    );
  }
  return parsed as T;
}

interface SyllabusResponse {
  exams: Array<{
    id: string;
    title: string;
    slug: string;
    description: string;
    units: Array<{
      id: string;
      unitNumber: number;
      title: string;
      paper: string | null;
      orderIndex: number;
      topics: Array<{
        id: string;
        title: string;
        orderIndex: number;
        prescribedTexts: string[];
        questionCount: number;
      }>;
    }>;
  }>;
}

const server = new McpServer({
  name: "folio-quiz",
  version: "1.0.0",
});

server.tool(
  "list_exams",
  "List all exams in Folio along with unit, topic, and question counts.",
  {},
  async () => {
    const data = await folioFetch<SyllabusResponse>("/api/quizzes/syllabus");
    const exams = data.exams.map((ex) => {
      const unitCount = ex.units.length;
      const subUnitCount = ex.units.reduce((a, u) => a + u.topics.length, 0);
      const questionCount = ex.units.reduce(
        (a, u) =>
          a + u.topics.reduce((ta, t) => ta + (t.questionCount || 0), 0),
        0
      );
      return {
        id: ex.id,
        title: ex.title,
        slug: ex.slug,
        description: ex.description,
        unitCount,
        subUnitCount,
        questionCount,
      };
    });
    return {
      content: [{ type: "text", text: JSON.stringify({ exams }, null, 2) }],
    };
  }
);

server.tool(
  "get_exam_syllabus",
  "Return the complete Exam -> Unit -> Topic (subUnit) tree with UUIDs and question counts.",
  {
    examId: z.string().min(1).describe("UUID of the exam"),
  },
  async ({ examId }) => {
    const data = await folioFetch<SyllabusResponse>("/api/quizzes/syllabus");
    const exam = data.exams.find((e) => e.id === examId);
    if (!exam) {
      throw new Error(`Exam not found: ${examId}`);
    }
    return {
      content: [{ type: "text", text: JSON.stringify(exam, null, 2) }],
    };
  }
);

server.tool(
  "ensure_syllabus_path",
  "Create or resolve Exam -> Unit -> Topic in Folio and return the subUnitId UUID.",
  {
    examTitle: z.string().min(1),
    examDescription: z.string().optional(),
    paper: z.string().nullable().optional(),
    unitTitle: z.string().min(1),
    unitNumber: z.number().int().optional(),
    topicTitle: z.string().min(1),
    prescribedTexts: z.array(z.string()).optional(),
  },
  async (args) => {
    const result = await folioFetch("/api/admin/quizzes/ensure-path", {
      method: "POST",
      body: JSON.stringify(args),
    });
    return {
      content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
    };
  }
);

server.tool(
  "list_questions",
  "Fetch questions for a specific topic (subUnitId), optionally filtered by search substring.",
  {
    subUnitId: z.string().min(1).describe("UUID of the topic (sub-unit)"),
    limit: z.number().int().min(1).max(200).optional(),
    search: z.string().optional(),
  },
  async ({ subUnitId, limit = 50, search }) => {
    const params = new URLSearchParams({
      subUnitIds: subUnitId,
      shuffle: "false",
      limit: String(limit),
    });
    if (search) params.set("search", search);
    const result = await folioFetch(`/api/quizzes/quiz?${params.toString()}`);
    return {
      content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
    };
  }
);

server.tool(
  "add_questions",
  "Insert 1 to 200 MCQs into Folio. Either provide a legacy subUnitId OR universal metadata (subject, topic, examTag, tags, notePath, etc.) to add directly to the global question bank.",
  {
    subUnitId: z.string().min(1).optional(),
    skipDuplicates: z.boolean().optional(),
    subject: z.string().nullable().optional(),
    topic: z.string().nullable().optional(),
    examTag: z.string().nullable().optional(),
    paper: z.string().nullable().optional(),
    questionType: z.string().nullable().optional(),
    difficulty: z.string().nullable().optional(),
    source: z.string().nullable().optional(),
    year: z.number().int().nullable().optional(),
    notePath: z.string().nullable().optional(),
    folderPath: z.string().nullable().optional(),
    tags: z.array(z.string()).optional(),
    questions: z
      .array(
        z.object({
          stem: z.string().min(1),
          options: z.union([
            z.array(z.object({ key: z.string(), text: z.string() })),
            z.object({
              A: z.string(),
              B: z.string(),
              C: z.string(),
              D: z.string(),
            }),
          ]),
          correctOptionKey: z.enum(["A", "B", "C", "D"]),
          explanation: z.string().nullable().optional(),
          subject: z.string().nullable().optional(),
          topic: z.string().nullable().optional(),
          examTag: z.string().nullable().optional(),
          paper: z.string().nullable().optional(),
          questionType: z.string().nullable().optional(),
          difficulty: z.string().nullable().optional(),
          source: z.string().nullable().optional(),
          year: z.number().int().nullable().optional(),
          notePath: z.string().nullable().optional(),
          folderPath: z.string().nullable().optional(),
          tags: z.array(z.string()).optional(),
        })
      )
      .min(1)
      .max(200),
  },
  async (args) => {
    const result = await folioFetch("/api/admin/quizzes/questions", {
      method: "POST",
      body: JSON.stringify(args),
    });
    return {
      content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
    };
  }
);

server.tool(
  "get_question_facets",
  "List available exams, subjects, topics, tags, difficulties, and question types with counts from Folio's Universal Question Bank.",
  {},
  async () => {
    const result = await folioFetch("/api/quizzes/query?facets=1");
    return {
      content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
    };
  }
);

server.tool(
  "query_questions",
  "Cross-query Folio's Universal Question Bank by exams, subjects, topics, tags, questionTypes, difficulties, years, notePaths, or search keyword.",
  {
    exams: z.array(z.string()).optional(),
    subjects: z.array(z.string()).optional(),
    topics: z.array(z.string()).optional(),
    papers: z.array(z.string()).optional(),
    tags: z.array(z.string()).optional(),
    tagMatchMode: z.enum(["any", "all"]).optional(),
    questionTypes: z.array(z.string()).optional(),
    difficulties: z.array(z.string()).optional(),
    years: z.array(z.number().int()).optional(),
    notePaths: z.array(z.string()).optional(),
    folderPaths: z.array(z.string()).optional(),
    search: z.string().optional(),
    limit: z.number().int().min(1).max(500).optional(),
    shuffle: z.boolean().optional(),
  },
  async (args) => {
    const result = await folioFetch("/api/quizzes/query", {
      method: "POST",
      body: JSON.stringify(args),
    });
    return {
      content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
    };
  }
);

server.tool(
  "normalize_questions",
  "Idempotently normalize all existing MCQs in Folio's Universal Question Bank (subjects, topics, exam tags, papers, difficulties, question types, and tags).",
  {},
  async () => {
    const result = await folioFetch("/api/admin/quizzes/normalize", {
      method: "POST",
    });
    return {
      content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
    };
  }
);

server.tool(
  "list_syllabus_exams",
  "List all exam syllabi in Folio's Relational Syllabus Hub (unscoped across all users), including unit, topic, entity, and cross-exam shared counts.",
  {
    includeUnpublished: z.boolean().optional(),
  },
  async ({ includeUnpublished }) => {
    const qs = includeUnpublished ? "?includeUnpublished=1" : "";
    const result = await folioFetch(`/api/syllabus${qs}`);
    return {
      content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
    };
  }
);

server.tool(
  "get_syllabus_exam",
  "Fetch the complete relational syllabus tree (Papers -> Units -> Subunits -> Prescribed Texts/Concepts) for an exam by slug or ID, including cross-exam alsoIn overlaps and live MCQ counts.",
  {
    examSlugOrId: z.string().min(1),
    includeUnpublished: z.boolean().optional(),
  },
  async ({ examSlugOrId, includeUnpublished }) => {
    const qs = includeUnpublished ? "?includeUnpublished=1" : "";
    const result = await folioFetch(
      `/api/syllabus/${encodeURIComponent(examSlugOrId)}${qs}`
    );
    return {
      content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
    };
  }
);

server.tool(
  "query_syllabus",
  "Query Folio's Relational Syllabus Hub across all exams by keyword, examSlugs, entityTypes (author, text, concept, unit_theme, topic), minExamCount (e.g. 2 for shared items), or paper.",
  {
    q: z.string().optional(),
    examSlugs: z.array(z.string()).optional(),
    entityTypes: z
      .array(z.enum(["author", "text", "concept", "unit_theme", "topic"]))
      .optional(),
    minExamCount: z.number().int().min(1).max(50).optional(),
    paper: z.string().optional(),
    limit: z.number().int().min(1).max(300).optional(),
    includeUnpublished: z.boolean().optional(),
  },
  async (args) => {
    const result = await folioFetch("/api/syllabus/query", {
      method: "POST",
      body: JSON.stringify(args),
    });
    return {
      content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
    };
  }
);

const syllabusEntityTypeSchema = z.enum([
  "author",
  "text",
  "concept",
  "unit_theme",
  "topic",
]);

const syllabusItemSchema = z.object({
  name: z.string().min(1),
  entitySlug: z.string().optional(),
  entityType: syllabusEntityTypeSchema.optional(),
  role: z.enum(["prescribed_text", "concept", "author", "subtopic"]).optional(),
  displayLabel: z.string().optional(),
  aliases: z.array(z.string()).optional(),
  queryFilter: z.record(z.unknown()).nullable().optional(),
});

const syllabusSubunitSchema = z.object({
  id: z.string().optional(),
  title: z.string().min(1),
  notes: z.string().optional(),
  orderIndex: z.number().int().optional(),
  entityName: z.string().optional(),
  entitySlug: z.string().optional(),
  entityType: syllabusEntityTypeSchema.optional(),
  aliases: z.array(z.string()).optional(),
  queryFilter: z.record(z.unknown()).nullable().optional(),
  items: z.array(z.union([z.string().min(1), syllabusItemSchema])).optional(),
});

const syllabusUnitSchema = z.object({
  id: z.string().optional(),
  paper: z.string().nullable().optional(),
  unitNumber: z.number().int().optional(),
  title: z.string().min(1),
  description: z.string().optional(),
  orderIndex: z.number().int().optional(),
  entityName: z.string().optional(),
  entitySlug: z.string().optional(),
  entityType: syllabusEntityTypeSchema.optional(),
  subunits: z.array(syllabusSubunitSchema).optional(),
});

server.tool(
  "upsert_syllabus_exam",
  "Create or update an official Exam Syllabus (Units -> Subunits -> Prescribed Texts/Concepts) in Folio's Relational Syllabus Hub. Shared canonical entities automatically link across exams.",
  {
    id: z.string().optional(),
    slug: z.string().optional(),
    title: z.string().min(1),
    shortName: z.string().optional(),
    category: z.string().optional(),
    description: z.string().optional(),
    isPublished: z.boolean().optional(),
    sortOrder: z.number().int().optional(),
    replaceUnits: z.boolean().optional(),
    units: z.array(syllabusUnitSchema),
  },
  async (args) => {
    const result = await folioFetch("/api/admin/syllabus", {
      method: "POST",
      body: JSON.stringify(args),
    });
    return {
      content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
    };
  }
);

server.tool(
  "update_syllabus",
  "Granularly update Folio's Relational Syllabus Hub: update/delete exam, upsert/delete unit or subunit, attach/remove item, update canonical entity aliases/parent/queryFilter, or merge duplicate entities across exams.",
  {
    action: z.enum([
      "update_exam",
      "delete_exam",
      "upsert_unit",
      "delete_unit",
      "upsert_subunit",
      "delete_subunit",
      "attach_item",
      "remove_item",
      "update_entity",
      "merge_entities",
    ]),
    examIdOrSlug: z.string().optional(),
    title: z.string().optional(),
    shortName: z.string().optional(),
    category: z.string().optional(),
    description: z.string().optional(),
    isPublished: z.boolean().optional(),
    sortOrder: z.number().int().optional(),
    unitId: z.string().optional(),
    unit: syllabusUnitSchema.optional(),
    subunitId: z.string().optional(),
    subunit: syllabusSubunitSchema.optional(),
    itemId: z.string().optional(),
    item: syllabusItemSchema.optional(),
    entityIdOrSlug: z.string().optional(),
    name: z.string().optional(),
    entityType: syllabusEntityTypeSchema.optional(),
    parentEntitySlug: z.string().nullable().optional(),
    aliases: z.array(z.string()).optional(),
    queryFilter: z.record(z.unknown()).nullable().optional(),
    sourceEntity: z.string().optional(),
    targetEntity: z.string().optional(),
  },
  async (args) => {
    const result = await folioFetch("/api/admin/syllabus", {
      method: "PATCH",
      body: JSON.stringify(args),
    });
    return {
      content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
    };
  }
);

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((err) => {
  console.error("folio-quiz-mcp fatal error:", err);
  process.exit(1);
});

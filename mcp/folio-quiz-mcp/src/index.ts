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
  "Insert 1 to 200 MCQs into a Folio topic (subUnitId) with optional duplicate-stem skipping.",
  {
    subUnitId: z.string().min(1),
    skipDuplicates: z.boolean().optional(),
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

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((err) => {
  console.error("folio-quiz-mcp fatal error:", err);
  process.exit(1);
});

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { getDb, type DbClient } from "./index";

export function slugifyTag(input: string): string {
  return input
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
}

const SUBJECT_ALIASES: Record<string, string> = {
  "literary theory and literary criticism": "Literary Theory and Criticism",
  "literary theory and criticism": "Literary Theory and Criticism",
  "geography & reorganisation of madhya pradesh": "Madhya Pradesh Geography",
  "information and communication technology (ict)": "Information and Communication Technology",
  "literature and society in the following periods": "Literature and Society",
  "unit: imported chapters": "Physical Geography",
  "imported chapters": "Physical Geography",
  "indian constitution & polity": "Indian Constitution and Economy",
  "environment & ecology": "People and Environment",
};

const TOPIC_ALIASES: Record<string, string> = {
  "e. spenser": "Edmund Spenser",
  "spenser": "Edmund Spenser",
  "g. chaucer": "Geoffrey Chaucer",
  "chaucer": "Geoffrey Chaucer",
  "j. dryden": "John Dryden",
  "dryden": "John Dryden",
  "j. milton": "John Milton",
  "milton": "John Milton",
  "a. pope": "Alexander Pope",
  "pope": "Alexander Pope",
  "a. tennyson": "Alfred Tennyson",
  "tennyson": "Alfred Tennyson",
  "s.t. coleridge": "Samuel Taylor Coleridge",
  "coleridge": "Samuel Taylor Coleridge",
  "p.b. shelley": "Percy Bysshe Shelley",
  "w. congreve": "William Congreve",
  "w. wordsworth": "William Wordsworth",
  "dr johnson": "Samuel Johnson",
  "dr. samuel johnson": "Samuel Johnson",
  "e. hemingway": "Ernest Hemingway",
  "h. melville": "Herman Melville",
  "h.d. thoreau": "Henry David Thoreau",
  "n. hawthorne": "Nathaniel Hawthorne",
  "r.w. emerson": "Ralph Waldo Emerson",
  "r.n. tagore": "Rabindranath Tagore",
  "tagore": "Rabindranath Tagore",
  "m.k. gandhi": "Mahatma Gandhi",
  "swami vivekanand": "Swami Vivekananda",
  "a.k. ramanujan": "A.K. Ramanujan",
  "d.h. lawrence": "D.H. Lawrence",
  "i.a. richards": "I.A. Richards",
  "f.r. leavis": "F.R. Leavis",
  "t.s. eliot": "T.S. Eliot",
  "w.b. yeats": "W.B. Yeats",
  "w.h. auden": "W.H. Auden",
  "marlowe": "Christopher Marlowe",
  "bacon": "Francis Bacon",
  "narayan": "R.K. Narayan",
  "browning": "Robert Browning",
  "keats": "John Keats",
  "aristotle": "Aristotle",
  "psycho-analytical criticism": "Psychoanalytic Criticism",
  "background: history of the period, political movement and social movements, the revival of learning, renaissance, humanism, prominent writers of the age, their life and works, origin of the drama, miracle and mystery plays":
    "Renaissance & Medieval Drama Background",
  "indian geography (general)": "Indian Geography",
  "indian political system : legislative executive and judiciary": "Indian Political System",
  "major events & current affairs : national/international": "National & International Current Affairs",
  "ict : meaning, advantages and disadvantages": "ICT Fundamentals",
  "teaching : nature, objectives, need, methods evaluation and factor affecting teaching":
    "Teaching Nature, Objectives & Evaluation",
  "research : meaning and methods": "Research Meaning & Methods",
  "origin of universe and solar system": "Origin of Universe and Solar System",
  "indian national movement (1857-1950)": "Indian National Movement (1857–1950)",
  "the rise of the novel and prose": "The Rise of the Novel and Prose",
  "neo-classical period": "Neoclassical Period",
  "romantic period": "Romantic Period",
  "people & environment interaction": "People & Environment Interaction",
  "environmental depredation : cause & solution": "Environmental Degradation & Solutions",
  "national and international affairs for better environment": "Environmental Treaties & Affairs",
  "environmental control": "Environmental Control",
  "basics of internet & e-mailing": "Internet & E-mailing",
  "general abbreviation and terminology": "ICT Abbreviations & Terminology",
  "preamble, fundamental rights and directive principles":
    "Preamble, Fundamental Rights & DPSP",
  "election commission and public service commission":
    "Election Commission & Public Service Commissions",
  "population, poverty, unemployment; planning and development; income tax":
    "Population, Poverty, Planning & Income Tax",
  "agriculture, industry, trade; money, currency, banking and capital market":
    "Agriculture, Industry, Money & Banking",
  "personalities in news": "Personalities in News",
  "sports news": "Sports News",
  "current research in the field of science": "Current Research in Science",
  "stylistics and literary criticism, discourse analysis, elt & esp":
    "Stylistics, Discourse Analysis, ELT & ESP",
  "chomsky's transformational and generative grammar and leech's communicative grammar":
    "Transformational & Communicative Grammar",
  "saussure's concept of linguistic sign, immutability and mutability of sign":
    "Saussurean Sign: Immutability & Mutability",
  "english morphology and syntax": "English Morphology & Syntax",
  "speech mechanism and phonemes in english": "Speech Mechanism & English Phonemes",
  "consonant clusters, syllables and word stress": "Syllables, Consonant Clusters & Word Stress",
  "scope and branches of linguistics": "Scope & Branches of Linguistics",
  "language varieties and language change": "Language Varieties & Change",
  "properties of human language": "Properties of Human Language",
};

const BENGALI_TOPIC_TAGS: Record<string, string[]> = {
  "সৌরজগৎ": ["solar-system", "physical-geography"],
  "গ্রহরূপে পৃথিবী": ["earth-as-planet", "physical-geography"],
  "বায়ুমণ্ডলের বিভিন্ন স্তর": ["atmosphere-layers", "physical-geography"],
  "বিভিন্ন প্রকার শিলা": ["rocks", "physical-geography"],
  "বিশ্বের ভূগোল ও অন্যান্য": ["world-geography", "physical-geography"],
  "ভূমিরূপ : পর্বত, মালভূমি ও সমভূমি": ["landforms", "physical-geography"],
  "ভারত পরিচিতি": ["india-overview", "indian-geography"],
  "ভারতের ভূপ্রকৃতি": ["physiography-of-india", "indian-geography"],
  "ভারতের নদ নদী": ["indian-rivers", "indian-geography"],
  "ভারতের জলবায়ু": ["indian-climate", "indian-geography"],
  "ভারতের মৃত্তিকা": ["indian-soils", "indian-geography"],
  "ভারতের স্বাভাবিক উদ্ভিদ ও অরণ্য": ["natural-vegetation-forests", "indian-geography"],
  "ভারতের কৃষি ও জলসেচ": ["indian-agriculture-irrigation", "indian-geography"],
  "ভারতের খনিজ ও শক্তি সম্পদ": ["minerals-energy-resources", "indian-geography"],
  "নদী, হিমবাহ ও বায়ুর কাজ": ["landforms", "rivers-glaciers-wind", "physical-geography"],
  "ভারত ও ভারতের বাইরে সংগঠিত বিপ্লবী আন্দোলন": ["revolutionary-movement", "indian-history", "pyq"],
};

const NEW_LIT_REGION_TAGS: Array<[RegExp, string]> = [
  [/\s*\(African & Caribbean\)\s*$/i, "african-caribbean-literature"],
  [/\s*\(Canadian\)\s*$/i, "canadian-literature"],
  [/\s*\(Australian & New Zealand\)\s*$/i, "australian-nz-literature"],
];

export function normalizeExamTag(rawExam: string | null | undefined, contextText?: string | null): string {
  const combined = `${rawExam || ""} ${contextText || ""}`.toLowerCase();
  if (combined.includes("ugc-net") || combined.includes("ugc net") || combined.includes("nta net")) {
    return "UGC-NET";
  }
  if (combined.includes("uphesc")) return "UPHESC";
  if (combined.includes("upessc")) return "UPESSC";
  if (combined.includes("mppsc")) return "MPPSC";
  if (combined.includes("wbpsc")) return "WBPSC";
  if (combined.includes("rpsc")) return "RPSC";
  if (combined.includes("cgpsc")) return "CGPSC";
  if (combined.includes("uppsc")) return "UPPSC";
  if (combined.includes("ukpsc")) return "UKPSC";
  if (combined.includes("hpsc")) return "HPSC";
  if (combined.includes("dsssb")) return "DSSSB";
  if (combined.includes("kvs")) return "KVS";
  if (combined.includes("nvs")) return "NVS";
  if (combined.includes("emrs")) return "EMRS";
  if (combined.includes("prt / tgt / pgt") || combined.includes("prt/tgt/pgt")) return "TGT-PGT";
  if (combined.includes("upsc")) return "UPSC";
  const cleaned = (rawExam || "").trim();
  if (!cleaned || cleaned.toLowerCase() === "pyq" || cleaned.toLowerCase() === "pyqs") {
    return "PYQ";
  }
  return cleaned;
}

export function normalizePaper(rawPaper: string | null | undefined): string | null {
  if (!rawPaper) return null;
  const trimmed = rawPaper.trim();
  if (!trimmed) return null;
  if (/^paper\s*[-–—]?\s*(?:1|i)\b/i.test(trimmed)) {
    if (/mp\s*gk/i.test(trimmed)) return "Paper 1 (MP GK)";
    return "Paper 1";
  }
  if (/^paper\s*[-–—]?\s*(?:2|ii)\b/i.test(trimmed)) return "Paper 2";
  if (/^paper\s*[-–—]?\s*(?:3|iii)\b/i.test(trimmed)) return "Paper 3";
  return trimmed;
}

export function normalizeSubject(rawSubject: string | null | undefined): string {
  let s = (rawSubject || "").trim();
  s = s.replace(/^unit\s*[-–—]?\s*(?:\d+|[ivx]+)?\s*[:.\-–—]\s*/i, "").trim();
  s = s.replace(/\.+$/, "").trim();
  const alias = SUBJECT_ALIASES[s.toLowerCase()];
  return alias || s || "General";
}

export function normalizeDifficulty(rawDiff: string | null | undefined): string {
  const d = (rawDiff || "").trim().toLowerCase();
  if (d === "easy" || d === "beginner") return "easy";
  if (d === "hard" || d === "advanced") return "hard";
  return "medium";
}

export function normalizeQuestionType(
  rawType: string | null | undefined,
  contextText?: string | null
): string {
  const qt = (rawType || "").trim().toLowerCase();
  const ctx = (contextText || "").toLowerCase();
  if (
    qt === "pyq" ||
    ctx.includes("বিগত বছরের") ||
    /20\d{2}\s*-\s*session/i.test(ctx) ||
    ctx.includes("pyq")
  ) {
    return "pyq";
  }
  return "mcq";
}

export function normalizeTopic(rawTopic: string | null | undefined): {
  topic: string;
  extraTags: string[];
} {
  let t = (rawTopic || "").trim();
  const extraTags: string[] = [];

  if (!t) return { topic: "General", extraTags };

  // Check Bengali PYQ suffix before stripping
  if (/\(বিগত বছরের প্রশ্নোত্তর\)/.test(t)) {
    t = t.replace(/\s*\(বিগত বছরের প্রশ্নোত্তর\)\s*/g, "").trim();
    extraTags.push("pyq");
  }

  // Extract region tags from New Literatures parentheticals
  for (const [pattern, tag] of NEW_LIT_REGION_TAGS) {
    if (pattern.test(t)) {
      t = t.replace(pattern, "").trim();
      extraTags.push(tag);
    }
  }

  // Handle WBPSC Clerkship session topics: "2023 - Session I" -> "WBPSC Clerkship 2023"
  const sessionMatch = t.match(/^(20\d{2})\s*-\s*(Session\s+[IVX]+)$/i);
  if (sessionMatch) {
    extraTags.push(slugifyTag(sessionMatch[2]), "wbpsc-clerkship", "pyq");
    return { topic: "WBPSC Clerkship 2023", extraTags };
  }

  // Check aliases BEFORE stripping prefixes so author initials like "A. Pope" or "S.T. Coleridge" are preserved/expanded
  const preCleaned = t.replace(/\.+$/, "").trim();
  const preAlias = TOPIC_ALIASES[t.toLowerCase()] || TOPIC_ALIASES[preCleaned.toLowerCase()];
  if (preAlias) {
    t = preAlias;
  } else {
    // Strip leading syllabus numbering / letter prefixes ("01 - ", "2. ", "A. ", "(c) ")
    // Note: require whitespace after single-letter prefix so "A.M. Klein" / "P.K. Page" are untouched
    t = t
      .replace(/^(?:\d+\s*[-–—.]\s*|[A-Z]\.\s+(?![A-Z]\.)|\([a-z0-9]+\)\s+)/i, "")
      .replace(/\.+$/, "")
      .trim();

    const postAlias = TOPIC_ALIASES[t.toLowerCase()];
    if (postAlias) {
      t = postAlias;
    }
  }

  if (BENGALI_TOPIC_TAGS[t]) {
    extraTags.push(...BENGALI_TOPIC_TAGS[t]);
  }

  return { topic: t || "General", extraTags };
}

export function extractYearFromText(text: string): number | null {
  const m = text.match(/\b(19\d{2}|20[0-3]\d)\b/);
  return m ? Number(m[1]) : null;
}

export function buildCanonicalTags(input: {
  examTag: string;
  subject: string;
  topic: string;
  questionType: string;
  year: number | null;
  paper: string | null;
  extraTags?: string[];
}): string[] {
  const raw = [
    input.examTag,
    input.subject,
    input.topic,
    input.questionType === "pyq" ? "pyq" : null,
    input.year ? String(input.year) : null,
    input.paper,
    ...(input.extraTags ?? []),
  ].filter((v): v is string => Boolean(v && v.trim()));

  return Array.from(new Set(raw.map(slugifyTag).filter(Boolean)));
}

export interface NormalizeResult {
  scannedCount: number;
  updatedQuestionsCount: number;
  updatedTagsCount: number;
}

/**
 * Idempotently normalizes all existing rows in quiz_questions (subject, topic,
 * exam_tag, paper, question_type, difficulty, source, year) and refreshes
 * quiz_question_tags so cross-exam queries work uniformly.
 */
export async function normalizeQuestionBankMetadata(
  dbClient?: DbClient
): Promise<NormalizeResult> {
  const db = dbClient || getDb();

  const rows = await db.query<{
    id: string;
    topic_id: string | null;
    unit_id: string | null;
    subject: string | null;
    topic: string | null;
    exam_tag: string | null;
    paper: string | null;
    question_type: string | null;
    difficulty: string | null;
    source: string | null;
    year: number | null;
    topic_title: string | null;
    unit_title: string | null;
    unit_paper: string | null;
    exam_title: string | null;
  }>(
    `SELECT q.id, q.topic_id, q.unit_id,
            q.subject, q.topic, q.exam_tag, q.paper,
            q.question_type, q.difficulty, q.source, q.year,
            t.title AS topic_title,
            u.title AS unit_title,
            u.paper AS unit_paper,
            e.title AS exam_title
     FROM quiz_questions q
     LEFT JOIN quiz_topics t ON t.id = q.topic_id
     LEFT JOIN quiz_units u ON u.id = q.unit_id
     LEFT JOIN quiz_exams e ON e.id = u.exam_id`
  );

  if (rows.length === 0) {
    return { scannedCount: 0, updatedQuestionsCount: 0, updatedTagsCount: 0 };
  }

  const existingTagRows = await db.query<{ question_id: string; tag: string }>(
    `SELECT question_id, tag FROM quiz_question_tags`
  );
  const existingTagsByQ = new Map<string, Set<string>>();
  for (const r of existingTagRows) {
    let set = existingTagsByQ.get(r.question_id);
    if (!set) {
      set = new Set<string>();
      existingTagsByQ.set(r.question_id, set);
    }
    set.add(r.tag);
  }

  let updatedQuestionsCount = 0;
  let updatedTagsCount = 0;

  await db.transaction(async (tx) => {
    for (const r of rows) {
      const rawExamContext = `${r.exam_title || ""} ${r.unit_title || ""} ${r.subject || ""} ${r.source || ""}`;
      const examTag = normalizeExamTag(r.exam_tag || r.exam_title, rawExamContext);
      const rawSubj = r.subject || r.unit_title || examTag;
      const subject = normalizeSubject(rawSubj);

      const rawTopic = r.topic || r.topic_title || subject;
      const { topic, extraTags } = normalizeTopic(rawTopic);

      let paper = normalizePaper(r.paper ?? r.unit_paper);
      const sessionMatch = (r.topic_title || r.topic || "").match(/\b(Session\s+[IVX]+)\b/i);
      if (!paper && sessionMatch) {
        paper = sessionMatch[1];
      }

      const questionType = normalizeQuestionType(
        r.question_type,
        `${r.exam_title || ""} ${r.topic_title || ""} ${r.topic || ""} ${r.source || ""}`
      );
      const difficulty = normalizeDifficulty(r.difficulty);
      const year =
        r.year ??
        extractYearFromText(
          `${r.topic_title || ""} ${r.topic || ""} ${r.unit_title || ""} ${r.exam_title || ""} ${r.source || ""}`
        );
      const source =
        r.source && !r.source.startsWith("PYQ — ")
          ? r.source
          : `${examTag}${topic ? ` — ${topic}` : ""}`;

      if (subject === "Madhya Pradesh Geography") {
        extraTags.push("mp-gk");
      }

      const changed =
        r.subject !== subject ||
        r.topic !== topic ||
        r.exam_tag !== examTag ||
        (r.paper ?? null) !== (paper ?? null) ||
        r.question_type !== questionType ||
        r.difficulty !== difficulty ||
        (r.source ?? null) !== source ||
        (r.year ?? null) !== (year ?? null);

      if (changed) {
        await tx.run(
          `UPDATE quiz_questions
           SET subject = $1,
               topic = $2,
               exam_tag = $3,
               paper = $4,
               question_type = $5,
               difficulty = $6,
               source = $7,
               year = $8
           WHERE id = $9`,
          [subject, topic, examTag, paper, questionType, difficulty, source, year, r.id]
        );
        updatedQuestionsCount += 1;
      }

      const canonicalTags = buildCanonicalTags({
        examTag,
        subject,
        topic,
        questionType,
        year,
        paper,
        extraTags,
      });

      const currentTags = existingTagsByQ.get(r.id) ?? new Set<string>();
      for (const tag of canonicalTags) {
        if (!currentTags.has(tag)) {
          await tx.run(
            `INSERT INTO quiz_question_tags (question_id, tag)
             VALUES ($1, $2) ON CONFLICT DO NOTHING`,
            [r.id, tag]
          );
          updatedTagsCount += 1;
        }
      }
    }
  });

  return {
    scannedCount: rows.length,
    updatedQuestionsCount,
    updatedTagsCount,
  };
}

/**
 * Fast startup check: runs full normalization only if known legacy/unnormalized
 * patterns exist in quiz_questions.
 */
export async function ensureQuestionBankNormalized(
  dbClient?: DbClient
): Promise<NormalizeResult> {
  const db = dbClient || getDb();
  const check = await db.get<{ cnt: number | string }>(
    `SELECT COUNT(*) AS cnt
     FROM quiz_questions
     WHERE subject IN (
       'Literary Theory and Literary Criticism',
       'Geography & Reorganisation of Madhya Pradesh',
       'Information and Communication Technology (ICT)',
       'Literature and Society in the following periods',
       'Unit: Imported Chapters'
     )
        OR difficulty != LOWER(difficulty)
        OR question_type != LOWER(question_type)
        OR topic IN ('E. Spenser', 'Spenser', 'G. Chaucer', 'J. Dryden', 'J. Milton', 'A. Pope', 'A. Tennyson', 'S.T. Coleridge', 'P.B. Shelley', 'W. Congreve', 'Dr Johnson', '2023 - Session I')
        OR topic LIKE '0% - %'
        OR topic LIKE '_. %'
        OR topic LIKE '%(African & Caribbean)%'
        OR topic LIKE '%(Canadian)%'
        OR topic LIKE '%(Australian & New Zealand)%'`
  );
  if (Number(check?.cnt || 0) === 0) {
    return { scannedCount: 0, updatedQuestionsCount: 0, updatedTagsCount: 0 };
  }
  return normalizeQuestionBankMetadata(db);
}

export interface PyqSeedItem {
  stem: string;
  options: { A: string; B: string; C: string; D: string };
  correctOptionKey: string;
  explanation?: string | null;
  subject?: string | null;
  topic?: string | null;
  examTag?: string | null;
  paper?: string | null;
  questionType?: string | null;
  difficulty?: string | null;
  source?: string | null;
  year?: number | null;
  notePath?: string | null;
  folderPath?: string | null;
  tags?: string[];
}

export interface PyqImportResult {
  totalSeed: number;
  insertedCount: number;
  skippedCount: number;
}

/**
 * Idempotently imports static PYQ notes from seeds/pyq-notes-seed.json
 * into the Universal Question Bank (deduplicating by normalized stem).
 */
export async function ensurePyqNotesSeedLoaded(
  dbClient?: DbClient
): Promise<PyqImportResult> {
  const seedPath = path.resolve(process.cwd(), "seeds", "pyq-notes-seed.json");
  if (!fs.existsSync(seedPath)) {
    return { totalSeed: 0, insertedCount: 0, skippedCount: 0 };
  }

  const db = dbClient || getDb();
  const parsed = JSON.parse(fs.readFileSync(seedPath, "utf8")) as {
    questions?: PyqSeedItem[];
  };
  const items = parsed.questions ?? [];
  if (items.length === 0) {
    return { totalSeed: 0, insertedCount: 0, skippedCount: 0 };
  }

  const existingFolderRow = await db.get<{ cnt: number | string }>(
    `SELECT COUNT(*) AS cnt FROM quiz_questions WHERE folder_path = 'UPESSC/PYQs'`
  );
  if (Number(existingFolderRow?.cnt || 0) >= items.length) {
    return {
      totalSeed: items.length,
      insertedCount: 0,
      skippedCount: items.length,
    };
  }

  const existingStemRows = await db.query<{ stem_norm: string }>(
    `SELECT LOWER(TRIM(stem)) AS stem_norm FROM quiz_questions`
  );
  const existingStems = new Set(existingStemRows.map((r) => r.stem_norm));

  const now = new Date().toISOString();
  let insertedCount = 0;
  let skippedCount = 0;

  await db.transaction(async (tx) => {
    for (const q of items) {
      const cleanStem = q.stem.trim();
      const stemNorm = cleanStem.toLowerCase();
      if (!cleanStem || existingStems.has(stemNorm)) {
        skippedCount += 1;
        continue;
      }
      existingStems.add(stemNorm);

      const examTag = normalizeExamTag(q.examTag, q.source);
      const subject = normalizeSubject(q.subject || examTag);
      const { topic, extraTags } = normalizeTopic(q.topic || subject);
      const paper = normalizePaper(q.paper ?? null);
      const questionType = normalizeQuestionType(q.questionType ?? "pyq", q.source);
      const difficulty = normalizeDifficulty(q.difficulty);
      const year = q.year ?? null;
      const source = q.source ?? `${examTag} — ${topic}`;
      const notePath = q.notePath ?? null;
      const folderPath = q.folderPath ?? "UPESSC/PYQs";
      const qId = crypto.randomUUID();

      await tx.run(
        `INSERT INTO quiz_questions (
           id, topic_id, unit_id, stem, option_a, option_b, option_c, option_d,
           correct_option_key, explanation,
           subject, topic, exam_tag, paper, question_type, difficulty, source, year,
           note_path, folder_path, created_at
         ) VALUES (
           $1, NULL, NULL, $2, $3, $4, $5, $6,
           $7, $8,
           $9, $10, $11, $12, $13, $14, $15, $16,
           $17, $18, $19
         )`,
        [
          qId,
          cleanStem,
          q.options.A,
          q.options.B,
          q.options.C,
          q.options.D,
          String(q.correctOptionKey || "A").toUpperCase(),
          q.explanation ?? null,
          subject,
          topic,
          examTag,
          paper,
          questionType,
          difficulty,
          source,
          year,
          notePath,
          folderPath,
          now,
        ]
      );

      const tags = buildCanonicalTags({
        examTag,
        subject,
        topic,
        questionType,
        year,
        paper,
        extraTags: [...(q.tags ?? []), ...extraTags],
      });
      for (const tag of tags) {
        await tx.run(
          `INSERT INTO quiz_question_tags (question_id, tag) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
          [qId, tag]
        );
      }

      insertedCount += 1;
    }
  });

  return {
    totalSeed: items.length,
    insertedCount,
    skippedCount,
  };
}

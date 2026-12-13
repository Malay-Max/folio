import crypto from "node:crypto";
import { getDb, type DbClient } from "./index";
import { slugifyTag } from "./quiz-normalize";

export type SyllabusEntityType =
  | "author"
  | "text"
  | "concept"
  | "unit_theme"
  | "topic";

export type SyllabusItemRole =
  | "prescribed_text"
  | "concept"
  | "author"
  | "subtopic";

export interface SyllabusExamSummary {
  id: string;
  slug: string;
  title: string;
  shortName: string;
  category: string;
  description: string;
  isPublished: boolean;
  sortOrder: number;
  unitCount: number;
  subunitCount: number;
  entityCount: number;
  sharedEntityCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface SyllabusEntityPlacement {
  examId: string;
  examSlug: string;
  examTitle: string;
  shortName: string;
  category: string;
  paper: string | null;
  unitId: string;
  unitNumber: number;
  unitTitle: string;
  subunitId: string | null;
  subunitTitle: string | null;
  level: "unit" | "subunit" | "item";
  role: string;
  displayLabel: string;
}

export interface SyllabusEntitySummary {
  id: string;
  slug: string;
  name: string;
  entityType: SyllabusEntityType;
  parentEntityId: string | null;
  aliases: string[];
  queryFilter: Record<string, unknown> | null;
  description: string;
}

export interface SyllabusSubunitItemNode {
  id: string;
  role: SyllabusItemRole;
  displayLabel: string;
  orderIndex: number;
  entity: SyllabusEntitySummary;
  alsoIn: SyllabusEntityPlacement[];
  questionCount: number;
  quizFilter: { topics?: string[]; tags?: string[]; search?: string };
}

export interface SyllabusSubunitNode {
  id: string;
  title: string;
  orderIndex: number;
  notes: string;
  entity: SyllabusEntitySummary;
  alsoIn: SyllabusEntityPlacement[];
  items: SyllabusSubunitItemNode[];
  questionCount: number;
  quizFilter: { topics?: string[]; tags?: string[]; search?: string };
}

export interface SyllabusUnitNode {
  id: string;
  paper: string | null;
  unitNumber: number;
  title: string;
  orderIndex: number;
  description: string;
  entity: SyllabusEntitySummary | null;
  alsoIn: SyllabusEntityPlacement[];
  subunits: SyllabusSubunitNode[];
}

export interface SyllabusExamTree {
  exam: SyllabusExamSummary;
  papers: string[];
  units: SyllabusUnitNode[];
}

export interface QueriedSyllabusEntity extends SyllabusEntitySummary {
  parentEntityName: string | null;
  examCount: number;
  questionCount: number;
  quizFilter: { topics?: string[]; tags?: string[]; search?: string };
  placements: SyllabusEntityPlacement[];
}

function deriveShortExamName(title: string): string {
  const t = title.trim();
  const paren = t.match(/^([A-Z]{2,10})\b.*\(([^)]+)\)/);
  if (paren) return `${paren[1]} ${paren[2]}`;
  const prefix = t.match(/^([A-Z]{2,10}(?:-[A-Z]{2,6})?)\b/);
  if (prefix) return prefix[1];
  return t.length > 24 ? `${t.slice(0, 22).trim()}…` : t;
}

function cleanUnitThemeName(unitTitle: string): string {
  return unitTitle
    .replace(/^(?:unit|part|module|section)\s*[-–—]?\s*(?:\d+|[ivx]+|[a-z])?\s*[:.\-–—]\s*/i, "")
    .trim();
}

const CANONICAL_ENTITY_ALIASES: Record<string, string> = {
  "spenser": "edmund spenser",
  "e spenser": "edmund spenser",
  "chaucer": "geoffrey chaucer",
  "g chaucer": "geoffrey chaucer",
  "dryden": "john dryden",
  "j dryden": "john dryden",
  "milton": "john milton",
  "j milton": "john milton",
  "pope": "alexander pope",
  "a pope": "alexander pope",
  "tennyson": "alfred tennyson",
  "a tennyson": "alfred tennyson",
  "coleridge": "samuel taylor coleridge",
  "st coleridge": "samuel taylor coleridge",
  "pb shelley": "percy bysshe shelley",
  "shelley": "percy bysshe shelley",
  "w congreve": "william congreve",
  "w wordsworth": "william wordsworth",
  "wordsworth": "william wordsworth",
  "dr johnson": "samuel johnson",
  "dr samuel johnson": "samuel johnson",
  "ts eliot": "ts eliot",
  "t s eliot": "ts eliot",
  "wb yeats": "william butler yeats",
  "wh auden": "wh auden",
  "dh lawrence": "dh lawrence",
  "dg rossetti": "dante gabriel rossetti",
  "hg wells": "hg wells",
  "marlowe": "christopher marlowe",
  "bacon": "francis bacon",
  "keats": "john keats",
  "browning": "robert browning",
  "rn tagore": "rabindranath tagore",
  "tagore": "rabindranath tagore",
  "mk gandhi": "mahatma gandhi",
  "ak ramanujan": "ak ramanujan",
  "ia richards": "ia richards",
  "fr leavis": "fr leavis",
};

function canonicalCompareKey(raw: string): string {
  let s = raw
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
  // Strip leading syllabus bullets/numbering only when clearly formatted as a list prefix
  s = s.replace(/^\([a-z0-9ivx]+\)\s+/i, "");
  s = s.replace(/^(?:\d+|[ivx]+)\.\s+/i, "");
  // Merge adjacent single-letter initials ("T.S. Eliot" / "T. S. Eliot" -> "ts. eliot"),
  // without merging the last initial into the surname ("E. Spenser" -> "e spenser").
  while (/\b([a-z])\.\s*([a-z])\b/i.test(s)) {
    s = s.replace(/\b([a-z])\.\s*([a-z])\b/gi, "$1$2");
  }
  s = s.replace(/\bbook\s*[-–—]?\s*one\b/gi, "book i");
  s = s.replace(/\bbook\s*[-–—]?\s*two\b/gi, "book ii");
  s = s.replace(/\bqueen\b/gi, "queene");
  s = s.replace(/^(?:the|a|an)\s+/i, "");
  s = s.replace(/[^a-z0-9]+/g, " ").trim();
  return CANONICAL_ENTITY_ALIASES[s] || s || raw.toLowerCase().trim();
}

function parseJsonArray(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.map(String).filter(Boolean) : [];
  } catch {
    return [];
  }
}

function parseJsonObject(raw: string | null | undefined): Record<string, unknown> | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

function buildQuizFilterForEntity(
  entity: Pick<SyllabusEntitySummary, "name" | "slug" | "entityType" | "aliases" | "queryFilter">,
  counts: { byTopic: Map<string, number>; byTag: Map<string, number> }
): { topics?: string[]; tags?: string[]; search?: string } {
  if (entity.queryFilter) {
    const qf = entity.queryFilter;
    const out: { topics?: string[]; tags?: string[]; search?: string } = {};
    if (Array.isArray(qf.topics)) out.topics = qf.topics.map(String);
    if (Array.isArray(qf.tags)) out.tags = qf.tags.map(String);
    if (typeof qf.search === "string") out.search = qf.search;
    if (out.topics || out.tags || out.search) return out;
  }

  const candidates = [entity.name, ...entity.aliases];
  const matchedTopics = candidates.filter(
    (c) => (counts.byTopic.get(c.trim().toLowerCase()) || 0) > 0
  );
  if (matchedTopics.length > 0) {
    return { topics: matchedTopics };
  }

  const matchedTags = candidates
    .map((c) => slugifyTag(c))
    .filter((slug) => slug && (counts.byTag.get(slug) || 0) > 0);
  if (matchedTags.length > 0) {
    return { tags: Array.from(new Set(matchedTags)) };
  }

  return { search: entity.name };
}

interface InternalEntityRow {
  id: string;
  slug: string;
  name: string;
  entity_type: string;
  parent_entity_id: string | null;
  aliases_json: string;
  query_filter_json: string | null;
  description: string;
}

async function resolveOrCreateEntity(
  tx: DbClient,
  existingCache: {
    bySlug: Map<string, InternalEntityRow>;
    byCompareKey: Map<string, InternalEntityRow>;
  },
  input: {
    name: string;
    entitySlug?: string;
    entityType?: SyllabusEntityType;
    parentEntityId?: string | null;
    aliases?: string[];
    queryFilter?: Record<string, unknown> | null;
    description?: string;
  },
  now: string
): Promise<InternalEntityRow> {
  const cleanName = input.name.trim();
  const explicitSlug = input.entitySlug ? slugifyTag(input.entitySlug) : "";
  const compareKey = canonicalCompareKey(cleanName);
  const derivedSlug = explicitSlug || slugifyTag(compareKey) || slugifyTag(cleanName) || crypto.randomUUID().slice(0, 8);

  let found =
    (explicitSlug ? existingCache.bySlug.get(explicitSlug) : undefined) ||
    existingCache.bySlug.get(derivedSlug) ||
    existingCache.byCompareKey.get(compareKey);

  if (!found && input.aliases) {
    for (const al of input.aliases) {
      const k = canonicalCompareKey(al);
      const match = existingCache.byCompareKey.get(k);
      if (match) {
        found = match;
        break;
      }
    }
  }

  if (found) {
    const existingAliases = parseJsonArray(found.aliases_json);
    const mergedSet = new Set<string>([...existingAliases]);
    if (cleanName.toLowerCase() !== found.name.toLowerCase()) {
      mergedSet.add(cleanName);
    }
    for (const al of input.aliases ?? []) {
      if (al.trim() && al.trim().toLowerCase() !== found.name.toLowerCase()) {
        mergedSet.add(al.trim());
      }
    }
    const nextAliasesJson = JSON.stringify(Array.from(mergedSet));
    const nextParentId = found.parent_entity_id ?? input.parentEntityId ?? null;
    const nextQueryFilterJson =
      input.queryFilter !== undefined
        ? input.queryFilter
          ? JSON.stringify(input.queryFilter)
          : null
        : found.query_filter_json;
    const nextDesc = input.description && !found.description ? input.description : found.description;

    if (
      nextAliasesJson !== found.aliases_json ||
      nextParentId !== found.parent_entity_id ||
      nextQueryFilterJson !== found.query_filter_json ||
      nextDesc !== found.description
    ) {
      await tx.run(
        `UPDATE syllabus_entities
         SET aliases_json = $1, parent_entity_id = $2, query_filter_json = $3, description = $4, updated_at = $5
         WHERE id = $6`,
        [nextAliasesJson, nextParentId, nextQueryFilterJson, nextDesc, now, found.id]
      );
      found.aliases_json = nextAliasesJson;
      found.parent_entity_id = nextParentId;
      found.query_filter_json = nextQueryFilterJson;
      found.description = nextDesc;
    }

    existingCache.byCompareKey.set(compareKey, found);
    for (const al of mergedSet) {
      existingCache.byCompareKey.set(canonicalCompareKey(al), found);
    }
    return found;
  }

  const newRow: InternalEntityRow = {
    id: crypto.randomUUID(),
    slug: derivedSlug,
    name: cleanName,
    entity_type: input.entityType ?? "concept",
    parent_entity_id: input.parentEntityId ?? null,
    aliases_json: JSON.stringify(
      Array.from(new Set((input.aliases ?? []).map((a) => a.trim()).filter(Boolean)))
    ),
    query_filter_json: input.queryFilter ? JSON.stringify(input.queryFilter) : null,
    description: input.description ?? "",
  };

  await tx.run(
    `INSERT INTO syllabus_entities (
       id, slug, name, entity_type, parent_entity_id, aliases_json, query_filter_json, description, created_at, updated_at
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $9)`,
    [
      newRow.id,
      newRow.slug,
      newRow.name,
      newRow.entity_type,
      newRow.parent_entity_id,
      newRow.aliases_json,
      newRow.query_filter_json,
      newRow.description,
      now,
    ]
  );

  existingCache.bySlug.set(newRow.slug, newRow);
  existingCache.byCompareKey.set(compareKey, newRow);
  for (const al of parseJsonArray(newRow.aliases_json)) {
    existingCache.byCompareKey.set(canonicalCompareKey(al), newRow);
  }
  return newRow;
}

async function buildEntityCache(tx: DbClient) {
  const rows = await tx.query<InternalEntityRow>(
    `SELECT id, slug, name, entity_type, parent_entity_id, aliases_json, query_filter_json, description
     FROM syllabus_entities`
  );
  const bySlug = new Map<string, InternalEntityRow>();
  const byCompareKey = new Map<string, InternalEntityRow>();
  for (const row of rows) {
    bySlug.set(row.slug, row);
    byCompareKey.set(canonicalCompareKey(row.name), row);
    for (const al of parseJsonArray(row.aliases_json)) {
      byCompareKey.set(canonicalCompareKey(al), row);
    }
  }
  return { bySlug, byCompareKey };
}

function toEntitySummary(row: InternalEntityRow): SyllabusEntitySummary {
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    entityType: (row.entity_type || "concept") as SyllabusEntityType,
    parentEntityId: row.parent_entity_id ?? null,
    aliases: parseJsonArray(row.aliases_json),
    queryFilter: parseJsonObject(row.query_filter_json),
    description: row.description || "",
  };
}

async function loadAllEntityPlacements(
  db: DbClient,
  includeUnpublished: boolean
): Promise<Map<string, SyllabusEntityPlacement[]>> {
  const pubFilter = includeUnpublished ? "" : "WHERE e.is_published = 1";
  const map = new Map<string, SyllabusEntityPlacement[]>();

  const push = (entityId: string | null, p: SyllabusEntityPlacement) => {
    if (!entityId) return;
    const list = map.get(entityId) || [];
    list.push(p);
    map.set(entityId, list);
  };

  const [unitRows, subunitRows, itemRows] = await Promise.all([
    db.query<{
      entity_id: string | null;
      exam_id: string;
      exam_slug: string;
      exam_title: string;
      short_name: string;
      category: string;
      paper: string | null;
      unit_id: string;
      unit_number: number;
      unit_title: string;
    }>(
      `SELECT u.entity_id, e.id AS exam_id, e.slug AS exam_slug, e.title AS exam_title,
              e.short_name, e.category, u.paper, u.id AS unit_id, u.unit_number, u.title AS unit_title
       FROM syllabus_units u
       JOIN syllabus_exams e ON e.id = u.exam_id
       ${pubFilter}`
    ),
    db.query<{
      entity_id: string;
      exam_id: string;
      exam_slug: string;
      exam_title: string;
      short_name: string;
      category: string;
      paper: string | null;
      unit_id: string;
      unit_number: number;
      unit_title: string;
      subunit_id: string;
      subunit_title: string;
    }>(
      `SELECT s.entity_id, e.id AS exam_id, e.slug AS exam_slug, e.title AS exam_title,
              e.short_name, e.category, u.paper, u.id AS unit_id, u.unit_number, u.title AS unit_title,
              s.id AS subunit_id, s.title AS subunit_title
       FROM syllabus_subunits s
       JOIN syllabus_units u ON u.id = s.unit_id
       JOIN syllabus_exams e ON e.id = u.exam_id
       ${pubFilter}`
    ),
    db.query<{
      entity_id: string;
      item_role: string;
      display_label: string | null;
      entity_name: string;
      exam_id: string;
      exam_slug: string;
      exam_title: string;
      short_name: string;
      category: string;
      paper: string | null;
      unit_id: string;
      unit_number: number;
      unit_title: string;
      subunit_id: string;
      subunit_title: string;
    }>(
      `SELECT si.entity_id, si.item_role, si.display_label, en.name AS entity_name,
              e.id AS exam_id, e.slug AS exam_slug, e.title AS exam_title,
              e.short_name, e.category, u.paper, u.id AS unit_id, u.unit_number, u.title AS unit_title,
              s.id AS subunit_id, s.title AS subunit_title
       FROM syllabus_subunit_items si
       JOIN syllabus_entities en ON en.id = si.entity_id
       JOIN syllabus_subunits s ON s.id = si.subunit_id
       JOIN syllabus_units u ON u.id = s.unit_id
       JOIN syllabus_exams e ON e.id = u.exam_id
       ${pubFilter}`
    ),
  ]);

  for (const r of unitRows) {
    push(r.entity_id, {
      examId: r.exam_id,
      examSlug: r.exam_slug,
      examTitle: r.exam_title,
      shortName: r.short_name,
      category: r.category,
      paper: r.paper,
      unitId: r.unit_id,
      unitNumber: Number(r.unit_number),
      unitTitle: r.unit_title,
      subunitId: null,
      subunitTitle: null,
      level: "unit",
      role: "unit_theme",
      displayLabel: r.unit_title,
    });
  }

  for (const r of subunitRows) {
    push(r.entity_id, {
      examId: r.exam_id,
      examSlug: r.exam_slug,
      examTitle: r.exam_title,
      shortName: r.short_name,
      category: r.category,
      paper: r.paper,
      unitId: r.unit_id,
      unitNumber: Number(r.unit_number),
      unitTitle: r.unit_title,
      subunitId: r.subunit_id,
      subunitTitle: r.subunit_title,
      level: "subunit",
      role: "primary_topic",
      displayLabel: r.subunit_title,
    });
  }

  for (const r of itemRows) {
    push(r.entity_id, {
      examId: r.exam_id,
      examSlug: r.exam_slug,
      examTitle: r.exam_title,
      shortName: r.short_name,
      category: r.category,
      paper: r.paper,
      unitId: r.unit_id,
      unitNumber: Number(r.unit_number),
      unitTitle: r.unit_title,
      subunitId: r.subunit_id,
      subunitTitle: r.subunit_title,
      level: "item",
      role: r.item_role,
      displayLabel: r.display_label || r.entity_name,
    });
  }

  return map;
}

async function loadQuizQuestionCountsByTopicAndTag(db: DbClient) {
  const [topicRows, tagRows] = await Promise.all([
    db.query<{ key_name: string; cnt: number | string }>(
      `SELECT LOWER(topic) AS key_name, COUNT(*) AS cnt
       FROM quiz_questions
       WHERE topic IS NOT NULL AND topic != ''
       GROUP BY LOWER(topic)`
    ),
    db.query<{ tag: string; cnt: number | string }>(
      `SELECT tag, COUNT(*) AS cnt
       FROM quiz_question_tags
       GROUP BY tag`
    ),
  ]);

  const byTopic = new Map<string, number>();
  for (const r of topicRows) {
    byTopic.set(r.key_name, Number(r.cnt || 0));
  }
  const byTag = new Map<string, number>();
  for (const r of tagRows) {
    byTag.set(r.tag, Number(r.cnt || 0));
  }
  return { byTopic, byTag };
}

function estimateQuestionCount(
  entity: Pick<SyllabusEntitySummary, "name" | "slug" | "aliases" | "queryFilter">,
  counts: { byTopic: Map<string, number>; byTag: Map<string, number> }
): number {
  let maxCount = 0;
  const candidates = [entity.name, ...entity.aliases];
  for (const c of candidates) {
    const tCount = counts.byTopic.get(c.trim().toLowerCase()) || 0;
    if (tCount > maxCount) maxCount = tCount;
    const tagCount = counts.byTag.get(slugifyTag(c)) || 0;
    if (tagCount > maxCount) maxCount = tagCount;
  }
  if (entity.queryFilter) {
    const qfTopics = Array.isArray(entity.queryFilter.topics)
      ? entity.queryFilter.topics.map(String)
      : [];
    for (const t of qfTopics) {
      const c = counts.byTopic.get(t.trim().toLowerCase()) || 0;
      if (c > maxCount) maxCount = c;
    }
    const qfTags = Array.isArray(entity.queryFilter.tags)
      ? entity.queryFilter.tags.map(String)
      : [];
    for (const tg of qfTags) {
      const c = counts.byTag.get(slugifyTag(tg)) || 0;
      if (c > maxCount) maxCount = c;
    }
  }
  return maxCount;
}

export async function listSyllabusExams(
  options: { includeUnpublished?: boolean } = {},
  dbClient?: DbClient
): Promise<SyllabusExamSummary[]> {
  const db = dbClient || getDb();
  const includeUnpub = options.includeUnpublished ?? false;

  const exams = await db.query<{
    id: string;
    slug: string;
    title: string;
    short_name: string;
    category: string;
    description: string;
    is_published: number;
    sort_order: number;
    created_at: string;
    updated_at: string;
  }>(
    `SELECT id, slug, title, short_name, category, description, is_published, sort_order, created_at, updated_at
     FROM syllabus_exams
     ${includeUnpub ? "" : "WHERE is_published = 1"}
     ORDER BY sort_order ASC, created_at ASC`
  );

  if (exams.length === 0) return [];

  const placementsMap = await loadAllEntityPlacements(db, includeUnpub);
  const units = await db.query<{ id: string; exam_id: string }>(`SELECT id, exam_id FROM syllabus_units`);
  const subunits = await db.query<{ id: string; unit_id: string }>(`SELECT id, unit_id FROM syllabus_subunits`);

  const unitExam = new Map<string, string>();
  const unitCountByExam = new Map<string, number>();
  for (const u of units) {
    unitExam.set(u.id, u.exam_id);
    unitCountByExam.set(u.exam_id, (unitCountByExam.get(u.exam_id) || 0) + 1);
  }
  const subunitCountByExam = new Map<string, number>();
  for (const s of subunits) {
    const eid = unitExam.get(s.unit_id);
    if (eid) {
      subunitCountByExam.set(eid, (subunitCountByExam.get(eid) || 0) + 1);
    }
  }

  const entitiesPerExam = new Map<string, Set<string>>();
  const sharedEntitiesPerExam = new Map<string, Set<string>>();
  for (const [entityId, placements] of placementsMap.entries()) {
    const distinctExamIds = new Set(placements.map((p) => p.examId));
    const isShared = distinctExamIds.size >= 2;
    for (const eid of distinctExamIds) {
      if (!entitiesPerExam.has(eid)) entitiesPerExam.set(eid, new Set());
      entitiesPerExam.get(eid)!.add(entityId);
      if (isShared) {
        if (!sharedEntitiesPerExam.has(eid)) sharedEntitiesPerExam.set(eid, new Set());
        sharedEntitiesPerExam.get(eid)!.add(entityId);
      }
    }
  }

  return exams.map((e) => ({
    id: e.id,
    slug: e.slug,
    title: e.title,
    shortName: e.short_name,
    category: e.category,
    description: e.description,
    isPublished: Number(e.is_published) === 1,
    sortOrder: Number(e.sort_order),
    unitCount: unitCountByExam.get(e.id) || 0,
    subunitCount: subunitCountByExam.get(e.id) || 0,
    entityCount: entitiesPerExam.get(e.id)?.size || 0,
    sharedEntityCount: sharedEntitiesPerExam.get(e.id)?.size || 0,
    createdAt: e.created_at,
    updatedAt: e.updated_at,
  }));
}

export async function getExamSyllabusTree(
  slugOrId: string,
  options: { includeUnpublished?: boolean } = {},
  dbClient?: DbClient
): Promise<SyllabusExamTree | null> {
  const db = dbClient || getDb();
  const includeUnpub = options.includeUnpublished ?? false;

  const allExams = await listSyllabusExams({ includeUnpublished: includeUnpub }, db);
  const summary = allExams.find(
    (e) => e.slug.toLowerCase() === slugOrId.toLowerCase() || e.id === slugOrId
  );
  if (!summary) return null;

  const [placementsMap, qCounts, entityRows, unitRows] = await Promise.all([
    loadAllEntityPlacements(db, includeUnpub),
    loadQuizQuestionCountsByTopicAndTag(db),
    db.query<InternalEntityRow>(
      `SELECT id, slug, name, entity_type, parent_entity_id, aliases_json, query_filter_json, description
       FROM syllabus_entities`
    ),
    db.query<{
      id: string;
      paper: string | null;
      unit_number: number;
      title: string;
      entity_id: string | null;
      order_index: number;
      description: string;
    }>(
      `SELECT id, paper, unit_number, title, entity_id, order_index, description
       FROM syllabus_units
       WHERE exam_id = $1
       ORDER BY order_index ASC, unit_number ASC, title ASC`,
      [summary.id]
    ),
  ]);

  const entityMap = new Map<string, SyllabusEntitySummary>();
  for (const er of entityRows) {
    entityMap.set(er.id, toEntitySummary(er));
  }

  const unitIds = unitRows.map((u) => u.id);
  const subunitRows =
    unitIds.length > 0
      ? await db.query<{
          id: string;
          unit_id: string;
          title: string;
          entity_id: string;
          order_index: number;
          notes: string;
        }>(
          `SELECT s.id, s.unit_id, s.title, s.entity_id, s.order_index, s.notes
           FROM syllabus_subunits s
           JOIN syllabus_units u ON u.id = s.unit_id
           WHERE u.exam_id = $1
           ORDER BY s.order_index ASC, s.title ASC`,
          [summary.id]
        )
      : [];

  const itemRows =
    subunitRows.length > 0
      ? await db.query<{
          id: string;
          subunit_id: string;
          entity_id: string;
          item_role: string;
          display_label: string | null;
          order_index: number;
        }>(
          `SELECT si.id, si.subunit_id, si.entity_id, si.item_role, si.display_label, si.order_index
           FROM syllabus_subunit_items si
           JOIN syllabus_subunits s ON s.id = si.subunit_id
           JOIN syllabus_units u ON u.id = s.unit_id
           WHERE u.exam_id = $1
           ORDER BY si.order_index ASC`,
          [summary.id]
        )
      : [];

  const otherPlacements = (entityId: string | null): SyllabusEntityPlacement[] => {
    if (!entityId) return [];
    const list = placementsMap.get(entityId) || [];
    const seen = new Set<string>();
    const out: SyllabusEntityPlacement[] = [];
    for (const p of list) {
      if (p.examId === summary.id) continue;
      const key = `${p.examId}::${p.unitId}::${p.subunitId || ""}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(p);
    }
    return out;
  };

  const itemsBySubunit = new Map<string, SyllabusSubunitItemNode[]>();
  for (const ir of itemRows) {
    const ent = entityMap.get(ir.entity_id);
    if (!ent) continue;
    const list = itemsBySubunit.get(ir.subunit_id) || [];
    list.push({
      id: ir.id,
      role: (ir.item_role || "prescribed_text") as SyllabusItemRole,
      displayLabel: ir.display_label || ent.name,
      orderIndex: Number(ir.order_index),
      entity: ent,
      alsoIn: otherPlacements(ent.id),
      questionCount: estimateQuestionCount(ent, qCounts),
      quizFilter: buildQuizFilterForEntity(ent, qCounts),
    });
    itemsBySubunit.set(ir.subunit_id, list);
  }

  const subunitsByUnit = new Map<string, SyllabusSubunitNode[]>();
  for (const sr of subunitRows) {
    const ent = entityMap.get(sr.entity_id);
    if (!ent) continue;
    const list = subunitsByUnit.get(sr.unit_id) || [];
    list.push({
      id: sr.id,
      title: sr.title,
      orderIndex: Number(sr.order_index),
      notes: sr.notes || "",
      entity: ent,
      alsoIn: otherPlacements(ent.id),
      items: itemsBySubunit.get(sr.id) || [],
      questionCount: estimateQuestionCount(ent, qCounts),
      quizFilter: buildQuizFilterForEntity(ent, qCounts),
    });
    subunitsByUnit.set(sr.unit_id, list);
  }

  const papersSet = new Set<string>();
  const units: SyllabusUnitNode[] = unitRows.map((u) => {
    if (u.paper) papersSet.add(u.paper);
    const ent = u.entity_id ? entityMap.get(u.entity_id) ?? null : null;
    return {
      id: u.id,
      paper: u.paper,
      unitNumber: Number(u.unit_number),
      title: u.title,
      orderIndex: Number(u.order_index),
      description: u.description || "",
      entity: ent,
      alsoIn: otherPlacements(u.entity_id),
      subunits: subunitsByUnit.get(u.id) || [],
    };
  });

  return {
    exam: summary,
    papers: Array.from(papersSet),
    units,
  };
}

export async function queryRelationalSyllabus(
  filter: {
    q?: string;
    examSlugs?: string[];
    entityTypes?: string[];
    minExamCount?: number;
    paper?: string;
    limit?: number;
    includeUnpublished?: boolean;
  },
  dbClient?: DbClient
): Promise<{ totalMatching: number; entities: QueriedSyllabusEntity[] }> {
  const db = dbClient || getDb();
  const includeUnpub = filter.includeUnpublished ?? false;

  const [entityRows, placementsMap, qCounts] = await Promise.all([
    db.query<InternalEntityRow>(
      `SELECT id, slug, name, entity_type, parent_entity_id, aliases_json, query_filter_json, description
       FROM syllabus_entities
       ORDER BY name ASC`
    ),
    loadAllEntityPlacements(db, includeUnpub),
    loadQuizQuestionCountsByTopicAndTag(db),
  ]);

  const entityNameById = new Map<string, string>();
  for (const r of entityRows) {
    entityNameById.set(r.id, r.name);
  }

  const qNorm = (filter.q || "").trim().toLowerCase();
  const examSlugSet =
    filter.examSlugs && filter.examSlugs.length > 0
      ? new Set(filter.examSlugs.map((s) => s.trim().toLowerCase()))
      : null;
  const typeSet =
    filter.entityTypes && filter.entityTypes.length > 0
      ? new Set(filter.entityTypes.map((t) => t.trim().toLowerCase()))
      : null;
  const minExams = filter.minExamCount ?? 0;
  const paperNorm = (filter.paper || "").trim().toLowerCase();

  const matches: QueriedSyllabusEntity[] = [];

  for (const r of entityRows) {
    const ent = toEntitySummary(r);
    if (typeSet && !typeSet.has(ent.entityType.toLowerCase())) continue;

    let placements = placementsMap.get(ent.id) || [];
    if (paperNorm) {
      placements = placements.filter(
        (p) => (p.paper || "").toLowerCase() === paperNorm
      );
    }

    const distinctExams = new Set(placements.map((p) => p.examSlug.toLowerCase()));
    if (distinctExams.size === 0) continue;
    if (minExams > 0 && distinctExams.size < minExams) continue;

    if (examSlugSet) {
      const hasAny = Array.from(examSlugSet).some((s) => distinctExams.has(s));
      if (!hasAny) continue;
    }

    if (qNorm) {
      const textHit =
        ent.name.toLowerCase().includes(qNorm) ||
        ent.slug.toLowerCase().includes(qNorm) ||
        ent.aliases.some((a) => a.toLowerCase().includes(qNorm)) ||
        placements.some(
          (p) =>
            p.displayLabel.toLowerCase().includes(qNorm) ||
            p.unitTitle.toLowerCase().includes(qNorm) ||
            (p.subunitTitle || "").toLowerCase().includes(qNorm) ||
            p.examTitle.toLowerCase().includes(qNorm)
        );
      if (!textHit) continue;
    }

    matches.push({
      ...ent,
      parentEntityName: ent.parentEntityId
        ? entityNameById.get(ent.parentEntityId) ?? null
        : null,
      examCount: distinctExams.size,
      questionCount: estimateQuestionCount(ent, qCounts),
      quizFilter: buildQuizFilterForEntity(ent, qCounts),
      placements,
    });
  }

  matches.sort((a, b) => {
    if (b.examCount !== a.examCount) return b.examCount - a.examCount;
    if (b.placements.length !== a.placements.length) {
      return b.placements.length - a.placements.length;
    }
    return a.name.localeCompare(b.name);
  });

  const limit = filter.limit && filter.limit > 0 ? filter.limit : 150;
  return {
    totalMatching: matches.length,
    entities: matches.slice(0, limit),
  };
}

export interface UpsertSyllabusItemInput {
  name: string;
  entitySlug?: string;
  entityType?: SyllabusEntityType;
  role?: SyllabusItemRole;
  displayLabel?: string;
  aliases?: string[];
  queryFilter?: Record<string, unknown> | null;
}

export interface UpsertSyllabusSubunitInput {
  id?: string;
  title: string;
  notes?: string;
  orderIndex?: number;
  entityName?: string;
  entitySlug?: string;
  entityType?: SyllabusEntityType;
  aliases?: string[];
  queryFilter?: Record<string, unknown> | null;
  items?: Array<string | UpsertSyllabusItemInput>;
}

export interface UpsertSyllabusUnitInput {
  id?: string;
  paper?: string | null;
  unitNumber?: number;
  title: string;
  description?: string;
  orderIndex?: number;
  entityName?: string;
  entitySlug?: string;
  entityType?: SyllabusEntityType;
  subunits?: UpsertSyllabusSubunitInput[];
}

export interface UpsertSyllabusExamInput {
  id?: string;
  slug?: string;
  title: string;
  shortName?: string;
  category?: string;
  description?: string;
  isPublished?: boolean;
  sortOrder?: number;
  replaceUnits?: boolean;
  units: UpsertSyllabusUnitInput[];
}

export async function upsertSyllabusExam(
  input: UpsertSyllabusExamInput,
  dbClient?: DbClient
) {
  const db = dbClient || getDb();
  const now = new Date().toISOString();

  return db.transaction(async (tx) => {
    const cleanTitle = input.title.trim();
    const targetSlug = input.slug ? slugifyTag(input.slug) : slugifyTag(cleanTitle);

    let examRow = await tx.get<{ id: string; slug: string; title: string }>(
      input.id
        ? `SELECT id, slug, title FROM syllabus_exams WHERE id = $1 LIMIT 1`
        : `SELECT id, slug, title FROM syllabus_exams WHERE slug = $1 OR LOWER(title) = LOWER($2) LIMIT 1`,
      input.id ? [input.id] : [targetSlug, cleanTitle]
    );

    const examId = examRow?.id || input.id || crypto.randomUUID();
    const shortName = (input.shortName || deriveShortExamName(cleanTitle)).trim();
    const category = (input.category || "General").trim();
    const isPub = input.isPublished === false ? 0 : 1;

    if (!examRow) {
      const sortRow = await tx.get<{ cnt: number | string }>(
        `SELECT COUNT(*) AS cnt FROM syllabus_exams`
      );
      const nextSort = input.sortOrder ?? Number(sortRow?.cnt || 0) + 1;
      await tx.run(
        `INSERT INTO syllabus_exams (
           id, slug, title, short_name, category, description, is_published, sort_order, created_at, updated_at
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $9)`,
        [
          examId,
          targetSlug,
          cleanTitle,
          shortName,
          category,
          input.description ?? "",
          isPub,
          nextSort,
          now,
        ]
      );
      examRow = { id: examId, slug: targetSlug, title: cleanTitle };
    } else {
      await tx.run(
        `UPDATE syllabus_exams
         SET title = $1,
             short_name = $2,
             category = $3,
             description = COALESCE($4, description),
             is_published = $5,
             sort_order = COALESCE($6, sort_order),
             updated_at = $7
         WHERE id = $8`,
        [
          cleanTitle,
          shortName,
          category,
          input.description ?? null,
          isPub,
          input.sortOrder ?? null,
          now,
          examId,
        ]
      );
    }

    if (input.replaceUnits) {
      await tx.run(`DELETE FROM syllabus_units WHERE exam_id = $1`, [examId]);
    }

    const entityCache = await buildEntityCache(tx);
    let unitCount = 0;
    let subunitCount = 0;
    let itemCount = 0;

    for (let uIdx = 0; uIdx < input.units.length; uIdx++) {
      const u = input.units[uIdx];
      const cleanUnitTitle = u.title.trim();
      const themeName = (u.entityName || cleanUnitThemeName(cleanUnitTitle) || cleanUnitTitle).trim();
      const unitEntity = await resolveOrCreateEntity(
        tx,
        entityCache,
        {
          name: themeName,
          entitySlug: u.entitySlug,
          entityType: u.entityType ?? "unit_theme",
        },
        now
      );

      let unitRow = await tx.get<{ id: string }>(
        u.id
          ? `SELECT id FROM syllabus_units WHERE id = $1 AND exam_id = $2 LIMIT 1`
          : `SELECT id FROM syllabus_units WHERE exam_id = $1 AND LOWER(title) = LOWER($2) AND COALESCE(paper, '') = COALESCE($3, '') LIMIT 1`,
        u.id ? [u.id, examId] : [examId, cleanUnitTitle, u.paper ?? null]
      );

      const unitId = unitRow?.id || u.id || crypto.randomUUID();
      if (!unitRow) {
        await tx.run(
          `INSERT INTO syllabus_units (
             id, exam_id, paper, unit_number, title, entity_id, order_index, description, created_at
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
          [
            unitId,
            examId,
            u.paper ?? null,
            u.unitNumber ?? uIdx + 1,
            cleanUnitTitle,
            unitEntity.id,
            u.orderIndex ?? uIdx + 1,
            u.description ?? "",
            now,
          ]
        );
      } else {
        await tx.run(
          `UPDATE syllabus_units
           SET paper = $1, unit_number = $2, title = $3, entity_id = $4, order_index = $5, description = $6
           WHERE id = $7`,
          [
            u.paper ?? null,
            u.unitNumber ?? uIdx + 1,
            cleanUnitTitle,
            unitEntity.id,
            u.orderIndex ?? uIdx + 1,
            u.description ?? "",
            unitId,
          ]
        );
      }
      unitCount += 1;

      const subunits = u.subunits ?? [];
      for (let sIdx = 0; sIdx < subunits.length; sIdx++) {
        const s = subunits[sIdx];
        const cleanSubTitle = s.title.trim();
        const subEntity = await resolveOrCreateEntity(
          tx,
          entityCache,
          {
            name: (s.entityName || cleanSubTitle).trim(),
            entitySlug: s.entitySlug,
            entityType: s.entityType ?? (s.items && s.items.length > 0 ? "author" : "topic"),
            aliases: s.aliases,
            queryFilter: s.queryFilter,
          },
          now
        );

        let subRow = await tx.get<{ id: string }>(
          s.id
            ? `SELECT id FROM syllabus_subunits WHERE id = $1 AND unit_id = $2 LIMIT 1`
            : `SELECT id FROM syllabus_subunits WHERE unit_id = $1 AND (LOWER(title) = LOWER($2) OR entity_id = $3) LIMIT 1`,
          s.id ? [s.id, unitId] : [unitId, cleanSubTitle, subEntity.id]
        );

        const subunitId = subRow?.id || s.id || crypto.randomUUID();
        if (!subRow) {
          await tx.run(
            `INSERT INTO syllabus_subunits (
               id, unit_id, title, entity_id, order_index, notes, created_at
             ) VALUES ($1, $2, $3, $4, $5, $6, $7)`,
            [
              subunitId,
              unitId,
              cleanSubTitle,
              subEntity.id,
              s.orderIndex ?? sIdx + 1,
              s.notes ?? "",
              now,
            ]
          );
        } else {
          await tx.run(
            `UPDATE syllabus_subunits
             SET title = $1, entity_id = $2, order_index = $3, notes = $4
             WHERE id = $5`,
            [cleanSubTitle, subEntity.id, s.orderIndex ?? sIdx + 1, s.notes ?? "", subunitId]
          );
        }
        subunitCount += 1;

        const items = s.items ?? [];
        for (let iIdx = 0; iIdx < items.length; iIdx++) {
          const rawItem = items[iIdx];
          const itemObj: UpsertSyllabusItemInput =
            typeof rawItem === "string"
              ? { name: rawItem, entityType: "text", role: "prescribed_text" }
              : rawItem;

          const itemEntity = await resolveOrCreateEntity(
            tx,
            entityCache,
            {
              name: itemObj.name.trim(),
              entitySlug: itemObj.entitySlug,
              entityType: itemObj.entityType ?? "text",
              parentEntityId: subEntity.id,
              aliases: itemObj.aliases,
              queryFilter: itemObj.queryFilter,
            },
            now
          );

          const role: SyllabusItemRole = itemObj.role ?? "prescribed_text";
          const displayLabel = (itemObj.displayLabel || itemObj.name).trim();

          await tx.run(
            `INSERT INTO syllabus_subunit_items (id, subunit_id, entity_id, item_role, display_label, order_index)
             VALUES ($1, $2, $3, $4, $5, $6)
             ON CONFLICT (subunit_id, entity_id, item_role) DO UPDATE SET
               display_label = EXCLUDED.display_label,
               order_index = EXCLUDED.order_index`,
            [crypto.randomUUID(), subunitId, itemEntity.id, role, displayLabel, iIdx + 1]
          );
          itemCount += 1;
        }
      }
    }

    return {
      examId,
      slug: examRow.slug,
      title: cleanTitle,
      unitsProcessed: unitCount,
      subunitsProcessed: subunitCount,
      itemsProcessed: itemCount,
    };
  });
}

export async function mergeSyllabusEntities(
  sourceSlugOrId: string,
  targetSlugOrId: string,
  dbClient?: DbClient
): Promise<{
  mergedFrom: { id: string; slug: string; name: string };
  mergedInto: { id: string; slug: string; name: string };
  aliasesCount: number;
}> {
  const db = dbClient || getDb();
  const now = new Date().toISOString();

  return db.transaction(async (tx) => {
    const src = await tx.get<InternalEntityRow>(
      `SELECT id, slug, name, entity_type, parent_entity_id, aliases_json, query_filter_json, description
       FROM syllabus_entities WHERE id = $1 OR slug = $1 LIMIT 1`,
      [sourceSlugOrId]
    );
    const dst = await tx.get<InternalEntityRow>(
      `SELECT id, slug, name, entity_type, parent_entity_id, aliases_json, query_filter_json, description
       FROM syllabus_entities WHERE id = $1 OR slug = $1 LIMIT 1`,
      [targetSlugOrId]
    );
    if (!src) throw new Error(`Source entity not found: ${sourceSlugOrId}`);
    if (!dst) throw new Error(`Target entity not found: ${targetSlugOrId}`);
    if (src.id === dst.id) throw new Error("Source and target entity cannot be the same.");

    await tx.run(`UPDATE syllabus_units SET entity_id = $1 WHERE entity_id = $2`, [
      dst.id,
      src.id,
    ]);
    await tx.run(`UPDATE syllabus_subunits SET entity_id = $1 WHERE entity_id = $2`, [
      dst.id,
      src.id,
    ]);
    await tx.run(
      `UPDATE syllabus_entities SET parent_entity_id = $1 WHERE parent_entity_id = $2`,
      [dst.id, src.id]
    );

    const srcItems = await tx.query<{
      id: string;
      subunit_id: string;
      item_role: string;
      display_label: string | null;
      order_index: number;
    }>(
      `SELECT id, subunit_id, item_role, display_label, order_index
       FROM syllabus_subunit_items WHERE entity_id = $1`,
      [src.id]
    );
    for (const si of srcItems) {
      const collision = await tx.get<{ id: string }>(
        `SELECT id FROM syllabus_subunit_items
         WHERE subunit_id = $1 AND entity_id = $2 AND item_role = $3 LIMIT 1`,
        [si.subunit_id, dst.id, si.item_role]
      );
      if (collision) {
        await tx.run(`DELETE FROM syllabus_subunit_items WHERE id = $1`, [si.id]);
      } else {
        await tx.run(
          `UPDATE syllabus_subunit_items SET entity_id = $1 WHERE id = $2`,
          [dst.id, si.id]
        );
      }
    }

    const mergedAliases = Array.from(
      new Set([
        ...parseJsonArray(dst.aliases_json),
        ...parseJsonArray(src.aliases_json),
        src.name,
      ])
    ).filter((a) => a.toLowerCase() !== dst.name.toLowerCase());

    await tx.run(
      `UPDATE syllabus_entities SET aliases_json = $1, updated_at = $2 WHERE id = $3`,
      [JSON.stringify(mergedAliases), now, dst.id]
    );
    await tx.run(`DELETE FROM syllabus_entities WHERE id = $1`, [src.id]);

    return {
      mergedFrom: { id: src.id, slug: src.slug, name: src.name },
      mergedInto: { id: dst.id, slug: dst.slug, name: dst.name },
      aliasesCount: mergedAliases.length,
    };
  });
}

export async function updateSyllabusNode(
  payload:
    | {
        action: "update_exam";
        examIdOrSlug: string;
        title?: string;
        shortName?: string;
        category?: string;
        description?: string;
        isPublished?: boolean;
        sortOrder?: number;
      }
    | { action: "delete_exam"; examIdOrSlug: string }
    | {
        action: "upsert_unit";
        examIdOrSlug: string;
        unit: UpsertSyllabusUnitInput;
      }
    | { action: "delete_unit"; unitId: string }
    | {
        action: "upsert_subunit";
        unitId: string;
        subunit: UpsertSyllabusSubunitInput;
      }
    | { action: "delete_subunit"; subunitId: string }
    | {
        action: "attach_item";
        subunitId: string;
        item: UpsertSyllabusItemInput;
      }
    | { action: "remove_item"; itemId: string }
    | {
        action: "update_entity";
        entityIdOrSlug: string;
        name?: string;
        entityType?: SyllabusEntityType;
        parentEntitySlug?: string | null;
        aliases?: string[];
        queryFilter?: Record<string, unknown> | null;
        description?: string;
      }
    | {
        action: "merge_entities";
        sourceEntity: string;
        targetEntity: string;
      },
  dbClient?: DbClient
) {
  const db = dbClient || getDb();
  const now = new Date().toISOString();

  if (payload.action === "merge_entities") {
    return mergeSyllabusEntities(payload.sourceEntity, payload.targetEntity, db);
  }

  if (payload.action === "update_exam") {
    const ex = await db.get<{
      id: string;
      slug: string;
      title: string;
      short_name: string;
      category: string;
      description: string;
      is_published: number;
      sort_order: number;
    }>(
      `SELECT id, slug, title, short_name, category, description, is_published, sort_order
       FROM syllabus_exams WHERE id = $1 OR slug = $1 LIMIT 1`,
      [payload.examIdOrSlug]
    );
    if (!ex) throw new Error(`Exam not found: ${payload.examIdOrSlug}`);
    await db.run(
      `UPDATE syllabus_exams
       SET title = $1, short_name = $2, category = $3, description = $4,
           is_published = $5, sort_order = $6, updated_at = $7
       WHERE id = $8`,
      [
        payload.title?.trim() ?? ex.title,
        payload.shortName?.trim() ?? ex.short_name,
        payload.category?.trim() ?? ex.category,
        payload.description ?? ex.description,
        payload.isPublished === undefined ? ex.is_published : payload.isPublished ? 1 : 0,
        payload.sortOrder ?? ex.sort_order,
        now,
        ex.id,
      ]
    );
    return { updated: true, examId: ex.id, slug: ex.slug };
  }

  if (payload.action === "delete_exam") {
    const ex = await db.get<{ id: string }>(
      `SELECT id FROM syllabus_exams WHERE id = $1 OR slug = $1 LIMIT 1`,
      [payload.examIdOrSlug]
    );
    if (!ex) throw new Error(`Exam not found: ${payload.examIdOrSlug}`);
    await db.run(`DELETE FROM syllabus_exams WHERE id = $1`, [ex.id]);
    return { deleted: true, examId: ex.id };
  }

  if (payload.action === "delete_unit") {
    await db.run(`DELETE FROM syllabus_units WHERE id = $1`, [payload.unitId]);
    return { deleted: true, unitId: payload.unitId };
  }

  if (payload.action === "delete_subunit") {
    await db.run(`DELETE FROM syllabus_subunits WHERE id = $1`, [payload.subunitId]);
    return { deleted: true, subunitId: payload.subunitId };
  }

  if (payload.action === "remove_item") {
    await db.run(`DELETE FROM syllabus_subunit_items WHERE id = $1`, [payload.itemId]);
    return { deleted: true, itemId: payload.itemId };
  }

  if (payload.action === "upsert_unit") {
    const ex = await db.get<{ id: string; title: string; slug: string }>(
      `SELECT id, title, slug FROM syllabus_exams WHERE id = $1 OR slug = $1 LIMIT 1`,
      [payload.examIdOrSlug]
    );
    if (!ex) throw new Error(`Exam not found: ${payload.examIdOrSlug}`);
    return upsertSyllabusExam(
      {
        id: ex.id,
        slug: ex.slug,
        title: ex.title,
        units: [payload.unit],
      },
      db
    );
  }

  if (payload.action === "upsert_subunit") {
    const u = await db.get<{ id: string; exam_id: string }>(
      `SELECT id, exam_id FROM syllabus_units WHERE id = $1 LIMIT 1`,
      [payload.unitId]
    );
    if (!u) throw new Error(`Unit not found: ${payload.unitId}`);

    return db.transaction(async (tx) => {
      const entityCache = await buildEntityCache(tx);
      const s = payload.subunit;
      const cleanSubTitle = s.title.trim();
      const subEntity = await resolveOrCreateEntity(
        tx,
        entityCache,
        {
          name: (s.entityName || cleanSubTitle).trim(),
          entitySlug: s.entitySlug,
          entityType: s.entityType ?? (s.items && s.items.length > 0 ? "author" : "topic"),
          aliases: s.aliases,
          queryFilter: s.queryFilter,
        },
        now
      );

      const subRow = await tx.get<{ id: string }>(
        s.id
          ? `SELECT id FROM syllabus_subunits WHERE id = $1 LIMIT 1`
          : `SELECT id FROM syllabus_subunits WHERE unit_id = $1 AND LOWER(title) = LOWER($2) LIMIT 1`,
        s.id ? [s.id] : [u.id, cleanSubTitle]
      );

      let subunitId = subRow?.id || s.id || crypto.randomUUID();
      if (!subRow) {
        const cntRow = await tx.get<{ cnt: number | string }>(
          `SELECT COUNT(*) AS cnt FROM syllabus_subunits WHERE unit_id = $1`,
          [u.id]
        );
        const nextOrder = s.orderIndex ?? Number(cntRow?.cnt || 0) + 1;
        await tx.run(
          `INSERT INTO syllabus_subunits (id, unit_id, title, entity_id, order_index, notes, created_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7)`,
          [subunitId, u.id, cleanSubTitle, subEntity.id, nextOrder, s.notes ?? "", now]
        );
      } else {
        subunitId = subRow.id;
        await tx.run(
          `UPDATE syllabus_subunits
           SET title = $1, entity_id = $2, order_index = COALESCE($3, order_index), notes = COALESCE($4, notes)
           WHERE id = $5`,
          [cleanSubTitle, subEntity.id, s.orderIndex ?? null, s.notes ?? null, subunitId]
        );
      }

      const items = s.items ?? [];
      for (let iIdx = 0; iIdx < items.length; iIdx++) {
        const rawItem = items[iIdx];
        const itemObj: UpsertSyllabusItemInput =
          typeof rawItem === "string"
            ? { name: rawItem, entityType: "text", role: "prescribed_text" }
            : rawItem;
        const itemEntity = await resolveOrCreateEntity(
          tx,
          entityCache,
          {
            name: itemObj.name.trim(),
            entitySlug: itemObj.entitySlug,
            entityType: itemObj.entityType ?? "text",
            parentEntityId: subEntity.id,
            aliases: itemObj.aliases,
            queryFilter: itemObj.queryFilter,
          },
          now
        );
        await tx.run(
          `INSERT INTO syllabus_subunit_items (id, subunit_id, entity_id, item_role, display_label, order_index)
           VALUES ($1, $2, $3, $4, $5, $6)
           ON CONFLICT (subunit_id, entity_id, item_role) DO UPDATE SET
             display_label = EXCLUDED.display_label,
             order_index = EXCLUDED.order_index`,
          [
            crypto.randomUUID(),
            subunitId,
            itemEntity.id,
            itemObj.role ?? "prescribed_text",
            (itemObj.displayLabel || itemObj.name).trim(),
            iIdx + 1,
          ]
        );
      }

      return { subunitId, entityId: subEntity.id, itemsProcessed: items.length };
    });
  }

  if (payload.action === "attach_item") {
    const sub = await db.get<{ id: string; entity_id: string }>(
      `SELECT id, entity_id FROM syllabus_subunits WHERE id = $1 LIMIT 1`,
      [payload.subunitId]
    );
    if (!sub) throw new Error(`Subunit not found: ${payload.subunitId}`);
    return db.transaction(async (tx) => {
      const entityCache = await buildEntityCache(tx);
      const itemEntity = await resolveOrCreateEntity(
        tx,
        entityCache,
        {
          name: payload.item.name.trim(),
          entitySlug: payload.item.entitySlug,
          entityType: payload.item.entityType ?? "text",
          parentEntityId: sub.entity_id,
          aliases: payload.item.aliases,
          queryFilter: payload.item.queryFilter,
        },
        now
      );
      const cntRow = await tx.get<{ cnt: number | string }>(
        `SELECT COUNT(*) AS cnt FROM syllabus_subunit_items WHERE subunit_id = $1`,
        [sub.id]
      );
      const itemId = crypto.randomUUID();
      await tx.run(
        `INSERT INTO syllabus_subunit_items (id, subunit_id, entity_id, item_role, display_label, order_index)
         VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (subunit_id, entity_id, item_role) DO UPDATE SET
           display_label = EXCLUDED.display_label`,
        [
          itemId,
          sub.id,
          itemEntity.id,
          payload.item.role ?? "prescribed_text",
          (payload.item.displayLabel || payload.item.name).trim(),
          Number(cntRow?.cnt || 0) + 1,
        ]
      );
      return { attached: true, subunitId: sub.id, entityId: itemEntity.id, slug: itemEntity.slug };
    });
  }

  if (payload.action === "update_entity") {
    const ent = await db.get<InternalEntityRow>(
      `SELECT id, slug, name, entity_type, parent_entity_id, aliases_json, query_filter_json, description
       FROM syllabus_entities WHERE id = $1 OR slug = $1 LIMIT 1`,
      [payload.entityIdOrSlug]
    );
    if (!ent) throw new Error(`Entity not found: ${payload.entityIdOrSlug}`);

    let nextParentId = ent.parent_entity_id;
    if (payload.parentEntitySlug === null) {
      nextParentId = null;
    } else if (payload.parentEntitySlug) {
      const parent = await db.get<{ id: string }>(
        `SELECT id FROM syllabus_entities WHERE id = $1 OR slug = $1 LIMIT 1`,
        [payload.parentEntitySlug]
      );
      if (!parent) throw new Error(`Parent entity not found: ${payload.parentEntitySlug}`);
      nextParentId = parent.id;
    }

    await db.run(
      `UPDATE syllabus_entities
       SET name = $1,
           entity_type = $2,
           parent_entity_id = $3,
           aliases_json = $4,
           query_filter_json = $5,
           description = $6,
           updated_at = $7
       WHERE id = $8`,
      [
        payload.name?.trim() ?? ent.name,
        payload.entityType ?? ent.entity_type,
        nextParentId,
        payload.aliases !== undefined
          ? JSON.stringify(payload.aliases)
          : ent.aliases_json,
        payload.queryFilter !== undefined
          ? payload.queryFilter
            ? JSON.stringify(payload.queryFilter)
            : null
          : ent.query_filter_json,
        payload.description ?? ent.description,
        now,
        ent.id,
      ]
    );
    return { updated: true, entityId: ent.id, slug: ent.slug };
  }

  throw new Error("Unsupported syllabus update action.");
}

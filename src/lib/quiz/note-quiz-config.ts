export interface EmbeddedQuizFilterSpec {
  topics?: string[];
  exams?: string[];
  papers?: string[];
  subjects?: string[];
  tags?: string[];
  tagMatchMode?: "any" | "all";
  difficulties?: string[];
  questionTypes?: string[];
  years?: number[];
  notePaths?: string[];
  folderPaths?: string[];
  subUnitIds?: string[];
  unitIds?: string[];
  search?: string;
}

export interface NoteQuizBlockConfig {
  title?: string;
  subUnitIds: string[];
  unitIds: string[];
  filterSpec?: EmbeddedQuizFilterSpec;
  limit?: number;
}

export function toStringList(val: unknown): string[] {
  if (Array.isArray(val)) {
    return val.map((v) => String(v).trim()).filter(Boolean);
  }
  if (typeof val === "string" && val.trim().length > 0) {
    return val
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
  }
  return [];
}

export function toYearList(val: unknown): number[] {
  const rawList = Array.isArray(val)
    ? val
    : typeof val === "number"
      ? [val]
      : typeof val === "string" && val.trim().length > 0
        ? val.split(",").map((s) => s.trim())
        : [];

  const years: number[] = [];
  for (const item of rawList) {
    const n = Number(item);
    if (Number.isInteger(n) && n >= 1900 && n <= 2100) {
      years.push(n);
    }
  }
  return Array.from(new Set(years));
}

export function hasActiveFilterSpec(filterSpec?: EmbeddedQuizFilterSpec): boolean {
  if (!filterSpec) return false;
  return Boolean(
    (filterSpec.topics?.length ?? 0) > 0 ||
      (filterSpec.exams?.length ?? 0) > 0 ||
      (filterSpec.papers?.length ?? 0) > 0 ||
      (filterSpec.subjects?.length ?? 0) > 0 ||
      (filterSpec.tags?.length ?? 0) > 0 ||
      (filterSpec.difficulties?.length ?? 0) > 0 ||
      (filterSpec.questionTypes?.length ?? 0) > 0 ||
      (filterSpec.years?.length ?? 0) > 0 ||
      (filterSpec.notePaths?.length ?? 0) > 0 ||
      (filterSpec.folderPaths?.length ?? 0) > 0 ||
      (filterSpec.subUnitIds?.length ?? 0) > 0 ||
      (filterSpec.unitIds?.length ?? 0) > 0 ||
      Boolean(filterSpec.search?.trim())
  );
}

/**
 * Parses a quiz block definition from either a frontmatter `quizzes:` entry
 * or an inline ```folio-quiz YAML/JSON fenced block.
 */
export function parseQuizBlockConfig(
  raw: unknown,
  fallbackTitle?: string
): NoteQuizBlockConfig | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const rec = raw as Record<string, unknown>;

  const title =
    typeof rec.title === "string" && rec.title.trim()
      ? rec.title.trim()
      : fallbackTitle;

  const subUnitIds = toStringList(rec.sub_unit_ids ?? rec.subUnitIds);
  const unitIds = toStringList(rec.unit_ids ?? rec.unitIds);
  const tags = toStringList(rec.tags);
  const rawMatchMode = String(rec.tag_match_mode ?? rec.tagMatchMode ?? "")
    .trim()
    .toLowerCase();
  const tagMatchMode: "any" | "all" | undefined =
    rawMatchMode === "any" || rawMatchMode === "all"
      ? rawMatchMode
      : tags.length > 1
        ? "all"
        : undefined;

  const searchRaw = typeof rec.search === "string" ? rec.search.trim() : "";

  const filterSpec: EmbeddedQuizFilterSpec = {
    topics: toStringList(rec.topic ?? rec.topics),
    exams: toStringList(rec.exam ?? rec.exams),
    papers: toStringList(rec.paper ?? rec.papers),
    subjects: toStringList(rec.subject ?? rec.subjects),
    tags,
    ...(tagMatchMode ? { tagMatchMode } : {}),
    difficulties: toStringList(rec.difficulty ?? rec.difficulties),
    questionTypes: toStringList(
      rec.question_type ?? rec.question_types ?? rec.questionTypes
    ),
    years: toYearList(rec.year ?? rec.years),
    notePaths: toStringList(rec.note_path ?? rec.note_paths ?? rec.notePaths),
    folderPaths: toStringList(
      rec.folder_path ?? rec.folder_paths ?? rec.folderPaths
    ),
    subUnitIds,
    unitIds,
    ...(searchRaw ? { search: searchRaw } : {}),
  };

  const hasFilter = hasActiveFilterSpec(filterSpec);
  if (subUnitIds.length === 0 && unitIds.length === 0 && !hasFilter) {
    return null;
  }

  const rawLimit = Number(rec.limit);
  const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? rawLimit : undefined;

  return {
    title,
    subUnitIds,
    unitIds,
    filterSpec: hasFilter ? filterSpec : undefined,
    limit,
  };
}

/**
 * Extracts either multi-block `quizzes:` frontmatter entries or legacy single-quiz
 * frontmatter keys (`quiz_sub_unit_ids`, `quiz_topic`, `quiz_exam`, etc.).
 */
export function extractFrontmatterQuizBlocks(
  frontmatter: Record<string, unknown>
): NoteQuizBlockConfig[] {
  const rawQuizzes = Array.isArray(frontmatter.quizzes)
    ? frontmatter.quizzes
    : [];

  if (rawQuizzes.length > 0) {
    return rawQuizzes
      .map((item, idx) => parseQuizBlockConfig(item, `Practice Quiz ${idx + 1}`))
      .filter((cfg): cfg is NoteQuizBlockConfig => cfg !== null);
  }

  const subUnitIds = Array.from(
    new Set([
      ...toStringList(frontmatter.quiz_sub_unit_ids),
      ...toStringList(frontmatter.mockexam_sub_unit_ids),
    ])
  );
  const unitIds = Array.from(
    new Set([
      ...toStringList(frontmatter.quiz_unit_ids),
      ...toStringList(frontmatter.mockexam_unit_ids),
    ])
  );

  const fmTags = toStringList(frontmatter.quiz_tags);
  const rawMatchMode = String(frontmatter.quiz_tag_match_mode ?? "")
    .trim()
    .toLowerCase();
  const tagMatchMode: "any" | "all" | undefined =
    rawMatchMode === "any" || rawMatchMode === "all"
      ? rawMatchMode
      : fmTags.length > 1
        ? "all"
        : undefined;

  const fmSearch =
    typeof frontmatter.quiz_search === "string"
      ? frontmatter.quiz_search.trim()
      : "";

  const filterSpec: EmbeddedQuizFilterSpec = {
    topics: toStringList(frontmatter.quiz_topic ?? frontmatter.quiz_topics),
    exams: toStringList(frontmatter.quiz_exam ?? frontmatter.quiz_exams),
    papers: toStringList(frontmatter.quiz_paper ?? frontmatter.quiz_papers),
    subjects: toStringList(frontmatter.quiz_subject ?? frontmatter.quiz_subjects),
    tags: fmTags,
    ...(tagMatchMode ? { tagMatchMode } : {}),
    difficulties: toStringList(
      frontmatter.quiz_difficulty ?? frontmatter.quiz_difficulties
    ),
    questionTypes: toStringList(
      frontmatter.quiz_question_type ?? frontmatter.quiz_question_types
    ),
    years: toYearList(frontmatter.quiz_year ?? frontmatter.quiz_years),
    ...(fmSearch ? { search: fmSearch } : {}),
  };

  const hasFilter = hasActiveFilterSpec(filterSpec);
  if (subUnitIds.length === 0 && unitIds.length === 0 && !hasFilter) {
    return [];
  }

  const rawLimit = Number(frontmatter.quiz_limit ?? frontmatter.mockexam_limit);
  const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? rawLimit : undefined;

  return [
    {
      subUnitIds,
      unitIds,
      filterSpec: hasFilter ? filterSpec : undefined,
      limit,
    },
  ];
}

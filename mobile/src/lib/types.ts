export type SystemRole = "SUPER_ADMIN" | "REPO_ADMIN" | "MEMBER";

export interface UserPreferences {
  fontSize?: number;
  readerTheme?: "light" | "sepia" | "dark";
  excludedFolders?: string[];
  insightFolders?: string[];
  leaderboardOptIn?: boolean;
}

export interface MobileUser {
  id: string;
  email: string;
  name: string;
  systemRole: SystemRole;
  studySyncEnabled: boolean;
  studySyncToken: string | null;
  preferences: UserPreferences;
}

export interface RepositorySummary {
  id: string;
  slug: string;
  name: string;
  branch: string;
  lastCommitSha: string | null;
  syncStatus: string;
  lastSyncedAt: string | null;
  accessibleNoteCount: number;
}

export interface TreeNode {
  id: string;
  path: string;
  name: string;
  displayName?: string;
  nodeType: "DIR" | "FOLDER" | "FILE";
  readingMinutes?: number;
  children?: TreeNode[];
}

export interface HeadingItem {
  id: string;
  text: string;
  level: number;
}

export interface NoteQuizConfig {
  id: string;
  title: string;
  subUnitIds?: string[];
  unitIds?: string[];
  exams?: string[];
  subjects?: string[];
  topics?: string[];
  tags?: string[];
  tagMatchMode?: "any" | "all";
  questionTypes?: string[];
  difficulties?: string[];
  years?: number[];
  limit?: number;
}

export interface QuizQuestion {
  id: string;
  unitId?: string | null;
  unitTitle?: string;
  unit_title?: string;
  subUnitId?: string | null;
  subUnitTitle?: string;
  sub_unit_title?: string;
  stem: string;
  options: Array<{ key: "A" | "B" | "C" | "D" | string; text: string }>;
  correct_option_key: string;
  explanation?: string | null;
  subject?: string | null;
  topic?: string | null;
  examTag?: string | null;
  questionType?: string;
  difficulty?: string;
  year?: number | null;
}

export interface HomePayload {
  ok: boolean;
  user: MobileUser;
  repositories: RepositorySummary[];
  continueStudying: {
    repoSlug: string;
    path: string;
    parentPath: string;
    title: string;
    readingMinutes: number;
    equationCount: number;
    excerpt: string;
    scrollPercent: number;
    lastHeadingId: string | null;
    completed: boolean;
    isAutoNext: boolean;
  } | null;
  reviewDue: Array<{
    repositoryId: string;
    repoSlug: string;
    path: string;
    title: string;
    readingMinutes: number;
    quizScorePct: number | null;
    reason: "low_mastery" | "stale" | "in_progress";
  }>;
  errorSummary: {
    dueCount: number;
    reviewCount: number;
    masteredCount: number;
  };
  insights: {
    configured: boolean;
    configuredFolders?: string[];
    verdict: {
      tier: string;
      label: string;
      headline: string;
      summary: string;
    };
    progress: {
      completedNotes: number;
      startedNotes: number;
      totalNotes: number;
      completionPct: number;
    };
    performance: {
      overallAccuracyPct: number;
      accuracyDeltaPct: number | null;
      totalAttempted: number;
      quizzesTaken7d: number;
    };
    retention: {
      masteredCount: number;
      inReviewCount: number;
      dueNowCount: number;
      totalMistakes: number;
      retentionPct: number;
    };
    consistency: {
      activeDays7d: number;
      streakDays: number;
    };
    focusAreas: Array<{
      repoSlug: string;
      path: string;
      title: string;
      href?: string;
      reason: string;
      detail: string;
    }>;
  };
  bookmarks: Array<{
    repositoryId: string;
    repoSlug: string;
    path: string;
    title: string;
  }>;
  studySummary: {
    lastSyncedAt: string | null;
    todaySeconds: number;
    weekSeconds: number;
    totalSeconds: number;
    completedUnits: number;
    totalUnits: number;
    activeTimer: {
      running: boolean;
      paused: boolean;
      goalId: string | null;
      goalName?: string | null;
      subjectName?: string | null;
      unitName?: string | null;
      elapsedSeconds: number;
    } | null;
    deviceTelemetry: {
      batteryPercent: number | null;
      pluginVersion: string | null;
    } | null;
  } | null;
}

export interface SearchHitItem {
  repositoryId: string;
  repoSlug: string;
  repoName: string;
  path: string;
  parentPath: string;
  name: string;
  title: string;
  snippet: string;
  tags: string[];
  readingMinutes: number;
  equationCount: number;
  diagramCount: number;
  extension: string;
}

export interface ErrorNotebookEntry {
  id: string;
  questionId: string;
  status: "REVIEW" | "MASTERED";
  consecutiveCorrect: number;
  repetitions?: number;
  intervalDays: number;
  timesMissed: number;
  nextReviewAt: string;
  isDue?: boolean;
  stem: string;
  options: Array<{ key: string; text: string }>;
  correctOptionKey: string;
  explanation: string | null;
  topicTitle?: string;
  unitTitle?: string;
  examTitle?: string;
  subject?: string | null;
  topic?: string | null;
  examTag?: string | null;
}

export interface SyllabusExamSummary {
  id: string;
  slug: string;
  title: string;
  shortName: string;
  category: string;
  description: string;
  unitCount: number;
  subunitCount: number;
  entityCount: number;
  sharedEntityCount: number;
}

export interface SyllabusPlacement {
  examSlug: string;
  examTitle: string;
  shortName: string;
  paper: string | null;
  unitId: string;
  unitTitle: string;
  subunitTitle: string | null;
}

export interface SyllabusExamTree {
  exam: SyllabusExamSummary;
  papers: string[];
  units: Array<{
    id: string;
    paper: string | null;
    unitNumber: number;
    title: string;
    alsoIn: SyllabusPlacement[];
    subunits: Array<{
      id: string;
      title: string;
      notes: string;
      entity: { id: string; slug: string; name: string; entityType: string };
      alsoIn: SyllabusPlacement[];
      questionCount: number;
      quizFilter: Record<string, unknown>;
      items: Array<{
        id: string;
        displayLabel: string;
        role: string;
        alsoIn: SyllabusPlacement[];
        questionCount: number;
        quizFilter: Record<string, unknown>;
      }>;
    }>;
  }>;
}

export interface StudyUnitView {
  id: string;
  name: string;
  completed: boolean;
  completedAt: string | null;
  studySeconds: number;
  revisionCount: number;
  lastStudiedDate: string | null;
}

export interface StudySubjectView {
  id: string;
  goalId: string;
  name: string;
  paperGroup: string | null;
  targetWeightPct: number | null;
  studySeconds: number;
  completedUnits: number;
  totalUnits: number;
  units: StudyUnitView[];
}

export interface StudyGoalView {
  id: string;
  name: string;
  status: string;
  dailyTargetMinutes: number | null;
  examDate: string | null;
  todaySeconds: number;
  studySeconds: number;
  completedUnits: number;
  totalUnits: number;
  subjects: StudySubjectView[];
  summary: {
    currentStreakDays: number;
    bestStreakDays: number;
    studiedToday: boolean;
    activeDaysCount: number;
    metTargetDays: number;
    daysLeft: number | null;
    untouchedUnits: number;
    completionPct: number;
    requiredUnitsPerDay: number | null;
    avgSessionSeconds: number;
    bestDaySeconds: number;
  };
}

export interface StudySessionView {
  id: string;
  goalId: string;
  goalName: string;
  subjectName: string;
  unitName: string | null;
  date: string;
  startTime: string;
  endTime: string;
  startHour: number;
  durationSeconds: number;
  source: string | null;
  activityType: string | null;
  notes: string | null;
}

export interface StudyDashboardResponse {
  ok: boolean;
  activeTimer: {
    running: boolean;
    paused: boolean;
    goalName: string | null;
    subjectName: string | null;
    unitName: string | null;
    elapsedSeconds: number;
    totalPausedSeconds: number;
  } | null;
  deviceTelemetry: {
    deviceId: string;
    batteryPercent: number | null;
    pluginVersion: string | null;
    updatedAt: string;
  } | null;
  totalSeconds: number;
  todaySeconds: number;
  weekSeconds: number;
  totalSessions: number;
  completedUnits: number;
  totalUnits: number;
  lastSyncedAt: string | null;
  goals: StudyGoalView[];
  recentSessions: StudySessionView[];
  dailyHistory: Array<{ date: string; totalSeconds: number; sessionsCount: number }>;
  hourlyToday: number[];
  hourlyAllTime: number[];
  activityBreakdown: Array<{ type: string; seconds: number; count: number }>;
}

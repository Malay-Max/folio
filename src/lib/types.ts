export type SystemRole = "SUPER_ADMIN" | "REPO_ADMIN" | "MEMBER";
export type UserStatus = "ACTIVE" | "INVITED" | "SUSPENDED";
export type ThemeMode = "light" | "dark" | "sepia";
export type FontFamilyPref = "newsreader" | "inter" | "mono";
export type LineMeasurePref = "58ch" | "72ch" | "full";
export type FontSizePref = "sm" | "md" | "lg";

export interface UserPreferences {
  theme: ThemeMode;
  fontFamily: FontFamilyPref;
  lineMeasure: LineMeasurePref;
  fontSize: FontSizePref;
  showFrontmatter: boolean;
  showCommitMeta: boolean;
  leaderboardOptIn?: boolean;
  excludedFolders?: string[];
  insightFolders?: string[];
}

export const DEFAULT_USER_PREFERENCES: UserPreferences = {
  theme: "light",
  fontFamily: "newsreader",
  lineMeasure: "72ch",
  fontSize: "md",
  showFrontmatter: true,
  showCommitMeta: true,
  leaderboardOptIn: false,
  excludedFolders: ["assets", "templates", ".obsidian", ".trash"],
  insightFolders: [],
};

export interface UserRecord {
  id: string;
  email: string;
  name: string;
  systemRole: SystemRole;
  status: UserStatus;
  preferences: UserPreferences;
  groupIds: string[];
  groupNames: string[];
  studySyncEnabled?: boolean;
  studySyncToken?: string | null;
  createdAt: string;
}

export type AuthType = "NONE" | "HTTPS_PAT" | "SSH_KEY";
export type SyncStatus = "IDLE" | "SYNCING" | "ERROR";

export interface RepositoryRecord {
  id: string;
  slug: string;
  name: string;
  remoteUrl: string;
  branch: string;
  authType: AuthType;
  pollIntervalMinutes: number;
  lastCommitSha: string | null;
  lastCommitAt: string | null;
  syncStatus: SyncStatus;
  lastError: string | null;
  ignoreGlobs: string[];
  enableWikilinks: boolean;
  showCommitAuthor: boolean;
  lastSyncedAt: string | null;
  createdAt: string;
  hasCredentials: boolean;
  hasWebhookSecret: boolean;
}

export type NodeType = "DIR" | "FILE";

export interface HeadingItem {
  level: number;
  text: string;
  id: string;
}

export interface RepoNodeRecord {
  id: string;
  repositoryId: string;
  path: string;
  parentPath: string;
  name: string;
  nodeType: NodeType;
  extension: string;
  contentSha: string;
  title: string | null;
  frontmatter: Record<string, unknown>;
  headings: HeadingItem[];
  wordCount: number;
  readingMinutes: number;
  equationCount: number;
  diagramCount: number;
  lastCommitAt: string | null;
  lastCommitAuthor: string | null;
}

export interface TreeNode {
  path: string;
  name: string;
  displayName: string;
  nodeType: NodeType;
  extension: string;
  contentSha?: string;
  readingMinutes?: number;
  children?: TreeNode[];
  fileCount?: number;
  isRestrictedIndicator?: boolean;
}

export type PrincipalType = "USER" | "GROUP" | "AUTHENTICATED" | "PUBLIC";
export type ScopeType = "REPO" | "FOLDER" | "FILE";
export type RuleEffect = "ALLOW" | "DENY";
export type PermissionLevel = "READ" | "EXPORT";

export interface AccessRuleRecord {
  id: string;
  repositoryId: string;
  principalType: PrincipalType;
  principalId: string | null;
  principalLabel?: string;
  scopeType: ScopeType;
  pathPattern: string;
  recursive: boolean;
  effect: RuleEffect;
  permission: PermissionLevel;
  createdAt: string;
}

export interface SyncJobRecord {
  id: string;
  repositoryId: string;
  triggerType: "MANUAL" | "WEBHOOK" | "POLL" | "SEED";
  status: "PENDING" | "RUNNING" | "SUCCEEDED" | "FAILED";
  fromSha: string | null;
  toSha: string | null;
  filesChanged: number;
  errorMessage: string | null;
  startedAt: string;
  finishedAt: string | null;
}

export interface NoteProgressRecord {
  repositoryId: string;
  path: string;
  completed: boolean;
  completedAt: string | null;
  scrollPercent: number;
  lastHeadingId: string | null;
  quizScorePct: number | null;
  quizAttempts: number;
  lastQuizzedAt: string | null;
  updatedAt: string;
}

export interface ReviewDueItem {
  repositoryId: string;
  repoSlug: string;
  repoName: string;
  path: string;
  title: string;
  readingMinutes: number;
  reason: "low_mastery" | "stale" | "incomplete";
  quizScorePct: number | null;
  completed: boolean;
  lastActivityAt: string;
}

export interface NoteShareRecord {
  id: string;
  repositoryId: string;
  path: string;
  hasPassword: boolean;
  expiresAt: string;
  revokedAt: string | null;
  viewCount: number;
  createdAt: string;
}

export interface LeaderboardTopicStat {
  label: string;
  attempted: number;
  accuracyPct: number;
}

export interface LeaderboardEntry {
  userId: string;
  name: string;
  totalAttempted: number;
  totalCorrect: number;
  accuracyPct: number;
  sessionsCount: number;
  isCurrentUser: boolean;
  topStreakWeeks?: number;
  bestScorePct?: number;
  avgScorePct?: number;
  activeDays?: boolean[];
  activeDaysCount?: number;
  avgQuestionsPerActiveDay?: number;
  topTopics?: LeaderboardTopicStat[];
}

import picomatch from "picomatch";
import type {
  AccessRuleRecord,
  PermissionLevel,
  RepoNodeRecord,
  SystemRole,
  TreeNode,
} from "@/lib/types";

export interface PrincipalContext {
  userId: string | null;
  systemRole: SystemRole | "ANONYMOUS";
  groupIds: string[];
  isAuthenticated: boolean;
  excludedFolders?: string[];
}

export function isPathExcludedByFolders(
  notePath: string,
  excludedFolders?: string[]
): boolean {
  if (!excludedFolders || excludedFolders.length === 0) return false;
  const norm = normalizeRepoPath(notePath).toLowerCase();
  if (!norm) return false;
  const segments = norm.split("/");
  // Check directory segments (all except filename for FILE, or all segments)
  const dirSegments = segments.slice(0, -1);

  for (const rawRule of excludedFolders) {
    const rule = normalizeRepoPath(rawRule).toLowerCase();
    if (!rule) continue;
    if (rule.includes("/")) {
      if (norm === rule || norm.startsWith(`${rule}/`)) {
        return true;
      }
    } else if (dirSegments.includes(rule) || segments[0] === rule) {
      return true;
    }
  }
  return false;
}

export interface AclEvaluation {
  allowed: boolean;
  canExport: boolean;
  reason: string;
  winningRule: AccessRuleRecord | null;
  matchedRules: AccessRuleRecord[];
}

export function normalizeRepoPath(rawPath: string): string {
  const cleaned = rawPath
    .replace(/\\/g, "/")
    .replace(/^\/+/, "")
    .replace(/\/+$/, "");
  const parts: string[] = [];
  for (const seg of cleaned.split("/")) {
    if (!seg || seg === ".") continue;
    if (seg === "..") {
      parts.pop();
    } else {
      parts.push(seg);
    }
  }
  return parts.join("/");
}

export function isPathTraversalAttempt(rawPath: string): boolean {
  const unix = rawPath.replace(/\\/g, "/");
  return unix.split("/").some((seg) => seg === "..");
}

function principalTier(
  rule: AccessRuleRecord,
  ctx: PrincipalContext
): number | null {
  if (rule.principalType === "USER") {
    return ctx.userId && rule.principalId === ctx.userId ? 3 : null;
  }
  if (rule.principalType === "GROUP") {
    return rule.principalId && ctx.groupIds.includes(rule.principalId) ? 2 : null;
  }
  if (rule.principalType === "AUTHENTICATED") {
    return ctx.isAuthenticated ? 1 : null;
  }
  if (rule.principalType === "PUBLIC") {
    return 0;
  }
  return null;
}

interface SpecificityScore {
  scopeRank: number; // FILE=3, FOLDER=2, REPO=1
  depth: number;
  principalTier: number;
}

function matchRuleToPath(
  rule: AccessRuleRecord,
  targetPath: string
): { matched: boolean; depth: number; scopeRank: number } {
  const normTarget = normalizeRepoPath(targetPath);
  const pattern = normalizeRepoPath(rule.pathPattern);

  if (rule.scopeType === "REPO" || pattern === "*" || pattern === "") {
    return { matched: true, depth: 0, scopeRank: 1 };
  }

  if (rule.scopeType === "FILE") {
    if (normTarget === pattern) {
      const depth = pattern.split("/").filter(Boolean).length;
      return { matched: true, depth, scopeRank: 3 };
    }
    return { matched: false, depth: 0, scopeRank: 0 };
  }

  // FOLDER scope
  const folderBase = pattern.replace(/\/\*+$/, "");
  if (folderBase === normTarget) {
    // Target is the folder itself
    const depth = folderBase.split("/").filter(Boolean).length;
    return { matched: true, depth, scopeRank: 2 };
  }

  if (pattern.includes("*") && !pattern.endsWith("/**") && !pattern.endsWith("/*")) {
    const isMatch = picomatch(pattern, { dot: true });
    if (isMatch(normTarget)) {
      const depth = folderBase.split("/").filter(Boolean).length;
      return { matched: true, depth, scopeRank: 2 };
    }
    return { matched: false, depth: 0, scopeRank: 0 };
  }

  const prefix = folderBase ? folderBase + "/" : "";
  if (!normTarget.startsWith(prefix)) {
    return { matched: false, depth: 0, scopeRank: 0 };
  }

  const remainder = normTarget.slice(prefix.length);
  if (!rule.recursive && remainder.includes("/")) {
    // Shallow folder match: only immediate children
    return { matched: false, depth: 0, scopeRank: 0 };
  }

  const depth = folderBase ? folderBase.split("/").filter(Boolean).length : 0;
  return { matched: true, depth, scopeRank: 2 };
}

function compareSpecificity(a: SpecificityScore, b: SpecificityScore): number {
  if (a.scopeRank !== b.scopeRank) return a.scopeRank - b.scopeRank;
  if (a.depth !== b.depth) return a.depth - b.depth;
  return a.principalTier - b.principalTier;
}

export function evaluatePathAccess(
  ctx: PrincipalContext,
  rules: AccessRuleRecord[],
  targetPath: string,
  requiredPermission: PermissionLevel = "READ"
): AclEvaluation {
  if (ctx.systemRole === "SUPER_ADMIN" || ctx.systemRole === "REPO_ADMIN") {
    return {
      allowed: true,
      canExport: true,
      reason: `Bypassed via ${ctx.systemRole} system role`,
      winningRule: null,
      matchedRules: [],
    };
  }

  const candidates: Array<{
    rule: AccessRuleRecord;
    score: SpecificityScore;
  }> = [];

  for (const rule of rules) {
    const pTier = principalTier(rule, ctx);
    if (pTier === null) continue;
    const pathMatch = matchRuleToPath(rule, targetPath);
    if (!pathMatch.matched) continue;

    candidates.push({
      rule,
      score: {
        scopeRank: pathMatch.scopeRank,
        depth: pathMatch.depth,
        principalTier: pTier,
      },
    });
  }

  if (candidates.length === 0) {
    return {
      allowed: false,
      canExport: false,
      reason: "Implicit Deny: no matching ALLOW rule found for this path",
      winningRule: null,
      matchedRules: [],
    };
  }

  // Find highest path specificity (scopeRank + depth), then principalTier
  let bestScore = candidates[0].score;
  for (const c of candidates) {
    if (compareSpecificity(c.score, bestScore) > 0) {
      bestScore = c.score;
    }
  }

  const topTierCandidates = candidates.filter(
    (c) => compareSpecificity(c.score, bestScore) === 0
  );

  // Explicit DENY overrides ALLOW at equal specificity
  const denyRule = topTierCandidates.find((c) => c.rule.effect === "DENY");
  if (denyRule) {
    return {
      allowed: false,
      canExport: false,
      reason: `Denied by ${denyRule.rule.scopeType} rule (${denyRule.rule.pathPattern}) for ${denyRule.rule.principalType}`,
      winningRule: denyRule.rule,
      matchedRules: candidates.map((c) => c.rule),
    };
  }

  const allowRule = topTierCandidates.find((c) => c.rule.effect === "ALLOW");
  if (!allowRule) {
    return {
      allowed: false,
      canExport: false,
      reason: "Default Deny",
      winningRule: null,
      matchedRules: candidates.map((c) => c.rule),
    };
  }

  const hasExport = topTierCandidates.some(
    (c) => c.rule.effect === "ALLOW" && c.rule.permission === "EXPORT"
  );

  if (requiredPermission === "EXPORT" && !hasExport) {
    return {
      allowed: false,
      canExport: false,
      reason: `READ allowed, but EXPORT permission denied by rule (${allowRule.rule.pathPattern})`,
      winningRule: allowRule.rule,
      matchedRules: candidates.map((c) => c.rule),
    };
  }

  return {
    allowed: true,
    canExport: hasExport,
    reason: `Allowed by ${allowRule.rule.scopeType} rule (${allowRule.rule.pathPattern}) for ${allowRule.rule.principalType}`,
    winningRule: allowRule.rule,
    matchedRules: candidates.map((c) => c.rule),
  };
}

const naturalCollator = new Intl.Collator(undefined, {
  numeric: true,
  sensitivity: "base",
});

export function naturalCompare(a: string, b: string): number {
  return naturalCollator.compare(a, b);
}

/**
 * Builds an exact, natural-sorted directory tree pruned strictly to files
 * authorized by evaluatePathAccess. Empty directories with zero accessible
 * descendants are omitted so restricted folders never leak.
 */
export function buildPrunedTree(
  nodes: RepoNodeRecord[],
  ctx: PrincipalContext,
  rules: AccessRuleRecord[]
): TreeNode[] {
  const dirMap = new Map<string, TreeNode>();
  const rootChildren: TreeNode[] = [];

  const ensureDir = (dirPath: string): TreeNode => {
    const existing = dirMap.get(dirPath);
    if (existing) return existing;

    const parts = dirPath.split("/");
    const name = parts[parts.length - 1];
    const dirNode: TreeNode = {
      path: dirPath,
      name,
      displayName: name,
      nodeType: "DIR",
      extension: "",
      children: [],
      fileCount: 0,
    };
    dirMap.set(dirPath, dirNode);

    if (parts.length === 1) {
      rootChildren.push(dirNode);
    } else {
      const parentPath = parts.slice(0, -1).join("/");
      const parent = ensureDir(parentPath);
      parent.children!.push(dirNode);
    }
    return dirNode;
  };

  for (const node of nodes) {
    if (node.nodeType !== "FILE") continue;
    if (isPathExcludedByFolders(node.path, ctx.excludedFolders)) continue;
    const evaluation = evaluatePathAccess(ctx, rules, node.path, "READ");
    if (!evaluation.allowed) continue;

    const fileTreeNode: TreeNode = {
      path: node.path,
      name: node.name,
      displayName: node.name,
      nodeType: "FILE",
      extension: node.extension,
      contentSha: node.contentSha,
      readingMinutes: node.readingMinutes || 1,
    };

    if (!node.parentPath) {
      rootChildren.push(fileTreeNode);
    } else {
      const parentDir = ensureDir(node.parentPath);
      parentDir.children!.push(fileTreeNode);
    }
  }

  const sortAndCount = (items: TreeNode[]): number => {
    items.sort((a, b) => {
      if (a.nodeType !== b.nodeType) {
        return a.nodeType === "DIR" ? -1 : 1;
      }
      return naturalCompare(a.name, b.name);
    });

    let totalFiles = 0;
    for (const item of items) {
      if (item.nodeType === "FILE") {
        totalFiles += 1;
      } else if (item.children) {
        const count = sortAndCount(item.children);
        item.fileCount = count;
        totalFiles += count;
      }
    }
    return totalFiles;
  };

  sortAndCount(rootChildren);
  return rootChildren;
}

export function flattenAuthorizedFiles(tree: TreeNode[]): TreeNode[] {
  const out: TreeNode[] = [];
  const walk = (items: TreeNode[]) => {
    for (const item of items) {
      if (item.nodeType === "FILE") {
        out.push(item);
      } else if (item.children) {
        walk(item.children);
      }
    }
  };
  walk(tree);
  return out;
}

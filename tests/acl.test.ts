import { describe, expect, it } from "vitest";
import {
  buildPrunedTree,
  evaluatePathAccess,
  isPathTraversalAttempt,
  naturalCompare,
  type PrincipalContext,
} from "@/lib/acl/engine";
import type { AccessRuleRecord, RepoNodeRecord } from "@/lib/types";

const memberCtx: PrincipalContext = {
  userId: "user-alex",
  systemRole: "MEMBER",
  groupIds: ["group-math", "group-cs"],
  isAuthenticated: true,
};

const adminCtx: PrincipalContext = {
  userId: "user-admin",
  systemRole: "SUPER_ADMIN",
  groupIds: [],
  isAuthenticated: true,
};

const sampleRules: AccessRuleRecord[] = [
  {
    id: "r1",
    repositoryId: "repo-1",
    principalType: "GROUP",
    principalId: "group-math",
    scopeType: "FOLDER",
    pathPattern: "01-Mathematics/**",
    recursive: true,
    effect: "ALLOW",
    permission: "READ",
    createdAt: "2026-01-01",
  },
  {
    id: "r2",
    repositoryId: "repo-1",
    principalType: "USER",
    principalId: "user-alex",
    scopeType: "FILE",
    pathPattern: "01-Mathematics/01-Linear-Algebra/03-svd.md",
    recursive: false,
    effect: "DENY",
    permission: "READ",
    createdAt: "2026-01-01",
  },
  {
    id: "r3",
    repositoryId: "repo-1",
    principalType: "GROUP",
    principalId: "group-cs",
    scopeType: "FOLDER",
    pathPattern: "04-Personal-Archive/**",
    recursive: true,
    effect: "DENY",
    permission: "READ",
    createdAt: "2026-01-01",
  },
  {
    id: "r4",
    repositoryId: "repo-1",
    principalType: "USER",
    principalId: "user-alex",
    scopeType: "FILE",
    pathPattern: "04-Personal-Archive/01-shared-faq.md",
    recursive: false,
    effect: "ALLOW",
    permission: "READ",
    createdAt: "2026-01-01",
  },
];

describe("Path-Based RBAC Engine", () => {
  it("allows SUPER_ADMIN unconditionally", () => {
    const res = evaluatePathAccess(
      adminCtx,
      sampleRules,
      "04-Personal-Archive/secret.md"
    );
    expect(res.allowed).toBe(true);
  });

  it("enforces implicit default deny for unmatched paths", () => {
    const res = evaluatePathAccess(
      memberCtx,
      sampleRules,
      "03-Organic-Chemistry/01-stereo.md"
    );
    expect(res.allowed).toBe(false);
  });

  it("enforces exact FILE DENY overriding ancestor FOLDER ALLOW", () => {
    const allowedSibling = evaluatePathAccess(
      memberCtx,
      sampleRules,
      "01-Mathematics/01-Linear-Algebra/02-spectral.md"
    );
    expect(allowedSibling.allowed).toBe(true);

    const deniedFile = evaluatePathAccess(
      memberCtx,
      sampleRules,
      "01-Mathematics/01-Linear-Algebra/03-svd.md"
    );
    expect(deniedFile.allowed).toBe(false);
  });

  it("enforces exact FILE ALLOW overriding ancestor FOLDER DENY", () => {
    const deniedArchive = evaluatePathAccess(
      memberCtx,
      sampleRules,
      "04-Personal-Archive/02-private.md"
    );
    expect(deniedArchive.allowed).toBe(false);

    const allowedException = evaluatePathAccess(
      memberCtx,
      sampleRules,
      "04-Personal-Archive/01-shared-faq.md"
    );
    expect(allowedException.allowed).toBe(true);
  });

  it("breaks equal-specificity ties with DENY overriding ALLOW", () => {
    const tieRules: AccessRuleRecord[] = [
      {
        id: "t1",
        repositoryId: "repo-1",
        principalType: "GROUP",
        principalId: "group-math",
        scopeType: "FOLDER",
        pathPattern: "02-CS/**",
        recursive: true,
        effect: "ALLOW",
        permission: "READ",
        createdAt: "2026-01-01",
      },
      {
        id: "t2",
        repositoryId: "repo-1",
        principalType: "GROUP",
        principalId: "group-cs",
        scopeType: "FOLDER",
        pathPattern: "02-CS/**",
        recursive: true,
        effect: "DENY",
        permission: "READ",
        createdAt: "2026-01-01",
      },
    ];
    const res = evaluatePathAccess(memberCtx, tieRules, "02-CS/intro.md");
    expect(res.allowed).toBe(false);
  });

  it("prunes unauthorized folders and sorts naturally", () => {
    const nodes: RepoNodeRecord[] = [
      {
        id: "n1",
        repositoryId: "repo-1",
        path: "01-Mathematics/10-integrals.md",
        parentPath: "01-Mathematics",
        name: "10-integrals.md",
        nodeType: "FILE",
        extension: ".md",
        contentSha: "a",
        title: "Integrals",
        frontmatter: {},
        headings: [],
        wordCount: 100,
        readingMinutes: 1,
        equationCount: 0,
        diagramCount: 0,
        lastCommitAt: null,
        lastCommitAuthor: null,
      },
      {
        id: "n2",
        repositoryId: "repo-1",
        path: "01-Mathematics/02-limits.md",
        parentPath: "01-Mathematics",
        name: "02-limits.md",
        nodeType: "FILE",
        extension: ".md",
        contentSha: "b",
        title: "Limits",
        frontmatter: {},
        headings: [],
        wordCount: 100,
        readingMinutes: 1,
        equationCount: 0,
        diagramCount: 0,
        lastCommitAt: null,
        lastCommitAuthor: null,
      },
      {
        id: "n3",
        repositoryId: "repo-1",
        path: "03-Organic-Chemistry/01-stereo.md",
        parentPath: "03-Organic-Chemistry",
        name: "01-stereo.md",
        nodeType: "FILE",
        extension: ".md",
        contentSha: "c",
        title: "Stereo",
        frontmatter: {},
        headings: [],
        wordCount: 100,
        readingMinutes: 1,
        equationCount: 0,
        diagramCount: 0,
        lastCommitAt: null,
        lastCommitAuthor: null,
      },
    ];

    const tree = buildPrunedTree(nodes, memberCtx, sampleRules);
    expect(tree.map((t) => t.name)).toEqual([
      "01-Mathematics",
      "04-Personal-Archive",
    ].filter((name) => name === "01-Mathematics"));
    expect(tree[0].children?.map((c) => c.name)).toEqual([
      "02-limits.md",
      "10-integrals.md",
    ]);
    expect(naturalCompare("02-a", "10-a")).toBeLessThan(0);
  });

  it("detects path traversal attempts", () => {
    expect(isPathTraversalAttempt("../../etc/passwd")).toBe(true);
    expect(isPathTraversalAttempt("01-Mathematics/02-limits.md")).toBe(false);
  });
});

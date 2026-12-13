import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import simpleGit from "simple-git";
import { getDb } from "./index";
import { hashPassword } from "@/lib/crypto";
import { DEFAULT_IGNORE_GLOBS, syncRepository } from "@/lib/git/sync";
import { ensureQuizSeedLoaded } from "./quiz-queries";
import { backfillQuestionBankMetadata } from "./quiz-backfill";
import {
  ensurePyqNotesSeedLoaded,
  ensureQuestionBankNormalized,
} from "./quiz-normalize";
import { DEFAULT_USER_PREFERENCES } from "@/lib/types";

let bootstrapPromise: Promise<void> | null = null;

function writeSeedFile(baseDir: string, relPath: string, content: string) {
  const full = path.join(baseDir, relPath);
  const dir = path.dirname(full);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  fs.writeFileSync(full, content, "utf8");
}

async function createSampleGitVault(): Promise<string> {
  const seedRepoDir = path.resolve(
    process.cwd(),
    "data",
    "seed-repos",
    "oxford-cs-vault"
  );
  if (fs.existsSync(path.join(seedRepoDir, ".git"))) {
    return seedRepoDir;
  }

  fs.mkdirSync(seedRepoDir, { recursive: true });

  writeSeedFile(
    seedRepoDir,
    "README.md",
    `---
title: Oxford CS & Mathematics Study Vault
subject: Overview
tags: [study-vault, index]
---

# Oxford CS & Mathematics Study Vault

Welcome to the curated read-only study library synced directly from Git.

> [!info] Vault Organization
> Notes are organized by subject and ordered naturally (\`01-\`, \`02-\`, \`10-\`). Use the left sidebar tree or press \`⌘K\` to jump directly to any theorem, formula, or diagram.

## Subjects Included
- **01-Mathematics**: Linear Algebra, Spectral Theory, Multivariable Calculus
- **02-Computer-Science**: Untyped Lambda Calculus, Dynamic Programming
- **03-Organic-Chemistry**: Stereochemistry & Reaction Mechanisms
- **04-Personal-Archive**: Owner-only private notes & mistake logs (protected via RBAC)
`
  );

  writeSeedFile(
    seedRepoDir,
    "01-Mathematics/01-Linear-Algebra/01-vector-spaces.md",
    `---
title: Vector Spaces & Inner Products
subject: MATH-201
difficulty: Intermediate
tags: [linear-algebra, inner-product, hilbert]
---

# Vector Spaces & Inner Products

A **vector space** $V$ over a field $\\mathbb{F} \\in \\{\\mathbb{R}, \\mathbb{C}\\}$ equipped with an inner product $\\langle \\cdot, \\cdot \\rangle : V \\times V \\to \\mathbb{F}$ acquires a canonical geometry of length and orthogonality.

## Inner Product Axioms

For all $u, v, w \\in V$ and $\\alpha \\in \\mathbb{F}$:
1. **Conjugate Symmetry:** $\\langle u, v \\rangle = \\overline{\\langle v, u \\rangle}$
2. **Linearity in First Argument:** $\\langle \\alpha u + v, w \\rangle = \\alpha \\langle u, w \\rangle + \\langle v, w \\rangle$
3. **Positive Definiteness:** $\\langle v, v \\rangle \\ge 0$ with equality iff $v = 0$

> [!definition] Induced Norm & Cauchy–Schwarz
> The induced norm is $\\|v\\| = \\sqrt{\\langle v, v \\rangle}$ and satisfies:
> $$|\\langle u, v \\rangle| \\le \\|u\\| \\, \\|v\\|$$

> [!question]- Self-Test: When does Cauchy–Schwarz hold with equality?
> Equality $|\\langle u, v \\rangle| = \\|u\\|\\|v\\|$ holds if and only if $u$ and $v$ are **linearly dependent**.

Next chapter: [Spectral Theorem & Eigendecomposition](./02-eigenvalues-and-spectral-theorem.md)
`
  );

  writeSeedFile(
    seedRepoDir,
    "01-Mathematics/01-Linear-Algebra/assets/orthogonal-projection.svg",
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 360 160" width="360" height="160">
  <rect width="360" height="160" rx="12" fill="#eff4ff"/>
  <line x1="30" y1="130" x2="330" y2="130" stroke="#94a3b8" stroke-dasharray="4 4" stroke-width="1.5"/>
  <line x1="80" y1="145" x2="80" y2="18" stroke="#94a3b8" stroke-dasharray="4 4" stroke-width="1.5"/>
  <line x1="80" y1="130" x2="275" y2="74" stroke="#3525cd" stroke-width="3" stroke-linecap="round"/>
  <polygon points="275,74 261,72 265,83" fill="#3525cd"/>
  <line x1="80" y1="130" x2="48" y2="28" stroke="#5c00ca" stroke-width="3" stroke-linecap="round"/>
  <polygon points="48,28 45,42 56,38" fill="#5c00ca"/>
  <path d="M 98 125 L 93 107 L 75 112" fill="none" stroke="#0b1c30" stroke-width="1.5"/>
  <text x="284" y="76" font-family="monospace" font-size="14" fill="#3525cd">λ₁u₁</text>
  <text x="22" y="25" font-family="monospace" font-size="14" fill="#5c00ca">λ₂u₂</text>
  <text x="115" y="148" font-family="sans-serif" font-size="12" fill="#464555">Orthogonal Eigenspace Projection (u₁ ⊥ u₂)</text>
</svg>`
  );

  writeSeedFile(
    seedRepoDir,
    "01-Mathematics/01-Linear-Algebra/02-eigenvalues-and-spectral-theorem.md",
    `---
title: Spectral Theorem & Eigendecomposition in Finite Dimensions
subject: MATH-201
difficulty: Advanced
tags: [spectral-theory, eigenvalues, linear-algebra]
---

# Spectral Theorem & Eigendecomposition in Finite Dimensions

*Rigorous treatise on orthogonal canonical transformations, self-adjoint operator decomposition, and quadratic forms.*

In functional analysis and finite-dimensional linear algebra, the **Spectral Theorem** provides an authoritative foundation for decomposing linear operators acting upon inner product spaces. For any self-adjoint or real symmetric linear transformation, there exists an orthonormal basis consisting exclusively of eigenvectors.

Geometrically, any symmetric operator $A \\in \\mathbb{R}^{n \\times n}$ acts as a pure axis scaling transformation along mutually orthogonal directions, eliminating rotational shears in the canonical eigenspace.

> [!info] Theorem 4.1 (Finite-Dimensional Spectral Decomposition)
> Let $V$ be a finite-dimensional real inner product space and let $T: V \\to V$ be a self-adjoint linear operator. Then $V$ possesses an orthonormal basis of eigenvectors for $T$. Equivalently, if $A \\in \\mathbb{R}^{n \\times n}$ is symmetric, there exists an orthogonal matrix $Q$ and real diagonal matrix $\\Lambda$ such that:
> $$A = Q \\Lambda Q^T = \\sum_{i=1}^{n} \\lambda_i q_i q_i^T$$

## Orthogonal Projector Derivation

By exploiting mutual orthogonality $q_i^T q_j = \\delta_{ij}$, the outer products $P_i = q_i q_i^T$ form a resolution of the identity:

$$\\mathbb{I}_n = \\sum_{i=1}^{n} q_i q_i^T = P_1 + P_2 + \\dots + P_n$$

where $P_i P_j = 0$ for all $i \\neq j$ and $P_i^2 = P_i$. Applying $A$ to eigenvector $q_k$:

$$A q_k = \\left( \\sum_{i=1}^{n} \\lambda_i q_i q_i^T \\right) q_k = \\lambda_k q_k (q_k^T q_k) = \\lambda_k q_k$$

![Orthogonal Eigenspace Projection](./assets/orthogonal-projection.svg)

> [!question]- Self-Test: Why must the eigenvalues of a Hermitian matrix be strictly real?
> **Formal Proof:** Let $A = A^*$ be a complex Hermitian matrix ($A \\in \\mathbb{C}^{n \\times n}$), with eigenvector $v \\neq 0$ and eigenvalue $\\lambda \\in \\mathbb{C}$ such that $Av = \\lambda v$.
>
> $$\\langle Av, v \\rangle = (Av)^* v = \\bar{\\lambda} \\|v\\|^2$$
> $$\\langle v, A^* v \\rangle = \\langle v, Av \\rangle = \\lambda \\|v\\|^2$$
>
> Since $A = A^*$ and $\\|v\\| \\neq 0$, we conclude $\\bar{\\lambda} = \\lambda$, hence $\\lambda \\in \\mathbb{R}$. $\\blacksquare$

## Matrix Decomposition Decision Tree

\`\`\`mermaid
flowchart LR
    A["Real Symmetric Matrix A = Aᵀ"] --> B["Gram-Schmidt Orthonormalization QᵀQ = I"]
    B --> C["Diagonal Spectral Form Λ"]
    C --> D["Rayleigh Quotient Optimization"]
\`\`\`

## Operator Comparison Table

| Operator Class | Condition | Eigenvalues | Eigenvectors |
| :--- | :--- | :--- | :--- |
| Real Symmetric | $A = A^T$ | Strictly Real ($\\mathbb{R}$) | Orthogonal ($Q^T Q = I$) |
| Complex Hermitian | $A = A^*$ | Strictly Real ($\\mathbb{R}$) | Unitary ($U^* U = I$) |
| Unitary | $U^* U = I$ | Unit Circle ($|\\lambda| = 1$) | Orthogonal |
| Normal | $T T^* = T^* T$ | Complex ($\\mathbb{C}$) | Orthonormal Basis |

## NumPy Verification

\`\`\`python
import numpy as np

# 1. Construct a symmetric 3x3 operator
A = np.array([[4.0, 1.0, -2.0],
              [1.0, 2.0,  0.0],
              [-2.0, 0.0, 5.0]])

# 2. Compute eigenvalues & orthonormal eigenvectors via eigh
eigenvalues, Q = np.linalg.eigh(A)

# 3. Confirm orthogonal reconstruction: A == Q @ diag(lambdas) @ Q.T
reconstructed_A = Q @ np.diag(eigenvalues) @ Q.T
residual_norm = np.linalg.norm(A - reconstructed_A)
print(f"Spectral Norm Residual: {residual_norm:.2e}")
\`\`\`
`
  );

  writeSeedFile(
    seedRepoDir,
    "01-Mathematics/01-Linear-Algebra/03-singular-value-decomposition.md",
    `---
title: Singular Value Decomposition & Low-Rank PCA
subject: MATH-201
difficulty: Advanced
tags: [svd, pca, linear-algebra]
---

# Singular Value Decomposition & Low-Rank PCA

Every rectangular matrix $M \\in \\mathbb{R}^{m \\times n}$ admits a factorization $M = U \\Sigma V^T$ where $U \\in \\mathbb{R}^{m \\times m}$ and $V \\in \\mathbb{R}^{n \\times n}$ are orthogonal and $\\Sigma$ contains non-negative singular values $\\sigma_1 \\ge \\sigma_2 \\ge \\dots \\ge 0$.

## Eckart–Young–Mirsky Theorem

The best rank-$k$ approximation in Frobenius or spectral norm is obtained by truncating the SVD:

$$M_k = \\sum_{i=1}^{k} \\sigma_i u_i v_i^T$$
`
  );

  writeSeedFile(
    seedRepoDir,
    "01-Mathematics/02-Multivariable-Calculus/01-gradients-and-jacobians.md",
    `---
title: Gradients, Directional Derivatives & Jacobians
subject: MATH-202
difficulty: Intermediate
tags: [calculus, jacobian, optimization]
---

# Gradients, Directional Derivatives & Jacobians

For a differentiable scalar field $f: \\mathbb{R}^n \\to \\mathbb{R}$, the gradient $\\nabla f(x)$ points in the direction of steepest ascent.

$$D_u f(x) = \\nabla f(x) \\cdot u = \\|\\nabla f(x)\\| \\cos\\theta$$

- [x] Gradient definition & chain rule
- [x] Jacobian matrix for vector-valued maps
- [ ] Hessian second-order optimality conditions
`
  );

  writeSeedFile(
    seedRepoDir,
    "02-Computer-Science/01-Type-Theory/01-lambda-calculus.md",
    `---
title: Untyped Lambda Calculus & Beta Reduction
subject: CS-304
difficulty: Intermediate
tags: [lambda-calculus, programming-languages]
---

# Untyped Lambda Calculus & Beta Reduction

The untyped lambda calculus is a minimal formal system for computation built solely from variables, abstraction ($\\lambda x. M$), and application ($M\\,N$).

## Reduction Rules
- **$\\alpha$-conversion:** Renaming bound variables: $\\lambda x. x \\equiv_\\alpha \\lambda y. y$
- **$\\beta$-reduction:** Function application: $(\\lambda x. M)\\,N \\to_\\beta M[x := N]$

\`\`\`mermaid
stateDiagram-v2
    [*] --> Redex: "(λx. x x) (λy. y)"
    Redex --> Reduced: "β-reduction"
    Reduced --> NormalForm: "λy. y"
    NormalForm --> [*]
\`\`\`
`
  );

  writeSeedFile(
    seedRepoDir,
    "02-Computer-Science/02-Algorithms/01-dynamic-programming.md",
    `---
title: Dynamic Programming & Optimal Substructure
subject: CS-201
difficulty: Intermediate
tags: [algorithms, dp, memoization]
---

# Dynamic Programming & Optimal Substructure

Dynamic programming solves optimization problems exhibiting **overlapping subproblems** and **optimal substructure**.

\`\`\`python
def fib_bottom_up(n: int) -> int:
    if n <= 1:
        return n
    a, b = 0, 1
    for _ in range(2, n + 1):
        a, b = b, a + b
    return b
\`\`\`
`
  );

  writeSeedFile(
    seedRepoDir,
    "03-Organic-Chemistry/01-stereochemistry.md",
    `---
title: Stereochemistry & Cahn–Ingold–Prelog Rules
subject: CHEM-210
difficulty: Intermediate
tags: [organic-chemistry, chirality, reactions]
---

# Stereochemistry & Cahn–Ingold–Prelog Rules

Chiral centers with four distinct substituents exist as non-superimposable mirror images (**enantiomers**) assigned absolute configurations $(R)$ or $(S)$.

## Acid-Catalyzed Hydration Equilibrium

$$\\ce{CH2=CH2 + H2O <=>[H+] CH3CH2OH}$$

Standard enthalpy of combustion benchmark: $\\Delta H^\\circ = \\pu{-1367 kJ/mol}$.

\`\`\`mermaid
flowchart TD
    A["Assign Priority 1 -> 4 by Atomic Number"] --> B["Orient Lowest Priority (4) Away"]
    B --> C{"1 -> 2 -> 3 Direction"}
    C -->|Clockwise| D["(R) Configuration"]
    C -->|Counter-clockwise| E["(S) Configuration"]
\`\`\`

> [!warning] Common Exam Pitfall
> If the lowest-priority group (#4) is pointing toward you on a wedge bond, reverse your clockwise/counter-clockwise assignment!
`
  );

  writeSeedFile(
    seedRepoDir,
    "04-Personal-Archive/01-my-mistake-log.md",
    `---
title: Personal Exam Mistake Log
subject: PRIVATE
tags: [mistakes, review]
---

# Personal Exam Mistake Log

1. Remember to verify Hermitian transpose vs real transpose before claiming real eigenvalues.
2. Check boundary conditions when applying Stokes' theorem on oriented manifolds.
`
  );

  writeSeedFile(
    seedRepoDir,
    "04-Personal-Archive/02-private-study-journal.md",
    `---
title: Private Study Reflection Journal
subject: PRIVATE
tags: [journal]
---

# Private Study Reflection Journal

Owner-only reflections and weekly study schedule checkpoints. Hidden from guest readers via path-based RBAC (\`DENY /04-Personal-Archive/**\`).
`
  );

  const git = simpleGit(seedRepoDir);
  await git.init();
  await git.addConfig("user.name", "Dr. A. Turing");
  await git.addConfig("user.email", "admin@folio.local");
  await git.checkoutLocalBranch("main");
  await git.add(".");
  await git.commit("Initial curated study vault commit");

  return seedRepoDir;
}

export async function ensureBootstrapped(): Promise<void> {
  if (bootstrapPromise) return bootstrapPromise;
  bootstrapPromise = (async () => {
    await ensureQuizSeedLoaded();
    const db = getDb();
    const existingUsers = await db.get<{ cnt: number }>(
      `SELECT COUNT(*) as cnt FROM users`
    );
    if (Number(existingUsers?.cnt || 0) > 0) {
      // Heal previously failed seed sync if repo exists with 0 indexed nodes
      const seedRepo = await db.get<{
        id: string;
        sync_status: string;
        last_commit_sha: string | null;
      }>(`SELECT id, sync_status, last_commit_sha FROM repositories WHERE slug = 'oxford-cs-vault'`);
      if (seedRepo) {
        const nodeCntRow = await db.get<{ cnt: number }>(
          `SELECT COUNT(*) as cnt FROM repo_nodes WHERE repository_id = $1`,
          [seedRepo.id]
        );
        if (
          Number(nodeCntRow?.cnt || 0) === 0 ||
          seedRepo.sync_status === "ERROR" ||
          !seedRepo.last_commit_sha
        ) {
          await createSampleGitVault();
          await syncRepository(seedRepo.id, "SEED");
        }
      }
      await backfillQuestionBankMetadata();
      await ensureQuestionBankNormalized();
      await ensurePyqNotesSeedLoaded();
      return;
    }

    const now = new Date().toISOString();
    const adminId = crypto.randomUUID();
    const shouldSeedDemo =
      process.env.SEED_DEMO_DATA === "true" ||
      process.env.NODE_ENV !== "production";

    const adminEmail =
      process.env.ADMIN_BOOTSTRAP_EMAIL || "admin@folio.local";
    const adminPass = process.env.ADMIN_BOOTSTRAP_PASSWORD || "AdminStudy123!";

    await db.run(
      `INSERT INTO users (id, email, name, password_hash, system_role, status, preferences, created_at)
       VALUES ($1, $2, $3, $4, 'SUPER_ADMIN', 'ACTIVE', $5, $6)`,
      [
        adminId,
        adminEmail.toLowerCase(),
        "Owner (Admin)",
        hashPassword(adminPass),
        JSON.stringify(DEFAULT_USER_PREFERENCES),
        now,
      ]
    );

    if (!shouldSeedDemo) {
      await db.run(
        `INSERT INTO audit_logs (id, actor_user_id, action, target_type, target_id, metadata, created_at)
         VALUES ($1, $2, 'BOOTSTRAP_ADMIN', 'USER', $2, $3, $4)`,
        [
          crypto.randomUUID(),
          adminId,
          JSON.stringify({ email: adminEmail.toLowerCase() }),
          now,
        ]
      );
      return;
    }

    const alexId = crypto.randomUUID();
    const mayaId = crypto.randomUUID();

    await db.run(
      `INSERT INTO users (id, email, name, password_hash, system_role, status, preferences, created_at)
       VALUES ($1, $2, $3, $4, 'MEMBER', 'ACTIVE', $5, $6)`,
      [
        alexId,
        "alex@study.local",
        "Alex Mercer (Math & CS Peer)",
        hashPassword("StudyPass123!"),
        JSON.stringify(DEFAULT_USER_PREFERENCES),
        now,
      ]
    );

    await db.run(
      `INSERT INTO users (id, email, name, password_hash, system_role, status, preferences, created_at)
       VALUES ($1, $2, $3, $4, 'MEMBER', 'ACTIVE', $5, $6)`,
      [
        mayaId,
        "maya@study.local",
        "Maya Lin (Chemistry Peer)",
        hashPassword("StudyPass123!"),
        JSON.stringify(DEFAULT_USER_PREFERENCES),
        now,
      ]
    );

    const studyGroupId = crypto.randomUUID();
    const chemGroupId = crypto.randomUUID();
    await db.run(
      `INSERT INTO groups (id, name, description, created_at) VALUES ($1, $2, $3, $4)`,
      [studyGroupId, "Math-CS-Study-Group", "Peers with access to Mathematics and CS notes", now]
    );
    await db.run(
      `INSERT INTO groups (id, name, description, created_at) VALUES ($1, $2, $3, $4)`,
      [chemGroupId, "Chem-Peers", "Peers studying Organic Chemistry notes", now]
    );
    await db.run(`INSERT INTO group_members (group_id, user_id) VALUES ($1, $2)`, [
      studyGroupId,
      alexId,
    ]);
    await db.run(`INSERT INTO group_members (group_id, user_id) VALUES ($1, $2)`, [
      chemGroupId,
      mayaId,
    ]);

    const seedRepoPath = await createSampleGitVault();
    const repoId = crypto.randomUUID();
    await db.run(
      `INSERT INTO repositories (
         id, slug, name, remote_url, branch, auth_type, poll_interval_minutes,
         sync_status, ignore_globs, enable_wikilinks, show_commit_author, created_at
       ) VALUES ($1, $2, $3, $4, 'main', 'NONE', 0, 'IDLE', $5, 1, 1, $6)`,
      [
        repoId,
        "oxford-cs-vault",
        "oxford-cs-vault",
        seedRepoPath,
        JSON.stringify(DEFAULT_IGNORE_GLOBS),
        now,
      ]
    );

    await syncRepository(repoId, "SEED");

    // Seed Granular ACL rules demonstrating Repo/Folder/File ALLOW & DENY
    const rules = [
      {
        principalType: "GROUP",
        principalId: studyGroupId,
        scopeType: "FOLDER",
        pathPattern: "01-Mathematics/**",
        recursive: 1,
        effect: "ALLOW",
      },
      {
        principalType: "GROUP",
        principalId: studyGroupId,
        scopeType: "FOLDER",
        pathPattern: "02-Computer-Science/**",
        recursive: 1,
        effect: "ALLOW",
      },
      {
        principalType: "USER",
        principalId: alexId,
        scopeType: "FILE",
        pathPattern: "01-Mathematics/01-Linear-Algebra/03-singular-value-decomposition.md",
        recursive: 0,
        effect: "DENY",
      },
      {
        principalType: "GROUP",
        principalId: chemGroupId,
        scopeType: "FOLDER",
        pathPattern: "03-Organic-Chemistry/**",
        recursive: 1,
        effect: "ALLOW",
      },
      {
        principalType: "USER",
        principalId: mayaId,
        scopeType: "FILE",
        pathPattern: "04-Personal-Archive/01-my-mistake-log.md",
        recursive: 0,
        effect: "ALLOW",
      },
    ];

    for (const r of rules) {
      await db.run(
        `INSERT INTO access_rules (
           id, repository_id, principal_type, principal_id, scope_type,
           path_pattern, recursive, effect, permission, created_at
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'READ', $9)`,
        [
          crypto.randomUUID(),
          repoId,
          r.principalType,
          r.principalId,
          r.scopeType,
          r.pathPattern,
          r.recursive,
          r.effect,
          now,
        ]
      );
    }

    // Default bookmarks and reading history for owner & Alex
    const bookmarkPaths = [
      "01-Mathematics/01-Linear-Algebra/02-eigenvalues-and-spectral-theorem.md",
      "02-Computer-Science/01-Type-Theory/01-lambda-calculus.md",
      "01-Mathematics/01-Linear-Algebra/03-singular-value-decomposition.md",
    ];
    for (const p of bookmarkPaths) {
      await db.run(
        `INSERT INTO bookmarks (user_id, repository_id, path, created_at) VALUES ($1, $2, $3, $4)`,
        [adminId, repoId, p, now]
      );
    }
    await db.run(
      `INSERT INTO bookmarks (user_id, repository_id, path, created_at) VALUES ($1, $2, $3, $4)`,
      [
        alexId,
        repoId,
        "01-Mathematics/01-Linear-Algebra/02-eigenvalues-and-spectral-theorem.md",
        now,
      ]
    );
    await db.run(
      `INSERT INTO reading_history (user_id, repository_id, path, last_opened_at) VALUES ($1, $2, $3, $4)`,
      [
        adminId,
        repoId,
        "01-Mathematics/01-Linear-Algebra/02-eigenvalues-and-spectral-theorem.md",
        now,
      ]
    );
    await db.run(
      `INSERT INTO audit_logs (id, actor_user_id, action, target_type, target_id, metadata, created_at)
       VALUES ($1, $2, 'BOOTSTRAP_SEED', 'REPOSITORY', $3, $4, $5)`,
      [
        crypto.randomUUID(),
        adminId,
        repoId,
        JSON.stringify({ slug: "oxford-cs-vault", ruleCount: rules.length }),
        now,
      ]
    );
    await backfillQuestionBankMetadata();
    await ensureQuestionBankNormalized();
    await ensurePyqNotesSeedLoaded();
  })().catch((err) => {
    bootstrapPromise = null;
    throw err;
  });

  return bootstrapPromise;
}

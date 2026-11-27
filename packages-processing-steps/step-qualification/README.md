# @forge/step-qualification

Deterministic procurement eligibility qualification (`qualify(p, now)`) against software, simplified submission, MSP, budget cap, and deadline criteria.

- **Status:** Used by `@forge/pipeline` and report scripts (not used inside `@forge/workflows`).
- **Build, Test & Eval:**
  - `pnpm --filter @forge/step-qualification build`
  - `pnpm --filter @forge/step-qualification typecheck`
  - `pnpm --filter @forge/step-qualification test`
  - `pnpm --filter @forge/step-qualification eval`
- **Docs:** [Implementation plan](../../docs/product/implementation-plan.md), [Matching strategy](../../docs/architecture/matching-strategy.md)

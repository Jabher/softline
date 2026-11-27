# @forge/step-opportunity-assessment

Evaluates three-valued opportunity eligibility rules with evidence-backed manager resolution overlays (`assessOpportunity`, `opportunityInputDigest`).

- **Status:** Used by `@forge/pipeline` and opportunity evaluation scripts (not used inside `@forge/workflows`).
- **Build, Test & Eval:**
  - `pnpm --filter @forge/step-opportunity-assessment build`
  - `pnpm --filter @forge/step-opportunity-assessment typecheck`
  - `pnpm --filter @forge/step-opportunity-assessment test`
  - `pnpm --filter @forge/step-opportunity-assessment eval`
- **Docs:** [Opportunity eval](../../docs/evals/opportunity-eval.md), [Matching strategy](../../docs/architecture/matching-strategy.md)

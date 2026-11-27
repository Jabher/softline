# @forge/step-catalog-matching-choice

Gated iterative catalog identity matching via Sage `choice` (batches of up to 256 options, bounded to 8 rounds per batch) and `yesno` verification.

- **Status:** Used in `@forge/workflows` (`catalog/match-names` capability, choice routing mode).
- **Build, Test & Eval:**
  - `pnpm --filter @forge/step-catalog-matching-choice build`
  - `pnpm --filter @forge/step-catalog-matching-choice typecheck`
  - `pnpm --filter @forge/step-catalog-matching-choice test`
  - `pnpm --filter @forge/step-catalog-matching-choice eval`
- **Docs:** [Catalog choice](../../docs/architecture/catalog-choice.md), [Choice independence](../../docs/research/choice-independence.md)

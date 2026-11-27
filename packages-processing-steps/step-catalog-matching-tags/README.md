# @forge/step-catalog-matching-tags

Gated batch catalog identity matching via Sage `tags` (up to 120 independent tags per batch with adaptive halving on admission budget errors) and `yesno` verification.

- **Status:** Used in `@forge/workflows` (`catalog/match-tags` capability, default named-product routing mode).
- **Build, Test & Eval:**
  - `pnpm --filter @forge/step-catalog-matching-tags build`
  - `pnpm --filter @forge/step-catalog-matching-tags typecheck`
  - `pnpm --filter @forge/step-catalog-matching-tags test`
  - `pnpm --filter @forge/step-catalog-matching-tags eval`
- **Docs:** [Catalog tags](../../docs/architecture/catalog-tags.md), [Tags independence](../../docs/research/tags-independence.md)

# @forge/step-catalog-matching-hybrid

Hybrid catalog identity matching: deterministic RU/EN transliteration, alias, and trigram prefilter (`<= 40` candidates) followed by prompt-injection-safe `tags` and `yesno` verification.

- **Status:** Default named-product routing mode in `@forge/workflows` (`catalog/match-hybrid`).
- **Build, Test & Eval:**
  - `pnpm --filter @forge/step-catalog-matching-hybrid build`
  - `pnpm --filter @forge/step-catalog-matching-hybrid typecheck`
  - `pnpm --filter @forge/step-catalog-matching-hybrid test`
  - `pnpm --filter @forge/step-catalog-matching-hybrid eval`

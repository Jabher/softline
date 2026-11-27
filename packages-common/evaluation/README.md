# @forge/evaluation

Evaluation summary helpers (`evaluateCases`) and experiment scripts in `scripts/` and `scripts/custdev/`.

- Tracks correctness, `falseReady`, `needsReview`, provenance counts, and explicit unknown token/cost cases.
- Scripts: `pnpm --filter @forge/evaluation build|typecheck|test|eval:named-products`.
- Named-product eval dataset: [packages-datasets/named-product-evals](../../packages-datasets/named-product-evals/README.md).

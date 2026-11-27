# @forge/step-catalog-product-extraction

Loads `catalog-product.scm` and validates evidence-backed product capability extractions (`validateProductKnowledge`).

- **Status:** Used in `@forge/workflows` (`agent/product` capability, `workflows.test.ts`, and `eval-live.mjs catalog`).
- **Build, Test & Eval:**
  - `pnpm --filter @forge/step-catalog-product-extraction build`
  - `pnpm --filter @forge/step-catalog-product-extraction typecheck`
  - `pnpm --filter @forge/step-catalog-product-extraction test`
  - `pnpm --filter @forge/step-catalog-product-extraction eval`
- **Docs:** [Softline catalog collection](../../docs/architecture/softline-catalog-collection.md), [Arrival Cloud.ru eval](../../docs/evals/arrival-cloudru-eval.md)

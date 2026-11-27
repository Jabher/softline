# @forge/workflow-runtime

Shared Arrival execution harness, Zod workflow contracts, strict structured-output model adapters, and source-text rendering used across workflow and processing step packages.

- **Status:** Used by `@forge/workflows`, `@forge/step-*`, and `@forge/inspector` (via `@forge/workflows` re-exports).
- **Build & Test:**
  - `pnpm --filter @forge/workflow-runtime build`
  - `pnpm --filter @forge/workflow-runtime typecheck`
  - `pnpm --filter @forge/workflow-runtime test`
- **Docs:** [Structured output & long documents](../../docs/architecture/structured-output-and-long-documents.md), [Arrival export bug](../../docs/architecture/bugs/arrival-export-lambda-loses-configuration.md)

# @forge/step-requirement-discovery

Validates bounded position counts (`validatePositionNumbers`), conjoins feature checks (`evaluateFeatureStatus`), and loads the `position-probe.scm` diagnostic probe.

- **Status:** Used in `@forge/workflows` (`positions/numbers`, `features/status` capabilities; `loadPositionProbeProgram` used by `eval-live.mjs positions`).
- **Build, Test & Eval:**
  - `pnpm --filter @forge/step-requirement-discovery build`
  - `pnpm --filter @forge/step-requirement-discovery typecheck`
  - `pnpm --filter @forge/step-requirement-discovery test`
  - `pnpm --filter @forge/step-requirement-discovery eval`
- **Docs:** [Arrival eval findings](../../docs/evals/arrival-eval-findings.md), [Structured output](../../docs/architecture/structured-output-and-long-documents.md)

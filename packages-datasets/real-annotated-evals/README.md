# `@forge/dataset-real-annotated-evals`

Provisional agent-adjudicated gold evaluation corpus over **103 real procurements** (`100` B2B-Center procurements from `outputs/custdev-source-v2/dataset.json`, `2` Bidzaar procurements, and `1` Roseltorg PKO notice from `outputs/source-research/`), cross-referenced against Softline's 195-family catalog (`outputs/softline-catalog/catalog.json`).

**Status:** `agent-adjudicated-provisional` (`needsHumanSpotCheck: true`).

## Corpus Breakdown

- **Procurements:** `103` (`102` unique normalized title groups; `82` dev / `21` holdout, zero group leakage).
- **Qualification:** `7` eligible, `77` rejected, `19` needs-review.
- **Positions (`456` total):** `263` named-product, `24` capability-based, `1` mixed, `155` out-of-scope, `13` insufficient.
- **Softline catalog coverage:** `17` procurements / `24` positions across `13` catalog families (Astra, CryptoPro, Dr.Web, Kaspersky, Positive Technologies, RED OS, UserGate, Yandex 360).
- **Ambiguous cases:** `27` procurements flagged `ambiguous: true` with adjudication notes.

## Files & Usage

- `inputs.jsonl` — deterministic procurement cards + `text` (`procurementSourceText` format), without gold labels.
- `gold.jsonl` — adjudicated `qualification`, per-position `route`/`licenseKind`/terms/catalog hits, and literal `evidenceQuotes`.
- `manifest.json` — counts, split/route/eligibility/catalog summaries, and SHA-256 hashes.
- `index.mjs` — exports `datasetDir`, `inputsUrl`, `goldUrl`, `manifestUrl`, and `loadRealAnnotatedEval()`.

```sh
node --test packages-datasets/real-annotated-evals/contract.test.mjs
```

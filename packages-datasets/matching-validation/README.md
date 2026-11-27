# Matching development set v1

Frozen excerpts from already saved public B2B-Center notices and Softline catalog HTML. `dataset.json` is self-contained for evaluation; rebuilding requires the ignored `outputs/` source artifacts. URLs, observation times where available, hashes, selectors/record locators and literal source text preserve provenance. Vendor listing capture time was not recorded and is deliberately not invented.

9 queries, 25 catalog families, 225 pair judgments:
- 2 same-family: Astra Linux Special Edition; Kaspersky Standard renewal.
- 173 different-family, including same-vendor distractors and a toner cartridge line.
- 50 insufficient-evidence: generic Kaspersky renewal and unnamed software.

Labels concern identity of the named family, NOT allowable substitution, purchasing eligibility, ability to fulfill an entire multi-item order, or SKU compatibility. Different-family can still be a functionally acceptable alternative if the procurement permits it; that is a separate task. All SKU matches remain unknown. Generic technical support is not the same family as Kaspersky Standard even though it might be relevant as an additional service.

The labels are provisional assistant annotations based on explicit identities, pending human review. The full cross-product contains correlated negatives; it is not 225 independent examples. This is a development/smoke set, not a held-out benchmark. Catalog coverage is intentionally narrow; no candidate does not mean Softline cannot supply it. No artificial positive licenses or prices were invented.

## Reproduce

```sh
node scripts/evaluate-family-baseline.mjs
# Optional rebuild from saved source artifacts:
node scripts/build-matching-validation.mjs
```

The baseline normalizes Unicode, case, punctuation and whitespace, then checks a complete catalog name as a bounded phrase. It does not read labels until evaluation. It returns candidates or abstains, never approves a quote. An explicit renewal word is extracted with a source span; it does not infer a new license from absence of renewal.

Observed initial result: 2/2 positives retrieved, zero false candidates on labeled negatives, 7/9 queries abstained, zero model calls, about 1 ms locally (one tiny in-memory run, not a production throughput estimate). No SKU matches are confirmed. A perfect result on two easy positives is not evidence of general matching quality.

## Grow before evaluating production quality

- Acquire concrete SKU variants and actual specifications; obtain at least two adjudicated exact-license positive pairs.
- Add hard negatives within the SAME family: renewal/new, device/user/core, 1/3 years, server/workstation, certified/non-certified, wrong edition and unsupported renewal base.
- Add natural synonyms, misspellings, descriptive requirements without vendor, bundles, mixed hardware/software/service orders, and valid alternatives.
- Split by procurement/document and family/vendor, not by pair; keep revisions and duplicate notices together. Freeze a separate holdout before tuning.
- Score candidate recall@K separately from mandatory-feature contradiction rate, unknown/abstention, exact-license precision, and full-order coverage. Measure latency, model tokens/cost and cache-hit rate on representative volume.

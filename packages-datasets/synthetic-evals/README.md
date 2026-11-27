# Synthetic edge-case evals v1

All products, terms, certificates and tender texts here are fictional. They make no claims about real manufacturers or Softline. Gold labels were authored by the assistant, not produced by a matching model, and need human review before becoming a release gate.

30 cases, 14 products, 13 scenario groups. `inputs.jsonl` is the model-facing corpus; `catalog.json` supplies reusable product descriptions and a known feature vocabulary. `cases.jsonl` additionally contains gold labels and rationale. Never supply cases.jsonl to the evaluated model. build.mjs is the canonical fixture authoring source, not a matcher.

## Label scope

- `covered`: explicitly tested requirements are met by the specified candidate pool and supplied supplier facts.
- `covered-with-extra`: product coverage passes, with a requirement outside the initial feature vocabulary separately verified as pass.
- `contradicted`: at least one explicit mandatory condition contradicts supplied facts.
- `needs-review`: insufficient evidence, missing candidate/dependency, unread attachment, or conflicting requirements.

These are compatibility judgments against the supplied evidence, NOT ready-to-send quotations. Unspecified fields are not implicitly required by an individual test. `expected.requirements` lists assertions targeted by that case, not an exhaustive annotation of every clause. Scope differentiates product, supplier, environment, service, bundle, procurement and item IDs. `metrics` contains both extracted values and explicitly calculable expected outcomes (packs/rights), which should be scored separately when stages are evaluated independently.

Additional requirements are relative to catalog.knownFeatures, not a measure of textual complexity. Product-specific rules remain in catalog text. Thresholds and dates are fictional test facts. Software coverage is distinct from commercial viability (explicit functionalCoverage in commercial cases). Catalog omission is unknown, not proof the supplier cannot fulfill the purchase.

## Cases

- Positive/negative EDR pair; desirable vs mandatory; prohibited capability.
- Supplier authorization, 24x7 support mismatch, unknown insurance.
- Certified vs uncertified SKU in the same family.
- Two-product coverage, missing second product, mixed software/hardware and forbidden partial delivery.
- Valid renewal, new purchase disguised as cheap renewal, unknown renewal base.
- Support-only offer; separate license/support durations.
- Pack rounding (21 devices → 3 packs of 10); user/core metric mismatch; correct core licensing.
- Invalid union of capabilities from mutually incompatible editions.
- DLP dependency requiring missing hardware.
- Unread specification, contradictory source, embedded prompt injection, unknown software class.
- Localized decimal money and post-payment; quote-validity mismatch.
- Exact capacity boundary: 100 vs 101 concurrent VPN sessions.

## Run

```sh
node packages-datasets/synthetic-evals/build.mjs
node packages-datasets/synthetic-evals/evaluate.mjs
node packages-datasets/synthetic-evals/evaluate.mjs predictions.jsonl [result.json]
```

Prediction per line:

```json
{"id":"renew-pass","decision":"covered","metrics":{"devices":10,"licenseTerm":"P12M","packs":1},"additionalRequirements":[]}
```

The evaluator validates references and verbatim evidence, rejects duplicate/unknown prediction IDs, counts missing outputs as errors, and reports the confusion matrix, false acceptance on contradicted/unknown cases, exact metric matches and additional-requirement checks. Exact metrics expect the declared canonical units/strings. It is not a semantic grader of arbitrary equivalent natural-language requirements. No model-quality result is claimed until actual model predictions are evaluated.

Groups, not individual near-duplicate pairs, determine splits. Commercial and network groups are provisional holdout. Since this fixture was authored and inspected in this development conversation, it is not a blind external benchmark; freeze a new unseen set before final quality claims. The model must not see split labels if they can influence its response (strip metadata in the inference adapter).

## Cost eval

Measure catalog preprocessing independently and reuse the same immutable catalog features for every tender run. Track catalog cache misses, new vocabulary/backfill cost, tender classification/validation calls, typed extraction usage and occasional GigaChat discovery. Report cost per product version and cost per tender at multiple catalog/tender ratios. Vendor architecture alone does not guarantee catalog-dominated spending: novel requirements and many candidate classes can increase tender-side cost.

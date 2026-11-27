# Matching and feature extraction

## Decision layers

1. Procurement qualification (budget, procedure, SME restriction, deadlines) is separate from product compatibility. Out-of-budget notices remain useful examples for catalog retrieval.
2. Product-family retrieval produces a shortlist, never a ready quote.
3. SKU compatibility checks licensing and mandatory technical requirements.
4. Complete-order assembly accounts for every line and required dependent product/service. Commercial feasibility checks prices, VAT, validity, payment and delivery.

Do not compare every procurement with every catalog SKU through an LLM. Extract stable facts once per changed document/product; reuse them across opportunities.

## Cheap cascade

- Parse explicit structural data first: SKU, manufacturer IDs, quantities, units, dates, JSON-LD, configurator fields. Preserve raw values and evidence. Family price ranges are not SKU prices; pack size is not order quantity.
- Retrieve by exact SKU and canonical product names/aliases. Match at item scope; titles provide context but must not transfer one line's requirements to every line in a mixed order.
- For unresolved requests, use a lexical index (e.g. PostgreSQL text/trigram search), optionally embeddings for descriptive needs. Maintain a union of candidate channels; a vendor filter must not silently remove permissible alternatives.
- Apply explicit contradictions deterministically. Rank surviving candidates by desirable/optional requirements. Mandatory unknowns require review and cannot be outweighed by a high score.
- Call a model only for unresolved extraction/interpretation, with the relevant text and bounded shortlist. Cache evidence-backed results, not bare similarity scores. No candidate means expand retrieval or investigate coverage, not reject the order.

## Feature representation

Keep distinct:
- Requirement: scope(item/lot/order), feature ID, importance(mandatory/desirable/optional/unknown), operator, typed value/unit, evidence, extraction version.
- Catalog capability/licensing constraint: product or SKU scope, known/unknown/conflict/not-applicable, typed value/unit, evidence and freshness.
- Comparison: pass/fail/unknown/conflict with both sides' evidence. An unknown mandatory value never becomes pass by default.

Initial shared vocabulary: vendor, product family, edition, version, platform/architecture, certification, license kind(new/renewal/upgrade), metric(device/user/core/server), term, seats per pack, minimum quantity, support tier/term, delivery medium, renewal prerequisites and organization eligibility. Quantities and money remain exact decimals; preserve distinction between '12 licenses', '12 months', and 'pack of 12'.

Source specificity matters: family description cannot prove every SKU includes a capability. Configurator options describe available choices, not valid combinations. A version number is not a quantity. Unknown source values and parser failures stay explicit.

## Sage + recursive discovery

Use schema-guided extraction for common fields, then the existing recursive requirement discovery for residual features: first feature in source order not yet represented; terminate by agent__void. Current implementation already validates source quotes and catches repeated requirements, errors and exhausted step budgets. Exhausted/failed is not complete.

A newly discovered feature receives a canonical name, type, unit, scope and operator semantics before reuse. Do not merge synonyms whose semantics differ. Fill it only for relevant product categories. Sage can answer narrow evidence-backed questions in batches; numeric extraction must return a typed value with unit and source span, with unknown allowed. Verify actual provider support and accuracy in a benchmark before claiming orders-of-magnitude savings. Current dataset baseline makes no Sage calls.

Cache keys: source-content hash + parser/extractor/model/prompt version + feature-schema version + scope. Pair-check keys also include requirement and SKU feature versions. New source data invalidates affected facts; a new feature invalidates only applicable category computations. Persist completion/budget status and usage cost. Model evidence must exist in the source; quote presence alone does not prove correct semantic interpretation.

## Experiment order

1. Frozen development set and zero-model family baseline: implemented in `packages-datasets/matching-validation`.
2. Concrete Softline SKU extraction + specification text from selected procurement attachments. Human-adjudicated exact-license positives and same-family hard negatives.
3. Compare deterministic extraction, GigaChat structured extraction, and Sage-assisted extraction on identical held-out documents, using user-provided credentials only when live evaluation is requested.
4. Measure candidate recall@K, mandatory-conflict false acceptance, exact-SKU precision, abstention, order-level coverage, cost and latency. Avoid pair-level splits and majority-negative accuracy.
5. Connect changed-document extraction and shortlisted pair checks to the reactive pipeline; enable quotation generation only after licensing/commercial checks.

## Current model boundary

GigaChat on Cloud.ru discovers and formalizes atomic requirements and product capabilities. Sage validates known conditions and signals requirements outside the known vocabulary. Structured metrics currently use GigaChat; Sage extraction is not a production path until evaluated. Arrival owns high-level workflows; no generic JsonModel discovery or Sage requirement-list collector remains.

Unknown mandatory conditions become explicit manager questions with scope, evidence, impact and next action. The opportunity evaluator applies reviewed policies to normalized facts; it does not certify a model's semantic interpretation. Candidate policies remain unapproved until checked. Manager attestations are separate events bound to revision and immutable input digest.

See [opportunity eval](../evals/opportunity-eval.md), [workflow contract](../../packages-pipeline/workflows/README.md) and [current implementation plan](../product/implementation-plan.md). Catalog families and aggregate price ranges never prove a concrete SKU's capabilities or price. The next phase is extraction reliability, followed by integration into the real report pipeline.

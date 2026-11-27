# Source plugins

`@forge/source-contract` owns Zod schemas and inferred TypeScript types. It has no dependency on models, mail, database, or any marketplace. `@forge/source-registry` is the application composition root and explicitly imports the internal source packages.

```text
source-contract ← source-<platform> ← source-registry ← marketplaces ← pipeline
```

## Adding a source

1. Create a private `packages-processing-steps/source-<id>` workspace package depending on `@forge/source-contract`.
2. Export `plugin: SourcePlugin`. Its stable ID is independent of the display name.
3. Choose adapter capability: `prepared`, `listing`, `normalizer`, or `full`.
4. Add the package dependency and explicit import to `@forge/source-registry`. No source-ID enum needs editing.
5. Validate a saved real response with fixtures before claiming the capability. Do not commit credentials or authenticated response bodies.

Plugins are trusted code loaded through imports, not arbitrary paths from scan config. Their methods are synchronous, transport-independent parsers: network reads, credentials, retries and pacing belong to the host transport. A future API scanner can pass fetched JSON to `registry.normalize`; it should not add network I/O inside a parser.

```ts
import { plugin } from '@forge/source-b2b-center';
import { createSourceRegistry } from '@forge/source-contract';

const registry = createSourceRegistry([plugin]);
const discovery = registry.discover(plugin.id, {
  url: 'https://www.b2b-center.ru/search/',
  html: savedHtml,
  observedAt: '2026-11-26T12:00:00Z',
  provenance: 'replay',
});
```

The registry parses listing input and output, rejects duplicate registration and cross-source output, and validates normalized observations (including plugin ID/version). `list()` exposes actual capabilities. Unsupported operations throw `SourceCapabilityError`; they never return a successful empty feed.

## Data contract v1

- `observationSchema`: immutable raw artifact reference, source/section/tenant, parser version, observation time, completeness and records.
- `normalizedRecordSchema`: discriminated union of procurement, catalog product family, catalog offer, order, and unclassified record.
- `fieldSchema`: known with evidence; unknown with reason; not-applicable with evidence; conflict with candidate evidence.
- `priceSchema`: exact decimal string, scope, price meaning, currency and tax basis.
- `collectionSchema`: explicit completeness; unread does not mean empty.
- `sourceTimeSchema`: source text/timezone and optional UTC conversion; unknown timezone cannot claim a UTC instant.

Types are inferred from schemas, not maintained as duplicate interfaces. Normalized schemas reject unknown keys; source extensions must go into `sourceAttributes` or the raw artifact. Source-specific wire schemas should preserve unrecognized upstream fields in the raw snapshot. Source adapters own semantic interpretation; Zod proves structure, not correctness of a price label, timezone conversion, or evidence citation.

The current executable schema is a first version of [the normalization design](../../docs/architecture/marketplace-normalization.md). Payment/delivery/contract/quote validity are evidence-backed source text for now; structured payment schedules and computed qualification remain separate future layers.

## Current capabilities

- Softline: product-family discovery and normalization; aggregate ranges remain separate from SKU prices. Variant extraction and pagination are not implemented. See [adapter README](../../packages-processing-steps/source-softline/README.md).

- B2B-Center: paginated listing discovery and evidence-backed HTML normalization, including native `/market/.../tender-ID/` and aggregate `/search/number/ID/`. Aggregate IDs are prefixed to avoid collision; they are observation IDs, not inferred native marketplace IDs.
- Fabrikant: previous soap4/44 listing discovery only; v2/soap2 and pagination are not implemented.
- Bidzaar, RTS, Mosreg, SberB2B, ETP GPB, Roseltorg, Maksmart, Uptrade, Industrial.Market, VESNA, CPP: prepared packages, no claimed data access or normalization.
- The supplied “Tek-torg” URL actually points to RTS; no duplicate plugin is created. B2B tailspend requires its own section adapter once real responses are available.

Статический B2B-Center scan проецирует нормализованные наблюдения в отчётную модель без вызова моделей. Универсальный `runSourceScan` со старым JSON-extraction удалён. Источники поставляют наблюдения; модели и квалификация — отдельные стадии. См. [исполняемый пример](../../packages-datasets/b2b-static/README.md).

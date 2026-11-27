# Softline catalog adapter

Pure HTML parser registered as `softline` in `@forge/source-registry`. No network, model calls, cart operations, or email inside the plugin.

## Two different catalog objects

- `catalog-product`: product family, vendor, description, aggregate price range and configurator dimensions. Implemented for the observed Product JSON-LD + HTML heading shape.
- `catalog-offer`: concrete license/SKU with price and terms. Existing shared type, but Softline variant extraction is **not implemented**. AggregateOffer.lowPrice is never projected into a quotation price.

`discover` reads explicit `.b-product-item__title a[data-family_id]` links. Coverage is partial: a single vendor page, no pagination promise. Seed the catalog from software vendors; this parser does not itself classify software versus hardware.

`normalizeHtml` takes `{url, html, observedAt, provenance, artifactUri}`. Canonical URL and product heading must agree; exactly one JSON-LD Product is required. Output passes the shared Zod observation schema. Evidence refers to the original HTML hash and absolute CSS selector. Missing price/variants remain unknown/not-read. Manufacturer descriptions and configurator options are source text, not verified capabilities or valid combinations of licenses. SKU availability, tax, supply terms and validity dates are not inferred from a family page.

## Replay

After `pnpm build`:

```sh
node scripts/parse-softline.mjs https://store.softline.ru/astralinux/astra-linux-special-edition/ saved-astra.html output.json
```

This is an offline parser command. The caller owns transport limits, retries, snapshots, scheduling and vendor coverage.

Verified 2026-11-26 on public HTML: Kaspersky vendor page yields 24 family links; Astra Linux Special Edition yields 11 configurator dimensions and an AggregateOffer describing 803 offers. Neither count proves full catalog coverage. A reduced real Astra fixture removes reviews and unrelated page content; tests cover range semantics, unknown prices, identity rejection and family-link discovery.

Next: fetch the public configurator response shape, validate concrete SKUs and license constraints, then add bounded vendor pagination and incremental refresh. Do not enumerate arbitrary cross-products of configurator options: many combinations may be invalid.
